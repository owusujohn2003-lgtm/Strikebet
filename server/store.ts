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
  CashoutTransactionRecord,
  CommissionRecord,
  DepositRecord,
  FinancialSecurityAlertRecord,
  LedgerTransaction,
  LedgerTxStatus,
  LedgerTxType,
  NotificationRecord,
  PlatformSettings,
  PublishedGamesPayload,
  SubAdminRecord,
  UserRecord,
  WalletRecord,
  WebhookEventRecord,
  WithdrawalRecord,
  WithdrawalRestrictionHistoryRecord,
  WithdrawalRestrictionRecord,
} from './types.ts';

import { isDatabaseConfigured } from '../src/db/index.ts';
import {
  adjustSqlWalletAtomically,
  cashoutSqlBetAtomically,
  createSqlAdminInstantWithdrawalAtomically,
  createSqlWithdrawalHoldAtomically,
  decideSqlWithdrawalAtomically,
  insertSqlSecurityAlert,
  loadSqlFinancialReconciliation,
  loadSqlSecurityAlerts,
  placeSqlBetAtomically,
  resolveSqlSecurityAlert,
  settleSqlBetAtomically,
  type AdminWalletAction,
  type AtomicAdminWalletAdjustInput,
  type AtomicAdminWalletAdjustResult,
  type AtomicCashoutInput,
  type AtomicCashoutResult,
  type AtomicPlaceBetInput,
  type AtomicPlaceBetResult,
  type AtomicSettleBetInput,
  type AtomicSettleBetResult,
  type SqlReconciliationSummary,
} from '../src/db/financialEngine.ts';
import {
  creditSqlDepositAtomically,
  creditSqlWalletManuallyAtomically,
  findSqlDepositByIdempotencyKey,
  findSqlDepositByRefOrId,
  findSqlUserAndWalletByEmail,
  findSqlUserAndWalletById,
  insertSqlAuditLog,
  insertSqlWebhookEvent,
  loadAllSqlWithdrawalRestrictions,
  loadFreshAdminDataFromSql,
  loadSqlBookingCodes,
  loadSqlPlatformSettings,
  loadSqlPublishedGames,
  loadSqlUserBetsAndWallet,
  loadSqlWalletOverviewForUser,
  loadSqlWinCelebrationAcks,
  loadSqlWithdrawalRestrictionByUserId,
  loadSqlWithdrawalRestrictionHistory,
  loadStoreSnapshotFromSql,
  saveSqlWithdrawalRestrictionAtomically,
  syncStoreSnapshotToSql,
  upsertSqlBookingCodes,
  upsertSqlCommission,
  upsertSqlDeposit,
  upsertSqlPlatformSettings,
  upsertSqlPublishedGames,
  upsertSqlSettledBetAndPayout,
  upsertSqlSubAdmin,
  upsertSqlUserAndWallet,
  upsertSqlWinCelebrationAck,
} from '../src/db/strikebetRepo.ts';

export type {
  AdminWalletAction,
  AtomicAdminWalletAdjustInput,
  AtomicAdminWalletAdjustResult,
  AtomicCashoutInput,
  AtomicCashoutResult,
  AtomicPlaceBetInput,
  AtomicPlaceBetResult,
  AtomicSettleBetInput,
  AtomicSettleBetResult,
  SqlReconciliationSummary,
};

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
    if (explicitProvider === 'API_FOOTBALL') {
      store.settings.activeFootballProvider = 'API_FOOTBALL';
    } else if (explicitProvider === 'HIGHLIGHTLY') {
      store.settings.activeFootballProvider = 'HIGHLIGHTLY';
    } else if (process.env.HIGHLIGHTLY_API_KEY?.trim()) {
      store.settings.activeFootballProvider = 'HIGHLIGHTLY';
    } else if (process.env.API_FOOTBALL_KEY?.trim()) {
      store.settings.activeFootballProvider = 'API_FOOTBALL';
    } else if (!store.settings.activeFootballProvider) {
      store.settings.activeFootballProvider = 'HIGHLIGHTLY';
    }
    store.settings.useIndependentOdds = true;
  }
  if (!Array.isArray(store.betSlips)) store.betSlips = [];
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
  if (!Array.isArray(store.betHistory)) store.betHistory = [];
  if (!Array.isArray(store.cashoutRequests)) store.cashoutRequests = [];
  if (!Array.isArray(store.securityAlerts)) store.securityAlerts = [];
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
      userFreshReadAtMs.set(user.id, Date.now());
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

export async function persistSubAdminToSql(subAdmin: SubAdminRecord): Promise<void> {
  assertProductionDatabaseConfigured();
  if (hasSqlEnv()) {
    try {
      await upsertSqlSubAdmin(subAdmin);
      userFreshReadAtMs.set(subAdmin.userId, Date.now());
    } catch (err) {
      const code = extractPgErrorCode(err);
      const msg = err instanceof Error ? err.message : 'unknown';
      console.error(`[admin][db] Sub-admin SQL upsert failed (code=${code || 'NONE'}): ${msg}`);
      if (isProductionRuntime()) {
        throw new Error(`Persistent sub-admin write failed (${code || 'DB_WRITE_ERROR'}).`);
      }
    }
  }
  persistStore();
}

export async function persistCommissionToSql(commission: CommissionRecord): Promise<void> {
  assertProductionDatabaseConfigured();
  if (hasSqlEnv()) {
    try {
      await upsertSqlCommission(commission);
    } catch (err) {
      const code = extractPgErrorCode(err);
      const msg = err instanceof Error ? err.message : 'unknown';
      console.error(`[sales][db] Commission SQL upsert failed (code=${code || 'NONE'}): ${msg}`);
    }
  }
  persistStore();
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

export async function refreshUserBetsAndWalletFromSql(userId: string): Promise<void> {
  assertProductionDatabaseConfigured();
  if (!hasSqlEnv()) return;
  const store = getStore();
  try {
    const fresh = await loadSqlUserBetsAndWallet(userId);
    if (!fresh) return;
    if (fresh.wallet) {
      syncWalletIntoStore(store, fresh.wallet);
    }
    if (fresh.bets.length > 0) {
      const existingById = new Map(store.bets.map((b) => [b.id, b]));
      for (const incoming of fresh.bets) {
        const prev = existingById.get(incoming.id);
        if (prev) {
          // Preserve winCelebratedAt / systemType / originalCombinedOdds if present in memory
          const merged: BetRecord = {
            ...prev,
            ...incoming,
            winCelebratedAt: prev.winCelebratedAt ?? incoming.winCelebratedAt ?? null,
            systemType: prev.systemType ?? incoming.systemType ?? null,
            unitStakeGhs: prev.unitStakeGhs ?? incoming.unitStakeGhs ?? null,
            combinationCount: prev.combinationCount ?? incoming.combinationCount ?? null,
          };
          const idx = store.bets.findIndex((b) => b.id === incoming.id);
          if (idx >= 0) store.bets[idx] = merged;
        } else {
          store.bets.push(incoming);
        }
      }
      store.bets.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    }
  } catch (err) {
    const code = extractPgErrorCode(err);
    console.error(
      '[bets][db] Fresh user bets/wallet SQL read failed:',
      code || (err instanceof Error ? err.message : 'unknown')
    );
  }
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

const userFreshReadAtMs = new Map<string, number>();
const USER_SQL_FRESH_TTL_MS = 5_000;

function mergeResolvedUser(
  store: AppStoreData,
  resolved: { user: UserRecord; wallet: WalletRecord | null; subAdmin?: SubAdminRecord | null }
): UserRecord {
  if (resolved.subAdmin && resolved.subAdmin.status === 'ACTIVE' && resolved.user.role === 'USER') {
    resolved.user.role = 'SUB_ADMIN';
  }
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
  if (resolved.subAdmin) {
    const saIdx = store.subAdmins.findIndex((s) => s.userId === resolved.subAdmin!.userId);
    if (saIdx >= 0) {
      store.subAdmins[saIdx] = resolved.subAdmin;
    } else {
      store.subAdmins.unshift(resolved.subAdmin);
    }
  }
  userFreshReadAtMs.set(resolved.user.id, Date.now());
  return resolved.user;
}

/**
 * Resolves a user by ID. When PostgreSQL is configured, refreshes from SQL if the
 * caller requests authoritative freshness (`preferFreshSql`) or the cached copy is
 * older than 5 seconds so role promotions (e.g. USER -> SUB_ADMIN) are permanent
 * and immediately visible across every serverless container.
 */
export async function resolveUserById(
  userId: string,
  options?: { preferFreshSql?: boolean }
): Promise<UserRecord | null> {
  const store = getStore();
  const cached = store.users.find((u) => u.id === userId) ?? null;
  const lastReadAt = userFreshReadAtMs.get(userId) ?? 0;
  const isFreshEnough = cached && Date.now() - lastReadAt <= USER_SQL_FRESH_TTL_MS;

  if (!hasSqlEnv() || (!options?.preferFreshSql && isFreshEnough)) {
    return cached;
  }

  try {
    const resolved = await findSqlUserAndWalletById(userId);
    if (resolved) {
      return mergeResolvedUser(store, resolved);
    }
    return cached;
  } catch (err) {
    console.error(
      '[auth][db] Live user lookup by ID failed:',
      extractPgErrorCode(err) || (err instanceof Error ? err.message : 'unknown')
    );
    return cached;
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
  userEmail?: string | null;
  type: LedgerTxType;
  status?: LedgerTxStatus;
  direction?: 'CREDIT' | 'DEBIT';
  relatedBetId?: string | null;
  adminId?: string | null;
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
  let direction: 'CREDIT' | 'DEBIT' = params.direction ?? 'CREDIT';

  switch (params.type) {
    case 'DEPOSIT':
      direction = 'CREDIT';
      after = roundMoney(before + amount);
      wallet.totalDeposits = roundMoney(wallet.totalDeposits + amount);
      break;
    case 'WITHDRAWAL_HOLD':
      direction = 'DEBIT';
      if (before < amount) throw new Error('Insufficient available balance.');
      after = roundMoney(before - amount);
      wallet.pendingBalance = roundMoney(wallet.pendingBalance + amount);
      break;
    case 'WITHDRAWAL_RELEASE':
      direction = 'CREDIT';
      wallet.pendingBalance = roundMoney(Math.max(0, wallet.pendingBalance - amount));
      after = roundMoney(before + amount);
      break;
    case 'WITHDRAWAL_PAID':
      direction = 'DEBIT';
      wallet.pendingBalance = roundMoney(Math.max(0, wallet.pendingBalance - amount));
      wallet.totalWithdrawals = roundMoney(wallet.totalWithdrawals + amount);
      after = before;
      break;
    case 'BET_STAKE':
      direction = 'DEBIT';
      if (before < amount) throw new Error('Insufficient available balance for stake.');
      after = roundMoney(before - amount);
      wallet.totalStakes = roundMoney(wallet.totalStakes + amount);
      break;
    case 'BET_WIN':
    case 'BET_CASHOUT':
      direction = 'CREDIT';
      after = roundMoney(before + amount);
      wallet.totalWinnings = roundMoney(wallet.totalWinnings + amount);
      break;
    case 'BET_REFUND':
      direction = 'CREDIT';
      after = roundMoney(before + amount);
      wallet.totalStakes = roundMoney(Math.max(0, wallet.totalStakes - amount));
      break;
    case 'COMMISSION_CREDIT':
    case 'PROMOTIONAL_CREDIT':
      direction = 'CREDIT';
      after = roundMoney(before + amount);
      break;
    case 'ADMIN_ADJUSTMENT':
    case 'REVERSAL':
      if (direction === 'DEBIT') {
        if (before < amount) throw new Error('Insufficient available balance for debit adjustment.');
        after = roundMoney(before - amount);
      } else {
        after = roundMoney(before + amount);
      }
      break;
  }

  if (after < 0) {
    throw new Error('Wallet balance cannot be negative.');
  }

  wallet.availableBalance = after;
  wallet.updatedAt = new Date().toISOString();

  const resolvedUserEmail =
    params.userEmail ??
    store.users.find((u) => u.id === params.userId)?.email ??
    null;

  const tx: LedgerTransaction = {
    id: generateId('tx'),
    reference: generateReference('TXN'),
    idempotencyKey: params.idempotencyKey,
    userId: params.userId,
    userEmail: resolvedUserEmail,
    type: params.type,
    status: params.status ?? 'COMPLETED',
    direction,
    relatedBetId: params.relatedBetId ?? null,
    adminId: params.adminId ?? null,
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

export function syncWalletIntoStore(store: AppStoreData, wallet: WalletRecord | null): WalletRecord | null {
  if (!wallet) return null;
  const idx = store.wallets.findIndex((w) => w.userId === wallet.userId);
  if (idx >= 0) {
    store.wallets[idx] = wallet;
  } else {
    store.wallets.push(wallet);
  }
  return wallet;
}

export function syncTransactionIntoStore(
  store: AppStoreData,
  tx: LedgerTransaction | null
): LedgerTransaction | null {
  if (!tx) return null;
  if (!store.transactions.some((existing) => existing.id === tx.id || existing.idempotencyKey === tx.idempotencyKey)) {
    store.transactions.unshift(tx);
  }
  return tx;
}

export async function placeBetAtomicallyToSql(params: {
  bet: BetRecord;
  userEmail: string;
  txDescription: string;
  txMetadata: Record<string, unknown>;
}): Promise<AtomicPlaceBetResult> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await placeSqlBetAtomically({
      bet: params.bet,
      userEmail: params.userEmail,
      txId: generateId('tx'),
      txReference: generateReference('TXN'),
      txDescription: params.txDescription,
      txMetadata: params.txMetadata,
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }

  // Non-production local fallback
  const existingBet = store.bets.find((b) => b.idempotencyKey === params.bet.idempotencyKey);
  if (existingBet) {
    return {
      ok: true,
      duplicate: true,
      existingBetId: existingBet.id,
      wallet: getOrCreateWallet(store, params.bet.userId),
      tx: store.transactions.find((t) => t.idempotencyKey === `bet_stake:${params.bet.idempotencyKey}`) ?? null,
    };
  }
  const wallet = getOrCreateWallet(store, params.bet.userId);
  if (wallet.availableBalance < params.bet.stakeGhs) {
    return {
      ok: false,
      duplicate: false,
      code: 'INSUFFICIENT_BALANCE',
      error: `Insufficient available balance (GH₵${wallet.availableBalance.toFixed(2)} available).`,
      availableBalanceGhs: wallet.availableBalance,
      wallet,
      tx: null,
    };
  }
  const ledger = applyLedgerMutation(store, {
    userId: params.bet.userId,
    userEmail: params.userEmail,
    type: 'BET_STAKE',
    direction: 'DEBIT',
    status: 'COMPLETED',
    relatedBetId: params.bet.id,
    amountGhs: params.bet.stakeGhs,
    idempotencyKey: `bet_stake:${params.bet.idempotencyKey}`,
    debitAccount: `USER_WALLET:${params.bet.userId}`,
    creditAccount: 'HOUSE_RISK_POOL',
    description: params.txDescription,
    metadata: params.txMetadata,
  });
  return {
    ok: true,
    duplicate: false,
    wallet: ledger.wallet,
    tx: ledger.tx,
  };
}

export async function settleBetAtomicallyToSql(params: {
  bet: BetRecord;
  outcome: 'WON' | 'LOST' | 'VOID' | 'CANCELLED';
  payoutPesewas: number;
  userEmail: string;
  adminId: string | null;
  reason: string;
  historyEntry?: BetHistoryRecord | null;
}): Promise<AtomicSettleBetResult> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await settleSqlBetAtomically({
      ...params,
      txId: generateId('tx'),
      txReference: generateReference('TXN'),
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }

  // Non-production local fallback
  const payoutGhs = Math.round(params.payoutPesewas) / 100;
  let tx: LedgerTransaction | null = null;
  let wallet = getOrCreateWallet(store, params.bet.userId);
  if (params.outcome === 'WON' && payoutGhs > 0) {
    const ledger = applyLedgerMutation(store, {
      userId: params.bet.userId,
      userEmail: params.userEmail,
      type: 'BET_WIN',
      direction: 'CREDIT',
      status: 'COMPLETED',
      relatedBetId: params.bet.id,
      adminId: params.adminId,
      amountGhs: payoutGhs,
      idempotencyKey: `bet_win:${params.bet.id}`,
      debitAccount: 'HOUSE_PAYOUT_POOL',
      creditAccount: `USER_WALLET:${params.bet.userId}`,
      description: `Winning payout · Ticket ${params.bet.reference}`,
      metadata: { betId: params.bet.id, reference: params.bet.reference, reason: params.reason },
    });
    wallet = ledger.wallet;
    tx = ledger.tx;
  } else if ((params.outcome === 'VOID' || params.outcome === 'CANCELLED') && payoutGhs > 0) {
    const ledger = applyLedgerMutation(store, {
      userId: params.bet.userId,
      userEmail: params.userEmail,
      type: 'BET_REFUND',
      direction: 'CREDIT',
      status: 'COMPLETED',
      relatedBetId: params.bet.id,
      adminId: params.adminId,
      amountGhs: payoutGhs,
      idempotencyKey: `bet_refund:${params.bet.id}`,
      debitAccount: 'HOUSE_RISK_POOL',
      creditAccount: `USER_WALLET:${params.bet.userId}`,
      description: `${params.outcome === 'CANCELLED' ? 'Cancelled' : 'Void'} stake refund · Ticket ${params.bet.reference}`,
      metadata: { betId: params.bet.id, reference: params.bet.reference, reason: params.reason },
    });
    wallet = ledger.wallet;
    tx = ledger.tx;
  }
  return {
    alreadySettled: false,
    currentStatus: params.outcome,
    creditedGhs: params.outcome === 'LOST' ? 0 : payoutGhs,
    wallet,
    tx,
  };
}

export async function cashoutBetAtomicallyToSql(params: {
  bet: BetRecord;
  userEmail: string;
  cashoutTx: CashoutTransactionRecord;
  cashoutRequest: CashoutRequestRecord;
  historyEntry?: BetHistoryRecord | null;
  description: string;
  metadata: Record<string, unknown>;
}): Promise<AtomicCashoutResult> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await cashoutSqlBetAtomically({
      ...params,
      txId: generateId('tx'),
      txReference: generateReference('TXN'),
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }

  const ledger = applyLedgerMutation(store, {
    userId: params.bet.userId,
    userEmail: params.userEmail,
    type: 'BET_CASHOUT',
    direction: 'CREDIT',
    status: 'COMPLETED',
    relatedBetId: params.bet.id,
    amountGhs: params.cashoutTx.amountGhs,
    idempotencyKey: params.cashoutTx.idempotencyKey,
    debitAccount: 'HOUSE_PAYOUT_POOL',
    creditAccount: `USER_WALLET:${params.bet.userId}`,
    description: params.description,
    metadata: params.metadata,
  });
  return {
    alreadySettled: false,
    wallet: ledger.wallet,
    tx: ledger.tx,
  };
}

export async function adjustWalletAtomicallyToSql(
  params: Omit<AtomicAdminWalletAdjustInput, 'txId' | 'txReference'>
): Promise<AtomicAdminWalletAdjustResult> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await adjustSqlWalletAtomically({
      ...params,
      txId: generateId('tx'),
      txReference: generateReference('ADJ'),
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }

  // Non-production local fallback
  const wallet = getOrCreateWallet(store, params.targetUserId);
  const before = roundMoney(wallet.availableBalance);
  let targetAfter = before;
  let direction: 'CREDIT' | 'DEBIT' = 'CREDIT';
  let txType: LedgerTxType = 'ADMIN_ADJUSTMENT';

  if (params.action === 'CLEAR') {
    if (before <= 0) {
      return {
        ok: false,
        duplicate: false,
        code: 'ALREADY_ZERO',
        error: 'Account available balance is already GH₵0.00.',
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null,
      };
    }
    targetAfter = 0;
    direction = 'DEBIT';
  } else if (params.action === 'ADD' || params.action === 'PROMOTIONAL_CREDIT') {
    const amt = roundMoney(Number(params.amountGhs ?? 0));
    if (amt <= 0) {
      return {
        ok: false,
        duplicate: false,
        code: 'INVALID_AMOUNT',
        error: 'Amount must be greater than GH₵0.00.',
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null,
      };
    }
    targetAfter = roundMoney(before + amt);
    direction = 'CREDIT';
    txType = params.action === 'PROMOTIONAL_CREDIT' ? 'PROMOTIONAL_CREDIT' : 'ADMIN_ADJUSTMENT';
  } else if (params.action === 'DEDUCT') {
    const amt = roundMoney(Number(params.amountGhs ?? 0));
    if (amt <= 0) {
      return {
        ok: false,
        duplicate: false,
        code: 'INVALID_AMOUNT',
        error: 'Amount must be greater than GH₵0.00.',
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null,
      };
    }
    if (before < amt) {
      return {
        ok: false,
        duplicate: false,
        code: 'INSUFFICIENT_BALANCE',
        error: `Cannot deduct GH₵${amt.toFixed(2)} from GH₵${before.toFixed(2)} available balance.`,
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null,
      };
    }
    targetAfter = roundMoney(before - amt);
    direction = 'DEBIT';
  } else if (params.action === 'SET') {
    const nextBal = roundMoney(Number(params.targetBalanceGhs ?? -1));
    if (!Number.isFinite(nextBal) || nextBal < 0) {
      return {
        ok: false,
        duplicate: false,
        code: 'NEGATIVE_BALANCE',
        error: 'Target balance cannot be negative.',
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null,
      };
    }
    if (nextBal === before) {
      return {
        ok: false,
        duplicate: false,
        code: 'NO_CHANGE',
        error: `Wallet balance is already GH₵${before.toFixed(2)}.`,
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null,
      };
    }
    targetAfter = nextBal;
    direction = nextBal > before ? 'CREDIT' : 'DEBIT';
  } else if (params.action === 'REVERSAL') {
    const amt = roundMoney(Number(params.amountGhs ?? 0));
    if (amt <= 0) {
      return {
        ok: false,
        duplicate: false,
        code: 'INVALID_AMOUNT',
        error: 'Reversal amount must be greater than GH₵0.00.',
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null,
      };
    }
    direction = params.reversalDirection ?? 'DEBIT';
    txType = 'REVERSAL';
    if (direction === 'DEBIT') {
      if (before < amt) {
        return {
          ok: false,
          duplicate: false,
          code: 'INSUFFICIENT_BALANCE',
          error: `Cannot reverse-debit GH₵${amt.toFixed(2)} from GH₵${before.toFixed(2)}.`,
          previousBalanceGhs: before,
          newBalanceGhs: before,
          deltaGhs: 0,
          wallet,
          tx: null,
        };
      }
      targetAfter = roundMoney(before - amt);
    } else {
      targetAfter = roundMoney(before + amt);
    }
  }

  const absDelta = roundMoney(Math.abs(targetAfter - before));
  const ledger = applyLedgerMutation(store, {
    userId: params.targetUserId,
    userEmail: params.targetEmail,
    type: txType,
    direction,
    status: 'COMPLETED',
    relatedBetId: params.relatedBetId ?? null,
    adminId: params.adminUserId,
    amountGhs: absDelta,
    idempotencyKey: params.idempotencyKey,
    debitAccount: direction === 'DEBIT' ? `USER_WALLET:${params.targetUserId}` : `ADMIN_TREASURY:${params.adminEmail}`,
    creditAccount: direction === 'CREDIT' ? `USER_WALLET:${params.targetUserId}` : `ADMIN_TREASURY:${params.adminEmail}`,
    description: `Admin ${params.action} (${params.reason})`,
    metadata: {
      action: params.action,
      reason: params.reason,
      adminId: params.adminUserId,
      adminEmail: params.adminEmail,
      targetEmail: params.targetEmail,
    },
  });
  return {
    ok: true,
    duplicate: ledger.duplicate,
    previousBalanceGhs: before,
    newBalanceGhs: ledger.wallet.availableBalance,
    deltaGhs: roundMoney(ledger.wallet.availableBalance - before),
    wallet: ledger.wallet,
    tx: ledger.tx,
  };
}

export async function createWithdrawalHoldAtomicallyToSql(params: {
  withdrawal: WithdrawalRecord;
  userEmail: string;
  idempotencyKey: string;
}): Promise<{
  ok: boolean;
  duplicate: boolean;
  code?: 'INSUFFICIENT_BALANCE';
  error?: string;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await createSqlWithdrawalHoldAtomically({
      ...params,
      txId: generateId('tx'),
      txReference: generateReference('TXN'),
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }

  const wallet = getOrCreateWallet(store, params.withdrawal.userId);
  if (wallet.availableBalance < params.withdrawal.amountGhs) {
    return {
      ok: false,
      duplicate: false,
      code: 'INSUFFICIENT_BALANCE',
      error: `Insufficient available balance (GH₵${wallet.availableBalance.toFixed(2)} available).`,
      wallet,
      tx: null,
    };
  }
  const ledger = applyLedgerMutation(store, {
    userId: params.withdrawal.userId,
    userEmail: params.userEmail,
    type: 'WITHDRAWAL_HOLD',
    direction: 'DEBIT',
    status: 'PENDING',
    amountGhs: params.withdrawal.amountGhs,
    idempotencyKey: params.idempotencyKey,
    debitAccount: `USER_WALLET:${params.withdrawal.userId}`,
    creditAccount: 'WITHDRAWAL_ESCROW',
    description: `Withdrawal hold pending review · ${params.withdrawal.reference}`,
    metadata: { withdrawalId: params.withdrawal.id, reference: params.withdrawal.reference },
  });
  return { ok: true, duplicate: ledger.duplicate, wallet: ledger.wallet, tx: ledger.tx };
}

export async function createAdminInstantWithdrawalAtomicallyToSql(params: {
  withdrawal: WithdrawalRecord;
  userEmail: string;
  idempotencyKey: string;
}): Promise<{
  ok: boolean;
  duplicate: boolean;
  code?: 'INSUFFICIENT_BALANCE';
  error?: string;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await createSqlAdminInstantWithdrawalAtomically({
      ...params,
      txId: generateId('tx'),
      txReference: generateReference('TXN'),
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }

  const wallet = getOrCreateWallet(store, params.withdrawal.userId);
  if (wallet.availableBalance < params.withdrawal.amountGhs) {
    return {
      ok: false,
      duplicate: false,
      code: 'INSUFFICIENT_BALANCE',
      error: `Insufficient available balance (GH₵${wallet.availableBalance.toFixed(2)} available).`,
      wallet,
      tx: null,
    };
  }
  const existingTx = store.transactions.find((t) => t.idempotencyKey === params.idempotencyKey);
  if (existingTx) {
    return { ok: true, duplicate: true, wallet, tx: existingTx };
  }
  const before = wallet.availableBalance;
  wallet.availableBalance = roundMoney(wallet.availableBalance - params.withdrawal.amountGhs);
  wallet.totalWithdrawals = roundMoney(wallet.totalWithdrawals + params.withdrawal.amountGhs);
  wallet.updatedAt = new Date().toISOString();
  const tx: LedgerTransaction = {
    id: generateId('tx'),
    reference: generateReference('TXN'),
    idempotencyKey: params.idempotencyKey,
    userId: params.withdrawal.userId,
    userEmail: params.userEmail,
    type: 'WITHDRAWAL_PAID',
    status: 'COMPLETED',
    direction: 'DEBIT',
    relatedBetId: null,
    adminId: params.withdrawal.userId,
    debitAccount: `USER_WALLET:${params.withdrawal.userId}`,
    creditAccount: `EXTERNAL_PAYOUT:${params.withdrawal.providerCode}`,
    amountGhs: params.withdrawal.amountGhs,
    balanceBeforeGhs: before,
    balanceAfterGhs: wallet.availableBalance,
    description: `Instant admin withdrawal completed · ${params.withdrawal.reference}`,
    metadata: {
      withdrawalId: params.withdrawal.id,
      withdrawalReference: params.withdrawal.reference,
      providerCode: params.withdrawal.providerCode,
      instantAdminWithdrawal: true,
    },
    createdAt: new Date().toISOString(),
  };
  store.transactions.unshift(tx);
  return { ok: true, duplicate: false, wallet, tx };
}

export async function decideWithdrawalAtomicallyToSql(params: {
  withdrawal: WithdrawalRecord;
  decision: 'APPROVE' | 'REJECT';
  userEmail: string;
  adminId: string;
  adminEmail: string;
  note: string | null;
}): Promise<{
  alreadyReviewed: boolean;
  wallet: WalletRecord | null;
  tx: LedgerTransaction | null;
}> {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await decideSqlWithdrawalAtomically({
      ...params,
      txId: generateId('tx'),
      txReference: generateReference('TXN'),
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }

  if (params.withdrawal.status !== 'PENDING_REVIEW') {
    return {
      alreadyReviewed: true,
      wallet: getOrCreateWallet(store, params.withdrawal.userId),
      tx: null,
    };
  }
  const ledger = applyLedgerMutation(store, {
    userId: params.withdrawal.userId,
    userEmail: params.userEmail,
    type: params.decision === 'APPROVE' ? 'WITHDRAWAL_PAID' : 'WITHDRAWAL_RELEASE',
    direction: params.decision === 'APPROVE' ? 'DEBIT' : 'CREDIT',
    status: 'COMPLETED',
    adminId: params.adminId,
    amountGhs: params.withdrawal.amountGhs,
    idempotencyKey: `wd_${params.decision.toLowerCase()}:${params.withdrawal.id}`,
    debitAccount: 'WITHDRAWAL_ESCROW',
    creditAccount:
      params.decision === 'APPROVE'
        ? `PROVIDER_PAYOUT:${params.withdrawal.providerCode}`
        : `USER_WALLET:${params.withdrawal.userId}`,
    description:
      params.decision === 'APPROVE'
        ? `Withdrawal approved & paid (${params.withdrawal.reference})`
        : `Withdrawal rejected & released (${params.withdrawal.reference})`,
    metadata: { withdrawalId: params.withdrawal.id, note: params.note, adminEmail: params.adminEmail },
  });
  return { alreadyReviewed: false, wallet: ledger.wallet, tx: ledger.tx };
}

export async function persistSecurityAlertToSql(
  alert: FinancialSecurityAlertRecord
): Promise<void> {
  const store = getStore();
  if (!Array.isArray(store.securityAlerts)) store.securityAlerts = [];
  if (!store.securityAlerts.some((a) => a.id === alert.id)) {
    store.securityAlerts.unshift(alert);
    if (store.securityAlerts.length > 300) {
      store.securityAlerts = store.securityAlerts.slice(0, 300);
    }
  }
  if (hasSqlEnv()) {
    try {
      await insertSqlSecurityAlert(alert);
    } catch (err) {
      console.warn(
        '[security][db] Failed to persist security alert:',
        err instanceof Error ? err.message : 'unknown'
      );
    }
  }
}

export async function refreshSecurityAlertsFromSql(limit = 200): Promise<FinancialSecurityAlertRecord[]> {
  const store = getStore();
  if (!Array.isArray(store.securityAlerts)) store.securityAlerts = [];
  if (hasSqlEnv()) {
    try {
      const fresh = await loadSqlSecurityAlerts(limit);
      store.securityAlerts = fresh;
      return fresh;
    } catch (err) {
      console.warn(
        '[security][db] Failed to load security alerts from SQL:',
        err instanceof Error ? err.message : 'unknown'
      );
    }
  }
  return store.securityAlerts.slice(0, limit);
}

export async function resolveSecurityAlertInSql(
  alertId: string,
  resolvedBy: string
): Promise<FinancialSecurityAlertRecord | null> {
  const store = getStore();
  if (!Array.isArray(store.securityAlerts)) store.securityAlerts = [];
  if (hasSqlEnv()) {
    const resolved = await resolveSqlSecurityAlert(alertId, resolvedBy);
    if (resolved) {
      const idx = store.securityAlerts.findIndex((a) => a.id === alertId);
      if (idx >= 0) store.securityAlerts[idx] = resolved;
      else store.securityAlerts.unshift(resolved);
    }
    return resolved;
  }
  const existing = store.securityAlerts.find((a) => a.id === alertId);
  if (!existing) return null;
  existing.status = 'RESOLVED';
  existing.resolvedBy = resolvedBy;
  existing.resolvedAt = new Date().toISOString();
  return existing;
}

export async function getFinancialReconciliationFromSql(): Promise<SqlReconciliationSummary | null> {
  if (!hasSqlEnv()) return null;
  return loadSqlFinancialReconciliation();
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

export async function getWithdrawalRestrictionForUser(
  userId: string
): Promise<WithdrawalRestrictionRecord | null> {
  const store = getStore();
  if (!Array.isArray(store.withdrawalRestrictions)) {
    store.withdrawalRestrictions = [];
  }
  if (hasSqlEnv()) {
    try {
      const fromSql = await loadSqlWithdrawalRestrictionByUserId(userId);
      const idx = store.withdrawalRestrictions.findIndex((r) => r.userId === userId);
      if (fromSql) {
        if (idx >= 0) store.withdrawalRestrictions[idx] = fromSql;
        else store.withdrawalRestrictions.unshift(fromSql);
        return fromSql;
      }
      if (idx >= 0) {
        store.withdrawalRestrictions.splice(idx, 1);
      }
      return null;
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error(
        `[withdrawals][db] Restriction lookup failed (code=${code || 'NONE'}):`,
        err instanceof Error ? err.message : 'unknown'
      );
      if (isProductionRuntime()) throw err;
    }
  }
  return store.withdrawalRestrictions.find((r) => r.userId === userId) ?? null;
}

export async function refreshWithdrawalRestrictionsFromSql(): Promise<{
  restrictions: WithdrawalRestrictionRecord[];
  history: WithdrawalRestrictionHistoryRecord[];
}> {
  const store = getStore();
  if (!Array.isArray(store.withdrawalRestrictions)) store.withdrawalRestrictions = [];
  if (!Array.isArray(store.withdrawalRestrictionHistory)) store.withdrawalRestrictionHistory = [];
  if (hasSqlEnv()) {
    try {
      const [restrictions, history] = await Promise.all([
        loadAllSqlWithdrawalRestrictions(),
        loadSqlWithdrawalRestrictionHistory(400),
      ]);
      store.withdrawalRestrictions = restrictions;
      store.withdrawalRestrictionHistory = history;
      return { restrictions, history };
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error(
        `[withdrawals][db] Restriction list refresh failed (code=${code || 'NONE'}):`,
        err instanceof Error ? err.message : 'unknown'
      );
      if (isProductionRuntime()) throw err;
    }
  }
  return {
    restrictions: store.withdrawalRestrictions,
    history: store.withdrawalRestrictionHistory,
  };
}

export async function persistWithdrawalRestrictionToSql(
  record: WithdrawalRestrictionRecord,
  historyEntry: WithdrawalRestrictionHistoryRecord
): Promise<void> {
  const store = getStore();
  if (!Array.isArray(store.withdrawalRestrictions)) store.withdrawalRestrictions = [];
  if (!Array.isArray(store.withdrawalRestrictionHistory)) store.withdrawalRestrictionHistory = [];

  if (hasSqlEnv()) {
    await saveSqlWithdrawalRestrictionAtomically(record, historyEntry);
  }

  const idx = store.withdrawalRestrictions.findIndex((r) => r.userId === record.userId);
  if (idx >= 0) store.withdrawalRestrictions[idx] = record;
  else store.withdrawalRestrictions.unshift(record);

  store.withdrawalRestrictionHistory.unshift(historyEntry);
  if (store.withdrawalRestrictionHistory.length > 500) {
    store.withdrawalRestrictionHistory = store.withdrawalRestrictionHistory.slice(0, 500);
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
