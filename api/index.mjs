var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server.ts
import crypto4 from "crypto";
import dotenv from "dotenv";
import express from "express";
import fs2 from "fs";
import path2 from "path";

// server/casinoProviders.ts
import crypto from "crypto";
var DEFAULT_CASINO_CATEGORIES = [
  { key: "POPULAR", label: "Popular Games", enabled: true },
  { key: "SLOTS", label: "Slots", enabled: true },
  { key: "LIVE_CASINO", label: "Live Casino", enabled: true },
  { key: "TABLE_GAMES", label: "Table Games", enabled: true },
  { key: "CRASH_GAMES", label: "Crash Games", enabled: true },
  { key: "NEW_GAMES", label: "New Games", enabled: true }
];
var PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^::1$/,
  /^\[::1\]$/,
  /\.local$/i
];
function validateSafeHttpsBaseUrl(raw) {
  if (!raw?.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    if (PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) return null;
    return parsed;
  } catch {
    return null;
  }
}
function sanitizeHttpsUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return null;
    if (PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
function mapCategory(raw) {
  const s = String(raw ?? "").toUpperCase();
  if (s.includes("LIVE")) return "LIVE_CASINO";
  if (s.includes("TABLE") || s.includes("ROULETTE") || s.includes("BLACKJACK") || s.includes("BACCARAT")) {
    return "TABLE_GAMES";
  }
  if (s.includes("CRASH") || s.includes("AVIATOR") || s.includes("INSTANT")) return "CRASH_GAMES";
  if (s.includes("NEW")) return "NEW_GAMES";
  if (s.includes("POPULAR") || s.includes("HOT") || s.includes("FEATURED")) return "POPULAR";
  return "SLOTS";
}
function getCasinoProviderStatus() {
  const missingEnvKeys = [];
  const safeBase = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL);
  if (!safeBase) missingEnvKeys.push("CASINO_AGGREGATOR_URL");
  if (!process.env.CASINO_AGGREGATOR_API_KEY?.trim()) missingEnvKeys.push("CASINO_AGGREGATOR_API_KEY");
  if (!process.env.CASINO_OPERATOR_ID?.trim()) missingEnvKeys.push("CASINO_OPERATOR_ID");
  if (!process.env.CASINO_SIGNING_SECRET?.trim()) missingEnvKeys.push("CASINO_SIGNING_SECRET");
  const providerName = process.env.CASINO_PROVIDER_NAME?.trim() || "Licensed Casino Aggregator";
  const configured = missingEnvKeys.length === 0;
  return {
    configured,
    providerName,
    missingEnvKeys,
    message: configured ? `${providerName} API credentials detected.` : "No licensed casino aggregator is connected yet. Add the required server-side environment variables and complete provider onboarding to display real playable casino titles."
  };
}
var cachedCatalogue = null;
var lastCasinoError = null;
function getLastCasinoError() {
  return lastCasinoError;
}
async function fetchCasinoCatalogue(options) {
  const status = getCasinoProviderStatus();
  if (!status.configured) {
    return { status, games: [] };
  }
  const baseUrl = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL);
  const apiKey = process.env.CASINO_AGGREGATOR_API_KEY.trim();
  const operatorId = process.env.CASINO_OPERATOR_ID.trim();
  let allGames = [];
  if (cachedCatalogue && Date.now() - cachedCatalogue.atMs < 12e4) {
    allGames = cachedCatalogue.games;
  } else {
    try {
      const endpoint = new URL("/games", baseUrl);
      endpoint.searchParams.set("operatorId", operatorId);
      const response = await fetch(endpoint.toString(), {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(1e4)
      });
      if (!response.ok) {
        const message = `Casino aggregator responded with HTTP ${response.status}. Verify CASINO_AGGREGATOR_URL and CASINO_AGGREGATOR_API_KEY.`;
        lastCasinoError = { message, at: (/* @__PURE__ */ new Date()).toISOString() };
        return { status, games: [], error: message };
      }
      const payload = await response.json();
      const rows = Array.isArray(payload.games) ? payload.games : Array.isArray(payload.data) ? payload.data : [];
      allGames = rows.map((raw) => {
        if (!raw || typeof raw !== "object") return null;
        const item = raw;
        const id = String(item.id ?? item.gameId ?? item.code ?? "").trim();
        const name = String(item.name ?? item.title ?? "").trim();
        if (!id || !name) return null;
        const rtpRaw = Number(item.rtp ?? item.rtpPercent);
        return {
          id,
          name,
          provider: String(item.provider ?? item.studio ?? status.providerName).trim(),
          category: mapCategory(item.category ?? item.type),
          thumbnailUrl: sanitizeHttpsUrl(item.thumbnailUrl ?? item.image ?? item.thumbnail),
          supportsDemo: Boolean(item.supportsDemo ?? item.demo ?? false),
          available: item.available !== false,
          rtpPercent: Number.isFinite(rtpRaw) && rtpRaw > 0 && rtpRaw <= 100 ? rtpRaw : void 0
        };
      }).filter((g) => Boolean(g));
      cachedCatalogue = { atMs: Date.now(), games: allGames };
      lastCasinoError = null;
    } catch {
      const message = "Unable to reach the configured casino aggregator within the timeout window.";
      lastCasinoError = { message, at: (/* @__PURE__ */ new Date()).toISOString() };
      return { status, games: [], error: message };
    }
  }
  let filtered = allGames;
  if (options.allowedCategories && options.allowedCategories.size > 0) {
    filtered = filtered.filter((g) => options.allowedCategories.has(g.category));
  }
  const cat = String(options.category ?? "").toUpperCase();
  if (cat && cat !== "ALL") {
    filtered = filtered.filter((g) => g.category === cat);
  }
  const q = String(options.search ?? "").trim().toLowerCase();
  if (q) {
    filtered = filtered.filter(
      (g) => g.name.toLowerCase().includes(q) || g.provider.toLowerCase().includes(q)
    );
  }
  return { status, games: filtered };
}
async function launchCasinoGame(params) {
  const status = getCasinoProviderStatus();
  if (!status.configured) {
    return {
      ok: false,
      code: "UNCONFIGURED",
      message: "Casino launching is unavailable until CASINO_AGGREGATOR_URL, CASINO_AGGREGATOR_API_KEY, CASINO_OPERATOR_ID, and CASINO_SIGNING_SECRET are configured."
    };
  }
  const baseUrl = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL);
  const apiKey = process.env.CASINO_AGGREGATOR_API_KEY.trim();
  const operatorId = process.env.CASINO_OPERATOR_ID.trim();
  const signingSecret = process.env.CASINO_SIGNING_SECRET.trim();
  const sessionRef = `CSN-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;
  const body = JSON.stringify({
    operatorId,
    playerId: params.user.accountId,
    currency: "GHS",
    gameId: params.gameId,
    mode: params.mode,
    sessionRef
  });
  const signature = crypto.createHmac("sha256", signingSecret).update(body).digest("hex");
  try {
    const endpoint = new URL("/launch", baseUrl);
    const response = await fetch(endpoint.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "X-Operator-Signature": signature
      },
      body,
      signal: AbortSignal.timeout(1e4)
    });
    if (!response.ok) {
      const message = `Casino launch rejected by aggregator (HTTP ${response.status}).`;
      lastCasinoError = { message, at: (/* @__PURE__ */ new Date()).toISOString() };
      return { ok: false, code: "PROVIDER_ERROR", message };
    }
    const payload = await response.json();
    const safeUrl = sanitizeHttpsUrl(payload.launchUrl ?? payload.url);
    if (!safeUrl) {
      return {
        ok: false,
        code: "PROVIDER_ERROR",
        message: "Aggregator returned an invalid or non-HTTPS launch URL."
      };
    }
    return { ok: true, launchUrl: safeUrl, sessionRef };
  } catch {
    const message = "Unable to connect to casino aggregator to launch this title.";
    lastCasinoError = { message, at: (/* @__PURE__ */ new Date()).toISOString() };
    return { ok: false, code: "PROVIDER_ERROR", message };
  }
}

// server/highlightlyService.ts
var ALLOWED_HIGHLIGHTLY_HOSTS = /* @__PURE__ */ new Set([
  "sports.highlightly.net",
  "soccer.highlightly.net",
  "football-highlights-api.p.rapidapi.com",
  "sport-highlights-api.p.rapidapi.com"
]);
var DEFAULT_HIGHLIGHTLY_BASE_URL = "https://sports.highlightly.net/football";
var HIGHLIGHTLY_TTL = {
  LIVE_MS: 3e4,
  // 30s (within 20-30s target, balances freshness & subscription limits)
  FIXTURES_MS: 6e4,
  // 60s for football fixtures
  LEAGUES_AND_TEAMS_MS: 18 * 60 * 6e4,
  // 18h (within 12-24h target)
  MATCH_DETAILS_LIVE_MS: 3e4,
  // 30s for live match events/stats
  MATCH_DETAILS_UPCOMING_MS: 5 * 6e4,
  // 5m for upcoming match details
  MATCH_DETAILS_COMPLETED_MS: 6 * 60 * 6e4
  // 6h for completed (FT) match details
};
var HIGHLIGHTLY_MAX_PAGE_LIMIT = 100;
var MAX_CONCURRENT_REQUESTS = 2;
var MAX_CACHE_ENTRIES = 250;
var BASE_BACKOFF_MS = 3e4;
var MAX_BACKOFF_MS = 15 * 6e4;
var ERROR_BACKOFF_MS = 3e4;
var DEFAULT_QUOTA_EXHAUSTED_COOLDOWN_MS = 60 * 6e4;
var HighlightlyError = class extends Error {
  constructor(message, status, code, retryAfterMs) {
    super(message);
    this.name = "HighlightlyError";
    this.status = status;
    this.code = code;
    this.retryAfterMs = retryAfterMs;
  }
};
function readHighlightlyApiKey() {
  const key = process.env.HIGHLIGHTLY_API_KEY?.trim() || process.env.HIGHLIGHTLY_KEY?.trim() || process.env.RAPIDAPI_KEY?.trim() || process.env.X_RAPIDAPI_KEY?.trim() || "";
  return key.length > 0 ? key : null;
}
function getHighlightlyBaseUrl() {
  const raw = process.env.HIGHLIGHTLY_BASE_URL?.trim();
  if (!raw) return DEFAULT_HIGHLIGHTLY_BASE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" && ALLOWED_HIGHLIGHTLY_HOSTS.has(parsed.hostname.toLowerCase())) {
      return parsed.toString().replace(/\/+$/, "");
    }
  } catch {
  }
  return DEFAULT_HIGHLIGHTLY_BASE_URL;
}
function parseOptionalInt(val) {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  const n = Number.parseInt(trimmed, 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function parseRetryAfterMs(headerValue, nowMs) {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const sec = Number.parseInt(trimmed, 10);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(sec * 1e3, 24 * 60 * 6e4);
    }
  }
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate) && parsedDate > nowMs) {
    return Math.min(parsedDate - nowMs, 24 * 60 * 6e4);
  }
  return null;
}
function parseResetTimestampMs(headerValue, nowMs) {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const num = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(num) || num <= 0) return null;
    if (num > 1e12) return num;
    if (num > 1e9) return num * 1e3;
    return nowMs + num * 1e3;
  }
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate) && parsedDate > nowMs) {
    return parsedDate;
  }
  return null;
}
function nextUtcMidnightMs(nowMs) {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 1, 0);
}
var HighlightlyApiService = class {
  constructor(options) {
    this.cache = /* @__PURE__ */ new Map();
    this.inFlight = /* @__PURE__ */ new Map();
    this.activeRequests = 0;
    this.waitQueue = [];
    // Telemetry & rate-limit state
    this.totalRequests = 0;
    this.successfulRequests = 0;
    this.failedRequests = 0;
    this.http429Errors = 0;
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.dedupedRequests = 0;
    this.rateLimitLimit = null;
    this.rateLimitRemaining = null;
    this.rateLimitResetAtMs = null;
    this.quotaExhaustedAtMs = null;
    this.backoffUntilMs = 0;
    this.consecutive429s = 0;
    this.lastSuccessfulRequestAtMs = null;
    this.lastFailedRequestAtMs = null;
    this.lastError = null;
    this.fetchImpl = options?.fetchImpl ?? fetch;
    this.nowImpl = options?.nowImpl ?? (() => Date.now());
    this.randomImpl = options?.randomImpl ?? (() => Math.random());
    this.getApiKeyFn = options?.getApiKey ?? readHighlightlyApiKey;
    this.getBaseUrlFn = options?.getBaseUrl ?? getHighlightlyBaseUrl;
    this.maxConcurrent = Math.max(1, options?.maxConcurrent ?? MAX_CONCURRENT_REQUESTS);
  }
  pruneCacheIfNeeded() {
    if (this.cache.size <= MAX_CACHE_ENTRIES) return;
    const entries = Array.from(this.cache.entries()).sort(
      (a, b) => a[1].fetchedAtMs - b[1].fetchedAtMs
    );
    const toDrop = this.cache.size - MAX_CACHE_ENTRIES;
    for (let i = 0; i < toDrop; i += 1) {
      this.cache.delete(entries[i][0]);
    }
  }
  async acquireConcurrencySlot() {
    if (this.activeRequests < this.maxConcurrent) {
      this.activeRequests += 1;
      return;
    }
    await new Promise((resolve) => {
      this.waitQueue.push(() => {
        this.activeRequests += 1;
        resolve();
      });
    });
  }
  releaseConcurrencySlot() {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }
  isQuotaExhaustedNow(nowMs) {
    if (this.quotaExhaustedAtMs === null) return false;
    const resetAt = this.rateLimitResetAtMs ?? Math.max(this.quotaExhaustedAtMs + DEFAULT_QUOTA_EXHAUSTED_COOLDOWN_MS, this.backoffUntilMs);
    if (nowMs >= resetAt) {
      this.quotaExhaustedAtMs = null;
      if (this.rateLimitRemaining === 0) {
        this.rateLimitRemaining = null;
      }
      return false;
    }
    return true;
  }
  computeExponentialBackoffWithJitterMs(retryAfterMs) {
    const exponent = Math.max(0, Math.min(this.consecutive429s - 1, 6));
    const exponentialMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, exponent));
    const jitterMs = Math.round(exponentialMs * 0.3 * this.randomImpl());
    const computed = Math.min(MAX_BACKOFF_MS, exponentialMs + jitterMs);
    if (retryAfterMs !== null && retryAfterMs > computed) {
      return retryAfterMs + Math.round(Math.min(1e4, retryAfterMs * 0.1) * this.randomImpl());
    }
    return computed;
  }
  updateRateLimitHeaders(headers, nowMs, status) {
    const limit = parseOptionalInt(headers.get("x-ratelimit-requests-limit")) ?? parseOptionalInt(headers.get("x-ratelimit-limit")) ?? parseOptionalInt(headers.get("ratelimit-limit"));
    const remaining = parseOptionalInt(headers.get("x-ratelimit-requests-remaining")) ?? parseOptionalInt(headers.get("x-ratelimit-remaining")) ?? parseOptionalInt(headers.get("ratelimit-remaining"));
    const resetAtMs = parseResetTimestampMs(headers.get("x-ratelimit-requests-reset"), nowMs) ?? parseResetTimestampMs(headers.get("x-ratelimit-reset"), nowMs) ?? parseResetTimestampMs(headers.get("ratelimit-reset"), nowMs);
    const retryAfterMs = parseRetryAfterMs(headers.get("retry-after"), nowMs);
    if (limit !== null) this.rateLimitLimit = limit;
    if (remaining !== null) this.rateLimitRemaining = remaining;
    if (resetAtMs !== null) this.rateLimitResetAtMs = resetAtMs;
    if (remaining === 0) {
      if (this.quotaExhaustedAtMs === null) {
        this.quotaExhaustedAtMs = nowMs;
      }
      const fallbackReset = retryAfterMs ? nowMs + retryAfterMs : Math.max(nowMs + DEFAULT_QUOTA_EXHAUSTED_COOLDOWN_MS, nextUtcMidnightMs(nowMs));
      const targetReset = resetAtMs ?? fallbackReset;
      this.rateLimitResetAtMs = targetReset;
      this.backoffUntilMs = Math.max(this.backoffUntilMs, targetReset);
      if (status === 429) {
        this.lastError = `Highlightly daily API quota exhausted (0${limit ? ` / ${limit}` : ""} remaining). Retries paused until ${new Date(targetReset).toISOString()}.`;
      }
    }
    return retryAfterMs;
  }
  /**
   * Executes a cached, deduplicated, rate-limit-aware GET request against Highlightly API.
   */
  async request(endpointPath, params, ttlMs, options) {
    const apiKey = this.getApiKeyFn();
    if (!apiKey) {
      throw new HighlightlyError(
        "HIGHLIGHTLY_API_KEY is not configured on this server. Add HIGHLIGHTLY_API_KEY in Vercel Environment Variables to stream live football games from Highlightly.",
        503,
        "UNCONFIGURED"
      );
    }
    const baseUrl = this.getBaseUrlFn().replace(/\/+$/, "");
    const safePath = endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`;
    const url = new URL(`${baseUrl}${safePath}`);
    if (url.protocol !== "https:" || !ALLOWED_HIGHLIGHTLY_HOSTS.has(url.hostname.toLowerCase())) {
      throw new HighlightlyError("Invalid Highlightly endpoint host.", 400, "UPSTREAM_ERROR");
    }
    for (const key of Object.keys(params).sort()) {
      const val = params[key];
      if (val !== void 0 && val !== "") {
        url.searchParams.set(key, String(val));
      }
    }
    const cacheKey = url.toString();
    const nowMs = this.nowImpl();
    const cached = this.cache.get(cacheKey);
    if (cached && !options?.forceRefresh && nowMs < cached.expiresAtMs) {
      this.cacheHits += 1;
      return {
        data: cached.data,
        fromCache: true,
        stale: false,
        deduped: false,
        fetchedAt: new Date(cached.fetchedAtMs).toISOString()
      };
    }
    if (this.isQuotaExhaustedNow(nowMs)) {
      const resetIso = this.rateLimitResetAtMs ? new Date(this.rateLimitResetAtMs).toISOString() : null;
      const quotaMsg = `Highlightly daily API quota is exhausted${resetIso ? ` (resets at ${resetIso})` : ""}. Outbound retries are paused.`;
      if (cached) {
        this.cacheHits += 1;
        return {
          data: cached.data,
          fromCache: true,
          stale: true,
          deduped: false,
          fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
          warning: `${quotaMsg} Displaying cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`
        };
      }
      throw new HighlightlyError(
        quotaMsg,
        429,
        "QUOTA_EXHAUSTED",
        this.rateLimitResetAtMs ? Math.max(0, this.rateLimitResetAtMs - nowMs) : void 0
      );
    }
    if (nowMs < this.backoffUntilMs) {
      const remainingSec = Math.max(1, Math.ceil((this.backoffUntilMs - nowMs) / 1e3));
      const cooldownMsg = `Highlightly API rate-limit backoff active (${remainingSec}s remaining).`;
      if (cached) {
        this.cacheHits += 1;
        return {
          data: cached.data,
          fromCache: true,
          stale: true,
          deduped: false,
          fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
          warning: `${cooldownMsg} Displaying cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`
        };
      }
      throw new HighlightlyError(
        `${cooldownMsg} No cached snapshot is available yet; please try again shortly.`,
        429,
        "RATE_LIMITED",
        this.backoffUntilMs - nowMs
      );
    }
    const existingInFlight = this.inFlight.get(cacheKey);
    if (existingInFlight) {
      this.dedupedRequests += 1;
      const shared = await existingInFlight;
      return {
        ...shared,
        deduped: true
      };
    }
    this.cacheMisses += 1;
    const execPromise = (async () => {
      await this.acquireConcurrencySlot();
      try {
        const postQueueNow = this.nowImpl();
        const freshCached = this.cache.get(cacheKey);
        if (freshCached && !options?.forceRefresh && postQueueNow < freshCached.expiresAtMs) {
          this.cacheHits += 1;
          return {
            data: freshCached.data,
            fromCache: true,
            stale: false,
            deduped: true,
            fetchedAt: new Date(freshCached.fetchedAtMs).toISOString()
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
              warning: this.lastError ?? "Highlightly API temporarily rate-limited; showing cached data."
            };
          }
          throw new HighlightlyError(
            this.lastError ?? "Highlightly API rate limit active. Retries paused.",
            429,
            this.isQuotaExhaustedNow(postQueueNow) ? "QUOTA_EXHAUSTED" : "RATE_LIMITED"
          );
        }
        this.totalRequests += 1;
        const response = await this.fetchImpl(url.toString(), {
          method: "GET",
          headers: {
            "x-rapidapi-key": apiKey,
            "x-rapidapi-host": url.hostname,
            Accept: "application/json"
          },
          signal: AbortSignal.timeout(1e4)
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
            const waitSec = Math.max(1, Math.ceil((this.backoffUntilMs - respNowMs) / 1e3));
            const msg2 = isExhausted ? `Highlightly daily API quota exhausted (HTTP 429). Retries stopped until ${this.rateLimitResetAtMs ? new Date(this.rateLimitResetAtMs).toISOString() : `backoff ends (${waitSec}s)`}.` : `Highlightly API rate limit reached (HTTP 429). Exponential backoff active for ${waitSec}s.`;
            this.lastError = msg2;
            if (cached) {
              return {
                data: cached.data,
                fromCache: true,
                stale: true,
                deduped: false,
                fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
                warning: `${msg2} Showing cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`
              };
            }
            throw new HighlightlyError(
              msg2,
              429,
              isExhausted ? "QUOTA_EXHAUSTED" : "RATE_LIMITED",
              this.backoffUntilMs - respNowMs
            );
          }
          const isAuth = response.status === 401 || response.status === 403;
          this.backoffUntilMs = Math.max(this.backoffUntilMs, respNowMs + ERROR_BACKOFF_MS);
          const msg = isAuth ? `Highlightly API authentication rejected (HTTP ${response.status}). Verify HIGHLIGHTLY_API_KEY and HIGHLIGHTLY_BASE_URL in Vercel Environment Variables.` : `Highlightly API responded with HTTP ${response.status}.`;
          this.lastError = msg;
          if (cached) {
            return {
              data: cached.data,
              fromCache: true,
              stale: true,
              deduped: false,
              fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
              warning: `${msg} Showing cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`
            };
          }
          throw new HighlightlyError(msg, response.status, isAuth ? "AUTH_ERROR" : "UPSTREAM_ERROR");
        }
        const payload = await response.json().catch(() => ({}));
        this.successfulRequests += 1;
        this.lastSuccessfulRequestAtMs = respNowMs;
        this.consecutive429s = 0;
        if (!this.isQuotaExhaustedNow(respNowMs)) {
          this.lastError = null;
        }
        this.cache.set(cacheKey, {
          data: payload,
          fetchedAtMs: respNowMs,
          expiresAtMs: respNowMs + ttlMs
        });
        this.pruneCacheIfNeeded();
        return {
          data: payload,
          fromCache: false,
          stale: false,
          deduped: false,
          fetchedAt: new Date(respNowMs).toISOString()
        };
      } catch (err) {
        if (err instanceof HighlightlyError) {
          throw err;
        }
        const errNowMs = this.nowImpl();
        this.failedRequests += 1;
        this.lastFailedRequestAtMs = errNowMs;
        this.backoffUntilMs = Math.max(this.backoffUntilMs, errNowMs + ERROR_BACKOFF_MS);
        const msg = err instanceof Error ? err.message : "Unable to reach Highlightly API.";
        this.lastError = msg;
        if (cached) {
          return {
            data: cached.data,
            fromCache: true,
            stale: true,
            deduped: false,
            fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
            warning: `${msg} Showing cached data from ${new Date(cached.fetchedAtMs).toISOString()}.`
          };
        }
        throw new HighlightlyError(msg, 502, "UPSTREAM_ERROR");
      } finally {
        this.releaseConcurrencySlot();
        this.inFlight.delete(cacheKey);
      }
    })();
    this.inFlight.set(cacheKey, execPromise);
    return execPromise;
  }
  getMonitorSnapshot() {
    const nowMs = this.nowImpl();
    const configured = Boolean(this.getApiKeyFn());
    const quotaExhausted = this.isQuotaExhaustedNow(nowMs);
    const inBackoff = nowMs < this.backoffUntilMs;
    let status;
    if (!configured) {
      status = "UNCONFIGURED";
    } else if (quotaExhausted) {
      status = "QUOTA_EXHAUSTED";
    } else if (inBackoff && this.consecutive429s > 0) {
      status = "RATE_LIMITED";
    } else if (inBackoff || this.lastFailedRequestAtMs && (!this.lastSuccessfulRequestAtMs || this.lastFailedRequestAtMs > this.lastSuccessfulRequestAtMs)) {
      status = "DEGRADED_CACHED";
    } else {
      status = "HEALTHY";
    }
    const totalLookups = this.cacheHits + this.dedupedRequests + this.cacheMisses;
    const cacheHitRate = totalLookups > 0 ? Math.round((this.cacheHits + this.dedupedRequests) / totalLookups * 1e3) / 10 : 0;
    return {
      provider: "HIGHLIGHTLY",
      configured,
      baseUrl: this.getBaseUrlFn(),
      timezone: "Africa/Accra",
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
      rateLimitResetAt: this.rateLimitResetAtMs ? new Date(this.rateLimitResetAtMs).toISOString() : null,
      quotaExhausted,
      quotaExhaustedAt: this.quotaExhaustedAtMs ? new Date(this.quotaExhaustedAtMs).toISOString() : null,
      backoffUntil: inBackoff ? new Date(this.backoffUntilMs).toISOString() : null,
      consecutive429s: this.consecutive429s,
      activeInFlight: this.activeRequests,
      queuedRequests: this.waitQueue.length,
      cachedEntriesCount: this.cache.size,
      lastSuccessfulRequestAt: this.lastSuccessfulRequestAtMs ? new Date(this.lastSuccessfulRequestAtMs).toISOString() : null,
      lastFailedRequestAt: this.lastFailedRequestAtMs ? new Date(this.lastFailedRequestAtMs).toISOString() : null,
      lastError: this.lastError,
      ttlPolicySeconds: {
        live: Math.round(HIGHLIGHTLY_TTL.LIVE_MS / 1e3),
        fixtures: Math.round(HIGHLIGHTLY_TTL.FIXTURES_MS / 1e3),
        leaguesAndTeams: Math.round(HIGHLIGHTLY_TTL.LEAGUES_AND_TEAMS_MS / 1e3),
        completedMatch: Math.round(HIGHLIGHTLY_TTL.MATCH_DETAILS_COMPLETED_MS / 1e3)
      }
    };
  }
};
var highlightlyService = new HighlightlyApiService();

// server/footballProviders.ts
function getHighlightlyMonitorStatus() {
  return highlightlyService.getMonitorSnapshot();
}
var API_FOOTBALL_BASE_URL = "https://v3.football.api-sports.io";
var API_FOOTBALL_HOST = "v3.football.api-sports.io";
var GHANA_TIMEZONE = "Africa/Accra";
var MAJOR_LEAGUE_PRIORITY = {
  570: 1,
  // Ghana Premier League
  39: 2,
  // Premier League
  2: 3,
  // UEFA Champions League
  140: 4,
  // La Liga
  135: 5,
  // Serie A
  78: 6,
  // Bundesliga
  61: 7,
  // Ligue 1
  3: 8,
  // UEFA Europa League
  848: 9,
  // UEFA Europa Conference League
  12: 10,
  // CAF Champions League
  6: 11,
  // Africa Cup of Nations
  45: 12,
  // FA Cup
  48: 13,
  // EFL Cup
  40: 14,
  // Championship
  88: 15,
  // Eredivisie
  94: 16,
  // Primeira Liga
  253: 17,
  // MLS
  307: 18,
  // Saudi Pro League
  1: 19
  // FIFA World Cup
};
var FRIENDLY_LEAGUE_ID_MAP = {
  gpl: 570,
  "ghana-premier-league": 570,
  epl: 39,
  "premier-league": 39,
  ucl: 2,
  "champions-league": 2,
  uel: 3,
  "europa-league": 3,
  laliga: 140,
  "la-liga": 140,
  seriea: 135,
  "serie-a": 135,
  bundesliga: 78,
  ligue1: 61,
  "ligue-1": 61,
  cafcl: 12,
  afcon: 6,
  facup: 45
};
var LIVE_CACHE_TTL_MS = 45e3;
var TODAY_CACHE_TTL_MS = 5 * 6e4;
var TOMORROW_CACHE_TTL_MS = 15 * 6e4;
var UPCOMING_DATE_CACHE_TTL_MS = 20 * 6e4;
var LEAGUES_CACHE_TTL_MS = 6 * 60 * 6e4;
var STANDINGS_CACHE_TTL_MS = 30 * 6e4;
var TEAMS_CACHE_TTL_MS = 6 * 60 * 6e4;
var DETAILS_LIVE_TTL_MS = 6e4;
var DETAILS_UPCOMING_TTL_MS = 15 * 6e4;
var DETAILS_FT_TTL_MS = 12 * 60 * 6e4;
var HEALTHY_SYNC_INTERVAL_MS = 45e3;
var RATE_LIMIT_COOLDOWN_MS = 10 * 6e4;
var ERROR_COOLDOWN_MS = 2 * 6e4;
var QUOTA_SAFETY_FLOOR = 3;
var apiCache = /* @__PURE__ */ new Map();
var inFlightRequests = /* @__PURE__ */ new Map();
var quotaState = {
  provider: "API_FOOTBALL",
  configured: false,
  baseUrl: API_FOOTBALL_BASE_URL,
  timezone: "Africa/Accra",
  requestsLimit: null,
  requestsRemaining: null,
  perMinuteLimit: null,
  perMinuteRemaining: null,
  requestsMade: 0,
  cacheHits: 0,
  cacheMisses: 0,
  lastRequestAt: null,
  cooldownUntil: null,
  lastError: null
};
var lastSyncSummary = null;
var inFlightSync = null;
var nextAllowedSyncAtMs = {
  API_FOOTBALL: 0,
  HIGHLIGHTLY: 0
};
function readApiFootballKey() {
  return process.env.API_FOOTBALL_KEY?.trim() || "";
}
function getAccraDateString(offsetDays = 0) {
  const target = new Date(Date.now() + offsetDays * 864e5);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: GHANA_TIMEZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(target);
  } catch {
    return target.toISOString().slice(0, 10);
  }
}
function getCurrentFootballSeasonYear() {
  const now = /* @__PURE__ */ new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  return month >= 7 ? year : year - 1;
}
function getApiFootballQuotaStatus() {
  const configured = Boolean(readApiFootballKey());
  const cooldownMs = nextAllowedSyncAtMs.API_FOOTBALL;
  return {
    ...quotaState,
    configured,
    cooldownUntil: cooldownMs > Date.now() + HEALTHY_SYNC_INTERVAL_MS ? new Date(cooldownMs).toISOString() : null
  };
}
function getLastFootballSync() {
  return lastSyncSummary;
}
function getFootballProviderStatuses() {
  const apiFootballConfigured = Boolean(readApiFootballKey());
  const highlightlyConfigured = Boolean(readHighlightlyApiKey());
  return [
    {
      code: "API_FOOTBALL",
      name: "API-Football (v3)",
      baseUrl: API_FOOTBALL_BASE_URL,
      configured: apiFootballConfigured,
      envKeyName: "API_FOOTBALL_KEY",
      capabilities: [
        "Primary live in-play matches & live scores",
        "Today, tomorrow & upcoming fixtures (Africa/Accra)",
        "Real team names, badges & competition logos",
        "Match events, statistics & lineups",
        "Official league standings & team profiles",
        "Quota monitoring & smart server caching"
      ],
      docsUrl: "https://www.api-football.com/documentation-v3",
      mode: apiFootballConfigured ? "LIVE_API" : "UNCONFIGURED"
    },
    {
      code: "HIGHLIGHTLY",
      name: "Highlightly Football API (Secondary)",
      baseUrl: getHighlightlyBaseUrl(),
      configured: highlightlyConfigured,
      envKeyName: "HIGHLIGHTLY_API_KEY",
      capabilities: [
        "Optional secondary football fixtures feed",
        "Team metadata & logos",
        "Africa/Accra timezone support"
      ],
      docsUrl: "https://highlightly.net/documentation/football/",
      mode: highlightlyConfigured ? "LIVE_API" : "UNCONFIGURED"
    }
  ];
}
function parseRetryAfterMs2(headerVal) {
  if (!headerVal) return 0;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1e3, 60 * 6e4);
  }
  const targetMs = Date.parse(trimmed);
  if (Number.isFinite(targetMs) && targetMs > Date.now()) {
    return Math.min(targetMs - Date.now(), 60 * 6e4);
  }
  return 0;
}
function parseHeaderInt(val) {
  if (!val) return null;
  const n = Number.parseInt(val.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function slugifyId(prefix, raw) {
  const cleaned = String(raw).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${prefix}-${cleaned || "unknown"}`;
}
function parseColorFromName(name, fallback) {
  const palette = [
    "#DC2626",
    "#1D4ED8",
    "#059669",
    "#7C3AED",
    "#D97706",
    "#0F172A",
    "#BE123C",
    "#0284C7"
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = hash * 31 + name.charCodeAt(i) | 0;
  }
  return palette[Math.abs(hash) % palette.length] || fallback;
}
function sanitizeHttpsUrl2(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return parsed.toString();
  } catch {
    return null;
  }
  return null;
}
function leaguePriorityForApiFootball(externalLeagueId) {
  const numeric2 = Number.parseInt(String(externalLeagueId), 10);
  if (Number.isFinite(numeric2) && MAJOR_LEAGUE_PRIORITY[numeric2] !== void 0) {
    return MAJOR_LEAGUE_PRIORITY[numeric2];
  }
  return 50;
}
function upsertTeam(store, provider, externalId, name, country, logoUrl, extras) {
  const id = slugifyId(`${provider.toLowerCase()}-tm`, externalId || name);
  let team = store.teams.find((t) => t.id === id);
  const shortName = name.replace(/\b(FC|CF|SC|AC|AS|CD|Club|United|City|Sporting|Real)\b/gi, "").trim().slice(0, 3).toUpperCase() || name.slice(0, 3).toUpperCase();
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = hash * 33 + name.charCodeAt(i) | 0;
  const ratingOffset = Math.abs(hash) % 190 - 95;
  if (!team) {
    team = {
      id,
      externalId: String(externalId),
      provider,
      name,
      shortName,
      country,
      logoUrl: logoUrl ?? null,
      founded: extras?.founded ?? null,
      venueName: extras?.venueName ?? null,
      venueCity: extras?.venueCity ?? null,
      venueCapacity: extras?.venueCapacity ?? null,
      primaryColor: parseColorFromName(name, "#DC2626"),
      secondaryColor: "#0F172A",
      rating: 1620 + ratingOffset,
      avgGoalsScored: Number((1.38 + Math.abs(hash) % 45 / 100).toFixed(2)),
      avgGoalsConceded: Number((1.12 + Math.abs(hash >> 3) % 40 / 100).toFixed(2)),
      recentForm: extras?.recentForm?.replace(/[^WDL]/gi, "").slice(-5).toUpperCase() || "WDLWW"
    };
    store.teams.push(team);
  } else {
    team.name = name;
    if (logoUrl) team.logoUrl = logoUrl;
    if (extras?.founded) team.founded = extras.founded;
    if (extras?.venueName) team.venueName = extras.venueName;
    if (extras?.venueCity) team.venueCity = extras.venueCity;
    if (extras?.venueCapacity) team.venueCapacity = extras.venueCapacity;
    if (extras?.recentForm) {
      const cleaned = extras.recentForm.replace(/[^WDL]/gi, "").slice(-5).toUpperCase();
      if (cleaned.length >= 3) team.recentForm = cleaned;
    }
  }
  return team;
}
function upsertLeague(store, provider, externalId, name, country, logoUrl, extras) {
  const id = slugifyId(`${provider.toLowerCase()}-lg`, externalId || name);
  let league = store.leagues.find((l) => l.id === id);
  const priority = extras?.priority ?? (provider === "API_FOOTBALL" ? leaguePriorityForApiFootball(externalId) : 25);
  if (!league) {
    league = {
      id,
      externalId: String(externalId),
      provider,
      name,
      country,
      category: "FOOTBALL",
      badgeCode: name.slice(0, 3).toUpperCase(),
      logoUrl: logoUrl ?? null,
      flagUrl: extras?.flagUrl ?? null,
      season: extras?.season,
      accentColor: parseColorFromName(name, "#DC2626"),
      priority
    };
    store.leagues.push(league);
  } else {
    league.name = name;
    league.country = country;
    league.priority = Math.min(league.priority, priority);
    if (logoUrl) league.logoUrl = logoUrl;
    if (extras?.flagUrl) league.flagUrl = extras.flagUrl;
    if (extras?.season) league.season = extras.season;
  }
  return league;
}
function extractApiFootballErrors(errors) {
  if (!errors) return null;
  if (Array.isArray(errors)) {
    const msgs = errors.map((e) => String(e ?? "").trim()).filter(Boolean);
    return msgs.length > 0 ? msgs.join("; ") : null;
  }
  if (typeof errors === "object") {
    const entries = Object.entries(errors).map(([k, v]) => `${k}: ${String(v ?? "").trim()}`).filter((s2) => !s2.endsWith(": "));
    return entries.length > 0 ? entries.join("; ") : null;
  }
  const s = String(errors).trim();
  return s || null;
}
var ApiFootballError = class extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = "ApiFootballError";
    this.status = status;
    this.code = code;
  }
};
var detectedPlanMaxSeason = null;
function extractPlanMaxSeason(err) {
  if (!(err instanceof ApiFootballError)) return null;
  const msg = err.message;
  if (!/plan|season/i.test(msg)) return null;
  const rangeMatch = msg.match(/(?:from|between)\s+(20\d{2})\s+(?:to|and|-)\s+(20\d{2})/i);
  if (rangeMatch) {
    const upper = Number.parseInt(rangeMatch[2], 10);
    if (Number.isFinite(upper) && upper >= 2015 && upper <= 2035) return upper;
  }
  return null;
}
async function callApiFootball(endpointPath, params, ttlMs, options) {
  const apiKey = readApiFootballKey();
  if (!apiKey) {
    throw new ApiFootballError(
      "API_FOOTBALL_KEY is not configured on this server. Add API_FOOTBALL_KEY in Vercel Environment Variables to stream live API-Football data.",
      503,
      "UNCONFIGURED"
    );
  }
  const safePath = endpointPath.startsWith("/") ? endpointPath : `/${endpointPath}`;
  const url = new URL(`${API_FOOTBALL_BASE_URL}${safePath}`);
  if (url.hostname !== API_FOOTBALL_HOST || url.protocol !== "https:") {
    throw new ApiFootballError("Invalid API-Football endpoint path.", 400, "UPSTREAM_ERROR");
  }
  const sortedKeys = Object.keys(params).sort();
  for (const key of sortedKeys) {
    const value = params[key];
    if (value !== void 0 && value !== "") {
      url.searchParams.set(key, String(value));
    }
  }
  const cacheKey = url.toString();
  const now = Date.now();
  const cached = apiCache.get(cacheKey);
  if (cached && !options?.forceRefresh && now < cached.expiresAtMs) {
    quotaState.cacheHits += 1;
    return {
      data: cached.data,
      fromCache: true,
      fetchedAt: new Date(cached.fetchedAtMs).toISOString()
    };
  }
  const inHardCooldown = now < nextAllowedSyncAtMs.API_FOOTBALL && quotaState.lastError !== null;
  if (inHardCooldown || quotaState.requestsRemaining !== null && quotaState.requestsRemaining <= QUOTA_SAFETY_FLOOR) {
    if (cached) {
      quotaState.cacheHits += 1;
      return {
        data: cached.data,
        fromCache: true,
        fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
        stale: true
      };
    }
    if (quotaState.requestsRemaining !== null && quotaState.requestsRemaining <= QUOTA_SAFETY_FLOOR) {
      throw new ApiFootballError(
        "API-Football daily request quota safety threshold reached. Cached data will resume automatically after quota reset.",
        429,
        "QUOTA_EXCEEDED"
      );
    }
  }
  const existingPromise = inFlightRequests.get(cacheKey);
  if (existingPromise) {
    return existingPromise;
  }
  const execPromise = (async () => {
    quotaState.cacheMisses += 1;
    try {
      const response = await fetch(url.toString(), {
        method: "GET",
        headers: {
          "x-apisports-key": apiKey,
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(12e3)
      });
      quotaState.requestsMade += 1;
      quotaState.lastRequestAt = (/* @__PURE__ */ new Date()).toISOString();
      const reqLimit = parseHeaderInt(response.headers.get("x-ratelimit-requests-limit"));
      const reqRemaining = parseHeaderInt(response.headers.get("x-ratelimit-requests-remaining"));
      const minLimit = parseHeaderInt(response.headers.get("x-ratelimit-limit"));
      const minRemaining = parseHeaderInt(response.headers.get("x-ratelimit-remaining"));
      if (reqLimit !== null) quotaState.requestsLimit = reqLimit;
      if (reqRemaining !== null) quotaState.requestsRemaining = reqRemaining;
      if (minLimit !== null) quotaState.perMinuteLimit = minLimit;
      if (minRemaining !== null) quotaState.perMinuteRemaining = minRemaining;
      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isAuth = response.status === 401 || response.status === 403;
        const retryAfterMs = parseRetryAfterMs2(response.headers.get("retry-after"));
        const cooldownMs = isRateLimit ? Math.max(RATE_LIMIT_COOLDOWN_MS, retryAfterMs) : ERROR_COOLDOWN_MS;
        nextAllowedSyncAtMs.API_FOOTBALL = Date.now() + cooldownMs;
        const waitMins = Math.ceil(cooldownMs / 6e4);
        const msg = isRateLimit ? `API-Football rate limit reached (HTTP 429). Requests paused for ${waitMins} min to protect quota.` : isAuth ? `API-Football authentication rejected (HTTP ${response.status}). Verify API_FOOTBALL_KEY in Vercel Environment Variables.` : `API-Football returned HTTP ${response.status}.`;
        quotaState.lastError = msg;
        if (cached) {
          return {
            data: cached.data,
            fromCache: true,
            fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
            stale: true
          };
        }
        throw new ApiFootballError(
          msg,
          response.status,
          isRateLimit ? "RATE_LIMITED" : isAuth ? "AUTH_ERROR" : "UPSTREAM_ERROR"
        );
      }
      const payload = await response.json().catch(() => ({}));
      const apiErrorMsg = extractApiFootballErrors(payload?.errors);
      if (apiErrorMsg) {
        const lower = apiErrorMsg.toLowerCase();
        const isQuota = lower.includes("request limit") || lower.includes("too many requests") || lower.includes("ratelimit") || lower.includes("rate limit");
        const isAuth = lower.includes("token") || lower.includes("key") || lower.includes("account");
        if (isQuota) {
          nextAllowedSyncAtMs.API_FOOTBALL = Date.now() + RATE_LIMIT_COOLDOWN_MS;
          if (lower.includes("day")) quotaState.requestsRemaining = 0;
        }
        quotaState.lastError = `API-Football error: ${apiErrorMsg}`;
        if (cached) {
          return {
            data: cached.data,
            fromCache: true,
            fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
            stale: true
          };
        }
        throw new ApiFootballError(
          `API-Football error: ${apiErrorMsg}`,
          isQuota ? 429 : isAuth ? 401 : 502,
          isQuota ? "QUOTA_EXCEEDED" : isAuth ? "AUTH_ERROR" : "UPSTREAM_ERROR"
        );
      }
      const responseData = payload?.response ?? [];
      const fetchedAtMs = Date.now();
      apiCache.set(cacheKey, {
        data: responseData,
        fetchedAtMs,
        expiresAtMs: fetchedAtMs + ttlMs
      });
      quotaState.lastError = null;
      return {
        data: responseData,
        fromCache: false,
        fetchedAt: new Date(fetchedAtMs).toISOString()
      };
    } catch (err) {
      if (err instanceof ApiFootballError) {
        throw err;
      }
      const msg = err instanceof Error && err.name === "TimeoutError" ? "API-Football request timed out. Showing cached data if available." : "Unable to reach API-Football right now.";
      quotaState.lastError = msg;
      nextAllowedSyncAtMs.API_FOOTBALL = Date.now() + ERROR_COOLDOWN_MS;
      if (cached) {
        return {
          data: cached.data,
          fromCache: true,
          fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
          stale: true
        };
      }
      throw new ApiFootballError(msg, 502, "UPSTREAM_ERROR");
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();
  inFlightRequests.set(cacheKey, execPromise);
  return execPromise;
}
function mapApiFootballStatus(shortRaw, elapsedRaw) {
  const shortStatus = String(shortRaw ?? "NS").trim().toUpperCase();
  const elapsed = Math.max(0, Number(elapsedRaw ?? 0) || 0);
  if (shortStatus === "HT" || shortStatus === "BT") {
    return { status: "HT", statusShort: shortStatus, minute: 45 };
  }
  if (["1H", "2H", "ET", "P", "LIVE", "INT"].includes(shortStatus)) {
    return {
      status: "LIVE",
      statusShort: shortStatus,
      minute: elapsed > 0 ? Math.min(125, elapsed) : 1
    };
  }
  if (["FT", "AET", "PEN"].includes(shortStatus)) {
    return { status: "FT", statusShort: shortStatus, minute: elapsed > 0 ? elapsed : 90 };
  }
  if (["PST", "SUSP"].includes(shortStatus)) {
    return { status: "POSTPONED", statusShort: shortStatus, minute: 0 };
  }
  if (["CANC", "ABD", "AWD", "WO"].includes(shortStatus)) {
    return { status: "CANCELLED", statusShort: shortStatus, minute: 0 };
  }
  return { status: "UPCOMING", statusShort: shortStatus || "NS", minute: 0 };
}
function parseApiFootballEvents(rawEvents, homeExternalId) {
  const parsed = [];
  for (const raw of rawEvents) {
    if (!raw || typeof raw !== "object") continue;
    const ev = raw;
    const timeObj = ev.time ?? {};
    const teamObj = ev.team ?? {};
    const playerObj = ev.player ?? {};
    const assistObj = ev.assist ?? {};
    const minute = Math.max(0, Number(timeObj.elapsed ?? 0) || 0);
    const extraMinute = typeof timeObj.extra === "number" && timeObj.extra > 0 ? timeObj.extra : null;
    const teamSide = String(teamObj.id ?? "") === homeExternalId ? "HOME" : "AWAY";
    const rawType = String(ev.type ?? "").toUpperCase();
    const detail = String(ev.detail ?? "").trim();
    const playerName = String(playerObj.name ?? "").trim();
    const assistName = String(assistObj.name ?? "").trim();
    let type = "OTHER";
    if (rawType.includes("GOAL")) type = "GOAL";
    else if (rawType.includes("CARD")) {
      type = detail.toUpperCase().includes("RED") ? "RED" : "YELLOW";
    } else if (rawType.includes("SUBST")) type = "SUB";
    else if (rawType.includes("VAR")) type = "VAR";
    const pieces = [
      type === "GOAL" ? detail && detail !== "Normal Goal" ? `Goal (${detail})` : "Goal" : type === "RED" ? "Red Card" : type === "YELLOW" ? "Yellow Card" : type === "SUB" ? "Sub" : detail || rawType || "Event",
      playerName || null,
      type === "GOAL" && assistName ? `(Assist: ${assistName})` : null,
      type === "SUB" && assistName ? `\u2194 ${assistName}` : null
    ].filter(Boolean);
    parsed.push({
      minute,
      extraMinute,
      team: teamSide,
      type,
      detail: detail || null,
      player: playerName || null,
      assist: assistName || null,
      label: pieces.join(" \xB7 ")
    });
  }
  return parsed.slice(0, 60);
}
function parseApiFootballStatistics(rawStats, homeExternalId) {
  if (!Array.isArray(rawStats) || rawStats.length === 0) return [];
  let homeBlock = null;
  let awayBlock = null;
  for (const item of rawStats) {
    if (!item || typeof item !== "object") continue;
    const obj = item;
    const teamObj = obj.team ?? {};
    if (String(teamObj.id ?? "") === homeExternalId) {
      homeBlock = obj;
    } else if (!awayBlock) {
      awayBlock = obj;
    }
  }
  if (!homeBlock && rawStats[0] && typeof rawStats[0] === "object") {
    homeBlock = rawStats[0];
  }
  if (!awayBlock && rawStats[1] && typeof rawStats[1] === "object") {
    awayBlock = rawStats[1];
  }
  const homeList = Array.isArray(homeBlock?.statistics) ? homeBlock.statistics : [];
  const awayList = Array.isArray(awayBlock?.statistics) ? awayBlock.statistics : [];
  const awayByType = /* @__PURE__ */ new Map();
  for (const entry of awayList) {
    if (entry?.type) awayByType.set(entry.type, entry.value);
  }
  const merged = [];
  for (const entry of homeList) {
    const label = String(entry?.type ?? "").trim();
    if (!label) continue;
    const hVal = entry.value ?? 0;
    const aVal = awayByType.get(label) ?? 0;
    if (hVal === null && aVal === null) continue;
    merged.push({
      label,
      home: typeof hVal === "number" || typeof hVal === "string" ? hVal : "0",
      away: typeof aVal === "number" || typeof aVal === "string" ? aVal : "0"
    });
  }
  return merged.slice(0, 20);
}
function parseApiFootballLineups(rawLineups) {
  if (!Array.isArray(rawLineups)) return [];
  const result = [];
  for (const item of rawLineups) {
    if (!item || typeof item !== "object") continue;
    const obj = item;
    const teamObj = obj.team ?? {};
    const coachObj = obj.coach ?? {};
    const mapPlayerList = (list) => Array.isArray(list) ? list.map((entry) => {
      const p = entry?.player ?? entry;
      if (!p?.name) return null;
      return {
        id: typeof p.id === "number" ? p.id : null,
        name: String(p.name),
        number: typeof p.number === "number" ? p.number : null,
        pos: typeof p.pos === "string" ? p.pos : null
      };
    }).filter((x) => Boolean(x)) : [];
    result.push({
      teamId: String(teamObj.id ?? ""),
      teamName: String(teamObj.name ?? "Team"),
      teamLogo: sanitizeHttpsUrl2(teamObj.logo),
      formation: typeof obj.formation === "string" ? obj.formation : null,
      coachName: typeof coachObj.name === "string" ? coachObj.name : null,
      startXI: mapPlayerList(obj.startXI),
      substitutes: mapPlayerList(obj.substitutes)
    });
  }
  return result;
}
function mergeApiFootballMatchesIntoStore(store, rows) {
  let imported = 0;
  let live = 0;
  const fixtureIds = [];
  const now = (/* @__PURE__ */ new Date()).toISOString();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw;
    const fixtureObj = item.fixture ?? {};
    const leagueObj = item.league ?? {};
    const teamsObj = item.teams ?? {};
    const goalsObj = item.goals ?? {};
    const homeRaw = teamsObj.home ?? {};
    const awayRaw = teamsObj.away ?? {};
    if (!fixtureObj.id || !homeRaw.name || !awayRaw.name) continue;
    const countryName = String(leagueObj.country ?? "International");
    const leagueName = String(leagueObj.name ?? "Football");
    const seasonNum = typeof leagueObj.season === "number" ? leagueObj.season : void 0;
    const leagueExtId = String(leagueObj.id ?? leagueName);
    const priority = leaguePriorityForApiFootball(leagueExtId);
    const league = upsertLeague(
      store,
      "API_FOOTBALL",
      leagueExtId,
      leagueName,
      countryName,
      sanitizeHttpsUrl2(leagueObj.logo),
      {
        flagUrl: sanitizeHttpsUrl2(leagueObj.flag),
        season: seasonNum,
        priority
      }
    );
    const homeTeam = upsertTeam(
      store,
      "API_FOOTBALL",
      String(homeRaw.id ?? homeRaw.name),
      String(homeRaw.name),
      countryName,
      sanitizeHttpsUrl2(homeRaw.logo)
    );
    const awayTeam = upsertTeam(
      store,
      "API_FOOTBALL",
      String(awayRaw.id ?? awayRaw.name),
      String(awayRaw.name),
      countryName,
      sanitizeHttpsUrl2(awayRaw.logo)
    );
    const statusObj = fixtureObj.status ?? {};
    const statusInfo = mapApiFootballStatus(statusObj.short, statusObj.elapsed);
    const statusLong = typeof statusObj.long === "string" ? statusObj.long : null;
    if (statusInfo.status === "LIVE" || statusInfo.status === "HT") live += 1;
    const venueObj = fixtureObj.venue ?? {};
    const venueName = String(venueObj.name ?? leagueName);
    const venueCity = typeof venueObj.city === "string" ? venueObj.city : null;
    const referee = typeof fixtureObj.referee === "string" ? fixtureObj.referee : null;
    const round = typeof leagueObj.round === "string" ? leagueObj.round : null;
    const rawEvents = Array.isArray(item.events) ? item.events : [];
    const parsedEvents = rawEvents.length > 0 ? parseApiFootballEvents(rawEvents, String(homeRaw.id ?? "")) : [];
    const rawStats = Array.isArray(item.statistics) ? item.statistics : [];
    const parsedStats = rawStats.length > 0 ? parseApiFootballStatistics(rawStats, String(homeRaw.id ?? "")) : [];
    const fixtureId = `af-${String(fixtureObj.id)}`;
    fixtureIds.push(fixtureId);
    const existing = store.fixtures.find((f) => f.id === fixtureId);
    const nextRecord = {
      id: fixtureId,
      externalId: String(fixtureObj.id),
      provider: "API_FOOTBALL",
      leagueId: league.id,
      homeTeamId: homeTeam.id,
      awayTeamId: awayTeam.id,
      category: "FOOTBALL",
      kickoffAt: typeof fixtureObj.date === "string" && !Number.isNaN(Date.parse(fixtureObj.date)) ? new Date(fixtureObj.date).toISOString() : now,
      status: statusInfo.status,
      statusShort: statusInfo.statusShort,
      statusLong,
      minute: statusInfo.minute,
      homeScore: Math.max(0, Number(goalsObj.home ?? 0) || 0),
      awayScore: Math.max(0, Number(goalsObj.away ?? 0) || 0),
      popular: statusInfo.status === "LIVE" || statusInfo.status === "HT" || priority <= 12,
      h2hHomeEdge: existing?.h2hHomeEdge ?? 0,
      venue: venueName,
      venueCity: venueCity ?? existing?.venueCity ?? null,
      referee: referee ?? existing?.referee ?? null,
      season: seasonNum ?? existing?.season ?? null,
      round: round ?? existing?.round ?? null,
      statistics: parsedStats.length > 0 ? parsedStats : existing?.statistics ?? [],
      events: parsedEvents.length > 0 ? parsedEvents : existing?.events ?? [],
      updatedAt: now
    };
    if (existing) Object.assign(existing, nextRecord);
    else store.fixtures.unshift(nextRecord);
    imported += 1;
  }
  return { imported, live, fixtureIds };
}
function resolveApiFootballLeagueId(rawInput, store) {
  const clean = String(rawInput ?? "").trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const n = Number.parseInt(clean, 10);
    return n > 0 && n < 1e5 ? n : null;
  }
  const lower = clean.toLowerCase();
  if (FRIENDLY_LEAGUE_ID_MAP[lower]) {
    return FRIENDLY_LEAGUE_ID_MAP[lower];
  }
  const afPrefix = lower.match(/^api_football-lg-(\d+)$/) || lower.match(/^af-lg-(\d+)$/);
  if (afPrefix) {
    return Number.parseInt(afPrefix[1], 10);
  }
  if (store) {
    const found = store.leagues.find(
      (l) => l.id.toLowerCase() === lower && l.provider === "API_FOOTBALL" && l.externalId
    );
    if (found?.externalId && /^\d+$/.test(found.externalId)) {
      return Number.parseInt(found.externalId, 10);
    }
  }
  return null;
}
function resolveApiFootballFixtureId(rawInput) {
  const clean = String(rawInput ?? "").trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) return clean;
  const match = clean.match(/^af-(\d+)$/i);
  if (match) return match[1];
  return null;
}
function resolveApiFootballTeamId(rawInput, store) {
  const clean = String(rawInput ?? "").trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const n = Number.parseInt(clean, 10);
    return n > 0 && n < 1e6 ? n : null;
  }
  const match = clean.match(/^api_football-tm-(\d+)$/i) || clean.match(/^af-tm-(\d+)$/i);
  if (match) return Number.parseInt(match[1], 10);
  if (store) {
    const found = store.teams.find(
      (t) => t.id.toLowerCase() === clean.toLowerCase() && t.externalId && /^\d+$/.test(t.externalId)
    );
    if (found?.externalId) return Number.parseInt(found.externalId, 10);
  }
  return null;
}
async function fetchApiFootballLiveFixtures(store, options) {
  const res = await callApiFootball(
    "/fixtures",
    { live: "all", timezone: GHANA_TIMEZONE },
    LIVE_CACHE_TTL_MS,
    options
  );
  const rows = Array.isArray(res.data) ? res.data : [];
  const merged = mergeApiFootballMatchesIntoStore(store, rows);
  const liveSet = new Set(merged.fixtureIds);
  const twoHoursAgo = Date.now() - 135 * 6e4;
  for (const f of store.fixtures) {
    if (f.provider === "API_FOOTBALL" && (f.status === "LIVE" || f.status === "HT") && !liveSet.has(f.id) && Date.parse(f.kickoffAt) < twoHoursAgo) {
      f.status = "FT";
      f.statusShort = "FT";
      f.minute = 90;
    }
  }
  return {
    fixtureIds: merged.fixtureIds,
    liveCount: merged.live,
    fromCache: res.fromCache,
    fetchedAt: res.fetchedAt
  };
}
async function fetchApiFootballFixturesByDate(dateStr, store, options) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new ApiFootballError("Date must use YYYY-MM-DD format.", 400, "UPSTREAM_ERROR");
  }
  const todayAccra = getAccraDateString(0);
  const tomorrowAccra = getAccraDateString(1);
  const ttlMs = dateStr === todayAccra ? TODAY_CACHE_TTL_MS : dateStr === tomorrowAccra ? TOMORROW_CACHE_TTL_MS : UPCOMING_DATE_CACHE_TTL_MS;
  const params = {
    date: dateStr,
    timezone: GHANA_TIMEZONE
  };
  if (options?.leagueExternalId) {
    params.league = options.leagueExternalId;
    const defaultSeason = getCurrentFootballSeasonYear();
    params.season = options.season ?? (detectedPlanMaxSeason !== null && detectedPlanMaxSeason < defaultSeason ? detectedPlanMaxSeason : defaultSeason);
  }
  let res;
  try {
    res = await callApiFootball("/fixtures", params, ttlMs, {
      forceRefresh: options?.forceRefresh
    });
  } catch (err) {
    const planMax = !options?.season && options?.leagueExternalId ? extractPlanMaxSeason(err) : null;
    if (planMax !== null && params.season !== planMax) {
      detectedPlanMaxSeason = planMax;
      params.season = planMax;
      res = await callApiFootball("/fixtures", params, ttlMs, {
        forceRefresh: options?.forceRefresh
      });
    } else {
      throw err;
    }
  }
  const rows = Array.isArray(res.data) ? res.data : [];
  const merged = mergeApiFootballMatchesIntoStore(store, rows);
  return {
    fixtureIds: merged.fixtureIds,
    imported: merged.imported,
    live: merged.live,
    fromCache: res.fromCache,
    fetchedAt: res.fetchedAt
  };
}
async function fetchApiFootballLeagues(store, filters) {
  const params = {};
  if (filters?.country) params.country = filters.country.trim().slice(0, 60);
  if (filters?.season && Number.isFinite(filters.season)) params.season = filters.season;
  if (filters?.search && filters.search.trim().length >= 3) {
    params.search = filters.search.trim().slice(0, 60);
  }
  if (!filters?.season && !filters?.search) {
    params.current = filters?.current ?? true;
  }
  const res = await callApiFootball("/leagues", params, LEAGUES_CACHE_TTL_MS);
  const rows = Array.isArray(res.data) ? res.data : [];
  const leagues2 = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw;
    const leagueObj = item.league ?? {};
    const countryObj = item.country ?? {};
    const seasonsArr = Array.isArray(item.seasons) ? item.seasons : [];
    const currentSeason = seasonsArr.find((s) => s.current === true) ?? seasonsArr[seasonsArr.length - 1];
    if (!leagueObj.id || !leagueObj.name) continue;
    const extId = String(leagueObj.id);
    const name = String(leagueObj.name);
    const country = String(countryObj.name ?? "International");
    const logoUrl = sanitizeHttpsUrl2(leagueObj.logo);
    const flagUrl = sanitizeHttpsUrl2(countryObj.flag);
    const seasonYear = typeof currentSeason?.year === "number" ? currentSeason.year : null;
    const priority = leaguePriorityForApiFootball(extId);
    const record = upsertLeague(store, "API_FOOTBALL", extId, name, country, logoUrl, {
      flagUrl,
      season: seasonYear ?? void 0,
      priority
    });
    leagues2.push({
      id: record.id,
      externalId: extId,
      name,
      type: String(leagueObj.type ?? "League"),
      country,
      countryCode: typeof countryObj.code === "string" ? countryObj.code : null,
      logoUrl,
      flagUrl,
      season: seasonYear,
      priority
    });
  }
  leagues2.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  return { leagues: leagues2, fromCache: res.fromCache, fetchedAt: res.fetchedAt };
}
async function fetchApiFootballStandings(leagueInput, seasonInput, store) {
  const numericLeagueId = resolveApiFootballLeagueId(leagueInput, store);
  if (!numericLeagueId) {
    throw new ApiFootballError(
      "Provide a valid league ID (e.g., 570 for Ghana Premier League, 39 for Premier League, 140 for La Liga, 2 for Champions League).",
      400,
      "UPSTREAM_ERROR"
    );
  }
  const defaultSeason = getCurrentFootballSeasonYear();
  const primarySeason = seasonInput && Number.isFinite(seasonInput) && seasonInput >= 2010 && seasonInput <= 2035 ? seasonInput : detectedPlanMaxSeason !== null && detectedPlanMaxSeason < defaultSeason ? detectedPlanMaxSeason : defaultSeason;
  const seasonsToTry = seasonInput ? [primarySeason] : Array.from(/* @__PURE__ */ new Set([primarySeason, primarySeason - 1, (/* @__PURE__ */ new Date()).getUTCFullYear()]));
  let matchedPayload = null;
  let usedSeason = primarySeason;
  let fromCache = false;
  let fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
  let lastPlanError = null;
  for (let i = 0; i < seasonsToTry.length; i += 1) {
    const candidateSeason = seasonsToTry[i];
    try {
      const res = await callApiFootball(
        "/standings",
        { league: numericLeagueId, season: candidateSeason },
        STANDINGS_CACHE_TTL_MS
      );
      fromCache = res.fromCache;
      fetchedAt = res.fetchedAt;
      const rows = Array.isArray(res.data) ? res.data : [];
      if (rows.length > 0 && rows[0] && typeof rows[0] === "object") {
        const leagueNode = rows[0].league;
        const groups = Array.isArray(leagueNode?.standings) ? leagueNode.standings : [];
        if (groups.length > 0) {
          matchedPayload = leagueNode ?? null;
          usedSeason = candidateSeason;
          break;
        }
      }
    } catch (err) {
      const planMax = !seasonInput ? extractPlanMaxSeason(err) : null;
      if (planMax !== null) {
        detectedPlanMaxSeason = planMax;
        lastPlanError = err;
        if (!seasonsToTry.includes(planMax)) {
          seasonsToTry.splice(i + 1, 0, planMax);
        }
        continue;
      }
      throw err;
    }
  }
  if (!matchedPayload && lastPlanError) {
    throw lastPlanError;
  }
  if (!matchedPayload) {
    return {
      leagueId: slugifyId("api_football-lg", numericLeagueId),
      externalLeagueId: String(numericLeagueId),
      leagueName: `League ${numericLeagueId}`,
      leagueCountry: "International",
      leagueLogo: null,
      season: primarySeason,
      standings: [],
      fromCache,
      fetchedAt
    };
  }
  const leagueName = String(matchedPayload.name ?? `League ${numericLeagueId}`);
  const leagueCountry = String(matchedPayload.country ?? "International");
  const leagueLogo = sanitizeHttpsUrl2(matchedPayload.logo);
  const leagueFlag = sanitizeHttpsUrl2(matchedPayload.flag);
  const leagueRec = upsertLeague(store, "API_FOOTBALL", numericLeagueId, leagueName, leagueCountry, leagueLogo, {
    flagUrl: leagueFlag,
    season: usedSeason
  });
  const rawGroups = Array.isArray(matchedPayload.standings) ? matchedPayload.standings : [];
  const flattenedRows = [];
  for (const grp of rawGroups) {
    if (Array.isArray(grp)) flattenedRows.push(...grp);
    else if (grp && typeof grp === "object") flattenedRows.push(grp);
  }
  const standings2 = [];
  const storeRows = [];
  for (const rawRow of flattenedRows) {
    if (!rawRow || typeof rawRow !== "object") continue;
    const row = rawRow;
    const teamObj = row.team ?? {};
    const allObj = row.all ?? {};
    const goalsObj = allObj.goals ?? {};
    if (!teamObj.id || !teamObj.name) continue;
    const teamRec = upsertTeam(
      store,
      "API_FOOTBALL",
      String(teamObj.id),
      String(teamObj.name),
      leagueCountry,
      sanitizeHttpsUrl2(teamObj.logo),
      { recentForm: typeof row.form === "string" ? row.form : null }
    );
    const played = Number(allObj.played ?? 0) || 0;
    const won = Number(allObj.win ?? 0) || 0;
    const drawn = Number(allObj.draw ?? 0) || 0;
    const lost = Number(allObj.lose ?? 0) || 0;
    const gf = Number(goalsObj.for ?? 0) || 0;
    const ga = Number(goalsObj.against ?? 0) || 0;
    const gd = Number(row.goalsDiff ?? gf - ga) || 0;
    const points = Number(row.points ?? 0) || 0;
    const position = Number(row.rank ?? standings2.length + 1) || standings2.length + 1;
    const form = typeof row.form === "string" ? row.form : null;
    const description = typeof row.description === "string" ? row.description : null;
    const group = typeof row.group === "string" ? row.group : null;
    standings2.push({
      leagueId: leagueRec.id,
      externalLeagueId: String(numericLeagueId),
      leagueName,
      leagueCountry,
      leagueLogo,
      season: usedSeason,
      group,
      position,
      teamId: teamRec.id,
      externalTeamId: String(teamObj.id),
      played,
      won,
      drawn,
      lost,
      gf,
      ga,
      gd,
      points,
      form,
      description,
      team: {
        id: teamRec.id,
        externalId: String(teamObj.id),
        name: teamRec.name,
        shortName: teamRec.shortName,
        country: teamRec.country,
        logoUrl: teamRec.logoUrl ?? null,
        primaryColor: teamRec.primaryColor,
        secondaryColor: teamRec.secondaryColor
      }
    });
    storeRows.push({
      leagueId: leagueRec.id,
      position,
      teamId: teamRec.id,
      played,
      won,
      drawn,
      lost,
      gf,
      ga,
      gd,
      points,
      form,
      description
    });
  }
  store.standings = [
    ...store.standings.filter((s) => s.leagueId !== leagueRec.id),
    ...storeRows
  ];
  return {
    leagueId: leagueRec.id,
    externalLeagueId: String(numericLeagueId),
    leagueName,
    leagueCountry,
    leagueLogo,
    season: usedSeason,
    standings: standings2,
    fromCache,
    fetchedAt
  };
}
async function fetchApiFootballTeams(filters, store) {
  const params = {};
  const numericTeamId = resolveApiFootballTeamId(filters.id, store);
  const numericLeagueId = resolveApiFootballLeagueId(filters.league, store);
  const cleanSearch = (filters.search ?? "").trim().slice(0, 60);
  if (numericTeamId) {
    params.id = numericTeamId;
  } else if (numericLeagueId) {
    params.league = numericLeagueId;
    const defaultSeason = getCurrentFootballSeasonYear();
    params.season = filters.season && Number.isFinite(filters.season) ? filters.season : detectedPlanMaxSeason !== null && detectedPlanMaxSeason < defaultSeason ? detectedPlanMaxSeason : defaultSeason;
  } else if (cleanSearch.length >= 3) {
    params.search = cleanSearch;
  } else {
    throw new ApiFootballError(
      "Provide a team id, league id (e.g., league=39 or league=570), or search query of at least 3 characters.",
      400,
      "UPSTREAM_ERROR"
    );
  }
  let res;
  try {
    res = await callApiFootball("/teams", params, TEAMS_CACHE_TTL_MS);
  } catch (err) {
    const planMax = !filters.season && numericLeagueId ? extractPlanMaxSeason(err) : null;
    if (planMax !== null && params.season !== planMax) {
      detectedPlanMaxSeason = planMax;
      params.season = planMax;
      res = await callApiFootball("/teams", params, TEAMS_CACHE_TTL_MS);
    } else {
      throw err;
    }
  }
  const rows = Array.isArray(res.data) ? res.data : [];
  const teams2 = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw;
    const teamObj = item.team ?? {};
    const venueObj = item.venue ?? null;
    if (!teamObj.id || !teamObj.name) continue;
    const logoUrl = sanitizeHttpsUrl2(teamObj.logo);
    const country = String(teamObj.country ?? "International");
    const founded = typeof teamObj.founded === "number" ? teamObj.founded : null;
    const venueName = typeof venueObj?.name === "string" ? venueObj.name : null;
    const venueCity = typeof venueObj?.city === "string" ? venueObj.city : null;
    const venueCapacity = typeof venueObj?.capacity === "number" ? venueObj.capacity : null;
    const rec = upsertTeam(store, "API_FOOTBALL", String(teamObj.id), String(teamObj.name), country, logoUrl, {
      founded,
      venueName,
      venueCity,
      venueCapacity
    });
    teams2.push({
      id: rec.id,
      externalId: String(teamObj.id),
      name: rec.name,
      shortName: rec.shortName,
      code: typeof teamObj.code === "string" ? teamObj.code : null,
      country,
      founded,
      national: Boolean(teamObj.national),
      logoUrl,
      venue: venueObj ? {
        id: typeof venueObj.id === "number" ? venueObj.id : null,
        name: venueName,
        address: typeof venueObj.address === "string" ? venueObj.address : null,
        city: venueCity,
        capacity: venueCapacity,
        surface: typeof venueObj.surface === "string" ? venueObj.surface : null,
        imageUrl: sanitizeHttpsUrl2(venueObj.image)
      } : null
    });
  }
  return { teams: teams2, fromCache: res.fromCache, fetchedAt: res.fetchedAt };
}
async function fetchApiFootballFixtureDetails(fixtureIdInput, store) {
  const externalId = resolveApiFootballFixtureId(fixtureIdInput);
  if (!externalId) {
    throw new ApiFootballError(
      "Invalid fixture id. Expected an API-Football fixture ID (e.g., af-123456 or 123456).",
      400,
      "UPSTREAM_ERROR"
    );
  }
  const existing = store.fixtures.find((f) => f.id === `af-${externalId}`);
  const ttlMs = existing?.status === "LIVE" || existing?.status === "HT" ? DETAILS_LIVE_TTL_MS : existing?.status === "FT" ? DETAILS_FT_TTL_MS : DETAILS_UPCOMING_TTL_MS;
  const res = await callApiFootball(
    "/fixtures",
    { id: externalId, timezone: GHANA_TIMEZONE },
    ttlMs
  );
  const rows = Array.isArray(res.data) ? res.data : [];
  if (rows.length === 0 || !rows[0] || typeof rows[0] !== "object") {
    throw new ApiFootballError(`Fixture ${externalId} not found in API-Football.`, 404, "UPSTREAM_ERROR");
  }
  mergeApiFootballMatchesIntoStore(store, rows);
  const item = rows[0];
  const fixtureObj = item.fixture ?? {};
  const teamsObj = item.teams ?? {};
  const homeObj = teamsObj.home ?? {};
  const scoreObj = item.score ?? {};
  const htObj = scoreObj.halftime ?? null;
  const ftObj = scoreObj.fulltime ?? null;
  const statusObj = fixtureObj.status ?? {};
  const venueObj = fixtureObj.venue ?? {};
  const events = parseApiFootballEvents(
    Array.isArray(item.events) ? item.events : [],
    String(homeObj.id ?? "")
  );
  const statistics = parseApiFootballStatistics(
    Array.isArray(item.statistics) ? item.statistics : [],
    String(homeObj.id ?? "")
  );
  const lineups = parseApiFootballLineups(Array.isArray(item.lineups) ? item.lineups : []);
  const updated = store.fixtures.find((f) => f.id === `af-${externalId}`);
  if (updated) {
    if (events.length > 0) updated.events = events;
    if (statistics.length > 0) updated.statistics = statistics;
  }
  return {
    fixtureId: `af-${externalId}`,
    externalId,
    provider: "API_FOOTBALL",
    timezone: "Africa/Accra",
    events,
    statistics,
    lineups,
    referee: typeof fixtureObj.referee === "string" ? fixtureObj.referee : null,
    venue: typeof venueObj.name === "string" ? venueObj.name : null,
    venueCity: typeof venueObj.city === "string" ? venueObj.city : null,
    statusShort: typeof statusObj.short === "string" ? statusObj.short : null,
    statusLong: typeof statusObj.long === "string" ? statusObj.long : null,
    halftimeScore: htObj ? {
      home: typeof htObj.home === "number" ? htObj.home : null,
      away: typeof htObj.away === "number" ? htObj.away : null
    } : null,
    fulltimeScore: ftObj ? {
      home: typeof ftObj.home === "number" ? ftObj.home : null,
      away: typeof ftObj.away === "number" ? ftObj.away : null
    } : null,
    fetchedAt: res.fetchedAt,
    fromCache: res.fromCache
  };
}
function mapHighlightlyStatus(rawState) {
  let desc2 = "";
  let clockNum = 0;
  if (typeof rawState === "string") {
    desc2 = rawState;
  } else if (rawState && typeof rawState === "object") {
    const obj = rawState;
    desc2 = String(obj.description ?? obj.status ?? obj.short ?? obj.period ?? "");
    const clockVal = obj.clock;
    if (typeof clockVal === "number") clockNum = clockVal;
    else if (typeof clockVal === "string") {
      const m = clockVal.match(/\d+/);
      if (m) clockNum = Number(m[0]);
    } else if (clockVal && typeof clockVal === "object") {
      const min = clockVal.minute;
      if (typeof min === "number") clockNum = min;
    }
  }
  const upper = desc2.toUpperCase();
  if (upper.includes("HALF TIME") || upper === "HT" || upper.includes("HALFTIME") || upper.includes("BREAK")) {
    return { status: "HT", minute: 45 };
  }
  if (upper.includes("LIVE") || upper.includes("IN PLAY") || upper.includes("IN_PLAY") || upper.includes("FIRST HALF") || upper.includes("SECOND HALF") || upper.includes("EXTRA TIME") || upper.includes("1H") || upper.includes("2H") || upper.includes("PENALT")) {
    return { status: "LIVE", minute: clockNum > 0 ? Math.min(120, clockNum) : 1 };
  }
  if (upper.includes("FINISH") || upper === "FT" || upper === "AET" || upper === "PEN" || upper.includes("ENDED")) {
    return { status: "FT", minute: 90 };
  }
  if (upper.includes("POSTPON")) return { status: "POSTPONED", minute: 0 };
  if (upper.includes("CANCEL")) return { status: "CANCELLED", minute: 0 };
  return { status: "UPCOMING", minute: 0 };
}
function parseHighlightlyScore(item) {
  const scoreObj = item.score ?? item.state?.score;
  if (scoreObj) {
    if (typeof scoreObj.home === "number" || typeof scoreObj.away === "number") {
      return {
        home: Math.max(0, Number(scoreObj.home ?? 0) || 0),
        away: Math.max(0, Number(scoreObj.away ?? 0) || 0)
      };
    }
    const current = scoreObj.current;
    if (typeof current === "string" && current.includes("-")) {
      const [h, a] = current.split("-").map((x) => Number(x.trim()));
      return {
        home: Number.isFinite(h) ? Math.max(0, h) : 0,
        away: Number.isFinite(a) ? Math.max(0, a) : 0
      };
    }
  }
  return { home: 0, away: 0 };
}
var lastHighlightlyLiveSync = null;
function getLastHighlightlyLiveSync() {
  return lastHighlightlyLiveSync;
}
function parseHighlightlyEvents(rawEvents, homeTeamId, homeTeamName) {
  const out = [];
  for (const raw of rawEvents) {
    if (!raw || typeof raw !== "object") continue;
    const ev = raw;
    const rawTime = ev.time ?? ev.minute ?? 0;
    const timeStr = String(rawTime);
    const minMatch = timeStr.match(/(\d+)/);
    const extraMatch = timeStr.match(/\+(\d+)/);
    const minute = minMatch ? Number.parseInt(minMatch[1], 10) : 0;
    const extraMinute = extraMatch ? Number.parseInt(extraMatch[1], 10) : null;
    const teamObj = ev.team ?? {};
    const evTeamId = String(teamObj.id ?? ev.teamId ?? "");
    const evTeamName = String(teamObj.name ?? "");
    const side = evTeamId && homeTeamId && evTeamId === homeTeamId || evTeamName && homeTeamName && evTeamName.toLowerCase() === homeTeamName.toLowerCase() ? "HOME" : "AWAY";
    const typeStr = String(ev.type ?? ev.eventType ?? "").toUpperCase();
    const detail = String(ev.detail ?? ev.description ?? ev.type ?? "").trim();
    const player = typeof ev.player === "string" ? ev.player : typeof ev.player?.name === "string" ? String(ev.player.name) : "";
    const assist = typeof ev.assist === "string" ? ev.assist : typeof ev.assist?.name === "string" ? String(ev.assist.name) : "";
    let type = "OTHER";
    if (typeStr.includes("GOAL") || typeStr.includes("PENALTY")) type = "GOAL";
    else if (typeStr.includes("RED")) type = "RED";
    else if (typeStr.includes("YELLOW") || typeStr.includes("CARD")) type = "YELLOW";
    else if (typeStr.includes("SUB")) type = "SUB";
    else if (typeStr.includes("VAR")) type = "VAR";
    const label = player && detail ? `${player} (${detail})${assist ? ` \xB7 Assist: ${assist}` : ""}` : player || detail || "Match Event";
    out.push({
      minute: Math.max(0, Math.min(130, minute)),
      extraMinute,
      team: side,
      type,
      detail: detail || void 0,
      player: player || void 0,
      assist: assist || null,
      label
    });
  }
  return out.slice(0, 60);
}
function parseHighlightlyStatistics(rawStats, homeTeamId) {
  if (!Array.isArray(rawStats) || rawStats.length === 0) return [];
  if (rawStats.length >= 2) {
    const first = rawStats[0];
    const second = rawStats[1];
    if (Array.isArray(first?.statistics) && Array.isArray(second?.statistics)) {
      const firstTeamId = String(first.team?.id ?? "");
      const homeBlock = firstTeamId && firstTeamId === homeTeamId ? first : first;
      const awayBlock = homeBlock === first ? second : first;
      const homeList = homeBlock.statistics ?? [];
      const awayList = awayBlock.statistics ?? [];
      const awayMap = /* @__PURE__ */ new Map();
      for (const a of awayList) {
        const key = String(a.displayName ?? a.type ?? "").trim();
        if (key) awayMap.set(key, a.value ?? 0);
      }
      const merged = [];
      for (const h of homeList) {
        const label = String(h.displayName ?? h.type ?? "").trim();
        if (!label) continue;
        const hv = h.value ?? 0;
        const av = awayMap.get(label) ?? 0;
        merged.push({
          label,
          home: typeof hv === "number" || typeof hv === "string" ? hv : "0",
          away: typeof av === "number" || typeof av === "string" ? av : "0"
        });
      }
      return merged.slice(0, 20);
    }
  }
  return [];
}
function mergeHighlightlyMatchesIntoStore(store, rows) {
  let imported = 0;
  let live = 0;
  const liveFixtureIds = [];
  const now = (/* @__PURE__ */ new Date()).toISOString();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw;
    const extId = item.id ?? item.matchId;
    const homeRaw = item.homeTeam;
    const awayRaw = item.awayTeam;
    if (!extId || !homeRaw?.name || !awayRaw?.name) continue;
    const leagueRaw = item.league ?? {};
    const countryRaw = item.country ?? leagueRaw.country ?? {};
    const countryName = typeof countryRaw === "string" ? countryRaw : String(countryRaw.name ?? "International");
    const leagueName = String(leagueRaw.name ?? "Highlightly Football");
    const league = upsertLeague(
      store,
      "HIGHLIGHTLY",
      String(leagueRaw.id ?? leagueName),
      leagueName,
      countryName,
      sanitizeHttpsUrl2(leagueRaw.logo),
      {
        flagUrl: typeof countryRaw === "object" && countryRaw ? sanitizeHttpsUrl2(countryRaw.logo) : null,
        season: typeof leagueRaw.season === "number" ? leagueRaw.season : void 0
      }
    );
    const homeTeam = upsertTeam(
      store,
      "HIGHLIGHTLY",
      String(homeRaw.id ?? homeRaw.name),
      String(homeRaw.name),
      countryName,
      sanitizeHttpsUrl2(homeRaw.logo)
    );
    const awayTeam = upsertTeam(
      store,
      "HIGHLIGHTLY",
      String(awayRaw.id ?? awayRaw.name),
      String(awayRaw.name),
      countryName,
      sanitizeHttpsUrl2(awayRaw.logo)
    );
    const stateObj = item.state && typeof item.state === "object" ? item.state : null;
    const stateInfo = mapHighlightlyStatus(item.state ?? item.status);
    let minute = stateInfo.minute;
    if (item.clock && typeof item.clock === "object") {
      const m = item.clock.minute;
      if (typeof m === "number" && m > 0) minute = Math.min(120, m);
    }
    const scores = parseHighlightlyScore(item);
    const kickoffAt = typeof item.date === "string" && !Number.isNaN(Date.parse(item.date)) ? new Date(item.date).toISOString() : now;
    const fixtureId = `hl-${String(extId)}`;
    if (stateInfo.status === "LIVE" || stateInfo.status === "HT") {
      live += 1;
      liveFixtureIds.push(fixtureId);
    }
    const rawEvents = Array.isArray(item.events) ? item.events : [];
    const parsedEvents = rawEvents.length > 0 ? parseHighlightlyEvents(rawEvents, String(homeRaw.id ?? ""), String(homeRaw.name ?? "")) : [];
    const rawStats = Array.isArray(item.statistics) ? item.statistics : [];
    const parsedStats = rawStats.length > 0 ? parseHighlightlyStatistics(rawStats, String(homeRaw.id ?? "")) : [];
    const existing = store.fixtures.find((f) => f.id === fixtureId);
    const statusLong = typeof stateObj?.description === "string" ? stateObj.description : existing?.statusLong ?? null;
    const statusShort = stateInfo.status === "HT" ? "HT" : stateInfo.status === "LIVE" ? minute > 45 ? "2H" : "1H" : stateInfo.status === "FT" ? "FT" : "NS";
    const venueObj = item.venue && typeof item.venue === "object" ? item.venue : null;
    const nextRecord = {
      id: fixtureId,
      externalId: String(extId),
      provider: "HIGHLIGHTLY",
      leagueId: league.id,
      homeTeamId: homeTeam.id,
      awayTeamId: awayTeam.id,
      category: "FOOTBALL",
      kickoffAt,
      status: stateInfo.status,
      statusShort,
      statusLong,
      minute,
      homeScore: scores.home,
      awayScore: scores.away,
      popular: stateInfo.status === "LIVE" || stateInfo.status === "HT",
      h2hHomeEdge: existing?.h2hHomeEdge ?? 0,
      venue: String(venueObj?.name ?? leagueName),
      venueCity: typeof venueObj?.city === "string" ? venueObj.city : existing?.venueCity ?? null,
      referee: typeof item.referee === "string" ? item.referee : existing?.referee ?? null,
      round: typeof item.round === "string" ? item.round : existing?.round ?? null,
      statistics: parsedStats.length > 0 ? parsedStats : existing?.statistics ?? [],
      events: parsedEvents.length > 0 ? parsedEvents : existing?.events ?? [],
      updatedAt: now
    };
    if (existing) Object.assign(existing, nextRecord);
    else store.fixtures.unshift(nextRecord);
    imported += 1;
  }
  return { imported, live, liveFixtureIds };
}
async function fetchHighlightlyLiveFixtures(store, options) {
  const todayAccra = getAccraDateString(0);
  const res = await highlightlyService.request(
    "/matches",
    {
      date: todayAccra,
      limit: HIGHLIGHTLY_MAX_PAGE_LIMIT,
      timezone: GHANA_TIMEZONE
    },
    HIGHLIGHTLY_TTL.LIVE_MS,
    options
  );
  const rows = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.data) ? res.data.data ?? [] : [];
  const merged = mergeHighlightlyMatchesIntoStore(store, rows);
  const liveSet = new Set(merged.liveFixtureIds);
  const cutoff = Date.now() - 135 * 6e4;
  for (const f of store.fixtures) {
    if (f.provider === "HIGHLIGHTLY" && (f.status === "LIVE" || f.status === "HT") && !liveSet.has(f.id) && Date.parse(f.kickoffAt) < cutoff) {
      f.status = "FT";
      f.statusShort = "FT";
      f.minute = 90;
    }
  }
  lastHighlightlyLiveSync = {
    ok: !res.stale,
    provider: "HIGHLIGHTLY",
    status: res.stale ? "ERROR" : "SYNCED",
    message: res.warning ? res.warning : `${merged.live} live football match(es) streaming via Highlightly API (${todayAccra}, Africa/Accra).`,
    fixtureCount: merged.imported,
    liveCount: merged.live,
    syncedAt: res.fetchedAt
  };
  return {
    fixtureIds: merged.liveFixtureIds,
    liveCount: merged.live,
    imported: merged.imported,
    fromCache: res.fromCache,
    stale: res.stale,
    warning: res.warning,
    fetchedAt: res.fetchedAt
  };
}
async function fetchHighlightlyFixturesByDate(dateStr, store, options) {
  const res = await highlightlyService.request(
    "/matches",
    {
      date: dateStr,
      limit: HIGHLIGHTLY_MAX_PAGE_LIMIT,
      timezone: GHANA_TIMEZONE
    },
    HIGHLIGHTLY_TTL.FIXTURES_MS,
    options
  );
  const rows = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.data) ? res.data.data ?? [] : [];
  const merged = mergeHighlightlyMatchesIntoStore(store, rows);
  return {
    imported: merged.imported,
    live: merged.live,
    fromCache: res.fromCache,
    stale: res.stale,
    warning: res.warning,
    fetchedAt: res.fetchedAt
  };
}
async function fetchHighlightlyMatchDetails(fixtureIdInput, store) {
  const clean = String(fixtureIdInput ?? "").trim();
  const match = clean.match(/^hl-(.+)$/i);
  const externalId = match ? match[1] : clean;
  if (!externalId || !/^[A-Za-z0-9_-]+$/.test(externalId)) {
    throw new HighlightlyError("Invalid Highlightly match ID.", 400, "UPSTREAM_ERROR");
  }
  const existing = store.fixtures.find((f) => f.id === `hl-${externalId}`);
  const ttlMs = existing?.status === "LIVE" || existing?.status === "HT" ? HIGHLIGHTLY_TTL.MATCH_DETAILS_LIVE_MS : existing?.status === "FT" ? HIGHLIGHTLY_TTL.MATCH_DETAILS_COMPLETED_MS : HIGHLIGHTLY_TTL.MATCH_DETAILS_UPCOMING_MS;
  const res = await highlightlyService.request(
    `/matches/${encodeURIComponent(externalId)}`,
    {},
    ttlMs
  );
  const rawList = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.data) ? res.data.data ?? [] : res.data && typeof res.data === "object" ? [res.data] : [];
  if (rawList.length > 0) {
    mergeHighlightlyMatchesIntoStore(store, rawList);
  }
  const updated = store.fixtures.find((f) => f.id === `hl-${externalId}`);
  const item = rawList[0] && typeof rawList[0] === "object" ? rawList[0] : {};
  const venueObj = item.venue && typeof item.venue === "object" ? item.venue : null;
  return {
    fixtureId: `hl-${externalId}`,
    externalId,
    provider: "HIGHLIGHTLY",
    timezone: "Africa/Accra",
    events: updated?.events ?? [],
    statistics: updated?.statistics ?? [],
    lineups: [],
    referee: updated?.referee ?? (typeof item.referee === "string" ? item.referee : null),
    venue: updated?.venue ?? (typeof venueObj?.name === "string" ? venueObj.name : null),
    venueCity: updated?.venueCity ?? (typeof venueObj?.city === "string" ? venueObj.city : null),
    statusShort: updated?.statusShort ?? null,
    statusLong: updated?.statusLong ?? null,
    halftimeScore: null,
    fulltimeScore: null,
    fetchedAt: res.fetchedAt,
    fromCache: res.fromCache
  };
}
async function syncFootballFixturesFromProvider(provider, store, options) {
  const syncedAt = (/* @__PURE__ */ new Date()).toISOString();
  if (provider === "API_FOOTBALL") {
    const apiKey2 = readApiFootballKey();
    if (!apiKey2) {
      const result = {
        ok: false,
        provider,
        status: "UNCONFIGURED",
        message: "API_FOOTBALL_KEY is not configured in server environment variables. Add API_FOOTBALL_KEY in Vercel to stream live API-Football fixtures.",
        syncedAt
      };
      lastSyncSummary = result;
      return result;
    }
    const todayAccra2 = getAccraDateString(0);
    const tomorrowAccra = getAccraDateString(1);
    const targetStore = store;
    try {
      let totalImported = 0;
      let totalLive = 0;
      const liveRes = targetStore ? await fetchApiFootballLiveFixtures(targetStore, { forceRefresh: options?.forceRefresh }) : {
        fixtureIds: [],
        liveCount: (await callApiFootball(
          "/fixtures",
          { live: "all", timezone: GHANA_TIMEZONE },
          LIVE_CACHE_TTL_MS,
          options
        )).data.length,
        fromCache: false,
        fetchedAt: syncedAt
      };
      totalLive = liveRes.liveCount;
      totalImported += liveRes.fixtureIds.length;
      if (targetStore) {
        const todayRes = await fetchApiFootballFixturesByDate(todayAccra2, targetStore, {
          forceRefresh: options?.forceRefresh
        });
        totalImported = Math.max(totalImported, todayRes.imported);
        totalLive = Math.max(totalLive, todayRes.live);
        try {
          const tomorrowRes = await fetchApiFootballFixturesByDate(tomorrowAccra, targetStore, {
            forceRefresh: options?.forceRefresh
          });
          totalImported += tomorrowRes.imported;
        } catch {
        }
        const realApiFootballCount = targetStore.fixtures.filter(
          (f) => f.category === "FOOTBALL" && f.provider === "API_FOOTBALL"
        ).length;
        if (realApiFootballCount > 0) {
          targetStore.fixtures = targetStore.fixtures.filter(
            (f) => f.category !== "FOOTBALL" || f.provider === "API_FOOTBALL" || f.provider === "HIGHLIGHTLY"
          );
        }
        const liveNow = targetStore.fixtures.filter(
          (f) => f.category === "FOOTBALL" && (f.provider === "HIGHLIGHTLY" || f.provider === "API_FOOTBALL") && (f.status === "LIVE" || f.status === "HT")
        ).length;
        totalLive = liveNow;
        totalImported = realApiFootballCount;
      }
      const result = {
        ok: true,
        provider,
        status: "SYNCED",
        message: `Synced ${totalImported} API-Football fixtures (${totalLive} live now) for ${todayAccra2} & ${tomorrowAccra} (Africa/Accra).`,
        fixtureCount: totalImported,
        liveCount: totalLive,
        syncedAt
      };
      lastSyncSummary = result;
      nextAllowedSyncAtMs.API_FOOTBALL = Date.now() + HEALTHY_SYNC_INTERVAL_MS;
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to sync fixtures from API-Football.";
      const result = {
        ok: false,
        provider,
        status: err instanceof ApiFootballError && err.code === "UNCONFIGURED" ? "UNCONFIGURED" : "ERROR",
        message: msg,
        syncedAt
      };
      lastSyncSummary = result;
      return result;
    }
  }
  const apiKey = readHighlightlyApiKey();
  if (!apiKey) {
    const result = {
      ok: false,
      provider,
      status: "UNCONFIGURED",
      message: "HIGHLIGHTLY_API_KEY is not configured in server environment variables.",
      syncedAt
    };
    lastSyncSummary = result;
    return result;
  }
  const todayAccra = getAccraDateString(0);
  try {
    const syncRes = store ? await fetchHighlightlyFixturesByDate(todayAccra, store, {
      forceRefresh: options?.forceRefresh
    }) : await (async () => {
      const r = await highlightlyService.request(
        "/matches",
        { date: todayAccra, limit: HIGHLIGHTLY_MAX_PAGE_LIMIT, timezone: GHANA_TIMEZONE },
        HIGHLIGHTLY_TTL.FIXTURES_MS,
        options
      );
      const rows = Array.isArray(r.data) ? r.data : Array.isArray(r.data?.data) ? r.data.data ?? [] : [];
      return {
        imported: rows.length,
        live: 0,
        fromCache: r.fromCache,
        stale: r.stale,
        warning: r.warning,
        fetchedAt: r.fetchedAt
      };
    })();
    const result = {
      ok: !syncRes.stale,
      provider,
      status: syncRes.stale ? "ERROR" : "SYNCED",
      message: syncRes.warning ? syncRes.warning : `Synced ${syncRes.imported} Highlightly fixtures (${syncRes.live} live now${syncRes.fromCache ? ", served from cache" : ""}).`,
      fixtureCount: syncRes.imported,
      liveCount: syncRes.live,
      syncedAt: syncRes.fetchedAt
    };
    lastSyncSummary = result;
    nextAllowedSyncAtMs.HIGHLIGHTLY = Date.now() + HEALTHY_SYNC_INTERVAL_MS;
    return result;
  } catch (err) {
    nextAllowedSyncAtMs.HIGHLIGHTLY = Date.now() + ERROR_COOLDOWN_MS;
    const msg = err instanceof Error ? err.message : "Unable to reach Highlightly API within the timeout window.";
    const result = {
      ok: false,
      provider,
      status: err instanceof HighlightlyError && err.code === "UNCONFIGURED" ? "UNCONFIGURED" : "ERROR",
      message: msg,
      syncedAt
    };
    lastSyncSummary = result;
    return result;
  }
}
function isProviderKeyPresent(provider) {
  return provider === "API_FOOTBALL" ? Boolean(readApiFootballKey()) : Boolean(readHighlightlyApiKey());
}
async function maybeAutoSyncActiveFootballProvider(store, persistFn) {
  let target = store.settings.activeFootballProvider || "API_FOOTBALL";
  if (!isProviderKeyPresent(target)) {
    if (isProviderKeyPresent("API_FOOTBALL")) target = "API_FOOTBALL";
    else if (isProviderKeyPresent("HIGHLIGHTLY")) target = "HIGHLIGHTLY";
    else {
      lastSyncSummary = {
        ok: false,
        provider: "API_FOOTBALL",
        status: "UNCONFIGURED",
        message: "API_FOOTBALL_KEY is not configured on this server. Add API_FOOTBALL_KEY in Vercel Environment Variables to stream live football matches.",
        syncedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      return;
    }
  }
  const now = Date.now();
  if (now < nextAllowedSyncAtMs[target]) {
    return;
  }
  if (inFlightSync) {
    await inFlightSync;
    return;
  }
  inFlightSync = syncFootballFixturesFromProvider(target, store).then((res) => {
    if (res.ok) persistFn();
    return res;
  }).finally(() => {
    inFlightSync = null;
  });
  await inFlightSync;
}

// server/oddsEngine.ts
var MAX_GOALS = 6;
function factorial(n) {
  let result = 1;
  for (let i = 2; i <= n; i += 1) result *= i;
  return result;
}
function poissonPmf(lambda, k) {
  const safeLambda = Math.max(0.05, Math.min(lambda, 6.5));
  return Math.exp(-safeLambda) * Math.pow(safeLambda, k) / factorial(k);
}
function formScore(form) {
  const chars = (form || "DDDDD").toUpperCase().slice(0, 5).split("");
  if (chars.length === 0) return 0.5;
  const total = chars.reduce((acc, ch) => {
    if (ch === "W") return acc + 1;
    if (ch === "D") return acc + 0.45;
    return acc;
  }, 0);
  return total / chars.length;
}
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
function roundOdds(value, min, max) {
  return Number(clamp(value, min, max).toFixed(2));
}
function applyMargin(raw, marginPercent, minOdds, maxOdds) {
  const totalProb = raw.reduce((sum, item) => sum + Math.max(item.prob, 2e-3), 0) || 1;
  const overround = 1 + clamp(marginPercent, 0, 25) / 100;
  return raw.map((item) => {
    const normProb = Math.max(item.prob, 2e-3) / totalProb;
    const fairOdds = 1 / normProb;
    const priced = fairOdds / overround;
    return {
      selectionKey: item.selectionKey,
      selectionLabel: item.selectionLabel,
      probability: Number(normProb.toFixed(4)),
      fairOdds: Number(fairOdds.toFixed(2)),
      odds: roundOdds(priced, minOdds, maxOdds),
      source: "INDEPENDENT_ENGINE"
    };
  });
}
function estimateExpectedGoals(fixture, home, away) {
  const eloDiff = (home.rating - away.rating) / 400;
  const formEdge = (formScore(home.recentForm) - formScore(away.recentForm)) * 0.28;
  const h2hEdge = fixture.h2hHomeEdge * 0.35;
  const homeAdvantage = fixture.category === "EGAMES" ? 0.08 : 0.24;
  const baseHome = (home.avgGoalsScored + away.avgGoalsConceded) / 2;
  const baseAway = (away.avgGoalsScored + home.avgGoalsConceded) / 2;
  let lambdaHome = clamp(
    baseHome + homeAdvantage + eloDiff * 0.36 + formEdge + h2hEdge,
    0.45,
    3.6
  );
  let lambdaAway = clamp(
    baseAway - eloDiff * 0.32 - formEdge * 0.8 - h2hEdge * 0.7,
    0.35,
    3.1
  );
  if (fixture.status === "LIVE" || fixture.status === "HT") {
    const elapsed = fixture.status === "HT" ? 45 : clamp(fixture.minute, 1, 89);
    const remainingFraction = clamp((90 - elapsed) / 90, 0.06, 0.98);
    lambdaHome = clamp(lambdaHome * remainingFraction, 0.08, 2.8);
    lambdaAway = clamp(lambdaAway * remainingFraction, 0.08, 2.5);
  }
  let homeWinProb = 0;
  let drawProb = 0;
  let awayWinProb = 0;
  for (let h = 0; h <= MAX_GOALS; h += 1) {
    const ph = poissonPmf(lambdaHome, h);
    for (let a = 0; a <= MAX_GOALS; a += 1) {
      const pa = poissonPmf(lambdaAway, a);
      const p = ph * pa;
      const finalH = fixture.status === "LIVE" || fixture.status === "HT" ? fixture.homeScore + h : h;
      const finalA = fixture.status === "LIVE" || fixture.status === "HT" ? fixture.awayScore + a : a;
      if (finalH > finalA) homeWinProb += p;
      else if (finalH === finalA) drawProb += p;
      else awayWinProb += p;
    }
  }
  const total = homeWinProb + drawProb + awayWinProb || 1;
  return {
    lambdaHome: Number(lambdaHome.toFixed(2)),
    lambdaAway: Number(lambdaAway.toFixed(2)),
    homeWinProb: Number((homeWinProb / total).toFixed(4)),
    drawProb: Number((drawProb / total).toFixed(4)),
    awayWinProb: Number((awayWinProb / total).toFixed(4))
  };
}
function generateFixtureMarkets(fixture, home, away, marketConfigs, globalMarginPercent) {
  const expected = estimateExpectedGoals(fixture, home, away);
  const { lambdaHome, lambdaAway } = expected;
  const isLive = fixture.status === "LIVE" || fixture.status === "HT";
  const curH = isLive ? fixture.homeScore : 0;
  const curA = isLive ? fixture.awayScore : 0;
  const matrix = [];
  for (let h = 0; h <= MAX_GOALS; h += 1) {
    const ph = poissonPmf(lambdaHome, h);
    for (let a = 0; a <= MAX_GOALS; a += 1) {
      matrix.push({ h: curH + h, a: curA + a, p: ph * poissonPmf(lambdaAway, a) });
    }
  }
  const pHome = matrix.filter((x) => x.h > x.a).reduce((s, x) => s + x.p, 0);
  const pDraw = matrix.filter((x) => x.h === x.a).reduce((s, x) => s + x.p, 0);
  const pAway = matrix.filter((x) => x.h < x.a).reduce((s, x) => s + x.p, 0);
  const total3 = pHome + pDraw + pAway || 1;
  const nHome = pHome / total3;
  const nDraw = pDraw / total3;
  const nAway = pAway / total3;
  const overProb = (line) => matrix.filter((x) => x.h + x.a > line).reduce((s, x) => s + x.p, 0);
  const bttsYes = matrix.filter((x) => x.h > 0 && x.a > 0).reduce((s, x) => s + x.p, 0);
  const lh1 = lambdaHome * 0.44;
  const la1 = lambdaAway * 0.44;
  let fhOver15 = 0;
  for (let h = 0; h <= 4; h += 1) {
    for (let a = 0; a <= 4; a += 1) {
      if (h + a > 1.5) fhOver15 += poissonPmf(lh1, h) * poissonPmf(la1, a);
    }
  }
  const configMap = /* @__PURE__ */ new Map();
  for (const cfg of marketConfigs) configMap.set(cfg.key, cfg);
  const effectiveMargin = (cfg) => cfg.marginPercent > 0 ? cfg.marginPercent : globalMarginPercent;
  const markets2 = [];
  const pushMarket = (key, raw) => {
    const cfg = configMap.get(key);
    if (!cfg || !cfg.enabled) return;
    const margin = effectiveMargin(cfg);
    markets2.push({
      marketKey: key,
      marketLabel: cfg.label,
      marginPercent: margin,
      source: "INDEPENDENT_ENGINE",
      selections: applyMargin(raw, margin, cfg.minOdds, cfg.maxOdds)
    });
  };
  pushMarket("1X2", [
    { selectionKey: "HOME", selectionLabel: `1 \xB7 ${home.shortName}`, prob: nHome },
    { selectionKey: "DRAW", selectionLabel: "X \xB7 Draw", prob: nDraw },
    { selectionKey: "AWAY", selectionLabel: `2 \xB7 ${away.shortName}`, prob: nAway }
  ]);
  pushMarket("DOUBLE_CHANCE", [
    { selectionKey: "1X", selectionLabel: "1X", prob: nHome + nDraw },
    { selectionKey: "12", selectionLabel: "12", prob: nHome + nAway },
    { selectionKey: "X2", selectionLabel: "X2", prob: nDraw + nAway }
  ]);
  const pO05 = clamp(overProb(0.5), 0.02, 0.99);
  pushMarket("OU_0_5", [
    { selectionKey: "OVER", selectionLabel: "Over 0.5", prob: pO05 },
    { selectionKey: "UNDER", selectionLabel: "Under 0.5", prob: 1 - pO05 }
  ]);
  const pO15 = clamp(overProb(1.5), 0.02, 0.98);
  pushMarket("OU_1_5", [
    { selectionKey: "OVER", selectionLabel: "Over 1.5", prob: pO15 },
    { selectionKey: "UNDER", selectionLabel: "Under 1.5", prob: 1 - pO15 }
  ]);
  const pO25 = clamp(overProb(2.5), 0.02, 0.96);
  pushMarket("OU_2_5", [
    { selectionKey: "OVER", selectionLabel: "Over 2.5", prob: pO25 },
    { selectionKey: "UNDER", selectionLabel: "Under 2.5", prob: 1 - pO25 }
  ]);
  const pBtts = clamp(bttsYes, 0.02, 0.95);
  pushMarket("BTTS", [
    { selectionKey: "YES", selectionLabel: "Yes", prob: pBtts },
    { selectionKey: "NO", selectionLabel: "No", prob: 1 - pBtts }
  ]);
  const pFh = clamp(fhOver15, 0.03, 0.92);
  pushMarket("FIRST_HALF_OU_1_5", [
    { selectionKey: "OVER", selectionLabel: "1H Over 1.5", prob: pFh },
    { selectionKey: "UNDER", selectionLabel: "1H Under 1.5", prob: 1 - pFh }
  ]);
  const ahHomeMinus15 = matrix.filter((x) => x.h - 1.5 > x.a).reduce((s, x) => s + x.p, 0);
  const ahHomeMinus05 = matrix.filter((x) => x.h - 0.5 > x.a).reduce((s, x) => s + x.p, 0);
  const ahAwayPlus05 = 1 - ahHomeMinus05;
  const ahAwayPlus15 = 1 - ahHomeMinus15;
  pushMarket("ASIAN_HANDICAP", [
    { selectionKey: "H-1.5", selectionLabel: `${home.shortName} -1.5`, prob: clamp(ahHomeMinus15, 0.03, 0.95) },
    { selectionKey: "A+1.5", selectionLabel: `${away.shortName} +1.5`, prob: clamp(ahAwayPlus15, 0.05, 0.97) },
    { selectionKey: "H-0.5", selectionLabel: `${home.shortName} -0.5`, prob: clamp(ahHomeMinus05, 0.04, 0.95) },
    { selectionKey: "A+0.5", selectionLabel: `${away.shortName} +0.5`, prob: clamp(ahAwayPlus05, 0.05, 0.96) }
  ]);
  const scorePairs = [
    [1, 0],
    [2, 0],
    [2, 1],
    [0, 0],
    [1, 1],
    [2, 2],
    [0, 1],
    [1, 2],
    [0, 2]
  ];
  const scoreRaw = scorePairs.map(([h, a]) => {
    const targetH = Math.max(h, curH);
    const targetA = Math.max(a, curA);
    const p = matrix.find((m) => m.h === targetH && m.a === targetA)?.p ?? 0.015;
    return {
      selectionKey: `${targetH}-${targetA}`,
      selectionLabel: `${targetH} - ${targetA}`,
      prob: clamp(p, 0.012, 0.45)
    };
  });
  const dedupedScores = Array.from(
    new Map(scoreRaw.map((item) => [item.selectionKey, item])).values()
  );
  pushMarket("CORRECT_SCORE", dedupedScores);
  return { expectedGoals: expected, markets: markets2 };
}

// server/paymentGateways.ts
import crypto3 from "crypto";

// server/security.ts
import crypto2 from "crypto";
var SessionConfigError = class extends Error {
  constructor(message = "Authentication configuration error: SESSION_SECRET environment variable is missing in production.") {
    super(message);
    this.status = 503;
    this.code = "SESSION_SECRET_MISSING";
    this.name = "SessionConfigError";
  }
};
function isProductionRuntime() {
  return process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
}
var LOCAL_DEV_FALLBACK_ENV_KEYS = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
  "DATABASE_URL_UNPOOLED",
  "STORAGE_POSTGRES_URL",
  "NEON_DATABASE_URL",
  "SUPABASE_DB_URL",
  "SQL_PASSWORD"
];
function getSessionSecret() {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit) return explicit;
  if (isProductionRuntime()) {
    throw new SessionConfigError();
  }
  for (const key of LOCAL_DEV_FALLBACK_ENV_KEYS) {
    const raw = process.env[key]?.trim();
    if (raw) {
      const salt = key === "SQL_PASSWORD" ? `:${process.env.SQL_HOST?.trim() || ""}` : "";
      return crypto2.createHmac("sha256", `${raw}${salt}`).update("strikebet:local-dev-session-key:v1").digest("hex");
    }
  }
  return crypto2.createHmac("sha256", "strikebet-local-development-only").update("strikebet:local-dev-session-key:v1").digest("hex");
}
function assertSessionSecretConfigured() {
  getSessionSecret();
}
function getSessionSecretStatus() {
  if (process.env.SESSION_SECRET?.trim()) {
    return { configured: true, mode: "env-secret" };
  }
  if (isProductionRuntime()) {
    return {
      configured: false,
      mode: "missing-in-production",
      error: "SESSION_SECRET environment variable is required in production."
    };
  }
  return { configured: false, mode: "local-dev-fallback" };
}
function hashPassword(password) {
  const salt = crypto2.randomBytes(16).toString("hex");
  const hash = crypto2.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPassword(password, storedHash) {
  if (typeof password !== "string" || !password) return false;
  if (typeof storedHash !== "string" || !storedHash.trim()) return false;
  const parts = storedHash.trim().split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex || keyHex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(keyHex)) {
    return false;
  }
  try {
    const keyBuf = Buffer.from(keyHex, "hex");
    if (keyBuf.length < 16 || keyBuf.length > 128) return false;
    const derived = crypto2.scryptSync(password, salt, keyBuf.length);
    if (derived.length !== keyBuf.length) return false;
    return crypto2.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}
function generateId(prefix = "id") {
  return `${prefix}_${crypto2.randomBytes(8).toString("hex")}`;
}
function generateAccountId() {
  const num = crypto2.randomInt(1e7, 99999999);
  return `SB-${num}`;
}
function generateReference(prefix) {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = crypto2.randomBytes(3).toString("hex").toUpperCase();
  return `${prefix}-${stamp}-${rand}`;
}
function generateBookingCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const pool = letters + digits;
  const chars = [
    letters[crypto2.randomInt(0, letters.length)],
    letters[crypto2.randomInt(0, letters.length)],
    digits[crypto2.randomInt(0, digits.length)],
    digits[crypto2.randomInt(0, digits.length)]
  ];
  while (chars.length < 7) {
    chars.push(pool[crypto2.randomInt(0, pool.length)]);
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto2.randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
function generateNumericCode() {
  return String(crypto2.randomInt(1e5, 999999));
}
function hashToken(raw) {
  return crypto2.createHash("sha256").update(raw).digest("hex");
}
var revokedJtis = /* @__PURE__ */ new Set();
function signSessionToken(userId, role) {
  const secret = getSessionSecret();
  const payload = {
    userId,
    role,
    jti: crypto2.randomBytes(12).toString("hex"),
    exp: Date.now() + SESSION_MAX_AGE_SECONDS * 1e3
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto2.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}
function verifySessionToken(token) {
  const secret = getSessionSecret();
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expected = crypto2.createHmac("sha256", secret).update(encoded).digest("base64url");
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(sig, "utf8");
    if (a.length !== b.length || !crypto2.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload.userId || !payload.jti || !payload.exp || Date.now() > payload.exp) return null;
    if (revokedJtis.has(payload.jti)) return null;
    return payload;
  } catch {
    return null;
  }
}
function revokeSessionToken(token) {
  try {
    const payload = verifySessionToken(token);
    if (payload) revokedJtis.add(payload.jti);
  } catch (err) {
    if (err instanceof SessionConfigError) return;
    throw err;
  }
}
var SESSION_COOKIE_NAME = "strikebet_session";
var SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
function parseCookieHeader(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}
function isHttpsRequest(req) {
  const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim().toLowerCase();
  return req.secure || forwardedProto === "https" || Boolean(process.env.VERCEL);
}
function getSessionCookieSecurityAttrs(req) {
  if (!isHttpsRequest(req)) {
    return ["SameSite=Lax"];
  }
  if (process.env.VERCEL) {
    return ["Secure", "SameSite=Lax"];
  }
  return ["Secure", "SameSite=None", "Partitioned"];
}
function setSessionCookie(req, res, token) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    ...getSessionCookieSecurityAttrs(req)
  ];
  res.append("Set-Cookie", attrs.join("; "));
}
function clearSessionCookie(req, res) {
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    ...getSessionCookieSecurityAttrs(req)
  ];
  res.append("Set-Cookie", attrs.join("; "));
}
function hasValidCookieCsrf(req) {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const xRequestedWith = String(req.headers["x-requested-with"] ?? "").trim();
  if (xRequestedWith) return true;
  const origin = String(req.headers.origin ?? "").trim();
  const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim().toLowerCase();
  if (origin && hostHeader) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return originHost === hostHeader;
    } catch {
      return false;
    }
  }
  return false;
}
var rateBuckets = /* @__PURE__ */ new Map();
function createRateLimiter(options) {
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const key = `${options.bucket}:${ip}`;
    const now = Date.now();
    const entry = rateBuckets.get(key);
    if (!entry || now > entry.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > options.max) {
      return res.status(429).json({
        error: "Too many requests. Please wait a moment and try again."
      });
    }
    return next();
  };
}
function maskIdentifier(value) {
  const trimmed = value.trim();
  if (trimmed.length <= 4) return "****";
  return `${"*".repeat(Math.max(4, trimmed.length - 4))}${trimmed.slice(-4)}`;
}
function calculateAgeYears(dobIso) {
  const d = new Date(dobIso);
  if (Number.isNaN(d.getTime())) return null;
  const now = /* @__PURE__ */ new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || m === 0 && now.getUTCDate() < d.getUTCDate()) {
    age -= 1;
  }
  return age;
}

// server/paymentGateways.ts
var PaymentIntegrationInactiveError = class extends Error {
  constructor(message) {
    super(message);
    this.status = 503;
    this.code = "INTEGRATION_INACTIVE";
    this.name = "PaymentIntegrationInactiveError";
  }
};
var DEFAULT_GHANA_PAYMENT_PROVIDERS = [
  {
    code: "PAYSTACK",
    name: "Paystack Ghana",
    category: "AGGREGATOR",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 5e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://paystack.com/docs/api/",
    envKeys: ["PAYSTACK_SECRET_KEY", "PAYSTACK_PUBLIC_KEY"],
    notes: "Supports Cards, MTN MoMo, Telecel Cash, AirtelTigo Money with HMAC-SHA512 webhook verification."
  },
  {
    code: "HUBTEL",
    name: "Hubtel Checkout",
    category: "AGGREGATOR",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 25e3,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://developers.hubtel.com/",
    envKeys: ["HUBTEL_CLIENT_ID", "HUBTEL_CLIENT_SECRET", "HUBTEL_MERCHANT_ACCOUNT"],
    notes: "Direct Receive Money prompt and Online Checkout for Ghana mobile money & cards."
  },
  {
    code: "EXPRESSPAY",
    name: "ExpressPay GH",
    category: "AGGREGATOR",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 3e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://expresspaygh.com/api/",
    envKeys: ["EXPRESSPAY_MERCHANT_ID", "EXPRESSPAY_API_KEY"],
    notes: "Requires merchant onboarding and server-side query verification before crediting wallets."
  },
  {
    code: "FLUTTERWAVE",
    name: "Flutterwave Ghana",
    category: "AGGREGATOR",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 5e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://developer.flutterwave.com/docs/",
    envKeys: ["FLUTTERWAVE_SECRET_KEY", "FLUTTERWAVE_SECRET_HASH"],
    notes: "Supports Ghana Mobile Money & cards with verif-hash webhook validation."
  },
  {
    code: "KORA",
    name: "Kora (Korapay)",
    category: "AGGREGATOR",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 4e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://developers.korapay.com/",
    envKeys: ["KORA_SECRET_KEY"],
    notes: "HMAC-SHA256 x-korapay-signature verification required on charge callbacks."
  },
  {
    code: "PAYSWITCH",
    name: "PaySwitch (TheTeller)",
    category: "AGGREGATOR",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 25e3,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://docs.theteller.net/",
    envKeys: ["PAYSWITCH_MERCHANT_ID", "PAYSWITCH_API_USER", "PAYSWITCH_API_KEY"],
    notes: "Ghana-licensed payment processor for MoMo collections and bank disbursements."
  },
  {
    code: "BLUEPAY",
    name: "BluePay Africa",
    category: "AGGREGATOR",
    enabled: false,
    mode: "SANDBOX",
    supportsDirectInit: false,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 2e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://bluepayafrica.com/",
    envKeys: ["BLUEPAY_SECRET_KEY"],
    notes: "Enable after merchant onboarding and confirming official API endpoint credentials."
  },
  {
    code: "MARKUP_PAY",
    name: "Markup Pay",
    category: "AGGREGATOR",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 5e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://docs.markuppay.com/",
    envKeys: ["MARKUP_PAY_API_KEY", "MARKUP_PAY_API_SECRET", "MARKUP_PAY_WEBHOOK_SECRET"],
    notes: "Exclusive STRIKEBET deposit gateway (MarkupPay API v1). Credits wallet only after verified payment confirmation."
  },
  {
    code: "MTN_MOMO",
    name: "MTN Mobile Money",
    category: "MOBILE_MONEY",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: true,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 5e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://momodeveloper.mtn.com/",
    envKeys: ["MTN_MOMO_SUBSCRIPTION_KEY", "MTN_MOMO_API_USER", "MTN_MOMO_API_KEY"],
    notes: "Uses MTN MoMo Collections RequestToPay API and Disbursements API for payouts."
  },
  {
    code: "TELECEL_CASH",
    name: "Telecel Cash",
    category: "MOBILE_MONEY",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: false,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 5e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://telecel.com.gh/",
    envKeys: ["TELECEL_CASH_API_KEY"],
    notes: "Can run via direct Telecel merchant onboarding or routed through Paystack / Hubtel / PaySwitch."
  },
  {
    code: "AIRTELTIGO_MONEY",
    name: "AirtelTigo Money",
    category: "MOBILE_MONEY",
    enabled: true,
    mode: "SANDBOX",
    supportsDirectInit: false,
    supportsWebhook: true,
    minDepositGhs: 200,
    maxDepositGhs: 5e4,
    minWithdrawGhs: 1,
    maxWithdrawGhs: 1e5,
    docsUrl: "https://at.com.gh/",
    envKeys: ["AIRTELTIGO_API_KEY"],
    notes: "Can run via AT Money merchant onboarding or routed through a licensed Ghana aggregator."
  }
];
var DEFAULT_MARKUP_PAY_BASE_URL = "https://api-gateway.markuppay.com";
var MARKUP_PAY_INIT_PATH = "/v1/payments/initiate";
var MARKUP_PAY_STATUS_PATH_TEMPLATE = "/v1/payments/:reference/status";
function sanitizeEnvValue(raw) {
  if (!raw) return { value: "", sanitized: false };
  let cleaned = raw.replace(/[\uFEFF\u200B-\u200D\u00A0]/g, "").trim();
  cleaned = cleaned.replace(/(?:\\r\\n|\\n|\\r)+$/g, "").trim();
  if (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2 || cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2) {
    cleaned = cleaned.slice(1, -1).trim();
    cleaned = cleaned.replace(/(?:\\r\\n|\\n|\\r)+$/g, "").trim();
  }
  return { value: cleaned, sanitized: cleaned !== raw };
}
function resolveFirstEnv(names) {
  for (const name of names) {
    const raw = process.env[name];
    if (raw && raw.trim().length > 0) {
      const { value, sanitized } = sanitizeEnvValue(raw);
      if (value.length > 0) {
        return { value, envVar: name, sanitized };
      }
    }
  }
  return { value: "", envVar: null, sanitized: false };
}
function classifyMarkupPaySecret(secret) {
  if (!secret) return "MISSING";
  if (secret.startsWith("sk_live_")) return "LIVE_SECRET";
  if (secret.startsWith("sk_test_")) return "TEST_SECRET";
  if (secret.startsWith("whsec_")) return "WEBHOOK_SECRET_MISMATCH";
  if (secret.startsWith("pk_live_") || secret.startsWith("pk_test_")) return "PUBLIC_KEY_MISMATCH";
  return "CUSTOM";
}
function normalizeMarkupPayBaseUrl(rawBase) {
  const trimmed = rawBase.trim().replace(/\/+$/, "");
  if (!trimmed) return DEFAULT_MARKUP_PAY_BASE_URL;
  try {
    const parsed = new URL(trimmed);
    const normalizedPath = parsed.pathname.replace(/\/+$/, "").replace(/\/v1$/i, "");
    return `${parsed.origin}${normalizedPath}`;
  } catch {
    return trimmed;
  }
}
function readMarkupPayCredentials() {
  const keyRes = resolveFirstEnv([
    "MARKUP_PAY_API_KEY",
    "MARKUPPAY_API_KEY",
    "MARKUP_PAY_PUBLIC_KEY",
    "MARKUPPAY_PUBLIC_KEY"
  ]);
  const secretRes = resolveFirstEnv([
    "MARKUP_PAY_API_SECRET",
    "MARKUPPAY_API_SECRET",
    "MARKUP_PAY_SECRET_KEY",
    "MARKUPPAY_SECRET_KEY"
  ]);
  const webhookRes = resolveFirstEnv([
    "MARKUP_PAY_WEBHOOK_SECRET",
    "MARKUPPAY_WEBHOOK_SECRET"
  ]);
  const baseRes = resolveFirstEnv(["MARKUP_PAY_BASE_URL", "MARKUPPAY_BASE_URL"]);
  const baseUrl = normalizeMarkupPayBaseUrl(baseRes.value || DEFAULT_MARKUP_PAY_BASE_URL);
  return {
    apiKey: keyRes.value,
    apiSecret: secretRes.value,
    webhookSecret: webhookRes.value,
    baseUrl,
    apiKeyEnvVar: keyRes.envVar,
    apiSecretEnvVar: secretRes.envVar,
    webhookSecretEnvVar: webhookRes.envVar,
    baseUrlEnvVar: baseRes.envVar,
    apiKeySanitized: keyRes.sanitized,
    apiSecretSanitized: secretRes.sanitized,
    apiKeyLength: keyRes.value.length,
    apiSecretLength: secretRes.value.length,
    secretType: classifyMarkupPaySecret(secretRes.value)
  };
}
function getMarkupPayConfigStatus() {
  const creds = readMarkupPayCredentials();
  const hasPublicKey = Boolean(creds.apiKey);
  const hasSecretKey = Boolean(creds.apiSecret);
  const hasWebhookSecret = Boolean(creds.webhookSecret);
  const missingEnvKeys = [];
  if (!hasPublicKey) missingEnvKeys.push("MARKUP_PAY_API_KEY");
  if (!hasSecretKey) missingEnvKeys.push("MARKUP_PAY_API_SECRET");
  const keyType = !creds.apiKey ? "MISSING" : creds.apiKey.startsWith("pk_live_") ? "LIVE" : creds.apiKey.startsWith("pk_test_") ? "TEST" : "UNKNOWN";
  const keySecretModeMismatch = creds.secretType === "WEBHOOK_SECRET_MISMATCH" || creds.secretType === "PUBLIC_KEY_MISMATCH" || keyType === "LIVE" && creds.secretType === "TEST_SECRET" || keyType === "TEST" && creds.secretType === "LIVE_SECRET";
  return {
    configured: missingEnvKeys.length === 0,
    apiVersion: "v1",
    baseUrl: creds.baseUrl,
    initEndpoint: MARKUP_PAY_INIT_PATH,
    statusEndpoint: MARKUP_PAY_STATUS_PATH_TEMPLATE,
    hasPublicKey,
    hasSecretKey,
    hasWebhookSecret,
    keyType,
    secretType: creds.secretType,
    keySecretModeMismatch,
    apiKeyEnvVar: creds.apiKeyEnvVar,
    apiSecretEnvVar: creds.apiSecretEnvVar,
    apiKeySanitized: creds.apiKeySanitized,
    apiSecretSanitized: creds.apiSecretSanitized,
    missingEnvKeys
  };
}
function buildInvalidSignatureHint(status) {
  if (status.secretType === "WEBHOOK_SECRET_MISMATCH") {
    return "MARKUP_PAY_API_SECRET starts with whsec_ (a webhook secret). Replace MARKUP_PAY_API_SECRET with your Markup Pay API Secret (sk_live_...), and keep whsec_... in MARKUP_PAY_WEBHOOK_SECRET.";
  }
  if (status.secretType === "PUBLIC_KEY_MISMATCH") {
    return "MARKUP_PAY_API_SECRET starts with pk_ (a public API key). Set MARKUP_PAY_API_SECRET to the secret paired with MARKUP_PAY_API_KEY.";
  }
  if (status.keySecretModeMismatch) {
    return `Mode mismatch: MARKUP_PAY_API_KEY is ${status.keyType} while MARKUP_PAY_API_SECRET is ${status.secretType}. Both must belong to the same live key pair.`;
  }
  return "Request signing matches MarkupPay v1 (BASE64(SHA256(secret)) + v1=HMAC_SHA256). Verify that MARKUP_PAY_API_SECRET in Vercel Production is the exact, uncorrupted secret paired with MARKUP_PAY_API_KEY and redeploy.";
}
async function probeMarkupPayAuth() {
  const status = getMarkupPayConfigStatus();
  const creds = readMarkupPayCredentials();
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const probeRef = "STRIKEBET-AUTH-PROBE";
  if (!status.configured) {
    return {
      configured: false,
      keyType: status.keyType,
      secretType: status.secretType,
      keySecretModeMismatch: status.keySecretModeMismatch,
      apiKeyEnvVar: creds.apiKeyEnvVar,
      apiSecretEnvVar: creds.apiSecretEnvVar,
      apiKeyLength: creds.apiKeyLength,
      apiSecretLength: creds.apiSecretLength,
      apiKeySanitized: creds.apiKeySanitized,
      apiSecretSanitized: creds.apiSecretSanitized,
      endpoint: `${status.baseUrl}/v1/payments/${probeRef}/status`,
      httpStatus: null,
      authAccepted: false,
      errorCode: "MISSING_KEYS",
      message: `Missing keys: ${status.missingEnvKeys.join(", ")}`,
      diagnosticHint: `Configure ${status.missingEnvKeys.join(" and ")} in server environment variables.`,
      signingDiagnostics: null,
      checkedAt
    };
  }
  try {
    const { url, path: path3 } = buildSafeMarkupPayUrl(
      creds.baseUrl,
      MARKUP_PAY_STATUS_PATH_TEMPLATE,
      probeRef
    );
    const signed = buildMarkupPaySignedRequest({
      method: "GET",
      pathWithoutQuery: path3,
      rawBody: "",
      apiKey: creds.apiKey,
      apiSecret: creds.apiSecret,
      includeJsonContentType: false
    });
    const res = await fetch(url, {
      method: "GET",
      headers: signed.headers,
      signal: AbortSignal.timeout(15e3)
    });
    const rawText = await res.text();
    let body = {};
    try {
      body = rawText ? JSON.parse(rawText) : {};
    } catch {
      body = {};
    }
    const errObj = body.error && typeof body.error === "object" ? body.error : null;
    const errorCode = errObj && typeof errObj.code === "string" && errObj.code || (typeof body.code === "string" ? body.code : null);
    const rawMsg = typeof body.message === "string" && body.message.trim() || errObj && typeof errObj.message === "string" && errObj.message.trim() || sanitizeForLog(rawText) || `HTTP ${res.status}`;
    console.info(
      `[MarkupPay Probe] GET ${path3} -> HTTP ${res.status} | code=${errorCode ?? "NONE"} | keyVar=${creds.apiKeyEnvVar}(len=${creds.apiKeyLength},sanitized=${creds.apiKeySanitized}) | secretVar=${creds.apiSecretEnvVar}(type=${creds.secretType},len=${creds.apiSecretLength},sanitized=${creds.apiSecretSanitized}) | ts=${signed.diagnostics.timestamp} | bodyHash=${signed.diagnostics.bodyHashPrefix}... | sig=${signed.diagnostics.signaturePrefix} | msg=${sanitizeForLog(rawMsg)}`
    );
    const authAccepted = res.status !== 401 && res.status !== 403 && errorCode !== "INVALID_API_KEY" && errorCode !== "INVALID_SIGNATURE";
    const diagnosticHint = errorCode === "INVALID_SIGNATURE" ? buildInvalidSignatureHint(status) : !authAccepted ? "Verify MARKUP_PAY_API_KEY and MARKUP_PAY_API_SECRET match your active Markup Pay account." : null;
    return {
      configured: true,
      keyType: status.keyType,
      secretType: status.secretType,
      keySecretModeMismatch: status.keySecretModeMismatch,
      apiKeyEnvVar: creds.apiKeyEnvVar,
      apiSecretEnvVar: creds.apiSecretEnvVar,
      apiKeyLength: creds.apiKeyLength,
      apiSecretLength: creds.apiSecretLength,
      apiKeySanitized: creds.apiKeySanitized,
      apiSecretSanitized: creds.apiSecretSanitized,
      endpoint: url,
      httpStatus: res.status,
      authAccepted,
      errorCode,
      message: sanitizeForLog(rawMsg),
      diagnosticHint,
      signingDiagnostics: signed.diagnostics,
      checkedAt
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error reaching MarkupPay.";
    return {
      configured: true,
      keyType: status.keyType,
      secretType: status.secretType,
      keySecretModeMismatch: status.keySecretModeMismatch,
      apiKeyEnvVar: creds.apiKeyEnvVar,
      apiSecretEnvVar: creds.apiSecretEnvVar,
      apiKeyLength: creds.apiKeyLength,
      apiSecretLength: creds.apiSecretLength,
      apiKeySanitized: creds.apiKeySanitized,
      apiSecretSanitized: creds.apiSecretSanitized,
      endpoint: `${status.baseUrl}/v1/payments/${probeRef}/status`,
      httpStatus: null,
      authAccepted: false,
      errorCode: "NETWORK_ERROR",
      message: sanitizeForLog(msg),
      diagnosticHint: "Check outbound network connectivity to https://api-gateway.markuppay.com.",
      signingDiagnostics: null,
      checkedAt
    };
  }
}
function buildMarkupPaySignedRequest(params) {
  const methodUpper = params.method.trim().toUpperCase();
  const cleanPath = params.pathWithoutQuery.split("?")[0];
  const exactBody = params.rawBody ?? "";
  const timestamp2 = params.timestampOverride ?? Math.floor(Date.now() / 1e3).toString();
  const bodyHash = crypto3.createHash("sha256").update(exactBody, "utf8").digest("hex").toLowerCase();
  const payload = [methodUpper, cleanPath, timestamp2, bodyHash].join("\n");
  const signingKey = crypto3.createHash("sha256").update(params.apiSecret, "utf8").digest("base64");
  const signature = crypto3.createHmac("sha256", signingKey).update(payload, "utf8").digest("hex").toLowerCase();
  const xSignature = `v1=${signature}`;
  const headers = {
    "X-Api-Key": params.apiKey,
    "X-Timestamp": timestamp2,
    "X-Signature": xSignature,
    Accept: "application/json"
  };
  if (params.includeJsonContentType ?? (methodUpper === "POST" || methodUpper === "PUT" || methodUpper === "PATCH")) {
    headers["Content-Type"] = "application/json";
  }
  return {
    headers,
    rawBody: exactBody,
    diagnostics: {
      method: methodUpper,
      signingPath: cleanPath,
      timestamp: timestamp2,
      serverUtcIso: (/* @__PURE__ */ new Date()).toISOString(),
      bodyByteLength: Buffer.byteLength(exactBody, "utf8"),
      bodyHashPrefix: bodyHash.slice(0, 12),
      signingKeyEncoding: "base64(sha256(apiSecret))",
      signingKeyLength: signingKey.length,
      signaturePrefix: `v1=${signature.slice(0, 8)}...`,
      signatureFormatValid: /^v1=[a-f0-9]{64}$/.test(xSignature),
      headerNames: Object.keys(headers)
    }
  };
}
function signMarkupPayRequest(method, pathWithoutQuery, rawBody, apiKey, apiSecret, options) {
  return buildMarkupPaySignedRequest({
    method,
    pathWithoutQuery,
    rawBody,
    apiKey,
    apiSecret,
    includeJsonContentType: options?.includeJsonContentType,
    timestampOverride: options?.timestampOverride
  }).headers;
}
function normalizeGhanaPhone(rawPhone) {
  const digits = rawPhone.replace(/\D/g, "");
  if (digits.startsWith("233") && digits.length >= 12) return digits;
  if (digits.startsWith("0") && digits.length === 10) return `233${digits.slice(1)}`;
  return digits;
}
function sanitizeForLog(raw) {
  return raw.replace(/(pk_live_|pk_test_|sk_live_|sk_test_|whsec_)[A-Za-z0-9_-]+/g, "$1[REDACTED]").slice(0, 600);
}
function isBlockedHostname(hostname) {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0" || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const parts = host.split(".");
  if (parts.length === 4 && parts.every((p) => /^\d+$/.test(p))) {
    const [a, b] = parts.map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}
function buildSafeMarkupPayUrl(baseRaw, pathTemplate, reference) {
  const base = normalizeMarkupPayBaseUrl(baseRaw);
  const parsedBase = new URL(base);
  if (parsedBase.protocol !== "https:" || isBlockedHostname(parsedBase.hostname)) {
    throw new Error("MARKUP_PAY_BASE_URL must be a public HTTPS URL.");
  }
  let cleanPath = pathTemplate.trim().split("?")[0];
  if (!cleanPath.startsWith("/")) cleanPath = `/${cleanPath}`;
  if (reference !== void 0) {
    cleanPath = cleanPath.replace(":reference", encodeURIComponent(reference));
  }
  const finalUrl = new URL(`${base}${cleanPath}`);
  if (finalUrl.protocol !== "https:" || finalUrl.origin !== parsedBase.origin || isBlockedHostname(finalUrl.hostname)) {
    throw new Error("Invalid MarkupPay endpoint path.");
  }
  return { url: finalUrl.toString(), path: finalUrl.pathname };
}
function safeHttpsCheckoutUrl(raw) {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" || isBlockedHostname(parsed.hostname)) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}
function isProviderConfigured(provider) {
  if (provider.code === "MARKUP_PAY") return getMarkupPayConfigStatus().configured;
  if (provider.envKeys.length === 0) return false;
  return provider.envKeys.every((key) => Boolean(process.env[key]?.trim()));
}
async function initializeProviderDeposit(params) {
  const {
    provider,
    reference,
    amountGhs,
    email,
    phone,
    customerName,
    network = "MTN",
    method = "mobilemoney",
    callbackUrl
  } = params;
  const configured = isProviderConfigured(provider);
  if (!configured) {
    if (isProductionRuntime()) {
      throw new PaymentIntegrationInactiveError(
        `${provider.name} is inactive until its live server credentials are configured.`
      );
    }
    return {
      checkoutUrl: null,
      providerReference: `SBX-${provider.code}-${reference.slice(-8)}`,
      status: "PENDING",
      message: `${provider.name} credentials are not yet set in local dev env (${provider.envKeys.join(", ")}). Request logged in local Sandbox Pending state.`
    };
  }
  const isMarkupPayTestKey = provider.code === "MARKUP_PAY" && getMarkupPayConfigStatus().keyType === "TEST";
  if (provider.mode === "SANDBOX" || isMarkupPayTestKey) {
    return {
      checkoutUrl: null,
      providerReference: `SBX-${provider.code}-${reference.slice(-8)}`,
      status: "PENDING",
      message: `Sandbox request created with ${provider.name}. Awaiting verified webhook confirmation before crediting sandbox wallet.`
    };
  }
  if (provider.code === "MARKUP_PAY") {
    const creds = readMarkupPayCredentials();
    const mpConfig = getMarkupPayConfigStatus();
    if (creds.apiKey.startsWith("pk_test_") && creds.baseUrl.includes("api-gateway.markuppay.com")) {
      throw new Error(
        "MarkupPay live API (https://api-gateway.markuppay.com) refuses test keys (pk_test_). Configure a pk_live_ key or keep Markup Pay in SANDBOX mode."
      );
    }
    const { url, path: path3 } = buildSafeMarkupPayUrl(creds.baseUrl, MARKUP_PAY_INIT_PATH);
    if (path3 !== MARKUP_PAY_INIT_PATH) {
      throw new Error(`Unexpected MarkupPay initiation signing path: ${path3}`);
    }
    const normalizedPhone = normalizeGhanaPhone(phone);
    const mappedNetwork = network === "ATL" ? "AIRTELTIGO" : network === "TELECEL" ? "TELECEL" : "MTN";
    const requestBodyObj = {
      amount: Math.round(amountGhs * 100) / 100,
      // main unit (GHS cedis, NOT pesewas)
      currency: "GHS",
      method,
      reference,
      description: `STRIKEBET deposit ${reference}`,
      callbackUrl,
      metadata: {
        reference,
        source: "STRIKEBET"
      }
    };
    if (method === "mobilemoney") {
      requestBodyObj.customerPhone = normalizedPhone;
      requestBodyObj.network = mappedNetwork;
    }
    if (customerName?.trim()) requestBodyObj.customerName = customerName.trim();
    if (email?.trim()) requestBodyObj.customerEmail = email.trim();
    const exactRequestBody = JSON.stringify(requestBodyObj);
    const signed = buildMarkupPaySignedRequest({
      method: "POST",
      pathWithoutQuery: MARKUP_PAY_INIT_PATH,
      rawBody: exactRequestBody,
      apiKey: creds.apiKey,
      apiSecret: creds.apiSecret,
      includeJsonContentType: true
    });
    const res = await fetch(url, {
      method: "POST",
      headers: signed.headers,
      body: signed.rawBody,
      signal: AbortSignal.timeout(15e3)
    });
    const rawText = await res.text();
    let body = {};
    try {
      body = rawText ? JSON.parse(rawText) : {};
    } catch {
      body = {};
    }
    const errObj = body.error && typeof body.error === "object" ? body.error : null;
    const rawErrCode = errObj && typeof errObj.code === "string" && errObj.code || (typeof body.code === "string" ? body.code : null);
    console.info(
      `[MarkupPay] POST ${signed.diagnostics.signingPath} -> HTTP ${res.status} | code=${rawErrCode ?? "NONE"} | keyVar=${creds.apiKeyEnvVar}(type=${mpConfig.keyType},len=${creds.apiKeyLength},sanitized=${creds.apiKeySanitized}) | secretVar=${creds.apiSecretEnvVar}(type=${creds.secretType},len=${creds.apiSecretLength},sanitized=${creds.apiSecretSanitized},mismatch=${mpConfig.keySecretModeMismatch}) | ts=${signed.diagnostics.timestamp} | bodyBytes=${signed.diagnostics.bodyByteLength} | bodyHash=${signed.diagnostics.bodyHashPrefix}... | sig=${signed.diagnostics.signaturePrefix} | headers=${signed.diagnostics.headerNames.join(",")} | body=${sanitizeForLog(rawText)}`
    );
    const msg = typeof body.message === "string" && body.message.trim() || errObj && typeof errObj.message === "string" && errObj.message.trim() || `MarkupPay initialization failed (HTTP ${res.status}).`;
    const errCode = rawErrCode ? ` [${rawErrCode}]` : "";
    if (!res.ok || body.success === false) {
      if (rawErrCode === "INVALID_SIGNATURE") {
        throw new Error(`${msg}${errCode} \u2014 ${buildInvalidSignatureHint(mpConfig)}`);
      }
      throw new Error(`${msg}${errCode}`);
    }
    const checkoutUrl = safeHttpsCheckoutUrl(body.paymentUrl);
    const providerReference = String(body.reference ?? reference).trim();
    const mpStatus = String(body.status ?? "pending").toLowerCase();
    if (mpStatus === "failed") {
      throw new Error(msg || "MarkupPay declined the payment initiation.");
    }
    return {
      checkoutUrl,
      providerReference: providerReference || reference,
      status: checkoutUrl ? "INITIATED" : "PENDING",
      message: checkoutUrl ? "MarkupPay checkout link created. Complete payment; your wallet updates only after verified confirmation." : typeof body.message === "string" && body.message.trim() || "Approve the mobile money prompt on your phone. Your wallet updates only after verified confirmation."
    };
  }
  if (provider.code === "PAYSTACK") {
    const secret = process.env.PAYSTACK_SECRET_KEY.trim();
    const res = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        email,
        amount: Math.round(amountGhs * 100),
        // pesewas
        currency: "GHS",
        reference,
        callback_url: callbackUrl,
        metadata: { phone }
      }),
      signal: AbortSignal.timeout(1e4)
    });
    const body = await res.json();
    if (!res.ok || !body.status || !body.data?.authorization_url) {
      throw new Error(body.message || "Paystack initialization failed");
    }
    return {
      checkoutUrl: body.data.authorization_url,
      providerReference: body.data.reference ?? reference,
      status: "INITIATED",
      message: "Redirecting to Paystack secure checkout. Wallet credits only after webhook verification."
    };
  }
  if (provider.code === "FLUTTERWAVE") {
    const secret = process.env.FLUTTERWAVE_SECRET_KEY.trim();
    const res = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        tx_ref: reference,
        amount: amountGhs,
        currency: "GHS",
        redirect_url: callbackUrl,
        customer: { email, phonenumber: phone },
        payment_options: "mobilemoneyghana,card"
      }),
      signal: AbortSignal.timeout(1e4)
    });
    const body = await res.json();
    if (!res.ok || body.status !== "success" || !body.data?.link) {
      throw new Error(body.message || "Flutterwave initialization failed");
    }
    return {
      checkoutUrl: body.data.link,
      providerReference: reference,
      status: "INITIATED",
      message: "Flutterwave checkout initialized. Balance updates only after verified webhook callback."
    };
  }
  if (provider.code === "KORA") {
    const secret = process.env.KORA_SECRET_KEY.trim();
    const res = await fetch("https://api.korapay.com/merchant/api/v1/charges/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        amount: amountGhs,
        currency: "GHS",
        reference,
        redirect_url: callbackUrl,
        customer: { email }
      }),
      signal: AbortSignal.timeout(1e4)
    });
    const body = await res.json();
    if (!res.ok || !body.status || !body.data?.checkout_url) {
      throw new Error(body.message || "Kora initialization failed");
    }
    return {
      checkoutUrl: body.data.checkout_url,
      providerReference: body.data.reference ?? reference,
      status: "INITIATED",
      message: "Kora checkout initialized. Balance updates only after verified webhook callback."
    };
  }
  return {
    checkoutUrl: null,
    providerReference: `${provider.code}-${reference.slice(-10)}`,
    status: "PENDING",
    message: `${provider.name} live merchant request logged. Awaiting official callback/reconciliation before crediting wallet.`
  };
}
async function verifyProviderDeposit(params) {
  const { provider, reference } = params;
  const configured = isProviderConfigured(provider);
  if (provider.mode === "SANDBOX" || !configured) {
    return {
      verified: false,
      status: "UNCONFIGURED",
      providerReference: null,
      message: configured ? `${provider.name} is currently in SANDBOX mode. Use audited Sandbox Reconciliation in the Admin dashboard to test ledger crediting.` : `${provider.name} live credentials (${provider.envKeys.join(", ")}) are not set in server Secrets. Configure them before running live verification.`
    };
  }
  try {
    if (provider.code === "MARKUP_PAY") {
      const { apiKey, apiSecret, baseUrl } = readMarkupPayCredentials();
      const { url, path: path3 } = buildSafeMarkupPayUrl(
        baseUrl,
        MARKUP_PAY_STATUS_PATH_TEMPLATE,
        reference
      );
      const signedHeaders = signMarkupPayRequest("GET", path3, "", apiKey, apiSecret);
      const res = await fetch(url, {
        method: "GET",
        headers: signedHeaders,
        signal: AbortSignal.timeout(12e3)
      });
      const rawText = await res.text();
      let body = {};
      try {
        body = rawText ? JSON.parse(rawText) : {};
      } catch {
        body = {};
      }
      console.info(
        `[MarkupPay] GET ${path3} -> HTTP ${res.status} | body=${sanitizeForLog(rawText)}`
      );
      if (!res.ok || body.success === false) {
        const errObj = body.error && typeof body.error === "object" ? body.error : null;
        return {
          verified: false,
          status: "PENDING",
          providerReference: null,
          message: typeof body.message === "string" && body.message.trim() || errObj && typeof errObj.message === "string" && errObj.message.trim() || `MarkupPay status check returned HTTP ${res.status}.`
        };
      }
      const rawStatus = String(body.status ?? "").trim().toLowerCase();
      const parsedAmount = Number(body.amount);
      const amountGhs = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : void 0;
      const providerRef = String(body.reference ?? reference).trim();
      if (rawStatus === "successful" || rawStatus === "completed") {
        return {
          verified: true,
          status: "VERIFIED",
          providerReference: providerRef || reference,
          amountGhs,
          message: "Payment verified directly with MarkupPay API v1."
        };
      }
      if (rawStatus === "failed" || rawStatus === "cancelled") {
        return {
          verified: false,
          status: "FAILED",
          providerReference: providerRef || reference,
          message: `MarkupPay reports transaction status: ${rawStatus}.`
        };
      }
      return {
        verified: false,
        status: "PENDING",
        providerReference: providerRef || reference,
        message: `MarkupPay status is currently ${rawStatus || "pending"}.`
      };
    }
    if (provider.code === "PAYSTACK") {
      const secret = process.env.PAYSTACK_SECRET_KEY.trim();
      const res = await fetch(
        `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(1e4)
        }
      );
      const body = await res.json();
      if (!res.ok || !body.status) {
        return {
          verified: false,
          status: "FAILED",
          providerReference: null,
          message: body.message || "Paystack verification returned an error."
        };
      }
      if (body.data?.status === "success") {
        return {
          verified: true,
          status: "VERIFIED",
          providerReference: body.data.reference ?? reference,
          amountGhs: typeof body.data.amount === "number" ? body.data.amount / 100 : void 0,
          message: "Payment verified directly with Paystack API."
        };
      }
      if (body.data?.status === "failed" || body.data?.status === "abandoned") {
        return {
          verified: false,
          status: "FAILED",
          providerReference: body.data.reference ?? reference,
          message: `Paystack reports transaction status: ${body.data.status}.`
        };
      }
      return {
        verified: false,
        status: "PENDING",
        providerReference: body.data?.reference ?? reference,
        message: `Paystack status is currently ${body.data?.status ?? "pending"}.`
      };
    }
    if (provider.code === "FLUTTERWAVE") {
      const secret = process.env.FLUTTERWAVE_SECRET_KEY.trim();
      const res = await fetch(
        `https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(1e4)
        }
      );
      const body = await res.json();
      if (!res.ok || body.status !== "success") {
        return {
          verified: false,
          status: "PENDING",
          providerReference: null,
          message: body.message || "Flutterwave verification pending."
        };
      }
      if (body.data?.status === "successful") {
        return {
          verified: true,
          status: "VERIFIED",
          providerReference: String(body.data.id ?? reference),
          amountGhs: typeof body.data.amount === "number" ? body.data.amount : void 0,
          message: "Payment verified directly with Flutterwave API."
        };
      }
      return {
        verified: false,
        status: body.data?.status === "failed" ? "FAILED" : "PENDING",
        providerReference: body.data?.id ? String(body.data.id) : null,
        message: `Flutterwave status: ${body.data?.status ?? "pending"}.`
      };
    }
    if (provider.code === "KORA") {
      const secret = process.env.KORA_SECRET_KEY.trim();
      const res = await fetch(
        `https://api.korapay.com/merchant/api/v1/charges/${encodeURIComponent(reference)}`,
        {
          headers: { Authorization: `Bearer ${secret}` },
          signal: AbortSignal.timeout(1e4)
        }
      );
      const body = await res.json();
      if (!res.ok || !body.status) {
        return {
          verified: false,
          status: "PENDING",
          providerReference: null,
          message: body.message || "Kora verification pending."
        };
      }
      if (body.data?.status === "success") {
        return {
          verified: true,
          status: "VERIFIED",
          providerReference: body.data.reference ?? reference,
          amountGhs: typeof body.data.amount === "number" ? body.data.amount : void 0,
          message: "Payment verified directly with Kora API."
        };
      }
      return {
        verified: false,
        status: body.data?.status === "failed" ? "FAILED" : "PENDING",
        providerReference: body.data?.reference ?? null,
        message: `Kora status: ${body.data?.status ?? "pending"}.`
      };
    }
    return {
      verified: false,
      status: "PENDING",
      providerReference: null,
      message: `${provider.name} confirms transactions via signed webhook callback. Awaiting provider webhook.`
    };
  } catch (err) {
    console.error(`Provider verification error (${provider.code}):`, err);
    return {
      verified: false,
      status: "PENDING",
      providerReference: null,
      message: `Unable to reach ${provider.name} verification endpoint. Please retry shortly.`
    };
  }
}
function safeEqualHex(expected, actual) {
  try {
    const a = Buffer.from(expected.toLowerCase(), "utf8");
    const b = Buffer.from(actual.toLowerCase(), "utf8");
    if (a.length !== b.length) return false;
    return crypto3.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
function verifyWebhookSignature(providerCode, rawBody, headers) {
  const getHeader = (name) => {
    const val = headers[name.toLowerCase()];
    return Array.isArray(val) ? val[0] ?? "" : val ?? "";
  };
  if (providerCode === "PAYSTACK") {
    const secret2 = process.env.PAYSTACK_SECRET_KEY?.trim();
    const signature2 = getHeader("x-paystack-signature");
    if (!secret2 || !signature2) return false;
    const expected2 = crypto3.createHmac("sha512", secret2).update(rawBody).digest("hex");
    return safeEqualHex(expected2, signature2);
  }
  if (providerCode === "FLUTTERWAVE") {
    const secretHash = process.env.FLUTTERWAVE_SECRET_HASH?.trim();
    const signature2 = getHeader("verif-hash");
    if (!secretHash || !signature2) return false;
    return safeEqualHex(secretHash, signature2);
  }
  if (providerCode === "KORA") {
    const secret2 = process.env.KORA_SECRET_KEY?.trim();
    const signature2 = getHeader("x-korapay-signature");
    if (!secret2 || !signature2) return false;
    const expected2 = crypto3.createHmac("sha256", secret2).update(rawBody).digest("hex");
    return safeEqualHex(expected2, signature2);
  }
  if (providerCode === "MARKUP_PAY") {
    const signingSecret = (process.env.MARKUP_PAY_WEBHOOK_SECRET || process.env.MARKUPPAY_WEBHOOK_SECRET || "").trim();
    const timestamp2 = getHeader("x-markuppay-timestamp").trim();
    const rawSig = getHeader("x-markuppay-signature").trim();
    const signature2 = rawSig.replace(/^(v1=|sha256=)/i, "").trim();
    if (!signingSecret || !timestamp2 || !signature2) return false;
    const tsNum = Number(timestamp2);
    if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1e3 - tsNum) >= 300) {
      return false;
    }
    const expected2 = crypto3.createHmac("sha256", signingSecret).update(`${timestamp2}.${rawBody}`).digest("hex");
    return safeEqualHex(expected2, signature2);
  }
  const genericSecretMap = {
    HUBTEL: process.env.HUBTEL_CLIENT_SECRET?.trim(),
    EXPRESSPAY: process.env.EXPRESSPAY_API_KEY?.trim(),
    PAYSWITCH: process.env.PAYSWITCH_API_KEY?.trim(),
    BLUEPAY: process.env.BLUEPAY_SECRET_KEY?.trim(),
    MTN_MOMO: process.env.MTN_MOMO_API_KEY?.trim(),
    TELECEL_CASH: process.env.TELECEL_CASH_API_KEY?.trim(),
    AIRTELTIGO_MONEY: process.env.AIRTELTIGO_API_KEY?.trim()
  };
  const secret = genericSecretMap[providerCode];
  const signature = getHeader("x-webhook-signature") || getHeader("x-signature");
  if (!secret || !signature) return false;
  const expected = crypto3.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqualHex(expected, signature);
}

// server/store.ts
import fs from "fs";
import path from "path";

// server/seed.ts
function isoFromNow(offsetMinutes) {
  return new Date(Date.now() + offsetMinutes * 6e4).toISOString();
}
var SEED_LEAGUES = [
  {
    id: "gpl",
    provider: "CATALOG",
    name: "Ghana Premier League",
    country: "Ghana",
    category: "FOOTBALL",
    badgeCode: "GPL",
    accentColor: "#DC2626",
    priority: 1
  },
  {
    id: "epl",
    provider: "CATALOG",
    name: "Premier League",
    country: "England",
    category: "FOOTBALL",
    badgeCode: "EPL",
    accentColor: "#B91C1C",
    priority: 2
  },
  {
    id: "ucl",
    provider: "CATALOG",
    name: "UEFA Champions League",
    country: "Europe",
    category: "FOOTBALL",
    badgeCode: "UCL",
    accentColor: "#991B1B",
    priority: 3
  },
  {
    id: "laliga",
    provider: "CATALOG",
    name: "La Liga",
    country: "Spain",
    category: "FOOTBALL",
    badgeCode: "LAL",
    accentColor: "#EF4444",
    priority: 4
  },
  {
    id: "seriea",
    provider: "CATALOG",
    name: "Serie A",
    country: "Italy",
    category: "FOOTBALL",
    badgeCode: "SER",
    accentColor: "#DC2626",
    priority: 5
  },
  {
    id: "bundesliga",
    provider: "CATALOG",
    name: "Bundesliga",
    country: "Germany",
    category: "FOOTBALL",
    badgeCode: "BUN",
    accentColor: "#E11D48",
    priority: 6
  },
  {
    id: "vfl",
    provider: "CATALOG",
    name: "Virtual Football League",
    country: "Virtual",
    category: "VIRTUAL",
    badgeCode: "VFL",
    accentColor: "#DC2626",
    priority: 20
  },
  {
    id: "efootball",
    provider: "CATALOG",
    name: "STRIKE E-Football Pro",
    country: "E-Games",
    category: "EGAMES",
    badgeCode: "EFB",
    accentColor: "#F43F5E",
    priority: 30
  }
];
var SEED_TEAMS = [
  // Ghana Premier League
  { id: "kotoko", provider: "CATALOG", name: "Asante Kotoko", shortName: "KOT", country: "Ghana", primaryColor: "#DC2626", secondaryColor: "#111114", rating: 1585, avgGoalsScored: 1.65, avgGoalsConceded: 0.92, recentForm: "WWDWW" },
  { id: "hearts", provider: "CATALOG", name: "Hearts of Oak", shortName: "HEA", country: "Ghana", primaryColor: "#F59E0B", secondaryColor: "#1E3A8A", rating: 1550, avgGoalsScored: 1.48, avgGoalsConceded: 1.05, recentForm: "WDWLW" },
  { id: "medeama", provider: "CATALOG", name: "Medeama SC", shortName: "MED", country: "Ghana", primaryColor: "#EAB308", secondaryColor: "#7C3AED", rating: 1545, avgGoalsScored: 1.42, avgGoalsConceded: 0.98, recentForm: "WWLDW" },
  { id: "samartex", provider: "CATALOG", name: "FC Samartex", shortName: "SAM", country: "Ghana", primaryColor: "#16A34A", secondaryColor: "#FFFFFF", rating: 1558, avgGoalsScored: 1.52, avgGoalsConceded: 0.88, recentForm: "WWDWL" },
  { id: "aduana", provider: "CATALOG", name: "Aduana Stars", shortName: "ADU", country: "Ghana", primaryColor: "#15803D", secondaryColor: "#FACC15", rating: 1528, avgGoalsScored: 1.38, avgGoalsConceded: 1.08, recentForm: "LWDWW" },
  { id: "nations", provider: "CATALOG", name: "Nations FC", shortName: "NAT", country: "Ghana", primaryColor: "#0284C7", secondaryColor: "#0F172A", rating: 1532, avgGoalsScored: 1.41, avgGoalsConceded: 1.02, recentForm: "WDWDD" },
  // Premier League
  { id: "arsenal", provider: "CATALOG", name: "Arsenal", shortName: "ARS", country: "England", primaryColor: "#DC2626", secondaryColor: "#FFFFFF", rating: 1935, avgGoalsScored: 2.18, avgGoalsConceded: 0.82, recentForm: "WWWDW" },
  { id: "mancity", provider: "CATALOG", name: "Manchester City", shortName: "MCI", country: "England", primaryColor: "#38BDF8", secondaryColor: "#1E293B", rating: 1955, avgGoalsScored: 2.34, avgGoalsConceded: 0.94, recentForm: "WWDWW" },
  { id: "liverpool", provider: "CATALOG", name: "Liverpool", shortName: "LIV", country: "England", primaryColor: "#B91C1C", secondaryColor: "#FFFFFF", rating: 1940, avgGoalsScored: 2.26, avgGoalsConceded: 0.89, recentForm: "WWWWL" },
  { id: "chelsea", provider: "CATALOG", name: "Chelsea", shortName: "CHE", country: "England", primaryColor: "#1D4ED8", secondaryColor: "#FFFFFF", rating: 1845, avgGoalsScored: 1.88, avgGoalsConceded: 1.12, recentForm: "WDLWW" },
  { id: "manutd", provider: "CATALOG", name: "Manchester United", shortName: "MUN", country: "England", primaryColor: "#DC2626", secondaryColor: "#111114", rating: 1795, avgGoalsScored: 1.56, avgGoalsConceded: 1.24, recentForm: "LDWDW" },
  { id: "tottenham", provider: "CATALOG", name: "Tottenham Hotspur", shortName: "TOT", country: "England", primaryColor: "#F8FAFC", secondaryColor: "#0F172A", rating: 1815, avgGoalsScored: 1.92, avgGoalsConceded: 1.31, recentForm: "WLWDL" },
  // La Liga
  { id: "realmadrid", provider: "CATALOG", name: "Real Madrid", shortName: "RMA", country: "Spain", primaryColor: "#FFFFFF", secondaryColor: "#EAB308", rating: 1968, avgGoalsScored: 2.31, avgGoalsConceded: 0.84, recentForm: "WWWWW" },
  { id: "barcelona", provider: "CATALOG", name: "FC Barcelona", shortName: "BAR", country: "Spain", primaryColor: "#1E3A8A", secondaryColor: "#DC2626", rating: 1948, avgGoalsScored: 2.42, avgGoalsConceded: 0.96, recentForm: "WDWWW" },
  { id: "atletico", provider: "CATALOG", name: "Atletico Madrid", shortName: "ATM", country: "Spain", primaryColor: "#DC2626", secondaryColor: "#FFFFFF", rating: 1875, avgGoalsScored: 1.78, avgGoalsConceded: 0.79, recentForm: "WWDWL" },
  { id: "sevilla", provider: "CATALOG", name: "Sevilla FC", shortName: "SEV", country: "Spain", primaryColor: "#F8FAFC", secondaryColor: "#DC2626", rating: 1720, avgGoalsScored: 1.34, avgGoalsConceded: 1.26, recentForm: "DLWDL" },
  // Serie A & Bundesliga & UCL
  { id: "inter", provider: "CATALOG", name: "Inter Milan", shortName: "INT", country: "Italy", primaryColor: "#1D4ED8", secondaryColor: "#09090B", rating: 1922, avgGoalsScored: 2.12, avgGoalsConceded: 0.78, recentForm: "WWWDW" },
  { id: "acmilan", provider: "CATALOG", name: "AC Milan", shortName: "ACM", country: "Italy", primaryColor: "#DC2626", secondaryColor: "#09090B", rating: 1848, avgGoalsScored: 1.79, avgGoalsConceded: 1.09, recentForm: "WDWLW" },
  { id: "bayern", provider: "CATALOG", name: "Bayern Munich", shortName: "BAY", country: "Germany", primaryColor: "#DC2626", secondaryColor: "#FFFFFF", rating: 1950, avgGoalsScored: 2.54, avgGoalsConceded: 0.98, recentForm: "WWWDW" },
  { id: "dortmund", provider: "CATALOG", name: "Borussia Dortmund", shortName: "BVB", country: "Germany", primaryColor: "#FACC15", secondaryColor: "#09090B", rating: 1862, avgGoalsScored: 2.02, avgGoalsConceded: 1.18, recentForm: "WLWWW" },
  { id: "psg", provider: "CATALOG", name: "Paris Saint-Germain", shortName: "PSG", country: "France", primaryColor: "#1E3A8A", secondaryColor: "#DC2626", rating: 1915, avgGoalsScored: 2.28, avgGoalsConceded: 0.92, recentForm: "WWLDW" },
  { id: "juventus", provider: "CATALOG", name: "Juventus", shortName: "JUV", country: "Italy", primaryColor: "#F8FAFC", secondaryColor: "#09090B", rating: 1858, avgGoalsScored: 1.62, avgGoalsConceded: 0.76, recentForm: "DWDDW" },
  // Virtual Football
  { id: "v_accra", provider: "CATALOG", name: "Accra Red V", shortName: "ARV", country: "Virtual", primaryColor: "#DC2626", secondaryColor: "#09090B", rating: 1620, avgGoalsScored: 1.72, avgGoalsConceded: 1.08, recentForm: "WWLWD" },
  { id: "v_kumasi", provider: "CATALOG", name: "Kumasi Blaze V", shortName: "KBV", country: "Virtual", primaryColor: "#B91C1C", secondaryColor: "#FACC15", rating: 1605, avgGoalsScored: 1.68, avgGoalsConceded: 1.14, recentForm: "WDWWL" },
  { id: "v_london", provider: "CATALOG", name: "London North V", shortName: "LNV", country: "Virtual", primaryColor: "#EF4444", secondaryColor: "#FFFFFF", rating: 1640, avgGoalsScored: 1.84, avgGoalsConceded: 1.02, recentForm: "WWDWW" },
  { id: "v_madrid", provider: "CATALOG", name: "Madrid Royals V", shortName: "MRV", country: "Virtual", primaryColor: "#F8FAFC", secondaryColor: "#1E293B", rating: 1655, avgGoalsScored: 1.91, avgGoalsConceded: 0.99, recentForm: "WWWDW" },
  // E-Games
  { id: "e_kofi", provider: "CATALOG", name: "Kofi_GH (Arsenal)", shortName: "KOF", country: "E-Games", primaryColor: "#DC2626", secondaryColor: "#18181B", rating: 1710, avgGoalsScored: 2.38, avgGoalsConceded: 1.48, recentForm: "WWWLW" },
  { id: "e_kwame", provider: "CATALOG", name: "KwamePro (Man City)", shortName: "KWM", country: "E-Games", primaryColor: "#0EA5E9", secondaryColor: "#18181B", rating: 1725, avgGoalsScored: 2.45, avgGoalsConceded: 1.52, recentForm: "WWWWL" },
  { id: "e_ama", provider: "CATALOG", name: "AmaStrike (Barcelona)", shortName: "AMA", country: "E-Games", primaryColor: "#E11D48", secondaryColor: "#1E3A8A", rating: 1690, avgGoalsScored: 2.29, avgGoalsConceded: 1.59, recentForm: "WDLWW" },
  { id: "e_yaw", provider: "CATALOG", name: "YawBlitz (Real Madrid)", shortName: "YAW", country: "E-Games", primaryColor: "#F8FAFC", secondaryColor: "#DC2626", rating: 1705, avgGoalsScored: 2.34, avgGoalsConceded: 1.45, recentForm: "LWWWW" }
];
var SEED_STANDINGS = [
  { leagueId: "gpl", position: 1, teamId: "kotoko", played: 18, won: 11, drawn: 4, lost: 3, gf: 28, ga: 14, points: 37 },
  { leagueId: "gpl", position: 2, teamId: "samartex", played: 18, won: 10, drawn: 5, lost: 3, gf: 25, ga: 13, points: 35 },
  { leagueId: "gpl", position: 3, teamId: "hearts", played: 18, won: 9, drawn: 5, lost: 4, gf: 24, ga: 16, points: 32 },
  { leagueId: "gpl", position: 4, teamId: "medeama", played: 18, won: 9, drawn: 4, lost: 5, gf: 23, ga: 15, points: 31 },
  { leagueId: "gpl", position: 5, teamId: "nations", played: 18, won: 8, drawn: 6, lost: 4, gf: 21, ga: 15, points: 30 },
  { leagueId: "gpl", position: 6, teamId: "aduana", played: 18, won: 8, drawn: 4, lost: 6, gf: 20, ga: 18, points: 28 },
  { leagueId: "epl", position: 1, teamId: "liverpool", played: 19, won: 14, drawn: 4, lost: 1, gf: 42, ga: 16, points: 46 },
  { leagueId: "epl", position: 2, teamId: "arsenal", played: 19, won: 12, drawn: 5, lost: 2, gf: 39, ga: 15, points: 41 },
  { leagueId: "epl", position: 3, teamId: "mancity", played: 19, won: 12, drawn: 4, lost: 3, gf: 41, ga: 19, points: 40 },
  { leagueId: "epl", position: 4, teamId: "chelsea", played: 19, won: 10, drawn: 5, lost: 4, gf: 36, ga: 21, points: 35 },
  { leagueId: "epl", position: 5, teamId: "tottenham", played: 19, won: 9, drawn: 3, lost: 7, gf: 37, ga: 26, points: 30 },
  { leagueId: "epl", position: 6, teamId: "manutd", played: 19, won: 8, drawn: 5, lost: 6, gf: 27, ga: 23, points: 29 }
];
var SEED_MARKETS = [
  { key: "1X2", label: "1X2 (Full Time)", enabled: true, marginPercent: 5.5, minOdds: 1.05, maxOdds: 50 },
  { key: "DOUBLE_CHANCE", label: "Double Chance", enabled: true, marginPercent: 6, minOdds: 1.03, maxOdds: 25 },
  { key: "OU_0_5", label: "Over / Under 0.5", enabled: true, marginPercent: 5.8, minOdds: 1.02, maxOdds: 30 },
  { key: "OU_1_5", label: "Over / Under 1.5", enabled: true, marginPercent: 5.8, minOdds: 1.04, maxOdds: 25 },
  { key: "OU_2_5", label: "Over / Under 2.5", enabled: true, marginPercent: 5.8, minOdds: 1.08, maxOdds: 25 },
  { key: "BTTS", label: "Both Teams to Score", enabled: true, marginPercent: 6.2, minOdds: 1.15, maxOdds: 20 },
  { key: "FIRST_HALF_OU_1_5", label: "First Half Over / Under 1.5", enabled: true, marginPercent: 6.8, minOdds: 1.12, maxOdds: 20 },
  { key: "ASIAN_HANDICAP", label: "Asian Handicap", enabled: true, marginPercent: 5.2, minOdds: 1.1, maxOdds: 25 },
  { key: "CORRECT_SCORE", label: "Correct Score", enabled: true, marginPercent: 9.5, minOdds: 3.5, maxOdds: 150 }
];
function createSeedFixtures() {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  return [
    // Live Football
    {
      id: "fix-gpl-1",
      provider: "CATALOG",
      leagueId: "gpl",
      homeTeamId: "kotoko",
      awayTeamId: "hearts",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(-62),
      status: "LIVE",
      minute: 62,
      homeScore: 1,
      awayScore: 1,
      popular: true,
      h2hHomeEdge: 0.14,
      venue: "Baba Yara Sports Stadium, Kumasi",
      events: [
        { minute: 24, team: "HOME", type: "GOAL", label: "Goal \xB7 Asante Kotoko" },
        { minute: 41, team: "AWAY", type: "YELLOW", label: "Yellow Card \xB7 Hearts" },
        { minute: 53, team: "AWAY", type: "GOAL", label: "Goal \xB7 Hearts of Oak" }
      ],
      externalBookmakerOdds: {
        home: 2.18,
        draw: 2.95,
        away: 3.65,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    {
      id: "fix-epl-1",
      provider: "CATALOG",
      leagueId: "epl",
      homeTeamId: "arsenal",
      awayTeamId: "mancity",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(-38),
      status: "LIVE",
      minute: 38,
      homeScore: 2,
      awayScore: 1,
      popular: true,
      h2hHomeEdge: 0.06,
      venue: "Emirates Stadium, London",
      events: [
        { minute: 11, team: "HOME", type: "GOAL", label: "Goal \xB7 Arsenal" },
        { minute: 22, team: "AWAY", type: "GOAL", label: "Goal \xB7 Man City" },
        { minute: 34, team: "HOME", type: "GOAL", label: "Goal \xB7 Arsenal" }
      ],
      externalBookmakerOdds: {
        home: 1.84,
        draw: 3.85,
        away: 4.15,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    {
      id: "fix-ucl-1",
      provider: "CATALOG",
      leagueId: "ucl",
      homeTeamId: "realmadrid",
      awayTeamId: "bayern",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(-71),
      status: "LIVE",
      minute: 71,
      homeScore: 1,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: 0.12,
      venue: "Santiago Bernabeu, Madrid",
      events: [
        { minute: 58, team: "HOME", type: "GOAL", label: "Goal \xB7 Real Madrid" },
        { minute: 66, team: "AWAY", type: "YELLOW", label: "Yellow Card \xB7 Bayern" }
      ],
      externalBookmakerOdds: {
        home: 1.52,
        draw: 4.2,
        away: 6.4,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    // Today's Upcoming Matches
    {
      id: "fix-gpl-2",
      provider: "CATALOG",
      leagueId: "gpl",
      homeTeamId: "medeama",
      awayTeamId: "samartex",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(95),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: 0.05,
      venue: "TNA Stadium, Tarkwa",
      events: [],
      externalBookmakerOdds: {
        home: 2.38,
        draw: 3.1,
        away: 2.95,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    {
      id: "fix-epl-2",
      provider: "CATALOG",
      leagueId: "epl",
      homeTeamId: "liverpool",
      awayTeamId: "chelsea",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(140),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: 0.15,
      venue: "Anfield, Liverpool",
      events: [],
      externalBookmakerOdds: {
        home: 1.66,
        draw: 4.1,
        away: 4.8,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    {
      id: "fix-lal-1",
      provider: "CATALOG",
      leagueId: "laliga",
      homeTeamId: "barcelona",
      awayTeamId: "atletico",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(210),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: 0.11,
      venue: "Estadi Olimpic, Barcelona",
      events: [],
      externalBookmakerOdds: {
        home: 1.78,
        draw: 3.7,
        away: 4.35,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    {
      id: "fix-ser-1",
      provider: "CATALOG",
      leagueId: "seriea",
      homeTeamId: "inter",
      awayTeamId: "acmilan",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(300),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: 0.18,
      venue: "San Siro, Milan",
      events: [],
      externalBookmakerOdds: {
        home: 1.85,
        draw: 3.6,
        away: 4.2,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    // Tomorrow's Matches
    {
      id: "fix-gpl-3",
      provider: "CATALOG",
      leagueId: "gpl",
      homeTeamId: "nations",
      awayTeamId: "aduana",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(60 * 24 + 120),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: false,
      h2hHomeEdge: 0.04,
      venue: "Dr. Kwame Kyei Sports Complex",
      events: [],
      updatedAt: now
    },
    {
      id: "fix-epl-3",
      provider: "CATALOG",
      leagueId: "epl",
      homeTeamId: "manutd",
      awayTeamId: "tottenham",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(60 * 25 + 60),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: 0.02,
      venue: "Old Trafford, Manchester",
      events: [],
      externalBookmakerOdds: {
        home: 2.35,
        draw: 3.55,
        away: 2.88,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    {
      id: "fix-bun-1",
      provider: "CATALOG",
      leagueId: "bundesliga",
      homeTeamId: "bayern",
      awayTeamId: "dortmund",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(60 * 27 + 90),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: 0.2,
      venue: "Allianz Arena, Munich",
      events: [],
      externalBookmakerOdds: {
        home: 1.56,
        draw: 4.5,
        away: 5.1,
        providerName: "External Feed Benchmark",
        capturedAt: now
      },
      updatedAt: now
    },
    {
      id: "fix-ucl-2",
      provider: "CATALOG",
      leagueId: "ucl",
      homeTeamId: "psg",
      awayTeamId: "juventus",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(60 * 28 + 180),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: false,
      h2hHomeEdge: 0.1,
      venue: "Parc des Princes, Paris",
      events: [],
      updatedAt: now
    },
    {
      id: "fix-lal-2",
      provider: "CATALOG",
      leagueId: "laliga",
      homeTeamId: "sevilla",
      awayTeamId: "realmadrid",
      category: "FOOTBALL",
      kickoffAt: isoFromNow(60 * 48 + 120),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: false,
      h2hHomeEdge: -0.22,
      venue: "Ramon Sanchez-Pizjuan",
      events: [],
      updatedAt: now
    },
    // Virtual Football
    {
      id: "fix-vfl-1",
      provider: "CATALOG",
      leagueId: "vfl",
      homeTeamId: "v_accra",
      awayTeamId: "v_kumasi",
      category: "VIRTUAL",
      kickoffAt: isoFromNow(4),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: 0.06,
      venue: "Virtual Pitch 01",
      events: [],
      updatedAt: now
    },
    {
      id: "fix-vfl-2",
      provider: "CATALOG",
      leagueId: "vfl",
      homeTeamId: "v_london",
      awayTeamId: "v_madrid",
      category: "VIRTUAL",
      kickoffAt: isoFromNow(9),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: false,
      h2hHomeEdge: -0.04,
      venue: "Virtual Pitch 02",
      events: [],
      updatedAt: now
    },
    // E-Games
    {
      id: "fix-ef-1",
      provider: "CATALOG",
      leagueId: "efootball",
      homeTeamId: "e_kofi",
      awayTeamId: "e_kwame",
      category: "EGAMES",
      kickoffAt: isoFromNow(-8),
      status: "LIVE",
      minute: 8,
      homeScore: 2,
      awayScore: 2,
      popular: true,
      h2hHomeEdge: 0,
      venue: "Accra Digital Arena",
      events: [],
      updatedAt: now
    },
    {
      id: "fix-ef-2",
      provider: "CATALOG",
      leagueId: "efootball",
      homeTeamId: "e_ama",
      awayTeamId: "e_yaw",
      category: "EGAMES",
      kickoffAt: isoFromNow(25),
      status: "UPCOMING",
      minute: 0,
      homeScore: 0,
      awayScore: 0,
      popular: true,
      h2hHomeEdge: -0.05,
      venue: "Accra Digital Arena",
      events: [],
      updatedAt: now
    }
  ];
}
var SEED_PROMOTIONS = [
  {
    id: "promo-welcome",
    title: "Welcome Sandbox Bonus",
    subtitle: "Test STRIKEBET safely in GHS sandbox mode",
    description: "Explore pre-match and live markets using verified sandbox credits while live Ghanaian Gaming Commission approvals and merchant keys are finalized.",
    code: "STRIKE100",
    category: "WELCOME",
    minStakeGhs: 5,
    active: true,
    endsAt: isoFromNow(60 * 24 * 30)
  },
  {
    id: "promo-acca",
    title: "Acca Boost up to 150%",
    subtitle: "Multi-bet bonus on 5+ eligible selections",
    description: "Combine 5 or more football selections at minimum odds of 1.25 per leg to qualify for tiered accumulator payout boosts upon settlement.",
    code: "ACCA150",
    category: "ACCA",
    minStakeGhs: 10,
    active: true,
    endsAt: isoFromNow(60 * 24 * 45)
  },
  {
    id: "promo-gpl",
    title: "Ghana Derby Cashback",
    subtitle: "10% stake protection on Hearts vs Kotoko",
    description: "Place a single pre-match 1X2 selection on Ghana Premier League marquee fixtures and receive cashback protection if a stoppage-time equalizer settles your slip.",
    code: "GHANADERBY",
    category: "CASHBACK",
    minStakeGhs: 20,
    active: true,
    endsAt: isoFromNow(60 * 24 * 14)
  }
];
function createInitialStore() {
  const realMoneyEnv = process.env.REAL_MONEY_BETTING_ENABLED?.toLowerCase() === "true";
  return {
    users: [],
    wallets: [],
    transactions: [],
    leagues: SEED_LEAGUES,
    teams: SEED_TEAMS,
    standings: SEED_STANDINGS,
    fixtures: createSeedFixtures(),
    markets: SEED_MARKETS,
    bets: [],
    betSlips: [],
    bookingCodes: [],
    betHistory: [],
    cashoutRequests: [],
    paymentProviders: DEFAULT_GHANA_PAYMENT_PROVIDERS.map((p) => ({ ...p })),
    deposits: [],
    withdrawals: [],
    webhookEvents: [],
    subAdmins: [],
    commissions: [],
    notifications: [
      {
        id: "notif-welcome-sys",
        userId: null,
        category: "ADMIN",
        title: "STRIKEBET Compliance Mode Active",
        message: "Real-money betting remains disabled by default until Ghanaian Gaming Commission licensing and live payment provider credentials are verified.",
        readBy: [],
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    ],
    promotions: SEED_PROMOTIONS,
    supportTickets: [],
    loginHistory: [],
    auditLogs: [],
    settings: {
      siteName: "STRIKEBET",
      ownerEmail: "nextwinservice@gmail.com",
      platformSharePercent: 30,
      agentSharePercent: 70,
      activeFootballProvider: process.env.ACTIVE_FOOTBALL_PROVIDER === "HIGHLIGHTLY" ? "HIGHLIGHTLY" : "API_FOOTBALL",
      useIndependentOdds: true,
      realMoneyBettingEnabled: realMoneyEnv,
      sandboxTestingDisabled: false,
      ghanaLicenseVerified: false,
      markupPayApproved: false,
      mtnMomoApproved: false,
      ghanaLicenseNumber: "",
      paymentApprovalNote: "",
      paymentApprovalUpdatedAt: null,
      requireKycForWithdrawals: true,
      minStakeGhs: 2,
      maxStakeGhs: 25e3,
      maxSelectionsPerSlip: 20,
      maxPotentialWinGhs: 25e4,
      globalMarginPercent: 5.8,
      complianceNotice: "18+ Only. Live MTN Mobile Money deposits and real-money betting remain disabled until Ghana Gaming Commission licensing and Markup Pay / MTN Mobile Money approvals are verified.",
      depositsLocked: false,
      withdrawalsLocked: false,
      depositsMaintenanceMessage: "",
      withdrawalsMaintenanceMessage: "",
      maintenanceUpdatedAt: null,
      maintenanceUpdatedBy: null,
      casinoCategories: DEFAULT_CASINO_CATEGORIES.map((c) => ({ ...c }))
    }
  };
}

// src/db/index.ts
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// src/db/schema.ts
var schema_exports = {};
__export(schema_exports, {
  acceptedBets: () => acceptedBets,
  auditLogs: () => auditLogs,
  betHistory: () => betHistory,
  betSelections: () => betSelections,
  betSlips: () => betSlips,
  bets: () => bets,
  bookingCodes: () => bookingCodes,
  cashoutRequests: () => cashoutRequests,
  commissions: () => commissions,
  deposits: () => deposits,
  fixtures: () => fixtures,
  leagues: () => leagues,
  loginHistory: () => loginHistory,
  markets: () => markets,
  notifications: () => notifications,
  paymentProviders: () => paymentProviders,
  platformState: () => platformState,
  promotions: () => promotions,
  standings: () => standings,
  subAdmins: () => subAdmins,
  supportTickets: () => supportTickets,
  teams: () => teams,
  transactions: () => transactions,
  users: () => users,
  wallets: () => wallets,
  webhookEvents: () => webhookEvents,
  withdrawals: () => withdrawals
});
import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp
} from "drizzle-orm/pg-core";
var users = pgTable("users", {
  id: text("id").primaryKey(),
  uid: text("uid").unique(),
  accountId: text("account_id").notNull().unique(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("USER"),
  status: text("status").notNull().default("ACTIVE"),
  fullName: text("full_name").notNull(),
  phone: text("phone").notNull().default(""),
  dateOfBirth: text("date_of_birth"),
  ageVerified: boolean("age_verified").notNull().default(false),
  emailVerified: boolean("email_verified").notNull().default(false),
  phoneVerified: boolean("phone_verified").notNull().default(false),
  verificationCode: text("verification_code"),
  phoneVerificationCode: text("phone_verification_code"),
  resetTokenHash: text("reset_token_hash"),
  resetTokenExpiresAt: text("reset_token_expires_at"),
  kycStatus: text("kyc_status").notNull().default("UNVERIFIED"),
  kycIdType: text("kyc_id_type"),
  kycIdNumberMasked: text("kyc_id_number_masked"),
  dailyDepositLimitGhs: numeric("daily_deposit_limit_ghs", { precision: 14, scale: 2 }).notNull().default("5000.00"),
  dailyLossLimitGhs: numeric("daily_loss_limit_ghs", { precision: 14, scale: 2 }).notNull().default("2000.00"),
  selfExcludedUntil: text("self_excluded_until"),
  referredBySubAdminId: text("referred_by_sub_admin_id"),
  referralCodeUsed: text("referral_code_used"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});
var wallets = pgTable("wallets", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  currency: text("currency").notNull().default("GHS"),
  availableBalance: numeric("available_balance", { precision: 14, scale: 2 }).notNull().default("0.00"),
  pendingBalance: numeric("pending_balance", { precision: 14, scale: 2 }).notNull().default("0.00"),
  totalDeposits: numeric("total_deposits", { precision: 14, scale: 2 }).notNull().default("0.00"),
  totalWithdrawals: numeric("total_withdrawals", { precision: 14, scale: 2 }).notNull().default("0.00"),
  totalStakes: numeric("total_stakes", { precision: 14, scale: 2 }).notNull().default("0.00"),
  totalWinnings: numeric("total_winnings", { precision: 14, scale: 2 }).notNull().default("0.00"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});
var transactions = pgTable("transactions", {
  id: text("id").primaryKey(),
  reference: text("reference").notNull().unique(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  debitAccount: text("debit_account").notNull(),
  creditAccount: text("credit_account").notNull(),
  amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
  balanceBeforeGhs: numeric("balance_before_ghs", { precision: 14, scale: 2 }).notNull(),
  balanceAfterGhs: numeric("balance_after_ghs", { precision: 14, scale: 2 }).notNull(),
  description: text("description").notNull(),
  metadata: jsonb("metadata").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var leagues = pgTable("leagues", {
  id: text("id").primaryKey(),
  externalId: text("external_id"),
  provider: text("provider").notNull().default("CATALOG"),
  name: text("name").notNull(),
  country: text("country").notNull(),
  category: text("category").notNull(),
  badgeCode: text("badge_code").notNull(),
  accentColor: text("accent_color").notNull(),
  priority: integer("priority").notNull().default(100)
});
var teams = pgTable("teams", {
  id: text("id").primaryKey(),
  externalId: text("external_id"),
  provider: text("provider").notNull().default("CATALOG"),
  name: text("name").notNull(),
  shortName: text("short_name").notNull(),
  country: text("country").notNull(),
  primaryColor: text("primary_color").notNull(),
  secondaryColor: text("secondary_color").notNull(),
  rating: numeric("rating", { precision: 6, scale: 2 }).notNull().default("1500.00"),
  avgGoalsScored: numeric("avg_goals_scored", { precision: 5, scale: 2 }).notNull().default("1.40"),
  avgGoalsConceded: numeric("avg_goals_conceded", { precision: 5, scale: 2 }).notNull().default("1.20"),
  recentForm: text("recent_form").notNull().default("WDLWW")
});
var standings = pgTable("standings", {
  id: serial("id").primaryKey(),
  leagueId: text("league_id").notNull().references(() => leagues.id, { onDelete: "cascade" }),
  teamId: text("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  played: integer("played").notNull().default(0),
  won: integer("won").notNull().default(0),
  drawn: integer("drawn").notNull().default(0),
  lost: integer("lost").notNull().default(0),
  gf: integer("gf").notNull().default(0),
  ga: integer("ga").notNull().default(0),
  points: integer("points").notNull().default(0)
});
var fixtures = pgTable("fixtures", {
  id: text("id").primaryKey(),
  externalId: text("external_id"),
  provider: text("provider").notNull().default("CATALOG"),
  leagueId: text("league_id").notNull().references(() => leagues.id, { onDelete: "cascade" }),
  homeTeamId: text("home_team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  awayTeamId: text("away_team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  category: text("category").notNull(),
  kickoffAt: text("kickoff_at").notNull(),
  status: text("status").notNull().default("UPCOMING"),
  minute: integer("minute").notNull().default(0),
  homeScore: integer("home_score").notNull().default(0),
  awayScore: integer("away_score").notNull().default(0),
  popular: boolean("popular").notNull().default(false),
  h2hHomeEdge: numeric("h2h_home_edge", { precision: 5, scale: 3 }).notNull().default("0.000"),
  venue: text("venue").notNull().default(""),
  events: jsonb("events").notNull().default([]),
  externalBookmakerOdds: jsonb("external_bookmaker_odds"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});
var markets = pgTable("markets", {
  key: text("key").primaryKey(),
  label: text("label").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  marginPercent: numeric("margin_percent", { precision: 5, scale: 2 }).notNull().default("6.00"),
  minOdds: numeric("min_odds", { precision: 6, scale: 2 }).notNull().default("1.05"),
  maxOdds: numeric("max_odds", { precision: 8, scale: 2 }).notNull().default("250.00")
});
var bets = pgTable("bets", {
  id: text("id").primaryKey(),
  reference: text("reference").notNull().unique(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  subAdminId: text("sub_admin_id"),
  betType: text("bet_type").notNull(),
  mode: text("mode").notNull().default("SANDBOX"),
  stakeGhs: numeric("stake_ghs", { precision: 14, scale: 2 }).notNull(),
  combinedOdds: numeric("combined_odds", { precision: 12, scale: 4 }).notNull(),
  potentialWinGhs: numeric("potential_win_ghs", { precision: 14, scale: 2 }).notNull(),
  status: text("status").notNull().default("PENDING"),
  settledAt: text("settled_at"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var betSelections = pgTable("bet_selections", {
  id: serial("id").primaryKey(),
  betId: text("bet_id").notNull().references(() => bets.id, { onDelete: "cascade" }),
  fixtureId: text("fixture_id").notNull(),
  matchLabel: text("match_label").notNull(),
  leagueName: text("league_name").notNull(),
  marketKey: text("market_key").notNull(),
  marketLabel: text("market_label").notNull(),
  selectionKey: text("selection_key").notNull(),
  selectionLabel: text("selection_label").notNull(),
  oddsTaken: numeric("odds_taken", { precision: 8, scale: 2 }).notNull(),
  oddsSource: text("odds_source").notNull(),
  status: text("status").notNull().default("PENDING")
});
var betSlips = pgTable("bet_slips", {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
  betType: text("bet_type").notNull().default("MULTIPLE"),
  stakeGhs: numeric("stake_ghs", { precision: 14, scale: 2 }).notNull().default("0.00"),
  combinedOdds: numeric("combined_odds", { precision: 12, scale: 4 }).notNull().default("1.0000"),
  potentialWinGhs: numeric("potential_win_ghs", { precision: 14, scale: 2 }).notNull().default("0.00"),
  selections: jsonb("selections").notNull().default([]),
  status: text("status").notNull().default("OPEN"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});
var bookingCodes = pgTable("booking_codes", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(),
  slipId: text("slip_id").references(() => betSlips.id, { onDelete: "set null" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  betType: text("bet_type").notNull().default("MULTIPLE"),
  stakeGhs: numeric("stake_ghs", { precision: 14, scale: 2 }).notNull().default("0.00"),
  combinedOdds: numeric("combined_odds", { precision: 12, scale: 4 }).notNull(),
  potentialReturnGhs: numeric("potential_return_ghs", { precision: 14, scale: 2 }).notNull(),
  selections: jsonb("selections").notNull().default([]),
  status: text("status").notNull().default("BOOKED"),
  linkedBetId: text("linked_bet_id"),
  expiresAt: text("expires_at"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var acceptedBets = pgTable("accepted_bets", {
  id: text("id").primaryKey(),
  betId: text("bet_id").notNull().references(() => bets.id, { onDelete: "cascade" }),
  bookingCode: text("booking_code"),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reference: text("reference").notNull().unique(),
  mode: text("mode").notNull().default("SANDBOX"),
  betType: text("bet_type").notNull(),
  stakeGhs: numeric("stake_ghs", { precision: 14, scale: 2 }).notNull(),
  combinedOdds: numeric("combined_odds", { precision: 12, scale: 4 }).notNull(),
  potentialReturnGhs: numeric("potential_return_ghs", { precision: 14, scale: 2 }).notNull(),
  status: text("status").notNull().default("PENDING"),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).defaultNow().notNull()
});
var betHistory = pgTable("bet_history", {
  id: text("id").primaryKey(),
  betId: text("bet_id").notNull().references(() => bets.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reference: text("reference").notNull(),
  bookingCode: text("booking_code"),
  betType: text("bet_type").notNull(),
  mode: text("mode").notNull(),
  outcome: text("outcome").notNull(),
  stakeGhs: numeric("stake_ghs", { precision: 14, scale: 2 }).notNull(),
  combinedOdds: numeric("combined_odds", { precision: 12, scale: 4 }).notNull(),
  finalReturnGhs: numeric("final_return_ghs", { precision: 14, scale: 2 }).notNull().default("0.00"),
  selectionsSnapshot: jsonb("selections_snapshot").notNull().default([]),
  settledAt: timestamp("settled_at", { withTimezone: true }).defaultNow().notNull()
});
var cashoutRequests = pgTable("cashout_requests", {
  id: text("id").primaryKey(),
  betId: text("bet_id").notNull().references(() => bets.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  requestedAmountGhs: numeric("requested_amount_ghs", { precision: 14, scale: 2 }),
  providerQuoteGhs: numeric("provider_quote_ghs", { precision: 14, scale: 2 }),
  status: text("status").notNull().default("UNAVAILABLE"),
  providerNote: text("provider_note").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var paymentProviders = pgTable("payment_providers", {
  code: text("code").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  enabled: boolean("enabled").notNull().default(true),
  mode: text("mode").notNull().default("SANDBOX"),
  supportsDirectInit: boolean("supports_direct_init").notNull().default(true),
  supportsWebhook: boolean("supports_webhook").notNull().default(true),
  minDepositGhs: numeric("min_deposit_ghs", { precision: 12, scale: 2 }).notNull().default("5.00"),
  maxDepositGhs: numeric("max_deposit_ghs", { precision: 12, scale: 2 }).notNull().default("50000.00"),
  minWithdrawGhs: numeric("min_withdraw_ghs", { precision: 12, scale: 2 }).notNull().default("20.00"),
  maxWithdrawGhs: numeric("max_withdraw_ghs", { precision: 12, scale: 2 }).notNull().default("25000.00"),
  docsUrl: text("docs_url").notNull().default(""),
  envKeys: jsonb("env_keys").notNull().default([]),
  notes: text("notes").notNull().default("")
});
var deposits = pgTable("deposits", {
  id: text("id").primaryKey(),
  reference: text("reference").notNull().unique(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  providerCode: text("provider_code").notNull(),
  mode: text("mode").notNull().default("SANDBOX"),
  amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
  phone: text("phone").notNull().default(""),
  status: text("status").notNull().default("PENDING"),
  providerReference: text("provider_reference"),
  checkoutUrl: text("checkout_url"),
  statusMessage: text("status_message").notNull().default(""),
  verifiedAt: text("verified_at"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var withdrawals = pgTable("withdrawals", {
  id: text("id").primaryKey(),
  reference: text("reference").notNull().unique(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  providerCode: text("provider_code").notNull(),
  amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
  accountDetails: text("account_details").notNull(),
  status: text("status").notNull().default("PENDING_REVIEW"),
  reviewedBy: text("reviewed_by"),
  reviewNote: text("review_note"),
  reviewedAt: text("reviewed_at"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var webhookEvents = pgTable("webhook_events", {
  id: text("id").primaryKey(),
  providerCode: text("provider_code").notNull(),
  eventType: text("event_type").notNull(),
  reference: text("reference"),
  signatureValid: boolean("signature_valid").notNull(),
  payload: jsonb("payload").notNull().default({}),
  processingStatus: text("processing_status").notNull(),
  note: text("note").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var subAdmins = pgTable("sub_admins", {
  userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  referralCode: text("referral_code").notNull().unique(),
  status: text("status").notNull().default("ACTIVE"),
  permissions: jsonb("permissions").notNull().default([]),
  platformSharePercent: numeric("platform_share_percent", { precision: 5, scale: 2 }).notNull().default("30.00"),
  agentSharePercent: numeric("agent_share_percent", { precision: 5, scale: 2 }).notNull().default("70.00"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var commissions = pgTable("commissions", {
  id: text("id").primaryKey(),
  subAdminId: text("sub_admin_id").notNull(),
  userId: text("user_id").notNull(),
  betId: text("bet_id").notNull(),
  betReference: text("bet_reference").notNull(),
  eligibleAmountGhs: numeric("eligible_amount_ghs", { precision: 14, scale: 2 }).notNull(),
  platformShareGhs: numeric("platform_share_ghs", { precision: 14, scale: 2 }).notNull(),
  agentShareGhs: numeric("agent_share_ghs", { precision: 14, scale: 2 }).notNull(),
  status: text("status").notNull().default("ACCRUED"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var notifications = pgTable("notifications", {
  id: text("id").primaryKey(),
  userId: text("user_id"),
  category: text("category").notNull(),
  title: text("title").notNull(),
  message: text("message").notNull(),
  readBy: jsonb("read_by").notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var promotions = pgTable("promotions", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull(),
  description: text("description").notNull(),
  code: text("code").notNull().unique(),
  category: text("category").notNull(),
  minStakeGhs: numeric("min_stake_ghs", { precision: 12, scale: 2 }).notNull().default("5.00"),
  active: boolean("active").notNull().default(true),
  endsAt: text("ends_at").notNull()
});
var supportTickets = pgTable("support_tickets", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  status: text("status").notNull().default("OPEN"),
  adminReply: text("admin_reply"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});
var loginHistory = pgTable("login_history", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  ipAddress: text("ip_address").notNull(),
  userAgent: text("user_agent").notNull(),
  success: boolean("success").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var auditLogs = pgTable("audit_logs", {
  id: text("id").primaryKey(),
  actorUserId: text("actor_user_id"),
  actorEmail: text("actor_email").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id"),
  details: text("details").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
});
var platformState = pgTable("platform_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});

// src/db/index.ts
var DATABASE_URL_ENV_KEYS = [
  "DATABASE_URL",
  "POSTGRES_URL",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NON_POOLING",
  "DATABASE_URL_UNPOOLED",
  "STORAGE_POSTGRES_URL",
  "NEON_DATABASE_URL",
  "SUPABASE_DB_URL"
];
function getDatabaseConnectionUrl() {
  for (const key of DATABASE_URL_ENV_KEYS) {
    const val = process.env[key]?.trim();
    if (val) return val;
  }
  return null;
}
function isDatabaseConfigured() {
  return Boolean(
    getDatabaseConnectionUrl() || process.env["SQL_HOST"]?.trim() && process.env["SQL_USER"]?.trim() && process.env["SQL_PASSWORD"]?.trim() && process.env["SQL_DB_NAME"]?.trim()
  );
}
var createPool = () => {
  if (!global._postgresPool) {
    const databaseUrl = getDatabaseConnectionUrl();
    const isServerless = Boolean(process.env["VERCEL"]);
    const commonPoolOptions = {
      max: isServerless ? 3 : 10,
      idleTimeoutMillis: isServerless ? 1e4 : 2e4,
      connectionTimeoutMillis: isServerless ? 5e3 : 15e3,
      keepAlive: true,
      keepAliveInitialDelayMillis: 1e4,
      allowExitOnIdle: true
    };
    if (databaseUrl) {
      const isLocal = databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1");
      global._postgresPool = new Pool({
        ...commonPoolOptions,
        connectionString: databaseUrl,
        ssl: isLocal ? void 0 : { rejectUnauthorized: false }
      });
    } else {
      global._postgresPool = new Pool({
        ...commonPoolOptions,
        host: process.env["SQL_HOST"],
        user: process.env["SQL_USER"],
        password: process.env["SQL_PASSWORD"],
        database: process.env["SQL_DB_NAME"]
      });
    }
    global._postgresPool.on("error", (err) => {
      const msg = String(err?.message ?? "");
      const code = String(err?.code ?? "");
      const isBenignIdleDrop = msg.includes("Connection terminated unexpectedly") || msg.includes("Connection terminated") || code === "ECONNRESET" || code === "ETIMEDOUT" || code === "57P01" || code === "57P02" || code === "57P03";
      if (isBenignIdleDrop) {
        return;
      }
      console.warn("Idle SQL pool client reset:", msg || code || "unknown");
    });
  }
  return global._postgresPool;
};
function getDb() {
  if (!global._drizzleDb) {
    global._drizzleDb = drizzle(createPool(), { schema: schema_exports });
  }
  return global._drizzleDb;
}
async function checkDatabaseHealth() {
  if (!isDatabaseConfigured()) {
    return { configured: false, connected: false, engine: "memory-fallback" };
  }
  try {
    const pool = createPool();
    const timeout = new Promise(
      (_resolve, reject) => setTimeout(() => reject(new Error("DB ping timeout")), 2500)
    );
    await Promise.race([pool.query("SELECT 1"), timeout]);
    return { configured: true, connected: true, engine: "postgresql" };
  } catch {
    return { configured: true, connected: false, engine: "postgresql" };
  }
}

// src/db/strikebetRepo.ts
import { desc, eq, or, sql } from "drizzle-orm";
function isSqlConfigured() {
  return isDatabaseConfigured();
}
function mapSqlUserRow(u) {
  return {
    id: u.id,
    accountId: u.accountId,
    email: u.email,
    passwordHash: u.passwordHash,
    role: u.role,
    status: u.status,
    fullName: u.fullName,
    phone: u.phone,
    dateOfBirth: u.dateOfBirth,
    ageVerified: u.ageVerified,
    emailVerified: u.emailVerified,
    phoneVerified: u.phoneVerified,
    verificationCode: u.verificationCode,
    phoneVerificationCode: u.phoneVerificationCode,
    resetTokenHash: u.resetTokenHash,
    resetTokenExpiresAt: u.resetTokenExpiresAt,
    kycStatus: u.kycStatus,
    kycIdType: u.kycIdType,
    kycIdNumberMasked: u.kycIdNumberMasked,
    dailyDepositLimitGhs: Number(u.dailyDepositLimitGhs),
    dailyLossLimitGhs: Number(u.dailyLossLimitGhs),
    selfExcludedUntil: u.selfExcludedUntil,
    referredBySubAdminId: u.referredBySubAdminId,
    referralCodeUsed: u.referralCodeUsed,
    createdAt: u.createdAt.toISOString(),
    updatedAt: u.updatedAt.toISOString()
  };
}
function mapSqlWalletRow(w) {
  return {
    userId: w.userId,
    currency: "GHS",
    availableBalance: Number(w.availableBalance),
    pendingBalance: Number(w.pendingBalance),
    totalDeposits: Number(w.totalDeposits),
    totalWithdrawals: Number(w.totalWithdrawals),
    totalStakes: Number(w.totalStakes),
    totalWinnings: Number(w.totalWinnings),
    updatedAt: w.updatedAt.toISOString()
  };
}
var authTablesVerified = false;
function getPgCode(err) {
  let current = err;
  for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
    const code = current.code;
    if (typeof code === "string" && code) return code;
    current = current.cause;
  }
  return "";
}
function getPgMessage(err) {
  let current = err;
  let lastMsg = "";
  for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
    const msg = current.message;
    if (typeof msg === "string" && msg) lastMsg = msg;
    current = current.cause;
  }
  return lastMsg || (err instanceof Error ? err.message : "unknown error");
}
function isTransientPgError(err) {
  const code = getPgCode(err);
  if (code === "57P01" || code === "57P02" || code === "57P03" || code === "08000" || code === "08003" || code === "08006" || code === "40P01" || code === "40001" || code === "ECONNRESET" || code === "ETIMEDOUT" || code === "ECONNREFUSED") {
    return true;
  }
  const msg = getPgMessage(err).toLowerCase();
  return msg.includes("connection terminated") || msg.includes("starting up") || msg.includes("timeout") || msg.includes("econnreset") || msg.includes("deadlock detected");
}
async function withPgRetry(operation, maxRetries = 2) {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      if (attempt >= maxRetries || !isTransientPgError(err)) {
        throw err;
      }
      const delayMs = attempt === 0 ? 350 : 900;
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
function toSafeJsonb(value) {
  try {
    return JSON.parse(JSON.stringify(value ?? {}));
  } catch {
    return {};
  }
}
async function ensureAuthTablesExist() {
  if (!isSqlConfigured() || authTablesVerified) return;
  const pool = createPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      uid TEXT UNIQUE,
      account_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'USER',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      full_name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      date_of_birth TEXT,
      age_verified BOOLEAN NOT NULL DEFAULT FALSE,
      email_verified BOOLEAN NOT NULL DEFAULT FALSE,
      phone_verified BOOLEAN NOT NULL DEFAULT FALSE,
      verification_code TEXT,
      phone_verification_code TEXT,
      reset_token_hash TEXT,
      reset_token_expires_at TEXT,
      kyc_status TEXT NOT NULL DEFAULT 'UNVERIFIED',
      kyc_id_type TEXT,
      kyc_id_number_masked TEXT,
      daily_deposit_limit_ghs NUMERIC(14, 2) NOT NULL DEFAULT 5000.00,
      daily_loss_limit_ghs NUMERIC(14, 2) NOT NULL DEFAULT 2000.00,
      self_excluded_until TEXT,
      referred_by_sub_admin_id TEXT,
      referral_code_used TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wallets (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      currency TEXT NOT NULL DEFAULT 'GHS',
      available_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      pending_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_deposits NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_withdrawals NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_stakes NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_winnings NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS deposits (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider_code TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'SANDBOX',
      amount_ghs NUMERIC(14, 2) NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PENDING',
      provider_reference TEXT,
      checkout_url TEXT,
      status_message TEXT NOT NULL DEFAULT '',
      verified_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      debit_account TEXT NOT NULL,
      credit_account TEXT NOT NULL,
      amount_ghs NUMERIC(14, 2) NOT NULL,
      balance_before_ghs NUMERIC(14, 2) NOT NULL,
      balance_after_ghs NUMERIC(14, 2) NOT NULL,
      description TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS withdrawals (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider_code TEXT NOT NULL,
      amount_ghs NUMERIC(14, 2) NOT NULL,
      account_details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
      reviewed_by TEXT,
      review_note TEXT,
      reviewed_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      provider_code TEXT NOT NULL,
      event_type TEXT NOT NULL,
      reference TEXT,
      signature_valid BOOLEAN NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      processing_status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS platform_state (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  authTablesVerified = true;
}
function mapSqlDepositRow(d) {
  return {
    id: d.id,
    reference: d.reference,
    idempotencyKey: d.idempotencyKey,
    userId: d.userId,
    providerCode: d.providerCode,
    mode: d.mode,
    amountGhs: Number(d.amountGhs),
    phone: d.phone,
    status: d.status,
    providerReference: d.providerReference,
    checkoutUrl: d.checkoutUrl,
    statusMessage: d.statusMessage,
    verifiedAt: d.verifiedAt,
    createdAt: d.createdAt.toISOString()
  };
}
function mapSqlTxRow(tx) {
  return {
    id: tx.id,
    reference: tx.reference,
    idempotencyKey: tx.idempotencyKey,
    userId: tx.userId,
    type: tx.type,
    debitAccount: tx.debitAccount,
    creditAccount: tx.creditAccount,
    amountGhs: Number(tx.amountGhs),
    balanceBeforeGhs: Number(tx.balanceBeforeGhs),
    balanceAfterGhs: Number(tx.balanceAfterGhs),
    description: tx.description,
    metadata: tx.metadata ?? {},
    createdAt: tx.createdAt.toISOString()
  };
}
function mapSqlWithdrawalRow(w) {
  return {
    id: w.id,
    reference: w.reference,
    userId: w.userId,
    providerCode: w.providerCode,
    amountGhs: Number(w.amountGhs),
    accountDetails: w.accountDetails,
    status: w.status,
    reviewedBy: w.reviewedBy,
    reviewNote: w.reviewNote,
    reviewedAt: w.reviewedAt,
    createdAt: w.createdAt.toISOString()
  };
}
function mapSqlWebhookRow(wh) {
  return {
    id: wh.id,
    providerCode: wh.providerCode,
    eventType: wh.eventType,
    reference: wh.reference,
    signatureValid: wh.signatureValid,
    payload: wh.payload ?? {},
    processingStatus: wh.processingStatus,
    note: wh.note,
    createdAt: wh.createdAt.toISOString()
  };
}
async function upsertSqlDeposit(d) {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    await db.insert(deposits).values({
      id: d.id,
      reference: d.reference,
      idempotencyKey: d.idempotencyKey,
      userId: d.userId,
      providerCode: d.providerCode,
      mode: d.mode,
      amountGhs: String(d.amountGhs),
      phone: d.phone,
      status: d.status,
      providerReference: d.providerReference,
      checkoutUrl: d.checkoutUrl,
      statusMessage: d.statusMessage,
      verifiedAt: d.verifiedAt,
      createdAt: new Date(d.createdAt)
    }).onConflictDoUpdate({
      target: deposits.id,
      set: {
        status: d.status,
        providerReference: d.providerReference,
        checkoutUrl: d.checkoutUrl,
        statusMessage: d.statusMessage,
        verifiedAt: d.verifiedAt
      }
    });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}
async function findSqlDepositByRefOrId(idOrRef) {
  if (!isSqlConfigured()) return null;
  const trimmed = idOrRef.trim();
  if (!trimmed) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db.select().from(deposits).where(
      or(
        eq(deposits.id, trimmed),
        eq(deposits.reference, trimmed),
        eq(deposits.providerReference, trimmed)
      )
    ).limit(1);
    return rows[0] ? mapSqlDepositRow(rows[0]) : null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}
async function findSqlDepositByIdempotencyKey(key) {
  if (!isSqlConfigured()) return null;
  const trimmed = key.trim();
  if (!trimmed) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db.select().from(deposits).where(eq(deposits.idempotencyKey, trimmed)).limit(1);
    return rows[0] ? mapSqlDepositRow(rows[0]) : null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}
async function insertSqlWebhookEvent(wh) {
  if (!isSqlConfigured()) return;
  const runInsert = async () => {
    const db = getDb();
    await db.insert(webhookEvents).values({
      id: wh.id,
      providerCode: wh.providerCode,
      eventType: wh.eventType,
      reference: wh.reference,
      signatureValid: wh.signatureValid,
      payload: toSafeJsonb(wh.payload),
      processingStatus: wh.processingStatus,
      note: wh.note,
      createdAt: new Date(wh.createdAt)
    }).onConflictDoNothing({ target: webhookEvents.id });
  };
  try {
    await withPgRetry(runInsert);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runInsert);
      return;
    }
    throw err;
  }
}
async function insertSqlAuditLog(entry) {
  if (!isSqlConfigured()) return;
  const runInsert = async () => {
    const db = getDb();
    await db.insert(auditLogs).values({
      id: entry.id,
      actorUserId: entry.actorUserId,
      actorEmail: entry.actorEmail,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      details: entry.details,
      createdAt: new Date(entry.createdAt)
    }).onConflictDoNothing({ target: auditLogs.id });
  };
  try {
    await withPgRetry(runInsert);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runInsert);
      return;
    }
    throw err;
  }
}
async function upsertSqlPlatformSettings(settings) {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    await db.insert(platformState).values({
      key: "settings",
      value: toSafeJsonb(settings),
      updatedAt: /* @__PURE__ */ new Date()
    }).onConflictDoUpdate({
      target: platformState.key,
      set: {
        value: toSafeJsonb(settings),
        updatedAt: /* @__PURE__ */ new Date()
      }
    });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}
async function loadSqlPlatformSettings() {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db.select().from(platformState).where(eq(platformState.key, "settings")).limit(1);
    const val = rows[0]?.value;
    if (val && typeof val === "object") {
      return val;
    }
    return null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}
async function upsertSqlPublishedGames(payload) {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    await db.insert(platformState).values({
      key: "published_games",
      value: toSafeJsonb(payload),
      updatedAt: /* @__PURE__ */ new Date()
    }).onConflictDoUpdate({
      target: platformState.key,
      set: {
        value: toSafeJsonb(payload),
        updatedAt: /* @__PURE__ */ new Date()
      }
    });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}
async function loadSqlPublishedGames() {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db.select().from(platformState).where(eq(platformState.key, "published_games")).limit(1);
    const val = rows[0]?.value;
    if (val && typeof val === "object" && Array.isArray(val.fixtures)) {
      return {
        leagues: Array.isArray(val.leagues) ? val.leagues : [],
        teams: Array.isArray(val.teams) ? val.teams : [],
        fixtures: val.fixtures
      };
    }
    return null;
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}
async function loadSqlWinCelebrationAcks() {
  if (!isSqlConfigured()) return {};
  const runLookup = async () => {
    const db = getDb();
    const rows = await db.select().from(platformState).where(eq(platformState.key, "win_celebration_acks")).limit(1);
    const val = rows[0]?.value;
    if (val && typeof val === "object" && !Array.isArray(val)) {
      return val;
    }
    return {};
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return {};
    }
    throw err;
  }
}
async function upsertSqlWinCelebrationAck(betId, ackAt) {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const existing = await loadSqlWinCelebrationAcks();
    const next = { ...existing, [betId]: ackAt };
    const keys = Object.keys(next);
    if (keys.length > 2e3) {
      keys.sort((a, b) => new Date(next[a]).getTime() - new Date(next[b]).getTime()).slice(0, keys.length - 2e3).forEach((k) => {
        delete next[k];
      });
    }
    const db = getDb();
    await db.insert(platformState).values({
      key: "win_celebration_acks",
      value: toSafeJsonb(next),
      updatedAt: /* @__PURE__ */ new Date()
    }).onConflictDoUpdate({
      target: platformState.key,
      set: {
        value: toSafeJsonb(next),
        updatedAt: /* @__PURE__ */ new Date()
      }
    });
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}
async function upsertSqlSettledBetAndPayout(bet, wallet, tx) {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    await db.insert(bets).values({
      id: bet.id,
      reference: bet.reference,
      idempotencyKey: bet.idempotencyKey,
      userId: bet.userId,
      subAdminId: bet.subAdminId,
      betType: bet.betType,
      mode: bet.mode,
      stakeGhs: String(bet.stakeGhs),
      combinedOdds: String(bet.combinedOdds),
      potentialWinGhs: String(bet.potentialWinGhs),
      status: bet.status,
      settledAt: bet.settledAt,
      createdAt: new Date(bet.createdAt)
    }).onConflictDoUpdate({
      target: bets.id,
      set: {
        status: bet.status,
        settledAt: bet.settledAt
      }
    });
    await db.insert(wallets).values({
      userId: wallet.userId,
      currency: wallet.currency,
      availableBalance: String(wallet.availableBalance),
      pendingBalance: String(wallet.pendingBalance),
      totalDeposits: String(wallet.totalDeposits),
      totalWithdrawals: String(wallet.totalWithdrawals),
      totalStakes: String(wallet.totalStakes),
      totalWinnings: String(wallet.totalWinnings),
      updatedAt: new Date(wallet.updatedAt)
    }).onConflictDoUpdate({
      target: wallets.userId,
      set: {
        availableBalance: String(wallet.availableBalance),
        pendingBalance: String(wallet.pendingBalance),
        totalDeposits: String(wallet.totalDeposits),
        totalWithdrawals: String(wallet.totalWithdrawals),
        totalStakes: String(wallet.totalStakes),
        totalWinnings: String(wallet.totalWinnings),
        updatedAt: new Date(wallet.updatedAt)
      }
    });
    if (tx) {
      await db.insert(transactions).values({
        id: tx.id,
        reference: tx.reference,
        idempotencyKey: tx.idempotencyKey,
        userId: tx.userId,
        type: tx.type,
        debitAccount: tx.debitAccount,
        creditAccount: tx.creditAccount,
        amountGhs: String(tx.amountGhs),
        balanceBeforeGhs: String(tx.balanceBeforeGhs),
        balanceAfterGhs: String(tx.balanceAfterGhs),
        description: tx.description,
        metadata: toSafeJsonb(tx.metadata),
        createdAt: new Date(tx.createdAt)
      }).onConflictDoNothing({ target: transactions.id });
    }
  };
  try {
    await withPgRetry(runUpsert);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await withPgRetry(runUpsert);
      return;
    }
    throw err;
  }
}
async function creditSqlDepositAtomically(input) {
  if (!isSqlConfigured()) {
    return { duplicate: false, deposit: null, wallet: null, tx: null };
  }
  const runAtomicCredit = async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const depRes = await client.query(
        "SELECT * FROM deposits WHERE id = $1 FOR UPDATE",
        [input.depositId]
      );
      const depRow = depRes.rows[0];
      if (!depRow) {
        await client.query("ROLLBACK");
        return { duplicate: false, deposit: null, wallet: null, tx: null };
      }
      const existingTxRes = await client.query(
        "SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1",
        [input.idempotencyKey]
      );
      if (depRow.status === "VERIFIED" || existingTxRes.rows[0]) {
        if (depRow.status !== "VERIFIED") {
          await client.query(
            "UPDATE deposits SET status = $1, status_message = $2, verified_at = COALESCE(verified_at, $3), provider_reference = COALESCE($4, provider_reference) WHERE id = $5",
            [
              "VERIFIED",
              input.depositStatusMessage,
              input.verifiedAt,
              input.providerReference ?? null,
              input.depositId
            ]
          );
        }
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          depRow.user_id
        ]);
        const finalDepRes = await client.query("SELECT * FROM deposits WHERE id = $1 LIMIT 1", [
          input.depositId
        ]);
        await client.query("COMMIT");
        const dRow = finalDepRes.rows[0];
        const wRow2 = wRes.rows[0];
        const tRow = existingTxRes.rows[0];
        return {
          duplicate: true,
          deposit: dRow ? {
            id: dRow.id,
            reference: dRow.reference,
            idempotencyKey: dRow.idempotency_key,
            userId: dRow.user_id,
            providerCode: dRow.provider_code,
            mode: dRow.mode,
            amountGhs: Number(dRow.amount_ghs),
            phone: dRow.phone,
            status: dRow.status,
            providerReference: dRow.provider_reference,
            checkoutUrl: dRow.checkout_url,
            statusMessage: dRow.status_message,
            verifiedAt: dRow.verified_at,
            createdAt: new Date(dRow.created_at).toISOString()
          } : null,
          wallet: wRow2 ? {
            userId: wRow2.user_id,
            currency: "GHS",
            availableBalance: Number(wRow2.available_balance),
            pendingBalance: Number(wRow2.pending_balance),
            totalDeposits: Number(wRow2.total_deposits),
            totalWithdrawals: Number(wRow2.total_withdrawals),
            totalStakes: Number(wRow2.total_stakes),
            totalWinnings: Number(wRow2.total_winnings),
            updatedAt: new Date(wRow2.updated_at).toISOString()
          } : null,
          tx: tRow ? {
            id: tRow.id,
            reference: tRow.reference,
            idempotencyKey: tRow.idempotency_key,
            userId: tRow.user_id,
            type: tRow.type,
            debitAccount: tRow.debit_account,
            creditAccount: tRow.credit_account,
            amountGhs: Number(tRow.amount_ghs),
            balanceBeforeGhs: Number(tRow.balance_before_ghs),
            balanceAfterGhs: Number(tRow.balance_after_ghs),
            description: tRow.description,
            metadata: tRow.metadata ?? {},
            createdAt: new Date(tRow.created_at).toISOString()
          } : null
        };
      }
      await client.query(
        "INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING",
        [input.userId, "GHS"]
      );
      const walletRes = await client.query(
        "SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE",
        [input.userId]
      );
      const wRow = walletRes.rows[0];
      const amount = Math.round(input.amountGhs * 100) / 100;
      const before = Math.round(Number(wRow.available_balance) * 100) / 100;
      const after = Math.round((before + amount) * 100) / 100;
      const newTotalDeposits = Math.round((Number(wRow.total_deposits) + amount) * 100) / 100;
      const now = /* @__PURE__ */ new Date();
      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             total_deposits = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [after.toFixed(2), newTotalDeposits.toFixed(2), now, input.userId]
      );
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, type,
          debit_account, credit_account, amount_ghs,
          balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.userId,
          "DEPOSIT",
          input.debitAccount,
          input.creditAccount,
          amount.toFixed(2),
          before.toFixed(2),
          after.toFixed(2),
          input.description,
          JSON.stringify(toSafeJsonb(input.metadata)),
          now
        ]
      );
      const updatedDepRes = await client.query(
        `UPDATE deposits
         SET status = 'VERIFIED',
             status_message = $1,
             verified_at = $2,
             provider_reference = COALESCE($3, provider_reference)
         WHERE id = $4
         RETURNING *`,
        [input.depositStatusMessage, input.verifiedAt, input.providerReference ?? null, input.depositId]
      );
      await client.query("COMMIT");
      const dOut = updatedDepRes.rows[0];
      const wOut = updatedWalletRes.rows[0];
      const tOut = insertedTxRes.rows[0];
      return {
        duplicate: false,
        deposit: {
          id: dOut.id,
          reference: dOut.reference,
          idempotencyKey: dOut.idempotency_key,
          userId: dOut.user_id,
          providerCode: dOut.provider_code,
          mode: dOut.mode,
          amountGhs: Number(dOut.amount_ghs),
          phone: dOut.phone,
          status: dOut.status,
          providerReference: dOut.provider_reference,
          checkoutUrl: dOut.checkout_url,
          statusMessage: dOut.status_message,
          verifiedAt: dOut.verified_at,
          createdAt: new Date(dOut.created_at).toISOString()
        },
        wallet: {
          userId: wOut.user_id,
          currency: "GHS",
          availableBalance: Number(wOut.available_balance),
          pendingBalance: Number(wOut.pending_balance),
          totalDeposits: Number(wOut.total_deposits),
          totalWithdrawals: Number(wOut.total_withdrawals),
          totalStakes: Number(wOut.total_stakes),
          totalWinnings: Number(wOut.total_winnings),
          updatedAt: new Date(wOut.updated_at).toISOString()
        },
        tx: {
          id: tOut.id,
          reference: tOut.reference,
          idempotencyKey: tOut.idempotency_key,
          userId: tOut.user_id,
          type: tOut.type,
          debitAccount: tOut.debit_account,
          creditAccount: tOut.credit_account,
          amountGhs: Number(tOut.amount_ghs),
          balanceBeforeGhs: Number(tOut.balance_before_ghs),
          balanceAfterGhs: Number(tOut.balance_after_ghs),
          description: tOut.description,
          metadata: tOut.metadata ?? {},
          createdAt: new Date(tOut.created_at).toISOString()
        }
      };
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
      }
      throw err;
    } finally {
      client.release();
    }
  };
  try {
    return await withPgRetry(runAtomicCredit);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return await withPgRetry(runAtomicCredit);
    }
    throw err;
  }
}
async function loadSqlWalletOverviewForUser(userId) {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const [walletRows, depRows, wdRows, txRows] = await Promise.all([
      db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1),
      db.select().from(deposits).where(eq(deposits.userId, userId)).orderBy(desc(deposits.createdAt)).limit(100),
      db.select().from(withdrawals).where(eq(withdrawals.userId, userId)).orderBy(desc(withdrawals.createdAt)).limit(100),
      db.select().from(transactions).where(eq(transactions.userId, userId)).orderBy(desc(transactions.createdAt)).limit(100)
    ]);
    return {
      wallet: walletRows[0] ? mapSqlWalletRow(walletRows[0]) : null,
      deposits: depRows.map(mapSqlDepositRow),
      withdrawals: wdRows.map(mapSqlWithdrawalRow),
      transactions: txRows.map(mapSqlTxRow)
    };
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}
async function loadFreshAdminDataFromSql() {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const [
      sqlUsers,
      sqlWallets,
      sqlDeposits,
      sqlWithdrawals,
      sqlTxs,
      sqlWebhooks,
      sqlBets,
      sqlBetSels,
      sqlSubAdmins,
      sqlCommissions,
      sqlAuditLogs,
      sqlTickets,
      sqlLoginHistory,
      sqlSettingsRows
    ] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(wallets),
      db.select().from(deposits).orderBy(desc(deposits.createdAt)).limit(250),
      db.select().from(withdrawals).orderBy(desc(withdrawals.createdAt)).limit(250),
      db.select().from(transactions).orderBy(desc(transactions.createdAt)).limit(300),
      db.select().from(webhookEvents).orderBy(desc(webhookEvents.createdAt)).limit(150),
      db.select().from(bets).orderBy(desc(bets.createdAt)).limit(250),
      db.select().from(betSelections),
      db.select().from(subAdmins),
      db.select().from(commissions).orderBy(desc(commissions.createdAt)).limit(200),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(200),
      db.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(100),
      db.select().from(loginHistory).orderBy(desc(loginHistory.createdAt)).limit(150),
      db.select().from(platformState).where(eq(platformState.key, "settings")).limit(1)
    ]);
    return {
      users: sqlUsers.map(mapSqlUserRow),
      wallets: sqlWallets.map(mapSqlWalletRow),
      deposits: sqlDeposits.map(mapSqlDepositRow),
      withdrawals: sqlWithdrawals.map(mapSqlWithdrawalRow),
      transactions: sqlTxs.map(mapSqlTxRow),
      webhookEvents: sqlWebhooks.map(mapSqlWebhookRow),
      bets: sqlBets.map((b) => ({
        id: b.id,
        reference: b.reference,
        idempotencyKey: b.idempotencyKey,
        userId: b.userId,
        subAdminId: b.subAdminId,
        betType: b.betType,
        mode: b.mode,
        stakeGhs: Number(b.stakeGhs),
        combinedOdds: Number(b.combinedOdds),
        potentialWinGhs: Number(b.potentialWinGhs),
        status: b.status,
        settledAt: b.settledAt,
        createdAt: b.createdAt.toISOString(),
        selections: sqlBetSels.filter((s) => s.betId === b.id).map((s) => ({
          fixtureId: s.fixtureId,
          matchLabel: s.matchLabel,
          leagueName: s.leagueName,
          marketKey: s.marketKey,
          marketLabel: s.marketLabel,
          selectionKey: s.selectionKey,
          selectionLabel: s.selectionLabel,
          oddsTaken: Number(s.oddsTaken),
          oddsSource: s.oddsSource,
          status: s.status
        }))
      })),
      subAdmins: sqlSubAdmins.map((sa) => ({
        userId: sa.userId,
        referralCode: sa.referralCode,
        status: sa.status,
        permissions: sa.permissions ?? [],
        platformSharePercent: Number(sa.platformSharePercent),
        agentSharePercent: Number(sa.agentSharePercent),
        createdAt: sa.createdAt.toISOString()
      })),
      commissions: sqlCommissions.map((c) => ({
        id: c.id,
        subAdminId: c.subAdminId,
        userId: c.userId,
        betId: c.betId,
        betReference: c.betReference,
        eligibleAmountGhs: Number(c.eligibleAmountGhs),
        platformShareGhs: Number(c.platformShareGhs),
        agentShareGhs: Number(c.agentShareGhs),
        status: c.status,
        createdAt: c.createdAt.toISOString()
      })),
      auditLogs: sqlAuditLogs.map((al) => ({
        id: al.id,
        actorUserId: al.actorUserId,
        actorEmail: al.actorEmail,
        action: al.action,
        targetType: al.targetType,
        targetId: al.targetId,
        details: al.details,
        createdAt: al.createdAt.toISOString()
      })),
      supportTickets: sqlTickets.map((tk) => ({
        id: tk.id,
        userId: tk.userId,
        subject: tk.subject,
        message: tk.message,
        status: tk.status,
        adminReply: tk.adminReply,
        createdAt: tk.createdAt.toISOString(),
        updatedAt: tk.updatedAt.toISOString()
      })),
      loginHistory: sqlLoginHistory.map((lh) => ({
        id: lh.id,
        userId: lh.userId,
        ipAddress: lh.ipAddress,
        userAgent: lh.userAgent,
        success: lh.success,
        createdAt: lh.createdAt.toISOString()
      })),
      settings: sqlSettingsRows[0]?.value && typeof sqlSettingsRows[0].value === "object" ? sqlSettingsRows[0].value : null
    };
  };
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}
async function upsertSqlUserAndWallet(u, w) {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    const normalizedEmail = u.email.trim().toLowerCase();
    await db.insert(users).values({
      id: u.id,
      uid: null,
      accountId: u.accountId,
      email: normalizedEmail,
      passwordHash: u.passwordHash,
      role: u.role,
      status: u.status,
      fullName: u.fullName,
      phone: u.phone,
      dateOfBirth: u.dateOfBirth,
      ageVerified: u.ageVerified,
      emailVerified: u.emailVerified,
      phoneVerified: u.phoneVerified,
      verificationCode: u.verificationCode ?? null,
      phoneVerificationCode: u.phoneVerificationCode ?? null,
      resetTokenHash: u.resetTokenHash ?? null,
      resetTokenExpiresAt: u.resetTokenExpiresAt ?? null,
      kycStatus: u.kycStatus,
      kycIdType: u.kycIdType ?? null,
      kycIdNumberMasked: u.kycIdNumberMasked ?? null,
      dailyDepositLimitGhs: String(u.dailyDepositLimitGhs),
      dailyLossLimitGhs: String(u.dailyLossLimitGhs),
      selfExcludedUntil: u.selfExcludedUntil,
      referredBySubAdminId: u.referredBySubAdminId,
      referralCodeUsed: u.referralCodeUsed,
      createdAt: new Date(u.createdAt),
      updatedAt: new Date(u.updatedAt)
    }).onConflictDoUpdate({
      target: users.id,
      set: {
        email: normalizedEmail,
        passwordHash: u.passwordHash,
        role: u.role,
        status: u.status,
        fullName: u.fullName,
        phone: u.phone,
        emailVerified: u.emailVerified,
        phoneVerified: u.phoneVerified,
        verificationCode: u.verificationCode ?? null,
        phoneVerificationCode: u.phoneVerificationCode ?? null,
        resetTokenHash: u.resetTokenHash ?? null,
        resetTokenExpiresAt: u.resetTokenExpiresAt ?? null,
        kycStatus: u.kycStatus,
        kycIdType: u.kycIdType ?? null,
        kycIdNumberMasked: u.kycIdNumberMasked ?? null,
        dailyDepositLimitGhs: String(u.dailyDepositLimitGhs),
        dailyLossLimitGhs: String(u.dailyLossLimitGhs),
        selfExcludedUntil: u.selfExcludedUntil,
        updatedAt: new Date(u.updatedAt)
      }
    });
    if (w) {
      await db.insert(wallets).values({
        userId: w.userId,
        currency: w.currency,
        availableBalance: String(w.availableBalance),
        pendingBalance: String(w.pendingBalance),
        totalDeposits: String(w.totalDeposits),
        totalWithdrawals: String(w.totalWithdrawals),
        totalStakes: String(w.totalStakes),
        totalWinnings: String(w.totalWinnings),
        updatedAt: new Date(w.updatedAt)
      }).onConflictDoUpdate({
        target: wallets.userId,
        set: {
          availableBalance: String(w.availableBalance),
          pendingBalance: String(w.pendingBalance),
          totalDeposits: String(w.totalDeposits),
          totalWithdrawals: String(w.totalWithdrawals),
          totalStakes: String(w.totalStakes),
          totalWinnings: String(w.totalWinnings),
          updatedAt: new Date(w.updatedAt)
        }
      });
    }
  };
  try {
    await runUpsert();
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      await runUpsert();
      return;
    }
    throw err;
  }
}
async function findSqlUserAndWalletById(userId) {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const [userRows, walletRows] = await Promise.all([
      db.select().from(users).where(eq(users.id, userId)).limit(1),
      db.select().from(wallets).where(eq(wallets.userId, userId)).limit(1)
    ]);
    const userRow = userRows[0];
    if (!userRow) return null;
    return {
      user: mapSqlUserRow(userRow),
      wallet: walletRows[0] ? mapSqlWalletRow(walletRows[0]) : null
    };
  };
  try {
    return await runLookup();
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}
async function findSqlUserAndWalletByEmail(email) {
  if (!isSqlConfigured()) return null;
  const normalized = email.trim().toLowerCase();
  const runLookup = async () => {
    const db = getDb();
    const userRows = await db.select().from(users).where(sql`LOWER(TRIM(${users.email})) = ${normalized}`).limit(1);
    const userRow = userRows[0];
    if (!userRow) return null;
    const walletRows = await db.select().from(wallets).where(eq(wallets.userId, userRow.id)).limit(1);
    return {
      user: mapSqlUserRow(userRow),
      wallet: walletRows[0] ? mapSqlWalletRow(walletRows[0]) : null
    };
  };
  try {
    return await runLookup();
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return null;
    }
    throw err;
  }
}
async function syncStoreSnapshotToSql(store) {
  if (!isSqlConfigured()) return;
  const db = getDb();
  const safeSettings = toSafeJsonb(store.settings);
  const runPlatformStateUpsert = async () => {
    const now = /* @__PURE__ */ new Date();
    await db.insert(platformState).values({
      key: "settings",
      value: safeSettings,
      updatedAt: now
    }).onConflictDoUpdate({
      target: platformState.key,
      set: { value: safeSettings, updatedAt: now }
    });
  };
  try {
    try {
      await withPgRetry(runPlatformStateUpsert);
    } catch (err) {
      if (getPgCode(err) === "42P01") {
        authTablesVerified = false;
        await ensureAuthTablesExist();
        await withPgRetry(runPlatformStateUpsert);
      } else {
        throw err;
      }
    }
    for (const l of store.leagues) {
      await db.insert(leagues).values({
        id: l.id,
        externalId: l.externalId ?? null,
        provider: l.provider,
        name: l.name,
        country: l.country,
        category: l.category,
        badgeCode: l.badgeCode,
        accentColor: l.accentColor,
        priority: l.priority
      }).onConflictDoUpdate({
        target: leagues.id,
        set: { name: l.name, provider: l.provider, priority: l.priority }
      });
    }
    for (const t of store.teams) {
      await db.insert(teams).values({
        id: t.id,
        externalId: t.externalId ?? null,
        provider: t.provider,
        name: t.name,
        shortName: t.shortName,
        country: t.country,
        primaryColor: t.primaryColor,
        secondaryColor: t.secondaryColor,
        rating: String(t.rating),
        avgGoalsScored: String(t.avgGoalsScored),
        avgGoalsConceded: String(t.avgGoalsConceded),
        recentForm: t.recentForm
      }).onConflictDoUpdate({
        target: teams.id,
        set: {
          rating: String(t.rating),
          avgGoalsScored: String(t.avgGoalsScored),
          avgGoalsConceded: String(t.avgGoalsConceded),
          recentForm: t.recentForm
        }
      });
    }
    for (const f of store.fixtures) {
      await db.insert(fixtures).values({
        id: f.id,
        externalId: f.externalId ?? null,
        provider: f.provider,
        leagueId: f.leagueId,
        homeTeamId: f.homeTeamId,
        awayTeamId: f.awayTeamId,
        category: f.category,
        kickoffAt: f.kickoffAt,
        status: f.status,
        minute: f.minute,
        homeScore: f.homeScore,
        awayScore: f.awayScore,
        popular: f.popular,
        h2hHomeEdge: String(f.h2hHomeEdge),
        venue: f.venue,
        events: f.events,
        externalBookmakerOdds: f.externalBookmakerOdds ?? null,
        updatedAt: new Date(f.updatedAt)
      }).onConflictDoUpdate({
        target: fixtures.id,
        set: {
          status: f.status,
          minute: f.minute,
          homeScore: f.homeScore,
          awayScore: f.awayScore,
          events: f.events,
          updatedAt: /* @__PURE__ */ new Date()
        }
      });
    }
    for (const m of store.markets) {
      await db.insert(markets).values({
        key: m.key,
        label: m.label,
        enabled: m.enabled,
        marginPercent: String(m.marginPercent),
        minOdds: String(m.minOdds),
        maxOdds: String(m.maxOdds)
      }).onConflictDoUpdate({
        target: markets.key,
        set: {
          enabled: m.enabled,
          marginPercent: String(m.marginPercent),
          minOdds: String(m.minOdds),
          maxOdds: String(m.maxOdds)
        }
      });
    }
    for (const p of store.paymentProviders) {
      await db.insert(paymentProviders).values({
        code: p.code,
        name: p.name,
        category: p.category,
        enabled: p.enabled,
        mode: p.mode,
        supportsDirectInit: p.supportsDirectInit,
        supportsWebhook: p.supportsWebhook,
        minDepositGhs: String(p.minDepositGhs),
        maxDepositGhs: String(p.maxDepositGhs),
        minWithdrawGhs: String(p.minWithdrawGhs),
        maxWithdrawGhs: String(p.maxWithdrawGhs),
        docsUrl: p.docsUrl,
        envKeys: p.envKeys,
        notes: p.notes
      }).onConflictDoUpdate({
        target: paymentProviders.code,
        set: {
          enabled: p.enabled,
          mode: p.mode,
          minDepositGhs: String(p.minDepositGhs),
          maxDepositGhs: String(p.maxDepositGhs)
        }
      });
    }
    for (const pr of store.promotions) {
      await db.insert(promotions).values({
        id: pr.id,
        title: pr.title,
        subtitle: pr.subtitle,
        description: pr.description,
        code: pr.code,
        category: pr.category,
        minStakeGhs: String(pr.minStakeGhs),
        active: pr.active,
        endsAt: pr.endsAt
      }).onConflictDoNothing({ target: promotions.id });
    }
    for (const u of store.users) {
      const normalizedEmail = u.email.trim().toLowerCase();
      await db.insert(users).values({
        id: u.id,
        uid: null,
        accountId: u.accountId,
        email: normalizedEmail,
        passwordHash: u.passwordHash,
        role: u.role,
        status: u.status,
        fullName: u.fullName,
        phone: u.phone,
        dateOfBirth: u.dateOfBirth,
        ageVerified: u.ageVerified,
        emailVerified: u.emailVerified,
        phoneVerified: u.phoneVerified,
        verificationCode: u.verificationCode ?? null,
        phoneVerificationCode: u.phoneVerificationCode ?? null,
        resetTokenHash: u.resetTokenHash ?? null,
        resetTokenExpiresAt: u.resetTokenExpiresAt ?? null,
        kycStatus: u.kycStatus,
        kycIdType: u.kycIdType ?? null,
        kycIdNumberMasked: u.kycIdNumberMasked ?? null,
        dailyDepositLimitGhs: String(u.dailyDepositLimitGhs),
        dailyLossLimitGhs: String(u.dailyLossLimitGhs),
        selfExcludedUntil: u.selfExcludedUntil,
        referredBySubAdminId: u.referredBySubAdminId,
        referralCodeUsed: u.referralCodeUsed,
        createdAt: new Date(u.createdAt),
        updatedAt: new Date(u.updatedAt)
      }).onConflictDoUpdate({
        target: users.id,
        set: {
          email: normalizedEmail,
          passwordHash: u.passwordHash,
          role: u.role,
          status: u.status,
          fullName: u.fullName,
          phone: u.phone,
          emailVerified: u.emailVerified,
          phoneVerified: u.phoneVerified,
          verificationCode: u.verificationCode ?? null,
          phoneVerificationCode: u.phoneVerificationCode ?? null,
          resetTokenHash: u.resetTokenHash ?? null,
          resetTokenExpiresAt: u.resetTokenExpiresAt ?? null,
          kycStatus: u.kycStatus,
          kycIdType: u.kycIdType ?? null,
          kycIdNumberMasked: u.kycIdNumberMasked ?? null,
          dailyDepositLimitGhs: String(u.dailyDepositLimitGhs),
          dailyLossLimitGhs: String(u.dailyLossLimitGhs),
          selfExcludedUntil: u.selfExcludedUntil,
          updatedAt: new Date(u.updatedAt)
        }
      });
    }
    for (const w of store.wallets) {
      await db.insert(wallets).values({
        userId: w.userId,
        currency: w.currency,
        availableBalance: String(w.availableBalance),
        pendingBalance: String(w.pendingBalance),
        totalDeposits: String(w.totalDeposits),
        totalWithdrawals: String(w.totalWithdrawals),
        totalStakes: String(w.totalStakes),
        totalWinnings: String(w.totalWinnings),
        updatedAt: new Date(w.updatedAt)
      }).onConflictDoUpdate({
        target: wallets.userId,
        set: {
          availableBalance: String(w.availableBalance),
          pendingBalance: String(w.pendingBalance),
          totalDeposits: String(w.totalDeposits),
          totalWithdrawals: String(w.totalWithdrawals),
          totalStakes: String(w.totalStakes),
          totalWinnings: String(w.totalWinnings),
          updatedAt: new Date(w.updatedAt)
        }
      });
    }
    for (const tx of store.transactions.slice(0, 100)) {
      await db.insert(transactions).values({
        id: tx.id,
        reference: tx.reference,
        idempotencyKey: tx.idempotencyKey,
        userId: tx.userId,
        type: tx.type,
        debitAccount: tx.debitAccount,
        creditAccount: tx.creditAccount,
        amountGhs: String(tx.amountGhs),
        balanceBeforeGhs: String(tx.balanceBeforeGhs),
        balanceAfterGhs: String(tx.balanceAfterGhs),
        description: tx.description,
        metadata: tx.metadata,
        createdAt: new Date(tx.createdAt)
      }).onConflictDoNothing({ target: transactions.id });
    }
    for (const b of store.bets.slice(0, 100)) {
      const inserted = await db.insert(bets).values({
        id: b.id,
        reference: b.reference,
        idempotencyKey: b.idempotencyKey,
        userId: b.userId,
        subAdminId: b.subAdminId,
        betType: b.betType,
        mode: b.mode,
        stakeGhs: String(b.stakeGhs),
        combinedOdds: String(b.combinedOdds),
        potentialWinGhs: String(b.potentialWinGhs),
        status: b.status,
        settledAt: b.settledAt,
        createdAt: new Date(b.createdAt)
      }).onConflictDoUpdate({
        target: bets.id,
        set: { status: b.status, settledAt: b.settledAt }
      }).returning({ id: bets.id });
      if (inserted[0]) {
        const existingSels = await db.select({ id: betSelections.id }).from(betSelections).where(eq(betSelections.betId, b.id)).limit(1);
        if (existingSels.length === 0) {
          for (const s of b.selections) {
            await db.insert(betSelections).values({
              betId: b.id,
              fixtureId: s.fixtureId,
              matchLabel: s.matchLabel,
              leagueName: s.leagueName,
              marketKey: s.marketKey,
              marketLabel: s.marketLabel,
              selectionKey: s.selectionKey,
              selectionLabel: s.selectionLabel,
              oddsTaken: String(s.oddsTaken),
              oddsSource: s.oddsSource,
              status: s.status
            });
          }
        }
      }
    }
    for (const d of store.deposits.slice(0, 100)) {
      await db.insert(deposits).values({
        id: d.id,
        reference: d.reference,
        idempotencyKey: d.idempotencyKey,
        userId: d.userId,
        providerCode: d.providerCode,
        mode: d.mode,
        amountGhs: String(d.amountGhs),
        phone: d.phone,
        status: d.status,
        providerReference: d.providerReference,
        checkoutUrl: d.checkoutUrl,
        statusMessage: d.statusMessage,
        verifiedAt: d.verifiedAt,
        createdAt: new Date(d.createdAt)
      }).onConflictDoUpdate({
        target: deposits.id,
        set: { status: d.status, statusMessage: d.statusMessage, verifiedAt: d.verifiedAt }
      });
    }
    for (const wd of store.withdrawals.slice(0, 100)) {
      await db.insert(withdrawals).values({
        id: wd.id,
        reference: wd.reference,
        userId: wd.userId,
        providerCode: wd.providerCode,
        amountGhs: String(wd.amountGhs),
        accountDetails: wd.accountDetails,
        status: wd.status,
        reviewedBy: wd.reviewedBy,
        reviewNote: wd.reviewNote,
        reviewedAt: wd.reviewedAt,
        createdAt: new Date(wd.createdAt)
      }).onConflictDoUpdate({
        target: withdrawals.id,
        set: { status: wd.status, reviewedBy: wd.reviewedBy, reviewNote: wd.reviewNote, reviewedAt: wd.reviewedAt }
      });
    }
    for (const wh of store.webhookEvents.slice(0, 50)) {
      await db.insert(webhookEvents).values({
        id: wh.id,
        providerCode: wh.providerCode,
        eventType: wh.eventType,
        reference: wh.reference,
        signatureValid: wh.signatureValid,
        payload: wh.payload,
        processingStatus: wh.processingStatus,
        note: wh.note,
        createdAt: new Date(wh.createdAt)
      }).onConflictDoNothing({ target: webhookEvents.id });
    }
    for (const sa of store.subAdmins) {
      await db.insert(subAdmins).values({
        userId: sa.userId,
        referralCode: sa.referralCode,
        status: sa.status,
        permissions: sa.permissions,
        platformSharePercent: String(sa.platformSharePercent),
        agentSharePercent: String(sa.agentSharePercent),
        createdAt: new Date(sa.createdAt)
      }).onConflictDoUpdate({
        target: subAdmins.userId,
        set: { status: sa.status }
      });
    }
    for (const c of store.commissions.slice(0, 100)) {
      await db.insert(commissions).values({
        id: c.id,
        subAdminId: c.subAdminId,
        userId: c.userId,
        betId: c.betId,
        betReference: c.betReference,
        eligibleAmountGhs: String(c.eligibleAmountGhs),
        platformShareGhs: String(c.platformShareGhs),
        agentShareGhs: String(c.agentShareGhs),
        status: c.status,
        createdAt: new Date(c.createdAt)
      }).onConflictDoNothing({ target: commissions.id });
    }
    for (const n of store.notifications.slice(0, 50)) {
      await db.insert(notifications).values({
        id: n.id,
        userId: n.userId,
        category: n.category,
        title: n.title,
        message: n.message,
        readBy: n.readBy,
        createdAt: new Date(n.createdAt)
      }).onConflictDoUpdate({
        target: notifications.id,
        set: { readBy: n.readBy }
      });
    }
    for (const tk of store.supportTickets.slice(0, 50)) {
      await db.insert(supportTickets).values({
        id: tk.id,
        userId: tk.userId,
        subject: tk.subject,
        message: tk.message,
        status: tk.status,
        adminReply: tk.adminReply,
        createdAt: new Date(tk.createdAt),
        updatedAt: new Date(tk.updatedAt)
      }).onConflictDoUpdate({
        target: supportTickets.id,
        set: { status: tk.status, adminReply: tk.adminReply, updatedAt: new Date(tk.updatedAt) }
      });
    }
    for (const lh of store.loginHistory.slice(0, 50)) {
      await db.insert(loginHistory).values({
        id: lh.id,
        userId: lh.userId,
        ipAddress: lh.ipAddress,
        userAgent: lh.userAgent,
        success: lh.success,
        createdAt: new Date(lh.createdAt)
      }).onConflictDoNothing({ target: loginHistory.id });
    }
    for (const al of store.auditLogs.slice(0, 50)) {
      await db.insert(auditLogs).values({
        id: al.id,
        actorUserId: al.actorUserId,
        actorEmail: al.actorEmail,
        action: al.action,
        targetType: al.targetType,
        targetId: al.targetId,
        details: al.details,
        createdAt: new Date(al.createdAt)
      }).onConflictDoNothing({ target: auditLogs.id });
    }
    const existingStandings = await db.select({ id: standings.id }).from(standings).limit(1);
    if (existingStandings.length === 0) {
      for (const s of store.standings) {
        await db.insert(standings).values({
          leagueId: s.leagueId,
          teamId: s.teamId,
          position: s.position,
          played: s.played,
          won: s.won,
          drawn: s.drawn,
          lost: s.lost,
          gf: s.gf,
          ga: s.ga,
          points: s.points
        });
      }
    }
  } catch (error) {
    const pgCode = getPgCode(error);
    const pgMsg = getPgMessage(error);
    if (pgCode === "42P01") {
      console.warn(`[db] Snapshot sync skipped for unmigrated table (${pgCode}): ${pgMsg}`);
      return;
    }
    console.error(`[db] Cloud SQL sync failed (code=${pgCode || "NONE"}): ${pgMsg}`);
    throw new Error("Database synchronization failed. Please try again later.", { cause: error });
  }
}
async function loadStoreSnapshotFromSql(seedFallback) {
  if (!isSqlConfigured()) return seedFallback;
  const db = getDb();
  try {
    const sqlUsers = await withPgRetry(() => db.select().from(users));
    if (sqlUsers.length === 0) {
      try {
        await syncStoreSnapshotToSql(seedFallback);
      } catch (seedErr) {
        console.warn(
          `[db] Initial seed sync deferred (code=${getPgCode(seedErr) || "NONE"}): ${getPgMessage(seedErr)}`
        );
      }
      return seedFallback;
    }
    const [
      sqlWallets,
      sqlTxs,
      sqlLeagues,
      sqlTeams,
      sqlStandings,
      sqlFixtures,
      sqlMarkets,
      sqlBets,
      sqlBetSels,
      sqlProviders,
      sqlDeposits,
      sqlWithdrawals,
      sqlWebhooks,
      sqlSubAdmins,
      sqlCommissions,
      sqlNotifications,
      sqlPromos,
      sqlTickets,
      sqlLoginHistory,
      sqlAuditLogs,
      sqlState
    ] = await Promise.all([
      db.select().from(wallets),
      db.select().from(transactions),
      db.select().from(leagues),
      db.select().from(teams),
      db.select().from(standings),
      db.select().from(fixtures),
      db.select().from(markets),
      db.select().from(bets),
      db.select().from(betSelections),
      db.select().from(paymentProviders),
      db.select().from(deposits),
      db.select().from(withdrawals),
      db.select().from(webhookEvents),
      db.select().from(subAdmins),
      db.select().from(commissions),
      db.select().from(notifications),
      db.select().from(promotions),
      db.select().from(supportTickets),
      db.select().from(loginHistory),
      db.select().from(auditLogs),
      db.select().from(platformState).where(eq(platformState.key, "settings")).limit(1)
    ]);
    return {
      users: sqlUsers.map((u) => ({
        id: u.id,
        accountId: u.accountId,
        email: u.email,
        passwordHash: u.passwordHash,
        role: u.role,
        status: u.status,
        fullName: u.fullName,
        phone: u.phone,
        dateOfBirth: u.dateOfBirth,
        ageVerified: u.ageVerified,
        emailVerified: u.emailVerified,
        phoneVerified: u.phoneVerified,
        verificationCode: u.verificationCode,
        phoneVerificationCode: u.phoneVerificationCode,
        resetTokenHash: u.resetTokenHash,
        resetTokenExpiresAt: u.resetTokenExpiresAt,
        kycStatus: u.kycStatus,
        kycIdType: u.kycIdType,
        kycIdNumberMasked: u.kycIdNumberMasked,
        dailyDepositLimitGhs: Number(u.dailyDepositLimitGhs),
        dailyLossLimitGhs: Number(u.dailyLossLimitGhs),
        selfExcludedUntil: u.selfExcludedUntil,
        referredBySubAdminId: u.referredBySubAdminId,
        referralCodeUsed: u.referralCodeUsed,
        createdAt: u.createdAt.toISOString(),
        updatedAt: u.updatedAt.toISOString()
      })),
      wallets: sqlWallets.map((w) => ({
        userId: w.userId,
        currency: "GHS",
        availableBalance: Number(w.availableBalance),
        pendingBalance: Number(w.pendingBalance),
        totalDeposits: Number(w.totalDeposits),
        totalWithdrawals: Number(w.totalWithdrawals),
        totalStakes: Number(w.totalStakes),
        totalWinnings: Number(w.totalWinnings),
        updatedAt: w.updatedAt.toISOString()
      })),
      transactions: sqlTxs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((tx) => ({
        id: tx.id,
        reference: tx.reference,
        idempotencyKey: tx.idempotencyKey,
        userId: tx.userId,
        type: tx.type,
        debitAccount: tx.debitAccount,
        creditAccount: tx.creditAccount,
        amountGhs: Number(tx.amountGhs),
        balanceBeforeGhs: Number(tx.balanceBeforeGhs),
        balanceAfterGhs: Number(tx.balanceAfterGhs),
        description: tx.description,
        metadata: tx.metadata ?? {},
        createdAt: tx.createdAt.toISOString()
      })),
      leagues: sqlLeagues.length > 0 ? sqlLeagues.map((l) => ({
        id: l.id,
        externalId: l.externalId ?? void 0,
        provider: l.provider,
        name: l.name,
        country: l.country,
        category: l.category,
        badgeCode: l.badgeCode,
        accentColor: l.accentColor,
        priority: l.priority
      })) : seedFallback.leagues,
      teams: sqlTeams.length > 0 ? sqlTeams.map((t) => ({
        id: t.id,
        externalId: t.externalId ?? void 0,
        provider: t.provider,
        name: t.name,
        shortName: t.shortName,
        country: t.country,
        primaryColor: t.primaryColor,
        secondaryColor: t.secondaryColor,
        rating: Number(t.rating),
        avgGoalsScored: Number(t.avgGoalsScored),
        avgGoalsConceded: Number(t.avgGoalsConceded),
        recentForm: t.recentForm
      })) : seedFallback.teams,
      standings: sqlStandings.length > 0 ? sqlStandings.map((s) => ({
        leagueId: s.leagueId,
        position: s.position,
        teamId: s.teamId,
        played: s.played,
        won: s.won,
        drawn: s.drawn,
        lost: s.lost,
        gf: s.gf,
        ga: s.ga,
        points: s.points
      })) : seedFallback.standings,
      fixtures: sqlFixtures.length > 0 ? sqlFixtures.map((f) => ({
        id: f.id,
        externalId: f.externalId ?? void 0,
        provider: f.provider,
        leagueId: f.leagueId,
        homeTeamId: f.homeTeamId,
        awayTeamId: f.awayTeamId,
        category: f.category,
        kickoffAt: f.kickoffAt,
        status: f.status,
        minute: f.minute,
        homeScore: f.homeScore,
        awayScore: f.awayScore,
        popular: f.popular,
        h2hHomeEdge: Number(f.h2hHomeEdge),
        venue: f.venue,
        events: f.events ?? [],
        externalBookmakerOdds: f.externalBookmakerOdds ?? void 0,
        updatedAt: f.updatedAt.toISOString()
      })) : seedFallback.fixtures,
      markets: sqlMarkets.length > 0 ? sqlMarkets.map((m) => ({
        key: m.key,
        label: m.label,
        enabled: m.enabled,
        marginPercent: Number(m.marginPercent),
        minOdds: Number(m.minOdds),
        maxOdds: Number(m.maxOdds)
      })) : seedFallback.markets,
      bets: sqlBets.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((b) => ({
        id: b.id,
        reference: b.reference,
        idempotencyKey: b.idempotencyKey,
        userId: b.userId,
        subAdminId: b.subAdminId,
        betType: b.betType,
        mode: b.mode,
        stakeGhs: Number(b.stakeGhs),
        combinedOdds: Number(b.combinedOdds),
        potentialWinGhs: Number(b.potentialWinGhs),
        status: b.status,
        settledAt: b.settledAt,
        createdAt: b.createdAt.toISOString(),
        selections: sqlBetSels.filter((s) => s.betId === b.id).map((s) => ({
          fixtureId: s.fixtureId,
          matchLabel: s.matchLabel,
          leagueName: s.leagueName,
          marketKey: s.marketKey,
          marketLabel: s.marketLabel,
          selectionKey: s.selectionKey,
          selectionLabel: s.selectionLabel,
          oddsTaken: Number(s.oddsTaken),
          oddsSource: s.oddsSource,
          status: s.status
        }))
      })),
      paymentProviders: sqlProviders.length > 0 ? sqlProviders.map((p) => ({
        code: p.code,
        name: p.name,
        category: p.category,
        enabled: p.enabled,
        mode: p.mode,
        supportsDirectInit: p.supportsDirectInit,
        supportsWebhook: p.supportsWebhook,
        minDepositGhs: Number(p.minDepositGhs),
        maxDepositGhs: Number(p.maxDepositGhs),
        minWithdrawGhs: Number(p.minWithdrawGhs),
        maxWithdrawGhs: Number(p.maxWithdrawGhs),
        docsUrl: p.docsUrl,
        envKeys: p.envKeys ?? [],
        notes: p.notes
      })) : seedFallback.paymentProviders,
      deposits: sqlDeposits.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((d) => ({
        id: d.id,
        reference: d.reference,
        idempotencyKey: d.idempotencyKey,
        userId: d.userId,
        providerCode: d.providerCode,
        mode: d.mode,
        amountGhs: Number(d.amountGhs),
        phone: d.phone,
        status: d.status,
        providerReference: d.providerReference,
        checkoutUrl: d.checkoutUrl,
        statusMessage: d.statusMessage,
        verifiedAt: d.verifiedAt,
        createdAt: d.createdAt.toISOString()
      })),
      withdrawals: sqlWithdrawals.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((w) => ({
        id: w.id,
        reference: w.reference,
        userId: w.userId,
        providerCode: w.providerCode,
        amountGhs: Number(w.amountGhs),
        accountDetails: w.accountDetails,
        status: w.status,
        reviewedBy: w.reviewedBy,
        reviewNote: w.reviewNote,
        reviewedAt: w.reviewedAt,
        createdAt: w.createdAt.toISOString()
      })),
      webhookEvents: sqlWebhooks.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((wh) => ({
        id: wh.id,
        providerCode: wh.providerCode,
        eventType: wh.eventType,
        reference: wh.reference,
        signatureValid: wh.signatureValid,
        payload: wh.payload ?? {},
        processingStatus: wh.processingStatus,
        note: wh.note,
        createdAt: wh.createdAt.toISOString()
      })),
      subAdmins: sqlSubAdmins.map((sa) => ({
        userId: sa.userId,
        referralCode: sa.referralCode,
        status: sa.status,
        permissions: sa.permissions ?? [],
        platformSharePercent: Number(sa.platformSharePercent),
        agentSharePercent: Number(sa.agentSharePercent),
        createdAt: sa.createdAt.toISOString()
      })),
      commissions: sqlCommissions.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((c) => ({
        id: c.id,
        subAdminId: c.subAdminId,
        userId: c.userId,
        betId: c.betId,
        betReference: c.betReference,
        eligibleAmountGhs: Number(c.eligibleAmountGhs),
        platformShareGhs: Number(c.platformShareGhs),
        agentShareGhs: Number(c.agentShareGhs),
        status: c.status,
        createdAt: c.createdAt.toISOString()
      })),
      notifications: sqlNotifications.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((n) => ({
        id: n.id,
        userId: n.userId,
        category: n.category,
        title: n.title,
        message: n.message,
        readBy: n.readBy ?? [],
        createdAt: n.createdAt.toISOString()
      })),
      promotions: sqlPromos.length > 0 ? sqlPromos.map((p) => ({
        id: p.id,
        title: p.title,
        subtitle: p.subtitle,
        description: p.description,
        code: p.code,
        category: p.category,
        minStakeGhs: Number(p.minStakeGhs),
        active: p.active,
        endsAt: p.endsAt
      })) : seedFallback.promotions,
      supportTickets: sqlTickets.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((tk) => ({
        id: tk.id,
        userId: tk.userId,
        subject: tk.subject,
        message: tk.message,
        status: tk.status,
        adminReply: tk.adminReply,
        createdAt: tk.createdAt.toISOString(),
        updatedAt: tk.updatedAt.toISOString()
      })),
      loginHistory: sqlLoginHistory.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((lh) => ({
        id: lh.id,
        userId: lh.userId,
        ipAddress: lh.ipAddress,
        userAgent: lh.userAgent,
        success: lh.success,
        createdAt: lh.createdAt.toISOString()
      })),
      auditLogs: sqlAuditLogs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((al) => ({
        id: al.id,
        actorUserId: al.actorUserId,
        actorEmail: al.actorEmail,
        action: al.action,
        targetType: al.targetType,
        targetId: al.targetId,
        details: al.details,
        createdAt: al.createdAt.toISOString()
      })),
      settings: sqlState[0]?.value ?? seedFallback.settings
    };
  } catch (error) {
    console.error("Failed loading store from Cloud SQL:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}

// server/store.ts
var DatabaseNotConfiguredError = class extends Error {
  constructor(message = "Persistent PostgreSQL database is required in production. Configure DATABASE_URL (or POSTGRES_URL) in Vercel Environment Variables.") {
    super(message);
    this.status = 503;
    this.code = "DATABASE_NOT_CONFIGURED";
    this.name = "DatabaseNotConfiguredError";
  }
};
function assertProductionDatabaseConfigured() {
  if (isProductionRuntime() && !isDatabaseConfigured()) {
    throw new DatabaseNotConfiguredError();
  }
}
var DATA_DIR = path.resolve(process.cwd(), "server", "data");
var STORE_FILE = path.join(DATA_DIR, "store.json");
var memoryStore = null;
var sqlHydrated = false;
var sqlRetryAfterMs = 0;
var hydrationPromise = null;
var syncQueue = Promise.resolve();
function hasSqlEnv() {
  return isDatabaseConfigured();
}
var syncInFlight = false;
var syncPendingSnapshot = null;
function extractPgErrorCode(err) {
  let current = err;
  for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
    const code = current.code;
    if (typeof code === "string" && code) return code;
    current = current.cause;
  }
  return "";
}
function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}
function normalizeStorePolicies(store) {
  if (Array.isArray(store.paymentProviders)) {
    for (const p of store.paymentProviders) {
      if (!Number.isFinite(p.minDepositGhs) || p.minDepositGhs < 200) {
        p.minDepositGhs = 200;
      }
      if (!Number.isFinite(p.maxDepositGhs) || p.maxDepositGhs < p.minDepositGhs) {
        p.maxDepositGhs = 5e4;
      }
      p.minWithdrawGhs = 1;
      if (!Number.isFinite(p.maxWithdrawGhs) || p.maxWithdrawGhs < 1e5) {
        p.maxWithdrawGhs = 1e5;
      }
    }
  }
  const mp = store.paymentProviders?.find((p) => p.code === "MARKUP_PAY");
  if (mp) {
    mp.enabled = true;
    mp.supportsDirectInit = true;
    mp.supportsWebhook = true;
    mp.minDepositGhs = Math.max(200, mp.minDepositGhs ?? 200);
    mp.docsUrl = "https://docs.markuppay.com/";
    mp.envKeys = [
      "MARKUP_PAY_API_KEY",
      "MARKUP_PAY_API_SECRET",
      "MARKUP_PAY_WEBHOOK_SECRET"
    ];
    mp.notes = "Exclusive STRIKEBET deposit gateway (MarkupPay API v1). Credits wallet only after verified payment confirmation.";
    const mpStatus = getMarkupPayConfigStatus();
    if (mpStatus.configured && mpStatus.keyType !== "TEST") {
      mp.mode = "LIVE";
    }
  }
  if (store.settings) {
    const explicitProvider = process.env.ACTIVE_FOOTBALL_PROVIDER?.trim().toUpperCase();
    if (explicitProvider === "HIGHLIGHTLY") {
      store.settings.activeFootballProvider = "HIGHLIGHTLY";
    } else if (process.env.API_FOOTBALL_KEY?.trim() || explicitProvider === "API_FOOTBALL") {
      store.settings.activeFootballProvider = "API_FOOTBALL";
    } else if (!store.settings.activeFootballProvider) {
      store.settings.activeFootballProvider = "API_FOOTBALL";
    }
    store.settings.useIndependentOdds = true;
  }
  if (!Array.isArray(store.betSlips)) store.betSlips = [];
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
  if (!Array.isArray(store.betHistory)) store.betHistory = [];
  if (!Array.isArray(store.cashoutRequests)) store.cashoutRequests = [];
  return store;
}
function getStore() {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.fixtures)) {
        memoryStore = normalizeStorePolicies(parsed);
        return memoryStore;
      }
    }
  } catch {
  }
  memoryStore = normalizeStorePolicies(createInitialStore());
  return memoryStore;
}
async function ensureStoreHydrated() {
  const baseline = getStore();
  if (sqlHydrated || !hasSqlEnv() || Date.now() < sqlRetryAfterMs) {
    return baseline;
  }
  if (!hydrationPromise) {
    hydrationPromise = loadStoreSnapshotFromSql(baseline).then(async (hydrated) => {
      memoryStore = normalizeStorePolicies(hydrated);
      try {
        const [published, acks] = await Promise.all([
          loadSqlPublishedGames(),
          loadSqlWinCelebrationAcks()
        ]);
        if (published) {
          mergePublishedGamesIntoStore(memoryStore, published);
        }
        for (const bet of memoryStore.bets) {
          if (!bet.winCelebratedAt && acks[bet.id]) {
            bet.winCelebratedAt = acks[bet.id];
          }
        }
      } catch (subErr) {
        console.warn(
          "[db] Supplemental published games / win ack hydration skipped:",
          subErr instanceof Error ? subErr.message : "unknown"
        );
      }
      sqlHydrated = true;
      sqlRetryAfterMs = 0;
      return memoryStore;
    }).catch((err) => {
      const pgCode = extractPgErrorCode(err);
      if (pgCode === "42P01") {
        console.warn(
          "[db] PostgreSQL tables are not initialized yet (42P01); serving baseline store until schema is pushed."
        );
        sqlHydrated = true;
        return baseline;
      }
      const msg = err instanceof Error ? err.message : "unknown error";
      console.warn(
        `[db] PostgreSQL hydration unavailable (${pgCode || msg}); falling back to baseline store for 60s.`
      );
      sqlRetryAfterMs = Date.now() + 6e4;
      return baseline;
    }).finally(() => {
      hydrationPromise = null;
    });
  }
  return hydrationPromise;
}
function drainSyncQueue() {
  if (syncInFlight || !syncPendingSnapshot) return;
  const snapshot = syncPendingSnapshot;
  syncPendingSnapshot = null;
  syncInFlight = true;
  syncQueue = syncQueue.then(async () => {
    if (!sqlHydrated && Date.now() >= sqlRetryAfterMs) {
      await ensureStoreHydrated();
    }
    await syncStoreSnapshotToSql(snapshot);
  }).catch((err) => {
    const code = extractPgErrorCode(err);
    const msg = err instanceof Error ? err.message : "unknown error";
    console.error(`[db] Background PostgreSQL persistence error (code=${code || "NONE"}): ${msg}`);
  }).finally(() => {
    syncInFlight = false;
    if (syncPendingSnapshot) {
      drainSyncQueue();
    }
  });
}
function persistStore() {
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
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), "utf8");
    fs.renameSync(tmpFile, STORE_FILE);
  } catch (err) {
    console.error("Local store persistence skipped:", err);
  }
}
async function persistUserAndWallet(user, wallet) {
  assertProductionDatabaseConfigured();
  let persistedToSql = false;
  let sqlError;
  if (hasSqlEnv()) {
    try {
      await upsertSqlUserAndWallet(user, wallet);
      persistedToSql = true;
    } catch (err) {
      const code = extractPgErrorCode(err);
      const msg = err instanceof Error ? err.message : "unknown";
      sqlError = code || msg;
      console.error(
        `[auth][db] Targeted user/wallet SQL upsert failed (code=${code || "NONE"}): ${msg}`
      );
      if (isProductionRuntime()) {
        throw new Error(`Persistent database write failed (${code || "DB_WRITE_ERROR"}).`);
      }
    }
  }
  persistStore();
  return { persistedToSql, sqlError };
}
function mergeDepositIntoStore(store, dep) {
  const idx = store.deposits.findIndex((d) => d.id === dep.id || d.reference === dep.reference);
  if (idx >= 0) {
    store.deposits[idx] = dep;
  } else {
    store.deposits.unshift(dep);
  }
  return dep;
}
async function persistDepositToSql(deposit) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  mergeDepositIntoStore(store, deposit);
  if (hasSqlEnv()) {
    await upsertSqlDeposit(deposit);
  }
  persistStore();
}
async function resolveDepositByRefOrId(idOrRef) {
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
      console.error("[payments][db] Live deposit lookup failed:", code || (err instanceof Error ? err.message : "unknown"));
      if (isProductionRuntime()) throw err;
    }
  }
  return store.deposits.find(
    (d) => d.id === idOrRef || d.reference === idOrRef || d.providerReference === idOrRef
  ) ?? null;
}
async function resolveDepositByIdempotencyKey(key) {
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
      console.error("[payments][db] Deposit idempotency lookup failed:", code || (err instanceof Error ? err.message : "unknown"));
      if (isProductionRuntime()) throw err;
    }
  }
  return store.deposits.find((d) => d.idempotencyKey === key) ?? null;
}
async function persistWebhookEventToSql(wh) {
  const store = getStore();
  if (!store.webhookEvents.some((e) => e.id === wh.id)) {
    store.webhookEvents.unshift(wh);
  }
  if (hasSqlEnv()) {
    try {
      await insertSqlWebhookEvent(wh);
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error("[webhooks][db] Webhook event SQL insert failed:", code || (err instanceof Error ? err.message : "unknown"));
      if (isProductionRuntime()) throw err;
    }
  }
  persistStore();
}
async function creditDepositAtomicallyToSql(params) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  const verifiedAt = params.deposit.verifiedAt ?? (/* @__PURE__ */ new Date()).toISOString();
  if (hasSqlEnv()) {
    await upsertSqlDeposit(params.deposit);
    const result = await creditSqlDepositAtomically({
      depositId: params.deposit.id,
      depositStatusMessage: params.statusMessage,
      verifiedAt,
      providerReference: params.providerReference ?? params.deposit.providerReference,
      txId: generateId("tx"),
      txReference: generateReference("TXN"),
      idempotencyKey: params.idempotencyKey,
      userId: params.deposit.userId,
      amountGhs: params.deposit.amountGhs,
      debitAccount: params.debitAccount,
      creditAccount: `USER_WALLET:${params.deposit.userId}`,
      description: params.description,
      metadata: params.metadata ?? {}
    });
    const finalDeposit = result.deposit ?? {
      ...params.deposit,
      status: "VERIFIED",
      statusMessage: params.statusMessage,
      verifiedAt
    };
    mergeDepositIntoStore(store, finalDeposit);
    const finalWallet = result.wallet ?? getOrCreateWallet(store, params.deposit.userId);
    const wIdx = store.wallets.findIndex((w) => w.userId === finalWallet.userId);
    if (wIdx >= 0) {
      store.wallets[wIdx] = finalWallet;
    } else {
      store.wallets.push(finalWallet);
    }
    if (result.tx && !store.transactions.some((t) => t.id === result.tx.id)) {
      store.transactions.unshift(result.tx);
    }
    persistStore();
    return {
      duplicate: result.duplicate,
      deposit: finalDeposit,
      wallet: finalWallet,
      tx: result.tx
    };
  }
  const ledger = applyLedgerMutation(store, {
    userId: params.deposit.userId,
    type: "DEPOSIT",
    amountGhs: params.deposit.amountGhs,
    idempotencyKey: params.idempotencyKey,
    debitAccount: params.debitAccount,
    creditAccount: `USER_WALLET:${params.deposit.userId}`,
    description: params.description,
    metadata: params.metadata ?? {}
  });
  params.deposit.status = "VERIFIED";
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
    tx: ledger.tx
  };
}
async function refreshWalletOverviewFromSql(userId) {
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
          transactions: fresh.transactions
        };
      }
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error("[wallet][db] Fresh wallet overview SQL read failed:", code || (err instanceof Error ? err.message : "unknown"));
      if (isProductionRuntime()) throw err;
    }
  }
  return {
    wallet: getOrCreateWallet(store, userId),
    deposits: store.deposits.filter((d) => d.userId === userId),
    withdrawals: store.withdrawals.filter((w) => w.userId === userId),
    transactions: store.transactions.filter((t) => t.userId === userId)
  };
}
async function refreshAdminStoreFromSql() {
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
    console.error("[admin][db] Fresh admin SQL read failed:", code || (err instanceof Error ? err.message : "unknown"));
    if (isProductionRuntime()) throw err;
  }
  return store;
}
function mergeResolvedUser(store, resolved) {
  const existingIdx = store.users.findIndex((u) => u.id === resolved.user.id);
  if (existingIdx >= 0) {
    store.users[existingIdx] = resolved.user;
  } else {
    store.users.push(resolved.user);
  }
  if (resolved.wallet) {
    const walletIdx = store.wallets.findIndex((w) => w.userId === resolved.wallet.userId);
    if (walletIdx >= 0) {
      store.wallets[walletIdx] = resolved.wallet;
    } else {
      store.wallets.push(resolved.wallet);
    }
  }
  return resolved.user;
}
async function resolveUserById(userId) {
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
      "[auth][db] Live user lookup by ID failed:",
      extractPgErrorCode(err) || (err instanceof Error ? err.message : "unknown")
    );
    return null;
  }
}
async function resolveUserByEmail(email, options) {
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
      if (cached) return cached;
      return null;
    } catch (err) {
      console.error(
        "[auth][db] Live user lookup by email failed; falling back to store cache:",
        extractPgErrorCode(err) || (err instanceof Error ? err.message : "unknown")
      );
      return cached ?? null;
    }
  }
  return cached ?? null;
}
function getOrCreateWallet(store, userId) {
  let wallet = store.wallets.find((w) => w.userId === userId);
  if (!wallet) {
    wallet = {
      userId,
      currency: "GHS",
      availableBalance: 0,
      pendingBalance: 0,
      totalDeposits: 0,
      totalWithdrawals: 0,
      totalStakes: 0,
      totalWinnings: 0,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    store.wallets.push(wallet);
  }
  return wallet;
}
function roundMoney(value) {
  return Math.round(value * 100) / 100;
}
function applyLedgerMutation(store, params) {
  const existing = store.transactions.find((t) => t.idempotencyKey === params.idempotencyKey);
  const wallet = getOrCreateWallet(store, params.userId);
  if (existing) {
    return { duplicate: true, tx: existing, wallet };
  }
  const amount = roundMoney(params.amountGhs);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Ledger amount must be a positive number.");
  }
  const before = roundMoney(wallet.availableBalance);
  let after = before;
  switch (params.type) {
    case "DEPOSIT":
      after = roundMoney(before + amount);
      wallet.totalDeposits = roundMoney(wallet.totalDeposits + amount);
      break;
    case "WITHDRAWAL_HOLD":
      if (before < amount) throw new Error("Insufficient available balance.");
      after = roundMoney(before - amount);
      wallet.pendingBalance = roundMoney(wallet.pendingBalance + amount);
      break;
    case "WITHDRAWAL_RELEASE":
      wallet.pendingBalance = roundMoney(Math.max(0, wallet.pendingBalance - amount));
      after = roundMoney(before + amount);
      break;
    case "WITHDRAWAL_PAID":
      wallet.pendingBalance = roundMoney(Math.max(0, wallet.pendingBalance - amount));
      wallet.totalWithdrawals = roundMoney(wallet.totalWithdrawals + amount);
      after = before;
      break;
    case "BET_STAKE":
      if (before < amount) throw new Error("Insufficient available balance for stake.");
      after = roundMoney(before - amount);
      wallet.totalStakes = roundMoney(wallet.totalStakes + amount);
      break;
    case "BET_WIN":
      after = roundMoney(before + amount);
      wallet.totalWinnings = roundMoney(wallet.totalWinnings + amount);
      break;
    case "BET_REFUND":
      after = roundMoney(before + amount);
      wallet.totalStakes = roundMoney(Math.max(0, wallet.totalStakes - amount));
      break;
    case "COMMISSION_CREDIT":
    case "ADMIN_ADJUSTMENT":
      after = roundMoney(before + amount);
      break;
  }
  wallet.availableBalance = after;
  wallet.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  const tx = {
    id: generateId("tx"),
    reference: generateReference("TXN"),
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
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  store.transactions.unshift(tx);
  return { duplicate: false, tx, wallet };
}
function pushNotification(store, input) {
  const notif = {
    id: generateId("ntf"),
    userId: input.userId,
    category: input.category,
    title: input.title,
    message: input.message,
    readBy: [],
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  store.notifications.unshift(notif);
  return notif;
}
function pushAuditLog(store, actor, action, targetType, targetId, details) {
  const entry = {
    id: generateId("aud"),
    actorUserId: actor?.id ?? null,
    actorEmail: actor?.email ?? "SYSTEM",
    action,
    targetType,
    targetId,
    details,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  store.auditLogs.unshift(entry);
  if (hasSqlEnv()) {
    void insertSqlAuditLog(entry).catch((err) => {
      console.warn("[audit][db] Background audit log write failed:", err instanceof Error ? err.message : "unknown");
    });
  }
  return entry;
}
async function persistAuditLogToSql(store, actor, action, targetType, targetId, details) {
  assertProductionDatabaseConfigured();
  const entry = {
    id: generateId("aud"),
    actorUserId: actor?.id ?? null,
    actorEmail: actor?.email ?? "SYSTEM",
    action,
    targetType,
    targetId,
    details,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  store.auditLogs.unshift(entry);
  if (hasSqlEnv()) {
    await insertSqlAuditLog(entry);
  }
  return entry;
}
var lastSettingsSyncAtMs = 0;
var SETTINGS_SYNC_TTL_MS = 2500;
async function refreshPlatformSettingsFromSql(force = false) {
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
      "[settings][db] Fresh platform settings read failed:",
      code || (err instanceof Error ? err.message : "unknown")
    );
  }
  return store.settings;
}
async function persistSettingsToSql(settings) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  store.settings = { ...store.settings, ...settings };
  if (hasSqlEnv()) {
    await upsertSqlPlatformSettings(store.settings);
    lastSettingsSyncAtMs = Date.now();
  }
}
function mergePublishedGamesIntoStore(store, payload) {
  const pubLeagueIds = new Set(payload.leagues.map((l) => l.id));
  const pubTeamIds = new Set(payload.teams.map((t) => t.id));
  store.leagues = [
    ...payload.leagues,
    ...store.leagues.filter((l) => l.provider !== "ADMIN_PUBLISHED" && !pubLeagueIds.has(l.id))
  ];
  store.teams = [
    ...payload.teams,
    ...store.teams.filter((t) => t.provider !== "ADMIN_PUBLISHED" && !pubTeamIds.has(t.id))
  ];
  store.fixtures = [
    ...payload.fixtures,
    ...store.fixtures.filter((f) => f.provider !== "ADMIN_PUBLISHED")
  ];
}
var lastPublishedGamesSyncAtMs = 0;
var PUBLISHED_GAMES_SYNC_TTL_MS = 2500;
async function refreshPublishedGamesFromSql(force = false) {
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
      "[published-games][db] Fresh published games read failed:",
      code || (err instanceof Error ? err.message : "unknown")
    );
  }
}
async function persistPublishedGamesToSql() {
  assertProductionDatabaseConfigured();
  const store = getStore();
  const pubFixtures = store.fixtures.filter((f) => f.provider === "ADMIN_PUBLISHED");
  const referencedLeagueIds = new Set(pubFixtures.map((f) => f.leagueId));
  const referencedTeamIds = new Set(
    pubFixtures.flatMap((f) => [f.homeTeamId, f.awayTeamId])
  );
  const payload = {
    leagues: store.leagues.filter(
      (l) => l.provider === "ADMIN_PUBLISHED" || referencedLeagueIds.has(l.id)
    ),
    teams: store.teams.filter(
      (t) => t.provider === "ADMIN_PUBLISHED" || referencedTeamIds.has(t.id)
    ),
    fixtures: pubFixtures
  };
  if (hasSqlEnv()) {
    await upsertSqlPublishedGames(payload);
    lastPublishedGamesSyncAtMs = Date.now();
  }
  persistStore();
}
async function persistSettledBetToSql(bet, wallet, tx) {
  if (hasSqlEnv()) {
    try {
      await upsertSqlSettledBetAndPayout(bet, wallet, tx);
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error(
        `[bets][db] Targeted settled bet/wallet SQL upsert failed (code=${code || "NONE"}):`,
        err instanceof Error ? err.message : "unknown"
      );
      if (isProductionRuntime()) throw err;
    }
  }
  persistStore();
}
var lastWinAckSyncAtMs = 0;
async function syncWinCelebrationAcksFromSql(force = false) {
  const store = getStore();
  if (!hasSqlEnv()) return;
  if (!force && Date.now() - lastWinAckSyncAtMs < 3e3) return;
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
      "[bets][db] Win celebration ack read failed:",
      err instanceof Error ? err.message : "unknown"
    );
  }
}
async function persistWinCelebrationAckToSql(betId, ackAt) {
  if (hasSqlEnv()) {
    await upsertSqlWinCelebrationAck(betId, ackAt);
    lastWinAckSyncAtMs = Date.now();
  }
  persistStore();
}
function sanitizeUser(user) {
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
    updatedAt: user.updatedAt
  };
}

// server.ts
dotenv.config();
var app = express();
var PORT = Number(process.env.PORT) || 3e3;
function resolvePublicSiteConfig() {
  const explicitSiteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || process.env.SITE_URL?.trim() || process.env.PUBLIC_SITE_URL?.trim();
  const appUrl = process.env.APP_URL?.trim();
  const isPreviewAppUrl = Boolean(appUrl) && /(?:^https?:\/\/)?(?:ais-dev-|ais-pre-|localhost|127\.0\.0\.1)/i.test(appUrl || "");
  const configured = Boolean(explicitSiteUrl || !isPreviewAppUrl && appUrl);
  const raw = explicitSiteUrl || !isPreviewAppUrl && appUrl || "https://www.strikebet.online";
  try {
    const parsed = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
    const origin = `${parsed.protocol}//${parsed.host}`.replace(/\/+$/, "");
    const domain = parsed.hostname.toLowerCase().replace(/^www\./, "");
    return { origin, domain, configured };
  } catch {
    return { origin: "https://www.strikebet.online", domain: "strikebet.online", configured: false };
  }
}
var {
  origin: PUBLIC_SITE_URL,
  domain: PRIMARY_DOMAIN,
  configured: PUBLIC_SITE_URL_CONFIGURED
} = resolvePublicSiteConfig();
var TRUSTED_CORS_ORIGINS = /* @__PURE__ */ new Set([
  PUBLIC_SITE_URL,
  `https://${PRIMARY_DOMAIN}`,
  `https://www.${PRIMARY_DOMAIN}`,
  ...!isProductionRuntime() ? ["http://localhost:3000", "http://127.0.0.1:3000"] : []
]);
app.set("trust proxy", 1);
app.use((req, res, next) => {
  if (process.env.VERCEL) return next();
  const host = String(req.headers.host ?? "").toLowerCase().split(":")[0];
  if (host === `www.${PRIMARY_DOMAIN}`) {
    return res.redirect(301, `${PUBLIC_SITE_URL}${req.originalUrl}`);
  }
  next();
});
app.use(
  express.json({
    limit: "1mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString("utf8");
    }
  })
);
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (req.path.startsWith("/api/")) {
    const reqOrigin = String(req.headers.origin ?? "").trim();
    if (reqOrigin && TRUSTED_CORS_ORIGINS.has(reqOrigin)) {
      res.setHeader("Access-Control-Allow-Origin", reqOrigin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      res.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-Requested-With, X-Idempotency-Key"
      );
    }
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Vary", "Origin, Cookie, Authorization");
    if (req.method === "OPTIONS") {
      return res.status(204).end();
    }
  }
  next();
});
app.get("/robots.txt", (_req, res) => {
  res.type("text/plain").send(
    `User-agent: *
Allow: /
Disallow: /api/
Sitemap: ${PUBLIC_SITE_URL}/sitemap.xml
`
  );
});
app.get("/sitemap.xml", (_req, res) => {
  res.type("application/xml").send(
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${PUBLIC_SITE_URL}/</loc>
    <changefreq>hourly</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>
`
  );
});
var authLimiter = createRateLimiter({ bucket: "auth", windowMs: 6e4, max: 30 });
var registerLimiter = createRateLimiter({ bucket: "register", windowMs: 15 * 6e4, max: 15 });
var betLimiter = createRateLimiter({ bucket: "bet", windowMs: 6e4, max: 40 });
var paymentLimiter = createRateLimiter({ bucket: "pay", windowMs: 6e4, max: 25 });
function extractSessionCandidates(req) {
  const candidates = [];
  const header = req.headers.authorization;
  if (header && header.startsWith("Bearer ")) {
    const token = header.slice(7).trim();
    if (token) candidates.push({ token, source: "bearer" });
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME]?.trim();
  if (cookieToken && !candidates.some((c) => c.token === cookieToken)) {
    candidates.push({ token: cookieToken, source: "cookie" });
  }
  return candidates;
}
async function requireAuth(req, res, next) {
  try {
    assertProductionDatabaseConfigured();
    const candidates = extractSessionCandidates(req);
    if (candidates.length === 0) {
      return res.status(401).json({ error: "Authentication required. Please sign in." });
    }
    let csrfBlocked = false;
    let matched = null;
    for (const candidate of candidates) {
      if (candidate.source === "cookie" && !hasValidCookieCsrf(req)) {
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
      if (csrfBlocked && !candidates.some((c) => c.source === "bearer")) {
        return res.status(403).json({ error: "Invalid request origin." });
      }
      if (candidates.some((c) => c.source === "cookie")) {
        clearSessionCookie(req, res);
      }
      const secretStatus = getSessionSecretStatus();
      console.warn(
        `[auth] session verification failed path=${req.path} secretMode=${secretStatus.mode}`
      );
      return res.status(401).json({ error: "Session expired or invalid. Please sign in again." });
    }
    const user = await resolveUserById(matched.userId);
    if (!user) {
      if (matched.source === "cookie") {
        clearSessionCookie(req, res);
      }
      console.warn(
        `[auth] session user not found userId=${matched.userId} sqlConfigured=${isDatabaseConfigured()}`
      );
      return res.status(401).json({ error: "Account not found. Please sign in again." });
    }
    req.authUser = user;
    req.authToken = matched.token;
    next();
  } catch (err) {
    next(err);
  }
}
var OWNER_EMAIL = "nextwinservice@gmail.com";
var DEFAULT_ADMIN_PERMISSIONS = [
  "VIEW_USERS",
  "MANAGE_DEPOSITS",
  "MANAGE_WITHDRAWALS",
  "MANAGE_BETS",
  "MANAGE_SUPPORT",
  "VIEW_COMMISSIONS"
];
function isOwnerUser(user) {
  if (!user) return false;
  return user.email.toLowerCase() === OWNER_EMAIL;
}
function getCommissionSplit(store) {
  const platformPct = typeof store.settings.platformSharePercent === "number" ? Math.max(0, Math.min(100, store.settings.platformSharePercent)) : 30;
  const agentPct = typeof store.settings.agentSharePercent === "number" ? Math.max(0, Math.min(100, store.settings.agentSharePercent)) : 100 - platformPct;
  return { platformPct, agentPct };
}
function ensureOwnerSubAdminProfile(store, user) {
  store.settings.ownerEmail = OWNER_EMAIL;
  if (user.email.toLowerCase() !== OWNER_EMAIL) return;
  user.role = "ADMIN";
  user.status = "ACTIVE";
  const { platformPct, agentPct } = getCommissionSplit(store);
  let sa = store.subAdmins.find((s) => s.userId === user.id);
  if (!sa) {
    sa = {
      userId: user.id,
      referralCode: "STRIKE01",
      status: "ACTIVE",
      permissions: [...DEFAULT_ADMIN_PERMISSIONS],
      platformSharePercent: platformPct,
      agentSharePercent: agentPct,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    store.subAdmins.unshift(sa);
  } else {
    sa.status = "ACTIVE";
    sa.platformSharePercent = platformPct;
    sa.agentSharePercent = agentPct;
  }
}
function getSubAdminRecord(store, userId) {
  return store.subAdmins.find((s) => s.userId === userId) ?? null;
}
function hasAdminPermission(store, user, permission) {
  if (!user) return false;
  if (user.role === "ADMIN") return true;
  if (user.role !== "SUB_ADMIN" || user.status !== "ACTIVE") return false;
  const sa = getSubAdminRecord(store, user.id);
  if (!sa || sa.status !== "ACTIVE") return false;
  return sa.permissions.includes(permission) || sa.permissions.includes("ALL");
}
function requireAdminPermission(permission) {
  return (req, res, next) => {
    const store = getStore();
    if (!hasAdminPermission(store, req.authUser, permission)) {
      return res.status(403).json({
        error: `Insufficient permissions (${permission}). Contact the website owner.`
      });
    }
    next();
  };
}
function requireAdmin(req, res, next) {
  if (!req.authUser || req.authUser.role !== "ADMIN") {
    return res.status(403).json({ error: "Owner / Administrator access required." });
  }
  next();
}
function requireSubAdminOrAdmin(req, res, next) {
  if (!req.authUser || req.authUser.role !== "SUB_ADMIN" && req.authUser.role !== "ADMIN") {
    return res.status(403).json({ error: "Sub-admin or administrator access required." });
  }
  next();
}
function getAllowedUserIdsForOperator(store, actor) {
  if (actor.role === "ADMIN") return null;
  const ids = /* @__PURE__ */ new Set();
  for (const u of store.users) {
    if (u.referredBySubAdminId === actor.id || u.id === actor.id) {
      ids.add(u.id);
    }
  }
  return ids;
}
function settleCommissionForDeposit(deposit, store) {
  if (deposit.status !== "VERIFIED") return;
  const depositor = store.users.find((u) => u.id === deposit.userId);
  if (!depositor?.referredBySubAdminId) return;
  const subAdmin = store.subAdmins.find(
    (s) => s.userId === depositor.referredBySubAdminId && s.status === "ACTIVE"
  );
  if (!subAdmin) return;
  const commissionRefKey = `DEP:${deposit.id}`;
  if (store.commissions.some((c) => c.betId === commissionRefKey)) return;
  const { platformPct, agentPct } = getCommissionSplit(store);
  const eligible = deposit.amountGhs;
  const platformShare = Math.round(eligible * (platformPct / 100) * 100) / 100;
  const agentShare = Math.round((eligible - platformShare) * 100) / 100;
  store.commissions.unshift({
    id: generateId("com"),
    subAdminId: subAdmin.userId,
    userId: depositor.id,
    betId: commissionRefKey,
    betReference: deposit.reference,
    eligibleAmountGhs: eligible,
    platformShareGhs: platformShare,
    agentShareGhs: agentShare,
    status: "ACCRUED",
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  applyLedgerMutation(store, {
    userId: subAdmin.userId,
    type: "COMMISSION_CREDIT",
    amountGhs: agentShare,
    idempotencyKey: `commission-dep:${deposit.id}`,
    debitAccount: "PLATFORM_REFERRAL_POOL",
    creditAccount: `SUB_ADMIN_WALLET:${subAdmin.userId}`,
    description: `${agentPct}% referral commission on deposit ${deposit.reference}`,
    metadata: { depositId: deposit.id, platformShareGhs: platformShare, agentShareGhs: agentShare }
  });
  pushNotification(store, {
    userId: subAdmin.userId,
    category: "ADMIN",
    title: "Deposit Commission Accrued",
    message: `GHS ${agentShare.toFixed(2)} (${agentPct}% share) earned from ${depositor.fullName}'s verified deposit ${deposit.reference}.`
  });
}
function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string") return fwd.split(",")[0].trim();
  return req.socket.remoteAddress || "unknown";
}
function enrichFixture(fixtureId) {
  const store = getStore();
  const fixture = store.fixtures.find((f) => f.id === fixtureId);
  if (!fixture) return null;
  const league = store.leagues.find((l) => l.id === fixture.leagueId) ?? null;
  const homeTeam = store.teams.find((t) => t.id === fixture.homeTeamId) ?? null;
  const awayTeam = store.teams.find((t) => t.id === fixture.awayTeamId) ?? null;
  if (!league || !homeTeam || !awayTeam) return null;
  const computed = generateFixtureMarkets(
    fixture,
    homeTeam,
    awayTeam,
    store.markets,
    store.settings.globalMarginPercent
  );
  const marketsWithOverrides = fixture.customOdds ? computed.markets.map((m) => {
    const co = fixture.customOdds;
    const overrideOdd = (val, fallback) => typeof val === "number" && Number.isFinite(val) && val >= 1.02 && val <= 500 ? Math.round(val * 100) / 100 : fallback;
    if (m.marketKey === "1X2") {
      return {
        ...m,
        selections: m.selections.map((s) => {
          const next = s.selectionKey === "HOME" ? overrideOdd(co.home, s.odds) : s.selectionKey === "DRAW" ? overrideOdd(co.draw, s.odds) : s.selectionKey === "AWAY" ? overrideOdd(co.away, s.odds) : s.odds;
          return { ...s, odds: next };
        })
      };
    }
    if (m.marketKey === "OU_2_5") {
      return {
        ...m,
        selections: m.selections.map((s) => {
          const next = s.selectionKey === "OVER" ? overrideOdd(co.over25, s.odds) : s.selectionKey === "UNDER" ? overrideOdd(co.under25, s.odds) : s.odds;
          return { ...s, odds: next };
        })
      };
    }
    if (m.marketKey === "BTTS") {
      return {
        ...m,
        selections: m.selections.map((s) => {
          const next = s.selectionKey === "YES" ? overrideOdd(co.bttsYes, s.odds) : s.selectionKey === "NO" ? overrideOdd(co.bttsNo, s.odds) : s.odds;
          return { ...s, odds: next };
        })
      };
    }
    return m;
  }) : computed.markets;
  return {
    ...fixture,
    league,
    homeTeam,
    awayTeam,
    expectedGoals: computed.expectedGoals,
    markets: marketsWithOverrides,
    oddsSource: store.settings.useIndependentOdds ? "INDEPENDENT_ENGINE" : "EXTERNAL_PROVIDER"
  };
}
function todayLossForUser(userId) {
  const store = getStore();
  const startOfDay = /* @__PURE__ */ new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const cutoff = startOfDay.getTime();
  return store.bets.filter(
    (b) => b.userId === userId && b.status === "LOST" && new Date(b.settledAt ?? b.createdAt).getTime() >= cutoff
  ).reduce((sum, b) => sum + b.stakeGhs, 0);
}
function todayDepositsForUser(userId) {
  const store = getStore();
  const startOfDay = /* @__PURE__ */ new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const cutoff = startOfDay.getTime();
  return store.deposits.filter(
    (d) => d.userId === userId && d.status !== "FAILED" && d.status !== "REFUNDED" && new Date(d.createdAt).getTime() >= cutoff
  ).reduce((sum, d) => sum + d.amountGhs, 0);
}
function settleCommissionForBet(bet, store) {
  if (!bet.subAdminId) return;
  const subAdmin = store.subAdmins.find(
    (s) => s.userId === bet.subAdminId && s.status === "ACTIVE"
  );
  if (!subAdmin) return;
  const existing = store.commissions.find((c) => c.betId === bet.id);
  if (existing) return;
  const eligible = bet.status === "LOST" ? bet.stakeGhs : 0;
  if (eligible <= 0) return;
  const platformShare = Math.round(eligible * (subAdmin.platformSharePercent / 100) * 100) / 100;
  const agentShare = Math.round((eligible - platformShare) * 100) / 100;
  store.commissions.unshift({
    id: generateId("com"),
    subAdminId: subAdmin.userId,
    userId: bet.userId,
    betId: bet.id,
    betReference: bet.reference,
    eligibleAmountGhs: eligible,
    platformShareGhs: platformShare,
    agentShareGhs: agentShare,
    status: "ACCRUED",
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  });
  applyLedgerMutation(store, {
    userId: subAdmin.userId,
    type: "COMMISSION_CREDIT",
    amountGhs: agentShare,
    idempotencyKey: `commission:${bet.id}`,
    debitAccount: "PLATFORM_GGR_POOL",
    creditAccount: `SUB_ADMIN_WALLET:${subAdmin.userId}`,
    description: `70% sub-admin commission on settled bet ${bet.reference}`,
    metadata: { betId: bet.id, platformShareGhs: platformShare, agentShareGhs: agentShare }
  });
  pushNotification(store, {
    userId: subAdmin.userId,
    category: "ADMIN",
    title: "Commission Accrued",
    message: `GHS ${agentShare.toFixed(2)} (70% share) credited from bet ${bet.reference}. Platform retained GHS ${platformShare.toFixed(2)} (30%).`
  });
}
function evaluateSelectionOutcome(sel, fixture) {
  if (fixture.status !== "FT") return "PENDING";
  const h = Number(fixture.homeScore);
  const a = Number(fixture.awayScore);
  if (!Number.isFinite(h) || !Number.isFinite(a)) return "PENDING";
  const total = h + a;
  const key = String(sel.selectionKey ?? "").toUpperCase();
  switch (sel.marketKey) {
    case "1X2":
      if (key === "HOME" || key === "1") return h > a ? "WON" : "LOST";
      if (key === "DRAW" || key === "X") return h === a ? "WON" : "LOST";
      if (key === "AWAY" || key === "2") return a > h ? "WON" : "LOST";
      return "PENDING";
    case "DOUBLE_CHANCE":
      if (key === "1X") return h >= a ? "WON" : "LOST";
      if (key === "12") return h !== a ? "WON" : "LOST";
      if (key === "X2") return a >= h ? "WON" : "LOST";
      return "PENDING";
    case "OU_0_5":
      if (key === "OVER") return total > 0.5 ? "WON" : "LOST";
      if (key === "UNDER") return total < 0.5 ? "WON" : "LOST";
      return "PENDING";
    case "OU_1_5":
      if (key === "OVER") return total > 1.5 ? "WON" : "LOST";
      if (key === "UNDER") return total < 1.5 ? "WON" : "LOST";
      return "PENDING";
    case "OU_2_5":
      if (key === "OVER") return total > 2.5 ? "WON" : "LOST";
      if (key === "UNDER") return total < 2.5 ? "WON" : "LOST";
      return "PENDING";
    case "BTTS":
      if (key === "YES") return h > 0 && a > 0 ? "WON" : "LOST";
      if (key === "NO") return h === 0 || a === 0 ? "WON" : "LOST";
      return "PENDING";
    case "FIRST_HALF_OU_1_5":
      if (total <= 1) {
        if (key === "OVER") return "LOST";
        if (key === "UNDER") return "WON";
      }
      return "PENDING";
    case "ASIAN_HANDICAP":
      if (key === "H-1.5") return h - 1.5 > a ? "WON" : "LOST";
      if (key === "A+1.5") return a + 1.5 > h ? "WON" : "LOST";
      if (key === "H-0.5") return h - 0.5 > a ? "WON" : "LOST";
      if (key === "A+0.5") return a + 0.5 > h ? "WON" : "LOST";
      return "PENDING";
    case "CORRECT_SCORE":
      return key === `${h}-${a}` ? "WON" : "LOST";
    default:
      return "PENDING";
  }
}
async function settleBetOutcome(store, bet, outcome, actor, reason) {
  const walletBefore = getOrCreateWallet(store, bet.userId);
  if (bet.status !== "PENDING") {
    return { bet, wallet: walletBefore, creditedGhs: 0 };
  }
  bet.status = outcome;
  bet.settledAt = (/* @__PURE__ */ new Date()).toISOString();
  bet.selections = bet.selections.map((s) => ({
    ...s,
    status: outcome === "CANCELLED" ? "VOID" : s.status === "PENDING" ? outcome : s.status
  }));
  let creditedGhs = 0;
  let ledgerTx = null;
  let wallet = walletBefore;
  if (outcome === "WON") {
    const mutation = applyLedgerMutation(store, {
      userId: bet.userId,
      type: "BET_WIN",
      amountGhs: bet.potentialWinGhs,
      idempotencyKey: `win:${bet.id}`,
      debitAccount: "HOUSE_PAYOUT_POOL",
      creditAccount: `USER_WALLET:${bet.userId}`,
      description: `Winning bet payout \xB7 ${bet.reference}`,
      metadata: { betId: bet.id, reason: reason ?? "SETTLED_WON" }
    });
    wallet = mutation.wallet;
    ledgerTx = mutation.tx;
    creditedGhs = mutation.duplicate ? 0 : bet.potentialWinGhs;
    bet.winCelebratedAt = null;
    pushNotification(store, {
      userId: bet.userId,
      category: "BET",
      title: "Bet Won \u2014 Instant Payout Credited!",
      message: `${bet.reference} won! GHS ${bet.potentialWinGhs.toFixed(2)} has been credited immediately to your STRIKEBET wallet.`
    });
  } else if (outcome === "LOST") {
    settleCommissionForBet(bet, store);
    wallet = getOrCreateWallet(store, bet.userId);
    pushNotification(store, {
      userId: bet.userId,
      category: "BET",
      title: "Bet Settled \u2014 Lost",
      message: `${bet.reference} (GHS ${bet.stakeGhs.toFixed(2)}) has been settled as lost.`
    });
  } else {
    const mutation = applyLedgerMutation(store, {
      userId: bet.userId,
      type: "BET_REFUND",
      amountGhs: bet.stakeGhs,
      idempotencyKey: `void:${bet.id}`,
      debitAccount: "HOUSE_OPEN_BETS_ESCROW",
      creditAccount: `USER_WALLET:${bet.userId}`,
      description: `Cancelled bet refund \xB7 ${bet.reference}`,
      metadata: { betId: bet.id, reason: reason ?? "CANCELLED" }
    });
    wallet = mutation.wallet;
    ledgerTx = mutation.tx;
    creditedGhs = mutation.duplicate ? 0 : bet.stakeGhs;
    pushNotification(store, {
      userId: bet.userId,
      category: "BET",
      title: "Bet Cancelled & Refunded",
      message: `${bet.reference} was cancelled. GHS ${bet.stakeGhs.toFixed(2)} refunded to your wallet.`
    });
  }
  recordBetHistory(
    store,
    bet,
    outcome === "WON" ? bet.potentialWinGhs : outcome === "CANCELLED" ? bet.stakeGhs : 0
  );
  pushAuditLog(
    store,
    actor,
    `BET_SETTLED_${outcome}`,
    "BET",
    bet.id,
    `${bet.reference} \xB7 Stake GHS ${bet.stakeGhs.toFixed(2)} \xB7 Payout GHS ${creditedGhs.toFixed(2)}${reason ? ` \xB7 ${reason}` : ""}`
  );
  await persistSettledBetToSql(bet, wallet, ledgerTx);
  return { bet, wallet, creditedGhs };
}
async function evaluatePendingBetsForFixture(store, fixture, actor) {
  let settledBetsCount = 0;
  let wonBetsCount = 0;
  let lostBetsCount = 0;
  let totalCreditedGhs = 0;
  if (fixture.status !== "FT" && fixture.status !== "CANCELLED") {
    return { settledBetsCount, wonBetsCount, lostBetsCount, totalCreditedGhs };
  }
  const candidateBets = store.bets.filter(
    (b) => b.status === "PENDING" && b.selections.some((s) => s.fixtureId === fixture.id)
  );
  for (const bet of candidateBets) {
    if (fixture.status === "CANCELLED") {
      if (bet.selections.length === 1) {
        const res = await settleBetOutcome(store, bet, "CANCELLED", actor, `Fixture ${fixture.id} cancelled`);
        settledBetsCount += 1;
        totalCreditedGhs = Math.round((totalCreditedGhs + res.creditedGhs) * 100) / 100;
      }
      continue;
    }
    let anyUpdated = false;
    for (const sel of bet.selections) {
      const fx = store.fixtures.find((f) => f.id === sel.fixtureId);
      if (!fx || fx.status !== "FT") continue;
      if (sel.status === "PENDING") {
        const legOutcome = evaluateSelectionOutcome(sel, fx);
        if (legOutcome !== "PENDING") {
          sel.status = legOutcome;
          anyUpdated = true;
        }
      }
    }
    if (!anyUpdated) continue;
    if (bet.selections.some((s) => s.status === "LOST")) {
      await settleBetOutcome(
        store,
        bet,
        "LOST",
        actor,
        `Auto-settled on FT (${fixture.homeScore}-${fixture.awayScore})`
      );
      settledBetsCount += 1;
      lostBetsCount += 1;
    } else if (bet.selections.every((s) => s.status === "WON")) {
      const res = await settleBetOutcome(
        store,
        bet,
        "WON",
        actor,
        `Auto-settled WIN on FT (${fixture.homeScore}-${fixture.awayScore})`
      );
      settledBetsCount += 1;
      wonBetsCount += 1;
      totalCreditedGhs = Math.round((totalCreditedGhs + res.creditedGhs) * 100) / 100;
    } else {
      persistStore();
    }
  }
  return { settledBetsCount, wonBetsCount, lostBetsCount, totalCreditedGhs };
}
async function autoSettlePendingBetsForUser(store, userId) {
  const pendingBets = store.bets.filter((b) => b.userId === userId && b.status === "PENDING");
  if (pendingBets.length === 0) return;
  for (const bet of pendingBets) {
    let anyChanged = false;
    for (const sel of bet.selections) {
      if (sel.status !== "PENDING") continue;
      const fx = store.fixtures.find((f) => f.id === sel.fixtureId);
      if (!fx || fx.status !== "FT") continue;
      const legOutcome = evaluateSelectionOutcome(sel, fx);
      if (legOutcome !== "PENDING") {
        sel.status = legOutcome;
        anyChanged = true;
      }
    }
    if (!anyChanged) continue;
    if (bet.selections.some((s) => s.status === "LOST")) {
      await settleBetOutcome(store, bet, "LOST", null, "Auto-settled on match full-time");
    } else if (bet.selections.every((s) => s.status === "WON")) {
      await settleBetOutcome(store, bet, "WON", null, "Auto-settled WIN on match full-time");
    } else {
      persistStore();
    }
  }
}
function getPaymentApprovalStatus(store) {
  const s = store.settings;
  const markupPayCfg = getMarkupPayConfigStatus();
  const markupProvider = store.paymentProviders.find((p) => p.code === "MARKUP_PAY");
  const ghanaLicenseVerified = Boolean(s.ghanaLicenseVerified);
  const markupPayApproved = Boolean(s.markupPayApproved);
  const mtnMomoApproved = Boolean(s.mtnMomoApproved);
  const realMoneyBettingEnabled = Boolean(s.realMoneyBettingEnabled);
  const sandboxTestingDisabled = Boolean(s.sandboxTestingDisabled);
  const markupPayCredentialsConfigured = markupPayCfg.configured;
  const markupPayLiveKeysPresent = markupPayCfg.configured && markupPayCfg.keyType === "LIVE";
  const webhookSecretConfigured = markupPayCfg.hasWebhookSecret;
  const missingRequirements = [];
  if (!ghanaLicenseVerified) {
    missingRequirements.push("Ghana Gaming Commission operator license verification");
  }
  if (!markupPayApproved) {
    missingRequirements.push("Markup Pay merchant & live gateway approval");
  }
  if (!mtnMomoApproved) {
    missingRequirements.push("MTN Mobile Money (MoMo) collections approval via Markup Pay");
  }
  if (!realMoneyBettingEnabled) {
    missingRequirements.push("Owner real-money operations activation");
  }
  if (!sandboxTestingDisabled) {
    missingRequirements.push("Owner switch to disable sandbox testing mode");
  }
  if (!markupPayLiveKeysPresent) {
    missingRequirements.push("Live Markup Pay server credentials (pk_live_* MARKUP_PAY_API_KEY & MARKUP_PAY_API_SECRET)");
  }
  if (!webhookSecretConfigured) {
    missingRequirements.push("Verified Markup Pay webhook signing secret (MARKUP_PAY_WEBHOOK_SECRET)");
  }
  const liveMtnMomoDepositsAllowed = ghanaLicenseVerified && markupPayApproved && mtnMomoApproved && realMoneyBettingEnabled && sandboxTestingDisabled && markupPayLiveKeysPresent && webhookSecretConfigured;
  const sandboxModeActive = !sandboxTestingDisabled || !liveMtnMomoDepositsAllowed || markupProvider?.mode === "SANDBOX" || markupPayCfg.keyType === "TEST";
  return {
    ghanaLicenseVerified,
    markupPayApproved,
    mtnMomoApproved,
    realMoneyBettingEnabled,
    sandboxTestingDisabled,
    markupPayCredentialsConfigured,
    markupPayKeyType: markupPayCfg.keyType,
    markupPayGatewayMode: markupProvider?.mode ?? "SANDBOX",
    webhookSecretConfigured,
    webhookUrl: `${PUBLIC_SITE_URL}/api/webhooks/markuppay`,
    liveMtnMomoDepositsAllowed,
    sandboxModeActive,
    sandboxTestingAvailable: !sandboxTestingDisabled,
    webhookOnlyConfirmationEnforced: true,
    screenshotCreditingAllowed: false,
    missingRequirements,
    ghanaLicenseNumber: s.ghanaLicenseNumber ?? "",
    paymentApprovalNote: s.paymentApprovalNote ?? "",
    paymentApprovalUpdatedAt: s.paymentApprovalUpdatedAt ?? null,
    complianceNotice: s.complianceNotice
  };
}
var DEFAULT_DEPOSIT_MAINTENANCE_MSG = "Deposits are temporarily paused for scheduled maintenance. Please check back shortly.";
var DEFAULT_WITHDRAWAL_MAINTENANCE_MSG = "Withdrawals are temporarily paused for scheduled maintenance. Your balance is safe\u2014please try again shortly.";
function sanitizeMaintenanceMessage(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, 500);
}
function getMaintenanceStatus(store) {
  const s = store.settings;
  return {
    depositsLocked: Boolean(s.depositsLocked),
    withdrawalsLocked: Boolean(s.withdrawalsLocked),
    depositsMaintenanceMessage: sanitizeMaintenanceMessage(s.depositsMaintenanceMessage ?? ""),
    withdrawalsMaintenanceMessage: sanitizeMaintenanceMessage(s.withdrawalsMaintenanceMessage ?? ""),
    maintenanceUpdatedAt: s.maintenanceUpdatedAt ?? null,
    maintenanceUpdatedBy: s.maintenanceUpdatedBy ?? null
  };
}
app.get("/api/health", async (_req, res, next) => {
  try {
    const database = await checkDatabaseHealth();
    if (database.configured && database.connected) {
      try {
        await ensureStoreHydrated();
        await refreshPlatformSettingsFromSql();
      } catch {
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
      }
    }
    const sessionSecretStatus = getSessionSecretStatus();
    const markupPayStatus = getMarkupPayConfigStatus();
    const configuredPaymentProviders = store.paymentProviders.filter((p) => p.enabled && isProviderConfigured(p)).map((p) => p.code);
    const casinoStatus = getCasinoProviderStatus();
    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
    const realFootballFixtures = store.fixtures.filter(
      (f) => f.category === "FOOTBALL" && f.provider !== "CATALOG"
    );
    const liveFootballCount = realFootballFixtures.filter(
      (f) => f.status === "LIVE" || f.status === "HT"
    ).length;
    const completedFootballCount = realFootballFixtures.filter((f) => f.status === "FT").length;
    const upcomingFootballCount = realFootballFixtures.filter((f) => f.status === "UPCOMING").length;
    const lastFootballSync = getLastFootballSync();
    const apiFootballQuota = getApiFootballQuotaStatus();
    const footballStatus = !footballConfigured ? "UNCONFIGURED" : lastFootballSync?.status ?? (realFootballFixtures.length > 0 ? "SYNCED" : "PENDING");
    const missingProductionEnvVars = [];
    if (!database.configured) missingProductionEnvVars.push("DATABASE_URL");
    if (!sessionSecretStatus.configured) missingProductionEnvVars.push("SESSION_SECRET");
    if (!PUBLIC_SITE_URL_CONFIGURED) missingProductionEnvVars.push("NEXT_PUBLIC_SITE_URL");
    if (!apiFootballConfigured) missingProductionEnvVars.push("API_FOOTBALL_KEY");
    if (!markupPayStatus.hasPublicKey) missingProductionEnvVars.push("MARKUP_PAY_API_KEY");
    if (!markupPayStatus.hasSecretKey) missingProductionEnvVars.push("MARKUP_PAY_API_SECRET");
    if (!markupPayStatus.hasWebhookSecret) missingProductionEnvVars.push("MARKUP_PAY_WEBHOOK_SECRET");
    const productionDbReady = !isProductionRuntime() || database.configured && database.connected;
    const overallHealthy = productionDbReady && (!isProductionRuntime() || sessionSecretStatus.configured);
    res.json({
      ok: overallHealthy,
      status: overallHealthy ? "healthy" : "degraded",
      service: "STRIKEBET",
      runtime: process.env.VERCEL ? "vercel" : "node",
      siteUrl: {
        configured: PUBLIC_SITE_URL_CONFIGURED,
        origin: PUBLIC_SITE_URL
      },
      database: {
        ...database,
        productionMemoryFallbackDisabled: isProductionRuntime()
      },
      auth: {
        mode: "native-session",
        emailPasswordEnabled: true,
        sessionCookieEnabled: true,
        sessionSecretConfigured: sessionSecretStatus.configured,
        sessionSigningMode: sessionSecretStatus.mode,
        ...sessionSecretStatus.error ? { error: sessionSecretStatus.error } : {}
      },
      integrations: {
        payments: configuredPaymentProviders.length > 0 ? "active" : "inactive",
        configuredPaymentProviders,
        football: footballConfigured ? "active" : "inactive",
        casino: casinoStatus.configured ? "active" : "inactive",
        smtp: smtpConfigured ? "active" : "inactive"
      },
      football: {
        activeProvider: store.settings.activeFootballProvider,
        apiFootballConfigured,
        apiFootballConnected: apiFootballConfigured && (lastFootballSync?.ok === true || realFootballFixtures.some((f) => f.provider === "API_FOOTBALL")),
        apiFootballBaseUrl: "https://v3.football.api-sports.io",
        liveProvider: "HIGHLIGHTLY",
        highlightlyConfigured,
        highlightlyConnected: highlightlyConfigured && (getLastHighlightlyLiveSync()?.ok === true || realFootballFixtures.some((f) => f.provider === "HIGHLIGHTLY")),
        highlightlyBaseUrl: getHighlightlyBaseUrl(),
        highlightlyLiveCount: realFootballFixtures.filter(
          (f) => f.provider === "HIGHLIGHTLY" && (f.status === "LIVE" || f.status === "HT")
        ).length,
        timezone: "Africa/Accra",
        status: footballStatus,
        realFixtureCount: realFootballFixtures.length,
        fixtureCount: realFootballFixtures.length,
        liveCount: liveFootballCount,
        upcomingCount: upcomingFootballCount,
        completedCount: completedFootballCount,
        quota: apiFootballQuota,
        highlightlyMonitor: getHighlightlyMonitorStatus(),
        lastSync: lastFootballSync,
        lastLiveSync: getLastHighlightlyLiveSync()
      },
      oddsEngine: {
        mode: store.settings.useIndependentOdds ? "INDEPENDENT_ENGINE" : "EXTERNAL_PROVIDER",
        active: true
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
          signingAlgorithm: "v1=HMAC_SHA256(BASE64(SHA256(secret)), METHOD\\nPATH\\nTS\\nSHA256(BODY))"
        },
        webhookSecretConfigured: markupPayStatus.hasWebhookSecret,
        webhookUrl: `${PUBLIC_SITE_URL}/api/webhooks/markuppay`,
        approvals: getPaymentApprovalStatus(store),
        maintenance: getMaintenanceStatus(store)
      },
      webhook: {
        provider: "MARKUP_PAY",
        configured: markupPayStatus.hasWebhookSecret,
        url: `${PUBLIC_SITE_URL}/api/webhooks/markuppay`
      },
      missingProductionEnvVars
    });
  } catch (err) {
    next(err);
  }
});
app.use("/api", async (req, _res, next) => {
  if (req.path === "/health") return next();
  try {
    await ensureStoreHydrated();
  } catch (err) {
    console.warn(
      "[db] Continuing with baseline store after hydration error:",
      err instanceof Error ? err.message : "unknown"
    );
  }
  next();
});
app.get("/api/auth/setup-status", async (_req, res, next) => {
  try {
    await refreshPlatformSettingsFromSql();
    const store = getStore();
    const hasAdmin = store.users.some((u) => u.role === "ADMIN");
    const envAdminPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
    res.json({
      adminClaimAvailable: !hasAdmin && !envAdminPasscodeSet,
      envAdminPasscodeSet,
      hasAdmin,
      ownerEmail: OWNER_EMAIL,
      realMoneyBettingEnabled: store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled),
      complianceNotice: store.settings.complianceNotice
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/claim-admin", authLimiter, async (req, res, next) => {
  try {
    assertSessionSecretConfigured();
    const store = getStore();
    const hasAdmin = store.users.some((u) => u.role === "ADMIN");
    const envAdminPasscodeSet = Boolean(process.env.ADMIN_PASSCODE?.trim());
    if (hasAdmin || envAdminPasscodeSet) {
      return res.status(409).json({
        error: "Administrator account has already been initialized or is managed via environment passcode."
      });
    }
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    const fullName = String(req.body?.fullName ?? "Platform Administrator").trim();
    if (!email.includes("@") || password.length < 8) {
      return res.status(400).json({ error: "Valid email and password (min 8 characters) are required." });
    }
    const existing = await resolveUserByEmail(email, { preferFreshSql: true });
    if (existing) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const admin = {
      id: generateId("usr"),
      accountId: generateAccountId(),
      email,
      passwordHash: hashPassword(password),
      role: "ADMIN",
      status: "ACTIVE",
      fullName,
      phone: "",
      dateOfBirth: "1990-01-01",
      ageVerified: true,
      emailVerified: true,
      phoneVerified: false,
      kycStatus: "VERIFIED",
      dailyDepositLimitGhs: 5e4,
      dailyLossLimitGhs: 25e3,
      selfExcludedUntil: null,
      referredBySubAdminId: null,
      referralCodeUsed: null,
      createdAt: now,
      updatedAt: now
    };
    store.users.push(admin);
    ensureOwnerSubAdminProfile(store, admin);
    const wallet = getOrCreateWallet(store, admin.id);
    pushAuditLog(store, admin, "ADMIN_CLAIMED", "USER", admin.id, "First-run administrator claimed");
    const persistResult = await persistUserAndWallet(admin, wallet);
    if (isDatabaseConfigured() && !persistResult.persistedToSql) {
      store.users = store.users.filter((u) => u.id !== admin.id);
      store.wallets = store.wallets.filter((w) => w.userId !== admin.id);
      return res.status(503).json({
        error: "Unable to save administrator account to database. Please try again."
      });
    }
    console.info(`[auth] claim-admin ok userId=${admin.id} sql=${persistResult.persistedToSql}`);
    const token = signSessionToken(admin.id, admin.role);
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: { ...sanitizeUser(admin), permissions: [...DEFAULT_ADMIN_PERMISSIONS] },
      wallet
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/register", authLimiter, registerLimiter, async (req, res, next) => {
  try {
    assertSessionSecretConfigured();
    assertProductionDatabaseConfigured();
    const store = getStore();
    const honeypot = String(req.body?.website ?? "").trim();
    if (honeypot.length > 0) {
      return res.status(400).json({ error: "Unable to process registration request." });
    }
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    const confirmPassword = req.body?.confirmPassword !== void 0 ? String(req.body.confirmPassword) : void 0;
    const fullName = String(req.body?.fullName ?? "").replace(/[\u0000-\u001F\u007F]/g, "").trim();
    const rawPhone = String(req.body?.phone ?? "").trim();
    const phone = rawPhone.replace(/[^\d+\s()-]/g, "").slice(0, 24);
    const phoneDigits = phone.replace(/[^\d]/g, "");
    const dateOfBirth = String(req.body?.dateOfBirth ?? "").trim();
    const referralCode = String(req.body?.referralCode ?? "").trim().toUpperCase().slice(0, 32);
    const termsAccepted = req.body?.termsAccepted;
    if (!fullName || fullName.length < 2 || fullName.length > 100) {
      return res.status(400).json({ error: "Full name must be between 2 and 100 characters." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: "Please enter a valid email address." });
    }
    if (phone && (phoneDigits.length < 7 || phoneDigits.length > 15)) {
      return res.status(400).json({ error: "Please enter a valid phone number." });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: "Password must be between 8 and 128 characters." });
    }
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      return res.status(400).json({ error: "Password must include at least one letter and one number." });
    }
    if (confirmPassword !== void 0 && confirmPassword !== password) {
      return res.status(400).json({ error: "Passwords do not match." });
    }
    if (termsAccepted === false) {
      return res.status(400).json({ error: "You must accept the Terms and Conditions and Privacy Policy to register." });
    }
    if (!dateOfBirth || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) {
      return res.status(400).json({ error: "Date of birth is required for 18+ age verification." });
    }
    const age = calculateAgeYears(dateOfBirth);
    if (age === null || age < 18) {
      return res.status(403).json({ error: "You must be at least 18 years old to register on STRIKEBET." });
    }
    if (age > 120) {
      return res.status(400).json({ error: "Please enter a valid date of birth." });
    }
    const existingEmailUser = await resolveUserByEmail(email, { preferFreshSql: true });
    if (existingEmailUser) {
      return res.status(409).json({ error: "An account with this email already exists." });
    }
    let referredBySubAdminId = null;
    let validRefCode = null;
    if (referralCode) {
      const sub = store.subAdmins.find(
        (s) => s.referralCode.toUpperCase() === referralCode && s.status === "ACTIVE"
      );
      if (sub) {
        referredBySubAdminId = sub.userId;
        validRefCode = sub.referralCode;
      }
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const emailCode = generateNumericCode();
    const phoneCode = generateNumericCode();
    const isOwnerReg = email === OWNER_EMAIL;
    const user = {
      id: generateId("usr"),
      accountId: generateAccountId(),
      email,
      passwordHash: hashPassword(password),
      role: isOwnerReg ? "ADMIN" : "USER",
      status: "ACTIVE",
      fullName,
      phone,
      dateOfBirth,
      ageVerified: age >= 18,
      emailVerified: isOwnerReg ? true : false,
      phoneVerified: false,
      verificationCode: isOwnerReg ? null : emailCode,
      phoneVerificationCode: phoneCode,
      kycStatus: isOwnerReg ? "VERIFIED" : "UNVERIFIED",
      dailyDepositLimitGhs: isOwnerReg ? 5e4 : 5e3,
      dailyLossLimitGhs: isOwnerReg ? 25e3 : 2e3,
      selfExcludedUntil: null,
      referredBySubAdminId: isOwnerReg ? null : referredBySubAdminId,
      referralCodeUsed: isOwnerReg ? null : validRefCode,
      createdAt: now,
      updatedAt: now
    };
    store.users.push(user);
    ensureOwnerSubAdminProfile(store, user);
    const wallet = getOrCreateWallet(store, user.id);
    store.loginHistory.unshift({
      id: generateId("log"),
      userId: user.id,
      ipAddress: getClientIp(req),
      userAgent: String(req.headers["user-agent"] ?? "Unknown").slice(0, 180),
      success: true,
      createdAt: now
    });
    pushNotification(store, {
      userId: user.id,
      category: "VERIFICATION",
      title: isOwnerReg ? "Owner Account Activated" : "Verify your account",
      message: isOwnerReg ? `STRIKEBET owner privileges granted to ${OWNER_EMAIL}.` : `Welcome to STRIKEBET (${user.accountId}). Complete email, phone, and identity verification in My Account.`
    });
    const persistResult = await persistUserAndWallet(user, wallet);
    if (isDatabaseConfigured() && !persistResult.persistedToSql) {
      store.users = store.users.filter((u) => u.id !== user.id);
      store.wallets = store.wallets.filter((w) => w.userId !== user.id);
      console.error(
        `[auth] register aborted: PostgreSQL write failed for ${maskIdentifier(email)} (error=${persistResult.sqlError ?? "unknown"})`
      );
      return res.status(503).json({
        error: "Unable to save your account right now. Please try again in a moment."
      });
    }
    if (process.env.VERCEL && !isDatabaseConfigured()) {
      console.warn(
        "[auth] WARNING: Running on Vercel without DATABASE_URL or POSTGRES_URL. Registered users exist only in ephemeral instance memory."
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
      sandboxVerificationHint: allowLocalSandboxCodes ? {
        emailCode,
        phoneCode,
        note: "Local dev mode (SMTP not configured): verification codes are shown here for testing."
      } : void 0
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/login", authLimiter, async (req, res, next) => {
  try {
    assertSessionSecretConfigured();
    assertProductionDatabaseConfigured();
    const store = getStore();
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");
    const now = (/* @__PURE__ */ new Date()).toISOString();
    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }
    const envAdminPasscode = process.env.ADMIN_PASSCODE?.trim();
    if (envAdminPasscode && email === "admin@strikebet.local") {
      const a = Buffer.from(password);
      const b = Buffer.from(envAdminPasscode);
      if (a.length === b.length && crypto4.timingSafeEqual(a, b)) {
        let admin = await resolveUserByEmail("admin@strikebet.local", { preferFreshSql: true });
        if (!admin) {
          admin = {
            id: generateId("usr"),
            accountId: generateAccountId(),
            email: "admin@strikebet.local",
            passwordHash: hashPassword(envAdminPasscode),
            role: "ADMIN",
            status: "ACTIVE",
            fullName: "Platform Administrator",
            phone: "",
            dateOfBirth: "1990-01-01",
            ageVerified: true,
            emailVerified: true,
            phoneVerified: false,
            kycStatus: "VERIFIED",
            dailyDepositLimitGhs: 5e4,
            dailyLossLimitGhs: 25e3,
            selfExcludedUntil: null,
            referredBySubAdminId: null,
            referralCodeUsed: null,
            createdAt: now,
            updatedAt: now
          };
          store.users.push(admin);
        }
        const adminWallet = getOrCreateWallet(store, admin.id);
        await persistUserAndWallet(admin, adminWallet);
        const token2 = signSessionToken(admin.id, "ADMIN");
        setSessionCookie(req, res, token2);
        console.info(`[auth] login ok userId=${admin.id} role=ADMIN`);
        return res.json({
          token: token2,
          user: { ...sanitizeUser(admin), permissions: [...DEFAULT_ADMIN_PERMISSIONS] },
          wallet: adminWallet
        });
      }
    }
    const user = await resolveUserByEmail(email, { preferFreshSql: true });
    if (!user) {
      console.warn(
        `[auth] login failed email=${maskIdentifier(email)} reason=user_not_found sqlConfigured=${isDatabaseConfigured()}`
      );
      return res.status(401).json({ error: "Invalid email or password." });
    }
    const passwordValid = verifyPassword(password, user.passwordHash);
    if (!passwordValid) {
      console.warn(
        `[auth] login failed userId=${user.id} email=${maskIdentifier(email)} reason=password_mismatch`
      );
      store.loginHistory.unshift({
        id: generateId("log"),
        userId: user.id,
        ipAddress: getClientIp(req),
        userAgent: String(req.headers["user-agent"] ?? "Unknown").slice(0, 180),
        success: false,
        createdAt: now
      });
      persistStore();
      return res.status(401).json({ error: "Invalid email or password." });
    }
    if (user.status === "SUSPENDED" && !isOwnerUser(user)) {
      console.warn(`[auth] login blocked userId=${user.id} reason=suspended`);
      return res.status(403).json({ error: "Your account has been suspended. Please contact support." });
    }
    ensureOwnerSubAdminProfile(store, user);
    store.loginHistory.unshift({
      id: generateId("log"),
      userId: user.id,
      ipAddress: getClientIp(req),
      userAgent: String(req.headers["user-agent"] ?? "Unknown").slice(0, 180),
      success: true,
      createdAt: now
    });
    persistStore();
    const token = signSessionToken(user.id, user.role);
    setSessionCookie(req, res, token);
    const subAdmin = getSubAdminRecord(store, user.id);
    console.info(`[auth] login ok userId=${user.id} role=${user.role}`);
    res.json({
      token,
      user: { ...sanitizeUser(user), permissions: subAdmin?.permissions ?? [] },
      wallet: getOrCreateWallet(store, user.id)
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/logout", (req, res) => {
  const candidates = extractSessionCandidates(req);
  const cookieOnly = candidates.length > 0 && candidates.every((candidate) => candidate.source === "cookie");
  if (cookieOnly && !hasValidCookieCsrf(req)) {
    return res.status(403).json({ error: "Invalid request origin." });
  }
  for (const candidate of candidates) {
    revokeSessionToken(candidate.token);
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});
app.get("/api/auth/me", requireAuth, async (req, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser;
    ensureOwnerSubAdminProfile(store, user);
    const freshWallet = await refreshWalletOverviewFromSql(user.id);
    const subAdmin = store.subAdmins.find((s) => s.userId === user.id) ?? null;
    res.json({
      token: req.authToken,
      user: { ...sanitizeUser(user), permissions: subAdmin?.permissions ?? [] },
      wallet: freshWallet.wallet,
      subAdmin
    });
  } catch (err) {
    next(err);
  }
});
app.put("/api/auth/profile", requireAuth, async (req, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser;
    const fullName = String(req.body?.fullName ?? user.fullName).trim();
    const phone = String(req.body?.phone ?? user.phone).trim();
    if (fullName.length < 2) {
      return res.status(400).json({ error: "Full name must be at least 2 characters." });
    }
    const phoneChanged = phone !== user.phone;
    user.fullName = fullName;
    user.phone = phone;
    if (phoneChanged) {
      user.phoneVerified = false;
      user.phoneVerificationCode = generateNumericCode();
    }
    user.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    const allowLocalSandboxCode = !isProductionRuntime() && !process.env.SMTP_HOST?.trim();
    res.json({
      user: sanitizeUser(user),
      sandboxPhoneCode: phoneChanged && allowLocalSandboxCode ? user.phoneVerificationCode : void 0
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/send-verification", requireAuth, async (req, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser;
    const channel = String(req.body?.channel ?? "EMAIL").toUpperCase();
    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
    if (isProductionRuntime() && !smtpConfigured) {
      return res.status(503).json({
        code: "INTEGRATION_INACTIVE",
        error: "Verification delivery is currently inactive until SMTP credentials are configured."
      });
    }
    const code = generateNumericCode();
    if (channel === "PHONE") {
      user.phoneVerificationCode = code;
    } else {
      user.verificationCode = code;
    }
    user.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    res.json({
      ok: true,
      channel,
      message: smtpConfigured ? `Verification code dispatched to your ${channel.toLowerCase()}.` : `Local dev mode (SMTP not configured): use verification code ${code}.`,
      sandboxCode: !isProductionRuntime() && !smtpConfigured ? code : void 0
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/verify-email", requireAuth, async (req, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser;
    const code = String(req.body?.code ?? "").trim();
    if (!user.verificationCode || user.verificationCode !== code) {
      return res.status(400).json({ error: "Invalid verification code." });
    }
    user.emailVerified = true;
    user.verificationCode = null;
    user.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    pushNotification(store, {
      userId: user.id,
      category: "VERIFICATION",
      title: "Email Verified",
      message: "Your email address has been verified."
    });
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/verify-phone", requireAuth, async (req, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser;
    const code = String(req.body?.code ?? "").trim();
    if (!user.phoneVerificationCode || user.phoneVerificationCode !== code) {
      return res.status(400).json({ error: "Invalid phone verification code." });
    }
    user.phoneVerified = true;
    user.phoneVerificationCode = null;
    user.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    pushNotification(store, {
      userId: user.id,
      category: "VERIFICATION",
      title: "Phone Verified",
      message: "Your mobile number has been verified for Ghana MoMo alerts."
    });
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    res.json({ user: sanitizeUser(user) });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/request-password-reset", authLimiter, async (req, res, next) => {
  try {
    const smtpConfigured = Boolean(process.env.SMTP_HOST?.trim());
    if (isProductionRuntime() && !smtpConfigured) {
      return res.status(503).json({
        code: "INTEGRATION_INACTIVE",
        error: "Password reset email delivery is currently inactive until SMTP credentials are configured."
      });
    }
    const store = getStore();
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const user = await resolveUserByEmail(email, { preferFreshSql: true });
    if (!user) {
      return res.json({
        ok: true,
        message: "If an account matches that email, a password reset code has been prepared."
      });
    }
    const resetCode = generateNumericCode();
    user.resetTokenHash = hashToken(resetCode);
    user.resetTokenExpiresAt = new Date(Date.now() + 15 * 6e4).toISOString();
    user.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    res.json({
      ok: true,
      message: smtpConfigured ? "Password reset code sent to your email." : `Local dev reset code generated (SMTP not configured): ${resetCode}`,
      sandboxResetCode: !isProductionRuntime() && !smtpConfigured ? resetCode : void 0
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/auth/reset-password", authLimiter, async (req, res, next) => {
  try {
    const store = getStore();
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const code = String(req.body?.code ?? "").trim();
    const newPassword = String(req.body?.newPassword ?? "");
    if (newPassword.length < 8) {
      return res.status(400).json({ error: "New password must be at least 8 characters." });
    }
    const user = await resolveUserByEmail(email, { preferFreshSql: true });
    if (!user || !user.resetTokenHash || !user.resetTokenExpiresAt || Date.now() > new Date(user.resetTokenExpiresAt).getTime() || user.resetTokenHash !== hashToken(code)) {
      return res.status(400).json({ error: "Invalid or expired reset code." });
    }
    user.passwordHash = hashPassword(newPassword);
    user.resetTokenHash = null;
    user.resetTokenExpiresAt = null;
    user.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    pushAuditLog(store, user, "PASSWORD_RESET", "USER", user.id, "User reset password via code");
    await persistUserAndWallet(user, getOrCreateWallet(store, user.id));
    console.info(`[auth] password-reset ok userId=${user.id}`);
    res.json({ ok: true, message: "Password updated successfully. You may now sign in." });
  } catch (err) {
    next(err);
  }
});
app.get("/api/auth/login-history", requireAuth, (req, res) => {
  const store = getStore();
  const records = store.loginHistory.filter((l) => l.userId === req.authUser.id).slice(0, 25);
  res.json({ history: records });
});
async function handleGetFixtures(req, res, next) {
  try {
    await Promise.all([refreshPlatformSettingsFromSql(), refreshPublishedGamesFromSql()]);
    const store = getStore();
    const filter = String(req.query.filter ?? "ALL").toUpperCase();
    const rawDate = String(req.query.date ?? "").trim();
    const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "";
    const leagueParam = String(req.query.leagueId ?? req.query.league ?? "").trim();
    const category = String(req.query.category ?? "").toUpperCase();
    const search = String(req.query.search ?? "").trim().toLowerCase().slice(0, 80);
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? "0"), 10) || 0);
    const rawLimit = Number.parseInt(String(req.query.limit ?? "0"), 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 300) : 0;
    let syncFailureMessage = null;
    let highlightlyStale = false;
    let highlightlyFromCache = false;
    let highlightlyLastUpdated = null;
    let highlightlyWarning = null;
    const needsFootballSync = category !== "VIRTUAL" && category !== "EGAMES";
    const needsHighlightlyLive = needsFootballSync && Boolean(readHighlightlyApiKey()) && !requestedDate && filter !== "TOMORROW" && filter !== "COMPLETED" && filter !== "RESULTS" && filter !== "FT";
    if (needsFootballSync) {
      try {
        if (filter === "LIVE" && readHighlightlyApiKey()) {
          const hl = await fetchHighlightlyLiveFixtures(store);
          highlightlyFromCache = hl.fromCache;
          highlightlyStale = hl.stale;
          highlightlyLastUpdated = hl.fetchedAt;
          if (hl.warning) highlightlyWarning = hl.warning;
        } else if (requestedDate && readApiFootballKey()) {
          const numericLeague = resolveApiFootballLeagueId(leagueParam, store);
          await fetchApiFootballFixturesByDate(requestedDate, store, {
            leagueExternalId: numericLeague
          });
        } else {
          await maybeAutoSyncActiveFootballProvider(store, persistStore);
          if (needsHighlightlyLive) {
            const hl = await fetchHighlightlyLiveFixtures(store).catch((hlErr) => {
              highlightlyWarning = hlErr instanceof Error ? hlErr.message : "Highlightly live feed temporarily unavailable.";
              return null;
            });
            if (hl) {
              highlightlyFromCache = hl.fromCache;
              highlightlyStale = hl.stale;
              highlightlyLastUpdated = hl.fetchedAt;
              if (hl.warning) highlightlyWarning = hl.warning;
            }
          }
        }
      } catch (err) {
        syncFailureMessage = err instanceof Error ? err.message : "Unable to reach live football provider.";
        console.warn("[football] Auto provider sync failed:", syncFailureMessage);
      }
    }
    const todayStr = getAccraDateString(0);
    const tomorrowStr = getAccraDateString(1);
    const accraDateFormatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Accra",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    });
    const toAccraDate = (iso) => {
      const d = new Date(iso);
      return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : accraDateFormatter.format(d);
    };
    const hasApiFootballFixtures = store.fixtures.some(
      (f) => f.category === "FOOTBALL" && f.provider === "API_FOOTBALL"
    );
    const hasHighlightlyLive = store.fixtures.some(
      (f) => f.category === "FOOTBALL" && f.provider === "HIGHLIGHTLY" && (f.status === "LIVE" || f.status === "HT")
    );
    const preferApiFootball = store.settings.activeFootballProvider === "API_FOOTBALL" && hasApiFootballFixtures;
    let items = store.fixtures.filter((f) => {
      if (f.category === "FOOTBALL" && f.provider === "CATALOG") return false;
      if (f.category === "FOOTBALL") {
        if (f.provider === "ADMIN_PUBLISHED") {
          return true;
        }
        const isLiveStatus = f.status === "LIVE" || f.status === "HT";
        if (filter === "LIVE" && readHighlightlyApiKey()) {
          return f.provider === "HIGHLIGHTLY" && isLiveStatus;
        }
        if (hasHighlightlyLive && isLiveStatus) {
          return f.provider === "HIGHLIGHTLY";
        }
        if (preferApiFootball && !isLiveStatus && f.provider !== "API_FOOTBALL") {
          return false;
        }
      }
      return true;
    }).map((f) => enrichFixture(f.id)).filter((x) => Boolean(x));
    if (category) {
      items = items.filter((f) => f.category === category);
    }
    if (leagueParam) {
      const resolvedNumeric = resolveApiFootballLeagueId(leagueParam, store);
      const lowerParam = leagueParam.toLowerCase();
      items = items.filter(
        (f) => f.leagueId.toLowerCase() === lowerParam || resolvedNumeric !== null && (f.league.externalId === String(resolvedNumeric) || f.leagueId === `api_football-lg-${resolvedNumeric}`)
      );
    }
    if (requestedDate) {
      items = items.filter((f) => toAccraDate(f.kickoffAt) === requestedDate);
    } else if (filter === "LIVE") {
      items = items.filter((f) => f.status === "LIVE" || f.status === "HT");
    } else if (filter === "UPCOMING") {
      items = items.filter((f) => f.status === "UPCOMING");
    } else if (filter === "COMPLETED" || filter === "RESULTS" || filter === "FT") {
      items = items.filter((f) => f.status === "FT");
    } else if (filter === "POPULAR") {
      items = items.filter((f) => f.popular);
    } else if (filter === "TODAY") {
      items = items.filter(
        (f) => toAccraDate(f.kickoffAt) === todayStr || f.status === "LIVE" || f.status === "HT"
      );
    } else if (filter === "TOMORROW") {
      items = items.filter((f) => toAccraDate(f.kickoffAt) === tomorrowStr);
    }
    if (search) {
      items = items.filter(
        (f) => f.homeTeam.name.toLowerCase().includes(search) || f.awayTeam.name.toLowerCase().includes(search) || f.league.name.toLowerCase().includes(search) || f.league.country.toLowerCase().includes(search)
      );
    }
    items.sort((a, b) => {
      const statusRank = (s) => s === "LIVE" || s === "HT" ? 0 : s === "UPCOMING" ? 1 : 2;
      const ra = statusRank(a.status);
      const rb = statusRank(b.status);
      if (ra !== rb) return ra - rb;
      if (a.league.priority !== b.league.priority) return a.league.priority - b.league.priority;
      return new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime();
    });
    const total = items.length;
    const pagedItems = limit > 0 ? items.slice(offset, offset + limit) : items.slice(offset);
    const activeFootballLeagueIds = new Set(
      store.fixtures.filter((f) => {
        if (f.category !== "FOOTBALL" || f.provider === "CATALOG") return false;
        if (f.provider === "ADMIN_PUBLISHED") return true;
        if (preferApiFootball && f.provider !== "API_FOOTBALL") return false;
        return true;
      }).map((f) => f.leagueId)
    );
    const sortedLeagues = store.leagues.filter((l) => l.category !== "FOOTBALL" || activeFootballLeagueIds.has(l.id)).sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
    const realFootball = items.filter((f) => f.category === "FOOTBALL");
    const lastSync = syncFailureMessage ? {
      ok: false,
      provider: store.settings.activeFootballProvider,
      status: "ERROR",
      message: syncFailureMessage,
      syncedAt: (/* @__PURE__ */ new Date()).toISOString()
    } : getLastFootballSync();
    const hlMonitor = getHighlightlyMonitorStatus();
    const resolvedLastUpdated = highlightlyLastUpdated ?? getLastHighlightlyLiveSync()?.syncedAt ?? lastSync?.syncedAt ?? (/* @__PURE__ */ new Date()).toISOString();
    const isStaleFallback = highlightlyStale || Boolean(syncFailureMessage && pagedItems.length > 0) || Boolean(highlightlyWarning && realFootball.length > 0);
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=45");
    res.json({
      provider: store.settings.activeFootballProvider,
      fixtures: pagedItems,
      leagues: sortedLeagues,
      fromCache: highlightlyFromCache,
      stale: isStaleFallback,
      lastUpdated: resolvedLastUpdated,
      warning: highlightlyWarning ?? (isStaleFallback ? syncFailureMessage : null),
      providerStatus: hlMonitor.status,
      pagination: {
        total,
        offset,
        limit: limit > 0 ? limit : total,
        hasMore: limit > 0 && offset + pagedItems.length < total
      },
      counts: {
        total,
        live: realFootball.filter((f) => f.status === "LIVE" || f.status === "HT").length,
        upcoming: realFootball.filter((f) => f.status === "UPCOMING").length,
        completed: realFootball.filter((f) => f.status === "FT").length
      },
      timezone: "Africa/Accra",
      quota: getApiFootballQuotaStatus(),
      settings: {
        useIndependentOdds: store.settings.useIndependentOdds,
        activeFootballProvider: store.settings.activeFootballProvider,
        minStakeGhs: store.settings.minStakeGhs,
        maxStakeGhs: store.settings.maxStakeGhs,
        maxSelectionsPerSlip: store.settings.maxSelectionsPerSlip,
        maxPotentialWinGhs: store.settings.maxPotentialWinGhs,
        realMoneyBettingEnabled: store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled),
        complianceNotice: store.settings.complianceNotice
      },
      lastSync
    });
  } catch (err) {
    next(err);
  }
}
app.get("/api/sportsbook/fixtures", handleGetFixtures);
app.get("/api/fixtures", handleGetFixtures);
app.get("/api/live", async (req, res, next) => {
  try {
    const store = getStore();
    const leagueParam = String(req.query.leagueId ?? req.query.league ?? "").trim();
    const search = String(req.query.search ?? "").trim().toLowerCase().slice(0, 80);
    let fromCache = false;
    let stale = false;
    let warning = null;
    let fetchedAt = getLastHighlightlyLiveSync()?.syncedAt ?? (/* @__PURE__ */ new Date()).toISOString();
    let syncError = null;
    let statusCode = "SYNCED";
    const liveProvider = "HIGHLIGHTLY";
    if (readHighlightlyApiKey()) {
      try {
        const liveRes = await fetchHighlightlyLiveFixtures(store);
        fromCache = liveRes.fromCache;
        stale = liveRes.stale;
        fetchedAt = liveRes.fetchedAt;
        if (liveRes.warning) {
          warning = liveRes.warning;
        }
      } catch (err) {
        statusCode = err instanceof HighlightlyError && err.code === "UNCONFIGURED" ? "UNCONFIGURED" : "ERROR";
        syncError = err instanceof Error ? err.message : "Unable to fetch live matches from Highlightly API.";
        warning = syncError;
      }
    } else {
      statusCode = "UNCONFIGURED";
      syncError = "HIGHLIGHTLY_API_KEY is not configured on this server. Add HIGHLIGHTLY_API_KEY in Vercel Environment Variables to stream live football games from Highlightly.";
    }
    await refreshPublishedGamesFromSql();
    let liveFixtures = store.fixtures.filter(
      (f) => f.category === "FOOTBALL" && (f.provider === "HIGHLIGHTLY" || f.provider === "ADMIN_PUBLISHED") && (f.status === "LIVE" || f.status === "HT")
    ).map((f) => enrichFixture(f.id)).filter((x) => Boolean(x));
    if (leagueParam) {
      const lowerParam = leagueParam.toLowerCase();
      liveFixtures = liveFixtures.filter(
        (f) => f.leagueId.toLowerCase() === lowerParam || f.league.externalId && f.league.externalId.toLowerCase() === lowerParam || f.league.name.toLowerCase().includes(lowerParam)
      );
    }
    if (search) {
      liveFixtures = liveFixtures.filter(
        (f) => f.homeTeam.name.toLowerCase().includes(search) || f.awayTeam.name.toLowerCase().includes(search) || f.league.name.toLowerCase().includes(search)
      );
    }
    liveFixtures.sort(
      (a, b) => a.league.priority - b.league.priority || b.minute - a.minute
    );
    const hlMonitor = getHighlightlyMonitorStatus();
    const isStaleFallback = stale || Boolean(syncError && liveFixtures.length > 0);
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    res.json({
      provider: liveProvider,
      liveProvider,
      providerStatus: hlMonitor.status,
      timezone: "Africa/Accra",
      count: liveFixtures.length,
      fixtures: liveFixtures,
      fromCache: fromCache || isStaleFallback,
      stale: isStaleFallback,
      fetchedAt,
      lastUpdated: fetchedAt,
      warning,
      quota: getApiFootballQuotaStatus(),
      lastSync: syncError ? {
        ok: false,
        provider: liveProvider,
        status: statusCode,
        message: syncError,
        syncedAt: fetchedAt
      } : {
        ok: !isStaleFallback,
        provider: liveProvider,
        status: isStaleFallback ? "ERROR" : "SYNCED",
        message: warning ?? `${liveFixtures.length} live match(es) streaming via Highlightly API.`,
        liveCount: liveFixtures.length,
        syncedAt: fetchedAt
      }
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/leagues", async (req, res, next) => {
  try {
    const store = getStore();
    const country = String(req.query.country ?? "").trim().slice(0, 60) || void 0;
    const search = String(req.query.search ?? "").trim().slice(0, 60) || void 0;
    const rawSeason = Number.parseInt(String(req.query.season ?? ""), 10);
    const season = Number.isFinite(rawSeason) && rawSeason >= 2010 && rawSeason <= 2035 ? rawSeason : void 0;
    const currentParam = String(req.query.current ?? "true").toLowerCase() !== "false";
    if (readApiFootballKey()) {
      try {
        const result = await fetchApiFootballLeagues(store, {
          country,
          season,
          search,
          current: currentParam
        });
        return res.json({
          provider: "API_FOOTBALL",
          timezone: "Africa/Accra",
          count: result.leagues.length,
          leagues: result.leagues,
          fromCache: result.fromCache,
          fetchedAt: result.fetchedAt,
          quota: getApiFootballQuotaStatus()
        });
      } catch (err) {
        const status = err instanceof ApiFootballError ? err.status : 502;
        return res.status(status).json({
          provider: "API_FOOTBALL",
          error: err instanceof Error ? err.message : "Unable to load leagues from API-Football.",
          leagues: [],
          quota: getApiFootballQuotaStatus()
        });
      }
    }
    const fallbackLeagues = store.leagues.filter((l) => l.category === "FOOTBALL").map((l) => ({
      id: l.id,
      externalId: l.externalId ?? l.id,
      name: l.name,
      type: "League",
      country: l.country,
      countryCode: null,
      logoUrl: l.logoUrl ?? null,
      flagUrl: l.flagUrl ?? null,
      season: l.season ?? null,
      priority: l.priority
    })).sort((a, b) => a.priority - b.priority);
    res.json({
      provider: store.settings.activeFootballProvider,
      configured: false,
      message: "API_FOOTBALL_KEY is not configured on this server. Add API_FOOTBALL_KEY in Vercel Environment Variables to load full API-Football leagues.",
      count: fallbackLeagues.length,
      leagues: fallbackLeagues,
      quota: getApiFootballQuotaStatus()
    });
  } catch (err) {
    next(err);
  }
});
async function handleGetStandings(req, res, next) {
  try {
    const store = getStore();
    const leagueParam = String(req.query.league ?? req.query.leagueId ?? "39").trim();
    const rawSeason = Number.parseInt(String(req.query.season ?? ""), 10);
    const season = Number.isFinite(rawSeason) && rawSeason >= 2010 && rawSeason <= 2035 ? rawSeason : void 0;
    if (readApiFootballKey()) {
      try {
        const result = await fetchApiFootballStandings(leagueParam, season, store);
        return res.json({
          provider: "API_FOOTBALL",
          timezone: "Africa/Accra",
          leagueId: result.leagueId,
          externalLeagueId: result.externalLeagueId,
          leagueName: result.leagueName,
          leagueCountry: result.leagueCountry,
          leagueLogo: result.leagueLogo,
          season: result.season,
          standings: result.standings,
          fromCache: result.fromCache,
          fetchedAt: result.fetchedAt,
          quota: getApiFootballQuotaStatus()
        });
      } catch (err) {
        const status = err instanceof ApiFootballError ? err.status : 502;
        return res.status(status).json({
          provider: "API_FOOTBALL",
          leagueId: leagueParam,
          standings: [],
          error: err instanceof Error ? err.message : "Unable to load standings from API-Football.",
          quota: getApiFootballQuotaStatus()
        });
      }
    }
    const rows = store.standings.filter((s) => s.leagueId === leagueParam).sort((a, b) => a.position - b.position).map((s) => ({
      ...s,
      gd: s.gd ?? s.gf - s.ga,
      team: store.teams.find((t) => t.id === s.teamId) ?? null
    }));
    res.json({
      provider: store.settings.activeFootballProvider,
      configured: false,
      leagueId: leagueParam,
      standings: rows,
      message: "API_FOOTBALL_KEY is not configured on this server. Live standings will load from API-Football once API_FOOTBALL_KEY is set.",
      quota: getApiFootballQuotaStatus()
    });
  } catch (err) {
    next(err);
  }
}
app.get("/api/standings", handleGetStandings);
app.get("/api/sportsbook/standings", handleGetStandings);
app.get("/api/teams", async (req, res, next) => {
  try {
    const store = getStore();
    const id = String(req.query.id ?? "").trim() || void 0;
    const league = String(req.query.league ?? req.query.leagueId ?? "").trim() || void 0;
    const search = String(req.query.search ?? "").trim().slice(0, 60) || void 0;
    const rawSeason = Number.parseInt(String(req.query.season ?? ""), 10);
    const season = Number.isFinite(rawSeason) && rawSeason >= 2010 && rawSeason <= 2035 ? rawSeason : void 0;
    if (!readApiFootballKey()) {
      const localTeams = store.teams.filter((t) => {
        if (id) return t.id === id || t.externalId === id;
        if (search) return t.name.toLowerCase().includes(search.toLowerCase());
        return true;
      }).slice(0, 40);
      return res.json({
        provider: store.settings.activeFootballProvider,
        configured: false,
        message: "API_FOOTBALL_KEY is not configured on this server. Add API_FOOTBALL_KEY in Vercel Environment Variables to query live API-Football team data.",
        count: localTeams.length,
        teams: localTeams,
        quota: getApiFootballQuotaStatus()
      });
    }
    try {
      const result = await fetchApiFootballTeams({ id, league, season, search }, store);
      return res.json({
        provider: "API_FOOTBALL",
        timezone: "Africa/Accra",
        count: result.teams.length,
        teams: result.teams,
        fromCache: result.fromCache,
        fetchedAt: result.fetchedAt,
        quota: getApiFootballQuotaStatus()
      });
    } catch (err) {
      const status = err instanceof ApiFootballError ? err.status : 502;
      return res.status(status).json({
        provider: "API_FOOTBALL",
        teams: [],
        error: err instanceof Error ? err.message : "Unable to fetch teams from API-Football.",
        quota: getApiFootballQuotaStatus()
      });
    }
  } catch (err) {
    next(err);
  }
});
app.get("/api/fixture-details", async (req, res, next) => {
  try {
    const store = getStore();
    const rawFixtureId = String(
      req.query.id ?? req.query.fixtureId ?? req.query.fixture ?? ""
    ).trim();
    if (!rawFixtureId) {
      return res.status(400).json({
        error: "Missing required fixture id query parameter (e.g. /api/fixture-details?id=af-123456)."
      });
    }
    if (readHighlightlyApiKey() && /^hl-[A-Za-z0-9_-]+$/i.test(rawFixtureId)) {
      try {
        const details = await fetchHighlightlyMatchDetails(rawFixtureId, store);
        const enriched2 = enrichFixture(details.fixtureId);
        return res.json({
          provider: "HIGHLIGHTLY",
          timezone: "Africa/Accra",
          fixture: enriched2,
          details,
          quota: getApiFootballQuotaStatus()
        });
      } catch (err) {
        const existingEnriched = enrichFixture(rawFixtureId);
        if (existingEnriched) {
          return res.json({
            provider: "HIGHLIGHTLY",
            timezone: "Africa/Accra",
            fixture: existingEnriched,
            details: {
              fixtureId: existingEnriched.id,
              externalId: existingEnriched.externalId ?? existingEnriched.id,
              provider: "HIGHLIGHTLY",
              timezone: "Africa/Accra",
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
              fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
              fromCache: true
            },
            warning: err instanceof Error ? err.message : "Highlightly live match details temporarily unavailable."
          });
        }
        const status = err instanceof HighlightlyError ? err.status : 502;
        return res.status(status).json({
          error: err instanceof Error ? err.message : "Unable to load match details from Highlightly API."
        });
      }
    }
    if (readApiFootballKey() && (/^\d+$/.test(rawFixtureId) || /^af-\d+$/i.test(rawFixtureId))) {
      try {
        const details = await fetchApiFootballFixtureDetails(rawFixtureId, store);
        const enriched2 = enrichFixture(details.fixtureId);
        return res.json({
          provider: "API_FOOTBALL",
          timezone: "Africa/Accra",
          fixture: enriched2,
          details,
          quota: getApiFootballQuotaStatus()
        });
      } catch (err) {
        const existingEnriched = enrichFixture(rawFixtureId);
        if (existingEnriched) {
          return res.json({
            provider: existingEnriched.provider,
            timezone: "Africa/Accra",
            fixture: existingEnriched,
            details: {
              fixtureId: existingEnriched.id,
              externalId: existingEnriched.externalId ?? existingEnriched.id,
              provider: existingEnriched.provider,
              timezone: "Africa/Accra",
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
              fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
              fromCache: true
            },
            warning: err instanceof Error ? err.message : "Live match details temporarily unavailable.",
            quota: getApiFootballQuotaStatus()
          });
        }
        const status = err instanceof ApiFootballError ? err.status : 502;
        return res.status(status).json({
          error: err instanceof Error ? err.message : "Unable to load fixture details from API-Football.",
          quota: getApiFootballQuotaStatus()
        });
      }
    }
    const enriched = enrichFixture(rawFixtureId);
    if (!enriched) {
      return res.status(404).json({
        error: readApiFootballKey() ? "Fixture not found." : "Fixture not found and API_FOOTBALL_KEY is not configured on this server."
      });
    }
    res.json({
      provider: enriched.provider,
      timezone: "Africa/Accra",
      fixture: enriched,
      details: {
        fixtureId: enriched.id,
        externalId: enriched.externalId ?? enriched.id,
        provider: enriched.provider,
        timezone: "Africa/Accra",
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
        fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
        fromCache: true
      },
      quota: getApiFootballQuotaStatus()
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/sportsbook/fixtures/:id/odds", (req, res) => {
  const enriched = enrichFixture(req.params.id);
  if (!enriched) {
    return res.status(404).json({ error: "Fixture not found." });
  }
  res.json({ fixture: enriched });
});
app.get("/api/odds", (req, res) => {
  const fixtureId = String(req.query.fixtureId ?? "").trim();
  if (fixtureId) {
    const enriched = enrichFixture(fixtureId);
    if (!enriched) {
      return res.status(404).json({ error: "Fixture not found." });
    }
    return res.json({ fixture: enriched });
  }
  const store = getStore();
  const items = store.fixtures.slice(0, 40).map((f) => enrichFixture(f.id)).filter((x) => Boolean(x));
  res.json({ fixtures: items });
});
app.get("/api/sportsbook/providers/status", (_req, res) => {
  const store = getStore();
  const liveProviderCount = store.fixtures.filter(
    (f) => (f.provider === "API_FOOTBALL" || f.provider === "HIGHLIGHTLY") && (f.status === "LIVE" || f.status === "HT")
  ).length;
  res.json({
    activeProvider: store.settings.activeFootballProvider,
    providers: getFootballProviderStatuses(),
    useIndependentOdds: store.settings.useIndependentOdds,
    liveProviderCount,
    quota: getApiFootballQuotaStatus(),
    highlightly: getHighlightlyMonitorStatus(),
    lastSync: getLastFootballSync(),
    lastLiveSync: getLastHighlightlyLiveSync()
  });
});
app.get("/api/admin/api-monitor", requireAuth, requireAdmin, (_req, res) => {
  const store = getStore();
  const highlightlyLiveCount = store.fixtures.filter(
    (f) => f.provider === "HIGHLIGHTLY" && (f.status === "LIVE" || f.status === "HT")
  ).length;
  const apiFootballLiveCount = store.fixtures.filter(
    (f) => f.provider === "API_FOOTBALL" && (f.status === "LIVE" || f.status === "HT")
  ).length;
  res.json({
    checkedAt: (/* @__PURE__ */ new Date()).toISOString(),
    activeProvider: store.settings.activeFootballProvider,
    providers: getFootballProviderStatuses(),
    useIndependentOdds: store.settings.useIndependentOdds,
    liveProviderCount: highlightlyLiveCount + apiFootballLiveCount,
    highlightlyLiveCount,
    apiFootballLiveCount,
    highlightly: getHighlightlyMonitorStatus(),
    quota: getApiFootballQuotaStatus(),
    lastSync: getLastFootballSync(),
    lastLiveSync: getLastHighlightlyLiveSync()
  });
});
app.get("/api/promotions", (_req, res) => {
  const store = getStore();
  res.json({ promotions: store.promotions.filter((p) => p.active) });
});
function createUniqueBookingCode(store) {
  const existing = new Set((store.bookingCodes ?? []).map((b) => b.code.toUpperCase()));
  for (let i = 0; i < 40; i += 1) {
    const code = generateBookingCode();
    if (!existing.has(code)) return code;
  }
  return generateBookingCode();
}
function recordBetHistory(store, bet, finalReturnGhs) {
  if (!Array.isArray(store.betHistory)) store.betHistory = [];
  if (store.betHistory.some((h) => h.betId === bet.id)) return;
  if (bet.status === "PENDING") return;
  const entry = {
    id: generateId("bh"),
    betId: bet.id,
    userId: bet.userId,
    reference: bet.reference,
    bookingCode: bet.bookingCode ?? null,
    betType: bet.betType,
    mode: bet.mode,
    outcome: bet.status,
    stakeGhs: bet.stakeGhs,
    combinedOdds: bet.combinedOdds,
    finalReturnGhs: Math.round(finalReturnGhs * 100) / 100,
    selections: bet.selections.map((s) => ({ ...s })),
    settledAt: bet.settledAt ?? (/* @__PURE__ */ new Date()).toISOString()
  };
  store.betHistory.unshift(entry);
}
function sanitizePublicBooking(booking) {
  return {
    id: booking.id,
    code: booking.code,
    betType: booking.betType,
    stakeGhs: booking.stakeGhs,
    combinedOdds: booking.combinedOdds,
    potentialReturnGhs: booking.potentialReturnGhs,
    selections: booking.selections.map((leg) => {
      const enriched = enrichFixture(leg.fixtureId);
      const market = enriched?.markets.find((m) => m.marketKey === leg.marketKey);
      const oddItem = market?.selections.find((s) => s.selectionKey === leg.selectionKey);
      const closed = !enriched || enriched.status === "FT" || enriched.status === "CANCELLED" || enriched.status === "POSTPONED";
      const available = !closed && Boolean(market) && Boolean(oddItem);
      return {
        ...leg,
        homeTeam: leg.homeTeam ?? enriched?.homeTeam.name,
        awayTeam: leg.awayTeam ?? enriched?.awayTeam.name,
        kickoffAt: leg.kickoffAt ?? enriched?.kickoffAt,
        currentOdds: oddItem?.odds,
        matchStatus: enriched?.status,
        available
      };
    }),
    status: booking.status,
    linkedBetId: booking.linkedBetId,
    linkedBetReference: booking.linkedBetReference ?? null,
    expiresAt: booking.expiresAt,
    createdAt: booking.createdAt
  };
}
function validateSlipSelections(rawSelections, maxSelections) {
  if (!Array.isArray(rawSelections) || rawSelections.length === 0 || rawSelections.length > maxSelections) {
    return {
      ok: false,
      error: `Please select between 1 and ${maxSelections} legs.`
    };
  }
  const verifiedSelections = [];
  const detailedSelections = [];
  const changes = [];
  const seenFixtures = /* @__PURE__ */ new Set();
  for (const raw of rawSelections) {
    const leg = raw ?? {};
    const fixtureId = String(leg.fixtureId ?? "").trim();
    const marketKey = String(leg.marketKey ?? "").trim();
    const selectionKey = String(leg.selectionKey ?? "").trim();
    const expectedOddsRaw = leg.expectedOdds ?? leg.odds;
    const expectedOdds = expectedOddsRaw !== void 0 && expectedOddsRaw !== null ? Number(expectedOddsRaw) : NaN;
    if (!fixtureId || !marketKey || !selectionKey) {
      return { ok: false, error: "Each selection must include a valid fixture, market, and outcome." };
    }
    if (seenFixtures.has(fixtureId)) {
      return { ok: false, error: "Duplicate fixture selections are not allowed on one slip." };
    }
    seenFixtures.add(fixtureId);
    const enriched = enrichFixture(fixtureId);
    if (!enriched) {
      return { ok: false, error: "One or more selected fixtures are unavailable." };
    }
    if (enriched.status === "FT" || enriched.status === "CANCELLED" || enriched.status === "POSTPONED") {
      return {
        ok: false,
        error: `${enriched.homeTeam.name} vs ${enriched.awayTeam.name} is closed or expired for betting.`
      };
    }
    const market = enriched.markets.find((m) => m.marketKey === marketKey);
    if (!market) {
      return {
        ok: false,
        error: `The ${marketKey} market for ${enriched.homeTeam.name} vs ${enriched.awayTeam.name} is currently suspended.`
      };
    }
    const oddItem = market.selections.find((s) => s.selectionKey === selectionKey);
    if (!oddItem) {
      return {
        ok: false,
        error: `Selected outcome for ${enriched.homeTeam.name} vs ${enriched.awayTeam.name} is unavailable.`
      };
    }
    const matchLabel = `${enriched.homeTeam.name} vs ${enriched.awayTeam.name}`;
    if (Number.isFinite(expectedOdds) && expectedOdds > 0 && Math.abs(oddItem.odds - expectedOdds) > 5e-3) {
      changes.push({
        fixtureId: enriched.id,
        matchLabel,
        marketKey: market.marketKey,
        selectionKey: oddItem.selectionKey,
        selectionLabel: oddItem.selectionLabel,
        previousOdds: Number(expectedOdds.toFixed(2)),
        currentOdds: Number(oddItem.odds.toFixed(2))
      });
    }
    verifiedSelections.push({
      fixtureId: enriched.id,
      matchLabel,
      homeTeam: enriched.homeTeam.name,
      awayTeam: enriched.awayTeam.name,
      leagueName: enriched.league.name,
      kickoffAt: enriched.kickoffAt,
      marketKey: market.marketKey,
      marketLabel: market.marketLabel,
      selectionKey: oddItem.selectionKey,
      selectionLabel: oddItem.selectionLabel,
      oddsTaken: oddItem.odds,
      oddsSource: oddItem.source,
      status: "PENDING"
    });
    detailedSelections.push({
      fixtureId: enriched.id,
      matchLabel,
      homeTeam: enriched.homeTeam.name,
      awayTeam: enriched.awayTeam.name,
      leagueName: enriched.league.name,
      kickoffAt: enriched.kickoffAt,
      matchStatus: enriched.status,
      marketKey: market.marketKey,
      marketLabel: market.marketLabel,
      selectionKey: oddItem.selectionKey,
      selectionLabel: oddItem.selectionLabel,
      odds: oddItem.odds,
      source: oddItem.source,
      available: true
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
    combinedOdds
  };
}
app.post("/api/bookings/validate", (req, res) => {
  const store = getStore();
  const rawSelections = Array.isArray(req.body?.selections) ? req.body.selections : [];
  const check = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
  if (!check.ok) {
    return res.status(400).json({
      valid: false,
      error: check.error,
      oddsChanged: false,
      changes: [],
      combinedOdds: 0,
      selections: []
    });
  }
  res.json({
    valid: true,
    oddsChanged: check.changes.length > 0,
    changes: check.changes,
    combinedOdds: check.combinedOdds,
    selections: check.detailedSelections
  });
});
app.post("/api/bookings", requireAuth, betLimiter, async (req, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    const user = req.authUser;
    if (!Array.isArray(store.betSlips)) store.betSlips = [];
    if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
    const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim();
    const rawSelections = Array.isArray(req.body?.selections) ? req.body.selections : [];
    const stakeInput = Number(req.body?.stakeGhs ?? 0);
    const stakeGhs = Number.isFinite(stakeInput) && stakeInput > 0 ? Math.round(stakeInput * 100) / 100 : 0;
    const betType = req.body?.betType === "SINGLE" ? "SINGLE" : "MULTIPLE";
    const acceptOddsChanges = Boolean(req.body?.acceptOddsChanges);
    if (!idempotencyKey || idempotencyKey.length < 8) {
      return res.status(400).json({ error: "Missing valid idempotency key." });
    }
    const existing = store.bookingCodes.find(
      (b) => b.idempotencyKey === idempotencyKey && b.userId === user.id
    );
    if (existing) {
      return res.json({
        duplicate: true,
        booking: sanitizePublicBooking(existing)
      });
    }
    if (stakeGhs > 0 && (stakeGhs < store.settings.minStakeGhs || stakeGhs > store.settings.maxStakeGhs)) {
      return res.status(400).json({
        error: `Stake must be between GHS ${store.settings.minStakeGhs.toFixed(2)} and GHS ${store.settings.maxStakeGhs.toFixed(2)}.`
      });
    }
    const check = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    if (check.changes.length > 0 && !acceptOddsChanges) {
      return res.status(409).json({
        code: "ODDS_CHANGED",
        error: "One or more odds changed. Please review and confirm the updated odds to generate your booking code.",
        changes: check.changes,
        updatedSelections: check.detailedSelections,
        combinedOdds: check.combinedOdds
      });
    }
    const effectiveType = check.verifiedSelections.length > 1 ? betType : "SINGLE";
    const potentialReturnGhs = effectiveType === "SINGLE" && check.verifiedSelections.length > 1 ? Math.round(
      check.verifiedSelections.reduce((sum, s) => sum + stakeGhs * s.oddsTaken, 0) * 100
    ) / 100 : Math.min(
      Math.round(stakeGhs * check.combinedOdds * 100) / 100,
      store.settings.maxPotentialWinGhs
    );
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const earliestKickoff = check.verifiedSelections.map((s) => s.kickoffAt ? new Date(s.kickoffAt).getTime() : NaN).filter((t) => Number.isFinite(t)).sort((a, b) => a - b)[0];
    const slip = {
      id: generateId("slip"),
      userId: user.id,
      betType: effectiveType,
      stakeGhs,
      combinedOdds: check.combinedOdds,
      potentialWinGhs: potentialReturnGhs,
      selections: check.verifiedSelections,
      status: "BOOKED",
      createdAt: now,
      updatedAt: now
    };
    const booking = {
      id: generateId("bk"),
      code: createUniqueBookingCode(store),
      slipId: slip.id,
      idempotencyKey,
      userId: user.id,
      betType: effectiveType,
      stakeGhs,
      combinedOdds: check.combinedOdds,
      potentialReturnGhs,
      selections: check.verifiedSelections,
      status: "BOOKED",
      linkedBetId: null,
      linkedBetReference: null,
      expiresAt: earliestKickoff ? new Date(earliestKickoff + 2 * 60 * 60 * 1e3).toISOString() : null,
      createdAt: now
    };
    store.betSlips.unshift(slip);
    store.bookingCodes.unshift(booking);
    persistStore();
    res.status(201).json({
      booking: sanitizePublicBooking(booking),
      slip
    });
  } catch (err) {
    next(err);
  }
});
function deterministicBookingCodeFromSeed(seed) {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const digits = "23456789";
  const pool = letters + digits;
  const hash = crypto4.createHash("sha256").update(seed).digest();
  const chars = [
    letters[hash[0] % letters.length],
    letters[hash[1] % letters.length],
    digits[hash[2] % digits.length],
    digits[hash[3] % digits.length],
    pool[hash[4] % pool.length],
    pool[hash[5] % pool.length],
    pool[hash[6] % pool.length]
  ];
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = hash[7 + i] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
function buildRecommendedFootballCodes(store) {
  const candidates = store.fixtures.filter(
    (f) => f.category === "FOOTBALL" && f.provider !== "CATALOG" && (f.status === "UPCOMING" || f.status === "LIVE" || f.status === "HT")
  ).sort((a, b) => new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime());
  if (candidates.length === 0) return [];
  const enrichedPool = candidates.slice(0, 36).map((f) => enrichFixture(f.id)).filter((f) => Boolean(f));
  if (enrichedPool.length === 0) return [];
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const dayBucket = nowIso.slice(0, 10);
  const strategies = [
    {
      key: "1X2_FAVS",
      title: "1X2 Match Result Acca",
      marketKey: "1X2",
      marketDisplay: "1X2",
      sliceStart: 0,
      maxLegs: 10,
      pickOutcome: (outcomes) => {
        const home = outcomes.find((o) => o.key === "HOME");
        const away = outcomes.find((o) => o.key === "AWAY");
        const pair = [home, away].filter(Boolean);
        if (pair.length === 0) return null;
        pair.sort((a, b) => a.odds - b.odds);
        const best = pair[0];
        return {
          ...best,
          displayLabel: best.key === "HOME" ? "Home" : "Away"
        };
      }
    },
    {
      key: "BTTS_GG",
      title: "GG / NG Goals Acca",
      marketKey: "BTTS",
      marketDisplay: "GG/NG",
      sliceStart: enrichedPool.length > 10 ? 4 : 0,
      maxLegs: 10,
      pickOutcome: (outcomes) => {
        const yes = outcomes.find((o) => o.key === "YES");
        const no = outcomes.find((o) => o.key === "NO");
        const chosen = yes && yes.odds <= 2.25 ? yes : no ?? yes;
        if (!chosen) return null;
        return {
          ...chosen,
          displayLabel: chosen.key === "YES" ? "Yes" : "No"
        };
      }
    },
    {
      key: "OU_2_5_MIX",
      title: "Over/Under 2.5 Goals Multi",
      marketKey: "OU_2_5",
      marketDisplay: "O/U 2.5",
      sliceStart: enrichedPool.length > 14 ? 8 : 0,
      maxLegs: 12,
      pickOutcome: (outcomes) => {
        const over = outcomes.find((o) => o.key === "OVER");
        const under = outcomes.find((o) => o.key === "UNDER");
        const pair = [over, under].filter(Boolean);
        if (pair.length === 0) return null;
        pair.sort((a, b) => a.odds - b.odds);
        const best = pair[0];
        return {
          ...best,
          displayLabel: best.key === "OVER" ? "Over 2.5" : "Under 2.5"
        };
      }
    }
  ];
  const results = [];
  for (const strat of strategies) {
    const ordered = [
      ...enrichedPool.slice(strat.sliceStart),
      ...enrichedPool.slice(0, strat.sliceStart)
    ];
    const selections = [];
    let combinedOdds = 1;
    for (const fx of ordered) {
      if (selections.length >= strat.maxLegs) break;
      const market = fx.markets.find((m) => m.marketKey === strat.marketKey);
      if (!market) continue;
      const picked = strat.pickOutcome(
        market.selections.map((s) => ({
          key: s.selectionKey,
          label: s.selectionLabel,
          odds: s.odds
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
        status: "OPEN"
      });
    }
    if (selections.length === 0) continue;
    const roundedOdds = Math.round(combinedOdds * 100) / 100;
    const defaultStake = 10;
    const potentialReturnGhs = Math.min(
      Math.round(defaultStake * roundedOdds * 100) / 100,
      store.settings.maxPotentialWinGhs
    );
    const seed = `strikebet:rec:${dayBucket}:${strat.key}:${selections.map((s) => s.fixtureId).join(",")}`;
    const code = deterministicBookingCodeFromSeed(seed);
    results.push({
      id: `rec_${code}`,
      code,
      betType: selections.length > 1 ? "MULTIPLE" : "SINGLE",
      stakeGhs: defaultStake,
      combinedOdds: roundedOdds,
      potentialReturnGhs,
      selections,
      status: "BOOKED",
      linkedBetId: null,
      linkedBetReference: null,
      expiresAt: null,
      createdAt: nowIso,
      folds: selections.length,
      recommendedTitle: strat.title
    });
  }
  return results;
}
app.get("/api/bookings/recommended", async (_req, res) => {
  await refreshPublishedGamesFromSql();
  const store = getStore();
  const hasRealFootball = store.fixtures.some(
    (f) => f.category === "FOOTBALL" && f.provider !== "CATALOG" && (f.status === "UPCOMING" || f.status === "LIVE" || f.status === "HT")
  );
  if (!hasRealFootball && (Boolean(readApiFootballKey()) || Boolean(readHighlightlyApiKey()))) {
    try {
      await maybeAutoSyncActiveFootballProvider(store, persistStore);
    } catch {
    }
  }
  const recommended = buildRecommendedFootballCodes(store);
  res.json({ recommended });
});
app.get("/api/bookings/my", requireAuth, (req, res) => {
  const store = getStore();
  const bookings = (store.bookingCodes ?? []).filter((b) => b.userId === req.authUser.id).slice(0, 80).map(sanitizePublicBooking);
  res.json({ bookings });
});
app.get("/api/bookings/:code", (req, res) => {
  const store = getStore();
  const rawCode = String(req.params.code ?? "").replace(/\s+/g, "").trim().toUpperCase();
  if (!rawCode || rawCode.length < 4 || rawCode.length > 32) {
    return res.status(400).json({ error: "Enter a valid 7-character STRIKEBET booking code." });
  }
  const booking = (store.bookingCodes ?? []).find((b) => b.code.toUpperCase() === rawCode);
  if (booking) {
    return res.json({ booking: sanitizePublicBooking(booking) });
  }
  const recommended = buildRecommendedFootballCodes(store).find(
    (r) => r.code.toUpperCase() === rawCode
  );
  if (recommended) {
    return res.json({ booking: recommended });
  }
  return res.status(404).json({ error: `Booking code "${rawCode}" was not found.` });
});
app.post("/api/bets", requireAuth, betLimiter, async (req, res, next) => {
  try {
    await Promise.all([refreshPlatformSettingsFromSql(true), refreshPublishedGamesFromSql()]);
    const store = getStore();
    const user = req.authUser;
    if (!Array.isArray(store.betSlips)) store.betSlips = [];
    if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
    const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim();
    const rawSelections = Array.isArray(req.body?.selections) ? req.body.selections : [];
    const stakeGhs = Number(req.body?.stakeGhs);
    const betType = req.body?.betType === "MULTIPLE" ? "MULTIPLE" : "SINGLE";
    const acceptOddsChanges = Boolean(req.body?.acceptOddsChanges);
    const requestedBookingCode = String(req.body?.bookingCode ?? "").trim().toUpperCase();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      return res.status(400).json({ error: "Missing valid idempotency key." });
    }
    const duplicateBet = store.bets.find((b) => b.idempotencyKey === idempotencyKey);
    if (duplicateBet) {
      const linkedBooking = duplicateBet.bookingCode ? store.bookingCodes.find((bk) => bk.code === duplicateBet.bookingCode) : void 0;
      return res.json({
        duplicate: true,
        bet: duplicateBet,
        booking: linkedBooking ? sanitizePublicBooking(linkedBooking) : null,
        wallet: getOrCreateWallet(store, user.id)
      });
    }
    if (user.status === "SUSPENDED") {
      return res.status(403).json({ error: "Account suspended. Betting is disabled." });
    }
    if (user.selfExcludedUntil && new Date(user.selfExcludedUntil).getTime() > Date.now()) {
      return res.status(403).json({
        error: `Self-exclusion is active until ${new Date(user.selfExcludedUntil).toLocaleDateString()}.`
      });
    }
    if (!user.ageVerified) {
      return res.status(403).json({ error: "Age verification (18+) is required before placing bets." });
    }
    if (!Number.isFinite(stakeGhs) || stakeGhs < store.settings.minStakeGhs || stakeGhs > store.settings.maxStakeGhs) {
      return res.status(400).json({
        error: `Stake must be between GHS ${store.settings.minStakeGhs.toFixed(2)} and GHS ${store.settings.maxStakeGhs.toFixed(2)}.`
      });
    }
    const lossToday = todayLossForUser(user.id);
    if (lossToday >= user.dailyLossLimitGhs) {
      return res.status(403).json({
        error: `Daily loss limit of GHS ${user.dailyLossLimitGhs.toFixed(2)} reached.`
      });
    }
    const check = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    if (check.changes.length > 0 && !acceptOddsChanges) {
      return res.status(409).json({
        code: "ODDS_CHANGED",
        error: "One or more odds changed. Please review and confirm the updated odds before placing your bet.",
        changes: check.changes,
        updatedSelections: check.detailedSelections,
        combinedOdds: check.combinedOdds
      });
    }
    const verifiedSelections = check.verifiedSelections;
    const effectiveType = verifiedSelections.length > 1 ? "MULTIPLE" : betType;
    const combinedOdds = check.combinedOdds;
    const potentialWinGhs = Math.min(
      Math.round(stakeGhs * combinedOdds * 100) / 100,
      store.settings.maxPotentialWinGhs
    );
    const wallet = getOrCreateWallet(store, user.id);
    if (wallet.availableBalance < stakeGhs) {
      return res.status(400).json({
        error: `Insufficient balance (GHS ${wallet.availableBalance.toFixed(2)} available). Initiate a deposit first.`
      });
    }
    const liveModeActive = store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled);
    const existingBooking = requestedBookingCode ? store.bookingCodes.find((b) => b.code.toUpperCase() === requestedBookingCode && b.userId === user.id) : void 0;
    const bookingCodeValue = existingBooking ? existingBooking.code : createUniqueBookingCode(store);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const bet = {
      id: generateId("bet"),
      reference: generateReference("SB"),
      bookingCode: bookingCodeValue,
      idempotencyKey,
      userId: user.id,
      subAdminId: user.referredBySubAdminId,
      betType: effectiveType,
      mode: liveModeActive ? "LIVE" : "SANDBOX",
      stakeGhs: Math.round(stakeGhs * 100) / 100,
      combinedOdds,
      potentialWinGhs,
      status: "PENDING",
      selections: verifiedSelections,
      settledAt: null,
      createdAt: now
    };
    applyLedgerMutation(store, {
      userId: user.id,
      type: "BET_STAKE",
      amountGhs: bet.stakeGhs,
      idempotencyKey: `stake:${bet.id}`,
      debitAccount: `USER_WALLET:${user.id}`,
      creditAccount: "HOUSE_OPEN_BETS_ESCROW",
      description: `${bet.betType} bet stake \xB7 ${bet.reference}`,
      metadata: { betId: bet.id, combinedOdds, bookingCode: bookingCodeValue }
    });
    let bookingRecord;
    if (existingBooking) {
      existingBooking.status = "ACCEPTED";
      existingBooking.linkedBetId = bet.id;
      existingBooking.linkedBetReference = bet.reference;
      existingBooking.stakeGhs = bet.stakeGhs;
      existingBooking.combinedOdds = bet.combinedOdds;
      existingBooking.potentialReturnGhs = bet.potentialWinGhs;
      existingBooking.selections = verifiedSelections.map((s) => ({ ...s }));
      bookingRecord = existingBooking;
    } else {
      bookingRecord = {
        id: generateId("bk"),
        code: bookingCodeValue,
        slipId: null,
        idempotencyKey: `bk:${bet.id}`,
        userId: user.id,
        betType: effectiveType,
        stakeGhs: bet.stakeGhs,
        combinedOdds: bet.combinedOdds,
        potentialReturnGhs: bet.potentialWinGhs,
        selections: verifiedSelections.map((s) => ({ ...s })),
        status: "ACCEPTED",
        linkedBetId: bet.id,
        linkedBetReference: bet.reference,
        expiresAt: null,
        createdAt: now
      };
      store.bookingCodes.unshift(bookingRecord);
    }
    store.bets.unshift(bet);
    pushNotification(store, {
      userId: user.id,
      category: "BET",
      title: "Bet Accepted",
      message: `${bet.reference} (Code ${bookingCodeValue}) accepted (${bet.mode} mode) \xB7 Stake GHS ${bet.stakeGhs.toFixed(2)} \xB7 Potential win GHS ${bet.potentialWinGhs.toFixed(2)}.`
    });
    const updatedWallet = getOrCreateWallet(store, user.id);
    await persistSettledBetToSql(bet, updatedWallet);
    res.status(201).json({
      bet,
      booking: sanitizePublicBooking(bookingRecord),
      wallet: updatedWallet
    });
  } catch (err) {
    next(err);
  }
});
function enrichBetWithLiveFixtures(store, bet) {
  const nowMs = Date.now();
  return {
    ...bet,
    selections: bet.selections.map((sel) => {
      const fx = store.fixtures.find((f) => f.id === sel.fixtureId);
      const kickoffIso = fx?.kickoffAt ?? sel.kickoffAt;
      const kickoffMs = kickoffIso ? Date.parse(kickoffIso) : Number.NaN;
      let matchStatus = fx?.status;
      let liveMinute = fx?.minute ?? 0;
      if ((!matchStatus || matchStatus === "UPCOMING") && Number.isFinite(kickoffMs) && nowMs >= kickoffMs && nowMs < kickoffMs + 135 * 6e4) {
        matchStatus = "LIVE";
        liveMinute = Math.max(1, Math.min(90, Math.floor((nowMs - kickoffMs) / 6e4) + 1));
      } else if (matchStatus === "LIVE" && liveMinute <= 0 && Number.isFinite(kickoffMs) && nowMs >= kickoffMs) {
        liveMinute = Math.max(1, Math.min(90, Math.floor((nowMs - kickoffMs) / 6e4) + 1));
      }
      return {
        ...sel,
        kickoffAt: kickoffIso,
        matchStatus: matchStatus ?? "UPCOMING",
        liveMinute,
        homeScore: fx?.homeScore ?? 0,
        awayScore: fx?.awayScore ?? 0,
        fixtureUpdatedAt: fx?.updatedAt ?? bet.createdAt
      };
    })
  };
}
async function handleGetUserBets(req, res, next, forcedScope) {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    const userId = req.authUser.id;
    const nowMs = Date.now();
    const hasStartedPendingBet = store.bets.some(
      (b) => b.userId === userId && b.status === "PENDING" && b.selections.some((s) => {
        const fx = store.fixtures.find((f) => f.id === s.fixtureId);
        if (!fx) return false;
        if (fx.status === "LIVE" || fx.status === "HT") return true;
        const kMs = Date.parse(fx.kickoffAt);
        return Number.isFinite(kMs) && nowMs >= kMs && fx.status === "UPCOMING";
      })
    );
    if (hasStartedPendingBet && readHighlightlyApiKey()) {
      await fetchHighlightlyLiveFixtures(store).catch(() => {
      });
    }
    await autoSettlePendingBetsForUser(store, userId);
    const status = String(req.query.status ?? "ALL").toUpperCase();
    const scope = forcedScope ?? String(req.query.scope ?? "").toUpperCase();
    let bets2 = store.bets.filter((b) => b.userId === userId);
    if (scope === "OPEN") {
      bets2 = bets2.filter((b) => b.status === "PENDING");
    } else if (scope === "HISTORY") {
      bets2 = bets2.filter((b) => b.status !== "PENDING");
    }
    if (status !== "ALL") {
      bets2 = bets2.filter((b) => b.status === status);
    }
    res.json({
      bets: bets2.map((b) => enrichBetWithLiveFixtures(store, b)),
      wallet: getOrCreateWallet(store, userId),
      serverTime: (/* @__PURE__ */ new Date()).toISOString(),
      cashoutSupported: false,
      cashoutNotice: "Cash Out is unavailable until an authorized live sportsbook cash-out provider is connected."
    });
  } catch (err) {
    next(err);
  }
}
app.get("/api/bets/my", requireAuth, (req, res, next) => {
  void handleGetUserBets(req, res, next);
});
app.get("/api/bets/open", requireAuth, (req, res, next) => {
  void handleGetUserBets(req, res, next, "OPEN");
});
app.get("/api/bets/history", requireAuth, (req, res) => {
  const store = getStore();
  const userId = req.authUser.id;
  const stored = (store.betHistory ?? []).filter((h) => h.userId === userId);
  const seenBetIds = new Set(stored.map((h) => h.betId));
  const fallback = store.bets.filter((b) => b.userId === userId && b.status !== "PENDING" && !seenBetIds.has(b.id)).map((b) => ({
    id: `bh_${b.id}`,
    betId: b.id,
    userId: b.userId,
    reference: b.reference,
    bookingCode: b.bookingCode ?? null,
    betType: b.betType,
    mode: b.mode,
    outcome: b.status,
    stakeGhs: b.stakeGhs,
    combinedOdds: b.combinedOdds,
    finalReturnGhs: b.status === "WON" ? b.potentialWinGhs : b.status === "CANCELLED" || b.status === "VOID" ? b.stakeGhs : 0,
    selections: b.selections,
    settledAt: b.settledAt ?? b.createdAt
  }));
  const history = [...stored, ...fallback].sort(
    (a, b) => new Date(b.settledAt).getTime() - new Date(a.settledAt).getTime()
  );
  res.json({ history });
});
app.get("/api/bets/recent-wins", requireAuth, async (req, res, next) => {
  try {
    await Promise.all([refreshPublishedGamesFromSql(), syncWinCelebrationAcksFromSql()]);
    const store = getStore();
    const userId = req.authUser.id;
    await autoSettlePendingBetsForUser(store, userId);
    const wins = store.bets.filter((b) => b.userId === userId && b.status === "WON" && !b.winCelebratedAt).sort(
      (a, b) => new Date(b.settledAt ?? b.createdAt).getTime() - new Date(a.settledAt ?? a.createdAt).getTime()
    ).slice(0, 10);
    const wallet = getOrCreateWallet(store, userId);
    res.json({ wins, wallet });
  } catch (err) {
    next(err);
  }
});
app.post("/api/bets/:id/ack-win", requireAuth, async (req, res, next) => {
  try {
    const store = getStore();
    const bet = store.bets.find((b) => b.id === req.params.id && b.userId === req.authUser.id);
    if (!bet) return res.status(404).json({ error: "Bet not found." });
    const ackAt = (/* @__PURE__ */ new Date()).toISOString();
    bet.winCelebratedAt = ackAt;
    await persistWinCelebrationAckToSql(bet.id, ackAt);
    res.json({ ok: true, betId: bet.id, winCelebratedAt: ackAt });
  } catch (err) {
    next(err);
  }
});
app.post("/api/bets/:id/cashout", requireAuth, betLimiter, (req, res) => {
  const store = getStore();
  if (!Array.isArray(store.cashoutRequests)) store.cashoutRequests = [];
  const user = req.authUser;
  const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim() || generateId("co_key");
  const bet = store.bets.find((b) => b.id === req.params.id && b.userId === user.id);
  if (!bet) return res.status(404).json({ error: "Bet not found." });
  if (bet.status !== "PENDING") {
    return res.status(400).json({ error: "Cash Out is only available for open, unsettled bets." });
  }
  const existing = store.cashoutRequests.find(
    (r) => r.idempotencyKey === idempotencyKey && r.userId === user.id
  );
  if (existing) {
    return res.status(503).json({
      duplicate: true,
      cashoutSupported: false,
      error: existing.providerNote,
      request: existing
    });
  }
  const record = {
    id: generateId("co"),
    betId: bet.id,
    userId: user.id,
    idempotencyKey,
    requestedAmountGhs: null,
    providerQuoteGhs: null,
    status: "UNAVAILABLE",
    providerNote: "Cash Out is unavailable because no authorized live sportsbook cash-out provider is connected. No payout was processed.",
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  store.cashoutRequests.unshift(record);
  persistStore();
  return res.status(503).json({
    cashoutSupported: false,
    error: record.providerNote,
    request: record
  });
});
app.post("/api/bets/:id/cancel", requireAuth, (req, res) => {
  const store = getStore();
  const bet = store.bets.find((b) => b.id === req.params.id && b.userId === req.authUser.id);
  if (!bet) return res.status(404).json({ error: "Bet not found." });
  if (bet.status !== "PENDING") {
    return res.status(400).json({ error: "Only pending bets can be cancelled." });
  }
  const hasLiveLeg = bet.selections.some((s) => {
    const f = store.fixtures.find((x) => x.id === s.fixtureId);
    return f && (f.status === "LIVE" || f.status === "HT" || f.status === "FT");
  });
  if (hasLiveLeg) {
    return res.status(400).json({ error: "Bets containing live or completed matches cannot be cancelled." });
  }
  bet.status = "CANCELLED";
  bet.settledAt = (/* @__PURE__ */ new Date()).toISOString();
  bet.selections = bet.selections.map((s) => ({ ...s, status: "VOID" }));
  applyLedgerMutation(store, {
    userId: bet.userId,
    type: "BET_REFUND",
    amountGhs: bet.stakeGhs,
    idempotencyKey: `refund:${bet.id}`,
    debitAccount: "HOUSE_OPEN_BETS_ESCROW",
    creditAccount: `USER_WALLET:${bet.userId}`,
    description: `Cancelled bet refund \xB7 ${bet.reference}`,
    metadata: { betId: bet.id }
  });
  recordBetHistory(store, bet, bet.stakeGhs);
  pushNotification(store, {
    userId: bet.userId,
    category: "BET",
    title: "Bet Cancelled & Refunded",
    message: `${bet.reference} was cancelled. GHS ${bet.stakeGhs.toFixed(2)} returned to your wallet.`
  });
  persistStore();
  res.json({ bet, wallet: getOrCreateWallet(store, bet.userId) });
});
app.get("/api/wallet", requireAuth, async (req, res, next) => {
  try {
    const userId = req.authUser.id;
    const overview = await refreshWalletOverviewFromSql(userId);
    res.json({
      wallet: overview.wallet,
      transactions: overview.transactions.slice(0, 60),
      deposits: overview.deposits.slice(0, 40),
      withdrawals: overview.withdrawals.slice(0, 40)
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/payments/providers", async (_req, res, next) => {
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
        enabled: inProd ? p.enabled && configured : p.enabled
      };
    });
    res.json({
      providers,
      depositOnlyProviders: ["MARKUP_PAY"],
      markupPay: getMarkupPayConfigStatus(),
      paymentApproval: {
        ...approval,
        missingRequirementsCount: approval.missingRequirements.length
      },
      maintenance: getMaintenanceStatus(store)
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/admin/payments/markup-pay/test", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const store = getStore();
    const result = await probeMarkupPayAuth();
    await persistAuditLogToSql(
      store,
      req.authUser,
      "MARKUP_PAY_AUTH_PROBE",
      "PAYMENT_PROVIDER",
      "MARKUP_PAY",
      `HTTP ${result.httpStatus ?? "ERR"} \xB7 authAccepted=${result.authAccepted} \xB7 code=${result.errorCode ?? "NONE"}`
    );
    persistStore();
    res.json({ result });
  } catch (err) {
    next(err);
  }
});
app.post("/api/payments/deposits/init", requireAuth, paymentLimiter, async (req, res) => {
  try {
    assertProductionDatabaseConfigured();
    await refreshPlatformSettingsFromSql(true);
    const store = getStore();
    const user = req.authUser;
    const providerCode = String(req.body?.providerCode ?? "").toUpperCase();
    const amountGhs = Number(req.body?.amountGhs);
    const phone = String(req.body?.phone ?? user.phone ?? "").trim();
    const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim();
    if (!idempotencyKey || idempotencyKey.length < 8) {
      return res.status(400).json({ error: "Missing idempotency key." });
    }
    const existing = await resolveDepositByIdempotencyKey(idempotencyKey);
    if (existing) {
      return res.json({
        duplicate: true,
        message: existing.status === "VERIFIED" ? `Deposit ${existing.reference} was already confirmed by verified webhook and credited.` : existing.status === "FAILED" ? `Deposit ${existing.reference} previously failed: ${existing.statusMessage}` : `Deposit ${existing.reference} is already pending confirmation.`,
        deposit: existing
      });
    }
    const maintenance = getMaintenanceStatus(store);
    if (maintenance.depositsLocked) {
      const lockMsg = maintenance.depositsMaintenanceMessage || DEFAULT_DEPOSIT_MAINTENANCE_MSG;
      await persistAuditLogToSql(
        store,
        user,
        "DEPOSIT_BLOCKED_MAINTENANCE",
        "DEPOSIT",
        null,
        `Blocked deposit of GHS ${Number.isFinite(amountGhs) ? amountGhs.toFixed(2) : "0.00"} while deposits are locked for maintenance.`
      );
      return res.status(503).json({
        code: "DEPOSITS_MAINTENANCE_LOCKED",
        error: lockMsg,
        maintenance
      });
    }
    const provider = store.paymentProviders.find((p) => p.code === providerCode);
    if (providerCode !== "MARKUP_PAY") {
      return res.status(400).json({
        error: "Deposits on STRIKEBET are accepted exclusively via Markup Pay (MTN Mobile Money)."
      });
    }
    if (!provider || !provider.enabled) {
      return res.status(400).json({ error: "Markup Pay is currently unavailable." });
    }
    if (!phone || phone.replace(/\D/g, "").length < 9) {
      return res.status(400).json({
        error: "Enter a valid Ghana MTN Mobile Money phone number (e.g. 024xxxxxxx or +23324xxxxxxx)."
      });
    }
    const approval = getPaymentApprovalStatus(store);
    const requestedSandbox = req.body?.mode === "SANDBOX";
    if (requestedSandbox && approval.sandboxTestingDisabled) {
      return res.status(403).json({
        code: "SANDBOX_DISABLED",
        error: "Sandbox testing mode has been disabled by the website owner. All deposits run in live real-money mode."
      });
    }
    const isSandboxDeposit = approval.sandboxTestingDisabled ? false : requestedSandbox || provider.mode === "SANDBOX" || approval.markupPayKeyType === "TEST";
    if (isProductionRuntime() && !isProviderConfigured(provider)) {
      return res.status(503).json({
        code: "INTEGRATION_INACTIVE",
        error: `${provider.name} deposits are inactive until server payment credentials (MARKUP_PAY_API_KEY, MARKUP_PAY_API_SECRET, MARKUP_PAY_WEBHOOK_SECRET) are configured.`
      });
    }
    if (!isSandboxDeposit && !approval.liveMtnMomoDepositsAllowed) {
      await persistAuditLogToSql(
        store,
        user,
        "LIVE_DEPOSIT_BLOCKED_UNAPPROVED",
        "DEPOSIT",
        null,
        `Blocked live ${providerCode} deposit of GHS ${Number.isFinite(amountGhs) ? amountGhs.toFixed(2) : "0.00"}. Missing: ${approval.missingRequirements.join("; ")}`
      );
      return res.status(403).json({
        code: "REGULATORY_LOCK",
        error: "Live MTN Mobile Money deposits are disabled until Ghana Gaming Commission licensing and Markup Pay / MTN Mobile Money approvals are verified.",
        missingRequirements: approval.missingRequirements
      });
    }
    const effectiveMinDeposit = Math.max(200, provider.minDepositGhs);
    if (!Number.isFinite(amountGhs) || amountGhs < effectiveMinDeposit || amountGhs > provider.maxDepositGhs) {
      return res.status(400).json({
        error: `Deposit must be between GHS ${effectiveMinDeposit.toFixed(2)} and GHS ${provider.maxDepositGhs.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} for ${provider.name}.`
      });
    }
    const todayTotal = todayDepositsForUser(user.id);
    if (todayTotal + amountGhs > user.dailyDepositLimitGhs) {
      return res.status(403).json({
        error: `This deposit exceeds your daily limit of GHS ${user.dailyDepositLimitGhs.toFixed(2)}.`
      });
    }
    const rawNetwork = String(req.body?.network ?? "MTN").toUpperCase();
    const network = rawNetwork === "TELECEL" ? "TELECEL" : rawNetwork === "ATL" ? "ATL" : "MTN";
    const reference = generateReference("DEP");
    const requestHost = String(req.get("host") ?? "").toLowerCase().split(":")[0];
    const callbackBase = (requestHost === PRIMARY_DOMAIN || requestHost === `www.${PRIMARY_DOMAIN}` ? PUBLIC_SITE_URL : process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
    const webhookPathSegment = providerCode === "MARKUP_PAY" ? "markuppay" : providerCode;
    let init;
    try {
      init = await initializeProviderDeposit({
        provider: isSandboxDeposit ? { ...provider, mode: "SANDBOX" } : provider,
        reference,
        amountGhs,
        email: user.email,
        phone,
        customerName: user.fullName,
        network,
        method: "mobilemoney",
        callbackUrl: `${callbackBase}/?paymentRef=${reference}`,
        webhookUrl: `${callbackBase}/api/webhooks/${webhookPathSegment}`
      });
    } catch (gatewayErr) {
      if (gatewayErr instanceof PaymentIntegrationInactiveError) {
        throw gatewayErr;
      }
      const errMessage = gatewayErr instanceof Error ? gatewayErr.message : "Unable to initialize Markup Pay payment.";
      const failedDeposit = {
        id: generateId("dep"),
        reference,
        idempotencyKey,
        userId: user.id,
        providerCode,
        mode: isSandboxDeposit ? "SANDBOX" : "LIVE",
        amountGhs: Math.round(amountGhs * 100) / 100,
        phone,
        status: "FAILED",
        providerReference: null,
        checkoutUrl: null,
        statusMessage: `Payment failed to initialize: ${errMessage}`,
        verifiedAt: null,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      await persistDepositToSql(failedDeposit);
      await persistAuditLogToSql(
        store,
        user,
        "DEPOSIT_INIT_FAILED",
        "DEPOSIT",
        failedDeposit.id,
        `${failedDeposit.reference} (${failedDeposit.mode}, ${network}) \xB7 GHS ${failedDeposit.amountGhs.toFixed(2)} \xB7 ${errMessage}`
      );
      return res.status(502).json({
        error: `Deposit failed (${reference}): ${errMessage}`,
        deposit: failedDeposit
      });
    }
    const effectiveMode = !isSandboxDeposit && provider.mode === "LIVE" && approval.liveMtnMomoDepositsAllowed ? "LIVE" : "SANDBOX";
    const pendingMessage = effectiveMode === "SANDBOX" ? `Sandbox ${network} Mobile Money request created (${reference}). Pending verified Markup Pay webhook confirmation \u2014 wallet will credit only after a verified webhook arrives.` : `${network} Mobile Money prompt initiated (${reference}). Approve on your phone \u2014 your wallet will be credited automatically once Markup Pay confirms via verified webhook.`;
    const deposit = {
      id: generateId("dep"),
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
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    await persistDepositToSql(deposit);
    await persistAuditLogToSql(
      store,
      user,
      "DEPOSIT_INITIATED",
      "DEPOSIT",
      deposit.id,
      `${deposit.reference} (${deposit.mode}, ${network}) \xB7 GHS ${deposit.amountGhs.toFixed(2)} \xB7 providerRef=${deposit.providerReference ?? "none"}`
    );
    pushNotification(store, {
      userId: user.id,
      category: "DEPOSIT",
      title: `Deposit Pending (${deposit.mode}) \xB7 ${provider.name}`,
      message: `${deposit.reference} for GHS ${deposit.amountGhs.toFixed(2)} is pending. Your wallet updates only after verified Markup Pay webhook confirmation.`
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
        error: err.message
      });
    }
    console.error("Deposit init failed:", err instanceof Error ? err.message : "unknown");
    res.status(502).json({
      error: err instanceof Error ? err.message : "Unable to initialize payment provider."
    });
  }
});
app.post("/api/payments/deposits/:idOrRef/verify", requireAuth, paymentLimiter, async (req, res) => {
  try {
    assertProductionDatabaseConfigured();
    const store = getStore();
    const actor = req.authUser;
    const key = String(req.params.idOrRef ?? "").trim();
    const deposit = await resolveDepositByRefOrId(key);
    if (!deposit) {
      return res.status(404).json({ error: "Deposit record not found." });
    }
    const isDepositOwner = deposit.userId === actor.id;
    const isOperator = hasAdminPermission(store, actor, "MANAGE_DEPOSITS");
    const allowedIds = getAllowedUserIdsForOperator(store, actor);
    const inOperatorScope = isOperator && (allowedIds === null || allowedIds.has(deposit.userId));
    if (!isDepositOwner && !inOperatorScope) {
      return res.status(403).json({ error: "You are not authorized to check this deposit." });
    }
    const fresh = await refreshWalletOverviewFromSql(deposit.userId);
    if (deposit.status === "VERIFIED") {
      return res.json({
        verified: true,
        duplicate: true,
        status: "VERIFIED",
        message: `Deposit ${deposit.reference} was confirmed by verified Markup Pay webhook and GHS ${deposit.amountGhs.toFixed(2)} has been credited to your wallet.`,
        deposit,
        wallet: fresh.wallet
      });
    }
    const provider = store.paymentProviders.find((p) => p.code === deposit.providerCode);
    if (!provider) {
      return res.status(400).json({ error: "Payment provider not found." });
    }
    const result = await verifyProviderDeposit({
      provider: deposit.mode === "SANDBOX" ? { ...provider, mode: "SANDBOX" } : provider,
      reference: deposit.providerReference || deposit.reference
    });
    let statusMessage = result.message;
    if (result.verified) {
      statusMessage = `Payment received by ${provider.name} (${deposit.reference}). Waiting for verified Markup Pay webhook callback to confirm and credit your wallet.`;
      deposit.statusMessage = statusMessage;
      await persistDepositToSql(deposit);
    } else if (result.status === "FAILED") {
      statusMessage = `Payment failed or was declined by ${provider.name} (${deposit.reference}): ${result.message}. No funds were credited.`;
      deposit.status = "FAILED";
      deposit.statusMessage = statusMessage;
      await persistDepositToSql(deposit);
    } else {
      statusMessage = `Payment is still pending confirmation (${deposit.reference}). Approve the mobile money prompt on your phone \u2014 your wallet credits automatically once the verified webhook arrives.`;
      deposit.statusMessage = statusMessage;
      await persistDepositToSql(deposit);
    }
    await persistAuditLogToSql(
      store,
      actor,
      "DEPOSIT_STATUS_CHECKED",
      "DEPOSIT",
      deposit.id,
      `${deposit.reference} \xB7 gatewayStatus=${result.status} \xB7 dbStatus=${deposit.status}`
    );
    res.json({
      verified: false,
      awaitingWebhook: result.verified || result.status === "PENDING",
      status: deposit.status,
      gatewayStatus: result.status,
      message: statusMessage,
      deposit,
      wallet: fresh.wallet
    });
  } catch (err) {
    if (err instanceof DatabaseNotConfiguredError) {
      return res.status(err.status).json({ code: err.code, error: err.message });
    }
    if (err instanceof PaymentIntegrationInactiveError) {
      return res.status(err.status).json({ code: err.code, error: err.message });
    }
    console.error("Deposit status check failed:", err instanceof Error ? err.message : "unknown");
    res.status(502).json({
      error: err instanceof Error ? err.message : "Unable to check payment status with provider."
    });
  }
});
app.post("/api/payments/withdrawals", requireAuth, paymentLimiter, async (req, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    await refreshPlatformSettingsFromSql(true);
    const store = getStore();
    const user = req.authUser;
    const providerCode = String(req.body?.providerCode ?? "").toUpperCase();
    const amountGhs = Number(req.body?.amountGhs);
    const accountDetails = String(req.body?.accountDetails ?? "").trim();
    const maintenance = getMaintenanceStatus(store);
    if (maintenance.withdrawalsLocked) {
      const lockMsg = maintenance.withdrawalsMaintenanceMessage || DEFAULT_WITHDRAWAL_MAINTENANCE_MSG;
      await persistAuditLogToSql(
        store,
        user,
        "WITHDRAWAL_BLOCKED_MAINTENANCE",
        "WITHDRAWAL",
        null,
        `Blocked withdrawal of GHS ${Number.isFinite(amountGhs) ? amountGhs.toFixed(2) : "0.00"} while withdrawals are locked for maintenance.`
      );
      return res.status(503).json({
        code: "WITHDRAWALS_MAINTENANCE_LOCKED",
        error: lockMsg,
        maintenance
      });
    }
    const provider = store.paymentProviders.find((p) => p.code === providerCode);
    if (!provider || !provider.enabled) {
      return res.status(400).json({ error: "Selected payout method is unavailable." });
    }
    const realMoneyAllowed = store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled);
    if (!realMoneyAllowed) {
      return res.status(403).json({
        code: "REGULATORY_LOCK",
        error: "Real-money withdrawals remain disabled until Ghanaian regulatory licensing and payment approvals are verified."
      });
    }
    if (!accountDetails || accountDetails.length < 6) {
      return res.status(400).json({ error: "Enter valid mobile money number or bank account details." });
    }
    const effectiveMinWithdraw = Math.min(1, provider.minWithdrawGhs || 1);
    const effectiveMaxWithdraw = Math.max(1e5, provider.maxWithdrawGhs || 1e5);
    if (!Number.isFinite(amountGhs) || amountGhs < effectiveMinWithdraw || amountGhs > effectiveMaxWithdraw) {
      return res.status(400).json({
        error: `Withdrawal must be between GHS ${effectiveMinWithdraw.toFixed(2)} and GHS ${effectiveMaxWithdraw.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`
      });
    }
    if (store.settings.requireKycForWithdrawals && user.kycStatus !== "VERIFIED" && store.settings.realMoneyBettingEnabled) {
      return res.status(403).json({ error: "Identity verification (KYC) is required before live withdrawals." });
    }
    const wallet = getOrCreateWallet(store, user.id);
    if (wallet.availableBalance < amountGhs) {
      return res.status(400).json({ error: "Insufficient available balance for withdrawal." });
    }
    const withdrawal = {
      id: generateId("wd"),
      reference: generateReference("WD"),
      userId: user.id,
      providerCode,
      amountGhs: Math.round(amountGhs * 100) / 100,
      accountDetails: maskIdentifier(accountDetails),
      status: "PENDING_REVIEW",
      reviewedBy: null,
      reviewNote: null,
      reviewedAt: null,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    applyLedgerMutation(store, {
      userId: user.id,
      type: "WITHDRAWAL_HOLD",
      amountGhs: withdrawal.amountGhs,
      idempotencyKey: `wd-hold:${withdrawal.id}`,
      debitAccount: `USER_WALLET:${user.id}`,
      creditAccount: "WITHDRAWAL_ESCROW",
      description: `Withdrawal hold pending review \xB7 ${withdrawal.reference}`,
      metadata: { withdrawalId: withdrawal.id, providerCode }
    });
    store.withdrawals.unshift(withdrawal);
    pushNotification(store, {
      userId: user.id,
      category: "WITHDRAWAL",
      title: "Withdrawal Submitted",
      message: `${withdrawal.reference} for GHS ${withdrawal.amountGhs.toFixed(2)} is pending admin approval.`
    });
    persistStore();
    res.status(201).json({
      withdrawal,
      wallet: getOrCreateWallet(store, user.id)
    });
  } catch (err) {
    next(err);
  }
});
function normalizeWebhookProviderCode(raw) {
  const cleaned = String(raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (cleaned === "markuppay" || cleaned === "markup_pay") return "MARKUP_PAY";
  if (cleaned === "mtnmomo" || cleaned === "mtn_momo") return "MTN_MOMO";
  if (cleaned === "telecelcash" || cleaned === "telecel_cash") return "TELECEL_CASH";
  if (cleaned === "airteltigo" || cleaned === "airteltigomoney" || cleaned === "airteltigo_money") {
    return "AIRTELTIGO_MONEY";
  }
  return cleaned.toUpperCase();
}
app.post("/api/webhooks/:provider", async (req, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    const store = getStore();
    const providerCode = normalizeWebhookProviderCode(req.params.provider);
    const provider = store.paymentProviders.find((p) => p.code === providerCode);
    if (!provider) {
      return res.status(404).json({ error: "Unknown payment provider." });
    }
    const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
    const signatureValid = verifyWebhookSignature(providerCode, rawBody, req.headers);
    const payload = req.body ?? {};
    const dataObj = payload.data ?? {};
    const reference = String(
      dataObj.reference ?? dataObj.order_id ?? dataObj.tx_ref ?? payload.reference ?? payload.order_id ?? ""
    ).trim() || null;
    const eventType = String(
      req.headers["x-markuppay-event"] ?? payload.event ?? payload.eventType ?? "payment.update"
    );
    if (!signatureValid) {
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode,
        eventType,
        reference,
        signatureValid: false,
        payload,
        processingStatus: "REJECTED",
        note: "Invalid or missing provider HMAC signature.",
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      await persistAuditLogToSql(
        store,
        null,
        "WEBHOOK_SIGNATURE_REJECTED",
        "WEBHOOK",
        reference,
        `Rejected ${providerCode} webhook (${eventType}) due to invalid or missing HMAC signature.`
      );
      return res.status(401).json({ error: "Invalid webhook signature." });
    }
    if (!reference) {
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode,
        eventType,
        reference: null,
        signatureValid: true,
        payload,
        processingStatus: "ERROR",
        note: "Missing transaction reference in webhook payload.",
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      return res.status(400).json({ error: "Missing reference." });
    }
    const deposit = await resolveDepositByRefOrId(reference);
    if (!deposit) {
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: "ERROR",
        note: "Deposit reference not found in database.",
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      return res.status(404).json({ error: "Deposit not found." });
    }
    if (deposit.providerCode !== providerCode) {
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: "REJECTED",
        note: `Provider mismatch: expected ${deposit.providerCode}, got ${providerCode}.`,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      return res.status(403).json({ error: "Provider mismatch for deposit." });
    }
    if (deposit.status === "VERIFIED") {
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: "DUPLICATE",
        note: "Deposit already verified; duplicate webhook ignored.",
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      return res.json({ ok: true, duplicate: true });
    }
    const normalizedEvent = eventType.trim().toLowerCase();
    const normalizedStatus = String(dataObj.status ?? payload.status ?? "").trim().toLowerCase();
    const isFailure = ["failed", "declined", "cancelled", "canceled", "abandoned", "expired"].includes(
      normalizedStatus
    ) || normalizedEvent.includes("fail") || normalizedEvent.includes("cancel") || normalizedEvent.includes("decline");
    const isSuccess = ["success", "successful", "completed", "paid", "approved"].includes(normalizedStatus) || [
      "payment.completed",
      "charge.success",
      "payment.success",
      "transaction.success",
      "deposit.success"
    ].includes(normalizedEvent);
    if (isFailure && !isSuccess) {
      deposit.status = "FAILED";
      deposit.statusMessage = `Payment failed or was cancelled (${deposit.reference}): ${provider.name} reported ${normalizedStatus || "failed"}. No funds were credited.`;
      await persistDepositToSql(deposit);
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: "PROCESSED",
        note: `Marked deposit FAILED based on verified webhook (${normalizedStatus || eventType}).`,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      await persistAuditLogToSql(
        store,
        null,
        "DEPOSIT_WEBHOOK_FAILED",
        "DEPOSIT",
        deposit.id,
        `${deposit.reference} (${deposit.mode}) \xB7 GHS ${deposit.amountGhs.toFixed(2)} \xB7 providerStatus=${normalizedStatus || eventType}`
      );
      pushNotification(store, {
        userId: deposit.userId,
        category: "DEPOSIT",
        title: "Deposit Failed",
        message: deposit.statusMessage
      });
      return res.json({ ok: true, status: "FAILED", message: deposit.statusMessage });
    }
    if (!isSuccess) {
      deposit.statusMessage = `Payment is still pending confirmation (${deposit.reference}). Waiting for final ${provider.name} webhook confirmation.`;
      await persistDepositToSql(deposit);
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: "PROCESSED",
        note: `Acknowledged non-final webhook event (${eventType} / ${normalizedStatus || "pending"}).`,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      return res.json({ ok: true, status: "PENDING", message: deposit.statusMessage });
    }
    const rawAmount = dataObj.amount ?? payload.amount;
    if (rawAmount !== void 0 && rawAmount !== null && String(rawAmount).trim() !== "") {
      const parsedAmount = Number(rawAmount);
      const normalizedAmount = providerCode === "PAYSTACK" && Number.isFinite(parsedAmount) ? parsedAmount / 100 : parsedAmount;
      if (!Number.isFinite(normalizedAmount) || Math.abs(normalizedAmount - deposit.amountGhs) > 0.01) {
        await persistWebhookEventToSql({
          id: generateId("whk"),
          providerCode,
          eventType,
          reference,
          signatureValid: true,
          payload,
          processingStatus: "REJECTED",
          note: `Amount mismatch: webhook reported ${String(rawAmount)}, expected ${deposit.amountGhs.toFixed(2)} GHS.`,
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        });
        return res.status(409).json({ error: "Deposit amount mismatch." });
      }
    }
    const creditRes = await creditDepositAtomicallyToSql({
      deposit,
      idempotencyKey: `deposit-verified:${deposit.id}`,
      debitAccount: `${deposit.mode === "SANDBOX" ? "SANDBOX_CLEARING" : "PAYMENT_CLEARING"}:${providerCode}`,
      description: `Verified ${deposit.mode.toLowerCase()} deposit via ${provider.name} webhook \xB7 ${deposit.reference}`,
      statusMessage: `Payment confirmed by verified ${provider.name} webhook (${deposit.reference}). GHS ${deposit.amountGhs.toFixed(2)} credited to your wallet.`,
      providerReference: typeof dataObj.id === "string" || typeof dataObj.id === "number" ? String(dataObj.id) : deposit.providerReference,
      metadata: { depositId: deposit.id, eventType, reference: deposit.reference, mode: deposit.mode }
    });
    if (creditRes.duplicate) {
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode,
        eventType,
        reference,
        signatureValid: true,
        payload,
        processingStatus: "DUPLICATE",
        note: "Atomic DB lock confirmed deposit was already credited; duplicate webhook ignored.",
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      return res.json({ ok: true, duplicate: true });
    }
    settleCommissionForDeposit(creditRes.deposit, store);
    await persistWebhookEventToSql({
      id: generateId("whk"),
      providerCode,
      eventType,
      reference,
      signatureValid: true,
      payload,
      processingStatus: "PROCESSED",
      note: "Verified and credited wallet atomically in PostgreSQL via double-entry ledger.",
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    await persistAuditLogToSql(
      store,
      null,
      "DEPOSIT_WEBHOOK_VERIFIED",
      "DEPOSIT",
      deposit.id,
      `${deposit.reference} (${deposit.mode}) \xB7 GHS ${deposit.amountGhs.toFixed(2)} credited via verified ${providerCode} webhook (${eventType})`
    );
    pushNotification(store, {
      userId: deposit.userId,
      category: "DEPOSIT",
      title: "Deposit Confirmed",
      message: `GHS ${deposit.amountGhs.toFixed(2)} credited after verified ${provider.name} webhook (${deposit.reference}).`
    });
    persistStore();
    res.json({ ok: true, status: "VERIFIED", reference: deposit.reference });
  } catch (err) {
    next(err);
  }
});
app.put("/api/account/responsible-gambling", requireAuth, (req, res) => {
  const store = getStore();
  const user = req.authUser;
  const dailyDepositLimitGhs = Number(req.body?.dailyDepositLimitGhs);
  const dailyLossLimitGhs = Number(req.body?.dailyLossLimitGhs);
  const selfExcludeDays = Number(req.body?.selfExcludeDays ?? 0);
  if (!Number.isFinite(dailyDepositLimitGhs) || dailyDepositLimitGhs < 50 || dailyDepositLimitGhs > 1e5) {
    return res.status(400).json({ error: "Daily deposit limit must be between GHS 50 and GHS 100,000." });
  }
  if (!Number.isFinite(dailyLossLimitGhs) || dailyLossLimitGhs < 20 || dailyLossLimitGhs > 1e5) {
    return res.status(400).json({ error: "Daily loss limit must be between GHS 20 and GHS 100,000." });
  }
  user.dailyDepositLimitGhs = dailyDepositLimitGhs;
  user.dailyLossLimitGhs = dailyLossLimitGhs;
  if (selfExcludeDays > 0) {
    const days = Math.min(365, Math.max(1, Math.floor(selfExcludeDays)));
    user.selfExcludedUntil = new Date(Date.now() + days * 864e5).toISOString();
    user.status = "SELF_EXCLUDED";
    pushAuditLog(store, user, "SELF_EXCLUSION", "USER", user.id, `Self-excluded for ${days} days`);
  }
  user.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  persistStore();
  res.json({ user: sanitizeUser(user) });
});
app.post("/api/account/kyc", requireAuth, (req, res) => {
  const store = getStore();
  const user = req.authUser;
  const idType = String(req.body?.idType ?? "").trim();
  const idNumber = String(req.body?.idNumber ?? "").trim();
  if (!idType || idNumber.length < 6) {
    return res.status(400).json({ error: "Select ID type and enter a valid document number." });
  }
  user.kycIdType = idType;
  user.kycIdNumberMasked = maskIdentifier(idNumber);
  user.kycStatus = "PENDING";
  user.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  pushNotification(store, {
    userId: user.id,
    category: "VERIFICATION",
    title: "KYC Submission Received",
    message: `Your ${idType} (${user.kycIdNumberMasked}) is queued for compliance review.`
  });
  persistStore();
  res.json({ user: sanitizeUser(user) });
});
app.get("/api/notifications", requireAuth, (req, res) => {
  const store = getStore();
  const userId = req.authUser.id;
  const items = store.notifications.filter((n) => n.userId === null || n.userId === userId).slice(0, 40).map((n) => ({
    id: n.id,
    category: n.category,
    title: n.title,
    message: n.message,
    read: n.readBy.includes(userId),
    createdAt: n.createdAt
  }));
  res.json({ notifications: items });
});
app.post("/api/notifications/:id/read", requireAuth, (req, res) => {
  const store = getStore();
  const userId = req.authUser.id;
  const notif = store.notifications.find((n) => n.id === req.params.id);
  if (notif && !notif.readBy.includes(userId)) {
    notif.readBy.push(userId);
    persistStore();
  }
  res.json({ ok: true });
});
app.get("/api/support", requireAuth, (req, res) => {
  const store = getStore();
  const tickets = store.supportTickets.filter((t) => t.userId === req.authUser.id);
  res.json({ tickets });
});
app.post("/api/support", requireAuth, (req, res) => {
  const store = getStore();
  const subject = String(req.body?.subject ?? "").trim();
  const message = String(req.body?.message ?? "").trim();
  if (subject.length < 3 || message.length < 8) {
    return res.status(400).json({ error: "Please include a subject and detailed message." });
  }
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const ticket = {
    id: generateId("tkt"),
    userId: req.authUser.id,
    subject,
    message,
    status: "OPEN",
    adminReply: null,
    createdAt: now,
    updatedAt: now
  };
  store.supportTickets.unshift(ticket);
  persistStore();
  res.status(201).json({ ticket });
});
app.get("/api/subadmin/dashboard", requireAuth, requireSubAdminOrAdmin, (req, res) => {
  const store = getStore();
  const user = req.authUser;
  const targetSubAdminId = user.role === "ADMIN" && req.query.subAdminId ? String(req.query.subAdminId) : user.id;
  const subAdmin = store.subAdmins.find((s) => s.userId === targetSubAdminId);
  if (!subAdmin) {
    return res.status(404).json({ error: "Sub-admin profile not found." });
  }
  const referredUsers = store.users.filter((u) => u.referredBySubAdminId === targetSubAdminId).map((u) => ({
    ...sanitizeUser(u),
    wallet: getOrCreateWallet(store, u.id)
  }));
  const referredUserIds = new Set(referredUsers.map((u) => u.id));
  const bets2 = store.bets.filter((b) => b.subAdminId === targetSubAdminId || referredUserIds.has(b.userId));
  const commissions2 = store.commissions.filter((c) => c.subAdminId === targetSubAdminId);
  const deposits2 = store.deposits.filter((d) => referredUserIds.has(d.userId));
  const totalSales = bets2.reduce((s, b) => s + b.stakeGhs, 0);
  const totalEligible = commissions2.reduce((s, c) => s + c.eligibleAmountGhs, 0);
  const agentShare = commissions2.reduce((s, c) => s + c.agentShareGhs, 0);
  const platformShare = commissions2.reduce((s, c) => s + c.platformShareGhs, 0);
  res.json({
    subAdmin,
    stats: {
      referredUsersCount: referredUsers.length,
      totalBetsCount: bets2.length,
      totalSalesGhs: Math.round(totalSales * 100) / 100,
      totalEligibleGhs: Math.round(totalEligible * 100) / 100,
      agentCommissionGhs: Math.round(agentShare * 100) / 100,
      platformShareGhs: Math.round(platformShare * 100) / 100
    },
    referredUsers,
    commissions: commissions2,
    deposits: deposits2
  });
});
app.get("/api/admin/overview", requireAuth, requireSubAdminOrAdmin, async (req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const actor = req.authUser;
    const isOwner = actor.role === "ADMIN";
    const allowedUserIds = getAllowedUserIdsForOperator(store, actor);
    const { platformPct, agentPct } = getCommissionSplit(store);
    const operatorSa = getSubAdminRecord(store, actor.id);
    const now = Date.now();
    const dayMs = 864e5;
    const scopedUsers = store.users.filter((u) => allowedUserIds === null || allowedUserIds.has(u.id));
    const scopedCustomers = isOwner ? store.users.filter((u) => u.role === "USER") : store.users.filter((u) => u.referredBySubAdminId === actor.id);
    const scopedDeposits = store.deposits.filter(
      (d) => allowedUserIds === null || allowedUserIds.has(d.userId)
    );
    const verifiedDeposits = scopedDeposits.filter((d) => d.status === "VERIFIED");
    const scopedBets = store.bets.filter((b) => allowedUserIds === null || allowedUserIds.has(b.userId));
    const scopedWithdrawals = store.withdrawals.filter(
      (w) => allowedUserIds === null || allowedUserIds.has(w.userId)
    );
    const scopedCommissions = isOwner ? store.commissions : store.commissions.filter((c) => c.subAdminId === actor.id);
    const totalNetworkSalesGhs = Math.round(verifiedDeposits.reduce((s, d) => s + d.amountGhs, 0) * 100) / 100;
    const businessShareGhs = scopedCommissions.length > 0 ? Math.round(scopedCommissions.reduce((s, c) => s + c.platformShareGhs, 0) * 100) / 100 : Math.round(totalNetworkSalesGhs * (platformPct / 100) * 100) / 100;
    const commissionOwedGhs = scopedCommissions.length > 0 ? Math.round(scopedCommissions.reduce((s, c) => s + c.agentShareGhs, 0) * 100) / 100 : Math.round(totalNetworkSalesGhs * (agentPct / 100) * 100) / 100;
    const paidOutGhs = Math.round(
      scopedCommissions.filter((c) => c.status === "PAID").reduce((s, c) => s + c.agentShareGhs, 0) * 100
    ) / 100;
    const outstandingGhs = Math.max(0, Math.round((commissionOwedGhs - paidOutGhs) * 100) / 100);
    const startOfToday = /* @__PURE__ */ new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const salesSince = (sinceMs) => Math.round(
      verifiedDeposits.filter((d) => new Date(d.verifiedAt ?? d.createdAt).getTime() >= sinceMs).reduce((s, d) => s + d.amountGhs, 0) * 100
    ) / 100;
    const dailySeries = [];
    for (let i = 29; i >= 0; i--) {
      const dayDate = new Date(startOfToday.getTime() - i * dayMs);
      const key = dayDate.toISOString().slice(0, 10);
      const label = dayDate.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
      const sum = verifiedDeposits.filter((d) => (d.verifiedAt ?? d.createdAt).slice(0, 10) === key).reduce((s, d) => s + d.amountGhs, 0);
      dailySeries.push({ date: key, label, amountGhs: Math.round(sum * 100) / 100 });
    }
    const bucketStats = (sinceMs) => {
      const bets2 = scopedBets.filter((b) => new Date(b.createdAt).getTime() >= sinceMs);
      const deps = verifiedDeposits.filter(
        (d) => new Date(d.verifiedAt ?? d.createdAt).getTime() >= sinceMs
      );
      const stakes = bets2.reduce((s, b) => s + b.stakeGhs, 0);
      const payouts = bets2.filter((b) => b.status === "WON").reduce((s, b) => s + b.potentialWinGhs, 0);
      return {
        betCount: bets2.length,
        stakesGhs: Math.round(stakes * 100) / 100,
        payoutsGhs: Math.round(payouts * 100) / 100,
        ggrGhs: Math.round((stakes - payouts) * 100) / 100,
        verifiedDepositsGhs: Math.round(deps.reduce((s, d) => s + d.amountGhs, 0) * 100) / 100
      };
    };
    res.json({
      isOwner,
      operator: {
        fullName: actor.fullName,
        email: actor.email,
        role: actor.role,
        referralCode: operatorSa?.referralCode ?? (isOwner ? "STRIKE01" : actor.accountId),
        permissions: isOwner ? ["ALL"] : operatorSa?.permissions ?? []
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
        salesTodayGhs: salesSince(startOfToday.getTime()),
        sales7DaysGhs: salesSince(now - dayMs * 7),
        sales30DaysGhs: salesSince(now - dayMs * 30)
      },
      dailySeries,
      counts: {
        users: scopedUsers.length,
        subAdmins: isOwner ? store.subAdmins.filter((s) => s.userId !== actor.id).length : 1,
        pendingWithdrawals: scopedWithdrawals.filter((w) => w.status === "PENDING_REVIEW").length,
        pendingDeposits: scopedDeposits.filter((d) => d.status === "PENDING" || d.status === "INITIATED").length,
        pendingBets: scopedBets.filter((b) => b.status === "PENDING").length,
        openTickets: store.supportTickets.filter(
          (t) => t.status !== "RESOLVED" && (allowedUserIds === null || allowedUserIds.has(t.userId))
        ).length,
        webhooks: isOwner ? store.webhookEvents.length : 0
      },
      reports: {
        daily: bucketStats(now - dayMs),
        weekly: bucketStats(now - dayMs * 7),
        monthly: bucketStats(now - dayMs * 30)
      },
      settings: store.settings,
      paymentApproval: getPaymentApprovalStatus(store),
      maintenance: getMaintenanceStatus(store)
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/admin/payment-approvals", requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const approval = getPaymentApprovalStatus(store);
    const paymentAuditLogs = store.auditLogs.filter(
      (l) => ["DEPOSIT", "WEBHOOK", "PAYMENT_PROVIDER", "SETTINGS"].includes(l.targetType)
    ).slice(0, 40);
    res.json({
      approval,
      markupPay: getMarkupPayConfigStatus(),
      providers: store.paymentProviders.map((p) => ({
        ...p,
        configured: isProviderConfigured(p)
      })),
      paymentAuditLogs
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/admin/users", requireAuth, requireAdminPermission("VIEW_USERS"), async (req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
    const search = String(req.query.search ?? "").trim().toLowerCase();
    const users2 = store.users.filter((u) => allowedUserIds === null || allowedUserIds.has(u.id)).filter(
      (u) => !search || u.email.toLowerCase().includes(search) || u.fullName.toLowerCase().includes(search) || u.accountId.toLowerCase().includes(search)
    ).map((u) => {
      const sa = getSubAdminRecord(store, u.id);
      return {
        ...sanitizeUser(u),
        isOwner: isOwnerUser(u),
        wallet: getOrCreateWallet(store, u.id),
        subAdminProfile: sa ? {
          referralCode: sa.referralCode,
          status: sa.status,
          permissions: sa.permissions,
          platformSharePercent: sa.platformSharePercent,
          agentSharePercent: sa.agentSharePercent
        } : null
      };
    });
    res.json({ users: users2 });
  } catch (err) {
    next(err);
  }
});
app.post("/api/admin/users/:id/status", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const target = store.users.find((u) => u.id === req.params.id);
  if (!target) return res.status(404).json({ error: "User not found." });
  const status = String(req.body?.status ?? "").toUpperCase();
  const kycStatus = req.body?.kycStatus ? String(req.body.kycStatus).toUpperCase() : null;
  if (isOwnerUser(target) && status === "SUSPENDED") {
    return res.status(403).json({ error: "The website owner account cannot be suspended." });
  }
  if (status === "ACTIVE" || status === "SUSPENDED") {
    target.status = status;
  }
  if (kycStatus === "VERIFIED" || kycStatus === "REJECTED") {
    target.kycStatus = kycStatus;
    pushNotification(store, {
      userId: target.id,
      category: "VERIFICATION",
      title: `KYC ${kycStatus === "VERIFIED" ? "Approved" : "Rejected"}`,
      message: `Your identity verification status was updated to ${kycStatus}.`
    });
  }
  target.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  pushAuditLog(store, req.authUser, "USER_STATUS_UPDATED", "USER", target.id, `Status: ${target.status}, KYC: ${target.kycStatus}`);
  persistStore();
  res.json({ user: sanitizeUser(target) });
});
app.post("/api/admin/users/:id/role", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const target = store.users.find((u) => u.id === req.params.id);
  if (!target) return res.status(404).json({ error: "User not found." });
  if (isOwnerUser(target)) {
    return res.status(403).json({ error: "The website owner role cannot be changed." });
  }
  const nextRole = String(req.body?.role ?? "").toUpperCase();
  if (nextRole !== "SUB_ADMIN" && nextRole !== "USER") {
    return res.status(400).json({ error: "Role must be SUB_ADMIN or USER." });
  }
  const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions.map((p) => String(p).toUpperCase()).filter(Boolean) : [...DEFAULT_ADMIN_PERMISSIONS];
  const { platformPct, agentPct } = getCommissionSplit(store);
  target.role = nextRole;
  target.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  if (nextRole === "SUB_ADMIN") {
    let sa = store.subAdmins.find((s) => s.userId === target.id);
    if (!sa) {
      sa = {
        userId: target.id,
        referralCode: `SB-${crypto4.randomBytes(3).toString("hex").toUpperCase()}`,
        status: "ACTIVE",
        permissions,
        platformSharePercent: platformPct,
        agentSharePercent: agentPct,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      store.subAdmins.unshift(sa);
    } else {
      sa.status = "ACTIVE";
      sa.permissions = permissions;
      sa.platformSharePercent = platformPct;
      sa.agentSharePercent = agentPct;
    }
    pushNotification(store, {
      userId: target.id,
      category: "ADMIN",
      title: "Promoted to Sub-Admin",
      message: `The website owner promoted you to Sub-Admin (code ${sa.referralCode}). You can now access permitted admin dashboard tools.`
    });
    pushAuditLog(
      store,
      req.authUser,
      "USER_PROMOTED_SUB_ADMIN",
      "USER",
      target.id,
      `${target.email} promoted to SUB_ADMIN (${sa.referralCode}) \xB7 permissions: ${permissions.join(", ")}`
    );
  } else {
    const sa = store.subAdmins.find((s) => s.userId === target.id);
    if (sa) sa.status = "SUSPENDED";
    pushNotification(store, {
      userId: target.id,
      category: "ADMIN",
      title: "Sub-Admin Access Removed",
      message: "Your account has been returned to standard member role."
    });
    pushAuditLog(store, req.authUser, "USER_DEMOTED_FROM_SUB_ADMIN", "USER", target.id, target.email);
  }
  persistStore();
  res.json({
    user: sanitizeUser(target),
    subAdmin: getSubAdminRecord(store, target.id)
  });
});
app.get("/api/admin/deposits", requireAuth, requireAdminPermission("MANAGE_DEPOSITS"), async (req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
    const statusFilter = String(req.query.status ?? "").trim().toUpperCase();
    const allScoped = store.deposits.filter((d) => allowedUserIds === null || allowedUserIds.has(d.userId)).map((d) => {
      const u = store.users.find((user) => user.id === d.userId);
      return {
        ...d,
        userEmail: u?.email ?? "Unknown",
        userFullName: u?.fullName ?? "",
        userAccountId: u?.accountId ?? ""
      };
    });
    const deposits2 = statusFilter ? allScoped.filter((d) => d.status === statusFilter) : allScoped;
    const verified = allScoped.filter((d) => d.status === "VERIFIED");
    const pending = allScoped.filter((d) => d.status === "PENDING" || d.status === "INITIATED");
    const failed = allScoped.filter((d) => d.status === "FAILED");
    res.json({
      deposits: deposits2,
      summary: {
        totalCount: allScoped.length,
        verifiedCount: verified.length,
        pendingCount: pending.length,
        failedCount: failed.length,
        totalVerifiedGhs: Math.round(verified.reduce((sum, d) => sum + d.amountGhs, 0) * 100) / 100,
        totalPendingGhs: Math.round(pending.reduce((sum, d) => sum + d.amountGhs, 0) * 100) / 100
      }
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/admin/transactions", requireAuth, requireSubAdminOrAdmin, async (req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
    const typeFilter = String(req.query.type ?? "").trim().toUpperCase();
    const transactions2 = store.transactions.filter((tx) => allowedUserIds === null || allowedUserIds.has(tx.userId)).filter((tx) => !typeFilter || tx.type === typeFilter).slice(0, 200).map((tx) => {
      const u = store.users.find((user) => user.id === tx.userId);
      return {
        ...tx,
        userEmail: u?.email ?? "Unknown",
        userFullName: u?.fullName ?? "",
        userAccountId: u?.accountId ?? ""
      };
    });
    res.json({ transactions: transactions2 });
  } catch (err) {
    next(err);
  }
});
app.post("/api/admin/deposits/:id/reconcile", requireAuth, requireAdminPermission("MANAGE_DEPOSITS"), async (req, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    const store = await refreshAdminStoreFromSql();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
    const deposit = await resolveDepositByRefOrId(String(req.params.id ?? ""));
    if (!deposit) return res.status(404).json({ error: "Deposit not found." });
    if (allowedUserIds !== null && !allowedUserIds.has(deposit.userId)) {
      return res.status(403).json({ error: "This deposit is outside your assigned customer network." });
    }
    if (deposit.status === "VERIFIED") {
      return res.status(409).json({ error: "Deposit is already verified." });
    }
    const action = req.body?.action === "FAIL" ? "FAIL" : "VERIFY";
    if (action !== "FAIL") {
      await persistAuditLogToSql(
        store,
        req.authUser,
        "MANUAL_DEPOSIT_CREDIT_BLOCKED",
        "DEPOSIT",
        deposit.id,
        `Blocked non-webhook manual verification attempt for ${deposit.reference}.`
      );
      return res.status(403).json({
        code: "WEBHOOK_CONFIRMATION_REQUIRED",
        error: "Deposits can never be marked successful manually or from uploaded screenshots. Wallets are credited exclusively after a cryptographically verified Markup Pay webhook confirms payment."
      });
    }
    if (deposit.mode === "LIVE") {
      return res.status(403).json({
        error: "Live deposits can only transition via verified payment-provider webhook callbacks."
      });
    }
    deposit.status = "FAILED";
    deposit.statusMessage = `Sandbox deposit marked failed by operator (${deposit.reference}). No funds were credited.`;
    await persistDepositToSql(deposit);
    await persistAuditLogToSql(
      store,
      req.authUser,
      "DEPOSIT_SANDBOX_FAILED",
      "DEPOSIT",
      deposit.id,
      `${deposit.reference} \xB7 GHS ${deposit.amountGhs.toFixed(2)}`
    );
    persistStore();
    return res.json({ deposit, message: deposit.statusMessage });
  } catch (err) {
    next(err);
  }
});
app.post("/api/admin/deposits/:id/sandbox-webhook", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    const store = await refreshAdminStoreFromSql();
    if (store.settings.sandboxTestingDisabled) {
      return res.status(403).json({
        code: "SANDBOX_DISABLED",
        error: "Sandbox webhook testing is disabled while the site is in live real-money mode."
      });
    }
    const deposit = await resolveDepositByRefOrId(String(req.params.id ?? ""));
    if (!deposit) return res.status(404).json({ error: "Deposit not found." });
    if (deposit.mode !== "SANDBOX") {
      await persistAuditLogToSql(
        store,
        req.authUser,
        "SANDBOX_WEBHOOK_BLOCKED_ON_LIVE",
        "DEPOSIT",
        deposit.id,
        `Blocked sandbox webhook test on LIVE deposit ${deposit.reference}.`
      );
      return res.status(403).json({
        code: "LIVE_DEPOSIT_FORBIDDEN",
        error: "Sandbox webhook testing is strictly disabled for LIVE deposits. Live payments must be confirmed directly by Markup Pay."
      });
    }
    if (deposit.status === "VERIFIED") {
      return res.status(409).json({ error: "Sandbox deposit is already verified and credited." });
    }
    const webhookSecret = (process.env.MARKUP_PAY_WEBHOOK_SECRET || process.env.MARKUPPAY_WEBHOOK_SECRET || "").trim();
    if (!webhookSecret) {
      return res.status(503).json({
        code: "WEBHOOK_SECRET_MISSING",
        error: "Configure MARKUP_PAY_WEBHOOK_SECRET in server environment variables before running signed sandbox webhook tests."
      });
    }
    const outcome = req.body?.outcome === "FAILED" ? "FAILED" : "SUCCESS";
    const ts = String(Math.floor(Date.now() / 1e3));
    const eventType = outcome === "FAILED" ? "payment.failed" : "payment.success";
    const payloadObj = {
      event: eventType,
      reference: deposit.reference,
      status: outcome,
      amount: deposit.amountGhs,
      mode: "SANDBOX",
      transactionId: deposit.providerReference || `sbx_wh_${deposit.reference}`
    };
    const rawBody = JSON.stringify(payloadObj);
    const sig = crypto4.createHmac("sha256", webhookSecret).update(`${ts}.${rawBody}`).digest("hex");
    const headers = {
      "x-markuppay-signature": `v1=${sig}`,
      "x-markuppay-timestamp": ts,
      "x-markuppay-event": eventType
    };
    const verifiedSig = verifyWebhookSignature("MARKUP_PAY", rawBody, headers);
    if (!verifiedSig) {
      return res.status(500).json({ error: "Signed sandbox webhook failed HMAC verification." });
    }
    if (outcome === "FAILED") {
      deposit.status = "FAILED";
      deposit.statusMessage = `Sandbox payment declined via verified test webhook (${deposit.reference}). No funds were credited.`;
      await persistDepositToSql(deposit);
      await persistWebhookEventToSql({
        id: generateId("whk"),
        providerCode: "MARKUP_PAY",
        eventType,
        reference: deposit.reference,
        signatureValid: true,
        payload: payloadObj,
        processingStatus: "PROCESSED",
        note: `Signed sandbox failure webhook verified by ${req.authUser.email}.`,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      });
      await persistAuditLogToSql(
        store,
        req.authUser,
        "SANDBOX_WEBHOOK_TEST_FAILED",
        "DEPOSIT",
        deposit.id,
        `${deposit.reference} \xB7 GHS ${deposit.amountGhs.toFixed(2)}`
      );
      persistStore();
      return res.json({ ok: true, status: "FAILED", deposit, message: deposit.statusMessage });
    }
    const creditRes = await creditDepositAtomicallyToSql({
      deposit,
      idempotencyKey: `deposit-verified:${deposit.id}`,
      debitAccount: "SANDBOX_CLEARING:MARKUP_PAY",
      description: `Verified sandbox deposit via signed Markup Pay test webhook \xB7 ${deposit.reference}`,
      statusMessage: `Sandbox payment confirmed by verified HMAC-SHA256 webhook (${deposit.reference}). GHS ${deposit.amountGhs.toFixed(2)} credited to sandbox wallet.`,
      providerReference: payloadObj.transactionId,
      metadata: {
        depositId: deposit.id,
        eventType,
        mode: "SANDBOX",
        testedBy: req.authUser.email
      }
    });
    await persistWebhookEventToSql({
      id: generateId("whk"),
      providerCode: "MARKUP_PAY",
      eventType,
      reference: deposit.reference,
      signatureValid: true,
      payload: payloadObj,
      processingStatus: creditRes.duplicate ? "DUPLICATE" : "PROCESSED",
      note: creditRes.duplicate ? "Duplicate signed sandbox webhook ignored." : `Signed sandbox webhook verified & atomically credited by ${req.authUser.email}.`,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    if (!creditRes.duplicate) {
      await persistAuditLogToSql(
        store,
        req.authUser,
        "SANDBOX_WEBHOOK_TEST_VERIFIED",
        "DEPOSIT",
        deposit.id,
        `${deposit.reference} \xB7 GHS ${deposit.amountGhs.toFixed(2)} credited via HMAC-verified sandbox webhook`
      );
      pushNotification(store, {
        userId: deposit.userId,
        category: "DEPOSIT",
        title: "Sandbox Deposit Confirmed",
        message: creditRes.deposit.statusMessage
      });
      persistStore();
    }
    return res.json({
      ok: true,
      duplicate: creditRes.duplicate,
      status: "VERIFIED",
      deposit: creditRes.deposit,
      wallet: creditRes.wallet,
      message: creditRes.deposit.statusMessage
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/admin/withdrawals", requireAuth, requireAdminPermission("MANAGE_WITHDRAWALS"), (req, res) => {
  const store = getStore();
  const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
  const withdrawals2 = store.withdrawals.filter((w) => allowedUserIds === null || allowedUserIds.has(w.userId)).map((w) => ({
    ...w,
    userEmail: store.users.find((u) => u.id === w.userId)?.email ?? "Unknown",
    userAccountId: store.users.find((u) => u.id === w.userId)?.accountId ?? ""
  }));
  res.json({ withdrawals: withdrawals2 });
});
app.post("/api/admin/withdrawals/:id/decision", requireAuth, requireAdminPermission("MANAGE_WITHDRAWALS"), (req, res) => {
  const store = getStore();
  const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
  const withdrawal = store.withdrawals.find((w) => w.id === req.params.id);
  if (!withdrawal) return res.status(404).json({ error: "Withdrawal not found." });
  if (allowedUserIds !== null && !allowedUserIds.has(withdrawal.userId)) {
    return res.status(403).json({ error: "This withdrawal is outside your assigned customer network." });
  }
  if (withdrawal.status !== "PENDING_REVIEW") {
    return res.status(409).json({ error: "Withdrawal has already been reviewed." });
  }
  const decision = req.body?.decision === "REJECT" ? "REJECT" : "APPROVE";
  const note = String(req.body?.note ?? "").trim();
  withdrawal.reviewedBy = req.authUser.email;
  withdrawal.reviewNote = note || null;
  withdrawal.reviewedAt = (/* @__PURE__ */ new Date()).toISOString();
  if (decision === "APPROVE") {
    withdrawal.status = "PAID";
    applyLedgerMutation(store, {
      userId: withdrawal.userId,
      type: "WITHDRAWAL_PAID",
      amountGhs: withdrawal.amountGhs,
      idempotencyKey: `wd-paid:${withdrawal.id}`,
      debitAccount: "WITHDRAWAL_ESCROW",
      creditAccount: `PAYOUT_SETTLEMENT:${withdrawal.providerCode}`,
      description: `Approved payout \xB7 ${withdrawal.reference}`,
      metadata: { withdrawalId: withdrawal.id }
    });
    pushNotification(store, {
      userId: withdrawal.userId,
      category: "WITHDRAWAL",
      title: "Withdrawal Approved",
      message: `${withdrawal.reference} for GHS ${withdrawal.amountGhs.toFixed(2)} has been approved.`
    });
  } else {
    withdrawal.status = "REJECTED";
    applyLedgerMutation(store, {
      userId: withdrawal.userId,
      type: "WITHDRAWAL_RELEASE",
      amountGhs: withdrawal.amountGhs,
      idempotencyKey: `wd-release:${withdrawal.id}`,
      debitAccount: "WITHDRAWAL_ESCROW",
      creditAccount: `USER_WALLET:${withdrawal.userId}`,
      description: `Rejected withdrawal funds returned \xB7 ${withdrawal.reference}`,
      metadata: { withdrawalId: withdrawal.id }
    });
    pushNotification(store, {
      userId: withdrawal.userId,
      category: "WITHDRAWAL",
      title: "Withdrawal Rejected",
      message: `${withdrawal.reference} was rejected${note ? `: ${note}` : ""}. GHS ${withdrawal.amountGhs.toFixed(2)} returned to your wallet.`
    });
  }
  pushAuditLog(store, req.authUser, `WITHDRAWAL_${decision}`, "WITHDRAWAL", withdrawal.id, `${withdrawal.reference} \xB7 GHS ${withdrawal.amountGhs}`);
  persistStore();
  res.json({ withdrawal });
});
app.get("/api/admin/bets", requireAuth, requireAdminPermission("MANAGE_BETS"), (req, res) => {
  const store = getStore();
  const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
  const bets2 = store.bets.filter((b) => allowedUserIds === null || allowedUserIds.has(b.userId)).map((b) => ({
    ...b,
    userEmail: store.users.find((u) => u.id === b.userId)?.email ?? "Unknown",
    userAccountId: store.users.find((u) => u.id === b.userId)?.accountId ?? ""
  }));
  res.json({ bets: bets2 });
});
app.post(
  "/api/admin/bets/:id/settle",
  requireAuth,
  requireAdminPermission("MANAGE_BETS"),
  async (req, res, next) => {
    try {
      const store = getStore();
      const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
      const bet = store.bets.find((b) => b.id === req.params.id);
      if (!bet) return res.status(404).json({ error: "Bet not found." });
      if (allowedUserIds !== null && !allowedUserIds.has(bet.userId)) {
        return res.status(403).json({ error: "This bet is outside your assigned customer network." });
      }
      if (bet.status !== "PENDING") {
        return res.status(409).json({ error: "Bet is already settled." });
      }
      const outcome = String(req.body?.outcome ?? "").toUpperCase();
      if (outcome !== "WON" && outcome !== "LOST" && outcome !== "CANCELLED") {
        return res.status(400).json({ error: "Outcome must be WON, LOST, or CANCELLED." });
      }
      const settled = await settleBetOutcome(
        store,
        bet,
        outcome,
        req.authUser,
        `Manual settlement by ${req.authUser.email}`
      );
      res.json({
        bet: settled.bet,
        wallet: settled.wallet,
        creditedGhs: settled.creditedGhs
      });
    } catch (err) {
      next(err);
    }
  }
);
function makeShortCode(name, maxLen = 3) {
  const cleaned = name.replace(/[^a-zA-Z0-9\s]/g, "").trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words.slice(0, maxLen).map((w) => w[0]).join("").toUpperCase();
  }
  return cleaned.slice(0, maxLen).toUpperCase() || "SB";
}
function serializePublishedGame(store, fixture, viewer) {
  const league = store.leagues.find((l) => l.id === fixture.leagueId);
  const home = store.teams.find((t) => t.id === fixture.homeTeamId);
  const away = store.teams.find((t) => t.id === fixture.awayTeamId);
  const pendingBetsCount = store.bets.filter(
    (b) => b.status === "PENDING" && b.selections.some((s) => s.fixtureId === fixture.id)
  ).length;
  const isMainAdmin = viewer.role === "ADMIN" || isOwnerUser(viewer);
  return {
    id: fixture.id,
    leagueName: league?.name ?? "STRIKEBET League",
    leagueCountry: league?.country ?? "Ghana",
    homeTeamName: home?.name ?? "Home Team",
    awayTeamName: away?.name ?? "Away Team",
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
    updatedAt: fixture.updatedAt
  };
}
app.get(
  "/api/admin/published-games",
  requireAuth,
  requireSubAdminOrAdmin,
  async (req, res, next) => {
    try {
      await refreshPublishedGamesFromSql(true);
      const store = getStore();
      const games = store.fixtures.filter((f) => f.provider === "ADMIN_PUBLISHED").sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()).map((f) => serializePublishedGame(store, f, req.authUser));
      res.json({ games });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/published-games",
  requireAuth,
  requireSubAdminOrAdmin,
  async (req, res, next) => {
    try {
      await refreshPublishedGamesFromSql(true);
      const store = getStore();
      const actor = req.authUser;
      const leagueName = String(req.body?.leagueName ?? "").trim().slice(0, 60);
      const leagueCountry = String(req.body?.leagueCountry ?? "Ghana").trim().slice(0, 40) || "Ghana";
      const homeTeamName = String(req.body?.homeTeamName ?? "").trim().slice(0, 50);
      const awayTeamName = String(req.body?.awayTeamName ?? "").trim().slice(0, 50);
      const venue = String(req.body?.venue ?? "").trim().slice(0, 60) || "STRIKEBET Arena";
      const rawKickoff = String(req.body?.kickoffAt ?? "").trim();
      const rawStatus = String(req.body?.status ?? "UPCOMING").toUpperCase();
      const popular = req.body?.popular === void 0 ? true : Boolean(req.body.popular);
      if (leagueName.length < 2) {
        return res.status(400).json({ error: "League or competition name is required (at least 2 characters)." });
      }
      if (homeTeamName.length < 2 || awayTeamName.length < 2) {
        return res.status(400).json({ error: "Both Home Team and Away Team names are required." });
      }
      if (homeTeamName.toLowerCase() === awayTeamName.toLowerCase()) {
        return res.status(400).json({ error: "Home Team and Away Team must be different." });
      }
      const status = rawStatus === "LIVE" ? "LIVE" : rawStatus === "HT" ? "HT" : "UPCOMING";
      const kickoffDate = rawKickoff ? new Date(rawKickoff) : new Date(Date.now() + 60 * 6e4);
      if (Number.isNaN(kickoffDate.getTime())) {
        return res.status(400).json({ error: "Invalid kickoff date/time." });
      }
      const parseOdd = (val, field, required = false) => {
        if (val === void 0 || val === null || val === "") {
          if (required) throw new Error(`${field} odd is required.`);
          return void 0;
        }
        const n = Number(val);
        if (!Number.isFinite(n) || n < 1.02 || n > 500) {
          throw new Error(`${field} odd must be between 1.02 and 500.00.`);
        }
        return Math.round(n * 100) / 100;
      };
      let customOdds;
      try {
        customOdds = {
          home: parseOdd(req.body?.homeOdds, "Home (1)", true),
          draw: parseOdd(req.body?.drawOdds, "Draw (X)", true),
          away: parseOdd(req.body?.awayOdds, "Away (2)", true),
          over25: parseOdd(req.body?.over25Odds, "Over 2.5"),
          under25: parseOdd(req.body?.under25Odds, "Under 2.5"),
          bttsYes: parseOdd(req.body?.bttsYesOdds, "BTTS Yes"),
          bttsNo: parseOdd(req.body?.bttsNoOdds, "BTTS No")
        };
      } catch (oddErr) {
        return res.status(400).json({
          error: oddErr instanceof Error ? oddErr.message : "Invalid odds value."
        });
      }
      const leagueSlug = leagueName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const leagueId = `pub-lg-${leagueSlug || generateId("lg")}`;
      let league = store.leagues.find((l) => l.id === leagueId);
      if (!league) {
        league = {
          id: leagueId,
          provider: "ADMIN_PUBLISHED",
          name: leagueName,
          country: leagueCountry,
          category: "FOOTBALL",
          badgeCode: makeShortCode(leagueName, 3),
          accentColor: "#DC2626",
          priority: 1
        };
        store.leagues.unshift(league);
      }
      const upsertPubTeam = (name, primaryColor, secondaryColor) => {
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const teamId = `pub-tm-${slug || generateId("tm")}`;
        let team = store.teams.find((t) => t.id === teamId);
        if (!team) {
          team = {
            id: teamId,
            provider: "ADMIN_PUBLISHED",
            name,
            shortName: makeShortCode(name, 3),
            country: leagueCountry,
            primaryColor,
            secondaryColor,
            rating: 78,
            avgGoalsScored: 1.55,
            avgGoalsConceded: 1.15,
            recentForm: "WDWLW"
          };
          store.teams.unshift(team);
        }
        return team;
      };
      const homeTeam = upsertPubTeam(homeTeamName, "#DC2626", "#111827");
      const awayTeam = upsertPubTeam(awayTeamName, "#111827", "#F59E0B");
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const fixture = {
        id: generateId("pubfx"),
        provider: "ADMIN_PUBLISHED",
        leagueId: league.id,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        category: "FOOTBALL",
        kickoffAt: kickoffDate.toISOString(),
        status,
        statusShort: status === "LIVE" ? "1H" : status === "HT" ? "HT" : "NS",
        statusLong: status === "LIVE" ? "In Play" : status === "HT" ? "Half Time" : "Not Started",
        minute: status === "LIVE" ? Math.max(1, Number(req.body?.minute) || 1) : status === "HT" ? 45 : 0,
        homeScore: Math.max(0, Math.min(50, Math.floor(Number(req.body?.homeScore) || 0))),
        awayScore: Math.max(0, Math.min(50, Math.floor(Number(req.body?.awayScore) || 0))),
        popular,
        h2hHomeEdge: 0.04,
        venue,
        publishedByUserId: actor.id,
        publishedByEmail: actor.email,
        publishedByRole: actor.role,
        customOdds,
        events: [],
        updatedAt: now
      };
      store.fixtures.unshift(fixture);
      await persistPublishedGamesToSql();
      pushAuditLog(
        store,
        actor,
        "ADMIN_GAME_PUBLISHED",
        "FIXTURE",
        fixture.id,
        `${homeTeam.name} vs ${awayTeam.name} (${league.name}) \xB7 1=${customOdds.home} X=${customOdds.draw} 2=${customOdds.away}`
      );
      res.status(201).json({
        game: serializePublishedGame(store, fixture, actor),
        fixture: enrichFixture(fixture.id)
      });
    } catch (err) {
      next(err);
    }
  }
);
app.patch(
  "/api/admin/published-games/:id/result",
  requireAuth,
  requireSubAdminOrAdmin,
  async (req, res, next) => {
    try {
      await refreshPublishedGamesFromSql(true);
      const store = getStore();
      const actor = req.authUser;
      const fixture = store.fixtures.find(
        (f) => f.id === req.params.id && f.provider === "ADMIN_PUBLISHED"
      );
      if (!fixture) {
        return res.status(404).json({ error: "Published game not found." });
      }
      const isMainAdmin = actor.role === "ADMIN" || isOwnerUser(actor);
      if (!isMainAdmin && fixture.publishedByUserId !== actor.id) {
        return res.status(403).json({
          error: "You can only update results for games that you published."
        });
      }
      const rawStatus = String(req.body?.status ?? fixture.status).toUpperCase();
      const allowedStatuses = [
        "UPCOMING",
        "LIVE",
        "HT",
        "FT",
        "POSTPONED",
        "CANCELLED"
      ];
      if (!allowedStatuses.includes(rawStatus)) {
        return res.status(400).json({ error: "Invalid match status." });
      }
      const homeScore = Math.floor(Number(req.body?.homeScore ?? fixture.homeScore));
      const awayScore = Math.floor(Number(req.body?.awayScore ?? fixture.awayScore));
      const minute = Math.floor(Number(req.body?.minute ?? fixture.minute));
      if (!Number.isFinite(homeScore) || homeScore < 0 || homeScore > 50 || !Number.isFinite(awayScore) || awayScore < 0 || awayScore > 50) {
        return res.status(400).json({ error: "Scores must be whole numbers between 0 and 50." });
      }
      fixture.status = rawStatus;
      fixture.homeScore = homeScore;
      fixture.awayScore = awayScore;
      fixture.minute = fixture.status === "FT" ? 90 : fixture.status === "HT" ? 45 : Math.max(0, Math.min(130, Number.isFinite(minute) ? minute : 0));
      fixture.statusShort = fixture.status === "FT" ? "FT" : fixture.status === "HT" ? "HT" : fixture.status === "LIVE" ? "LIVE" : fixture.status === "CANCELLED" ? "CANC" : "NS";
      fixture.statusLong = fixture.status === "FT" ? "Match Finished" : fixture.status === "HT" ? "Half Time" : fixture.status === "LIVE" ? "In Play" : fixture.status === "CANCELLED" ? "Cancelled" : "Not Started";
      fixture.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      await persistPublishedGamesToSql();
      const settlement = await evaluatePendingBetsForFixture(store, fixture, actor);
      pushAuditLog(
        store,
        actor,
        "ADMIN_GAME_UPDATED",
        "FIXTURE",
        fixture.id,
        `Status=${fixture.status} Score=${fixture.homeScore}-${fixture.awayScore} \xB7 Auto-settled ${settlement.settledBetsCount} bet(s) (${settlement.wonBetsCount} won, GHS ${settlement.totalCreditedGhs.toFixed(2)} credited)`
      );
      res.json({
        game: serializePublishedGame(store, fixture, actor),
        ...settlement
      });
    } catch (err) {
      next(err);
    }
  }
);
app.delete(
  "/api/admin/published-games/:id",
  requireAuth,
  requireSubAdminOrAdmin,
  async (req, res, next) => {
    try {
      await refreshPublishedGamesFromSql(true);
      const store = getStore();
      const actor = req.authUser;
      const idx = store.fixtures.findIndex(
        (f) => f.id === req.params.id && f.provider === "ADMIN_PUBLISHED"
      );
      if (idx < 0) {
        return res.status(404).json({ error: "Published game not found." });
      }
      const fixture = store.fixtures[idx];
      const isMainAdmin = actor.role === "ADMIN" || isOwnerUser(actor);
      if (!isMainAdmin && fixture.publishedByUserId !== actor.id) {
        return res.status(403).json({
          error: "You can only delete games that you published."
        });
      }
      const activePendingCount = store.bets.filter(
        (b) => b.status === "PENDING" && b.selections.some((s) => s.fixtureId === fixture.id)
      ).length;
      if (activePendingCount > 0) {
        return res.status(409).json({
          error: `Cannot delete this game while ${activePendingCount} active bet(s) are still pending. Set the final score (FT) or cancel the match first.`
        });
      }
      store.fixtures.splice(idx, 1);
      await persistPublishedGamesToSql();
      pushAuditLog(
        store,
        actor,
        "ADMIN_GAME_DELETED",
        "FIXTURE",
        fixture.id,
        `Deleted published game ${fixture.id}`
      );
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);
app.get("/api/admin/odds-config", requireAuth, requireAdmin, (_req, res) => {
  const store = getStore();
  res.json({
    markets: store.markets,
    globalMarginPercent: store.settings.globalMarginPercent,
    useIndependentOdds: store.settings.useIndependentOdds
  });
});
app.put("/api/admin/odds-config", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  if (typeof req.body?.useIndependentOdds === "boolean") {
    store.settings.useIndependentOdds = req.body.useIndependentOdds;
  }
  if (typeof req.body?.globalMarginPercent === "number") {
    store.settings.globalMarginPercent = Math.max(0, Math.min(20, req.body.globalMarginPercent));
  }
  if (Array.isArray(req.body?.markets)) {
    for (const incoming of req.body.markets) {
      const m = store.markets.find((x) => x.key === incoming.key);
      if (!m) continue;
      if (typeof incoming.enabled === "boolean") m.enabled = incoming.enabled;
      if (typeof incoming.marginPercent === "number") {
        m.marginPercent = Math.max(0, Math.min(25, incoming.marginPercent));
      }
      if (typeof incoming.minOdds === "number") m.minOdds = Math.max(1.01, incoming.minOdds);
      if (typeof incoming.maxOdds === "number") m.maxOdds = Math.max(m.minOdds + 0.1, incoming.maxOdds);
    }
  }
  pushAuditLog(store, req.authUser, "ODDS_CONFIG_UPDATED", "SETTINGS", "odds", "Updated market availability/margins");
  persistStore();
  res.json({ markets: store.markets, settings: store.settings });
});
app.put("/api/admin/fixtures/:id", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const fixture = store.fixtures.find((f) => f.id === req.params.id);
  if (!fixture) return res.status(404).json({ error: "Fixture not found." });
  if (req.body?.status) fixture.status = req.body.status;
  if (typeof req.body?.homeScore === "number") fixture.homeScore = Math.max(0, Math.floor(req.body.homeScore));
  if (typeof req.body?.awayScore === "number") fixture.awayScore = Math.max(0, Math.floor(req.body.awayScore));
  if (typeof req.body?.minute === "number") fixture.minute = Math.max(0, Math.min(120, Math.floor(req.body.minute)));
  fixture.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  pushAuditLog(store, req.authUser, "FIXTURE_UPDATED", "FIXTURE", fixture.id, `${fixture.status} ${fixture.homeScore}-${fixture.awayScore} (${fixture.minute}')`);
  persistStore();
  res.json({ fixture: enrichFixture(fixture.id) });
});
app.put("/api/admin/gateways/:code", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const code = req.params.code.toUpperCase();
  const provider = store.paymentProviders.find((p) => p.code === code);
  if (!provider) return res.status(404).json({ error: "Payment gateway not found." });
  if (typeof req.body?.enabled === "boolean") provider.enabled = req.body.enabled;
  if (req.body?.mode === "SANDBOX" || req.body?.mode === "LIVE") provider.mode = req.body.mode;
  if (typeof req.body?.minDepositGhs === "number") provider.minDepositGhs = Math.max(1, req.body.minDepositGhs);
  if (typeof req.body?.maxDepositGhs === "number") provider.maxDepositGhs = Math.max(provider.minDepositGhs, req.body.maxDepositGhs);
  pushAuditLog(store, req.authUser, "GATEWAY_UPDATED", "PAYMENT_PROVIDER", code, `enabled=${provider.enabled}, mode=${provider.mode}`);
  persistStore();
  res.json({ provider: { ...provider, configured: isProviderConfigured(provider) } });
});
app.put("/api/admin/api-providers", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const code = String(req.body?.activeProvider ?? "").toUpperCase();
  if (code !== "HIGHLIGHTLY" && code !== "API_FOOTBALL") {
    return res.status(400).json({ error: "Provider must be HIGHLIGHTLY or API_FOOTBALL." });
  }
  store.settings.activeFootballProvider = code;
  pushAuditLog(store, req.authUser, "FOOTBALL_PROVIDER_SWITCHED", "SETTINGS", code, `Active provider set to ${code}`);
  persistStore();
  res.json({
    activeProvider: store.settings.activeFootballProvider,
    providers: getFootballProviderStatuses()
  });
});
app.post("/api/admin/api-providers/sync", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const store = getStore();
    const provider = req.body?.provider || store.settings.activeFootballProvider;
    const result = await syncFootballFixturesFromProvider(provider, store);
    pushAuditLog(store, req.authUser, "FOOTBALL_PROVIDER_SYNC", "API_PROVIDER", provider, result.message);
    persistStore();
    res.json(result);
  } catch (err) {
    next(err);
  }
});
app.get("/api/admin/webhooks", requireAuth, requireAdmin, (_req, res) => {
  const store = getStore();
  res.json({ events: store.webhookEvents.slice(0, 100) });
});
app.get("/api/admin/sub-admins", requireAuth, requireAdminPermission("VIEW_COMMISSIONS"), (req, res) => {
  const store = getStore();
  const isOwner = req.authUser.role === "ADMIN";
  const sourceList = isOwner ? store.subAdmins : store.subAdmins.filter((s) => s.userId === req.authUser.id);
  const list = sourceList.map((sa) => {
    const user = store.users.find((u) => u.id === sa.userId);
    const referredUsers = store.users.filter((u) => u.referredBySubAdminId === sa.userId);
    const referredIds = new Set(referredUsers.map((u) => u.id));
    const comms = store.commissions.filter((c) => c.subAdminId === sa.userId);
    const depositSalesGhs = store.deposits.filter((d) => d.status === "VERIFIED" && referredIds.has(d.userId)).reduce((s, d) => s + d.amountGhs, 0);
    const paidOutGhs = comms.filter((c) => c.status === "PAID").reduce((s, c) => s + c.agentShareGhs, 0);
    const totalAgentGhs = comms.reduce((s, c) => s + c.agentShareGhs, 0);
    return {
      ...sa,
      email: user?.email ?? "",
      fullName: user?.fullName ?? "",
      accountId: user?.accountId ?? "",
      isOwner: isOwnerUser(user),
      referredUsersCount: referredUsers.length,
      salesGhs: Math.round(depositSalesGhs * 100) / 100,
      agentShareGhs: Math.round(totalAgentGhs * 100) / 100,
      paidOutGhs: Math.round(paidOutGhs * 100) / 100,
      outstandingGhs: Math.max(0, Math.round((totalAgentGhs - paidOutGhs) * 100) / 100),
      platformShareGhs: Math.round(comms.reduce((s, c) => s + c.platformShareGhs, 0) * 100) / 100
    };
  });
  const commissions2 = isOwner ? store.commissions.slice(0, 100) : store.commissions.filter((c) => c.subAdminId === req.authUser.id).slice(0, 100);
  res.json({ subAdmins: list, commissions: commissions2 });
});
app.post("/api/admin/sub-admins", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const store = getStore();
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const fullName = String(req.body?.fullName ?? "").trim();
    const password = String(req.body?.password ?? "");
    const phone = String(req.body?.phone ?? "").trim();
    const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions.map(String) : [...DEFAULT_ADMIN_PERMISSIONS];
    const { platformPct, agentPct } = getCommissionSplit(store);
    if (!fullName || !email.includes("@") || password.length < 8) {
      return res.status(400).json({ error: "Name, valid email, and password (8+ chars) are required." });
    }
    const existingSub = await resolveUserByEmail(email, { preferFreshSql: true });
    if (existingSub) {
      return res.status(409).json({ error: "A user with this email already exists." });
    }
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const user = {
      id: generateId("usr"),
      accountId: generateAccountId(),
      email,
      passwordHash: hashPassword(password),
      role: "SUB_ADMIN",
      status: "ACTIVE",
      fullName,
      phone,
      dateOfBirth: "1990-01-01",
      ageVerified: true,
      emailVerified: true,
      phoneVerified: false,
      kycStatus: "VERIFIED",
      dailyDepositLimitGhs: 5e4,
      dailyLossLimitGhs: 25e3,
      selfExcludedUntil: null,
      referredBySubAdminId: null,
      referralCodeUsed: null,
      createdAt: now,
      updatedAt: now
    };
    const referralCode = `SB-${crypto4.randomBytes(3).toString("hex").toUpperCase()}`;
    const subAdmin = {
      userId: user.id,
      referralCode,
      status: "ACTIVE",
      permissions,
      platformSharePercent: platformPct,
      agentSharePercent: agentPct,
      createdAt: now
    };
    store.users.push(user);
    const subWallet = getOrCreateWallet(store, user.id);
    store.subAdmins.unshift(subAdmin);
    pushAuditLog(store, req.authUser, "SUB_ADMIN_CREATED", "SUB_ADMIN", user.id, `${email} \xB7 ${referralCode} (${agentPct}/${platformPct} split)`);
    await persistUserAndWallet(user, subWallet);
    res.status(201).json({ user: sanitizeUser(user), subAdmin });
  } catch (err) {
    next(err);
  }
});
app.post("/api/admin/commissions/:id/pay", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const comm = store.commissions.find((c) => c.id === req.params.id);
  if (!comm) return res.status(404).json({ error: "Commission record not found." });
  comm.status = "PAID";
  pushAuditLog(store, req.authUser, "COMMISSION_PAID", "COMMISSION", comm.id, `Paid GHS ${comm.agentShareGhs}`);
  persistStore();
  res.json({ commission: comm });
});
app.post("/api/admin/sub-admins/:userId/settle-commissions", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const accrued = store.commissions.filter(
    (c) => c.subAdminId === req.params.userId && c.status === "ACCRUED"
  );
  if (accrued.length === 0) {
    return res.status(400).json({ error: "No outstanding accrued commissions to pay out." });
  }
  let totalPaid = 0;
  for (const c of accrued) {
    c.status = "PAID";
    totalPaid += c.agentShareGhs;
  }
  totalPaid = Math.round(totalPaid * 100) / 100;
  pushNotification(store, {
    userId: req.params.userId,
    category: "ADMIN",
    title: "Commissions Paid Out",
    message: `GHS ${totalPaid.toFixed(2)} in sub-admin commissions marked settled by the owner.`
  });
  pushAuditLog(
    store,
    req.authUser,
    "SUB_ADMIN_COMMISSIONS_SETTLED",
    "SUB_ADMIN",
    req.params.userId,
    `Marked ${accrued.length} records PAID totaling GHS ${totalPaid}`
  );
  persistStore();
  res.json({ settledCount: accrued.length, totalPaidGhs: totalPaid });
});
app.put("/api/admin/sub-admins/:userId/status", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const sub = store.subAdmins.find((s) => s.userId === req.params.userId);
  const user = store.users.find((u) => u.id === req.params.userId);
  if (!sub || !user) return res.status(404).json({ error: "Sub-admin not found." });
  if (isOwnerUser(user)) {
    return res.status(403).json({ error: "The website owner cannot be suspended." });
  }
  const status = req.body?.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE";
  sub.status = status;
  user.status = status;
  if (Array.isArray(req.body?.permissions)) {
    sub.permissions = req.body.permissions.map((p) => String(p).toUpperCase()).filter(Boolean);
  }
  pushAuditLog(store, req.authUser, "SUB_ADMIN_STATUS", "SUB_ADMIN", user.id, `Status set to ${status}`);
  persistStore();
  res.json({ subAdmin: sub });
});
app.post("/api/admin/promotions", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const title = String(req.body?.title ?? "").trim();
  const subtitle = String(req.body?.subtitle ?? "").trim();
  const description = String(req.body?.description ?? "").trim();
  const code = String(req.body?.code ?? "").trim().toUpperCase();
  const minStakeGhs = Math.max(1, Number(req.body?.minStakeGhs ?? 5));
  if (!title || !code) return res.status(400).json({ error: "Title and promo code are required." });
  const promo = {
    id: generateId("promo"),
    title,
    subtitle: subtitle || "Active sportsbook offer",
    description: description || subtitle,
    code,
    category: req.body?.category || "SPECIAL",
    minStakeGhs,
    active: true,
    endsAt: new Date(Date.now() + 30 * 864e5).toISOString()
  };
  store.promotions.unshift(promo);
  pushAuditLog(store, req.authUser, "PROMO_CREATED", "PROMOTION", promo.id, `${promo.title} (${promo.code})`);
  persistStore();
  res.status(201).json({ promotion: promo });
});
app.post("/api/admin/notifications/broadcast", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const title = String(req.body?.title ?? "").trim();
  const message = String(req.body?.message ?? "").trim();
  if (!title || !message) return res.status(400).json({ error: "Title and message are required." });
  const notif = pushNotification(store, {
    userId: null,
    category: "ADMIN",
    title,
    message
  });
  pushAuditLog(store, req.authUser, "BROADCAST_SENT", "NOTIFICATION", notif.id, title);
  persistStore();
  res.status(201).json({ notification: notif });
});
app.get("/api/admin/support", requireAuth, requireAdminPermission("MANAGE_SUPPORT"), (req, res) => {
  const store = getStore();
  const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
  const tickets = store.supportTickets.filter((t) => allowedUserIds === null || allowedUserIds.has(t.userId)).map((t) => ({
    ...t,
    userEmail: store.users.find((u) => u.id === t.userId)?.email ?? "Unknown"
  }));
  res.json({ tickets });
});
app.post("/api/admin/support/:id/reply", requireAuth, requireAdminPermission("MANAGE_SUPPORT"), (req, res) => {
  const store = getStore();
  const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
  const ticket = store.supportTickets.find((t) => t.id === req.params.id);
  if (!ticket) return res.status(404).json({ error: "Ticket not found." });
  if (allowedUserIds !== null && !allowedUserIds.has(ticket.userId)) {
    return res.status(403).json({ error: "This ticket is outside your assigned customer network." });
  }
  const reply = String(req.body?.reply ?? "").trim();
  if (!reply) return res.status(400).json({ error: "Reply text is required." });
  ticket.adminReply = reply;
  ticket.status = "RESOLVED";
  ticket.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  pushNotification(store, {
    userId: ticket.userId,
    category: "ADMIN",
    title: `Support Reply: ${ticket.subject}`,
    message: reply
  });
  persistStore();
  res.json({ ticket });
});
app.put("/api/admin/settings", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    assertProductionDatabaseConfigured();
    await refreshPlatformSettingsFromSql(true);
    const store = getStore();
    const s = store.settings;
    let approvalChanged = false;
    let maintenanceChanged = false;
    let sandboxToggleAction = null;
    if (typeof req.body?.ghanaLicenseVerified === "boolean") {
      s.ghanaLicenseVerified = req.body.ghanaLicenseVerified;
      approvalChanged = true;
    }
    if (typeof req.body?.markupPayApproved === "boolean") {
      s.markupPayApproved = req.body.markupPayApproved;
      approvalChanged = true;
    }
    if (typeof req.body?.mtnMomoApproved === "boolean") {
      s.mtnMomoApproved = req.body.mtnMomoApproved;
      approvalChanged = true;
    }
    if (typeof req.body?.realMoneyBettingEnabled === "boolean") {
      s.realMoneyBettingEnabled = req.body.realMoneyBettingEnabled;
      approvalChanged = true;
    }
    if (typeof req.body?.sandboxTestingDisabled === "boolean") {
      const prevSandboxDisabled = Boolean(s.sandboxTestingDisabled);
      s.sandboxTestingDisabled = req.body.sandboxTestingDisabled;
      approvalChanged = true;
      if (prevSandboxDisabled !== s.sandboxTestingDisabled) {
        sandboxToggleAction = s.sandboxTestingDisabled ? "SANDBOX_MODE_DISABLED" : "SANDBOX_MODE_ENABLED";
      }
    }
    if (typeof req.body?.ghanaLicenseNumber === "string") {
      s.ghanaLicenseNumber = req.body.ghanaLicenseNumber.trim().slice(0, 80);
      approvalChanged = true;
    }
    if (typeof req.body?.paymentApprovalNote === "string") {
      s.paymentApprovalNote = req.body.paymentApprovalNote.trim().slice(0, 300);
      approvalChanged = true;
    }
    if (typeof req.body?.depositsLocked === "boolean") {
      s.depositsLocked = req.body.depositsLocked;
      maintenanceChanged = true;
    }
    if (typeof req.body?.withdrawalsLocked === "boolean") {
      s.withdrawalsLocked = req.body.withdrawalsLocked;
      maintenanceChanged = true;
    }
    if (typeof req.body?.depositsMaintenanceMessage === "string") {
      s.depositsMaintenanceMessage = sanitizeMaintenanceMessage(req.body.depositsMaintenanceMessage);
      maintenanceChanged = true;
    }
    if (typeof req.body?.withdrawalsMaintenanceMessage === "string") {
      s.withdrawalsMaintenanceMessage = sanitizeMaintenanceMessage(req.body.withdrawalsMaintenanceMessage);
      maintenanceChanged = true;
    }
    if (maintenanceChanged) {
      s.maintenanceUpdatedAt = (/* @__PURE__ */ new Date()).toISOString();
      s.maintenanceUpdatedBy = req.authUser.email;
    }
    if (approvalChanged) {
      s.paymentApprovalUpdatedAt = (/* @__PURE__ */ new Date()).toISOString();
      const mp = store.paymentProviders.find((p) => p.code === "MARKUP_PAY");
      const mpStatus = getMarkupPayConfigStatus();
      if (mp && s.ghanaLicenseVerified && s.markupPayApproved && s.mtnMomoApproved && s.realMoneyBettingEnabled && s.sandboxTestingDisabled) {
        if (mpStatus.configured && mpStatus.keyType !== "TEST") {
          mp.mode = "LIVE";
        }
      } else if (mp && !s.sandboxTestingDisabled && !s.realMoneyBettingEnabled) {
        mp.mode = "SANDBOX";
      }
      if (typeof req.body?.complianceNotice !== "string") {
        if (s.realMoneyBettingEnabled && s.ghanaLicenseVerified && s.sandboxTestingDisabled) {
          s.complianceNotice = "18+ Only. Play Responsibly. Sandbox testing mode is disabled \u2014 licensed Ghana real-money betting and verified Markup Pay MTN Mobile Money deposits are LIVE.";
        } else {
          s.complianceNotice = "18+ Only. Live MTN Mobile Money deposits and real-money betting remain disabled until Ghana Gaming Commission licensing and Markup Pay / MTN Mobile Money approvals are verified.";
        }
      }
    }
    if (typeof req.body?.requireKycForWithdrawals === "boolean") s.requireKycForWithdrawals = req.body.requireKycForWithdrawals;
    if (typeof req.body?.minStakeGhs === "number") s.minStakeGhs = Math.max(1, req.body.minStakeGhs);
    if (typeof req.body?.maxStakeGhs === "number") s.maxStakeGhs = Math.max(s.minStakeGhs, req.body.maxStakeGhs);
    if (typeof req.body?.complianceNotice === "string") s.complianceNotice = req.body.complianceNotice.trim();
    if (typeof req.body?.platformSharePercent === "number") {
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
    const auditAction = sandboxToggleAction ?? (maintenanceChanged && !approvalChanged ? "MAINTENANCE_LOCK_UPDATED" : approvalChanged ? "PAYMENT_APPROVAL_UPDATED" : "SETTINGS_UPDATED");
    const auditDetail = maintenanceChanged ? `depositsLocked=${Boolean(s.depositsLocked)}, withdrawalsLocked=${Boolean(s.withdrawalsLocked)}, depositMsgLen=${(s.depositsMaintenanceMessage ?? "").length}, withdrawMsgLen=${(s.withdrawalsMaintenanceMessage ?? "").length}` : `sandboxDisabled=${Boolean(s.sandboxTestingDisabled)}, realMoney=${s.realMoneyBettingEnabled}, ghanaLicense=${s.ghanaLicenseVerified}, markupPayApproved=${Boolean(s.markupPayApproved)}, mtnMomoApproved=${Boolean(s.mtnMomoApproved)}, licenseRef=${s.ghanaLicenseNumber || "none"}`;
    await persistAuditLogToSql(
      store,
      req.authUser,
      auditAction,
      "SETTINGS",
      "platform",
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
        realMoneyBettingEnabled: s.realMoneyBettingEnabled && s.ghanaLicenseVerified && Boolean(s.sandboxTestingDisabled),
        complianceNotice: s.complianceNotice,
        maintenance
      }
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/admin/audit-logs", requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    res.json({ logs: store.auditLogs.slice(0, 150) });
  } catch (err) {
    next(err);
  }
});
function getCasinoCategories(store) {
  if (Array.isArray(store.settings.casinoCategories) && store.settings.casinoCategories.length > 0) {
    return store.settings.casinoCategories;
  }
  return DEFAULT_CASINO_CATEGORIES.map((c) => ({ ...c }));
}
app.get("/api/casino/games", async (req, res, next) => {
  try {
    const store = getStore();
    const categories = getCasinoCategories(store);
    const allowedCategories = new Set(categories.filter((c) => c.enabled).map((c) => c.key));
    const category = String(req.query.category ?? "ALL").toUpperCase();
    const search = String(req.query.search ?? "").trim();
    const result = await fetchCasinoCatalogue({
      category,
      search,
      allowedCategories
    });
    res.json({
      configured: result.status.configured,
      providerName: result.status.providerName,
      missingEnvKeys: result.status.missingEnvKeys,
      message: result.error ?? result.status.message,
      error: result.error ?? null,
      categories,
      games: result.games
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/casino/launch", requireAuth, async (req, res, next) => {
  try {
    const store = getStore();
    const user = req.authUser;
    if (user.status === "SUSPENDED") {
      return res.status(403).json({ error: "Account suspended. Casino launching is disabled." });
    }
    if (user.selfExcludedUntil && new Date(user.selfExcludedUntil).getTime() > Date.now()) {
      return res.status(403).json({ error: "Self-exclusion is active on your account." });
    }
    if (!user.ageVerified) {
      return res.status(403).json({ error: "18+ age verification is required before opening casino games." });
    }
    const gameId = String(req.body?.gameId ?? "").trim();
    const mode = req.body?.mode === "REAL" ? "REAL" : "DEMO";
    if (!gameId) {
      return res.status(400).json({ error: "Missing game identifier." });
    }
    await refreshPlatformSettingsFromSql(true);
    if (mode === "REAL" && !(store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled))) {
      return res.status(403).json({
        error: "Real-money casino play is locked until Ghanaian Gaming Commission licensing is verified."
      });
    }
    const launch = await launchCasinoGame({ gameId, user, mode });
    if (!launch.ok) {
      return res.status(launch.code === "UNCONFIGURED" ? 503 : 502).json({
        code: launch.code,
        error: launch.message
      });
    }
    pushAuditLog(store, user, "CASINO_LAUNCH", "CASINO", gameId, `mode=${mode}, ref=${launch.sessionRef}`);
    persistStore();
    res.json(launch);
  } catch (err) {
    next(err);
  }
});
app.put("/api/admin/casino-categories", requireAuth, requireAdmin, (req, res) => {
  const store = getStore();
  const current = getCasinoCategories(store).map((c) => ({ ...c }));
  if (Array.isArray(req.body?.categories)) {
    for (const incoming of req.body.categories) {
      const target = current.find((c) => c.key === String(incoming?.key ?? "").toUpperCase());
      if (target && typeof incoming?.enabled === "boolean") {
        target.enabled = incoming.enabled;
      }
    }
  }
  store.settings.casinoCategories = current;
  pushAuditLog(store, req.authUser, "CASINO_CATEGORIES_UPDATED", "SETTINGS", "casino", "Updated casino lobby category toggles");
  persistStore();
  res.json({ categories: current });
});
app.get("/api/admin/system-status", requireAuth, requireAdmin, (_req, res) => {
  const store = getStore();
  const footballProviders = getFootballProviderStatuses();
  const lastSync = getLastFootballSync();
  const casinoStatus = getCasinoProviderStatus();
  const casinoError = getLastCasinoError();
  const liveFixtures = store.fixtures.filter((f) => f.status === "LIVE" || f.status === "HT").length;
  const upcomingFixtures = store.fixtures.filter((f) => f.status === "UPCOMING").length;
  const externalApiFixtures = store.fixtures.filter(
    (f) => f.provider === "HIGHLIGHTLY" || f.provider === "API_FOOTBALL"
  ).length;
  const failedWebhooks = store.webhookEvents.filter(
    (w) => w.processingStatus === "REJECTED" || w.processingStatus === "ERROR"
  );
  const configuredGateways = store.paymentProviders.filter((p) => isProviderConfigured(p)).length;
  const recentErrors = [];
  if (lastSync && lastSync.status === "ERROR") {
    recentErrors.push({
      source: `Football API (${lastSync.provider})`,
      message: lastSync.message,
      at: lastSync.syncedAt
    });
  }
  if (casinoError) {
    recentErrors.push({
      source: "Casino Aggregator",
      message: casinoError.message,
      at: casinoError.at
    });
  }
  for (const w of failedWebhooks.slice(0, 8)) {
    recentErrors.push({
      source: `Webhook (${w.providerCode})`,
      message: w.note || w.processingStatus,
      at: w.createdAt
    });
  }
  res.json({
    fixtures: {
      total: store.fixtures.length,
      live: liveFixtures,
      upcoming: upcomingFixtures,
      externalApi: externalApiFixtures
    },
    football: {
      activeProvider: store.settings.activeFootballProvider,
      providers: footballProviders.map((p) => ({
        code: p.code,
        name: p.name,
        configured: p.configured,
        envKeyName: p.envKeyName,
        mode: p.mode
      })),
      lastSync
    },
    payments: {
      totalProviders: store.paymentProviders.length,
      configuredProviders: configuredGateways,
      markupPayConfigured: getMarkupPayConfigStatus().configured,
      markupPay: getMarkupPayConfigStatus(),
      publicSiteUrl: PUBLIC_SITE_URL,
      webhookUrl: `${PUBLIC_SITE_URL}/api/webhooks/markuppay`,
      failedWebhooksCount: failedWebhooks.length
    },
    casino: {
      ...casinoStatus,
      categories: getCasinoCategories(store)
    },
    recentErrors
  });
});
app.use((err, req, res, _next) => {
  const message = err instanceof Error ? err.message : "Internal server error";
  console.error(`[STRIKEBET API ERROR] ${req.method} ${req.originalUrl}: ${message}`);
  if (res.headersSent) return;
  if (err instanceof SessionConfigError || err instanceof DatabaseNotConfiguredError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code
    });
  }
  res.status(500).json({
    error: "An unexpected server error occurred. Please try again."
  });
});
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd && !process.env.VERCEL) {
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
    app.get("/@vite/client", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.send(noopViteClientModule);
    });
    const vitePkg = "vite";
    const vitePromise = import(vitePkg).then(
      ({ createServer: createViteServer }) => createViteServer({
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false
        },
        appType: "spa"
      })
    );
    vitePromise.catch((err) => {
      console.error("Failed to initialize Vite middleware:", err);
    });
    app.use((req, res, next) => {
      vitePromise.then((vite) => vite.middlewares(req, res, next)).catch(next);
    });
  } else {
    const distPath = path2.resolve(process.cwd(), "dist");
    if (fs2.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path2.join(distPath, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}
if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error("Failed to start STRIKEBET server:", err);
    process.exit(1);
  });
}
var server_default = app;
export {
  server_default as default
};
