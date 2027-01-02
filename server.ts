import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import {
  DEFAULT_CASINO_CATEGORIES,
  fetchCasinoCatalogue,
  fetchGameData365GameResults,
  getCasinoProviderStatus,
  getLastCasinoError,
  launchCasinoGame,
} from './server/casinoProviders.ts';
import {
  SAFE_CURSOR_RE,
  SAFE_EGAME_ID_RE,
  fetchGameData365CrashRecords,
  fetchGameData365History,
  fetchGameData365LiveDashboard,
  fetchGameData365Meta,
  getGameData365MonitorStatus,
  isValidVertical,
  testGameData365Connection,
  type GameData365Vertical,
} from './server/gamedata365.ts';
import { SEED_MARKETS } from './server/seed.ts';
import {
  ApiFootballError,
  HighlightlyError,
  deduplicateFootballFixturesInStore,
  fetchApiFootballFixtureDetails,
  fetchApiFootballFixturesByDate,
  fetchApiFootballLeagues,
  fetchApiFootballLiveFixtures,
  fetchApiFootballStandings,
  fetchApiFootballTeams,
  fetchHighlightlyLeagues,
  fetchHighlightlyLiveFixtures,
  fetchHighlightlyMatchDetails,
  fetchHighlightlyTeams,
  getAccraDateString,
  getApiFootballQuotaStatus,
  getFootballProviderStatuses,
  getHighlightlyBaseUrl,
  getHighlightlyMonitorStatus,
  getLastFootballSync,
  getLastHighlightlyLiveSync,
  getLastUnifiedFootballSync,
  isHighlightlyRapidApiMode,
  maybeAutoSyncActiveFootballProvider,
  readApiFootballKey,
  readHighlightlyApiKey,
  resolveApiFootballLeagueId,
  syncFootballFixturesFromProvider,
  syncUnifiedFootballWithFailover,
} from './server/footballProviders.ts';
import { generateFixtureMarkets } from './server/oddsEngine.ts';
import {
  VIRTUAL_LEAGUES,
  getVirtualRoundMeta,
  resolveVirtualFixtureById,
  syncVirtualFixturesIntoStore,
} from './server/virtualEngine.ts';
import {
  MarkupPayGatewayUnavailableError,
  PaymentIntegrationInactiveError,
  getMarkupPayConfigStatus,
  initializeProviderDeposit,
  isProviderConfigured,
  probeMarkupPayAuth,
  verifyProviderDeposit,
  verifyWebhookSignature,
} from './server/paymentGateways.ts';
import {
  SESSION_COOKIE_NAME,
  SessionConfigError,
  assertSessionSecretConfigured,
  calculateAgeYears,
  clearSessionCookie,
  createRateLimiter,
  generateAccountId,
  generateBookingCode,
  generateId,
  generateNumericCode,
  generateReference,
  getSessionSecretStatus,
  hasValidCookieCsrf,
  hashPassword,
  hashToken,
  isProductionRuntime,
  maskIdentifier,
  parseCookieHeader,
  revokeSessionToken,
  setSessionCookie,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './server/security.ts';
import {
  DatabaseNotConfiguredError,
  adjustWalletAtomicallyToSql,
  applyLedgerMutation,
  assertProductionDatabaseConfigured,
  cashoutBetAtomicallyToSql,
  createAdminInstantWithdrawalAtomicallyToSql,
  createWithdrawalHoldAtomicallyToSql,
  creditDepositAtomicallyToSql,
  creditWalletManuallyAtomicallyToSql,
  decideWithdrawalAtomicallyToSql,
  ensureStoreHydrated,
  getFinancialReconciliationFromSql,
  getOrCreateWallet,
  getStore,
  getWithdrawalRestrictionForUser,
  persistAuditLogToSql,
  persistBookingCodesToSql,
  persistCommissionToSql,
  persistDepositToSql,
  persistPublishedGamesToSql,
  persistSecurityAlertToSql,
  persistSettingsToSql,
  persistSettledBetToSql,
  persistStore,
  persistSubAdminToSql,
  persistUserAndWallet,
  persistWebhookEventToSql,
  persistWinCelebrationAckToSql,
  persistWithdrawalRestrictionToSql,
  placeBetAtomicallyToSql,
  pushAuditLog,
  pushNotification,
  refreshAdminStoreFromSql,
  refreshBookingCodesFromSql,
  refreshPlatformSettingsFromSql,
  refreshPublishedGamesFromSql,
  refreshSecurityAlertsFromSql,
  refreshUserBetsAndWalletFromSql,
  refreshWalletOverviewFromSql,
  refreshWithdrawalRestrictionsFromSql,
  resolveDepositByIdempotencyKey,
  resolveDepositByRefOrId,
  resolveSecurityAlertInSql,
  resolveUserByEmail,
  resolveUserById,
  sanitizeUser,
  settleBetAtomicallyToSql,
  syncWalletIntoStore,
  syncWinCelebrationAcksFromSql,
  type AdminWalletAction,
} from './server/store.ts';
import { checkDatabaseHealth, isDatabaseConfigured } from './src/db/index.ts';
import {
  createSqlCashoutOffer,
  findSqlCashoutOfferById,
  insertSqlBetAuditLog,
  insertSqlBetStatusHistory,
  insertSqlCashoutTransaction,
  loadSqlAdminBetOverviewData,
  loadSqlBetDetailsForAdmin,
  markSqlCashoutOfferStatus,
  resetDashboardsInSql,
  upsertSqlMarketSettlement,
  upsertSqlMatchResult,
} from './src/db/strikebetRepo.ts';
import {
  CASHOUT_OFFER_TTL_MS,
  MIN_CASHOUT_PESEWAS,
  acquireBetLock,
  calculateProfitPesewas,
  classifyOpenTicketBucket,
  computeValidatedCashoutPricing,
  deriveSelectionDisplayStatus,
  fromPesewas,
  recalculateAccumulatorForVoids,
  releaseBetLock,
  toPesewas,
} from './server/bettingEngine.ts';
import {
  calculateSystemBetSummary,
  evaluateSystemBetSettlement,
  getSystemBetDefinition,
} from './server/systemBets.ts';
import type {
  AssignedGroupWithdrawalRestriction,
  BetHistoryRecord,
  BetRecord,
  BetSelectionRecord,
  BetSlipRecord,
  BookingCodeRecord,
  CashoutOfferRecord,
  CashoutRequestRecord,
  CashoutTransactionRecord,
  CommissionRecord,
  DepositRecord,
  FinancialSecurityAlertRecord,
  FixtureCategory,
  FixtureRecord,
  FixtureStatus,
  FootballProviderCode,
  LeagueRecord,
  LedgerTransaction,
  MarketKey,
  PaymentProviderCode,
  PublishedCustomOdds,
  PublishedGoalSchedule,
  ScheduledGoalEvent,
  SecurityAlertSeverity,
  SecurityAlertType,
  SubAdminRecord,
  TeamRecord,
  UserRecord,
  WithdrawalRecord,
  WithdrawalRestrictionHistoryRecord,
  WithdrawalRestrictionRecord,
  WithdrawalRestrictionType,
} from './server/types.ts';

dotenv.config();

interface AuthedRequest extends Request {
  authUser?: UserRecord;
  authToken?: string;
  rawBody?: string;
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

function resolvePublicSiteConfig() {
  const explicitSiteUrl =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.SITE_URL?.trim() ||
    process.env.PUBLIC_SITE_URL?.trim();
  const appUrl = process.env.APP_URL?.trim();
  const isPreviewAppUrl =
    Boolean(appUrl) &&
    /(?:^https?:\/\/)?(?:ais-dev-|ais-pre-|localhost|127\.0\.0\.1)/i.test(appUrl || '');
  const configured = Boolean(explicitSiteUrl || (!isPreviewAppUrl && appUrl));
  const raw = explicitSiteUrl || (!isPreviewAppUrl && appUrl) || 'https://www.strikebet.online';
  try {
    const parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const origin = `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, '');
    const domain = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return { origin, domain, configured };
  } catch {
    return { origin: 'https://www.strikebet.online', domain: 'strikebet.online', configured: false };
  }
}

const {
  origin: PUBLIC_SITE_URL,
  domain: PRIMARY_DOMAIN,
  configured: PUBLIC_SITE_URL_CONFIGURED,
} = resolvePublicSiteConfig();

const TRUSTED_CORS_ORIGINS = new Set<string>([
  PUBLIC_SITE_URL,
  `https://${PRIMARY_DOMAIN}`,
  `https://www.${PRIMARY_DOMAIN}`,
  ...(!isProductionRuntime() ? ['http://localhost:3000', 'http://127.0.0.1:3000'] : []),
]);

// Trust Cloud Run / Vercel / HTTPS reverse proxies so req.protocol and req.ip are accurate
app.set('trust proxy', 1);

// Redirect www.<PRIMARY_DOMAIN> -> https://<PRIMARY_DOMAIN> (skip on Vercel where edge domain redirects handle canonical hosts)
app.use((req, res, next) => {
  if (process.env.VERCEL) return next();
  const host = String(req.headers.host ?? '')
    .toLowerCase()
    .split(':')[0];
  if (host === `www.${PRIMARY_DOMAIN}`) {
    return res.redirect(301, `${PUBLIC_SITE_URL}${req.originalUrl}`);
  }
  next();
});

// Capture raw body for payment webhook HMAC verification
app.use(
  express.json({
    limit: '1mb',
    verify: (req, _res, buf) => {
      (req as AuthedRequest).rawBody = buf.toString('utf8');
    },
  })
);

// Baseline security headers & strict trusted-origin CORS for API routes
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.path.startsWith('/api/')) {
    const reqOrigin = String(req.headers.origin ?? '').trim();
    if (reqOrigin && TRUSTED_CORS_ORIGINS.has(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Requested-With, X-Idempotency-Key'
      );
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Origin, Cookie, Authorization, Accept-Encoding');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    // Built-in gzip compression for API JSON payloads > 1KB (reduces /api/fixtures & /api/bets transfer size ~80%)
    const acceptEnc = String(req.headers['accept-encoding'] ?? '');
    if (/\bgzip\b/i.test(acceptEnc)) {
      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (res.headersSent) return originalJson(body);
        const raw = Buffer.from(JSON.stringify(body));
        if (raw.length < 1024) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.send(raw);
        }
        zlib.gzip(raw, { level: zlib.constants.Z_BEST_SPEED }, (err, compressed) => {
          if (err || res.headersSent) {
            if (!res.headersSent) {
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.send(raw);
            }
            return;
          }
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Content-Encoding', 'gzip');
          res.setHeader('Content-Length', String(compressed.length));
          res.end(compressed);
        });
        return res;
      }) as typeof res.json;
    }
  }
  next();
});

app.get('/robots.txt', (_req, res) => {
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${PUBLIC_SITE_URL}/sitemap.xml\n`
  );
});

app.get('/sitemap.xml', (_req, res) => {
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${PUBLIC_SITE_URL}/</loc>\n    <changefreq>hourly</changefreq>\n    <priority>1.0</priority>\n  </url>\n</urlset>\n`
  );
});

const authLimiter = createRateLimiter({ bucket: 'auth', windowMs: 60_000, max: 30 });
const registerLimiter = createRateLimiter({ bucket: 'register', windowMs: 15 * 60_000, max: 15 });
const betLimiter = createRateLimiter({ bucket: 'bet', windowMs: 60_000, max: 40 });
const paymentLimiter = createRateLimiter({ bucket: 'pay', windowMs: 60_000, max: 25 });

function extractSessionCandidates(
  req: Request
): Array<{ token: string; source: 'bearer' | 'cookie' }> {
  const candidates: Array<{ token: string; source: 'bearer' | 'cookie' }> = [];
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) candidates.push({ token, source: 'bearer' });
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieToken && !candidates.some((c) => c.token === cookieToken)) {
    candidates.push({ token: cookieToken, source: 'cookie' });
  }
  return candidates;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    assertProductionDatabaseConfigured();
    const candidates = extractSessionCandidates(req);
    if (candidates.length === 0) {
      return res.status(401).json({ error: 'Authentication required. Please sign in.' });
    }

    let csrfBlocked = false;
    let matched: { token: string; source: 'bearer' | 'cookie'; userId: string } | null = null;
    for (const candidate of candidates) {
      if (candidate.source === 'cookie' && !hasValidCookieCsrf(req)) {
        csrfBlocked = true;
        continue;
      }
      const payload = verifySessionToken(candidate.token);
      if (payload) {
        matched = { token: candidate.token, source: candidate.source, userId: payload.userId };
        break;
      }
    }

    if (!matched) {
      if (csrfBlocked && !candidates.some((c) => c.source === 'bearer')) {
        return res.status(403).json({ error: 'Invalid request origin.' });
      }
      if (candidates.some((c) => c.source === 'cookie')) {
        clearSessionCookie(req, res);
      }
      const secretStatus = getSessionSecretStatus();
      console.warn(
        `[auth] session verification failed path=${req.path} secretMode=${secretStatus.mode}`
      );
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }

    const forceFreshRole =
      req.path === '/api/auth/me' ||
      req.path.startsWith('/api/subadmin') ||
      req.path.startsWith('/api/admin');
    const user = await resolveUserById(matched.userId, { preferFreshSql: forceFreshRole });
    if (!user) {
      if (matched.source === 'cookie') {
        clearSessionCookie(req, res);
      }
      console.warn(
        `[auth] session user not found userId=${matched.userId} sqlConfigured=${isDatabaseConfigured()}`
      );
      return res.status(401).json({ error: 'Account not found. Please sign in again.' });
    }
    req.authUser = user;
    req.authToken = matched.token;
    next();
  } catch (err) {
    next(err);
  }
}

const OWNER_EMAIL = 'nextwinservice@gmail.com';
const DEFAULT_ADMIN_PERMISSIONS = [
  'VIEW_USERS',
  'MANAGE_DEPOSITS',
  'MANAGE_WITHDRAWALS',
  'MANAGE_BETS',
  'MANAGE_SUPPORT',
  'VIEW_COMMISSIONS',
];

function isOwnerUser(user: UserRecord | null | undefined): boolean {
  if (!user) return false;
  return user.email.toLowerCase() === OWNER_EMAIL;
}

function getCommissionSplit(store: ReturnType<typeof getStore>) {
  const platformPct =
    typeof store.settings.platformSharePercent === 'number'
      ? Math.max(0, Math.min(100, store.settings.platformSharePercent))
      : 30;
  const agentPct =
    typeof store.settings.agentSharePercent === 'number'
      ? Math.max(0, Math.min(100, store.settings.agentSharePercent))
      : 100 - platformPct;
  return { platformPct, agentPct };
}

function ensureOwnerSubAdminProfile(store: ReturnType<typeof getStore>, user: UserRecord) {
  store.settings.ownerEmail = OWNER_EMAIL;
  if (user.email.toLowerCase() !== OWNER_EMAIL) return;
  user.role = 'ADMIN';
  user.status = 'ACTIVE';
  const { platformPct, agentPct } = getCommissionSplit(store);
  let sa = store.subAdmins.find((s) => s.userId === user.id);
  if (!sa) {
    sa = {
      userId: user.id,
      referralCode: 'STRIKE01',
      status: 'ACTIVE',
      permissions: [...DEFAULT_ADMIN_PERMISSIONS],
      platformSharePercent: platformPct,
      agentSharePercent: agentPct,
      createdAt: new Date().toISOString(),
    };
    store.subAdmins.unshift(sa);
  } else {
    sa.status = 'ACTIVE';
    sa.platformSharePercent = platformPct;
    sa.agentSharePercent = agentPct;
  }
}

function getSubAdminRecord(store: ReturnType<typeof getStore>, userId: string) {
  return store.subAdmins.find((s) => s.userId === userId) ?? null;
}

function hasAdminPermission(
  store: ReturnType<typeof getStore>,
  user: UserRecord | undefined,
  permission: string
): boolean {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (user.role !== 'SUB_ADMIN' || user.status !== 'ACTIVE') return false;
  const sa = getSubAdminRecord(store, user.id);
  if (!sa || sa.status !== 'ACTIVE') return false;
  return sa.permissions.includes(permission) || sa.permissions.includes('ALL');
}

function requireAdminPermission(permission: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const store = getStore();
    if (!hasAdminPermission(store, req.authUser, permission)) {
      return res.status(403).json({
        error: `Insufficient permissions (${permission}). Contact the website owner.`,
      });
    }
    next();
  };
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Owner / Administrator access required.' });
  }
  next();
}

const recentBetSignatures = new Map<string, { betId: string; reference: string; expiresAt: number }>();
const recentFinancialActivity = new Map<string, number[]>();
const recentRepeatedTxAlertAt = new Map<string, number>();

async function raiseFinancialSecurityAlert(
  store: ReturnType<typeof getStore>,
  input: {
    alertType: SecurityAlertType;
    severity: SecurityAlertSeverity;
    userId?: string | null;
    userEmail?: string | null;
    actorUserId?: string | null;
    actorEmail?: string | null;
    relatedEntityId?: string | null;
    title: string;
    details: string;
    metadata?: Record<string, unknown>;
  }
): Promise<FinancialSecurityAlertRecord> {
  const alert: FinancialSecurityAlertRecord = {
    id: generateId('sal'),
    alertType: input.alertType,
    severity: input.severity,
    userId: input.userId ?? null,
    userEmail: input.userEmail ?? null,
    actorUserId: input.actorUserId ?? null,
    actorEmail: input.actorEmail ?? null,
    relatedEntityId: input.relatedEntityId ?? null,
    title: input.title,
    details: input.details,
    metadata: input.metadata ?? {},
    status: 'OPEN',
    resolvedBy: null,
    resolvedAt: null,
    createdAt: new Date().toISOString(),
  };

  await persistSecurityAlertToSql(alert);

  // Immediately notify Main Admin accounts
  const mainAdmins = store.users.filter((u) => u.role === 'ADMIN');
  for (const admin of mainAdmins) {
    pushNotification(store, {
      userId: admin.id,
      category: 'ADMIN',
      title: `[SECURITY ${alert.severity}] ${alert.title}`,
      message: alert.details,
    });
  }

  pushAuditLog(
    store,
    input.actorUserId ? store.users.find((u) => u.id === input.actorUserId) ?? null : null,
    `SECURITY_ALERT_${alert.alertType}`,
    'SECURITY_ALERT',
    alert.id,
    `${alert.title} · ${alert.details}`
  );

  return alert;
}

function trackFinancialVelocity(
  store: ReturnType<typeof getStore>,
  user: UserRecord,
  actionLabel: string
): void {
  const now = Date.now();
  const windowMs = 30_000;
  const timestamps = (recentFinancialActivity.get(user.id) ?? []).filter((ts) => now - ts <= windowMs);
  timestamps.push(now);
  recentFinancialActivity.set(user.id, timestamps);

  if (timestamps.length >= 6) {
    const lastAlert = recentRepeatedTxAlertAt.get(user.id) ?? 0;
    if (now - lastAlert > 30_000) {
      recentRepeatedTxAlertAt.set(user.id, now);
      void raiseFinancialSecurityAlert(store, {
        alertType: 'SUSPICIOUS_REPEATED_TRANSACTION',
        severity: 'MEDIUM',
        userId: user.id,
        userEmail: user.email,
        actorUserId: user.id,
        actorEmail: user.email,
        title: 'Suspicious Repeated Financial Transactions',
        details: `${user.email} triggered ${timestamps.length} financial actions within 30 seconds (latest: ${actionLabel}).`,
        metadata: { countInWindow: timestamps.length, windowSeconds: 30, latestAction: actionLabel },
      });
    }
  }
}

function requireMainAdminFinancial(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || req.authUser.role !== 'ADMIN') {
    const store = getStore();
    const actor = req.authUser ?? null;
    void raiseFinancialSecurityAlert(store, {
      alertType: 'UNAUTHORIZED_BALANCE_MODIFICATION',
      severity: 'CRITICAL',
      userId: actor?.id ?? null,
      userEmail: actor?.email ?? null,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? 'UNAUTHENTICATED',
      relatedEntityId: req.originalUrl,
      title: 'Unauthorized Financial Control Attempt Blocked',
      details: `${actor ? `${actor.email} (${actor.role})` : 'Unauthenticated request'} attempted ${req.method} ${req.originalUrl}. Main Admin privileges are strictly required.`,
      metadata: {
        method: req.method,
        path: req.originalUrl,
        actorRole: actor?.role ?? 'NONE',
        ip: req.ip,
      },
    });
    return res.status(403).json({
      code: 'MAIN_ADMIN_ONLY',
      error: 'Forbidden: Only the Main Admin can access financial controls, balance adjustments, settlement corrections, or reconciliation.',
    });
  }
  next();
}

function requireSubAdminOrAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.authUser || (req.authUser.role !== 'SUB_ADMIN' && req.authUser.role !== 'ADMIN')) {
    return res.status(403).json({ error: 'Sub-admin or administrator access required.' });
  }
  next();
}

function getAllowedUserIdsForOperator(
  store: ReturnType<typeof getStore>,
  actor: UserRecord
): Set<string> | null {
  if (actor.role === 'ADMIN') return null; // Owner sees all users
  const ids = new Set<string>();
  for (const u of store.users) {
    if (u.referredBySubAdminId === actor.id || u.id === actor.id) {
      ids.add(u.id);
    }
  }
  return ids;
}

async function settleCommissionForDeposit(
  deposit: DepositRecord,
  store: ReturnType<typeof getStore>
): Promise<CommissionRecord | null> {
  if (deposit.status !== 'VERIFIED') return null;
  let depositor = store.users.find((u) => u.id === deposit.userId) ?? null;
  if (!depositor) {
    depositor = await resolveUserById(deposit.userId);
  }
  if (!depositor?.referredBySubAdminId) return null;

  let subAdmin = store.subAdmins.find(
    (s) => s.userId === depositor!.referredBySubAdminId && s.status === 'ACTIVE'
  );
  if (!subAdmin) {
    const refreshed = await refreshAdminStoreFromSql();
    subAdmin = refreshed.subAdmins.find(
      (s) => s.userId === depositor!.referredBySubAdminId && s.status === 'ACTIVE'
    );
  }
  if (!subAdmin) return null;

  const commissionRefKey = `DEP:${deposit.id}`;
  const existing = store.commissions.find((c) => c.betId === commissionRefKey);
  if (existing) return existing;

  const { platformPct, agentPct } = getCommissionSplit(store);
  const eligible = Math.round(deposit.amountGhs * 100) / 100;
  const platformShare = Math.round(eligible * (platformPct / 100) * 100) / 100;
  const agentShare = Math.round((eligible - platformShare) * 100) / 100;

  const commission: CommissionRecord = {
    id: generateId('com'),
    subAdminId: subAdmin.userId,
    userId: depositor.id,
    betId: commissionRefKey,
    betReference: deposit.reference,
    eligibleAmountGhs: eligible,
    platformShareGhs: platformShare,
    agentShareGhs: agentShare,
    status: 'ACCRUED',
    createdAt: deposit.verifiedAt ?? new Date().toISOString(),
  };
  store.commissions.unshift(commission);

  applyLedgerMutation(store, {
    userId: subAdmin.userId,
    type: 'COMMISSION_CREDIT',
    amountGhs: agentShare,
    idempotencyKey: `commission-dep:${deposit.id}`,
    debitAccount: 'PLATFORM_REFERRAL_POOL',
    creditAccount: `SUB_ADMIN_WALLET:${subAdmin.userId}`,
    description: `${agentPct}% referral commission on deposit ${deposit.reference} (${depositor.fullName})`,
    metadata: {
      depositId: deposit.id,
      depositorId: depositor.id,
      depositorEmail: depositor.email,
      platformShareGhs: platformShare,
      agentShareGhs: agentShare,
    },
  });

  pushNotification(store, {
    userId: subAdmin.userId,
    category: 'ADMIN',
    title: 'New Assigned Customer Deposit Sale',
    message: `${depositor.fullName} (${depositor.email}) deposited GHS ${eligible.toFixed(2)} (${deposit.reference}). Your ${agentPct}% share: GHS ${agentShare.toFixed(2)}.`,
  });

  await persistCommissionToSql(commission);
  const subAdminUser = store.users.find((u) => u.id === subAdmin!.userId);
  if (subAdminUser) {
    await persistUserAndWallet(subAdminUser, getOrCreateWallet(store, subAdminUser.id));
  }
  return commission;
}

function buildSubAdminSalesRow(
  store: ReturnType<typeof getStore>,
  sa: SubAdminRecord,
  platformPct: number,
  agentPct: number
) {
  const user = store.users.find((u) => u.id === sa.userId);
  const referredUsers = store.users.filter((u) => u.referredBySubAdminId === sa.userId);
  const referredIds = new Set(referredUsers.map((u) => u.id));
  const salesResetAt = getSubAdminSalesResetIso(store, sa.userId);
  const salesResetMs = salesResetAt ? Date.parse(salesResetAt) : 0;

  const startOfToday = new Date();
  startOfToday.setUTCHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const nowMs = Date.now();
  const dayMs = 86_400_000;

  const verifiedDeposits = store.deposits
    .filter(
      (d) =>
        d.status === 'VERIFIED' &&
        referredIds.has(d.userId) &&
        Date.parse(d.verifiedAt ?? d.createdAt) >= salesResetMs
    )
    .sort((a, b) => Date.parse(b.verifiedAt ?? b.createdAt) - Date.parse(a.verifiedAt ?? a.createdAt));

  const comms = store.commissions.filter(
    (c) => c.subAdminId === sa.userId && Date.parse(c.createdAt) >= salesResetMs
  );

  const sumDepositsSince = (sinceMs: number) =>
    Math.round(
      verifiedDeposits
        .filter((d) => Date.parse(d.verifiedAt ?? d.createdAt) >= sinceMs)
        .reduce((s, d) => s + d.amountGhs, 0) * 100
    ) / 100;

  const depositSalesGhs = Math.round(verifiedDeposits.reduce((s, d) => s + d.amountGhs, 0) * 100) / 100;
  const salesTodayGhs = sumDepositsSince(todayMs);
  const sales7DaysGhs = sumDepositsSince(nowMs - dayMs * 7);
  const sales30DaysGhs = sumDepositsSince(nowMs - dayMs * 30);

  const paidOutGhs =
    Math.round(
      comms.filter((c) => c.status === 'PAID').reduce((s, c) => s + c.agentShareGhs, 0) * 100
    ) / 100;
  const accruedAgentGhs =
    comms.length > 0
      ? Math.round(comms.reduce((s, c) => s + c.agentShareGhs, 0) * 100) / 100
      : Math.round(depositSalesGhs * (agentPct / 100) * 100) / 100;
  const accruedPlatformGhs =
    comms.length > 0
      ? Math.round(comms.reduce((s, c) => s + c.platformShareGhs, 0) * 100) / 100
      : Math.round((depositSalesGhs - accruedAgentGhs) * 100) / 100;
  const outstandingGhs = Math.max(0, Math.round((accruedAgentGhs - paidOutGhs) * 100) / 100);

  return {
    ...sa,
    email: user?.email ?? '',
    fullName: user?.fullName ?? '',
    accountId: user?.accountId ?? '',
    isOwner: isOwnerUser(user),
    referredUsersCount: referredUsers.length,
    verifiedDepositsCount: verifiedDeposits.length,
    salesGhs: depositSalesGhs,
    salesTodayGhs,
    sales7DaysGhs,
    sales30DaysGhs,
    agentShareGhs: accruedAgentGhs,
    paidOutGhs,
    outstandingGhs,
    platformShareGhs: accruedPlatformGhs,
    lastDepositAt: verifiedDeposits[0]
      ? (verifiedDeposits[0].verifiedAt ?? verifiedDeposits[0].createdAt)
      : null,
    salesResetAt,
  };
}

function buildRecentDepositSales(
  store: ReturnType<typeof getStore>,
  deposits: DepositRecord[],
  platformPct: number,
  agentPct: number,
  limit = 25
) {
  const userMap = new Map(store.users.map((u) => [u.id, u]));
  const saMap = new Map(store.subAdmins.map((s) => [s.userId, s]));
  const commByDepId = new Map<string, CommissionRecord>();
  for (const c of store.commissions) {
    if (c.betId.startsWith('DEP:')) {
      commByDepId.set(c.betId.slice(4), c);
    }
  }

  return deposits
    .slice()
    .sort((a, b) => Date.parse(b.verifiedAt ?? b.createdAt) - Date.parse(a.verifiedAt ?? a.createdAt))
    .slice(0, limit)
    .map((d) => {
      const customer = userMap.get(d.userId);
      const assignedId = customer?.referredBySubAdminId ?? null;
      const assignedAdmin = assignedId ? userMap.get(assignedId) : null;
      const assignedSa = assignedId ? saMap.get(assignedId) : null;
      const comm = commByDepId.get(d.id);
      const platformShareGhs = comm
        ? comm.platformShareGhs
        : Math.round(d.amountGhs * (platformPct / 100) * 100) / 100;
      const agentShareGhs = comm
        ? comm.agentShareGhs
        : assignedId
          ? Math.round((d.amountGhs - platformShareGhs) * 100) / 100
          : 0;
      return {
        id: d.id,
        reference: d.reference,
        amountGhs: d.amountGhs,
        providerCode: d.providerCode,
        mode: d.mode,
        status: d.status,
        verifiedAt: d.verifiedAt ?? d.createdAt,
        createdAt: d.createdAt,
        userId: d.userId,
        userFullName: customer?.fullName ?? 'Unknown Customer',
        userEmail: customer?.email ?? '',
        userAccountId: customer?.accountId ?? '',
        assignedAdminId: assignedId,
        assignedAdminName: assignedAdmin?.fullName ?? (assignedId ? 'Sub-Admin' : 'Direct / Main Admin'),
        assignedAdminEmail: assignedAdmin?.email ?? '',
        assignedAdminCode: assignedSa?.referralCode ?? (assignedId ? '' : 'DIRECT'),
        isDirectPlatform: !assignedId,
        agentShareGhs,
        platformShareGhs,
      };
    });
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function enrichFixture(fixtureId: string) {
  const store = getStore();
  let fixture = store.fixtures.find((f) => f.id === fixtureId);
  if (!fixture && fixtureId.startsWith('vf-')) {
    fixture = resolveVirtualFixtureById(fixtureId) ?? undefined;
  }
  if (!fixture) return null;
  const league = store.leagues.find((l) => l.id === fixture.leagueId) ?? null;
  const homeTeam = store.teams.find((t) => t.id === fixture.homeTeamId) ?? null;
  const awayTeam = store.teams.find((t) => t.id === fixture.awayTeamId) ?? null;
  if (!league || !homeTeam || !awayTeam) return null;
  const marketMap = new Map(SEED_MARKETS.map((m) => [m.key, { ...m }]));
  for (const cfg of store.markets) {
    marketMap.set(cfg.key, { ...cfg });
  }
  const effectiveMarketConfigs = Array.from(marketMap.values()).map((cfg) =>
    fixture.provider === 'ADMIN_PUBLISHED' ? { ...cfg, enabled: true } : cfg
  );

  const computed = generateFixtureMarkets(
    fixture,
    homeTeam,
    awayTeam,
    effectiveMarketConfigs,
    store.settings.globalMarginPercent
  );
  const marketsWithOverrides = fixture.customOdds
    ? computed.markets.map((m) => {
        const co = fixture.customOdds!;
        const overrideOdd = (val: number | undefined, fallback: number) =>
          typeof val === 'number' && Number.isFinite(val) && val >= 1.02 && val <= 500
            ? Math.round(val * 100) / 100
            : fallback;
        if (m.marketKey === '1X2') {
          return {
            ...m,
            selections: m.selections.map((s) => {
              const next =
                s.selectionKey === 'HOME'
                  ? overrideOdd(co.home, s.odds)
                  : s.selectionKey === 'DRAW'
                    ? overrideOdd(co.draw, s.odds)
                    : s.selectionKey === 'AWAY'
                      ? overrideOdd(co.away, s.odds)
                      : s.odds;
              return { ...s, odds: next };
            }),
          };
        }
        if (m.marketKey === 'OU_2_5') {
          return {
            ...m,
            selections: m.selections.map((s) => {
              const next =
                s.selectionKey === 'OVER'
                  ? overrideOdd(co.over25, s.odds)
                  : s.selectionKey === 'UNDER'
                    ? overrideOdd(co.under25, s.odds)
                    : s.odds;
              return { ...s, odds: next };
            }),
          };
        }
        if (m.marketKey === 'BTTS') {
          return {
            ...m,
            selections: m.selections.map((s) => {
              const next =
                s.selectionKey === 'YES'
                  ? overrideOdd(co.bttsYes, s.odds)
                  : s.selectionKey === 'NO'
                    ? overrideOdd(co.bttsNo, s.odds)
                    : s.odds;
              return { ...s, odds: next };
            }),
          };
        }
        return m;
      })
    : computed.markets;

  const { goalSchedule: _redactedGoalSchedule, ...publicFixture } = fixture;

  return {
    ...publicFixture,
    internalFixtureId: fixture.internalFixtureId ?? fixture.id,
    highlightlyFixtureId:
      fixture.highlightlyFixtureId ??
      (fixture.provider === 'HIGHLIGHTLY' ? fixture.externalId ?? null : null),
    apiFootballFixtureId:
      fixture.apiFootballFixtureId ??
      (fixture.provider === 'API_FOOTBALL' ? fixture.externalId ?? null : null),
    verifiedByProvider:
      fixture.verifiedByProvider ??
      (fixture.provider === 'HIGHLIGHTLY' || fixture.provider === 'API_FOOTBALL'
        ? fixture.provider
        : null),
    providerUpdatedAt: fixture.providerUpdatedAt ?? null,
    homeTeamBadge: homeTeam.logoUrl ?? null,
    awayTeamBadge: awayTeam.logoUrl ?? null,
    competitionLogo: league.logoUrl ?? null,
    league,
    homeTeam,
    awayTeam,
    expectedGoals: computed.expectedGoals,
    markets: marketsWithOverrides,
    oddsSource: store.settings.useIndependentOdds ? 'INDEPENDENT_ENGINE' : 'EXTERNAL_PROVIDER',
  };
}

function todayLossForUser(userId: string): number {
  const store = getStore();
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const cutoff = startOfDay.getTime();
  return store.bets
    .filter(
      (b) =>
        b.userId === userId &&
        b.status === 'LOST' &&
        new Date(b.settledAt ?? b.createdAt).getTime() >= cutoff
    )
    .reduce((sum, b) => sum + b.stakeGhs, 0);
}

function todayDepositsForUser(userId: string): number {
  const store = getStore();
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const cutoff = startOfDay.getTime();
  return store.deposits
    .filter(
      (d) =>
        d.userId === userId &&
        d.status !== 'FAILED' &&
        d.status !== 'REFUNDED' &&
        new Date(d.createdAt).getTime() >= cutoff
    )
    .reduce((sum, d) => sum + d.amountGhs, 0);
}

function settleCommissionForBet(bet: BetRecord, store: ReturnType<typeof getStore>) {
  if (!bet.subAdminId) return;
  const subAdmin = store.subAdmins.find(
    (s) => s.userId === bet.subAdminId && s.status === 'ACTIVE'
  );
  if (!subAdmin) return;
  const existing = store.commissions.find((c) => c.betId === bet.id);
  if (existing) return;

  // Eligible commission base: net positive margin from lost bets (GGR)
  const eligible = bet.status === 'LOST' ? bet.stakeGhs : 0;
  if (eligible <= 0) return;

  const platformShare = Math.round(eligible * (subAdmin.platformSharePercent / 100) * 100) / 100;
  const agentShare = Math.round((eligible - platformShare) * 100) / 100;

  store.commissions.unshift({
    id: generateId('com'),
    subAdminId: subAdmin.userId,
    userId: bet.userId,
    betId: bet.id,
    betReference: bet.reference,
    eligibleAmountGhs: eligible,
    platformShareGhs: platformShare,
    agentShareGhs: agentShare,
    status: 'ACCRUED',
    createdAt: new Date().toISOString(),
  });

  applyLedgerMutation(store, {
    userId: subAdmin.userId,
    type: 'COMMISSION_CREDIT',
    amountGhs: agentShare,
    idempotencyKey: `commission:${bet.id}`,
    debitAccount: 'PLATFORM_GGR_POOL',
    creditAccount: `SUB_ADMIN_WALLET:${subAdmin.userId}`,
    description: `70% sub-admin commission on settled bet ${bet.reference}`,
    metadata: { betId: bet.id, platformShareGhs: platformShare, agentShareGhs: agentShare },
  });

  pushNotification(store, {
    userId: subAdmin.userId,
    category: 'ADMIN',
    title: 'Commission Accrued',
    message: `GHS ${agentShare.toFixed(2)} (70% share) credited from bet ${bet.reference}. Platform retained GHS ${platformShare.toFixed(2)} (30%).`,
  });
}

function getFirstHalfScoresFromFixture(
  fixture: FixtureRecord
): { htH: number; htA: number; known: boolean } {
  const goalEvents = (fixture.events ?? []).filter((e) => e.type === 'GOAL');
  const totalFull = Number(fixture.homeScore) + Number(fixture.awayScore);
  // If fixture is virtual or goal events account for all goals scored, 1st-half score is exact
  if (fixture.category === 'VIRTUAL' || totalFull === 0 || goalEvents.length === totalFull) {
    const htH = goalEvents.filter((e) => e.team === 'HOME' && e.minute <= 45).length;
    const htA = goalEvents.filter((e) => e.team === 'AWAY' && e.minute <= 45).length;
    return { htH, htA, known: true };
  }
  // For admin-published games finished with manual final score (no per-minute goal events), derive a deterministic 1st-half split so HT/FT & 1H markets settle immediately
  if (fixture.provider === 'ADMIN_PUBLISHED' && fixture.status === 'FT') {
    const htH = Math.floor(Math.max(0, Number(fixture.homeScore)) / 2);
    const htA = Math.floor(Math.max(0, Number(fixture.awayScore)) / 2);
    return { htH, htA, known: true };
  }
  return { htH: 0, htA: 0, known: false };
}

function evaluateSelectionOutcome(
  sel: BetSelectionRecord,
  fixture: FixtureRecord
): 'WON' | 'LOST' | 'VOID' | 'PENDING' {
  if (fixture.status !== 'FT') return 'PENDING';
  const h = Number(fixture.homeScore);
  const a = Number(fixture.awayScore);
  if (!Number.isFinite(h) || !Number.isFinite(a)) return 'PENDING';
  const total = h + a;
  const key = String(sel.selectionKey ?? '').toUpperCase();
  const htInfo = getFirstHalfScoresFromFixture(fixture);
  const htTotal = htInfo.htH + htInfo.htA;

  switch (sel.marketKey) {
    case '1X2':
      if (key === 'HOME' || key === '1') return h > a ? 'WON' : 'LOST';
      if (key === 'DRAW' || key === 'X') return h === a ? 'WON' : 'LOST';
      if (key === 'AWAY' || key === '2') return a > h ? 'WON' : 'LOST';
      return 'PENDING';
    case 'DOUBLE_CHANCE':
      if (key === '1X') return h >= a ? 'WON' : 'LOST';
      if (key === '12') return h !== a ? 'WON' : 'LOST';
      if (key === 'X2') return a >= h ? 'WON' : 'LOST';
      return 'PENDING';
    case 'DRAW_NO_BET':
      if (h === a) return 'VOID';
      if (key === 'HOME' || key === '1') return h > a ? 'WON' : 'LOST';
      if (key === 'AWAY' || key === '2') return a > h ? 'WON' : 'LOST';
      return 'PENDING';
    case 'OU_0_5':
      if (key === 'OVER') return total > 0.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return total < 0.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'OU_1_5':
      if (key === 'OVER') return total > 1.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return total < 1.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'OU_2_5':
      if (key === 'OVER') return total > 2.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return total < 2.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'OU_3_5':
      if (key === 'OVER') return total > 3.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return total < 3.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'OU_4_5':
      if (key === 'OVER') return total > 4.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return total < 4.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'BTTS':
      if (key === 'YES') return h > 0 && a > 0 ? 'WON' : 'LOST';
      if (key === 'NO') return h === 0 || a === 0 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'BTTS_AND_WIN': {
      const gg = h > 0 && a > 0;
      if (key === 'HOME_YES') return h > a && gg ? 'WON' : 'LOST';
      if (key === 'DRAW_YES') return h === a && gg ? 'WON' : 'LOST';
      if (key === 'AWAY_YES') return a > h && gg ? 'WON' : 'LOST';
      if (key === 'HOME_NO') return h > a && !gg ? 'WON' : 'LOST';
      if (key === 'DRAW_NO') return h === a && !gg ? 'WON' : 'LOST';
      if (key === 'AWAY_NO') return a > h && !gg ? 'WON' : 'LOST';
      return 'PENDING';
    }
    case 'DOUBLE_CHANCE_AND_BTTS': {
      const gg = h > 0 && a > 0;
      if (key === '1X_YES') return h >= a && gg ? 'WON' : 'LOST';
      if (key === '1X_NO') return h >= a && !gg ? 'WON' : 'LOST';
      if (key === 'X2_YES') return a >= h && gg ? 'WON' : 'LOST';
      if (key === 'X2_NO') return a >= h && !gg ? 'WON' : 'LOST';
      if (key === '12_YES') return h !== a && gg ? 'WON' : 'LOST';
      if (key === '12_NO') return h !== a && !gg ? 'WON' : 'LOST';
      return 'PENDING';
    }
    case 'ODD_EVEN':
      if (key === 'ODD') return total % 2 === 1 ? 'WON' : 'LOST';
      if (key === 'EVEN') return total % 2 === 0 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'EXACT_GOALS':
      if (key === '5+') return total >= 5 ? 'WON' : 'LOST';
      if (/^\d+$/.test(key)) return total === Number(key) ? 'WON' : 'LOST';
      return 'PENDING';
    case 'WIN_TO_NIL':
      if (key === 'HOME') return h > 0 && a === 0 ? 'WON' : 'LOST';
      if (key === 'AWAY') return a > 0 && h === 0 ? 'WON' : 'LOST';
      if (key === 'NEITHER') return !(h > 0 && a === 0) && !(a > 0 && h === 0) ? 'WON' : 'LOST';
      return 'PENDING';
    case 'CLEAN_SHEET_HOME':
      if (key === 'YES') return a === 0 ? 'WON' : 'LOST';
      if (key === 'NO') return a > 0 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'CLEAN_SHEET_AWAY':
      if (key === 'YES') return h === 0 ? 'WON' : 'LOST';
      if (key === 'NO') return h > 0 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'FIRST_HALF_1X2':
      if (!htInfo.known) return 'PENDING';
      if (key === 'HOME' || key === '1') return htInfo.htH > htInfo.htA ? 'WON' : 'LOST';
      if (key === 'DRAW' || key === 'X') return htInfo.htH === htInfo.htA ? 'WON' : 'LOST';
      if (key === 'AWAY' || key === '2') return htInfo.htA > htInfo.htH ? 'WON' : 'LOST';
      return 'PENDING';
    case 'FIRST_HALF_OU_0_5':
      if (total === 0) return key === 'OVER' ? 'LOST' : key === 'UNDER' ? 'WON' : 'PENDING';
      if (!htInfo.known) return 'PENDING';
      if (key === 'OVER') return htTotal > 0.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return htTotal < 0.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'FIRST_HALF_OU_1_5':
      if (total <= 1) {
        if (key === 'OVER') return 'LOST';
        if (key === 'UNDER') return 'WON';
      }
      if (!htInfo.known) return 'PENDING';
      if (key === 'OVER') return htTotal > 1.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return htTotal < 1.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'FIRST_HALF_CORRECT_SCORE':
      if (!htInfo.known) return 'PENDING';
      return key === `${htInfo.htH}-${htInfo.htA}` ? 'WON' : 'LOST';
    case 'SECOND_HALF_1X2': {
      if (!htInfo.known) return 'PENDING';
      const shH = Math.max(0, h - htInfo.htH);
      const shA = Math.max(0, a - htInfo.htA);
      if (key === 'HOME' || key === '1') return shH > shA ? 'WON' : 'LOST';
      if (key === 'DRAW' || key === 'X') return shH === shA ? 'WON' : 'LOST';
      if (key === 'AWAY' || key === '2') return shA > shH ? 'WON' : 'LOST';
      return 'PENDING';
    }
    case 'SECOND_HALF_OU_0_5': {
      if (total === 0) return key === 'OVER' ? 'LOST' : key === 'UNDER' ? 'WON' : 'PENDING';
      if (!htInfo.known) return 'PENDING';
      const shTotal = Math.max(0, h - htInfo.htH) + Math.max(0, a - htInfo.htA);
      if (key === 'OVER') return shTotal > 0.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return shTotal < 0.5 ? 'WON' : 'LOST';
      return 'PENDING';
    }
    case 'SECOND_HALF_OU_1_5': {
      if (total <= 1) {
        if (key === 'OVER') return 'LOST';
        if (key === 'UNDER') return 'WON';
      }
      if (!htInfo.known) return 'PENDING';
      const shTotal = Math.max(0, h - htInfo.htH) + Math.max(0, a - htInfo.htA);
      if (key === 'OVER') return shTotal > 1.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return shTotal < 1.5 ? 'WON' : 'LOST';
      return 'PENDING';
    }
    case 'HIGHEST_SCORING_HALF': {
      if (total === 0) return key === 'EQUAL' ? 'WON' : 'LOST';
      if (!htInfo.known) return 'PENDING';
      const shTotal = Math.max(0, h - htInfo.htH) + Math.max(0, a - htInfo.htA);
      if (key === 'FIRST') return htTotal > shTotal ? 'WON' : 'LOST';
      if (key === 'EQUAL') return htTotal === shTotal ? 'WON' : 'LOST';
      if (key === 'SECOND') return shTotal > htTotal ? 'WON' : 'LOST';
      return 'PENDING';
    }
    case 'HT_FT': {
      if (!htInfo.known) return 'PENDING';
      const htCode = htInfo.htH > htInfo.htA ? '1' : htInfo.htH === htInfo.htA ? 'X' : '2';
      const ftCode = h > a ? '1' : h === a ? 'X' : '2';
      return key === `${htCode}/${ftCode}` ? 'WON' : 'LOST';
    }
    case 'HOME_TEAM_OU_1_5':
      if (key === 'OVER') return h > 1.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return h < 1.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'AWAY_TEAM_OU_1_5':
      if (key === 'OVER') return a > 1.5 ? 'WON' : 'LOST';
      if (key === 'UNDER') return a < 1.5 ? 'WON' : 'LOST';
      return 'PENDING';
    case 'ASIAN_HANDICAP':
      if (key === 'H-1.5') return h - 1.5 > a ? 'WON' : 'LOST';
      if (key === 'A+1.5') return a + 1.5 > h ? 'WON' : 'LOST';
      if (key === 'H-0.5') return h - 0.5 > a ? 'WON' : 'LOST';
      if (key === 'A+0.5') return a + 0.5 > h ? 'WON' : 'LOST';
      if (key === 'H+0.5') return h + 0.5 > a ? 'WON' : 'LOST';
      if (key === 'A-0.5') return a - 0.5 > h ? 'WON' : 'LOST';
      if (key === 'H+1.5') return h + 1.5 > a ? 'WON' : 'LOST';
      if (key === 'A-1.5') return a - 1.5 > h ? 'WON' : 'LOST';
      return 'PENDING';
    case 'CORRECT_SCORE':
      return key === `${h}-${a}` ? 'WON' : 'LOST';
    default:
      return 'PENDING';
  }
}

async function recordBetStatusAndAudit(params: {
  bet: BetRecord;
  previousStatus: string | null;
  newStatus: string;
  actor: UserRecord | null;
  action: string;
  reason: string;
  beforeState?: Record<string, unknown>;
  afterState?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}) {
  const now = new Date().toISOString();
  const actorEmail = params.actor?.email ?? 'SYSTEM_SETTLEMENT';
  const actorUserId = params.actor?.id ?? null;
  const actorRole = params.actor?.role ?? 'SYSTEM';
  await Promise.all([
    insertSqlBetStatusHistory({
      id: generateId('bsh'),
      betId: params.bet.id,
      previousStatus: params.previousStatus,
      newStatus: params.newStatus,
      actorUserId,
      actorEmail,
      reason: params.reason,
      metadata: params.metadata ?? {},
      createdAt: now,
    }),
    insertSqlBetAuditLog({
      id: generateId('bal'),
      betId: params.bet.id,
      userId: params.bet.userId,
      actorUserId,
      actorEmail,
      actorRole,
      action: params.action,
      reason: params.reason,
      beforeState: params.beforeState ?? { status: params.previousStatus },
      afterState: params.afterState ?? {
        status: params.newStatus,
        combinedOdds: params.bet.combinedOdds,
        actualPayoutGhs: params.bet.actualPayoutGhs ?? 0,
        profitGhs: params.bet.profitGhs ?? 0,
        voidReason: params.bet.voidReason ?? null,
      },
      createdAt: now,
    }),
  ]);
}

async function persistFixtureSettlementArtifacts(
  store: ReturnType<typeof getStore>,
  fixture: FixtureRecord,
  settledSelections: Array<{
    marketKey: string;
    selectionKey: string;
    outcome: string;
    voidReason?: string | null;
  }>
) {
  const home = store.teams.find((t) => t.id === fixture.homeTeamId);
  const away = store.teams.find((t) => t.id === fixture.awayTeamId);
  const htInfo = getFirstHalfScoresFromFixture(fixture);
  const scoreStr = `${fixture.homeScore}-${fixture.awayScore}`;

  await upsertSqlMatchResult({
    fixtureId: fixture.id,
    externalId: fixture.externalId ?? null,
    provider: fixture.provider,
    homeTeam: home?.name ?? fixture.homeTeamId,
    awayTeam: away?.name ?? fixture.awayTeamId,
    homeScore: fixture.homeScore,
    awayScore: fixture.awayScore,
    halftimeHomeScore: htInfo.known ? htInfo.htH : null,
    halftimeAwayScore: htInfo.known ? htInfo.htA : null,
    matchStatus: fixture.status,
    statusDetail: fixture.statusLong ?? fixture.statusShort ?? fixture.status,
  });

  const uniqueKeys = new Set<string>();
  for (const s of settledSelections) {
    const k = `${fixture.id}:${s.marketKey}:${s.selectionKey}`;
    if (uniqueKeys.has(k)) continue;
    uniqueKeys.add(k);
    await upsertSqlMarketSettlement({
      id: generateId('ms'),
      fixtureId: fixture.id,
      marketKey: s.marketKey,
      selectionKey: s.selectionKey,
      outcome: s.outcome,
      voidReason: s.voidReason ?? null,
      resultScore: scoreStr,
    });
  }
}

async function settleBetOutcome(
  store: ReturnType<typeof getStore>,
  bet: BetRecord,
  outcome: 'WON' | 'LOST' | 'VOID' | 'CANCELLED',
  actor: UserRecord | null,
  reason?: string,
  overridePayoutPesewas?: number
): Promise<{
  bet: BetRecord;
  wallet: ReturnType<typeof getOrCreateWallet>;
  creditedGhs: number;
  alreadySettled?: boolean;
  payoutTransaction?: LedgerTransaction | null;
}> {
  const walletBefore = getOrCreateWallet(store, bet.userId);
  const betOwner = store.users.find((u) => u.id === bet.userId);
  const betOwnerEmail = betOwner?.email ?? '';

  if (bet.status !== 'PENDING') {
    if (outcome === 'WON' || outcome === 'VOID' || outcome === 'CANCELLED') {
      void raiseFinancialSecurityAlert(store, {
        alertType: 'DUPLICATE_PAYOUT_ATTEMPT',
        severity: 'HIGH',
        userId: bet.userId,
        userEmail: betOwnerEmail || null,
        actorUserId: actor?.id ?? null,
        actorEmail: actor?.email ?? 'SYSTEM',
        relatedEntityId: bet.id,
        title: 'Duplicate Bet Settlement / Payout Blocked',
        details: `Blocked attempt to settle already-${bet.status} ticket ${bet.reference} as ${outcome}.`,
        metadata: { betId: bet.id, reference: bet.reference, currentStatus: bet.status, attemptedOutcome: outcome },
      });
    }
    return { bet, wallet: walletBefore, creditedGhs: 0, alreadySettled: true, payoutTransaction: null };
  }

  if (!acquireBetLock(bet.id)) {
    return { bet, wallet: walletBefore, creditedGhs: 0, alreadySettled: false, payoutTransaction: null };
  }

  const prevSnapshot = {
    status: bet.status,
    settledAt: bet.settledAt,
    actualPayoutGhs: bet.actualPayoutGhs,
    profitGhs: bet.profitGhs,
    voidReason: bet.voidReason,
    selections: bet.selections.map((s) => ({ ...s })),
  };

  try {
    if (bet.status !== 'PENDING') {
      return { bet, wallet: getOrCreateWallet(store, bet.userId), creditedGhs: 0, alreadySettled: true, payoutTransaction: null };
    }

    const previousStatus = bet.status;
    const beforeState = {
      status: bet.status,
      combinedOdds: bet.combinedOdds,
      potentialWinGhs: bet.potentialWinGhs,
      selections: bet.selections.map((s) => ({
        fixtureId: s.fixtureId,
        status: s.status,
      })),
    };

    const settledAt = new Date().toISOString();
    const isVoidOrCancel = outcome === 'VOID' || outcome === 'CANCELLED';
    const normalizedOutcome = outcome === 'CANCELLED' ? 'VOID' : outcome;
    const effectiveReason =
      (reason ?? '').trim() ||
      (normalizedOutcome === 'VOID'
        ? 'Event voided/cancelled — stake returned'
        : `Settled as ${normalizedOutcome}`);

    const stakePesewas = toPesewas(bet.stakeGhs);
    const payoutPesewas =
      normalizedOutcome === 'WON'
        ? typeof overridePayoutPesewas === 'number' && Number.isFinite(overridePayoutPesewas)
          ? Math.max(0, Math.round(overridePayoutPesewas))
          : toPesewas(bet.potentialWinGhs)
        : isVoidOrCancel
          ? stakePesewas
          : 0;
    const payoutGhs = fromPesewas(payoutPesewas);
    const profitGhs = fromPesewas(calculateProfitPesewas(payoutPesewas, stakePesewas));

    bet.status = outcome;
    bet.settledAt = settledAt;
    bet.actualPayoutGhs = payoutGhs;
    bet.profitGhs = profitGhs;
    bet.settlementError = null;
    if (isVoidOrCancel) {
      bet.voidReason = effectiveReason;
    }

    bet.selections = bet.selections.map((s) => {
      const fx =
        store.fixtures.find((f) => f.id === s.fixtureId) ??
        (s.fixtureId.startsWith('vf-') ? resolveVirtualFixtureById(s.fixtureId) : null);
      const nextStatus = isVoidOrCancel
        ? 'VOID'
        : s.status === 'PENDING' || s.status === 'RUNNING'
          ? (normalizedOutcome as 'WON' | 'LOST' | 'VOID')
          : s.status;
      return {
        ...s,
        status: nextStatus,
        voidReason: nextStatus === 'VOID' ? (s.voidReason ?? effectiveReason) : s.voidReason ?? null,
        finalScore: s.finalScore ?? (fx ? `${fx.homeScore}-${fx.awayScore}` : null),
        settledAt: s.settledAt ?? settledAt,
      };
    });

    const historyEntry = recordBetHistory(store, bet, payoutGhs);

    // Execute settlement & payout credit inside a SINGLE atomic PostgreSQL FOR UPDATE transaction
    const atomicRes = await settleBetAtomicallyToSql({
      bet,
      outcome,
      payoutPesewas,
      userEmail: betOwnerEmail,
      adminId: actor?.id ?? null,
      reason: effectiveReason,
      historyEntry,
    });

    if (atomicRes.alreadySettled) {
      bet.status = atomicRes.currentStatus as BetRecord['status'];
      const currentWallet = atomicRes.wallet ?? getOrCreateWallet(store, bet.userId);
      if (normalizedOutcome === 'WON' || isVoidOrCancel) {
        void raiseFinancialSecurityAlert(store, {
          alertType: 'DUPLICATE_PAYOUT_ATTEMPT',
          severity: 'HIGH',
          userId: bet.userId,
          userEmail: betOwnerEmail || null,
          actorUserId: actor?.id ?? null,
          actorEmail: actor?.email ?? 'SYSTEM',
          relatedEntityId: bet.id,
          title: 'Concurrent / Duplicate Payout Blocked at Database Layer',
          details: `PostgreSQL row lock prevented duplicate ${outcome} payout for ticket ${bet.reference} (already ${atomicRes.currentStatus}).`,
          metadata: { betId: bet.id, reference: bet.reference, currentStatus: atomicRes.currentStatus },
        });
      }
      return {
        bet,
        wallet: currentWallet,
        creditedGhs: 0,
        alreadySettled: true,
        payoutTransaction: atomicRes.tx,
      };
    }

    const wallet = atomicRes.wallet ?? getOrCreateWallet(store, bet.userId);
    const creditedGhs = atomicRes.creditedGhs;

    if (normalizedOutcome === 'WON') {
      bet.winCelebratedAt = null;
      pushNotification(store, {
        userId: bet.userId,
        category: 'BET',
        title: 'Bet Won — Instant Payout Credited!',
        message: `${bet.reference} won! GHS ${payoutGhs.toFixed(2)} (Profit +GHS ${profitGhs.toFixed(2)}) has been credited to your STRIKEBET wallet${atomicRes.tx ? ` · Ref ${atomicRes.tx.reference}` : ''}.`,
      });
    } else if (normalizedOutcome === 'LOST') {
      settleCommissionForBet(bet, store);
      pushNotification(store, {
        userId: bet.userId,
        category: 'BET',
        title: 'Bet Settled — Lost',
        message: `${bet.reference} (GHS ${bet.stakeGhs.toFixed(2)}) has been settled as lost.`,
      });
    } else {
      pushNotification(store, {
        userId: bet.userId,
        category: 'BET',
        title: outcome === 'CANCELLED' ? 'Bet Cancelled & Stake Refunded' : 'Bet Voided & Stake Refunded',
        message: `${bet.reference} was ${outcome === 'CANCELLED' ? 'cancelled' : 'voided'} (${effectiveReason}). GHS ${payoutGhs.toFixed(2)} refunded to your wallet${atomicRes.tx ? ` · Ref ${atomicRes.tx.reference}` : ''}.`,
      });
    }

    pushAuditLog(
      store,
      actor,
      `BET_SETTLED_${outcome}`,
      'BET',
      bet.id,
      `${bet.reference} · Stake GHS ${bet.stakeGhs.toFixed(2)} · Payout GHS ${creditedGhs.toFixed(2)} · ${effectiveReason}${atomicRes.tx ? ` · TxRef ${atomicRes.tx.reference}` : ''}`
    );

    persistStore();
    await recordBetStatusAndAudit({
      bet,
      previousStatus,
      newStatus: outcome,
      actor,
      action: `BET_SETTLED_${outcome}`,
      reason: effectiveReason,
      beforeState,
      metadata: {
        creditedGhs,
        payoutPesewas,
        profitGhs,
      },
    });
    return { bet, wallet, creditedGhs, alreadySettled: false, payoutTransaction: atomicRes.tx };
  } catch (err) {
    bet.status = prevSnapshot.status;
    bet.settledAt = prevSnapshot.settledAt;
    bet.actualPayoutGhs = prevSnapshot.actualPayoutGhs;
    bet.profitGhs = prevSnapshot.profitGhs;
    bet.voidReason = prevSnapshot.voidReason;
    bet.selections = prevSnapshot.selections;
    bet.settlementError = err instanceof Error ? err.message : 'Settlement processing failed';
    void raiseFinancialSecurityAlert(store, {
      alertType: 'FAILED_SETTLEMENT_ATTEMPT',
      severity: 'HIGH',
      userId: bet.userId,
      userEmail: betOwnerEmail || null,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? 'SYSTEM',
      relatedEntityId: bet.id,
      title: 'Bet Settlement Transaction Failed',
      details: `Settlement of ticket ${bet.reference} as ${outcome} failed and was rolled back: ${bet.settlementError}`,
      metadata: { betId: bet.id, reference: bet.reference, attemptedOutcome: outcome, error: bet.settlementError },
    });
    persistStore();
    throw err;
  } finally {
    releaseBetLock(bet.id);
  }
}

async function evaluateSingleBetSelections(
  store: ReturnType<typeof getStore>,
  bet: BetRecord,
  actor: UserRecord | null
): Promise<{
  settled: boolean;
  outcome?: 'WON' | 'LOST' | 'VOID';
  creditedGhs: number;
}> {
  if (bet.status !== 'PENDING') return { settled: false, creditedGhs: 0 };

  let anyUpdated = false;
  const fixtureArtifacts = new Map<
    string,
    {
      fixture: FixtureRecord;
      entries: Array<{
        marketKey: string;
        selectionKey: string;
        outcome: string;
        voidReason?: string | null;
      }>;
    }
  >();

  for (const sel of bet.selections) {
    if (sel.status !== 'PENDING' && sel.status !== 'RUNNING') continue;
    const fx =
      store.fixtures.find((f) => f.id === sel.fixtureId) ??
      (sel.fixtureId.startsWith('vf-') ? resolveVirtualFixtureById(sel.fixtureId) : null);
    if (!fx) continue;

    if (fx.status === 'CANCELLED' || fx.status === 'POSTPONED') {
      sel.status = 'VOID';
      sel.voidReason =
        fx.status === 'CANCELLED'
          ? 'Match cancelled by official competition'
          : 'Match postponed — selection voided under sportsbook rules';
      sel.settledAt = new Date().toISOString();
      sel.finalScore = `${fx.homeScore}-${fx.awayScore}`;
      anyUpdated = true;
      const bucket = fixtureArtifacts.get(fx.id) ?? { fixture: fx, entries: [] };
      bucket.entries.push({
        marketKey: sel.marketKey,
        selectionKey: sel.selectionKey,
        outcome: 'VOID',
        voidReason: sel.voidReason,
      });
      fixtureArtifacts.set(fx.id, bucket);
      continue;
    }

    if (fx.status !== 'FT') continue;
    // Safety guard: never auto-settle real football bets using unverified or stale provider data
    if (
      actor === null &&
      fx.category === 'FOOTBALL' &&
      (fx.provider === 'HIGHLIGHTLY' || fx.provider === 'API_FOOTBALL')
    ) {
      const unifiedState = getLastUnifiedFootballSync();
      const hasValidScores =
        Number.isInteger(fx.homeScore) &&
        fx.homeScore >= 0 &&
        Number.isInteger(fx.awayScore) &&
        fx.awayScore >= 0;
      const updatedMs = fx.providerUpdatedAt ? Date.parse(fx.providerUpdatedAt) : NaN;
      const isFreshVerified =
        Boolean(fx.verifiedByProvider) &&
        Number.isFinite(updatedMs) &&
        Date.now() - updatedMs < 24 * 60 * 60 * 1000;
      if (!hasValidScores || !isFreshVerified || unifiedState?.stale) {
        continue;
      }
    }
    const legOutcome = evaluateSelectionOutcome(sel, fx);
    if (legOutcome !== 'PENDING') {
      sel.status = legOutcome;
      sel.finalScore = `${fx.homeScore}-${fx.awayScore}`;
      sel.settledAt = new Date().toISOString();
      if (legOutcome === 'VOID') {
        sel.voidReason =
          sel.marketKey === 'DRAW_NO_BET'
            ? `Draw No Bet push on ${fx.homeScore}-${fx.awayScore} draw`
            : 'Market push / void rule applied';
      }
      anyUpdated = true;
      const bucket = fixtureArtifacts.get(fx.id) ?? { fixture: fx, entries: [] };
      bucket.entries.push({
        marketKey: sel.marketKey,
        selectionKey: sel.selectionKey,
        outcome: legOutcome,
        voidReason: sel.voidReason ?? null,
      });
      fixtureArtifacts.set(fx.id, bucket);
    }
  }

  for (const item of fixtureArtifacts.values()) {
    await persistFixtureSettlementArtifacts(store, item.fixture, item.entries);
  }

  if (!anyUpdated) return { settled: false, creditedGhs: 0 };

  // System Bet settlement rules (Trixie, Patent, Yankee, Lucky 15, Heinz, Super Heinz, Goliath)
  if (bet.betType === 'SYSTEM' && bet.systemType) {
    const unitStake =
      typeof bet.unitStakeGhs === 'number' && bet.unitStakeGhs > 0
        ? bet.unitStakeGhs
        : bet.combinationCount && bet.combinationCount > 0
          ? Number((bet.stakeGhs / bet.combinationCount).toFixed(2))
          : bet.stakeGhs;
    const sysEval = evaluateSystemBetSettlement({
      systemType: bet.systemType,
      selections: bet.selections.map((s) => ({ status: s.status, oddsTaken: s.oddsTaken })),
      unitStakeGhs: unitStake,
      maxPotentialWinGhs: store.settings.maxPotentialWinGhs,
    });
    if (!sysEval.readyToSettle) {
      await persistSettledBetToSql(bet, getOrCreateWallet(store, bet.userId));
      return { settled: false, creditedGhs: 0 };
    }
    if (sysEval.outcome === 'VOID') {
      const firstReason =
        bet.selections.find((s) => s.voidReason)?.voidReason ??
        'All system selections voided — full stake returned';
      const res = await settleBetOutcome(store, bet, 'VOID', actor, firstReason);
      return { settled: true, outcome: 'VOID', creditedGhs: res.creditedGhs };
    }
    if (sysEval.outcome === 'WON') {
      const res = await settleBetOutcome(
        store,
        bet,
        'WON',
        actor,
        `System (${bet.systemType}) settled WON (${sysEval.winningCombosCount}/${sysEval.totalCombosCount} winning combinations)`,
        sysEval.payoutPesewas
      );
      return { settled: true, outcome: 'WON', creditedGhs: res.creditedGhs };
    }
    const res = await settleBetOutcome(
      store,
      bet,
      'LOST',
      actor,
      `System (${bet.systemType}) settled LOST (0/${sysEval.totalCombosCount} winning combinations)`
    );
    return { settled: true, outcome: 'LOST', creditedGhs: res.creditedGhs };
  }

  // Accumulator & Single settlement rules
  if (bet.selections.some((s) => s.status === 'LOST')) {
    const lostLeg = bet.selections.find((s) => s.status === 'LOST');
    const res = await settleBetOutcome(
      store,
      bet,
      'LOST',
      actor,
      `Auto-settled LOST (${lostLeg?.matchLabel ?? 'selection'} · ${lostLeg?.finalScore ?? 'FT'})`
    );
    return { settled: true, outcome: 'LOST', creditedGhs: res.creditedGhs };
  }

  const voidCalc = recalculateAccumulatorForVoids(bet, store.settings.maxPotentialWinGhs);

  if (voidCalc.allVoid) {
    const firstReason =
      bet.selections.find((s) => s.voidReason)?.voidReason ??
      'All selections voided — full stake returned';
    const res = await settleBetOutcome(store, bet, 'VOID', actor, firstReason);
    return { settled: true, outcome: 'VOID', creditedGhs: res.creditedGhs };
  }

  if (voidCalc.hasVoid) {
    if (!bet.originalCombinedOdds) {
      bet.originalCombinedOdds = bet.combinedOdds;
    }
    if (!bet.originalPotentialWinGhs) {
      bet.originalPotentialWinGhs = bet.potentialWinGhs;
    }
    bet.combinedOdds = voidCalc.adjustedOdds;
    bet.potentialWinGhs = voidCalc.adjustedPayoutGhs;
  }

  if (bet.selections.every((s) => s.status === 'WON' || s.status === 'VOID')) {
    const reason = voidCalc.hasVoid
      ? `Auto-settled WIN (accumulator odds adjusted to ${bet.combinedOdds.toFixed(2)} after void selection)`
      : 'Auto-settled WIN on verified full-time results';
    const res = await settleBetOutcome(store, bet, 'WON', actor, reason);
    return { settled: true, outcome: 'WON', creditedGhs: res.creditedGhs };
  }

  // Partially settled accumulator: some legs won/void, others still open/running -> persist updated leg states & adjusted odds
  await persistSettledBetToSql(bet, getOrCreateWallet(store, bet.userId));
  return { settled: false, creditedGhs: 0 };
}

async function evaluatePendingBetsForFixture(
  store: ReturnType<typeof getStore>,
  fixture: FixtureRecord,
  actor: UserRecord | null
): Promise<{
  settledBetsCount: number;
  wonBetsCount: number;
  lostBetsCount: number;
  voidBetsCount: number;
  totalCreditedGhs: number;
}> {
  let settledBetsCount = 0;
  let wonBetsCount = 0;
  let lostBetsCount = 0;
  let voidBetsCount = 0;
  let totalCreditedPesewas = 0;

  if (fixture.status !== 'FT' && fixture.status !== 'CANCELLED' && fixture.status !== 'POSTPONED') {
    return { settledBetsCount, wonBetsCount, lostBetsCount, voidBetsCount, totalCreditedGhs: 0 };
  }

  const candidateBets = store.bets.filter(
    (b) => b.status === 'PENDING' && b.selections.some((s) => s.fixtureId === fixture.id)
  );

  for (const bet of candidateBets) {
    const res = await evaluateSingleBetSelections(store, bet, actor);
    if (res.settled) {
      settledBetsCount += 1;
      if (res.outcome === 'WON') wonBetsCount += 1;
      else if (res.outcome === 'LOST') lostBetsCount += 1;
      else if (res.outcome === 'VOID') voidBetsCount += 1;
      totalCreditedPesewas += toPesewas(res.creditedGhs);
    }
  }

  return {
    settledBetsCount,
    wonBetsCount,
    lostBetsCount,
    voidBetsCount,
    totalCreditedGhs: fromPesewas(totalCreditedPesewas),
  };
}

async function autoSettlePendingBetsForUser(
  store: ReturnType<typeof getStore>,
  userId: string
): Promise<void> {
  const pendingBets = store.bets.filter((b) => b.userId === userId && b.status === 'PENDING');
  if (pendingBets.length === 0) return;

  for (const bet of pendingBets) {
    await evaluateSingleBetSelections(store, bet, null);
  }
}

let virtualSettlementInFlight: Promise<void> | null = null;
let publishedScheduleSyncInFlight: Promise<void> | null = null;

function buildAutoSpacedGoalEvents(
  plannedHomeGoals: number,
  plannedAwayGoals: number
): ScheduledGoalEvent[] {
  const total = plannedHomeGoals + plannedAwayGoals;
  if (total <= 0) return [];
  const teams: Array<'HOME' | 'AWAY'> = [];
  let h = plannedHomeGoals;
  let a = plannedAwayGoals;
  while (h > 0 || a > 0) {
    if (h >= a && h > 0) {
      teams.push('HOME');
      h -= 1;
    } else if (a > 0) {
      teams.push('AWAY');
      a -= 1;
    }
  }
  const spanStart = 12;
  const spanEnd = 86;
  return teams.map((team, idx) => {
    const minute =
      total === 1
        ? 42
        : Math.max(
            1,
            Math.min(90, Math.round(spanStart + ((spanEnd - spanStart) * idx) / (total - 1)))
          );
    return {
      id: generateId('sg'),
      minute,
      team,
      goals: 1,
      scorer: null,
    };
  });
}

function parsePublishedGoalSchedule(raw: unknown): PublishedGoalSchedule | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid goal schedule payload.');
  }
  const obj = raw as Record<string, unknown>;
  const enabled = Boolean(obj.enabled);
  const autoFinishAt90 = obj.autoFinishAt90 === undefined ? true : Boolean(obj.autoFinishAt90);

  if (!enabled) {
    return {
      enabled: false,
      plannedHomeGoals: 0,
      plannedAwayGoals: 0,
      autoFinishAt90,
      manualOverride: false,
      events: [],
    };
  }

  const rawEvents = Array.isArray(obj.events) ? obj.events : [];
  let events: ScheduledGoalEvent[] = [];

  if (rawEvents.length > 0) {
    if (rawEvents.length > 30) {
      throw new Error('A maximum of 30 scheduled goal times are allowed per game.');
    }
    events = rawEvents.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error(`Scheduled goal entry #${index + 1} is invalid.`);
      }
      const ev = item as Record<string, unknown>;
      const minuteNum = Number(ev.minute);
      if (!Number.isInteger(minuteNum) || minuteNum < 1 || minuteNum > 95) {
        throw new Error(
          `Scheduled goal #${index + 1} time must be a whole minute between 1 and 95.`
        );
      }
      const rawTeam = String(ev.team ?? '').trim().toUpperCase();
      if (rawTeam !== 'HOME' && rawTeam !== 'AWAY') {
        throw new Error(`Scheduled goal #${index + 1} team must be HOME or AWAY.`);
      }
      const goalsRaw = ev.goals === undefined || ev.goals === null || ev.goals === '' ? 1 : Number(ev.goals);
      if (!Number.isInteger(goalsRaw) || goalsRaw < 1 || goalsRaw > 20) {
        throw new Error(
          `Scheduled goal #${index + 1} goal amount must be a whole number between 1 and 20.`
        );
      }
      const rawScorer = typeof ev.scorer === 'string' ? ev.scorer.trim().slice(0, 40) : '';
      const rawId = typeof ev.id === 'string' ? ev.id.trim().slice(0, 40) : '';
      return {
        id: rawId || generateId('sg'),
        minute: minuteNum,
        team: rawTeam as 'HOME' | 'AWAY',
        goals: goalsRaw,
        scorer: rawScorer || null,
      };
    });
    events.sort((a, b) => a.minute - b.minute || (a.team === b.team ? 0 : a.team === 'HOME' ? -1 : 1));
  } else {
    const rawHome = Number(obj.plannedHomeGoals ?? 0);
    const rawAway = Number(obj.plannedAwayGoals ?? 0);
    if (!Number.isInteger(rawHome) || rawHome < 0 || rawHome > 30) {
      throw new Error('Planned home goals must be a whole number between 0 and 30.');
    }
    if (!Number.isInteger(rawAway) || rawAway < 0 || rawAway > 30) {
      throw new Error('Planned away goals must be a whole number between 0 and 30.');
    }
    events = buildAutoSpacedGoalEvents(rawHome, rawAway);
  }

  const plannedHomeGoals = events
    .filter((ev) => ev.team === 'HOME')
    .reduce((sum, ev) => sum + ev.goals, 0);
  const plannedAwayGoals = events
    .filter((ev) => ev.team === 'AWAY')
    .reduce((sum, ev) => sum + ev.goals, 0);

  if (plannedHomeGoals > 30 || plannedAwayGoals > 30) {
    throw new Error('Total planned goals cannot exceed 30 per team.');
  }

  return {
    enabled: true,
    plannedHomeGoals,
    plannedAwayGoals,
    autoFinishAt90,
    manualOverride: false,
    events,
  };
}

function buildPublicGoalEventsFromSchedule(
  fixture: FixtureRecord,
  store: ReturnType<typeof getStore>,
  dueEvents: ScheduledGoalEvent[]
): FixtureRecord['events'] {
  const homeTeam = store.teams.find((t) => t.id === fixture.homeTeamId);
  const awayTeam = store.teams.find((t) => t.id === fixture.awayTeamId);
  const homeName = homeTeam?.shortName || homeTeam?.name || 'Home';
  const awayName = awayTeam?.shortName || awayTeam?.name || 'Away';

  const result: FixtureRecord['events'] = [];
  for (const ev of dueEvents) {
    const count = Math.max(1, Math.min(20, Math.floor(ev.goals || 1)));
    const teamLabel = ev.team === 'HOME' ? homeName : awayName;
    for (let i = 0; i < count; i += 1) {
      const playerLabel = ev.scorer ? ev.scorer : `${teamLabel} Goal`;
      result.push({
        minute: ev.minute,
        extraMinute: ev.minute > 90 ? ev.minute - 90 : null,
        team: ev.team,
        type: 'GOAL',
        detail: 'Normal Goal',
        player: ev.scorer || null,
        assist: null,
        label: `${ev.minute}' ${playerLabel}`,
      });
    }
  }
  return result;
}

async function syncScheduledPublishedGames(store: ReturnType<typeof getStore>): Promise<void> {
  if (publishedScheduleSyncInFlight) {
    await publishedScheduleSyncInFlight;
    return;
  }

  const runSync = async () => {
    const nowMs = Date.now();
    let mutated = false;
    const newlyFinished: FixtureRecord[] = [];

    for (const fixture of store.fixtures) {
      if (fixture.provider !== 'ADMIN_PUBLISHED') continue;
      const schedule = fixture.goalSchedule;
      if (schedule?.manualOverride) continue;
      if (
        fixture.status === 'FT' ||
        fixture.status === 'CANCELLED' ||
        fixture.status === 'POSTPONED'
      ) {
        continue;
      }

      const kickoffMs = Date.parse(fixture.kickoffAt);
      if (Number.isNaN(kickoffMs)) continue;

      const elapsedMin = Math.floor((nowMs - kickoffMs) / 60_000);
      const hasScheduledGoals = Boolean(schedule && schedule.enabled);
      const maxEventMinute = hasScheduledGoals
        ? schedule!.events.reduce((max, ev) => Math.max(max, ev.minute), 0)
        : 0;
      const finishAtMin = Math.max(90, maxEventMinute);
      const shouldAutoFinish = hasScheduledGoals ? schedule!.autoFinishAt90 !== false : true;

      let nextStatus: FixtureStatus;
      let nextStatusShort: string;
      let nextStatusLong: string;
      let nextMinute: number;
      let dueEvents: ScheduledGoalEvent[] | null = null;

      if (elapsedMin < 0) {
        if (!hasScheduledGoals && (fixture.status === 'LIVE' || fixture.status === 'HT')) {
          // Admin manually started the game early; keep it live until finish
          continue;
        }
        nextStatus = 'UPCOMING';
        nextStatusShort = 'NS';
        nextStatusLong = 'Not Started';
        nextMinute = 0;
        if (hasScheduledGoals) dueEvents = [];
      } else if (elapsedMin >= finishAtMin && shouldAutoFinish) {
        nextStatus = 'FT';
        nextStatusShort = 'FT';
        nextStatusLong = 'Match Finished';
        nextMinute = finishAtMin;
        if (hasScheduledGoals) {
          dueEvents = schedule!.events.filter((ev) => ev.minute <= finishAtMin);
        }
      } else {
        const currentMinute = Math.min(finishAtMin, Math.max(1, elapsedMin));
        if (currentMinute === 45 && elapsedMin === 45) {
          nextStatus = 'HT';
          nextStatusShort = 'HT';
          nextStatusLong = 'Half Time';
        } else {
          nextStatus = 'LIVE';
          nextStatusShort = currentMinute <= 45 ? '1H' : '2H';
          nextStatusLong = 'In Play';
        }
        nextMinute = currentMinute;
        if (hasScheduledGoals) {
          dueEvents = schedule!.events.filter((ev) => ev.minute <= currentMinute);
        }
      }

      const nextHomeScore = dueEvents
        ? dueEvents.filter((ev) => ev.team === 'HOME').reduce((sum, ev) => sum + ev.goals, 0)
        : fixture.homeScore;
      const nextAwayScore = dueEvents
        ? dueEvents.filter((ev) => ev.team === 'AWAY').reduce((sum, ev) => sum + ev.goals, 0)
        : fixture.awayScore;
      const existingEvents = Array.isArray(fixture.events) ? fixture.events : [];
      const nextEvents = dueEvents
        ? buildPublicGoalEventsFromSchedule(fixture, store, dueEvents)
        : existingEvents;

      const changed =
        fixture.status !== nextStatus ||
        fixture.statusShort !== nextStatusShort ||
        fixture.minute !== nextMinute ||
        fixture.homeScore !== nextHomeScore ||
        fixture.awayScore !== nextAwayScore ||
        existingEvents.length !== nextEvents.length;

      if (changed) {
        fixture.status = nextStatus;
        fixture.statusShort = nextStatusShort;
        fixture.statusLong = nextStatusLong;
        fixture.minute = nextMinute;
        fixture.homeScore = nextHomeScore;
        fixture.awayScore = nextAwayScore;
        fixture.events = nextEvents;
        fixture.updatedAt = new Date(nowMs).toISOString();
        mutated = true;

        if (nextStatus === 'FT') {
          newlyFinished.push(fixture);
        }
      }
    }

    if (mutated) {
      await persistPublishedGamesToSql();
    }

    for (const finishedFixture of newlyFinished) {
      try {
        await evaluatePendingBetsForFixture(store, finishedFixture, null);
      } catch (err) {
        console.error(
          `[PublishedGames] Auto-settlement failed for fixture ${finishedFixture.id}:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  };

  publishedScheduleSyncInFlight = runSync().finally(() => {
    publishedScheduleSyncInFlight = null;
  });
  await publishedScheduleSyncInFlight;
}

async function ensureVirtualRoundSyncedAndSettled(store: ReturnType<typeof getStore>) {
  await syncScheduledPublishedGames(store);
  const syncResult = syncVirtualFixturesIntoStore(store);

  // Immediately settle ALL pending bets whose fixtures (virtual, real football, or admin-published) have finished
  const finishedFixtureIds = new Set<string>(
    store.fixtures
      .filter((f) => f.status === 'FT' || f.status === 'CANCELLED' || f.status === 'POSTPONED')
      .map((f) => f.id)
  );

  const pendingUsersToSettle = new Set<string>();
  for (const bet of store.bets) {
    if (bet.status !== 'PENDING') continue;
    const hasFinishedLeg = bet.selections.some((s) => {
      if (finishedFixtureIds.has(s.fixtureId)) return true;
      if (s.fixtureId.startsWith('vf-')) {
        const vf = resolveVirtualFixtureById(s.fixtureId);
        return Boolean(vf && (vf.status === 'FT' || vf.status === 'CANCELLED'));
      }
      return false;
    });
    if (hasFinishedLeg) {
      pendingUsersToSettle.add(bet.userId);
    }
  }

  if (pendingUsersToSettle.size > 0 && !virtualSettlementInFlight) {
    virtualSettlementInFlight = (async () => {
      for (const uid of pendingUsersToSettle) {
        await autoSettlePendingBetsForUser(store, uid);
      }
    })().finally(() => {
      virtualSettlementInFlight = null;
    });
    await virtualSettlementInFlight;
  }

  return syncResult;
}

function getPaymentApprovalStatus(store: ReturnType<typeof getStore>) {
  const s = store.settings;
  const markupPayCfg = getMarkupPayConfigStatus();
  const markupProvider = store.paymentProviders.find((p) => p.code === 'MARKUP_PAY');
  const ghanaLicenseVerified = Boolean(s.ghanaLicenseVerified);
  const markupPayApproved = Boolean(s.markupPayApproved);
  const mtnMomoApproved = Boolean(s.mtnMomoApproved);
  const realMoneyBettingEnabled = Boolean(s.realMoneyBettingEnabled);
  const sandboxTestingDisabled = Boolean(s.sandboxTestingDisabled);
  const markupPayCredentialsConfigured = markupPayCfg.configured;
  const markupPayLiveKeysPresent = markupPayCfg.configured && markupPayCfg.keyType === 'LIVE';
  const webhookSecretConfigured = markupPayCfg.hasWebhookSecret;

  const missingRequirements: string[] = [];
  if (!ghanaLicenseVerified) {
    missingRequirements.push('Ghana Gaming Commission operator license verification');
  }
  if (!markupPayApproved) {
    missingRequirements.push('Markup Pay merchant & live gateway approval');
  }
  if (!mtnMomoApproved) {
    missingRequirements.push('MTN Mobile Money (MoMo) collections approval via Markup Pay');
  }
  if (!realMoneyBettingEnabled) {
    missingRequirements.push('Owner real-money operations activation');
  }
  if (!sandboxTestingDisabled) {
    missingRequirements.push('Owner switch to disable sandbox testing mode');
  }
  if (!markupPayLiveKeysPresent) {
    missingRequirements.push('Live Markup Pay server credentials (pk_live_* MARKUP_PAY_API_KEY & MARKUP_PAY_API_SECRET)');
  }
  if (!webhookSecretConfigured) {
    missingRequirements.push('Verified Markup Pay webhook signing secret (MARKUP_PAY_WEBHOOK_SECRET)');
  }

  const liveMtnMomoDepositsAllowed =
    ghanaLicenseVerified &&
    markupPayApproved &&
    mtnMomoApproved &&
    realMoneyBettingEnabled &&
    sandboxTestingDisabled &&
    markupPayLiveKeysPresent &&
    webhookSecretConfigured;

  const sandboxModeActive =
    !sandboxTestingDisabled ||
    !liveMtnMomoDepositsAllowed ||
    markupProvider?.mode === 'SANDBOX' ||
    markupPayCfg.keyType === 'TEST';

  return {
    ghanaLicenseVerified,
    markupPayApproved,
    mtnMomoApproved,
    realMoneyBettingEnabled,
    sandboxTestingDisabled,
    markupPayCredentialsConfigured,
    markupPayKeyType: markupPayCfg.keyType,
    markupPayGatewayMode: markupProvider?.mode ?? 'SANDBOX',
    webhookSecretConfigured,
    webhookUrl: `${PUBLIC_SITE_URL}/api/webhooks/markuppay`,
    liveMtnMomoDepositsAllowed,
    sandboxModeActive,
    sandboxTestingAvailable: !sandboxTestingDisabled,
    webhookOnlyConfirmationEnforced: true,
    screenshotCreditingAllowed: false,
    missingRequirements,
    ghanaLicenseNumber: s.ghanaLicenseNumber ?? '',
    paymentApprovalNote: s.paymentApprovalNote ?? '',
    paymentApprovalUpdatedAt: s.paymentApprovalUpdatedAt ?? null,
    complianceNotice: s.complianceNotice,
  };
}

const DEFAULT_DEPOSIT_MAINTENANCE_MSG =
  'Deposits are temporarily paused for scheduled maintenance. Please check back shortly.';
const DEFAULT_WITHDRAWAL_MAINTENANCE_MSG =
  'Withdrawals are temporarily paused for scheduled maintenance. Your balance is safe—please try again shortly.';

function sanitizeMaintenanceMessage(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, 500);
}

function getMaintenanceStatus(store: ReturnType<typeof getStore>) {
  const s = store.settings;
  return {
    depositsLocked: Boolean(s.depositsLocked),
    withdrawalsLocked: Boolean(s.withdrawalsLocked),
    depositsMaintenanceMessage: sanitizeMaintenanceMessage(s.depositsMaintenanceMessage ?? ''),
    withdrawalsMaintenanceMessage: sanitizeMaintenanceMessage(s.withdrawalsMaintenanceMessage ?? ''),
    maintenanceUpdatedAt: s.maintenanceUpdatedAt ?? null,
    maintenanceUpdatedBy: s.maintenanceUpdatedBy ?? null,
  };
}

// ---------- HEALTH & SETUP STATUS ----------
app.get('/api/health', async (_req, res, next) => {
  try {
    const database = await checkDatabaseHealth();
    if (database.configured && database.connected) {
      try {
        await ensureStoreHydrated();
        await refreshPlatformSettingsFromSql();
      } catch {
        // Non-fatal during health probe
      }
    }
    const store = getStore();
    const apiFootballConfigured = Boolean(readApiFootballKey());
    const highlightlyConfigured = Boolean(readHighlightlyApiKey());
    const footballConfigured = apiFootballConfigured || highlightlyConfigured;

    if (footballConfigured) {
      try {
        await maybeAutoSyncActiveFootballProvider(store, persistStore);
      } catch {
        // Error captured in getLastFootballSync()
      }
    }

    const sessionSecretStatus = getSessionSecretStatus();
    const markupPayStatus = getMarkupPayConfigStatus();
    const configuredPaymentProviders = store.paymentProviders
      .filter((p) => p.enabled && isProviderConfigured(p))
      .map((p) => p.code);
    const casinoStatus = getCasinoProviderStatus();
    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
    const realFootballFixtures = store.fixtures.filter(
      (f) => f.category === 'FOOTBALL' && f.provider !== 'CATALOG'
    );
    const liveFootballCount = realFootballFixtures.filter(
      (f) => f.status === 'LIVE' || f.status === 'HT'
    ).length;
    const completedFootballCount = realFootballFixtures.filter((f) => f.status === 'FT').length;
    const upcomingFootballCount = realFootballFixtures.filter((f) => f.status === 'UPCOMING').length;
    const lastFootballSync = getLastFootballSync();
    const apiFootballQuota = getApiFootballQuotaStatus();
    const footballStatus = !footballConfigured
      ? 'UNCONFIGURED'
      : lastFootballSync?.status ?? (realFootballFixtures.length > 0 ? 'SYNCED' : 'PENDING');

    const missingProductionEnvVars: string[] = [];
    if (!database.configured) missingProductionEnvVars.push('DATABASE_URL');
    if (!sessionSecretStatus.configured) missingProductionEnvVars.push('SESSION_SECRET');
    if (!PUBLIC_SITE_URL_CONFIGURED) missingProductionEnvVars.push('NEXT_PUBLIC_SITE_URL');
    if (!highlightlyConfigured && !apiFootballConfigured) {
      missingProductionEnvVars.push('HIGHLIGHTLY_API_KEY');
    }
    if (!markupPayStatus.hasPublicKey) missingProductionEnvVars.push('MARKUP_PAY_API_KEY');
    if (!markupPayStatus.hasSecretKey) missingProductionEnvVars.push('MARKUP_PAY_API_SECRET');
    if (!markupPayStatus.hasWebhookSecret) missingProductionEnvVars.push('MARKUP_PAY_WEBHOOK_SECRET');

    const productionDbReady = !isProductionRuntime() || (database.configured && database.connected);
    const overallHealthy =
      productionDbReady && (!isProductionRuntime() || sessionSecretStatus.configured);

    res.json({
      ok: overallHealthy,
      status: overallHealthy ? 'healthy' : 'degraded',
      service: 'STRIKEBET',
      runtime: process.env.VERCEL ? 'vercel' : 'node',
      siteUrl: {
        configured: PUBLIC_SITE_URL_CONFIGURED,
        origin: PUBLIC_SITE_URL,
      },
      database: {
        ...database,
        productionMemoryFallbackDisabled: isProductionRuntime(),
      },
      auth: {
        mode: 'native-session',
        emailPasswordEnabled: true,
        sessionCookieEnabled: true,
        sessionSecretConfigured: sessionSecretStatus.configured,
        sessionSigningMode: sessionSecretStatus.mode,
        ...(sessionSecretStatus.error ? { error: sessionSecretStatus.error } : {}),
      },
      integrations: {
        payments: configuredPaymentProviders.length > 0 ? 'active' : 'inactive',
        configuredPaymentProviders,
        football: footballConfigured ? 'active' : 'inactive',
        casino: casinoStatus.configured ? 'active' : 'inactive',
        smtp: smtpConfigured ? 'active' : 'inactive',
      },
      football: {
        primaryProvider: 'HIGHLIGHTLY',
        secondaryProvider: 'API_FOOTBALL',
        activeProvider: store.settings.activeFootballProvider,
        apiFootballConfigured,
        apiFootballConnected:
          apiFootballConfigured &&
          (realFootballFixtures.some((f) => f.provider === 'API_FOOTBALL' || Boolean(f.apiFootballFixtureId))),
        apiFootballBaseUrl: 'https://v3.football.api-sports.io',
        liveProvider: 'HIGHLIGHTLY',
        highlightlyConfigured,
        highlightlyRapidApiMode: isHighlightlyRapidApiMode(),
        highlightlyConnected:
          highlightlyConfigured &&
          (getLastHighlightlyLiveSync()?.ok === true ||
            realFootballFixtures.some((f) => f.provider === 'HIGHLIGHTLY' || Boolean(f.highlightlyFixtureId))),
        highlightlyBaseUrl: getHighlightlyBaseUrl(),
        highlightlyLiveCount: realFootballFixtures.filter(
          (f) => (f.provider === 'HIGHLIGHTLY' || Boolean(f.highlightlyFixtureId)) && (f.status === 'LIVE' || f.status === 'HT')
        ).length,
        timezone: 'Africa/Accra',
        status: footballStatus,
        realFixtureCount: realFootballFixtures.length,
        fixtureCount: realFootballFixtures.length,
        liveCount: liveFootballCount,
        upcomingCount: upcomingFootballCount,
        completedCount: completedFootballCount,
        quota: apiFootballQuota,
        highlightlyMonitor: getHighlightlyMonitorStatus(),
        lastSync: lastFootballSync,
        lastLiveSync: getLastHighlightlyLiveSync(),
        unifiedSync: getLastUnifiedFootballSync(),
      },
      oddsEngine: {
        mode: store.settings.useIndependentOdds ? 'INDEPENDENT_ENGINE' : 'EXTERNAL_PROVIDER',
        active: true,
      },
      payments: {
        markupPayConfigured: markupPayStatus.configured,
        markupPayBaseUrl: markupPayStatus.baseUrl,
        markupPayInitEndpoint: markupPayStatus.initEndpoint,
        markupPayKeyType: markupPayStatus.keyType,
        markupPayDiagnostics: {
          apiKeyEnvVar: markupPayStatus.apiKeyEnvVar,
          apiSecretEnvVar: markupPayStatus.apiSecretEnvVar,
          secretType: markupPayStatus.secretType,
          keySecretModeMismatch: markupPayStatus.keySecretModeMismatch,
          apiKeySanitized: markupPayStatus.apiKeySanitized,
          apiSecretSanitized: markupPayStatus.apiSecretSanitized,
          signingAlgorithm: 'v1=HMAC_SHA256(BASE64(SHA256(secret)), METHOD\\nPATH\\nTS\\nSHA256(BODY))',
        },
        webhookSecretConfigured: markupPayStatus.hasWebhookSecret,
        webhookUrl: `${PUBLIC_SITE_URL}/api/webhooks/markuppay`,
        approvals: getPaymentApprovalStatus(store),
        maintenance: getMaintenanceStatus(store),
      },
      webhook: {
        provider: 'MARKUP_PAY',
        configured: markupPayStatus.hasWebhookSecret,
        url: `${PUBLIC_SITE_URL}/api/webhooks/markuppay`,
      },
      missingProductionEnvVars,
    });
  } catch (err) {
    next(err);
  }
});

// Lazily hydrate from PostgreSQL on incoming API requests (never blocks or crashes if DB is unavailable)
app.use('/api', async (req, _res, next) => {
  if (req.path === '/health') return next();
  try {
    await ensureStoreHydrated();
  } catch (err) {
    console.warn(
      '[db] Continuing with baseline store after hydration error:',
      err instanceof Error ? err.message : 'unknown'
    );
  }
  next();
});

app.get('/api/auth/setup-status', async (_req, res, next) => {
  try {
    await refreshPlatformSettingsFromSql();
    const store = getStore();
    const hasAdmin = store.users.some((u) => u.role === 'ADMIN');
    const envAdminPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
    res.json({
      adminClaimAvailable: !hasAdmin && !envAdminPasscodeSet,
      envAdminPasscodeSet,
      hasAdmin,
      ownerEmail: OWNER_EMAIL,
      realMoneyBettingEnabled:
        store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled),
      complianceNotice: store.settings.complianceNotice,
    });
  } catch (err) {
    next(err);
  }
});

// ---------- AUTH ROUTES ----------
app.post('/api/auth/claim-admin', authLimiter, async (req, res, next) => {
  try {
    assertSessionSecretConfigured();
    const store = getStore();
    const hasAdmin = store.users.some((u) => u.role === 'ADMIN');
    const envAdminPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
    if (hasAdmin || envAdminPasscodeSet) {
      return res.status(409).json({
        error: 'Administrator account has already been initialized or is managed via environment passcode.',
      });
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const fullName = String(req.body?.fullName ?? 'Platform Administrator').trim();

    if (!email.includes('@') || password.length < 8) {
      return res.status(400).json({ error: 'Valid email and password (min 8 characters) are required.' });
    }

    const existing = await resolveUserByEmail(email, { preferFreshSql: true });
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const now = new Date().toISOString();
    const admin: UserRecord = {
      id: generateId('usr'),
      accountId: generateAccountId(),
      email,
      passwordHash: hashPassword(password),
      role: 'ADMIN',
      status: 'ACTIVE',
      fullName,
      phone: '',
      dateOfBirth: '1990-01-01',
      ageVerified: true,
      emailVerified: true,
      phoneVerified: false,
      kycStatus: 'VERIFIED',
      dailyDepositLimitGhs: 50000,
      dailyLossLimitGhs: 25000,
      selfExcludedUntil: null,
      referredBySubAdminId: null,
      referralCodeUsed: null,
      createdAt: now,
      updatedAt: now,
    };

    store.users.push(admin);
    ensureOwnerSubAdminProfile(store, admin);
    const wallet = getOrCreateWallet(store, admin.id);
    pushAuditLog(store, admin, 'ADMIN_CLAIMED', 'USER', admin.id, 'First-run administrator claimed');
    const persistResult = await persistUserAndWallet(admin, wallet);
    if (isDatabaseConfigured() && !persistResult.persistedToSql) {
      store.users = store.users.filter((u) => u.id !== admin.id);
      store.wallets = store.wallets.filter((w) => w.userId !== admin.id);
      return res.status(503).json({
        error: 'Unable to save administrator account to database. Please try again.',
      });
    }

    console.info(`[auth] claim-admin ok userId=${admin.id} sql=${persistResult.persistedToSql}`);
    const token = signSessionToken(admin.id, admin.role);
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: { ...sanitizeUser(admin), permissions: [...DEFAULT_ADMIN_PERMISSIONS] },
      wallet,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/register', authLimiter, registerLimiter, async (req, res, next) => {
  try {
    assertSessionSecretConfigured();
    assertProductionDatabaseConfigured();
    const store = getStore();
    // Basic anti-bot honeypot protection
    const honeypot = String(req.body?.website ?? '').trim();
    if (honeypot.length > 0) {
      return res.status(400).json({ error: 'Unable to process registration request.' });
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const confirmPassword =
      req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;
    const fullName = String(req.body?.fullName ?? '')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .trim();
    const rawPhone = String(req.body?.phone ?? '').trim();
    const phone = rawPhone.replace(/[^\d+\s()-]/g, '').slice(0, 24);
    const phoneDigits = phone.replace(/[^\d]/g, '');
    const dateOfBirth = String(req.body?.dateOfBirth ?? '').trim();
    const referralCode = String(req.body?.referralCode ?? '').trim().toUpperCase().slice(0, 32);
    const termsAccepted = req.body?.termsAccepted;

    if (!fullName || fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (phone && (phoneDigits.length < 7 || phoneDigits.length > 15)) {
      return res.status(400).json({ error: 'Please enter a valid phone number.' });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    }
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return res
        .status(400)
        .json({ error: 'Password must include at least one letter and one number.' });
    }
    if (confirmPassword !== undefined && confirmPassword !== password) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }
    if (termsAccepted === false) {
      return res
        .status(400)
        .json({ error: 'You must accept the Terms and Conditions and Privacy Policy to register.' });
    }
    if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      return res.status(400).json({ error: 'Date of birth is required for 18+ age verification.' });
    }
    const age = calculateAgeYears(dateOfBirth);
    if (age === null || age < 18) {
      return res.status(403).json({ error: 'You must be at least 18 years old to register on STRIKEBET.' });
    }
    if (age > 120) {
      return res.status(400).json({ error: 'Please enter a valid date of birth.' });
    }
    const existingEmailUser = await resolveUserByEmail(email, { preferFreshSql: true });
    if (existingEmailUser) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

  let referredBySubAdminId: string | null = null;
  let validRefCode: string | null = null;
  if (referralCode) {
    const sub = store.subAdmins.find(
      (s) => s.referralCode.toUpperCase() === referralCode && s.status === 'ACTIVE'
    );
    if (sub) {
      referredBySubAdminId = sub.userId;
      validRefCode = sub.referralCode;
    }
  }

  const now = new Date().toISOString();
  const emailCode = generateNumericCode();
  const phoneCode = generateNumericCode();
  const isOwnerReg = email === OWNER_EMAIL;
  const user: UserRecord = {
    id: generateId('usr'),
    accountId: generateAccountId(),
    email,
    passwordHash: hashPassword(password),
    role: isOwnerReg ? 'ADMIN' : 'USER',
    status: 'ACTIVE',
    fullName,
    phone,
    dateOfBirth,
    ageVerified: age >= 18,
    emailVerified: isOwnerReg ? true : false,
    phoneVerified: false,
    verificationCode: isOwnerReg ? null : emailCode,
    phoneVerificationCode: phoneCode,
    kycStatus: isOwnerReg ? 'VERIFIED' : 'UNVERIFIED',
    dailyDepositLimitGhs: isOwnerReg ? 50000 : 5000,
    dailyLossLimitGhs: isOwnerReg ? 25000 : 2000,
    selfExcludedUntil: null,
    referredBySubAdminId: isOwnerReg ? null : referredBySubAdminId,
    referralCodeUsed: isOwnerReg ? null : validRefCode,
    createdAt: now,
    updatedAt: now,
  };

  store.users.push(user);
  ensureOwnerSubAdminProfile(store, user);
  const wallet = getOrCreateWallet(store, user.id);

  store.loginHistory.unshift({
    id: generateId('log'),
    userId: user.id,
    ipAddress: getClientIp(req),
    userAgent: String(req.headers['user-agent'] ?? 'Unknown').slice(0, 180),
    success: true,
    createdAt: now,
  });

  pushNotification(store, {
    userId: user.id,
    category: 'VERIFICATION',
    title: isOwnerReg ? 'Owner Account Activated' : 'Verify your account',
    message: isOwnerReg
      ? `STRIKEBET owner privileges granted to ${OWNER_EMAIL}.`
      : `Welcome to STRIKEBET (${user.accountId}). Complete email, phone, and identity verification in My Account.`,
  });

    const persistResult = await persistUserAndWallet(user, wallet);
    if (isDatabaseConfigured() && !persistResult.persistedToSql) {
      store.users = store.users.filter((u) => u.id !== user.id);
      store.wallets = store.wallets.filter((w) => w.userId !== user.id);
      console.error(
        `[auth] register aborted: PostgreSQL write failed for ${maskIdentifier(email)} (error=${persistResult.sqlError ?? 'unknown'})`
      );
      return res.status(503).json({
        error: 'Unable to save your account right now. Please try again in a moment.',
      });
    }
    if (process.env.VERCEL && !isDatabaseConfigured()) {
      console.warn(
        '[auth] WARNING: Running on Vercel without DATABASE_URL or POSTGRES_URL. Registered users exist only in ephemeral instance memory.'
      );
    }

    console.info(
      `[auth] register ok userId=${user.id} email=${maskIdentifier(email)} sql=${persistResult.persistedToSql}`
    );

    const token = signSessionToken(user.id, user.role);
    setSessionCookie(req, res, token);
    const subAdmin = getSubAdminRecord(store, user.id);
    const allowLocalSandboxCodes = !isProductionRuntime() && !process.env.SMTP_HOST?.trim();
    res.status(201).json({
      token,
      user: { ...sanitizeUser(user), permissions: subAdmin?.permissions ?? [] },
      wallet,
      // Only shown in local development when SMTP is not configured; never exposed in production
      sandboxVerificationHint: allowLocalSandboxCodes
        ? {
            emailCode,
            phoneCode,
            note: 'Local dev mode (SMTP not configured): verification codes are shown here for testing.',
          }
        : undefined,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', authLimiter, async (req, res, next) => {
  try {
    assertSessionSecretConfigured();
    assertProductionDatabaseConfigured();
    const store = getStore();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const now = new Date().toISOString();

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    // Support ADMIN_PASSCODE override when configured via server env
    const envAdminPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envAdminPasscode && email === 'admin@strikebet.local') {
      const a = Buffer.from(password);
      const b = Buffer.from(envAdminPasscode);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        let admin = await resolveUserByEmail('admin@strikebet.local', { preferFreshSql: true });
        if (!admin) {
          admin = {
            id: generateId('usr'),
            accountId: generateAccountId(),
            email: 'admin@strikebet.local',
            passwordHash: hashPassword(envAdminPasscode),
            role: 'ADMIN',
            status: 'ACTIVE',
            fullName: 'Platform Administrator',
            phone: '',
            dateOfBirth: '1990-01-01',
            ageVerified: true,
            emailVerified: true,
            phoneVerified: false,
            kycStatus: 'VERIFIED',
            dailyDepositLimitGhs: 50000,
            dailyLossLimitGhs: 25000,
            selfExcludedUntil: null,
            referredBySubAdminId: null,
            referralCodeUsed: null,
            createdAt: now,
            updatedAt: now,
          };
          store.users.push(admin);
        }
        const adminWallet = getOrCreateWallet(store, admin.id);
        await persistUserAndWallet(admin, adminWallet);
        const freshAdminWallet = await refreshWalletOverviewFromSql(admin.id);
        const token = signSessionToken(admin.id, 'ADMIN');
        setSessionCookie(req, res, token);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
        console.info(`[auth] login ok userId=${admin.id} role=ADMIN`);
        return res.json({
          token,
          user: { ...sanitizeUser(admin), permissions: [...DEFAULT_ADMIN_PERMISSIONS] },
          wallet: freshAdminWallet.wallet,
        });
      }
    }

    const user = await resolveUserByEmail(email, { preferFreshSql: true });
    if (!user) {
      console.warn(
        `[auth] login failed email=${maskIdentifier(email)} reason=user_not_found sqlConfigured=${isDatabaseConfigured()}`
      );
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const passwordValid = verifyPassword(password, user.passwordHash);
    if (!passwordValid) {
      console.warn(
        `[auth] login failed userId=${user.id} email=${maskIdentifier(email)} reason=password_mismatch`
      );
      store.loginHistory.unshift({
        id: generateId('log'),
        userId: user.id,
        ipAddress: getClientIp(req),
        userAgent: String(req.headers['user-agent'] ?? 'Unknown').slice(0, 180),
        success: false,
        createdAt: now,
      });
      persistStore();
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    if (user.status === 'SUSPENDED' && !isOwnerUser(user)) {
      console.warn(`[auth] login blocked userId=${user.id} reason=suspended`);
      return res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
    }

    ensureOwnerSubAdminProfile(store, user);

    store.loginHistory.unshift({
      id: generateId('log'),
      userId: user.id,
      ipAddress: getClientIp(req),
      userAgent: String(req.headers['user-agent'] ?? 'Unknown').slice(0, 180),
      success: true,
      createdAt: now,
    });
    persistStore();

    const token = signSessionToken(user.id, user.role);
    setSessionCookie(req, res, token);
    const subAdmin = getSubAdminRecord(store, user.id);
    const freshWallet = await refreshWalletOverviewFromSql(user.id);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    console.info(`[auth] login ok userId=${user.id} role=${user.role}`);
    res.json({
      token,
      user: { ...sanitizeUser(user), permissions: subAdmin?.permissions ?? [] },
      wallet: freshWallet.wallet,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', (req: AuthedRequest, res) => {
  const candidates = extractSessionCandidates(req);
  const cookieOnly =
    candidates.length > 0 && candidates.every((candidate) => candidate.source === 'cookie');
  if (cookieOnly && !hasValidCookieCsrf(req)) {
    return res.status(403).json({ error: 'Invalid request origin.' });
  }
  for (const candidate of candidates) {
    revokeSessionToken(candidate.token);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser!;
    ensureOwnerSubAdminProfile(store, user);
    const freshWallet = await refreshWalletOverviewFromSql(user.id);
    const subAdmin = store.subAdmins.find((s) => s.userId === user.id) ?? null;
    if (subAdmin && subAdmin.status === 'ACTIVE' && user.role === 'USER') {
      user.role = 'SUB_ADMIN';
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.json({
      token: req.authToken,
      user: { ...sanitizeUser(user), permissions: subAdmin?.permissions ?? [] },
      wallet: freshWallet.wallet,
      subAdmin,
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/auth/profile', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser!;
    const fullName = String(req.body?.fullName ?? user.fullName).trim();
    const phone = String(req.body?.phone ?? user.phone).trim();
    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Full name must be at least 2 characters.' });
    }
    const phoneChanged = phone !== user.phone;
    user.fullName = fullName;
    user.phone = phone;
    if (phoneChanged) {
      user.phoneVerified = false;
      user.phoneVerificationCode = generateNumericCode();
    }
    user.updatedAt = new Date().toISOString();
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    const allowLocalSandboxCode = !isProductionRuntime() && !process.env.SMTP_HOST?.trim();
    res.json({
      user: sanitizeUser(user),
      sandboxPhoneCode:
        phoneChanged && allowLocalSandboxCode ? user.phoneVerificationCode : undefined,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/send-verification', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser!;
    const channel = String(req.body?.channel ?? 'EMAIL').toUpperCase();
    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
    if (isProductionRuntime() && !smtpConfigured) {
      return res.status(503).json({
        code: 'INTEGRATION_INACTIVE',
        error: 'Verification delivery is currently inactive until SMTP credentials are configured.',
      });
    }
    const code = generateNumericCode();
    if (channel === 'PHONE') {
      user.phoneVerificationCode = code;
    } else {
      user.verificationCode = code;
    }
    user.updatedAt = new Date().toISOString();
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    res.json({
      ok: true,
      channel,
      message: smtpConfigured
        ? `Verification code dispatched to your ${channel.toLowerCase()}.`
        : `Local dev mode (SMTP not configured): use verification code ${code}.`,
      sandboxCode: !isProductionRuntime() && !smtpConfigured ? code : undefined,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/verify-email', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser!;
    const code = String(req.body?.code ?? '').trim();
    if (!user.verificationCode || user.verificationCode !== code) {
      return res.status(400).json({ error: 'Invalid verification code.' });
    }
    user.emailVerified = true;
    user.verificationCode = null;
    user.updatedAt = new Date().toISOString();
    pushNotification(store, {
      userId: user.id,
      category: 'VERIFICATION',
      title: 'Email Verified',
      message: 'Your email address has been verified.',
    });
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/verify-phone', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser!;
    const code = String(req.body?.code ?? '').trim();
    if (!user.phoneVerificationCode || user.phoneVerificationCode !== code) {
      return res.status(400).json({ error: 'Invalid phone verification code.' });
    }
    user.phoneVerified = true;
    user.phoneVerificationCode = null;
    user.updatedAt = new Date().toISOString();
    pushNotification(store, {
      userId: user.id,
      category: 'VERIFICATION',
      title: 'Phone Verified',
      message: 'Your mobile number has been verified for Ghana MoMo alerts.',
    });
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/request-password-reset', authLimiter, async (req, res, next) => {
  try {
    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
    if (isProductionRuntime() && !smtpConfigured) {
      return res.status(503).json({
        code: 'INTEGRATION_INACTIVE',
        error: 'Password reset email delivery is currently inactive until SMTP credentials are configured.',
      });
    }
    const store = getStore();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const user = await resolveUserByEmail(email, { preferFreshSql: true });
    if (!user) {
      // Generic response prevents email enumeration
      return res.json({
        ok: true,
        message: 'If an account matches that email, a password reset code has been prepared.',
      });
    }
    const resetCode = generateNumericCode();
    user.resetTokenHash = hashToken(resetCode);
    user.resetTokenExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    user.updatedAt = new Date().toISOString();
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    res.json({
      ok: true,
      message: smtpConfigured
        ? 'Password reset code sent to your email.'
        : `Local dev reset code generated (SMTP not configured): ${resetCode}`,
      sandboxResetCode: !isProductionRuntime() && !smtpConfigured ? resetCode : undefined,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/reset-password', authLimiter, async (req, res, next) => {
  try {
    const store = getStore();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const code = String(req.body?.code ?? '').trim();
    const newPassword = String(req.body?.newPassword ?? '');
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    const user = await resolveUserByEmail(email, { preferFreshSql: true });
    if (
      !user ||
      !user.resetTokenHash ||
      !user.resetTokenExpiresAt ||
      Date.now() > new Date(user.resetTokenExpiresAt).getTime() ||
      user.resetTokenHash !== hashToken(code)
    ) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }
    user.passwordHash = hashPassword(newPassword);
    user.resetTokenHash = null;
    user.resetTokenExpiresAt = null;
    user.updatedAt = new Date().toISOString();
    pushAuditLog(store, user, 'PASSWORD_RESET', 'USER', user.id, 'User reset password via code');
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    console.info(`[auth] password-reset ok userId=${user.id}`);
    res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/login-history', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const records = store.loginHistory
    .filter((l) => l.userId === req.authUser!.id)
    .slice(0, 25);
  res.json({ history: records });
});

// ---------- PUBLIC SPORTSBOOK & ODDS ENGINE ----------
async function handleGetFixtures(req: Request, res: Response, next: NextFunction) {
  try {
    await Promise.all([refreshPlatformSettingsFromSql(), refreshPublishedGamesFromSql()]);
    const store = getStore();
    const virtualSync = await ensureVirtualRoundSyncedAndSettled(store);
    const filter = String(req.query.filter ?? 'ALL').toUpperCase();
    const rawDate = String(req.query.date ?? '').trim();
    const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
    const leagueParam = String(req.query.leagueId ?? req.query.league ?? '').trim();
    const category = String(req.query.category ?? '').toUpperCase() as FixtureCategory | '';
    const search = String(req.query.search ?? '').trim().toLowerCase().slice(0, 80);
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0);
    const rawLimit = Number.parseInt(String(req.query.limit ?? '0'), 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 300) : 0;
    const rawProviderParam = String(req.query.provider ?? '').trim().toUpperCase();
    const providerOverride: FootballProviderCode | 'UNIFIED' =
      rawProviderParam === 'HIGHLIGHTLY' || rawProviderParam === 'API_FOOTBALL'
        ? rawProviderParam
        : 'UNIFIED';
    const forceRefresh = String(req.query.forceRefresh ?? '').toLowerCase() === 'true';

    let syncFailureMessage: string | null = null;
    let highlightlyStale = false;
    let highlightlyFromCache = false;
    let highlightlyLastUpdated: string | null = null;
    let highlightlyWarning: string | null = null;
    let unifiedOutcome = getLastUnifiedFootballSync();

    const needsFootballSync = category !== 'VIRTUAL' && category !== 'EGAMES';
    const wantsFinishedFilter =
      filter === 'COMPLETED' || filter === 'RESULTS' || filter === 'FT' || filter === 'FINISHED';

    if (needsFootballSync) {
      try {
        if (providerOverride !== 'UNIFIED' || requestedDate || forceRefresh) {
          const numericLeague = resolveApiFootballLeagueId(leagueParam, store);
          unifiedOutcome = await syncUnifiedFootballWithFailover(store, {
            providerOverride,
            requestedDate: requestedDate || undefined,
            leagueExternalId: numericLeague,
            forceRefresh,
            persistFn: persistStore,
          });
          highlightlyFromCache = unifiedOutcome.fromCache;
          highlightlyStale = unifiedOutcome.stale;
          highlightlyLastUpdated = unifiedOutcome.lastUpdated;
          if (unifiedOutcome.warning) highlightlyWarning = unifiedOutcome.warning;
          if (!unifiedOutcome.ok) syncFailureMessage = unifiedOutcome.primaryResult.message;
        } else {
          await maybeAutoSyncActiveFootballProvider(store, persistStore);
          unifiedOutcome = getLastUnifiedFootballSync();
          if (unifiedOutcome) {
            highlightlyFromCache = unifiedOutcome.fromCache;
            highlightlyStale = unifiedOutcome.stale;
            highlightlyLastUpdated = unifiedOutcome.lastUpdated;
            if (unifiedOutcome.warning) highlightlyWarning = unifiedOutcome.warning;
            if (!unifiedOutcome.ok) syncFailureMessage = unifiedOutcome.primaryResult.message;
          }
          // When explicitly viewing LIVE in unified mode, ensure live feed is fresh (Highlightly primary -> API-Football failover on error)
          if (filter === 'LIVE' && readHighlightlyApiKey()) {
            try {
              const hl = await fetchHighlightlyLiveFixtures(store);
              highlightlyFromCache = hl.fromCache;
              highlightlyStale = hl.stale;
              highlightlyLastUpdated = hl.fetchedAt;
              if (hl.warning) highlightlyWarning = hl.warning;
            } catch (hlErr) {
              highlightlyWarning =
                hlErr instanceof Error ? hlErr.message : 'Highlightly live feed temporarily unavailable.';
              if (readApiFootballKey()) {
                try {
                  await fetchApiFootballLiveFixtures(store);
                } catch {
                  // Secondary failover error captured below
                }
              }
            }
          }
        }
      } catch (err) {
        syncFailureMessage =
          err instanceof Error ? err.message : 'Unable to reach live football provider.';
        console.warn('[football] Auto provider sync failed:', syncFailureMessage);
      }
      deduplicateFootballFixturesInStore(store);
    }

    const todayStr = getAccraDateString(0);
    const tomorrowStr = getAccraDateString(1);
    const accraDateFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Accra',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const toAccraDate = (iso: string) => {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : accraDateFormatter.format(d);
    };

    // Never return fake/sample CATALOG fixtures as real football matches.
    // Unified system merges Highlightly (primary) and API-Football (secondary) into one canonical list without duplicates.
    // Immediately hide finished (FT/CANCELLED/POSTPONED) virtual, real, and published games from active Home/Live feeds.
    const isFinishedStatus = (s: FixtureStatus) =>
      s === 'FT' || s === 'CANCELLED' || s === 'POSTPONED';
    let items = store.fixtures
      .filter((f) => {
        if (f.category === 'FOOTBALL' && f.provider === 'CATALOG') return false;
        if (wantsFinishedFilter) {
          if (f.status !== 'FT') return false;
        } else if (!requestedDate && isFinishedStatus(f.status)) {
          return false;
        }
        if (f.category === 'FOOTBALL') {
          if (providerOverride === 'HIGHLIGHTLY') {
            return f.provider === 'HIGHLIGHTLY' || Boolean(f.highlightlyFixtureId);
          }
          if (providerOverride === 'API_FOOTBALL') {
            return f.provider === 'API_FOOTBALL' || Boolean(f.apiFootballFixtureId);
          }
          return true;
        }
        return true;
      })
      .map((f) => enrichFixture(f.id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (category) {
      items = items.filter((f) => f.category === category);
    }
    if (leagueParam) {
      const resolvedNumeric = resolveApiFootballLeagueId(leagueParam, store);
      const lowerParam = leagueParam.toLowerCase();
      items = items.filter(
        (f) =>
          f.leagueId.toLowerCase() === lowerParam ||
          f.league.name.toLowerCase().includes(lowerParam) ||
          (resolvedNumeric !== null &&
            (f.league.externalId === String(resolvedNumeric) ||
              f.leagueId === `api_football-lg-${resolvedNumeric}`))
      );
    }
    if (requestedDate) {
      items = items.filter((f) => toAccraDate(f.kickoffAt) === requestedDate);
    } else if (filter === 'LIVE') {
      items = items.filter((f) => f.status === 'LIVE' || f.status === 'HT');
    } else if (filter === 'UPCOMING') {
      items = items.filter((f) => f.status === 'UPCOMING');
    } else if (wantsFinishedFilter) {
      items = items.filter((f) => f.status === 'FT');
    } else if (filter === 'POPULAR') {
      items = items.filter((f) => f.popular);
    } else if (filter === 'TODAY') {
      items = items.filter(
        (f) => toAccraDate(f.kickoffAt) === todayStr || f.status === 'LIVE' || f.status === 'HT'
      );
    } else if (filter === 'TOMORROW') {
      items = items.filter((f) => toAccraDate(f.kickoffAt) === tomorrowStr);
    }

    if (search) {
      items = items.filter(
        (f) =>
          f.homeTeam.name.toLowerCase().includes(search) ||
          f.awayTeam.name.toLowerCase().includes(search) ||
          f.league.name.toLowerCase().includes(search) ||
          f.league.country.toLowerCase().includes(search)
      );
    }

    items.sort((a, b) => {
      const statusRank = (s: string) =>
        s === 'LIVE' || s === 'HT' ? 0 : s === 'UPCOMING' ? 1 : 2;
      const ra = statusRank(a.status);
      const rb = statusRank(b.status);
      if (ra !== rb) return ra - rb;
      if (a.league.priority !== b.league.priority) return a.league.priority - b.league.priority;
      return new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime();
    });

    const total = items.length;
    const pagedItems = limit > 0 ? items.slice(offset, offset + limit) : items.slice(offset);

    const activeFootballLeagueIds = new Set(
      store.fixtures
        .filter((f) => {
          if (f.category !== 'FOOTBALL' || f.provider === 'CATALOG') return false;
          if (providerOverride === 'HIGHLIGHTLY') {
            return f.provider === 'HIGHLIGHTLY' || Boolean(f.highlightlyFixtureId);
          }
          if (providerOverride === 'API_FOOTBALL') {
            return f.provider === 'API_FOOTBALL' || Boolean(f.apiFootballFixtureId);
          }
          return true;
        })
        .map((f) => f.leagueId)
    );
    const sortedLeagues = store.leagues
      .filter((l) => l.category !== 'FOOTBALL' || activeFootballLeagueIds.has(l.id))
      .sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));

    const realFootball = items.filter((f) => f.category === 'FOOTBALL');

    const suppliedBy =
      unifiedOutcome?.suppliedBy ??
      (providerOverride !== 'UNIFIED' ? providerOverride : store.settings.activeFootballProvider);
    const providerLabel =
      unifiedOutcome?.providerLabel ??
      (suppliedBy === 'HIGHLIGHTLY'
        ? 'Highlightly'
        : suppliedBy === 'API_FOOTBALL'
          ? 'API-Football'
          : 'Cached Snapshot');
    const failoverActive = Boolean(unifiedOutcome?.failoverActive);
    const failoverReason = unifiedOutcome?.failoverReason ?? null;

    const lastSync = syncFailureMessage
      ? {
          ok: false,
          provider: providerOverride !== 'UNIFIED' ? providerOverride : store.settings.activeFootballProvider,
          status: 'ERROR' as const,
          message: syncFailureMessage,
          syncedAt: new Date().toISOString(),
        }
      : unifiedOutcome
        ? (unifiedOutcome.failoverActive && unifiedOutcome.secondaryResult
            ? unifiedOutcome.secondaryResult
            : unifiedOutcome.primaryResult)
        : getLastFootballSync();

    const hlMonitor = getHighlightlyMonitorStatus();
    const resolvedLastUpdated =
      highlightlyLastUpdated ??
      unifiedOutcome?.lastUpdated ??
      getLastHighlightlyLiveSync()?.syncedAt ??
      lastSync?.syncedAt ??
      new Date().toISOString();
    const isStaleFallback =
      highlightlyStale ||
      Boolean(syncFailureMessage && pagedItems.length > 0 && !failoverActive) ||
      Boolean(highlightlyWarning && realFootball.length > 0 && !failoverActive);

    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=45');
    res.json({
      provider: suppliedBy,
      dataProvider: suppliedBy,
      providerLabel,
      requestedProvider: providerOverride,
      failoverActive,
      failoverReason,
      fixtures: pagedItems,
      leagues: sortedLeagues,
      fromCache: highlightlyFromCache,
      stale: isStaleFallback,
      lastUpdated: resolvedLastUpdated,
      warning: highlightlyWarning ?? (isStaleFallback ? syncFailureMessage : null),
      providerStatus: hlMonitor.status,
      providersStatus: getFootballProviderStatuses(),
      pagination: {
        total,
        offset,
        limit: limit > 0 ? limit : total,
        hasMore: limit > 0 && offset + pagedItems.length < total,
      },
      counts: {
        total,
        live: realFootball.filter((f) => f.status === 'LIVE' || f.status === 'HT').length,
        upcoming: realFootball.filter((f) => f.status === 'UPCOMING').length,
        completed: realFootball.filter((f) => f.status === 'FT').length,
      },
      timezone: 'Africa/Accra',
      quota: getApiFootballQuotaStatus(),
      settings: {
        useIndependentOdds: store.settings.useIndependentOdds,
        activeFootballProvider: store.settings.activeFootballProvider,
        minStakeGhs: store.settings.minStakeGhs,
        maxStakeGhs: store.settings.maxStakeGhs,
        maxSelectionsPerSlip: store.settings.maxSelectionsPerSlip,
        maxPotentialWinGhs: store.settings.maxPotentialWinGhs,
        realMoneyBettingEnabled:
          store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled),
        complianceNotice: store.settings.complianceNotice,
      },
      virtualRound: virtualSync.round,
      lastSync,
    });
  } catch (err) {
    next(err);
  }
}

app.get('/api/sportsbook/fixtures', handleGetFixtures);
app.get('/api/fixtures', handleGetFixtures);

app.get('/api/virtual', async (req, res, next) => {
  try {
    await refreshPlatformSettingsFromSql();
    const store = getStore();
    const { round, activeFixtures, previousFixtures } =
      await ensureVirtualRoundSyncedAndSettled(store);
    const leagueParam = String(req.query.leagueId ?? req.query.league ?? '').trim();
    const search = String(req.query.search ?? '').trim().toLowerCase().slice(0, 80);

    const filterAndEnrich = (list: FixtureRecord[]) => {
      let enriched = list
        .map((f) => enrichFixture(f.id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (leagueParam) {
        enriched = enriched.filter((f) => f.leagueId === leagueParam);
      }
      if (search) {
        enriched = enriched.filter(
          (f) =>
            f.homeTeam.name.toLowerCase().includes(search) ||
            f.awayTeam.name.toLowerCase().includes(search) ||
            f.league.name.toLowerCase().includes(search)
        );
      }
      return enriched;
    };

    const fixtures = filterAndEnrich(activeFixtures);
    const prevEnriched = filterAndEnrich(previousFixtures);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      round,
      serverTime: new Date().toISOString(),
      leagues: VIRTUAL_LEAGUES,
      fixtures,
      previousRound: {
        roundNumber: Math.max(1, round.roundNumber - 1),
        endedAt: round.startedAt,
        totalGames: previousFixtures.length,
        fixtures: prevEnriched,
      },
      settings: {
        useIndependentOdds: store.settings.useIndependentOdds,
        activeFootballProvider: store.settings.activeFootballProvider,
        minStakeGhs: store.settings.minStakeGhs,
        maxStakeGhs: store.settings.maxStakeGhs,
        maxSelectionsPerSlip: store.settings.maxSelectionsPerSlip,
        maxPotentialWinGhs: store.settings.maxPotentialWinGhs,
        realMoneyBettingEnabled:
          store.settings.realMoneyBettingEnabled &&
          store.settings.ghanaLicenseVerified &&
          Boolean(store.settings.sandboxTestingDisabled),
        complianceNotice: store.settings.complianceNotice,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/live', async (req, res, next) => {
  try {
    const store = getStore();
    const leagueParam = String(req.query.leagueId ?? req.query.league ?? '').trim();
    const search = String(req.query.search ?? '').trim().toLowerCase().slice(0, 80);
    const rawProviderParam = String(req.query.provider ?? '').trim().toUpperCase();
    const requestedProvider: FootballProviderCode | 'UNIFIED' =
      rawProviderParam === 'HIGHLIGHTLY' || rawProviderParam === 'API_FOOTBALL'
        ? rawProviderParam
        : 'UNIFIED';
    const forceRefresh = String(req.query.forceRefresh ?? '').toLowerCase() === 'true';

    let fromCache = false;
    let stale = false;
    let warning: string | null = null;
    let fetchedAt =
      getLastHighlightlyLiveSync()?.syncedAt ?? new Date().toISOString();
    let syncError: string | null = null;
    let statusCode: 'SYNCED' | 'UNCONFIGURED' | 'ERROR' = 'SYNCED';
    let suppliedBy: FootballProviderCode = requestedProvider === 'API_FOOTBALL' ? 'API_FOOTBALL' : 'HIGHLIGHTLY';
    let failoverActive = false;
    let failoverReason: string | null = null;

    if (requestedProvider === 'API_FOOTBALL') {
      if (readApiFootballKey()) {
        try {
          const afLive = await fetchApiFootballLiveFixtures(store, { forceRefresh });
          fromCache = afLive.fromCache;
          fetchedAt = afLive.fetchedAt;
          suppliedBy = 'API_FOOTBALL';
        } catch (err) {
          statusCode = err instanceof ApiFootballError && err.status === 503 ? 'UNCONFIGURED' : 'ERROR';
          syncError = err instanceof Error ? err.message : 'Unable to fetch live matches from API-Football.';
          warning = syncError;
        }
      } else {
        statusCode = 'UNCONFIGURED';
        syncError = 'API_FOOTBALL_KEY is not configured on this server.';
        warning = syncError;
      }
    } else {
      // Primary: Highlightly (https://soccer.highlightly.net); automatic failover to API-Football ONLY on error/unconfigured (NOT empty 200 list)
      let highlightlyFailed = false;
      if (readHighlightlyApiKey()) {
        try {
          const liveRes = await fetchHighlightlyLiveFixtures(store, { forceRefresh });
          fromCache = liveRes.fromCache;
          stale = liveRes.stale;
          fetchedAt = liveRes.fetchedAt;
          suppliedBy = 'HIGHLIGHTLY';
          if (liveRes.warning) {
            warning = liveRes.warning;
          }
          if (liveRes.stale) {
            highlightlyFailed = true;
            failoverReason = liveRes.warning ?? 'Highlightly returned stale cached response.';
          }
        } catch (err) {
          highlightlyFailed = true;
          statusCode =
            err instanceof HighlightlyError && err.code === 'UNCONFIGURED' ? 'UNCONFIGURED' : 'ERROR';
          syncError =
            err instanceof Error
              ? err.message
              : 'Unable to fetch live matches from Highlightly API.';
          failoverReason = syncError;
          warning = syncError;
        }
      } else {
        highlightlyFailed = true;
        statusCode = 'UNCONFIGURED';
        syncError = 'HIGHLIGHTLY_API_KEY is not configured on this server.';
        failoverReason = syncError;
        warning = syncError;
      }

      if (highlightlyFailed && requestedProvider === 'UNIFIED' && readApiFootballKey()) {
        try {
          const afLive = await fetchApiFootballLiveFixtures(store, { forceRefresh });
          fromCache = afLive.fromCache;
          stale = false;
          fetchedAt = afLive.fetchedAt;
          suppliedBy = 'API_FOOTBALL';
          failoverActive = true;
          syncError = null;
          statusCode = 'SYNCED';
          warning = 'Highlightly live feed temporarily unavailable; seamlessly displaying live matches from API-Football.';
        } catch {
          // Keep original primary failure message
        }
      }
    }

    deduplicateFootballFixturesInStore(store);
    await refreshPublishedGamesFromSql();
    await ensureVirtualRoundSyncedAndSettled(store);

    let liveFixtures = store.fixtures
      .filter((f) => {
        if (f.category !== 'FOOTBALL' || (f.status !== 'LIVE' && f.status !== 'HT')) return false;
        if (requestedProvider === 'HIGHLIGHTLY') {
          return f.provider === 'HIGHLIGHTLY' || Boolean(f.highlightlyFixtureId);
        }
        if (requestedProvider === 'API_FOOTBALL') {
          return f.provider === 'API_FOOTBALL' || Boolean(f.apiFootballFixtureId);
        }
        return f.provider !== 'CATALOG';
      })
      .map((f) => enrichFixture(f.id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    if (leagueParam) {
      const lowerParam = leagueParam.toLowerCase();
      liveFixtures = liveFixtures.filter(
        (f) =>
          f.leagueId.toLowerCase() === lowerParam ||
          (f.league.externalId && f.league.externalId.toLowerCase() === lowerParam) ||
          f.league.name.toLowerCase().includes(lowerParam)
      );
    }

    if (search) {
      liveFixtures = liveFixtures.filter(
        (f) =>
          f.homeTeam.name.toLowerCase().includes(search) ||
          f.awayTeam.name.toLowerCase().includes(search) ||
          f.league.name.toLowerCase().includes(search)
      );
    }

    liveFixtures.sort(
      (a, b) => a.league.priority - b.league.priority || b.minute - a.minute
    );

    const hlMonitor = getHighlightlyMonitorStatus();
    const isStaleFallback = stale || Boolean(syncError && liveFixtures.length > 0);
    const providerLabel =
      suppliedBy === 'HIGHLIGHTLY'
        ? 'Highlightly'
        : failoverActive
          ? 'API-Football (Failover)'
          : 'API-Football';

    res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
    res.json({
      provider: suppliedBy,
      dataProvider: suppliedBy,
      liveProvider: suppliedBy,
      providerLabel,
      requestedProvider,
      failoverActive,
      failoverReason,
      providerStatus: hlMonitor.status,
      timezone: 'Africa/Accra',
      count: liveFixtures.length,
      fixtures: liveFixtures,
      fromCache: fromCache || isStaleFallback,
      stale: isStaleFallback,
      fetchedAt,
      lastUpdated: fetchedAt,
      warning,
      quota: getApiFootballQuotaStatus(),
      lastSync: syncError
        ? {
            ok: false,
            provider: suppliedBy,
            status: statusCode,
            message: syncError,
            syncedAt: fetchedAt,
          }
        : {
            ok: !isStaleFallback,
            provider: suppliedBy,
            status: isStaleFallback ? ('ERROR' as const) : ('SYNCED' as const),
            message:
              warning ??
              `${liveFixtures.length} live match(es) streaming via ${providerLabel}.`,
            liveCount: liveFixtures.length,
            syncedAt: fetchedAt,
          },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/leagues', async (req, res, next) => {
  try {
    const store = getStore();
    const country = String(req.query.country ?? '').trim().slice(0, 60) || undefined;
    const search = String(req.query.search ?? '').trim().slice(0, 60) || undefined;
    const rawSeason = Number.parseInt(String(req.query.season ?? ''), 10);
    const season = Number.isFinite(rawSeason) && rawSeason >= 2010 && rawSeason <= 2035 ? rawSeason : undefined;
    const currentParam = String(req.query.current ?? 'true').toLowerCase() !== 'false';
    const rawProviderParam = String(req.query.provider ?? '').trim().toUpperCase();
    const requestedProvider: FootballProviderCode | 'UNIFIED' =
      rawProviderParam === 'HIGHLIGHTLY' || rawProviderParam === 'API_FOOTBALL'
        ? rawProviderParam
        : 'UNIFIED';

    // Primary: Highlightly Leagues (with competition logos)
    if ((requestedProvider === 'UNIFIED' || requestedProvider === 'HIGHLIGHTLY') && readHighlightlyApiKey()) {
      try {
        const hlRes = await fetchHighlightlyLeagues({
          countryCode: country && country.length <= 3 ? country.toUpperCase() : undefined,
          leagueName: search,
        });
        const normalizedLeagues = hlRes.data.map((raw, idx) => {
          const r = raw as Record<string, unknown>;
          const countryObj = (r.country && typeof r.country === 'object' ? r.country : null) as Record<string, unknown> | null;
          const idVal = String(r.id ?? idx + 1);
          const nameVal = String(r.name ?? 'League').trim();
          const countryName = String(countryObj?.name ?? r.country ?? 'International').trim();
          const countryCode = countryObj?.code ? String(countryObj.code) : null;
          const logoUrl = typeof r.logo === 'string' && r.logo.startsWith('http') ? r.logo : null;
          const flagUrl =
            countryObj && typeof countryObj.logo === 'string' && countryObj.logo.startsWith('http')
              ? countryObj.logo
              : null;
          return {
            id: `highlightly-lg-${idVal}`,
            externalId: idVal,
            highlightlyLeagueId: idVal,
            name: nameVal,
            type: 'League',
            country: countryName,
            countryCode,
            logoUrl,
            flagUrl,
            season: season ?? new Date().getUTCFullYear(),
            priority: idx + 1,
          };
        });
        return res.json({
          provider: 'HIGHLIGHTLY',
          dataProvider: 'HIGHLIGHTLY',
          providerLabel: 'Highlightly',
          failoverActive: false,
          timezone: 'Africa/Accra',
          count: normalizedLeagues.length,
          leagues: normalizedLeagues,
          fromCache: hlRes.fromCache,
          stale: hlRes.stale,
          fetchedAt: hlRes.fetchedAt,
          lastUpdated: hlRes.fetchedAt,
          warning: hlRes.warning ?? null,
        });
      } catch (err) {
        if (requestedProvider === 'HIGHLIGHTLY') {
          const status = err instanceof HighlightlyError ? err.status : 502;
          return res.status(status).json({
            provider: 'HIGHLIGHTLY',
            error: err instanceof Error ? err.message : 'Unable to load leagues from Highlightly.',
            leagues: [],
          });
        }
        // In UNIFIED mode, automatically fail over to API-Football below
      }
    }

    if ((requestedProvider === 'UNIFIED' || requestedProvider === 'API_FOOTBALL') && readApiFootballKey()) {
      try {
        const result = await fetchApiFootballLeagues(store, {
          country,
          season,
          search,
          current: currentParam,
        });
        return res.json({
          provider: 'API_FOOTBALL',
          dataProvider: 'API_FOOTBALL',
          providerLabel: requestedProvider === 'UNIFIED' ? 'API-Football (Failover)' : 'API-Football',
          failoverActive: requestedProvider === 'UNIFIED',
          timezone: 'Africa/Accra',
          count: result.leagues.length,
          leagues: result.leagues,
          fromCache: result.fromCache,
          fetchedAt: result.fetchedAt,
          lastUpdated: result.fetchedAt,
          quota: getApiFootballQuotaStatus(),
        });
      } catch (err) {
        const status = err instanceof ApiFootballError ? err.status : 502;
        return res.status(status).json({
          provider: 'API_FOOTBALL',
          error: err instanceof Error ? err.message : 'Unable to load leagues from API-Football.',
          leagues: [],
          quota: getApiFootballQuotaStatus(),
        });
      }
    }

    const fallbackLeagues = store.leagues
      .filter((l) => l.category === 'FOOTBALL')
      .map((l) => ({
        id: l.id,
        externalId: l.externalId ?? l.id,
        name: l.name,
        type: 'League',
        country: l.country,
        countryCode: null,
        logoUrl: l.logoUrl ?? null,
        flagUrl: l.flagUrl ?? null,
        season: l.season ?? null,
        priority: l.priority,
      }))
      .sort((a, b) => a.priority - b.priority);

    res.json({
      provider: store.settings.activeFootballProvider,
      configured: false,
      message:
        'Neither HIGHLIGHTLY_API_KEY nor API_FOOTBALL_KEY is configured on this server.',
      count: fallbackLeagues.length,
      leagues: fallbackLeagues,
      quota: getApiFootballQuotaStatus(),
    });
  } catch (err) {
    next(err);
  }
});

async function handleGetStandings(req: Request, res: Response, next: NextFunction) {
  try {
    const store = getStore();
    const leagueParam = String(req.query.league ?? req.query.leagueId ?? '39').trim();
    const rawSeason = Number.parseInt(String(req.query.season ?? ''), 10);
    const season = Number.isFinite(rawSeason) && rawSeason >= 2010 && rawSeason <= 2035 ? rawSeason : undefined;

    if (readApiFootballKey()) {
      try {
        const result = await fetchApiFootballStandings(leagueParam, season, store);
        return res.json({
          provider: 'API_FOOTBALL',
          timezone: 'Africa/Accra',
          leagueId: result.leagueId,
          externalLeagueId: result.externalLeagueId,
          leagueName: result.leagueName,
          leagueCountry: result.leagueCountry,
          leagueLogo: result.leagueLogo,
          season: result.season,
          standings: result.standings,
          fromCache: result.fromCache,
          fetchedAt: result.fetchedAt,
          quota: getApiFootballQuotaStatus(),
        });
      } catch (err) {
        const status = err instanceof ApiFootballError ? err.status : 502;
        return res.status(status).json({
          provider: 'API_FOOTBALL',
          leagueId: leagueParam,
          standings: [],
          error: err instanceof Error ? err.message : 'Unable to load standings from API-Football.',
          quota: getApiFootballQuotaStatus(),
        });
      }
    }

    const rows = store.standings
      .filter((s) => s.leagueId === leagueParam)
      .sort((a, b) => a.position - b.position)
      .map((s) => ({
        ...s,
        gd: s.gd ?? s.gf - s.ga,
        team: store.teams.find((t) => t.id === s.teamId) ?? null,
      }));
    res.json({
      provider: store.settings.activeFootballProvider,
      configured: false,
      leagueId: leagueParam,
      standings: rows,
      message:
        'API_FOOTBALL_KEY is not configured on this server. Live standings will load from API-Football once API_FOOTBALL_KEY is set.',
      quota: getApiFootballQuotaStatus(),
    });
  } catch (err) {
    next(err);
  }
}

app.get('/api/standings', handleGetStandings);
app.get('/api/sportsbook/standings', handleGetStandings);

app.get('/api/teams', async (req, res, next) => {
  try {
    const store = getStore();
    const id = String(req.query.id ?? '').trim() || undefined;
    const league = String(req.query.league ?? req.query.leagueId ?? '').trim() || undefined;
    const search = String(req.query.search ?? '').trim().slice(0, 60) || undefined;
    const country = String(req.query.country ?? '').trim().slice(0, 10) || undefined;
    const rawSeason = Number.parseInt(String(req.query.season ?? ''), 10);
    const season = Number.isFinite(rawSeason) && rawSeason >= 2010 && rawSeason <= 2035 ? rawSeason : undefined;
    const rawProviderParam = String(req.query.provider ?? '').trim().toUpperCase();
    const requestedProvider: FootballProviderCode | 'UNIFIED' =
      rawProviderParam === 'HIGHLIGHTLY' || rawProviderParam === 'API_FOOTBALL'
        ? rawProviderParam
        : 'UNIFIED';

    // Primary: Highlightly Teams (with team badges)
    if ((requestedProvider === 'UNIFIED' || requestedProvider === 'HIGHLIGHTLY') && readHighlightlyApiKey() && !league) {
      try {
        const hlRes = await fetchHighlightlyTeams({
          name: search,
          countryCode: country && country.length <= 3 ? country.toUpperCase() : undefined,
        });
        const teams = hlRes.data.map((raw, idx) => {
          const r = raw as Record<string, unknown>;
          const idVal = String(r.id ?? idx + 1);
          const nameVal = String(r.name ?? 'Team').trim();
          const logoUrl = typeof r.logo === 'string' && r.logo.startsWith('http') ? r.logo : null;
          return {
            id: `highlightly-tm-${idVal}`,
            externalId: idVal,
            highlightlyTeamId: idVal,
            name: nameVal,
            shortName: nameVal.slice(0, 3).toUpperCase(),
            logoUrl,
            country: String((r.country as Record<string, unknown> | undefined)?.name ?? r.country ?? 'International'),
          };
        });
        return res.json({
          provider: 'HIGHLIGHTLY',
          dataProvider: 'HIGHLIGHTLY',
          providerLabel: 'Highlightly',
          failoverActive: false,
          timezone: 'Africa/Accra',
          count: teams.length,
          teams,
          fromCache: hlRes.fromCache,
          fetchedAt: hlRes.fetchedAt,
          lastUpdated: hlRes.fetchedAt,
          warning: hlRes.warning ?? null,
        });
      } catch (err) {
        if (requestedProvider === 'HIGHLIGHTLY') {
          const status = err instanceof HighlightlyError ? err.status : 502;
          return res.status(status).json({
            provider: 'HIGHLIGHTLY',
            teams: [],
            error: err instanceof Error ? err.message : 'Unable to fetch teams from Highlightly.',
          });
        }
      }
    }

    if ((requestedProvider === 'UNIFIED' || requestedProvider === 'API_FOOTBALL') && readApiFootballKey()) {
      try {
        const result = await fetchApiFootballTeams({ id, league, season, search }, store);
        return res.json({
          provider: 'API_FOOTBALL',
          dataProvider: 'API_FOOTBALL',
          providerLabel: requestedProvider === 'UNIFIED' ? 'API-Football (Failover)' : 'API-Football',
          failoverActive: requestedProvider === 'UNIFIED',
          timezone: 'Africa/Accra',
          count: result.teams.length,
          teams: result.teams,
          fromCache: result.fromCache,
          fetchedAt: result.fetchedAt,
          lastUpdated: result.fetchedAt,
          quota: getApiFootballQuotaStatus(),
        });
      } catch (err) {
        const status = err instanceof ApiFootballError ? err.status : 502;
        return res.status(status).json({
          provider: 'API_FOOTBALL',
          teams: [],
          error: err instanceof Error ? err.message : 'Unable to fetch teams from API-Football.',
          quota: getApiFootballQuotaStatus(),
        });
      }
    }

    const localTeams = store.teams
      .filter((t) => {
        if (id) return t.id === id || t.externalId === id;
        if (search) return t.name.toLowerCase().includes(search.toLowerCase());
        return true;
      })
      .slice(0, 40);
    return res.json({
      provider: store.settings.activeFootballProvider,
      configured: false,
      count: localTeams.length,
      teams: localTeams,
      quota: getApiFootballQuotaStatus(),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/fixture-details', async (req, res, next) => {
  try {
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const rawFixtureId = String(
      req.query.id ?? req.query.fixtureId ?? req.query.fixture ?? ''
    ).trim();
    if (!rawFixtureId) {
      return res.status(400).json({
        error: 'Missing required fixture id query parameter (e.g. /api/fixture-details?id=hl-123456).',
      });
    }

    if (rawFixtureId.startsWith('vf-')) {
      const enriched = enrichFixture(rawFixtureId);
      if (!enriched) {
        return res.status(404).json({ error: 'Virtual fixture not found.' });
      }
      const htGoalsHome = enriched.events.filter(
        (e) => e.type === 'GOAL' && e.team === 'HOME' && e.minute <= 45
      ).length;
      const htGoalsAway = enriched.events.filter(
        (e) => e.type === 'GOAL' && e.team === 'AWAY' && e.minute <= 45
      ).length;
      return res.json({
        provider: 'VIRTUAL_ENGINE',
        timezone: 'Africa/Accra',
        round: getVirtualRoundMeta(),
        fixture: enriched,
        details: {
          fixtureId: enriched.id,
          externalId: enriched.id,
          provider: 'VIRTUAL_ENGINE',
          timezone: 'Africa/Accra',
          events: enriched.events ?? [],
          statistics: enriched.statistics ?? [],
          lineups: [],
          referee: 'Virtual Match Official',
          venue: enriched.venue ?? null,
          venueCity: enriched.league.country ?? null,
          statusShort: enriched.statusShort ?? enriched.status,
          statusLong: enriched.statusLong ?? null,
          halftimeScore:
            enriched.minute >= 45 || enriched.status === 'HT' || enriched.status === 'FT'
              ? { home: htGoalsHome, away: htGoalsAway }
              : null,
          fulltimeScore:
            enriched.status === 'FT'
              ? { home: enriched.homeScore, away: enriched.awayScore }
              : null,
          fetchedAt: new Date().toISOString(),
          fromCache: false,
        },
      });
    }

    // Ensure admin-published fixtures are synced across instances before resolving details/markets
    if (rawFixtureId.startsWith('pubfx_') || !store.fixtures.some((f) => f.id === rawFixtureId)) {
      await refreshPublishedGamesFromSql();
      await syncScheduledPublishedGames(store);
    }

    // Resolve canonical fixture by internal ID or cross-provider original IDs
    const matchedFixture = store.fixtures.find(
      (f) =>
        f.id === rawFixtureId ||
        (f.highlightlyFixtureId && (`hl-${f.highlightlyFixtureId}` === rawFixtureId || f.highlightlyFixtureId === rawFixtureId)) ||
        (f.apiFootballFixtureId && (`af-${f.apiFootballFixtureId}` === rawFixtureId || f.apiFootballFixtureId === rawFixtureId))
    );
    const hlExternalId =
      matchedFixture?.highlightlyFixtureId ??
      (/^hl-([A-Za-z0-9_-]+)$/i.test(rawFixtureId) ? rawFixtureId.replace(/^hl-/i, '') : null);
    const afExternalId =
      matchedFixture?.apiFootballFixtureId ??
      (/^af-(\d+)$/i.test(rawFixtureId)
        ? rawFixtureId.replace(/^af-/i, '')
        : /^\d+$/.test(rawFixtureId)
          ? rawFixtureId
          : null);

    // Primary: Highlightly match details
    if (readHighlightlyApiKey() && hlExternalId) {
      try {
        const details = await fetchHighlightlyMatchDetails(`hl-${hlExternalId}`, store);
        const enriched = enrichFixture(matchedFixture?.id ?? details.fixtureId);
        return res.json({
          provider: 'HIGHLIGHTLY',
          dataProvider: 'HIGHLIGHTLY',
          providerLabel: 'Highlightly',
          timezone: 'Africa/Accra',
          fixture: enriched,
          details,
          quota: getApiFootballQuotaStatus(),
        });
      } catch (err) {
        // Automatic failover to API-Football if matched API-Football fixture ID is available
        if (readApiFootballKey() && afExternalId) {
          try {
            const afDetails = await fetchApiFootballFixtureDetails(`af-${afExternalId}`, store);
            const enriched = enrichFixture(matchedFixture?.id ?? afDetails.fixtureId);
            return res.json({
              provider: 'API_FOOTBALL',
              dataProvider: 'API_FOOTBALL',
              providerLabel: 'API-Football (Failover)',
              failoverActive: true,
              timezone: 'Africa/Accra',
              fixture: enriched,
              details: afDetails,
              quota: getApiFootballQuotaStatus(),
            });
          } catch {
            // Fall through to cached snapshot
          }
        }
        const existingEnriched = enrichFixture(matchedFixture?.id ?? rawFixtureId);
        if (existingEnriched) {
          return res.json({
            provider: 'HIGHLIGHTLY',
            dataProvider: 'HIGHLIGHTLY',
            providerLabel: 'Highlightly',
            timezone: 'Africa/Accra',
            fixture: existingEnriched,
            details: {
              fixtureId: existingEnriched.id,
              externalId: existingEnriched.externalId ?? existingEnriched.id,
              provider: 'HIGHLIGHTLY',
              timezone: 'Africa/Accra',
              events: existingEnriched.events ?? [],
              statistics: existingEnriched.statistics ?? [],
              lineups: [],
              referee: existingEnriched.referee ?? null,
              venue: existingEnriched.venue ?? null,
              venueCity: existingEnriched.venueCity ?? null,
              statusShort: existingEnriched.statusShort ?? null,
              statusLong: existingEnriched.statusLong ?? null,
              halftimeScore: null,
              fulltimeScore: null,
              fetchedAt: new Date().toISOString(),
              fromCache: true,
            },
            warning: err instanceof Error ? err.message : 'Highlightly live match details temporarily unavailable.',
          });
        }
        const status = err instanceof HighlightlyError ? err.status : 502;
        return res.status(status).json({
          error: err instanceof Error ? err.message : 'Unable to load match details from Highlightly API.',
        });
      }
    }

    // Secondary: API-Football fixture details
    if (readApiFootballKey() && afExternalId) {
      try {
        const details = await fetchApiFootballFixtureDetails(`af-${afExternalId}`, store);
        const enriched = enrichFixture(matchedFixture?.id ?? details.fixtureId);
        return res.json({
          provider: 'API_FOOTBALL',
          dataProvider: 'API_FOOTBALL',
          providerLabel: 'API-Football',
          timezone: 'Africa/Accra',
          fixture: enriched,
          details,
          quota: getApiFootballQuotaStatus(),
        });
      } catch (err) {
        const existingEnriched = enrichFixture(matchedFixture?.id ?? rawFixtureId);
        if (existingEnriched) {
          return res.json({
            provider: existingEnriched.provider,
            timezone: 'Africa/Accra',
            fixture: existingEnriched,
            details: {
              fixtureId: existingEnriched.id,
              externalId: existingEnriched.externalId ?? existingEnriched.id,
              provider: existingEnriched.provider,
              timezone: 'Africa/Accra',
              events: existingEnriched.events ?? [],
              statistics: existingEnriched.statistics ?? [],
              lineups: [],
              referee: existingEnriched.referee ?? null,
              venue: existingEnriched.venue ?? null,
              venueCity: existingEnriched.venueCity ?? null,
              statusShort: existingEnriched.statusShort ?? null,
              statusLong: existingEnriched.statusLong ?? null,
              halftimeScore: null,
              fulltimeScore: null,
              fetchedAt: new Date().toISOString(),
              fromCache: true,
            },
            warning: err instanceof Error ? err.message : 'Live match details temporarily unavailable.',
            quota: getApiFootballQuotaStatus(),
          });
        }
        const status = err instanceof ApiFootballError ? err.status : 502;
        return res.status(status).json({
          error: err instanceof Error ? err.message : 'Unable to load fixture details from API-Football.',
          quota: getApiFootballQuotaStatus(),
        });
      }
    }

    const enriched = enrichFixture(matchedFixture?.id ?? rawFixtureId);
    if (!enriched) {
      return res.status(404).json({
        error: 'Fixture not found.',
      });
    }

    res.json({
      provider: enriched.provider,
      timezone: 'Africa/Accra',
      fixture: enriched,
      details: {
        fixtureId: enriched.id,
        externalId: enriched.externalId ?? enriched.id,
        provider: enriched.provider,
        timezone: 'Africa/Accra',
        events: enriched.events ?? [],
        statistics: enriched.statistics ?? [],
        lineups: [],
        referee: enriched.referee ?? null,
        venue: enriched.venue ?? null,
        venueCity: enriched.venueCity ?? null,
        statusShort: enriched.statusShort ?? null,
        statusLong: enriched.statusLong ?? null,
        halftimeScore: null,
        fulltimeScore: null,
        fetchedAt: new Date().toISOString(),
        fromCache: true,
      },
      quota: getApiFootballQuotaStatus(),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/sportsbook/fixtures/:id/odds', async (req, res, next) => {
  try {
    if (req.params.id.startsWith('pubfx_')) {
      await refreshPublishedGamesFromSql();
      await syncScheduledPublishedGames(getStore());
    }
    const enriched = enrichFixture(req.params.id);
    if (!enriched) {
      return res.status(404).json({ error: 'Fixture not found.' });
    }
    res.json({ fixture: enriched });
  } catch (err) {
    next(err);
  }
});

app.get('/api/odds', async (req, res, next) => {
  try {
    const fixtureId = String(req.query.fixtureId ?? '').trim();
    if (fixtureId) {
      if (fixtureId.startsWith('pubfx_')) {
        await refreshPublishedGamesFromSql();
        await syncScheduledPublishedGames(getStore());
      }
      const enriched = enrichFixture(fixtureId);
      if (!enriched) {
        return res.status(404).json({ error: 'Fixture not found.' });
      }
      return res.json({ fixture: enriched });
    }
    const store = getStore();
    const items = store.fixtures
      .slice(0, 40)
      .map((f) => enrichFixture(f.id))
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    res.json({ fixtures: items });
  } catch (err) {
    next(err);
  }
});

app.get('/api/sportsbook/providers/status', (_req, res) => {
  const store = getStore();
  const liveProviderCount = store.fixtures.filter(
    (f) =>
      (f.provider === 'API_FOOTBALL' || f.provider === 'HIGHLIGHTLY') &&
      (f.status === 'LIVE' || f.status === 'HT')
  ).length;
  res.json({
    primaryProvider: 'HIGHLIGHTLY',
    secondaryProvider: 'API_FOOTBALL',
    activeProvider: store.settings.activeFootballProvider,
    providers: getFootballProviderStatuses(),
    useIndependentOdds: store.settings.useIndependentOdds,
    liveProviderCount,
    quota: getApiFootballQuotaStatus(),
    highlightly: getHighlightlyMonitorStatus(),
    lastSync: getLastFootballSync(),
    lastLiveSync: getLastHighlightlyLiveSync(),
    unifiedSync: getLastUnifiedFootballSync(),
  });
});

app.get('/api/admin/api-monitor', requireAuth, requireAdmin, (_req, res) => {
  const store = getStore();
  const highlightlyLiveCount = store.fixtures.filter(
    (f) => f.provider === 'HIGHLIGHTLY' && (f.status === 'LIVE' || f.status === 'HT')
  ).length;
  const apiFootballLiveCount = store.fixtures.filter(
    (f) => f.provider === 'API_FOOTBALL' && (f.status === 'LIVE' || f.status === 'HT')
  ).length;
  res.json({
    checkedAt: new Date().toISOString(),
    activeProvider: store.settings.activeFootballProvider,
    providers: getFootballProviderStatuses(),
    useIndependentOdds: store.settings.useIndependentOdds,
    liveProviderCount: highlightlyLiveCount + apiFootballLiveCount,
    highlightlyLiveCount,
    apiFootballLiveCount,
    highlightly: getHighlightlyMonitorStatus(),
    quota: getApiFootballQuotaStatus(),
    gamedata365: getGameData365MonitorStatus(),
    lastSync: getLastFootballSync(),
    lastLiveSync: getLastHighlightlyLiveSync(),
  });
});

app.get('/api/promotions', (_req, res) => {
  const store = getStore();
  res.json({ promotions: store.promotions.filter((p) => p.active) });
});

// ---------- BETTING SLIP, BOOKING CODES & BET PLACEMENT ----------
interface SlipOddsChange {
  fixtureId: string;
  matchLabel: string;
  marketKey: MarketKey;
  selectionKey: string;
  selectionLabel: string;
  previousOdds: number;
  currentOdds: number;
}

function createUniqueBookingCode(store: ReturnType<typeof getStore>): string {
  const existing = new Set((store.bookingCodes ?? []).map((b) => b.code.toUpperCase()));
  for (let i = 0; i < 40; i += 1) {
    const code = generateBookingCode();
    if (!existing.has(code)) return code;
  }
  return generateBookingCode();
}

function recordBetHistory(
  store: ReturnType<typeof getStore>,
  bet: BetRecord,
  finalReturnGhs: number
): BetHistoryRecord | null {
  if (!Array.isArray(store.betHistory)) store.betHistory = [];
  if (bet.status === 'PENDING') return null;
  const roundedReturn = fromPesewas(toPesewas(finalReturnGhs));
  const profitGhs = fromPesewas(
    calculateProfitPesewas(toPesewas(roundedReturn), toPesewas(bet.stakeGhs))
  );
  const existing = store.betHistory.find((h) => h.betId === bet.id);
  if (existing) {
    existing.outcome = bet.status;
    existing.combinedOdds = bet.combinedOdds;
    existing.finalReturnGhs = roundedReturn;
    existing.profitGhs = profitGhs;
    existing.voidReason = bet.voidReason ?? null;
    existing.isPartialCashout = bet.isPartialCashout;
    existing.selections = bet.selections.map((s) => ({ ...s }));
    existing.settledAt = bet.settledAt ?? new Date().toISOString();
    return existing;
  }
  const entry: BetHistoryRecord = {
    id: generateId('bh'),
    betId: bet.id,
    userId: bet.userId,
    reference: bet.reference,
    bookingCode: bet.bookingCode ?? null,
    betType: bet.betType,
    mode: bet.mode,
    outcome: bet.status,
    stakeGhs: bet.stakeGhs,
    combinedOdds: bet.combinedOdds,
    finalReturnGhs: roundedReturn,
    profitGhs,
    voidReason: bet.voidReason ?? null,
    isPartialCashout: bet.isPartialCashout,
    selections: bet.selections.map((s) => ({ ...s })),
    settledAt: bet.settledAt ?? new Date().toISOString(),
  };
  store.betHistory.unshift(entry);
  return entry;
}

function sanitizePublicBooking(
  booking: BookingCodeRecord
): Omit<BookingCodeRecord, 'userId' | 'idempotencyKey' | 'slipId'> & {
  folds: number;
  availableCount: number;
  totalCount: number;
} {
  const nowMs = Date.now();
  const selections = booking.selections.map((leg) => {
    const enriched = enrichFixture(leg.fixtureId);
    const market = enriched?.markets.find((m) => m.marketKey === leg.marketKey);
    const oddItem = market?.selections.find((s) => s.selectionKey === leg.selectionKey);
    const kickoffIso = enriched?.kickoffAt ?? leg.kickoffAt;
    const kickoffMs = kickoffIso ? Date.parse(kickoffIso) : Number.NaN;

    let matchStatus: FixtureStatus | undefined = enriched?.status;
    let liveMinute = enriched?.minute ?? 0;

    if (
      (!matchStatus || matchStatus === 'UPCOMING') &&
      Number.isFinite(kickoffMs) &&
      nowMs >= kickoffMs &&
      nowMs < kickoffMs + 135 * 60_000
    ) {
      matchStatus = 'LIVE';
      liveMinute = Math.max(1, Math.min(90, Math.floor((nowMs - kickoffMs) / 60_000) + 1));
    } else if (matchStatus === 'LIVE' && liveMinute <= 0 && Number.isFinite(kickoffMs) && nowMs >= kickoffMs) {
      liveMinute = Math.max(1, Math.min(90, Math.floor((nowMs - kickoffMs) / 60_000) + 1));
    }

    const closed =
      !enriched ||
      enriched.status === 'FT' ||
      enriched.status === 'CANCELLED' ||
      enriched.status === 'POSTPONED';
    const available = !closed && Boolean(market) && Boolean(oddItem);

    let unavailableReason: string | null = null;
    if (!enriched) {
      unavailableReason = 'Match has ended or is no longer on the live board';
    } else if (enriched.status === 'FT') {
      unavailableReason = `Match finished (${enriched.homeScore}-${enriched.awayScore})`;
    } else if (enriched.status === 'CANCELLED') {
      unavailableReason = 'Match cancelled';
    } else if (enriched.status === 'POSTPONED') {
      unavailableReason = 'Match postponed';
    } else if (!market || !oddItem) {
      unavailableReason = 'Market temporarily suspended';
    }

    const currentOdds = oddItem?.odds;
    const oddsChanged =
      typeof currentOdds === 'number' && Math.abs(currentOdds - leg.oddsTaken) > 0.005;

    const homeTeam = leg.homeTeam ?? enriched?.homeTeam.name ?? leg.matchLabel.split(/\s+vs?\s+/i)[0];
    const awayTeam = leg.awayTeam ?? enriched?.awayTeam.name ?? leg.matchLabel.split(/\s+vs?\s+/i)[1];
    const leagueName = leg.leagueName || enriched?.league.name || 'Football';

    return {
      ...leg,
      homeTeam,
      awayTeam,
      matchLabel: leg.matchLabel || (homeTeam && awayTeam ? `${homeTeam} vs ${awayTeam}` : 'Match'),
      leagueName,
      leagueLogoUrl: enriched?.league.logoUrl ?? null,
      leagueBadgeCode:
        enriched?.league.badgeCode ??
        leagueName
          .replace(/[^A-Za-z]/g, '')
          .slice(0, 3)
          .toUpperCase(),
      leagueAccentColor: enriched?.league.accentColor ?? '#E41827',
      kickoffAt: kickoffIso,
      currentOdds,
      oddsChanged,
      matchStatus: matchStatus ?? (enriched ? enriched.status : 'FT'),
      liveMinute,
      homeScore: enriched?.homeScore ?? 0,
      awayScore: enriched?.awayScore ?? 0,
      available,
      unavailableReason,
    };
  });

  const availableCount = selections.filter((s) => s.available).length;

  return {
    id: booking.id,
    code: booking.code,
    betType: booking.betType,
    stakeGhs: booking.stakeGhs,
    combinedOdds: booking.combinedOdds,
    potentialReturnGhs: booking.potentialReturnGhs,
    folds: selections.length,
    totalCount: selections.length,
    availableCount,
    selections,
    status: booking.status,
    linkedBetId: booking.linkedBetId,
    linkedBetReference: booking.linkedBetReference ?? null,
    expiresAt: booking.expiresAt,
    createdAt: booking.createdAt,
  };
}

function validateSlipSelections(
  rawSelections: unknown[],
  maxSelections: number
):
  | {
      ok: false;
      error: string;
      selections?: Array<Record<string, unknown>>;
    }
  | {
      ok: true;
      verifiedSelections: BetSelectionRecord[];
      detailedSelections: Array<{
        fixtureId: string;
        matchLabel: string;
        homeTeam: string;
        awayTeam: string;
        homeTeamLogo: string | null;
        awayTeamLogo: string | null;
        homePrimaryColor: string;
        homeSecondaryColor: string;
        awayPrimaryColor: string;
        awaySecondaryColor: string;
        leagueName: string;
        kickoffAt: string;
        matchStatus: string;
        marketKey: MarketKey;
        marketLabel: string;
        selectionKey: string;
        selectionLabel: string;
        odds: number;
        source: 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
        available: boolean;
      }>;
      changes: SlipOddsChange[];
      combinedOdds: number;
    } {
  if (!Array.isArray(rawSelections) || rawSelections.length === 0 || rawSelections.length > maxSelections) {
    return {
      ok: false,
      error: `Please select between 1 and ${maxSelections} legs.`,
    };
  }

  const verifiedSelections: BetSelectionRecord[] = [];
  const detailedSelections: Array<{
    fixtureId: string;
    matchLabel: string;
    homeTeam: string;
    awayTeam: string;
    homeTeamLogo: string | null;
    awayTeamLogo: string | null;
    homePrimaryColor: string;
    homeSecondaryColor: string;
    awayPrimaryColor: string;
    awaySecondaryColor: string;
    leagueName: string;
    kickoffAt: string;
    matchStatus: string;
    marketKey: MarketKey;
    marketLabel: string;
    selectionKey: string;
    selectionLabel: string;
    odds: number;
    source: 'INDEPENDENT_ENGINE' | 'EXTERNAL_PROVIDER';
    available: boolean;
  }> = [];
  const changes: SlipOddsChange[] = [];
  const seenFixtures = new Set<string>();

  for (const raw of rawSelections) {
    const leg = (raw ?? {}) as Record<string, unknown>;
    const fixtureId = String(leg.fixtureId ?? '').trim();
    const marketKey = String(leg.marketKey ?? '').trim() as MarketKey;
    const selectionKey = String(leg.selectionKey ?? '').trim();
    const expectedOddsRaw = leg.expectedOdds ?? leg.odds;
    const expectedOdds = expectedOddsRaw !== undefined && expectedOddsRaw !== null ? Number(expectedOddsRaw) : NaN;

    if (!fixtureId || !marketKey || !selectionKey) {
      return { ok: false, error: 'Each selection must include a valid fixture, market, and outcome.' };
    }
    if (seenFixtures.has(fixtureId)) {
      return { ok: false, error: 'Duplicate fixture selections are not allowed on one slip.' };
    }
    seenFixtures.add(fixtureId);

    const enriched = enrichFixture(fixtureId);
    if (!enriched) {
      return { ok: false, error: 'One or more selected fixtures are unavailable.' };
    }
    if (enriched.status === 'FT' || enriched.status === 'CANCELLED' || enriched.status === 'POSTPONED') {
      return {
        ok: false,
        error: `${enriched.homeTeam.name} vs ${enriched.awayTeam.name} is closed or expired for betting.`,
      };
    }
    const market = enriched.markets.find((m) => m.marketKey === marketKey);
    if (!market) {
      return {
        ok: false,
        error: `The ${marketKey} market for ${enriched.homeTeam.name} vs ${enriched.awayTeam.name} is currently suspended.`,
      };
    }
    const oddItem = market.selections.find((s) => s.selectionKey === selectionKey);
    if (!oddItem) {
      return {
        ok: false,
        error: `Selected outcome for ${enriched.homeTeam.name} vs ${enriched.awayTeam.name} is unavailable.`,
      };
    }

    const matchLabel = `${enriched.homeTeam.name} vs ${enriched.awayTeam.name}`;
    if (Number.isFinite(expectedOdds) && expectedOdds > 0 && Math.abs(oddItem.odds - expectedOdds) > 0.005) {
      changes.push({
        fixtureId: enriched.id,
        matchLabel,
        marketKey: market.marketKey,
        selectionKey: oddItem.selectionKey,
        selectionLabel: oddItem.selectionLabel,
        previousOdds: Number(expectedOdds.toFixed(2)),
        currentOdds: Number(oddItem.odds.toFixed(2)),
      });
    }

    verifiedSelections.push({
      fixtureId: enriched.id,
      matchLabel,
      homeTeam: enriched.homeTeam.name,
      awayTeam: enriched.awayTeam.name,
      homeTeamLogo: enriched.homeTeam.logoUrl ?? null,
      awayTeamLogo: enriched.awayTeam.logoUrl ?? null,
      homePrimaryColor: enriched.homeTeam.primaryColor,
      homeSecondaryColor: enriched.homeTeam.secondaryColor,
      awayPrimaryColor: enriched.awayTeam.primaryColor,
      awaySecondaryColor: enriched.awayTeam.secondaryColor,
      leagueName: enriched.league.name,
      kickoffAt: enriched.kickoffAt,
      marketKey: market.marketKey,
      marketLabel: market.marketLabel,
      selectionKey: oddItem.selectionKey,
      selectionLabel: oddItem.selectionLabel,
      oddsTaken: oddItem.odds,
      oddsSource: oddItem.source,
      status: 'PENDING',
    });

    detailedSelections.push({
      fixtureId: enriched.id,
      matchLabel,
      homeTeam: enriched.homeTeam.name,
      awayTeam: enriched.awayTeam.name,
      homeTeamLogo: enriched.homeTeam.logoUrl ?? null,
      awayTeamLogo: enriched.awayTeam.logoUrl ?? null,
      homePrimaryColor: enriched.homeTeam.primaryColor,
      homeSecondaryColor: enriched.homeTeam.secondaryColor,
      awayPrimaryColor: enriched.awayTeam.primaryColor,
      awaySecondaryColor: enriched.awayTeam.secondaryColor,
      leagueName: enriched.league.name,
      kickoffAt: enriched.kickoffAt,
      matchStatus: enriched.status,
      marketKey: market.marketKey,
      marketLabel: market.marketLabel,
      selectionKey: oddItem.selectionKey,
      selectionLabel: oddItem.selectionLabel,
      odds: oddItem.odds,
      source: oddItem.source,
      available: true,
    });
  }

  const combinedOdds = Number(
    verifiedSelections.reduce((prod, s) => prod * s.oddsTaken, 1).toFixed(4)
  );

  return {
    ok: true,
    verifiedSelections,
    detailedSelections,
    changes,
    combinedOdds,
  };
}

app.post('/api/bookings/validate', async (req, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await Promise.all([
      ensureVirtualRoundSyncedAndSettled(store),
      syncScheduledPublishedGames(store),
    ]);
    const rawSelections = Array.isArray(req.body?.selections) ? req.body.selections : [];
    const check = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
    if (!check.ok) {
      return res.status(400).json({
        valid: false,
        error: check.error,
        oddsChanged: false,
        changes: [],
        combinedOdds: 0,
        selections: [],
      });
    }
    res.json({
      valid: true,
      oddsChanged: check.changes.length > 0,
      changes: check.changes,
      combinedOdds: check.combinedOdds,
      selections: check.detailedSelections,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/bookings', requireAuth, betLimiter, async (req: AuthedRequest, res, next) => {
  try {
  await refreshPublishedGamesFromSql();
  const store = getStore();
  await Promise.all([
    ensureVirtualRoundSyncedAndSettled(store),
    syncScheduledPublishedGames(store),
  ]);
  const user = req.authUser!;
  if (!Array.isArray(store.betSlips)) store.betSlips = [];
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];

  const idempotencyKey = String(req.body?.idempotencyKey ?? '').trim();
  const rawSelections = Array.isArray(req.body?.selections) ? req.body.selections : [];
  const stakeInput = Number(req.body?.stakeGhs ?? 0);
  const stakeGhs = Number.isFinite(stakeInput) && stakeInput > 0 ? Math.round(stakeInput * 100) / 100 : 0;
  const betType = req.body?.betType === 'SINGLE' ? 'SINGLE' : 'MULTIPLE';
  const acceptOddsChanges = Boolean(req.body?.acceptOddsChanges);

  if (!idempotencyKey || idempotencyKey.length < 8) {
    return res.status(400).json({ error: 'Missing valid idempotency key.' });
  }

  const existing = store.bookingCodes.find(
    (b) => b.idempotencyKey === idempotencyKey && b.userId === user.id
  );
  if (existing) {
    return res.json({
      duplicate: true,
      booking: sanitizePublicBooking(existing),
    });
  }

  if (stakeGhs > 0 && (stakeGhs < store.settings.minStakeGhs || stakeGhs > store.settings.maxStakeGhs)) {
    return res.status(400).json({
      error: `Stake must be between GHS ${store.settings.minStakeGhs.toFixed(2)} and GHS ${store.settings.maxStakeGhs.toFixed(2)}.`,
    });
  }

  const check = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
  if (!check.ok) {
    return res.status(400).json({ error: check.error });
  }

  if (check.changes.length > 0 && !acceptOddsChanges) {
    return res.status(409).json({
      code: 'ODDS_CHANGED',
      error: 'One or more odds changed. Please review and confirm the updated odds to generate your booking code.',
      changes: check.changes,
      updatedSelections: check.detailedSelections,
      combinedOdds: check.combinedOdds,
    });
  }

  const effectiveType = check.verifiedSelections.length > 1 ? betType : 'SINGLE';
  const potentialReturnGhs =
    effectiveType === 'SINGLE' && check.verifiedSelections.length > 1
      ? Math.round(
          check.verifiedSelections.reduce((sum, s) => sum + stakeGhs * s.oddsTaken, 0) * 100
        ) / 100
      : Math.min(
          Math.round(stakeGhs * check.combinedOdds * 100) / 100,
          store.settings.maxPotentialWinGhs
        );

  const now = new Date().toISOString();
  const earliestKickoff = check.verifiedSelections
    .map((s) => (s.kickoffAt ? new Date(s.kickoffAt).getTime() : NaN))
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b)[0];

  const slip: BetSlipRecord = {
    id: generateId('slip'),
    userId: user.id,
    betType: effectiveType,
    stakeGhs,
    combinedOdds: check.combinedOdds,
    potentialWinGhs: potentialReturnGhs,
    selections: check.verifiedSelections,
    status: 'BOOKED',
    createdAt: now,
    updatedAt: now,
  };

  const booking: BookingCodeRecord = {
    id: generateId('bk'),
    code: createUniqueBookingCode(store),
    slipId: slip.id,
    idempotencyKey,
    userId: user.id,
    betType: effectiveType,
    stakeGhs,
    combinedOdds: check.combinedOdds,
    potentialReturnGhs,
    selections: check.verifiedSelections,
    status: 'BOOKED',
    linkedBetId: null,
    linkedBetReference: null,
    expiresAt: earliestKickoff ? new Date(earliestKickoff + 2 * 60 * 60 * 1000).toISOString() : null,
    createdAt: now,
  };

  store.betSlips.unshift(slip);
  store.bookingCodes.unshift(booking);
  await persistBookingCodesToSql();

  res.status(201).json({
    booking: sanitizePublicBooking(booking),
    slip,
  });
  } catch (err) {
    next(err);
  }
});

function deterministicBookingCodeFromSeed(seed: string): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = '23456789';
  const pool = letters + digits;
  const hash = crypto.createHash('sha256').update(seed).digest();
  const chars: string[] = [
    letters[hash[0] % letters.length],
    letters[hash[1] % letters.length],
    digits[hash[2] % digits.length],
    digits[hash[3] % digits.length],
    pool[hash[4] % pool.length],
    pool[hash[5] % pool.length],
    pool[hash[6] % pool.length],
  ];
  // Deterministic Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = hash[7 + i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function buildRecommendedFootballCodes(store: ReturnType<typeof getStore>) {
  const candidates = store.fixtures
    .filter(
      (f) =>
        f.category === 'FOOTBALL' &&
        f.provider !== 'CATALOG' &&
        (f.status === 'UPCOMING' || f.status === 'LIVE' || f.status === 'HT')
    )
    .sort((a, b) => new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime());

  if (candidates.length === 0) return [];

  const enrichedPool = candidates
    .slice(0, 36)
    .map((f) => enrichFixture(f.id))
    .filter((f): f is NonNullable<ReturnType<typeof enrichFixture>> => Boolean(f));

  if (enrichedPool.length === 0) return [];

  const nowIso = new Date().toISOString();
  const dayBucket = nowIso.slice(0, 10);

  const strategies: Array<{
    key: string;
    title: string;
    marketKey: MarketKey;
    marketDisplay: string;
    sliceStart: number;
    maxLegs: number;
    pickOutcome: (
      outcomes: Array<{ key: string; label: string; odds: number }>
    ) => { key: string; label: string; displayLabel: string; odds: number } | null;
  }> = [
    {
      key: '1X2_FAVS',
      title: '1X2 Match Result Acca',
      marketKey: '1X2',
      marketDisplay: '1X2',
      sliceStart: 0,
      maxLegs: 10,
      pickOutcome: (outcomes) => {
        const home = outcomes.find((o) => o.key === 'HOME');
        const away = outcomes.find((o) => o.key === 'AWAY');
        const pair = [home, away].filter(Boolean) as Array<{ key: string; label: string; odds: number }>;
        if (pair.length === 0) return null;
        pair.sort((a, b) => a.odds - b.odds);
        const best = pair[0];
        return {
          ...best,
          displayLabel: best.key === 'HOME' ? 'Home' : 'Away',
        };
      },
    },
    {
      key: 'BTTS_GG',
      title: 'GG / NG Goals Acca',
      marketKey: 'BTTS',
      marketDisplay: 'GG/NG',
      sliceStart: enrichedPool.length > 10 ? 4 : 0,
      maxLegs: 10,
      pickOutcome: (outcomes) => {
        const yes = outcomes.find((o) => o.key === 'YES');
        const no = outcomes.find((o) => o.key === 'NO');
        const chosen = yes && yes.odds <= 2.25 ? yes : no ?? yes;
        if (!chosen) return null;
        return {
          ...chosen,
          displayLabel: chosen.key === 'YES' ? 'Yes' : 'No',
        };
      },
    },
    {
      key: 'OU_2_5_MIX',
      title: 'Over/Under 2.5 Goals Multi',
      marketKey: 'OU_2_5',
      marketDisplay: 'O/U 2.5',
      sliceStart: enrichedPool.length > 14 ? 8 : 0,
      maxLegs: 12,
      pickOutcome: (outcomes) => {
        const over = outcomes.find((o) => o.key === 'OVER');
        const under = outcomes.find((o) => o.key === 'UNDER');
        const pair = [over, under].filter(Boolean) as Array<{ key: string; label: string; odds: number }>;
        if (pair.length === 0) return null;
        pair.sort((a, b) => a.odds - b.odds);
        const best = pair[0];
        return {
          ...best,
          displayLabel: best.key === 'OVER' ? 'Over 2.5' : 'Under 2.5',
        };
      },
    },
  ];

  const results: Array<{
    id: string;
    code: string;
    betType: 'SINGLE' | 'MULTIPLE';
    stakeGhs: number;
    combinedOdds: number;
    potentialReturnGhs: number;
    selections: Array<Record<string, unknown>>;
    status: 'BOOKED';
    linkedBetId: null;
    linkedBetReference: null;
    expiresAt: string | null;
    createdAt: string;
    folds: number;
    recommendedTitle: string;
  }> = [];

  for (const strat of strategies) {
    const ordered = [
      ...enrichedPool.slice(strat.sliceStart),
      ...enrichedPool.slice(0, strat.sliceStart),
    ];
    const selections: Array<Record<string, unknown>> = [];
    let combinedOdds = 1;

    for (const fx of ordered) {
      if (selections.length >= strat.maxLegs) break;
      const market = fx.markets.find((m) => m.marketKey === strat.marketKey);
      if (!market) continue;
      const picked = strat.pickOutcome(
        market.selections.map((s) => ({
          key: s.selectionKey,
          label: s.selectionLabel,
          odds: s.odds,
        }))
      );
      if (!picked || !Number.isFinite(picked.odds) || picked.odds <= 1.01) continue;
      combinedOdds *= picked.odds;
      selections.push({
        fixtureId: fx.id,
        matchLabel: `${fx.homeTeam.name} vs ${fx.awayTeam.name}`,
        homeTeam: fx.homeTeam.name,
        awayTeam: fx.awayTeam.name,
        leagueName: fx.league.name,
        leagueLogoUrl: fx.league.logoUrl ?? null,
        leagueBadgeCode: fx.league.badgeCode,
        leagueAccentColor: fx.league.accentColor,
        kickoffAt: fx.kickoffAt,
        matchStatus: fx.status,
        marketKey: strat.marketKey,
        marketLabel: strat.marketDisplay,
        selectionKey: picked.key,
        selectionLabel: picked.displayLabel,
        oddsTaken: picked.odds,
        currentOdds: picked.odds,
        oddsSource: fx.oddsSource,
        available: true,
        status: 'OPEN',
      });
    }

    if (selections.length === 0) continue;
    const roundedOdds = Math.round(combinedOdds * 100) / 100;
    const defaultStake = 10;
    const potentialReturnGhs = Math.min(
      Math.round(defaultStake * roundedOdds * 100) / 100,
      store.settings.maxPotentialWinGhs
    );
    const seed = `strikebet:rec:${dayBucket}:${strat.key}:${selections.map((s) => s.fixtureId).join(',')}`;
    const code = deterministicBookingCodeFromSeed(seed);
    results.push({
      id: `rec_${code}`,
      code,
      betType: selections.length > 1 ? 'MULTIPLE' : 'SINGLE',
      stakeGhs: defaultStake,
      combinedOdds: roundedOdds,
      potentialReturnGhs,
      selections,
      status: 'BOOKED',
      linkedBetId: null,
      linkedBetReference: null,
      expiresAt: null,
      createdAt: nowIso,
      folds: selections.length,
      recommendedTitle: strat.title,
    });
  }

  return results;
}

app.get('/api/bookings/recommended', async (_req, res) => {
  await refreshPublishedGamesFromSql();
  const store = getStore();
  const hasRealFootball = store.fixtures.some(
    (f) => f.category === 'FOOTBALL' && f.provider !== 'CATALOG' && (f.status === 'UPCOMING' || f.status === 'LIVE' || f.status === 'HT')
  );
  if (!hasRealFootball && (Boolean(readApiFootballKey()) || Boolean(readHighlightlyApiKey()))) {
    try {
      await maybeAutoSyncActiveFootballProvider(store, persistStore);
    } catch {
      // Non-fatal; return whatever real fixtures are available
    }
  }
  const recommended = buildRecommendedFootballCodes(store);
  res.json({ recommended });
});

app.get('/api/bookings/my', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await Promise.all([refreshPublishedGamesFromSql(), refreshBookingCodesFromSql()]);
    const store = getStore();
    const bookings = (store.bookingCodes ?? [])
      .filter((b) => b.userId === req.authUser!.id)
      .slice(0, 80)
      .map(sanitizePublicBooking);
    res.json({ bookings });
  } catch (err) {
    next(err);
  }
});

app.get('/api/bookings/:code', async (req, res, next) => {
  try {
    await Promise.all([refreshPublishedGamesFromSql(), refreshBookingCodesFromSql()]);
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const rawCode = String(req.params.code ?? '')
      .replace(/\s+/g, '')
      .trim()
      .toUpperCase();
    if (!rawCode || rawCode.length < 4 || rawCode.length > 32) {
      return res.status(400).json({ error: 'Enter a valid 7-character STRIKEBET booking code.' });
    }

    const hasRealFootball = store.fixtures.some(
      (f) => f.category === 'FOOTBALL' && f.provider !== 'CATALOG' && (f.status === 'UPCOMING' || f.status === 'LIVE' || f.status === 'HT')
    );
    if (!hasRealFootball && (Boolean(readApiFootballKey()) || Boolean(readHighlightlyApiKey()))) {
      await maybeAutoSyncActiveFootballProvider(store, persistStore).catch(() => {});
    }

    const booking = (store.bookingCodes ?? []).find(
      (b) =>
        b.code.toUpperCase() === rawCode ||
        (b.linkedBetReference && b.linkedBetReference.toUpperCase() === rawCode)
    );
    if (booking) {
      return res.json({ booking: sanitizePublicBooking(booking) });
    }

    // Fallback: if the code belongs to an accepted bet persisted in store.bets
    const matchedBet = store.bets.find(
      (b) =>
        (b.bookingCode && b.bookingCode.toUpperCase() === rawCode) ||
        b.reference.toUpperCase() === rawCode
    );
    if (matchedBet) {
      const syntheticBooking: BookingCodeRecord = {
        id: `bk_${matchedBet.id}`,
        code: (matchedBet.bookingCode || matchedBet.reference).toUpperCase(),
        slipId: null,
        userId: matchedBet.userId,
        betType: matchedBet.betType,
        stakeGhs: matchedBet.stakeGhs,
        combinedOdds: matchedBet.combinedOdds,
        potentialReturnGhs: matchedBet.potentialWinGhs,
        selections: matchedBet.selections.map((s) => ({ ...s })),
        status: 'ACCEPTED',
        linkedBetId: matchedBet.id,
        linkedBetReference: matchedBet.reference,
        expiresAt: null,
        createdAt: matchedBet.createdAt,
      };
      return res.json({ booking: sanitizePublicBooking(syntheticBooking) });
    }

    const recommended = buildRecommendedFootballCodes(store).find(
      (r) => r.code.toUpperCase() === rawCode
    );
    if (recommended) {
      return res.json({
        booking: {
          ...recommended,
          totalCount: recommended.selections.length,
          availableCount: recommended.selections.filter((s) => s.available !== false).length,
        },
      });
    }
    return res.status(404).json({ error: `Booking code "${rawCode}" was not found.` });
  } catch (err) {
    next(err);
  }
});

app.post('/api/bets', requireAuth, betLimiter, async (req: AuthedRequest, res, next) => {
  try {
  await Promise.all([refreshPlatformSettingsFromSql(true), refreshPublishedGamesFromSql()]);
  const store = getStore();
  await Promise.all([
    ensureVirtualRoundSyncedAndSettled(store),
    syncScheduledPublishedGames(store),
  ]);
  const user = req.authUser!;
  if (!Array.isArray(store.betSlips)) store.betSlips = [];
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];

  const idempotencyKey = String(req.body?.idempotencyKey ?? '').trim();
  const rawSelections = Array.isArray(req.body?.selections) ? req.body.selections : [];
  const stakeGhs = Number(req.body?.stakeGhs);
  const rawBetType = String(req.body?.betType ?? 'SINGLE').trim().toUpperCase();
  const requestedBetType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM' =
    rawBetType === 'SYSTEM' ? 'SYSTEM' : rawBetType === 'MULTIPLE' ? 'MULTIPLE' : 'SINGLE';
  const requestedSystemType = req.body?.systemType ? String(req.body.systemType).trim().toUpperCase() : null;
  const acceptOddsChanges = Boolean(req.body?.acceptOddsChanges);
  const requestedBookingCode = String(req.body?.bookingCode ?? '').trim().toUpperCase();

  if (!idempotencyKey || idempotencyKey.length < 8) {
    return res.status(400).json({ error: 'Missing valid idempotency key.' });
  }

  // Duplicate bet submission guard
  const duplicateBet = store.bets.find((b) => b.idempotencyKey === idempotencyKey);
  if (duplicateBet) {
    const linkedBooking = duplicateBet.bookingCode
      ? store.bookingCodes.find((bk) => bk.code === duplicateBet.bookingCode)
      : undefined;
    return res.json({
      duplicate: true,
      bet: enrichBetWithLiveFixtures(store, duplicateBet),
      booking: linkedBooking ? sanitizePublicBooking(linkedBooking) : null,
      wallet: getOrCreateWallet(store, user.id),
    });
  }

  if (user.status === 'SUSPENDED') {
    return res.status(403).json({ error: 'Account suspended. Betting is disabled.' });
  }
  if (user.selfExcludedUntil && new Date(user.selfExcludedUntil).getTime() > Date.now()) {
    return res.status(403).json({
      error: `Self-exclusion is active until ${new Date(user.selfExcludedUntil).toLocaleDateString()}.`,
    });
  }
  if (!user.ageVerified) {
    return res.status(403).json({ error: 'Age verification (18+) is required before placing bets.' });
  }

  if (!Number.isFinite(stakeGhs) || stakeGhs <= 0) {
    if (Number.isFinite(stakeGhs) && stakeGhs < 0) {
      void raiseFinancialSecurityAlert(store, {
        alertType: 'NEGATIVE_BALANCE_ATTEMPT',
        severity: 'HIGH',
        userId: user.id,
        userEmail: user.email,
        actorUserId: user.id,
        actorEmail: user.email,
        title: 'Negative Bet Stake Attempt Blocked',
        details: `${user.email} attempted to place a bet with negative stake GHS ${stakeGhs}.`,
        metadata: { attemptedStakeGhs: stakeGhs },
      });
    }
    return res.status(400).json({
      error: `Stake must be between GHS ${store.settings.minStakeGhs.toFixed(2)} and GHS ${store.settings.maxStakeGhs.toFixed(2)}.`,
    });
  }

  const lossToday = todayLossForUser(user.id);
  if (lossToday >= user.dailyLossLimitGhs) {
    return res.status(403).json({
      error: `Daily loss limit of GHS ${user.dailyLossLimitGhs.toFixed(2)} reached.`,
    });
  }

  // Server-authoritative odds recalculation — never trust client-submitted odds
  const check = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
  if (!check.ok) {
    return res.status(400).json({ error: check.error });
  }

  if (check.changes.length > 0 && !acceptOddsChanges) {
    return res.status(409).json({
      code: 'ODDS_CHANGED',
      error: 'One or more odds changed. Please review and confirm the updated odds before placing your bet.',
      changes: check.changes,
      updatedSelections: check.detailedSelections,
      combinedOdds: check.combinedOdds,
    });
  }

  const verifiedSelections = check.verifiedSelections;
  let effectiveType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM' =
    requestedBetType === 'SYSTEM'
      ? 'SYSTEM'
      : verifiedSelections.length > 1
        ? 'MULTIPLE'
        : 'SINGLE';
  let combinedOdds = check.combinedOdds;
  let totalStakeGhs = fromPesewas(toPesewas(stakeGhs));
  let unitStakeGhs: number | null = null;
  let combinationCount: number | null = null;
  let validatedSystemType: BetRecord['systemType'] = null;
  let potentialWinGhs = fromPesewas(
    Math.min(
      Math.round(toPesewas(totalStakeGhs) * combinedOdds),
      toPesewas(store.settings.maxPotentialWinGhs)
    )
  );

  if (effectiveType === 'SYSTEM') {
    const sysDef = getSystemBetDefinition(requestedSystemType);
    if (!sysDef) {
      return res.status(400).json({
        error: 'Please select a supported system bet (Trixie, Patent, Yankee, Lucky 15, Heinz, Super Heinz, or Goliath).',
      });
    }
    const unitInput =
      Number.isFinite(Number(req.body?.unitStakeGhs)) && Number(req.body?.unitStakeGhs) > 0
        ? Number(req.body.unitStakeGhs)
        : stakeGhs;
    const calc = calculateSystemBetSummary({
      systemType: sysDef.code,
      oddsList: verifiedSelections.map((s) => s.oddsTaken),
      unitStakeGhs: unitInput,
      maxPotentialWinGhs: store.settings.maxPotentialWinGhs,
    });
    if (!calc.ok) {
      return res.status(400).json({ error: calc.error });
    }
    validatedSystemType = sysDef.code;
    unitStakeGhs = fromPesewas(calc.unitStakePesewas);
    combinationCount = calc.combinationCount;
    totalStakeGhs = calc.totalStakeGhs;
    combinedOdds = calc.effectiveCombinedOdds;
    potentialWinGhs = calc.maxPayoutGhs;
  }

  if (
    totalStakeGhs < store.settings.minStakeGhs ||
    totalStakeGhs > store.settings.maxStakeGhs
  ) {
    return res.status(400).json({
      error: `Total stake must be between GHS ${store.settings.minStakeGhs.toFixed(2)} and GHS ${store.settings.maxStakeGhs.toFixed(2)}.`,
    });
  }

  // Rapid-click duplicate bet submission guard (5-second sliding window per identical slip + stake)
  const allowRapidDuplicate = Boolean(req.body?.allowIdenticalResubmit);
  const selectionSig = verifiedSelections
    .map((s) => `${s.fixtureId}:${s.marketKey}:${s.selectionKey}`)
    .sort()
    .join('|');
  const betSignature = `${user.id}:${toPesewas(totalStakeGhs)}:${effectiveType}:${selectionSig}`;
  const nowMs = Date.now();
  for (const [sig, entry] of recentBetSignatures.entries()) {
    if (entry.expiresAt <= nowMs) recentBetSignatures.delete(sig);
  }
  const activeRecentSig = recentBetSignatures.get(betSignature);
  if (activeRecentSig && activeRecentSig.expiresAt > nowMs && !allowRapidDuplicate) {
    void raiseFinancialSecurityAlert(store, {
      alertType: 'DUPLICATE_BET_SUBMISSION',
      severity: 'MEDIUM',
      userId: user.id,
      userEmail: user.email,
      actorUserId: user.id,
      actorEmail: user.email,
      relatedEntityId: activeRecentSig.betId,
      title: 'Rapid Duplicate Bet Submission Blocked',
      details: `${user.email} submitted an identical GHS ${totalStakeGhs.toFixed(2)} ticket within 5 seconds of ${activeRecentSig.reference}.`,
      metadata: {
        previousBetId: activeRecentSig.betId,
        previousReference: activeRecentSig.reference,
        stakeGhs: totalStakeGhs,
        selectionCount: verifiedSelections.length,
      },
    });
    return res.status(409).json({
      code: 'DUPLICATE_BET_SUBMISSION',
      error: `Duplicate bet blocked: identical ticket ${activeRecentSig.reference} was just accepted. Wait a few seconds before placing the same stake again.`,
      existingBetId: activeRecentSig.betId,
      existingReference: activeRecentSig.reference,
    });
  }

  const liveModeActive =
    store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled);

  const existingBooking = requestedBookingCode
    ? store.bookingCodes.find((b) => b.code.toUpperCase() === requestedBookingCode && b.userId === user.id)
    : undefined;
  const bookingCodeValue = existingBooking ? existingBooking.code : createUniqueBookingCode(store);
  const now = new Date().toISOString();

  const bet: BetRecord = {
    id: generateId('bet'),
    reference: generateReference('SB'),
    bookingCode: bookingCodeValue,
    idempotencyKey,
    userId: user.id,
    subAdminId: user.referredBySubAdminId,
    betType: effectiveType,
    systemType: validatedSystemType,
    unitStakeGhs,
    combinationCount,
    mode: liveModeActive ? 'LIVE' : 'SANDBOX',
    stakeGhs: totalStakeGhs,
    combinedOdds,
    originalCombinedOdds: combinedOdds,
    potentialWinGhs,
    originalPotentialWinGhs: potentialWinGhs,
    status: 'PENDING',
    selections: verifiedSelections,
    settledAt: null,
    createdAt: now,
  };

  // Reserve signature immediately before awaiting DB to block parallel identical double-clicks
  if (!allowRapidDuplicate) {
    recentBetSignatures.set(betSignature, {
      betId: bet.id,
      reference: bet.reference,
      expiresAt: nowMs + 5_000,
    });
  }

  // Execute atomic PostgreSQL FOR UPDATE wallet deduction + bet + immutable BET_STAKE ledger entry
  const atomicPlace = await placeBetAtomicallyToSql({
    bet,
    userEmail: user.email,
    txDescription: `${bet.betType === 'SYSTEM' && bet.systemType ? `SYSTEM (${bet.systemType})` : bet.betType} bet stake · ${bet.reference}`,
    txMetadata: { betId: bet.id, combinedOdds, bookingCode: bookingCodeValue, systemType: validatedSystemType },
  });

  if (atomicPlace.duplicate) {
    const existingBet =
      store.bets.find((b) => b.id === atomicPlace.existingBetId || b.idempotencyKey === idempotencyKey) ?? bet;
    const linkedBooking = existingBet.bookingCode
      ? store.bookingCodes.find((bk) => bk.code === existingBet.bookingCode)
      : undefined;
    return res.json({
      duplicate: true,
      bet: enrichBetWithLiveFixtures(store, existingBet),
      booking: linkedBooking ? sanitizePublicBooking(linkedBooking) : null,
      wallet: atomicPlace.wallet ?? getOrCreateWallet(store, user.id),
      stakeTransaction: atomicPlace.tx,
    });
  }

  if (!atomicPlace.ok) {
    if (!allowRapidDuplicate) {
      recentBetSignatures.delete(betSignature);
    }
    if (atomicPlace.code === 'INSUFFICIENT_BALANCE') {
      void raiseFinancialSecurityAlert(store, {
        alertType: 'NEGATIVE_BALANCE_ATTEMPT',
        severity: 'MEDIUM',
        userId: user.id,
        userEmail: user.email,
        actorUserId: user.id,
        actorEmail: user.email,
        title: 'Insufficient Balance Bet Attempt Blocked',
        details: `${user.email} attempted a GHS ${totalStakeGhs.toFixed(2)} stake with only GHS ${(atomicPlace.availableBalanceGhs ?? 0).toFixed(2)} available.`,
        metadata: {
          attemptedStakeGhs: totalStakeGhs,
          availableBalanceGhs: atomicPlace.availableBalanceGhs ?? 0,
        },
      });
      return res.status(400).json({
        code: 'INSUFFICIENT_BALANCE',
        error:
          atomicPlace.error ||
          `Insufficient balance (GHS ${(atomicPlace.availableBalanceGhs ?? 0).toFixed(2)} available, GHS ${totalStakeGhs.toFixed(2)} required). Initiate a deposit first.`,
        wallet: atomicPlace.wallet ?? getOrCreateWallet(store, user.id),
      });
    }
    return res.status(400).json({
      error: atomicPlace.error || 'Unable to accept bet at this time.',
    });
  }

  trackFinancialVelocity(store, user, `BET_STAKE:${bet.reference}`);

  let bookingRecord: BookingCodeRecord;
  if (existingBooking) {
    existingBooking.status = 'ACCEPTED';
    existingBooking.linkedBetId = bet.id;
    existingBooking.linkedBetReference = bet.reference;
    existingBooking.stakeGhs = bet.stakeGhs;
    existingBooking.combinedOdds = bet.combinedOdds;
    existingBooking.potentialReturnGhs = bet.potentialWinGhs;
    existingBooking.selections = verifiedSelections.map((s) => ({ ...s }));
    bookingRecord = existingBooking;
  } else {
    bookingRecord = {
      id: generateId('bk'),
      code: bookingCodeValue,
      slipId: null,
      idempotencyKey: `bk:${bet.id}`,
      userId: user.id,
      betType: effectiveType,
      stakeGhs: bet.stakeGhs,
      combinedOdds: bet.combinedOdds,
      potentialReturnGhs: bet.potentialWinGhs,
      selections: verifiedSelections.map((s) => ({ ...s })),
      status: 'ACCEPTED',
      linkedBetId: bet.id,
      linkedBetReference: bet.reference,
      expiresAt: null,
      createdAt: now,
    };
    store.bookingCodes.unshift(bookingRecord);
  }

  store.bets.unshift(bet);
  const updatedWallet = atomicPlace.wallet ?? getOrCreateWallet(store, user.id);
  pushNotification(store, {
    userId: user.id,
    category: 'BET',
    title: 'Bet Accepted',
    message: `${bet.reference} (Code ${bookingCodeValue}) accepted (${bet.mode} mode) · Stake GHS ${bet.stakeGhs.toFixed(2)} deducted · Potential win GHS ${bet.potentialWinGhs.toFixed(2)}.`,
  });

  await Promise.all([
    persistBookingCodesToSql(),
    recordBetStatusAndAudit({
      bet,
      previousStatus: null,
      newStatus: 'PENDING',
      actor: user,
      action: 'BET_PLACED',
      reason: `Ticket ${bet.reference} placed (${bet.betType}, ${bet.selections.length} leg${bet.selections.length === 1 ? '' : 's'})`,
      beforeState: {},
      afterState: {
        status: 'PENDING',
        stakeGhs: bet.stakeGhs,
        combinedOdds: bet.combinedOdds,
        potentialWinGhs: bet.potentialWinGhs,
        stakeTransactionRef: atomicPlace.tx?.reference ?? null,
      },
    }),
  ]);
  persistStore();

  res.status(201).json({
    bet: enrichBetWithLiveFixtures(store, bet),
    booking: sanitizePublicBooking(bookingRecord),
    wallet: updatedWallet,
    stakeTransaction: atomicPlace.tx,
  });
  } catch (err) {
    next(err);
  }
});

function resolveFixtureForBet(
  store: ReturnType<typeof getStore>,
  fixtureId: string
): FixtureRecord | null {
  return (
    store.fixtures.find((f) => f.id === fixtureId) ??
    (fixtureId.startsWith('vf-') ? resolveVirtualFixtureById(fixtureId) : null)
  );
}

function computeBetCashoutQuote(store: ReturnType<typeof getStore>, bet: BetRecord) {
  return computeValidatedCashoutPricing({
    bet,
    resolveFixture: (fixtureId) => resolveFixtureForBet(store, fixtureId),
    getLiveMarketsForFixture: (fx) => {
      const enriched = enrichFixture(fx.id);
      return enriched?.markets ?? null;
    },
    operatorMarginPercent: store.settings.globalMarginPercent ?? 6,
  });
}

function enrichBetWithLiveFixtures(
  store: ReturnType<typeof getStore>,
  bet: BetRecord
) {
  const nowMs = Date.now();
  const pricing = bet.status === 'PENDING' ? computeBetCashoutQuote(store, bet) : null;
  const openBucket =
    bet.status === 'PENDING'
      ? classifyOpenTicketBucket(bet, (fid) => resolveFixtureForBet(store, fid), nowMs)
      : undefined;

  const actualPayoutGhs =
    bet.actualPayoutGhs !== undefined
      ? bet.actualPayoutGhs
      : bet.status === 'WON'
        ? bet.potentialWinGhs
        : bet.status === 'CASHED_OUT'
          ? (bet.cashedOutAmountGhs ?? 0)
          : bet.status === 'VOID' || bet.status === 'CANCELLED'
            ? bet.stakeGhs
            : 0;
  const profitGhs =
    bet.profitGhs !== undefined
      ? bet.profitGhs
      : bet.status === 'PENDING'
        ? 0
        : fromPesewas(calculateProfitPesewas(toPesewas(actualPayoutGhs), toPesewas(bet.stakeGhs)));

  return {
    ...bet,
    actualPayoutGhs,
    profitGhs,
    openBucket,
    cashoutAvailable: pricing ? pricing.available : false,
    cashoutQuoteGhs: pricing && pricing.available ? pricing.maxQuoteGhs : 0,
    cashoutUnavailableReason: pricing && !pricing.available ? (pricing.reason ?? null) : null,
    selections: bet.selections.map((sel) => {
      const fx = resolveFixtureForBet(store, sel.fixtureId);
      const homeTeamRec = fx ? store.teams.find((t) => t.id === fx.homeTeamId) : null;
      const awayTeamRec = fx ? store.teams.find((t) => t.id === fx.awayTeamId) : null;
      const kickoffIso = fx?.kickoffAt ?? sel.kickoffAt;
      const kickoffMs = kickoffIso ? Date.parse(kickoffIso) : Number.NaN;
      let matchStatus: FixtureStatus | undefined = fx?.status;
      let liveMinute = fx?.minute ?? 0;

      if (
        (!matchStatus || matchStatus === 'UPCOMING') &&
        Number.isFinite(kickoffMs) &&
        nowMs >= kickoffMs &&
        nowMs < kickoffMs + 135 * 60_000
      ) {
        matchStatus = 'LIVE';
        liveMinute = Math.max(1, Math.min(90, Math.floor((nowMs - kickoffMs) / 60_000) + 1));
      } else if (
        matchStatus === 'LIVE' &&
        liveMinute <= 0 &&
        Number.isFinite(kickoffMs) &&
        nowMs >= kickoffMs
      ) {
        liveMinute = Math.max(1, Math.min(90, Math.floor((nowMs - kickoffMs) / 60_000) + 1));
      }

      const displayStatus = deriveSelectionDisplayStatus(sel, fx, nowMs);
      const splitTeams = sel.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i);
      let currentOdds: number | undefined;
      if (bet.status === 'PENDING' && fx) {
        const enrichedFx = enrichFixture(fx.id);
        const liveMkt = enrichedFx?.markets?.find((m) => m.marketKey === sel.marketKey);
        const liveSel = liveMkt?.selections?.find((s) => s.selectionKey === sel.selectionKey);
        if (liveSel && Number.isFinite(liveSel.odds) && liveSel.odds > 1) {
          currentOdds = liveSel.odds;
        }
      }

      return {
        ...sel,
        currentOdds,
        homeTeam: sel.homeTeam || homeTeamRec?.name || splitTeams[0] || 'Home',
        awayTeam: sel.awayTeam || awayTeamRec?.name || splitTeams[1] || 'Away',
        homeTeamLogo: sel.homeTeamLogo ?? homeTeamRec?.logoUrl ?? null,
        awayTeamLogo: sel.awayTeamLogo ?? awayTeamRec?.logoUrl ?? null,
        homePrimaryColor: sel.homePrimaryColor ?? homeTeamRec?.primaryColor ?? '#E41827',
        homeSecondaryColor: sel.homeSecondaryColor ?? homeTeamRec?.secondaryColor ?? '#111827',
        awayPrimaryColor: sel.awayPrimaryColor ?? awayTeamRec?.primaryColor ?? '#1F2937',
        awaySecondaryColor: sel.awaySecondaryColor ?? awayTeamRec?.secondaryColor ?? '#9CA3AF',
        kickoffAt: kickoffIso,
        displayStatus,
        matchStatus: matchStatus ?? 'UPCOMING',
        liveMinute,
        homeScore: fx?.homeScore ?? 0,
        awayScore: fx?.awayScore ?? 0,
        fixtureUpdatedAt: fx?.updatedAt ?? bet.createdAt,
      };
    }),
  };
}

async function handleGetUserBets(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
  forcedScope?: 'OPEN' | 'HISTORY'
) {
  try {
    const userId = req.authUser!.id;
    await Promise.all([
      refreshPublishedGamesFromSql(),
      refreshUserBetsAndWalletFromSql(userId),
    ]);
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);

    const nowMs = Date.now();
    const hasStartedPendingBet = store.bets.some(
      (b) =>
        b.userId === userId &&
        b.status === 'PENDING' &&
        b.selections.some((s) => {
          const fx = store.fixtures.find((f) => f.id === s.fixtureId);
          if (!fx) return false;
          if (fx.status === 'LIVE' || fx.status === 'HT') return true;
          const kMs = Date.parse(fx.kickoffAt);
          return Number.isFinite(kMs) && nowMs >= kMs && fx.status === 'UPCOMING';
        })
    );
    // Refresh live football feed in the background so Open Bets always loads instantaneously
    if (hasStartedPendingBet && readHighlightlyApiKey()) {
      void fetchHighlightlyLiveFixtures(store).catch(() => {});
    }

    await autoSettlePendingBetsForUser(store, userId);

    const allUserBets = store.bets
      .filter((b) => b.userId === userId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const counts = {
      all: allUserBets.length,
      open: allUserBets.filter((b) => b.status === 'PENDING').length,
      won: allUserBets.filter((b) => b.status === 'WON' || b.status === 'CASHED_OUT').length,
      wonStrict: allUserBets.filter((b) => b.status === 'WON').length,
      cashedOut: allUserBets.filter((b) => b.status === 'CASHED_OUT').length,
      lost: allUserBets.filter((b) => b.status === 'LOST').length,
      void: allUserBets.filter((b) => b.status === 'VOID' || b.status === 'CANCELLED').length,
    };

    const status = String(req.query.status ?? 'ALL').toUpperCase();
    const scope = forcedScope ?? String(req.query.scope ?? '').toUpperCase();
    const betType = String(req.query.betType ?? 'ALL').toUpperCase();
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const dateFrom = String(req.query.dateFrom ?? '').trim();
    const dateTo = String(req.query.dateTo ?? '').trim();

    let bets = allUserBets;
    if (scope === 'OPEN') {
      bets = bets.filter((b) => b.status === 'PENDING');
    } else if (scope === 'HISTORY') {
      bets = bets.filter((b) => b.status !== 'PENDING');
    }
    if (status !== 'ALL') {
      if (status === 'VOID') {
        bets = bets.filter((b) => b.status === 'VOID' || b.status === 'CANCELLED');
      } else {
        bets = bets.filter((b) => b.status === status);
      }
    }
    if (betType === 'SINGLE' || betType === 'MULTIPLE' || betType === 'SYSTEM') {
      bets = bets.filter((b) => b.betType === betType);
    }
    if (search) {
      bets = bets.filter(
        (b) =>
          b.reference.toLowerCase().includes(search) ||
          b.id.toLowerCase().includes(search) ||
          (b.bookingCode ?? '').toLowerCase().includes(search) ||
          b.selections.some((s) => s.matchLabel.toLowerCase().includes(search))
      );
    }
    if (dateFrom) {
      const fromMs = Date.parse(dateFrom);
      if (Number.isFinite(fromMs)) {
        bets = bets.filter((b) => Date.parse(b.createdAt) >= fromMs);
      }
    }
    if (dateTo) {
      const toMs = Date.parse(dateTo);
      if (Number.isFinite(toMs)) {
        bets = bets.filter((b) => Date.parse(b.createdAt) <= toMs + 86_400_000 - 1);
      }
    }

    res.json({
      bets: bets.map((b) => enrichBetWithLiveFixtures(store, b)),
      counts,
      wallet: getOrCreateWallet(store, userId),
      serverTime: new Date().toISOString(),
      cashoutSupported: true,
      cashoutNotice:
        'Live Cash Out offers are server-validated with real-time match probabilities and expire after 25 seconds.',
    });
  } catch (err) {
    next(err);
  }
}

app.get('/api/bets/my', requireAuth, (req: AuthedRequest, res, next) => {
  void handleGetUserBets(req, res, next);
});

app.get('/api/bets/open', requireAuth, (req: AuthedRequest, res, next) => {
  void handleGetUserBets(req, res, next, 'OPEN');
});

const verifyTicketLimiter = createRateLimiter({ bucket: 'verify-ticket', windowMs: 60_000, max: 30 });

function deriveServerVerifyCode(bet: Pick<BetRecord, 'reference' | 'id' | 'createdAt'>): string {
  const seed = `${bet.reference}|${bet.id}|${bet.createdAt}`;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  let out = 'GH';
  for (let i = 0; i < 13; i++) {
    const mixed = Math.imul(h1 ^ (h2 >>> (i % 16)), 0x27d4eb2d) + i * 31;
    h1 = (h1 << 5) | (h1 >>> 27);
    h2 = (h2 << 7) | (h2 >>> 25);
    out += alphabet[Math.abs(mixed) % alphabet.length];
  }
  return out;
}

app.get('/api/bets/verify/:code', verifyTicketLimiter, async (req, res, next) => {
  try {
    const rawCode = String(req.params.code ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,36}$/.test(rawCode)) {
      return res.status(400).json({
        error: 'Enter a valid verification code (e.g. GHKQ87HD8A9R0Z2Z).',
      });
    }

    let store = getStore();
    const findMatch = (betsList: BetRecord[]) =>
      betsList.find(
        (b) =>
          deriveServerVerifyCode(b) === rawCode ||
          b.reference.toUpperCase() === rawCode
      );

    let matched = findMatch(store.bets);
    if (!matched && isDatabaseConfigured()) {
      store = await refreshAdminStoreFromSql();
      matched = findMatch(store.bets);
    }

    if (!matched) {
      return res.status(404).json({
        verified: false,
        error: 'Verification code not found. Please check the code and try again.',
      });
    }

    const enriched = enrichBetWithLiveFixtures(store, matched);
    const verifyCode = deriveServerVerifyCode(matched);
    const isCashedOut = enriched.status === 'CASHED_OUT';
    const actualPayoutGhs =
      enriched.actualPayoutGhs !== undefined
        ? enriched.actualPayoutGhs
        : enriched.status === 'WON'
          ? enriched.potentialWinGhs
          : isCashedOut
            ? (enriched.cashedOutAmountGhs ?? 0)
            : enriched.status === 'VOID' || enriched.status === 'CANCELLED'
              ? enriched.stakeGhs
              : 0;

    // Strictly return public non-PII verification fields (never user emails, IDs, or wallet balances)
    return res.json({
      verified: true,
      original: true,
      verifyCode,
      ticket: {
        id: enriched.id,
        reference: enriched.reference,
        bookingCode: enriched.bookingCode ?? null,
        betType: enriched.betType,
        systemType: enriched.systemType ?? null,
        combinationCount: enriched.combinationCount ?? null,
        status: enriched.status,
        stakeGhs: enriched.stakeGhs,
        combinedOdds: enriched.combinedOdds,
        potentialWinGhs: enriched.potentialWinGhs,
        actualPayoutGhs,
        cashedOutAmountGhs: enriched.cashedOutAmountGhs ?? null,
        isPartialCashout: Boolean(enriched.isPartialCashout),
        voidReason: enriched.voidReason ?? null,
        createdAt: enriched.createdAt,
        settledAt: enriched.settledAt ?? null,
        selections: enriched.selections.map((s) => ({
          fixtureId: s.fixtureId,
          matchLabel: s.matchLabel,
          homeTeam: s.homeTeam,
          awayTeam: s.awayTeam,
          leagueName: s.leagueName,
          kickoffAt: s.kickoffAt,
          marketKey: s.marketKey,
          marketLabel: s.marketLabel,
          selectionKey: s.selectionKey,
          selectionLabel: s.selectionLabel,
          oddsTaken: s.oddsTaken,
          oddsSource: s.oddsSource,
          status: s.status,
          displayStatus: s.displayStatus,
          finalScore: s.finalScore ?? null,
          matchStatus: s.matchStatus,
          homeScore: s.homeScore,
          awayScore: s.awayScore,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/bets/:id/details', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const user = req.authUser!;
    const bet = store.bets.find(
      (b) => (b.id === req.params.id || b.reference === req.params.id) && b.userId === user.id
    );
    if (!bet) {
      return res.status(404).json({ error: 'Bet ticket not found.' });
    }
    await autoSettlePendingBetsForUser(store, user.id);

    const enriched = enrichBetWithLiveFixtures(store, bet);
    const relatedTxs = store.transactions
      .filter(
        (t) =>
          t.userId === user.id &&
          ((t.metadata && String(t.metadata.betId ?? '') === bet.id) ||
            t.idempotencyKey === `stake:${bet.id}` ||
            t.idempotencyKey === `win:${bet.id}` ||
            t.idempotencyKey === `void:${bet.id}` ||
            t.description.includes(bet.reference))
      )
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const stakeTx = relatedTxs.find((t) => t.type === 'BET_STAKE');
    const payoutTx = relatedTxs.find(
      (t) => t.type === 'BET_WIN' || t.type === 'BET_REFUND' || t.type === 'BET_CASHOUT'
    );

    const sqlDetails = await loadSqlBetDetailsForAdmin(bet.id).catch(() => ({
      statusHistory: [],
      cashoutTransactions: [],
      auditLogs: [],
    }));

    const actualPayoutGhs = enriched.actualPayoutGhs ?? 0;
    const profitGhs =
      enriched.profitGhs ??
      fromPesewas(calculateProfitPesewas(toPesewas(actualPayoutGhs), toPesewas(bet.stakeGhs)));

    res.json({
      bet: enriched,
      customer: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        accountId: user.accountId,
      },
      financials: {
        stakeGhs: bet.stakeGhs,
        totalOdds: bet.combinedOdds,
        originalCombinedOdds: bet.originalCombinedOdds ?? null,
        potentialWinGhs: bet.potentialWinGhs,
        actualPayoutGhs,
        profitGhs,
        cashoutAmountGhs: bet.cashedOutAmountGhs ?? null,
        walletTransactionReference: stakeTx?.id ?? null,
        payoutTransactionReference: payoutTx?.id ?? null,
        walletTransactions: relatedTxs.map((t) => ({
          id: t.id,
          type: t.type,
          amountGhs: t.amountGhs,
          balanceAfterGhs: t.balanceAfterGhs,
          description: t.description,
          createdAt: t.createdAt,
        })),
      },
      cashoutTransactions: sqlDetails.cashoutTransactions.map((c) => ({
        id: c.id,
        offerId: c.offerId,
        amountGhs: c.amountGhs,
        isPartial: c.isPartial,
        walletTxId: c.walletTxId,
        status: c.status,
        createdAt: c.createdAt,
      })),
      statusHistory: sqlDetails.statusHistory.map((h) => ({
        id: h.id,
        previousStatus: h.previousStatus,
        newStatus: h.newStatus,
        reason: h.reason,
        createdAt: h.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/bets/history', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.authUser!.id;
    await Promise.all([
      refreshPublishedGamesFromSql(),
      refreshUserBetsAndWalletFromSql(userId),
    ]);
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    await autoSettlePendingBetsForUser(store, userId);

    const userBetsById = new Map(
      store.bets.filter((b) => b.userId === userId).map((b) => [b.id, b])
    );

    const stored = (store.betHistory ?? [])
      .filter((h) => h.userId === userId)
      .map((h) => {
        const liveBet = userBetsById.get(h.betId);
        const enrichedBet = liveBet ? enrichBetWithLiveFixtures(store, liveBet) : null;
        return {
          ...h,
          profitGhs:
            h.profitGhs !== undefined
              ? h.profitGhs
              : fromPesewas(calculateProfitPesewas(toPesewas(h.finalReturnGhs), toPesewas(h.stakeGhs))),
          voidReason: h.voidReason ?? liveBet?.voidReason ?? null,
          selections: enrichedBet ? enrichedBet.selections : h.selections,
        };
      });

    const seenBetIds = new Set(stored.map((h) => h.betId));
    const fallback = store.bets
      .filter((b) => b.userId === userId && b.status !== 'PENDING' && !seenBetIds.has(b.id))
      .map((b) => {
        const enriched = enrichBetWithLiveFixtures(store, b);
        const finalReturn = enriched.actualPayoutGhs ?? 0;
        return {
          id: `bh_${b.id}`,
          betId: b.id,
          userId: b.userId,
          reference: b.reference,
          bookingCode: b.bookingCode ?? null,
          betType: b.betType,
          mode: b.mode,
          outcome: b.status as BetHistoryRecord['outcome'],
          stakeGhs: b.stakeGhs,
          combinedOdds: b.combinedOdds,
          finalReturnGhs: finalReturn,
          profitGhs:
            enriched.profitGhs ??
            fromPesewas(calculateProfitPesewas(toPesewas(finalReturn), toPesewas(b.stakeGhs))),
          voidReason: b.voidReason ?? null,
          isPartialCashout: b.isPartialCashout,
          selections: enriched.selections,
          settledAt: b.settledAt ?? b.createdAt,
        };
      });

    const history = [...stored, ...fallback].sort(
      (a, b) => new Date(b.settledAt).getTime() - new Date(a.settledAt).getTime()
    );
    const runningBets = store.bets
      .filter((b) => b.userId === userId && b.status === 'PENDING')
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((b) => enrichBetWithLiveFixtures(store, b));

    res.json({
      history,
      runningBets,
      counts: {
        all: history.length + runningBets.length,
        open: runningBets.length,
        running: runningBets.length,
        won: history.filter((h) => h.outcome === 'WON').length,
        cashedOut: history.filter((h) => h.outcome === 'CASHED_OUT').length,
        lost: history.filter((h) => h.outcome === 'LOST').length,
        void: history.filter((h) => h.outcome === 'VOID' || h.outcome === 'CANCELLED').length,
        cancelled: history.filter((h) => h.outcome === 'CANCELLED').length,
      },
      wallet: getOrCreateWallet(store, userId),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/bets/recent-wins', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.authUser!.id;
    await Promise.all([
      refreshPublishedGamesFromSql(),
      syncWinCelebrationAcksFromSql(),
      refreshUserBetsAndWalletFromSql(userId),
    ]);
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    await autoSettlePendingBetsForUser(store, userId);

    const wins = store.bets
      .filter(
        (b) =>
          b.userId === userId &&
          (b.status === 'WON' || b.status === 'CASHED_OUT') &&
          !b.winCelebratedAt
      )
      .sort(
        (a, b) =>
          new Date(b.settledAt ?? b.createdAt).getTime() -
          new Date(a.settledAt ?? a.createdAt).getTime()
      )
      .slice(0, 10);

    const wallet = getOrCreateWallet(store, userId);
    res.json({ wins, wallet });
  } catch (err) {
    next(err);
  }
});

app.post('/api/bets/:id/ack-win', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const bet = store.bets.find((b) => b.id === req.params.id && b.userId === req.authUser!.id);
    if (!bet) return res.status(404).json({ error: 'Bet not found.' });
    const ackAt = new Date().toISOString();
    bet.winCelebratedAt = ackAt;
    await persistWinCelebrationAckToSql(bet.id, ackAt);
    res.json({ ok: true, betId: bet.id, winCelebratedAt: ackAt });
  } catch (err) {
    next(err);
  }
});

// In-memory cache of issued cash-out offers (backed by PostgreSQL `cashout_offers`)
const recentCashoutOffers = new Map<string, CashoutOfferRecord>();

app.post('/api/bets/:id/cashout-offer', requireAuth, betLimiter, async (req: AuthedRequest, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const user = req.authUser!;
    await autoSettlePendingBetsForUser(store, user.id);

    const bet = store.bets.find((b) => b.id === req.params.id);
    if (!bet) return res.status(404).json({ error: 'Bet not found.' });
    if (bet.userId !== user.id) {
      return res.status(403).json({ error: 'You do not have permission to view or cash out this ticket.' });
    }

    const pricing = computeBetCashoutQuote(store, bet);
    if (!pricing.available || pricing.maxQuotePesewas < MIN_CASHOUT_PESEWAS) {
      return res.status(200).json({
        offerId: null,
        betId: bet.id,
        available: false,
        maxQuoteGhs: 0,
        offeredAmountGhs: 0,
        pricingMarginPercent: pricing.pricingMarginPercent,
        expiresAt: new Date().toISOString(),
        expiresInSeconds: 0,
        reason: pricing.reason ?? 'Cash Out is currently unavailable for this ticket.',
      });
    }

    const nowMs = Date.now();
    const expiresAtIso = new Date(nowMs + CASHOUT_OFFER_TTL_MS).toISOString();
    const offer: CashoutOfferRecord = {
      id: generateId('co_off'),
      betId: bet.id,
      userId: user.id,
      offeredAmountPesewas: pricing.maxQuotePesewas,
      offeredAmountGhs: pricing.maxQuoteGhs,
      maxQuotePesewas: pricing.maxQuotePesewas,
      maxQuoteGhs: pricing.maxQuoteGhs,
      pricingMarginPercent: pricing.pricingMarginPercent,
      pricingSnapshot: pricing.pricingSnapshot as unknown as Record<string, unknown>,
      status: 'ACTIVE',
      expiresAt: expiresAtIso,
      createdAt: new Date(nowMs).toISOString(),
    };

    recentCashoutOffers.set(offer.id, offer);
    if (recentCashoutOffers.size > 500) {
      const oldestKey = recentCashoutOffers.keys().next().value;
      if (oldestKey) recentCashoutOffers.delete(oldestKey);
    }
    await createSqlCashoutOffer(offer);

    return res.status(200).json({
      offerId: offer.id,
      betId: bet.id,
      available: true,
      maxQuoteGhs: offer.maxQuoteGhs,
      offeredAmountGhs: offer.offeredAmountGhs,
      pricingMarginPercent: offer.pricingMarginPercent,
      expiresAt: offer.expiresAt,
      expiresInSeconds: Math.floor(CASHOUT_OFFER_TTL_MS / 1000),
      reason: null,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/bets/:id/cashout', requireAuth, betLimiter, async (req: AuthedRequest, res, next) => {
  const betIdParam = String(req.params.id ?? '');
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    if (!Array.isArray(store.cashoutRequests)) store.cashoutRequests = [];
    const user = req.authUser!;
    await autoSettlePendingBetsForUser(store, user.id);

    const idempotencyKey = String(req.body?.idempotencyKey ?? '').trim() || generateId('co_key');
    const offerId = String(req.body?.offerId ?? '').trim();

    const bet = store.bets.find((b) => b.id === betIdParam);
    if (!bet) return res.status(404).json({ error: 'Bet not found.' });
    if (bet.userId !== user.id) {
      return res.status(403).json({ error: 'You do not have permission to cash out this ticket.' });
    }

    const existing = store.cashoutRequests.find(
      (r) => r.idempotencyKey === idempotencyKey && r.userId === user.id
    );
    if (existing && existing.status === 'COMPLETED') {
      const wallet = getOrCreateWallet(store, user.id);
      const existingHistory = (store.betHistory ?? []).find((h) => h.betId === bet.id) ?? null;
      return res.status(200).json({
        ok: true,
        duplicate: true,
        cashoutSupported: true,
        bet: enrichBetWithLiveFixtures(store, bet),
        wallet,
        cashoutAmountGhs: existing.requestedAmountGhs ?? bet.cashedOutAmountGhs ?? 0,
        maxQuoteGhs: existing.providerQuoteGhs ?? existing.requestedAmountGhs ?? 0,
        isPartialCashout: Boolean(bet.isPartialCashout),
        historyEntry: existingHistory,
        request: existing,
      });
    }

    if (bet.status !== 'PENDING') {
      return res.status(409).json({
        code: 'TICKET_NOT_OPEN',
        error: `Cash Out is only available for open running bets (ticket is already ${bet.status}).`,
      });
    }

    if (!acquireBetLock(bet.id)) {
      return res.status(409).json({
        code: 'CASHOUT_LOCKED',
        error: 'Cash Out is already being processed for this ticket. Please wait.',
      });
    }

    try {
      if (bet.status !== 'PENDING') {
        return res.status(409).json({
          code: 'TICKET_NOT_OPEN',
          error: `Ticket is already ${bet.status}.`,
        });
      }

      let verifiedOffer: CashoutOfferRecord | null = null;
      if (offerId) {
        verifiedOffer =
          (await findSqlCashoutOfferById(offerId)) ?? recentCashoutOffers.get(offerId) ?? null;
        if (!verifiedOffer || verifiedOffer.betId !== bet.id || verifiedOffer.userId !== user.id) {
          return res.status(400).json({
            code: 'INVALID_OFFER',
            error: 'Cash Out offer is invalid or does not match this ticket. Please request a fresh offer.',
          });
        }
        if (verifiedOffer.status !== 'ACTIVE') {
          return res.status(409).json({
            code: 'OFFER_ALREADY_USED',
            error: `Cash Out offer is no longer active (${verifiedOffer.status}). Please refresh.`,
          });
        }
        if (Date.now() > Date.parse(verifiedOffer.expiresAt)) {
          verifiedOffer.status = 'EXPIRED';
          await markSqlCashoutOfferStatus(verifiedOffer.id, 'EXPIRED');
          return res.status(409).json({
            code: 'OFFER_EXPIRED',
            error: 'This Cash Out offer has expired. Please refresh to get the latest live offer.',
          });
        }
      }

      const livePricing = computeBetCashoutQuote(store, bet);
      if (!livePricing.available || livePricing.maxQuotePesewas < MIN_CASHOUT_PESEWAS) {
        if (verifiedOffer) {
          verifiedOffer.status = 'REJECTED';
          await markSqlCashoutOfferStatus(verifiedOffer.id, 'REJECTED');
        }
        return res.status(409).json({
          code: 'MARKET_SUSPENDED',
          error: livePricing.reason ?? 'Cash Out is currently unavailable or market suspended.',
        });
      }

      const effectiveMaxQuotePesewas = verifiedOffer
        ? Math.min(verifiedOffer.maxQuotePesewas, livePricing.maxQuotePesewas)
        : livePricing.maxQuotePesewas;
      const effectiveMaxQuoteGhs = fromPesewas(effectiveMaxQuotePesewas);

      const rawRequestedAmount = req.body?.amountGhs;
      const rawPercent = req.body?.percentage;
      let cashoutPesewas = effectiveMaxQuotePesewas;

      if (rawRequestedAmount !== undefined && rawRequestedAmount !== null && rawRequestedAmount !== '') {
        const parsedPesewas = toPesewas(Number(rawRequestedAmount));
        if (!Number.isFinite(parsedPesewas) || parsedPesewas < MIN_CASHOUT_PESEWAS) {
          return res.status(400).json({
            error: 'Cash Out amount must be at least GHS 0.10.',
          });
        }
        if (parsedPesewas > effectiveMaxQuotePesewas + 1) {
          return res.status(409).json({
            code: 'OFFER_PRICE_CHANGED',
            error: `Cash Out offer changed to GHS ${effectiveMaxQuoteGhs.toFixed(2)}. Please confirm the updated offer.`,
            updatedOfferGhs: effectiveMaxQuoteGhs,
          });
        }
        cashoutPesewas = Math.min(parsedPesewas, effectiveMaxQuotePesewas);
      } else if (rawPercent !== undefined && rawPercent !== null && rawPercent !== '') {
        const pct = Number(rawPercent);
        if (!Number.isFinite(pct) || pct < 10 || pct > 100) {
          return res.status(400).json({
            error: 'Partial Cash Out percentage must be between 10% and 100%.',
          });
        }
        cashoutPesewas = Math.max(
          MIN_CASHOUT_PESEWAS,
          Math.round(effectiveMaxQuotePesewas * (pct / 100))
        );
      }

      const cashoutAmountGhs = fromPesewas(cashoutPesewas);
      const isPartialCashout =
        Boolean(req.body?.isPartial) || cashoutPesewas < effectiveMaxQuotePesewas;
      const settledAt = new Date().toISOString();
      const stakePesewas = toPesewas(bet.stakeGhs);
      const profitGhs = fromPesewas(calculateProfitPesewas(cashoutPesewas, stakePesewas));

      const coTxRecord: CashoutTransactionRecord = {
        id: generateId('cotx'),
        offerId: verifiedOffer?.id ?? null,
        betId: bet.id,
        userId: user.id,
        idempotencyKey,
        amountPesewas: cashoutPesewas,
        amountGhs: cashoutAmountGhs,
        maxQuotePesewas: effectiveMaxQuotePesewas,
        isPartial: isPartialCashout,
        walletTxId: null,
        status: 'COMPLETED',
        createdAt: settledAt,
      };

      const previousStatus = bet.status;
      bet.status = 'CASHED_OUT';
      bet.cashedOutAmountGhs = cashoutAmountGhs;
      bet.actualPayoutGhs = cashoutAmountGhs;
      bet.profitGhs = profitGhs;
      bet.isPartialCashout = isPartialCashout;
      bet.settledAt = settledAt;
      bet.winCelebratedAt = null;

      const historyEntry = recordBetHistory(store, bet, cashoutAmountGhs);

      const record: CashoutRequestRecord = {
        id: generateId('co'),
        betId: bet.id,
        userId: user.id,
        idempotencyKey,
        requestedAmountGhs: cashoutAmountGhs,
        providerQuoteGhs: effectiveMaxQuoteGhs,
        status: 'COMPLETED',
        providerNote: isPartialCashout
          ? `Partial Cash Out settled for GHS ${cashoutAmountGhs.toFixed(2)} (max offer GHS ${effectiveMaxQuoteGhs.toFixed(2)}).`
          : `Full Cash Out settled for GHS ${cashoutAmountGhs.toFixed(2)}.`,
        createdAt: settledAt,
      };

      // Single atomic PostgreSQL FOR UPDATE cashout settlement + wallet credit + immutable ledger row
      const atomicCashout = await cashoutBetAtomicallyToSql({
        bet,
        userEmail: user.email,
        cashoutTx: coTxRecord,
        cashoutRequest: record,
        historyEntry,
        description: `${isPartialCashout ? 'Partial Cash Out' : 'Cash Out'} · ${bet.reference}`,
        metadata: {
          betId: bet.id,
          offerId: verifiedOffer?.id ?? null,
          reference: bet.reference,
          isPartialCashout,
          maxQuotePesewas: effectiveMaxQuotePesewas,
          cashoutPesewas,
          cashoutAmountGhs,
        },
      });

      if (atomicCashout.alreadySettled) {
        void raiseFinancialSecurityAlert(store, {
          alertType: 'DUPLICATE_PAYOUT_ATTEMPT',
          severity: 'HIGH',
          userId: user.id,
          userEmail: user.email,
          actorUserId: user.id,
          actorEmail: user.email,
          relatedEntityId: bet.id,
          title: 'Duplicate Cash Out Attempt Blocked',
          details: `${user.email} attempted a duplicate cash out on ticket ${bet.reference}.`,
          metadata: { betId: bet.id, reference: bet.reference },
        });
        return res.status(409).json({
          code: 'DUPLICATE_CASHOUT',
          error: 'This ticket has already been cashed out or settled.',
        });
      }

      if (verifiedOffer) {
        verifiedOffer.status = 'ACCEPTED';
        await markSqlCashoutOfferStatus(verifiedOffer.id, 'ACCEPTED');
      }

      store.cashoutRequests.unshift(record);
      const updatedWallet = atomicCashout.wallet ?? getOrCreateWallet(store, user.id);

      pushNotification(store, {
        userId: user.id,
        category: 'BET',
        title: isPartialCashout ? 'Partial Cash Out Credited' : 'Bet Cashed Out',
        message: `${bet.reference} settled as Cashed Out. GHS ${cashoutAmountGhs.toFixed(2)} has been added immediately to your wallet${atomicCashout.tx ? ` · Ref ${atomicCashout.tx.reference}` : ''}.`,
      });

      pushAuditLog(
        store,
        user,
        isPartialCashout ? 'BET_PARTIAL_CASHOUT' : 'BET_FULL_CASHOUT',
        'BET',
        bet.id,
        `${bet.reference} · Stake GHS ${bet.stakeGhs.toFixed(2)} · Cashed out GHS ${cashoutAmountGhs.toFixed(2)} (Offer GHS ${effectiveMaxQuoteGhs.toFixed(2)})`
      );

      persistStore();
      await recordBetStatusAndAudit({
        bet,
        previousStatus,
        newStatus: 'CASHED_OUT',
        actor: user,
        action: isPartialCashout ? 'BET_PARTIAL_CASHOUT' : 'BET_FULL_CASHOUT',
        reason: record.providerNote,
        beforeState: { status: previousStatus, stakeGhs: bet.stakeGhs },
        afterState: {
          status: 'CASHED_OUT',
          cashoutAmountGhs,
          profitGhs,
          isPartialCashout,
          offerId: verifiedOffer?.id ?? null,
        },
      });

      return res.status(200).json({
        ok: true,
        cashoutSupported: true,
        bet: enrichBetWithLiveFixtures(store, bet),
        wallet: updatedWallet,
        cashoutAmountGhs,
        maxQuoteGhs: effectiveMaxQuoteGhs,
        isPartialCashout,
        historyEntry,
        request: record,
        payoutTransaction: atomicCashout.tx,
      });
    } finally {
      releaseBetLock(bet.id);
    }
  } catch (err) {
    next(err);
  }
});

app.post('/api/bets/:id/cancel', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const bet = store.bets.find((b) => b.id === req.params.id && b.userId === req.authUser!.id);
    if (!bet) return res.status(404).json({ error: 'Bet not found.' });
    if (bet.status !== 'PENDING') {
      return res.status(400).json({ error: 'Only pending bets can be cancelled.' });
    }
    const hasLiveLeg = bet.selections.some((s) => {
      const f = store.fixtures.find((x) => x.id === s.fixtureId);
      return f && (f.status === 'LIVE' || f.status === 'HT' || f.status === 'FT');
    });
    if (hasLiveLeg) {
      return res.status(400).json({ error: 'Bets containing live or completed matches cannot be cancelled.' });
    }

    const settled = await settleBetOutcome(
      store,
      bet,
      'CANCELLED',
      req.authUser!,
      'Ticket cancelled by user before kickoff'
    );
    res.json({
      bet: enrichBetWithLiveFixtures(store, settled.bet),
      wallet: settled.wallet,
      refundedGhs: settled.creditedGhs,
      refundTransaction: settled.payoutTransaction ?? null,
    });
  } catch (err) {
    next(err);
  }
});

// ---------- WALLET & GHANA PAYMENTS ----------
app.get('/api/wallet', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const [overview, effectiveRestriction] = await Promise.all([
      refreshWalletOverviewFromSql(user.id),
      getEffectiveWithdrawalRestrictionForUser(user),
    ]);
    const enrichedTransactions = overview.transactions.slice(0, 100).map((t) => ({
      ...t,
      userEmail: t.userEmail ?? user.email,
      status: t.status ?? 'COMPLETED',
      direction:
        t.direction ??
        (t.type === 'BET_STAKE' || t.type === 'WITHDRAWAL_HOLD' || t.type === 'WITHDRAWAL_PAID'
          ? 'DEBIT'
          : 'CREDIT'),
    }));
    const withdrawalRestriction =
      effectiveRestriction && effectiveRestriction.status === 'RESTRICTED'
        ? {
            status: effectiveRestriction.status,
            restrictionType: effectiveRestriction.restrictionType,
            reason: effectiveRestriction.reason,
            disclaimerMessage: effectiveRestriction.disclaimerMessage,
            restrictedAt: effectiveRestriction.restrictedAt,
            updatedAt: effectiveRestriction.updatedAt,
            source: effectiveRestriction.source,
          }
        : null;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.json({
      wallet: overview.wallet,
      transactions: enrichedTransactions,
      deposits: overview.deposits.slice(0, 40),
      withdrawals: overview.withdrawals.slice(0, 40),
      withdrawalRestriction,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/payments/withdrawal-restriction', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.authUser!;
    const effectiveRestriction = await getEffectiveWithdrawalRestrictionForUser(user);
    if (!effectiveRestriction || effectiveRestriction.status !== 'RESTRICTED') {
      return res.json({ restricted: false, restriction: null });
    }
    return res.json({
      restricted: true,
      restriction: {
        status: effectiveRestriction.status,
        restrictionType: effectiveRestriction.restrictionType,
        reason: effectiveRestriction.reason,
        disclaimerMessage: effectiveRestriction.disclaimerMessage,
        restrictedAt: effectiveRestriction.restrictedAt,
        updatedAt: effectiveRestriction.updatedAt,
        source: effectiveRestriction.source,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/payments/providers', async (_req, res, next) => {
  try {
    await refreshPlatformSettingsFromSql();
    const store = getStore();
    const inProd = isProductionRuntime();
    const approval = getPaymentApprovalStatus(store);
    const providers = store.paymentProviders.map((p) => {
      const configured = isProviderConfigured(p);
      return {
        ...p,
        configured,
        active: p.enabled && configured,
        enabled: inProd ? p.enabled && configured : p.enabled,
      };
    });
    res.json({
      providers,
      depositOnlyProviders: ['MARKUP_PAY'],
      markupPay: getMarkupPayConfigStatus(),
      paymentApproval: {
        ...approval,
        missingRequirementsCount: approval.missingRequirements.length,
      },
      maintenance: getMaintenanceStatus(store),
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/payments/markup-pay/test', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const result = await probeMarkupPayAuth();
    await persistAuditLogToSql(
      store,
      req.authUser!,
      'MARKUP_PAY_AUTH_PROBE',
      'PAYMENT_PROVIDER',
      'MARKUP_PAY',
      `HTTP ${result.httpStatus ?? 'ERR'} · authAccepted=${result.authAccepted} · code=${result.errorCode ?? 'NONE'}`
    );
    persistStore();
    res.json({ result });
  } catch (err) {
    next(err);
  }
});

app.post('/api/payments/deposits/init', requireAuth, paymentLimiter, async (req: AuthedRequest, res) => {
  try {
    assertProductionDatabaseConfigured();
    await refreshPlatformSettingsFromSql(true);
    const store = getStore();
    const user = req.authUser!;
    const providerCode = String(req.body?.providerCode ?? '').toUpperCase() as PaymentProviderCode;
    const amountGhs = Number(req.body?.amountGhs);
    const phone = String(req.body?.phone ?? user.phone ?? '').trim();
    const idempotencyKey = String(req.body?.idempotencyKey ?? '').trim();

    if (!idempotencyKey || idempotencyKey.length < 8) {
      return res.status(400).json({ error: 'Missing idempotency key.' });
    }

    const existing = await resolveDepositByIdempotencyKey(idempotencyKey);
    if (existing) {
      return res.json({
        duplicate: true,
        message:
          existing.status === 'VERIFIED'
            ? `Deposit ${existing.reference} was already confirmed by verified webhook and credited.`
            : existing.status === 'FAILED'
              ? `Deposit ${existing.reference} previously failed: ${existing.statusMessage}`
              : `Deposit ${existing.reference} is already pending confirmation.`,
        deposit: existing,
      });
    }

    const maintenance = getMaintenanceStatus(store);
    if (maintenance.depositsLocked) {
      const lockMsg = maintenance.depositsMaintenanceMessage || DEFAULT_DEPOSIT_MAINTENANCE_MSG;
      await persistAuditLogToSql(
        store,
        user,
        'DEPOSIT_BLOCKED_MAINTENANCE',
        'DEPOSIT',
        null,
        `Blocked deposit of GHS ${Number.isFinite(amountGhs) ? amountGhs.toFixed(2) : '0.00'} while deposits are locked for maintenance.`
      );
      return res.status(503).json({
        code: 'DEPOSITS_MAINTENANCE_LOCKED',
        error: lockMsg,
        maintenance,
      });
    }

    const provider = store.paymentProviders.find((p) => p.code === providerCode);
    if (providerCode !== 'MARKUP_PAY') {
      return res.status(400).json({
        error: 'Deposits on STRIKEBET are accepted exclusively via Markup Pay (MTN Mobile Money).',
      });
    }
    if (!provider || !provider.enabled) {
      return res.status(400).json({ error: 'Markup Pay is currently unavailable.' });
    }
    if (!phone || phone.replace(/\D/g, '').length < 9) {
      return res.status(400).json({
        error: 'Enter a valid Ghana MTN Mobile Money phone number (e.g. 024xxxxxxx or +23324xxxxxxx).',
      });
    }

    const approval = getPaymentApprovalStatus(store);
    const requestedSandbox = req.body?.mode === 'SANDBOX';
    if (requestedSandbox && approval.sandboxTestingDisabled) {
      return res.status(403).json({
        code: 'SANDBOX_DISABLED',
        error:
          'Sandbox testing mode has been disabled by the website owner. All deposits run in live real-money mode.',
      });
    }
    const isSandboxDeposit = approval.sandboxTestingDisabled
      ? false
      : requestedSandbox ||
        provider.mode === 'SANDBOX' ||
        approval.markupPayKeyType === 'TEST';

    if (isProductionRuntime() && !isProviderConfigured(provider)) {
      return res.status(503).json({
        code: 'INTEGRATION_INACTIVE',
        error: `${provider.name} deposits are inactive until server payment credentials (MARKUP_PAY_API_KEY, MARKUP_PAY_API_SECRET, MARKUP_PAY_WEBHOOK_SECRET) are configured.`,
      });
    }

    if (!isSandboxDeposit && !approval.liveMtnMomoDepositsAllowed) {
      await persistAuditLogToSql(
        store,
        user,
        'LIVE_DEPOSIT_BLOCKED_UNAPPROVED',
        'DEPOSIT',
        null,
        `Blocked live ${providerCode} deposit of GHS ${Number.isFinite(amountGhs) ? amountGhs.toFixed(2) : '0.00'}. Missing: ${approval.missingRequirements.join('; ')}`
      );
      return res.status(403).json({
        code: 'REGULATORY_LOCK',
        error:
          'Live MTN Mobile Money deposits are disabled until Ghana Gaming Commission licensing and Markup Pay / MTN Mobile Money approvals are verified.',
        missingRequirements: approval.missingRequirements,
      });
    }

    const effectiveMinDeposit = Math.max(200, provider.minDepositGhs);
    if (
      !Number.isFinite(amountGhs) ||
      amountGhs < effectiveMinDeposit ||
      amountGhs > provider.maxDepositGhs
    ) {
      return res.status(400).json({
        error: `Deposit must be between GHS ${effectiveMinDeposit.toFixed(2)} and GHS ${provider.maxDepositGhs.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} for ${provider.name}.`,
      });
    }

    const todayTotal = todayDepositsForUser(user.id);
    if (todayTotal + amountGhs > user.dailyDepositLimitGhs) {
      return res.status(403).json({
        error: `This deposit exceeds your daily limit of GHS ${user.dailyDepositLimitGhs.toFixed(2)}.`,
      });
    }

    const rawNetwork = String(req.body?.network ?? 'MTN').toUpperCase();
    const network: 'MTN' | 'TELECEL' | 'ATL' =
      rawNetwork === 'TELECEL' || rawNetwork === 'VODAFONE'
        ? 'TELECEL'
        : rawNetwork === 'ATL' || rawNetwork === 'AIRTELTIGO' || rawNetwork === 'AT'
          ? 'ATL'
          : 'MTN';

    const reference = generateReference('DEP');
    const requestHost = String(req.get('host') ?? '')
      .toLowerCase()
      .split(':')[0];
    const candidateBase = (
      requestHost === PRIMARY_DOMAIN || requestHost === `www.${PRIMARY_DOMAIN}`
        ? PUBLIC_SITE_URL
        : process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || `${req.protocol}://${req.get('host')}`
    ).replace(/\/+$/, '');
    const callbackBase =
      candidateBase.startsWith('https://') && !candidateBase.includes('localhost') && !candidateBase.includes('127.0.0.1')
        ? candidateBase
        : PUBLIC_SITE_URL;
    const webhookPathSegment = providerCode === 'MARKUP_PAY' ? 'markuppay' : providerCode;

    let init;
    try {
      init = await initializeProviderDeposit({
        provider: isSandboxDeposit ? { ...provider, mode: 'SANDBOX' } : provider,
        reference,
        amountGhs,
        email: user.email,
        phone,
        customerName: user.fullName,
        network,
        method: 'mobilemoney',
        callbackUrl: `${callbackBase}/?paymentRef=${reference}`,
        webhookUrl: `${callbackBase}/api/webhooks/${webhookPathSegment}`,
      });
    } catch (gatewayErr) {
      if (gatewayErr instanceof PaymentIntegrationInactiveError) {
        throw gatewayErr;
      }
      const isGatewayUnavailable = gatewayErr instanceof MarkupPayGatewayUnavailableError;
      const errMessage =
        gatewayErr instanceof Error ? gatewayErr.message : 'Unable to initialize Markup Pay payment.';
      const failedDeposit: DepositRecord = {
        id: generateId('dep'),
        reference,
        idempotencyKey,
        userId: user.id,
        providerCode,
        mode: isSandboxDeposit ? 'SANDBOX' : 'LIVE',
        amountGhs: Math.round(amountGhs * 100) / 100,
        phone,
        status: 'FAILED',
        providerReference: null,
        checkoutUrl: null,
        statusMessage: `Payment failed to initialize: ${errMessage}`,
        verifiedAt: null,
        createdAt: new Date().toISOString(),
      };
      await persistDepositToSql(failedDeposit);
      await persistAuditLogToSql(
        store,
        user,
        'DEPOSIT_INIT_FAILED',
        'DEPOSIT',
        failedDeposit.id,
        `${failedDeposit.reference} (${failedDeposit.mode}, ${network}) · GHS ${failedDeposit.amountGhs.toFixed(2)} · ${errMessage}`
      );
      return res.status(isGatewayUnavailable ? 502 : 502).json({
        code: isGatewayUnavailable ? gatewayErr.code : 'DEPOSIT_INIT_FAILED',
        retryable: isGatewayUnavailable,
        providerHttpStatus: isGatewayUnavailable ? gatewayErr.providerHttpStatus : undefined,
        providerEndpoint: isGatewayUnavailable ? gatewayErr.providerEndpoint : undefined,
        error: `Deposit failed (${reference}): ${errMessage}`,
        deposit: failedDeposit,
      });
    }

    const effectiveMode: 'SANDBOX' | 'LIVE' =
      !isSandboxDeposit && provider.mode === 'LIVE' && approval.liveMtnMomoDepositsAllowed
        ? 'LIVE'
        : 'SANDBOX';
    const pendingMessage =
      effectiveMode === 'SANDBOX'
        ? `Sandbox ${network} Mobile Money request created (${reference}). Pending verified Markup Pay webhook confirmation — wallet will credit only after a verified webhook arrives.`
        : `${network} Mobile Money prompt initiated (${reference}). Approve on your phone — your wallet will be credited automatically once Markup Pay confirms via verified webhook.`;

    const deposit: DepositRecord = {
      id: generateId('dep'),
      reference,
      idempotencyKey,
      userId: user.id,
      providerCode,
      mode: effectiveMode,
      amountGhs: Math.round(amountGhs * 100) / 100,
      phone,
      status: init.status,
      providerReference: init.providerReference,
      checkoutUrl: init.checkoutUrl,
      statusMessage: init.checkoutUrl ? init.message : pendingMessage,
      verifiedAt: null,
      createdAt: new Date().toISOString(),
    };

    await persistDepositToSql(deposit);
    await persistAuditLogToSql(
      store,
      user,
      'DEPOSIT_INITIATED',
      'DEPOSIT',
      deposit.id,
      `${deposit.reference} (${deposit.mode}, ${network}) · GHS ${deposit.amountGhs.toFixed(2)} · providerRef=${deposit.providerReference ?? 'none'}`
    );
    pushNotification(store, {
      userId: user.id,
      category: 'DEPOSIT',
      title: `Deposit Pending (${deposit.mode}) · ${provider.name}`,
      message: `${deposit.reference} for GHS ${deposit.amountGhs.toFixed(2)} is pending. Your wallet updates only after verified Markup Pay webhook confirmation.`,
    });
    persistStore();

    res.status(201).json({ deposit, message: deposit.statusMessage });
  } catch (err) {
    if (err instanceof DatabaseNotConfiguredError) {
      return res.status(err.status).json({ code: err.code, error: err.message });
    }
    if (err instanceof PaymentIntegrationInactiveError) {
      return res.status(err.status).json({
        code: err.code,
        error: err.message,
      });
    }
    console.error('Deposit init failed:', err instanceof Error ? err.message : 'unknown');
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to initialize payment provider.',
    });
  }
});

// Read-only gateway status check. Never marks deposits VERIFIED or credits wallets without a verified webhook.
app.post('/api/payments/deposits/:idOrRef/verify', requireAuth, paymentLimiter, async (req: AuthedRequest, res) => {
  try {
    assertProductionDatabaseConfigured();
    const store = getStore();
    const actor = req.authUser!;
    const key = String(req.params.idOrRef ?? '').trim();
    const deposit = await resolveDepositByRefOrId(key);
    if (!deposit) {
      return res.status(404).json({ error: 'Deposit record not found.' });
    }

    const isDepositOwner = deposit.userId === actor.id;
    const isOperator = hasAdminPermission(store, actor, 'MANAGE_DEPOSITS');
    const allowedIds = getAllowedUserIdsForOperator(store, actor);
    const inOperatorScope = isOperator && (allowedIds === null || allowedIds.has(deposit.userId));
    if (!isDepositOwner && !inOperatorScope) {
      return res.status(403).json({ error: 'You are not authorized to check this deposit.' });
    }

    const fresh = await refreshWalletOverviewFromSql(deposit.userId);
    if (deposit.status === 'VERIFIED') {
      return res.json({
        verified: true,
        duplicate: true,
        status: 'VERIFIED',
        message: `Deposit ${deposit.reference} was confirmed by verified Markup Pay webhook and GHS ${deposit.amountGhs.toFixed(2)} has been credited to your wallet.`,
        deposit,
        wallet: fresh.wallet,
      });
    }

    const provider = store.paymentProviders.find((p) => p.code === deposit.providerCode);
    if (!provider) {
      return res.status(400).json({ error: 'Payment provider not found.' });
    }

    const result = await verifyProviderDeposit({
      provider: deposit.mode === 'SANDBOX' ? { ...provider, mode: 'SANDBOX' } : provider,
      reference: deposit.providerReference || deposit.reference,
    });

    let statusMessage = result.message;
    if (result.verified) {
      // Strictly enforce webhook-only confirmation: never mark VERIFIED or credit wallet on polling alone.
      statusMessage = `Payment received by ${provider.name} (${deposit.reference}). Waiting for verified Markup Pay webhook callback to confirm and credit your wallet.`;
      deposit.statusMessage = statusMessage;
      await persistDepositToSql(deposit);
    } else if (result.status === 'FAILED') {
      statusMessage = `Payment failed or was declined by ${provider.name} (${deposit.reference}): ${result.message}. No funds were credited.`;
      deposit.status = 'FAILED';
      deposit.statusMessage = statusMessage;
      await persistDepositToSql(deposit);
    } else {
      statusMessage = `Payment is still pending confirmation (${deposit.reference}). Approve the mobile money prompt on your phone — your wallet credits automatically once the verified webhook arrives.`;
      deposit.statusMessage = statusMessage;
      await persistDepositToSql(deposit);
    }

    await persistAuditLogToSql(
      store,
      actor,
      'DEPOSIT_STATUS_CHECKED',
      'DEPOSIT',
      deposit.id,
      `${deposit.reference} · gatewayStatus=${result.status} · dbStatus=${deposit.status}`
    );

    res.json({
      verified: false,
      awaitingWebhook: result.verified || result.status === 'PENDING',
      status: deposit.status,
      gatewayStatus: result.status,
      message: statusMessage,
      deposit,
      wallet: fresh.wallet,
    });
  } catch (err) {
    if (err instanceof DatabaseNotConfiguredError) {
      return res.status(err.status).json({ code: err.code, error: err.message });
    }
    if (err instanceof PaymentIntegrationInactiveError) {
      return res.status(err.status).json({ code: err.code, error: err.message });
    }
    console.error('Deposit status check failed:', err instanceof Error ? err.message : 'unknown');
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to check payment status with provider.',
    });
  }
});

app.post('/api/payments/withdrawals', requireAuth, paymentLimiter, async (req: AuthedRequest, res, next) => {
  try {
  assertProductionDatabaseConfigured();
  await refreshPlatformSettingsFromSql(true);
  const store = getStore();
  const user = req.authUser!;
  const providerCode = String(req.body?.providerCode ?? '').toUpperCase() as PaymentProviderCode;
  const amountGhs = Number(req.body?.amountGhs);
  const accountDetails = String(req.body?.accountDetails ?? '').trim();

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  const isMainAdmin = user.role === 'ADMIN';
  const isAdminInstantWithdrawal = user.role === 'ADMIN' || user.role === 'SUB_ADMIN';

  const maintenance = getMaintenanceStatus(store);
  if (!isAdminInstantWithdrawal && maintenance.withdrawalsLocked) {
    const lockMsg = maintenance.withdrawalsMaintenanceMessage || DEFAULT_WITHDRAWAL_MAINTENANCE_MSG;
    await persistAuditLogToSql(
      store,
      user,
      'WITHDRAWAL_BLOCKED_MAINTENANCE',
      'WITHDRAWAL',
      null,
      `Blocked withdrawal of GHS ${Number.isFinite(amountGhs) ? amountGhs.toFixed(2) : '0.00'} while withdrawals are locked for maintenance.`
    );
    return res.status(503).json({
      code: 'WITHDRAWALS_MAINTENANCE_LOCKED',
      error: lockMsg,
      maintenance,
    });
  }

  // Regular customers and individually-restricted sub-admins are subject to active withdrawal restrictions
  if (!isMainAdmin) {
    const activeRestriction = await getEffectiveWithdrawalRestrictionForUser(user);
    if (activeRestriction && activeRestriction.status === 'RESTRICTED') {
      await persistAuditLogToSql(
        store,
        user,
        'WITHDRAWAL_BLOCKED_RESTRICTED',
        'WITHDRAWAL_RESTRICTION',
        user.id,
        `Blocked withdrawal attempt of GHS ${Number.isFinite(amountGhs) ? amountGhs.toFixed(2) : '0.00'} for restricted account ${user.email} (Source: ${activeRestriction.source} · Reason: ${activeRestriction.reason}).`
      );
      return res.status(403).json({
        code: 'WITHDRAWAL_RESTRICTED',
        error:
          'Your withdrawal functionality is currently restricted. Please review the notice on your withdrawal page or contact customer support.',
        restriction: {
          status: activeRestriction.status,
          restrictionType: activeRestriction.restrictionType,
          reason: activeRestriction.reason,
          disclaimerMessage: activeRestriction.disclaimerMessage,
          restrictedAt: activeRestriction.restrictedAt,
          updatedAt: activeRestriction.updatedAt,
          source: activeRestriction.source,
        },
      });
    }
  }

  const provider = store.paymentProviders.find((p) => p.code === providerCode);
  if (!provider || !provider.enabled) {
    return res.status(400).json({ error: 'Selected payout method is unavailable.' });
  }
  const realMoneyAllowed =
    store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled);
  if (!isAdminInstantWithdrawal && !realMoneyAllowed) {
    return res.status(403).json({
      code: 'REGULATORY_LOCK',
      error:
        'Real-money withdrawals remain disabled until Ghanaian regulatory licensing and payment approvals are verified.',
    });
  }
  if (!accountDetails || accountDetails.length < 6) {
    return res.status(400).json({ error: 'Enter valid mobile money number or bank account details.' });
  }
  const effectiveMinWithdraw = Math.min(1, provider.minWithdrawGhs || 1);
  const effectiveMaxWithdraw = Math.max(100000, provider.maxWithdrawGhs || 100000);
  if (
    !Number.isFinite(amountGhs) ||
    amountGhs < effectiveMinWithdraw ||
    amountGhs > effectiveMaxWithdraw
  ) {
    return res.status(400).json({
      error: `Withdrawal must be between GHS ${effectiveMinWithdraw.toFixed(2)} and GHS ${effectiveMaxWithdraw.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`,
    });
  }
  if (
    !isAdminInstantWithdrawal &&
    store.settings.requireKycForWithdrawals &&
    user.kycStatus !== 'VERIFIED' &&
    store.settings.realMoneyBettingEnabled
  ) {
    return res.status(403).json({ error: 'Identity verification (KYC) is required before live withdrawals.' });
  }

  const idempotencyKeyRaw = String(req.body?.idempotencyKey ?? '').trim();

  // ADMIN & SUB-ADMIN Instant Withdrawal Flow: permanently deduct from available balance in atomic SQL and mark PAID
  if (isAdminInstantWithdrawal) {
    const nowIso = new Date().toISOString();
    const adminWithdrawal: WithdrawalRecord = {
      id: generateId('wd'),
      reference: generateReference('WD'),
      userId: user.id,
      providerCode,
      amountGhs: Math.round(amountGhs * 100) / 100,
      accountDetails: maskIdentifier(accountDetails),
      status: 'PAID',
      reviewedBy: user.email,
      reviewNote: isMainAdmin ? 'Instant Admin Withdrawal' : 'Instant Sub-Admin Withdrawal',
      reviewedAt: nowIso,
      createdAt: nowIso,
    };

    const adminWithdrawKey =
      idempotencyKeyRaw.length >= 8 ? `wd-admin:${idempotencyKeyRaw}` : `wd-admin:${adminWithdrawal.id}`;
    const atomicInstant = await createAdminInstantWithdrawalAtomicallyToSql({
      withdrawal: adminWithdrawal,
      userEmail: user.email,
      idempotencyKey: adminWithdrawKey,
    });

    if (!atomicInstant.ok) {
      return res.status(400).json({
        error: atomicInstant.error || 'Insufficient available balance for withdrawal.',
        wallet: atomicInstant.wallet ?? getOrCreateWallet(store, user.id),
      });
    }

    if (!atomicInstant.duplicate) {
      store.withdrawals.unshift(adminWithdrawal);
      await persistAuditLogToSql(
        store,
        user,
        'ADMIN_INSTANT_WITHDRAWAL',
        'WITHDRAWAL',
        adminWithdrawal.id,
        `${isMainAdmin ? 'Admin' : 'Sub-Admin'} ${user.email} completed instant withdrawal ${adminWithdrawal.reference} for GHS ${adminWithdrawal.amountGhs.toFixed(2)} (${adminWithdrawal.providerCode}). Balance permanently deducted.`
      );
      pushNotification(store, {
        userId: user.id,
        category: 'WITHDRAWAL',
        title: 'Withdrawal Successful',
        message: `${adminWithdrawal.reference} for GHS ${adminWithdrawal.amountGhs.toFixed(2)} completed and permanently deducted from your balance.`,
      });
      persistStore();
    }

    const persistedWallet = atomicInstant.wallet ?? getOrCreateWallet(store, user.id);

    return res.status(atomicInstant.duplicate ? 200 : 201).json({
      duplicate: atomicInstant.duplicate,
      instantCompleted: true,
      withdrawal: adminWithdrawal,
      wallet: persistedWallet,
      transaction: atomicInstant.tx,
    });
  }

  const withdrawal: WithdrawalRecord = {
    id: generateId('wd'),
    reference: generateReference('WD'),
    userId: user.id,
    providerCode,
    amountGhs: Math.round(amountGhs * 100) / 100,
    accountDetails: maskIdentifier(accountDetails),
    status: 'PENDING_REVIEW',
    reviewedBy: null,
    reviewNote: null,
    reviewedAt: null,
    createdAt: new Date().toISOString(),
  };

  const holdKey = idempotencyKeyRaw.length >= 8 ? `wd-hold:${idempotencyKeyRaw}` : `wd-hold:${withdrawal.id}`;
  const atomicHold = await createWithdrawalHoldAtomicallyToSql({
    withdrawal,
    userEmail: user.email,
    idempotencyKey: holdKey,
  });

  if (!atomicHold.ok) {
    if (atomicHold.code === 'INSUFFICIENT_BALANCE') {
      void raiseFinancialSecurityAlert(store, {
        alertType: 'NEGATIVE_BALANCE_ATTEMPT',
        severity: 'MEDIUM',
        userId: user.id,
        userEmail: user.email,
        actorUserId: user.id,
        actorEmail: user.email,
        title: 'Insufficient Balance Withdrawal Blocked',
        details: `${user.email} requested a GHS ${withdrawal.amountGhs.toFixed(2)} withdrawal exceeding available balance.`,
        metadata: { requestedAmountGhs: withdrawal.amountGhs },
      });
    }
    return res.status(400).json({
      error: atomicHold.error || 'Insufficient available balance for withdrawal.',
      wallet: atomicHold.wallet ?? getOrCreateWallet(store, user.id),
    });
  }

  if (!atomicHold.duplicate) {
    store.withdrawals.unshift(withdrawal);
    trackFinancialVelocity(store, user, `WITHDRAWAL_HOLD:${withdrawal.reference}`);
    pushNotification(store, {
      userId: user.id,
      category: 'WITHDRAWAL',
      title: 'Withdrawal Submitted',
      message: `${withdrawal.reference} for GHS ${withdrawal.amountGhs.toFixed(2)} is pending admin approval.`,
    });
    persistStore();
  }

  res.status(atomicHold.duplicate ? 200 : 201).json({
    duplicate: atomicHold.duplicate,
    instantCompleted: false,
    withdrawal,
    wallet: atomicHold.wallet ?? getOrCreateWallet(store, user.id),
    transaction: atomicHold.tx,
  });
  } catch (err) {
    next(err);
  }
});

// ---------- SECURE SIGNED PAYMENT WEBHOOKS ----------
function normalizeWebhookProviderCode(raw: string): PaymentProviderCode {
  const cleaned = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (cleaned === 'markuppay' || cleaned === 'markup_pay') return 'MARKUP_PAY';
  if (cleaned === 'mtnmomo' || cleaned === 'mtn_momo') return 'MTN_MOMO';
  if (cleaned === 'telecelcash' || cleaned === 'telecel_cash') return 'TELECEL_CASH';
  if (cleaned === 'airteltigo' || cleaned === 'airteltigomoney' || cleaned === 'airteltigo_money') {
    return 'AIRTELTIGO_MONEY';
  }
  return cleaned.toUpperCase() as PaymentProviderCode;
}

app.post('/api/webhooks/:provider', async (req: AuthedRequest, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    const store = getStore();
    const providerCode = normalizeWebhookProviderCode(req.params.provider);
    const provider = store.paymentProviders.find((p) => p.code === providerCode);
    if (!provider) {
      return res.status(404).json({ error: 'Unknown payment provider.' });
    }

    const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
    const signatureValid = verifyWebhookSignature(providerCode, rawBody, req.headers);
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const dataObj = (payload.data ?? {}) as Record<string, unknown>;
    const reference =
      String(
        dataObj.reference ??
          dataObj.order_id ??
          dataObj.tx_ref ??
          payload.reference ??
          payload.order_id ??
          ''
      ).trim() || null;
    const eventType = String(
      req.headers['x-markuppay-event'] ?? payload.event ?? payload.eventType ?? 'payment.update'
    );

    if (!signatureValid) {
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode,
        eventType,
        reference,
        signatureValid: false,
        payload,
        processingStatus: 'REJECTED',
        note: 'Invalid or missing provider HMAC signature.',
        createdAt: new Date().toISOString(),
      });
      await persistAuditLogToSql(
        store,
        null,
        'WEBHOOK_SIGNATURE_REJECTED',
        'WEBHOOK',
        reference,
        `Rejected ${providerCode} webhook (${eventType}) due to invalid or missing HMAC signature.`
      );
      return res.status(401).json({ error: 'Invalid webhook signature.' });
    }

    if (!reference) {
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode,
        eventType,
        reference: null,
        signatureValid: true,
        payload,
        processingStatus: 'ERROR',
        note: 'Missing transaction reference in webhook payload.',
        createdAt: new Date().toISOString(),
      });
      return res.status(400).json({ error: 'Missing reference.' });
    }

    const deposit = await resolveDepositByRefOrId(reference);
    if (!deposit) {
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: 'ERROR',
        note: 'Deposit reference not found in database.',
        createdAt: new Date().toISOString(),
      });
      return res.status(404).json({ error: 'Deposit not found.' });
    }

    if (deposit.providerCode !== providerCode) {
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: 'REJECTED',
        note: `Provider mismatch: expected ${deposit.providerCode}, got ${providerCode}.`,
        createdAt: new Date().toISOString(),
      });
      return res.status(403).json({ error: 'Provider mismatch for deposit.' });
    }

    if (deposit.status === 'VERIFIED') {
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: 'DUPLICATE',
        note: 'Deposit already verified; duplicate webhook ignored.',
        createdAt: new Date().toISOString(),
      });
      return res.json({ ok: true, duplicate: true });
    }

    const normalizedEvent = eventType.trim().toLowerCase();
    const normalizedStatus = String(dataObj.status ?? payload.status ?? '')
      .trim()
      .toLowerCase();
    const isFailure =
      ['failed', 'declined', 'cancelled', 'canceled', 'abandoned', 'expired'].includes(
        normalizedStatus
      ) ||
      normalizedEvent.includes('fail') ||
      normalizedEvent.includes('cancel') ||
      normalizedEvent.includes('decline');
    const isSuccess =
      ['success', 'successful', 'completed', 'paid', 'approved'].includes(normalizedStatus) ||
      [
        'payment.completed',
        'charge.success',
        'payment.success',
        'transaction.success',
        'deposit.success',
      ].includes(normalizedEvent);

    if (isFailure && !isSuccess) {
      deposit.status = 'FAILED';
      deposit.statusMessage = `Payment failed or was cancelled (${deposit.reference}): ${provider.name} reported ${normalizedStatus || 'failed'}. No funds were credited.`;
      await persistDepositToSql(deposit);
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: 'PROCESSED',
        note: `Marked deposit FAILED based on verified webhook (${normalizedStatus || eventType}).`,
        createdAt: new Date().toISOString(),
      });
      await persistAuditLogToSql(
        store,
        null,
        'DEPOSIT_WEBHOOK_FAILED',
        'DEPOSIT',
        deposit.id,
        `${deposit.reference} (${deposit.mode}) · GHS ${deposit.amountGhs.toFixed(2)} · providerStatus=${normalizedStatus || eventType}`
      );
      pushNotification(store, {
        userId: deposit.userId,
        category: 'DEPOSIT',
        title: 'Deposit Failed',
        message: deposit.statusMessage,
      });
      return res.json({ ok: true, status: 'FAILED', message: deposit.statusMessage });
    }

    if (!isSuccess) {
      deposit.statusMessage = `Payment is still pending confirmation (${deposit.reference}). Waiting for final ${provider.name} webhook confirmation.`;
      await persistDepositToSql(deposit);
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: 'PROCESSED',
        note: `Acknowledged non-final webhook event (${eventType} / ${normalizedStatus || 'pending'}).`,
        createdAt: new Date().toISOString(),
      });
      return res.json({ ok: true, status: 'PENDING', message: deposit.statusMessage });
    }

    const rawAmount = dataObj.amount ?? payload.amount;
    if (rawAmount !== undefined && rawAmount !== null && String(rawAmount).trim() !== '') {
      const parsedAmount = Number(rawAmount);
      const normalizedAmount =
        providerCode === 'PAYSTACK' && Number.isFinite(parsedAmount)
          ? parsedAmount / 100
          : parsedAmount;
      if (!Number.isFinite(normalizedAmount) || Math.abs(normalizedAmount - deposit.amountGhs) > 0.01) {
        await persistWebhookEventToSql({
          id: generateId('whk'),
          providerCode,
          eventType,
          reference,
          signatureValid: true,
          payload,
          processingStatus: 'REJECTED',
          note: `Amount mismatch: webhook reported ${String(rawAmount)}, expected ${deposit.amountGhs.toFixed(2)} GHS.`,
          createdAt: new Date().toISOString(),
        });
        return res.status(409).json({ error: 'Deposit amount mismatch.' });
      }
    }

    const creditRes = await creditDepositAtomicallyToSql({
      deposit,
      idempotencyKey: `deposit-verified:${deposit.id}`,
      debitAccount: `${deposit.mode === 'SANDBOX' ? 'SANDBOX_CLEARING' : 'PAYMENT_CLEARING'}:${providerCode}`,
      description: `Verified ${deposit.mode.toLowerCase()} deposit via ${provider.name} webhook · ${deposit.reference}`,
      statusMessage: `Payment confirmed by verified ${provider.name} webhook (${deposit.reference}). GHS ${deposit.amountGhs.toFixed(2)} credited to your wallet.`,
      providerReference:
        typeof dataObj.id === 'string' || typeof dataObj.id === 'number'
          ? String(dataObj.id)
          : deposit.providerReference,
      metadata: { depositId: deposit.id, eventType, reference: deposit.reference, mode: deposit.mode },
    });

    if (creditRes.duplicate) {
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: 'DUPLICATE',
        note: 'Atomic DB lock confirmed deposit was already credited; duplicate webhook ignored.',
        createdAt: new Date().toISOString(),
      });
      return res.json({ ok: true, duplicate: true });
    }

    await settleCommissionForDeposit(creditRes.deposit, store);

    await persistWebhookEventToSql({
      id: generateId('whk'),
      providerCode,
      eventType,
      reference,
      signatureValid: true,
      payload,
      processingStatus: 'PROCESSED',
      note: 'Verified and credited wallet atomically in PostgreSQL via double-entry ledger.',
      createdAt: new Date().toISOString(),
    });

    await persistAuditLogToSql(
      store,
      null,
      'DEPOSIT_WEBHOOK_VERIFIED',
      'DEPOSIT',
      deposit.id,
      `${deposit.reference} (${deposit.mode}) · GHS ${deposit.amountGhs.toFixed(2)} credited via verified ${providerCode} webhook (${eventType})`
    );

    pushNotification(store, {
      userId: deposit.userId,
      category: 'DEPOSIT',
      title: 'Deposit Confirmed',
      message: `GHS ${deposit.amountGhs.toFixed(2)} credited after verified ${provider.name} webhook (${deposit.reference}).`,
    });
    persistStore();
    res.json({ ok: true, status: 'VERIFIED', reference: deposit.reference });
  } catch (err) {
    next(err);
  }
});

// ---------- RESPONSIBLE GAMBLING, KYC, NOTIFICATIONS & SUPPORT ----------
app.put('/api/account/responsible-gambling', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const user = req.authUser!;
  const dailyDepositLimitGhs = Number(req.body?.dailyDepositLimitGhs);
  const dailyLossLimitGhs = Number(req.body?.dailyLossLimitGhs);
  const selfExcludeDays = Number(req.body?.selfExcludeDays ?? 0);

  if (!Number.isFinite(dailyDepositLimitGhs) || dailyDepositLimitGhs < 50 || dailyDepositLimitGhs > 100000) {
    return res.status(400).json({ error: 'Daily deposit limit must be between GHS 50 and GHS 100,000.' });
  }
  if (!Number.isFinite(dailyLossLimitGhs) || dailyLossLimitGhs < 20 || dailyLossLimitGhs > 100000) {
    return res.status(400).json({ error: 'Daily loss limit must be between GHS 20 and GHS 100,000.' });
  }

  user.dailyDepositLimitGhs = dailyDepositLimitGhs;
  user.dailyLossLimitGhs = dailyLossLimitGhs;

  if (selfExcludeDays > 0) {
    const days = Math.min(365, Math.max(1, Math.floor(selfExcludeDays)));
    user.selfExcludedUntil = new Date(Date.now() + days * 86_400_000).toISOString();
    user.status = 'SELF_EXCLUDED';
    pushAuditLog(store, user, 'SELF_EXCLUSION', 'USER', user.id, `Self-excluded for ${days} days`);
  }

  user.updatedAt = new Date().toISOString();
  persistStore();
  res.json({ user: sanitizeUser(user) });
});

app.post('/api/account/kyc', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const user = req.authUser!;
  const idType = String(req.body?.idType ?? '').trim();
  const idNumber = String(req.body?.idNumber ?? '').trim();
  if (!idType || idNumber.length < 6) {
    return res.status(400).json({ error: 'Select ID type and enter a valid document number.' });
  }
  user.kycIdType = idType;
  user.kycIdNumberMasked = maskIdentifier(idNumber);
  user.kycStatus = 'PENDING';
  user.updatedAt = new Date().toISOString();
  pushNotification(store, {
    userId: user.id,
    category: 'VERIFICATION',
    title: 'KYC Submission Received',
    message: `Your ${idType} (${user.kycIdNumberMasked}) is queued for compliance review.`,
  });
  persistStore();
  res.json({ user: sanitizeUser(user) });
});

app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const userId = req.authUser!.id;
  const items = store.notifications
    .filter((n) => n.userId === null || n.userId === userId)
    .slice(0, 40)
    .map((n) => ({
      id: n.id,
      category: n.category,
      title: n.title,
      message: n.message,
      read: n.readBy.includes(userId),
      createdAt: n.createdAt,
    }));
  res.json({ notifications: items });
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const userId = req.authUser!.id;
  const notif = store.notifications.find((n) => n.id === req.params.id);
  if (notif && !notif.readBy.includes(userId)) {
    notif.readBy.push(userId);
    persistStore();
  }
  res.json({ ok: true });
});

app.get('/api/support', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const tickets = store.supportTickets.filter((t) => t.userId === req.authUser!.id);
  res.json({ tickets });
});

app.post('/api/support', requireAuth, (req: AuthedRequest, res) => {
  const store = getStore();
  const subject = String(req.body?.subject ?? '').trim();
  const message = String(req.body?.message ?? '').trim();
  if (subject.length < 3 || message.length < 8) {
    return res.status(400).json({ error: 'Please include a subject and detailed message.' });
  }
  const now = new Date().toISOString();
  const ticket = {
    id: generateId('tkt'),
    userId: req.authUser!.id,
    subject,
    message,
    status: 'OPEN' as const,
    adminReply: null,
    createdAt: now,
    updatedAt: now,
  };
  store.supportTickets.unshift(ticket);
  persistStore();
  res.status(201).json({ ticket });
});

const ALLOWED_WHATSAPP_HOSTS = new Set([
  'wa.me',
  'api.whatsapp.com',
  'chat.whatsapp.com',
  'whatsapp.com',
  'www.whatsapp.com',
]);

function normalizeAndValidateWhatsappUrl(
  rawInput: string
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(rawInput ?? '').trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }

  // Allow plain WhatsApp phone numbers (e.g. +233 24 123 4567 or 0241234567)
  if (/^[+\d][\d\s\-().]{6,22}$/.test(trimmed)) {
    let digits = trimmed.replace(/\D/g, '');
    if (digits.length === 10 && digits.startsWith('0')) {
      digits = `233${digits.slice(1)}`;
    }
    if (digits.length < 7 || digits.length > 15) {
      return {
        ok: false,
        error: 'Enter a valid WhatsApp phone number (7 to 15 digits) or an official https://wa.me/... link.',
      };
    }
    return { ok: true, url: `https://wa.me/${digits}` };
  }

  const candidate = /^(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com|www\.whatsapp\.com)\//i.test(
    trimmed
  )
    ? `https://${trimmed}`
    : trimmed;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      error: 'Enter a valid WhatsApp link (for example https://wa.me/233241234567) or WhatsApp phone number.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Only secure https:// WhatsApp links are allowed.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_WHATSAPP_HOSTS.has(host)) {
    return {
      ok: false,
      error: 'Payout link must be an official WhatsApp URL (wa.me or api.whatsapp.com).',
    };
  }

  return { ok: true, url: parsed.toString() };
}

function getPayoutContactConfig(store: ReturnType<typeof getStore>) {
  return {
    whatsappUrl: store.settings.subAdminPayoutWhatsappUrl ?? '',
    contactName: store.settings.subAdminPayoutContactName ?? '',
    note: store.settings.subAdminPayoutNote ?? '',
    updatedAt: store.settings.subAdminPayoutUpdatedAt ?? null,
  };
}

function getSubAdminSalesResetIso(
  store: ReturnType<typeof getStore>,
  subAdminId: string
): string | null {
  const iso = store.settings.subAdminSalesResetAt?.[subAdminId];
  return typeof iso === 'string' && Number.isFinite(Date.parse(iso)) ? iso : null;
}

function getSubAdminSalesResetMs(
  store: ReturnType<typeof getStore>,
  subAdminId: string
): number {
  const iso = getSubAdminSalesResetIso(store, subAdminId);
  return iso ? Date.parse(iso) : 0;
}

// ---------- SUB-ADMIN / AGENT ISOLATED PORTAL ----------
app.get('/api/subadmin/dashboard', requireAuth, requireSubAdminOrAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const user = req.authUser!;
    const targetSubAdminId =
      user.role === 'ADMIN' && req.query.subAdminId
        ? String(req.query.subAdminId)
        : user.id;

    const subAdmin = store.subAdmins.find((s) => s.userId === targetSubAdminId);
    if (!subAdmin) {
      return res.status(404).json({ error: 'Sub-admin profile not found.' });
    }

    const { platformPct, agentPct } = getCommissionSplit(store);
    const salesResetAt = getSubAdminSalesResetIso(store, targetSubAdminId);
    const salesResetMs = salesResetAt ? Date.parse(salesResetAt) : 0;

    const referredUsers = store.users
      .filter((u) => u.referredBySubAdminId === targetSubAdminId)
      .map((u) => ({
        ...sanitizeUser(u),
        wallet: getOrCreateWallet(store, u.id),
      }));
    const referredUserIds = new Set(referredUsers.map((u) => u.id));

    const bets = store.bets.filter(
      (b) =>
        (b.subAdminId === targetSubAdminId || referredUserIds.has(b.userId)) &&
        Date.parse(b.createdAt) >= salesResetMs
    );
    const commissions = store.commissions.filter(
      (c) => c.subAdminId === targetSubAdminId && Date.parse(c.createdAt) >= salesResetMs
    );
    const deposits = store.deposits
      .filter(
        (d) =>
          referredUserIds.has(d.userId) &&
          Date.parse(d.verifiedAt ?? d.createdAt) >= salesResetMs
      )
      .sort((a, b) => Date.parse(b.verifiedAt ?? b.createdAt) - Date.parse(a.verifiedAt ?? a.createdAt));

    const verifiedDeposits = deposits.filter((d) => d.status === 'VERIFIED');
    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const nowMs = Date.now();
    const dayMs = 86_400_000;

    const sumVerifiedSince = (sinceMs: number) =>
      Math.round(
        verifiedDeposits
          .filter((d) => Date.parse(d.verifiedAt ?? d.createdAt) >= sinceMs)
          .reduce((s, d) => s + d.amountGhs, 0) * 100
      ) / 100;

    const totalDepositSales = Math.round(verifiedDeposits.reduce((s, d) => s + d.amountGhs, 0) * 100) / 100;
    const totalBetVolume = Math.round(bets.reduce((s, b) => s + b.stakeGhs, 0) * 100) / 100;
    const totalEligible =
      commissions.length > 0
        ? commissions.reduce((s, c) => s + c.eligibleAmountGhs, 0)
        : totalDepositSales;
    const agentShare =
      commissions.length > 0
        ? commissions.reduce((s, c) => s + c.agentShareGhs, 0)
        : Math.round(totalDepositSales * (agentPct / 100) * 100) / 100;
    const paidOutGhs = commissions
      .filter((c) => c.status === 'PAID')
      .reduce((s, c) => s + c.agentShareGhs, 0);
    const outstandingGhs = Math.max(0, agentShare - paidOutGhs);
    const platformShare =
      commissions.length > 0
        ? commissions.reduce((s, c) => s + c.platformShareGhs, 0)
        : Math.round((totalDepositSales - agentShare) * 100) / 100;

    const recentDepositSales = buildRecentDepositSales(store, verifiedDeposits, platformPct, agentPct, 40);
    const targetOperatorUser = store.users.find((u) => u.id === targetSubAdminId) ?? user;

    res.json({
      subAdmin: {
        ...subAdmin,
        platformSharePercent: platformPct,
        agentSharePercent: agentPct,
      },
      salesResetAt,
      operator: {
        fullName: targetOperatorUser.fullName,
        email: targetOperatorUser.email,
        referralCode: subAdmin.referralCode,
      },
      stats: {
        referredUsersCount: referredUsers.length,
        totalBetsCount: bets.length,
        verifiedDepositsCount: verifiedDeposits.length,
        totalSalesGhs: totalDepositSales,
        totalBetVolumeGhs: totalBetVolume,
        salesTodayGhs: sumVerifiedSince(todayMs),
        sales7DaysGhs: sumVerifiedSince(nowMs - dayMs * 7),
        sales30DaysGhs: sumVerifiedSince(nowMs - dayMs * 30),
        totalEligibleGhs: Math.round(totalEligible * 100) / 100,
        agentCommissionGhs: Math.round(agentShare * 100) / 100,
        paidOutGhs: Math.round(paidOutGhs * 100) / 100,
        outstandingGhs: Math.round(outstandingGhs * 100) / 100,
        platformShareGhs: Math.round(platformShare * 100) / 100,
      },
      payoutContact: getPayoutContactConfig(store),
      assignedWithdrawalRestriction:
        store.settings.assignedGroupWithdrawalRestrictions?.[targetSubAdminId] ?? null,
      referredUsers,
      commissions,
      deposits: recentDepositSales,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/payout-link', requireAuth, requireSubAdminOrAdmin, async (_req: AuthedRequest, res, next) => {
  try {
    await refreshPlatformSettingsFromSql(true);
    const store = getStore();
    res.json({ payoutContact: getPayoutContactConfig(store) });
  } catch (err) {
    next(err);
  }
});

app.put('/api/admin/payout-link', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const actor = req.authUser!;
    if (actor.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Only the Main Admin can update the Sub-Admin payout link.' });
    }
    const rawUrl = String(req.body?.whatsappUrl ?? '').trim();
    const validation = normalizeAndValidateWhatsappUrl(rawUrl);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }

    const contactName = String(req.body?.contactName ?? '').trim().slice(0, 80);
    const note = String(req.body?.note ?? '').trim().slice(0, 300);
    const updatedAt = new Date().toISOString();

    await refreshPlatformSettingsFromSql(true);
    const store = getStore();
    store.settings.subAdminPayoutWhatsappUrl = validation.url;
    store.settings.subAdminPayoutContactName = contactName;
    store.settings.subAdminPayoutNote = note;
    store.settings.subAdminPayoutUpdatedAt = updatedAt;

    await persistSettingsToSql(store.settings);
    await persistAuditLogToSql(
      store,
      actor,
      'ADMIN_PAYOUT_LINK_UPDATED',
      'SETTINGS',
      'sub_admin_payout_link',
      validation.url
        ? `Updated Sub-Admin WhatsApp payout link to ${validation.url}${contactName ? ` (${contactName})` : ''}`
        : 'Cleared Sub-Admin WhatsApp payout link'
    );
    persistStore();

    res.json({
      ok: true,
      payoutContact: getPayoutContactConfig(store),
    });
  } catch (err) {
    next(err);
  }
});

// ---------- ADMIN & SUB-ADMIN DASHBOARD (STRICT RBAC) ----------
app.get('/api/admin/overview', requireAuth, requireSubAdminOrAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const actor = req.authUser!;
    const isOwner = actor.role === 'ADMIN';
    const allowedUserIds = getAllowedUserIdsForOperator(store, actor);
    const { platformPct, agentPct } = getCommissionSplit(store);
    const operatorSa = getSubAdminRecord(store, actor.id);

    const subAdminSalesResetMs = isOwner ? 0 : getSubAdminSalesResetMs(store, actor.id);

    const now = Date.now();
    const dayMs = 86_400_000;
    const scopedUsers = store.users.filter((u) => allowedUserIds === null || allowedUserIds.has(u.id));
    const scopedCustomers = isOwner
      ? store.users.filter((u) => u.role === 'USER')
      : store.users.filter((u) => u.referredBySubAdminId === actor.id);
    const assignedCustomerIds = isOwner ? null : new Set(scopedCustomers.map((u) => u.id));
    const scopedDeposits = store.deposits.filter(
      (d) =>
        (assignedCustomerIds === null || assignedCustomerIds.has(d.userId)) &&
        (isOwner || Date.parse(d.verifiedAt ?? d.createdAt) >= subAdminSalesResetMs)
    );
    const verifiedDeposits = scopedDeposits.filter((d) => d.status === 'VERIFIED');
    const allScopedBets = store.bets.filter(
      (b) => allowedUserIds === null || allowedUserIds.has(b.userId)
    );
    const scopedBets = isOwner
      ? allScopedBets
      : allScopedBets.filter((b) => Date.parse(b.createdAt) >= subAdminSalesResetMs);
    const scopedWithdrawals = store.withdrawals.filter(
      (w) => allowedUserIds === null || allowedUserIds.has(w.userId)
    );
    const scopedCommissions = isOwner
      ? store.commissions
      : store.commissions.filter(
          (c) => c.subAdminId === actor.id && Date.parse(c.createdAt) >= subAdminSalesResetMs
        );

    const totalNetworkSalesGhs = Math.round(verifiedDeposits.reduce((s, d) => s + d.amountGhs, 0) * 100) / 100;
    const businessShareGhs =
      scopedCommissions.length > 0
        ? Math.round(scopedCommissions.reduce((s, c) => s + c.platformShareGhs, 0) * 100) / 100
        : Math.round(totalNetworkSalesGhs * (platformPct / 100) * 100) / 100;
    const commissionOwedGhs =
      scopedCommissions.length > 0
        ? Math.round(scopedCommissions.reduce((s, c) => s + c.agentShareGhs, 0) * 100) / 100
        : Math.round(totalNetworkSalesGhs * (agentPct / 100) * 100) / 100;
    const paidOutGhs =
      Math.round(
        scopedCommissions
          .filter((c) => c.status === 'PAID')
          .reduce((s, c) => s + c.agentShareGhs, 0) * 100
      ) / 100;
    const outstandingGhs = Math.max(0, Math.round((commissionOwedGhs - paidOutGhs) * 100) / 100);

    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const salesSince = (sinceMs: number) =>
      Math.round(
        verifiedDeposits
          .filter((d) => new Date(d.verifiedAt ?? d.createdAt).getTime() >= sinceMs)
          .reduce((s, d) => s + d.amountGhs, 0) * 100
      ) / 100;

    // Build real 30-day daily verified deposit series for the Network sales chart
    const dailySeries: Array<{ date: string; label: string; amountGhs: number }> = [];
    for (let i = 29; i >= 0; i--) {
      const dayDate = new Date(startOfToday.getTime() - i * dayMs);
      const key = dayDate.toISOString().slice(0, 10);
      const label = dayDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      const sum = verifiedDeposits
        .filter((d) => (d.verifiedAt ?? d.createdAt).slice(0, 10) === key)
        .reduce((s, d) => s + d.amountGhs, 0);
      dailySeries.push({ date: key, label, amountGhs: Math.round(sum * 100) / 100 });
    }

    const bucketStats = (sinceMs: number) => {
      const bets = scopedBets.filter((b) => new Date(b.createdAt).getTime() >= sinceMs);
      const deps = verifiedDeposits.filter(
        (d) => new Date(d.verifiedAt ?? d.createdAt).getTime() >= sinceMs
      );
      const stakes = bets.reduce((s, b) => s + b.stakeGhs, 0);
      const payouts = bets.reduce((s, b) => {
        if (b.status === 'WON') return s + b.potentialWinGhs;
        if (b.status === 'CASHED_OUT') return s + (b.cashedOutAmountGhs ?? 0);
        return s;
      }, 0);
      return {
        betCount: bets.length,
        stakesGhs: Math.round(stakes * 100) / 100,
        payoutsGhs: Math.round(payouts * 100) / 100,
        ggrGhs: Math.round((stakes - payouts) * 100) / 100,
        verifiedDepositsGhs: Math.round(deps.reduce((s, d) => s + d.amountGhs, 0) * 100) / 100,
      };
    };

    const subAdminSales = isOwner
      ? store.subAdmins
          .map((sa) => buildSubAdminSalesRow(store, sa, platformPct, agentPct))
          .sort((a, b) => b.salesGhs - a.salesGhs || b.referredUsersCount - a.referredUsersCount)
      : [];

    const directCustomers = isOwner
      ? store.users.filter((u) => u.role === 'USER' && !u.referredBySubAdminId)
      : [];
    const directCustomerIds = new Set(directCustomers.map((u) => u.id));
    const directVerifiedDeposits = isOwner
      ? verifiedDeposits.filter((d) => directCustomerIds.has(d.userId))
      : [];
    const directSalesSummary = isOwner
      ? {
          assignedUsersCount: directCustomers.length,
          verifiedDepositsCount: directVerifiedDeposits.length,
          salesTodayGhs:
            Math.round(
              directVerifiedDeposits
                .filter((d) => Date.parse(d.verifiedAt ?? d.createdAt) >= startOfToday.getTime())
                .reduce((s, d) => s + d.amountGhs, 0) * 100
            ) / 100,
          sales7DaysGhs:
            Math.round(
              directVerifiedDeposits
                .filter((d) => Date.parse(d.verifiedAt ?? d.createdAt) >= now - dayMs * 7)
                .reduce((s, d) => s + d.amountGhs, 0) * 100
            ) / 100,
          totalSalesGhs:
            Math.round(directVerifiedDeposits.reduce((s, d) => s + d.amountGhs, 0) * 100) / 100,
        }
      : null;

    const recentDepositSales = buildRecentDepositSales(
      store,
      verifiedDeposits,
      platformPct,
      agentPct,
      25
    );

    res.json({
      isOwner,
      operator: {
        fullName: actor.fullName,
        email: actor.email,
        role: actor.role,
        referralCode: operatorSa?.referralCode ?? (isOwner ? 'STRIKE01' : actor.accountId),
        permissions: isOwner ? ['ALL'] : operatorSa?.permissions ?? [],
      },
      metrics: {
        platformSharePercent: platformPct,
        agentSharePercent: agentPct,
        totalNetworkSalesGhs,
        businessShareGhs,
        commissionOwedGhs,
        paidOutGhs,
        outstandingGhs,
        customersCount: scopedCustomers.length,
        verifiedDepositsCount: verifiedDeposits.length,
        salesTodayGhs: salesSince(startOfToday.getTime()),
        sales7DaysGhs: salesSince(now - dayMs * 7),
        sales30DaysGhs: salesSince(now - dayMs * 30),
      },
      dailySeries,
      subAdminSales,
      directSalesSummary,
      recentDepositSales,
      counts: {
        users: scopedUsers.length,
        subAdmins: isOwner ? store.subAdmins.filter((s) => s.userId !== actor.id).length : 1,
        pendingWithdrawals: scopedWithdrawals.filter((w) => w.status === 'PENDING_REVIEW').length,
        pendingDeposits: scopedDeposits.filter((d) => d.status === 'PENDING' || d.status === 'INITIATED').length,
        pendingBets: scopedBets.filter((b) => b.status === 'PENDING').length,
        openTickets: store.supportTickets.filter(
          (t) => t.status !== 'RESOLVED' && (allowedUserIds === null || allowedUserIds.has(t.userId))
        ).length,
        webhooks: isOwner ? store.webhookEvents.length : 0,
      },
      reports: {
        daily: bucketStats(now - dayMs),
        weekly: bucketStats(now - dayMs * 7),
        monthly: bucketStats(now - dayMs * 30),
      },
      settings: store.settings,
      payoutContact: getPayoutContactConfig(store),
      paymentApproval: getPaymentApprovalStatus(store),
      maintenance: getMaintenanceStatus(store),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/payment-approvals', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const approval = getPaymentApprovalStatus(store);
    const paymentAuditLogs = store.auditLogs
      .filter((l) =>
        ['DEPOSIT', 'WEBHOOK', 'PAYMENT_PROVIDER', 'SETTINGS'].includes(l.targetType)
      )
      .slice(0, 40);
    res.json({
      approval,
      markupPay: getMarkupPayConfigStatus(),
      providers: store.paymentProviders.map((p) => ({
        ...p,
        configured: isProviderConfigured(p),
      })),
      paymentAuditLogs,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/users', requireAuth, requireAdminPermission('VIEW_USERS'), async (req: AuthedRequest, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const users = store.users
      .filter((u) => allowedUserIds === null || allowedUserIds.has(u.id))
      .filter(
        (u) =>
          !search ||
          u.email.toLowerCase().includes(search) ||
          u.fullName.toLowerCase().includes(search) ||
          u.accountId.toLowerCase().includes(search)
      )
      .map((u) => {
        const sa = getSubAdminRecord(store, u.id);
        return {
          ...sanitizeUser(u),
          isOwner: isOwnerUser(u),
          wallet: getOrCreateWallet(store, u.id),
          subAdminProfile: sa
            ? {
                referralCode: sa.referralCode,
                status: sa.status,
                permissions: sa.permissions,
                platformSharePercent: sa.platformSharePercent,
                agentSharePercent: sa.agentSharePercent,
              }
            : null,
        };
      });
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/users/:id/status', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const target =
      (await resolveUserById(String(req.params.id ?? '').trim(), { preferFreshSql: true })) ??
      store.users.find((u) => u.id === req.params.id) ??
      null;
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const status = String(req.body?.status ?? '').toUpperCase();
    const kycStatus = req.body?.kycStatus ? String(req.body.kycStatus).toUpperCase() : null;
    if (isOwnerUser(target) && status === 'SUSPENDED') {
      return res.status(403).json({ error: 'The website owner account cannot be suspended.' });
    }
    if (status === 'ACTIVE' || status === 'SUSPENDED') {
      target.status = status;
    }
    if (kycStatus === 'VERIFIED' || kycStatus === 'REJECTED') {
      target.kycStatus = kycStatus;
      pushNotification(store, {
        userId: target.id,
        category: 'VERIFICATION',
        title: `KYC ${kycStatus === 'VERIFIED' ? 'Approved' : 'Rejected'}`,
        message: `Your identity verification status was updated to ${kycStatus}.`,
      });
    }
    target.updatedAt = new Date().toISOString();
    await persistUserAndWallet(target, getOrCreateWallet(store, target.id));
    await persistAuditLogToSql(
      store,
      req.authUser!,
      'USER_STATUS_UPDATED',
      'USER',
      target.id,
      `Status: ${target.status}, KYC: ${target.kycStatus}`
    );
    res.json({ user: sanitizeUser(target) });
  } catch (err) {
    next(err);
  }
});

// Main Admin (Owner) only: view manual balance credit history
app.get('/api/admin/wallet-credits', requireAuth, requireMainAdminFinancial, async (req: AuthedRequest, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const userById = new Map(store.users.map((u) => [u.id, u]));
    const credits = store.transactions
      .filter((t) => t.type === 'ADMIN_ADJUSTMENT' || t.type === 'PROMOTIONAL_CREDIT' || t.type === 'REVERSAL')
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 150)
      .map((t) => {
        const target = userById.get(t.userId);
        const meta = (t.metadata ?? {}) as Record<string, unknown>;
        return {
          id: t.id,
          reference: t.reference,
          userId: t.userId,
          type: t.type,
          direction: t.direction ?? (t.balanceAfterGhs >= t.balanceBeforeGhs ? 'CREDIT' : 'DEBIT'),
          action: typeof meta.action === 'string' ? meta.action : 'ADD',
          targetName: target?.fullName ?? String(meta.targetName ?? 'Unknown'),
          targetEmail: target?.email ?? t.userEmail ?? String(meta.targetEmail ?? ''),
          targetAccountId: target?.accountId ?? String(meta.targetAccountId ?? ''),
          targetRole: target?.role ?? String(meta.targetRole ?? 'USER'),
          amountGhs: t.amountGhs,
          balanceBeforeGhs: t.balanceBeforeGhs,
          balanceAfterGhs: t.balanceAfterGhs,
          description: t.description,
          note: typeof meta.reason === 'string' ? meta.reason : typeof meta.note === 'string' ? meta.note : '',
          creditedByEmail: typeof meta.adminEmail === 'string' ? meta.adminEmail : typeof meta.creditedByEmail === 'string' ? meta.creditedByEmail : '',
          creditedByName: typeof meta.adminName === 'string' ? meta.adminName : typeof meta.creditedByName === 'string' ? meta.creditedByName : '',
          selfCredit: Boolean(meta.selfCredit),
          createdAt: t.createdAt,
        };
      });

    const totalCreditedGhs = Math.round(
      credits
        .filter((item) => item.direction === 'CREDIT')
        .reduce((sum, item) => sum + (Number.isFinite(item.amountGhs) ? item.amountGhs : 0), 0) * 100
    ) / 100;

    res.json({
      credits,
      summary: {
        totalCreditsCount: credits.length,
        totalCreditedGhs,
      },
      ownerWallet: getOrCreateWallet(store, req.authUser!.id),
    });
  } catch (err) {
    next(err);
  }
});

// Main Admin (Owner) only: manually credit balance (legacy route routed through atomic wallet engine)
app.post('/api/admin/wallet-credits', requireAuth, requireMainAdminFinancial, paymentLimiter, async (req: AuthedRequest, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const actor = req.authUser!;

    const targetUserId = String(req.body?.targetUserId ?? '').trim();
    const amountRaw = Number(req.body?.amountGhs);
    const amountGhs = Math.round(amountRaw * 100) / 100;
    const note = String(req.body?.note ?? '').trim().slice(0, 240) || 'Main Admin manual wallet credit';
    const idempotencyKey = String(req.body?.idempotencyKey ?? '').trim();

    if (!targetUserId) {
      return res.status(400).json({ error: 'Please select an account to credit.' });
    }
    if (!Number.isFinite(amountRaw) || amountGhs < 0.5 || amountGhs > 500_000) {
      return res.status(400).json({
        error: 'Enter a valid credit amount between GHS 0.50 and GHS 500,000.00.',
      });
    }
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 120) {
      return res.status(400).json({ error: 'Missing valid idempotency key.' });
    }

    const target = store.users.find((u) => u.id === targetUserId);
    if (!target) {
      return res.status(404).json({ error: 'Selected account was not found.' });
    }

    const result = await adjustWalletAtomicallyToSql({
      action: 'ADD',
      targetUserId: target.id,
      targetEmail: target.email,
      targetRole: target.role,
      targetName: target.fullName,
      targetAccountId: target.accountId,
      amountGhs,
      reason: note,
      adminUserId: actor.id,
      adminEmail: actor.email,
      adminName: actor.fullName,
      idempotencyKey: `admin_credit_${idempotencyKey}`,
    });

    if (!result.ok || !result.wallet) {
      return res.status(400).json({ error: result.error || 'Unable to credit wallet balance.' });
    }

    if (!result.duplicate) {
      const txRef = result.tx?.reference ?? 'MANUAL';
      pushNotification(store, {
        userId: target.id,
        category: 'DEPOSIT',
        title: 'Wallet Balance Credited',
        message: `GHS ${amountGhs.toFixed(2)} has been added to your STRIKEBET wallet (${note}). New balance: GHS ${result.newBalanceGhs.toFixed(2)} · Ref ${txRef}.`,
      });
      await persistAuditLogToSql(
        store,
        actor,
        'ADMIN_MANUAL_BALANCE_CREDIT',
        'WALLET',
        target.id,
        `Credited GHS ${amountGhs.toFixed(2)} to ${target.email} (${target.role}) · GHS ${result.previousBalanceGhs.toFixed(2)} -> GHS ${result.newBalanceGhs.toFixed(2)} · Ref ${txRef} · Reason: ${note}`
      );
      persistStore();
    }

    return res.status(result.duplicate ? 200 : 201).json({
      duplicate: result.duplicate,
      transaction: result.tx,
      wallet: result.wallet,
      targetUser: {
        ...sanitizeUser(target),
        wallet: result.wallet,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// MAIN ADMIN ONLY: WALLET & BALANCE CONTROL (SEARCH + CLEAR/ADD/DEDUCT/SET)
// ============================================================================
app.get(
  '/api/admin/wallet-control/accounts',
  requireAuth,
  requireMainAdminFinancial,
  async (req: AuthedRequest, res, next) => {
    try {
      const store = await refreshAdminStoreFromSql();
      const query = String(req.query?.email ?? req.query?.q ?? '').trim().toLowerCase();
      const roleFilter = String(req.query?.role ?? 'ALL').trim().toUpperCase();

      const walletByUserId = new Map(store.wallets.map((w) => [w.userId, w]));
      const accounts = store.users
        .filter((u) => {
          if (roleFilter !== 'ALL' && u.role !== roleFilter) return false;
          if (!query) return true;
          return (
            u.email.toLowerCase().includes(query) ||
            u.fullName.toLowerCase().includes(query) ||
            u.accountId.toLowerCase().includes(query) ||
            u.phone.toLowerCase().includes(query)
          );
        })
        .map((u) => {
          const w = walletByUserId.get(u.id) ?? getOrCreateWallet(store, u.id);
          const available = Math.round(Number(w.availableBalance) * 100) / 100;
          const pending = Math.round(Number(w.pendingBalance) * 100) / 100;
          return {
            id: u.id,
            accountId: u.accountId,
            email: u.email,
            fullName: u.fullName,
            role: u.role,
            status: u.status,
            phone: u.phone,
            currentBalanceGhs: Math.round((available + pending) * 100) / 100,
            availableBalanceGhs: available,
            pendingBalanceGhs: pending,
            totalDepositsGhs: Math.round(Number(w.totalDeposits) * 100) / 100,
            totalStakesGhs: Math.round(Number(w.totalStakes) * 100) / 100,
            totalWinningsGhs: Math.round(Number(w.totalWinnings) * 100) / 100,
            totalWithdrawalsGhs: Math.round(Number(w.totalWithdrawals) * 100) / 100,
            updatedAt: w.updatedAt,
            createdAt: u.createdAt,
          };
        })
        .sort((a, b) => b.availableBalanceGhs - a.availableBalanceGhs);

      const userById = new Map(store.users.map((u) => [u.id, u]));
      const recentAdjustments = store.transactions
        .filter((t) => t.type === 'ADMIN_ADJUSTMENT' || t.type === 'PROMOTIONAL_CREDIT' || t.type === 'REVERSAL')
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 100)
        .map((t) => {
          const target = userById.get(t.userId);
          const meta = (t.metadata ?? {}) as Record<string, unknown>;
          return {
            id: t.id,
            reference: t.reference,
            userId: t.userId,
            userEmail: t.userEmail ?? target?.email ?? String(meta.targetEmail ?? ''),
            targetName: target?.fullName ?? String(meta.targetName ?? 'Unknown'),
            targetRole: target?.role ?? String(meta.targetRole ?? 'USER'),
            type: t.type,
            action: typeof meta.action === 'string' ? meta.action : t.type,
            direction: t.direction ?? (t.balanceAfterGhs >= t.balanceBeforeGhs ? 'CREDIT' : 'DEBIT'),
            status: t.status ?? 'COMPLETED',
            amountGhs: t.amountGhs,
            balanceBeforeGhs: t.balanceBeforeGhs,
            balanceAfterGhs: t.balanceAfterGhs,
            reason: typeof meta.reason === 'string' ? meta.reason : typeof meta.note === 'string' ? meta.note : t.description,
            adminId: t.adminId ?? (typeof meta.adminUserId === 'string' ? meta.adminUserId : null),
            adminEmail: typeof meta.adminEmail === 'string' ? meta.adminEmail : typeof meta.creditedByEmail === 'string' ? meta.creditedByEmail : '',
            relatedBetId: t.relatedBetId ?? null,
            description: t.description,
            createdAt: t.createdAt,
          };
        });

      res.json({
        accounts,
        recentAdjustments,
        totalMatchingAccounts: accounts.length,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/wallet-control/adjust',
  requireAuth,
  requireMainAdminFinancial,
  paymentLimiter,
  async (req: AuthedRequest, res, next) => {
    try {
      const store = await refreshAdminStoreFromSql();
      const actor = req.authUser!;

      const rawAction = String(req.body?.action ?? '').trim().toUpperCase();
      const allowedActions: AdminWalletAction[] = [
        'CLEAR',
        'ADD',
        'DEDUCT',
        'SET',
        'PROMOTIONAL_CREDIT',
        'REVERSAL',
      ];
      if (!allowedActions.includes(rawAction as AdminWalletAction)) {
        return res.status(400).json({
          error: 'Invalid balance action. Supported actions: CLEAR, ADD, DEDUCT, SET, PROMOTIONAL_CREDIT, REVERSAL.',
        });
      }
      const action = rawAction as AdminWalletAction;

      if (req.body?.confirmed !== true) {
        return res.status(400).json({
          error: 'Explicit confirmation (confirmed: true) is required before modifying any wallet balance.',
        });
      }

      const reason = String(req.body?.reason ?? '').trim();
      if (reason.length < 5 || reason.length > 300) {
        return res.status(400).json({
          error: 'A mandatory audit reason (5–300 characters) is required for all balance modifications.',
        });
      }

      const idempotencyKey = String(req.body?.idempotencyKey ?? '').trim();
      if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 140) {
        return res.status(400).json({ error: 'Missing valid idempotency key.' });
      }

      const targetUserId = String(req.body?.targetUserId ?? '').trim();
      const targetEmail = String(req.body?.targetEmail ?? '').trim().toLowerCase();
      const target = targetUserId
        ? store.users.find((u) => u.id === targetUserId)
        : targetEmail
          ? store.users.find((u) => u.email.trim().toLowerCase() === targetEmail)
          : undefined;
      if (!target) {
        return res.status(404).json({ error: 'Target account not found.' });
      }

      const amountGhs =
        req.body?.amountGhs !== undefined && req.body?.amountGhs !== null && req.body?.amountGhs !== ''
          ? Number(req.body.amountGhs)
          : undefined;
      const targetBalanceGhs =
        req.body?.targetBalanceGhs !== undefined &&
        req.body?.targetBalanceGhs !== null &&
        req.body?.targetBalanceGhs !== ''
          ? Number(req.body.targetBalanceGhs)
          : undefined;
      const reversalDirection: 'CREDIT' | 'DEBIT' | undefined =
        req.body?.reversalDirection === 'CREDIT'
          ? 'CREDIT'
          : req.body?.reversalDirection === 'DEBIT'
            ? 'DEBIT'
            : undefined;
      const relatedBetId = req.body?.relatedBetId ? String(req.body.relatedBetId).trim() : null;

      if (action === 'SET' && targetBalanceGhs !== undefined && targetBalanceGhs < 0) {
        void raiseFinancialSecurityAlert(store, {
          alertType: 'NEGATIVE_BALANCE_ATTEMPT',
          severity: 'HIGH',
          userId: target.id,
          userEmail: target.email,
          actorUserId: actor.id,
          actorEmail: actor.email,
          title: 'Negative Wallet Balance Set Attempt Blocked',
          details: `${actor.email} attempted to set ${target.email} balance to negative GHS ${targetBalanceGhs}.`,
          metadata: { targetEmail: target.email, attemptedBalance: targetBalanceGhs },
        });
        return res.status(400).json({ error: 'Target wallet balance cannot be negative.' });
      }

      const result = await adjustWalletAtomicallyToSql({
        action,
        targetUserId: target.id,
        targetEmail: target.email,
        targetRole: target.role,
        targetName: target.fullName,
        targetAccountId: target.accountId,
        amountGhs,
        targetBalanceGhs,
        reversalDirection,
        reason,
        adminUserId: actor.id,
        adminEmail: actor.email,
        adminName: actor.fullName,
        relatedBetId,
        idempotencyKey: `wctrl:${idempotencyKey}`,
      });

      if (!result.ok) {
        if (result.code === 'INSUFFICIENT_BALANCE' || result.code === 'NEGATIVE_BALANCE') {
          void raiseFinancialSecurityAlert(store, {
            alertType: 'NEGATIVE_BALANCE_ATTEMPT',
            severity: 'MEDIUM',
            userId: target.id,
            userEmail: target.email,
            actorUserId: actor.id,
            actorEmail: actor.email,
            title: 'Wallet Adjustment Would Cause Negative Balance',
            details: `${actor.email} attempted ${action} on ${target.email}: ${result.error}`,
            metadata: { action, amountGhs, targetBalanceGhs, previousBalanceGhs: result.previousBalanceGhs },
          });
        }
        return res.status(400).json({
          code: result.code ?? 'ADJUSTMENT_REJECTED',
          error: result.error || 'Wallet balance adjustment rejected.',
          previousBalanceGhs: result.previousBalanceGhs,
          wallet: result.wallet,
        });
      }

      if (!result.duplicate) {
        const ref = result.tx?.reference ?? 'ADJ';
        if (action === 'CLEAR' || action === 'SET' || Math.abs(result.deltaGhs) >= 5000) {
          void raiseFinancialSecurityAlert(store, {
            alertType: 'UNUSUAL_WALLET_CHANGE',
            severity: action === 'CLEAR' || Math.abs(result.deltaGhs) >= 10000 ? 'HIGH' : 'MEDIUM',
            userId: target.id,
            userEmail: target.email,
            actorUserId: actor.id,
            actorEmail: actor.email,
            relatedEntityId: result.tx?.id ?? target.id,
            title: `Major Admin Wallet Adjustment (${action})`,
            details: `${actor.email} executed ${action} on ${target.email} (${target.role}): GHS ${result.previousBalanceGhs.toFixed(2)} -> GHS ${result.newBalanceGhs.toFixed(2)} (Delta ${result.deltaGhs >= 0 ? '+' : ''}GHS ${result.deltaGhs.toFixed(2)}) · Ref ${ref} · Reason: ${reason}`,
            metadata: {
              action,
              reference: ref,
              previousBalanceGhs: result.previousBalanceGhs,
              newBalanceGhs: result.newBalanceGhs,
              deltaGhs: result.deltaGhs,
              reason,
            },
          });
        }

        pushNotification(store, {
          userId: target.id,
          category: 'ADMIN',
          title:
            action === 'CLEAR'
              ? 'Wallet Balance Cleared by Main Admin'
              : action === 'PROMOTIONAL_CREDIT'
                ? 'Promotional Credit Added'
                : 'Wallet Balance Adjusted',
          message: `Your STRIKEBET wallet balance changed from GHS ${result.previousBalanceGhs.toFixed(2)} to GHS ${result.newBalanceGhs.toFixed(2)} (${action}: ${reason}) · Ref ${ref}.`,
        });

        await persistAuditLogToSql(
          store,
          actor,
          `ADMIN_WALLET_${action}`,
          'WALLET',
          target.id,
          `${action} on ${target.email} (${target.role}) · GHS ${result.previousBalanceGhs.toFixed(2)} -> GHS ${result.newBalanceGhs.toFixed(2)} (Delta ${result.deltaGhs >= 0 ? '+' : ''}GHS ${result.deltaGhs.toFixed(2)}) · Ref ${ref} · Reason: ${reason}`
        );
        persistStore();
      }

      return res.status(result.duplicate ? 200 : 201).json({
        duplicate: result.duplicate,
        action,
        reference: result.tx?.reference ?? null,
        previousBalanceGhs: result.previousBalanceGhs,
        newBalanceGhs: result.newBalanceGhs,
        deltaGhs: result.deltaGhs,
        transaction: result.tx,
        wallet: result.wallet,
        targetUser: {
          ...sanitizeUser(target),
          wallet: result.wallet,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// MAIN ADMIN ONLY: FINANCIAL RECONCILIATION DASHBOARD & SECURITY ALERTS
// ============================================================================
app.get(
  '/api/admin/financial/reconciliation',
  requireAuth,
  requireMainAdminFinancial,
  async (req: AuthedRequest, res, next) => {
    try {
      const [store, sqlSummary, alerts] = await Promise.all([
        refreshAdminStoreFromSql(),
        getFinancialReconciliationFromSql(),
        refreshSecurityAlertsFromSql(200),
      ]);

      const userById = new Map(store.users.map((u) => [u.id, u]));

      let summary = sqlSummary;
      if (!summary) {
        const sumWalletByRole = (role: string) =>
          Math.round(
            store.wallets
              .filter((w) => userById.get(w.userId)?.role === role)
              .reduce((acc, w) => acc + w.availableBalance + w.pendingBalance, 0) * 100
          ) / 100;
        const sumTx = (types: string[], dir?: 'CREDIT' | 'DEBIT') =>
          Math.round(
            store.transactions
              .filter((t) => types.includes(t.type) && (!dir || t.direction === dir))
              .reduce((acc, t) => acc + t.amountGhs, 0) * 100
          ) / 100;
        const pendingDeps = store.deposits.filter((d) => d.status === 'INITIATED');
        const failedDeps = store.deposits.filter((d) => d.status === 'FAILED');
        const pendingWds = store.withdrawals.filter((w) => w.status === 'PENDING_REVIEW');
        const adjCredit = sumTx(['ADMIN_ADJUSTMENT'], 'CREDIT');
        const adjDebit = sumTx(['ADMIN_ADJUSTMENT'], 'DEBIT');
        summary = {
          totalUserWalletLiabilitiesGhs: sumWalletByRole('USER'),
          totalSubAdminWalletLiabilitiesGhs: sumWalletByRole('SUB_ADMIN'),
          totalAdminWalletBalancesGhs: sumWalletByRole('ADMIN'),
          totalPendingEscrowGhs:
            Math.round(store.wallets.reduce((acc, w) => acc + w.pendingBalance, 0) * 100) / 100,
          totalDepositsGhs: sumTx(['DEPOSIT']),
          totalWithdrawalsGhs: sumTx(['WITHDRAWAL_PAID']),
          totalStakesGhs: sumTx(['BET_STAKE']),
          totalWinningPayoutsGhs: sumTx(['BET_WIN']),
          totalCashoutPayoutsGhs: sumTx(['BET_CASHOUT']),
          totalVoidRefundsGhs: sumTx(['BET_REFUND']),
          totalAdminAdjustmentsCreditGhs: adjCredit,
          totalAdminAdjustmentsDebitGhs: adjDebit,
          totalAdminAdjustmentsNetGhs: Math.round((adjCredit - adjDebit) * 100) / 100,
          totalPromotionalCreditsGhs: sumTx(['PROMOTIONAL_CREDIT']),
          totalReversalsGhs: sumTx(['REVERSAL']),
          pendingTransactionsCount: pendingDeps.length + pendingWds.length,
          pendingTransactionsGhs:
            Math.round(
              (pendingDeps.reduce((a, d) => a + d.amountGhs, 0) +
                pendingWds.reduce((a, w) => a + w.amountGhs, 0)) *
                100
            ) / 100,
          failedTransactionsCount: failedDeps.length,
          failedTransactionsGhs:
            Math.round(failedDeps.reduce((a, d) => a + d.amountGhs, 0) * 100) / 100,
          unreconciledTransactionsCount: 0,
          unreconciledTransactionsGhs: 0,
          openSecurityAlertsCount: alerts.filter((a) => a.status === 'OPEN').length,
        };
      }

      const txTypeFilter = String(req.query?.type ?? 'ALL').trim().toUpperCase();
      const txSearch = String(req.query?.q ?? '').trim().toLowerCase();

      const ledgerEntries = store.transactions
        .filter((t) => {
          if (txTypeFilter !== 'ALL' && t.type !== txTypeFilter) return false;
          if (!txSearch) return true;
          const u = userById.get(t.userId);
          return (
            t.reference.toLowerCase().includes(txSearch) ||
            (t.userEmail ?? u?.email ?? '').toLowerCase().includes(txSearch) ||
            t.description.toLowerCase().includes(txSearch) ||
            (t.relatedBetId ?? '').toLowerCase().includes(txSearch)
          );
        })
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, 150)
        .map((t) => {
          const u = userById.get(t.userId);
          const adminUser = t.adminId ? userById.get(t.adminId) : null;
          return {
            ...t,
            userEmail: t.userEmail ?? u?.email ?? 'Unknown',
            userRole: u?.role ?? 'USER',
            status: t.status ?? 'COMPLETED',
            direction:
              t.direction ??
              (t.balanceAfterGhs < t.balanceBeforeGhs ||
              t.type === 'BET_STAKE' ||
              t.type === 'WITHDRAWAL_HOLD' ||
              t.type === 'WITHDRAWAL_PAID'
                ? 'DEBIT'
                : 'CREDIT'),
            adminEmail: adminUser?.email ?? ((t.metadata?.adminEmail as string | undefined) ?? null),
          };
        });

      const financialAuditLogs = store.auditLogs
        .filter((a) =>
          /WALLET|BET_SETTLED|BET_MANUAL|WITHDRAWAL|DEPOSIT|SECURITY_ALERT|REVERSAL|CASHOUT/i.test(
            a.action
          )
        )
        .slice(0, 100);

      res.json({
        summary,
        ledgerEntries,
        securityAlerts: alerts,
        financialAuditLogs,
        pendingDepositsCount: store.deposits.filter((d) => d.status === 'INITIATED').length,
        failedDepositsCount: store.deposits.filter((d) => d.status === 'FAILED').length,
        pendingWithdrawalsCount: store.withdrawals.filter((w) => w.status === 'PENDING_REVIEW').length,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/admin/security-alerts',
  requireAuth,
  requireMainAdminFinancial,
  async (_req: AuthedRequest, res, next) => {
    try {
      const alerts = await refreshSecurityAlertsFromSql(200);
      res.json({
        alerts,
        openCount: alerts.filter((a) => a.status === 'OPEN').length,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/security-alerts/:id/resolve',
  requireAuth,
  requireMainAdminFinancial,
  async (req: AuthedRequest, res, next) => {
    try {
      const store = getStore();
      const actor = req.authUser!;
      const resolved = await resolveSecurityAlertInSql(String(req.params.id), actor.email);
      if (!resolved) {
        return res.status(404).json({ error: 'Security alert not found.' });
      }
      await persistAuditLogToSql(
        store,
        actor,
        'SECURITY_ALERT_RESOLVED',
        'SECURITY_ALERT',
        resolved.id,
        `Resolved ${resolved.alertType} alert (${resolved.title})`
      );
      res.json({ alert: resolved });
    } catch (err) {
      next(err);
    }
  }
);

// Owner-only: clear & refresh Main Admin and/or Sub-Admin dashboards so all metrics start cleanly from 0
app.post('/api/admin/reset-dashboards', requireAuth, requireAdmin, paymentLimiter, async (req: AuthedRequest, res, next) => {
  try {
    const actor = req.authUser!;
    if (actor.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Only the Main Admin can reset dashboards.' });
    }

    const confirmText = String(req.body?.confirmText ?? '').trim().toUpperCase();
    if (confirmText !== 'RESET') {
      return res.status(400).json({
        error: 'Confirmation required. Type RESET to confirm clearing dashboards to 0.',
      });
    }

    const rawScope = String(req.body?.scope ?? 'ALL').toUpperCase();
    const scope: 'ALL' | 'SUB_ADMIN' = rawScope === 'SUB_ADMIN' ? 'SUB_ADMIN' : 'ALL';
    const subAdminId =
      scope === 'SUB_ADMIN' ? String(req.body?.subAdminId ?? '').trim() : undefined;

    const isAll = scope === 'ALL';
    const clearBetsAndBookings = isAll ? req.body?.clearBetsAndBookings !== false : false;
    const clearFinancialsAndCommissions = isAll
      ? req.body?.clearFinancialsAndCommissions !== false
      : true;
    const resetWallets = isAll ? req.body?.resetWallets !== false : false;
    const clearLogsAndSupport = isAll ? req.body?.clearLogsAndSupport !== false : false;
    const clearNonAdminCustomers = isAll ? req.body?.clearNonAdminCustomers === true : false;

    if (
      isAll &&
      !clearBetsAndBookings &&
      !clearFinancialsAndCommissions &&
      !resetWallets &&
      !clearLogsAndSupport &&
      !clearNonAdminCustomers
    ) {
      return res.status(400).json({
        error: 'Select at least one dashboard category to clear.',
      });
    }

    const store = await refreshAdminStoreFromSql();
    await refreshBookingCodesFromSql();

    let targetSubAdminLabel = 'All Dashboards (Main Admin + All Sub-Admins)';
    let scopedUserIds: string[] = [];
    const nowIso = new Date().toISOString();

    const cleared = {
      bets: 0,
      betHistory: 0,
      bookingCodes: 0,
      deposits: 0,
      withdrawals: 0,
      commissions: 0,
      transactions: 0,
      walletsReset: 0,
      supportTickets: 0,
      webhooks: 0,
      notifications: 0,
      customersRemoved: 0,
      salesClearedGhs: 0,
    };

    if (!isAll) {
      if (!subAdminId) {
        return res.status(400).json({ error: 'Please select a Sub-Admin dashboard to clear.' });
      }
      const saUser = store.users.find((u) => u.id === subAdminId && u.role === 'SUB_ADMIN');
      const saRec = store.subAdmins.find((s) => s.userId === subAdminId);
      if (!saUser && !saRec) {
        return res.status(404).json({ error: 'Selected Sub-Admin account not found.' });
      }
      targetSubAdminLabel = saUser
        ? `${saUser.fullName} (${saUser.email})`
        : `Sub-Admin ${subAdminId}`;

      const prevResetMs = getSubAdminSalesResetMs(store, subAdminId);
      const referredIds = new Set(
        store.users.filter((u) => u.referredBySubAdminId === subAdminId).map((u) => u.id)
      );
      const priorDepositSales = store.deposits
        .filter(
          (d) =>
            d.status === 'VERIFIED' &&
            referredIds.has(d.userId) &&
            Date.parse(d.verifiedAt ?? d.createdAt) >= prevResetMs
        )
        .reduce((s, d) => s + d.amountGhs, 0);
      const priorBetSales = store.bets
        .filter(
          (b) =>
            (b.subAdminId === subAdminId || referredIds.has(b.userId)) &&
            Date.parse(b.createdAt) >= prevResetMs
        )
        .reduce((s, b) => s + b.stakeGhs, 0);
      cleared.salesClearedGhs =
        Math.round(Math.max(priorDepositSales, priorBetSales) * 100) / 100;

      // Clear ONLY this Sub-Admin's sales baseline & commission records.
      // Every user's bets, bet history (won, running, cashed out, lost, void), wallets, and accounts stay 100% intact.
      const beforeComms = store.commissions.length;
      store.commissions = store.commissions.filter((c) => c.subAdminId !== subAdminId);
      cleared.commissions = beforeComms - store.commissions.length;

      store.settings.subAdminSalesResetAt = {
        ...(store.settings.subAdminSalesResetAt ?? {}),
        [subAdminId]: nowIso,
      };

      const auditEntry = {
        id: generateId('aud'),
        actorUserId: actor.id,
        actorEmail: actor.email,
        action: 'SUB_ADMIN_SALES_CLEARED',
        targetType: 'SUB_ADMIN',
        targetId: subAdminId,
        details: `Cleared sales for ${targetSubAdminLabel} back to GHS 0.00 (previous sales: GHS ${cleared.salesClearedGhs.toFixed(2)}, commissions cleared: ${cleared.commissions}). All user bet history (won, running, lost, void) preserved intact.`,
        createdAt: nowIso,
      };
      store.auditLogs.unshift(auditEntry);

      if (isDatabaseConfigured()) {
        await resetDashboardsInSql({
          scope: 'SUB_ADMIN',
          subAdminId,
          scopedUserIds: [],
          clearBetsAndBookings: false,
          clearFinancialsAndCommissions: true,
          resetWallets: false,
          clearLogsAndSupport: false,
          clearNonAdminCustomers: false,
          salesOnly: true,
          updatedSettings: store.settings,
          auditEntry,
        });
      } else {
        persistStore();
      }

      const ownerWallet = getOrCreateWallet(store, actor.id);
      return res.json({
        ok: true,
        scope: 'SUB_ADMIN',
        salesOnly: true,
        salesResetAt: nowIso,
        subAdminId,
        targetLabel: targetSubAdminLabel,
        cleared,
        ownerWallet,
        message: `Sales for ${targetSubAdminLabel} have been cleared to ₵0.00 so they can start fresh. All user bet history (won, running, lost, and void tickets) remains intact.`,
      });
    }

    if (clearBetsAndBookings) {
      const currentBetHistory = store.betHistory ?? [];
      const currentBookingCodes = store.bookingCodes ?? [];

      cleared.bets = store.bets.length;
      cleared.betHistory = currentBetHistory.length;
      cleared.bookingCodes = currentBookingCodes.length;
      store.bets = [];
      store.betHistory = [];
      store.betSlips = [];
      store.bookingCodes = [];
      store.cashoutRequests = [];
    }

    if (clearFinancialsAndCommissions) {
      cleared.deposits = store.deposits.length;
      cleared.withdrawals = store.withdrawals.length;
      cleared.commissions = store.commissions.length;
      cleared.transactions = store.transactions.length;
      store.deposits = [];
      store.withdrawals = [];
      store.commissions = [];
      store.transactions = [];
      store.settings.subAdminSalesResetAt = {};
    }

    if (resetWallets) {
      for (const w of store.wallets) {
        w.availableBalance = 0;
        w.pendingBalance = 0;
        w.totalDeposits = 0;
        w.totalWithdrawals = 0;
        w.totalStakes = 0;
        w.totalWinnings = 0;
        w.updatedAt = nowIso;
        cleared.walletsReset += 1;
      }
    }

    if (clearLogsAndSupport) {
      cleared.supportTickets = store.supportTickets.length;
      cleared.webhooks = store.webhookEvents.length;
      cleared.notifications = store.notifications.length;
      store.supportTickets = [];
      store.webhookEvents = [];
      store.notifications = [];
      store.loginHistory = [];
      store.auditLogs = [];
    }

    if (clearNonAdminCustomers) {
      const removedCustomerIds = new Set<string>();
      for (const u of store.users) {
        if (u.role !== 'USER') continue;
        removedCustomerIds.add(u.id);
      }
      if (removedCustomerIds.size > 0) {
        store.users = store.users.filter((u) => !removedCustomerIds.has(u.id));
        store.wallets = store.wallets.filter((w) => !removedCustomerIds.has(w.userId));
        cleared.customersRemoved = removedCustomerIds.size;
      }
    }

    const auditEntry = {
      id: generateId('aud'),
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: 'DASHBOARDS_RESET_ALL',
      targetType: 'SYSTEM',
      targetId: 'ALL_DASHBOARDS',
      details: `Cleared & refreshed ${targetSubAdminLabel} back to 0 (bets: ${cleared.bets}, deposits: ${cleared.deposits}, withdrawals: ${cleared.withdrawals}, commissions: ${cleared.commissions}, wallets reset: ${cleared.walletsReset}, tickets: ${cleared.supportTickets}, customers removed: ${cleared.customersRemoved})`,
      createdAt: nowIso,
    };

    store.auditLogs.unshift(auditEntry);

    if (isDatabaseConfigured()) {
      await resetDashboardsInSql({
        scope,
        subAdminId,
        scopedUserIds,
        clearBetsAndBookings,
        clearFinancialsAndCommissions,
        resetWallets,
        clearLogsAndSupport,
        clearNonAdminCustomers,
        updatedSettings: store.settings,
        remainingBookingCodes: store.bookingCodes,
        auditEntry,
      });
    } else {
      persistStore();
    }

    const ownerWallet = getOrCreateWallet(store, actor.id);

    return res.json({
      ok: true,
      scope,
      salesOnly: false,
      subAdminId: null,
      targetLabel: targetSubAdminLabel,
      cleared,
      ownerWallet,
      message: 'All Main Admin and Sub-Admin dashboards have been cleared and refreshed to 0.',
    });
  } catch (err) {
    next(err);
  }
});

// Owner-only: promote any existing user to SUB_ADMIN (with custom permissions) or demote back to USER
app.post('/api/admin/users/:id/role', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const target =
      (await resolveUserById(String(req.params.id ?? '').trim())) ??
      store.users.find((u) => u.id === req.params.id) ??
      null;
    if (!target) return res.status(404).json({ error: 'User not found.' });
    if (isOwnerUser(target) || target.role === 'ADMIN') {
      return res.status(403).json({ error: 'The main administrator role cannot be changed.' });
    }

    const nextRole = String(req.body?.role ?? '').toUpperCase();
    if (nextRole !== 'SUB_ADMIN' && nextRole !== 'USER') {
      return res.status(400).json({ error: 'Role must be SUB_ADMIN or USER.' });
    }
    const allowedPermissionSet = new Set(DEFAULT_ADMIN_PERMISSIONS);
    const parsedPermissions: string[] = Array.isArray(req.body?.permissions)
      ? Array.from(
          new Set<string>(
            req.body.permissions
              .map((p: unknown) => String(p).trim().toUpperCase())
              .filter((p: string) => allowedPermissionSet.has(p))
          )
        )
      : [...DEFAULT_ADMIN_PERMISSIONS];
    const permissions: string[] =
      parsedPermissions.length > 0 ? parsedPermissions : [...DEFAULT_ADMIN_PERMISSIONS];

    const { platformPct, agentPct } = getCommissionSplit(store);
    target.role = nextRole;
    target.updatedAt = new Date().toISOString();

    let updatedSubAdmin: SubAdminRecord | undefined = store.subAdmins.find(
      (s) => s.userId === target.id
    );

    if (nextRole === 'SUB_ADMIN') {
      if (!updatedSubAdmin) {
        const createdSa: SubAdminRecord = {
          userId: target.id,
          referralCode: `SB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
          status: 'ACTIVE',
          permissions,
          platformSharePercent: platformPct,
          agentSharePercent: agentPct,
          createdAt: new Date().toISOString(),
        };
        store.subAdmins.unshift(createdSa);
        updatedSubAdmin = createdSa;
      } else {
        updatedSubAdmin.status = 'ACTIVE';
        updatedSubAdmin.permissions = permissions;
        updatedSubAdmin.platformSharePercent = platformPct;
        updatedSubAdmin.agentSharePercent = agentPct;
      }
      pushNotification(store, {
        userId: target.id,
        category: 'ADMIN',
        title: 'Promoted to Sub-Admin',
        message: `The main administrator promoted you to Sub-Admin (code ${updatedSubAdmin.referralCode}). You can now access the Sub-Admin dashboard.`,
      });
      await persistAuditLogToSql(
        store,
        req.authUser!,
        'USER_PROMOTED_SUB_ADMIN',
        'USER',
        target.id,
        `${target.email} promoted to SUB_ADMIN (${updatedSubAdmin.referralCode}) · permissions: ${permissions.join(', ')}`
      );
    } else {
      if (updatedSubAdmin) updatedSubAdmin.status = 'SUSPENDED';
      pushNotification(store, {
        userId: target.id,
        category: 'ADMIN',
        title: 'Sub-Admin Access Removed',
        message: 'Your account has been returned to standard member role.',
      });
      await persistAuditLogToSql(
        store,
        req.authUser!,
        'USER_DEMOTED_FROM_SUB_ADMIN',
        'USER',
        target.id,
        target.email
      );
    }

    const wallet = getOrCreateWallet(store, target.id);
    await persistUserAndWallet(target, wallet);
    if (updatedSubAdmin) {
      await persistSubAdminToSql(updatedSubAdmin);
    }

    res.json({
      user: sanitizeUser(target),
      subAdmin: getSubAdminRecord(store, target.id),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/deposits', requireAuth, requireAdminPermission('MANAGE_DEPOSITS'), async (req: AuthedRequest, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
    const statusFilter = String(req.query.status ?? '').trim().toUpperCase();
    const allScoped = store.deposits
      .filter((d) => allowedUserIds === null || allowedUserIds.has(d.userId))
      .map((d) => {
        const u = store.users.find((user) => user.id === d.userId);
        return {
          ...d,
          userEmail: u?.email ?? 'Unknown',
          userFullName: u?.fullName ?? '',
          userAccountId: u?.accountId ?? '',
        };
      });
    const deposits = statusFilter
      ? allScoped.filter((d) => d.status === statusFilter)
      : allScoped;

    const verified = allScoped.filter((d) => d.status === 'VERIFIED');
    const pending = allScoped.filter((d) => d.status === 'PENDING' || d.status === 'INITIATED');
    const failed = allScoped.filter((d) => d.status === 'FAILED');

    res.json({
      deposits,
      summary: {
        totalCount: allScoped.length,
        verifiedCount: verified.length,
        pendingCount: pending.length,
        failedCount: failed.length,
        totalVerifiedGhs:
          Math.round(verified.reduce((sum, d) => sum + d.amountGhs, 0) * 100) / 100,
        totalPendingGhs:
          Math.round(pending.reduce((sum, d) => sum + d.amountGhs, 0) * 100) / 100,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/transactions', requireAuth, requireSubAdminOrAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
    const typeFilter = String(req.query.type ?? '').trim().toUpperCase();
    const transactions = store.transactions
      .filter((tx) => allowedUserIds === null || allowedUserIds.has(tx.userId))
      .filter((tx) => !typeFilter || tx.type === typeFilter)
      .slice(0, 200)
      .map((tx) => {
        const u = store.users.find((user) => user.id === tx.userId);
        return {
          ...tx,
          userEmail: u?.email ?? 'Unknown',
          userFullName: u?.fullName ?? '',
          userAccountId: u?.accountId ?? '',
        };
      });
    res.json({ transactions });
  } catch (err) {
    next(err);
  }
});

// Strictly disallow manual or screenshot-based deposit verification. Only marking a SANDBOX deposit FAILED is permitted here.
app.post('/api/admin/deposits/:id/reconcile', requireAuth, requireAdminPermission('MANAGE_DEPOSITS'), async (req: AuthedRequest, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    const store = await refreshAdminStoreFromSql();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
    const deposit = await resolveDepositByRefOrId(String(req.params.id ?? ''));
    if (!deposit) return res.status(404).json({ error: 'Deposit not found.' });
    if (allowedUserIds !== null && !allowedUserIds.has(deposit.userId)) {
      return res.status(403).json({ error: 'This deposit is outside your assigned customer network.' });
    }
    if (deposit.status === 'VERIFIED') {
      return res.status(409).json({ error: 'Deposit is already verified.' });
    }

    const action = req.body?.action === 'FAIL' ? 'FAIL' : 'VERIFY';
    if (action !== 'FAIL') {
      await persistAuditLogToSql(
        store,
        req.authUser!,
        'MANUAL_DEPOSIT_CREDIT_BLOCKED',
        'DEPOSIT',
        deposit.id,
        `Blocked non-webhook manual verification attempt for ${deposit.reference}.`
      );
      return res.status(403).json({
        code: 'WEBHOOK_CONFIRMATION_REQUIRED',
        error:
          'Deposits can never be marked successful manually or from uploaded screenshots. Wallets are credited exclusively after a cryptographically verified Markup Pay webhook confirms payment.',
      });
    }

    if (deposit.mode === 'LIVE') {
      return res.status(403).json({
        error: 'Live deposits can only transition via verified payment-provider webhook callbacks.',
      });
    }

    deposit.status = 'FAILED';
    deposit.statusMessage = `Sandbox deposit marked failed by operator (${deposit.reference}). No funds were credited.`;
    await persistDepositToSql(deposit);
    await persistAuditLogToSql(
      store,
      req.authUser!,
      'DEPOSIT_SANDBOX_FAILED',
      'DEPOSIT',
      deposit.id,
      `${deposit.reference} · GHS ${deposit.amountGhs.toFixed(2)}`
    );
    persistStore();
    return res.json({ deposit, message: deposit.statusMessage });
  } catch (err) {
    next(err);
  }
});

// Admin-only SANDBOX signed webhook test runner: signs a real HMAC-SHA256 payload and executes the exact webhook verification + atomic PostgreSQL credit pipeline. NEVER works on LIVE deposits.
app.post('/api/admin/deposits/:id/sandbox-webhook', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    const store = await refreshAdminStoreFromSql();
    if (store.settings.sandboxTestingDisabled) {
      return res.status(403).json({
        code: 'SANDBOX_DISABLED',
        error: 'Sandbox webhook testing is disabled while the site is in live real-money mode.',
      });
    }
    const deposit = await resolveDepositByRefOrId(String(req.params.id ?? ''));
    if (!deposit) return res.status(404).json({ error: 'Deposit not found.' });
    if (deposit.mode !== 'SANDBOX') {
      await persistAuditLogToSql(
        store,
        req.authUser!,
        'SANDBOX_WEBHOOK_BLOCKED_ON_LIVE',
        'DEPOSIT',
        deposit.id,
        `Blocked sandbox webhook test on LIVE deposit ${deposit.reference}.`
      );
      return res.status(403).json({
        code: 'LIVE_DEPOSIT_FORBIDDEN',
        error: 'Sandbox webhook testing is strictly disabled for LIVE deposits. Live payments must be confirmed directly by Markup Pay.',
      });
    }
    if (deposit.status === 'VERIFIED') {
      return res.status(409).json({ error: 'Sandbox deposit is already verified and credited.' });
    }

    const webhookSecret = (
      process.env.MARKUP_PAY_WEBHOOK_SECRET ||
      process.env.MARKUPPAY_WEBHOOK_SECRET ||
      ''
    ).trim();
    if (!webhookSecret) {
      return res.status(503).json({
        code: 'WEBHOOK_SECRET_MISSING',
        error:
          'Configure MARKUP_PAY_WEBHOOK_SECRET in server environment variables before running signed sandbox webhook tests.',
      });
    }

    const outcome = req.body?.outcome === 'FAILED' ? 'FAILED' : 'SUCCESS';
    const ts = String(Math.floor(Date.now() / 1000));
    const eventType = outcome === 'FAILED' ? 'payment.failed' : 'payment.success';
    const payloadObj = {
      event: eventType,
      reference: deposit.reference,
      status: outcome,
      amount: deposit.amountGhs,
      mode: 'SANDBOX',
      transactionId: deposit.providerReference || `sbx_wh_${deposit.reference}`,
    };
    const rawBody = JSON.stringify(payloadObj);
    const sig = crypto
      .createHmac('sha256', webhookSecret)
      .update(`${ts}.${rawBody}`)
      .digest('hex');

    const headers: Record<string, string> = {
      'x-markuppay-signature': `v1=${sig}`,
      'x-markuppay-timestamp': ts,
      'x-markuppay-event': eventType,
    };

    const verifiedSig = verifyWebhookSignature('MARKUP_PAY', rawBody, headers);
    if (!verifiedSig) {
      return res.status(500).json({ error: 'Signed sandbox webhook failed HMAC verification.' });
    }

    if (outcome === 'FAILED') {
      deposit.status = 'FAILED';
      deposit.statusMessage = `Sandbox payment declined via verified test webhook (${deposit.reference}). No funds were credited.`;
      await persistDepositToSql(deposit);
      await persistWebhookEventToSql({
        id: generateId('whk'),
        providerCode: 'MARKUP_PAY',
        eventType,
        reference: deposit.reference,
        signatureValid: true,
        payload: payloadObj,
        processingStatus: 'PROCESSED',
        note: `Signed sandbox failure webhook verified by ${req.authUser!.email}.`,
        createdAt: new Date().toISOString(),
      });
      await persistAuditLogToSql(
        store,
        req.authUser!,
        'SANDBOX_WEBHOOK_TEST_FAILED',
        'DEPOSIT',
        deposit.id,
        `${deposit.reference} · GHS ${deposit.amountGhs.toFixed(2)}`
      );
      persistStore();
      return res.json({ ok: true, status: 'FAILED', deposit, message: deposit.statusMessage });
    }

    const creditRes = await creditDepositAtomicallyToSql({
      deposit,
      idempotencyKey: `deposit-verified:${deposit.id}`,
      debitAccount: 'SANDBOX_CLEARING:MARKUP_PAY',
      description: `Verified sandbox deposit via signed Markup Pay test webhook · ${deposit.reference}`,
      statusMessage: `Sandbox payment confirmed by verified HMAC-SHA256 webhook (${deposit.reference}). GHS ${deposit.amountGhs.toFixed(2)} credited to sandbox wallet.`,
      providerReference: payloadObj.transactionId,
      metadata: {
        depositId: deposit.id,
        eventType,
        mode: 'SANDBOX',
        testedBy: req.authUser!.email,
      },
    });

    await persistWebhookEventToSql({
      id: generateId('whk'),
      providerCode: 'MARKUP_PAY',
      eventType,
      reference: deposit.reference,
      signatureValid: true,
      payload: payloadObj,
      processingStatus: creditRes.duplicate ? 'DUPLICATE' : 'PROCESSED',
      note: creditRes.duplicate
        ? 'Duplicate signed sandbox webhook ignored.'
        : `Signed sandbox webhook verified & atomically credited by ${req.authUser!.email}.`,
      createdAt: new Date().toISOString(),
    });

    if (!creditRes.duplicate) {
      await settleCommissionForDeposit(creditRes.deposit, store);
      await persistAuditLogToSql(
        store,
        req.authUser!,
        'SANDBOX_WEBHOOK_TEST_VERIFIED',
        'DEPOSIT',
        deposit.id,
        `${deposit.reference} · GHS ${deposit.amountGhs.toFixed(2)} credited via HMAC-verified sandbox webhook`
      );
      pushNotification(store, {
        userId: deposit.userId,
        category: 'DEPOSIT',
        title: 'Sandbox Deposit Confirmed',
        message: creditRes.deposit.statusMessage,
      });
      persistStore();
    }

    return res.json({
      ok: true,
      duplicate: creditRes.duplicate,
      status: 'VERIFIED',
      deposit: creditRes.deposit,
      wallet: creditRes.wallet,
      message: creditRes.deposit.statusMessage,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/withdrawals', requireAuth, requireAdminPermission('MANAGE_WITHDRAWALS'), (req: AuthedRequest, res) => {
  const store = getStore();
  const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
  const withdrawals = store.withdrawals
    .filter((w) => allowedUserIds === null || allowedUserIds.has(w.userId))
    .map((w) => ({
      ...w,
      userEmail: store.users.find((u) => u.id === w.userId)?.email ?? 'Unknown',
      userAccountId: store.users.find((u) => u.id === w.userId)?.accountId ?? '',
    }));
  res.json({ withdrawals });
});

app.post(
  '/api/admin/withdrawals/:id/decision',
  requireAuth,
  requireMainAdminFinancial,
  async (req: AuthedRequest, res, next) => {
    try {
      const store = await refreshAdminStoreFromSql();
      const withdrawal = store.withdrawals.find((w) => w.id === req.params.id);
      if (!withdrawal) return res.status(404).json({ error: 'Withdrawal not found.' });
      if (withdrawal.status !== 'PENDING_REVIEW') {
        return res.status(409).json({ error: 'Withdrawal has already been reviewed.' });
      }
      const decision: 'APPROVE' | 'REJECT' = req.body?.decision === 'REJECT' ? 'REJECT' : 'APPROVE';
      const note = String(req.body?.note ?? '').trim();
      const targetUser = store.users.find((u) => u.id === withdrawal.userId);

      const atomicRes = await decideWithdrawalAtomicallyToSql({
        withdrawal,
        decision,
        userEmail: targetUser?.email ?? '',
        adminId: req.authUser!.id,
        adminEmail: req.authUser!.email,
        note: note || null,
      });

      if (atomicRes.alreadyReviewed) {
        return res.status(409).json({ error: 'Withdrawal has already been reviewed.' });
      }

      withdrawal.reviewedBy = req.authUser!.email;
      withdrawal.reviewNote = note || null;
      withdrawal.reviewedAt = new Date().toISOString();
      withdrawal.status = decision === 'APPROVE' ? 'PAID' : 'REJECTED';

      pushNotification(store, {
        userId: withdrawal.userId,
        category: 'WITHDRAWAL',
        title: decision === 'APPROVE' ? 'Withdrawal Approved' : 'Withdrawal Rejected',
        message:
          decision === 'APPROVE'
            ? `${withdrawal.reference} for GHS ${withdrawal.amountGhs.toFixed(2)} has been approved.`
            : `${withdrawal.reference} was rejected${note ? `: ${note}` : ''}. GHS ${withdrawal.amountGhs.toFixed(2)} returned to your wallet.`,
      });

      await persistAuditLogToSql(
        store,
        req.authUser!,
        `WITHDRAWAL_${decision}`,
        'WITHDRAWAL',
        withdrawal.id,
        `${withdrawal.reference} · GHS ${withdrawal.amountGhs.toFixed(2)}${note ? ` · ${note}` : ''}`
      );
      persistStore();
      res.json({
        withdrawal,
        wallet: atomicRes.wallet ?? getOrCreateWallet(store, withdrawal.userId),
        transaction: atomicRes.tx,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- ADMIN & SUB-ADMIN WITHDRAWAL RESTRICTION MANAGEMENT ----------
function requireAuthorizedRestrictionAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
) {
  const actor = req.authUser;
  if (!actor || (actor.role !== 'ADMIN' && actor.role !== 'SUB_ADMIN')) {
    return res.status(403).json({
      error: 'Authorized administrator or sub-admin access is required.',
    });
  }
  if (actor.status !== 'ACTIVE') {
    return res.status(403).json({
      error: 'Your administrative account is not active.',
    });
  }
  if (actor.role === 'SUB_ADMIN') {
    const store = getStore();
    const sa = getSubAdminRecord(store, actor.id);
    if (!sa || sa.status !== 'ACTIVE') {
      return res.status(403).json({
        error: 'Your sub-admin account is suspended or inactive.',
      });
    }
  }
  next();
}

function canManageCustomerForRestriction(actor: UserRecord, target: UserRecord): boolean {
  if (target.role === 'ADMIN') return false;
  if (actor.role === 'ADMIN') return true;
  if (actor.role === 'SUB_ADMIN') {
    return target.role === 'USER' && target.referredBySubAdminId === actor.id;
  }
  return false;
}

function canModifyExistingRestriction(
  actor: UserRecord,
  existing: WithdrawalRestrictionRecord | null
): boolean {
  if (actor.role === 'ADMIN') return true;
  if (!existing || existing.status !== 'RESTRICTED') return true;
  return existing.restrictedByUserId === actor.id;
}

function parseRestrictionType(value: unknown): WithdrawalRestrictionType {
  return String(value ?? '').toUpperCase() === 'TEMPORARY' ? 'TEMPORARY' : 'MANUAL_REVIEW';
}

const MAIN_ADMIN_ASSIGNED_SCOPE_KEY = 'MAIN_ADMIN_DIRECT';

function getAdminAssignedScopeKey(actor: UserRecord): string {
  return actor.role === 'ADMIN' ? MAIN_ADMIN_ASSIGNED_SCOPE_KEY : actor.id;
}

function getAssignedUsersForAdmin(store: ReturnType<typeof getStore>, actor: UserRecord): UserRecord[] {
  if (actor.role === 'SUB_ADMIN') {
    return store.users.filter((u) => u.role === 'USER' && u.referredBySubAdminId === actor.id);
  }
  if (actor.role === 'ADMIN') {
    return store.users.filter(
      (u) => u.role === 'USER' && (!u.referredBySubAdminId || u.referredBySubAdminId === actor.id)
    );
  }
  return [];
}

function getAssignedGroupPolicyForUserFromStore(
  store: ReturnType<typeof getStore>,
  user: UserRecord
): AssignedGroupWithdrawalRestriction | null {
  if (user.role !== 'USER') return null;
  const policies = store.settings.assignedGroupWithdrawalRestrictions;
  if (!policies) return null;
  const scopeKey = user.referredBySubAdminId
    ? user.referredBySubAdminId
    : MAIN_ADMIN_ASSIGNED_SCOPE_KEY;
  const policy = policies[scopeKey];
  if (!policy || !policy.active) return null;
  return policy;
}

async function getEffectiveWithdrawalRestrictionForUser(user: UserRecord): Promise<{
  status: 'RESTRICTED';
  restrictionType: WithdrawalRestrictionType;
  reason: string;
  disclaimerMessage: string;
  restrictedAt: string | null;
  updatedAt: string;
  source: 'INDIVIDUAL' | 'ASSIGNED_ADMIN_GROUP';
} | null> {
  if (user.role === 'ADMIN') return null;
  const [individual] = await Promise.all([
    getWithdrawalRestrictionForUser(user.id),
    refreshPlatformSettingsFromSql(true).catch(() => null),
  ]);
  if (individual && individual.status === 'RESTRICTED') {
    return {
      status: 'RESTRICTED',
      restrictionType: individual.restrictionType,
      reason: individual.reason,
      disclaimerMessage: individual.disclaimerMessage,
      restrictedAt: individual.restrictedAt,
      updatedAt: individual.updatedAt,
      source: 'INDIVIDUAL',
    };
  }
  const store = getStore();
  const groupPolicy = getAssignedGroupPolicyForUserFromStore(store, user);
  if (groupPolicy && groupPolicy.active) {
    return {
      status: 'RESTRICTED',
      restrictionType: groupPolicy.restrictionType,
      reason: groupPolicy.reason,
      disclaimerMessage: groupPolicy.disclaimerMessage,
      restrictedAt: groupPolicy.restrictedAt,
      updatedAt: groupPolicy.updatedAt,
      source: 'ASSIGNED_ADMIN_GROUP',
    };
  }
  return null;
}

app.get(
  '/api/admin/withdrawal-restrictions/assigned-group',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const [store] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshPlatformSettingsFromSql(true),
      ]);
      const actor = req.authUser!;
      const scopeKey = getAdminAssignedScopeKey(actor);
      const assignedUsers = getAssignedUsersForAdmin(store, actor);
      const policy = store.settings.assignedGroupWithdrawalRestrictions?.[scopeKey] ?? null;

      res.json({
        scopeKey,
        scopeLabel:
          actor.role === 'ADMIN'
            ? 'Direct Main Admin Users Only (Excludes Sub-Admin Networks)'
            : 'Users Assigned to Your Sub-Admin Account Only',
        assignedUsersCount: assignedUsers.length,
        assignedUsersPreview: assignedUsers.slice(0, 8).map((u) => ({
          id: u.id,
          accountId: u.accountId,
          fullName: u.fullName,
          email: u.email,
        })),
        policy,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/withdrawal-restrictions/assigned-group/restrict',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const [store] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshPlatformSettingsFromSql(true),
      ]);
      const actor = req.authUser!;
      const scopeKey = getAdminAssignedScopeKey(actor);
      const assignedUsers = getAssignedUsersForAdmin(store, actor);

      const reason = String(req.body?.reason ?? 'Assigned Network Withdrawal Review').trim();
      const disclaimerMessage = String(req.body?.disclaimerMessage ?? '').trim();
      const restrictionType = parseRestrictionType(req.body?.restrictionType);

      if (reason.length < 3 || reason.length > 200) {
        return res.status(400).json({
          error: 'Please enter a clear restriction reason (3 to 200 characters).',
        });
      }
      if (disclaimerMessage.length < 10 || disclaimerMessage.length > 2000) {
        return res.status(400).json({
          error: 'Please enter a message for your assigned users to see on the withdrawal page (10 to 2,000 characters).',
        });
      }

      const now = new Date().toISOString();
      const existingMap = { ...(store.settings.assignedGroupWithdrawalRestrictions ?? {}) };
      const existing = existingMap[scopeKey] ?? null;
      const isUpdate = Boolean(existing?.active);

      const nextPolicy: AssignedGroupWithdrawalRestriction = {
        scopeKey,
        adminUserId: actor.id,
        adminEmail: actor.email,
        adminRole: actor.role === 'ADMIN' ? 'ADMIN' : 'SUB_ADMIN',
        active: true,
        restrictionType,
        reason,
        disclaimerMessage,
        restrictedAt: isUpdate && existing?.restrictedAt ? existing.restrictedAt : now,
        updatedAt: now,
        restoredAt: null,
        resolutionNote: null,
      };

      existingMap[scopeKey] = nextPolicy;
      await persistSettingsToSql({
        ...store.settings,
        assignedGroupWithdrawalRestrictions: existingMap,
      });

      for (const u of assignedUsers) {
        pushNotification(store, {
          userId: u.id,
          category: 'WITHDRAWAL',
          title: 'Withdrawal Access Notice',
          message: disclaimerMessage,
        });
      }

      await persistAuditLogToSql(
        store,
        actor,
        isUpdate
          ? 'ASSIGNED_USERS_WITHDRAWALS_MESSAGE_UPDATED'
          : 'ASSIGNED_USERS_WITHDRAWALS_RESTRICTED',
        'WITHDRAWAL_RESTRICTION',
        scopeKey,
        `${actor.email} (${actor.role}) ${isUpdate ? 'updated withdrawal notice for' : 'restricted withdrawals for'} ${assignedUsers.length} assigned user(s) only (Scope: ${scopeKey} · Reason: ${reason}).`
      );
      persistStore();

      res.json({
        ok: true,
        policy: nextPolicy,
        affectedUsersCount: assignedUsers.length,
        message: isUpdate
          ? `Published withdrawal message updated for your ${assignedUsers.length} assigned user${assignedUsers.length === 1 ? '' : 's'} only.`
          : `Withdrawals restricted for your ${assignedUsers.length} assigned user${assignedUsers.length === 1 ? '' : 's'} only. Your published message is now live on their withdrawal page.`,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/withdrawal-restrictions/assigned-group/restore',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const [store] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshPlatformSettingsFromSql(true),
      ]);
      const actor = req.authUser!;
      const scopeKey = getAdminAssignedScopeKey(actor);
      const assignedUsers = getAssignedUsersForAdmin(store, actor);

      const existingMap = { ...(store.settings.assignedGroupWithdrawalRestrictions ?? {}) };
      const existing = existingMap[scopeKey] ?? null;
      if (!existing || !existing.active) {
        return res.status(400).json({
          error: 'Withdrawals for your assigned users are already active.',
        });
      }

      const now = new Date().toISOString();
      const resolutionNote = String(req.body?.resolutionNote ?? '').trim().slice(0, 500) || null;
      const nextPolicy: AssignedGroupWithdrawalRestriction = {
        ...existing,
        active: false,
        updatedAt: now,
        restoredAt: now,
        resolutionNote,
      };
      existingMap[scopeKey] = nextPolicy;

      await persistSettingsToSql({
        ...store.settings,
        assignedGroupWithdrawalRestrictions: existingMap,
      });

      for (const u of assignedUsers) {
        pushNotification(store, {
          userId: u.id,
          category: 'WITHDRAWAL',
          title: 'Withdrawal Access Restored',
          message: 'Your withdrawal functionality has been restored. You may now submit withdrawal requests.',
        });
      }

      await persistAuditLogToSql(
        store,
        actor,
        'ASSIGNED_USERS_WITHDRAWALS_RESTORED',
        'WITHDRAWAL_RESTRICTION',
        scopeKey,
        `${actor.email} (${actor.role}) restored withdrawals for ${assignedUsers.length} assigned user(s) only (Scope: ${scopeKey}${resolutionNote ? ` · Note: ${resolutionNote}` : ''}).`
      );
      persistStore();

      res.json({
        ok: true,
        policy: nextPolicy,
        affectedUsersCount: assignedUsers.length,
        message: `Withdrawal access restored for your ${assignedUsers.length} assigned user${assignedUsers.length === 1 ? '' : 's'} only.`,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/admin/withdrawal-restrictions/customers',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const [store, { restrictions }] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshWithdrawalRestrictionsFromSql(),
        refreshPlatformSettingsFromSql(true),
      ]);
      const actor = req.authUser!;
      const emailQuery = String(req.query.email ?? req.query.q ?? '').trim().toLowerCase();
      const statusFilter = String(req.query.status ?? 'ALL').toUpperCase();

      const restrictionByUserId = new Map<string, WithdrawalRestrictionRecord>();
      for (const r of restrictions) {
        restrictionByUserId.set(r.userId, r);
      }

      const eligibleUsers = store.users.filter((u) => canManageCustomerForRestriction(actor, u));
      const actorScopeKey = getAdminAssignedScopeKey(actor);
      const actorAssignedUsers = getAssignedUsersForAdmin(store, actor);
      const actorGroupPolicy =
        store.settings.assignedGroupWithdrawalRestrictions?.[actorScopeKey] ?? null;

      const customers = eligibleUsers
        .map((u) => {
          const wallet = getOrCreateWallet(store, u.id);
          const userWithdrawals = store.withdrawals.filter((w) => w.userId === u.id);
          const pendingWithdrawals = userWithdrawals.filter((w) => w.status === 'PENDING_REVIEW');
          const individualRestriction = restrictionByUserId.get(u.id) ?? null;
          const groupPolicy = getAssignedGroupPolicyForUserFromStore(store, u);
          const isIndividualRestricted = individualRestriction?.status === 'RESTRICTED';
          const isGroupRestricted = Boolean(groupPolicy?.active);
          const withdrawalAccessStatus =
            isIndividualRestricted || isGroupRestricted ? 'RESTRICTED' : 'ACTIVE';

          const effectiveRestriction: WithdrawalRestrictionRecord | null = isIndividualRestricted
            ? individualRestriction
            : isGroupRestricted && groupPolicy
              ? {
                  userId: u.id,
                  userEmail: u.email,
                  userAccountId: u.accountId,
                  userFullName: u.fullName,
                  status: 'RESTRICTED',
                  restrictionType: groupPolicy.restrictionType,
                  reason: `${groupPolicy.reason} (Assigned Group Policy)`,
                  disclaimerMessage: groupPolicy.disclaimerMessage,
                  restrictedByUserId: groupPolicy.adminUserId,
                  restrictedByEmail: groupPolicy.adminEmail,
                  restrictedByRole: groupPolicy.adminRole,
                  restrictedAt: groupPolicy.restrictedAt,
                  updatedByUserId: groupPolicy.adminUserId,
                  updatedByEmail: groupPolicy.adminEmail,
                  updatedAt: groupPolicy.updatedAt,
                  restoredByUserId: null,
                  restoredByEmail: null,
                  restoredByRole: null,
                  restoredAt: null,
                  resolutionNote: null,
                  source: 'ASSIGNED_ADMIN_GROUP',
                }
              : individualRestriction;

          return {
            id: u.id,
            accountId: u.accountId,
            email: u.email,
            fullName: u.fullName,
            phone: u.phone,
            role: u.role,
            accountStatus: u.status,
            kycStatus: u.kycStatus,
            referredBySubAdminId: u.referredBySubAdminId,
            availableBalanceGhs: wallet.availableBalance,
            pendingBalanceGhs: wallet.pendingBalance,
            totalWithdrawalsGhs: wallet.totalWithdrawals,
            pendingWithdrawalsCount: pendingWithdrawals.length,
            pendingWithdrawalsGhs: Math.round(
              pendingWithdrawals.reduce((sum, w) => sum + w.amountGhs, 0) * 100
            ) / 100,
            withdrawalAccessStatus,
            restriction: effectiveRestriction,
            canModifyRestriction: canModifyExistingRestriction(actor, individualRestriction),
            createdAt: u.createdAt,
          };
        })
        .filter((c) => {
          if (statusFilter === 'RESTRICTED' && c.withdrawalAccessStatus !== 'RESTRICTED') {
            return false;
          }
          if (statusFilter === 'ACTIVE' && c.withdrawalAccessStatus !== 'ACTIVE') {
            return false;
          }
          if (!emailQuery) return true;
          return (
            c.email.toLowerCase().includes(emailQuery) ||
            c.fullName.toLowerCase().includes(emailQuery) ||
            c.accountId.toLowerCase().includes(emailQuery) ||
            c.id.toLowerCase().includes(emailQuery)
          );
        })
        .sort((a, b) => {
          if (a.withdrawalAccessStatus !== b.withdrawalAccessStatus) {
            return a.withdrawalAccessStatus === 'RESTRICTED' ? -1 : 1;
          }
          return a.email.localeCompare(b.email);
        });

      const restrictedCount = eligibleUsers.filter(
        (u) =>
          restrictionByUserId.get(u.id)?.status === 'RESTRICTED' ||
          Boolean(getAssignedGroupPolicyForUserFromStore(store, u)?.active)
      ).length;

      res.json({
        customers,
        assignedGroup: {
          scopeKey: actorScopeKey,
          scopeLabel:
            actor.role === 'ADMIN'
              ? 'Direct Main Admin Users Only (Excludes Sub-Admin Networks)'
              : 'Users Assigned to Your Sub-Admin Account Only',
          assignedUsersCount: actorAssignedUsers.length,
          policy: actorGroupPolicy,
        },
        summary: {
          totalManagedCustomers: eligibleUsers.length,
          restrictedCount,
          activeCount: Math.max(0, eligibleUsers.length - restrictedCount),
          scope: actor.role === 'ADMIN' ? 'PLATFORM_ALL' : 'SUB_ADMIN_ASSIGNED',
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/admin/withdrawal-restrictions/customers/:userId',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const [store] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshPlatformSettingsFromSql(true),
      ]);
      const { history } = await refreshWithdrawalRestrictionsFromSql();
      const actor = req.authUser!;
      const target = store.users.find((u) => u.id === req.params.userId);
      if (!target) {
        return res.status(404).json({ error: 'Customer account not found.' });
      }
      if (!canManageCustomerForRestriction(actor, target)) {
        return res.status(403).json({
          error: 'You do not have permission to view or manage this customer account.',
        });
      }

      const wallet = getOrCreateWallet(store, target.id);
      const individualRestriction = await getWithdrawalRestrictionForUser(target.id);
      const groupPolicy = getAssignedGroupPolicyForUserFromStore(store, target);
      const isIndividualRestricted = individualRestriction?.status === 'RESTRICTED';
      const isGroupRestricted = Boolean(groupPolicy?.active);
      const restriction: WithdrawalRestrictionRecord | null = isIndividualRestricted
        ? individualRestriction
        : isGroupRestricted && groupPolicy
          ? {
              userId: target.id,
              userEmail: target.email,
              userAccountId: target.accountId,
              userFullName: target.fullName,
              status: 'RESTRICTED',
              restrictionType: groupPolicy.restrictionType,
              reason: `${groupPolicy.reason} (Assigned Group Policy)`,
              disclaimerMessage: groupPolicy.disclaimerMessage,
              restrictedByUserId: groupPolicy.adminUserId,
              restrictedByEmail: groupPolicy.adminEmail,
              restrictedByRole: groupPolicy.adminRole,
              restrictedAt: groupPolicy.restrictedAt,
              updatedByUserId: groupPolicy.adminUserId,
              updatedByEmail: groupPolicy.adminEmail,
              updatedAt: groupPolicy.updatedAt,
              restoredByUserId: null,
              restoredByEmail: null,
              restoredByRole: null,
              restoredAt: null,
              resolutionNote: null,
              source: 'ASSIGNED_ADMIN_GROUP',
            }
          : individualRestriction;
      const canModifyGroup =
        Boolean(groupPolicy?.active) &&
        groupPolicy?.scopeKey === getAdminAssignedScopeKey(actor);
      const userWithdrawals = store.withdrawals
        .filter((w) => w.userId === target.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const pendingWithdrawals = userWithdrawals.filter((w) => w.status === 'PENDING_REVIEW');
      const customerHistory = history
        .filter((h) => h.userId === target.id)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      res.json({
        customer: {
          id: target.id,
          accountId: target.accountId,
          email: target.email,
          fullName: target.fullName,
          phone: target.phone,
          role: target.role,
          accountStatus: target.status,
          kycStatus: target.kycStatus,
          referredBySubAdminId: target.referredBySubAdminId,
          availableBalanceGhs: wallet.availableBalance,
          pendingBalanceGhs: wallet.pendingBalance,
          totalWithdrawalsGhs: wallet.totalWithdrawals,
          pendingWithdrawalsCount: pendingWithdrawals.length,
          pendingWithdrawalsGhs: Math.round(
            pendingWithdrawals.reduce((sum, w) => sum + w.amountGhs, 0) * 100
          ) / 100,
          withdrawalAccessStatus:
            restriction && restriction.status === 'RESTRICTED' ? 'RESTRICTED' : 'ACTIVE',
          restriction,
          canModifyRestriction:
            restriction?.source === 'ASSIGNED_ADMIN_GROUP'
              ? canModifyGroup
              : canModifyExistingRestriction(actor, individualRestriction),
          createdAt: target.createdAt,
        },
        wallet,
        withdrawals: userWithdrawals.slice(0, 50),
        pendingWithdrawals,
        history: customerHistory,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/withdrawal-restrictions/:userId/restrict',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const store = await refreshAdminStoreFromSql();
      const actor = req.authUser!;
      const target = store.users.find((u) => u.id === req.params.userId);
      if (!target) {
        return res.status(404).json({ error: 'Customer account not found.' });
      }
      if (!canManageCustomerForRestriction(actor, target)) {
        return res.status(403).json({
          error: 'Forbidden: This customer is outside your assigned management permissions.',
        });
      }

      const existing = await getWithdrawalRestrictionForUser(target.id);
      if (existing && existing.status === 'RESTRICTED' && !canModifyExistingRestriction(actor, existing)) {
        return res.status(403).json({
          error:
            'Forbidden: Only the Main Admin or the administrator who placed this restriction can modify it.',
        });
      }

      const reason = String(req.body?.reason ?? '').trim();
      const disclaimerMessage = String(req.body?.disclaimerMessage ?? '').trim();
      const restrictionType = parseRestrictionType(req.body?.restrictionType);

      if (reason.length < 3 || reason.length > 200) {
        return res.status(400).json({
          error: 'Please select or enter a clear restriction reason (3 to 200 characters).',
        });
      }
      if (disclaimerMessage.length < 15 || disclaimerMessage.length > 2000) {
        return res.status(400).json({
          error: 'Please enter a custom disclaimer message for the customer (15 to 2,000 characters).',
        });
      }

      const now = new Date().toISOString();
      const previousStatus = existing?.status === 'RESTRICTED' ? 'RESTRICTED' : 'ACTIVE';
      const isNewRestriction = previousStatus !== 'RESTRICTED';

      const nextRecord: WithdrawalRestrictionRecord = {
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        status: 'RESTRICTED',
        restrictionType,
        reason,
        disclaimerMessage,
        restrictedByUserId: isNewRestriction ? actor.id : existing?.restrictedByUserId ?? actor.id,
        restrictedByEmail: isNewRestriction ? actor.email : existing?.restrictedByEmail ?? actor.email,
        restrictedByRole: isNewRestriction ? actor.role : existing?.restrictedByRole ?? actor.role,
        restrictedAt: isNewRestriction ? now : existing?.restrictedAt ?? now,
        updatedByUserId: actor.id,
        updatedByEmail: actor.email,
        updatedAt: now,
        restoredByUserId: null,
        restoredByEmail: null,
        restoredByRole: null,
        restoredAt: null,
        resolutionNote: null,
      };

      const historyEntry: WithdrawalRestrictionHistoryRecord = {
        id: generateId('wrh'),
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        action: isNewRestriction ? 'RESTRICTED' : 'DISCLAIMER_UPDATED',
        previousStatus,
        newStatus: 'RESTRICTED',
        restrictionType,
        reason,
        disclaimerMessage,
        resolutionNote: null,
        restrictedByUserId: nextRecord.restrictedByUserId,
        restrictedByEmail: nextRecord.restrictedByEmail,
        restrictedByRole: nextRecord.restrictedByRole,
        restrictedAt: nextRecord.restrictedAt,
        restoredByUserId: null,
        restoredByEmail: null,
        restoredByRole: null,
        restoredAt: null,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        createdAt: now,
      };

      await persistWithdrawalRestrictionToSql(nextRecord, historyEntry);

      pushNotification(store, {
        userId: target.id,
        category: 'WITHDRAWAL',
        title: 'Withdrawal Access Restricted',
        message: disclaimerMessage,
      });

      await persistAuditLogToSql(
        store,
        actor,
        isNewRestriction ? 'WITHDRAWAL_RESTRICTED' : 'WITHDRAWAL_RESTRICTION_UPDATED',
        'WITHDRAWAL_RESTRICTION',
        target.id,
        `${target.email} (${target.accountId}) · Type: ${restrictionType} · Reason: ${reason}`
      );

      res.json({
        ok: true,
        restriction: nextRecord,
        historyEntry,
        message: `Withdrawal access restricted for ${target.email}. Customer wallet balance and pending withdrawals remain untouched.`,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.put(
  '/api/admin/withdrawal-restrictions/:userId/disclaimer',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const store = await refreshAdminStoreFromSql();
      const actor = req.authUser!;
      const target = store.users.find((u) => u.id === req.params.userId);
      if (!target) {
        return res.status(404).json({ error: 'Customer account not found.' });
      }
      if (!canManageCustomerForRestriction(actor, target)) {
        return res.status(403).json({
          error: 'Forbidden: This customer is outside your assigned management permissions.',
        });
      }

      const existing = await getWithdrawalRestrictionForUser(target.id);
      if (!existing || existing.status !== 'RESTRICTED') {
        return res.status(400).json({
          error: 'This customer does not have an active withdrawal restriction to update.',
        });
      }
      if (!canModifyExistingRestriction(actor, existing)) {
        return res.status(403).json({
          error:
            'Forbidden: Only the Main Admin or the administrator who applied this restriction can edit its disclaimer.',
        });
      }

      const reason = String(req.body?.reason ?? existing.reason).trim();
      const disclaimerMessage = String(req.body?.disclaimerMessage ?? '').trim();
      const restrictionType = req.body?.restrictionType
        ? parseRestrictionType(req.body.restrictionType)
        : existing.restrictionType;

      if (reason.length < 3 || reason.length > 200) {
        return res.status(400).json({
          error: 'Restriction reason must be between 3 and 200 characters.',
        });
      }
      if (disclaimerMessage.length < 15 || disclaimerMessage.length > 2000) {
        return res.status(400).json({
          error: 'Disclaimer message must be between 15 and 2,000 characters.',
        });
      }

      const now = new Date().toISOString();
      const nextRecord: WithdrawalRestrictionRecord = {
        ...existing,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        reason,
        disclaimerMessage,
        restrictionType,
        updatedByUserId: actor.id,
        updatedByEmail: actor.email,
        updatedAt: now,
      };

      const historyEntry: WithdrawalRestrictionHistoryRecord = {
        id: generateId('wrh'),
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        action: 'DISCLAIMER_UPDATED',
        previousStatus: 'RESTRICTED',
        newStatus: 'RESTRICTED',
        restrictionType,
        reason,
        disclaimerMessage,
        resolutionNote: null,
        restrictedByUserId: existing.restrictedByUserId,
        restrictedByEmail: existing.restrictedByEmail,
        restrictedByRole: existing.restrictedByRole,
        restrictedAt: existing.restrictedAt,
        restoredByUserId: null,
        restoredByEmail: null,
        restoredByRole: null,
        restoredAt: null,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        createdAt: now,
      };

      await persistWithdrawalRestrictionToSql(nextRecord, historyEntry);

      await persistAuditLogToSql(
        store,
        actor,
        'WITHDRAWAL_DISCLAIMER_UPDATED',
        'WITHDRAWAL_RESTRICTION',
        target.id,
        `Updated withdrawal restriction disclaimer for ${target.email} (${target.accountId}) · Reason: ${reason}`
      );

      res.json({
        ok: true,
        restriction: nextRecord,
        historyEntry,
        message: `Updated custom withdrawal disclaimer for ${target.email}.`,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/withdrawal-restrictions/:userId/restore',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const store = await refreshAdminStoreFromSql();
      const actor = req.authUser!;
      const target = store.users.find((u) => u.id === req.params.userId);
      if (!target) {
        return res.status(404).json({ error: 'Customer account not found.' });
      }
      if (!canManageCustomerForRestriction(actor, target)) {
        return res.status(403).json({
          error: 'Forbidden: This customer is outside your assigned management permissions.',
        });
      }

      const existing = await getWithdrawalRestrictionForUser(target.id);
      if (!existing || existing.status !== 'RESTRICTED') {
        return res.status(400).json({
          error: 'This customer currently has Active withdrawal access.',
        });
      }
      if (!canModifyExistingRestriction(actor, existing)) {
        return res.status(403).json({
          error:
            'Forbidden: Only the Main Admin or the administrator who placed this restriction can restore withdrawal access.',
        });
      }

      const resolutionNote = String(req.body?.resolutionNote ?? '').trim().slice(0, 500);
      const now = new Date().toISOString();

      const nextRecord: WithdrawalRestrictionRecord = {
        ...existing,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        status: 'ACTIVE',
        updatedByUserId: actor.id,
        updatedByEmail: actor.email,
        updatedAt: now,
        restoredByUserId: actor.id,
        restoredByEmail: actor.email,
        restoredByRole: actor.role,
        restoredAt: now,
        resolutionNote: resolutionNote || 'Review completed and withdrawal access restored.',
      };

      const historyEntry: WithdrawalRestrictionHistoryRecord = {
        id: generateId('wrh'),
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        action: 'RESTORED',
        previousStatus: 'RESTRICTED',
        newStatus: 'ACTIVE',
        restrictionType: existing.restrictionType,
        reason: existing.reason,
        disclaimerMessage: existing.disclaimerMessage,
        resolutionNote: nextRecord.resolutionNote,
        restrictedByUserId: existing.restrictedByUserId,
        restrictedByEmail: existing.restrictedByEmail,
        restrictedByRole: existing.restrictedByRole,
        restrictedAt: existing.restrictedAt,
        restoredByUserId: actor.id,
        restoredByEmail: actor.email,
        restoredByRole: actor.role,
        restoredAt: now,
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: actor.role,
        createdAt: now,
      };

      await persistWithdrawalRestrictionToSql(nextRecord, historyEntry);

      pushNotification(store, {
        userId: target.id,
        category: 'WITHDRAWAL',
        title: 'Withdrawal Access Restored',
        message:
          'Your account review has been completed and your STRIKEBET withdrawal access has been restored.',
      });

      await persistAuditLogToSql(
        store,
        actor,
        'WITHDRAWAL_ACCESS_RESTORED',
        'WITHDRAWAL_RESTRICTION',
        target.id,
        `Restored withdrawal access for ${target.email} (${target.accountId})${
          resolutionNote ? ` · Resolution: ${resolutionNote}` : ''
        }`
      );

      res.json({
        ok: true,
        restriction: nextRecord,
        historyEntry,
        message: `Withdrawal access restored for ${target.email}.`,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/admin/withdrawal-restrictions/history',
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      const store = await refreshAdminStoreFromSql();
      const { history } = await refreshWithdrawalRestrictionsFromSql();
      const actor = req.authUser!;
      const emailFilter = String(req.query.email ?? '').trim().toLowerCase();
      const actionFilter = String(req.query.action ?? 'ALL').toUpperCase();

      const allowedUserIds =
        actor.role === 'ADMIN'
          ? null
          : new Set(
              store.users
                .filter((u) => canManageCustomerForRestriction(actor, u))
                .map((u) => u.id)
            );

      const filtered = history
        .filter((h) => {
          if (allowedUserIds !== null && !allowedUserIds.has(h.userId)) return false;
          if (actionFilter !== 'ALL' && h.action !== actionFilter) return false;
          if (emailFilter) {
            const matchEmail = h.userEmail.toLowerCase().includes(emailFilter);
            const matchAdmin =
              (h.actorEmail || '').toLowerCase().includes(emailFilter) ||
              (h.restrictedByEmail || '').toLowerCase().includes(emailFilter) ||
              (h.restoredByEmail || '').toLowerCase().includes(emailFilter);
            const matchAccount = (h.userAccountId || '').toLowerCase().includes(emailFilter);
            if (!matchEmail && !matchAdmin && !matchAccount) return false;
          }
          return true;
        })
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      res.json({
        history: filtered.slice(0, 300),
        scope: actor.role === 'ADMIN' ? 'PLATFORM_ALL' : 'SUB_ADMIN_ASSIGNED',
      });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/admin/bets', requireAuth, requireAdminPermission('MANAGE_BETS'), async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
    const search = String(req.query.search ?? '').trim().toLowerCase();
    const statusFilter = String(req.query.status ?? 'ALL').toUpperCase();
    const betTypeFilter = String(req.query.betType ?? 'ALL').toUpperCase();

    const scopedBets = store.bets
      .filter((b) => allowedUserIds === null || allowedUserIds.has(b.userId))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const enrichedAll = scopedBets.map((b) => {
      const u = store.users.find((x) => x.id === b.userId);
      return {
        ...enrichBetWithLiveFixtures(store, b),
        userEmail: u?.email ?? 'Unknown',
        userAccountId: u?.accountId ?? '',
        userName: u?.fullName ?? 'Unknown Customer',
      };
    });

    const unsettledLiabilityPesewas = enrichedAll
      .filter((b) => b.status === 'PENDING')
      .reduce((sum, b) => sum + toPesewas(b.potentialWinGhs), 0);
    const totalOpenStakePesewas = enrichedAll
      .filter((b) => b.status === 'PENDING')
      .reduce((sum, b) => sum + toPesewas(b.stakeGhs), 0);
    const totalStakesPesewas = enrichedAll
      .filter((b) => b.status !== 'VOID' && b.status !== 'CANCELLED')
      .reduce((sum, b) => sum + toPesewas(b.stakeGhs), 0);
    const totalPayoutsPesewas = enrichedAll
      .filter((b) => b.status === 'WON' || b.status === 'CASHED_OUT')
      .reduce(
        (sum, b) =>
          sum +
          toPesewas(
            b.actualPayoutGhs ??
              (b.status === 'WON' ? b.potentialWinGhs : (b.cashedOutAmountGhs ?? 0))
          ),
        0
      );
    const netGamingRevenuePesewas = totalStakesPesewas - totalPayoutsPesewas;

    const summary = {
      totalBets: enrichedAll.length,
      runningCount: enrichedAll.filter((b) => b.status === 'PENDING').length,
      wonCount: enrichedAll.filter((b) => b.status === 'WON').length,
      lostCount: enrichedAll.filter((b) => b.status === 'LOST').length,
      voidCount: enrichedAll.filter((b) => b.status === 'VOID' || b.status === 'CANCELLED').length,
      cashedOutCount: enrichedAll.filter((b) => b.status === 'CASHED_OUT').length,
      settlementFailuresCount: enrichedAll.filter((b) => Boolean(b.settlementError)).length,
      unsettledLiabilityGhs: fromPesewas(unsettledLiabilityPesewas),
      openStakeGhs: fromPesewas(totalOpenStakePesewas),
      totalStakesGhs: fromPesewas(totalStakesPesewas),
      totalPayoutsGhs: fromPesewas(totalPayoutsPesewas),
      netGamingRevenueGhs: fromPesewas(netGamingRevenuePesewas),
    };

    let filtered = enrichedAll;
    if (statusFilter !== 'ALL') {
      if (statusFilter === 'VOID') {
        filtered = filtered.filter((b) => b.status === 'VOID' || b.status === 'CANCELLED');
      } else if (statusFilter === 'FAILED') {
        filtered = filtered.filter((b) => Boolean(b.settlementError));
      } else {
        filtered = filtered.filter((b) => b.status === statusFilter);
      }
    }
    if (betTypeFilter === 'SINGLE' || betTypeFilter === 'MULTIPLE' || betTypeFilter === 'SYSTEM') {
      filtered = filtered.filter((b) => b.betType === betTypeFilter);
    }
    if (search) {
      filtered = filtered.filter(
        (b) =>
          b.reference.toLowerCase().includes(search) ||
          b.id.toLowerCase().includes(search) ||
          (b.bookingCode ?? '').toLowerCase().includes(search) ||
          b.userEmail.toLowerCase().includes(search) ||
          b.userAccountId.toLowerCase().includes(search) ||
          b.userName.toLowerCase().includes(search)
      );
    }

    const sqlOverview = await loadSqlAdminBetOverviewData().catch(() => ({
      cashoutTransactions: [],
      betAuditLogs: [],
    }));

    const scopedBetIds = new Set(scopedBets.map((b) => b.id));
    const cashoutHistory = sqlOverview.cashoutTransactions
      .filter((c) => allowedUserIds === null || scopedBetIds.has(c.betId))
      .map((c) => {
        const b = store.bets.find((x) => x.id === c.betId);
        const u = store.users.find((x) => x.id === c.userId);
        return {
          ...c,
          betReference: b?.reference ?? c.betId,
          userEmail: u?.email ?? 'Unknown',
        };
      });

    const betAuditLogsList = sqlOverview.betAuditLogs
      .filter((a) => allowedUserIds === null || scopedBetIds.has(a.betId))
      .map((a) => {
        const b = store.bets.find((x) => x.id === a.betId);
        return {
          ...a,
          betReference: b?.reference ?? a.betId,
        };
      });

    res.json({
      bets: filtered,
      summary,
      cashoutHistory,
      betAuditLogs: betAuditLogsList,
      settlementFailures: enrichedAll.filter((b) => Boolean(b.settlementError)),
    });
  } catch (err) {
    next(err);
  }
});

function sanitizeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  // Guard against spreadsheet formula injection (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

app.get(
  '/api/admin/bets/export',
  requireAuth,
  requireAdminPermission('MANAGE_BETS'),
  async (req: AuthedRequest, res, next) => {
    try {
      const store = getStore();
      const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
      const search = String(req.query.search ?? '').trim().toLowerCase();
      const statusFilter = String(req.query.status ?? 'ALL').toUpperCase();
      const betTypeFilter = String(req.query.betType ?? 'ALL').toUpperCase();

      let rows = store.bets
        .filter((b) => allowedUserIds === null || allowedUserIds.has(b.userId))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map((b) => {
          const u = store.users.find((x) => x.id === b.userId);
          return {
            ...enrichBetWithLiveFixtures(store, b),
            userEmail: u?.email ?? 'Unknown',
            userAccountId: u?.accountId ?? '',
            userName: u?.fullName ?? 'Unknown Customer',
          };
        });

      if (statusFilter !== 'ALL') {
        if (statusFilter === 'VOID') {
          rows = rows.filter((b) => b.status === 'VOID' || b.status === 'CANCELLED');
        } else if (statusFilter === 'FAILED') {
          rows = rows.filter((b) => Boolean(b.settlementError));
        } else {
          rows = rows.filter((b) => b.status === statusFilter);
        }
      }
      if (betTypeFilter === 'SINGLE' || betTypeFilter === 'MULTIPLE' || betTypeFilter === 'SYSTEM') {
        rows = rows.filter((b) => b.betType === betTypeFilter);
      }
      if (search) {
        rows = rows.filter(
          (b) =>
            b.reference.toLowerCase().includes(search) ||
            b.id.toLowerCase().includes(search) ||
            (b.bookingCode ?? '').toLowerCase().includes(search) ||
            b.userEmail.toLowerCase().includes(search) ||
            b.userAccountId.toLowerCase().includes(search) ||
            b.userName.toLowerCase().includes(search)
        );
      }

      const header = [
        'Ticket Reference',
        'Booking Code',
        'Customer Name',
        'Customer Email',
        'Account ID',
        'Bet Type',
        'System Type',
        'Selections Count',
        'Stake (GHS)',
        'Total Odds',
        'Potential Payout (GHS)',
        'Actual Payout (GHS)',
        'Net Profit (GHS)',
        'Status',
        'Placed At',
        'Settled At',
        'Matches Summary',
      ];

      const csvLines = [
        header.map(sanitizeCsvCell).join(','),
        ...rows.map((b) => {
          const payout =
            b.status === 'PENDING'
              ? 0
              : (b.actualPayoutGhs ??
                (b.status === 'WON'
                  ? b.potentialWinGhs
                  : b.status === 'CASHED_OUT'
                    ? (b.cashedOutAmountGhs ?? 0)
                    : b.status === 'VOID' || b.status === 'CANCELLED'
                      ? b.stakeGhs
                      : 0));
          const profit =
            b.status === 'PENDING'
              ? 0
              : (b.profitGhs ?? Number((payout - b.stakeGhs).toFixed(2)));
          const matchesSummary = b.selections
            .map((s) => `${s.matchLabel} [${s.marketLabel}: ${s.selectionLabel} @${s.oddsTaken.toFixed(2)}]`)
            .join(' | ');
          return [
            b.reference,
            b.bookingCode ?? '',
            b.userName,
            b.userEmail,
            b.userAccountId,
            b.betType,
            b.systemType ?? '',
            b.selections.length,
            b.stakeGhs.toFixed(2),
            b.combinedOdds.toFixed(2),
            b.potentialWinGhs.toFixed(2),
            payout.toFixed(2),
            profit.toFixed(2),
            b.status,
            b.createdAt,
            b.settledAt ?? '',
            matchesSummary,
          ]
            .map(sanitizeCsvCell)
            .join(',');
        }),
      ];

      const dateTag = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="strikebet-bets-${dateTag}.csv"`
      );
      res.send(csvLines.join('\n'));
    } catch (err) {
      next(err);
    }
  }
);

app.get(
  '/api/admin/bets/:id/details',
  requireAuth,
  requireAdminPermission('MANAGE_BETS'),
  async (req: AuthedRequest, res, next) => {
    try {
      const store = getStore();
      const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
      const bet = store.bets.find((b) => b.id === req.params.id);
      if (!bet) return res.status(404).json({ error: 'Bet not found.' });
      if (allowedUserIds !== null && !allowedUserIds.has(bet.userId)) {
        return res.status(403).json({ error: 'This bet is outside your assigned customer network.' });
      }
      const user = store.users.find((u) => u.id === bet.userId);
      const sqlDetails = await loadSqlBetDetailsForAdmin(bet.id);
      res.json({
        bet: {
          ...enrichBetWithLiveFixtures(store, bet),
          userEmail: user?.email ?? 'Unknown',
          userAccountId: user?.accountId ?? '',
          userName: user?.fullName ?? 'Unknown Customer',
        },
        ...sqlDetails,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/bets/:id/settle',
  requireAuth,
  requireMainAdminFinancial,
  async (req: AuthedRequest, res, next) => {
    try {
      const store = getStore();
      const bet = store.bets.find((b) => b.id === req.params.id);
      if (!bet) return res.status(404).json({ error: 'Bet not found.' });
      const outcome = String(req.body?.outcome ?? '').toUpperCase();
      if (outcome !== 'WON' && outcome !== 'LOST' && outcome !== 'VOID' && outcome !== 'CANCELLED') {
        return res.status(400).json({ error: 'Outcome must be WON, LOST, VOID, or CANCELLED.' });
      }
      if (bet.status !== 'PENDING') {
        const betOwner = store.users.find((u) => u.id === bet.userId);
        void raiseFinancialSecurityAlert(store, {
          alertType: 'DUPLICATE_PAYOUT_ATTEMPT',
          severity: 'HIGH',
          userId: bet.userId,
          userEmail: betOwner?.email ?? null,
          actorUserId: req.authUser!.id,
          actorEmail: req.authUser!.email,
          relatedEntityId: bet.id,
          title: 'Duplicate Bet Settlement Blocked',
          details: `${req.authUser!.email} attempted to settle already-${bet.status} ticket ${bet.reference} as ${outcome}.`,
          metadata: { betId: bet.id, reference: bet.reference, currentStatus: bet.status, attemptedOutcome: outcome },
        });
        return res.status(409).json({
          code: 'ALREADY_SETTLED',
          error: 'Bet is already settled. Use audited manual correction to dispute or adjust.',
        });
      }
      const reason = String(req.body?.reason ?? '').trim();
      const auditReason = reason || `Manual settlement (${outcome}) by ${req.authUser!.email}`;

      const settled = await settleBetOutcome(
        store,
        bet,
        outcome as 'WON' | 'LOST' | 'VOID' | 'CANCELLED',
        req.authUser!,
        auditReason
      );
      if (settled.alreadySettled) {
        return res.status(409).json({
          code: 'ALREADY_SETTLED',
          error: 'Bet was already settled. Duplicate payout prevented.',
          wallet: settled.wallet,
          creditedGhs: 0,
        });
      }
      res.json({
        bet: enrichBetWithLiveFixtures(store, settled.bet),
        wallet: settled.wallet,
        creditedGhs: settled.creditedGhs,
        payoutTransaction: settled.payoutTransaction ?? null,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/bets/:id/correct',
  requireAuth,
  requireMainAdminFinancial,
  async (req: AuthedRequest, res, next) => {
    try {
      const store = getStore();
      const actor = req.authUser!;
      const bet = store.bets.find((b) => b.id === req.params.id);
      if (!bet) return res.status(404).json({ error: 'Bet not found.' });

      const newOutcome = String(req.body?.outcome ?? '').toUpperCase();
      const reason = String(req.body?.reason ?? '').trim();
      if (newOutcome !== 'WON' && newOutcome !== 'LOST' && newOutcome !== 'VOID') {
        return res.status(400).json({ error: 'Correction outcome must be WON, LOST, or VOID.' });
      }
      if (reason.length < 5) {
        return res.status(400).json({
          error: 'An audit reason (minimum 5 characters) is strictly required for manual settlement corrections.',
        });
      }

      if (bet.status === 'PENDING') {
        const settled = await settleBetOutcome(store, bet, newOutcome, actor, reason);
        return res.json({
          bet: enrichBetWithLiveFixtures(store, settled.bet),
          wallet: settled.wallet,
          deltaGhs: settled.creditedGhs,
        });
      }

      if (!acquireBetLock(bet.id)) {
        return res.status(409).json({ error: 'Ticket is currently locked for another operation.' });
      }

      try {
        const previousStatus = bet.status;
        const previousPayoutPesewas = toPesewas(
          bet.actualPayoutGhs !== undefined
            ? bet.actualPayoutGhs
            : bet.status === 'WON'
              ? bet.potentialWinGhs
              : bet.status === 'CASHED_OUT'
                ? (bet.cashedOutAmountGhs ?? 0)
                : bet.status === 'VOID' || bet.status === 'CANCELLED'
                  ? bet.stakeGhs
                  : 0
        );

        const targetPayoutPesewas =
          newOutcome === 'WON'
            ? toPesewas(bet.potentialWinGhs)
            : newOutcome === 'VOID'
              ? toPesewas(bet.stakeGhs)
              : 0;

        const deltaPesewas = targetPayoutPesewas - previousPayoutPesewas;
        const deltaGhs = fromPesewas(deltaPesewas);
        const beforeState = {
          status: previousStatus,
          actualPayoutGhs: fromPesewas(previousPayoutPesewas),
          voidReason: bet.voidReason ?? null,
        };

        const targetUser = store.users.find((u) => u.id === bet.userId);
        let wallet = getOrCreateWallet(store, bet.userId);
        let ledgerTx: LedgerTransaction | null = null;

        if (deltaPesewas !== 0) {
          const adj = await adjustWalletAtomicallyToSql({
            action: 'REVERSAL',
            targetUserId: bet.userId,
            targetEmail: targetUser?.email ?? '',
            targetRole: targetUser?.role ?? 'USER',
            targetName: targetUser?.fullName ?? 'Customer',
            targetAccountId: targetUser?.accountId ?? '',
            amountGhs: fromPesewas(Math.abs(deltaPesewas)),
            reversalDirection: deltaPesewas > 0 ? 'CREDIT' : 'DEBIT',
            reason: `Settlement correction (${previousStatus} -> ${newOutcome}) · ${bet.reference}: ${reason}`,
            adminUserId: actor.id,
            adminEmail: actor.email,
            adminName: actor.fullName,
            relatedBetId: bet.id,
            idempotencyKey: `correct:${bet.id}:${Date.now()}`,
          });
          if (!adj.ok) {
            return res.status(400).json({
              code: adj.code ?? 'CORRECTION_WALLET_ERROR',
              error: adj.error || 'Unable to apply settlement correction wallet adjustment.',
            });
          }
          wallet = adj.wallet ?? wallet;
          ledgerTx = adj.tx;
        }

        const settledAt = new Date().toISOString();
        bet.status = newOutcome;
        bet.settledAt = settledAt;
        bet.actualPayoutGhs = fromPesewas(targetPayoutPesewas);
        bet.profitGhs = fromPesewas(calculateProfitPesewas(targetPayoutPesewas, toPesewas(bet.stakeGhs)));
        bet.voidReason = newOutcome === 'VOID' ? reason : null;
        bet.settlementError = null;
        bet.selections = bet.selections.map((s) => ({
          ...s,
          status: newOutcome,
          voidReason: newOutcome === 'VOID' ? reason : null,
          settledAt,
        }));

        const historyEntry = recordBetHistory(store, bet, bet.actualPayoutGhs);
        pushAuditLog(
          store,
          actor,
          'BET_MANUAL_CORRECTION',
          'BET',
          bet.id,
          `${bet.reference} corrected ${previousStatus} -> ${newOutcome} · Wallet delta GHS ${deltaGhs.toFixed(2)} · Reason: ${reason}`
        );

        await persistSettledBetToSql(bet, wallet, ledgerTx, historyEntry);
        await recordBetStatusAndAudit({
          bet,
          previousStatus,
          newStatus: newOutcome,
          actor,
          action: 'BET_MANUAL_CORRECTION',
          reason,
          beforeState,
          afterState: {
            status: newOutcome,
            actualPayoutGhs: bet.actualPayoutGhs,
            profitGhs: bet.profitGhs,
            deltaGhs,
          },
          metadata: { deltaPesewas },
        });

        res.json({
          bet: enrichBetWithLiveFixtures(store, bet),
          wallet,
          deltaGhs,
          reversalTransaction: ledgerTx,
        });
      } finally {
        releaseBetLock(bet.id);
      }
    } catch (err) {
      next(err);
    }
  }
);

// Main Admin only: officially settle a match fixture and trigger atomic idempotent settlement for all open bets on it
app.post(
  '/api/admin/fixtures/:id/settle',
  requireAuth,
  requireMainAdminFinancial,
  async (req: AuthedRequest, res, next) => {
    try {
      const store = getStore();
      const actor = req.authUser!;
      const fixture = store.fixtures.find((f) => f.id === req.params.id);
      if (!fixture) {
        return res.status(404).json({ error: 'Fixture not found.' });
      }
      const nextStatus = String(req.body?.status ?? 'FT').trim().toUpperCase();
      if (nextStatus !== 'FT' && nextStatus !== 'CANCELLED' && nextStatus !== 'POSTPONED') {
        return res.status(400).json({ error: 'Official settlement status must be FT, CANCELLED, or POSTPONED.' });
      }
      const homeScore = Number(req.body?.homeScore ?? fixture.homeScore ?? 0);
      const awayScore = Number(req.body?.awayScore ?? fixture.awayScore ?? 0);
      if (nextStatus === 'FT' && (!Number.isInteger(homeScore) || !Number.isInteger(awayScore) || homeScore < 0 || awayScore < 0)) {
        return res.status(400).json({ error: 'Valid non-negative integer homeScore and awayScore are required for FT settlement.' });
      }

      fixture.status = nextStatus as FixtureStatus;
      if (nextStatus === 'FT') {
        fixture.homeScore = homeScore;
        fixture.awayScore = awayScore;
        fixture.minute = 90;
      }
      fixture.updatedAt = new Date().toISOString();

      const homeTeamName = store.teams.find((t) => t.id === fixture.homeTeamId)?.name ?? fixture.homeTeamId;
      const awayTeamName = store.teams.find((t) => t.id === fixture.awayTeamId)?.name ?? fixture.awayTeamId;
      await upsertSqlMatchResult({
        fixtureId: fixture.id,
        externalId: fixture.externalId ?? null,
        provider: fixture.provider,
        homeTeam: homeTeamName,
        awayTeam: awayTeamName,
        homeScore: fixture.homeScore ?? 0,
        awayScore: fixture.awayScore ?? 0,
        matchStatus: nextStatus,
        statusDetail: String(req.body?.reason ?? '').trim() || `Official result verified by ${actor.email}`,
      });

      const summary = await evaluatePendingBetsForFixture(store, fixture, actor);
      await persistAuditLogToSql(
        store,
        actor,
        'FIXTURE_OFFICIAL_SETTLEMENT',
        'FIXTURE',
        fixture.id,
        `Settled fixture ${fixture.id} (${nextStatus} ${fixture.homeScore}-${fixture.awayScore}) · ${summary.settledBetsCount} bet(s) settled (Won: ${summary.wonBetsCount}, Lost: ${summary.lostBetsCount}, Void: ${summary.voidBetsCount}) · Credited GHS ${summary.totalCreditedGhs.toFixed(2)}`
      );
      persistStore();

      res.json({
        fixture,
        settlementSummary: summary,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ---------- ADMIN & SUB-ADMIN PUBLISHED GAMES STUDIO ----------
function makeShortCode(name: string, maxLen = 3): string {
  const cleaned = name.replace(/[^a-zA-Z0-9\s]/g, '').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, maxLen)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }
  return cleaned.slice(0, maxLen).toUpperCase() || 'SB';
}

function serializePublishedGame(
  store: ReturnType<typeof getStore>,
  fixture: FixtureRecord,
  viewer: UserRecord
) {
  const league = store.leagues.find((l) => l.id === fixture.leagueId);
  const home = store.teams.find((t) => t.id === fixture.homeTeamId);
  const away = store.teams.find((t) => t.id === fixture.awayTeamId);
  const pendingBetsCount = store.bets.filter(
    (b) => b.status === 'PENDING' && b.selections.some((s) => s.fixtureId === fixture.id)
  ).length;
  const isMainAdmin = viewer.role === 'ADMIN' || isOwnerUser(viewer);
  return {
    id: fixture.id,
    leagueName: league?.name ?? 'STRIKEBET League',
    leagueCountry: league?.country ?? 'Ghana',
    homeTeamName: home?.name ?? 'Home Team',
    awayTeamName: away?.name ?? 'Away Team',
    kickoffAt: fixture.kickoffAt,
    status: fixture.status,
    minute: fixture.minute,
    homeScore: fixture.homeScore,
    awayScore: fixture.awayScore,
    popular: fixture.popular,
    venue: fixture.venue,
    publishedByUserId: fixture.publishedByUserId ?? null,
    publishedByEmail: fixture.publishedByEmail ?? null,
    publishedByRole: fixture.publishedByRole ?? null,
    canManage: isMainAdmin || fixture.publishedByUserId === viewer.id,
    pendingBetsCount,
    customOdds: fixture.customOdds ?? null,
    goalSchedule: fixture.goalSchedule ?? null,
    updatedAt: fixture.updatedAt,
  };
}

app.get(
  '/api/admin/published-games',
  requireAuth,
  requireSubAdminOrAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      await refreshPublishedGamesFromSql(true);
      const store = getStore();
      await syncScheduledPublishedGames(store);
      const games = store.fixtures
        .filter((f) => f.provider === 'ADMIN_PUBLISHED')
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .map((f) => serializePublishedGame(store, f, req.authUser!));
      res.json({ games });
    } catch (err) {
      next(err);
    }
  }
);

app.post(
  '/api/admin/published-games',
  requireAuth,
  requireSubAdminOrAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      await refreshPublishedGamesFromSql(true);
      const store = getStore();
      const actor = req.authUser!;

      const leagueName = String(req.body?.leagueName ?? '').trim().slice(0, 60);
      const leagueCountry = String(req.body?.leagueCountry ?? 'Ghana').trim().slice(0, 40) || 'Ghana';
      const homeTeamName = String(req.body?.homeTeamName ?? '').trim().slice(0, 50);
      const awayTeamName = String(req.body?.awayTeamName ?? '').trim().slice(0, 50);
      const venue = String(req.body?.venue ?? '').trim().slice(0, 60) || 'STRIKEBET Arena';
      const rawKickoff = String(req.body?.kickoffAt ?? '').trim();
      const rawStatus = String(req.body?.status ?? 'UPCOMING').toUpperCase();
      const popular = req.body?.popular === undefined ? true : Boolean(req.body.popular);

      if (leagueName.length < 2) {
        return res.status(400).json({ error: 'League or competition name is required (at least 2 characters).' });
      }
      if (homeTeamName.length < 2 || awayTeamName.length < 2) {
        return res.status(400).json({ error: 'Both Home Team and Away Team names are required.' });
      }
      if (homeTeamName.toLowerCase() === awayTeamName.toLowerCase()) {
        return res.status(400).json({ error: 'Home Team and Away Team must be different.' });
      }

      const status: FixtureStatus =
        rawStatus === 'LIVE' ? 'LIVE' : rawStatus === 'HT' ? 'HT' : 'UPCOMING';
      let kickoffDate = rawKickoff ? new Date(rawKickoff) : new Date(Date.now() + 60 * 60_000);
      if (Number.isNaN(kickoffDate.getTime())) {
        return res.status(400).json({ error: 'Invalid kickoff date/time.' });
      }

      let goalSchedule: PublishedGoalSchedule | null = null;
      if (req.body?.goalSchedule !== undefined) {
        try {
          goalSchedule = parsePublishedGoalSchedule(req.body.goalSchedule);
        } catch (schedErr) {
          return res.status(400).json({
            error: schedErr instanceof Error ? schedErr.message : 'Invalid goal schedule.',
          });
        }
      }

      const initialMinute =
        status === 'LIVE' ? Math.max(1, Math.min(90, Math.floor(Number(req.body?.minute) || 1))) : status === 'HT' ? 45 : 0;
      if (goalSchedule?.enabled && (status === 'LIVE' || status === 'HT') && kickoffDate.getTime() > Date.now()) {
        kickoffDate = new Date(Date.now() - Math.max(1, initialMinute) * 60_000);
      }

      const parseOdd = (val: unknown, field: string, required = false): number | undefined => {
        if (val === undefined || val === null || val === '') {
          if (required) throw new Error(`${field} odd is required.`);
          return undefined;
        }
        const n = Number(val);
        if (!Number.isFinite(n) || n < 1.02 || n > 500) {
          throw new Error(`${field} odd must be between 1.02 and 500.00.`);
        }
        return Math.round(n * 100) / 100;
      };

      let customOdds: PublishedCustomOdds;
      try {
        customOdds = {
          home: parseOdd(req.body?.homeOdds, 'Home (1)', true),
          draw: parseOdd(req.body?.drawOdds, 'Draw (X)', true),
          away: parseOdd(req.body?.awayOdds, 'Away (2)', true),
          over25: parseOdd(req.body?.over25Odds, 'Over 2.5'),
          under25: parseOdd(req.body?.under25Odds, 'Under 2.5'),
          bttsYes: parseOdd(req.body?.bttsYesOdds, 'BTTS Yes'),
          bttsNo: parseOdd(req.body?.bttsNoOdds, 'BTTS No'),
        };
      } catch (oddErr) {
        return res.status(400).json({
          error: oddErr instanceof Error ? oddErr.message : 'Invalid odds value.',
        });
      }

      // Reuse or create ADMIN_PUBLISHED league
      const leagueSlug = leagueName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const leagueId = `pub-lg-${leagueSlug || generateId('lg')}`;
      let league = store.leagues.find((l) => l.id === leagueId);
      if (!league) {
        league = {
          id: leagueId,
          provider: 'ADMIN_PUBLISHED',
          name: leagueName,
          country: leagueCountry,
          category: 'FOOTBALL',
          badgeCode: makeShortCode(leagueName, 3),
          accentColor: '#DC2626',
          priority: 1,
        } satisfies LeagueRecord;
        store.leagues.unshift(league);
      }

      const upsertPubTeam = (name: string, primaryColor: string, secondaryColor: string): TeamRecord => {
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        const teamId = `pub-tm-${slug || generateId('tm')}`;
        let team = store.teams.find((t) => t.id === teamId);
        if (!team) {
          team = {
            id: teamId,
            provider: 'ADMIN_PUBLISHED',
            name,
            shortName: makeShortCode(name, 3),
            country: leagueCountry,
            primaryColor,
            secondaryColor,
            rating: 78,
            avgGoalsScored: 1.55,
            avgGoalsConceded: 1.15,
            recentForm: 'WDWLW',
          };
          store.teams.unshift(team);
        }
        return team;
      };

      const homeTeam = upsertPubTeam(homeTeamName, '#DC2626', '#111827');
      const awayTeam = upsertPubTeam(awayTeamName, '#111827', '#F59E0B');

      const now = new Date().toISOString();
      const fixture: FixtureRecord = {
        id: generateId('pubfx'),
        provider: 'ADMIN_PUBLISHED',
        leagueId: league.id,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        category: 'FOOTBALL',
        kickoffAt: kickoffDate.toISOString(),
        status,
        statusShort: status === 'LIVE' ? '1H' : status === 'HT' ? 'HT' : 'NS',
        statusLong:
          status === 'LIVE' ? 'In Play' : status === 'HT' ? 'Half Time' : 'Not Started',
        minute: initialMinute,
        homeScore: Math.max(0, Math.min(50, Math.floor(Number(req.body?.homeScore) || 0))),
        awayScore: Math.max(0, Math.min(50, Math.floor(Number(req.body?.awayScore) || 0))),
        popular,
        h2hHomeEdge: 0.04,
        venue,
        publishedByUserId: actor.id,
        publishedByEmail: actor.email,
        publishedByRole: actor.role,
        customOdds,
        goalSchedule,
        events: [],
        updatedAt: now,
      };

      store.fixtures.unshift(fixture);
      if (goalSchedule?.enabled) {
        await syncScheduledPublishedGames(store);
      }
      await persistPublishedGamesToSql();
      const scheduleSummary = goalSchedule?.enabled
        ? ` · Scheduled Goals: ${goalSchedule.plannedHomeGoals}-${goalSchedule.plannedAwayGoals} (${goalSchedule.events.map((ev) => `${ev.minute}' ${ev.team}${ev.goals > 1 ? ` x${ev.goals}` : ''}`).join(', ') || '0-0'})`
        : '';
      pushAuditLog(
        store,
        actor,
        'ADMIN_GAME_PUBLISHED',
        'FIXTURE',
        fixture.id,
        `${homeTeam.name} vs ${awayTeam.name} (${league.name}) · 1=${customOdds.home} X=${customOdds.draw} 2=${customOdds.away}${scheduleSummary}`
      );

      res.status(201).json({
        game: serializePublishedGame(store, fixture, actor),
        fixture: enrichFixture(fixture.id),
      });
    } catch (err) {
      next(err);
    }
  }
);

app.patch(
  '/api/admin/published-games/:id/result',
  requireAuth,
  requireSubAdminOrAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      await refreshPublishedGamesFromSql(true);
      const store = getStore();
      const actor = req.authUser!;
      const fixture = store.fixtures.find(
        (f) => f.id === req.params.id && f.provider === 'ADMIN_PUBLISHED'
      );
      if (!fixture) {
        return res.status(404).json({ error: 'Published game not found.' });
      }
      const isMainAdmin = actor.role === 'ADMIN' || isOwnerUser(actor);
      if (!isMainAdmin && fixture.publishedByUserId !== actor.id) {
        return res.status(403).json({
          error: 'You can only update results for games that you published.',
        });
      }

      const hasGoalScheduleUpdate = req.body?.goalSchedule !== undefined;
      if (hasGoalScheduleUpdate) {
        let parsedSchedule: PublishedGoalSchedule | null = null;
        try {
          parsedSchedule = parsePublishedGoalSchedule(req.body.goalSchedule);
        } catch (schedErr) {
          return res.status(400).json({
            error: schedErr instanceof Error ? schedErr.message : 'Invalid goal schedule.',
          });
        }
        fixture.goalSchedule = parsedSchedule;
      }

      const hasManualResultUpdate =
        req.body?.status !== undefined ||
        req.body?.homeScore !== undefined ||
        req.body?.awayScore !== undefined ||
        req.body?.minute !== undefined;

      if (hasManualResultUpdate) {
        const rawStatus = String(req.body?.status ?? fixture.status).toUpperCase();
        const allowedStatuses: FixtureStatus[] = [
          'UPCOMING',
          'LIVE',
          'HT',
          'FT',
          'POSTPONED',
          'CANCELLED',
        ];
        if (!allowedStatuses.includes(rawStatus as FixtureStatus)) {
          return res.status(400).json({ error: 'Invalid match status.' });
        }

        const homeScore = Math.floor(Number(req.body?.homeScore ?? fixture.homeScore));
        const awayScore = Math.floor(Number(req.body?.awayScore ?? fixture.awayScore));
        const minute = Math.floor(Number(req.body?.minute ?? fixture.minute));
        if (
          !Number.isFinite(homeScore) ||
          homeScore < 0 ||
          homeScore > 50 ||
          !Number.isFinite(awayScore) ||
          awayScore < 0 ||
          awayScore > 50
        ) {
          return res.status(400).json({ error: 'Scores must be whole numbers between 0 and 50.' });
        }

        fixture.status = rawStatus as FixtureStatus;
        fixture.homeScore = homeScore;
        fixture.awayScore = awayScore;
        fixture.minute =
          fixture.status === 'FT'
            ? 90
            : fixture.status === 'HT'
              ? 45
              : Math.max(0, Math.min(130, Number.isFinite(minute) ? minute : 0));
        fixture.statusShort =
          fixture.status === 'FT'
            ? 'FT'
            : fixture.status === 'HT'
              ? 'HT'
              : fixture.status === 'LIVE'
                ? 'LIVE'
                : fixture.status === 'CANCELLED'
                  ? 'CANC'
                  : 'NS';
        fixture.statusLong =
          fixture.status === 'FT'
            ? 'Match Finished'
            : fixture.status === 'HT'
              ? 'Half Time'
              : fixture.status === 'LIVE'
                ? 'In Play'
                : fixture.status === 'CANCELLED'
                  ? 'Cancelled'
                  : 'Not Started';

        if (!hasGoalScheduleUpdate && fixture.goalSchedule?.enabled) {
          fixture.goalSchedule = {
            ...fixture.goalSchedule,
            manualOverride: true,
          };
        }
      }

      fixture.updatedAt = new Date().toISOString();

      if (hasGoalScheduleUpdate && fixture.goalSchedule?.enabled && !fixture.goalSchedule.manualOverride) {
        await syncScheduledPublishedGames(store);
      }

      await persistPublishedGamesToSql();

      const settlement = await evaluatePendingBetsForFixture(store, fixture, actor);
      pushAuditLog(
        store,
        actor,
        'ADMIN_GAME_UPDATED',
        'FIXTURE',
        fixture.id,
        `Status=${fixture.status} Score=${fixture.homeScore}-${fixture.awayScore}${hasGoalScheduleUpdate && fixture.goalSchedule?.enabled ? ` · GoalSchedule=${fixture.goalSchedule.plannedHomeGoals}-${fixture.goalSchedule.plannedAwayGoals}` : ''} · Auto-settled ${settlement.settledBetsCount} bet(s) (${settlement.wonBetsCount} won, GHS ${settlement.totalCreditedGhs.toFixed(2)} credited)`
      );

      res.json({
        game: serializePublishedGame(store, fixture, actor),
        ...settlement,
      });
    } catch (err) {
      next(err);
    }
  }
);

app.delete(
  '/api/admin/published-games/:id',
  requireAuth,
  requireSubAdminOrAdmin,
  async (req: AuthedRequest, res, next) => {
    try {
      await refreshPublishedGamesFromSql(true);
      const store = getStore();
      const actor = req.authUser!;
      const idx = store.fixtures.findIndex(
        (f) => f.id === req.params.id && f.provider === 'ADMIN_PUBLISHED'
      );
      if (idx < 0) {
        return res.status(404).json({ error: 'Published game not found.' });
      }
      const fixture = store.fixtures[idx];
      const isMainAdmin = actor.role === 'ADMIN' || isOwnerUser(actor);
      if (!isMainAdmin && fixture.publishedByUserId !== actor.id) {
        return res.status(403).json({
          error: 'You can only delete games that you published.',
        });
      }
      const activePendingCount = store.bets.filter(
        (b) => b.status === 'PENDING' && b.selections.some((s) => s.fixtureId === fixture.id)
      ).length;
      if (activePendingCount > 0) {
        return res.status(409).json({
          error: `Cannot delete this game while ${activePendingCount} active bet(s) are still pending. Set the final score (FT) or cancel the match first.`,
        });
      }

      store.fixtures.splice(idx, 1);
      await persistPublishedGamesToSql();
      pushAuditLog(
        store,
        actor,
        'ADMIN_GAME_DELETED',
        'FIXTURE',
        fixture.id,
        `Deleted published game ${fixture.id}`
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

app.get('/api/admin/odds-config', requireAuth, requireAdmin, (_req, res) => {
  const store = getStore();
  res.json({
    markets: store.markets,
    globalMarginPercent: store.settings.globalMarginPercent,
    useIndependentOdds: store.settings.useIndependentOdds,
  });
});

app.put('/api/admin/odds-config', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const store = getStore();
  if (typeof req.body?.useIndependentOdds === 'boolean') {
    store.settings.useIndependentOdds = req.body.useIndependentOdds;
  }
  if (typeof req.body?.globalMarginPercent === 'number') {
    store.settings.globalMarginPercent = Math.max(0, Math.min(20, req.body.globalMarginPercent));
  }
  if (Array.isArray(req.body?.markets)) {
    for (const incoming of req.body.markets) {
      const m = store.markets.find((x) => x.key === incoming.key);
      if (!m) continue;
      if (typeof incoming.enabled === 'boolean') m.enabled = incoming.enabled;
      if (typeof incoming.marginPercent === 'number') {
        m.marginPercent = Math.max(0, Math.min(25, incoming.marginPercent));
      }
      if (typeof incoming.minOdds === 'number') m.minOdds = Math.max(1.01, incoming.minOdds);
      if (typeof incoming.maxOdds === 'number') m.maxOdds = Math.max(m.minOdds + 0.1, incoming.maxOdds);
    }
  }
  pushAuditLog(store, req.authUser!, 'ODDS_CONFIG_UPDATED', 'SETTINGS', 'odds', 'Updated market availability/margins');
  persistStore();
  res.json({ markets: store.markets, settings: store.settings });
});

app.put('/api/admin/fixtures/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const store = getStore();
  const fixture = store.fixtures.find((f) => f.id === req.params.id);
  if (!fixture) return res.status(404).json({ error: 'Fixture not found.' });
  if (req.body?.status) fixture.status = req.body.status;
  if (typeof req.body?.homeScore === 'number') fixture.homeScore = Math.max(0, Math.floor(req.body.homeScore));
  if (typeof req.body?.awayScore === 'number') fixture.awayScore = Math.max(0, Math.floor(req.body.awayScore));
  if (typeof req.body?.minute === 'number') fixture.minute = Math.max(0, Math.min(120, Math.floor(req.body.minute)));
  fixture.updatedAt = new Date().toISOString();
  pushAuditLog(store, req.authUser!, 'FIXTURE_UPDATED', 'FIXTURE', fixture.id, `${fixture.status} ${fixture.homeScore}-${fixture.awayScore} (${fixture.minute}')`);
  persistStore();
  res.json({ fixture: enrichFixture(fixture.id) });
});

app.put('/api/admin/gateways/:code', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const store = getStore();
  const code = req.params.code.toUpperCase() as PaymentProviderCode;
  const provider = store.paymentProviders.find((p) => p.code === code);
  if (!provider) return res.status(404).json({ error: 'Payment gateway not found.' });
  if (typeof req.body?.enabled === 'boolean') provider.enabled = req.body.enabled;
  if (req.body?.mode === 'SANDBOX' || req.body?.mode === 'LIVE') provider.mode = req.body.mode;
  if (typeof req.body?.minDepositGhs === 'number') provider.minDepositGhs = Math.max(1, req.body.minDepositGhs);
  if (typeof req.body?.maxDepositGhs === 'number') provider.maxDepositGhs = Math.max(provider.minDepositGhs, req.body.maxDepositGhs);
  pushAuditLog(store, req.authUser!, 'GATEWAY_UPDATED', 'PAYMENT_PROVIDER', code, `enabled=${provider.enabled}, mode=${provider.mode}`);
  persistStore();
  res.json({ provider: { ...provider, configured: isProviderConfigured(provider) } });
});

app.put('/api/admin/api-providers', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const store = getStore();
  const code = String(req.body?.activeProvider ?? '').toUpperCase() as FootballProviderCode;
  if (code !== 'HIGHLIGHTLY' && code !== 'API_FOOTBALL') {
    return res.status(400).json({ error: 'Provider must be HIGHLIGHTLY or API_FOOTBALL.' });
  }
  store.settings.activeFootballProvider = code;
  pushAuditLog(store, req.authUser!, 'FOOTBALL_PROVIDER_SWITCHED', 'SETTINGS', code, `Active provider set to ${code}`);
  persistStore();
  res.json({
    activeProvider: store.settings.activeFootballProvider,
    providers: getFootballProviderStatuses(),
  });
});

app.post('/api/admin/api-providers/sync', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const provider = (req.body?.provider || store.settings.activeFootballProvider) as FootballProviderCode;
    const result = await syncFootballFixturesFromProvider(provider, store);
    pushAuditLog(store, req.authUser!, 'FOOTBALL_PROVIDER_SYNC', 'API_PROVIDER', provider, result.message);
    persistStore();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/webhooks', requireAuth, requireAdmin, (_req, res) => {
  const store = getStore();
  res.json({ events: store.webhookEvents.slice(0, 100) });
});

app.get('/api/admin/sub-admins', requireAuth, requireAdminPermission('VIEW_COMMISSIONS'), async (req: AuthedRequest, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const isOwner = req.authUser!.role === 'ADMIN';
    const { platformPct, agentPct } = getCommissionSplit(store);
    const sourceList = isOwner
      ? store.subAdmins
      : store.subAdmins.filter((s) => s.userId === req.authUser!.id);
    const list = sourceList
      .map((sa) => buildSubAdminSalesRow(store, sa, platformPct, agentPct))
      .sort((a, b) => b.salesGhs - a.salesGhs || b.referredUsersCount - a.referredUsersCount);
    const commissions = isOwner
      ? store.commissions.slice(0, 100)
      : store.commissions
          .filter(
            (c) =>
              c.subAdminId === req.authUser!.id &&
              Date.parse(c.createdAt) >= getSubAdminSalesResetMs(store, req.authUser!.id)
          )
          .slice(0, 100);
    const totals = {
      subAdminsCount: list.length,
      assignedUsersCount: list.reduce((s, r) => s + r.referredUsersCount, 0),
      verifiedDepositsCount: list.reduce((s, r) => s + r.verifiedDepositsCount, 0),
      salesTodayGhs: Math.round(list.reduce((s, r) => s + r.salesTodayGhs, 0) * 100) / 100,
      sales7DaysGhs: Math.round(list.reduce((s, r) => s + r.sales7DaysGhs, 0) * 100) / 100,
      totalSalesGhs: Math.round(list.reduce((s, r) => s + r.salesGhs, 0) * 100) / 100,
      agentShareGhs: Math.round(list.reduce((s, r) => s + r.agentShareGhs, 0) * 100) / 100,
      platformShareGhs: Math.round(list.reduce((s, r) => s + r.platformShareGhs, 0) * 100) / 100,
      paidOutGhs: Math.round(list.reduce((s, r) => s + r.paidOutGhs, 0) * 100) / 100,
      outstandingGhs: Math.round(list.reduce((s, r) => s + r.outstandingGhs, 0) * 100) / 100,
    };
    res.json({ subAdmins: list, commissions, totals });
  } catch (err) {
    next(err);
  }
});

// Main Admin only: promote an existing registered user to SUB_ADMIN by entering their email/Gmail address
app.post('/api/admin/sub-admins/promote-by-email', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const rawEmail = req.body?.email;
    if (typeof rawEmail !== 'string') {
      return res.status(400).json({ error: 'Please enter a valid user email address.' });
    }
    const email = rawEmail.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || email.length > 254 || !emailRegex.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid Gmail or email address.' });
    }

    const store = getStore();
    const target = await resolveUserByEmail(email, { preferFreshSql: true });
    if (!target) {
      return res.status(404).json({
        error: `No registered account found for ${email}. Ask the user to register first.`,
      });
    }
    if (isOwnerUser(target) || target.role === 'ADMIN') {
      return res.status(400).json({
        error: `${target.email} is already a Main Admin account.`,
      });
    }

    const existingActiveSub = store.subAdmins.find(
      (s) => s.userId === target.id && s.status === 'ACTIVE'
    );
    if (target.role === 'SUB_ADMIN' && existingActiveSub) {
      return res.status(409).json({
        error: `${target.email} is already an active Sub-Admin (Code: ${existingActiveSub.referralCode}).`,
      });
    }

    const allowedPermissionSet = new Set(DEFAULT_ADMIN_PERMISSIONS);
    const parsedPermissions: string[] = Array.isArray(req.body?.permissions)
      ? Array.from(
          new Set<string>(
            req.body.permissions
              .map((p: unknown) => String(p).trim().toUpperCase())
              .filter((p: string) => allowedPermissionSet.has(p))
          )
        )
      : [...DEFAULT_ADMIN_PERMISSIONS];
    const permissions: string[] =
      parsedPermissions.length > 0 ? parsedPermissions : [...DEFAULT_ADMIN_PERMISSIONS];

    const { platformPct, agentPct } = getCommissionSplit(store);
    const now = new Date().toISOString();
    target.role = 'SUB_ADMIN';
    target.updatedAt = now;

    const existingSa = store.subAdmins.find((s) => s.userId === target.id);
    let sa: SubAdminRecord;
    if (!existingSa) {
      sa = {
        userId: target.id,
        referralCode: `SB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
        status: 'ACTIVE',
        permissions,
        platformSharePercent: platformPct,
        agentSharePercent: agentPct,
        createdAt: now,
      };
      store.subAdmins.unshift(sa);
    } else {
      existingSa.status = 'ACTIVE';
      existingSa.permissions = permissions;
      existingSa.platformSharePercent = platformPct;
      existingSa.agentSharePercent = agentPct;
      sa = existingSa;
    }

    pushNotification(store, {
      userId: target.id,
      category: 'ADMIN',
      title: 'Promoted to Sub-Admin',
      message: `The main administrator promoted your account to Sub-Admin (code ${sa.referralCode}). You can now open your Sub-Admin dashboard.`,
    });

    const wallet = getOrCreateWallet(store, target.id);
    await persistUserAndWallet(target, wallet);
    await persistSubAdminToSql(sa);
    await persistAuditLogToSql(
      store,
      req.authUser!,
      'USER_PROMOTED_SUB_ADMIN',
      'USER',
      target.id,
      `${target.email} promoted to SUB_ADMIN via email (${sa.referralCode}) · permissions: ${permissions.join(', ')}`
    );

    res.json({
      user: sanitizeUser(target),
      subAdmin: sa,
      message: `${target.fullName} (${target.email}) is now a Sub-Admin with referral code ${sa.referralCode}.`,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/sub-admins', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const fullName = String(req.body?.fullName ?? '').trim();
    const password = String(req.body?.password ?? '');
    const phone = String(req.body?.phone ?? '').trim();
    const permissions = Array.isArray(req.body?.permissions)
      ? req.body.permissions.map(String)
      : [...DEFAULT_ADMIN_PERMISSIONS];
    const { platformPct, agentPct } = getCommissionSplit(store);

    if (!fullName || !email.includes('@') || password.length < 8) {
      return res.status(400).json({ error: 'Name, valid email, and password (8+ chars) are required.' });
    }
    const existingSub = await resolveUserByEmail(email, { preferFreshSql: true });
    if (existingSub) {
      return res.status(409).json({ error: 'A user with this email already exists.' });
    }

    const now = new Date().toISOString();
    const user: UserRecord = {
      id: generateId('usr'),
      accountId: generateAccountId(),
      email,
      passwordHash: hashPassword(password),
      role: 'SUB_ADMIN',
      status: 'ACTIVE',
      fullName,
      phone,
      dateOfBirth: '1990-01-01',
      ageVerified: true,
      emailVerified: true,
      phoneVerified: false,
      kycStatus: 'VERIFIED',
      dailyDepositLimitGhs: 50000,
      dailyLossLimitGhs: 25000,
      selfExcludedUntil: null,
      referredBySubAdminId: null,
      referralCodeUsed: null,
      createdAt: now,
      updatedAt: now,
    };
    const referralCode = `SB-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const subAdmin = {
      userId: user.id,
      referralCode,
      status: 'ACTIVE' as const,
      permissions,
      platformSharePercent: platformPct,
      agentSharePercent: agentPct,
      createdAt: now,
    };

    store.users.push(user);
    const subWallet = getOrCreateWallet(store, user.id);
    store.subAdmins.unshift(subAdmin);
    await persistUserAndWallet(user, subWallet);
    await persistSubAdminToSql(subAdmin);
    await persistAuditLogToSql(
      store,
      req.authUser!,
      'SUB_ADMIN_CREATED',
      'SUB_ADMIN',
      user.id,
      `${email} · ${referralCode} (${agentPct}/${platformPct} split)`
    );

    res.status(201).json({ user: sanitizeUser(user), subAdmin });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/commissions/:id/pay', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const comm = store.commissions.find((c) => c.id === req.params.id);
    if (!comm) return res.status(404).json({ error: 'Commission record not found.' });
    comm.status = 'PAID';
    await persistCommissionToSql(comm);
    await persistAuditLogToSql(
      store,
      req.authUser!,
      'COMMISSION_PAID',
      'COMMISSION',
      comm.id,
      `Paid GHS ${comm.agentShareGhs}`
    );
    res.json({ commission: comm });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/sub-admins/:userId/settle-commissions', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const accrued = store.commissions.filter(
      (c) => c.subAdminId === req.params.userId && c.status === 'ACCRUED'
    );
    if (accrued.length === 0) {
      return res.status(400).json({ error: 'No outstanding accrued commissions to pay out.' });
    }
    let totalPaid = 0;
    for (const c of accrued) {
      c.status = 'PAID';
      totalPaid += c.agentShareGhs;
      await persistCommissionToSql(c);
    }
    totalPaid = Math.round(totalPaid * 100) / 100;
    pushNotification(store, {
      userId: req.params.userId,
      category: 'ADMIN',
      title: 'Commissions Paid Out',
      message: `GHS ${totalPaid.toFixed(2)} in sub-admin commissions marked settled by the owner.`,
    });
    await persistAuditLogToSql(
      store,
      req.authUser!,
      'SUB_ADMIN_COMMISSIONS_SETTLED',
      'SUB_ADMIN',
      req.params.userId,
      `Marked ${accrued.length} records PAID totaling GHS ${totalPaid}`
    );
    res.json({ settledCount: accrued.length, totalPaidGhs: totalPaid });
  } catch (err) {
    next(err);
  }
});

app.put('/api/admin/sub-admins/:userId/status', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const targetUserId = String(req.params.userId ?? '').trim();
    const user =
      (await resolveUserById(targetUserId, { preferFreshSql: true })) ??
      store.users.find((u) => u.id === targetUserId) ??
      null;
    const sub = store.subAdmins.find((s) => s.userId === targetUserId);
    if (!sub || !user) return res.status(404).json({ error: 'Sub-admin not found.' });
    if (isOwnerUser(user)) {
      return res.status(403).json({ error: 'The website owner cannot be suspended.' });
    }
    const status = req.body?.status === 'SUSPENDED' ? 'SUSPENDED' : 'ACTIVE';
    sub.status = status;
    user.status = status;
    if (status === 'ACTIVE' && user.role === 'USER') {
      user.role = 'SUB_ADMIN';
    }
    user.updatedAt = new Date().toISOString();
    if (Array.isArray(req.body?.permissions)) {
      sub.permissions = req.body.permissions.map((p: unknown) => String(p).toUpperCase()).filter(Boolean);
    }
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    await persistSubAdminToSql(sub);
    await persistAuditLogToSql(
      store,
      req.authUser!,
      'SUB_ADMIN_STATUS',
      'SUB_ADMIN',
      user.id,
      `Status set to ${status}`
    );
    res.json({ subAdmin: sub });
  } catch (err) {
    next(err);
  }
});

app.post('/api/admin/promotions', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const store = getStore();
  const title = String(req.body?.title ?? '').trim();
  const subtitle = String(req.body?.subtitle ?? '').trim();
  const description = String(req.body?.description ?? '').trim();
  const code = String(req.body?.code ?? '').trim().toUpperCase();
  const minStakeGhs = Math.max(1, Number(req.body?.minStakeGhs ?? 5));
  if (!title || !code) return res.status(400).json({ error: 'Title and promo code are required.' });
  const promo = {
    id: generateId('promo'),
    title,
    subtitle: subtitle || 'Active sportsbook offer',
    description: description || subtitle,
    code,
    category: (req.body?.category || 'SPECIAL') as 'WELCOME' | 'ACCA' | 'CASHBACK' | 'SPECIAL',
    minStakeGhs,
    active: true,
    endsAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  };
  store.promotions.unshift(promo);
  pushAuditLog(store, req.authUser!, 'PROMO_CREATED', 'PROMOTION', promo.id, `${promo.title} (${promo.code})`);
  persistStore();
  res.status(201).json({ promotion: promo });
});

app.post('/api/admin/notifications/broadcast', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const store = getStore();
  const title = String(req.body?.title ?? '').trim();
  const message = String(req.body?.message ?? '').trim();
  if (!title || !message) return res.status(400).json({ error: 'Title and message are required.' });
  const notif = pushNotification(store, {
    userId: null,
    category: 'ADMIN',
    title,
    message,
  });
  pushAuditLog(store, req.authUser!, 'BROADCAST_SENT', 'NOTIFICATION', notif.id, title);
  persistStore();
  res.status(201).json({ notification: notif });
});

app.get('/api/admin/support', requireAuth, requireAdminPermission('MANAGE_SUPPORT'), (req: AuthedRequest, res) => {
  const store = getStore();
  const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
  const tickets = store.supportTickets
    .filter((t) => allowedUserIds === null || allowedUserIds.has(t.userId))
    .map((t) => ({
      ...t,
      userEmail: store.users.find((u) => u.id === t.userId)?.email ?? 'Unknown',
    }));
  res.json({ tickets });
});

app.post('/api/admin/support/:id/reply', requireAuth, requireAdminPermission('MANAGE_SUPPORT'), (req: AuthedRequest, res) => {
  const store = getStore();
  const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser!);
  const ticket = store.supportTickets.find((t) => t.id === req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  if (allowedUserIds !== null && !allowedUserIds.has(ticket.userId)) {
    return res.status(403).json({ error: 'This ticket is outside your assigned customer network.' });
  }
  const reply = String(req.body?.reply ?? '').trim();
  if (!reply) return res.status(400).json({ error: 'Reply text is required.' });
  ticket.adminReply = reply;
  ticket.status = 'RESOLVED';
  ticket.updatedAt = new Date().toISOString();
  pushNotification(store, {
    userId: ticket.userId,
    category: 'ADMIN',
    title: `Support Reply: ${ticket.subject}`,
    message: reply,
  });
  persistStore();
  res.json({ ticket });
});

app.put('/api/admin/settings', requireAuth, requireAdmin, async (req: AuthedRequest, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    await refreshPlatformSettingsFromSql(true);
    const store = getStore();
    const s = store.settings;
    let approvalChanged = false;
    let maintenanceChanged = false;
    let sandboxToggleAction: 'SANDBOX_MODE_DISABLED' | 'SANDBOX_MODE_ENABLED' | null = null;
    if (typeof req.body?.ghanaLicenseVerified === 'boolean') {
      s.ghanaLicenseVerified = req.body.ghanaLicenseVerified;
      approvalChanged = true;
    }
    if (typeof req.body?.markupPayApproved === 'boolean') {
      s.markupPayApproved = req.body.markupPayApproved;
      approvalChanged = true;
    }
    if (typeof req.body?.mtnMomoApproved === 'boolean') {
      s.mtnMomoApproved = req.body.mtnMomoApproved;
      approvalChanged = true;
    }
    if (typeof req.body?.realMoneyBettingEnabled === 'boolean') {
      s.realMoneyBettingEnabled = req.body.realMoneyBettingEnabled;
      approvalChanged = true;
    }
    if (typeof req.body?.sandboxTestingDisabled === 'boolean') {
      const prevSandboxDisabled = Boolean(s.sandboxTestingDisabled);
      s.sandboxTestingDisabled = req.body.sandboxTestingDisabled;
      approvalChanged = true;
      if (prevSandboxDisabled !== s.sandboxTestingDisabled) {
        sandboxToggleAction = s.sandboxTestingDisabled
          ? 'SANDBOX_MODE_DISABLED'
          : 'SANDBOX_MODE_ENABLED';
      }
    }
    if (typeof req.body?.ghanaLicenseNumber === 'string') {
      s.ghanaLicenseNumber = req.body.ghanaLicenseNumber.trim().slice(0, 80);
      approvalChanged = true;
    }
    if (typeof req.body?.paymentApprovalNote === 'string') {
      s.paymentApprovalNote = req.body.paymentApprovalNote.trim().slice(0, 300);
      approvalChanged = true;
    }
    if (typeof req.body?.depositsLocked === 'boolean') {
      s.depositsLocked = req.body.depositsLocked;
      maintenanceChanged = true;
    }
    if (typeof req.body?.withdrawalsLocked === 'boolean') {
      s.withdrawalsLocked = req.body.withdrawalsLocked;
      maintenanceChanged = true;
    }
    if (typeof req.body?.depositsMaintenanceMessage === 'string') {
      s.depositsMaintenanceMessage = sanitizeMaintenanceMessage(req.body.depositsMaintenanceMessage);
      maintenanceChanged = true;
    }
    if (typeof req.body?.withdrawalsMaintenanceMessage === 'string') {
      s.withdrawalsMaintenanceMessage = sanitizeMaintenanceMessage(req.body.withdrawalsMaintenanceMessage);
      maintenanceChanged = true;
    }
    if (maintenanceChanged) {
      s.maintenanceUpdatedAt = new Date().toISOString();
      s.maintenanceUpdatedBy = req.authUser!.email;
    }
    if (approvalChanged) {
      s.paymentApprovalUpdatedAt = new Date().toISOString();
      const mp = store.paymentProviders.find((p) => p.code === 'MARKUP_PAY');
      const mpStatus = getMarkupPayConfigStatus();
      if (
        mp &&
        s.ghanaLicenseVerified &&
        s.markupPayApproved &&
        s.mtnMomoApproved &&
        s.realMoneyBettingEnabled &&
        s.sandboxTestingDisabled
      ) {
        if (mpStatus.configured && mpStatus.keyType !== 'TEST') {
          mp.mode = 'LIVE';
        }
      } else if (mp && !s.sandboxTestingDisabled && !s.realMoneyBettingEnabled) {
        mp.mode = 'SANDBOX';
      }
      if (typeof req.body?.complianceNotice !== 'string') {
        if (s.realMoneyBettingEnabled && s.ghanaLicenseVerified && s.sandboxTestingDisabled) {
          s.complianceNotice =
            '18+ Only. Play Responsibly. Sandbox testing mode is disabled — licensed Ghana real-money betting and verified Markup Pay MTN Mobile Money deposits are LIVE.';
        } else {
          s.complianceNotice =
            '18+ Only. Live MTN Mobile Money deposits and real-money betting remain disabled until Ghana Gaming Commission licensing and Markup Pay / MTN Mobile Money approvals are verified.';
        }
      }
    }
    if (typeof req.body?.requireKycForWithdrawals === 'boolean') s.requireKycForWithdrawals = req.body.requireKycForWithdrawals;
    if (typeof req.body?.minStakeGhs === 'number') s.minStakeGhs = Math.max(1, req.body.minStakeGhs);
    if (typeof req.body?.maxStakeGhs === 'number') s.maxStakeGhs = Math.max(s.minStakeGhs, req.body.maxStakeGhs);
    if (typeof req.body?.complianceNotice === 'string') s.complianceNotice = req.body.complianceNotice.trim();
    if (typeof req.body?.platformSharePercent === 'number') {
      const clampedPlatform = Math.max(0, Math.min(100, Math.round(req.body.platformSharePercent * 100) / 100));
      const computedAgent = Math.round((100 - clampedPlatform) * 100) / 100;
      s.platformSharePercent = clampedPlatform;
      s.agentSharePercent = computedAgent;
      for (const sa of store.subAdmins) {
        sa.platformSharePercent = clampedPlatform;
        sa.agentSharePercent = computedAgent;
      }
    }
    await persistSettingsToSql(s);
    const auditAction =
      sandboxToggleAction ??
      (maintenanceChanged && !approvalChanged
        ? 'MAINTENANCE_LOCK_UPDATED'
        : approvalChanged
          ? 'PAYMENT_APPROVAL_UPDATED'
          : 'SETTINGS_UPDATED');
    const auditDetail = maintenanceChanged
      ? `depositsLocked=${Boolean(s.depositsLocked)}, withdrawalsLocked=${Boolean(s.withdrawalsLocked)}, depositMsgLen=${(s.depositsMaintenanceMessage ?? '').length}, withdrawMsgLen=${(s.withdrawalsMaintenanceMessage ?? '').length}`
      : `sandboxDisabled=${Boolean(s.sandboxTestingDisabled)}, realMoney=${s.realMoneyBettingEnabled}, ghanaLicense=${s.ghanaLicenseVerified}, markupPayApproved=${Boolean(s.markupPayApproved)}, mtnMomoApproved=${Boolean(s.mtnMomoApproved)}, licenseRef=${s.ghanaLicenseNumber || 'none'}`;
    await persistAuditLogToSql(
      store,
      req.authUser!,
      auditAction,
      'SETTINGS',
      'platform',
      auditDetail
    );
    persistStore();
    const paymentApproval = getPaymentApprovalStatus(store);
    const maintenance = getMaintenanceStatus(store);
    res.json({
      settings: s,
      paymentApproval,
      maintenance,
      publicSettings: {
        useIndependentOdds: s.useIndependentOdds,
        activeFootballProvider: s.activeFootballProvider,
        minStakeGhs: s.minStakeGhs,
        maxStakeGhs: s.maxStakeGhs,
        maxSelectionsPerSlip: s.maxSelectionsPerSlip,
        maxPotentialWinGhs: s.maxPotentialWinGhs,
        realMoneyBettingEnabled:
          s.realMoneyBettingEnabled && s.ghanaLicenseVerified && Boolean(s.sandboxTestingDisabled),
        complianceNotice: s.complianceNotice,
        maintenance,
      },
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/audit-logs', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    res.json({ logs: store.auditLogs.slice(0, 150) });
  } catch (err) {
    next(err);
  }
});

// ---------- CASINO GAMES AGGREGATOR ----------
function getCasinoCategories(store: ReturnType<typeof getStore>) {
  if (Array.isArray(store.settings.casinoCategories) && store.settings.casinoCategories.length > 0) {
    return store.settings.casinoCategories;
  }
  return DEFAULT_CASINO_CATEGORIES.map((c) => ({ ...c }));
}

app.get('/api/casino/games', async (req, res, next) => {
  try {
    const store = getStore();
    const categories = getCasinoCategories(store);
    const allowedCategories = new Set(categories.filter((c) => c.enabled).map((c) => c.key));
    const category = String(req.query.category ?? 'ALL').toUpperCase();
    const search = String(req.query.search ?? '').trim();
    const forceRefresh = String(req.query.forceRefresh ?? '').toLowerCase() === 'true';

    const result = await fetchCasinoCatalogue({
      category,
      search,
      allowedCategories,
      forceRefresh,
    });

    res.json({
      configured: result.status.configured,
      gamedata365Configured: result.status.gamedata365Configured,
      aggregatorConfigured: result.status.aggregatorConfigured,
      providerMode: result.status.providerMode,
      providerName: result.status.providerName,
      missingEnvKeys: result.status.missingEnvKeys,
      message: result.error ?? result.status.message,
      error: result.error ?? null,
      categories,
      games: result.games,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/casino/gamedata365/results', async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? req.query.game ?? '').trim();
    const limit = Math.max(1, Math.min(50, Number.parseInt(String(req.query.limit ?? '25'), 10) || 25));
    if (!gameId || !/^[a-zA-Z0-9._-]{1,96}$/.test(gameId)) {
      return res.status(400).json({ error: 'Invalid or missing gameId query parameter.' });
    }
    const feed = await fetchGameData365GameResults({ gameId, limit });
    res.status(feed.ok ? 200 : 502).json(feed);
  } catch (err) {
    next(err);
  }
});

// ---------- E-GAMES (GAMEDATA365 OFFICIAL SERVER-SIDE API ROUTES) ----------
const egamesRateLimit = createRateLimiter({ bucket: 'egames', windowMs: 60_000, max: 60 });

app.get('/api/egames/status', (_req, res) => {
  const m = getGameData365MonitorStatus();
  res.json({
    configured: m.configured,
    connected: m.connected,
    status: m.status,
    baseUrl: m.baseUrl,
    lastSuccessfulSyncAt: m.lastSuccessfulSyncAt,
    rateLimitRemaining: m.rateLimitRemaining,
    rateLimitLimit: m.rateLimitLimit,
    ttlPolicySeconds: m.ttlPolicySeconds,
    verticals: m.verticals.map((v) => ({
      vertical: v.vertical,
      label: v.label,
      status: v.status,
      gamesCount: v.gamesCount,
      lastSyncedAt: v.lastSyncedAt,
    })),
  });
});

app.get('/api/egames/live', egamesRateLimit, async (req, res, next) => {
  try {
    const rawVertical = String(req.query.vertical ?? '').trim().toLowerCase();
    let vertical: GameData365Vertical | undefined;
    if (rawVertical && rawVertical !== 'all') {
      if (!isValidVertical(rawVertical)) {
        return res.status(400).json({ error: 'Invalid E-Games vertical filter.' });
      }
      vertical = rawVertical;
    }
    const search = String(req.query.search ?? '').trim().slice(0, 80);
    const forceRefresh =
      req.query.force === '1' ||
      req.query.force === 'true' ||
      req.query.refresh === '1' ||
      req.query.refresh === 'true';
    const data = await fetchGameData365LiveDashboard({ vertical, search, forceRefresh });
    res.setHeader('Cache-Control', 'public, s-maxage=10, stale-while-revalidate=20');
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.get('/api/egames/history', egamesRateLimit, async (req, res, next) => {
  try {
    const rawVertical = String(req.query.vertical ?? 'crash').trim().toLowerCase();
    if (!isValidVertical(rawVertical)) {
      return res.status(400).json({ error: 'Invalid E-Games vertical parameter.' });
    }
    const gameId = String(req.query.gameId ?? req.query.game ?? '').trim();
    if (!gameId || !SAFE_EGAME_ID_RE.test(gameId)) {
      return res.status(400).json({ error: 'Invalid or missing gameId parameter.' });
    }
    const cursor = String(req.query.cursor ?? '').trim() || undefined;
    if (cursor && !SAFE_CURSOR_RE.test(cursor)) {
      return res.status(400).json({ error: 'Invalid pagination cursor parameter.' });
    }
    const limit = Math.max(
      1,
      Math.min(100, Number.parseInt(String(req.query.limit ?? '30'), 10) || 30)
    );
    const forceRefresh =
      req.query.force === '1' ||
      req.query.force === 'true' ||
      req.query.refresh === '1' ||
      req.query.refresh === 'true';
    const result = await fetchGameData365History({
      vertical: rawVertical,
      gameId,
      limit,
      cursor,
      forceRefresh,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/egames/records', egamesRateLimit, async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? req.query.game ?? '').trim() || undefined;
    if (gameId && !SAFE_EGAME_ID_RE.test(gameId)) {
      return res.status(400).json({ error: 'Invalid gameId parameter.' });
    }
    const forceRefresh =
      req.query.force === '1' ||
      req.query.force === 'true' ||
      req.query.refresh === '1' ||
      req.query.refresh === 'true';
    const result = await fetchGameData365CrashRecords({ gameId, forceRefresh });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/egames/meta', egamesRateLimit, async (req, res, next) => {
  try {
    const rawVertical = String(req.query.vertical ?? 'crash').trim().toLowerCase();
    if (!isValidVertical(rawVertical)) {
      return res.status(400).json({ error: 'Invalid vertical parameter.' });
    }
    const result = await fetchGameData365Meta({ vertical: rawVertical });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/admin/gamedata365/status', requireAuth, requireAdmin, (_req, res) => {
  res.json(getGameData365MonitorStatus());
});

app.post('/api/admin/gamedata365/sync', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const result = await testGameData365Connection();
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/casino/launch', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser!;
    if (user.status === 'SUSPENDED') {
      return res.status(403).json({ error: 'Account suspended. Casino launching is disabled.' });
    }
    if (user.selfExcludedUntil && new Date(user.selfExcludedUntil).getTime() > Date.now()) {
      return res.status(403).json({ error: 'Self-exclusion is active on your account.' });
    }
    if (!user.ageVerified) {
      return res.status(403).json({ error: '18+ age verification is required before opening casino games.' });
    }
    const gameId = String(req.body?.gameId ?? '').trim();
    const mode = req.body?.mode === 'REAL' ? 'REAL' : 'DEMO';
    if (!gameId || !/^[a-zA-Z0-9._-]{1,96}$/.test(gameId)) {
      return res.status(400).json({ error: 'Invalid or missing game identifier.' });
    }
    const casinoStatus = getCasinoProviderStatus();
    await refreshPlatformSettingsFromSql(true);
    if (
      mode === 'REAL' &&
      casinoStatus.aggregatorConfigured &&
      !(
        store.settings.realMoneyBettingEnabled &&
        store.settings.ghanaLicenseVerified &&
        Boolean(store.settings.sandboxTestingDisabled)
      )
    ) {
      return res.status(403).json({
        error: 'Real-money casino play is locked until Ghanaian Gaming Commission licensing is verified.',
      });
    }

    const launch = await launchCasinoGame({ gameId, user, mode });
    if (!launch.ok) {
      return res.status(launch.code === 'UNCONFIGURED' ? 503 : 502).json({
        code: launch.code,
        error: launch.message,
      });
    }
    pushAuditLog(store, user, 'CASINO_LAUNCH', 'CASINO', gameId, `mode=${mode}, ref=${launch.sessionRef}`);
    persistStore();
    res.json(launch);
  } catch (err) {
    next(err);
  }
});

app.put('/api/admin/casino-categories', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
  const store = getStore();
  const current = getCasinoCategories(store).map((c) => ({ ...c }));
  if (Array.isArray(req.body?.categories)) {
    for (const incoming of req.body.categories) {
      const target = current.find((c) => c.key === String(incoming?.key ?? '').toUpperCase());
      if (target && typeof incoming?.enabled === 'boolean') {
        target.enabled = incoming.enabled;
      }
    }
  }
  store.settings.casinoCategories = current;
  pushAuditLog(store, req.authUser!, 'CASINO_CATEGORIES_UPDATED', 'SETTINGS', 'casino', 'Updated casino lobby category toggles');
  persistStore();
  res.json({ categories: current });
});

app.get('/api/admin/system-status', requireAuth, requireAdmin, (_req, res) => {
  const store = getStore();
  const footballProviders = getFootballProviderStatuses();
  const lastSync = getLastFootballSync();
  const casinoStatus = getCasinoProviderStatus();
  const casinoError = getLastCasinoError();

  const liveFixtures = store.fixtures.filter((f) => f.status === 'LIVE' || f.status === 'HT').length;
  const upcomingFixtures = store.fixtures.filter((f) => f.status === 'UPCOMING').length;
  const externalApiFixtures = store.fixtures.filter(
    (f) => f.provider === 'HIGHLIGHTLY' || f.provider === 'API_FOOTBALL'
  ).length;
  const failedWebhooks = store.webhookEvents.filter(
    (w) => w.processingStatus === 'REJECTED' || w.processingStatus === 'ERROR'
  );
  const configuredGateways = store.paymentProviders.filter((p) => isProviderConfigured(p)).length;

  const recentErrors: Array<{ source: string; message: string; at: string }> = [];
  if (lastSync && lastSync.status === 'ERROR') {
    recentErrors.push({
      source: `Football API (${lastSync.provider})`,
      message: lastSync.message,
      at: lastSync.syncedAt,
    });
  }
  if (casinoError) {
    recentErrors.push({
      source: 'Casino Aggregator',
      message: casinoError.message,
      at: casinoError.at,
    });
  }
  for (const w of failedWebhooks.slice(0, 8)) {
    recentErrors.push({
      source: `Webhook (${w.providerCode})`,
      message: w.note || w.processingStatus,
      at: w.createdAt,
    });
  }

  res.json({
    fixtures: {
      total: store.fixtures.length,
      live: liveFixtures,
      upcoming: upcomingFixtures,
      externalApi: externalApiFixtures,
    },
    football: {
      activeProvider: store.settings.activeFootballProvider,
      providers: footballProviders.map((p) => ({
        code: p.code,
        name: p.name,
        configured: p.configured,
        envKeyName: p.envKeyName,
        mode: p.mode,
      })),
      lastSync,
    },
    payments: {
      totalProviders: store.paymentProviders.length,
      configuredProviders: configuredGateways,
      markupPayConfigured: getMarkupPayConfigStatus().configured,
      markupPay: getMarkupPayConfigStatus(),
      publicSiteUrl: PUBLIC_SITE_URL,
      webhookUrl: `${PUBLIC_SITE_URL}/api/webhooks/markuppay`,
      failedWebhooksCount: failedWebhooks.length,
    },
    casino: {
      ...casinoStatus,
      categories: getCasinoCategories(store),
    },
    recentErrors,
  });
});

// Global JSON error handler for API routes (logs safely without leaking secrets)
app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const message = err instanceof Error ? err.message : 'Internal server error';
  console.error(`[STRIKEBET API ERROR] ${req.method} ${req.originalUrl}: ${message}`);
  if (res.headersSent) return;
  if (err instanceof SessionConfigError || err instanceof DatabaseNotConfiguredError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
    });
  }
  res.status(500).json({
    error: 'An unexpected server error occurred. Please try again.',
  });
});

// ---------- VITE / STATIC MOUNT ----------
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd && !process.env.VERCEL) {
    // Serve a WebSocket-free /@vite/client stub when HMR is disabled in middlewareMode
    // so CSS injection (updateStyle) and React modules work without failing port-24678 WebSockets.
    const noopViteClientModule = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const data = {};
  return {
    get data() { return data; },
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay extends (typeof HTMLElement !== "undefined" ? HTMLElement : class {}) {
  close() {}
}
`;
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(noopViteClientModule);
    });

    // Dynamic specifier prevents serverless file tracers (Vercel NFT) from bundling Vite into API functions
    const vitePkg = 'vite';
    const vitePromise = (import(vitePkg) as Promise<typeof import('vite')>).then(
      ({ createServer: createViteServer }) =>
        createViteServer({
          server: {
            middlewareMode: true,
            hmr: false,
            ws: false,
          },
          appType: 'spa',
        })
    );

    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
    });

    app.use((req, res, next) => {
      vitePromise
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(
        '/assets',
        express.static(path.join(distPath, 'assets'), {
          maxAge: '1y',
          immutable: true,
        })
      );
      app.use(
        express.static(distPath, {
          maxAge: '1h',
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        })
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
    // Auto-sync and auto-settle finished 90-minute virtual football rounds immediately on rollover
    const runVirtualTick = async () => {
      try {
        await ensureStoreHydrated();
        await ensureVirtualRoundSyncedAndSettled(getStore());
      } catch {
        // Non-fatal background virtual rollover check
      }
    };
    void runVirtualTick();
    setInterval(() => {
      void runVirtualTick();
    }, 15_000).unref();
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start STRIKEBET server:', err);
    process.exit(1);
  });
}

export default app;
