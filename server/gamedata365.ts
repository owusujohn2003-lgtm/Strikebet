/**
 * Official GameData365 REST API Server Client
 *
 * Base URL: https://api.gamedata365.com
 * Authentication Header: X-API-Key (sourced exclusively from process.env.GAMEDATA365_API_KEY)
 *
 * Documented GameData365 v1 Endpoints:
 *   Crash Games (Aviator, Lucky Jet, JetX, Spaceman, ...):
 *     GET /v1/crash/live
 *     GET /v1/crash/history
 *     GET /v1/crash/records
 *     GET /v1/crash/meta
 *   Roulette:
 *     GET /v1/live
 *     GET /v1/history
 *     GET /v1/meta
 *   Baccarat:
 *     GET /v1/baccarat/live
 *     GET /v1/baccarat/history
 *     GET /v1/baccarat/meta
 *   Dragon Tiger:
 *     GET /v1/dragontiger/live
 *     GET /v1/dragontiger/history
 *     GET /v1/dragontiger/meta
 *   Sic Bo:
 *     GET /v1/sicbo/live
 *     GET /v1/sicbo/history
 *     GET /v1/sicbo/meta
 *   Blackjack:
 *     GET /v1/blackjack/live
 *     GET /v1/blackjack/history
 *     GET /v1/blackjack/meta
 *   Game Shows (Crazy Time, Funky Time, Lightning Storm, ...):
 *     GET /v1/gameshows/live
 *     GET /v1/gameshows/history
 *     GET /v1/gameshows/meta
 *
 * Strict Honesty Policy:
 *   Never fabricates round results, multipliers, or timestamps. Unsubscribed,
 *   unreachable, or stale feeds are clearly marked with status metadata.
 */

export type GameData365Vertical =
  | 'crash'
  | 'roulette'
  | 'baccarat'
  | 'dragontiger'
  | 'sicbo'
  | 'blackjack'
  | 'gameshows';

export const GAMEDATA365_VERTICALS: readonly GameData365Vertical[] = [
  'crash',
  'roulette',
  'baccarat',
  'dragontiger',
  'sicbo',
  'blackjack',
  'gameshows',
] as const;

export const VERTICAL_ENDPOINTS: Record<
  GameData365Vertical,
  {
    label: string;
    live: string;
    history: string;
    meta: string;
    records?: string;
  }
> = {
  crash: {
    label: 'Crash Games',
    live: '/v1/crash/live',
    history: '/v1/crash/history',
    records: '/v1/crash/records',
    meta: '/v1/crash/meta',
  },
  roulette: {
    label: 'Roulette',
    live: '/v1/live',
    history: '/v1/history',
    meta: '/v1/meta',
  },
  baccarat: {
    label: 'Baccarat',
    live: '/v1/baccarat/live',
    history: '/v1/baccarat/history',
    meta: '/v1/baccarat/meta',
  },
  dragontiger: {
    label: 'Dragon Tiger',
    live: '/v1/dragontiger/live',
    history: '/v1/dragontiger/history',
    meta: '/v1/dragontiger/meta',
  },
  sicbo: {
    label: 'Sic Bo',
    live: '/v1/sicbo/live',
    history: '/v1/sicbo/history',
    meta: '/v1/sicbo/meta',
  },
  blackjack: {
    label: 'Blackjack',
    live: '/v1/blackjack/live',
    history: '/v1/blackjack/history',
    meta: '/v1/blackjack/meta',
  },
  gameshows: {
    label: 'Game Shows',
    live: '/v1/gameshows/live',
    history: '/v1/gameshows/history',
    meta: '/v1/gameshows/meta',
  },
};

export interface FeaturedEGameSpec {
  key: string;
  name: string;
  vertical: GameData365Vertical;
  providerHint: string;
  matchTerms: string[];
}

export const FEATURED_EGAMES: readonly FeaturedEGameSpec[] = [
  {
    key: 'aviator',
    name: 'Aviator',
    vertical: 'crash',
    providerHint: 'Spribe',
    matchTerms: ['aviator'],
  },
  {
    key: 'lucky-jet',
    name: 'Lucky Jet',
    vertical: 'crash',
    providerHint: '1Games',
    matchTerms: ['lucky jet', 'lucky-jet', 'luckyjet'],
  },
  {
    key: 'jetx',
    name: 'JetX',
    vertical: 'crash',
    providerHint: 'SmartSoft',
    matchTerms: ['jetx', 'jet x', 'jet-x'],
  },
  {
    key: 'roulette',
    name: 'Roulette',
    vertical: 'roulette',
    providerHint: 'Evolution / Pragmatic',
    matchTerms: ['roulette'],
  },
  {
    key: 'baccarat',
    name: 'Baccarat',
    vertical: 'baccarat',
    providerHint: 'Evolution / Pragmatic',
    matchTerms: ['baccarat'],
  },
  {
    key: 'dragon-tiger',
    name: 'Dragon Tiger',
    vertical: 'dragontiger',
    providerHint: 'Evolution / Pragmatic',
    matchTerms: ['dragon tiger', 'dragon-tiger', 'dragontiger'],
  },
  {
    key: 'sic-bo',
    name: 'Sic Bo',
    vertical: 'sicbo',
    providerHint: 'Evolution / Pragmatic',
    matchTerms: ['sic bo', 'sic-bo', 'sicbo'],
  },
  {
    key: 'blackjack',
    name: 'Blackjack',
    vertical: 'blackjack',
    providerHint: 'Evolution / Pragmatic',
    matchTerms: ['blackjack', 'black jack'],
  },
  {
    key: 'crazy-time',
    name: 'Crazy Time',
    vertical: 'gameshows',
    providerHint: 'Evolution',
    matchTerms: ['crazy time', 'crazy-time', 'crazytime'],
  },
] as const;

export interface GameData365Round {
  roundId: string;
  gameId: string;
  gameName: string;
  vertical: GameData365Vertical;
  result: string;
  multiplier: number | null;
  color: string | null;
  details: string | null;
  timestamp: string | null;
}

export interface GameData365GameFeed {
  id: string;
  slug: string;
  name: string;
  provider: string;
  vertical: GameData365Vertical;
  verticalLabel: string;
  featuredKey: string | null;
  status: 'LIVE' | 'STALE' | 'UNAVAILABLE';
  latestResult: string | null;
  latestMultiplier: number | null;
  latestTimestamp: string | null;
  recentRounds: GameData365Round[];
  rounds24h: number | null;
  historySince: string | null;
  unavailableReason: string | null;
}

export interface GameData365PeakRecord {
  timeframe: string;
  gameId: string;
  gameName: string;
  multiplier: number | null;
  result: string;
  timestamp: string | null;
  roundId: string | null;
}

export interface GameData365VerticalHealth {
  vertical: GameData365Vertical;
  label: string;
  endpoint: string;
  status: 'CONNECTED' | 'UNSUBSCRIBED' | 'RATE_LIMITED' | 'ERROR' | 'UNCONFIGURED';
  httpStatus: number | null;
  gamesCount: number;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface GameData365MonitorStatus {
  configured: boolean;
  connected: boolean;
  status: 'CONNECTED' | 'DEGRADED' | 'RATE_LIMITED' | 'DISCONNECTED' | 'UNCONFIGURED';
  baseUrl: string;
  authHeader: 'X-API-Key';
  envVarName: 'GAMEDATA365_API_KEY';
  lastSuccessfulSyncAt: string | null;
  lastAttemptAt: string | null;
  lastFailedAt: string | null;
  lastError: string | null;
  recentErrors: Array<{ endpoint: string; status: number | null; message: string; at: string }>;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  http429Errors: number;
  cacheHits: number;
  cacheMisses: number;
  dedupedRequests: number;
  cacheHitRate: number;
  rateLimitLimit: number | null;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
  planInfo: Record<string, string | number | boolean | null> | null;
  backoffUntil: string | null;
  activeInFlight: number;
  cachedEntriesCount: number;
  ttlPolicySeconds: {
    live: number;
    history: number;
    records: number;
    meta: number;
  };
  verticals: GameData365VerticalHealth[];
}

const DEFAULT_BASE_URL = 'https://api.gamedata365.com';
const ALLOWED_HOST_RE = /(^|\.)gamedata365\.com$/i;
const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^\[::1\]$/,
  /\.local$/i,
];

export const SAFE_EGAME_ID_RE = /^[a-zA-Z0-9._:-]{1,96}$/;
export const SAFE_CURSOR_RE = /^[a-zA-Z0-9._:=-]{1,160}$/;

const TTL_MS = {
  live: 12_000,
  history: 25_000,
  records: 60_000,
  meta: 300_000,
};

// Stale threshold: data older than 10 minutes without a newer round is marked STALE
const STALE_DATA_AGE_MS = 10 * 60 * 1000;

interface CacheEntry<T> {
  data: T;
  fetchedAtMs: number;
  expiresAtMs: number;
}

const responseCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<UpstreamResult>>();

const metrics = {
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  http429Errors: 0,
  cacheHits: 0,
  cacheMisses: 0,
  dedupedRequests: 0,
  lastSuccessfulSyncAt: null as string | null,
  lastAttemptAt: null as string | null,
  lastFailedAt: null as string | null,
  lastError: null as string | null,
  recentErrors: [] as Array<{ endpoint: string; status: number | null; message: string; at: string }>,
  rateLimitLimit: null as number | null,
  rateLimitRemaining: null as number | null,
  rateLimitResetAt: null as string | null,
  planInfo: null as Record<string, string | number | boolean | null> | null,
  consecutive429s: 0,
  backoffUntilMs: 0,
  verticalHealth: new Map<GameData365Vertical, GameData365VerticalHealth>(),
};

for (const v of GAMEDATA365_VERTICALS) {
  metrics.verticalHealth.set(v, {
    vertical: v,
    label: VERTICAL_ENDPOINTS[v].label,
    endpoint: VERTICAL_ENDPOINTS[v].live,
    status: 'UNCONFIGURED',
    httpStatus: null,
    gamesCount: 0,
    lastSyncedAt: null,
    lastError: null,
  });
}

export function isValidVertical(raw: string): raw is GameData365Vertical {
  return (GAMEDATA365_VERTICALS as readonly string[]).includes(raw);
}

export function readGameData365ApiKey(): string {
  return process.env.GAMEDATA365_API_KEY?.trim() || '';
}

export function getGameData365BaseUrl(): string {
  const custom = process.env.GAMEDATA365_API_BASE_URL?.trim();
  if (custom) {
    try {
      const parsed = new URL(custom);
      if (
        parsed.protocol === 'https:' &&
        ALLOWED_HOST_RE.test(parsed.hostname) &&
        !PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))
      ) {
        return parsed.origin;
      }
    } catch {
      // Fallback to default official base URL
    }
  }
  return DEFAULT_BASE_URL;
}

function recordError(endpoint: string, status: number | null, message: string): void {
  const at = new Date().toISOString();
  metrics.lastFailedAt = at;
  metrics.lastError = message;
  metrics.recentErrors.unshift({ endpoint, status, message, at });
  if (metrics.recentErrors.length > 20) {
    metrics.recentErrors.length = 20;
  }
}

function parseNumberHeader(headers: Headers, names: string[]): number | null {
  for (const name of names) {
    const val = headers.get(name);
    if (val !== null && val.trim() !== '') {
      const num = Number(val.trim());
      if (Number.isFinite(num) && num >= 0) return num;
    }
  }
  return null;
}

function captureRateLimitHeaders(headers: Headers): void {
  const limit = parseNumberHeader(headers, [
    'x-ratelimit-limit',
    'x-rate-limit-limit',
    'ratelimit-limit',
    'x-ratelimit-requests-limit',
  ]);
  const remaining = parseNumberHeader(headers, [
    'x-ratelimit-remaining',
    'x-rate-limit-remaining',
    'ratelimit-remaining',
    'x-ratelimit-requests-remaining',
  ]);
  const resetRaw =
    headers.get('x-ratelimit-reset') ||
    headers.get('x-rate-limit-reset') ||
    headers.get('ratelimit-reset') ||
    headers.get('retry-after');

  if (limit !== null) metrics.rateLimitLimit = limit;
  if (remaining !== null) metrics.rateLimitRemaining = remaining;
  if (resetRaw) {
    const num = Number(resetRaw.trim());
    if (Number.isFinite(num) && num > 0) {
      // Unix seconds vs relative delta seconds
      const targetMs = num > 1e12 ? num : num > 1e9 ? num * 1000 : Date.now() + num * 1000;
      metrics.rateLimitResetAt = new Date(targetMs).toISOString();
    } else if (!Number.isNaN(Date.parse(resetRaw))) {
      metrics.rateLimitResetAt = new Date(resetRaw).toISOString();
    }
  }
}

type UpstreamResult =
  | {
      ok: true;
      status: number;
      payload: unknown;
      fetchedAt: string;
      fromCache: boolean;
      stale: boolean;
    }
  | {
      ok: false;
      status: number | null;
      code:
        | 'UNCONFIGURED'
        | 'AUTH_ERROR'
        | 'UNSUBSCRIBED'
        | 'RATE_LIMITED'
        | 'UPSTREAM_ERROR'
        | 'NETWORK_ERROR';
      message: string;
      fetchedAt: string;
      cachedPayload?: unknown;
      cachedAt?: string;
    };

async function fetchGameData365Path(params: {
  path: string;
  query?: Record<string, string | number | undefined>;
  ttlMs: number;
  forceRefresh?: boolean;
}): Promise<UpstreamResult> {
  const apiKey = readGameData365ApiKey();
  const nowIso = new Date().toISOString();
  if (!apiKey) {
    return {
      ok: false,
      status: null,
      code: 'UNCONFIGURED',
      message:
        'GAMEDATA365_API_KEY is not configured on the server. Add your GameData365 key in server environment variables.',
      fetchedAt: nowIso,
    };
  }

  const baseUrl = getGameData365BaseUrl();
  const targetUrl = new URL(params.path, baseUrl);
  if (targetUrl.protocol !== 'https:' || !ALLOWED_HOST_RE.test(targetUrl.hostname)) {
    return {
      ok: false,
      status: null,
      code: 'UPSTREAM_ERROR',
      message: 'Blocked invalid GameData365 target URL.',
      fetchedAt: nowIso,
    };
  }

  if (params.query) {
    for (const [k, v] of Object.entries(params.query)) {
      if (v !== undefined && String(v).trim() !== '') {
        targetUrl.searchParams.set(k, String(v).trim());
      }
    }
  }

  const cacheKey = `${targetUrl.pathname}${targetUrl.search}`;
  const existing = responseCache.get(cacheKey);
  const nowMs = Date.now();

  if (!params.forceRefresh && existing && nowMs < existing.expiresAtMs) {
    metrics.cacheHits += 1;
    return {
      ok: true,
      status: 200,
      payload: existing.data,
      fetchedAt: new Date(existing.fetchedAtMs).toISOString(),
      fromCache: true,
      stale: false,
    };
  }

  // Respect active 429 exponential backoff without hammering upstream
  if (metrics.backoffUntilMs > nowMs) {
    const waitSec = Math.max(1, Math.ceil((metrics.backoffUntilMs - nowMs) / 1000));
    const msg = `GameData365 rate limit backoff active (${waitSec}s remaining).`;
    if (existing) {
      metrics.cacheHits += 1;
      return {
        ok: true,
        status: 200,
        payload: existing.data,
        fetchedAt: new Date(existing.fetchedAtMs).toISOString(),
        fromCache: true,
        stale: true,
      };
    }
    return {
      ok: false,
      status: 429,
      code: 'RATE_LIMITED',
      message: msg,
      fetchedAt: nowIso,
    };
  }

  // Deduplicate concurrent identical requests
  const existingInFlight = inFlightRequests.get(cacheKey);
  if (existingInFlight) {
    metrics.dedupedRequests += 1;
    return existingInFlight;
  }

  metrics.cacheMisses += 1;
  metrics.totalRequests += 1;
  metrics.lastAttemptAt = nowIso;

  const task = (async (): Promise<UpstreamResult> => {
    try {
      const response = await fetch(targetUrl.toString(), {
        method: 'GET',
        headers: {
          'X-API-Key': apiKey,
          Accept: 'application/json',
          'User-Agent': 'STRIKEBET-Server/1.0',
        },
        signal: AbortSignal.timeout(9_000),
      });

      captureRateLimitHeaders(response.headers);

      if (response.status === 429) {
        metrics.failedRequests += 1;
        metrics.http429Errors += 1;
        metrics.consecutive429s += 1;
        const retryAfterHeader = parseNumberHeader(response.headers, ['retry-after']);
        const backoffSec = retryAfterHeader
          ? Math.min(300, Math.max(5, retryAfterHeader))
          : Math.min(300, 10 * Math.pow(2, Math.min(metrics.consecutive429s - 1, 4)));
        metrics.backoffUntilMs = Date.now() + backoffSec * 1000;
        const message = `GameData365 rate limit reached (HTTP 429) on ${params.path}. Pausing outbound calls for ${backoffSec}s.`;
        recordError(params.path, 429, message);
        return {
          ok: false,
          status: 429,
          code: 'RATE_LIMITED',
          message,
          fetchedAt: new Date().toISOString(),
          cachedPayload: existing?.data,
          cachedAt: existing ? new Date(existing.fetchedAtMs).toISOString() : undefined,
        };
      }

      if (response.status === 401) {
        metrics.failedRequests += 1;
        const message = `GameData365 rejected X-API-Key (HTTP 401) on ${params.path}. Verify GAMEDATA365_API_KEY.`;
        recordError(params.path, 401, message);
        return {
          ok: false,
          status: 401,
          code: 'AUTH_ERROR',
          message,
          fetchedAt: new Date().toISOString(),
        };
      }

      if (response.status === 403 || response.status === 404) {
        // Subscription tier may only include a subset of verticals/endpoints
        metrics.failedRequests += 1;
        const message =
          response.status === 403
            ? `Endpoint ${params.path} is not enabled on your current GameData365 plan (HTTP 403).`
            : `Endpoint ${params.path} returned HTTP 404 from GameData365.`;
        recordError(params.path, response.status, message);
        return {
          ok: false,
          status: response.status,
          code: 'UNSUBSCRIBED',
          message,
          fetchedAt: new Date().toISOString(),
          cachedPayload: existing?.data,
          cachedAt: existing ? new Date(existing.fetchedAtMs).toISOString() : undefined,
        };
      }

      if (!response.ok) {
        metrics.failedRequests += 1;
        const message = `GameData365 ${params.path} responded with HTTP ${response.status}.`;
        recordError(params.path, response.status, message);
        return {
          ok: false,
          status: response.status,
          code: 'UPSTREAM_ERROR',
          message,
          fetchedAt: new Date().toISOString(),
          cachedPayload: existing?.data,
          cachedAt: existing ? new Date(existing.fetchedAtMs).toISOString() : undefined,
        };
      }

      let payload: unknown;
      const text = await response.text();
      try {
        payload = text ? JSON.parse(text) : {};
      } catch {
        metrics.failedRequests += 1;
        const message = `GameData365 ${params.path} returned non-JSON content.`;
        recordError(params.path, response.status, message);
        return {
          ok: false,
          status: response.status,
          code: 'UPSTREAM_ERROR',
          message,
          fetchedAt: new Date().toISOString(),
          cachedPayload: existing?.data,
          cachedAt: existing ? new Date(existing.fetchedAtMs).toISOString() : undefined,
        };
      }

      metrics.successfulRequests += 1;
      metrics.consecutive429s = 0;
      metrics.backoffUntilMs = 0;
      const completedAt = new Date().toISOString();
      metrics.lastSuccessfulSyncAt = completedAt;

      // Capture plan/usage metadata if returned inside JSON body
      capturePlanMetadataFromPayload(payload);

      responseCache.set(cacheKey, {
        data: payload,
        fetchedAtMs: Date.now(),
        expiresAtMs: Date.now() + params.ttlMs,
      });

      return {
        ok: true,
        status: response.status,
        payload,
        fetchedAt: completedAt,
        fromCache: false,
        stale: false,
      };
    } catch (err) {
      metrics.failedRequests += 1;
      const message =
        err instanceof Error
          ? `GameData365 ${params.path} network/timeout error: ${err.message}`
          : `Unable to reach GameData365 ${params.path}.`;
      recordError(params.path, null, message);
      return {
        ok: false,
        status: null,
        code: 'NETWORK_ERROR',
        message,
        fetchedAt: new Date().toISOString(),
        cachedPayload: existing?.data,
        cachedAt: existing ? new Date(existing.fetchedAtMs).toISOString() : undefined,
      };
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, task);
  return task;
}

function capturePlanMetadataFromPayload(payload: unknown): void {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  const obj = payload as Record<string, unknown>;
  const planCandidate = obj.plan ?? obj.usage ?? obj.quota ?? obj.limits ?? obj.meta;
  if (planCandidate && typeof planCandidate === 'object' && !Array.isArray(planCandidate)) {
    const clean: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(planCandidate as Record<string, unknown>)) {
      if (
        typeof v === 'string' ||
        typeof v === 'number' ||
        typeof v === 'boolean' ||
        v === null
      ) {
        clean[k] = v;
      }
    }
    if (Object.keys(clean).length > 0) {
      metrics.planInfo = { ...(metrics.planInfo ?? {}), ...clean };
    }
  }
}

function parseIsoTimestamp(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    const ms = raw > 1e12 ? raw : raw * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  if (typeof raw === 'string' && raw.trim()) {
    const trimmed = raw.trim();
    const numeric = Number(trimmed);
    if (Number.isFinite(numeric) && numeric > 1e8) {
      const ms = numeric > 1e12 ? numeric : numeric * 1000;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

function parseMultiplier(obj: Record<string, unknown>): number | null {
  const raw =
    obj.multiplier ??
    obj.crash_point ??
    obj.crashPoint ??
    obj.crash ??
    obj.coefficient ??
    obj.odds ??
    obj.payout_multiplier ??
    obj.top_slot_multiplier ??
    obj.lightning_multiplier;
  if (raw === null || raw === undefined) return null;
  const cleaned = typeof raw === 'string' ? raw.trim().replace(/x$/i, '') : raw;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? Math.round(num * 100) / 100 : null;
}

function formatResultText(
  obj: Record<string, unknown>,
  vertical: GameData365Vertical,
  multiplier: number | null
): string | null {
  // Crash games prioritize multiplier
  if (vertical === 'crash' && multiplier !== null) {
    return `${multiplier.toFixed(2)}x`;
  }

  // Dice games (Sic Bo)
  if (Array.isArray(obj.dice) && obj.dice.length > 0) {
    const diceStr = obj.dice.map((d) => String(d)).join('-');
    const total = obj.total ?? obj.sum;
    return total !== undefined && total !== null ? `${diceStr} (${total})` : diceStr;
  }

  const direct =
    obj.result ??
    obj.outcome ??
    obj.winner ??
    obj.winning_number ??
    obj.number ??
    obj.wheel_result ??
    obj.segment ??
    obj.value ??
    obj.hand_result;

  if (direct !== undefined && direct !== null) {
    if (typeof direct === 'object') {
      const dObj = direct as Record<string, unknown>;
      const nested =
        dObj.label ?? dObj.name ?? dObj.outcome ?? dObj.winner ?? dObj.number ?? dObj.value;
      if (nested !== undefined && nested !== null && String(nested).trim()) {
        const base = String(nested).trim();
        return multiplier !== null && vertical !== 'crash' && !base.includes('x')
          ? `${base} (${multiplier}x)`
          : base;
      }
    } else {
      const base = String(direct).trim();
      if (base) {
        if (vertical === 'crash' && !base.toLowerCase().endsWith('x') && Number.isFinite(Number(base))) {
          return `${Number(base).toFixed(2)}x`;
        }
        return multiplier !== null && vertical !== 'crash' && !base.includes('x')
          ? `${base} (${multiplier}x)`
          : base;
      }
    }
  }

  if (multiplier !== null) {
    return `${multiplier.toFixed(2)}x`;
  }
  return null;
}

function buildRoundDetails(obj: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (obj.color && typeof obj.color === 'string') parts.push(obj.color.trim());
  if (obj.player_score !== undefined && obj.banker_score !== undefined) {
    parts.push(`P ${obj.player_score} - B ${obj.banker_score}`);
  }
  if (obj.dragon_card && obj.tiger_card) {
    parts.push(`Dragon ${String(obj.dragon_card)} vs Tiger ${String(obj.tiger_card)}`);
  }
  if (obj.dealer_score !== undefined) {
    parts.push(`Dealer ${String(obj.dealer_score)}`);
  }
  if (obj.bonus_round && typeof obj.bonus_round === 'string') {
    parts.push(obj.bonus_round.trim());
  }
  if (obj.lightning_numbers && Array.isArray(obj.lightning_numbers) && obj.lightning_numbers.length > 0) {
    parts.push(`Lightning: ${obj.lightning_numbers.slice(0, 5).map(String).join(', ')}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

function normalizeRound(
  raw: unknown,
  idx: number,
  vertical: GameData365Vertical,
  fallbackGameId: string,
  fallbackGameName: string
): GameData365Round | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' || typeof raw === 'string') {
    const text = String(raw).trim();
    if (!text) return null;
    const numeric = Number(text.replace(/x$/i, ''));
    const mult =
      vertical === 'crash' && Number.isFinite(numeric) && numeric > 0
        ? Math.round(numeric * 100) / 100
        : null;
    return {
      roundId: `${fallbackGameId}-${idx}`,
      gameId: fallbackGameId,
      gameName: fallbackGameName,
      vertical,
      result: mult !== null ? `${mult.toFixed(2)}x` : text,
      multiplier: mult,
      color: null,
      details: null,
      timestamp: null,
    };
  }
  if (typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const multiplier = parseMultiplier(obj);
  const result = formatResultText(obj, vertical, multiplier);
  if (!result) return null;

  const gameId = String(
    obj.game_id ?? obj.gameId ?? obj.table_id ?? obj.tableId ?? obj.slug ?? obj.game ?? fallbackGameId
  ).trim();
  const gameName = String(
    obj.game_name ?? obj.gameName ?? obj.table_name ?? obj.tableName ?? obj.name ?? fallbackGameName
  ).trim();
  const timestamp = parseIsoTimestamp(
    obj.timestamp ??
      obj.settled_at ??
      obj.settledAt ??
      obj.created_at ??
      obj.createdAt ??
      obj.time ??
      obj.date ??
      obj.ended_at
  );
  const roundId = String(
    obj.round_id ?? obj.roundId ?? obj.spin_id ?? obj.id ?? `${gameId}-${timestamp ?? idx}`
  ).trim();
  const color = typeof obj.color === 'string' && obj.color.trim() ? obj.color.trim().toLowerCase() : null;

  return {
    roundId,
    gameId,
    gameName,
    vertical,
    result,
    multiplier,
    color,
    details: buildRoundDetails(obj),
    timestamp,
  };
}

function extractRowsFromPayload(payload: unknown): { rows: unknown[]; nextCursor: string | null } {
  if (Array.isArray(payload)) {
    return { rows: payload, nextCursor: null };
  }
  if (!payload || typeof payload !== 'object') {
    return { rows: [], nextCursor: null };
  }
  const obj = payload as Record<string, unknown>;
  const nextCursorRaw =
    obj.next_cursor ??
    obj.nextCursor ??
    obj.cursor ??
    (obj.pagination && typeof obj.pagination === 'object'
      ? (obj.pagination as Record<string, unknown>).next_cursor ??
        (obj.pagination as Record<string, unknown>).nextCursor
      : null);
  const nextCursor =
    typeof nextCursorRaw === 'string' && nextCursorRaw.trim() ? nextCursorRaw.trim() : null;

  for (const key of [
    'games',
    'tables',
    'rounds',
    'results',
    'history',
    'records',
    'items',
    'data',
    'live',
  ]) {
    const candidate = obj[key];
    if (Array.isArray(candidate)) {
      return { rows: candidate, nextCursor };
    }
  }

  // Handle keyed object maps such as { games: { aviator: {...}, jetx: {...} } } or { data: { ... } }
  for (const containerKey of ['data', 'games', 'tables', 'live', 'records']) {
    const nested = obj[containerKey];
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      const nestedObj = nested as Record<string, unknown>;
      const nestedArr = extractRowsFromPayload(nestedObj);
      if (nestedArr.rows.length > 0) {
        return { rows: nestedArr.rows, nextCursor: nestedArr.nextCursor ?? nextCursor };
      }
      const entries = Object.entries(nestedObj).filter(
        ([, val]) => val && typeof val === 'object' && !Array.isArray(val)
      );
      if (entries.length > 0) {
        return {
          rows: entries.map(([key, val]) => ({
            slug: key,
            ...(val as Record<string, unknown>),
          })),
          nextCursor,
        };
      }
    }
  }

  return { rows: [], nextCursor };
}

function matchFeaturedKey(vertical: GameData365Vertical, id: string, name: string): string | null {
  const hay = `${id} ${name}`.toLowerCase();
  for (const spec of FEATURED_EGAMES) {
    if (spec.vertical === vertical && spec.matchTerms.some((term) => hay.includes(term))) {
      return spec.key;
    }
  }
  return null;
}

function normalizeLiveVerticalFeeds(
  vertical: GameData365Vertical,
  payload: unknown,
  isStaleResponse: boolean
): GameData365GameFeed[] {
  const { rows } = extractRowsFromPayload(payload);
  const byGame = new Map<string, GameData365GameFeed>();
  const nowMs = Date.now();

  for (let i = 0; i < rows.length; i += 1) {
    const raw = rows[i];
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const rawId = String(
      obj.game_id ??
        obj.gameId ??
        obj.table_id ??
        obj.tableId ??
        obj.slug ??
        obj.code ??
        obj.game ??
        obj.id ??
        ''
    ).trim();
    const rawName = String(
      obj.name ?? obj.game_name ?? obj.gameName ?? obj.table_name ?? obj.tableName ?? obj.title ?? rawId
    ).trim();
    if (!rawId || !rawName) continue;

    const provider = String(
      obj.provider ?? obj.studio ?? obj.vendor ?? obj.supplier ?? 'GameData365'
    ).trim();

    const embeddedHistory = Array.isArray(obj.history)
      ? obj.history
      : Array.isArray(obj.results)
        ? obj.results
        : Array.isArray(obj.rounds)
          ? obj.rounds
          : Array.isArray(obj.recent)
            ? obj.recent
            : Array.isArray(obj.last_results)
              ? obj.last_results
              : Array.isArray(obj.last_rounds)
                ? obj.last_rounds
                : Array.isArray(obj.lastRounds)
                  ? obj.lastRounds
                  : Array.isArray(obj.recent_rounds)
                    ? obj.recent_rounds
                    : Array.isArray(obj.recentRounds)
                      ? obj.recentRounds
                      : Array.isArray(obj.recent_results)
                        ? obj.recent_results
                        : Array.isArray(obj.recentResults)
                          ? obj.recentResults
                          : [];

    const recentRounds: GameData365Round[] = embeddedHistory
      .slice(0, 20)
      .map((r, rIdx) => normalizeRound(r, rIdx, vertical, rawId, rawName))
      .filter((r): r is GameData365Round => Boolean(r));

    const latestObj =
      obj.latest ?? obj.last_round ?? obj.lastRound ?? obj.current ?? obj.last_result ?? obj;
    const latestRound = normalizeRound(latestObj, i, vertical, rawId, rawName);
    if (latestRound && !recentRounds.some((r) => r.roundId === latestRound.roundId)) {
      recentRounds.unshift(latestRound);
    }

    const existing = byGame.get(rawId);
    if (existing) {
      for (const r of recentRounds) {
        if (!existing.recentRounds.some((e) => e.roundId === r.roundId)) {
          existing.recentRounds.push(r);
        }
      }
      existing.recentRounds = existing.recentRounds.slice(0, 20);
      continue;
    }

    const latest = recentRounds[0] ?? null;
    const latestTs =
      latest?.timestamp ??
      parseIsoTimestamp(obj.updated_at ?? obj.updatedAt ?? obj.timestamp ?? obj.last_seen);
    const isOld = latestTs ? nowMs - Date.parse(latestTs) > STALE_DATA_AGE_MS : false;
    const status: GameData365GameFeed['status'] =
      !latest && !latestTs
        ? 'UNAVAILABLE'
        : isStaleResponse || isOld
          ? 'STALE'
          : 'LIVE';

    const rounds24hRaw = Number(obj.rounds_24h ?? obj.rounds24h ?? obj.count_24h);
    const historySince = parseIsoTimestamp(obj.history_since ?? obj.historySince ?? obj.first_seen);

    byGame.set(rawId, {
      id: rawId,
      slug: typeof obj.slug === 'string' && obj.slug.trim() ? obj.slug.trim() : rawId,
      name: rawName,
      provider,
      vertical,
      verticalLabel: VERTICAL_ENDPOINTS[vertical].label,
      featuredKey: matchFeaturedKey(vertical, rawId, rawName),
      status,
      latestResult: latest?.result ?? null,
      latestMultiplier: latest?.multiplier ?? null,
      latestTimestamp: latestTs,
      recentRounds: recentRounds.slice(0, 20),
      rounds24h: Number.isFinite(rounds24hRaw) && rounds24hRaw >= 0 ? rounds24hRaw : null,
      historySince,
      unavailableReason:
        status === 'STALE'
          ? 'Serving cached or delayed GameData365 data — awaiting fresh round update.'
          : status === 'UNAVAILABLE'
            ? 'No round results received yet from GameData365 for this game.'
            : null,
    });
  }

  return Array.from(byGame.values());
}

export async function fetchGameData365LiveDashboard(options?: {
  vertical?: GameData365Vertical;
  search?: string;
  forceRefresh?: boolean;
}): Promise<{
  configured: boolean;
  connected: boolean;
  syncedAt: string;
  stale: boolean;
  games: GameData365GameFeed[];
  featuredCoverage: Array<{
    key: string;
    name: string;
    vertical: GameData365Vertical;
    providerHint: string;
    available: boolean;
    matchedGameId: string | null;
    status: 'LIVE' | 'STALE' | 'UNAVAILABLE';
    reason: string | null;
  }>;
  verticals: GameData365VerticalHealth[];
  error: string | null;
}> {
  const apiKey = readGameData365ApiKey();
  const syncedAt = new Date().toISOString();

  if (!apiKey) {
    const unconfVerticals: GameData365VerticalHealth[] = GAMEDATA365_VERTICALS.map((v) => {
      const h: GameData365VerticalHealth = {
        vertical: v,
        label: VERTICAL_ENDPOINTS[v].label,
        endpoint: VERTICAL_ENDPOINTS[v].live,
        status: 'UNCONFIGURED',
        httpStatus: null,
        gamesCount: 0,
        lastSyncedAt: null,
        lastError: 'GAMEDATA365_API_KEY is not configured.',
      };
      metrics.verticalHealth.set(v, h);
      return h;
    });

    const featuredCoverage = FEATURED_EGAMES.filter(
      (f) => !options?.vertical || f.vertical === options.vertical
    ).map((spec) => ({
      key: spec.key,
      name: spec.name,
      vertical: spec.vertical,
      providerHint: spec.providerHint,
      available: false,
      matchedGameId: null,
      status: 'UNAVAILABLE' as const,
      reason: 'Connect GAMEDATA365_API_KEY on the server to stream live results.',
    }));

    return {
      configured: false,
      connected: false,
      syncedAt,
      stale: false,
      games: [],
      featuredCoverage,
      verticals: unconfVerticals,
      error:
        'GameData365 API key is not configured on this server. Set GAMEDATA365_API_KEY in server environment variables.',
    };
  }

  const targetVerticals: GameData365Vertical[] = options?.vertical
    ? [options.vertical]
    : [...GAMEDATA365_VERTICALS];

  let anyConnected = false;
  let anyStale = false;
  let authError: string | null = null;
  const collectedGames: GameData365GameFeed[] = [];

  await Promise.all(
    targetVerticals.map(async (vertical) => {
      const ep = VERTICAL_ENDPOINTS[vertical];
      const res = await fetchGameData365Path({
        path: ep.live,
        ttlMs: TTL_MS.live,
        forceRefresh: options?.forceRefresh,
      });

      if (res.ok) {
        anyConnected = true;
        if (res.stale) anyStale = true;
        const parsed = normalizeLiveVerticalFeeds(vertical, res.payload, res.stale);
        collectedGames.push(...parsed);
        metrics.verticalHealth.set(vertical, {
          vertical,
          label: ep.label,
          endpoint: ep.live,
          status: 'CONNECTED',
          httpStatus: res.status,
          gamesCount: parsed.length,
          lastSyncedAt: res.fetchedAt,
          lastError: null,
        });
      } else {
        if (res.code === 'AUTH_ERROR') {
          authError = res.message;
        }
        // Serve previously cached snapshot marked explicitly as STALE if upstream errored/rate-limited
        let staleCount = 0;
        if (res.cachedPayload) {
          anyStale = true;
          const staleGames = normalizeLiveVerticalFeeds(vertical, res.cachedPayload, true);
          staleCount = staleGames.length;
          collectedGames.push(...staleGames);
        }
        metrics.verticalHealth.set(vertical, {
          vertical,
          label: ep.label,
          endpoint: ep.live,
          status:
            res.code === 'UNSUBSCRIBED'
              ? 'UNSUBSCRIBED'
              : res.code === 'RATE_LIMITED'
                ? 'RATE_LIMITED'
                : 'ERROR',
          httpStatus: res.status,
          gamesCount: staleCount,
          lastSyncedAt: res.cachedAt ?? metrics.verticalHealth.get(vertical)?.lastSyncedAt ?? null,
          lastError: res.message,
        });
      }
    })
  );

  // Build truthful featured coverage for all 9 requested games (never fabricating data)
  const featuredSpecs = FEATURED_EGAMES.filter(
    (f) => !options?.vertical || f.vertical === options.vertical
  );
  const featuredCoverage = featuredSpecs.map((spec) => {
    const matched = collectedGames.find(
      (g) =>
        g.featuredKey === spec.key ||
        (g.vertical === spec.vertical &&
          spec.matchTerms.some((t) => `${g.id} ${g.name}`.toLowerCase().includes(t)))
    );
    const vHealth = metrics.verticalHealth.get(spec.vertical);
    if (matched) {
      return {
        key: spec.key,
        name: spec.name,
        vertical: spec.vertical,
        providerHint: spec.providerHint,
        available: true,
        matchedGameId: matched.id,
        status: matched.status,
        reason: matched.unavailableReason,
      };
    }
    const reason =
      authError ||
      (vHealth?.status === 'UNSUBSCRIBED'
        ? `${spec.name} (${VERTICAL_ENDPOINTS[spec.vertical].label}) is not included in your active GameData365 subscription.`
        : vHealth?.status === 'RATE_LIMITED'
          ? 'Temporarily rate limited by GameData365. Data will refresh automatically.'
          : vHealth?.lastError
            ? vHealth.lastError
            : `${spec.name} is not currently returned by your GameData365 subscription feed.`);
    return {
      key: spec.key,
      name: spec.name,
      vertical: spec.vertical,
      providerHint: spec.providerHint,
      available: false,
      matchedGameId: null,
      status: 'UNAVAILABLE' as const,
      reason,
    };
  });

  // Sort: featured games first, then alphabetically
  let visibleGames = collectedGames.sort((a, b) => {
    const aFeat = a.featuredKey ? 0 : 1;
    const bFeat = b.featuredKey ? 0 : 1;
    if (aFeat !== bFeat) return aFeat - bFeat;
    return a.name.localeCompare(b.name);
  });

  const q = options?.search?.trim().toLowerCase();
  if (q) {
    visibleGames = visibleGames.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.provider.toLowerCase().includes(q) ||
        g.verticalLabel.toLowerCase().includes(q) ||
        g.id.toLowerCase().includes(q)
    );
  }

  const verticals = GAMEDATA365_VERTICALS.map((v) => metrics.verticalHealth.get(v)!);
  const error = authError
    ? authError
    : !anyConnected && visibleGames.length === 0
      ? metrics.lastError || 'Unable to synchronize live game feeds from GameData365.'
      : null;

  return {
    configured: true,
    connected: anyConnected,
    syncedAt,
    stale: anyStale,
    games: visibleGames,
    featuredCoverage,
    verticals,
    error,
  };
}

export async function fetchGameData365History(params: {
  vertical: GameData365Vertical;
  gameId: string;
  limit?: number;
  cursor?: string;
  forceRefresh?: boolean;
}): Promise<{
  ok: boolean;
  vertical: GameData365Vertical;
  gameId: string;
  rounds: GameData365Round[];
  nextCursor: string | null;
  fetchedAt: string;
  stale: boolean;
  error: string | null;
}> {
  const safeGameId = params.gameId.trim();
  const limit = Math.max(1, Math.min(100, Math.floor(params.limit || 30)));
  const cursor = params.cursor?.trim();

  if (!SAFE_EGAME_ID_RE.test(safeGameId)) {
    return {
      ok: false,
      vertical: params.vertical,
      gameId: safeGameId,
      rounds: [],
      nextCursor: null,
      fetchedAt: new Date().toISOString(),
      stale: false,
      error: 'Invalid game identifier.',
    };
  }
  if (cursor && !SAFE_CURSOR_RE.test(cursor)) {
    return {
      ok: false,
      vertical: params.vertical,
      gameId: safeGameId,
      rounds: [],
      nextCursor: null,
      fetchedAt: new Date().toISOString(),
      stale: false,
      error: 'Invalid pagination cursor.',
    };
  }

  const ep = VERTICAL_ENDPOINTS[params.vertical];
  const res = await fetchGameData365Path({
    path: ep.history,
    query: {
      game: safeGameId,
      limit,
      cursor,
    },
    ttlMs: TTL_MS.history,
    forceRefresh: params.forceRefresh,
  });

  if (res.ok) {
    const { rows, nextCursor } = extractRowsFromPayload(res.payload);
    const rounds = rows
      .slice(0, limit)
      .map((r, idx) => normalizeRound(r, idx, params.vertical, safeGameId, safeGameId))
      .filter((r): r is GameData365Round => Boolean(r));
    return {
      ok: true,
      vertical: params.vertical,
      gameId: safeGameId,
      rounds,
      nextCursor,
      fetchedAt: res.fetchedAt,
      stale: res.stale,
      error: null,
    };
  }

  if (res.cachedPayload) {
    const { rows, nextCursor } = extractRowsFromPayload(res.cachedPayload);
    const rounds = rows
      .slice(0, limit)
      .map((r, idx) => normalizeRound(r, idx, params.vertical, safeGameId, safeGameId))
      .filter((r): r is GameData365Round => Boolean(r));
    return {
      ok: true,
      vertical: params.vertical,
      gameId: safeGameId,
      rounds,
      nextCursor,
      fetchedAt: res.cachedAt ?? res.fetchedAt,
      stale: true,
      error: res.message,
    };
  }

  return {
    ok: false,
    vertical: params.vertical,
    gameId: safeGameId,
    rounds: [],
    nextCursor: null,
    fetchedAt: res.fetchedAt,
    stale: false,
    error: res.message,
  };
}

export async function fetchGameData365CrashRecords(params?: {
  gameId?: string;
  forceRefresh?: boolean;
}): Promise<{
  ok: boolean;
  records: GameData365PeakRecord[];
  fetchedAt: string;
  stale: boolean;
  error: string | null;
}> {
  const safeGameId = params?.gameId?.trim();
  if (safeGameId && !SAFE_EGAME_ID_RE.test(safeGameId)) {
    return {
      ok: false,
      records: [],
      fetchedAt: new Date().toISOString(),
      stale: false,
      error: 'Invalid game identifier.',
    };
  }

  const res = await fetchGameData365Path({
    path: VERTICAL_ENDPOINTS.crash.records!,
    query: safeGameId ? { game: safeGameId } : undefined,
    ttlMs: TTL_MS.records,
    forceRefresh: params?.forceRefresh,
  });

  const parseRecords = (payload: unknown): GameData365PeakRecord[] => {
    const { rows } = extractRowsFromPayload(payload);
    const out: GameData365PeakRecord[] = [];

    for (let i = 0; i < rows.length; i += 1) {
      const raw = rows[i];
      if (!raw || typeof raw !== 'object') continue;
      const obj = raw as Record<string, unknown>;
      const mult = parseMultiplier(obj);
      const result = formatResultText(obj, 'crash', mult);
      if (!result) continue;
      out.push({
        timeframe: String(obj.timeframe ?? obj.period ?? obj.window ?? obj.slug ?? 'Record').trim(),
        gameId: String(obj.game_id ?? obj.gameId ?? obj.game ?? safeGameId ?? 'crash').trim(),
        gameName: String(obj.game_name ?? obj.gameName ?? obj.name ?? safeGameId ?? 'Crash Game').trim(),
        multiplier: mult,
        result,
        timestamp: parseIsoTimestamp(obj.timestamp ?? obj.created_at ?? obj.at ?? obj.date),
        roundId: obj.round_id || obj.roundId || obj.id ? String(obj.round_id ?? obj.roundId ?? obj.id) : null,
      });
    }
    return out;
  };

  if (res.ok) {
    return {
      ok: true,
      records: parseRecords(res.payload),
      fetchedAt: res.fetchedAt,
      stale: res.stale,
      error: null,
    };
  }

  if (res.cachedPayload) {
    return {
      ok: true,
      records: parseRecords(res.cachedPayload),
      fetchedAt: res.cachedAt ?? res.fetchedAt,
      stale: true,
      error: res.message,
    };
  }

  return {
    ok: false,
    records: [],
    fetchedAt: res.fetchedAt,
    stale: false,
    error: res.message,
  };
}

export async function fetchGameData365Meta(params?: {
  vertical?: GameData365Vertical;
  forceRefresh?: boolean;
}): Promise<{
  ok: boolean;
  vertical: GameData365Vertical;
  meta: unknown;
  fetchedAt: string;
  stale: boolean;
  error: string | null;
}> {
  const vertical = params?.vertical ?? 'crash';
  const res = await fetchGameData365Path({
    path: VERTICAL_ENDPOINTS[vertical].meta,
    ttlMs: TTL_MS.meta,
    forceRefresh: params?.forceRefresh,
  });

  if (res.ok) {
    return {
      ok: true,
      vertical,
      meta: res.payload,
      fetchedAt: res.fetchedAt,
      stale: res.stale,
      error: null,
    };
  }

  return {
    ok: false,
    vertical,
    meta: res.cachedPayload ?? null,
    fetchedAt: res.cachedAt ?? res.fetchedAt,
    stale: Boolean(res.cachedPayload),
    error: res.message,
  };
}

export function getGameData365MonitorStatus(): GameData365MonitorStatus {
  const configured = Boolean(readGameData365ApiKey());
  const verticals = GAMEDATA365_VERTICALS.map((v) => {
    const h = metrics.verticalHealth.get(v)!;
    return configured
      ? { ...h }
      : {
          ...h,
          status: 'UNCONFIGURED' as const,
          lastError: 'GAMEDATA365_API_KEY is not configured.',
        };
  });

  const anyConnected = configured && verticals.some((v) => v.status === 'CONNECTED');
  const nowMs = Date.now();
  const isRateLimited = configured && metrics.backoffUntilMs > nowMs;
  const totalLookups = metrics.cacheHits + metrics.cacheMisses;
  const cacheHitRate = totalLookups > 0 ? Math.round((metrics.cacheHits / totalLookups) * 100) : 0;

  let status: GameData365MonitorStatus['status'];
  if (!configured) {
    status = 'UNCONFIGURED';
  } else if (isRateLimited) {
    status = 'RATE_LIMITED';
  } else if (anyConnected) {
    const hasError = verticals.some((v) => v.status === 'ERROR');
    status = hasError ? 'DEGRADED' : 'CONNECTED';
  } else if (metrics.lastSuccessfulSyncAt) {
    status = 'DEGRADED';
  } else {
    status = 'DISCONNECTED';
  }

  return {
    configured,
    connected: anyConnected || (configured && Boolean(metrics.lastSuccessfulSyncAt) && !isRateLimited),
    status,
    baseUrl: getGameData365BaseUrl(),
    authHeader: 'X-API-Key',
    envVarName: 'GAMEDATA365_API_KEY',
    lastSuccessfulSyncAt: metrics.lastSuccessfulSyncAt,
    lastAttemptAt: metrics.lastAttemptAt,
    lastFailedAt: metrics.lastFailedAt,
    lastError: configured ? metrics.lastError : 'GAMEDATA365_API_KEY is not set in server environment variables.',
    recentErrors: [...metrics.recentErrors],
    totalRequests: metrics.totalRequests,
    successfulRequests: metrics.successfulRequests,
    failedRequests: metrics.failedRequests,
    http429Errors: metrics.http429Errors,
    cacheHits: metrics.cacheHits,
    cacheMisses: metrics.cacheMisses,
    dedupedRequests: metrics.dedupedRequests,
    cacheHitRate,
    rateLimitLimit: metrics.rateLimitLimit,
    rateLimitRemaining: metrics.rateLimitRemaining,
    rateLimitResetAt: metrics.rateLimitResetAt,
    planInfo: metrics.planInfo ? { ...metrics.planInfo } : null,
    backoffUntil: metrics.backoffUntilMs > nowMs ? new Date(metrics.backoffUntilMs).toISOString() : null,
    activeInFlight: inFlightRequests.size,
    cachedEntriesCount: responseCache.size,
    ttlPolicySeconds: {
      live: Math.round(TTL_MS.live / 1000),
      history: Math.round(TTL_MS.history / 1000),
      records: Math.round(TTL_MS.records / 1000),
      meta: Math.round(TTL_MS.meta / 1000),
    },
    verticals,
  };
}

export async function testGameData365Connection(): Promise<{
  ok: boolean;
  message: string;
  monitor: GameData365MonitorStatus;
}> {
  if (!readGameData365ApiKey()) {
    return {
      ok: false,
      message:
        'GAMEDATA365_API_KEY is not configured. Add it in Settings -> Secrets or your Vercel Environment Variables.',
      monitor: getGameData365MonitorStatus(),
    };
  }

  const [live, meta] = await Promise.all([
    fetchGameData365LiveDashboard({ forceRefresh: true }),
    fetchGameData365Meta({ vertical: 'crash', forceRefresh: true }),
  ]);

  const monitor = getGameData365MonitorStatus();
  const connectedCount = monitor.verticals.filter((v) => v.status === 'CONNECTED').length;
  const ok = live.connected || meta.ok;
  const message = ok
    ? `Connected to ${monitor.baseUrl}. Synced ${live.games.length} live game feeds across ${connectedCount} active vertical(s).`
    : live.error || meta.error || 'Unable to connect to GameData365 API. Check your key and subscription.';

  return { ok, message, monitor };
}
