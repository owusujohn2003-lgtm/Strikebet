import fs from 'fs';
import path from 'path';
import { getMarkupPayConfigStatus } from './paymentGateways.ts';
import { createInitialStore } from './seed.ts';
import { generateId, generateReference } from './security.ts';
import type {
  AppStoreData,
  LedgerTransaction,
  LedgerTxType,
  NotificationRecord,
  UserRecord,
  WalletRecord,
} from './types.ts';

import { isDatabaseConfigured } from '../src/db/index.ts';
import {
  findSqlUserAndWalletByEmail,
  findSqlUserAndWalletById,
  loadStoreSnapshotFromSql,
  syncStoreSnapshotToSql,
  upsertSqlUserAndWallet,
} from '../src/db/strikebetRepo.ts';

const DATA_DIR = path.resolve(process.cwd(), 'server', 'data');
const STORE_FILE = path.join(DATA_DIR, 'store.json');

let memoryStore: AppStoreData | null = null;
let sqlHydrated = false;
let sqlRetryAfterMs = 0;
let hydrationPromise: Promise<AppStoreData> | null = null;
let syncQueue: Promise<void> = Promise.resolve();

function hasSqlEnv(): boolean {
  return isDatabaseConfigured();
}

function extractPgErrorCode(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const direct = (err as { code?: unknown }).code;
  if (typeof direct === 'string' && direct) return direct;
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const nested = (cause as { code?: unknown }).code;
    if (typeof nested === 'string' && nested) return nested;
  }
  return '';
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function normalizeStorePolicies(store: AppStoreData): AppStoreData {
  if (Array.isArray(store.paymentProviders)) {
    for (const p of store.paymentProviders) {
      if (!Number.isFinite(p.minDepositGhs) || p.minDepositGhs < 200) {
        p.minDepositGhs = 200;
      }
      if (!Number.isFinite(p.maxDepositGhs) || p.maxDepositGhs < p.minDepositGhs) {
        p.maxDepositGhs = 50000;
      }
      p.minWithdrawGhs = 1;
      if (!Number.isFinite(p.maxWithdrawGhs) || p.maxWithdrawGhs < 100000) {
        p.maxWithdrawGhs = 100000;
      }
    }
  }
  const mp = store.paymentProviders?.find((p) => p.code === 'MARKUP_PAY');
  if (mp) {
    mp.enabled = true;
    mp.supportsDirectInit = true;
    mp.supportsWebhook = true;
    mp.minDepositGhs = Math.max(200, mp.minDepositGhs ?? 200);
    mp.docsUrl = 'https://docs.markuppay.com/';
    mp.envKeys = ['MARKUP_PAY_PUBLIC_KEY', 'MARKUP_PAY_SECRET_KEY'];
    mp.notes =
      'Exclusive STRIKEBET deposit gateway (MarkupPay API v1). Credits wallet only after verified payment confirmation.';
    const mpStatus = getMarkupPayConfigStatus();
    if (mpStatus.configured && mpStatus.keyType !== 'TEST') {
      mp.mode = 'LIVE';
    }
  }
  if (!Array.isArray(store.betSlips)) store.betSlips = [];
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
  if (!Array.isArray(store.betHistory)) store.betHistory = [];
  if (!Array.isArray(store.cashoutRequests)) store.cashoutRequests = [];
  return store;
}

export function getStore(): AppStoreData {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as AppStoreData;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.fixtures)) {
        memoryStore = normalizeStorePolicies(parsed);
        return memoryStore;
      }
    }
  } catch {
    // Fallback to fresh store if unreadable or on read-only serverless filesystem
  }
  memoryStore = normalizeStorePolicies(createInitialStore());
  return memoryStore;
}

/**
 * Lazily hydrates memoryStore from PostgreSQL on the first incoming
 * API request (never at module load or server startup). Falls back
 * safely to the baseline in-memory store if PostgreSQL is unavailable
 * or tables are not yet migrated so API routes never crash with 500/503.
 */
export async function ensureStoreHydrated(): Promise<AppStoreData> {
  const baseline = getStore();
  if (sqlHydrated || !hasSqlEnv() || Date.now() < sqlRetryAfterMs) {
    return baseline;
  }
  if (!hydrationPromise) {
    hydrationPromise = loadStoreSnapshotFromSql(baseline)
      .then((hydrated) => {
        memoryStore = normalizeStorePolicies(hydrated);
        sqlHydrated = true;
        sqlRetryAfterMs = 0;
        return memoryStore;
      })
      .catch((err: unknown) => {
        const pgCode = extractPgErrorCode(err);
        if (pgCode === '42P01') {
          console.warn(
            '[db] PostgreSQL tables are not initialized yet (42P01); serving baseline store until schema is pushed.'
          );
          sqlHydrated = true;
          return baseline;
        }
        const msg = err instanceof Error ? err.message : 'unknown error';
        console.warn(
          `[db] PostgreSQL hydration unavailable (${pgCode || msg}); falling back to baseline store for 60s.`
        );
        sqlRetryAfterMs = Date.now() + 60_000;
        return baseline;
      })
      .finally(() => {
        hydrationPromise = null;
      });
  }
  return hydrationPromise;
}

export function persistStore(): void {
  if (!memoryStore) return;
  const snapshot = memoryStore;
  if (hasSqlEnv()) {
    syncQueue = syncQueue
      .then(() => syncStoreSnapshotToSql(snapshot))
      .catch((err) => {
        console.error('Background Cloud SQL persistence error:', err);
      });
    return;
  }
  if (process.env.VERCEL) {
    return;
  }
  try {
    ensureDir();
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpFile, STORE_FILE);
  } catch (err) {
    console.error('Local store persistence skipped:', err);
  }
}

/**
 * Awaits direct PostgreSQL upsert of a user and wallet before returning a response
 * (essential on Vercel serverless where unawaited promises are terminated after res.send),
 * then also triggers background snapshot/local persistence.
 */
export async function persistUserAndWallet(
  user: UserRecord,
  wallet: WalletRecord
): Promise<{ persistedToSql: boolean; sqlError?: string }> {
  let persistedToSql = false;
  let sqlError: string | undefined;
  if (hasSqlEnv()) {
    try {
      await upsertSqlUserAndWallet(user, wallet);
      persistedToSql = true;
    } catch (err) {
      const code = extractPgErrorCode(err);
      const msg = err instanceof Error ? err.message : 'unknown';
      sqlError = code || msg;
      console.error(
        `[auth][db] Targeted user/wallet SQL upsert failed (code=${code || 'NONE'}): ${msg}`
      );
    }
  }
  persistStore();
  return { persistedToSql, sqlError };
}

function mergeResolvedUser(
  store: AppStoreData,
  resolved: { user: UserRecord; wallet: WalletRecord | null }
): UserRecord {
  const existingIdx = store.users.findIndex((u) => u.id === resolved.user.id);
  if (existingIdx >= 0) {
    store.users[existingIdx] = resolved.user;
  } else {
    store.users.push(resolved.user);
  }
  if (resolved.wallet) {
    const walletIdx = store.wallets.findIndex((w) => w.userId === resolved.wallet!.userId);
    if (walletIdx >= 0) {
      store.wallets[walletIdx] = resolved.wallet;
    } else {
      store.wallets.push(resolved.wallet);
    }
  }
  return resolved.user;
}

/**
 * Resolves a user by ID from memoryStore, falling back to a live PostgreSQL query
 * when a newly registered user was created on a different serverless instance.
 */
export async function resolveUserById(userId: string): Promise<UserRecord | null> {
  const store = getStore();
  const cached = store.users.find((u) => u.id === userId);
  if (cached) return cached;
  if (!hasSqlEnv()) return null;
  try {
    const resolved = await findSqlUserAndWalletById(userId);
    if (!resolved) return null;
    return mergeResolvedUser(store, resolved);
  } catch (err) {
    console.error(
      '[auth][db] Live user lookup by ID failed:',
      extractPgErrorCode(err) || (err instanceof Error ? err.message : 'unknown')
    );
    return null;
  }
}

/**
 * Resolves a user by normalized email. When `preferFreshSql` is true (used by login
 * and password reset), queries PostgreSQL first so password hashes and user records
 * are always read from the authoritative database across all serverless instances.
 */
export async function resolveUserByEmail(
  email: string,
  options?: { preferFreshSql?: boolean }
): Promise<UserRecord | null> {
  const normalized = email.trim().toLowerCase();
  const store = getStore();
  const cached = store.users.find((u) => u.email.trim().toLowerCase() === normalized);

  if (!options?.preferFreshSql && cached) {
    return cached;
  }

  if (hasSqlEnv()) {
    try {
      const resolved = await findSqlUserAndWalletByEmail(normalized);
      if (resolved) {
        return mergeResolvedUser(store, resolved);
      }
      // If SQL is reachable and does not have the user yet, check cache in case
      // the user was created right before a transient SQL write retry.
      if (cached) return cached;
      return null;
    } catch (err) {
      console.error(
        '[auth][db] Live user lookup by email failed; falling back to store cache:',
        extractPgErrorCode(err) || (err instanceof Error ? err.message : 'unknown')
      );
      return cached ?? null;
    }
  }

  return cached ?? null;
}

export function getOrCreateWallet(store: AppStoreData, userId: string): WalletRecord {
  let wallet = store.wallets.find((w) => w.userId === userId);
  if (!wallet) {
    wallet = {
      userId,
      currency: 'GHS',
      availableBalance: 0,
      pendingBalance: 0,
      totalDeposits: 0,
      totalWithdrawals: 0,
      totalStakes: 0,
      totalWinnings: 0,
      updatedAt: new Date().toISOString(),
    };
    store.wallets.push(wallet);
  }
  return wallet;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface LedgerEntryParams {
  userId: string;
  type: LedgerTxType;
  amountGhs: number;
  idempotencyKey: string;
  debitAccount: string;
  creditAccount: string;
  description: string;
  metadata?: Record<string, unknown>;
}

/**
 * Atomic double-entry ledger mutation. Prevents duplicate postings via idempotencyKey
 * and prevents negative wallet balances.
 */
export function applyLedgerMutation(
  store: AppStoreData,
  params: LedgerEntryParams
): { duplicate: boolean; tx: LedgerTransaction; wallet: WalletRecord } {
  const existing = store.transactions.find((t) => t.idempotencyKey === params.idempotencyKey);
  const wallet = getOrCreateWallet(store, params.userId);
  if (existing) {
    return { duplicate: true, tx: existing, wallet };
  }

  const amount = roundMoney(params.amountGhs);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Ledger amount must be a positive number.');
  }

  const before = roundMoney(wallet.availableBalance);
  let after = before;

  switch (params.type) {
    case 'DEPOSIT':
      after = roundMoney(before + amount);
      wallet.totalDeposits = roundMoney(wallet.totalDeposits + amount);
      break;
    case 'WITHDRAWAL_HOLD':
      if (before < amount) throw new Error('Insufficient available balance.');
      after = roundMoney(before - amount);
      wallet.pendingBalance = roundMoney(wallet.pendingBalance + amount);
      break;
    case 'WITHDRAWAL_RELEASE':
      wallet.pendingBalance = roundMoney(Math.max(0, wallet.pendingBalance - amount));
      after = roundMoney(before + amount);
      break;
    case 'WITHDRAWAL_PAID':
      wallet.pendingBalance = roundMoney(Math.max(0, wallet.pendingBalance - amount));
      wallet.totalWithdrawals = roundMoney(wallet.totalWithdrawals + amount);
      after = before;
      break;
    case 'BET_STAKE':
      if (before < amount) throw new Error('Insufficient available balance for stake.');
      after = roundMoney(before - amount);
      wallet.totalStakes = roundMoney(wallet.totalStakes + amount);
      break;
    case 'BET_WIN':
      after = roundMoney(before + amount);
      wallet.totalWinnings = roundMoney(wallet.totalWinnings + amount);
      break;
    case 'BET_REFUND':
      after = roundMoney(before + amount);
      wallet.totalStakes = roundMoney(Math.max(0, wallet.totalStakes - amount));
      break;
    case 'COMMISSION_CREDIT':
    case 'ADMIN_ADJUSTMENT':
      after = roundMoney(before + amount);
      break;
  }

  wallet.availableBalance = after;
  wallet.updatedAt = new Date().toISOString();

  const tx: LedgerTransaction = {
    id: generateId('tx'),
    reference: generateReference('TXN'),
    idempotencyKey: params.idempotencyKey,
    userId: params.userId,
    type: params.type,
    debitAccount: params.debitAccount,
    creditAccount: params.creditAccount,
    amountGhs: amount,
    balanceBeforeGhs: before,
    balanceAfterGhs: after,
    description: params.description,
    metadata: params.metadata ?? {},
    createdAt: new Date().toISOString(),
  };

  store.transactions.unshift(tx);
  return { duplicate: false, tx, wallet };
}

export function pushNotification(
  store: AppStoreData,
  input: {
    userId: string | null;
    category: NotificationRecord['category'];
    title: string;
    message: string;
  }
): NotificationRecord {
  const notif: NotificationRecord = {
    id: generateId('ntf'),
    userId: input.userId,
    category: input.category,
    title: input.title,
    message: input.message,
    readBy: [],
    createdAt: new Date().toISOString(),
  };
  store.notifications.unshift(notif);
  return notif;
}

export function pushAuditLog(
  store: AppStoreData,
  actor: UserRecord | null,
  action: string,
  targetType: string,
  targetId: string | null,
  details: string
): void {
  store.auditLogs.unshift({
    id: generateId('aud'),
    actorUserId: actor?.id ?? null,
    actorEmail: actor?.email ?? 'SYSTEM',
    action,
    targetType,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  });
}

export function sanitizeUser(user: UserRecord) {
  return {
    id: user.id,
    accountId: user.accountId,
    email: user.email,
    role: user.role,
    status: user.status,
    fullName: user.fullName,
    phone: user.phone,
    dateOfBirth: user.dateOfBirth,
    ageVerified: user.ageVerified,
    emailVerified: user.emailVerified,
    phoneVerified: user.phoneVerified,
    kycStatus: user.kycStatus,
    kycIdType: user.kycIdType ?? null,
    kycIdNumberMasked: user.kycIdNumberMasked ?? null,
    dailyDepositLimitGhs: user.dailyDepositLimitGhs,
    dailyLossLimitGhs: user.dailyLossLimitGhs,
    selfExcludedUntil: user.selfExcludedUntil,
    referredBySubAdminId: user.referredBySubAdminId,
    referralCodeUsed: user.referralCodeUsed,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
