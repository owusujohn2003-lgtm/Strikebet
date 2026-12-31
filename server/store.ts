import fs from 'fs';
import path from 'path';
import { getMarkupPayConfigStatus } from './paymentGateways.ts';
import { createInitialStore } from './seed.ts';
import { generateId, generateReference, isProductionRuntime } from './security.ts';
import type {
  AppStoreData,
  AuditLogRecord,
  BetHistoryRecord,
  BetRecord,
  BookingCodeRecord,
  CashoutRequestRecord,
  DepositRecord,
  LedgerTransaction,
  LedgerTxType,
  NotificationRecord,
  PlatformSettings,
  PublishedGamesPayload,
  UserRecord,
  WalletRecord,
  WebhookEventRecord,
} from './types.ts';

import { isDatabaseConfigured } from '../src/db/index.ts';
import {
  creditSqlDepositAtomically,
  creditSqlWalletManuallyAtomically,
  findSqlDepositByIdempotencyKey,
  findSqlDepositByRefOrId,
  findSqlUserAndWalletByEmail,
  findSqlUserAndWalletById,
  insertSqlAuditLog,
  insertSqlWebhookEvent,
  loadFreshAdminDataFromSql,
  loadSqlBookingCodes,
  loadSqlPlatformSettings,
  loadSqlPublishedGames,
  loadSqlWalletOverviewForUser,
  loadSqlWinCelebrationAcks,
  loadStoreSnapshotFromSql,
  syncStoreSnapshotToSql,
  upsertSqlBookingCodes,
  upsertSqlDeposit,
  upsertSqlPlatformSettings,
  upsertSqlPublishedGames,
  upsertSqlSettledBetAndPayout,
  upsertSqlUserAndWallet,
  upsertSqlWinCelebrationAck,
} from '../src/db/strikebetRepo.ts';

export class DatabaseNotConfiguredError extends Error {
  status = 503;
  code = 'DATABASE_NOT_CONFIGURED';

  constructor(
    message = 'Persistent PostgreSQL database is required in production. Configure DATABASE_URL (or POSTGRES_URL) in Vercel Environment Variables.'
  ) {
    super(message);
    this.name = 'DatabaseNotConfiguredError';
  }
}

export function assertProductionDatabaseConfigured(): void {
  if (isProductionRuntime() && !isDatabaseConfigured()) {
    throw new DatabaseNotConfiguredError();
  }
}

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

let syncInFlight = false;
let syncPendingSnapshot: AppStoreData | null = null;

function extractPgErrorCode(err: unknown): string {
  let current: unknown = err;
  for (let depth = 0; depth < 6 && current && typeof current === 'object'; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && code) return code;
    current = (current as { cause?: unknown }).cause;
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
    store.paymentProviders = store.paymentProviders.filter(
      (p) => (p.code as string) !== 'PAYSWITCH'
    );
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
    mp.envKeys = [
      'MARKUP_PAY_API_KEY',
      'MARKUP_PAY_API_SECRET',
      'MARKUP_PAY_WEBHOOK_SECRET',
    ];
    mp.notes =
      'Exclusive STRIKEBET deposit gateway (MarkupPay API v1). Credits wallet only after verified payment confirmation.';
    const mpStatus = getMarkupPayConfigStatus();
    if (mpStatus.configured && mpStatus.keyType !== 'TEST') {
      mp.mode = 'LIVE';
    }
  }
  if (store.settings) {
    const explicitProvider = process.env.ACTIVE_FOOTBALL_PROVIDER?.trim().toUpperCase();
    if (explicitProvider === 'HIGHLIGHTLY') {
      store.settings.activeFootballProvider = 'HIGHLIGHTLY';
    } else if (process.env.API_FOOTBALL_KEY?.trim() || explicitProvider === 'API_FOOTBALL') {
      store.settings.activeFootballProvider = 'API_FOOTBALL';
    } else if (!store.settings.activeFootballProvider) {
      store.settings.activeFootballProvider = 'API_FOOTBALL';
    }
    store.settings.useIndependentOdds = true;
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
      .then(async (hydrated) => {
        memoryStore = normalizeStorePolicies(hydrated);
        try {
          const [published, acks, sqlBookingCodes] = await Promise.all([
            loadSqlPublishedGames(),
            loadSqlWinCelebrationAcks(),
            loadSqlBookingCodes(),
          ]);
          if (published) {
            mergePublishedGamesIntoStore(memoryStore, published);
          }
          if (sqlBookingCodes) {
            mergeBookingCodesIntoStore(memoryStore, sqlBookingCodes);
          }
          for (const bet of memoryStore.bets) {
            if (!bet.winCelebratedAt && acks[bet.id]) {
              bet.winCelebratedAt = acks[bet.id];
            }
          }
        } catch (subErr) {
          console.warn(
            '[db] Supplemental published games / win ack / booking codes hydration skipped:',
            subErr instanceof Error ? subErr.message : 'unknown'
          );
        }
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

function drainSyncQueue(): void {
  if (syncInFlight || !syncPendingSnapshot) return;
  const snapshot = syncPendingSnapshot;
  syncPendingSnapshot = null;
  syncInFlight = true;
  syncQueue = syncQueue
    .then(async () => {
      if (!sqlHydrated && Date.now() >= sqlRetryAfterMs) {
        await ensureStoreHydrated();
      }
      await syncStoreSnapshotToSql(snapshot);
    })
    .catch((err) => {
      const code = extractPgErrorCode(err);
      const msg = err instanceof Error ? err.message : 'unknown error';
      console.error(`[db] Background PostgreSQL persistence error (code=${code || 'NONE'}): ${msg}`);
    })
    .finally(() => {
      syncInFlight = false;
      if (syncPendingSnapshot) {
        drainSyncQueue();
      }
    });
}

export function persistStore(): void {
  if (!memoryStore) return;
  const snapshot = memoryStore;
  if (hasSqlEnv()) {
    syncPendingSnapshot = snapshot;
    drainSyncQueue();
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
  assertProductionDatabaseConfigured();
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
      if (isProductionRuntime()) {
        throw new Error(`Persistent database write failed (${code || 'DB_WRITE_ERROR'}).`);
      }
    }
  }
  persistStore();
  return { persistedToSql, sqlError };
}

function mergeDepositIntoStore(store: AppStoreData, dep: DepositRecord): DepositRecord {
  const idx = store.deposits.findIndex((d) => d.id === dep.id || d.reference === dep.reference);
  if (idx >= 0) {
    store.deposits[idx] = dep;
  } else {
    store.deposits.unshift(dep);
  }
  return dep;
}

export async function persistDepositToSql(deposit: DepositRecord): Promise<void> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  mergeDepositIntoStore(store, deposit);
  if (hasSqlEnv()) {
    await upsertSqlDeposit(deposit);
  }
  persistStore();
}

export async function resolveDepositByRefOrId(idOrRef: string): Promise<DepositRecord | null> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    try {
      const fromSql = await findSqlDepositByRefOrId(idOrRef);
      if (fromSql) {
        return mergeDepositIntoStore(store, fromSql);
      }
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error('[payments][db] Live deposit lookup failed:', code || (err instanceof Error ? err.message : 'unknown'));
      if (isProductionRuntime()) throw err;
    }
  }
  return (
    store.deposits.find(
      (d) => d.id === idOrRef || d.reference === idOrRef || d.providerReference === idOrRef
    ) ?? null
  );
}

export async function resolveDepositByIdempotencyKey(key: string): Promise<DepositRecord | null> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    try {
      const fromSql = await findSqlDepositByIdempotencyKey(key);
      if (fromSql) {
        return mergeDepositIntoStore(store, fromSql);
      }
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error('[payments][db] Deposit idempotency lookup failed:', code || (err instanceof Error ? err.message : 'unknown'));
      if (isProductionRuntime()) throw err;
    }
  }
  return store.deposits.find((d) => d.idempotencyKey === key) ?? null;
}

export async function persistWebhookEventToSql(wh: WebhookEventRecord): Promise<void> {
  const store = getStore();
  if (!store.webhookEvents.some((e) => e.id === wh.id)) {
    store.webhookEvents.unshift(wh);
  }
  if (hasSqlEnv()) {
    try {
      await insertSqlWebhookEvent(wh);
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error('[webhooks][db] Webhook event SQL insert failed:', code || (err instanceof Error ? err.message : 'unknown'));
      if (isProductionRuntime()) throw err;
    }
  }
  persistStore();
}

/**
 * Credits a verified deposit atomically in PostgreSQL (and mirrors into memoryStore).
 * Uses DB row locking + unique idempotency_key so a deposit can NEVER be credited twice.
 */
export async function creditDepositAtomicallyToSql(params: {
  deposit: DepositRecord;
  idempotencyKey: string;
  debitAccount: string;
  description: string;
  statusMessage: string;
  providerReference?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<{
  duplicate: boolean;
  deposit: DepositRecord;
  wallet: WalletRecord;
  tx: LedgerTransaction | null;
}> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  const verifiedAt = params.deposit.verifiedAt ?? new Date().toISOString();

  if (hasSqlEnv()) {
    // Ensure the deposit row exists in SQL before atomic credit
    await upsertSqlDeposit(params.deposit);
    const result = await creditSqlDepositAtomically({
      depositId: params.deposit.id,
      depositStatusMessage: params.statusMessage,
      verifiedAt,
      providerReference: params.providerReference ?? params.deposit.providerReference,
      txId: generateId('tx'),
      txReference: generateReference('TXN'),
      idempotencyKey: params.idempotencyKey,
      userId: params.deposit.userId,
      amountGhs: params.deposit.amountGhs,
      debitAccount: params.debitAccount,
      creditAccount: `USER_WALLET:${params.deposit.userId}`,
      description: params.description,
      metadata: params.metadata ?? {},
    });

    const finalDeposit = result.deposit ?? {
      ...params.deposit,
      status: 'VERIFIED' as const,
      statusMessage: params.statusMessage,
      verifiedAt,
    };
    mergeDepositIntoStore(store, finalDeposit);

    const finalWallet = result.wallet ?? getOrCreateWallet(store, params.deposit.userId);
    const wIdx = store.wallets.findIndex((w) => w.userId === finalWallet.userId);
    if (wIdx >= 0) {
      store.wallets[wIdx] = finalWallet;
    } else {
      store.wallets.push(finalWallet);
    }

    if (result.tx && !store.transactions.some((t) => t.id === result.tx!.id)) {
      store.transactions.unshift(result.tx);
    }

    persistStore();
    return {
      duplicate: result.duplicate,
      deposit: finalDeposit,
      wallet: finalWallet,
      tx: result.tx,
    };
  }

  // Non-production local fallback only (production fails closed above via assertProductionDatabaseConfigured)
  const ledger = applyLedgerMutation(store, {
    userId: params.deposit.userId,
    type: 'DEPOSIT',
    amountGhs: params.deposit.amountGhs,
    idempotencyKey: params.idempotencyKey,
    debitAccount: params.debitAccount,
    creditAccount: `USER_WALLET:${params.deposit.userId}`,
    description: params.description,
    metadata: params.metadata ?? {},
  });
  params.deposit.status = 'VERIFIED';
  params.deposit.statusMessage = params.statusMessage;
  params.deposit.verifiedAt = verifiedAt;
  if (params.providerReference) {
    params.deposit.providerReference = params.providerReference;
  }
  mergeDepositIntoStore(store, params.deposit);
  persistStore();
  return {
    duplicate: ledger.duplicate,
    deposit: params.deposit,
    wallet: ledger.wallet,
    tx: ledger.tx,
  };
}

export async function creditWalletManuallyAtomicallyToSql(params: {
  userId: string;
  amountGhs: number;
  idempotencyKey: string;
  debitAccount: string;
  description: string;
  metadata?: Record<string, unknown>;
}): Promise<{
  duplicate: boolean;
  wallet: WalletRecord;
  tx: LedgerTransaction | null;
}> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const result = await creditSqlWalletManuallyAtomically({
      txId: generateId('tx'),
      txReference: generateReference('TXN'),
      idempotencyKey: params.idempotencyKey,
      userId: params.userId,
      amountGhs: params.amountGhs,
      debitAccount: params.debitAccount,
      creditAccount: `USER_WALLET:${params.userId}`,
      description: params.description,
      metadata: params.metadata ?? {},
    });

    const finalWallet = result.wallet ?? getOrCreateWallet(store, params.userId);
    const wIdx = store.wallets.findIndex((w) => w.userId === finalWallet.userId);
    if (wIdx >= 0) {
      store.wallets[wIdx] = finalWallet;
    } else {
      store.wallets.push(finalWallet);
    }

    if (result.tx && !store.transactions.some((t) => t.id === result.tx!.id)) {
      store.transactions.unshift(result.tx);
    }

    persistStore();
    return {
      duplicate: result.duplicate,
      wallet: finalWallet,
      tx: result.tx,
    };
  }

  const ledger = applyLedgerMutation(store, {
    userId: params.userId,
    type: 'ADMIN_ADJUSTMENT',
    amountGhs: params.amountGhs,
    idempotencyKey: params.idempotencyKey,
    debitAccount: params.debitAccount,
    creditAccount: `USER_WALLET:${params.userId}`,
    description: params.description,
    metadata: params.metadata ?? {},
  });
  persistStore();
  return {
    duplicate: ledger.duplicate,
    wallet: ledger.wallet,
    tx: ledger.tx,
  };
}

export async function refreshWalletOverviewFromSql(userId: string): Promise<{
  wallet: WalletRecord;
  deposits: DepositRecord[];
  withdrawals: AppStoreData['withdrawals'];
  transactions: LedgerTransaction[];
}> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    try {
      const fresh = await loadSqlWalletOverviewForUser(userId);
      if (fresh) {
        if (fresh.wallet) {
          const wIdx = store.wallets.findIndex((w) => w.userId === userId);
          if (wIdx >= 0) store.wallets[wIdx] = fresh.wallet;
          else store.wallets.push(fresh.wallet);
        }
        for (const d of fresh.deposits) {
          mergeDepositIntoStore(store, d);
        }
        return {
          wallet: fresh.wallet ?? getOrCreateWallet(store, userId),
          deposits: fresh.deposits,
          withdrawals: fresh.withdrawals,
          transactions: fresh.transactions,
        };
      }
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error('[wallet][db] Fresh wallet overview SQL read failed:', code || (err instanceof Error ? err.message : 'unknown'));
      if (isProductionRuntime()) throw err;
    }
  }
  return {
    wallet: getOrCreateWallet(store, userId),
    deposits: store.deposits.filter((d) => d.userId === userId),
    withdrawals: store.withdrawals.filter((w) => w.userId === userId),
    transactions: store.transactions.filter((t) => t.userId === userId),
  };
}

export async function refreshAdminStoreFromSql(): Promise<AppStoreData> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (!hasSqlEnv()) return store;
  try {
    const fresh = await loadFreshAdminDataFromSql();
    if (fresh) {
      store.users = fresh.users;
      store.wallets = fresh.wallets;
      store.deposits = fresh.deposits;
      store.withdrawals = fresh.withdrawals;
      store.transactions = fresh.transactions;
      store.webhookEvents = fresh.webhookEvents;
      store.bets = fresh.bets;
      store.subAdmins = fresh.subAdmins;
      store.commissions = fresh.commissions;
      store.auditLogs = fresh.auditLogs;
      store.supportTickets = fresh.supportTickets;
      store.loginHistory = fresh.loginHistory;
      if (fresh.settings) {
        store.settings = { ...store.settings, ...fresh.settings };
        normalizeStorePolicies(store);
        lastSettingsSyncAtMs = Date.now();
      }
    }
  } catch (err) {
    const code = extractPgErrorCode(err);
    console.error('[admin][db] Fresh admin SQL read failed:', code || (err instanceof Error ? err.message : 'unknown'));
    if (isProductionRuntime()) throw err;
  }
  return store;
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
    case 'BET_CASHOUT':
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
): AuditLogRecord {
  const entry: AuditLogRecord = {
    id: generateId('aud'),
    actorUserId: actor?.id ?? null,
    actorEmail: actor?.email ?? 'SYSTEM',
    action,
    targetType,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  };
  store.auditLogs.unshift(entry);
  if (hasSqlEnv()) {
    void insertSqlAuditLog(entry).catch((err) => {
      console.warn('[audit][db] Background audit log write failed:', err instanceof Error ? err.message : 'unknown');
    });
  }
  return entry;
}

export async function persistAuditLogToSql(
  store: AppStoreData,
  actor: UserRecord | null,
  action: string,
  targetType: string,
  targetId: string | null,
  details: string
): Promise<AuditLogRecord> {
  assertProductionDatabaseConfigured();
  const entry: AuditLogRecord = {
    id: generateId('aud'),
    actorUserId: actor?.id ?? null,
    actorEmail: actor?.email ?? 'SYSTEM',
    action,
    targetType,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  };
  store.auditLogs.unshift(entry);
  if (hasSqlEnv()) {
    await insertSqlAuditLog(entry);
  }
  return entry;
}

let lastSettingsSyncAtMs = 0;
const SETTINGS_SYNC_TTL_MS = 2_500;

export async function refreshPlatformSettingsFromSql(force = false): Promise<PlatformSettings> {
  const store = getStore();
  if (!hasSqlEnv()) return store.settings;
  const now = Date.now();
  if (!force && now - lastSettingsSyncAtMs < SETTINGS_SYNC_TTL_MS) {
    return store.settings;
  }
  try {
    const sqlSettings = await loadSqlPlatformSettings();
    if (sqlSettings) {
      store.settings = { ...store.settings, ...sqlSettings };
      normalizeStorePolicies(store);
    }
    lastSettingsSyncAtMs = Date.now();
  } catch (err) {
    const code = extractPgErrorCode(err);
    console.warn(
      '[settings][db] Fresh platform settings read failed:',
      code || (err instanceof Error ? err.message : 'unknown')
    );
  }
  return store.settings;
}

export async function persistSettingsToSql(settings: PlatformSettings): Promise<void> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  store.settings = { ...store.settings, ...settings };
  if (hasSqlEnv()) {
    await upsertSqlPlatformSettings(store.settings);
    lastSettingsSyncAtMs = Date.now();
  }
}

function mergePublishedGamesIntoStore(
  store: AppStoreData,
  payload: PublishedGamesPayload
): void {
  const pubLeagueIds = new Set(payload.leagues.map((l) => l.id));
  const pubTeamIds = new Set(payload.teams.map((t) => t.id));

  store.leagues = [
    ...payload.leagues,
    ...store.leagues.filter((l) => l.provider !== 'ADMIN_PUBLISHED' && !pubLeagueIds.has(l.id)),
  ];
  store.teams = [
    ...payload.teams,
    ...store.teams.filter((t) => t.provider !== 'ADMIN_PUBLISHED' && !pubTeamIds.has(t.id)),
  ];
  store.fixtures = [
    ...payload.fixtures,
    ...store.fixtures.filter((f) => f.provider !== 'ADMIN_PUBLISHED'),
  ];
}

let lastPublishedGamesSyncAtMs = 0;
const PUBLISHED_GAMES_SYNC_TTL_MS = 2_500;

export async function refreshPublishedGamesFromSql(force = false): Promise<void> {
  const store = getStore();
  if (!hasSqlEnv()) return;
  const now = Date.now();
  if (!force && now - lastPublishedGamesSyncAtMs < PUBLISHED_GAMES_SYNC_TTL_MS) {
    return;
  }
  try {
    const payload = await loadSqlPublishedGames();
    if (payload) {
      mergePublishedGamesIntoStore(store, payload);
    }
    lastPublishedGamesSyncAtMs = Date.now();
  } catch (err) {
    const code = extractPgErrorCode(err);
    console.warn(
      '[published-games][db] Fresh published games read failed:',
      code || (err instanceof Error ? err.message : 'unknown')
    );
  }
}

export async function persistPublishedGamesToSql(): Promise<void> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  const pubFixtures = store.fixtures.filter((f) => f.provider === 'ADMIN_PUBLISHED');
  const referencedLeagueIds = new Set(pubFixtures.map((f) => f.leagueId));
  const referencedTeamIds = new Set(
    pubFixtures.flatMap((f) => [f.homeTeamId, f.awayTeamId])
  );
  const payload: PublishedGamesPayload = {
    leagues: store.leagues.filter(
      (l) => l.provider === 'ADMIN_PUBLISHED' || referencedLeagueIds.has(l.id)
    ),
    teams: store.teams.filter(
      (t) => t.provider === 'ADMIN_PUBLISHED' || referencedTeamIds.has(t.id)
    ),
    fixtures: pubFixtures,
  };
  if (hasSqlEnv()) {
    await upsertSqlPublishedGames(payload);
    lastPublishedGamesSyncAtMs = Date.now();
  }
  persistStore();
}

function mergeBookingCodesIntoStore(store: AppStoreData, remoteCodes: BookingCodeRecord[]): void {
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
  const byCode = new Map<string, BookingCodeRecord>();
  for (const item of remoteCodes) {
    if (item && typeof item.code === 'string') {
      byCode.set(item.code.toUpperCase(), item);
    }
  }
  for (const local of store.bookingCodes) {
    if (local && typeof local.code === 'string') {
      const key = local.code.toUpperCase();
      if (!byCode.has(key)) {
        byCode.set(key, local);
      }
    }
  }
  store.bookingCodes = Array.from(byCode.values())
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 500);
}

let lastBookingCodesSyncAtMs = 0;
export async function refreshBookingCodesFromSql(force = false): Promise<void> {
  const store = getStore();
  if (!hasSqlEnv()) return;
  if (!force && Date.now() - lastBookingCodesSyncAtMs < 2_500) return;
  try {
    const remote = await loadSqlBookingCodes();
    if (remote) {
      mergeBookingCodesIntoStore(store, remote);
    }
    lastBookingCodesSyncAtMs = Date.now();
  } catch (err) {
    const code = extractPgErrorCode(err);
    console.warn(
      '[bookings][db] Fresh booking codes read failed:',
      code || (err instanceof Error ? err.message : 'unknown')
    );
  }
}

export async function persistBookingCodesToSql(): Promise<void> {
  const store = getStore();
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
  if (hasSqlEnv()) {
    try {
      await upsertSqlBookingCodes(store.bookingCodes);
      lastBookingCodesSyncAtMs = Date.now();
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error(
        `[bookings][db] Booking codes SQL upsert failed (code=${code || 'NONE'}):`,
        err instanceof Error ? err.message : 'unknown'
      );
      if (isProductionRuntime()) throw err;
    }
  }
  persistStore();
}

export async function persistSettledBetToSql(
  bet: BetRecord,
  wallet: WalletRecord,
  tx?: LedgerTransaction | null,
  historyEntry?: BetHistoryRecord | null,
  cashoutRequest?: CashoutRequestRecord | null
): Promise<void> {
  if (hasSqlEnv()) {
    try {
      await upsertSqlSettledBetAndPayout(bet, wallet, tx, historyEntry, cashoutRequest);
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error(
        `[bets][db] Targeted settled bet/wallet SQL upsert failed (code=${code || 'NONE'}):`,
        err instanceof Error ? err.message : 'unknown'
      );
      if (isProductionRuntime()) throw err;
    }
  }
  persistStore();
}

let lastWinAckSyncAtMs = 0;
export async function syncWinCelebrationAcksFromSql(force = false): Promise<void> {
  const store = getStore();
  if (!hasSqlEnv()) return;
  if (!force && Date.now() - lastWinAckSyncAtMs < 3_000) return;
  try {
    const acks = await loadSqlWinCelebrationAcks();
    for (const bet of store.bets) {
      if (!bet.winCelebratedAt && acks[bet.id]) {
        bet.winCelebratedAt = acks[bet.id];
      }
    }
    lastWinAckSyncAtMs = Date.now();
  } catch (err) {
    console.warn(
      '[bets][db] Win celebration ack read failed:',
      err instanceof Error ? err.message : 'unknown'
    );
  }
}

export async function persistWinCelebrationAckToSql(betId: string, ackAt: string): Promise<void> {
  if (hasSqlEnv()) {
    await upsertSqlWinCelebrationAck(betId, ackAt);
    lastWinAckSyncAtMs = Date.now();
  }
  persistStore();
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
