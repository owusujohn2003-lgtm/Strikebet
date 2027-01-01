/**
 * Centralized server-side Highlightly Football API service.
 *
 * Responsibilities:
 * - Single gateway for ALL Highlightly HTTP requests (API key never leaves the server).
 * - Multi-tier shared server-side caching (live 30s, fixtures 60s, leagues/teams 18h, completed matches 6h).
 * - In-flight request deduplication so concurrent users share a single upstream call.
 * - Concurrency semaphore limiting simultaneous outbound requests.
 * - HTTP 429 & rate-limit header inspection (x-ratelimit-requests-limit, x-ratelimit-requests-remaining, Retry-After).
 * - Exponential backoff with jitter and hard stop when daily quota is exhausted.
 * - Stale-cache fallback preserving the last successful response with timestamp (never invents fake matches).
 * - Full operational telemetry for the Admin API Monitoring dashboard.
 */

export const ALLOWED_HIGHLIGHTLY_HOSTS = new Set([
  'soccer.highlightly.net',
  'sports.highlightly.net',
  'football-highlights-api.p.rapidapi.com',
  'sport-highlights-api.p.rapidapi.com',
]);

export const DEFAULT_HIGHLIGHTLY_BASE_URL = 'https://soccer.highlightly.net';

export const HIGHLIGHTLY_TTL = {
  LIVE_MS: 30_000, // 30s (within 20-30s target, balances freshness & subscription limits)
  FIXTURES_MS: 60_000, // 60s for football fixtures
  LEAGUES_AND_TEAMS_MS: 18 * 60 * 60_000, // 18h (within 12-24h target)
  MATCH_DETAILS_LIVE_MS: 30_000, // 30s for live match events/stats
  MATCH_DETAILS_UPCOMING_MS: 5 * 60_000, // 5m for upcoming match details
  MATCH_DETAILS_COMPLETED_MS: 6 * 60 * 60_000, // 6h for completed (FT) match details
} as const;

export const HIGHLIGHTLY_MAX_PAGE_LIMIT = 100;

const MAX_CONCURRENT_REQUESTS = 2;
const MAX_CACHE_ENTRIES = 250;
const BASE_BACKOFF_MS = 30_000; // 30s initial backoff on 429
const MAX_BACKOFF_MS = 15 * 60_000; // 15m cap on exponential backoff
const ERROR_BACKOFF_MS = 30_000; // 30s cooldown on 5xx / network error
const DEFAULT_QUOTA_EXHAUSTED_COOLDOWN_MS = 60 * 60_000; // 1h minimum pause if reset header missing

export type HighlightlyProviderHealthStatus =
  | 'UNCONFIGURED'
  | 'HEALTHY'
  | 'DEGRADED_CACHED'
  | 'RATE_LIMITED'
  | 'QUOTA_EXHAUSTED';

export interface HighlightlyCallResult<T> {
  data: T;
  fromCache: boolean;
  stale: boolean;
  deduped: boolean;
  fetchedAt: string;
  warning?: string;
}

export interface HighlightlyMonitorSnapshot {
  provider: 'HIGHLIGHTLY';
  configured: boolean;
  baseUrl: string;
  timezone: 'Africa/Accra';
  status: HighlightlyProviderHealthStatus;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  http429Errors: number;
  cacheHits: number;
  cacheMisses: number;
  dedupedRequests: number;
  cacheHitRate: number; // 0..100 rounded to 1 decimal
  rateLimitLimit: number | null;
  rateLimitRemaining: number | null;
  rateLimitResetAt: string | null;
  quotaExhausted: boolean;
  quotaExhaustedAt: string | null;
  backoffUntil: string | null;
  consecutive429s: number;
  activeInFlight: number;
  queuedRequests: number;
  cachedEntriesCount: number;
  lastSuccessfulRequestAt: string | null;
  lastFailedRequestAt: string | null;
  lastError: string | null;
  ttlPolicySeconds: {
    live: number;
    fixtures: number;
    leaguesAndTeams: number;
    completedMatch: number;
  };
}

interface CacheEntry<T> {
  data: T;
  fetchedAtMs: number;
  expiresAtMs: number;
}

export class HighlightlyError extends Error {
  status: number;
  code: 'UNCONFIGURED' | 'RATE_LIMITED' | 'QUOTA_EXHAUSTED' | 'AUTH_ERROR' | 'UPSTREAM_ERROR';
  retryAfterMs?: number;

  constructor(
    message: string,
    status: number,
    code: 'UNCONFIGURED' | 'RATE_LIMITED' | 'QUOTA_EXHAUSTED' | 'AUTH_ERROR' | 'UPSTREAM_ERROR',
    retryAfterMs?: number
  ) {
    super(message);
    this.name = 'HighlightlyError';
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
}

export function readHighlightlyApiKey(): string | null {
  const key =
    process.env.HIGHLIGHTLY_API_KEY?.trim() ||
    process.env.HIGHLIGHTLY_KEY?.trim() ||
    process.env.RAPIDAPI_KEY?.trim() ||
    process.env.X_RAPIDAPI_KEY?.trim() ||
    '';
  return key.length > 0 ? key : null;
}

export function getHighlightlyBaseUrl(): string {
  const rapidHost = process.env.HIGHLIGHTLY_RAPIDAPI_HOST?.trim().toLowerCase();
  const raw = process.env.HIGHLIGHTLY_BASE_URL?.trim();
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (
        parsed.protocol === 'https:' &&
        ALLOWED_HIGHLIGHTLY_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        return parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      // Fall through to RapidAPI host or direct default
    }
  }
  if (rapidHost && ALLOWED_HIGHLIGHTLY_HOSTS.has(rapidHost)) {
    return `https://${rapidHost}`;
  }
  return DEFAULT_HIGHLIGHTLY_BASE_URL;
}

export function isHighlightlyRapidApiMode(baseUrl = getHighlightlyBaseUrl()): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host.endsWith('.rapidapi.com') || Boolean(process.env.HIGHLIGHTLY_RAPIDAPI_HOST?.trim());
  } catch {
    return false;
  }
}

function parseOptionalInt(val: string | null): number | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const n = Number.parseInt(trimmed, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseRetryAfterMs(headerValue: string | null, nowMs: number): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  // Format 1: delta-seconds (e.g. "120")
  if (/^\d+$/.test(trimmed)) {
    const sec = Number.parseInt(trimmed, 10);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(sec * 1000, 24 * 60 * 60_000);
    }
  }

  // Format 2: HTTP-date (e.g. "Wed, 21 Oct 2026 07:28:00 GMT")
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate) && parsedDate > nowMs) {
    return Math.min(parsedDate - nowMs, 24 * 60 * 60_000);
  }

  return null;
}

function parseResetTimestampMs(headerValue: string | null, nowMs: number): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  if (/^\d+$/.test(trimmed)) {
    const num = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(num) || num <= 0) return null;
    // Heuristic: > 1e12 = epoch ms, > 1e9 = epoch seconds, otherwise delta seconds
    if (num > 1_000_000_000_000) return num;
    if (num > 1_000_000_000) return num * 1000;
    return nowMs + num * 1000;
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate) && parsedDate > nowMs) {
    return parsedDate;
  }
  return null;
}

function nextUtcMidnightMs(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 1, 0);
}

export interface HighlightlyServiceOptions {
  fetchImpl?: typeof fetch;
  nowImpl?: () => number;
  randomImpl?: () => number;
  getApiKey?: () => string | null;
  getBaseUrl?: () => string;
  maxConcurrent?: number;
}

export class HighlightlyApiService {
  private readonly fetchImpl: typeof fetch;
  private readonly nowImpl: () => number;
  private readonly randomImpl: () => number;
  private readonly getApiKeyFn: () => string | null;
  private readonly getBaseUrlFn: () => string;
  private readonly maxConcurrent: number;

  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<HighlightlyCallResult<unknown>>>();
  private activeRequests = 0;
  private readonly waitQueue: Array<() => void> = [];

  // Telemetry & rate-limit state
  private totalRequests = 0;
  private successfulRequests = 0;
  private failedRequests = 0;
  private http429Errors = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private dedupedRequests = 0;

  private rateLimitLimit: number | null = null;
  private rateLimitRemaining: number | null = null;
  private rateLimitResetAtMs: number | null = null;
  private quotaExhaustedAtMs: number | null = null;
  private backoffUntilMs = 0;
  private consecutive429s = 0;

  private lastSuccessfulRequestAtMs: number | null = null;
  private lastFailedRequestAtMs: number | null = null;
  private lastError: string | null = null;

  constructor(options?: HighlightlyServiceOptions) {
    this.fetchImpl = options?.fetchImpl ?? fetch;
    this.nowImpl = options?.nowImpl ?? (() => Date.now());
    this.randomImpl = options?.randomImpl ?? (() => Math.random());
    this.getApiKeyFn = options?.getApiKey ?? readHighlightlyApiKey;
    this.getBaseUrlFn = options?.getBaseUrl ?? getHighlightlyBaseUrl;
    this.maxConcurrent = Math.max(1, options?.maxConcurrent ?? MAX_CONCURRENT_REQUESTS);
  }

  private pruneCacheIfNeeded(): void {
    if (this.cache.size <= MAX_CACHE_ENTRIES) return;
    // Evict oldest fetched entries first
    const entries = Array.from(this.cache.entries()).sort(
      (a, b) => a[1].fetchedAtMs - b[1].fetchedAtMs
    );
    const toDrop = this.cache.size - MAX_CACHE_ENTRIES;
    for (let i = 0; i < toDrop; i += 1) {
      this.cache.delete(entries[i][0]);
    }
  }

  private async acquireConcurrencySlot(): Promise<void> {
    if (this.activeRequests < this.maxConcurrent) {
      this.activeRequests += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      this.waitQueue.push(() => {
        this.activeRequests += 1;
        resolve();
      });
    });
  }

  private releaseConcurrencySlot(): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }

  private isQuotaExhaustedNow(nowMs: number): boolean {
    if (this.quotaExhaustedAtMs === null) return false;
    const resetAt =
      this.rateLimitResetAtMs ??
      Math.max(this.quotaExhaustedAtMs + DEFAULT_QUOTA_EXHAUSTED_COOLDOWN_MS, this.backoffUntilMs);
    if (nowMs >= resetAt) {
      // Reset window has elapsed; allow a fresh probe request
      this.quotaExhaustedAtMs = null;
      if (this.rateLimitRemaining === 0) {
        this.rateLimitRemaining = null;
      }
      return false;
    }
    return true;
  }

  private computeExponentialBackoffWithJitterMs(retryAfterMs: number | null): number {
    const exponent = Math.max(0, Math.min(this.consecutive429s - 1, 6));
    const exponentialMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, exponent));
    const jitterMs = Math.round(exponentialMs * 0.3 * this.randomImpl());
    const computed = Math.min(MAX_BACKOFF_MS, exponentialMs + jitterMs);
    if (retryAfterMs !== null && retryAfterMs > computed) {
      return retryAfterMs + Math.round(Math.min(10_000, retryAfterMs * 0.1) * this.randomImpl());
    }
    return computed;
  }

  private updateRateLimitHeaders(headers: Headers, nowMs: number, status: number): number | null {
    const limit =
      parseOptionalInt(headers.get('x-ratelimit-requests-limit')) ??
      parseOptionalInt(headers.get('x-ratelimit-limit')) ??
      parseOptionalInt(headers.get('ratelimit-limit'));
    const remaining =
      parseOptionalInt(headers.get('x-ratelimit-requests-remaining')) ??
      parseOptionalInt(headers.get('x-ratelimit-remaining')) ??
      parseOptionalInt(headers.get('ratelimit-remaining'));
    const resetAtMs =
      parseResetTimestampMs(headers.get('x-ratelimit-requests-reset'), nowMs) ??
      parseResetTimestampMs(headers.get('x-ratelimit-reset'), nowMs) ??
      parseResetTimestampMs(headers.get('ratelimit-reset'), nowMs);
    const retryAfterMs = parseRetryAfterMs(headers.get('retry-after'), nowMs);

    if (limit !== null) this.rateLimitLimit = limit;
    if (remaining !== null) this.rateLimitRemaining = remaining;
    if (resetAtMs !== null) this.rateLimitResetAtMs = resetAtMs;

    // Detect daily quota exhaustion whenever remaining hits 0
    if (remaining === 0) {
      if (this.quotaExhaustedAtMs === null) {
        this.quotaExhaustedAtMs = nowMs;
      }
      const fallbackReset = retryAfterMs
        ? nowMs + retryAfterMs
        : Math.max(nowMs + DEFAULT_QUOTA_EXHAUSTED_COOLDOWN_MS, nextUtcMidnightMs(nowMs));
      const targetReset = resetAtMs ?? fallbackReset;
      this.rateLimitResetAtMs = targetReset;
      this.backoffUntilMs = Math.max(this.backoffUntilMs, targetReset);
      if (status === 429) {
        this.lastError = `Highlightly daily API quota exhausted (0${limit ? ` / ${limit}` : ''} remaining). Retries paused until ${new Date(targetReset).toISOString()}.`;
      }
    }

    return retryAfterMs;
  }

  /**
   * Executes a cached, deduplicated, rate-limit-aware GET request against Highlightly API.
   */
  async request<T = unknown>(
    endpointPath: string,
    params: Record<string, string | number | undefined>,
    ttlMs: number,
    options?: { forceRefresh?: boolean }
  ): Promise<HighlightlyCallResult<T>> {
    const apiKey = this.getApiKeyFn();
    if (!apiKey) {
      throw new HighlightlyError(
        'HIGHLIGHTLY_API_KEY is not configured on this server. Add HIGHLIGHTLY_API_KEY in Vercel Environment Variables to stream live football games from Highlightly.',
        503,
        'UNCONFIGURED'
      );
    }

    const baseUrl = this.getBaseUrlFn().replace(/\/+$/, '');
    const safePath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
    const url = new URL(`${baseUrl}${safePath}`);
    if (url.protocol !== 'https:' || !ALLOWED_HIGHLIGHTLY_HOSTS.has(url.hostname.toLowerCase())) {
      throw new HighlightlyError('Invalid Highlightly endpoint host.', 400, 'UPSTREAM_ERROR');
    }

    for (const key of Object.keys(params).sort()) {
      const val = params[key];
      if (val !== undefined && val !== '') {
        url.searchParams.set(key, String(val));
      }
    }

    const cacheKey = url.toString();
    const nowMs = this.nowImpl();
    const cached = this.cache.get(cacheKey) as CacheEntry<T> | undefined;

    // 1. Fresh cache hit (shared across all users)
    if (cached && !options?.forceRefresh && nowMs < cached.expiresAtMs) {
      this.cacheHits += 1;
      return {
        data: cached.data,
        fromCache: true,
        stale: false,
        deduped: false,
        fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
      };
    }

    // 2. Hard stop when daily quota is exhausted — never retry until reset
    if (this.isQuotaExhaustedNow(nowMs)) {
      const resetIso = this.rateLimitResetAtMs
        ? new Date(this.rateLimitResetAtMs).toISOString()
        : null;
      const quotaMsg = `Highlightly daily API quota is exhausted${resetIso ? ` (resets at ${resetIso})` : ''}. Outbound retries are paused.`;
      if (cached) {
        this.cacheHits += 1;
        return {
          data: cached.data,
          fromCache: true,
          stale: true,
          deduped: false,
          fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
          warning: `${quotaMsg} Displaying cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`,
        };
      }
      throw new HighlightlyError(
        quotaMsg,
        429,
        'QUOTA_EXHAUSTED',
        this.rateLimitResetAtMs ? Math.max(0, this.rateLimitResetAtMs - nowMs) : undefined
      );
    }

    // 3. Respect active backoff window EVEN WHEN no cache exists (prevents 429 retry storms)
    if (nowMs < this.backoffUntilMs) {
      const remainingSec = Math.max(1, Math.ceil((this.backoffUntilMs - nowMs) / 1000));
      const cooldownMsg = `Highlightly API rate-limit backoff active (${remainingSec}s remaining).`;
      if (cached) {
        this.cacheHits += 1;
        return {
          data: cached.data,
          fromCache: true,
          stale: true,
          deduped: false,
          fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
          warning: `${cooldownMsg} Displaying cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`,
        };
      }
      throw new HighlightlyError(
        `${cooldownMsg} No cached snapshot is available yet; please try again shortly.`,
        429,
        'RATE_LIMITED',
        this.backoffUntilMs - nowMs
      );
    }

    // 4. In-flight request deduplication (concurrent callers share one outbound request)
    const existingInFlight = this.inFlight.get(cacheKey) as
      | Promise<HighlightlyCallResult<T>>
      | undefined;
    if (existingInFlight) {
      this.dedupedRequests += 1;
      const shared = await existingInFlight;
      return {
        ...shared,
        deduped: true,
      };
    }

    this.cacheMisses += 1;

    const execPromise: Promise<HighlightlyCallResult<T>> = (async () => {
      await this.acquireConcurrencySlot();
      try {
        // Re-check cache & backoff after waiting in concurrency queue
        const postQueueNow = this.nowImpl();
        const freshCached = this.cache.get(cacheKey) as CacheEntry<T> | undefined;
        if (freshCached && !options?.forceRefresh && postQueueNow < freshCached.expiresAtMs) {
          this.cacheHits += 1;
          return {
            data: freshCached.data,
            fromCache: true,
            stale: false,
            deduped: true,
            fetchedAt: new Date(freshCached.fetchedAtMs).toISOString(),
          };
        }
        if (this.isQuotaExhaustedNow(postQueueNow) || postQueueNow < this.backoffUntilMs) {
          if (freshCached) {
            this.cacheHits += 1;
            return {
              data: freshCached.data,
              fromCache: true,
              stale: true,
              deduped: false,
              fetchedAt: new Date(freshCached.fetchedAtMs).toISOString(),
              warning: this.lastError ?? 'Highlightly API temporarily rate-limited; showing cached data.',
            };
          }
          throw new HighlightlyError(
            this.lastError ?? 'Highlightly API rate limit active. Retries paused.',
            429,
            this.isQuotaExhaustedNow(postQueueNow) ? 'QUOTA_EXHAUSTED' : 'RATE_LIMITED'
          );
        }

        this.totalRequests += 1;
        const headers: Record<string, string> = {
          'x-rapidapi-key': apiKey,
          Accept: 'application/json',
        };
        const rapidHostEnv = process.env.HIGHLIGHTLY_RAPIDAPI_HOST?.trim().toLowerCase();
        if (url.hostname.toLowerCase().endsWith('.rapidapi.com')) {
          headers['x-rapidapi-host'] =
            rapidHostEnv && ALLOWED_HIGHLIGHTLY_HOSTS.has(rapidHostEnv)
              ? rapidHostEnv
              : url.hostname;
        } else if (rapidHostEnv && ALLOWED_HIGHLIGHTLY_HOSTS.has(rapidHostEnv)) {
          headers['x-rapidapi-host'] = rapidHostEnv;
        }
        const response = await this.fetchImpl(url.toString(), {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(10_000),
        });

        const respNowMs = this.nowImpl();
        const retryAfterMs = this.updateRateLimitHeaders(response.headers, respNowMs, response.status);

        if (!response.ok) {
          this.failedRequests += 1;
          this.lastFailedRequestAtMs = respNowMs;

          if (response.status === 429) {
            this.http429Errors += 1;
            this.consecutive429s += 1;

            const isExhausted = this.rateLimitRemaining === 0 || this.isQuotaExhaustedNow(respNowMs);
            if (isExhausted && this.quotaExhaustedAtMs === null) {
              this.quotaExhaustedAtMs = respNowMs;
            }

            const backoffMs = this.computeExponentialBackoffWithJitterMs(retryAfterMs);
            this.backoffUntilMs = Math.max(this.backoffUntilMs, respNowMs + backoffMs);

            const waitSec = Math.max(1, Math.ceil((this.backoffUntilMs - respNowMs) / 1000));
            const msg = isExhausted
              ? `Highlightly daily API quota exhausted (HTTP 429). Retries stopped until ${this.rateLimitResetAtMs ? new Date(this.rateLimitResetAtMs).toISOString() : `backoff ends (${waitSec}s)`}.`
              : `Highlightly API rate limit reached (HTTP 429). Exponential backoff active for ${waitSec}s.`;
            this.lastError = msg;

            if (cached) {
              return {
                data: cached.data,
                fromCache: true,
                stale: true,
                deduped: false,
                fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
                warning: `${msg} Showing cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`,
              };
            }
            throw new HighlightlyError(
              msg,
              429,
              isExhausted ? 'QUOTA_EXHAUSTED' : 'RATE_LIMITED',
              this.backoffUntilMs - respNowMs
            );
          }

          const isAuth = response.status === 401 || response.status === 403;
          this.backoffUntilMs = Math.max(this.backoffUntilMs, respNowMs + ERROR_BACKOFF_MS);
          const msg = isAuth
            ? `Highlightly API authentication rejected (HTTP ${response.status}). Verify HIGHLIGHTLY_API_KEY and HIGHLIGHTLY_BASE_URL in Vercel Environment Variables.`
            : `Highlightly API responded with HTTP ${response.status}.`;
          this.lastError = msg;

          if (cached) {
            return {
              data: cached.data,
              fromCache: true,
              stale: true,
              deduped: false,
              fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
              warning: `${msg} Showing cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`,
            };
          }
          throw new HighlightlyError(msg, response.status, isAuth ? 'AUTH_ERROR' : 'UPSTREAM_ERROR');
        }

        const payload = (await response.json().catch(() => ({}))) as T;
        this.successfulRequests += 1;
        this.lastSuccessfulRequestAtMs = respNowMs;
        this.consecutive429s = 0;
        if (!this.isQuotaExhaustedNow(respNowMs)) {
          this.lastError = null;
        }

        this.cache.set(cacheKey, {
          data: payload,
          fetchedAtMs: respNowMs,
          expiresAtMs: respNowMs + ttlMs,
        });
        this.pruneCacheIfNeeded();

        return {
          data: payload,
          fromCache: false,
          stale: false,
          deduped: false,
          fetchedAt: new Date(respNowMs).toISOString(),
        };
      } catch (err) {
        if (err instanceof HighlightlyError) {
          throw err;
        }
        const errNowMs = this.nowImpl();
        this.failedRequests += 1;
        this.lastFailedRequestAtMs = errNowMs;
        this.backoffUntilMs = Math.max(this.backoffUntilMs, errNowMs + ERROR_BACKOFF_MS);
        const msg = err instanceof Error ? err.message : 'Unable to reach Highlightly API.';
        this.lastError = msg;

        if (cached) {
          return {
            data: cached.data,
            fromCache: true,
            stale: true,
            deduped: false,
            fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
            warning: `${msg} Showing cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`,
          };
        }
        throw new HighlightlyError(msg, 502, 'UPSTREAM_ERROR');
      } finally {
        this.releaseConcurrencySlot();
        this.inFlight.delete(cacheKey);
      }
    })();

    this.inFlight.set(cacheKey, execPromise as Promise<HighlightlyCallResult<unknown>>);
    return execPromise;
  }

  getMonitorSnapshot(): HighlightlyMonitorSnapshot {
    const nowMs = this.nowImpl();
    const configured = Boolean(this.getApiKeyFn());
    const quotaExhausted = this.isQuotaExhaustedNow(nowMs);
    const inBackoff = nowMs < this.backoffUntilMs;

    let status: HighlightlyProviderHealthStatus;
    if (!configured) {
      status = 'UNCONFIGURED';
    } else if (quotaExhausted) {
      status = 'QUOTA_EXHAUSTED';
    } else if (inBackoff && this.consecutive429s > 0) {
      status = 'RATE_LIMITED';
    } else if (inBackoff || (this.lastFailedRequestAtMs && (!this.lastSuccessfulRequestAtMs || this.lastFailedRequestAtMs > this.lastSuccessfulRequestAtMs))) {
      status = 'DEGRADED_CACHED';
    } else {
      status = 'HEALTHY';
    }

    const totalLookups = this.cacheHits + this.dedupedRequests + this.cacheMisses;
    const cacheHitRate =
      totalLookups > 0
        ? Math.round(((this.cacheHits + this.dedupedRequests) / totalLookups) * 1000) / 10
        : 0;

    return {
      provider: 'HIGHLIGHTLY',
      configured,
      baseUrl: this.getBaseUrlFn(),
      timezone: 'Africa/Accra',
      status,
      totalRequests: this.totalRequests,
      successfulRequests: this.successfulRequests,
      failedRequests: this.failedRequests,
      http429Errors: this.http429Errors,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      dedupedRequests: this.dedupedRequests,
      cacheHitRate,
      rateLimitLimit: this.rateLimitLimit,
      rateLimitRemaining: this.rateLimitRemaining,
      rateLimitResetAt: this.rateLimitResetAtMs
        ? new Date(this.rateLimitResetAtMs).toISOString()
        : null,
      quotaExhausted,
      quotaExhaustedAt: this.quotaExhaustedAtMs
        ? new Date(this.quotaExhaustedAtMs).toISOString()
        : null,
      backoffUntil: inBackoff ? new Date(this.backoffUntilMs).toISOString() : null,
      consecutive429s: this.consecutive429s,
      activeInFlight: this.activeRequests,
      queuedRequests: this.waitQueue.length,
      cachedEntriesCount: this.cache.size,
      lastSuccessfulRequestAt: this.lastSuccessfulRequestAtMs
        ? new Date(this.lastSuccessfulRequestAtMs).toISOString()
        : null,
      lastFailedRequestAt: this.lastFailedRequestAtMs
        ? new Date(this.lastFailedRequestAtMs).toISOString()
        : null,
      lastError: this.lastError,
      ttlPolicySeconds: {
        live: Math.round(HIGHLIGHTLY_TTL.LIVE_MS / 1000),
        fixtures: Math.round(HIGHLIGHTLY_TTL.FIXTURES_MS / 1000),
        leaguesAndTeams: Math.round(HIGHLIGHTLY_TTL.LEAGUES_AND_TEAMS_MS / 1000),
        completedMatch: Math.round(HIGHLIGHTLY_TTL.MATCH_DETAILS_COMPLETED_MS / 1000),
      },
    };
  }
}

/** Singleton shared across all Express routes and users in the Node/Vercel runtime. */
export const highlightlyService = new HighlightlyApiService();
