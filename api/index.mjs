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
  "soccer.highlightly.net",
  "sports.highlightly.net",
  "football-highlights-api.p.rapidapi.com",
  "sport-highlights-api.p.rapidapi.com"
]);
var DEFAULT_HIGHLIGHTLY_BASE_URL = "https://soccer.highlightly.net";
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
  const rapidHost = process.env.HIGHLIGHTLY_RAPIDAPI_HOST?.trim().toLowerCase();
  const raw = process.env.HIGHLIGHTLY_BASE_URL?.trim();
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "https:" && ALLOWED_HIGHLIGHTLY_HOSTS.has(parsed.hostname.toLowerCase())) {
        return parsed.toString().replace(/\/+$/, "");
      }
    } catch {
    }
  }
  if (rapidHost && ALLOWED_HIGHLIGHTLY_HOSTS.has(rapidHost)) {
    return `https://${rapidHost}`;
  }
  return DEFAULT_HIGHLIGHTLY_BASE_URL;
}
function isHighlightlyRapidApiMode(baseUrl = getHighlightlyBaseUrl()) {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host.endsWith(".rapidapi.com") || Boolean(process.env.HIGHLIGHTLY_RAPIDAPI_HOST?.trim());
  } catch {
    return false;
  }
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
        const headers = {
          "x-rapidapi-key": apiKey,
          Accept: "application/json"
        };
        const rapidHostEnv = process.env.HIGHLIGHTLY_RAPIDAPI_HOST?.trim().toLowerCase();
        if (url.hostname.toLowerCase().endsWith(".rapidapi.com")) {
          headers["x-rapidapi-host"] = rapidHostEnv && ALLOWED_HIGHLIGHTLY_HOSTS.has(rapidHostEnv) ? rapidHostEnv : url.hostname;
        } else if (rapidHostEnv && ALLOWED_HIGHLIGHTLY_HOSTS.has(rapidHostEnv)) {
          headers["x-rapidapi-host"] = rapidHostEnv;
        }
        const response = await this.fetchImpl(url.toString(), {
          method: "GET",
          headers,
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

// server/unifiedFootballService.ts
var TEAM_ALIASES = {
  "man utd": "manchester united",
  "man united": "manchester united",
  "manchester utd": "manchester united",
  "man city": "manchester city",
  spurs: "tottenham hotspur",
  tottenham: "tottenham hotspur",
  wolves: "wolverhampton wanderers",
  wolverhampton: "wolverhampton wanderers",
  "nottm forest": "nottingham forest",
  "nott forest": "nottingham forest",
  "sheff utd": "sheffield united",
  "sheff wed": "sheffield wednesday",
  "west ham": "west ham united",
  newcastle: "newcastle united",
  leeds: "leeds united",
  leicester: "leicester city",
  brighton: "brighton hove albion",
  "brighton and hove albion": "brighton hove albion",
  psg: "paris saint germain",
  "paris sg": "paris saint germain",
  inter: "internazionale",
  "inter milan": "internazionale",
  "ac milan": "milan",
  "bayern munchen": "bayern munich",
  bayern: "bayern munich",
  "bayer 04 leverkusen": "bayer leverkusen",
  "borussia dortmund": "dortmund",
  bvb: "dortmund",
  "atletico de madrid": "atletico madrid",
  "ath bilbao": "athletic bilbao",
  "athletic club": "athletic bilbao",
  "real betis balompie": "real betis",
  "fc barcelona": "barcelona",
  barca: "barcelona",
  "hearts of oak": "accra hearts of oak",
  "kotoko": "asante kotoko"
};
var CLUB_STOP_WORDS = /* @__PURE__ */ new Set([
  "fc",
  "cf",
  "sc",
  "ac",
  "as",
  "afc",
  "cfc",
  "cd",
  "ud",
  "sd",
  "fk",
  "sk",
  "bk",
  "ik",
  "if",
  "nk",
  "sv",
  "tsg",
  "vfl",
  "vfb",
  "rb",
  "ssc",
  "us",
  "rc",
  "rcd",
  "ca",
  "club",
  "clube",
  "deportivo",
  "football",
  "futbol",
  "soccer",
  "the",
  "de",
  "del",
  "la",
  "le",
  "les",
  "los",
  "las",
  "al",
  "el",
  "st"
]);
var KICKOFF_MATCH_WINDOW_MS = 90 * 6e4;
function normalizeFootballName(raw) {
  const ascii = String(raw ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (TEAM_ALIASES[ascii]) {
    return TEAM_ALIASES[ascii];
  }
  return ascii;
}
function extractSignificantTeamTokens(raw) {
  const normalized = normalizeFootballName(raw);
  const tokens = normalized.split(" ").map((t) => t.trim()).filter((t) => t.length >= 2 && !CLUB_STOP_WORDS.has(t));
  if (tokens.length > 0) return tokens;
  return normalized.split(" ").filter(Boolean);
}
function teamIdentityCore(raw) {
  return extractSignificantTeamTokens(raw).join(" ");
}
function areTeamsEquivalent(nameA, nameB) {
  const normA = normalizeFootballName(nameA);
  const normB = normalizeFootballName(nameB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  const coreA = teamIdentityCore(nameA);
  const coreB = teamIdentityCore(nameB);
  if (!coreA || !coreB) return false;
  if (coreA === coreB) return true;
  if (coreA.length >= 4 && coreB.includes(coreA) || coreB.length >= 4 && coreA.includes(coreB)) {
    const wordsA = coreA.split(" ");
    const wordsB = coreB.split(" ");
    const shortest = wordsA.length <= wordsB.length ? coreA : coreB;
    if (!["united", "city", "sporting", "real", "athletic", "olympic", "nacional"].includes(shortest)) {
      return true;
    }
  }
  const tokensA = new Set(extractSignificantTeamTokens(nameA));
  const tokensB = new Set(extractSignificantTeamTokens(nameB));
  if (tokensA.size === 0 || tokensB.size === 0) return false;
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap += 1;
  }
  const union = (/* @__PURE__ */ new Set([...tokensA, ...tokensB])).size;
  return union > 0 && overlap / union >= 0.65;
}
function areCompetitionsCompatible(leagueA, countryA, leagueB, countryB) {
  const lA = normalizeFootballName(leagueA);
  const lB = normalizeFootballName(leagueB);
  if (lA && lB && (lA === lB || lA.includes(lB) || lB.includes(lA))) {
    return true;
  }
  const cA = normalizeFootballName(countryA);
  const cB = normalizeFootballName(countryB);
  if (!cA || !cB || cA === "international" || cB === "international" || cA === "world" || cB === "world") {
    return true;
  }
  return cA === cB || cA.includes(cB) || cB.includes(cA);
}
function isKickoffWithinMatchWindow(isoA, isoB) {
  const msA = Date.parse(isoA);
  const msB = Date.parse(isoB);
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return false;
  return Math.abs(msA - msB) <= KICKOFF_MATCH_WINDOW_MS;
}
function buildCanonicalFixtureId(provider, externalId) {
  return provider === "HIGHLIGHTLY" ? `hl-${externalId}` : `af-${externalId}`;
}
function findMatchingCanonicalFixture(store, candidate) {
  const exactByProviderId = store.fixtures.find((f) => {
    if (f.category !== "FOOTBALL" || f.provider === "CATALOG" || f.provider === "ADMIN_PUBLISHED") {
      return false;
    }
    if (candidate.provider === "HIGHLIGHTLY") {
      return f.highlightlyFixtureId === candidate.externalId || f.provider === "HIGHLIGHTLY" && f.externalId === candidate.externalId || f.id === `hl-${candidate.externalId}`;
    }
    return f.apiFootballFixtureId === candidate.externalId || f.provider === "API_FOOTBALL" && f.externalId === candidate.externalId || f.id === `af-${candidate.externalId}`;
  });
  if (exactByProviderId) return exactByProviderId;
  const teamMap = new Map(store.teams.map((t) => [t.id, t]));
  const leagueMap = new Map(store.leagues.map((l) => [l.id, l]));
  return store.fixtures.find((f) => {
    if (f.category !== "FOOTBALL" || f.provider === "CATALOG" || f.provider === "ADMIN_PUBLISHED") {
      return false;
    }
    if (!isKickoffWithinMatchWindow(f.kickoffAt, candidate.kickoffAt)) {
      return false;
    }
    const existingHome = teamMap.get(f.homeTeamId);
    const existingAway = teamMap.get(f.awayTeamId);
    if (!existingHome || !existingAway) return false;
    if (!areTeamsEquivalent(existingHome.name, candidate.homeTeamName) || !areTeamsEquivalent(existingAway.name, candidate.awayTeamName)) {
      return false;
    }
    const existingLeague = leagueMap.get(f.leagueId);
    if (existingLeague) {
      return areCompetitionsCompatible(
        existingLeague.name,
        existingLeague.country,
        candidate.leagueName,
        candidate.countryName
      );
    }
    return true;
  });
}
function statusPrecedence(status) {
  switch (status) {
    case "FT":
      return 5;
    case "CANCELLED":
    case "POSTPONED":
      return 4;
    case "LIVE":
      return 3;
    case "HT":
      return 2;
    case "UPCOMING":
    default:
      return 1;
  }
}
function mergeIncomingFixtureSafely(existing, incoming, store) {
  existing.internalFixtureId = existing.id;
  if (incoming.provider === "HIGHLIGHTLY") {
    existing.highlightlyFixtureId = incoming.externalId;
  } else {
    existing.apiFootballFixtureId = incoming.externalId;
  }
  if (existing.provider !== incoming.provider) {
    existing.verifiedByProvider = incoming.provider;
  }
  const existingHome = store.teams.find((t) => t.id === existing.homeTeamId);
  const incomingHome = store.teams.find((t) => t.id === incoming.homeTeamId);
  if (existingHome && incomingHome && !existingHome.logoUrl && incomingHome.logoUrl) {
    existingHome.logoUrl = incomingHome.logoUrl;
  }
  const existingAway = store.teams.find((t) => t.id === existing.awayTeamId);
  const incomingAway = store.teams.find((t) => t.id === incoming.awayTeamId);
  if (existingAway && incomingAway && !existingAway.logoUrl && incomingAway.logoUrl) {
    existingAway.logoUrl = incomingAway.logoUrl;
  }
  const existingLeague = store.leagues.find((l) => l.id === existing.leagueId);
  const incomingLeague = store.leagues.find((l) => l.id === incoming.leagueId);
  if (existingLeague && incomingLeague) {
    if (!existingLeague.logoUrl && incomingLeague.logoUrl) {
      existingLeague.logoUrl = incomingLeague.logoUrl;
    }
    if (!existingLeague.flagUrl && incomingLeague.flagUrl) {
      existingLeague.flagUrl = incomingLeague.flagUrl;
    }
    existingLeague.priority = Math.min(existingLeague.priority, incomingLeague.priority);
  }
  const existingRank = statusPrecedence(existing.status);
  const incomingRank = statusPrecedence(incoming.status);
  if (incomingRank >= existingRank) {
    existing.status = incoming.status;
    if (incoming.statusShort) existing.statusShort = incoming.statusShort;
    if (incoming.statusLong) existing.statusLong = incoming.statusLong;
  }
  if (existing.status === "LIVE" || existing.status === "HT" || existing.status === "FT") {
    if (incoming.minute >= existing.minute) {
      existing.minute = incoming.minute;
    }
    if (incoming.homeScore + incoming.awayScore >= existing.homeScore + existing.awayScore || incoming.provider === existing.provider) {
      existing.homeScore = incoming.homeScore;
      existing.awayScore = incoming.awayScore;
    }
  } else {
    existing.kickoffAt = incoming.kickoffAt || existing.kickoffAt;
  }
  existing.popular = existing.popular || incoming.popular;
  if (incoming.venue && (!existing.venue || existing.venue === "Highlightly Football")) {
    existing.venue = incoming.venue;
  }
  if (incoming.venueCity) existing.venueCity = incoming.venueCity;
  if (incoming.referee) existing.referee = incoming.referee;
  if (incoming.season) existing.season = incoming.season;
  if (incoming.round) existing.round = incoming.round;
  if (incoming.statistics.length > 0 && incoming.statistics.length >= (existing.statistics?.length ?? 0)) {
    existing.statistics = incoming.statistics;
  }
  if (incoming.events.length > 0 && incoming.events.length >= (existing.events?.length ?? 0)) {
    existing.events = incoming.events;
  }
  existing.providerUpdatedAt = incoming.now;
  existing.updatedAt = incoming.now;
  return existing;
}
function deduplicateFootballFixturesInStore(store) {
  const referencedIds = /* @__PURE__ */ new Set();
  for (const b of store.bets) {
    for (const s of b.selections) referencedIds.add(s.fixtureId);
  }
  for (const bk of store.bookingCodes ?? []) {
    for (const s of bk.selections) referencedIds.add(s.fixtureId);
  }
  const teamMap = new Map(store.teams.map((t) => [t.id, t]));
  const leagueMap = new Map(store.leagues.map((l) => [l.id, l]));
  const kept = [];
  let removed = 0;
  for (const fixture of store.fixtures) {
    if (fixture.category !== "FOOTBALL" || fixture.provider === "CATALOG" || fixture.provider === "ADMIN_PUBLISHED") {
      kept.push(fixture);
      continue;
    }
    fixture.internalFixtureId = fixture.id;
    if (fixture.provider === "HIGHLIGHTLY" && !fixture.highlightlyFixtureId && fixture.externalId) {
      fixture.highlightlyFixtureId = fixture.externalId;
    }
    if (fixture.provider === "API_FOOTBALL" && !fixture.apiFootballFixtureId && fixture.externalId) {
      fixture.apiFootballFixtureId = fixture.externalId;
    }
    const home = teamMap.get(fixture.homeTeamId);
    const away = teamMap.get(fixture.awayTeamId);
    const league = leagueMap.get(fixture.leagueId);
    if (!home || !away) {
      kept.push(fixture);
      continue;
    }
    const dupIdx = kept.findIndex((k) => {
      if (k.category !== "FOOTBALL" || k.provider === "CATALOG" || k.provider === "ADMIN_PUBLISHED") {
        return false;
      }
      if (k.id === fixture.id) return true;
      if (k.highlightlyFixtureId && fixture.highlightlyFixtureId && k.highlightlyFixtureId === fixture.highlightlyFixtureId) {
        return true;
      }
      if (k.apiFootballFixtureId && fixture.apiFootballFixtureId && k.apiFootballFixtureId === fixture.apiFootballFixtureId) {
        return true;
      }
      if (!isKickoffWithinMatchWindow(k.kickoffAt, fixture.kickoffAt)) return false;
      const kHome = teamMap.get(k.homeTeamId);
      const kAway = teamMap.get(k.awayTeamId);
      if (!kHome || !kAway) return false;
      if (!areTeamsEquivalent(kHome.name, home.name) || !areTeamsEquivalent(kAway.name, away.name)) {
        return false;
      }
      const kLeague = leagueMap.get(k.leagueId);
      if (kLeague && league) {
        return areCompetitionsCompatible(kLeague.name, kLeague.country, league.name, league.country);
      }
      return true;
    });
    if (dupIdx < 0) {
      kept.push(fixture);
      continue;
    }
    const existing = kept[dupIdx];
    const incomingIsReferenced = referencedIds.has(fixture.id) && !referencedIds.has(existing.id);
    const incomingIsPrimary = !referencedIds.has(existing.id) && fixture.provider === "HIGHLIGHTLY" && existing.provider !== "HIGHLIGHTLY";
    const winner = incomingIsReferenced || incomingIsPrimary ? fixture : existing;
    const loser = winner === fixture ? existing : fixture;
    winner.internalFixtureId = winner.id;
    winner.highlightlyFixtureId = winner.highlightlyFixtureId ?? loser.highlightlyFixtureId ?? null;
    winner.apiFootballFixtureId = winner.apiFootballFixtureId ?? loser.apiFootballFixtureId ?? null;
    if (winner.provider !== loser.provider && (loser.provider === "HIGHLIGHTLY" || loser.provider === "API_FOOTBALL")) {
      winner.verifiedByProvider = loser.provider;
    }
    if (statusPrecedence(loser.status) > statusPrecedence(winner.status)) {
      winner.status = loser.status;
      winner.statusShort = loser.statusShort ?? winner.statusShort;
      winner.statusLong = loser.statusLong ?? winner.statusLong;
      winner.minute = Math.max(winner.minute, loser.minute);
      winner.homeScore = loser.homeScore;
      winner.awayScore = loser.awayScore;
    }
    if ((loser.events?.length ?? 0) > (winner.events?.length ?? 0)) {
      winner.events = loser.events;
    }
    if ((loser.statistics?.length ?? 0) > (winner.statistics?.length ?? 0)) {
      winner.statistics = loser.statistics;
    }
    const winHome = teamMap.get(winner.homeTeamId);
    const loseHome = teamMap.get(loser.homeTeamId);
    if (winHome && loseHome && !winHome.logoUrl && loseHome.logoUrl) {
      winHome.logoUrl = loseHome.logoUrl;
    }
    const winAway = teamMap.get(winner.awayTeamId);
    const loseAway = teamMap.get(loser.awayTeamId);
    if (winAway && loseAway && !winAway.logoUrl && loseAway.logoUrl) {
      winAway.logoUrl = loseAway.logoUrl;
    }
    const winLeague = leagueMap.get(winner.leagueId);
    const loseLeague = leagueMap.get(loser.leagueId);
    if (winLeague && loseLeague && !winLeague.logoUrl && loseLeague.logoUrl) {
      winLeague.logoUrl = loseLeague.logoUrl;
    }
    kept[dupIdx] = winner;
    removed += 1;
  }
  if (removed > 0) {
    store.fixtures = kept;
  }
  return removed;
}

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
  const hlBaseUrl = getHighlightlyBaseUrl();
  const hlRapid = isHighlightlyRapidApiMode(hlBaseUrl);
  return [
    {
      code: "HIGHLIGHTLY",
      name: hlRapid ? "Highlightly Football API (Primary \xB7 RapidAPI)" : "Highlightly Football API (Primary)",
      baseUrl: hlBaseUrl,
      configured: highlightlyConfigured,
      envKeyName: "HIGHLIGHTLY_API_KEY",
      capabilities: [
        "Primary football fixtures & live scores (Africa/Accra)",
        "Authentic team badges & competition logos",
        "Match statistics, events & detailed match timelines",
        "League & team metadata with 18h shared caching",
        "Rate-limit header tracking & exponential backoff"
      ],
      docsUrl: "https://highlightly.net/documentation/football/",
      mode: highlightlyConfigured ? "LIVE_API" : "UNCONFIGURED"
    },
    {
      code: "API_FOOTBALL",
      name: "API-Football v3 (Secondary & Live Verification)",
      baseUrl: API_FOOTBALL_BASE_URL,
      configured: apiFootballConfigured,
      envKeyName: "API_FOOTBALL_KEY",
      capabilities: [
        "Automatic secondary failover for live & scheduled fixtures",
        "Cross-provider live score verification & final match results",
        "Official league standings, lineups, events & statistics",
        "Real team names, badges & competition logos (Africa/Accra)",
        "Quota monitoring & smart server caching"
      ],
      docsUrl: "https://www.api-football.com/documentation-v3",
      mode: apiFootballConfigured ? "LIVE_API" : "UNCONFIGURED"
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
    const kickoffAt = typeof fixtureObj.date === "string" && !Number.isNaN(Date.parse(fixtureObj.date)) ? new Date(fixtureObj.date).toISOString() : now;
    const extIdStr = String(fixtureObj.id);
    const existing = findMatchingCanonicalFixture(store, {
      provider: "API_FOOTBALL",
      externalId: extIdStr,
      homeTeamName: String(homeRaw.name),
      awayTeamName: String(awayRaw.name),
      leagueName,
      countryName,
      kickoffAt
    });
    if (existing) {
      mergeIncomingFixtureSafely(
        existing,
        {
          provider: "API_FOOTBALL",
          externalId: extIdStr,
          leagueId: league.id,
          homeTeamId: homeTeam.id,
          awayTeamId: awayTeam.id,
          kickoffAt,
          status: statusInfo.status,
          statusShort: statusInfo.statusShort,
          statusLong,
          minute: statusInfo.minute,
          homeScore: Math.max(0, Number(goalsObj.home ?? 0) || 0),
          awayScore: Math.max(0, Number(goalsObj.away ?? 0) || 0),
          popular: statusInfo.status === "LIVE" || statusInfo.status === "HT" || priority <= 12,
          venue: venueName,
          venueCity,
          referee,
          season: seasonNum ?? null,
          round,
          statistics: parsedStats,
          events: parsedEvents,
          now
        },
        store
      );
      fixtureIds.push(existing.id);
    } else {
      const fixtureId = buildCanonicalFixtureId("API_FOOTBALL", extIdStr);
      fixtureIds.push(fixtureId);
      const nextRecord = {
        id: fixtureId,
        internalFixtureId: fixtureId,
        externalId: extIdStr,
        highlightlyFixtureId: null,
        apiFootballFixtureId: extIdStr,
        provider: "API_FOOTBALL",
        verifiedByProvider: null,
        providerUpdatedAt: now,
        leagueId: league.id,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        category: "FOOTBALL",
        kickoffAt,
        status: statusInfo.status,
        statusShort: statusInfo.statusShort,
        statusLong,
        minute: statusInfo.minute,
        homeScore: Math.max(0, Number(goalsObj.home ?? 0) || 0),
        awayScore: Math.max(0, Number(goalsObj.away ?? 0) || 0),
        popular: statusInfo.status === "LIVE" || statusInfo.status === "HT" || priority <= 12,
        h2hHomeEdge: 0,
        venue: venueName,
        venueCity: venueCity ?? null,
        referee: referee ?? null,
        season: seasonNum ?? null,
        round: round ?? null,
        statistics: parsedStats,
        events: parsedEvents,
        updatedAt: now
      };
      store.fixtures.unshift(nextRecord);
    }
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
    const extIdStr = String(extId);
    const rawEvents = Array.isArray(item.events) ? item.events : [];
    const parsedEvents = rawEvents.length > 0 ? parseHighlightlyEvents(rawEvents, String(homeRaw.id ?? ""), String(homeRaw.name ?? "")) : [];
    const rawStats = Array.isArray(item.statistics) ? item.statistics : [];
    const parsedStats = rawStats.length > 0 ? parseHighlightlyStatistics(rawStats, String(homeRaw.id ?? "")) : [];
    const existing = findMatchingCanonicalFixture(store, {
      provider: "HIGHLIGHTLY",
      externalId: extIdStr,
      homeTeamName: String(homeRaw.name),
      awayTeamName: String(awayRaw.name),
      leagueName,
      countryName,
      kickoffAt
    });
    const statusLong = typeof stateObj?.description === "string" ? stateObj.description : existing?.statusLong ?? null;
    const statusShort = stateInfo.status === "HT" ? "HT" : stateInfo.status === "LIVE" ? minute > 45 ? "2H" : "1H" : stateInfo.status === "FT" ? "FT" : "NS";
    const venueObj = item.venue && typeof item.venue === "object" ? item.venue : null;
    const hlPopular = stateInfo.status === "LIVE" || stateInfo.status === "HT" || /premier league|champions league|la liga|serie a|bundesliga|ligue 1|europa|ghana|world cup|afcon/i.test(
      leagueName
    );
    if (existing) {
      mergeIncomingFixtureSafely(
        existing,
        {
          provider: "HIGHLIGHTLY",
          externalId: extIdStr,
          leagueId: league.id,
          homeTeamId: homeTeam.id,
          awayTeamId: awayTeam.id,
          kickoffAt,
          status: stateInfo.status,
          statusShort,
          statusLong,
          minute,
          homeScore: scores.home,
          awayScore: scores.away,
          popular: hlPopular,
          venue: String(venueObj?.name ?? leagueName),
          venueCity: typeof venueObj?.city === "string" ? venueObj.city : null,
          referee: typeof item.referee === "string" ? item.referee : null,
          season: typeof leagueRaw.season === "number" ? leagueRaw.season : null,
          round: typeof item.round === "string" ? item.round : null,
          statistics: parsedStats,
          events: parsedEvents,
          now
        },
        store
      );
      if (stateInfo.status === "LIVE" || stateInfo.status === "HT") {
        live += 1;
        liveFixtureIds.push(existing.id);
      }
    } else {
      const fixtureId = buildCanonicalFixtureId("HIGHLIGHTLY", extIdStr);
      if (stateInfo.status === "LIVE" || stateInfo.status === "HT") {
        live += 1;
        liveFixtureIds.push(fixtureId);
      }
      const nextRecord = {
        id: fixtureId,
        internalFixtureId: fixtureId,
        externalId: extIdStr,
        highlightlyFixtureId: extIdStr,
        apiFootballFixtureId: null,
        provider: "HIGHLIGHTLY",
        verifiedByProvider: null,
        providerUpdatedAt: now,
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
        popular: hlPopular,
        h2hHomeEdge: 0,
        venue: String(venueObj?.name ?? leagueName),
        venueCity: typeof venueObj?.city === "string" ? venueObj.city : null,
        referee: typeof item.referee === "string" ? item.referee : null,
        season: typeof leagueRaw.season === "number" ? leagueRaw.season : null,
        round: typeof item.round === "string" ? item.round : null,
        statistics: parsedStats,
        events: parsedEvents,
        updatedAt: now
      };
      store.fixtures.unshift(nextRecord);
    }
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
async function fetchHighlightlyLeagues(options) {
  const res = await highlightlyService.request(
    "/leagues",
    {
      countryCode: options?.countryCode,
      leagueName: options?.leagueName,
      limit: HIGHLIGHTLY_MAX_PAGE_LIMIT
    },
    HIGHLIGHTLY_TTL.LEAGUES_AND_TEAMS_MS
  );
  const rows = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.data) ? res.data.data ?? [] : [];
  return {
    data: rows,
    fromCache: res.fromCache,
    stale: res.stale,
    fetchedAt: res.fetchedAt,
    warning: res.warning
  };
}
async function fetchHighlightlyTeams(options) {
  const res = await highlightlyService.request(
    "/teams",
    {
      name: options?.name,
      countryCode: options?.countryCode,
      limit: HIGHLIGHTLY_MAX_PAGE_LIMIT
    },
    HIGHLIGHTLY_TTL.LEAGUES_AND_TEAMS_MS
  );
  const rows = Array.isArray(res.data) ? res.data : Array.isArray(res.data?.data) ? res.data.data ?? [] : [];
  return {
    data: rows,
    fromCache: res.fromCache,
    stale: res.stale,
    fetchedAt: res.fetchedAt,
    warning: res.warning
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
    const tomorrowAccra2 = getAccraDateString(1);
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
          const tomorrowRes = await fetchApiFootballFixturesByDate(tomorrowAccra2, targetStore, {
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
        message: `Synced ${totalImported} API-Football fixtures (${totalLive} live now) for ${todayAccra2} & ${tomorrowAccra2} (Africa/Accra).`,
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
  const tomorrowAccra = getAccraDateString(1);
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
    let totalImported = syncRes.imported;
    let totalLive = syncRes.live;
    if (store) {
      try {
        const tomorrowRes = await fetchHighlightlyFixturesByDate(tomorrowAccra, store, {
          forceRefresh: options?.forceRefresh
        });
        totalImported += tomorrowRes.imported;
      } catch {
      }
      const realFootballCount = store.fixtures.filter(
        (f) => f.category === "FOOTBALL" && (f.provider === "HIGHLIGHTLY" || f.provider === "API_FOOTBALL")
      ).length;
      if (realFootballCount > 0) {
        store.fixtures = store.fixtures.filter(
          (f) => f.category !== "FOOTBALL" || f.provider === "HIGHLIGHTLY" || f.provider === "API_FOOTBALL" || f.provider === "ADMIN_PUBLISHED"
        );
      }
      deduplicateFootballFixturesInStore(store);
      totalLive = store.fixtures.filter(
        (f) => f.category === "FOOTBALL" && (f.provider === "HIGHLIGHTLY" || f.provider === "API_FOOTBALL") && (f.status === "LIVE" || f.status === "HT")
      ).length;
    }
    const result = {
      ok: !syncRes.stale,
      provider,
      status: syncRes.stale ? "ERROR" : "SYNCED",
      message: syncRes.warning ? syncRes.warning : totalImported === 0 ? `Connected to Highlightly (${todayAccra}, Africa/Accra). No scheduled matches for this window.` : `Synced ${totalImported} Highlightly fixtures (${totalLive} live now${syncRes.fromCache ? ", served from cache" : ""}).`,
      fixtureCount: totalImported,
      liveCount: totalLive,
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
var lastUnifiedSyncOutcome = null;
function getLastUnifiedFootballSync() {
  return lastUnifiedSyncOutcome;
}
function isProviderKeyPresent(provider) {
  return provider === "API_FOOTBALL" ? Boolean(readApiFootballKey()) : Boolean(readHighlightlyApiKey());
}
async function syncUnifiedFootballWithFailover(store, options) {
  const requestedMode = options?.providerOverride ?? "UNIFIED";
  const primaryProvider = requestedMode === "API_FOOTBALL" ? "API_FOOTBALL" : requestedMode === "HIGHLIGHTLY" ? "HIGHLIGHTLY" : store.settings.activeFootballProvider === "API_FOOTBALL" && !isProviderKeyPresent("HIGHLIGHTLY") ? "API_FOOTBALL" : "HIGHLIGHTLY";
  const secondaryProvider = primaryProvider === "HIGHLIGHTLY" ? "API_FOOTBALL" : "HIGHLIGHTLY";
  const runDateOrFullSync = async (prov) => {
    const syncedAt = (/* @__PURE__ */ new Date()).toISOString();
    if (options?.requestedDate) {
      try {
        if (prov === "HIGHLIGHTLY") {
          if (!readHighlightlyApiKey()) {
            return {
              ok: false,
              provider: "HIGHLIGHTLY",
              status: "UNCONFIGURED",
              message: "HIGHLIGHTLY_API_KEY is not configured.",
              syncedAt
            };
          }
          const r2 = await fetchHighlightlyFixturesByDate(options.requestedDate, store, {
            forceRefresh: options.forceRefresh
          });
          return {
            ok: !r2.stale,
            provider: "HIGHLIGHTLY",
            status: r2.stale ? "ERROR" : "SYNCED",
            message: r2.warning ?? `Synced ${r2.imported} Highlightly fixture(s) for ${options.requestedDate} (Africa/Accra).`,
            fixtureCount: r2.imported,
            liveCount: r2.live,
            syncedAt: r2.fetchedAt
          };
        }
        if (!readApiFootballKey()) {
          return {
            ok: false,
            provider: "API_FOOTBALL",
            status: "UNCONFIGURED",
            message: "API_FOOTBALL_KEY is not configured.",
            syncedAt
          };
        }
        const r = await fetchApiFootballFixturesByDate(options.requestedDate, store, {
          leagueExternalId: options.leagueExternalId,
          forceRefresh: options.forceRefresh
        });
        return {
          ok: true,
          provider: "API_FOOTBALL",
          status: "SYNCED",
          message: `Synced ${r.imported} API-Football fixture(s) for ${options.requestedDate} (Africa/Accra).`,
          fixtureCount: r.imported,
          liveCount: r.live,
          syncedAt: r.fetchedAt
        };
      } catch (err) {
        return {
          ok: false,
          provider: prov,
          status: "ERROR",
          message: err instanceof Error ? err.message : `Unable to sync ${prov}.`,
          syncedAt
        };
      }
    }
    return syncFootballFixturesFromProvider(prov, store, { forceRefresh: options?.forceRefresh });
  };
  if (requestedMode === "HIGHLIGHTLY" || requestedMode === "API_FOOTBALL") {
    const primaryRes2 = await runDateOrFullSync(requestedMode);
    const duplicatesRemoved2 = deduplicateFootballFixturesInStore(store);
    if (primaryRes2.ok && options?.persistFn) options.persistFn();
    const outcome2 = {
      ok: primaryRes2.ok,
      requestedProvider: requestedMode,
      suppliedBy: requestedMode,
      providerLabel: requestedMode === "HIGHLIGHTLY" ? "Highlightly" : "API-Football",
      failoverActive: false,
      failoverReason: null,
      fromCache: false,
      stale: !primaryRes2.ok,
      lastUpdated: primaryRes2.syncedAt,
      warning: primaryRes2.ok ? null : primaryRes2.message,
      primaryResult: primaryRes2,
      secondaryResult: null,
      duplicatesRemoved: duplicatesRemoved2
    };
    return outcome2;
  }
  const primaryRes = await runDateOrFullSync(primaryProvider);
  let secondaryRes = null;
  let failoverActive = false;
  let failoverReason = null;
  let suppliedBy = primaryProvider;
  if (!primaryRes.ok) {
    failoverReason = primaryRes.message;
    if (isProviderKeyPresent(secondaryProvider)) {
      secondaryRes = await runDateOrFullSync(secondaryProvider);
      if (secondaryRes.ok) {
        failoverActive = true;
        suppliedBy = secondaryProvider;
      } else {
        suppliedBy = "CACHE";
      }
    } else {
      suppliedBy = "CACHE";
    }
  }
  const duplicatesRemoved = deduplicateFootballFixturesInStore(store);
  const overallOk = primaryRes.ok || Boolean(secondaryRes?.ok);
  if (overallOk && options?.persistFn) options.persistFn();
  const effectiveRes = failoverActive && secondaryRes ? secondaryRes : primaryRes;
  const providerLabel = suppliedBy === "HIGHLIGHTLY" ? "Highlightly" : suppliedBy === "API_FOOTBALL" ? failoverActive ? "API-Football (Failover)" : "API-Football" : "Cached Snapshot";
  const outcome = {
    ok: overallOk,
    requestedProvider: "UNIFIED",
    suppliedBy,
    providerLabel,
    failoverActive,
    failoverReason,
    fromCache: suppliedBy === "CACHE",
    stale: !overallOk,
    lastUpdated: effectiveRes.syncedAt,
    warning: overallOk ? failoverActive ? `Primary provider temporarily unavailable; seamlessly displaying verified data from ${secondaryProvider === "API_FOOTBALL" ? "API-Football" : "Highlightly"}.` : null : primaryRes.message,
    primaryResult: primaryRes,
    secondaryResult: secondaryRes,
    duplicatesRemoved
  };
  lastUnifiedSyncOutcome = outcome;
  return outcome;
}
async function maybeAutoSyncActiveFootballProvider(store, persistFn) {
  const primary = store.settings.activeFootballProvider === "API_FOOTBALL" && !isProviderKeyPresent("HIGHLIGHTLY") ? "API_FOOTBALL" : isProviderKeyPresent("HIGHLIGHTLY") ? "HIGHLIGHTLY" : isProviderKeyPresent("API_FOOTBALL") ? "API_FOOTBALL" : "HIGHLIGHTLY";
  if (!isProviderKeyPresent("HIGHLIGHTLY") && !isProviderKeyPresent("API_FOOTBALL")) {
    lastSyncSummary = {
      ok: false,
      provider: "HIGHLIGHTLY",
      status: "UNCONFIGURED",
      message: "HIGHLIGHTLY_API_KEY and API_FOOTBALL_KEY are not configured on this server. Add credentials in Vercel Environment Variables to stream live football matches.",
      syncedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    return;
  }
  const now = Date.now();
  if (now < nextAllowedSyncAtMs[primary]) {
    return;
  }
  if (inFlightSync) {
    await inFlightSync;
    return;
  }
  inFlightSync = syncUnifiedFootballWithFailover(store, { persistFn }).then((outcome) => outcome.failoverActive && outcome.secondaryResult ? outcome.secondaryResult : outcome.primaryResult).finally(() => {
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
  const oddGoalsProb = matrix.filter((x) => (x.h + x.a) % 2 === 1).reduce((s, x) => s + x.p, 0);
  const homeOver15 = matrix.filter((x) => x.h > 1.5).reduce((s, x) => s + x.p, 0);
  const awayOver15 = matrix.filter((x) => x.a > 1.5).reduce((s, x) => s + x.p, 0);
  const lh1 = lambdaHome * 0.44;
  const la1 = lambdaAway * 0.44;
  let fhHome = 0;
  let fhDraw = 0;
  let fhAway = 0;
  let fhOver05 = 0;
  let fhOver15 = 0;
  for (let h = 0; h <= 4; h += 1) {
    const ph1 = poissonPmf(lh1, h);
    for (let a = 0; a <= 4; a += 1) {
      const p1 = ph1 * poissonPmf(la1, a);
      const totalH = isLive && fixture.minute < 45 ? curH + h : h;
      const totalA = isLive && fixture.minute < 45 ? curA + a : a;
      if (totalH > totalA) fhHome += p1;
      else if (totalH === totalA) fhDraw += p1;
      else fhAway += p1;
      if (totalH + totalA > 0.5) fhOver05 += p1;
      if (totalH + totalA > 1.5) fhOver15 += p1;
    }
  }
  const fhTotal = fhHome + fhDraw + fhAway || 1;
  const nFhHome = fhHome / fhTotal;
  const nFhDraw = fhDraw / fhTotal;
  const nFhAway = fhAway / fhTotal;
  const lh2 = lambdaHome * 0.56;
  const la2 = lambdaAway * 0.56;
  const shMatrix = [];
  for (let h = 0; h <= 4; h += 1) {
    const ph2 = poissonPmf(lh2, h);
    for (let a = 0; a <= 4; a += 1) {
      shMatrix.push({ h, a, p: ph2 * poissonPmf(la2, a) });
    }
  }
  const htFtProbs = {
    "1/1": 0,
    "1/X": 0,
    "1/2": 0,
    "X/1": 0,
    "X/X": 0,
    "X/2": 0,
    "2/1": 0,
    "2/X": 0,
    "2/2": 0
  };
  for (let h1 = 0; h1 <= 3; h1 += 1) {
    const ph1 = poissonPmf(lh1, h1);
    for (let a1 = 0; a1 <= 3; a1 += 1) {
      const p1 = ph1 * poissonPmf(la1, a1);
      const htCode = h1 > a1 ? "1" : h1 === a1 ? "X" : "2";
      for (const sh of shMatrix) {
        const ftH = h1 + sh.h;
        const ftA = a1 + sh.a;
        const ftCode = ftH > ftA ? "1" : ftH === ftA ? "X" : "2";
        htFtProbs[`${htCode}/${ftCode}`] += p1 * sh.p;
      }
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
  const dnbDenom = Math.max(nHome + nAway, 0.04);
  pushMarket("DRAW_NO_BET", [
    { selectionKey: "HOME", selectionLabel: `${home.shortName} (DNB)`, prob: clamp(nHome / dnbDenom, 0.05, 0.95) },
    { selectionKey: "AWAY", selectionLabel: `${away.shortName} (DNB)`, prob: clamp(nAway / dnbDenom, 0.05, 0.95) }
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
  const pO35 = clamp(overProb(3.5), 0.02, 0.94);
  pushMarket("OU_3_5", [
    { selectionKey: "OVER", selectionLabel: "Over 3.5", prob: pO35 },
    { selectionKey: "UNDER", selectionLabel: "Under 3.5", prob: 1 - pO35 }
  ]);
  const pO45 = clamp(overProb(4.5), 0.02, 0.92);
  pushMarket("OU_4_5", [
    { selectionKey: "OVER", selectionLabel: "Over 4.5", prob: pO45 },
    { selectionKey: "UNDER", selectionLabel: "Under 4.5", prob: 1 - pO45 }
  ]);
  const pBtts = clamp(bttsYes, 0.02, 0.95);
  pushMarket("BTTS", [
    { selectionKey: "YES", selectionLabel: "Yes (GG)", prob: pBtts },
    { selectionKey: "NO", selectionLabel: "No (NG)", prob: 1 - pBtts }
  ]);
  const homeAndBtts = matrix.filter((x) => x.h > x.a && x.h > 0 && x.a > 0).reduce((s, x) => s + x.p, 0);
  const drawAndBtts = matrix.filter((x) => x.h === x.a && x.h > 0 && x.a > 0).reduce((s, x) => s + x.p, 0);
  const awayAndBtts = matrix.filter((x) => x.h < x.a && x.h > 0 && x.a > 0).reduce((s, x) => s + x.p, 0);
  const homeAndNg = matrix.filter((x) => x.h > x.a && (x.h === 0 || x.a === 0)).reduce((s, x) => s + x.p, 0);
  const drawAndNg = matrix.filter((x) => x.h === x.a && x.h === 0 && x.a === 0).reduce((s, x) => s + x.p, 0);
  const awayAndNg = matrix.filter((x) => x.h < x.a && (x.h === 0 || x.a === 0)).reduce((s, x) => s + x.p, 0);
  pushMarket("BTTS_AND_WIN", [
    { selectionKey: "HOME_YES", selectionLabel: `${home.shortName} & GG`, prob: clamp(homeAndBtts, 0.015, 0.7) },
    { selectionKey: "DRAW_YES", selectionLabel: "Draw & GG", prob: clamp(drawAndBtts, 0.015, 0.5) },
    { selectionKey: "AWAY_YES", selectionLabel: `${away.shortName} & GG`, prob: clamp(awayAndBtts, 0.015, 0.7) },
    { selectionKey: "HOME_NO", selectionLabel: `${home.shortName} & NG`, prob: clamp(homeAndNg, 0.015, 0.7) },
    { selectionKey: "DRAW_NO", selectionLabel: "Draw & NG (0-0)", prob: clamp(drawAndNg, 0.015, 0.45) },
    { selectionKey: "AWAY_NO", selectionLabel: `${away.shortName} & NG`, prob: clamp(awayAndNg, 0.015, 0.7) }
  ]);
  const pOdd = clamp(oddGoalsProb, 0.25, 0.75);
  pushMarket("ODD_EVEN", [
    { selectionKey: "ODD", selectionLabel: "Odd Goals", prob: pOdd },
    { selectionKey: "EVEN", selectionLabel: "Even Goals", prob: 1 - pOdd }
  ]);
  if (!isLive || fixture.minute < 44) {
    pushMarket("FIRST_HALF_1X2", [
      { selectionKey: "HOME", selectionLabel: `1H \xB7 ${home.shortName}`, prob: clamp(nFhHome, 0.04, 0.85) },
      { selectionKey: "DRAW", selectionLabel: "1H \xB7 Draw", prob: clamp(nFhDraw, 0.06, 0.85) },
      { selectionKey: "AWAY", selectionLabel: `1H \xB7 ${away.shortName}`, prob: clamp(nFhAway, 0.04, 0.85) }
    ]);
    const pFh05 = clamp(fhOver05, 0.04, 0.94);
    pushMarket("FIRST_HALF_OU_0_5", [
      { selectionKey: "OVER", selectionLabel: "1H Over 0.5", prob: pFh05 },
      { selectionKey: "UNDER", selectionLabel: "1H Under 0.5", prob: 1 - pFh05 }
    ]);
    const pFh15 = clamp(fhOver15, 0.03, 0.92);
    pushMarket("FIRST_HALF_OU_1_5", [
      { selectionKey: "OVER", selectionLabel: "1H Over 1.5", prob: pFh15 },
      { selectionKey: "UNDER", selectionLabel: "1H Under 1.5", prob: 1 - pFh15 }
    ]);
  }
  pushMarket("HT_FT", [
    { selectionKey: "1/1", selectionLabel: `${home.shortName}/${home.shortName}`, prob: clamp(htFtProbs["1/1"], 0.015, 0.65) },
    { selectionKey: "1/X", selectionLabel: `${home.shortName}/Draw`, prob: clamp(htFtProbs["1/X"], 0.01, 0.3) },
    { selectionKey: "1/2", selectionLabel: `${home.shortName}/${away.shortName}`, prob: clamp(htFtProbs["1/2"], 8e-3, 0.25) },
    { selectionKey: "X/1", selectionLabel: `Draw/${home.shortName}`, prob: clamp(htFtProbs["X/1"], 0.015, 0.45) },
    { selectionKey: "X/X", selectionLabel: "Draw/Draw", prob: clamp(htFtProbs["X/X"], 0.015, 0.45) },
    { selectionKey: "X/2", selectionLabel: `Draw/${away.shortName}`, prob: clamp(htFtProbs["X/2"], 0.015, 0.45) },
    { selectionKey: "2/1", selectionLabel: `${away.shortName}/${home.shortName}`, prob: clamp(htFtProbs["2/1"], 8e-3, 0.25) },
    { selectionKey: "2/X", selectionLabel: `${away.shortName}/Draw`, prob: clamp(htFtProbs["2/X"], 0.01, 0.3) },
    { selectionKey: "2/2", selectionLabel: `${away.shortName}/${away.shortName}`, prob: clamp(htFtProbs["2/2"], 0.015, 0.65) }
  ]);
  const pHomeO15 = clamp(homeOver15, 0.03, 0.94);
  pushMarket("HOME_TEAM_OU_1_5", [
    { selectionKey: "OVER", selectionLabel: `${home.shortName} Over 1.5`, prob: pHomeO15 },
    { selectionKey: "UNDER", selectionLabel: `${home.shortName} Under 1.5`, prob: 1 - pHomeO15 }
  ]);
  const pAwayO15 = clamp(awayOver15, 0.03, 0.94);
  pushMarket("AWAY_TEAM_OU_1_5", [
    { selectionKey: "OVER", selectionLabel: `${away.shortName} Over 1.5`, prob: pAwayO15 },
    { selectionKey: "UNDER", selectionLabel: `${away.shortName} Under 1.5`, prob: 1 - pAwayO15 }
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
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [1, 1],
    [2, 1],
    [3, 1],
    [2, 2],
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [1, 3],
    [3, 2],
    [2, 3],
    [3, 3]
  ];
  const scoreRaw = scorePairs.map(([h, a]) => {
    const targetH = Math.max(h, curH);
    const targetA = Math.max(a, curA);
    const p = matrix.find((m) => m.h === targetH && m.a === targetA)?.p ?? 0.012;
    return {
      selectionKey: `${targetH}-${targetA}`,
      selectionLabel: `${targetH} - ${targetA}`,
      prob: clamp(p, 8e-3, 0.45)
    };
  });
  const dedupedScores = Array.from(
    new Map(scoreRaw.map((item) => [item.selectionKey, item])).values()
  );
  pushMarket("CORRECT_SCORE", dedupedScores);
  return { expectedGoals: expected, markets: markets2 };
}

// server/virtualEngine.ts
var VIRTUAL_GAMES_PER_ROUND = 50;
var VIRTUAL_ROUND_MINUTES = 90;
var VIRTUAL_ROUND_DURATION_MS = VIRTUAL_ROUND_MINUTES * 6e4;
var ROUND_EPOCH_OFFSET = 32e4;
var VIRTUAL_LEAGUES = [
  {
    id: "vfl-premier",
    provider: "CATALOG",
    name: "Strike Virtual Premier",
    country: "Ghana Virtual",
    category: "VIRTUAL",
    badgeCode: "SVP",
    accentColor: "#E41827",
    priority: 1
  },
  {
    id: "vfl-euro",
    provider: "CATALOG",
    name: "Euro Virtual Super League",
    country: "Europe Virtual",
    category: "VIRTUAL",
    badgeCode: "EVS",
    accentColor: "#2563EB",
    priority: 2
  },
  {
    id: "vfl-afro",
    provider: "CATALOG",
    name: "Afro Virtual Champions",
    country: "Africa Virtual",
    category: "VIRTUAL",
    badgeCode: "AVC",
    accentColor: "#0D9737",
    priority: 3
  },
  {
    id: "vfl-americas",
    provider: "CATALOG",
    name: "Americas Virtual Cup",
    country: "Americas Virtual",
    category: "VIRTUAL",
    badgeCode: "AMV",
    accentColor: "#D97706",
    priority: 4
  },
  {
    id: "vfl-asia",
    provider: "CATALOG",
    name: "Asia-Pacific Virtual Pro",
    country: "Asia Virtual",
    category: "VIRTUAL",
    badgeCode: "APV",
    accentColor: "#7C3AED",
    priority: 5
  }
];
var VIRTUAL_CLUB_SEEDS = [
  // Division 1: Strike Virtual Premier (20 unique clubs -> 10 games)
  { id: "vt_001", divisionId: "vfl-premier", name: "Accra Titans FC", shortName: "ACT", country: "Ghana Virtual", stadium: "Osu Arena", primaryColor: "#DC2626", secondaryColor: "#111827", rating: 1710, avgGoalsScored: 1.92, avgGoalsConceded: 1.02, recentForm: "WWDWW" },
  { id: "vt_002", divisionId: "vfl-premier", name: "Kumasi Royals", shortName: "KMR", country: "Ghana Virtual", stadium: "Ashanti Bowl", primaryColor: "#B91C1C", secondaryColor: "#FACC15", rating: 1695, avgGoalsScored: 1.85, avgGoalsConceded: 1.08, recentForm: "WDWWL" },
  { id: "vt_003", divisionId: "vfl-premier", name: "Takoradi Harbor", shortName: "TKH", country: "Ghana Virtual", stadium: "West Port Park", primaryColor: "#0284C7", secondaryColor: "#F8FAFC", rating: 1640, avgGoalsScored: 1.64, avgGoalsConceded: 1.15, recentForm: "WLDWW" },
  { id: "vt_004", divisionId: "vfl-premier", name: "Tamale Falcons", shortName: "TMF", country: "Ghana Virtual", stadium: "Savanna Field", primaryColor: "#16A34A", secondaryColor: "#111827", rating: 1625, avgGoalsScored: 1.58, avgGoalsConceded: 1.18, recentForm: "DWWLD" },
  { id: "vt_005", divisionId: "vfl-premier", name: "Tema Anchors", shortName: "TMA", country: "Ghana Virtual", stadium: "Meridian Stadium", primaryColor: "#1D4ED8", secondaryColor: "#EAB308", rating: 1655, avgGoalsScored: 1.71, avgGoalsConceded: 1.11, recentForm: "WWLDW" },
  { id: "vt_006", divisionId: "vfl-premier", name: "Cape Coast Mariners", shortName: "CCM", country: "Ghana Virtual", stadium: "Castle Grounds", primaryColor: "#0EA5E9", secondaryColor: "#0F172A", rating: 1612, avgGoalsScored: 1.52, avgGoalsConceded: 1.24, recentForm: "LWWDL" },
  { id: "vt_007", divisionId: "vfl-premier", name: "Sunyani Strikers", shortName: "SNS", country: "Ghana Virtual", stadium: "Bono Dome", primaryColor: "#EA580C", secondaryColor: "#FFFFFF", rating: 1600, avgGoalsScored: 1.66, avgGoalsConceded: 1.32, recentForm: "WLLWW" },
  { id: "vt_008", divisionId: "vfl-premier", name: "Ho Thunder SC", shortName: "HOT", country: "Ghana Virtual", stadium: "Volta Ridge Park", primaryColor: "#7C3AED", secondaryColor: "#FDE047", rating: 1588, avgGoalsScored: 1.49, avgGoalsConceded: 1.27, recentForm: "DLWDW" },
  { id: "vt_009", divisionId: "vfl-premier", name: "Obuasi Goldstars", shortName: "OBG", country: "Ghana Virtual", stadium: "Gold Reef Arena", primaryColor: "#CA8A04", secondaryColor: "#18181B", rating: 1672, avgGoalsScored: 1.79, avgGoalsConceded: 1.06, recentForm: "WWWDL" },
  { id: "vt_010", divisionId: "vfl-premier", name: "Koforidua Kings", shortName: "KFK", country: "Ghana Virtual", stadium: "Eastern Crown Park", primaryColor: "#991B1B", secondaryColor: "#F8FAFC", rating: 1618, avgGoalsScored: 1.56, avgGoalsConceded: 1.19, recentForm: "WDLWD" },
  { id: "vt_011", divisionId: "vfl-premier", name: "Bolga Savanna", shortName: "BLG", country: "Ghana Virtual", stadium: "Upper East Pitch", primaryColor: "#D97706", secondaryColor: "#0F172A", rating: 1560, avgGoalsScored: 1.38, avgGoalsConceded: 1.36, recentForm: "LDLWD" },
  { id: "vt_012", divisionId: "vfl-premier", name: "Wa Frontier FC", shortName: "WAF", country: "Ghana Virtual", stadium: "Northern Gate Stadium", primaryColor: "#15803D", secondaryColor: "#F8FAFC", rating: 1574, avgGoalsScored: 1.44, avgGoalsConceded: 1.29, recentForm: "DDWLW" },
  { id: "vt_013", divisionId: "vfl-premier", name: "Techiman Arrows", shortName: "TCA", country: "Ghana Virtual", stadium: "Market Square Park", primaryColor: "#E11D48", secondaryColor: "#FFFFFF", rating: 1592, avgGoalsScored: 1.61, avgGoalsConceded: 1.34, recentForm: "WLWDL" },
  { id: "vt_014", divisionId: "vfl-premier", name: "Nkawkaw Ridge", shortName: "NKR", country: "Ghana Virtual", stadium: "Kwahu Heights", primaryColor: "#059669", secondaryColor: "#FACC15", rating: 1554, avgGoalsScored: 1.35, avgGoalsConceded: 1.41, recentForm: "LLDWW" },
  { id: "vt_015", divisionId: "vfl-premier", name: "Swedru Blazers", shortName: "SWB", country: "Ghana Virtual", stadium: "Central Fire Arena", primaryColor: "#F97316", secondaryColor: "#111827", rating: 1605, avgGoalsScored: 1.68, avgGoalsConceded: 1.3, recentForm: "WDWLL" },
  { id: "vt_016", divisionId: "vfl-premier", name: "Winneba Tides", shortName: "WNT", country: "Ghana Virtual", stadium: "Atlantic Breeze Park", primaryColor: "#0369A1", secondaryColor: "#FFFFFF", rating: 1580, avgGoalsScored: 1.47, avgGoalsConceded: 1.25, recentForm: "DWLDD" },
  { id: "vt_017", divisionId: "vfl-premier", name: "Elmina Bastion", shortName: "ELB", country: "Ghana Virtual", stadium: "Fortress Field", primaryColor: "#334155", secondaryColor: "#F59E0B", rating: 1630, avgGoalsScored: 1.54, avgGoalsConceded: 1.09, recentForm: "WDDWW" },
  { id: "vt_018", divisionId: "vfl-premier", name: "Berekum Crown", shortName: "BKC", country: "Ghana Virtual", stadium: "Golden City Grounds", primaryColor: "#EAB308", secondaryColor: "#1E293B", rating: 1648, avgGoalsScored: 1.74, avgGoalsConceded: 1.16, recentForm: "WWLWD" },
  { id: "vt_019", divisionId: "vfl-premier", name: "Tarkwa Miners", shortName: "TKM", country: "Ghana Virtual", stadium: "Deep Shaft Stadium", primaryColor: "#4338CA", secondaryColor: "#FACC15", rating: 1662, avgGoalsScored: 1.77, avgGoalsConceded: 1.12, recentForm: "WDWWW" },
  { id: "vt_020", divisionId: "vfl-premier", name: "Axim Storm SC", shortName: "AXS", country: "Ghana Virtual", stadium: "Coastline Arena", primaryColor: "#0D9488", secondaryColor: "#FFFFFF", rating: 1568, avgGoalsScored: 1.43, avgGoalsConceded: 1.38, recentForm: "LWDLL" },
  // Division 2: Euro Virtual Super League (20 unique clubs -> 10 games)
  { id: "vt_021", divisionId: "vfl-euro", name: "Nordic Wolves", shortName: "NWF", country: "Europe Virtual", stadium: "Fjord Dome", primaryColor: "#1E40AF", secondaryColor: "#F8FAFC", rating: 1840, avgGoalsScored: 2.08, avgGoalsConceded: 0.98, recentForm: "WWWDW" },
  { id: "vt_022", divisionId: "vfl-euro", name: "Alps United", shortName: "ALU", country: "Europe Virtual", stadium: "Glacier Arena", primaryColor: "#DC2626", secondaryColor: "#FFFFFF", rating: 1815, avgGoalsScored: 1.94, avgGoalsConceded: 1.04, recentForm: "WWDWL" },
  { id: "vt_023", divisionId: "vfl-euro", name: "Iberia Solaris", shortName: "IBS", country: "Europe Virtual", stadium: "Estadio Sol", primaryColor: "#EA580C", secondaryColor: "#18181B", rating: 1865, avgGoalsScored: 2.21, avgGoalsConceded: 0.96, recentForm: "WWWWW" },
  { id: "vt_024", divisionId: "vfl-euro", name: "Rhine Athletic", shortName: "RHA", country: "Europe Virtual", stadium: "Riverbank Park", primaryColor: "#B91C1C", secondaryColor: "#FACC15", rating: 1825, avgGoalsScored: 2.02, avgGoalsConceded: 1.09, recentForm: "WDWWL" },
  { id: "vt_025", divisionId: "vfl-euro", name: "Thames Vanguard", shortName: "THV", country: "Europe Virtual", stadium: "Crown Wharf Arena", primaryColor: "#1D4ED8", secondaryColor: "#FFFFFF", rating: 1852, avgGoalsScored: 2.15, avgGoalsConceded: 0.94, recentForm: "WWWDL" },
  { id: "vt_026", divisionId: "vfl-euro", name: "Venice Gondolas", shortName: "VNG", country: "Europe Virtual", stadium: "Lagoon Stadium", primaryColor: "#0F766E", secondaryColor: "#F59E0B", rating: 1765, avgGoalsScored: 1.72, avgGoalsConceded: 1.18, recentForm: "DWLWW" },
  { id: "vt_027", divisionId: "vfl-euro", name: "Balkan Eagles", shortName: "BKE", country: "Europe Virtual", stadium: "Iron Peak Arena", primaryColor: "#991B1B", secondaryColor: "#09090B", rating: 1780, avgGoalsScored: 1.81, avgGoalsConceded: 1.16, recentForm: "WLWDW" },
  { id: "vt_028", divisionId: "vfl-euro", name: "Celtic Crest", shortName: "CLC", country: "Europe Virtual", stadium: "Emerald Park", primaryColor: "#15803D", secondaryColor: "#FFFFFF", rating: 1795, avgGoalsScored: 1.89, avgGoalsConceded: 1.12, recentForm: "WWDLD" },
  { id: "vt_029", divisionId: "vfl-euro", name: "Valletta Knights", shortName: "VLK", country: "Europe Virtual", stadium: "Grand Harbor Ground", primaryColor: "#BE123C", secondaryColor: "#F8FAFC", rating: 1715, avgGoalsScored: 1.54, avgGoalsConceded: 1.29, recentForm: "LDLWW" },
  { id: "vt_030", divisionId: "vfl-euro", name: "Danube Sporting", shortName: "DNS", country: "Europe Virtual", stadium: "Bridge Arena", primaryColor: "#0284C7", secondaryColor: "#0F172A", rating: 1772, avgGoalsScored: 1.76, avgGoalsConceded: 1.15, recentForm: "DWWDL" },
  { id: "vt_031", divisionId: "vfl-euro", name: "Pyrenees FC", shortName: "PYR", country: "Europe Virtual", stadium: "Summit Field", primaryColor: "#7C2D12", secondaryColor: "#FACC15", rating: 1758, avgGoalsScored: 1.69, avgGoalsConceded: 1.21, recentForm: "LWDWW" },
  { id: "vt_032", divisionId: "vfl-euro", name: "Baltic Rovers", shortName: "BLR", country: "Europe Virtual", stadium: "Amber Coast Park", primaryColor: "#0369A1", secondaryColor: "#FDE047", rating: 1732, avgGoalsScored: 1.61, avgGoalsConceded: 1.27, recentForm: "WLLDW" },
  { id: "vt_033", divisionId: "vfl-euro", name: "Adriatic Wave", shortName: "ADW", country: "Europe Virtual", stadium: "Blue Coast Stadium", primaryColor: "#0EA5E9", secondaryColor: "#FFFFFF", rating: 1748, avgGoalsScored: 1.67, avgGoalsConceded: 1.22, recentForm: "DDWLW" },
  { id: "vt_034", divisionId: "vfl-euro", name: "Flanders Lions", shortName: "FLL", country: "Europe Virtual", stadium: "Guildhall Arena", primaryColor: "#CA8A04", secondaryColor: "#111827", rating: 1804, avgGoalsScored: 1.91, avgGoalsConceded: 1.11, recentForm: "WDWWD" },
  { id: "vt_035", divisionId: "vfl-euro", name: "Bohemia Stars", shortName: "BHS", country: "Europe Virtual", stadium: "Old Town Grounds", primaryColor: "#DC2626", secondaryColor: "#1E3A8A", rating: 1788, avgGoalsScored: 1.83, avgGoalsConceded: 1.14, recentForm: "WWLDW" },
  { id: "vt_036", divisionId: "vfl-euro", name: "Lombardy Red", shortName: "LMR", country: "Europe Virtual", stadium: "San Pietro Arena", primaryColor: "#B91C1C", secondaryColor: "#111827", rating: 1836, avgGoalsScored: 2.05, avgGoalsConceded: 0.99, recentForm: "WWDWW" },
  { id: "vt_037", divisionId: "vfl-euro", name: "Catalan Horizon", shortName: "CTH", country: "Europe Virtual", stadium: "Estadi Blau", primaryColor: "#1E3A8A", secondaryColor: "#DC2626", rating: 1858, avgGoalsScored: 2.24, avgGoalsConceded: 1.03, recentForm: "WWLWW" },
  { id: "vt_038", divisionId: "vfl-euro", name: "Lisbon Mariners", shortName: "LSM", country: "Europe Virtual", stadium: "Tagus Stadium", primaryColor: "#16A34A", secondaryColor: "#F8FAFC", rating: 1810, avgGoalsScored: 1.96, avgGoalsConceded: 1.07, recentForm: "WDWWW" },
  { id: "vt_039", divisionId: "vfl-euro", name: "Helvetia Peak", shortName: "HVP", country: "Europe Virtual", stadium: "Alpine Bowl", primaryColor: "#EF4444", secondaryColor: "#FFFFFF", rating: 1740, avgGoalsScored: 1.63, avgGoalsConceded: 1.24, recentForm: "LDWDL" },
  { id: "vt_040", divisionId: "vfl-euro", name: "Athens Olympians", shortName: "ATO", country: "Europe Virtual", stadium: "Aegean Park", primaryColor: "#2563EB", secondaryColor: "#FFFFFF", rating: 1790, avgGoalsScored: 1.86, avgGoalsConceded: 1.13, recentForm: "WLDWW" },
  // Division 3: Afro Virtual Champions (20 unique clubs -> 10 games)
  { id: "vt_041", divisionId: "vfl-afro", name: "Sahara Nomads", shortName: "SHN", country: "Africa Virtual", stadium: "Dune Fortress", primaryColor: "#D97706", secondaryColor: "#18181B", rating: 1690, avgGoalsScored: 1.78, avgGoalsConceded: 1.08, recentForm: "WWDWL" },
  { id: "vt_042", divisionId: "vfl-afro", name: "Nile Pharaohs", shortName: "NLP", country: "Africa Virtual", stadium: "Delta Stadium", primaryColor: "#DC2626", secondaryColor: "#FACC15", rating: 1745, avgGoalsScored: 1.98, avgGoalsConceded: 0.96, recentForm: "WWWWW" },
  { id: "vt_043", divisionId: "vfl-afro", name: "Lagos Lagoon FC", shortName: "LGL", country: "Africa Virtual", stadium: "Victoria Island Park", primaryColor: "#16A34A", secondaryColor: "#FFFFFF", rating: 1720, avgGoalsScored: 1.91, avgGoalsConceded: 1.09, recentForm: "WDWWL" },
  { id: "vt_044", divisionId: "vfl-afro", name: "Nairobi Highlands", shortName: "NRH", country: "Africa Virtual", stadium: "Rift Valley Arena", primaryColor: "#B91C1C", secondaryColor: "#16A34A", rating: 1660, avgGoalsScored: 1.65, avgGoalsConceded: 1.18, recentForm: "WLDWW" },
  { id: "vt_045", divisionId: "vfl-afro", name: "Kigali Hills", shortName: "KGH", country: "Africa Virtual", stadium: "Thousand Hills Field", primaryColor: "#0284C7", secondaryColor: "#FACC15", rating: 1642, avgGoalsScored: 1.59, avgGoalsConceded: 1.21, recentForm: "DWWLD" },
  { id: "vt_046", divisionId: "vfl-afro", name: "Dakar Lions", shortName: "DKL", country: "Africa Virtual", stadium: "Teranga Bowl", primaryColor: "#15803D", secondaryColor: "#EAB308", rating: 1730, avgGoalsScored: 1.93, avgGoalsConceded: 1.01, recentForm: "WWWDL" },
  { id: "vt_047", divisionId: "vfl-afro", name: "Abidjan Ivory", shortName: "ABI", country: "Africa Virtual", stadium: "Ebrie Arena", primaryColor: "#EA580C", secondaryColor: "#16A34A", rating: 1715, avgGoalsScored: 1.87, avgGoalsConceded: 1.06, recentForm: "WWDWD" },
  { id: "vt_048", divisionId: "vfl-afro", name: "Kano Pillars V", shortName: "KPV", country: "Africa Virtual", stadium: "Sahel Park", primaryColor: "#CA8A04", secondaryColor: "#0F172A", rating: 1655, avgGoalsScored: 1.68, avgGoalsConceded: 1.22, recentForm: "WLWDL" },
  { id: "vt_049", divisionId: "vfl-afro", name: "Lusaka Copper", shortName: "LSC", country: "Africa Virtual", stadium: "Copperbelt Dome", primaryColor: "#C2410C", secondaryColor: "#FFFFFF", rating: 1648, avgGoalsScored: 1.62, avgGoalsConceded: 1.19, recentForm: "DDWLW" },
  { id: "vt_050", divisionId: "vfl-afro", name: "Harare Dynamos V", shortName: "HDV", country: "Africa Virtual", stadium: "Sunshine Grounds", primaryColor: "#1D4ED8", secondaryColor: "#FFFFFF", rating: 1632, avgGoalsScored: 1.56, avgGoalsConceded: 1.25, recentForm: "LWWDL" },
  { id: "vt_051", divisionId: "vfl-afro", name: "Kampala Cranes V", shortName: "KCV", country: "Africa Virtual", stadium: "Lakefront Arena", primaryColor: "#DC2626", secondaryColor: "#FDE047", rating: 1638, avgGoalsScored: 1.58, avgGoalsConceded: 1.23, recentForm: "DLWDW" },
  { id: "vt_052", divisionId: "vfl-afro", name: "Casablanca Atlas", shortName: "CBA", country: "Africa Virtual", stadium: "Atlas Peak Stadium", primaryColor: "#991B1B", secondaryColor: "#15803D", rating: 1752, avgGoalsScored: 2.01, avgGoalsConceded: 0.94, recentForm: "WWDWW" },
  { id: "vt_053", divisionId: "vfl-afro", name: "Tunis Carthage", shortName: "TNC", country: "Africa Virtual", stadium: "Mediterranean Bowl", primaryColor: "#E11D48", secondaryColor: "#FFFFFF", rating: 1725, avgGoalsScored: 1.88, avgGoalsConceded: 1.02, recentForm: "WWLDW" },
  { id: "vt_054", divisionId: "vfl-afro", name: "Algiers Crescent", shortName: "ALC", country: "Africa Virtual", stadium: "Casbah Field", primaryColor: "#059669", secondaryColor: "#FFFFFF", rating: 1710, avgGoalsScored: 1.84, avgGoalsConceded: 1.05, recentForm: "WDWWD" },
  { id: "vt_055", divisionId: "vfl-afro", name: "Maputo Coast", shortName: "MPC", country: "Africa Virtual", stadium: "Indian Bay Park", primaryColor: "#0D9488", secondaryColor: "#FACC15", rating: 1610, avgGoalsScored: 1.49, avgGoalsConceded: 1.31, recentForm: "LWDLL" },
  { id: "vt_056", divisionId: "vfl-afro", name: "Windhoek Desert", shortName: "WHD", country: "Africa Virtual", stadium: "Namib Arena", primaryColor: "#1E40AF", secondaryColor: "#DC2626", rating: 1598, avgGoalsScored: 1.45, avgGoalsConceded: 1.34, recentForm: "LLDWW" },
  { id: "vt_057", divisionId: "vfl-afro", name: "Gaborone Diamonds", shortName: "GBD", country: "Africa Virtual", stadium: "Kalahari Grounds", primaryColor: "#38BDF8", secondaryColor: "#111827", rating: 1622, avgGoalsScored: 1.53, avgGoalsConceded: 1.26, recentForm: "DWLDD" },
  { id: "vt_058", divisionId: "vfl-afro", name: "Bamako Eagles V", shortName: "BMV", country: "Africa Virtual", stadium: "Niger Bend Park", primaryColor: "#16A34A", secondaryColor: "#DC2626", rating: 1678, avgGoalsScored: 1.74, avgGoalsConceded: 1.13, recentForm: "WWDLD" },
  { id: "vt_059", divisionId: "vfl-afro", name: "Conakry Rapids", shortName: "CNR", country: "Africa Virtual", stadium: "Kaloum Stadium", primaryColor: "#EF4444", secondaryColor: "#FACC15", rating: 1650, avgGoalsScored: 1.66, avgGoalsConceded: 1.2, recentForm: "WLWLD" },
  { id: "vt_060", divisionId: "vfl-afro", name: "Freetown Harbor", shortName: "FTH", country: "Africa Virtual", stadium: "Peninsula Pitch", primaryColor: "#0284C7", secondaryColor: "#16A34A", rating: 1618, avgGoalsScored: 1.52, avgGoalsConceded: 1.28, recentForm: "LDLWD" },
  // Division 4: Americas Virtual Cup (20 unique clubs -> 10 games)
  { id: "vt_061", divisionId: "vfl-americas", name: "Rio Samba FC", shortName: "RSB", country: "Americas Virtual", stadium: "Copacabana Bowl", primaryColor: "#FACC15", secondaryColor: "#15803D", rating: 1830, avgGoalsScored: 2.16, avgGoalsConceded: 1.04, recentForm: "WWWDW" },
  { id: "vt_062", divisionId: "vfl-americas", name: "Andes Condors", shortName: "ANC", country: "Americas Virtual", stadium: "Highland Sky Park", primaryColor: "#1D4ED8", secondaryColor: "#F8FAFC", rating: 1768, avgGoalsScored: 1.79, avgGoalsConceded: 1.14, recentForm: "WDWWL" },
  { id: "vt_063", divisionId: "vfl-americas", name: "Pampas Gauchos", shortName: "PMG", country: "Americas Virtual", stadium: "Estadio Plata", primaryColor: "#38BDF8", secondaryColor: "#FFFFFF", rating: 1820, avgGoalsScored: 2.09, avgGoalsConceded: 1.01, recentForm: "WWDWW" },
  { id: "vt_064", divisionId: "vfl-americas", name: "Aztec Eagles", shortName: "AZE", country: "Americas Virtual", stadium: "Sol Valley Stadium", primaryColor: "#15803D", secondaryColor: "#DC2626", rating: 1785, avgGoalsScored: 1.88, avgGoalsConceded: 1.12, recentForm: "WWLDW" },
  { id: "vt_065", divisionId: "vfl-americas", name: "Pacific Clippers", shortName: "PCC", country: "Americas Virtual", stadium: "Sunset Pier Arena", primaryColor: "#0EA5E9", secondaryColor: "#0F172A", rating: 1742, avgGoalsScored: 1.72, avgGoalsConceded: 1.21, recentForm: "WLDWW" },
  { id: "vt_066", divisionId: "vfl-americas", name: "Bayou Pelicans", shortName: "BYP", country: "Americas Virtual", stadium: "Delta Crescent Dome", primaryColor: "#7C3AED", secondaryColor: "#FACC15", rating: 1712, avgGoalsScored: 1.61, avgGoalsConceded: 1.26, recentForm: "DWLWD" },
  { id: "vt_067", divisionId: "vfl-americas", name: "Cascadia Pines", shortName: "CSP", country: "Americas Virtual", stadium: "Evergreen Field", primaryColor: "#059669", secondaryColor: "#09090B", rating: 1756, avgGoalsScored: 1.75, avgGoalsConceded: 1.16, recentForm: "WDWLD" },
  { id: "vt_068", divisionId: "vfl-americas", name: "Patagonia Frost", shortName: "PTF", country: "Americas Virtual", stadium: "South Wind Arena", primaryColor: "#0369A1", secondaryColor: "#E2E8F0", rating: 1724, avgGoalsScored: 1.64, avgGoalsConceded: 1.2, recentForm: "DDWLW" },
  { id: "vt_069", divisionId: "vfl-americas", name: "Caribe Hurricanes", shortName: "CBH", country: "Americas Virtual", stadium: "Coral Reef Park", primaryColor: "#0D9488", secondaryColor: "#F97316", rating: 1698, avgGoalsScored: 1.69, avgGoalsConceded: 1.34, recentForm: "WLLWW" },
  { id: "vt_070", divisionId: "vfl-americas", name: "Bogota Emerald", shortName: "BGE", country: "Americas Virtual", stadium: "Altiplano Stadium", primaryColor: "#16A34A", secondaryColor: "#FACC15", rating: 1775, avgGoalsScored: 1.84, avgGoalsConceded: 1.13, recentForm: "WWWDL" },
  { id: "vt_071", divisionId: "vfl-americas", name: "Lima Inca FC", shortName: "LMI", country: "Americas Virtual", stadium: "Pacific Rim Park", primaryColor: "#DC2626", secondaryColor: "#FFFFFF", rating: 1735, avgGoalsScored: 1.67, avgGoalsConceded: 1.19, recentForm: "LWWDL" },
  { id: "vt_072", divisionId: "vfl-americas", name: "Santiago Peaks", shortName: "STP", country: "Americas Virtual", stadium: "Cordillera Dome", primaryColor: "#B91C1C", secondaryColor: "#1E3A8A", rating: 1760, avgGoalsScored: 1.77, avgGoalsConceded: 1.15, recentForm: "WDLWW" },
  { id: "vt_073", divisionId: "vfl-americas", name: "Montevideo Celeste", shortName: "MVC", country: "Americas Virtual", stadium: "Centenario V", primaryColor: "#38BDF8", secondaryColor: "#0F172A", rating: 1798, avgGoalsScored: 1.92, avgGoalsConceded: 1.05, recentForm: "WWDWD" },
  { id: "vt_074", divisionId: "vfl-americas", name: "Havana Sol", shortName: "HVS", country: "Americas Virtual", stadium: "Malecon Grounds", primaryColor: "#EA580C", secondaryColor: "#FDE047", rating: 1680, avgGoalsScored: 1.56, avgGoalsConceded: 1.32, recentForm: "LDLWD" },
  { id: "vt_075", divisionId: "vfl-americas", name: "Toronto Maple V", shortName: "TMV", country: "Americas Virtual", stadium: "Lakeshore Arena", primaryColor: "#E11D48", secondaryColor: "#FFFFFF", rating: 1748, avgGoalsScored: 1.74, avgGoalsConceded: 1.18, recentForm: "WLWDW" },
  { id: "vt_076", divisionId: "vfl-americas", name: "Austin Outlaws", shortName: "AUO", country: "Americas Virtual", stadium: "Lone Star Field", primaryColor: "#16A34A", secondaryColor: "#111827", rating: 1730, avgGoalsScored: 1.71, avgGoalsConceded: 1.24, recentForm: "WDLLW" },
  { id: "vt_077", divisionId: "vfl-americas", name: "Miami Tropics", shortName: "MTP", country: "Americas Virtual", stadium: "Biscayne Stadium", primaryColor: "#EC4899", secondaryColor: "#111827", rating: 1792, avgGoalsScored: 2.02, avgGoalsConceded: 1.17, recentForm: "WWLWW" },
  { id: "vt_078", divisionId: "vfl-americas", name: "Denver Summit", shortName: "DVS", country: "Americas Virtual", stadium: "Mile High Pitch", primaryColor: "#7F1D1D", secondaryColor: "#38BDF8", rating: 1718, avgGoalsScored: 1.63, avgGoalsConceded: 1.25, recentForm: "DLWDD" },
  { id: "vt_079", divisionId: "vfl-americas", name: "Seattle Sound V", shortName: "SSV", country: "Americas Virtual", stadium: "Puget Bowl", primaryColor: "#65A30D", secondaryColor: "#1E3A8A", rating: 1764, avgGoalsScored: 1.81, avgGoalsConceded: 1.14, recentForm: "WWDLD" },
  { id: "vt_080", divisionId: "vfl-americas", name: "Boston Harbor V", shortName: "BHV", country: "Americas Virtual", stadium: "Beacon Park", primaryColor: "#1E3A8A", secondaryColor: "#DC2626", rating: 1740, avgGoalsScored: 1.68, avgGoalsConceded: 1.18, recentForm: "WDLWD" },
  // Division 5: Asia-Pacific Virtual Pro (20 unique clubs -> 10 games)
  { id: "vt_081", divisionId: "vfl-asia", name: "Tokyo Shogun", shortName: "TKS", country: "Asia Virtual", stadium: "Shibuya Dome", primaryColor: "#1E40AF", secondaryColor: "#DC2626", rating: 1805, avgGoalsScored: 1.97, avgGoalsConceded: 1.02, recentForm: "WWWDW" },
  { id: "vt_082", divisionId: "vfl-asia", name: "Seoul Phoenix", shortName: "SLP", country: "Asia Virtual", stadium: "Han River Arena", primaryColor: "#DC2626", secondaryColor: "#111827", rating: 1790, avgGoalsScored: 1.91, avgGoalsConceded: 1.07, recentForm: "WWDWL" },
  { id: "vt_083", divisionId: "vfl-asia", name: "Osaka Sakura", shortName: "OSS", country: "Asia Virtual", stadium: "Kansai Park", primaryColor: "#EC4899", secondaryColor: "#1E293B", rating: 1765, avgGoalsScored: 1.82, avgGoalsConceded: 1.13, recentForm: "WDWWL" },
  { id: "vt_084", divisionId: "vfl-asia", name: "Sydney Reef", shortName: "SYR", country: "Asia Virtual", stadium: "Harbor Bridge Field", primaryColor: "#38BDF8", secondaryColor: "#0F172A", rating: 1775, avgGoalsScored: 1.86, avgGoalsConceded: 1.11, recentForm: "WWLDW" },
  { id: "vt_085", divisionId: "vfl-asia", name: "Melbourne Crown", shortName: "MLC", country: "Asia Virtual", stadium: "Yarra Stadium", primaryColor: "#1E3A8A", secondaryColor: "#F8FAFC", rating: 1760, avgGoalsScored: 1.79, avgGoalsConceded: 1.15, recentForm: "WLDWW" },
  { id: "vt_086", divisionId: "vfl-asia", name: "Auckland Kiwi FC", shortName: "AKW", country: "Asia Virtual", stadium: "Eden Harbor Grounds", primaryColor: "#18181B", secondaryColor: "#F8FAFC", rating: 1712, avgGoalsScored: 1.63, avgGoalsConceded: 1.24, recentForm: "DWWLD" },
  { id: "vt_087", divisionId: "vfl-asia", name: "Bangkok Lotus", shortName: "BKL", country: "Asia Virtual", stadium: "Chao Phraya Arena", primaryColor: "#7C3AED", secondaryColor: "#FACC15", rating: 1698, avgGoalsScored: 1.66, avgGoalsConceded: 1.29, recentForm: "LWWDL" },
  { id: "vt_088", divisionId: "vfl-asia", name: "Singapore Merlions", shortName: "SGM", country: "Asia Virtual", stadium: "Marina Bay Pitch", primaryColor: "#E11D48", secondaryColor: "#FFFFFF", rating: 1705, avgGoalsScored: 1.61, avgGoalsConceded: 1.22, recentForm: "DDWLW" },
  { id: "vt_089", divisionId: "vfl-asia", name: "Manila Pearl", shortName: "MNP", country: "Asia Virtual", stadium: "Archipelago Stadium", primaryColor: "#2563EB", secondaryColor: "#FACC15", rating: 1662, avgGoalsScored: 1.49, avgGoalsConceded: 1.35, recentForm: "LDLWW" },
  { id: "vt_090", divisionId: "vfl-asia", name: "Jakarta Garuda", shortName: "JKG", country: "Asia Virtual", stadium: "Nusantara Bowl", primaryColor: "#DC2626", secondaryColor: "#FFFFFF", rating: 1692, avgGoalsScored: 1.64, avgGoalsConceded: 1.28, recentForm: "WLWDL" },
  { id: "vt_091", divisionId: "vfl-asia", name: "Mumbai Monsoon", shortName: "MBM", country: "Asia Virtual", stadium: "Arabian Sea Park", primaryColor: "#0284C7", secondaryColor: "#F97316", rating: 1685, avgGoalsScored: 1.59, avgGoalsConceded: 1.27, recentForm: "WDLLW" },
  { id: "vt_092", divisionId: "vfl-asia", name: "Bengal Tigers V", shortName: "BTV", country: "Asia Virtual", stadium: "Salt Lake V", primaryColor: "#EA580C", secondaryColor: "#111827", rating: 1678, avgGoalsScored: 1.57, avgGoalsConceded: 1.3, recentForm: "DLWDW" },
  { id: "vt_093", divisionId: "vfl-asia", name: "Dubai Dunes", shortName: "DBD", country: "Asia Virtual", stadium: "Creek Gold Arena", primaryColor: "#CA8A04", secondaryColor: "#09090B", rating: 1782, avgGoalsScored: 1.94, avgGoalsConceded: 1.09, recentForm: "WWDWD" },
  { id: "vt_094", divisionId: "vfl-asia", name: "Riyadh Falcons V", shortName: "RFV", country: "Asia Virtual", stadium: "King Oasis Dome", primaryColor: "#15803D", secondaryColor: "#FFFFFF", rating: 1812, avgGoalsScored: 2.08, avgGoalsConceded: 0.99, recentForm: "WWWWW" },
  { id: "vt_095", divisionId: "vfl-asia", name: "Doha Mirage", shortName: "DHM", country: "Asia Virtual", stadium: "Pearl Gulf Stadium", primaryColor: "#881337", secondaryColor: "#F8FAFC", rating: 1770, avgGoalsScored: 1.85, avgGoalsConceded: 1.12, recentForm: "WWLDW" },
  { id: "vt_096", divisionId: "vfl-asia", name: "Muscat Pearl", shortName: "MSP", country: "Asia Virtual", stadium: "Oman Bay Park", primaryColor: "#B91C1C", secondaryColor: "#16A34A", rating: 1690, avgGoalsScored: 1.56, avgGoalsConceded: 1.24, recentForm: "DWLDD" },
  { id: "vt_097", divisionId: "vfl-asia", name: "Amman Citadel", shortName: "AMC", country: "Asia Virtual", stadium: "Levant Grounds", primaryColor: "#0F766E", secondaryColor: "#FFFFFF", rating: 1702, avgGoalsScored: 1.62, avgGoalsConceded: 1.21, recentForm: "WLDWL" },
  { id: "vt_098", divisionId: "vfl-asia", name: "Hanoi Dragons", shortName: "HND", country: "Asia Virtual", stadium: "Red River Field", primaryColor: "#DC2626", secondaryColor: "#FACC15", rating: 1718, avgGoalsScored: 1.69, avgGoalsConceded: 1.19, recentForm: "WDWLD" },
  { id: "vt_099", divisionId: "vfl-asia", name: "Taipei Sky", shortName: "TPS", country: "Asia Virtual", stadium: "Formosa Park", primaryColor: "#0EA5E9", secondaryColor: "#FFFFFF", rating: 1670, avgGoalsScored: 1.51, avgGoalsConceded: 1.32, recentForm: "LLDWW" },
  { id: "vt_100", divisionId: "vfl-asia", name: "Perth Outback", shortName: "POB", country: "Asia Virtual", stadium: "Swan River Arena", primaryColor: "#7C3AED", secondaryColor: "#F97316", rating: 1736, avgGoalsScored: 1.75, avgGoalsConceded: 1.2, recentForm: "WLWWD" }
];
var VIRTUAL_TEAMS = VIRTUAL_CLUB_SEEDS.map((club) => ({
  id: club.id,
  provider: "CATALOG",
  name: club.name,
  shortName: club.shortName,
  country: club.country,
  venueName: club.stadium,
  primaryColor: club.primaryColor,
  secondaryColor: club.secondaryColor,
  rating: club.rating,
  avgGoalsScored: club.avgGoalsScored,
  avgGoalsConceded: club.avgGoalsConceded,
  recentForm: club.recentForm
}));
var VIRTUAL_PLAYERS = [
  "K. Mensah",
  "E. Boateng",
  "I. Appiah",
  "S. Owusu",
  "M. Tetteh",
  "L. Silva",
  "M. Rossi",
  "D. Kovac",
  "J. Lindqvist",
  "R. Alvarez",
  "A. Diallo",
  "Y. Benali",
  "C. Okafor",
  "T. Kamara",
  "N. Ndlovu",
  "H. Tanaka",
  "J. Park",
  "K. Al-Harbi",
  "L. Nguyen",
  "B. Vance",
  "G. Morales",
  "F. Pereira",
  "O. Demir",
  "P. Novak",
  "E. Larsen"
];
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function hashNumbers(a, b, c = 0) {
  let h = a * 374761393 + b * 668265263 + c * 2147483647 | 0;
  h = Math.imul(h ^ h >>> 13, 1274126177);
  return (h ^ h >>> 16) >>> 0;
}
function samplePoisson(lambda, rand, maxGoals = 5) {
  const safeLambda = Math.max(0.25, Math.min(lambda, 3.6));
  const L = Math.exp(-safeLambda);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rand();
  } while (p > L && k <= maxGoals + 1);
  return Math.min(maxGoals, k - 1);
}
function getVirtualRoundMeta(nowMs = Date.now()) {
  const cycleIndex = Math.floor(nowMs / VIRTUAL_ROUND_DURATION_MS);
  const roundStartMs = cycleIndex * VIRTUAL_ROUND_DURATION_MS;
  const roundEndMs = roundStartMs + VIRTUAL_ROUND_DURATION_MS;
  const elapsedMs = Math.max(0, nowMs - roundStartMs);
  const elapsedSeconds = Math.floor(elapsedMs / 1e3);
  const remainingSeconds = Math.max(0, Math.ceil((roundEndMs - nowMs) / 1e3));
  const elapsedMinutes = Math.floor(elapsedMs / 6e4);
  let phase = "FIRST_HALF";
  let currentMinute = 1;
  if (elapsedMinutes < 45) {
    phase = "FIRST_HALF";
    currentMinute = Math.max(1, elapsedMinutes + 1);
  } else if (elapsedMinutes === 45 && elapsedMs % 6e4 < 3e4) {
    phase = "HALF_TIME";
    currentMinute = 45;
  } else {
    phase = "SECOND_HALF";
    currentMinute = Math.min(90, Math.max(46, elapsedMinutes + 1));
  }
  const roundNumber = Math.max(1, cycleIndex - ROUND_EPOCH_OFFSET);
  return {
    cycleIndex,
    roundNumber,
    startedAt: new Date(roundStartMs).toISOString(),
    endsAt: new Date(roundEndMs).toISOString(),
    elapsedSeconds,
    remainingSeconds,
    currentMinute,
    phase,
    totalGames: VIRTUAL_GAMES_PER_ROUND,
    nextRoundNumber: roundNumber + 1
  };
}
function buildCycleFixtures(cycleIndex, nowMs) {
  const roundStartMs = cycleIndex * VIRTUAL_ROUND_DURATION_MS;
  const roundEndMs = roundStartMs + VIRTUAL_ROUND_DURATION_MS;
  const roundNumber = Math.max(1, cycleIndex - ROUND_EPOCH_OFFSET);
  const isFinished = nowMs >= roundEndMs;
  const isUpcoming = nowMs < roundStartMs;
  const elapsedMs = Math.max(0, nowMs - roundStartMs);
  const elapsedMinutes = Math.floor(elapsedMs / 6e4);
  let status = "LIVE";
  let currentMinute = 1;
  if (isFinished) {
    status = "FT";
    currentMinute = 90;
  } else if (isUpcoming) {
    status = "UPCOMING";
    currentMinute = 0;
  } else if (elapsedMinutes < 45) {
    status = "LIVE";
    currentMinute = Math.max(1, elapsedMinutes + 1);
  } else if (elapsedMinutes === 45 && elapsedMs % 6e4 < 3e4) {
    status = "HT";
    currentMinute = 45;
  } else {
    status = "LIVE";
    currentMinute = Math.min(90, Math.max(46, elapsedMinutes + 1));
  }
  const kickoffIso = new Date(roundStartMs).toISOString();
  const updatedIso = new Date(nowMs).toISOString();
  const fixtures2 = [];
  let gameSlot = 0;
  for (let divIdx = 0; divIdx < VIRTUAL_LEAGUES.length; divIdx += 1) {
    const league = VIRTUAL_LEAGUES[divIdx];
    const divClubs = VIRTUAL_CLUB_SEEDS.filter((c) => c.divisionId === league.id);
    const rng = mulberry32(hashNumbers(cycleIndex, divIdx + 17, 901));
    const shuffled = [...divClubs];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = tmp;
    }
    for (let pairIdx = 0; pairIdx < 10; pairIdx += 1) {
      gameSlot += 1;
      const home = shuffled[pairIdx * 2];
      const away = shuffled[pairIdx * 2 + 1];
      const matchRng = mulberry32(hashNumbers(cycleIndex, gameSlot, 4099));
      const eloDiff = (home.rating - away.rating) / 400;
      const homeLambda = Math.max(
        0.45,
        Math.min(3.3, (home.avgGoalsScored + away.avgGoalsConceded) / 2 + 0.22 + eloDiff * 0.35)
      );
      const awayLambda = Math.max(
        0.35,
        Math.min(2.9, (away.avgGoalsScored + home.avgGoalsConceded) / 2 - eloDiff * 0.3)
      );
      const finalHomeGoals = samplePoisson(homeLambda, matchRng, 5);
      const finalAwayGoals = samplePoisson(awayLambda, matchRng, 5);
      const allEvents = [];
      const usedMinutes = /* @__PURE__ */ new Set();
      const pickMinute = (minM = 2, maxM = 89) => {
        for (let tries = 0; tries < 20; tries += 1) {
          const m = minM + Math.floor(matchRng() * (maxM - minM + 1));
          if (!usedMinutes.has(m)) {
            usedMinutes.add(m);
            return m;
          }
        }
        return Math.min(maxM, minM + Math.floor(matchRng() * (maxM - minM + 1)));
      };
      for (let g = 0; g < finalHomeGoals; g += 1) {
        const minute = pickMinute(2, 89);
        const scorer = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        const assist = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        allEvents.push({
          minute,
          team: "HOME",
          type: "GOAL",
          detail: "Normal Goal",
          player: scorer,
          assist: assist !== scorer ? assist : null,
          label: `Goal \xB7 ${home.shortName} (${scorer})`
        });
      }
      for (let g = 0; g < finalAwayGoals; g += 1) {
        const minute = pickMinute(2, 89);
        const scorer = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        const assist = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        allEvents.push({
          minute,
          team: "AWAY",
          type: "GOAL",
          detail: "Normal Goal",
          player: scorer,
          assist: assist !== scorer ? assist : null,
          label: `Goal \xB7 ${away.shortName} (${scorer})`
        });
      }
      const cardCount = 1 + Math.floor(matchRng() * 4);
      for (let c = 0; c < cardCount; c += 1) {
        const minute = pickMinute(8, 88);
        const teamSide = matchRng() < 0.5 ? "HOME" : "AWAY";
        const player = VIRTUAL_PLAYERS[Math.floor(matchRng() * VIRTUAL_PLAYERS.length)];
        allEvents.push({
          minute,
          team: teamSide,
          type: "YELLOW",
          detail: "Yellow Card",
          player,
          label: `Yellow Card \xB7 ${teamSide === "HOME" ? home.shortName : away.shortName} (${player})`
        });
      }
      allEvents.sort((a, b) => a.minute - b.minute);
      const visibleEvents = status === "FT" ? allEvents : status === "UPCOMING" ? [] : allEvents.filter((ev) => ev.minute <= currentMinute);
      const liveHomeScore = visibleEvents.filter(
        (ev) => ev.type === "GOAL" && ev.team === "HOME"
      ).length;
      const liveAwayScore = visibleEvents.filter(
        (ev) => ev.type === "GOAL" && ev.team === "AWAY"
      ).length;
      const progress = status === "FT" ? 1 : status === "UPCOMING" ? 0 : currentMinute / 90;
      const basePoss = Math.round(
        Math.max(34, Math.min(66, 50 + eloDiff * 14 + (matchRng() - 0.5) * 10))
      );
      const homeShots = Math.max(liveHomeScore, Math.round((8 + homeLambda * 4) * progress));
      const awayShots = Math.max(liveAwayScore, Math.round((7 + awayLambda * 4) * progress));
      const homeOnTarget = Math.max(liveHomeScore, Math.round(homeShots * 0.42));
      const awayOnTarget = Math.max(liveAwayScore, Math.round(awayShots * 0.42));
      const homeCorners = Math.round((4 + homeLambda * 2) * progress);
      const awayCorners = Math.round((3 + awayLambda * 2) * progress);
      const h2hEdge = Number(((matchRng() - 0.45) * 0.24).toFixed(3));
      const slotStr = String(gameSlot).padStart(2, "0");
      fixtures2.push({
        id: `vf-c${cycleIndex}-g${slotStr}`,
        provider: "CATALOG",
        leagueId: league.id,
        homeTeamId: home.id,
        awayTeamId: away.id,
        category: "VIRTUAL",
        kickoffAt: kickoffIso,
        status,
        statusShort: status === "LIVE" ? `${currentMinute}'` : status,
        statusLong: status === "FT" ? "Virtual Full Time" : status === "HT" ? "Virtual Half Time" : status === "LIVE" ? `Virtual Round #${roundNumber} \xB7 Live` : `Virtual Round #${roundNumber}`,
        minute: currentMinute,
        homeScore: liveHomeScore,
        awayScore: liveAwayScore,
        popular: pairIdx < 2,
        h2hHomeEdge: h2hEdge,
        venue: home.stadium,
        round: `Virtual Round #${roundNumber}`,
        statistics: status === "UPCOMING" ? [] : [
          { label: "Ball Possession", home: `${basePoss}%`, away: `${100 - basePoss}%` },
          { label: "Total Shots", home: homeShots, away: awayShots },
          { label: "Shots on Target", home: homeOnTarget, away: awayOnTarget },
          { label: "Corner Kicks", home: homeCorners, away: awayCorners },
          {
            label: "Yellow Cards",
            home: visibleEvents.filter((e) => e.type === "YELLOW" && e.team === "HOME").length,
            away: visibleEvents.filter((e) => e.type === "YELLOW" && e.team === "AWAY").length
          }
        ],
        events: visibleEvents,
        updatedAt: updatedIso
      });
    }
  }
  return fixtures2;
}
function resolveVirtualFixtureById(fixtureId, nowMs = Date.now()) {
  const match = /^vf-c(\d+)-g(\d{2})$/.exec(fixtureId);
  if (!match) return null;
  const cycleIndex = Number(match[1]);
  if (!Number.isFinite(cycleIndex) || cycleIndex <= 0) return null;
  const cycleFixtures = buildCycleFixtures(cycleIndex, nowMs);
  return cycleFixtures.find((f) => f.id === fixtureId) ?? null;
}
function syncVirtualFixturesIntoStore(store, nowMs = Date.now()) {
  const round = getVirtualRoundMeta(nowMs);
  const activeFixtures = buildCycleFixtures(round.cycleIndex, nowMs);
  const previousFixtures = buildCycleFixtures(round.cycleIndex - 1, nowMs);
  const virtualLeagueIds = new Set(VIRTUAL_LEAGUES.map((l) => l.id));
  store.leagues = [
    ...store.leagues.filter((l) => !virtualLeagueIds.has(l.id) && l.id !== "vfl"),
    ...VIRTUAL_LEAGUES
  ];
  const virtualTeamIds = new Set(VIRTUAL_TEAMS.map((t) => t.id));
  store.teams = [
    ...store.teams.filter((t) => !virtualTeamIds.has(t.id)),
    ...VIRTUAL_TEAMS
  ];
  const nonAutoVirtual = store.fixtures.filter(
    (f) => f.category !== "VIRTUAL" || f.provider === "ADMIN_PUBLISHED"
  );
  store.fixtures = [...nonAutoVirtual, ...activeFixtures, ...previousFixtures];
  return {
    round,
    activeFixtures,
    previousFixtures,
    finishedFixturesToSettle: previousFixtures
  };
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
var MarkupPayGatewayUnavailableError = class extends Error {
  constructor(message, providerHttpStatus = 502, providerEndpoint = null) {
    super(message);
    this.status = 502;
    this.code = "MARKUP_PAY_UPSTREAM_ERROR";
    this.retryable = true;
    this.name = "MarkupPayGatewayUnavailableError";
    this.providerHttpStatus = providerHttpStatus;
    this.providerEndpoint = providerEndpoint;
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
    notes: "Can run via direct Telecel merchant onboarding or routed through a licensed Ghana aggregator."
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
function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function extractActualProviderErrorMessage(params) {
  const { rawText, body, httpStatus, statusText, endpointUrl } = params;
  const errObj = body.error && typeof body.error === "object" ? body.error : null;
  const candidates = [];
  if (typeof body.message === "string" && body.message.trim()) candidates.push(body.message.trim());
  if (errObj && typeof errObj.message === "string" && errObj.message.trim()) {
    candidates.push(errObj.message.trim());
  }
  if (typeof body.error === "string" && body.error.trim()) candidates.push(body.error.trim());
  if (typeof body.detail === "string" && body.detail.trim()) candidates.push(body.detail.trim());
  if (typeof body.title === "string" && body.title.trim()) candidates.push(body.title.trim());
  if (body.errors && typeof body.errors === "object" && !Array.isArray(body.errors)) {
    const validationParts = Object.entries(body.errors).map(([field, val]) => {
      const msg = Array.isArray(val) ? val.map(String).join(", ") : String(val ?? "");
      return msg ? `${field}: ${msg}` : "";
    }).filter(Boolean);
    if (validationParts.length > 0) {
      candidates.push(validationParts.join("; "));
    }
  }
  if (candidates.length > 0) {
    return sanitizeForLog(candidates[0]).slice(0, 360);
  }
  const strippedText = rawText.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (strippedText) {
    return `MarkupPay HTTP ${httpStatus}: ${sanitizeForLog(strippedText).slice(0, 300)}`;
  }
  return `MarkupPay returned HTTP ${httpStatus}${statusText ? ` ${statusText}` : ""} with an empty response body (${endpointUrl}).`;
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
    const rawMsg = extractActualProviderErrorMessage({
      rawText,
      body,
      httpStatus: res.status,
      statusText: res.statusText,
      endpointUrl: url
    });
    console.info(
      `[MarkupPay Probe] GET ${url} -> HTTP ${res.status} (${res.statusText || "OK"}) | contentType=${res.headers.get("content-type") ?? "none"} | code=${errorCode ?? "NONE"} | keyVar=${creds.apiKeyEnvVar}(len=${creds.apiKeyLength},sanitized=${creds.apiKeySanitized}) | secretVar=${creds.apiSecretEnvVar}(type=${creds.secretType},len=${creds.apiSecretLength},sanitized=${creds.apiSecretSanitized}) | ts=${signed.diagnostics.timestamp} | bodyHash=${signed.diagnostics.bodyHashPrefix}... | sig=${signed.diagnostics.signaturePrefix} | rawBody=${sanitizeForLog(rawText)}`
    );
    const authAccepted = res.status !== 401 && res.status !== 403 && errorCode !== "INVALID_API_KEY" && errorCode !== "INVALID_SIGNATURE";
    const diagnosticHint = errorCode === "INVALID_SIGNATURE" ? buildInvalidSignatureHint(status) : !authAccepted ? "Verify MARKUP_PAY_API_KEY and MARKUP_PAY_API_SECRET match your active Markup Pay account." : res.status >= 500 ? `MarkupPay returned HTTP ${res.status} from ${url}. Check Vercel function logs for the full raw provider response.` : null;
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
      message: rawMsg,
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
  let digits = rawPhone.replace(/\D/g, "");
  if (digits.startsWith("00233") && digits.length >= 14) {
    digits = digits.slice(2);
  }
  if (digits.startsWith("2330") && digits.length === 13) {
    return `233${digits.slice(4)}`;
  }
  if (digits.startsWith("233") && digits.length === 12) {
    return digits;
  }
  if (digits.startsWith("0") && digits.length === 10) {
    return `233${digits.slice(1)}`;
  }
  if (digits.length === 9 && /^[25][0-9]{8}$/.test(digits)) {
    return `233${digits}`;
  }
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
async function checkExistingMarkupPayReference(creds, reference) {
  try {
    const { url, path: path3 } = buildSafeMarkupPayUrl(
      creds.baseUrl,
      MARKUP_PAY_STATUS_PATH_TEMPLATE,
      reference
    );
    const headers = signMarkupPayRequest("GET", path3, "", creds.apiKey, creds.apiSecret, {
      includeJsonContentType: false
    });
    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(8e3)
    });
    if (!res.ok) return null;
    const rawText = await res.text();
    let body = {};
    try {
      body = rawText ? JSON.parse(rawText) : {};
    } catch {
      return null;
    }
    if (body.success === false) return null;
    const mpStatus = String(body.status ?? "").trim().toLowerCase();
    if (!mpStatus || mpStatus === "failed" || mpStatus === "cancelled" || mpStatus === "not_found") {
      return null;
    }
    const checkoutUrl = safeHttpsCheckoutUrl(body.paymentUrl);
    const providerReference = String(body.reference ?? reference).trim() || reference;
    return {
      checkoutUrl,
      providerReference,
      status: checkoutUrl ? "INITIATED" : "PENDING",
      message: checkoutUrl ? "MarkupPay checkout link created. Complete payment; your wallet updates only after verified confirmation." : "Approve the mobile money prompt on your phone. Your wallet updates only after verified confirmation."
    };
  } catch {
    return null;
  }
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
    if (method === "mobilemoney" && !/^233\d{9}$/.test(normalizedPhone)) {
      throw new Error(
        "Enter a valid 10-digit Ghana Mobile Money number (e.g. 0241234567 or +233241234567)."
      );
    }
    const mappedNetwork = network === "ATL" ? "AIRTELTIGO" : network === "TELECEL" ? "TELECEL" : "MTN";
    const safeCallbackUrl = safeHttpsCheckoutUrl(callbackUrl) ?? `https://www.strikebet.online/?paymentRef=${encodeURIComponent(reference)}`;
    const requestBodyObj = {
      amount: Math.round(amountGhs * 100) / 100,
      // main unit (GHS cedis, NOT pesewas)
      currency: "GHS",
      method,
      reference,
      description: `STRIKEBET deposit ${reference}`,
      callbackUrl: safeCallbackUrl,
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
    const maxAttempts = 2;
    let lastHttpStatus = null;
    let lastStatusText = "";
    let lastRawText = "";
    let lastBody = {};
    let lastErrCode = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const signed = buildMarkupPaySignedRequest({
        method: "POST",
        pathWithoutQuery: MARKUP_PAY_INIT_PATH,
        rawBody: exactRequestBody,
        apiKey: creds.apiKey,
        apiSecret: creds.apiSecret,
        includeJsonContentType: true
      });
      let res;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: signed.headers,
          body: signed.rawBody,
          signal: AbortSignal.timeout(18e3)
        });
      } catch (netErr) {
        const netMsg = netErr instanceof Error ? netErr.message : "Network error";
        console.error(
          `[MarkupPay] POST ${url} (attempt ${attempt}/${maxAttempts}) network failure | ref=${reference} | net=${mappedNetwork} | error=${sanitizeForLog(netMsg)}`
        );
        const existing = await checkExistingMarkupPayReference(creds, reference);
        if (existing) return existing;
        if (attempt < maxAttempts) {
          await sleepMs(500);
          continue;
        }
        throw new MarkupPayGatewayUnavailableError(
          `Unable to reach MarkupPay (${url}): ${sanitizeForLog(netMsg)}`,
          null,
          url
        );
      }
      lastHttpStatus = res.status;
      lastStatusText = res.statusText || "";
      lastRawText = await res.text();
      lastBody = {};
      try {
        lastBody = lastRawText ? JSON.parse(lastRawText) : {};
      } catch {
        lastBody = {};
      }
      const errObj = lastBody.error && typeof lastBody.error === "object" ? lastBody.error : null;
      lastErrCode = errObj && typeof errObj.code === "string" && errObj.code || (typeof lastBody.code === "string" ? lastBody.code : null);
      const responseMeta = {
        endpoint: url,
        attempt,
        maxAttempts,
        httpStatus: res.status,
        statusText: lastStatusText,
        contentType: res.headers.get("content-type") ?? null,
        serverHeader: res.headers.get("server") ?? null,
        requestId: res.headers.get("x-request-id") ?? res.headers.get("x-correlation-id") ?? res.headers.get("cf-ray") ?? null,
        reference,
        amount: requestBodyObj.amount,
        currency: requestBodyObj.currency,
        method,
        network: mappedNetwork,
        callbackUrl: safeCallbackUrl,
        errorCode: lastErrCode,
        keyVar: creds.apiKeyEnvVar,
        keyType: mpConfig.keyType,
        secretVar: creds.apiSecretEnvVar,
        secretType: creds.secretType,
        keySecretModeMismatch: mpConfig.keySecretModeMismatch,
        timestamp: signed.diagnostics.timestamp,
        bodyBytes: signed.diagnostics.bodyByteLength,
        bodyHashPrefix: signed.diagnostics.bodyHashPrefix,
        sigPrefix: signed.diagnostics.signaturePrefix,
        rawBody: sanitizeForLog(lastRawText).slice(0, 1200)
      };
      if (!res.ok || lastBody.success === false) {
        console.error("[MarkupPay Deposit Init Error]", JSON.stringify(responseMeta));
      } else {
        console.info("[MarkupPay Deposit Init OK]", JSON.stringify(responseMeta));
      }
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        const existing = await checkExistingMarkupPayReference(creds, reference);
        if (existing) return existing;
        if (attempt < maxAttempts) {
          await sleepMs(500);
          continue;
        }
        const actualMsg2 = extractActualProviderErrorMessage({
          rawText: lastRawText,
          body: lastBody,
          httpStatus: res.status,
          statusText: lastStatusText,
          endpointUrl: url
        });
        const errCode2 = lastErrCode ? ` [${lastErrCode}]` : "";
        throw new MarkupPayGatewayUnavailableError(`${actualMsg2}${errCode2}`, res.status, url);
      }
      const actualMsg = extractActualProviderErrorMessage({
        rawText: lastRawText,
        body: lastBody,
        httpStatus: res.status,
        statusText: lastStatusText,
        endpointUrl: url
      });
      const errCode = lastErrCode ? ` [${lastErrCode}]` : "";
      if (!res.ok || lastBody.success === false) {
        if (lastErrCode === "INVALID_SIGNATURE") {
          throw new Error(`${actualMsg}${errCode} \u2014 ${buildInvalidSignatureHint(mpConfig)}`);
        }
        throw new Error(`${actualMsg}${errCode}`);
      }
      const checkoutUrl = safeHttpsCheckoutUrl(lastBody.paymentUrl);
      const providerReference = String(lastBody.reference ?? reference).trim();
      const mpStatus = String(lastBody.status ?? "pending").toLowerCase();
      if (mpStatus === "failed") {
        throw new Error(actualMsg || "MarkupPay declined the payment initiation.");
      }
      return {
        checkoutUrl,
        providerReference: providerReference || reference,
        status: checkoutUrl ? "INITIATED" : "PENDING",
        message: checkoutUrl ? "MarkupPay checkout link created. Complete payment; your wallet updates only after verified confirmation." : typeof lastBody.message === "string" && lastBody.message.trim() || "Approve the mobile money prompt on your phone. Your wallet updates only after verified confirmation."
      };
    }
    const fallbackActualMsg = extractActualProviderErrorMessage({
      rawText: lastRawText,
      body: lastBody,
      httpStatus: lastHttpStatus ?? 502,
      statusText: lastStatusText,
      endpointUrl: url
    });
    throw new MarkupPayGatewayUnavailableError(fallbackActualMsg, lastHttpStatus, url);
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
  { key: "DRAW_NO_BET", label: "Draw No Bet", enabled: true, marginPercent: 5.5, minOdds: 1.04, maxOdds: 35 },
  { key: "OU_0_5", label: "Over / Under 0.5", enabled: true, marginPercent: 5.8, minOdds: 1.02, maxOdds: 30 },
  { key: "OU_1_5", label: "Over / Under 1.5", enabled: true, marginPercent: 5.8, minOdds: 1.04, maxOdds: 25 },
  { key: "OU_2_5", label: "Over / Under 2.5", enabled: true, marginPercent: 5.8, minOdds: 1.08, maxOdds: 25 },
  { key: "OU_3_5", label: "Over / Under 3.5", enabled: true, marginPercent: 6, minOdds: 1.08, maxOdds: 30 },
  { key: "OU_4_5", label: "Over / Under 4.5", enabled: true, marginPercent: 6.2, minOdds: 1.08, maxOdds: 40 },
  { key: "BTTS", label: "Both Teams to Score", enabled: true, marginPercent: 6.2, minOdds: 1.12, maxOdds: 20 },
  { key: "BTTS_AND_WIN", label: "Match Result & BTTS", enabled: true, marginPercent: 7, minOdds: 1.6, maxOdds: 60 },
  { key: "ODD_EVEN", label: "Total Goals Odd / Even", enabled: true, marginPercent: 5.5, minOdds: 1.5, maxOdds: 3.5 },
  { key: "FIRST_HALF_1X2", label: "1st Half 1X2", enabled: true, marginPercent: 6.5, minOdds: 1.15, maxOdds: 35 },
  { key: "FIRST_HALF_OU_0_5", label: "1st Half Over / Under 0.5", enabled: true, marginPercent: 6.2, minOdds: 1.08, maxOdds: 20 },
  { key: "FIRST_HALF_OU_1_5", label: "1st Half Over / Under 1.5", enabled: true, marginPercent: 6.8, minOdds: 1.12, maxOdds: 20 },
  { key: "HT_FT", label: "Halftime / Fulltime", enabled: true, marginPercent: 8.5, minOdds: 1.8, maxOdds: 90 },
  { key: "HOME_TEAM_OU_1_5", label: "Home Team Goals O/U 1.5", enabled: true, marginPercent: 6.2, minOdds: 1.08, maxOdds: 25 },
  { key: "AWAY_TEAM_OU_1_5", label: "Away Team Goals O/U 1.5", enabled: true, marginPercent: 6.2, minOdds: 1.08, maxOdds: 25 },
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
      activeFootballProvider: process.env.ACTIVE_FOOTBALL_PROVIDER?.trim().toUpperCase() === "API_FOOTBALL" ? "API_FOOTBALL" : "HIGHLIGHTLY",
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
      casinoCategories: DEFAULT_CASINO_CATEGORIES.map((c) => ({ ...c })),
      subAdminPayoutWhatsappUrl: "",
      subAdminPayoutContactName: "",
      subAdminPayoutNote: "",
      subAdminPayoutUpdatedAt: null,
      subAdminSalesResetAt: {}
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
  betAuditLogs: () => betAuditLogs,
  betHistory: () => betHistory,
  betSelections: () => betSelections,
  betSlips: () => betSlips,
  betStatusHistory: () => betStatusHistory,
  bets: () => bets,
  bookingCodes: () => bookingCodes,
  cashoutOffers: () => cashoutOffers,
  cashoutRequests: () => cashoutRequests,
  cashoutTransactions: () => cashoutTransactions,
  commissions: () => commissions,
  deposits: () => deposits,
  financialSecurityAlerts: () => financialSecurityAlerts,
  fixtures: () => fixtures,
  leagues: () => leagues,
  loginHistory: () => loginHistory,
  marketSettlements: () => marketSettlements,
  markets: () => markets,
  matchResults: () => matchResults,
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
  walletTransactions: () => walletTransactions,
  wallets: () => wallets,
  webhookEvents: () => webhookEvents,
  withdrawalRestrictionHistory: () => withdrawalRestrictionHistory,
  withdrawalRestrictions: () => withdrawalRestrictions,
  withdrawals: () => withdrawals
});
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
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
var wallets = pgTable(
  "wallets",
  {
    userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    currency: text("currency").notNull().default("GHS"),
    availableBalance: numeric("available_balance", { precision: 14, scale: 2 }).notNull().default("0.00"),
    pendingBalance: numeric("pending_balance", { precision: 14, scale: 2 }).notNull().default("0.00"),
    totalDeposits: numeric("total_deposits", { precision: 14, scale: 2 }).notNull().default("0.00"),
    totalWithdrawals: numeric("total_withdrawals", { precision: 14, scale: 2 }).notNull().default("0.00"),
    totalStakes: numeric("total_stakes", { precision: 14, scale: 2 }).notNull().default("0.00"),
    totalWinnings: numeric("total_winnings", { precision: 14, scale: 2 }).notNull().default("0.00"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    check("chk_wallets_available_non_negative", sql`${table.availableBalance} >= 0`),
    check("chk_wallets_pending_non_negative", sql`${table.pendingBalance} >= 0`)
  ]
);
var transactions = pgTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    reference: text("reference").notNull().unique(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    userEmail: text("user_email"),
    type: text("type").notNull(),
    status: text("status").notNull().default("COMPLETED"),
    direction: text("direction").notNull().default("CREDIT"),
    relatedBetId: text("related_bet_id"),
    adminId: text("admin_id"),
    debitAccount: text("debit_account").notNull(),
    creditAccount: text("credit_account").notNull(),
    amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
    balanceBeforeGhs: numeric("balance_before_ghs", { precision: 14, scale: 2 }).notNull(),
    balanceAfterGhs: numeric("balance_after_ghs", { precision: 14, scale: 2 }).notNull(),
    description: text("description").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_transactions_user_created").on(table.userId, table.createdAt),
    index("idx_transactions_type").on(table.type),
    index("idx_transactions_related_bet").on(table.relatedBetId)
  ]
);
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
var bets = pgTable(
  "bets",
  {
    id: text("id").primaryKey(),
    reference: text("reference").notNull().unique(),
    bookingCode: text("booking_code"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    subAdminId: text("sub_admin_id"),
    betType: text("bet_type").notNull(),
    mode: text("mode").notNull().default("SANDBOX"),
    stakeGhs: numeric("stake_ghs", { precision: 14, scale: 2 }).notNull(),
    combinedOdds: numeric("combined_odds", { precision: 12, scale: 4 }).notNull(),
    potentialWinGhs: numeric("potential_win_ghs", { precision: 14, scale: 2 }).notNull(),
    actualPayoutGhs: numeric("actual_payout_ghs", { precision: 14, scale: 2 }).default("0.00"),
    profitGhs: numeric("profit_ghs", { precision: 14, scale: 2 }).default("0.00"),
    cashedOutAmountGhs: numeric("cashed_out_amount_ghs", { precision: 14, scale: 2 }),
    isPartialCashout: boolean("is_partial_cashout").notNull().default(false),
    voidReason: text("void_reason"),
    settlementError: text("settlement_error"),
    cashoutLockedAt: timestamp("cashout_locked_at", { withTimezone: true }),
    status: text("status").notNull().default("PENDING"),
    settledAt: text("settled_at"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_bets_user_status").on(table.userId, table.status),
    index("idx_bets_created_at").on(table.createdAt),
    index("idx_bets_status").on(table.status)
  ]
);
var betSelections = pgTable(
  "bet_selections",
  {
    id: serial("id").primaryKey(),
    betId: text("bet_id").notNull().references(() => bets.id, { onDelete: "cascade" }),
    fixtureId: text("fixture_id").notNull(),
    matchLabel: text("match_label").notNull(),
    homeTeam: text("home_team"),
    awayTeam: text("away_team"),
    homeTeamLogo: text("home_team_logo"),
    awayTeamLogo: text("away_team_logo"),
    leagueName: text("league_name").notNull(),
    kickoffAt: text("kickoff_at"),
    marketKey: text("market_key").notNull(),
    marketLabel: text("market_label").notNull(),
    selectionKey: text("selection_key").notNull(),
    selectionLabel: text("selection_label").notNull(),
    oddsTaken: numeric("odds_taken", { precision: 8, scale: 2 }).notNull(),
    oddsSource: text("odds_source").notNull(),
    status: text("status").notNull().default("PENDING"),
    voidReason: text("void_reason"),
    finalScore: text("final_score"),
    settledAt: text("settled_at")
  },
  (table) => [
    index("idx_bet_selections_bet_id").on(table.betId),
    index("idx_bet_selections_fixture_id").on(table.fixtureId)
  ]
);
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
var betHistory = pgTable(
  "bet_history",
  {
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
    profitGhs: numeric("profit_ghs", { precision: 14, scale: 2 }).notNull().default("0.00"),
    voidReason: text("void_reason"),
    selectionsSnapshot: jsonb("selections_snapshot").notNull().default([]),
    settledAt: timestamp("settled_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_bet_history_user_outcome").on(table.userId, table.outcome),
    index("idx_bet_history_bet_id").on(table.betId)
  ]
);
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
var betStatusHistory = pgTable(
  "bet_status_history",
  {
    id: text("id").primaryKey(),
    betId: text("bet_id").notNull().references(() => bets.id, { onDelete: "cascade" }),
    previousStatus: text("previous_status"),
    newStatus: text("new_status").notNull(),
    actorUserId: text("actor_user_id"),
    actorEmail: text("actor_email").notNull().default("SYSTEM"),
    reason: text("reason").notNull().default(""),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_bet_status_history_bet_id").on(table.betId),
    index("idx_bet_status_history_created_at").on(table.createdAt)
  ]
);
var matchResults = pgTable(
  "match_results",
  {
    fixtureId: text("fixture_id").primaryKey(),
    externalId: text("external_id"),
    provider: text("provider").notNull().default("CATALOG"),
    homeTeam: text("home_team").notNull(),
    awayTeam: text("away_team").notNull(),
    homeScore: integer("home_score").notNull().default(0),
    awayScore: integer("away_score").notNull().default(0),
    halftimeHomeScore: integer("halftime_home_score"),
    halftimeAwayScore: integer("halftime_away_score"),
    matchStatus: text("match_status").notNull(),
    statusDetail: text("status_detail"),
    verifiedAt: timestamp("verified_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [index("idx_match_results_status").on(table.matchStatus)]
);
var marketSettlements = pgTable(
  "market_settlements",
  {
    id: text("id").primaryKey(),
    fixtureId: text("fixture_id").notNull(),
    marketKey: text("market_key").notNull(),
    selectionKey: text("selection_key").notNull(),
    outcome: text("outcome").notNull(),
    voidReason: text("void_reason"),
    resultScore: text("result_score"),
    settledAt: timestamp("settled_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    uniqueIndex("uq_market_settlements_fixture_market_sel").on(
      table.fixtureId,
      table.marketKey,
      table.selectionKey
    ),
    index("idx_market_settlements_fixture").on(table.fixtureId)
  ]
);
var cashoutOffers = pgTable(
  "cashout_offers",
  {
    id: text("id").primaryKey(),
    betId: text("bet_id").notNull().references(() => bets.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    offeredAmountPesewas: integer("offered_amount_pesewas").notNull(),
    offeredAmountGhs: numeric("offered_amount_ghs", { precision: 14, scale: 2 }).notNull(),
    maxQuotePesewas: integer("max_quote_pesewas").notNull(),
    maxQuoteGhs: numeric("max_quote_ghs", { precision: 14, scale: 2 }).notNull(),
    pricingMarginPercent: numeric("pricing_margin_percent", { precision: 5, scale: 2 }).notNull().default("6.00"),
    pricingSnapshot: jsonb("pricing_snapshot").notNull().default({}),
    status: text("status").notNull().default("ACTIVE"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_cashout_offers_bet_id").on(table.betId),
    index("idx_cashout_offers_user_id").on(table.userId),
    index("idx_cashout_offers_expires_at").on(table.expiresAt)
  ]
);
var cashoutTransactions = pgTable(
  "cashout_transactions",
  {
    id: text("id").primaryKey(),
    offerId: text("offer_id").references(() => cashoutOffers.id, { onDelete: "set null" }),
    betId: text("bet_id").notNull().unique().references(() => bets.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    amountPesewas: integer("amount_pesewas").notNull(),
    amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
    maxQuotePesewas: integer("max_quote_pesewas").notNull(),
    isPartial: boolean("is_partial").notNull().default(false),
    walletTxId: text("wallet_tx_id"),
    status: text("status").notNull().default("COMPLETED"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_cashout_transactions_user_id").on(table.userId),
    index("idx_cashout_transactions_created_at").on(table.createdAt)
  ]
);
var walletTransactions = pgTable(
  "wallet_transactions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    betId: text("bet_id"),
    reference: text("reference").notNull().unique(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    txType: text("tx_type").notNull(),
    amountPesewas: integer("amount_pesewas").notNull(),
    amountGhs: numeric("amount_ghs", { precision: 14, scale: 2 }).notNull(),
    balanceBeforePesewas: integer("balance_before_pesewas").notNull(),
    balanceAfterPesewas: integer("balance_after_pesewas").notNull(),
    description: text("description").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_wallet_transactions_user_id").on(table.userId),
    index("idx_wallet_transactions_bet_id").on(table.betId),
    index("idx_wallet_transactions_created_at").on(table.createdAt)
  ]
);
var betAuditLogs = pgTable(
  "bet_audit_logs",
  {
    id: text("id").primaryKey(),
    betId: text("bet_id").notNull().references(() => bets.id, { onDelete: "cascade" }),
    userId: text("user_id"),
    actorUserId: text("actor_user_id"),
    actorEmail: text("actor_email").notNull().default("SYSTEM"),
    actorRole: text("actor_role").notNull().default("SYSTEM"),
    action: text("action").notNull(),
    reason: text("reason").notNull().default(""),
    beforeState: jsonb("before_state").notNull().default({}),
    afterState: jsonb("after_state").notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_bet_audit_logs_bet_id").on(table.betId),
    index("idx_bet_audit_logs_created_at").on(table.createdAt)
  ]
);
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
var financialSecurityAlerts = pgTable(
  "financial_security_alerts",
  {
    id: text("id").primaryKey(),
    alertType: text("alert_type").notNull(),
    severity: text("severity").notNull().default("HIGH"),
    userId: text("user_id"),
    userEmail: text("user_email"),
    actorUserId: text("actor_user_id"),
    actorEmail: text("actor_email"),
    relatedEntityId: text("related_entity_id"),
    title: text("title").notNull(),
    details: text("details").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    status: text("status").notNull().default("OPEN"),
    resolvedBy: text("resolved_by"),
    resolvedAt: text("resolved_at"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_fin_sec_alerts_status_created").on(table.status, table.createdAt),
    index("idx_fin_sec_alerts_type").on(table.alertType)
  ]
);
var withdrawalRestrictions = pgTable(
  "withdrawal_restrictions",
  {
    userId: text("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    userEmail: text("user_email").notNull(),
    userAccountId: text("user_account_id").notNull().default(""),
    userFullName: text("user_full_name").notNull().default(""),
    status: text("status").notNull().default("ACTIVE"),
    restrictionType: text("restriction_type").notNull().default("MANUAL_REVIEW"),
    reason: text("reason").notNull().default(""),
    disclaimerMessage: text("disclaimer_message").notNull().default(""),
    restrictedByUserId: text("restricted_by_user_id"),
    restrictedByEmail: text("restricted_by_email"),
    restrictedByRole: text("restricted_by_role"),
    restrictedAt: text("restricted_at"),
    updatedByUserId: text("updated_by_user_id"),
    updatedByEmail: text("updated_by_email"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    restoredByUserId: text("restored_by_user_id"),
    restoredByEmail: text("restored_by_email"),
    restoredByRole: text("restored_by_role"),
    restoredAt: text("restored_at"),
    resolutionNote: text("resolution_note")
  },
  (table) => [
    index("idx_withdrawal_restrictions_status").on(table.status),
    index("idx_withdrawal_restrictions_email").on(table.userEmail)
  ]
);
var withdrawalRestrictionHistory = pgTable(
  "withdrawal_restriction_history",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    userEmail: text("user_email").notNull(),
    userAccountId: text("user_account_id").notNull().default(""),
    userFullName: text("user_full_name").notNull().default(""),
    action: text("action").notNull(),
    previousStatus: text("previous_status").notNull(),
    newStatus: text("new_status").notNull(),
    restrictionType: text("restriction_type").notNull().default("MANUAL_REVIEW"),
    reason: text("reason").notNull().default(""),
    disclaimerMessage: text("disclaimer_message").notNull().default(""),
    resolutionNote: text("resolution_note"),
    restrictedByUserId: text("restricted_by_user_id"),
    restrictedByEmail: text("restricted_by_email"),
    restrictedByRole: text("restricted_by_role"),
    restrictedAt: text("restricted_at"),
    restoredByUserId: text("restored_by_user_id"),
    restoredByEmail: text("restored_by_email"),
    restoredByRole: text("restored_by_role"),
    restoredAt: text("restored_at"),
    actorUserId: text("actor_user_id").notNull(),
    actorEmail: text("actor_email").notNull(),
    actorRole: text("actor_role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("idx_wr_history_user_created").on(table.userId, table.createdAt),
    index("idx_wr_history_created").on(table.createdAt)
  ]
);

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
import { and, desc, eq, inArray, or, sql as sql2 } from "drizzle-orm";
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
var ensureTablesInFlight = null;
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
var ALL_SCHEMA_TABLE_DDLS = [
  [
    "users",
    `CREATE TABLE IF NOT EXISTS users (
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
    );`
  ],
  [
    "wallets",
    `CREATE TABLE IF NOT EXISTS wallets (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      currency TEXT NOT NULL DEFAULT 'GHS',
      available_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      pending_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_deposits NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_withdrawals NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_stakes NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      total_winnings NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "transactions",
    `CREATE TABLE IF NOT EXISTS transactions (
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
    );`
  ],
  [
    "leagues",
    `CREATE TABLE IF NOT EXISTS leagues (
      id TEXT PRIMARY KEY,
      external_id TEXT,
      provider TEXT NOT NULL DEFAULT 'CATALOG',
      name TEXT NOT NULL,
      country TEXT NOT NULL,
      category TEXT NOT NULL,
      badge_code TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 100
    );`
  ],
  [
    "teams",
    `CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      external_id TEXT,
      provider TEXT NOT NULL DEFAULT 'CATALOG',
      name TEXT NOT NULL,
      short_name TEXT NOT NULL,
      country TEXT NOT NULL,
      primary_color TEXT NOT NULL,
      secondary_color TEXT NOT NULL,
      rating NUMERIC(6, 2) NOT NULL DEFAULT 1500.00,
      avg_goals_scored NUMERIC(5, 2) NOT NULL DEFAULT 1.40,
      avg_goals_conceded NUMERIC(5, 2) NOT NULL DEFAULT 1.20,
      recent_form TEXT NOT NULL DEFAULT 'WDLWW'
    );`
  ],
  [
    "standings",
    `CREATE TABLE IF NOT EXISTS standings (
      id SERIAL PRIMARY KEY,
      league_id TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      played INTEGER NOT NULL DEFAULT 0,
      won INTEGER NOT NULL DEFAULT 0,
      drawn INTEGER NOT NULL DEFAULT 0,
      lost INTEGER NOT NULL DEFAULT 0,
      gf INTEGER NOT NULL DEFAULT 0,
      ga INTEGER NOT NULL DEFAULT 0,
      points INTEGER NOT NULL DEFAULT 0
    );`
  ],
  [
    "fixtures",
    `CREATE TABLE IF NOT EXISTS fixtures (
      id TEXT PRIMARY KEY,
      external_id TEXT,
      provider TEXT NOT NULL DEFAULT 'CATALOG',
      league_id TEXT NOT NULL REFERENCES leagues(id) ON DELETE CASCADE,
      home_team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      away_team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      kickoff_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'UPCOMING',
      minute INTEGER NOT NULL DEFAULT 0,
      home_score INTEGER NOT NULL DEFAULT 0,
      away_score INTEGER NOT NULL DEFAULT 0,
      popular BOOLEAN NOT NULL DEFAULT FALSE,
      h2h_home_edge NUMERIC(5, 3) NOT NULL DEFAULT 0.000,
      venue TEXT NOT NULL DEFAULT '',
      events JSONB NOT NULL DEFAULT '[]'::jsonb,
      external_bookmaker_odds JSONB,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "markets",
    `CREATE TABLE IF NOT EXISTS markets (
      key TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      margin_percent NUMERIC(5, 2) NOT NULL DEFAULT 6.00,
      min_odds NUMERIC(6, 2) NOT NULL DEFAULT 1.05,
      max_odds NUMERIC(8, 2) NOT NULL DEFAULT 250.00
    );`
  ],
  [
    "bets",
    `CREATE TABLE IF NOT EXISTS bets (
      id TEXT PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sub_admin_id TEXT,
      bet_type TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'SANDBOX',
      stake_ghs NUMERIC(14, 2) NOT NULL,
      combined_odds NUMERIC(12, 4) NOT NULL,
      potential_win_ghs NUMERIC(14, 2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      settled_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "bet_selections",
    `CREATE TABLE IF NOT EXISTS bet_selections (
      id SERIAL PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      fixture_id TEXT NOT NULL,
      match_label TEXT NOT NULL,
      league_name TEXT NOT NULL,
      market_key TEXT NOT NULL,
      market_label TEXT NOT NULL,
      selection_key TEXT NOT NULL,
      selection_label TEXT NOT NULL,
      odds_taken NUMERIC(8, 2) NOT NULL,
      odds_source TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING'
    );`
  ],
  [
    "bet_slips",
    `CREATE TABLE IF NOT EXISTS bet_slips (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      bet_type TEXT NOT NULL DEFAULT 'MULTIPLE',
      stake_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      combined_odds NUMERIC(12, 4) NOT NULL DEFAULT 1.0000,
      potential_win_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      selections JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'OPEN',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "booking_codes",
    `CREATE TABLE IF NOT EXISTS booking_codes (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      slip_id TEXT REFERENCES bet_slips(id) ON DELETE SET NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bet_type TEXT NOT NULL DEFAULT 'MULTIPLE',
      stake_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      combined_odds NUMERIC(12, 4) NOT NULL,
      potential_return_ghs NUMERIC(14, 2) NOT NULL,
      selections JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'BOOKED',
      linked_bet_id TEXT,
      expires_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "accepted_bets",
    `CREATE TABLE IF NOT EXISTS accepted_bets (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      booking_code TEXT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reference TEXT NOT NULL UNIQUE,
      mode TEXT NOT NULL DEFAULT 'SANDBOX',
      bet_type TEXT NOT NULL,
      stake_ghs NUMERIC(14, 2) NOT NULL,
      combined_odds NUMERIC(12, 4) NOT NULL,
      potential_return_ghs NUMERIC(14, 2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "bet_history",
    `CREATE TABLE IF NOT EXISTS bet_history (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reference TEXT NOT NULL,
      booking_code TEXT,
      bet_type TEXT NOT NULL,
      mode TEXT NOT NULL,
      outcome TEXT NOT NULL,
      stake_ghs NUMERIC(14, 2) NOT NULL,
      combined_odds NUMERIC(12, 4) NOT NULL,
      final_return_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
      selections_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
      settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "cashout_requests",
    `CREATE TABLE IF NOT EXISTS cashout_requests (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      idempotency_key TEXT NOT NULL UNIQUE,
      requested_amount_ghs NUMERIC(14, 2),
      provider_quote_ghs NUMERIC(14, 2),
      status TEXT NOT NULL DEFAULT 'UNAVAILABLE',
      provider_note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "payment_providers",
    `CREATE TABLE IF NOT EXISTS payment_providers (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      mode TEXT NOT NULL DEFAULT 'SANDBOX',
      supports_direct_init BOOLEAN NOT NULL DEFAULT TRUE,
      supports_webhook BOOLEAN NOT NULL DEFAULT TRUE,
      min_deposit_ghs NUMERIC(12, 2) NOT NULL DEFAULT 5.00,
      max_deposit_ghs NUMERIC(12, 2) NOT NULL DEFAULT 50000.00,
      min_withdraw_ghs NUMERIC(12, 2) NOT NULL DEFAULT 20.00,
      max_withdraw_ghs NUMERIC(12, 2) NOT NULL DEFAULT 25000.00,
      docs_url TEXT NOT NULL DEFAULT '',
      env_keys JSONB NOT NULL DEFAULT '[]'::jsonb,
      notes TEXT NOT NULL DEFAULT ''
    );`
  ],
  [
    "deposits",
    `CREATE TABLE IF NOT EXISTS deposits (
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
    );`
  ],
  [
    "withdrawals",
    `CREATE TABLE IF NOT EXISTS withdrawals (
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
    );`
  ],
  [
    "webhook_events",
    `CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      provider_code TEXT NOT NULL,
      event_type TEXT NOT NULL,
      reference TEXT,
      signature_valid BOOLEAN NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      processing_status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "sub_admins",
    `CREATE TABLE IF NOT EXISTS sub_admins (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      referral_code TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
      platform_share_percent NUMERIC(5, 2) NOT NULL DEFAULT 30.00,
      agent_share_percent NUMERIC(5, 2) NOT NULL DEFAULT 70.00,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "commissions",
    `CREATE TABLE IF NOT EXISTS commissions (
      id TEXT PRIMARY KEY,
      sub_admin_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      bet_id TEXT NOT NULL,
      bet_reference TEXT NOT NULL,
      eligible_amount_ghs NUMERIC(14, 2) NOT NULL,
      platform_share_ghs NUMERIC(14, 2) NOT NULL,
      agent_share_ghs NUMERIC(14, 2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACCRUED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "notifications",
    `CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read_by JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "promotions",
    `CREATE TABLE IF NOT EXISTS promotions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      description TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      min_stake_ghs NUMERIC(12, 2) NOT NULL DEFAULT 5.00,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      ends_at TEXT NOT NULL
    );`
  ],
  [
    "support_tickets",
    `CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN',
      admin_reply TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "login_history",
    `CREATE TABLE IF NOT EXISTS login_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      ip_address TEXT NOT NULL,
      user_agent TEXT NOT NULL,
      success BOOLEAN NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "audit_logs",
    `CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT,
      details TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "platform_state",
    `CREATE TABLE IF NOT EXISTS platform_state (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "bet_status_history",
    `CREATE TABLE IF NOT EXISTS bet_status_history (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      previous_status TEXT,
      new_status TEXT NOT NULL,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL DEFAULT 'SYSTEM',
      reason TEXT NOT NULL DEFAULT '',
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "match_results",
    `CREATE TABLE IF NOT EXISTS match_results (
      fixture_id TEXT PRIMARY KEY,
      external_id TEXT,
      provider TEXT NOT NULL DEFAULT 'CATALOG',
      home_team TEXT NOT NULL,
      away_team TEXT NOT NULL,
      home_score INTEGER NOT NULL DEFAULT 0,
      away_score INTEGER NOT NULL DEFAULT 0,
      halftime_home_score INTEGER,
      halftime_away_score INTEGER,
      match_status TEXT NOT NULL,
      status_detail TEXT,
      verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "market_settlements",
    `CREATE TABLE IF NOT EXISTS market_settlements (
      id TEXT PRIMARY KEY,
      fixture_id TEXT NOT NULL,
      market_key TEXT NOT NULL,
      selection_key TEXT NOT NULL,
      outcome TEXT NOT NULL,
      void_reason TEXT,
      result_score TEXT,
      settled_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "cashout_offers",
    `CREATE TABLE IF NOT EXISTS cashout_offers (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      offered_amount_pesewas INTEGER NOT NULL,
      offered_amount_ghs NUMERIC(14, 2) NOT NULL,
      max_quote_pesewas INTEGER NOT NULL,
      max_quote_ghs NUMERIC(14, 2) NOT NULL,
      pricing_margin_percent NUMERIC(5, 2) NOT NULL DEFAULT 6.00,
      pricing_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "cashout_transactions",
    `CREATE TABLE IF NOT EXISTS cashout_transactions (
      id TEXT PRIMARY KEY,
      offer_id TEXT REFERENCES cashout_offers(id) ON DELETE SET NULL,
      bet_id TEXT NOT NULL UNIQUE REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      idempotency_key TEXT NOT NULL UNIQUE,
      amount_pesewas INTEGER NOT NULL,
      amount_ghs NUMERIC(14, 2) NOT NULL,
      max_quote_pesewas INTEGER NOT NULL,
      is_partial BOOLEAN NOT NULL DEFAULT FALSE,
      wallet_tx_id TEXT,
      status TEXT NOT NULL DEFAULT 'COMPLETED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "wallet_transactions",
    `CREATE TABLE IF NOT EXISTS wallet_transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bet_id TEXT,
      reference TEXT NOT NULL UNIQUE,
      idempotency_key TEXT NOT NULL UNIQUE,
      tx_type TEXT NOT NULL,
      amount_pesewas INTEGER NOT NULL,
      amount_ghs NUMERIC(14, 2) NOT NULL,
      balance_before_pesewas INTEGER NOT NULL,
      balance_after_pesewas INTEGER NOT NULL,
      description TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "bet_audit_logs",
    `CREATE TABLE IF NOT EXISTS bet_audit_logs (
      id TEXT PRIMARY KEY,
      bet_id TEXT NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
      user_id TEXT,
      actor_user_id TEXT,
      actor_email TEXT NOT NULL DEFAULT 'SYSTEM',
      actor_role TEXT NOT NULL DEFAULT 'SYSTEM',
      action TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      before_state JSONB NOT NULL DEFAULT '{}'::jsonb,
      after_state JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "financial_security_alerts",
    `CREATE TABLE IF NOT EXISTS financial_security_alerts (
      id TEXT PRIMARY KEY,
      alert_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'HIGH',
      user_id TEXT,
      user_email TEXT,
      actor_user_id TEXT,
      actor_email TEXT,
      related_entity_id TEXT,
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'OPEN',
      resolved_by TEXT,
      resolved_at TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ],
  [
    "withdrawal_restrictions",
    `CREATE TABLE IF NOT EXISTS withdrawal_restrictions (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      user_email TEXT NOT NULL,
      user_account_id TEXT NOT NULL DEFAULT '',
      user_full_name TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ACTIVE',
      restriction_type TEXT NOT NULL DEFAULT 'MANUAL_REVIEW',
      reason TEXT NOT NULL DEFAULT '',
      disclaimer_message TEXT NOT NULL DEFAULT '',
      restricted_by_user_id TEXT,
      restricted_by_email TEXT,
      restricted_by_role TEXT,
      restricted_at TEXT,
      updated_by_user_id TEXT,
      updated_by_email TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      restored_by_user_id TEXT,
      restored_by_email TEXT,
      restored_by_role TEXT,
      restored_at TEXT,
      resolution_note TEXT
    );`
  ],
  [
    "withdrawal_restriction_history",
    `CREATE TABLE IF NOT EXISTS withdrawal_restriction_history (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_email TEXT NOT NULL,
      user_account_id TEXT NOT NULL DEFAULT '',
      user_full_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      previous_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      restriction_type TEXT NOT NULL DEFAULT 'MANUAL_REVIEW',
      reason TEXT NOT NULL DEFAULT '',
      disclaimer_message TEXT NOT NULL DEFAULT '',
      resolution_note TEXT,
      restricted_by_user_id TEXT,
      restricted_by_email TEXT,
      restricted_by_role TEXT,
      restricted_at TEXT,
      restored_by_user_id TEXT,
      restored_by_email TEXT,
      restored_by_role TEXT,
      restored_at TEXT,
      actor_user_id TEXT NOT NULL,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`
  ]
];
var IDEMPOTENT_BETTING_COLUMN_MIGRATIONS = [
  ["bets", "booking_code", `ALTER TABLE bets ADD COLUMN IF NOT EXISTS booking_code TEXT;`],
  ["bets", "actual_payout_ghs", `ALTER TABLE bets ADD COLUMN IF NOT EXISTS actual_payout_ghs NUMERIC(14, 2) DEFAULT 0.00;`],
  ["bets", "profit_ghs", `ALTER TABLE bets ADD COLUMN IF NOT EXISTS profit_ghs NUMERIC(14, 2) DEFAULT 0.00;`],
  ["bets", "cashed_out_amount_ghs", `ALTER TABLE bets ADD COLUMN IF NOT EXISTS cashed_out_amount_ghs NUMERIC(14, 2);`],
  ["bets", "is_partial_cashout", `ALTER TABLE bets ADD COLUMN IF NOT EXISTS is_partial_cashout BOOLEAN NOT NULL DEFAULT FALSE;`],
  ["bets", "void_reason", `ALTER TABLE bets ADD COLUMN IF NOT EXISTS void_reason TEXT;`],
  ["bets", "settlement_error", `ALTER TABLE bets ADD COLUMN IF NOT EXISTS settlement_error TEXT;`],
  ["bets", "cashout_locked_at", `ALTER TABLE bets ADD COLUMN IF NOT EXISTS cashout_locked_at TIMESTAMPTZ;`],
  ["bet_selections", "home_team", `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS home_team TEXT;`],
  ["bet_selections", "away_team", `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS away_team TEXT;`],
  ["bet_selections", "home_team_logo", `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS home_team_logo TEXT;`],
  ["bet_selections", "away_team_logo", `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS away_team_logo TEXT;`],
  ["bet_selections", "kickoff_at", `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS kickoff_at TEXT;`],
  ["bet_selections", "void_reason", `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS void_reason TEXT;`],
  ["bet_selections", "final_score", `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS final_score TEXT;`],
  ["bet_selections", "settled_at", `ALTER TABLE bet_selections ADD COLUMN IF NOT EXISTS settled_at TEXT;`],
  ["bet_history", "profit_ghs", `ALTER TABLE bet_history ADD COLUMN IF NOT EXISTS profit_ghs NUMERIC(14, 2) NOT NULL DEFAULT 0.00;`],
  ["bet_history", "void_reason", `ALTER TABLE bet_history ADD COLUMN IF NOT EXISTS void_reason TEXT;`],
  ["transactions", "user_email", `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS user_email TEXT;`],
  ["transactions", "status", `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'COMPLETED';`],
  ["transactions", "direction", `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS direction TEXT NOT NULL DEFAULT 'CREDIT';`],
  ["transactions", "related_bet_id", `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS related_bet_id TEXT;`],
  ["transactions", "admin_id", `ALTER TABLE transactions ADD COLUMN IF NOT EXISTS admin_id TEXT;`]
];
var IDEMPOTENT_BETTING_INDEXES = [
  ["idx_bets_user_status", `CREATE INDEX IF NOT EXISTS idx_bets_user_status ON bets (user_id, status);`],
  ["idx_bets_created_at", `CREATE INDEX IF NOT EXISTS idx_bets_created_at ON bets (created_at);`],
  ["idx_bets_status", `CREATE INDEX IF NOT EXISTS idx_bets_status ON bets (status);`],
  ["idx_bet_selections_bet_id", `CREATE INDEX IF NOT EXISTS idx_bet_selections_bet_id ON bet_selections (bet_id);`],
  ["idx_bet_selections_fixture_id", `CREATE INDEX IF NOT EXISTS idx_bet_selections_fixture_id ON bet_selections (fixture_id);`],
  ["idx_bet_history_user_outcome", `CREATE INDEX IF NOT EXISTS idx_bet_history_user_outcome ON bet_history (user_id, outcome);`],
  ["idx_bet_history_bet_id", `CREATE INDEX IF NOT EXISTS idx_bet_history_bet_id ON bet_history (bet_id);`],
  ["idx_bet_status_history_bet_id", `CREATE INDEX IF NOT EXISTS idx_bet_status_history_bet_id ON bet_status_history (bet_id);`],
  ["idx_bet_status_history_created_at", `CREATE INDEX IF NOT EXISTS idx_bet_status_history_created_at ON bet_status_history (created_at);`],
  ["idx_match_results_status", `CREATE INDEX IF NOT EXISTS idx_match_results_status ON match_results (match_status);`],
  ["uq_market_settlements_fixture_market_sel", `CREATE UNIQUE INDEX IF NOT EXISTS uq_market_settlements_fixture_market_sel ON market_settlements (fixture_id, market_key, selection_key);`],
  ["idx_market_settlements_fixture", `CREATE INDEX IF NOT EXISTS idx_market_settlements_fixture ON market_settlements (fixture_id);`],
  ["idx_cashout_offers_bet_id", `CREATE INDEX IF NOT EXISTS idx_cashout_offers_bet_id ON cashout_offers (bet_id);`],
  ["idx_cashout_offers_user_id", `CREATE INDEX IF NOT EXISTS idx_cashout_offers_user_id ON cashout_offers (user_id);`],
  ["idx_cashout_offers_expires_at", `CREATE INDEX IF NOT EXISTS idx_cashout_offers_expires_at ON cashout_offers (expires_at);`],
  ["idx_cashout_transactions_user_id", `CREATE INDEX IF NOT EXISTS idx_cashout_transactions_user_id ON cashout_transactions (user_id);`],
  ["idx_cashout_transactions_created_at", `CREATE INDEX IF NOT EXISTS idx_cashout_transactions_created_at ON cashout_transactions (created_at);`],
  ["idx_wallet_transactions_user_id", `CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user_id ON wallet_transactions (user_id);`],
  ["idx_wallet_transactions_bet_id", `CREATE INDEX IF NOT EXISTS idx_wallet_transactions_bet_id ON wallet_transactions (bet_id);`],
  ["idx_wallet_transactions_created_at", `CREATE INDEX IF NOT EXISTS idx_wallet_transactions_created_at ON wallet_transactions (created_at);`],
  ["idx_bet_audit_logs_bet_id", `CREATE INDEX IF NOT EXISTS idx_bet_audit_logs_bet_id ON bet_audit_logs (bet_id);`],
  ["idx_bet_audit_logs_created_at", `CREATE INDEX IF NOT EXISTS idx_bet_audit_logs_created_at ON bet_audit_logs (created_at);`],
  ["idx_transactions_user_created", `CREATE INDEX IF NOT EXISTS idx_transactions_user_created ON transactions (user_id, created_at);`],
  ["idx_transactions_type", `CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions (type);`],
  ["idx_transactions_related_bet", `CREATE INDEX IF NOT EXISTS idx_transactions_related_bet ON transactions (related_bet_id);`],
  ["idx_fin_sec_alerts_status_created", `CREATE INDEX IF NOT EXISTS idx_fin_sec_alerts_status_created ON financial_security_alerts (status, created_at);`],
  ["idx_fin_sec_alerts_type", `CREATE INDEX IF NOT EXISTS idx_fin_sec_alerts_type ON financial_security_alerts (alert_type);`],
  ["idx_withdrawal_restrictions_status", `CREATE INDEX IF NOT EXISTS idx_withdrawal_restrictions_status ON withdrawal_restrictions (status);`],
  ["idx_withdrawal_restrictions_email", `CREATE INDEX IF NOT EXISTS idx_withdrawal_restrictions_email ON withdrawal_restrictions (user_email);`],
  ["idx_wr_history_user_created", `CREATE INDEX IF NOT EXISTS idx_wr_history_user_created ON withdrawal_restriction_history (user_id, created_at);`],
  ["idx_wr_history_created", `CREATE INDEX IF NOT EXISTS idx_wr_history_created ON withdrawal_restriction_history (created_at);`]
];
async function ensureAuthTablesExist() {
  if (!isSqlConfigured() || authTablesVerified) return;
  if (ensureTablesInFlight) {
    return ensureTablesInFlight;
  }
  ensureTablesInFlight = (async () => {
    const pool = createPool();
    const [existingRes, colRes, idxRes] = await Promise.all([
      withPgRetry(
        () => pool.query(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`
        )
      ),
      withPgRetry(
        () => pool.query(
          `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name IN ('bets', 'bet_selections', 'bet_history', 'transactions')`
        )
      ),
      withPgRetry(
        () => pool.query(
          `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`
        )
      )
    ]);
    const existingTables = new Set(existingRes.rows.map((r) => r.table_name));
    for (const [tableName, ddl] of ALL_SCHEMA_TABLE_DDLS) {
      if (!existingTables.has(tableName)) {
        try {
          await withPgRetry(() => pool.query(ddl));
          existingTables.add(tableName);
        } catch (err) {
          if (getPgCode(err) !== "42501") throw err;
        }
      }
    }
    if (!existingTables.has("withdrawal_restrictions") || !existingTables.has("withdrawal_restriction_history")) {
      usePlatformStateForWithdrawalRestrictions = true;
    }
    const existingCols = new Set(colRes.rows.map((r) => `${r.table_name}.${r.column_name}`));
    for (const [tableName, colName, stmt] of IDEMPOTENT_BETTING_COLUMN_MIGRATIONS) {
      if (!existingCols.has(`${tableName}.${colName}`)) {
        try {
          await withPgRetry(() => pool.query(stmt));
        } catch (err) {
          const code = getPgCode(err);
          if (code !== "42501" && code !== "42P01") throw err;
        }
      }
    }
    const existingIndexes = new Set(idxRes.rows.map((r) => r.indexname));
    for (const [idxName, stmt] of IDEMPOTENT_BETTING_INDEXES) {
      if (!existingIndexes.has(idxName)) {
        try {
          await withPgRetry(() => pool.query(stmt));
        } catch (err) {
          const code = getPgCode(err);
          if (code !== "42501" && code !== "42P01") throw err;
        }
      }
    }
    authTablesVerified = true;
  })().finally(() => {
    ensureTablesInFlight = null;
  });
  return ensureTablesInFlight;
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
    userEmail: tx.userEmail ?? null,
    type: tx.type,
    status: tx.status ?? "COMPLETED",
    direction: tx.direction ?? void 0,
    relatedBetId: tx.relatedBetId ?? null,
    adminId: tx.adminId ?? null,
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
async function loadSqlBookingCodes() {
  if (!isSqlConfigured()) return null;
  const runLookup = async () => {
    const db = getDb();
    const rows = await db.select().from(platformState).where(eq(platformState.key, "booking_codes")).limit(1);
    const val = rows[0]?.value;
    if (Array.isArray(val)) {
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
async function upsertSqlBookingCodes(codes) {
  if (!isSqlConfigured()) return;
  const bounded = codes.slice(0, 500);
  const runUpsert = async () => {
    const db = getDb();
    await db.insert(platformState).values({
      key: "booking_codes",
      value: toSafeJsonb(bounded),
      updatedAt: /* @__PURE__ */ new Date()
    }).onConflictDoUpdate({
      target: platformState.key,
      set: {
        value: toSafeJsonb(bounded),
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
async function upsertSqlSettledBetAndPayout(bet, wallet, tx, historyEntry, cashoutRequest) {
  if (!isSqlConfigured()) return;
  const runUpsert = async () => {
    const db = getDb();
    const actualPayoutGhs = bet.actualPayoutGhs !== void 0 ? Number(bet.actualPayoutGhs) : bet.status === "WON" ? Number(bet.potentialWinGhs) : bet.status === "CASHED_OUT" ? Number(bet.cashedOutAmountGhs ?? 0) : bet.status === "VOID" || bet.status === "CANCELLED" ? Number(bet.stakeGhs) : 0;
    const profitGhs = bet.profitGhs !== void 0 ? Number(bet.profitGhs) : bet.status === "PENDING" ? 0 : Number((actualPayoutGhs - Number(bet.stakeGhs)).toFixed(2));
    await db.insert(bets).values({
      id: bet.id,
      reference: bet.reference,
      bookingCode: bet.bookingCode ?? null,
      idempotencyKey: bet.idempotencyKey,
      userId: bet.userId,
      subAdminId: bet.subAdminId,
      betType: bet.betType,
      mode: bet.mode,
      stakeGhs: String(bet.stakeGhs),
      combinedOdds: String(bet.combinedOdds),
      potentialWinGhs: String(bet.potentialWinGhs),
      actualPayoutGhs: actualPayoutGhs.toFixed(2),
      profitGhs: profitGhs.toFixed(2),
      cashedOutAmountGhs: bet.cashedOutAmountGhs !== null && bet.cashedOutAmountGhs !== void 0 ? Number(bet.cashedOutAmountGhs).toFixed(2) : null,
      isPartialCashout: Boolean(bet.isPartialCashout),
      voidReason: bet.voidReason ?? null,
      settlementError: bet.settlementError ?? null,
      status: bet.status,
      settledAt: bet.settledAt,
      createdAt: new Date(bet.createdAt)
    }).onConflictDoUpdate({
      target: bets.id,
      set: {
        bookingCode: bet.bookingCode ?? null,
        status: bet.status,
        settledAt: bet.settledAt,
        combinedOdds: String(bet.combinedOdds),
        potentialWinGhs: String(bet.potentialWinGhs),
        actualPayoutGhs: actualPayoutGhs.toFixed(2),
        profitGhs: profitGhs.toFixed(2),
        cashedOutAmountGhs: bet.cashedOutAmountGhs !== null && bet.cashedOutAmountGhs !== void 0 ? Number(bet.cashedOutAmountGhs).toFixed(2) : null,
        isPartialCashout: Boolean(bet.isPartialCashout),
        voidReason: bet.voidReason ?? null,
        settlementError: bet.settlementError ?? null
      }
    });
    if (bet.selections.length > 0) {
      await db.delete(betSelections).where(eq(betSelections.betId, bet.id));
      await db.insert(betSelections).values(
        bet.selections.map((sel) => ({
          betId: bet.id,
          fixtureId: sel.fixtureId,
          matchLabel: sel.matchLabel,
          homeTeam: sel.homeTeam ?? null,
          awayTeam: sel.awayTeam ?? null,
          homeTeamLogo: sel.homeTeamLogo ?? null,
          awayTeamLogo: sel.awayTeamLogo ?? null,
          leagueName: sel.leagueName,
          kickoffAt: sel.kickoffAt ?? null,
          marketKey: sel.marketKey,
          marketLabel: sel.marketLabel,
          selectionKey: sel.selectionKey,
          selectionLabel: sel.selectionLabel,
          oddsTaken: String(sel.oddsTaken),
          oddsSource: sel.oddsSource,
          status: sel.status,
          voidReason: sel.voidReason ?? null,
          finalScore: sel.finalScore ?? null,
          settledAt: sel.settledAt ?? null
        }))
      );
    }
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
        userEmail: tx.userEmail ?? null,
        type: tx.type,
        status: tx.status ?? "COMPLETED",
        direction: tx.direction ?? (tx.type === "BET_STAKE" ? "DEBIT" : "CREDIT"),
        relatedBetId: tx.relatedBetId ?? bet.id,
        adminId: tx.adminId ?? null,
        debitAccount: tx.debitAccount,
        creditAccount: tx.creditAccount,
        amountGhs: String(tx.amountGhs),
        balanceBeforeGhs: String(tx.balanceBeforeGhs),
        balanceAfterGhs: String(tx.balanceAfterGhs),
        description: tx.description,
        metadata: toSafeJsonb(tx.metadata),
        createdAt: new Date(tx.createdAt)
      }).onConflictDoNothing({ target: transactions.id });
      await db.insert(walletTransactions).values({
        id: `wtx_${tx.id}`,
        userId: tx.userId,
        betId: bet.id,
        reference: tx.reference,
        idempotencyKey: tx.idempotencyKey,
        txType: tx.type,
        amountPesewas: Math.round(Number(tx.amountGhs) * 100),
        amountGhs: Number(tx.amountGhs).toFixed(2),
        balanceBeforePesewas: Math.round(Number(tx.balanceBeforeGhs) * 100),
        balanceAfterPesewas: Math.round(Number(tx.balanceAfterGhs) * 100),
        description: tx.description,
        metadata: toSafeJsonb(tx.metadata),
        createdAt: new Date(tx.createdAt)
      }).onConflictDoNothing({ target: walletTransactions.idempotencyKey });
    }
    if (historyEntry) {
      const hProfit = historyEntry.profitGhs !== void 0 ? Number(historyEntry.profitGhs) : Number((Number(historyEntry.finalReturnGhs) - Number(historyEntry.stakeGhs)).toFixed(2));
      await db.insert(betHistory).values({
        id: historyEntry.id,
        betId: historyEntry.betId,
        userId: historyEntry.userId,
        reference: historyEntry.reference,
        bookingCode: historyEntry.bookingCode,
        betType: historyEntry.betType,
        mode: historyEntry.mode,
        outcome: historyEntry.outcome,
        stakeGhs: String(historyEntry.stakeGhs),
        combinedOdds: String(historyEntry.combinedOdds),
        finalReturnGhs: String(historyEntry.finalReturnGhs),
        profitGhs: hProfit.toFixed(2),
        voidReason: historyEntry.voidReason ?? bet.voidReason ?? null,
        selectionsSnapshot: toSafeJsonb(historyEntry.selections),
        settledAt: new Date(historyEntry.settledAt)
      }).onConflictDoUpdate({
        target: betHistory.id,
        set: {
          outcome: historyEntry.outcome,
          combinedOdds: String(historyEntry.combinedOdds),
          finalReturnGhs: String(historyEntry.finalReturnGhs),
          profitGhs: hProfit.toFixed(2),
          voidReason: historyEntry.voidReason ?? bet.voidReason ?? null,
          selectionsSnapshot: toSafeJsonb(historyEntry.selections),
          settledAt: new Date(historyEntry.settledAt)
        }
      });
    }
    if (cashoutRequest) {
      await db.insert(cashoutRequests).values({
        id: cashoutRequest.id,
        betId: cashoutRequest.betId,
        userId: cashoutRequest.userId,
        idempotencyKey: cashoutRequest.idempotencyKey,
        requestedAmountGhs: cashoutRequest.requestedAmountGhs !== null ? String(cashoutRequest.requestedAmountGhs) : null,
        providerQuoteGhs: cashoutRequest.providerQuoteGhs !== null ? String(cashoutRequest.providerQuoteGhs) : null,
        status: cashoutRequest.status,
        providerNote: cashoutRequest.providerNote,
        createdAt: new Date(cashoutRequest.createdAt)
      }).onConflictDoNothing({ target: cashoutRequests.id });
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
      const userRes = await client.query(
        "SELECT email FROM users WHERE id = $1 LIMIT 1",
        [input.userId]
      );
      const userEmail = userRes.rows[0]?.email ?? null;
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          debit_account, credit_account, amount_ghs,
          balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,'COMPLETED','CREDIT',$7,$8,$9,$10,$11,$12,$13::jsonb,$14)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.userId,
          userEmail,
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
          userEmail: tOut.user_email ?? userEmail,
          type: tOut.type,
          status: tOut.status ?? "COMPLETED",
          direction: tOut.direction ?? "CREDIT",
          relatedBetId: tOut.related_bet_id ?? null,
          adminId: tOut.admin_id ?? null,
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
  await ensureAuthTablesExist();
  try {
    return await withPgRetry(runLookup);
  } catch (err) {
    if (getPgCode(err) === "42P01") {
      authTablesVerified = false;
      await ensureAuthTablesExist();
      return await withPgRetry(runLookup);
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
      }).onConflictDoNothing({ target: wallets.userId });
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
    const userRows = await db.select().from(users).where(sql2`LOWER(TRIM(${users.email})) = ${normalized}`).limit(1);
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
  await ensureAuthTablesExist();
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
      }).onConflictDoNothing({ target: wallets.userId });
    }
    for (const tx of store.transactions.slice(0, 100)) {
      await db.insert(transactions).values({
        id: tx.id,
        reference: tx.reference,
        idempotencyKey: tx.idempotencyKey,
        userId: tx.userId,
        userEmail: tx.userEmail ?? null,
        type: tx.type,
        status: tx.status ?? "COMPLETED",
        direction: tx.direction ?? (tx.type === "BET_STAKE" || tx.type === "WITHDRAWAL_HOLD" ? "DEBIT" : "CREDIT"),
        relatedBetId: tx.relatedBetId ?? null,
        adminId: tx.adminId ?? null,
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
  const runLoad = async () => {
    await ensureAuthTablesExist();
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
      sqlBetHistory,
      sqlCashoutReqs,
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
      sqlState,
      sqlWithdrawalRestrictions,
      sqlWithdrawalRestrictionHistory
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
      db.select().from(betHistory),
      db.select().from(cashoutRequests),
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
      db.select().from(platformState).where(eq(platformState.key, "settings")).limit(1),
      loadAllSqlWithdrawalRestrictions().catch(() => []),
      loadSqlWithdrawalRestrictionHistory(500).catch(() => [])
    ]);
    const cashoutByBetId = /* @__PURE__ */ new Map();
    for (const cr of sqlCashoutReqs) {
      if (cr.status === "COMPLETED" && cr.requestedAmountGhs !== null) {
        cashoutByBetId.set(cr.betId, {
          amount: Number(cr.requestedAmountGhs),
          quote: cr.providerQuoteGhs !== null ? Number(cr.providerQuoteGhs) : null
        });
      }
    }
    const historyByBetId = /* @__PURE__ */ new Map();
    for (const bh of sqlBetHistory) {
      if (bh.outcome === "CASHED_OUT") {
        historyByBetId.set(bh.betId, Number(bh.finalReturnGhs));
      }
    }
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
      markets: (() => {
        if (sqlMarkets.length === 0) return seedFallback.markets;
        const loaded = sqlMarkets.map((m) => ({
          key: m.key,
          label: m.label,
          enabled: m.enabled,
          marginPercent: Number(m.marginPercent),
          minOdds: Number(m.minOdds),
          maxOdds: Number(m.maxOdds)
        }));
        const existingKeys = new Set(loaded.map((m) => m.key));
        const additions = seedFallback.markets.filter((m) => !existingKeys.has(m.key));
        return [...loaded, ...additions];
      })(),
      bets: sqlBets.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((b) => {
        const co = cashoutByBetId.get(b.id);
        const histAmt = historyByBetId.get(b.id);
        const cashedOutAmountGhs = b.cashedOutAmountGhs !== null && b.cashedOutAmountGhs !== void 0 ? Number(b.cashedOutAmountGhs) : b.status === "CASHED_OUT" ? co?.amount ?? histAmt ?? null : null;
        const isPartialCashout = b.isPartialCashout || (b.status === "CASHED_OUT" && co?.quote !== null && co?.quote !== void 0 ? co.amount < co.quote - 5e-3 : void 0);
        return {
          id: b.id,
          reference: b.reference,
          bookingCode: b.bookingCode ?? null,
          idempotencyKey: b.idempotencyKey,
          userId: b.userId,
          subAdminId: b.subAdminId,
          betType: b.betType,
          mode: b.mode,
          stakeGhs: Number(b.stakeGhs),
          combinedOdds: Number(b.combinedOdds),
          potentialWinGhs: Number(b.potentialWinGhs),
          actualPayoutGhs: b.actualPayoutGhs !== null && b.actualPayoutGhs !== void 0 ? Number(b.actualPayoutGhs) : void 0,
          profitGhs: b.profitGhs !== null && b.profitGhs !== void 0 ? Number(b.profitGhs) : void 0,
          voidReason: b.voidReason ?? null,
          settlementError: b.settlementError ?? null,
          status: b.status,
          cashedOutAmountGhs,
          isPartialCashout,
          settledAt: b.settledAt,
          createdAt: b.createdAt.toISOString(),
          selections: sqlBetSels.filter((s) => s.betId === b.id).map((s) => ({
            fixtureId: s.fixtureId,
            matchLabel: s.matchLabel,
            homeTeam: s.homeTeam ?? void 0,
            awayTeam: s.awayTeam ?? void 0,
            homeTeamLogo: s.homeTeamLogo ?? null,
            awayTeamLogo: s.awayTeamLogo ?? null,
            leagueName: s.leagueName,
            kickoffAt: s.kickoffAt ?? void 0,
            marketKey: s.marketKey,
            marketLabel: s.marketLabel,
            selectionKey: s.selectionKey,
            selectionLabel: s.selectionLabel,
            oddsTaken: Number(s.oddsTaken),
            oddsSource: s.oddsSource,
            status: s.status,
            voidReason: s.voidReason ?? null,
            finalScore: s.finalScore ?? null,
            settledAt: s.settledAt ?? null
          }))
        };
      }),
      betHistory: sqlBetHistory.sort((a, b) => b.settledAt.getTime() - a.settledAt.getTime()).map((bh) => {
        const co = cashoutByBetId.get(bh.betId);
        return {
          id: bh.id,
          betId: bh.betId,
          userId: bh.userId,
          reference: bh.reference,
          bookingCode: bh.bookingCode,
          betType: bh.betType,
          mode: bh.mode,
          outcome: bh.outcome,
          stakeGhs: Number(bh.stakeGhs),
          combinedOdds: Number(bh.combinedOdds),
          finalReturnGhs: Number(bh.finalReturnGhs),
          profitGhs: Number(bh.profitGhs ?? Number(bh.finalReturnGhs) - Number(bh.stakeGhs)),
          voidReason: bh.voidReason ?? null,
          isPartialCashout: bh.outcome === "CASHED_OUT" && co?.quote !== null && co?.quote !== void 0 ? Number(bh.finalReturnGhs) < co.quote - 5e-3 : void 0,
          selections: bh.selectionsSnapshot ?? [],
          settledAt: bh.settledAt.toISOString()
        };
      }),
      cashoutRequests: sqlCashoutReqs.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).map((cr) => ({
        id: cr.id,
        betId: cr.betId,
        userId: cr.userId,
        idempotencyKey: cr.idempotencyKey,
        requestedAmountGhs: cr.requestedAmountGhs !== null ? Number(cr.requestedAmountGhs) : null,
        providerQuoteGhs: cr.providerQuoteGhs !== null ? Number(cr.providerQuoteGhs) : null,
        status: cr.status,
        providerNote: cr.providerNote,
        createdAt: cr.createdAt.toISOString()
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
      withdrawalRestrictions: sqlWithdrawalRestrictions,
      withdrawalRestrictionHistory: sqlWithdrawalRestrictionHistory,
      settings: sqlState[0]?.value ?? seedFallback.settings
    };
  };
  try {
    return await runLoad();
  } catch (error) {
    if (getPgCode(error) === "42P01") {
      try {
        authTablesVerified = false;
        await ensureAuthTablesExist();
        return await runLoad();
      } catch (retryError) {
        console.error("Failed loading store from Cloud SQL after schema ensure:", retryError);
        throw new Error("Database query failed. Please try again later.", { cause: retryError });
      }
    }
    console.error("Failed loading store from Cloud SQL:", error);
    throw new Error("Database query failed. Please try again later.", { cause: error });
  }
}
async function resetDashboardsInSql(opts) {
  if (!isSqlConfigured()) return;
  await ensureAuthTablesExist();
  const db = getDb();
  await withPgRetry(async () => {
    await db.transaction(async (tx) => {
      const now = /* @__PURE__ */ new Date();
      const isAll = opts.scope === "ALL";
      const userIds = Array.isArray(opts.scopedUserIds) ? opts.scopedUserIds.filter(Boolean) : [];
      if (!isAll && opts.salesOnly && opts.subAdminId) {
        await tx.delete(commissions).where(eq(commissions.subAdminId, opts.subAdminId));
        if (opts.updatedSettings) {
          await tx.insert(platformState).values({
            key: "settings",
            value: toSafeJsonb(opts.updatedSettings),
            updatedAt: now
          }).onConflictDoUpdate({
            target: platformState.key,
            set: {
              value: toSafeJsonb(opts.updatedSettings),
              updatedAt: now
            }
          });
        }
        await tx.insert(auditLogs).values({
          id: opts.auditEntry.id,
          actorUserId: opts.auditEntry.actorUserId,
          actorEmail: opts.auditEntry.actorEmail,
          action: opts.auditEntry.action,
          targetType: opts.auditEntry.targetType,
          targetId: opts.auditEntry.targetId,
          details: opts.auditEntry.details,
          createdAt: new Date(opts.auditEntry.createdAt)
        }).onConflictDoNothing();
        return;
      }
      if (opts.clearBetsAndBookings) {
        if (isAll) {
          await tx.delete(betSelections);
          await tx.delete(acceptedBets);
          await tx.delete(betHistory);
          await tx.delete(cashoutRequests);
          await tx.delete(bets);
          await tx.delete(bookingCodes);
          await tx.delete(betSlips);
          await tx.insert(platformState).values({ key: "booking_codes", value: [], updatedAt: now }).onConflictDoUpdate({
            target: platformState.key,
            set: { value: [], updatedAt: now }
          });
          await tx.insert(platformState).values({ key: "win_celebrations", value: {}, updatedAt: now }).onConflictDoUpdate({
            target: platformState.key,
            set: { value: {}, updatedAt: now }
          });
        } else if (userIds.length > 0 || opts.subAdminId) {
          const betConds = [];
          if (userIds.length > 0) betConds.push(inArray(bets.userId, userIds));
          if (opts.subAdminId) betConds.push(eq(bets.subAdminId, opts.subAdminId));
          const matchingBets = betConds.length > 0 ? await tx.select({ id: bets.id }).from(bets).where(betConds.length === 1 ? betConds[0] : or(...betConds)) : [];
          const betIds = matchingBets.map((b) => b.id);
          if (betIds.length > 0) {
            await tx.delete(betSelections).where(inArray(betSelections.betId, betIds));
            await tx.delete(acceptedBets).where(inArray(acceptedBets.betId, betIds));
            await tx.delete(betHistory).where(inArray(betHistory.betId, betIds));
            await tx.delete(cashoutRequests).where(inArray(cashoutRequests.betId, betIds));
            await tx.delete(bets).where(inArray(bets.id, betIds));
          }
          if (userIds.length > 0) {
            await tx.delete(bookingCodes).where(inArray(bookingCodes.userId, userIds));
            await tx.delete(betSlips).where(inArray(betSlips.userId, userIds));
          }
          if (opts.remainingBookingCodes) {
            await tx.insert(platformState).values({
              key: "booking_codes",
              value: opts.remainingBookingCodes,
              updatedAt: now
            }).onConflictDoUpdate({
              target: platformState.key,
              set: { value: opts.remainingBookingCodes, updatedAt: now }
            });
          }
        }
      }
      if (opts.clearFinancialsAndCommissions) {
        if (isAll) {
          await tx.delete(commissions);
          await tx.delete(deposits);
          await tx.delete(withdrawals);
        } else {
          if (opts.subAdminId) {
            await tx.delete(commissions).where(eq(commissions.subAdminId, opts.subAdminId));
          }
          if (userIds.length > 0) {
            await tx.delete(commissions).where(inArray(commissions.userId, userIds));
            await tx.delete(deposits).where(inArray(deposits.userId, userIds));
            await tx.delete(withdrawals).where(inArray(withdrawals.userId, userIds));
          }
        }
      }
      if (opts.resetWallets) {
        const zeroWallet = {
          availableBalance: "0.00",
          pendingBalance: "0.00",
          totalDeposits: "0.00",
          totalWithdrawals: "0.00",
          totalStakes: "0.00",
          totalWinnings: "0.00",
          updatedAt: now
        };
        if (isAll) {
          await tx.update(wallets).set(zeroWallet);
        } else if (userIds.length > 0) {
          await tx.update(wallets).set(zeroWallet).where(inArray(wallets.userId, userIds));
        }
      }
      if (opts.clearLogsAndSupport) {
        if (isAll) {
          await tx.delete(supportTickets);
          await tx.delete(webhookEvents);
          await tx.delete(notifications);
          await tx.delete(loginHistory);
          await tx.delete(auditLogs);
        } else if (userIds.length > 0) {
          await tx.delete(supportTickets).where(inArray(supportTickets.userId, userIds));
          await tx.delete(notifications).where(inArray(notifications.userId, userIds));
        }
      }
      if (opts.clearNonAdminCustomers) {
        if (isAll) {
          await tx.delete(users).where(eq(users.role, "USER"));
        } else if (opts.subAdminId) {
          await tx.delete(users).where(and(eq(users.role, "USER"), eq(users.referredBySubAdminId, opts.subAdminId)));
        }
      }
      if (isAll && opts.updatedSettings) {
        await tx.insert(platformState).values({
          key: "settings",
          value: toSafeJsonb(opts.updatedSettings),
          updatedAt: now
        }).onConflictDoUpdate({
          target: platformState.key,
          set: {
            value: toSafeJsonb(opts.updatedSettings),
            updatedAt: now
          }
        });
      }
      await tx.insert(auditLogs).values({
        id: opts.auditEntry.id,
        actorUserId: opts.auditEntry.actorUserId,
        actorEmail: opts.auditEntry.actorEmail,
        action: opts.auditEntry.action,
        targetType: opts.auditEntry.targetType,
        targetId: opts.auditEntry.targetId,
        details: opts.auditEntry.details,
        createdAt: new Date(opts.auditEntry.createdAt)
      }).onConflictDoNothing();
    });
  });
}
async function insertSqlBetStatusHistory(entry) {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    await withPgRetry(
      () => db.insert(betStatusHistory).values({
        id: entry.id,
        betId: entry.betId,
        previousStatus: entry.previousStatus,
        newStatus: entry.newStatus,
        actorUserId: entry.actorUserId,
        actorEmail: entry.actorEmail,
        reason: entry.reason,
        metadata: toSafeJsonb(entry.metadata),
        createdAt: new Date(entry.createdAt)
      }).onConflictDoNothing({ target: betStatusHistory.id })
    );
  } catch (err) {
    console.warn("insertSqlBetStatusHistory failed:", err instanceof Error ? err.message : err);
  }
}
async function upsertSqlMatchResult(input) {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    const now = /* @__PURE__ */ new Date();
    await withPgRetry(
      () => db.insert(matchResults).values({
        fixtureId: input.fixtureId,
        externalId: input.externalId ?? null,
        provider: input.provider,
        homeTeam: input.homeTeam,
        awayTeam: input.awayTeam,
        homeScore: input.homeScore,
        awayScore: input.awayScore,
        halftimeHomeScore: input.halftimeHomeScore ?? null,
        halftimeAwayScore: input.halftimeAwayScore ?? null,
        matchStatus: input.matchStatus,
        statusDetail: input.statusDetail ?? null,
        verifiedAt: now,
        updatedAt: now
      }).onConflictDoUpdate({
        target: matchResults.fixtureId,
        set: {
          homeScore: input.homeScore,
          awayScore: input.awayScore,
          halftimeHomeScore: input.halftimeHomeScore ?? null,
          halftimeAwayScore: input.halftimeAwayScore ?? null,
          matchStatus: input.matchStatus,
          statusDetail: input.statusDetail ?? null,
          updatedAt: now
        }
      })
    );
  } catch (err) {
    console.warn("upsertSqlMatchResult failed:", err instanceof Error ? err.message : err);
  }
}
async function upsertSqlMarketSettlement(input) {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    const now = /* @__PURE__ */ new Date();
    await withPgRetry(
      () => db.insert(marketSettlements).values({
        id: input.id,
        fixtureId: input.fixtureId,
        marketKey: input.marketKey,
        selectionKey: input.selectionKey,
        outcome: input.outcome,
        voidReason: input.voidReason ?? null,
        resultScore: input.resultScore ?? null,
        settledAt: now
      }).onConflictDoUpdate({
        target: [
          marketSettlements.fixtureId,
          marketSettlements.marketKey,
          marketSettlements.selectionKey
        ],
        set: {
          outcome: input.outcome,
          voidReason: input.voidReason ?? null,
          resultScore: input.resultScore ?? null,
          settledAt: now
        }
      })
    );
  } catch (err) {
    console.warn("upsertSqlMarketSettlement failed:", err instanceof Error ? err.message : err);
  }
}
async function createSqlCashoutOffer(offer) {
  if (!isSqlConfigured()) return;
  const db = getDb();
  await withPgRetry(
    () => db.insert(cashoutOffers).values({
      id: offer.id,
      betId: offer.betId,
      userId: offer.userId,
      offeredAmountPesewas: offer.offeredAmountPesewas,
      offeredAmountGhs: offer.offeredAmountGhs.toFixed(2),
      maxQuotePesewas: offer.maxQuotePesewas,
      maxQuoteGhs: offer.maxQuoteGhs.toFixed(2),
      pricingMarginPercent: offer.pricingMarginPercent.toFixed(2),
      pricingSnapshot: toSafeJsonb(offer.pricingSnapshot),
      status: offer.status,
      expiresAt: new Date(offer.expiresAt),
      createdAt: new Date(offer.createdAt)
    }).onConflictDoNothing({ target: cashoutOffers.id })
  );
}
async function findSqlCashoutOfferById(offerId) {
  if (!isSqlConfigured()) return null;
  const db = getDb();
  const rows = await withPgRetry(
    () => db.select().from(cashoutOffers).where(eq(cashoutOffers.id, offerId)).limit(1)
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    betId: r.betId,
    userId: r.userId,
    offeredAmountPesewas: r.offeredAmountPesewas,
    offeredAmountGhs: Number(r.offeredAmountGhs),
    maxQuotePesewas: r.maxQuotePesewas,
    maxQuoteGhs: Number(r.maxQuoteGhs),
    pricingMarginPercent: Number(r.pricingMarginPercent),
    pricingSnapshot: r.pricingSnapshot ?? {},
    status: r.status,
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString()
  };
}
async function markSqlCashoutOfferStatus(offerId, status) {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    await withPgRetry(
      () => db.update(cashoutOffers).set({ status }).where(eq(cashoutOffers.id, offerId))
    );
  } catch (err) {
    console.warn("markSqlCashoutOfferStatus failed:", err instanceof Error ? err.message : err);
  }
}
async function insertSqlBetAuditLog(entry) {
  if (!isSqlConfigured()) return;
  try {
    const db = getDb();
    await withPgRetry(
      () => db.insert(betAuditLogs).values({
        id: entry.id,
        betId: entry.betId,
        userId: entry.userId,
        actorUserId: entry.actorUserId,
        actorEmail: entry.actorEmail,
        actorRole: entry.actorRole,
        action: entry.action,
        reason: entry.reason,
        beforeState: toSafeJsonb(entry.beforeState),
        afterState: toSafeJsonb(entry.afterState),
        createdAt: new Date(entry.createdAt)
      }).onConflictDoNothing({ target: betAuditLogs.id })
    );
  } catch (err) {
    console.warn("insertSqlBetAuditLog failed:", err instanceof Error ? err.message : err);
  }
}
async function loadSqlBetDetailsForAdmin(betId) {
  if (!isSqlConfigured()) {
    return { statusHistory: [], cashoutTransactions: [], auditLogs: [] };
  }
  const db = getDb();
  const [histRows, coRows, auditRows] = await Promise.all([
    withPgRetry(
      () => db.select().from(betStatusHistory).where(eq(betStatusHistory.betId, betId)).orderBy(desc(betStatusHistory.createdAt)).limit(50)
    ),
    withPgRetry(
      () => db.select().from(cashoutTransactions).where(eq(cashoutTransactions.betId, betId)).orderBy(desc(cashoutTransactions.createdAt)).limit(10)
    ),
    withPgRetry(
      () => db.select().from(betAuditLogs).where(eq(betAuditLogs.betId, betId)).orderBy(desc(betAuditLogs.createdAt)).limit(50)
    )
  ]);
  return {
    statusHistory: histRows.map((r) => ({
      id: r.id,
      betId: r.betId,
      previousStatus: r.previousStatus,
      newStatus: r.newStatus,
      actorUserId: r.actorUserId,
      actorEmail: r.actorEmail,
      reason: r.reason,
      metadata: r.metadata ?? {},
      createdAt: r.createdAt.toISOString()
    })),
    cashoutTransactions: coRows.map((r) => ({
      id: r.id,
      offerId: r.offerId,
      betId: r.betId,
      userId: r.userId,
      idempotencyKey: r.idempotencyKey,
      amountPesewas: r.amountPesewas,
      amountGhs: Number(r.amountGhs),
      maxQuotePesewas: r.maxQuotePesewas,
      isPartial: r.isPartial,
      walletTxId: r.walletTxId,
      status: r.status,
      createdAt: r.createdAt.toISOString()
    })),
    auditLogs: auditRows.map((r) => ({
      id: r.id,
      betId: r.betId,
      userId: r.userId,
      actorUserId: r.actorUserId,
      actorEmail: r.actorEmail,
      actorRole: r.actorRole,
      action: r.action,
      reason: r.reason,
      beforeState: r.beforeState ?? {},
      afterState: r.afterState ?? {},
      createdAt: r.createdAt.toISOString()
    }))
  };
}
async function loadSqlAdminBetOverviewData() {
  if (!isSqlConfigured()) {
    return { cashoutTransactions: [], betAuditLogs: [] };
  }
  const db = getDb();
  const [coRows, auditRows] = await Promise.all([
    withPgRetry(
      () => db.select().from(cashoutTransactions).orderBy(desc(cashoutTransactions.createdAt)).limit(100)
    ),
    withPgRetry(
      () => db.select().from(betAuditLogs).orderBy(desc(betAuditLogs.createdAt)).limit(100)
    )
  ]);
  return {
    cashoutTransactions: coRows.map((r) => ({
      id: r.id,
      offerId: r.offerId,
      betId: r.betId,
      userId: r.userId,
      idempotencyKey: r.idempotencyKey,
      amountPesewas: r.amountPesewas,
      amountGhs: Number(r.amountGhs),
      maxQuotePesewas: r.maxQuotePesewas,
      isPartial: r.isPartial,
      walletTxId: r.walletTxId,
      status: r.status,
      createdAt: r.createdAt.toISOString()
    })),
    betAuditLogs: auditRows.map((r) => ({
      id: r.id,
      betId: r.betId,
      userId: r.userId,
      actorUserId: r.actorUserId,
      actorEmail: r.actorEmail,
      actorRole: r.actorRole,
      action: r.action,
      reason: r.reason,
      beforeState: r.beforeState ?? {},
      afterState: r.afterState ?? {},
      createdAt: r.createdAt.toISOString()
    }))
  };
}
function mapSqlWithdrawalRestrictionRow(r) {
  return {
    userId: r.userId,
    userEmail: r.userEmail,
    userAccountId: r.userAccountId,
    userFullName: r.userFullName,
    status: r.status === "RESTRICTED" ? "RESTRICTED" : "ACTIVE",
    restrictionType: r.restrictionType === "TEMPORARY" ? "TEMPORARY" : "MANUAL_REVIEW",
    reason: r.reason,
    disclaimerMessage: r.disclaimerMessage,
    restrictedByUserId: r.restrictedByUserId,
    restrictedByEmail: r.restrictedByEmail,
    restrictedByRole: r.restrictedByRole ?? null,
    restrictedAt: r.restrictedAt,
    updatedByUserId: r.updatedByUserId,
    updatedByEmail: r.updatedByEmail,
    updatedAt: r.updatedAt.toISOString(),
    restoredByUserId: r.restoredByUserId,
    restoredByEmail: r.restoredByEmail,
    restoredByRole: r.restoredByRole ?? null,
    restoredAt: r.restoredAt,
    resolutionNote: r.resolutionNote
  };
}
function mapSqlWithdrawalRestrictionHistoryRow(r) {
  return {
    id: r.id,
    userId: r.userId,
    userEmail: r.userEmail,
    userAccountId: r.userAccountId,
    userFullName: r.userFullName,
    action: r.action,
    previousStatus: r.previousStatus === "RESTRICTED" ? "RESTRICTED" : "ACTIVE",
    newStatus: r.newStatus === "RESTRICTED" ? "RESTRICTED" : "ACTIVE",
    restrictionType: r.restrictionType === "TEMPORARY" ? "TEMPORARY" : "MANUAL_REVIEW",
    reason: r.reason,
    disclaimerMessage: r.disclaimerMessage,
    resolutionNote: r.resolutionNote,
    restrictedByUserId: r.restrictedByUserId,
    restrictedByEmail: r.restrictedByEmail,
    restrictedByRole: r.restrictedByRole ?? null,
    restrictedAt: r.restrictedAt,
    restoredByUserId: r.restoredByUserId,
    restoredByEmail: r.restoredByEmail,
    restoredByRole: r.restoredByRole ?? null,
    restoredAt: r.restoredAt,
    actorUserId: r.actorUserId,
    actorEmail: r.actorEmail,
    actorRole: r.actorRole,
    createdAt: r.createdAt.toISOString()
  };
}
var usePlatformStateForWithdrawalRestrictions = false;
var PLATFORM_STATE_WR_KEY = "withdrawal_restrictions";
var PLATFORM_STATE_WR_HISTORY_KEY = "withdrawal_restriction_history";
function isMissingTableOrPermError(err) {
  const code = getPgCode(err);
  return code === "42P01" || code === "42501";
}
async function loadWithdrawalRestrictionsFromPlatformState() {
  const db = getDb();
  const rows = await withPgRetry(
    () => db.select().from(platformState).where(eq(platformState.key, PLATFORM_STATE_WR_KEY)).limit(1)
  );
  const val = rows[0]?.value;
  return Array.isArray(val) ? val : [];
}
async function loadWithdrawalRestrictionHistoryFromPlatformState(limit = 300) {
  const db = getDb();
  const rows = await withPgRetry(
    () => db.select().from(platformState).where(eq(platformState.key, PLATFORM_STATE_WR_HISTORY_KEY)).limit(1)
  );
  const val = rows[0]?.value;
  if (!Array.isArray(val)) return [];
  return val.slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, limit);
}
async function saveWithdrawalRestrictionToPlatformStateAtomically(record, historyEntry) {
  const db = getDb();
  await withPgRetry(
    () => db.transaction(async (tx) => {
      const [existingRecRows, existingHistRows] = await Promise.all([
        tx.select().from(platformState).where(eq(platformState.key, PLATFORM_STATE_WR_KEY)).limit(1),
        tx.select().from(platformState).where(eq(platformState.key, PLATFORM_STATE_WR_HISTORY_KEY)).limit(1)
      ]);
      const currentRecs = Array.isArray(existingRecRows[0]?.value) ? [...existingRecRows[0].value] : [];
      const recIdx = currentRecs.findIndex((r) => r.userId === record.userId);
      if (recIdx >= 0) currentRecs[recIdx] = record;
      else currentRecs.unshift(record);
      const currentHist = Array.isArray(existingHistRows[0]?.value) ? [...existingHistRows[0].value] : [];
      if (!currentHist.some((h) => h.id === historyEntry.id)) {
        currentHist.unshift(historyEntry);
      }
      const trimmedHist = currentHist.slice(0, 1e3);
      await tx.insert(platformState).values({
        key: PLATFORM_STATE_WR_KEY,
        value: currentRecs,
        updatedAt: /* @__PURE__ */ new Date()
      }).onConflictDoUpdate({
        target: platformState.key,
        set: { value: currentRecs, updatedAt: /* @__PURE__ */ new Date() }
      });
      await tx.insert(platformState).values({
        key: PLATFORM_STATE_WR_HISTORY_KEY,
        value: trimmedHist,
        updatedAt: /* @__PURE__ */ new Date()
      }).onConflictDoUpdate({
        target: platformState.key,
        set: { value: trimmedHist, updatedAt: /* @__PURE__ */ new Date() }
      });
    })
  );
}
async function loadSqlWithdrawalRestrictionByUserId(userId) {
  if (!isSqlConfigured()) return null;
  await ensureAuthTablesExist();
  if (usePlatformStateForWithdrawalRestrictions) {
    const all = await loadWithdrawalRestrictionsFromPlatformState();
    return all.find((r) => r.userId === userId) ?? null;
  }
  const db = getDb();
  try {
    const rows = await withPgRetry(
      () => db.select().from(withdrawalRestrictions).where(eq(withdrawalRestrictions.userId, userId)).limit(1)
    );
    return rows[0] ? mapSqlWithdrawalRestrictionRow(rows[0]) : null;
  } catch (err) {
    if (isMissingTableOrPermError(err)) {
      usePlatformStateForWithdrawalRestrictions = true;
      const all = await loadWithdrawalRestrictionsFromPlatformState();
      return all.find((r) => r.userId === userId) ?? null;
    }
    throw err;
  }
}
async function loadAllSqlWithdrawalRestrictions() {
  if (!isSqlConfigured()) return [];
  await ensureAuthTablesExist();
  if (usePlatformStateForWithdrawalRestrictions) {
    return loadWithdrawalRestrictionsFromPlatformState();
  }
  const db = getDb();
  try {
    const rows = await withPgRetry(() => db.select().from(withdrawalRestrictions));
    return rows.map(mapSqlWithdrawalRestrictionRow);
  } catch (err) {
    if (isMissingTableOrPermError(err)) {
      usePlatformStateForWithdrawalRestrictions = true;
      return loadWithdrawalRestrictionsFromPlatformState();
    }
    throw err;
  }
}
async function loadSqlWithdrawalRestrictionHistory(limit = 300) {
  if (!isSqlConfigured()) return [];
  await ensureAuthTablesExist();
  if (usePlatformStateForWithdrawalRestrictions) {
    return loadWithdrawalRestrictionHistoryFromPlatformState(limit);
  }
  const db = getDb();
  try {
    const rows = await withPgRetry(
      () => db.select().from(withdrawalRestrictionHistory).orderBy(desc(withdrawalRestrictionHistory.createdAt)).limit(limit)
    );
    return rows.map(mapSqlWithdrawalRestrictionHistoryRow);
  } catch (err) {
    if (isMissingTableOrPermError(err)) {
      usePlatformStateForWithdrawalRestrictions = true;
      return loadWithdrawalRestrictionHistoryFromPlatformState(limit);
    }
    throw err;
  }
}
async function saveSqlWithdrawalRestrictionAtomically(record, historyEntry) {
  if (!isSqlConfigured()) return;
  await ensureAuthTablesExist();
  if (usePlatformStateForWithdrawalRestrictions) {
    await saveWithdrawalRestrictionToPlatformStateAtomically(record, historyEntry);
    return;
  }
  const db = getDb();
  try {
    await withPgRetry(
      () => db.transaction(async (tx) => {
        await tx.insert(withdrawalRestrictions).values({
          userId: record.userId,
          userEmail: record.userEmail,
          userAccountId: record.userAccountId,
          userFullName: record.userFullName,
          status: record.status,
          restrictionType: record.restrictionType,
          reason: record.reason,
          disclaimerMessage: record.disclaimerMessage,
          restrictedByUserId: record.restrictedByUserId,
          restrictedByEmail: record.restrictedByEmail,
          restrictedByRole: record.restrictedByRole,
          restrictedAt: record.restrictedAt,
          updatedByUserId: record.updatedByUserId,
          updatedByEmail: record.updatedByEmail,
          updatedAt: new Date(record.updatedAt),
          restoredByUserId: record.restoredByUserId,
          restoredByEmail: record.restoredByEmail,
          restoredByRole: record.restoredByRole,
          restoredAt: record.restoredAt,
          resolutionNote: record.resolutionNote
        }).onConflictDoUpdate({
          target: withdrawalRestrictions.userId,
          set: {
            userEmail: record.userEmail,
            userAccountId: record.userAccountId,
            userFullName: record.userFullName,
            status: record.status,
            restrictionType: record.restrictionType,
            reason: record.reason,
            disclaimerMessage: record.disclaimerMessage,
            restrictedByUserId: record.restrictedByUserId,
            restrictedByEmail: record.restrictedByEmail,
            restrictedByRole: record.restrictedByRole,
            restrictedAt: record.restrictedAt,
            updatedByUserId: record.updatedByUserId,
            updatedByEmail: record.updatedByEmail,
            updatedAt: new Date(record.updatedAt),
            restoredByUserId: record.restoredByUserId,
            restoredByEmail: record.restoredByEmail,
            restoredByRole: record.restoredByRole,
            restoredAt: record.restoredAt,
            resolutionNote: record.resolutionNote
          }
        });
        await tx.insert(withdrawalRestrictionHistory).values({
          id: historyEntry.id,
          userId: historyEntry.userId,
          userEmail: historyEntry.userEmail,
          userAccountId: historyEntry.userAccountId,
          userFullName: historyEntry.userFullName,
          action: historyEntry.action,
          previousStatus: historyEntry.previousStatus,
          newStatus: historyEntry.newStatus,
          restrictionType: historyEntry.restrictionType,
          reason: historyEntry.reason,
          disclaimerMessage: historyEntry.disclaimerMessage,
          resolutionNote: historyEntry.resolutionNote,
          restrictedByUserId: historyEntry.restrictedByUserId,
          restrictedByEmail: historyEntry.restrictedByEmail,
          restrictedByRole: historyEntry.restrictedByRole,
          restrictedAt: historyEntry.restrictedAt,
          restoredByUserId: historyEntry.restoredByUserId,
          restoredByEmail: historyEntry.restoredByEmail,
          restoredByRole: historyEntry.restoredByRole,
          restoredAt: historyEntry.restoredAt,
          actorUserId: historyEntry.actorUserId,
          actorEmail: historyEntry.actorEmail,
          actorRole: historyEntry.actorRole,
          createdAt: new Date(historyEntry.createdAt)
        }).onConflictDoNothing();
      })
    );
  } catch (err) {
    if (isMissingTableOrPermError(err)) {
      usePlatformStateForWithdrawalRestrictions = true;
      await saveWithdrawalRestrictionToPlatformStateAtomically(record, historyEntry);
      return;
    }
    throw err;
  }
}

// server/bettingEngine.ts
var CASHOUT_OFFER_TTL_MS = 25e3;
var MIN_CASHOUT_PESEWAS = 10;
function toPesewas(amountGhs) {
  if (!Number.isFinite(amountGhs)) return 0;
  return Math.round(amountGhs * 100);
}
function fromPesewas(pesewas) {
  if (!Number.isFinite(pesewas)) return 0;
  return Number((Math.round(pesewas) / 100).toFixed(2));
}
function calculatePayoutPesewas(stakePesewas, combinedOdds, maxPotentialWinGhs) {
  const maxPesewas = toPesewas(maxPotentialWinGhs);
  const raw = Math.round(stakePesewas * combinedOdds);
  return Math.max(0, Math.min(raw, maxPesewas));
}
function calculateProfitPesewas(payoutPesewas, stakePesewas) {
  return Math.round(payoutPesewas - stakePesewas);
}
function recalculateAccumulatorForVoids(bet, maxPotentialWinGhs) {
  const hasVoid = bet.selections.some((s) => s.status === "VOID");
  const activeLegs = bet.selections.filter((s) => s.status !== "VOID");
  if (activeLegs.length === 0) {
    const stakePesewas2 = toPesewas(bet.stakeGhs);
    return {
      allVoid: true,
      hasVoid: true,
      adjustedOdds: 1,
      adjustedPayoutPesewas: stakePesewas2,
      adjustedPayoutGhs: fromPesewas(stakePesewas2)
    };
  }
  const adjustedOdds = Number(
    activeLegs.reduce((acc, s) => acc * Number(s.oddsTaken || 1), 1).toFixed(4)
  );
  const stakePesewas = toPesewas(bet.stakeGhs);
  const adjustedPayoutPesewas = calculatePayoutPesewas(
    stakePesewas,
    adjustedOdds,
    maxPotentialWinGhs
  );
  return {
    allVoid: false,
    hasVoid,
    adjustedOdds,
    adjustedPayoutPesewas,
    adjustedPayoutGhs: fromPesewas(adjustedPayoutPesewas)
  };
}
function deriveSelectionDisplayStatus(sel, fixture, nowMs) {
  if (sel.status === "WON" || sel.status === "LOST" || sel.status === "VOID") {
    return sel.status;
  }
  if (!fixture) return "PENDING";
  if (fixture.status === "LIVE" || fixture.status === "HT") {
    return "RUNNING";
  }
  if (fixture.status === "UPCOMING") {
    const kickoffMs = Date.parse(fixture.kickoffAt);
    if (Number.isFinite(kickoffMs) && nowMs >= kickoffMs) {
      return "RUNNING";
    }
  }
  return "PENDING";
}
function classifyOpenTicketBucket(bet, resolveFixture, nowMs) {
  let hasLive = false;
  let hasUpcoming = false;
  let allFinishedOrSettled = bet.selections.length > 0;
  for (const sel of bet.selections) {
    const fx = resolveFixture(sel.fixtureId);
    const display = deriveSelectionDisplayStatus(sel, fx, nowMs);
    if (display === "RUNNING") {
      hasLive = true;
      allFinishedOrSettled = false;
      continue;
    }
    if (sel.status === "WON" || sel.status === "LOST" || sel.status === "VOID") {
      continue;
    }
    if (fx && (fx.status === "FT" || fx.status === "POSTPONED" || fx.status === "CANCELLED")) {
      continue;
    }
    hasUpcoming = true;
    allFinishedOrSettled = false;
  }
  if (allFinishedOrSettled) return "PENDING_SETTLEMENT";
  if (hasLive) return "LIVE";
  return hasUpcoming ? "UPCOMING" : "PENDING_SETTLEMENT";
}
var activeBetLocks = /* @__PURE__ */ new Map();
function acquireBetLock(betId, ttlMs = 15e3) {
  const now = Date.now();
  const existing = activeBetLocks.get(betId);
  if (existing && now - existing < ttlMs) {
    return false;
  }
  activeBetLocks.set(betId, now);
  return true;
}
function releaseBetLock(betId) {
  activeBetLocks.delete(betId);
}
function estimateLiveSelectionProbability(sel, fx, liveMarkets) {
  const baseProb = Math.max(0.03, Math.min(0.95, 1 / Math.max(1.05, sel.oddsTaken)));
  const currentMarket = liveMarkets?.find((m) => m.marketKey === sel.marketKey);
  const currentSel = currentMarket?.selections.find(
    (s) => s.selectionKey.toUpperCase() === sel.selectionKey.toUpperCase()
  );
  const marketProb = currentSel && Number.isFinite(currentSel.odds) && currentSel.odds >= 1.02 ? Math.max(0.03, Math.min(0.96, 1 / currentSel.odds)) : baseProb;
  if (fx.status !== "LIVE" && fx.status !== "HT") {
    return marketProb;
  }
  const h = Number(fx.homeScore ?? 0);
  const a = Number(fx.awayScore ?? 0);
  const total = h + a;
  const progress = Math.max(0.05, Math.min(0.96, Number(fx.minute ?? 0) / 90));
  const key = String(sel.selectionKey ?? "").toUpperCase();
  const marketKey = sel.marketKey;
  let isCurrentlyWinning = null;
  let alreadyImpossible = false;
  if (marketKey === "1X2") {
    if (key === "HOME" || key === "1") isCurrentlyWinning = h > a;
    else if (key === "DRAW" || key === "X") isCurrentlyWinning = h === a;
    else if (key === "AWAY" || key === "2") isCurrentlyWinning = a > h;
  } else if (marketKey === "DOUBLE_CHANCE") {
    if (key === "1X") isCurrentlyWinning = h >= a;
    else if (key === "12") isCurrentlyWinning = h !== a;
    else if (key === "X2") isCurrentlyWinning = a >= h;
  } else if (marketKey === "DRAW_NO_BET") {
    if (key === "HOME" || key === "1") isCurrentlyWinning = h > a;
    else if (key === "AWAY" || key === "2") isCurrentlyWinning = a > h;
  } else if (marketKey === "BTTS") {
    const bothScored = h > 0 && a > 0;
    if (key === "YES") {
      if (bothScored) return 0.99;
      isCurrentlyWinning = false;
    } else if (key === "NO") {
      if (bothScored) alreadyImpossible = true;
      isCurrentlyWinning = !bothScored;
    }
  } else if (marketKey === "OU_0_5" || marketKey === "OU_1_5" || marketKey === "OU_2_5" || marketKey === "OU_3_5" || marketKey === "OU_4_5") {
    const line = marketKey === "OU_0_5" ? 0.5 : marketKey === "OU_1_5" ? 1.5 : marketKey === "OU_2_5" ? 2.5 : marketKey === "OU_3_5" ? 3.5 : 4.5;
    if (key === "OVER") {
      if (total > line) return 0.99;
      isCurrentlyWinning = false;
    } else if (key === "UNDER") {
      if (total > line) alreadyImpossible = true;
      isCurrentlyWinning = total < line;
    }
  }
  if (alreadyImpossible) return 0.01;
  if (isCurrentlyWinning === true) {
    return Math.min(0.95, marketProb + (1 - marketProb) * progress * 0.58);
  }
  if (isCurrentlyWinning === false) {
    return Math.max(0.03, marketProb * (1 - progress * 0.55));
  }
  return marketProb;
}
function computeValidatedCashoutPricing(params) {
  const { bet, resolveFixture, getLiveMarketsForFixture } = params;
  const pricingMarginPercent = Math.max(
    4,
    Math.min(12, Number(params.operatorMarginPercent ?? 6))
  );
  const marginFactor = Number((1 - pricingMarginPercent / 100).toFixed(4));
  const stakePesewas = toPesewas(bet.stakeGhs);
  const potentialWinPesewas = toPesewas(bet.potentialWinGhs);
  const emptySnapshot = {
    stakePesewas,
    potentialWinPesewas,
    wonLegs: 0,
    voidLegs: 0,
    remainingLegs: 0,
    impliedProbability: 0,
    marginFactor,
    legs: [],
    computedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  if (bet.status !== "PENDING") {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: "Cash Out is only available for open unsettled tickets.",
      pricingSnapshot: emptySnapshot
    };
  }
  if (bet.selections.length === 0) {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: "Ticket has no active selections.",
      pricingSnapshot: emptySnapshot
    };
  }
  if (bet.selections.some((s) => s.status === "LOST")) {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: "A selection on this ticket has already lost.",
      pricingSnapshot: emptySnapshot
    };
  }
  let wonLegs = 0;
  let voidLegs = 0;
  let remainingLegs = 0;
  let wonOddsProduct = 1;
  let remainingWinProbProduct = 1;
  let remainingOriginalOddsProduct = 1;
  const legSnapshots = [];
  for (const sel of bet.selections) {
    const fx = resolveFixture(sel.fixtureId);
    if (sel.status === "WON") {
      wonLegs += 1;
      wonOddsProduct *= Math.max(1.01, Number(sel.oddsTaken || 1));
      legSnapshots.push({
        fixtureId: sel.fixtureId,
        status: "WON",
        matchStatus: fx?.status ?? "FT",
        minute: fx?.minute ?? 90,
        score: fx ? `${fx.homeScore}-${fx.awayScore}` : sel.finalScore ?? "FT",
        oddsTaken: sel.oddsTaken,
        currentOdds: sel.oddsTaken,
        estimatedWinProb: 1
      });
      continue;
    }
    if (sel.status === "VOID") {
      voidLegs += 1;
      legSnapshots.push({
        fixtureId: sel.fixtureId,
        status: "VOID",
        matchStatus: fx?.status ?? "CANCELLED",
        minute: fx?.minute ?? 0,
        score: fx ? `${fx.homeScore}-${fx.awayScore}` : "VOID",
        oddsTaken: sel.oddsTaken,
        currentOdds: 1,
        estimatedWinProb: 1
      });
      continue;
    }
    if (!fx) {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: "Live pricing feed unavailable for one or more matches.",
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots }
      };
    }
    if (fx.status === "POSTPONED" || fx.status === "CANCELLED") {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: `Market suspended (${fx.status.toLowerCase()} match awaiting official void settlement).`,
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots }
      };
    }
    if (fx.status === "FT") {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: "Match finished \u2014 awaiting official settlement.",
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots }
      };
    }
    if (fx.status === "LIVE" && fx.minute >= 88) {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: "Cash Out suspended during final minutes of play.",
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots }
      };
    }
    remainingLegs += 1;
    const liveMarkets = getLiveMarketsForFixture(fx);
    const estProb = estimateLiveSelectionProbability(sel, fx, liveMarkets);
    const liveMkt = liveMarkets?.find((m) => m.marketKey === sel.marketKey);
    const liveSel = liveMkt?.selections.find(
      (s) => s.selectionKey.toUpperCase() === sel.selectionKey.toUpperCase()
    );
    if (estProb <= 0.015) {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: "Selection outcome can no longer be met.",
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots }
      };
    }
    remainingWinProbProduct *= estProb;
    remainingOriginalOddsProduct *= Math.max(1.01, Number(sel.oddsTaken || 1));
    legSnapshots.push({
      fixtureId: sel.fixtureId,
      status: fx.status === "LIVE" || fx.status === "HT" ? "RUNNING" : "PENDING",
      matchStatus: fx.status,
      minute: fx.minute ?? 0,
      score: `${fx.homeScore ?? 0}-${fx.awayScore ?? 0}`,
      oddsTaken: sel.oddsTaken,
      currentOdds: liveSel ? liveSel.odds : null,
      estimatedWinProb: Number(estProb.toFixed(4))
    });
  }
  if (remainingLegs === 0) {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: "All selections completed \u2014 awaiting settlement.",
      pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots }
    };
  }
  const effectivePotentialPesewas = Math.min(
    potentialWinPesewas,
    Math.round(stakePesewas * wonOddsProduct * remainingOriginalOddsProduct)
  );
  const fairValuePesewas = Math.round(
    effectivePotentialPesewas * remainingWinProbProduct * marginFactor
  );
  const upperCapPesewas = Math.max(MIN_CASHOUT_PESEWAS, Math.floor(effectivePotentialPesewas * 0.96));
  const clampedPesewas = Math.min(upperCapPesewas, fairValuePesewas);
  if (clampedPesewas < MIN_CASHOUT_PESEWAS) {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: "Cash Out value is currently below the GH\u20B5 0.10 minimum threshold.",
      pricingSnapshot: {
        stakePesewas,
        potentialWinPesewas,
        wonLegs,
        voidLegs,
        remainingLegs,
        impliedProbability: Number(remainingWinProbProduct.toFixed(6)),
        marginFactor,
        legs: legSnapshots,
        computedAt: (/* @__PURE__ */ new Date()).toISOString()
      }
    };
  }
  return {
    available: true,
    maxQuotePesewas: clampedPesewas,
    maxQuoteGhs: fromPesewas(clampedPesewas),
    pricingMarginPercent,
    pricingSnapshot: {
      stakePesewas,
      potentialWinPesewas,
      wonLegs,
      voidLegs,
      remainingLegs,
      impliedProbability: Number(remainingWinProbProduct.toFixed(6)),
      marginFactor,
      legs: legSnapshots,
      computedAt: (/* @__PURE__ */ new Date()).toISOString()
    }
  };
}

// src/db/financialEngine.ts
function toSafeJsonb2(value) {
  try {
    return JSON.parse(JSON.stringify(value ?? {}));
  } catch {
    return {};
  }
}
function getPgCode2(err) {
  let current = err;
  for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
    const code = current.code;
    if (typeof code === "string" && code) return code;
    current = current.cause;
  }
  return "";
}
function isRetryableTxError(err) {
  const code = getPgCode2(err);
  return code === "40P01" || code === "40001" || code === "57P01" || code === "08006";
}
async function runWithTxRetry(fn, maxRetries = 2) {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= maxRetries || !isRetryableTxError(err)) throw err;
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, 120 * attempt));
    }
  }
}
function mapPgWalletRow(row) {
  return {
    userId: String(row.user_id),
    currency: "GHS",
    availableBalance: Number(row.available_balance ?? 0),
    pendingBalance: Number(row.pending_balance ?? 0),
    totalDeposits: Number(row.total_deposits ?? 0),
    totalWithdrawals: Number(row.total_withdrawals ?? 0),
    totalStakes: Number(row.total_stakes ?? 0),
    totalWinnings: Number(row.total_winnings ?? 0),
    updatedAt: row.updated_at ? new Date(String(row.updated_at)).toISOString() : (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapPgTxRow(row) {
  return {
    id: String(row.id),
    reference: String(row.reference),
    idempotencyKey: String(row.idempotency_key),
    userId: String(row.user_id),
    userEmail: row.user_email ? String(row.user_email) : void 0,
    type: String(row.type),
    status: row.status ? String(row.status) : "COMPLETED",
    direction: row.direction ? String(row.direction) : "CREDIT",
    relatedBetId: row.related_bet_id ? String(row.related_bet_id) : null,
    adminId: row.admin_id ? String(row.admin_id) : null,
    debitAccount: String(row.debit_account),
    creditAccount: String(row.credit_account),
    amountGhs: Number(row.amount_ghs ?? 0),
    balanceBeforeGhs: Number(row.balance_before_ghs ?? 0),
    balanceAfterGhs: Number(row.balance_after_ghs ?? 0),
    description: String(row.description ?? ""),
    metadata: row.metadata && typeof row.metadata === "object" ? row.metadata : {},
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : (/* @__PURE__ */ new Date()).toISOString()
  };
}
function mapPgAlertRow(row) {
  return {
    id: String(row.id),
    alertType: String(row.alert_type),
    severity: String(row.severity || "HIGH"),
    userId: row.user_id ? String(row.user_id) : null,
    userEmail: row.user_email ? String(row.user_email) : null,
    actorUserId: row.actor_user_id ? String(row.actor_user_id) : null,
    actorEmail: row.actor_email ? String(row.actor_email) : null,
    relatedEntityId: row.related_entity_id ? String(row.related_entity_id) : null,
    title: String(row.title ?? ""),
    details: String(row.details ?? ""),
    metadata: row.metadata && typeof row.metadata === "object" ? row.metadata : {},
    status: row.status === "RESOLVED" ? "RESOLVED" : "OPEN",
    resolvedBy: row.resolved_by ? String(row.resolved_by) : null,
    resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
    createdAt: row.created_at ? new Date(String(row.created_at)).toISOString() : (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function placeSqlBetAtomically(input) {
  if (!isDatabaseConfigured()) {
    return { ok: true, duplicate: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();
  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingBetRes = await client.query(
        "SELECT id, user_id FROM bets WHERE idempotency_key = $1 LIMIT 1",
        [input.bet.idempotencyKey]
      );
      if (existingBetRes.rows[0]) {
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          input.bet.userId
        ]);
        const tRes = await client.query(
          "SELECT * FROM transactions WHERE related_bet_id = $1 AND type = $2 LIMIT 1",
          [existingBetRes.rows[0].id, "BET_STAKE"]
        );
        await client.query("COMMIT");
        return {
          ok: true,
          duplicate: true,
          code: "DUPLICATE_BET",
          existingBetId: String(existingBetRes.rows[0].id),
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: tRes.rows[0] ? mapPgTxRow(tRes.rows[0]) : null
        };
      }
      await client.query(
        "INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING",
        [input.bet.userId, "GHS"]
      );
      const walletRes = await client.query(
        "SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE",
        [input.bet.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const stakePesewas = toPesewas(input.bet.stakeGhs);
      const totalStakesPesewas = toPesewas(Number(wRow.total_stakes ?? 0));
      if (stakePesewas <= 0) {
        await client.query("ROLLBACK");
        return {
          ok: false,
          duplicate: false,
          code: "INSUFFICIENT_BALANCE",
          error: "Stake amount must be greater than zero.",
          availableBalanceGhs: fromPesewas(beforePesewas),
          wallet: mapPgWalletRow(wRow),
          tx: null
        };
      }
      if (beforePesewas < stakePesewas) {
        await client.query("ROLLBACK");
        return {
          ok: false,
          duplicate: false,
          code: "INSUFFICIENT_BALANCE",
          error: `Insufficient available balance (GH\u20B5${fromPesewas(beforePesewas).toFixed(2)} available, GH\u20B5${fromPesewas(stakePesewas).toFixed(2)} required).`,
          availableBalanceGhs: fromPesewas(beforePesewas),
          wallet: mapPgWalletRow(wRow),
          tx: null
        };
      }
      const afterPesewas = beforePesewas - stakePesewas;
      const newTotalStakesPesewas = totalStakesPesewas + stakePesewas;
      const now = /* @__PURE__ */ new Date();
      const stakeGhs = fromPesewas(stakePesewas);
      const beforeGhs = fromPesewas(beforePesewas);
      const afterGhs = fromPesewas(afterPesewas);
      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             total_stakes = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [afterGhs.toFixed(2), fromPesewas(newTotalStakesPesewas).toFixed(2), now, input.bet.userId]
      );
      await client.query(
        `INSERT INTO bets (
          id, reference, booking_code, idempotency_key, user_id, sub_admin_id,
          bet_type, mode, stake_ghs, combined_odds, potential_win_ghs,
          actual_payout_ghs, profit_ghs, is_partial_cashout, status, settled_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          input.bet.id,
          input.bet.reference,
          input.bet.bookingCode ?? null,
          input.bet.idempotencyKey,
          input.bet.userId,
          input.bet.subAdminId,
          input.bet.betType,
          input.bet.mode,
          stakeGhs.toFixed(2),
          String(input.bet.combinedOdds),
          Number(input.bet.potentialWinGhs).toFixed(2),
          "0.00",
          "0.00",
          false,
          "PENDING",
          null,
          new Date(input.bet.createdAt)
        ]
      );
      for (const s of input.bet.selections) {
        await client.query(
          `INSERT INTO bet_selections (
            bet_id, fixture_id, match_label, home_team, away_team,
            home_team_logo, away_team_logo, league_name, kickoff_at,
            market_key, market_label, selection_key, selection_label,
            odds_taken, odds_source, status, void_reason, final_score, settled_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
          [
            input.bet.id,
            s.fixtureId,
            s.matchLabel,
            s.homeTeam ?? null,
            s.awayTeam ?? null,
            s.homeTeamLogo ?? null,
            s.awayTeamLogo ?? null,
            s.leagueName,
            s.kickoffAt ?? null,
            s.marketKey,
            s.marketLabel,
            s.selectionKey,
            s.selectionLabel,
            Number(s.oddsTaken).toFixed(2),
            s.oddsSource,
            s.status,
            s.voidReason ?? null,
            s.finalScore ?? null,
            s.settledAt ?? null
          ]
        );
      }
      await client.query(
        `INSERT INTO accepted_bets (
          id, bet_id, booking_code, user_id, reference, mode, bet_type,
          stake_ghs, combined_odds, potential_return_ghs, status, accepted_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (id) DO NOTHING`,
        [
          `acc_${input.bet.id}`,
          input.bet.id,
          input.bet.bookingCode ?? null,
          input.bet.userId,
          input.bet.reference,
          input.bet.mode,
          input.bet.betType,
          stakeGhs.toFixed(2),
          String(input.bet.combinedOdds),
          Number(input.bet.potentialWinGhs).toFixed(2),
          "PENDING",
          now
        ]
      );
      const stakeIdemKey = `stake:${input.bet.id}`;
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          stakeIdemKey,
          input.bet.userId,
          input.userEmail,
          "BET_STAKE",
          "COMPLETED",
          "DEBIT",
          input.bet.id,
          null,
          `USER_WALLET:${input.bet.userId}`,
          "HOUSE_OPEN_BETS_ESCROW",
          stakeGhs.toFixed(2),
          beforeGhs.toFixed(2),
          afterGhs.toFixed(2),
          input.txDescription,
          JSON.stringify(toSafeJsonb2({ ...input.txMetadata, betId: input.bet.id })),
          now
        ]
      );
      await client.query(
        `INSERT INTO wallet_transactions (
          id, user_id, bet_id, reference, idempotency_key, tx_type,
          amount_pesewas, amount_ghs, balance_before_pesewas, balance_after_pesewas,
          description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
        ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          `wtx_${input.txId}`,
          input.bet.userId,
          input.bet.id,
          input.txReference,
          stakeIdemKey,
          "BET_STAKE",
          -stakePesewas,
          stakeGhs.toFixed(2),
          beforePesewas,
          afterPesewas,
          input.txDescription,
          JSON.stringify(toSafeJsonb2({ ...input.txMetadata, betId: input.bet.id })),
          now
        ]
      );
      await client.query("COMMIT");
      return {
        ok: true,
        duplicate: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0])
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
  });
}
async function settleSqlBetAtomically(input) {
  if (!isDatabaseConfigured()) {
    return {
      alreadySettled: false,
      currentStatus: input.outcome,
      creditedGhs: input.outcome === "LOST" ? 0 : fromPesewas(input.payoutPesewas),
      wallet: null,
      tx: null
    };
  }
  await ensureAuthTablesExist();
  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `INSERT INTO bets (
          id, reference, booking_code, idempotency_key, user_id, sub_admin_id,
          bet_type, mode, stake_ghs, combined_odds, potential_win_ghs,
          actual_payout_ghs, profit_ghs, status, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'PENDING',$14)
        ON CONFLICT (id) DO NOTHING`,
        [
          input.bet.id,
          input.bet.reference,
          input.bet.bookingCode ?? null,
          input.bet.idempotencyKey,
          input.bet.userId,
          input.bet.subAdminId,
          input.bet.betType,
          input.bet.mode,
          Number(input.bet.stakeGhs).toFixed(2),
          String(input.bet.combinedOdds),
          Number(input.bet.potentialWinGhs).toFixed(2),
          "0.00",
          "0.00",
          new Date(input.bet.createdAt)
        ]
      );
      const betRes = await client.query("SELECT * FROM bets WHERE id = $1 FOR UPDATE", [
        input.bet.id
      ]);
      const lockedBet = betRes.rows[0];
      if (!lockedBet || String(lockedBet.status) !== "PENDING") {
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          input.bet.userId
        ]);
        await client.query("COMMIT");
        return {
          alreadySettled: true,
          currentStatus: lockedBet ? String(lockedBet.status) : "UNKNOWN",
          creditedGhs: 0,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: null
        };
      }
      const isVoidOrCancel = input.outcome === "VOID" || input.outcome === "CANCELLED";
      const normalizedOutcome = isVoidOrCancel ? "VOID" : input.outcome;
      const settlementIdemKey = normalizedOutcome === "WON" ? `win:${input.bet.id}` : normalizedOutcome === "VOID" ? `void:${input.bet.id}` : `lost:${input.bet.id}`;
      if (normalizedOutcome === "WON" || normalizedOutcome === "VOID") {
        const existingPayout = await client.query(
          `SELECT * FROM transactions
           WHERE idempotency_key IN ($1, $2, $3)
              OR (related_bet_id = $4 AND type IN ('BET_WIN', 'BET_REFUND', 'BET_CASHOUT'))
           LIMIT 1`,
          [`win:${input.bet.id}`, `void:${input.bet.id}`, `refund:${input.bet.id}`, input.bet.id]
        );
        if (existingPayout.rows[0]) {
          const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
            input.bet.userId
          ]);
          await client.query("COMMIT");
          return {
            alreadySettled: true,
            currentStatus: String(lockedBet.status),
            creditedGhs: 0,
            wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
            tx: mapPgTxRow(existingPayout.rows[0])
          };
        }
      }
      await client.query(
        "INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING",
        [input.bet.userId, "GHS"]
      );
      const walletRes = await client.query(
        "SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE",
        [input.bet.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const totalWinningsPesewas = toPesewas(Number(wRow.total_winnings ?? 0));
      const totalStakesPesewas = toPesewas(Number(wRow.total_stakes ?? 0));
      const stakePesewas = toPesewas(input.bet.stakeGhs);
      const effectivePayoutPesewas = normalizedOutcome === "WON" ? Math.max(0, Math.round(input.payoutPesewas)) : normalizedOutcome === "VOID" ? stakePesewas : 0;
      const effectivePayoutGhs = fromPesewas(effectivePayoutPesewas);
      const profitGhs = fromPesewas(effectivePayoutPesewas - stakePesewas);
      const now = /* @__PURE__ */ new Date();
      const settledAtIso = input.bet.settledAt ?? now.toISOString();
      let updatedWalletRow = wRow;
      let insertedTxRow = null;
      let creditedGhs = 0;
      if (normalizedOutcome === "WON" && effectivePayoutPesewas > 0) {
        const afterPesewas = beforePesewas + effectivePayoutPesewas;
        const newTotalWinnings = totalWinningsPesewas + effectivePayoutPesewas;
        const wUpd = await client.query(
          `UPDATE wallets
           SET available_balance = $1,
               total_winnings = $2,
               updated_at = $3
           WHERE user_id = $4
           RETURNING *`,
          [
            fromPesewas(afterPesewas).toFixed(2),
            fromPesewas(newTotalWinnings).toFixed(2),
            now,
            input.bet.userId
          ]
        );
        updatedWalletRow = wUpd.rows[0];
        const txRes = await client.query(
          `INSERT INTO transactions (
            id, reference, idempotency_key, user_id, user_email, type, status, direction,
            related_bet_id, admin_id, debit_account, credit_account,
            amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
          RETURNING *`,
          [
            input.txId,
            input.txReference,
            settlementIdemKey,
            input.bet.userId,
            input.userEmail,
            "BET_WIN",
            "COMPLETED",
            "CREDIT",
            input.bet.id,
            input.adminId,
            "HOUSE_PAYOUT_POOL",
            `USER_WALLET:${input.bet.userId}`,
            effectivePayoutGhs.toFixed(2),
            fromPesewas(beforePesewas).toFixed(2),
            fromPesewas(afterPesewas).toFixed(2),
            `Winning bet payout \xB7 ${input.bet.reference}`,
            JSON.stringify(
              toSafeJsonb2({
                betId: input.bet.id,
                betReference: input.bet.reference,
                stakeGhs: input.bet.stakeGhs,
                combinedOdds: input.bet.combinedOdds,
                totalPayoutGhs: effectivePayoutGhs,
                profitGhs,
                settlementStatus: "WON",
                reason: input.reason
              })
            ),
            now
          ]
        );
        insertedTxRow = txRes.rows[0];
        creditedGhs = effectivePayoutGhs;
        await client.query(
          `INSERT INTO wallet_transactions (
            id, user_id, bet_id, reference, idempotency_key, tx_type,
            amount_pesewas, amount_ghs, balance_before_pesewas, balance_after_pesewas,
            description, metadata, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
          ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            `wtx_${input.txId}`,
            input.bet.userId,
            input.bet.id,
            input.txReference,
            settlementIdemKey,
            "BET_WIN",
            effectivePayoutPesewas,
            effectivePayoutGhs.toFixed(2),
            beforePesewas,
            afterPesewas,
            `Winning bet payout \xB7 ${input.bet.reference}`,
            JSON.stringify(toSafeJsonb2({ betId: input.bet.id, reason: input.reason })),
            now
          ]
        );
      } else if (normalizedOutcome === "VOID" && effectivePayoutPesewas > 0) {
        const afterPesewas = beforePesewas + effectivePayoutPesewas;
        const newTotalStakes = Math.max(0, totalStakesPesewas - effectivePayoutPesewas);
        const wUpd = await client.query(
          `UPDATE wallets
           SET available_balance = $1,
               total_stakes = $2,
               updated_at = $3
           WHERE user_id = $4
           RETURNING *`,
          [
            fromPesewas(afterPesewas).toFixed(2),
            fromPesewas(newTotalStakes).toFixed(2),
            now,
            input.bet.userId
          ]
        );
        updatedWalletRow = wUpd.rows[0];
        const txRes = await client.query(
          `INSERT INTO transactions (
            id, reference, idempotency_key, user_id, user_email, type, status, direction,
            related_bet_id, admin_id, debit_account, credit_account,
            amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
          RETURNING *`,
          [
            input.txId,
            input.txReference,
            settlementIdemKey,
            input.bet.userId,
            input.userEmail,
            "BET_REFUND",
            "COMPLETED",
            "CREDIT",
            input.bet.id,
            input.adminId,
            "HOUSE_OPEN_BETS_ESCROW",
            `USER_WALLET:${input.bet.userId}`,
            effectivePayoutGhs.toFixed(2),
            fromPesewas(beforePesewas).toFixed(2),
            fromPesewas(afterPesewas).toFixed(2),
            `${input.outcome === "CANCELLED" ? "Cancelled" : "Void"} bet refund \xB7 ${input.bet.reference}`,
            JSON.stringify(
              toSafeJsonb2({
                betId: input.bet.id,
                betReference: input.bet.reference,
                stakeGhs: input.bet.stakeGhs,
                settlementStatus: input.outcome,
                reason: input.reason
              })
            ),
            now
          ]
        );
        insertedTxRow = txRes.rows[0];
        creditedGhs = effectivePayoutGhs;
        await client.query(
          `INSERT INTO wallet_transactions (
            id, user_id, bet_id, reference, idempotency_key, tx_type,
            amount_pesewas, amount_ghs, balance_before_pesewas, balance_after_pesewas,
            description, metadata, created_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
          ON CONFLICT (idempotency_key) DO NOTHING`,
          [
            `wtx_${input.txId}`,
            input.bet.userId,
            input.bet.id,
            input.txReference,
            settlementIdemKey,
            "BET_REFUND",
            effectivePayoutPesewas,
            effectivePayoutGhs.toFixed(2),
            beforePesewas,
            afterPesewas,
            `Void bet refund \xB7 ${input.bet.reference}`,
            JSON.stringify(toSafeJsonb2({ betId: input.bet.id, reason: input.reason })),
            now
          ]
        );
      }
      await client.query(
        `UPDATE bets
         SET status = $1,
             combined_odds = $2,
             potential_win_ghs = $3,
             actual_payout_ghs = $4,
             profit_ghs = $5,
             void_reason = $6,
             settlement_error = NULL,
             settled_at = $7
         WHERE id = $8`,
        [
          input.outcome,
          String(input.bet.combinedOdds),
          Number(input.bet.potentialWinGhs).toFixed(2),
          effectivePayoutGhs.toFixed(2),
          profitGhs.toFixed(2),
          isVoidOrCancel ? input.reason : null,
          settledAtIso,
          input.bet.id
        ]
      );
      await client.query("UPDATE accepted_bets SET status = $1 WHERE bet_id = $2", [
        input.outcome,
        input.bet.id
      ]);
      await client.query("DELETE FROM bet_selections WHERE bet_id = $1", [input.bet.id]);
      for (const s of input.bet.selections) {
        await client.query(
          `INSERT INTO bet_selections (
            bet_id, fixture_id, match_label, home_team, away_team,
            home_team_logo, away_team_logo, league_name, kickoff_at,
            market_key, market_label, selection_key, selection_label,
            odds_taken, odds_source, status, void_reason, final_score, settled_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
          [
            input.bet.id,
            s.fixtureId,
            s.matchLabel,
            s.homeTeam ?? null,
            s.awayTeam ?? null,
            s.homeTeamLogo ?? null,
            s.awayTeamLogo ?? null,
            s.leagueName,
            s.kickoffAt ?? null,
            s.marketKey,
            s.marketLabel,
            s.selectionKey,
            s.selectionLabel,
            Number(s.oddsTaken).toFixed(2),
            s.oddsSource,
            s.status,
            s.voidReason ?? null,
            s.finalScore ?? null,
            s.settledAt ?? settledAtIso
          ]
        );
      }
      if (input.historyEntry) {
        await client.query(
          `INSERT INTO bet_history (
            id, bet_id, user_id, reference, booking_code, bet_type, mode, outcome,
            stake_ghs, combined_odds, final_return_ghs, profit_ghs, void_reason,
            selections_snapshot, settled_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)
          ON CONFLICT (id) DO UPDATE SET
            outcome = EXCLUDED.outcome,
            final_return_ghs = EXCLUDED.final_return_ghs,
            profit_ghs = EXCLUDED.profit_ghs,
            void_reason = EXCLUDED.void_reason,
            selections_snapshot = EXCLUDED.selections_snapshot,
            settled_at = EXCLUDED.settled_at`,
          [
            input.historyEntry.id,
            input.historyEntry.betId,
            input.historyEntry.userId,
            input.historyEntry.reference,
            input.historyEntry.bookingCode ?? null,
            input.historyEntry.betType,
            input.historyEntry.mode,
            input.historyEntry.outcome,
            Number(input.historyEntry.stakeGhs).toFixed(2),
            String(input.historyEntry.combinedOdds),
            Number(input.historyEntry.finalReturnGhs).toFixed(2),
            profitGhs.toFixed(2),
            input.historyEntry.voidReason ?? null,
            JSON.stringify(toSafeJsonb2(input.historyEntry.selections)),
            new Date(input.historyEntry.settledAt)
          ]
        );
      }
      await client.query("COMMIT");
      return {
        alreadySettled: false,
        currentStatus: input.outcome,
        creditedGhs,
        wallet: mapPgWalletRow(updatedWalletRow),
        tx: insertedTxRow ? mapPgTxRow(insertedTxRow) : null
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
  });
}
async function cashoutSqlBetAtomically(input) {
  if (!isDatabaseConfigured()) {
    return { alreadySettled: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();
  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const betRes = await client.query("SELECT * FROM bets WHERE id = $1 FOR UPDATE", [
        input.bet.id
      ]);
      const lockedBet = betRes.rows[0];
      if (!lockedBet || String(lockedBet.status) !== "PENDING") {
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          input.bet.userId
        ]);
        await client.query("COMMIT");
        return {
          alreadySettled: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: null
        };
      }
      const dupCo = await client.query(
        "SELECT id FROM cashout_transactions WHERE bet_id = $1 OR idempotency_key = $2 LIMIT 1",
        [input.bet.id, input.cashoutTx.idempotencyKey]
      );
      if (dupCo.rows[0]) {
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          input.bet.userId
        ]);
        await client.query("COMMIT");
        return {
          alreadySettled: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: null
        };
      }
      await client.query(
        "INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING",
        [input.bet.userId, "GHS"]
      );
      const walletRes = await client.query(
        "SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE",
        [input.bet.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const totalWinningsPesewas = toPesewas(Number(wRow.total_winnings ?? 0));
      const amountPesewas = Math.max(0, Math.round(input.cashoutTx.amountPesewas));
      const afterPesewas = beforePesewas + amountPesewas;
      const amountGhs = fromPesewas(amountPesewas);
      const now = /* @__PURE__ */ new Date();
      const settledAtIso = input.bet.settledAt ?? now.toISOString();
      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             total_winnings = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [
          fromPesewas(afterPesewas).toFixed(2),
          fromPesewas(totalWinningsPesewas + amountPesewas).toFixed(2),
          now,
          input.bet.userId
        ]
      );
      const idemKey = `cashout:${input.bet.id}`;
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          idemKey,
          input.bet.userId,
          input.userEmail,
          "BET_CASHOUT",
          "COMPLETED",
          "CREDIT",
          input.bet.id,
          null,
          "HOUSE_PAYOUT_POOL",
          `USER_WALLET:${input.bet.userId}`,
          amountGhs.toFixed(2),
          fromPesewas(beforePesewas).toFixed(2),
          fromPesewas(afterPesewas).toFixed(2),
          input.description,
          JSON.stringify(toSafeJsonb2(input.metadata)),
          now
        ]
      );
      await client.query(
        `INSERT INTO cashout_transactions (
          id, offer_id, bet_id, user_id, idempotency_key, amount_pesewas, amount_ghs,
          max_quote_pesewas, is_partial, wallet_tx_id, status, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          input.cashoutTx.id,
          input.cashoutTx.offerId,
          input.bet.id,
          input.bet.userId,
          input.cashoutTx.idempotencyKey,
          amountPesewas,
          amountGhs.toFixed(2),
          input.cashoutTx.maxQuotePesewas,
          input.cashoutTx.isPartial,
          input.txId,
          "COMPLETED",
          now
        ]
      );
      await client.query(
        `INSERT INTO cashout_requests (
          id, bet_id, user_id, idempotency_key, requested_amount_ghs,
          provider_quote_ghs, status, provider_note, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          input.cashoutRequest.id,
          input.bet.id,
          input.bet.userId,
          input.cashoutRequest.idempotencyKey,
          amountGhs.toFixed(2),
          input.cashoutRequest.providerQuoteGhs !== null ? Number(input.cashoutRequest.providerQuoteGhs).toFixed(2) : null,
          "COMPLETED",
          input.cashoutRequest.providerNote,
          now
        ]
      );
      await client.query(
        `UPDATE bets
         SET status = 'CASHED_OUT',
             cashed_out_amount_ghs = $1,
             actual_payout_ghs = $1,
             profit_ghs = $2,
             is_partial_cashout = $3,
             settled_at = $4
         WHERE id = $5`,
        [
          amountGhs.toFixed(2),
          Number(input.bet.profitGhs ?? 0).toFixed(2),
          Boolean(input.bet.isPartialCashout),
          settledAtIso,
          input.bet.id
        ]
      );
      await client.query("UPDATE accepted_bets SET status = $1 WHERE bet_id = $2", [
        "CASHED_OUT",
        input.bet.id
      ]);
      if (input.historyEntry) {
        await client.query(
          `INSERT INTO bet_history (
            id, bet_id, user_id, reference, booking_code, bet_type, mode, outcome,
            stake_ghs, combined_odds, final_return_ghs, profit_ghs, void_reason,
            selections_snapshot, settled_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)
          ON CONFLICT (id) DO NOTHING`,
          [
            input.historyEntry.id,
            input.historyEntry.betId,
            input.historyEntry.userId,
            input.historyEntry.reference,
            input.historyEntry.bookingCode ?? null,
            input.historyEntry.betType,
            input.historyEntry.mode,
            "CASHED_OUT",
            Number(input.historyEntry.stakeGhs).toFixed(2),
            String(input.historyEntry.combinedOdds),
            amountGhs.toFixed(2),
            Number(input.bet.profitGhs ?? 0).toFixed(2),
            null,
            JSON.stringify(toSafeJsonb2(input.historyEntry.selections)),
            new Date(input.historyEntry.settledAt)
          ]
        );
      }
      await client.query("COMMIT");
      return {
        alreadySettled: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0])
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
  });
}
async function adjustSqlWalletAtomically(input) {
  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      duplicate: false,
      code: "INVALID_AMOUNT",
      error: "Database is not configured.",
      previousBalanceGhs: 0,
      newBalanceGhs: 0,
      deltaGhs: 0,
      wallet: null,
      tx: null
    };
  }
  await ensureAuthTablesExist();
  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingTxRes = await client.query(
        "SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1",
        [input.idempotencyKey]
      );
      if (existingTxRes.rows[0]) {
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          input.targetUserId
        ]);
        await client.query("COMMIT");
        const tx = mapPgTxRow(existingTxRes.rows[0]);
        return {
          ok: true,
          duplicate: true,
          previousBalanceGhs: tx.balanceBeforeGhs,
          newBalanceGhs: tx.balanceAfterGhs,
          deltaGhs: Number((tx.balanceAfterGhs - tx.balanceBeforeGhs).toFixed(2)),
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx
        };
      }
      await client.query(
        "INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING",
        [input.targetUserId, "GHS"]
      );
      const walletRes = await client.query(
        "SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE",
        [input.targetUserId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      let afterPesewas = beforePesewas;
      let txType = "ADMIN_ADJUSTMENT";
      let direction = "CREDIT";
      let amountPesewas = 0;
      let description = "";
      if (input.action === "CLEAR") {
        if (beforePesewas <= 0) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            duplicate: false,
            code: "ALREADY_ZERO",
            error: `Account ${input.targetEmail} already has an available balance of GH\u20B50.00.`,
            previousBalanceGhs: 0,
            newBalanceGhs: 0,
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null
          };
        }
        amountPesewas = beforePesewas;
        afterPesewas = 0;
        direction = "DEBIT";
        txType = "ADMIN_ADJUSTMENT";
        description = `Admin balance clear to GH\u20B50.00 \xB7 ${input.reason}`;
      } else if (input.action === "ADD" || input.action === "PROMOTIONAL_CREDIT") {
        amountPesewas = toPesewas(Number(input.amountGhs ?? 0));
        if (amountPesewas <= 0) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            duplicate: false,
            code: "INVALID_AMOUNT",
            error: "Credit amount must be greater than GH\u20B50.00.",
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null
          };
        }
        afterPesewas = beforePesewas + amountPesewas;
        direction = "CREDIT";
        txType = input.action === "PROMOTIONAL_CREDIT" ? "PROMOTIONAL_CREDIT" : "ADMIN_ADJUSTMENT";
        description = input.action === "PROMOTIONAL_CREDIT" ? `Promotional credit \xB7 ${input.reason}` : `Admin balance credit \xB7 ${input.reason}`;
      } else if (input.action === "DEDUCT") {
        amountPesewas = toPesewas(Number(input.amountGhs ?? 0));
        if (amountPesewas <= 0) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            duplicate: false,
            code: "INVALID_AMOUNT",
            error: "Deduction amount must be greater than GH\u20B50.00.",
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null
          };
        }
        if (beforePesewas < amountPesewas) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            duplicate: false,
            code: "INSUFFICIENT_BALANCE",
            error: `Cannot deduct GH\u20B5${fromPesewas(amountPesewas).toFixed(2)} \u2014 account only has GH\u20B5${fromPesewas(beforePesewas).toFixed(2)} available.`,
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null
          };
        }
        afterPesewas = beforePesewas - amountPesewas;
        direction = "DEBIT";
        txType = "ADMIN_ADJUSTMENT";
        description = `Admin balance deduction \xB7 ${input.reason}`;
      } else if (input.action === "SET") {
        const rawTarget = Number(input.targetBalanceGhs);
        if (!Number.isFinite(rawTarget) || rawTarget < 0) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            duplicate: false,
            code: "NEGATIVE_BALANCE",
            error: "Target wallet balance cannot be negative.",
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null
          };
        }
        const targetPesewas = toPesewas(rawTarget);
        if (targetPesewas === beforePesewas) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            duplicate: false,
            code: "NO_CHANGE",
            error: `Account balance is already GH\u20B5${fromPesewas(beforePesewas).toFixed(2)}.`,
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null
          };
        }
        const diffPesewas = targetPesewas - beforePesewas;
        amountPesewas = Math.abs(diffPesewas);
        afterPesewas = targetPesewas;
        direction = diffPesewas > 0 ? "CREDIT" : "DEBIT";
        txType = "ADMIN_ADJUSTMENT";
        description = `Admin set balance (GH\u20B5${fromPesewas(beforePesewas).toFixed(2)} -> GH\u20B5${fromPesewas(targetPesewas).toFixed(2)}) \xB7 ${input.reason}`;
      } else {
        amountPesewas = toPesewas(Number(input.amountGhs ?? 0));
        if (amountPesewas <= 0) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            duplicate: false,
            code: "INVALID_AMOUNT",
            error: "Reversal amount must be greater than GH\u20B50.00.",
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null
          };
        }
        direction = input.reversalDirection === "DEBIT" ? "DEBIT" : "CREDIT";
        if (direction === "DEBIT" && beforePesewas < amountPesewas) {
          await client.query("ROLLBACK");
          return {
            ok: false,
            duplicate: false,
            code: "INSUFFICIENT_BALANCE",
            error: `Cannot reverse-debit GH\u20B5${fromPesewas(amountPesewas).toFixed(2)} \u2014 account only has GH\u20B5${fromPesewas(beforePesewas).toFixed(2)} available.`,
            previousBalanceGhs: fromPesewas(beforePesewas),
            newBalanceGhs: fromPesewas(beforePesewas),
            deltaGhs: 0,
            wallet: mapPgWalletRow(wRow),
            tx: null
          };
        }
        afterPesewas = direction === "CREDIT" ? beforePesewas + amountPesewas : beforePesewas - amountPesewas;
        txType = "REVERSAL";
        description = `Admin financial reversal (${direction}) \xB7 ${input.reason}`;
      }
      const now = /* @__PURE__ */ new Date();
      const beforeGhs = fromPesewas(beforePesewas);
      const afterGhs = fromPesewas(afterPesewas);
      const amountGhs = fromPesewas(amountPesewas);
      const debitAccount = direction === "CREDIT" ? `ADMIN_TREASURY:${input.adminUserId}` : `USER_WALLET:${input.targetUserId}`;
      const creditAccount = direction === "CREDIT" ? `USER_WALLET:${input.targetUserId}` : `ADMIN_TREASURY:${input.adminUserId}`;
      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             updated_at = $2
         WHERE user_id = $3
         RETURNING *`,
        [afterGhs.toFixed(2), now, input.targetUserId]
      );
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.targetUserId,
          input.targetEmail,
          txType,
          "COMPLETED",
          direction,
          input.relatedBetId ?? null,
          input.adminUserId,
          debitAccount,
          creditAccount,
          amountGhs.toFixed(2),
          beforeGhs.toFixed(2),
          afterGhs.toFixed(2),
          description,
          JSON.stringify(
            toSafeJsonb2({
              action: input.action,
              direction,
              reason: input.reason,
              note: input.reason,
              creditedByUserId: input.adminUserId,
              creditedByEmail: input.adminEmail,
              creditedByName: input.adminName,
              adminId: input.adminUserId,
              adminEmail: input.adminEmail,
              targetUserId: input.targetUserId,
              targetEmail: input.targetEmail,
              targetName: input.targetName,
              targetAccountId: input.targetAccountId,
              targetRole: input.targetRole,
              selfCredit: input.targetUserId === input.adminUserId
            })
          ),
          now
        ]
      );
      await client.query(
        `INSERT INTO wallet_transactions (
          id, user_id, bet_id, reference, idempotency_key, tx_type,
          amount_pesewas, amount_ghs, balance_before_pesewas, balance_after_pesewas,
          description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13)
        ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          `wtx_${input.txId}`,
          input.targetUserId,
          input.relatedBetId ?? null,
          input.txReference,
          input.idempotencyKey,
          txType,
          direction === "CREDIT" ? amountPesewas : -amountPesewas,
          amountGhs.toFixed(2),
          beforePesewas,
          afterPesewas,
          description,
          JSON.stringify(toSafeJsonb2({ action: input.action, reason: input.reason, adminEmail: input.adminEmail })),
          now
        ]
      );
      await client.query("COMMIT");
      return {
        ok: true,
        duplicate: false,
        previousBalanceGhs: beforeGhs,
        newBalanceGhs: afterGhs,
        deltaGhs: fromPesewas(afterPesewas - beforePesewas),
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0])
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
  });
}
async function createSqlWithdrawalHoldAtomically(input) {
  if (!isDatabaseConfigured()) {
    return { ok: true, duplicate: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();
  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingTx = await client.query(
        "SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1",
        [input.idempotencyKey]
      );
      if (existingTx.rows[0]) {
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          input.withdrawal.userId
        ]);
        await client.query("COMMIT");
        return {
          ok: true,
          duplicate: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: mapPgTxRow(existingTx.rows[0])
        };
      }
      await client.query(
        "INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING",
        [input.withdrawal.userId, "GHS"]
      );
      const walletRes = await client.query(
        "SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE",
        [input.withdrawal.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const pendingPesewas = toPesewas(Number(wRow.pending_balance ?? 0));
      const amountPesewas = toPesewas(input.withdrawal.amountGhs);
      if (amountPesewas <= 0 || beforePesewas < amountPesewas) {
        await client.query("ROLLBACK");
        return {
          ok: false,
          duplicate: false,
          code: "INSUFFICIENT_BALANCE",
          error: `Insufficient available balance (GH\u20B5${fromPesewas(beforePesewas).toFixed(2)} available).`,
          wallet: mapPgWalletRow(wRow),
          tx: null
        };
      }
      const afterPesewas = beforePesewas - amountPesewas;
      const newPendingPesewas = pendingPesewas + amountPesewas;
      const now = /* @__PURE__ */ new Date();
      const amountGhs = fromPesewas(amountPesewas);
      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             pending_balance = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [
          fromPesewas(afterPesewas).toFixed(2),
          fromPesewas(newPendingPesewas).toFixed(2),
          now,
          input.withdrawal.userId
        ]
      );
      await client.query(
        `INSERT INTO withdrawals (
          id, reference, user_id, provider_code, amount_ghs, account_details,
          status, reviewed_by, review_note, reviewed_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          input.withdrawal.id,
          input.withdrawal.reference,
          input.withdrawal.userId,
          input.withdrawal.providerCode,
          amountGhs.toFixed(2),
          input.withdrawal.accountDetails,
          "PENDING_REVIEW",
          null,
          null,
          null,
          new Date(input.withdrawal.createdAt)
        ]
      );
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.withdrawal.userId,
          input.userEmail,
          "WITHDRAWAL_HOLD",
          "PENDING",
          "DEBIT",
          null,
          null,
          `USER_WALLET:${input.withdrawal.userId}`,
          "WITHDRAWAL_ESCROW",
          amountGhs.toFixed(2),
          fromPesewas(beforePesewas).toFixed(2),
          fromPesewas(afterPesewas).toFixed(2),
          `Withdrawal hold pending review \xB7 ${input.withdrawal.reference}`,
          JSON.stringify(
            toSafeJsonb2({
              withdrawalId: input.withdrawal.id,
              withdrawalReference: input.withdrawal.reference,
              providerCode: input.withdrawal.providerCode
            })
          ),
          now
        ]
      );
      await client.query("COMMIT");
      return {
        ok: true,
        duplicate: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0])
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
  });
}
async function createSqlAdminInstantWithdrawalAtomically(input) {
  if (!isDatabaseConfigured()) {
    return { ok: true, duplicate: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();
  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const existingTx = await client.query(
        "SELECT * FROM transactions WHERE idempotency_key = $1 LIMIT 1",
        [input.idempotencyKey]
      );
      if (existingTx.rows[0]) {
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          input.withdrawal.userId
        ]);
        await client.query("COMMIT");
        return {
          ok: true,
          duplicate: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: mapPgTxRow(existingTx.rows[0])
        };
      }
      await client.query(
        "INSERT INTO wallets (user_id, currency) VALUES ($1, $2) ON CONFLICT (user_id) DO NOTHING",
        [input.withdrawal.userId, "GHS"]
      );
      const walletRes = await client.query(
        "SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE",
        [input.withdrawal.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const totalWithdrawalsPesewas = toPesewas(Number(wRow.total_withdrawals ?? 0));
      const amountPesewas = toPesewas(input.withdrawal.amountGhs);
      if (amountPesewas <= 0 || beforePesewas < amountPesewas) {
        await client.query("ROLLBACK");
        return {
          ok: false,
          duplicate: false,
          code: "INSUFFICIENT_BALANCE",
          error: `Insufficient available balance (GH\u20B5${fromPesewas(beforePesewas).toFixed(2)} available).`,
          wallet: mapPgWalletRow(wRow),
          tx: null
        };
      }
      const afterPesewas = beforePesewas - amountPesewas;
      const newTotalWithdrawalsPesewas = totalWithdrawalsPesewas + amountPesewas;
      const now = /* @__PURE__ */ new Date();
      const amountGhs = fromPesewas(amountPesewas);
      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             total_withdrawals = $2,
             updated_at = $3
         WHERE user_id = $4
         RETURNING *`,
        [
          fromPesewas(afterPesewas).toFixed(2),
          fromPesewas(newTotalWithdrawalsPesewas).toFixed(2),
          now,
          input.withdrawal.userId
        ]
      );
      await client.query(
        `INSERT INTO withdrawals (
          id, reference, user_id, provider_code, amount_ghs, account_details,
          status, reviewed_by, review_note, reviewed_at, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          input.withdrawal.id,
          input.withdrawal.reference,
          input.withdrawal.userId,
          input.withdrawal.providerCode,
          amountGhs.toFixed(2),
          input.withdrawal.accountDetails,
          "PAID",
          input.withdrawal.reviewedBy ?? input.userEmail,
          input.withdrawal.reviewNote ?? "Instant Admin Withdrawal",
          input.withdrawal.reviewedAt ? new Date(input.withdrawal.reviewedAt) : now,
          new Date(input.withdrawal.createdAt)
        ]
      );
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          input.idempotencyKey,
          input.withdrawal.userId,
          input.userEmail,
          "WITHDRAWAL_PAID",
          "COMPLETED",
          "DEBIT",
          null,
          input.withdrawal.userId,
          `USER_WALLET:${input.withdrawal.userId}`,
          `EXTERNAL_PAYOUT:${input.withdrawal.providerCode}`,
          amountGhs.toFixed(2),
          fromPesewas(beforePesewas).toFixed(2),
          fromPesewas(afterPesewas).toFixed(2),
          `Instant admin withdrawal completed \xB7 ${input.withdrawal.reference}`,
          JSON.stringify(
            toSafeJsonb2({
              withdrawalId: input.withdrawal.id,
              withdrawalReference: input.withdrawal.reference,
              providerCode: input.withdrawal.providerCode,
              instantAdminWithdrawal: true
            })
          ),
          now
        ]
      );
      await client.query("COMMIT");
      return {
        ok: true,
        duplicate: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0])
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
  });
}
async function decideSqlWithdrawalAtomically(input) {
  if (!isDatabaseConfigured()) {
    return { alreadyReviewed: false, wallet: null, tx: null };
  }
  await ensureAuthTablesExist();
  return runWithTxRetry(async () => {
    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const wdRes = await client.query("SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE", [
        input.withdrawal.id
      ]);
      const wdRow = wdRes.rows[0];
      if (!wdRow || String(wdRow.status) !== "PENDING_REVIEW") {
        const wRes = await client.query("SELECT * FROM wallets WHERE user_id = $1 LIMIT 1", [
          input.withdrawal.userId
        ]);
        await client.query("COMMIT");
        return {
          alreadyReviewed: true,
          wallet: wRes.rows[0] ? mapPgWalletRow(wRes.rows[0]) : null,
          tx: null
        };
      }
      const walletRes = await client.query(
        "SELECT * FROM wallets WHERE user_id = $1 FOR UPDATE",
        [input.withdrawal.userId]
      );
      const wRow = walletRes.rows[0];
      const beforePesewas = toPesewas(Number(wRow.available_balance ?? 0));
      const pendingPesewas = toPesewas(Number(wRow.pending_balance ?? 0));
      const totalWithdrawalsPesewas = toPesewas(Number(wRow.total_withdrawals ?? 0));
      const amountPesewas = toPesewas(Number(wdRow.amount_ghs ?? input.withdrawal.amountGhs));
      const amountGhs = fromPesewas(amountPesewas);
      const now = /* @__PURE__ */ new Date();
      const reviewedAtIso = now.toISOString();
      let afterPesewas = beforePesewas;
      const newPendingPesewas = Math.max(0, pendingPesewas - amountPesewas);
      let newTotalWithdrawalsPesewas = totalWithdrawalsPesewas;
      let txType = "WITHDRAWAL_PAID";
      let direction = "NEUTRAL";
      let description = "";
      if (input.decision === "APPROVE") {
        newTotalWithdrawalsPesewas = totalWithdrawalsPesewas + amountPesewas;
        txType = "WITHDRAWAL_PAID";
        direction = "DEBIT";
        description = `Approved payout \xB7 ${input.withdrawal.reference}`;
      } else {
        afterPesewas = beforePesewas + amountPesewas;
        txType = "WITHDRAWAL_RELEASE";
        direction = "CREDIT";
        description = `Rejected withdrawal funds returned \xB7 ${input.withdrawal.reference}`;
      }
      const updatedWalletRes = await client.query(
        `UPDATE wallets
         SET available_balance = $1,
             pending_balance = $2,
             total_withdrawals = $3,
             updated_at = $4
         WHERE user_id = $5
         RETURNING *`,
        [
          fromPesewas(afterPesewas).toFixed(2),
          fromPesewas(newPendingPesewas).toFixed(2),
          fromPesewas(newTotalWithdrawalsPesewas).toFixed(2),
          now,
          input.withdrawal.userId
        ]
      );
      await client.query(
        `UPDATE withdrawals
         SET status = $1,
             reviewed_by = $2,
             review_note = $3,
             reviewed_at = $4
         WHERE id = $5`,
        [
          input.decision === "APPROVE" ? "PAID" : "REJECTED",
          input.adminEmail,
          input.note,
          reviewedAtIso,
          input.withdrawal.id
        ]
      );
      const idemKey = input.decision === "APPROVE" ? `wd-paid:${input.withdrawal.id}` : `wd-release:${input.withdrawal.id}`;
      const insertedTxRes = await client.query(
        `INSERT INTO transactions (
          id, reference, idempotency_key, user_id, user_email, type, status, direction,
          related_bet_id, admin_id, debit_account, credit_account,
          amount_ghs, balance_before_ghs, balance_after_ghs, description, metadata, created_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18)
        RETURNING *`,
        [
          input.txId,
          input.txReference,
          idemKey,
          input.withdrawal.userId,
          input.userEmail,
          txType,
          "COMPLETED",
          direction,
          null,
          input.adminId,
          "WITHDRAWAL_ESCROW",
          input.decision === "APPROVE" ? `PAYOUT_SETTLEMENT:${input.withdrawal.providerCode}` : `USER_WALLET:${input.withdrawal.userId}`,
          amountGhs.toFixed(2),
          fromPesewas(beforePesewas).toFixed(2),
          fromPesewas(afterPesewas).toFixed(2),
          description,
          JSON.stringify(
            toSafeJsonb2({
              withdrawalId: input.withdrawal.id,
              decision: input.decision,
              note: input.note,
              adminEmail: input.adminEmail
            })
          ),
          now
        ]
      );
      await client.query("COMMIT");
      return {
        alreadyReviewed: false,
        wallet: mapPgWalletRow(updatedWalletRes.rows[0]),
        tx: mapPgTxRow(insertedTxRes.rows[0])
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
  });
}
async function insertSqlSecurityAlert(alert) {
  if (!isDatabaseConfigured()) return;
  await ensureAuthTablesExist();
  const pool = createPool();
  await pool.query(
    `INSERT INTO financial_security_alerts (
      id, alert_type, severity, user_id, user_email, actor_user_id, actor_email,
      related_entity_id, title, details, metadata, status, resolved_by, resolved_at, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15)
    ON CONFLICT (id) DO NOTHING`,
    [
      alert.id,
      alert.alertType,
      alert.severity,
      alert.userId,
      alert.userEmail,
      alert.actorUserId,
      alert.actorEmail,
      alert.relatedEntityId,
      alert.title,
      alert.details,
      JSON.stringify(toSafeJsonb2(alert.metadata)),
      alert.status,
      alert.resolvedBy,
      alert.resolvedAt,
      new Date(alert.createdAt)
    ]
  );
}
async function loadSqlSecurityAlerts(limit = 200) {
  if (!isDatabaseConfigured()) return [];
  await ensureAuthTablesExist();
  const pool = createPool();
  const res = await pool.query(
    "SELECT * FROM financial_security_alerts ORDER BY created_at DESC LIMIT $1",
    [Math.max(1, Math.min(500, limit))]
  );
  return res.rows.map((r) => mapPgAlertRow(r));
}
async function resolveSqlSecurityAlert(alertId, resolvedBy) {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthTablesExist();
  const pool = createPool();
  const nowIso = (/* @__PURE__ */ new Date()).toISOString();
  const res = await pool.query(
    `UPDATE financial_security_alerts
     SET status = 'RESOLVED',
         resolved_by = $1,
         resolved_at = $2
     WHERE id = $3
     RETURNING *`,
    [resolvedBy, nowIso, alertId]
  );
  return res.rows[0] ? mapPgAlertRow(res.rows[0]) : null;
}
async function loadSqlFinancialReconciliation() {
  if (!isDatabaseConfigured()) return null;
  await ensureAuthTablesExist();
  const pool = createPool();
  const [walletAgg, txAgg, depAgg, wdAgg, alertAgg, unrecAgg] = await Promise.all([
    pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN u.role = 'USER' THEN w.available_balance ELSE 0 END), 0) AS user_liabilities,
        COALESCE(SUM(CASE WHEN u.role = 'SUB_ADMIN' THEN w.available_balance ELSE 0 END), 0) AS subadmin_liabilities,
        COALESCE(SUM(CASE WHEN u.role = 'ADMIN' THEN w.available_balance ELSE 0 END), 0) AS admin_balances,
        COALESCE(SUM(w.pending_balance), 0) AS total_pending
      FROM wallets w
      JOIN users u ON u.id = w.user_id
    `),
    pool.query(`
      SELECT
        COALESCE(SUM(CASE WHEN type = 'DEPOSIT' THEN amount_ghs ELSE 0 END), 0) AS deposits,
        COALESCE(SUM(CASE WHEN type = 'WITHDRAWAL_PAID' THEN amount_ghs ELSE 0 END), 0) AS withdrawals,
        COALESCE(SUM(CASE WHEN type = 'BET_STAKE' THEN amount_ghs ELSE 0 END), 0) AS stakes,
        COALESCE(SUM(CASE WHEN type = 'BET_WIN' THEN amount_ghs ELSE 0 END), 0) AS winnings,
        COALESCE(SUM(CASE WHEN type = 'BET_CASHOUT' THEN amount_ghs ELSE 0 END), 0) AS cashouts,
        COALESCE(SUM(CASE WHEN type = 'BET_REFUND' THEN amount_ghs ELSE 0 END), 0) AS void_refunds,
        COALESCE(SUM(CASE WHEN type = 'ADMIN_ADJUSTMENT' AND direction = 'CREDIT' THEN amount_ghs ELSE 0 END), 0) AS adj_credit,
        COALESCE(SUM(CASE WHEN type = 'ADMIN_ADJUSTMENT' AND direction = 'DEBIT' THEN amount_ghs ELSE 0 END), 0) AS adj_debit,
        COALESCE(SUM(CASE WHEN type = 'PROMOTIONAL_CREDIT' THEN amount_ghs ELSE 0 END), 0) AS promo_credits,
        COALESCE(SUM(CASE WHEN type = 'REVERSAL' THEN amount_ghs ELSE 0 END), 0) AS reversals
      FROM transactions
    `),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('INITIATED', 'PENDING')) AS pending_dep_count,
        COALESCE(SUM(amount_ghs) FILTER (WHERE status IN ('INITIATED', 'PENDING')), 0) AS pending_dep_ghs,
        COUNT(*) FILTER (WHERE status = 'FAILED') AS failed_dep_count,
        COALESCE(SUM(amount_ghs) FILTER (WHERE status = 'FAILED'), 0) AS failed_dep_ghs
      FROM deposits
    `),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE status IN ('PENDING_REVIEW', 'APPROVED')) AS pending_wd_count,
        COALESCE(SUM(amount_ghs) FILTER (WHERE status IN ('PENDING_REVIEW', 'APPROVED')), 0) AS pending_wd_ghs,
        COUNT(*) FILTER (WHERE status = 'REJECTED') AS rejected_wd_count,
        COALESCE(SUM(amount_ghs) FILTER (WHERE status = 'REJECTED'), 0) AS rejected_wd_ghs
      FROM withdrawals
    `),
    pool.query(`
      SELECT COUNT(*) AS open_alerts FROM financial_security_alerts WHERE status = 'OPEN'
    `),
    pool.query(`
      SELECT
        COUNT(*) AS unrec_count,
        COALESCE(SUM(d.amount_ghs), 0) AS unrec_ghs
      FROM deposits d
      WHERE d.status = 'VERIFIED'
        AND NOT EXISTS (
          SELECT 1 FROM transactions t
          WHERE t.type = 'DEPOSIT'
            AND (t.metadata->>'depositId' = d.id OR t.metadata->>'reference' = d.reference OR t.description LIKE '%' || d.reference || '%')
        )
    `)
  ]);
  const w = walletAgg.rows[0] ?? {};
  const t = txAgg.rows[0] ?? {};
  const d = depAgg.rows[0] ?? {};
  const wd = wdAgg.rows[0] ?? {};
  const al = alertAgg.rows[0] ?? {};
  const un = unrecAgg.rows[0] ?? {};
  const adjCredit = Number(t.adj_credit ?? 0);
  const adjDebit = Number(t.adj_debit ?? 0);
  return {
    totalUserWalletLiabilitiesGhs: Number(w.user_liabilities ?? 0),
    totalSubAdminWalletLiabilitiesGhs: Number(w.subadmin_liabilities ?? 0),
    totalAdminWalletBalancesGhs: Number(w.admin_balances ?? 0),
    totalPendingEscrowGhs: Number(w.total_pending ?? 0),
    totalDepositsGhs: Number(t.deposits ?? 0),
    totalWithdrawalsGhs: Number(t.withdrawals ?? 0),
    totalStakesGhs: Number(t.stakes ?? 0),
    totalWinningPayoutsGhs: Number(t.winnings ?? 0),
    totalCashoutPayoutsGhs: Number(t.cashouts ?? 0),
    totalVoidRefundsGhs: Number(t.void_refunds ?? 0),
    totalAdminAdjustmentsCreditGhs: adjCredit,
    totalAdminAdjustmentsDebitGhs: adjDebit,
    totalAdminAdjustmentsNetGhs: Number((adjCredit - adjDebit).toFixed(2)),
    totalPromotionalCreditsGhs: Number(t.promo_credits ?? 0),
    totalReversalsGhs: Number(t.reversals ?? 0),
    pendingTransactionsCount: Number(d.pending_dep_count ?? 0) + Number(wd.pending_wd_count ?? 0),
    pendingTransactionsGhs: Number(
      (Number(d.pending_dep_ghs ?? 0) + Number(wd.pending_wd_ghs ?? 0)).toFixed(2)
    ),
    failedTransactionsCount: Number(d.failed_dep_count ?? 0) + Number(wd.rejected_wd_count ?? 0),
    failedTransactionsGhs: Number(
      (Number(d.failed_dep_ghs ?? 0) + Number(wd.rejected_wd_ghs ?? 0)).toFixed(2)
    ),
    unreconciledTransactionsCount: Number(un.unrec_count ?? 0),
    unreconciledTransactionsGhs: Number(un.unrec_ghs ?? 0),
    openSecurityAlertsCount: Number(al.open_alerts ?? 0)
  };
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
    store.paymentProviders = store.paymentProviders.filter(
      (p) => p.code !== "PAYSWITCH"
    );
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
    if (explicitProvider === "API_FOOTBALL") {
      store.settings.activeFootballProvider = "API_FOOTBALL";
    } else if (explicitProvider === "HIGHLIGHTLY") {
      store.settings.activeFootballProvider = "HIGHLIGHTLY";
    } else if (process.env.HIGHLIGHTLY_API_KEY?.trim()) {
      store.settings.activeFootballProvider = "HIGHLIGHTLY";
    } else if (process.env.API_FOOTBALL_KEY?.trim()) {
      store.settings.activeFootballProvider = "API_FOOTBALL";
    } else if (!store.settings.activeFootballProvider) {
      store.settings.activeFootballProvider = "HIGHLIGHTLY";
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
        const [published, acks, sqlBookingCodes] = await Promise.all([
          loadSqlPublishedGames(),
          loadSqlWinCelebrationAcks(),
          loadSqlBookingCodes()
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
          "[db] Supplemental published games / win ack / booking codes hydration skipped:",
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
  let direction = params.direction ?? "CREDIT";
  switch (params.type) {
    case "DEPOSIT":
      direction = "CREDIT";
      after = roundMoney(before + amount);
      wallet.totalDeposits = roundMoney(wallet.totalDeposits + amount);
      break;
    case "WITHDRAWAL_HOLD":
      direction = "DEBIT";
      if (before < amount) throw new Error("Insufficient available balance.");
      after = roundMoney(before - amount);
      wallet.pendingBalance = roundMoney(wallet.pendingBalance + amount);
      break;
    case "WITHDRAWAL_RELEASE":
      direction = "CREDIT";
      wallet.pendingBalance = roundMoney(Math.max(0, wallet.pendingBalance - amount));
      after = roundMoney(before + amount);
      break;
    case "WITHDRAWAL_PAID":
      direction = "DEBIT";
      wallet.pendingBalance = roundMoney(Math.max(0, wallet.pendingBalance - amount));
      wallet.totalWithdrawals = roundMoney(wallet.totalWithdrawals + amount);
      after = before;
      break;
    case "BET_STAKE":
      direction = "DEBIT";
      if (before < amount) throw new Error("Insufficient available balance for stake.");
      after = roundMoney(before - amount);
      wallet.totalStakes = roundMoney(wallet.totalStakes + amount);
      break;
    case "BET_WIN":
    case "BET_CASHOUT":
      direction = "CREDIT";
      after = roundMoney(before + amount);
      wallet.totalWinnings = roundMoney(wallet.totalWinnings + amount);
      break;
    case "BET_REFUND":
      direction = "CREDIT";
      after = roundMoney(before + amount);
      wallet.totalStakes = roundMoney(Math.max(0, wallet.totalStakes - amount));
      break;
    case "COMMISSION_CREDIT":
    case "PROMOTIONAL_CREDIT":
      direction = "CREDIT";
      after = roundMoney(before + amount);
      break;
    case "ADMIN_ADJUSTMENT":
    case "REVERSAL":
      if (direction === "DEBIT") {
        if (before < amount) throw new Error("Insufficient available balance for debit adjustment.");
        after = roundMoney(before - amount);
      } else {
        after = roundMoney(before + amount);
      }
      break;
  }
  if (after < 0) {
    throw new Error("Wallet balance cannot be negative.");
  }
  wallet.availableBalance = after;
  wallet.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  const resolvedUserEmail = params.userEmail ?? store.users.find((u) => u.id === params.userId)?.email ?? null;
  const tx = {
    id: generateId("tx"),
    reference: generateReference("TXN"),
    idempotencyKey: params.idempotencyKey,
    userId: params.userId,
    userEmail: resolvedUserEmail,
    type: params.type,
    status: params.status ?? "COMPLETED",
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
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  store.transactions.unshift(tx);
  return { duplicate: false, tx, wallet };
}
function syncWalletIntoStore(store, wallet) {
  if (!wallet) return null;
  const idx = store.wallets.findIndex((w) => w.userId === wallet.userId);
  if (idx >= 0) {
    store.wallets[idx] = wallet;
  } else {
    store.wallets.push(wallet);
  }
  return wallet;
}
function syncTransactionIntoStore(store, tx) {
  if (!tx) return null;
  if (!store.transactions.some((existing) => existing.id === tx.id || existing.idempotencyKey === tx.idempotencyKey)) {
    store.transactions.unshift(tx);
  }
  return tx;
}
async function placeBetAtomicallyToSql(params) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await placeSqlBetAtomically({
      bet: params.bet,
      userEmail: params.userEmail,
      txId: generateId("tx"),
      txReference: generateReference("TXN"),
      txDescription: params.txDescription,
      txMetadata: params.txMetadata
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }
  const existingBet = store.bets.find((b) => b.idempotencyKey === params.bet.idempotencyKey);
  if (existingBet) {
    return {
      ok: true,
      duplicate: true,
      existingBetId: existingBet.id,
      wallet: getOrCreateWallet(store, params.bet.userId),
      tx: store.transactions.find((t) => t.idempotencyKey === `bet_stake:${params.bet.idempotencyKey}`) ?? null
    };
  }
  const wallet = getOrCreateWallet(store, params.bet.userId);
  if (wallet.availableBalance < params.bet.stakeGhs) {
    return {
      ok: false,
      duplicate: false,
      code: "INSUFFICIENT_BALANCE",
      error: `Insufficient available balance (GH\u20B5${wallet.availableBalance.toFixed(2)} available).`,
      availableBalanceGhs: wallet.availableBalance,
      wallet,
      tx: null
    };
  }
  const ledger = applyLedgerMutation(store, {
    userId: params.bet.userId,
    userEmail: params.userEmail,
    type: "BET_STAKE",
    direction: "DEBIT",
    status: "COMPLETED",
    relatedBetId: params.bet.id,
    amountGhs: params.bet.stakeGhs,
    idempotencyKey: `bet_stake:${params.bet.idempotencyKey}`,
    debitAccount: `USER_WALLET:${params.bet.userId}`,
    creditAccount: "HOUSE_RISK_POOL",
    description: params.txDescription,
    metadata: params.txMetadata
  });
  return {
    ok: true,
    duplicate: false,
    wallet: ledger.wallet,
    tx: ledger.tx
  };
}
async function settleBetAtomicallyToSql(params) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await settleSqlBetAtomically({
      ...params,
      txId: generateId("tx"),
      txReference: generateReference("TXN")
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }
  const payoutGhs = Math.round(params.payoutPesewas) / 100;
  let tx = null;
  let wallet = getOrCreateWallet(store, params.bet.userId);
  if (params.outcome === "WON" && payoutGhs > 0) {
    const ledger = applyLedgerMutation(store, {
      userId: params.bet.userId,
      userEmail: params.userEmail,
      type: "BET_WIN",
      direction: "CREDIT",
      status: "COMPLETED",
      relatedBetId: params.bet.id,
      adminId: params.adminId,
      amountGhs: payoutGhs,
      idempotencyKey: `bet_win:${params.bet.id}`,
      debitAccount: "HOUSE_PAYOUT_POOL",
      creditAccount: `USER_WALLET:${params.bet.userId}`,
      description: `Winning payout \xB7 Ticket ${params.bet.reference}`,
      metadata: { betId: params.bet.id, reference: params.bet.reference, reason: params.reason }
    });
    wallet = ledger.wallet;
    tx = ledger.tx;
  } else if ((params.outcome === "VOID" || params.outcome === "CANCELLED") && payoutGhs > 0) {
    const ledger = applyLedgerMutation(store, {
      userId: params.bet.userId,
      userEmail: params.userEmail,
      type: "BET_REFUND",
      direction: "CREDIT",
      status: "COMPLETED",
      relatedBetId: params.bet.id,
      adminId: params.adminId,
      amountGhs: payoutGhs,
      idempotencyKey: `bet_refund:${params.bet.id}`,
      debitAccount: "HOUSE_RISK_POOL",
      creditAccount: `USER_WALLET:${params.bet.userId}`,
      description: `${params.outcome === "CANCELLED" ? "Cancelled" : "Void"} stake refund \xB7 Ticket ${params.bet.reference}`,
      metadata: { betId: params.bet.id, reference: params.bet.reference, reason: params.reason }
    });
    wallet = ledger.wallet;
    tx = ledger.tx;
  }
  return {
    alreadySettled: false,
    currentStatus: params.outcome,
    creditedGhs: params.outcome === "LOST" ? 0 : payoutGhs,
    wallet,
    tx
  };
}
async function cashoutBetAtomicallyToSql(params) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await cashoutSqlBetAtomically({
      ...params,
      txId: generateId("tx"),
      txReference: generateReference("TXN")
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }
  const ledger = applyLedgerMutation(store, {
    userId: params.bet.userId,
    userEmail: params.userEmail,
    type: "BET_CASHOUT",
    direction: "CREDIT",
    status: "COMPLETED",
    relatedBetId: params.bet.id,
    amountGhs: params.cashoutTx.amountGhs,
    idempotencyKey: params.cashoutTx.idempotencyKey,
    debitAccount: "HOUSE_PAYOUT_POOL",
    creditAccount: `USER_WALLET:${params.bet.userId}`,
    description: params.description,
    metadata: params.metadata
  });
  return {
    alreadySettled: false,
    wallet: ledger.wallet,
    tx: ledger.tx
  };
}
async function adjustWalletAtomicallyToSql(params) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await adjustSqlWalletAtomically({
      ...params,
      txId: generateId("tx"),
      txReference: generateReference("ADJ")
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }
  const wallet = getOrCreateWallet(store, params.targetUserId);
  const before = roundMoney(wallet.availableBalance);
  let targetAfter = before;
  let direction = "CREDIT";
  let txType = "ADMIN_ADJUSTMENT";
  if (params.action === "CLEAR") {
    if (before <= 0) {
      return {
        ok: false,
        duplicate: false,
        code: "ALREADY_ZERO",
        error: "Account available balance is already GH\u20B50.00.",
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null
      };
    }
    targetAfter = 0;
    direction = "DEBIT";
  } else if (params.action === "ADD" || params.action === "PROMOTIONAL_CREDIT") {
    const amt = roundMoney(Number(params.amountGhs ?? 0));
    if (amt <= 0) {
      return {
        ok: false,
        duplicate: false,
        code: "INVALID_AMOUNT",
        error: "Amount must be greater than GH\u20B50.00.",
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null
      };
    }
    targetAfter = roundMoney(before + amt);
    direction = "CREDIT";
    txType = params.action === "PROMOTIONAL_CREDIT" ? "PROMOTIONAL_CREDIT" : "ADMIN_ADJUSTMENT";
  } else if (params.action === "DEDUCT") {
    const amt = roundMoney(Number(params.amountGhs ?? 0));
    if (amt <= 0) {
      return {
        ok: false,
        duplicate: false,
        code: "INVALID_AMOUNT",
        error: "Amount must be greater than GH\u20B50.00.",
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null
      };
    }
    if (before < amt) {
      return {
        ok: false,
        duplicate: false,
        code: "INSUFFICIENT_BALANCE",
        error: `Cannot deduct GH\u20B5${amt.toFixed(2)} from GH\u20B5${before.toFixed(2)} available balance.`,
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null
      };
    }
    targetAfter = roundMoney(before - amt);
    direction = "DEBIT";
  } else if (params.action === "SET") {
    const nextBal = roundMoney(Number(params.targetBalanceGhs ?? -1));
    if (!Number.isFinite(nextBal) || nextBal < 0) {
      return {
        ok: false,
        duplicate: false,
        code: "NEGATIVE_BALANCE",
        error: "Target balance cannot be negative.",
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null
      };
    }
    if (nextBal === before) {
      return {
        ok: false,
        duplicate: false,
        code: "NO_CHANGE",
        error: `Wallet balance is already GH\u20B5${before.toFixed(2)}.`,
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null
      };
    }
    targetAfter = nextBal;
    direction = nextBal > before ? "CREDIT" : "DEBIT";
  } else if (params.action === "REVERSAL") {
    const amt = roundMoney(Number(params.amountGhs ?? 0));
    if (amt <= 0) {
      return {
        ok: false,
        duplicate: false,
        code: "INVALID_AMOUNT",
        error: "Reversal amount must be greater than GH\u20B50.00.",
        previousBalanceGhs: before,
        newBalanceGhs: before,
        deltaGhs: 0,
        wallet,
        tx: null
      };
    }
    direction = params.reversalDirection ?? "DEBIT";
    txType = "REVERSAL";
    if (direction === "DEBIT") {
      if (before < amt) {
        return {
          ok: false,
          duplicate: false,
          code: "INSUFFICIENT_BALANCE",
          error: `Cannot reverse-debit GH\u20B5${amt.toFixed(2)} from GH\u20B5${before.toFixed(2)}.`,
          previousBalanceGhs: before,
          newBalanceGhs: before,
          deltaGhs: 0,
          wallet,
          tx: null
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
    status: "COMPLETED",
    relatedBetId: params.relatedBetId ?? null,
    adminId: params.adminUserId,
    amountGhs: absDelta,
    idempotencyKey: params.idempotencyKey,
    debitAccount: direction === "DEBIT" ? `USER_WALLET:${params.targetUserId}` : `ADMIN_TREASURY:${params.adminEmail}`,
    creditAccount: direction === "CREDIT" ? `USER_WALLET:${params.targetUserId}` : `ADMIN_TREASURY:${params.adminEmail}`,
    description: `Admin ${params.action} (${params.reason})`,
    metadata: {
      action: params.action,
      reason: params.reason,
      adminId: params.adminUserId,
      adminEmail: params.adminEmail,
      targetEmail: params.targetEmail
    }
  });
  return {
    ok: true,
    duplicate: ledger.duplicate,
    previousBalanceGhs: before,
    newBalanceGhs: ledger.wallet.availableBalance,
    deltaGhs: roundMoney(ledger.wallet.availableBalance - before),
    wallet: ledger.wallet,
    tx: ledger.tx
  };
}
async function createWithdrawalHoldAtomicallyToSql(params) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await createSqlWithdrawalHoldAtomically({
      ...params,
      txId: generateId("tx"),
      txReference: generateReference("TXN")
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
      code: "INSUFFICIENT_BALANCE",
      error: `Insufficient available balance (GH\u20B5${wallet.availableBalance.toFixed(2)} available).`,
      wallet,
      tx: null
    };
  }
  const ledger = applyLedgerMutation(store, {
    userId: params.withdrawal.userId,
    userEmail: params.userEmail,
    type: "WITHDRAWAL_HOLD",
    direction: "DEBIT",
    status: "PENDING",
    amountGhs: params.withdrawal.amountGhs,
    idempotencyKey: params.idempotencyKey,
    debitAccount: `USER_WALLET:${params.withdrawal.userId}`,
    creditAccount: "WITHDRAWAL_ESCROW",
    description: `Withdrawal hold pending review \xB7 ${params.withdrawal.reference}`,
    metadata: { withdrawalId: params.withdrawal.id, reference: params.withdrawal.reference }
  });
  return { ok: true, duplicate: ledger.duplicate, wallet: ledger.wallet, tx: ledger.tx };
}
async function createAdminInstantWithdrawalAtomicallyToSql(params) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await createSqlAdminInstantWithdrawalAtomically({
      ...params,
      txId: generateId("tx"),
      txReference: generateReference("TXN")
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
      code: "INSUFFICIENT_BALANCE",
      error: `Insufficient available balance (GH\u20B5${wallet.availableBalance.toFixed(2)} available).`,
      wallet,
      tx: null
    };
  }
  const existingTx = store.transactions.find((t) => t.idempotencyKey === params.idempotencyKey);
  if (existingTx) {
    return { ok: true, duplicate: true, wallet, tx: existingTx };
  }
  const before = wallet.availableBalance;
  wallet.availableBalance = roundMoney(wallet.availableBalance - params.withdrawal.amountGhs);
  wallet.totalWithdrawals = roundMoney(wallet.totalWithdrawals + params.withdrawal.amountGhs);
  wallet.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  const tx = {
    id: generateId("tx"),
    reference: generateReference("TXN"),
    idempotencyKey: params.idempotencyKey,
    userId: params.withdrawal.userId,
    userEmail: params.userEmail,
    type: "WITHDRAWAL_PAID",
    status: "COMPLETED",
    direction: "DEBIT",
    relatedBetId: null,
    adminId: params.withdrawal.userId,
    debitAccount: `USER_WALLET:${params.withdrawal.userId}`,
    creditAccount: `EXTERNAL_PAYOUT:${params.withdrawal.providerCode}`,
    amountGhs: params.withdrawal.amountGhs,
    balanceBeforeGhs: before,
    balanceAfterGhs: wallet.availableBalance,
    description: `Instant admin withdrawal completed \xB7 ${params.withdrawal.reference}`,
    metadata: {
      withdrawalId: params.withdrawal.id,
      withdrawalReference: params.withdrawal.reference,
      providerCode: params.withdrawal.providerCode,
      instantAdminWithdrawal: true
    },
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  store.transactions.unshift(tx);
  return { ok: true, duplicate: false, wallet, tx };
}
async function decideWithdrawalAtomicallyToSql(params) {
  assertProductionDatabaseConfigured();
  const store = getStore();
  if (hasSqlEnv()) {
    const res = await decideSqlWithdrawalAtomically({
      ...params,
      txId: generateId("tx"),
      txReference: generateReference("TXN")
    });
    if (res.wallet) syncWalletIntoStore(store, res.wallet);
    if (res.tx) syncTransactionIntoStore(store, res.tx);
    return res;
  }
  if (params.withdrawal.status !== "PENDING_REVIEW") {
    return {
      alreadyReviewed: true,
      wallet: getOrCreateWallet(store, params.withdrawal.userId),
      tx: null
    };
  }
  const ledger = applyLedgerMutation(store, {
    userId: params.withdrawal.userId,
    userEmail: params.userEmail,
    type: params.decision === "APPROVE" ? "WITHDRAWAL_PAID" : "WITHDRAWAL_RELEASE",
    direction: params.decision === "APPROVE" ? "DEBIT" : "CREDIT",
    status: "COMPLETED",
    adminId: params.adminId,
    amountGhs: params.withdrawal.amountGhs,
    idempotencyKey: `wd_${params.decision.toLowerCase()}:${params.withdrawal.id}`,
    debitAccount: "WITHDRAWAL_ESCROW",
    creditAccount: params.decision === "APPROVE" ? `PROVIDER_PAYOUT:${params.withdrawal.providerCode}` : `USER_WALLET:${params.withdrawal.userId}`,
    description: params.decision === "APPROVE" ? `Withdrawal approved & paid (${params.withdrawal.reference})` : `Withdrawal rejected & released (${params.withdrawal.reference})`,
    metadata: { withdrawalId: params.withdrawal.id, note: params.note, adminEmail: params.adminEmail }
  });
  return { alreadyReviewed: false, wallet: ledger.wallet, tx: ledger.tx };
}
async function persistSecurityAlertToSql(alert) {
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
        "[security][db] Failed to persist security alert:",
        err instanceof Error ? err.message : "unknown"
      );
    }
  }
}
async function refreshSecurityAlertsFromSql(limit = 200) {
  const store = getStore();
  if (!Array.isArray(store.securityAlerts)) store.securityAlerts = [];
  if (hasSqlEnv()) {
    try {
      const fresh = await loadSqlSecurityAlerts(limit);
      store.securityAlerts = fresh;
      return fresh;
    } catch (err) {
      console.warn(
        "[security][db] Failed to load security alerts from SQL:",
        err instanceof Error ? err.message : "unknown"
      );
    }
  }
  return store.securityAlerts.slice(0, limit);
}
async function resolveSecurityAlertInSql(alertId, resolvedBy) {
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
  existing.status = "RESOLVED";
  existing.resolvedBy = resolvedBy;
  existing.resolvedAt = (/* @__PURE__ */ new Date()).toISOString();
  return existing;
}
async function getFinancialReconciliationFromSql() {
  if (!hasSqlEnv()) return null;
  return loadSqlFinancialReconciliation();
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
function mergeBookingCodesIntoStore(store, remoteCodes) {
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
  const byCode = /* @__PURE__ */ new Map();
  for (const item of remoteCodes) {
    if (item && typeof item.code === "string") {
      byCode.set(item.code.toUpperCase(), item);
    }
  }
  for (const local of store.bookingCodes) {
    if (local && typeof local.code === "string") {
      const key = local.code.toUpperCase();
      if (!byCode.has(key)) {
        byCode.set(key, local);
      }
    }
  }
  store.bookingCodes = Array.from(byCode.values()).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 500);
}
var lastBookingCodesSyncAtMs = 0;
async function refreshBookingCodesFromSql(force = false) {
  const store = getStore();
  if (!hasSqlEnv()) return;
  if (!force && Date.now() - lastBookingCodesSyncAtMs < 2500) return;
  try {
    const remote = await loadSqlBookingCodes();
    if (remote) {
      mergeBookingCodesIntoStore(store, remote);
    }
    lastBookingCodesSyncAtMs = Date.now();
  } catch (err) {
    const code = extractPgErrorCode(err);
    console.warn(
      "[bookings][db] Fresh booking codes read failed:",
      code || (err instanceof Error ? err.message : "unknown")
    );
  }
}
async function persistBookingCodesToSql() {
  const store = getStore();
  if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
  if (hasSqlEnv()) {
    try {
      await upsertSqlBookingCodes(store.bookingCodes);
      lastBookingCodesSyncAtMs = Date.now();
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error(
        `[bookings][db] Booking codes SQL upsert failed (code=${code || "NONE"}):`,
        err instanceof Error ? err.message : "unknown"
      );
      if (isProductionRuntime()) throw err;
    }
  }
  persistStore();
}
async function persistSettledBetToSql(bet, wallet, tx, historyEntry, cashoutRequest) {
  if (hasSqlEnv()) {
    try {
      await upsertSqlSettledBetAndPayout(bet, wallet, tx, historyEntry, cashoutRequest);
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
async function getWithdrawalRestrictionForUser(userId) {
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
        `[withdrawals][db] Restriction lookup failed (code=${code || "NONE"}):`,
        err instanceof Error ? err.message : "unknown"
      );
      if (isProductionRuntime()) throw err;
    }
  }
  return store.withdrawalRestrictions.find((r) => r.userId === userId) ?? null;
}
async function refreshWithdrawalRestrictionsFromSql() {
  const store = getStore();
  if (!Array.isArray(store.withdrawalRestrictions)) store.withdrawalRestrictions = [];
  if (!Array.isArray(store.withdrawalRestrictionHistory)) store.withdrawalRestrictionHistory = [];
  if (hasSqlEnv()) {
    try {
      const [restrictions, history] = await Promise.all([
        loadAllSqlWithdrawalRestrictions(),
        loadSqlWithdrawalRestrictionHistory(400)
      ]);
      store.withdrawalRestrictions = restrictions;
      store.withdrawalRestrictionHistory = history;
      return { restrictions, history };
    } catch (err) {
      const code = extractPgErrorCode(err);
      console.error(
        `[withdrawals][db] Restriction list refresh failed (code=${code || "NONE"}):`,
        err instanceof Error ? err.message : "unknown"
      );
      if (isProductionRuntime()) throw err;
    }
  }
  return {
    restrictions: store.withdrawalRestrictions,
    history: store.withdrawalRestrictionHistory
  };
}
async function persistWithdrawalRestrictionToSql(record, historyEntry) {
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

// server/systemBets.ts
var SYSTEM_BET_DEFINITIONS = [
  {
    code: "TRIXIE",
    name: "Trixie",
    requiredSelections: 3,
    combinationCount: 4,
    minFoldSize: 2,
    maxFoldSize: 3,
    breakdown: "3 Doubles, 1 Treble (4 bets)"
  },
  {
    code: "PATENT",
    name: "Patent",
    requiredSelections: 3,
    combinationCount: 7,
    minFoldSize: 1,
    maxFoldSize: 3,
    breakdown: "3 Singles, 3 Doubles, 1 Treble (7 bets)"
  },
  {
    code: "YANKEE",
    name: "Yankee",
    requiredSelections: 4,
    combinationCount: 11,
    minFoldSize: 2,
    maxFoldSize: 4,
    breakdown: "6 Doubles, 4 Trebles, 1 Four-Fold (11 bets)"
  },
  {
    code: "LUCKY_15",
    name: "Lucky 15",
    requiredSelections: 4,
    combinationCount: 15,
    minFoldSize: 1,
    maxFoldSize: 4,
    breakdown: "4 Singles, 6 Doubles, 4 Trebles, 1 Four-Fold (15 bets)"
  },
  {
    code: "HEINZ",
    name: "Heinz",
    requiredSelections: 6,
    combinationCount: 57,
    minFoldSize: 2,
    maxFoldSize: 6,
    breakdown: "15 Doubles, 20 Trebles, 15 4-Folds, 6 5-Folds, 1 6-Fold (57 bets)"
  },
  {
    code: "SUPER_HEINZ",
    name: "Super Heinz",
    requiredSelections: 7,
    combinationCount: 120,
    minFoldSize: 2,
    maxFoldSize: 7,
    breakdown: "21 Doubles, 35 Trebles, 35 4-Folds, 21 5-Folds, 7 6-Folds, 1 7-Fold (120 bets)"
  },
  {
    code: "GOLIATH",
    name: "Goliath",
    requiredSelections: 8,
    combinationCount: 247,
    minFoldSize: 2,
    maxFoldSize: 8,
    breakdown: "28 Doubles, 56 Trebles, 70 4-Folds, 56 5-Folds, 28 6-Folds, 8 7-Folds, 1 8-Fold (247 bets)"
  }
];
function getSystemBetDefinition(code) {
  if (!code) return null;
  const normalized = String(code).trim().toUpperCase().replace(/\s+/g, "_");
  return SYSTEM_BET_DEFINITIONS.find((d) => d.code === normalized) ?? null;
}
function generateIndexCombinations(n, minSize, maxSize) {
  const results = [];
  const current = [];
  function backtrack(start, targetSize) {
    if (current.length === targetSize) {
      results.push([...current]);
      return;
    }
    const remaining = targetSize - current.length;
    for (let i = start; i <= n - remaining; i += 1) {
      current.push(i);
      backtrack(i + 1, targetSize);
      current.pop();
    }
  }
  for (let size = minSize; size <= maxSize; size += 1) {
    backtrack(0, size);
  }
  return results;
}
function calculateSystemBetSummary(params) {
  const def = getSystemBetDefinition(params.systemType);
  if (!def) {
    return { ok: false, error: `Unsupported system bet type: ${params.systemType}` };
  }
  if (params.oddsList.length !== def.requiredSelections) {
    return {
      ok: false,
      error: `${def.name} requires exactly ${def.requiredSelections} selections (currently ${params.oddsList.length}).`
    };
  }
  const unitStakePesewas = Math.round(Math.max(0, Number(params.unitStakeGhs) || 0) * 100);
  const totalStakePesewas = unitStakePesewas * def.combinationCount;
  const maxWinPesewas = Math.round(Math.max(0, params.maxPotentialWinGhs) * 100);
  const combos = generateIndexCombinations(def.requiredSelections, def.minFoldSize, def.maxFoldSize);
  let rawPayoutPesewas = 0;
  for (const combo of combos) {
    let comboOdds = 1;
    for (const idx of combo) {
      comboOdds *= Math.max(1, Number(params.oddsList[idx]) || 1);
    }
    rawPayoutPesewas += Math.round(unitStakePesewas * comboOdds);
  }
  const capped = rawPayoutPesewas > maxWinPesewas;
  const maxPayoutPesewas = Math.min(rawPayoutPesewas, maxWinPesewas);
  const effectiveCombinedOdds = totalStakePesewas > 0 ? Number((maxPayoutPesewas / totalStakePesewas).toFixed(4)) : 1;
  return {
    ok: true,
    definition: def,
    unitStakePesewas,
    totalStakePesewas,
    totalStakeGhs: Number((totalStakePesewas / 100).toFixed(2)),
    maxPayoutPesewas,
    maxPayoutGhs: Number((maxPayoutPesewas / 100).toFixed(2)),
    capped,
    effectiveCombinedOdds,
    combinationCount: def.combinationCount
  };
}
function evaluateSystemBetSettlement(params) {
  const def = getSystemBetDefinition(params.systemType);
  if (!def || params.selections.length !== def.requiredSelections) {
    return {
      readyToSettle: false,
      outcome: "PENDING",
      payoutPesewas: 0,
      payoutGhs: 0,
      winningCombosCount: 0,
      totalCombosCount: 0
    };
  }
  const combos = generateIndexCombinations(def.requiredSelections, def.minFoldSize, def.maxFoldSize);
  const unitStakePesewas = Math.round(Math.max(0, params.unitStakeGhs) * 100);
  const maxWinPesewas = Math.round(Math.max(0, params.maxPotentialWinGhs) * 100);
  const allVoid = params.selections.every((s) => s.status === "VOID");
  if (allVoid) {
    const refundPesewas = unitStakePesewas * def.combinationCount;
    return {
      readyToSettle: true,
      outcome: "VOID",
      payoutPesewas: refundPesewas,
      payoutGhs: Number((refundPesewas / 100).toFixed(2)),
      winningCombosCount: 0,
      totalCombosCount: combos.length
    };
  }
  let hasLiveOrPendingCombo = false;
  let settledPayoutPesewas = 0;
  let winningCombosCount = 0;
  for (const combo of combos) {
    const legs = combo.map((idx) => params.selections[idx]);
    if (legs.some((l) => l.status === "LOST")) {
      continue;
    }
    if (legs.some((l) => l.status === "PENDING" || l.status === "RUNNING")) {
      hasLiveOrPendingCombo = true;
      continue;
    }
    let comboOdds = 1;
    for (const l of legs) {
      comboOdds *= l.status === "VOID" ? 1 : Math.max(1, Number(l.oddsTaken) || 1);
    }
    settledPayoutPesewas += Math.round(unitStakePesewas * comboOdds);
    winningCombosCount += 1;
  }
  if (hasLiveOrPendingCombo) {
    return {
      readyToSettle: false,
      outcome: "PENDING",
      payoutPesewas: 0,
      payoutGhs: 0,
      winningCombosCount,
      totalCombosCount: combos.length
    };
  }
  const finalPayoutPesewas = Math.min(settledPayoutPesewas, maxWinPesewas);
  if (finalPayoutPesewas > 0) {
    return {
      readyToSettle: true,
      outcome: "WON",
      payoutPesewas: finalPayoutPesewas,
      payoutGhs: Number((finalPayoutPesewas / 100).toFixed(2)),
      winningCombosCount,
      totalCombosCount: combos.length
    };
  }
  return {
    readyToSettle: true,
    outcome: "LOST",
    payoutPesewas: 0,
    payoutGhs: 0,
    winningCombosCount: 0,
    totalCombosCount: combos.length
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
var recentBetSignatures = /* @__PURE__ */ new Map();
var recentFinancialActivity = /* @__PURE__ */ new Map();
var recentRepeatedTxAlertAt = /* @__PURE__ */ new Map();
async function raiseFinancialSecurityAlert(store, input) {
  const alert = {
    id: generateId("sal"),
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
    status: "OPEN",
    resolvedBy: null,
    resolvedAt: null,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await persistSecurityAlertToSql(alert);
  const mainAdmins = store.users.filter((u) => u.role === "ADMIN");
  for (const admin of mainAdmins) {
    pushNotification(store, {
      userId: admin.id,
      category: "ADMIN",
      title: `[SECURITY ${alert.severity}] ${alert.title}`,
      message: alert.details
    });
  }
  pushAuditLog(
    store,
    input.actorUserId ? store.users.find((u) => u.id === input.actorUserId) ?? null : null,
    `SECURITY_ALERT_${alert.alertType}`,
    "SECURITY_ALERT",
    alert.id,
    `${alert.title} \xB7 ${alert.details}`
  );
  return alert;
}
function trackFinancialVelocity(store, user, actionLabel) {
  const now = Date.now();
  const windowMs = 3e4;
  const timestamps = (recentFinancialActivity.get(user.id) ?? []).filter((ts) => now - ts <= windowMs);
  timestamps.push(now);
  recentFinancialActivity.set(user.id, timestamps);
  if (timestamps.length >= 6) {
    const lastAlert = recentRepeatedTxAlertAt.get(user.id) ?? 0;
    if (now - lastAlert > 3e4) {
      recentRepeatedTxAlertAt.set(user.id, now);
      void raiseFinancialSecurityAlert(store, {
        alertType: "SUSPICIOUS_REPEATED_TRANSACTION",
        severity: "MEDIUM",
        userId: user.id,
        userEmail: user.email,
        actorUserId: user.id,
        actorEmail: user.email,
        title: "Suspicious Repeated Financial Transactions",
        details: `${user.email} triggered ${timestamps.length} financial actions within 30 seconds (latest: ${actionLabel}).`,
        metadata: { countInWindow: timestamps.length, windowSeconds: 30, latestAction: actionLabel }
      });
    }
  }
}
function requireMainAdminFinancial(req, res, next) {
  if (!req.authUser || req.authUser.role !== "ADMIN") {
    const store = getStore();
    const actor = req.authUser ?? null;
    void raiseFinancialSecurityAlert(store, {
      alertType: "UNAUTHORIZED_BALANCE_MODIFICATION",
      severity: "CRITICAL",
      userId: actor?.id ?? null,
      userEmail: actor?.email ?? null,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? "UNAUTHENTICATED",
      relatedEntityId: req.originalUrl,
      title: "Unauthorized Financial Control Attempt Blocked",
      details: `${actor ? `${actor.email} (${actor.role})` : "Unauthenticated request"} attempted ${req.method} ${req.originalUrl}. Main Admin privileges are strictly required.`,
      metadata: {
        method: req.method,
        path: req.originalUrl,
        actorRole: actor?.role ?? "NONE",
        ip: req.ip
      }
    });
    return res.status(403).json({
      code: "MAIN_ADMIN_ONLY",
      error: "Forbidden: Only the Main Admin can access financial controls, balance adjustments, settlement corrections, or reconciliation."
    });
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
  let fixture = store.fixtures.find((f) => f.id === fixtureId);
  if (!fixture && fixtureId.startsWith("vf-")) {
    fixture = resolveVirtualFixtureById(fixtureId) ?? void 0;
  }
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
  const { goalSchedule: _redactedGoalSchedule, ...publicFixture } = fixture;
  return {
    ...publicFixture,
    internalFixtureId: fixture.internalFixtureId ?? fixture.id,
    highlightlyFixtureId: fixture.highlightlyFixtureId ?? (fixture.provider === "HIGHLIGHTLY" ? fixture.externalId ?? null : null),
    apiFootballFixtureId: fixture.apiFootballFixtureId ?? (fixture.provider === "API_FOOTBALL" ? fixture.externalId ?? null : null),
    verifiedByProvider: fixture.verifiedByProvider ?? (fixture.provider === "HIGHLIGHTLY" || fixture.provider === "API_FOOTBALL" ? fixture.provider : null),
    providerUpdatedAt: fixture.providerUpdatedAt ?? null,
    homeTeamBadge: homeTeam.logoUrl ?? null,
    awayTeamBadge: awayTeam.logoUrl ?? null,
    competitionLogo: league.logoUrl ?? null,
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
function getFirstHalfScoresFromFixture(fixture) {
  const goalEvents = (fixture.events ?? []).filter((e) => e.type === "GOAL");
  const totalFull = Number(fixture.homeScore) + Number(fixture.awayScore);
  if (fixture.category === "VIRTUAL" || totalFull === 0 || goalEvents.length === totalFull) {
    const htH = goalEvents.filter((e) => e.team === "HOME" && e.minute <= 45).length;
    const htA = goalEvents.filter((e) => e.team === "AWAY" && e.minute <= 45).length;
    return { htH, htA, known: true };
  }
  return { htH: 0, htA: 0, known: false };
}
function evaluateSelectionOutcome(sel, fixture) {
  if (fixture.status !== "FT") return "PENDING";
  const h = Number(fixture.homeScore);
  const a = Number(fixture.awayScore);
  if (!Number.isFinite(h) || !Number.isFinite(a)) return "PENDING";
  const total = h + a;
  const key = String(sel.selectionKey ?? "").toUpperCase();
  const htInfo = getFirstHalfScoresFromFixture(fixture);
  const htTotal = htInfo.htH + htInfo.htA;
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
    case "DRAW_NO_BET":
      if (h === a) return "VOID";
      if (key === "HOME" || key === "1") return h > a ? "WON" : "LOST";
      if (key === "AWAY" || key === "2") return a > h ? "WON" : "LOST";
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
    case "OU_3_5":
      if (key === "OVER") return total > 3.5 ? "WON" : "LOST";
      if (key === "UNDER") return total < 3.5 ? "WON" : "LOST";
      return "PENDING";
    case "OU_4_5":
      if (key === "OVER") return total > 4.5 ? "WON" : "LOST";
      if (key === "UNDER") return total < 4.5 ? "WON" : "LOST";
      return "PENDING";
    case "BTTS":
      if (key === "YES") return h > 0 && a > 0 ? "WON" : "LOST";
      if (key === "NO") return h === 0 || a === 0 ? "WON" : "LOST";
      return "PENDING";
    case "BTTS_AND_WIN": {
      const gg = h > 0 && a > 0;
      if (key === "HOME_YES") return h > a && gg ? "WON" : "LOST";
      if (key === "DRAW_YES") return h === a && gg ? "WON" : "LOST";
      if (key === "AWAY_YES") return a > h && gg ? "WON" : "LOST";
      if (key === "HOME_NO") return h > a && !gg ? "WON" : "LOST";
      if (key === "DRAW_NO") return h === a && !gg ? "WON" : "LOST";
      if (key === "AWAY_NO") return a > h && !gg ? "WON" : "LOST";
      return "PENDING";
    }
    case "ODD_EVEN":
      if (key === "ODD") return total % 2 === 1 ? "WON" : "LOST";
      if (key === "EVEN") return total % 2 === 0 ? "WON" : "LOST";
      return "PENDING";
    case "FIRST_HALF_1X2":
      if (!htInfo.known) return "PENDING";
      if (key === "HOME" || key === "1") return htInfo.htH > htInfo.htA ? "WON" : "LOST";
      if (key === "DRAW" || key === "X") return htInfo.htH === htInfo.htA ? "WON" : "LOST";
      if (key === "AWAY" || key === "2") return htInfo.htA > htInfo.htH ? "WON" : "LOST";
      return "PENDING";
    case "FIRST_HALF_OU_0_5":
      if (total === 0) return key === "OVER" ? "LOST" : key === "UNDER" ? "WON" : "PENDING";
      if (!htInfo.known) return "PENDING";
      if (key === "OVER") return htTotal > 0.5 ? "WON" : "LOST";
      if (key === "UNDER") return htTotal < 0.5 ? "WON" : "LOST";
      return "PENDING";
    case "FIRST_HALF_OU_1_5":
      if (total <= 1) {
        if (key === "OVER") return "LOST";
        if (key === "UNDER") return "WON";
      }
      if (!htInfo.known) return "PENDING";
      if (key === "OVER") return htTotal > 1.5 ? "WON" : "LOST";
      if (key === "UNDER") return htTotal < 1.5 ? "WON" : "LOST";
      return "PENDING";
    case "HT_FT": {
      if (!htInfo.known) return "PENDING";
      const htCode = htInfo.htH > htInfo.htA ? "1" : htInfo.htH === htInfo.htA ? "X" : "2";
      const ftCode = h > a ? "1" : h === a ? "X" : "2";
      return key === `${htCode}/${ftCode}` ? "WON" : "LOST";
    }
    case "HOME_TEAM_OU_1_5":
      if (key === "OVER") return h > 1.5 ? "WON" : "LOST";
      if (key === "UNDER") return h < 1.5 ? "WON" : "LOST";
      return "PENDING";
    case "AWAY_TEAM_OU_1_5":
      if (key === "OVER") return a > 1.5 ? "WON" : "LOST";
      if (key === "UNDER") return a < 1.5 ? "WON" : "LOST";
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
async function recordBetStatusAndAudit(params) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const actorEmail = params.actor?.email ?? "SYSTEM_SETTLEMENT";
  const actorUserId = params.actor?.id ?? null;
  const actorRole = params.actor?.role ?? "SYSTEM";
  await Promise.all([
    insertSqlBetStatusHistory({
      id: generateId("bsh"),
      betId: params.bet.id,
      previousStatus: params.previousStatus,
      newStatus: params.newStatus,
      actorUserId,
      actorEmail,
      reason: params.reason,
      metadata: params.metadata ?? {},
      createdAt: now
    }),
    insertSqlBetAuditLog({
      id: generateId("bal"),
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
        voidReason: params.bet.voidReason ?? null
      },
      createdAt: now
    })
  ]);
}
async function persistFixtureSettlementArtifacts(store, fixture, settledSelections) {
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
    statusDetail: fixture.statusLong ?? fixture.statusShort ?? fixture.status
  });
  const uniqueKeys = /* @__PURE__ */ new Set();
  for (const s of settledSelections) {
    const k = `${fixture.id}:${s.marketKey}:${s.selectionKey}`;
    if (uniqueKeys.has(k)) continue;
    uniqueKeys.add(k);
    await upsertSqlMarketSettlement({
      id: generateId("ms"),
      fixtureId: fixture.id,
      marketKey: s.marketKey,
      selectionKey: s.selectionKey,
      outcome: s.outcome,
      voidReason: s.voidReason ?? null,
      resultScore: scoreStr
    });
  }
}
async function settleBetOutcome(store, bet, outcome, actor, reason, overridePayoutPesewas) {
  const walletBefore = getOrCreateWallet(store, bet.userId);
  const betOwner = store.users.find((u) => u.id === bet.userId);
  const betOwnerEmail = betOwner?.email ?? "";
  if (bet.status !== "PENDING") {
    if (outcome === "WON" || outcome === "VOID" || outcome === "CANCELLED") {
      void raiseFinancialSecurityAlert(store, {
        alertType: "DUPLICATE_PAYOUT_ATTEMPT",
        severity: "HIGH",
        userId: bet.userId,
        userEmail: betOwnerEmail || null,
        actorUserId: actor?.id ?? null,
        actorEmail: actor?.email ?? "SYSTEM",
        relatedEntityId: bet.id,
        title: "Duplicate Bet Settlement / Payout Blocked",
        details: `Blocked attempt to settle already-${bet.status} ticket ${bet.reference} as ${outcome}.`,
        metadata: { betId: bet.id, reference: bet.reference, currentStatus: bet.status, attemptedOutcome: outcome }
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
    selections: bet.selections.map((s) => ({ ...s }))
  };
  try {
    if (bet.status !== "PENDING") {
      return { bet, wallet: getOrCreateWallet(store, bet.userId), creditedGhs: 0, alreadySettled: true, payoutTransaction: null };
    }
    const previousStatus = bet.status;
    const beforeState = {
      status: bet.status,
      combinedOdds: bet.combinedOdds,
      potentialWinGhs: bet.potentialWinGhs,
      selections: bet.selections.map((s) => ({
        fixtureId: s.fixtureId,
        status: s.status
      }))
    };
    const settledAt = (/* @__PURE__ */ new Date()).toISOString();
    const isVoidOrCancel = outcome === "VOID" || outcome === "CANCELLED";
    const normalizedOutcome = outcome === "CANCELLED" ? "VOID" : outcome;
    const effectiveReason = (reason ?? "").trim() || (normalizedOutcome === "VOID" ? "Event voided/cancelled \u2014 stake returned" : `Settled as ${normalizedOutcome}`);
    const stakePesewas = toPesewas(bet.stakeGhs);
    const payoutPesewas = normalizedOutcome === "WON" ? typeof overridePayoutPesewas === "number" && Number.isFinite(overridePayoutPesewas) ? Math.max(0, Math.round(overridePayoutPesewas)) : toPesewas(bet.potentialWinGhs) : isVoidOrCancel ? stakePesewas : 0;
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
      const fx = store.fixtures.find((f) => f.id === s.fixtureId) ?? (s.fixtureId.startsWith("vf-") ? resolveVirtualFixtureById(s.fixtureId) : null);
      const nextStatus = isVoidOrCancel ? "VOID" : s.status === "PENDING" || s.status === "RUNNING" ? normalizedOutcome : s.status;
      return {
        ...s,
        status: nextStatus,
        voidReason: nextStatus === "VOID" ? s.voidReason ?? effectiveReason : s.voidReason ?? null,
        finalScore: s.finalScore ?? (fx ? `${fx.homeScore}-${fx.awayScore}` : null),
        settledAt: s.settledAt ?? settledAt
      };
    });
    const historyEntry = recordBetHistory(store, bet, payoutGhs);
    const atomicRes = await settleBetAtomicallyToSql({
      bet,
      outcome,
      payoutPesewas,
      userEmail: betOwnerEmail,
      adminId: actor?.id ?? null,
      reason: effectiveReason,
      historyEntry
    });
    if (atomicRes.alreadySettled) {
      bet.status = atomicRes.currentStatus;
      const currentWallet = atomicRes.wallet ?? getOrCreateWallet(store, bet.userId);
      if (normalizedOutcome === "WON" || isVoidOrCancel) {
        void raiseFinancialSecurityAlert(store, {
          alertType: "DUPLICATE_PAYOUT_ATTEMPT",
          severity: "HIGH",
          userId: bet.userId,
          userEmail: betOwnerEmail || null,
          actorUserId: actor?.id ?? null,
          actorEmail: actor?.email ?? "SYSTEM",
          relatedEntityId: bet.id,
          title: "Concurrent / Duplicate Payout Blocked at Database Layer",
          details: `PostgreSQL row lock prevented duplicate ${outcome} payout for ticket ${bet.reference} (already ${atomicRes.currentStatus}).`,
          metadata: { betId: bet.id, reference: bet.reference, currentStatus: atomicRes.currentStatus }
        });
      }
      return {
        bet,
        wallet: currentWallet,
        creditedGhs: 0,
        alreadySettled: true,
        payoutTransaction: atomicRes.tx
      };
    }
    const wallet = atomicRes.wallet ?? getOrCreateWallet(store, bet.userId);
    const creditedGhs = atomicRes.creditedGhs;
    if (normalizedOutcome === "WON") {
      bet.winCelebratedAt = null;
      pushNotification(store, {
        userId: bet.userId,
        category: "BET",
        title: "Bet Won \u2014 Instant Payout Credited!",
        message: `${bet.reference} won! GHS ${payoutGhs.toFixed(2)} (Profit +GHS ${profitGhs.toFixed(2)}) has been credited to your STRIKEBET wallet${atomicRes.tx ? ` \xB7 Ref ${atomicRes.tx.reference}` : ""}.`
      });
    } else if (normalizedOutcome === "LOST") {
      settleCommissionForBet(bet, store);
      pushNotification(store, {
        userId: bet.userId,
        category: "BET",
        title: "Bet Settled \u2014 Lost",
        message: `${bet.reference} (GHS ${bet.stakeGhs.toFixed(2)}) has been settled as lost.`
      });
    } else {
      pushNotification(store, {
        userId: bet.userId,
        category: "BET",
        title: outcome === "CANCELLED" ? "Bet Cancelled & Stake Refunded" : "Bet Voided & Stake Refunded",
        message: `${bet.reference} was ${outcome === "CANCELLED" ? "cancelled" : "voided"} (${effectiveReason}). GHS ${payoutGhs.toFixed(2)} refunded to your wallet${atomicRes.tx ? ` \xB7 Ref ${atomicRes.tx.reference}` : ""}.`
      });
    }
    pushAuditLog(
      store,
      actor,
      `BET_SETTLED_${outcome}`,
      "BET",
      bet.id,
      `${bet.reference} \xB7 Stake GHS ${bet.stakeGhs.toFixed(2)} \xB7 Payout GHS ${creditedGhs.toFixed(2)} \xB7 ${effectiveReason}${atomicRes.tx ? ` \xB7 TxRef ${atomicRes.tx.reference}` : ""}`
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
        profitGhs
      }
    });
    return { bet, wallet, creditedGhs, alreadySettled: false, payoutTransaction: atomicRes.tx };
  } catch (err) {
    bet.status = prevSnapshot.status;
    bet.settledAt = prevSnapshot.settledAt;
    bet.actualPayoutGhs = prevSnapshot.actualPayoutGhs;
    bet.profitGhs = prevSnapshot.profitGhs;
    bet.voidReason = prevSnapshot.voidReason;
    bet.selections = prevSnapshot.selections;
    bet.settlementError = err instanceof Error ? err.message : "Settlement processing failed";
    void raiseFinancialSecurityAlert(store, {
      alertType: "FAILED_SETTLEMENT_ATTEMPT",
      severity: "HIGH",
      userId: bet.userId,
      userEmail: betOwnerEmail || null,
      actorUserId: actor?.id ?? null,
      actorEmail: actor?.email ?? "SYSTEM",
      relatedEntityId: bet.id,
      title: "Bet Settlement Transaction Failed",
      details: `Settlement of ticket ${bet.reference} as ${outcome} failed and was rolled back: ${bet.settlementError}`,
      metadata: { betId: bet.id, reference: bet.reference, attemptedOutcome: outcome, error: bet.settlementError }
    });
    persistStore();
    throw err;
  } finally {
    releaseBetLock(bet.id);
  }
}
async function evaluateSingleBetSelections(store, bet, actor) {
  if (bet.status !== "PENDING") return { settled: false, creditedGhs: 0 };
  let anyUpdated = false;
  const fixtureArtifacts = /* @__PURE__ */ new Map();
  for (const sel of bet.selections) {
    if (sel.status !== "PENDING" && sel.status !== "RUNNING") continue;
    const fx = store.fixtures.find((f) => f.id === sel.fixtureId) ?? (sel.fixtureId.startsWith("vf-") ? resolveVirtualFixtureById(sel.fixtureId) : null);
    if (!fx) continue;
    if (fx.status === "CANCELLED" || fx.status === "POSTPONED") {
      sel.status = "VOID";
      sel.voidReason = fx.status === "CANCELLED" ? "Match cancelled by official competition" : "Match postponed \u2014 selection voided under sportsbook rules";
      sel.settledAt = (/* @__PURE__ */ new Date()).toISOString();
      sel.finalScore = `${fx.homeScore}-${fx.awayScore}`;
      anyUpdated = true;
      const bucket = fixtureArtifacts.get(fx.id) ?? { fixture: fx, entries: [] };
      bucket.entries.push({
        marketKey: sel.marketKey,
        selectionKey: sel.selectionKey,
        outcome: "VOID",
        voidReason: sel.voidReason
      });
      fixtureArtifacts.set(fx.id, bucket);
      continue;
    }
    if (fx.status !== "FT") continue;
    if (actor === null && fx.category === "FOOTBALL" && (fx.provider === "HIGHLIGHTLY" || fx.provider === "API_FOOTBALL")) {
      const unifiedState = getLastUnifiedFootballSync();
      const hasValidScores = Number.isInteger(fx.homeScore) && fx.homeScore >= 0 && Number.isInteger(fx.awayScore) && fx.awayScore >= 0;
      const updatedMs = fx.providerUpdatedAt ? Date.parse(fx.providerUpdatedAt) : NaN;
      const isFreshVerified = Boolean(fx.verifiedByProvider) && Number.isFinite(updatedMs) && Date.now() - updatedMs < 24 * 60 * 60 * 1e3;
      if (!hasValidScores || !isFreshVerified || unifiedState?.stale) {
        continue;
      }
    }
    const legOutcome = evaluateSelectionOutcome(sel, fx);
    if (legOutcome !== "PENDING") {
      sel.status = legOutcome;
      sel.finalScore = `${fx.homeScore}-${fx.awayScore}`;
      sel.settledAt = (/* @__PURE__ */ new Date()).toISOString();
      if (legOutcome === "VOID") {
        sel.voidReason = sel.marketKey === "DRAW_NO_BET" ? `Draw No Bet push on ${fx.homeScore}-${fx.awayScore} draw` : "Market push / void rule applied";
      }
      anyUpdated = true;
      const bucket = fixtureArtifacts.get(fx.id) ?? { fixture: fx, entries: [] };
      bucket.entries.push({
        marketKey: sel.marketKey,
        selectionKey: sel.selectionKey,
        outcome: legOutcome,
        voidReason: sel.voidReason ?? null
      });
      fixtureArtifacts.set(fx.id, bucket);
    }
  }
  for (const item of fixtureArtifacts.values()) {
    await persistFixtureSettlementArtifacts(store, item.fixture, item.entries);
  }
  if (!anyUpdated) return { settled: false, creditedGhs: 0 };
  if (bet.betType === "SYSTEM" && bet.systemType) {
    const unitStake = typeof bet.unitStakeGhs === "number" && bet.unitStakeGhs > 0 ? bet.unitStakeGhs : bet.combinationCount && bet.combinationCount > 0 ? Number((bet.stakeGhs / bet.combinationCount).toFixed(2)) : bet.stakeGhs;
    const sysEval = evaluateSystemBetSettlement({
      systemType: bet.systemType,
      selections: bet.selections.map((s) => ({ status: s.status, oddsTaken: s.oddsTaken })),
      unitStakeGhs: unitStake,
      maxPotentialWinGhs: store.settings.maxPotentialWinGhs
    });
    if (!sysEval.readyToSettle) {
      await persistSettledBetToSql(bet, getOrCreateWallet(store, bet.userId));
      return { settled: false, creditedGhs: 0 };
    }
    if (sysEval.outcome === "VOID") {
      const firstReason = bet.selections.find((s) => s.voidReason)?.voidReason ?? "All system selections voided \u2014 full stake returned";
      const res2 = await settleBetOutcome(store, bet, "VOID", actor, firstReason);
      return { settled: true, outcome: "VOID", creditedGhs: res2.creditedGhs };
    }
    if (sysEval.outcome === "WON") {
      const res2 = await settleBetOutcome(
        store,
        bet,
        "WON",
        actor,
        `System (${bet.systemType}) settled WON (${sysEval.winningCombosCount}/${sysEval.totalCombosCount} winning combinations)`,
        sysEval.payoutPesewas
      );
      return { settled: true, outcome: "WON", creditedGhs: res2.creditedGhs };
    }
    const res = await settleBetOutcome(
      store,
      bet,
      "LOST",
      actor,
      `System (${bet.systemType}) settled LOST (0/${sysEval.totalCombosCount} winning combinations)`
    );
    return { settled: true, outcome: "LOST", creditedGhs: res.creditedGhs };
  }
  if (bet.selections.some((s) => s.status === "LOST")) {
    const lostLeg = bet.selections.find((s) => s.status === "LOST");
    const res = await settleBetOutcome(
      store,
      bet,
      "LOST",
      actor,
      `Auto-settled LOST (${lostLeg?.matchLabel ?? "selection"} \xB7 ${lostLeg?.finalScore ?? "FT"})`
    );
    return { settled: true, outcome: "LOST", creditedGhs: res.creditedGhs };
  }
  const voidCalc = recalculateAccumulatorForVoids(bet, store.settings.maxPotentialWinGhs);
  if (voidCalc.allVoid) {
    const firstReason = bet.selections.find((s) => s.voidReason)?.voidReason ?? "All selections voided \u2014 full stake returned";
    const res = await settleBetOutcome(store, bet, "VOID", actor, firstReason);
    return { settled: true, outcome: "VOID", creditedGhs: res.creditedGhs };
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
  if (bet.selections.every((s) => s.status === "WON" || s.status === "VOID")) {
    const reason = voidCalc.hasVoid ? `Auto-settled WIN (accumulator odds adjusted to ${bet.combinedOdds.toFixed(2)} after void selection)` : "Auto-settled WIN on verified full-time results";
    const res = await settleBetOutcome(store, bet, "WON", actor, reason);
    return { settled: true, outcome: "WON", creditedGhs: res.creditedGhs };
  }
  await persistSettledBetToSql(bet, getOrCreateWallet(store, bet.userId));
  return { settled: false, creditedGhs: 0 };
}
async function evaluatePendingBetsForFixture(store, fixture, actor) {
  let settledBetsCount = 0;
  let wonBetsCount = 0;
  let lostBetsCount = 0;
  let voidBetsCount = 0;
  let totalCreditedPesewas = 0;
  if (fixture.status !== "FT" && fixture.status !== "CANCELLED" && fixture.status !== "POSTPONED") {
    return { settledBetsCount, wonBetsCount, lostBetsCount, voidBetsCount, totalCreditedGhs: 0 };
  }
  const candidateBets = store.bets.filter(
    (b) => b.status === "PENDING" && b.selections.some((s) => s.fixtureId === fixture.id)
  );
  for (const bet of candidateBets) {
    const res = await evaluateSingleBetSelections(store, bet, actor);
    if (res.settled) {
      settledBetsCount += 1;
      if (res.outcome === "WON") wonBetsCount += 1;
      else if (res.outcome === "LOST") lostBetsCount += 1;
      else if (res.outcome === "VOID") voidBetsCount += 1;
      totalCreditedPesewas += toPesewas(res.creditedGhs);
    }
  }
  return {
    settledBetsCount,
    wonBetsCount,
    lostBetsCount,
    voidBetsCount,
    totalCreditedGhs: fromPesewas(totalCreditedPesewas)
  };
}
async function autoSettlePendingBetsForUser(store, userId) {
  const pendingBets = store.bets.filter((b) => b.userId === userId && b.status === "PENDING");
  if (pendingBets.length === 0) return;
  for (const bet of pendingBets) {
    await evaluateSingleBetSelections(store, bet, null);
  }
}
var virtualSettlementInFlight = null;
var publishedScheduleSyncInFlight = null;
function buildAutoSpacedGoalEvents(plannedHomeGoals, plannedAwayGoals) {
  const total = plannedHomeGoals + plannedAwayGoals;
  if (total <= 0) return [];
  const teams2 = [];
  let h = plannedHomeGoals;
  let a = plannedAwayGoals;
  while (h > 0 || a > 0) {
    if (h >= a && h > 0) {
      teams2.push("HOME");
      h -= 1;
    } else if (a > 0) {
      teams2.push("AWAY");
      a -= 1;
    }
  }
  const spanStart = 12;
  const spanEnd = 86;
  return teams2.map((team, idx) => {
    const minute = total === 1 ? 42 : Math.max(
      1,
      Math.min(90, Math.round(spanStart + (spanEnd - spanStart) * idx / (total - 1)))
    );
    return {
      id: generateId("sg"),
      minute,
      team,
      goals: 1,
      scorer: null
    };
  });
}
function parsePublishedGoalSchedule(raw) {
  if (raw === void 0 || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid goal schedule payload.");
  }
  const obj = raw;
  const enabled = Boolean(obj.enabled);
  const autoFinishAt90 = obj.autoFinishAt90 === void 0 ? true : Boolean(obj.autoFinishAt90);
  if (!enabled) {
    return {
      enabled: false,
      plannedHomeGoals: 0,
      plannedAwayGoals: 0,
      autoFinishAt90,
      manualOverride: false,
      events: []
    };
  }
  const rawEvents = Array.isArray(obj.events) ? obj.events : [];
  let events = [];
  if (rawEvents.length > 0) {
    if (rawEvents.length > 30) {
      throw new Error("A maximum of 30 scheduled goal times are allowed per game.");
    }
    events = rawEvents.map((item, index2) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new Error(`Scheduled goal entry #${index2 + 1} is invalid.`);
      }
      const ev = item;
      const minuteNum = Number(ev.minute);
      if (!Number.isInteger(minuteNum) || minuteNum < 1 || minuteNum > 95) {
        throw new Error(
          `Scheduled goal #${index2 + 1} time must be a whole minute between 1 and 95.`
        );
      }
      const rawTeam = String(ev.team ?? "").trim().toUpperCase();
      if (rawTeam !== "HOME" && rawTeam !== "AWAY") {
        throw new Error(`Scheduled goal #${index2 + 1} team must be HOME or AWAY.`);
      }
      const goalsRaw = ev.goals === void 0 || ev.goals === null || ev.goals === "" ? 1 : Number(ev.goals);
      if (!Number.isInteger(goalsRaw) || goalsRaw < 1 || goalsRaw > 20) {
        throw new Error(
          `Scheduled goal #${index2 + 1} goal amount must be a whole number between 1 and 20.`
        );
      }
      const rawScorer = typeof ev.scorer === "string" ? ev.scorer.trim().slice(0, 40) : "";
      const rawId = typeof ev.id === "string" ? ev.id.trim().slice(0, 40) : "";
      return {
        id: rawId || generateId("sg"),
        minute: minuteNum,
        team: rawTeam,
        goals: goalsRaw,
        scorer: rawScorer || null
      };
    });
    events.sort((a, b) => a.minute - b.minute || (a.team === b.team ? 0 : a.team === "HOME" ? -1 : 1));
  } else {
    const rawHome = Number(obj.plannedHomeGoals ?? 0);
    const rawAway = Number(obj.plannedAwayGoals ?? 0);
    if (!Number.isInteger(rawHome) || rawHome < 0 || rawHome > 30) {
      throw new Error("Planned home goals must be a whole number between 0 and 30.");
    }
    if (!Number.isInteger(rawAway) || rawAway < 0 || rawAway > 30) {
      throw new Error("Planned away goals must be a whole number between 0 and 30.");
    }
    events = buildAutoSpacedGoalEvents(rawHome, rawAway);
  }
  const plannedHomeGoals = events.filter((ev) => ev.team === "HOME").reduce((sum, ev) => sum + ev.goals, 0);
  const plannedAwayGoals = events.filter((ev) => ev.team === "AWAY").reduce((sum, ev) => sum + ev.goals, 0);
  if (plannedHomeGoals > 30 || plannedAwayGoals > 30) {
    throw new Error("Total planned goals cannot exceed 30 per team.");
  }
  return {
    enabled: true,
    plannedHomeGoals,
    plannedAwayGoals,
    autoFinishAt90,
    manualOverride: false,
    events
  };
}
function buildPublicGoalEventsFromSchedule(fixture, store, dueEvents) {
  const homeTeam = store.teams.find((t) => t.id === fixture.homeTeamId);
  const awayTeam = store.teams.find((t) => t.id === fixture.awayTeamId);
  const homeName = homeTeam?.shortName || homeTeam?.name || "Home";
  const awayName = awayTeam?.shortName || awayTeam?.name || "Away";
  const result = [];
  for (const ev of dueEvents) {
    const count = Math.max(1, Math.min(20, Math.floor(ev.goals || 1)));
    const teamLabel = ev.team === "HOME" ? homeName : awayName;
    for (let i = 0; i < count; i += 1) {
      const playerLabel = ev.scorer ? ev.scorer : `${teamLabel} Goal`;
      result.push({
        minute: ev.minute,
        extraMinute: ev.minute > 90 ? ev.minute - 90 : null,
        team: ev.team,
        type: "GOAL",
        detail: "Normal Goal",
        player: ev.scorer || null,
        assist: null,
        label: `${ev.minute}' ${playerLabel}`
      });
    }
  }
  return result;
}
async function syncScheduledPublishedGames(store) {
  if (publishedScheduleSyncInFlight) {
    await publishedScheduleSyncInFlight;
    return;
  }
  const runSync = async () => {
    const nowMs = Date.now();
    let mutated = false;
    const newlyFinished = [];
    for (const fixture of store.fixtures) {
      if (fixture.provider !== "ADMIN_PUBLISHED") continue;
      const schedule = fixture.goalSchedule;
      if (!schedule || !schedule.enabled || schedule.manualOverride) continue;
      if (fixture.status === "FT" || fixture.status === "CANCELLED" || fixture.status === "POSTPONED") {
        continue;
      }
      const kickoffMs = Date.parse(fixture.kickoffAt);
      if (Number.isNaN(kickoffMs)) continue;
      const elapsedMin = Math.floor((nowMs - kickoffMs) / 6e4);
      const maxEventMinute = schedule.events.reduce((max, ev) => Math.max(max, ev.minute), 0);
      const finishAtMin = Math.max(90, maxEventMinute);
      let nextStatus;
      let nextStatusShort;
      let nextStatusLong;
      let nextMinute;
      let dueEvents;
      if (elapsedMin < 0) {
        nextStatus = "UPCOMING";
        nextStatusShort = "NS";
        nextStatusLong = "Not Started";
        nextMinute = 0;
        dueEvents = [];
      } else if (elapsedMin >= finishAtMin && schedule.autoFinishAt90) {
        nextStatus = "FT";
        nextStatusShort = "FT";
        nextStatusLong = "Match Finished";
        nextMinute = finishAtMin;
        dueEvents = schedule.events.filter((ev) => ev.minute <= finishAtMin);
      } else {
        const currentMinute = Math.min(finishAtMin, Math.max(1, elapsedMin));
        if (currentMinute === 45 && elapsedMin === 45) {
          nextStatus = "HT";
          nextStatusShort = "HT";
          nextStatusLong = "Half Time";
        } else {
          nextStatus = "LIVE";
          nextStatusShort = currentMinute <= 45 ? "1H" : "2H";
          nextStatusLong = "In Play";
        }
        nextMinute = currentMinute;
        dueEvents = schedule.events.filter((ev) => ev.minute <= currentMinute);
      }
      const nextHomeScore = dueEvents.filter((ev) => ev.team === "HOME").reduce((sum, ev) => sum + ev.goals, 0);
      const nextAwayScore = dueEvents.filter((ev) => ev.team === "AWAY").reduce((sum, ev) => sum + ev.goals, 0);
      const nextEvents = buildPublicGoalEventsFromSchedule(fixture, store, dueEvents);
      const prevStatus = fixture.status;
      const changed = fixture.status !== nextStatus || fixture.statusShort !== nextStatusShort || fixture.minute !== nextMinute || fixture.homeScore !== nextHomeScore || fixture.awayScore !== nextAwayScore || fixture.events.length !== nextEvents.length;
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
        if (prevStatus !== "FT" && nextStatus === "FT") {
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
async function ensureVirtualRoundSyncedAndSettled(store) {
  await syncScheduledPublishedGames(store);
  const syncResult = syncVirtualFixturesIntoStore(store);
  const hasPendingVirtualBets = store.bets.some(
    (b) => b.status === "PENDING" && b.selections.some((s) => s.fixtureId.startsWith("vf-"))
  );
  if (hasPendingVirtualBets && !virtualSettlementInFlight) {
    virtualSettlementInFlight = (async () => {
      const pendingUsers = new Set(
        store.bets.filter((b) => b.status === "PENDING" && b.selections.some((s) => s.fixtureId.startsWith("vf-"))).map((b) => b.userId)
      );
      for (const uid of pendingUsers) {
        await autoSettlePendingBetsForUser(store, uid);
      }
    })().finally(() => {
      virtualSettlementInFlight = null;
    });
    await virtualSettlementInFlight;
  }
  return syncResult;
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
    if (!highlightlyConfigured && !apiFootballConfigured) {
      missingProductionEnvVars.push("HIGHLIGHTLY_API_KEY");
    }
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
        primaryProvider: "HIGHLIGHTLY",
        secondaryProvider: "API_FOOTBALL",
        activeProvider: store.settings.activeFootballProvider,
        apiFootballConfigured,
        apiFootballConnected: apiFootballConfigured && realFootballFixtures.some((f) => f.provider === "API_FOOTBALL" || Boolean(f.apiFootballFixtureId)),
        apiFootballBaseUrl: "https://v3.football.api-sports.io",
        liveProvider: "HIGHLIGHTLY",
        highlightlyConfigured,
        highlightlyRapidApiMode: isHighlightlyRapidApiMode(),
        highlightlyConnected: highlightlyConfigured && (getLastHighlightlyLiveSync()?.ok === true || realFootballFixtures.some((f) => f.provider === "HIGHLIGHTLY" || Boolean(f.highlightlyFixtureId))),
        highlightlyBaseUrl: getHighlightlyBaseUrl(),
        highlightlyLiveCount: realFootballFixtures.filter(
          (f) => (f.provider === "HIGHLIGHTLY" || Boolean(f.highlightlyFixtureId)) && (f.status === "LIVE" || f.status === "HT")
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
        lastLiveSync: getLastHighlightlyLiveSync(),
        unifiedSync: getLastUnifiedFootballSync()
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
        const freshAdminWallet = await refreshWalletOverviewFromSql(admin.id);
        const token2 = signSessionToken(admin.id, "ADMIN");
        setSessionCookie(req, res, token2);
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
        console.info(`[auth] login ok userId=${admin.id} role=ADMIN`);
        return res.json({
          token: token2,
          user: { ...sanitizeUser(admin), permissions: [...DEFAULT_ADMIN_PERMISSIONS] },
          wallet: freshAdminWallet.wallet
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
    const freshWallet = await refreshWalletOverviewFromSql(user.id);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    console.info(`[auth] login ok userId=${user.id} role=${user.role}`);
    res.json({
      token,
      user: { ...sanitizeUser(user), permissions: subAdmin?.permissions ?? [] },
      wallet: freshWallet.wallet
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
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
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
    const virtualSync = await ensureVirtualRoundSyncedAndSettled(store);
    const filter = String(req.query.filter ?? "ALL").toUpperCase();
    const rawDate = String(req.query.date ?? "").trim();
    const requestedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "";
    const leagueParam = String(req.query.leagueId ?? req.query.league ?? "").trim();
    const category = String(req.query.category ?? "").toUpperCase();
    const search = String(req.query.search ?? "").trim().toLowerCase().slice(0, 80);
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? "0"), 10) || 0);
    const rawLimit = Number.parseInt(String(req.query.limit ?? "0"), 10);
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 300) : 0;
    const rawProviderParam = String(req.query.provider ?? "").trim().toUpperCase();
    const providerOverride = rawProviderParam === "HIGHLIGHTLY" || rawProviderParam === "API_FOOTBALL" ? rawProviderParam : "UNIFIED";
    const forceRefresh = String(req.query.forceRefresh ?? "").toLowerCase() === "true";
    let syncFailureMessage = null;
    let highlightlyStale = false;
    let highlightlyFromCache = false;
    let highlightlyLastUpdated = null;
    let highlightlyWarning = null;
    let unifiedOutcome = getLastUnifiedFootballSync();
    const needsFootballSync = category !== "VIRTUAL" && category !== "EGAMES";
    const wantsFinishedFilter = filter === "COMPLETED" || filter === "RESULTS" || filter === "FT" || filter === "FINISHED";
    if (needsFootballSync) {
      try {
        if (providerOverride !== "UNIFIED" || requestedDate || forceRefresh) {
          const numericLeague = resolveApiFootballLeagueId(leagueParam, store);
          unifiedOutcome = await syncUnifiedFootballWithFailover(store, {
            providerOverride,
            requestedDate: requestedDate || void 0,
            leagueExternalId: numericLeague,
            forceRefresh,
            persistFn: persistStore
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
          if (filter === "LIVE" && readHighlightlyApiKey()) {
            try {
              const hl = await fetchHighlightlyLiveFixtures(store);
              highlightlyFromCache = hl.fromCache;
              highlightlyStale = hl.stale;
              highlightlyLastUpdated = hl.fetchedAt;
              if (hl.warning) highlightlyWarning = hl.warning;
            } catch (hlErr) {
              highlightlyWarning = hlErr instanceof Error ? hlErr.message : "Highlightly live feed temporarily unavailable.";
              if (readApiFootballKey()) {
                try {
                  await fetchApiFootballLiveFixtures(store);
                } catch {
                }
              }
            }
          }
        }
      } catch (err) {
        syncFailureMessage = err instanceof Error ? err.message : "Unable to reach live football provider.";
        console.warn("[football] Auto provider sync failed:", syncFailureMessage);
      }
      deduplicateFootballFixturesInStore(store);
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
    let items = store.fixtures.filter((f) => {
      if (f.category === "FOOTBALL" && f.provider === "CATALOG") return false;
      if (f.category === "VIRTUAL" && f.provider !== "ADMIN_PUBLISHED") {
        if (wantsFinishedFilter) return f.status === "FT";
        return f.status !== "FT";
      }
      if (f.category === "FOOTBALL") {
        if (providerOverride === "HIGHLIGHTLY") {
          return f.provider === "HIGHLIGHTLY" || Boolean(f.highlightlyFixtureId);
        }
        if (providerOverride === "API_FOOTBALL") {
          return f.provider === "API_FOOTBALL" || Boolean(f.apiFootballFixtureId);
        }
        return true;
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
        (f) => f.leagueId.toLowerCase() === lowerParam || f.league.name.toLowerCase().includes(lowerParam) || resolvedNumeric !== null && (f.league.externalId === String(resolvedNumeric) || f.leagueId === `api_football-lg-${resolvedNumeric}`)
      );
    }
    if (requestedDate) {
      items = items.filter((f) => toAccraDate(f.kickoffAt) === requestedDate);
    } else if (filter === "LIVE") {
      items = items.filter((f) => f.status === "LIVE" || f.status === "HT");
    } else if (filter === "UPCOMING") {
      items = items.filter((f) => f.status === "UPCOMING");
    } else if (wantsFinishedFilter) {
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
        if (providerOverride === "HIGHLIGHTLY") {
          return f.provider === "HIGHLIGHTLY" || Boolean(f.highlightlyFixtureId);
        }
        if (providerOverride === "API_FOOTBALL") {
          return f.provider === "API_FOOTBALL" || Boolean(f.apiFootballFixtureId);
        }
        return true;
      }).map((f) => f.leagueId)
    );
    const sortedLeagues = store.leagues.filter((l) => l.category !== "FOOTBALL" || activeFootballLeagueIds.has(l.id)).sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
    const realFootball = items.filter((f) => f.category === "FOOTBALL");
    const suppliedBy = unifiedOutcome?.suppliedBy ?? (providerOverride !== "UNIFIED" ? providerOverride : store.settings.activeFootballProvider);
    const providerLabel = unifiedOutcome?.providerLabel ?? (suppliedBy === "HIGHLIGHTLY" ? "Highlightly" : suppliedBy === "API_FOOTBALL" ? "API-Football" : "Cached Snapshot");
    const failoverActive = Boolean(unifiedOutcome?.failoverActive);
    const failoverReason = unifiedOutcome?.failoverReason ?? null;
    const lastSync = syncFailureMessage ? {
      ok: false,
      provider: providerOverride !== "UNIFIED" ? providerOverride : store.settings.activeFootballProvider,
      status: "ERROR",
      message: syncFailureMessage,
      syncedAt: (/* @__PURE__ */ new Date()).toISOString()
    } : unifiedOutcome ? unifiedOutcome.failoverActive && unifiedOutcome.secondaryResult ? unifiedOutcome.secondaryResult : unifiedOutcome.primaryResult : getLastFootballSync();
    const hlMonitor = getHighlightlyMonitorStatus();
    const resolvedLastUpdated = highlightlyLastUpdated ?? unifiedOutcome?.lastUpdated ?? getLastHighlightlyLiveSync()?.syncedAt ?? lastSync?.syncedAt ?? (/* @__PURE__ */ new Date()).toISOString();
    const isStaleFallback = highlightlyStale || Boolean(syncFailureMessage && pagedItems.length > 0 && !failoverActive) || Boolean(highlightlyWarning && realFootball.length > 0 && !failoverActive);
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=45");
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
      virtualRound: virtualSync.round,
      lastSync
    });
  } catch (err) {
    next(err);
  }
}
app.get("/api/sportsbook/fixtures", handleGetFixtures);
app.get("/api/fixtures", handleGetFixtures);
app.get("/api/virtual", async (req, res, next) => {
  try {
    await refreshPlatformSettingsFromSql();
    const store = getStore();
    const { round, activeFixtures, previousFixtures } = await ensureVirtualRoundSyncedAndSettled(store);
    const leagueParam = String(req.query.leagueId ?? req.query.league ?? "").trim();
    const search = String(req.query.search ?? "").trim().toLowerCase().slice(0, 80);
    const filterAndEnrich = (list) => {
      let enriched = list.map((f) => enrichFixture(f.id)).filter((x) => Boolean(x));
      if (leagueParam) {
        enriched = enriched.filter((f) => f.leagueId === leagueParam);
      }
      if (search) {
        enriched = enriched.filter(
          (f) => f.homeTeam.name.toLowerCase().includes(search) || f.awayTeam.name.toLowerCase().includes(search) || f.league.name.toLowerCase().includes(search)
        );
      }
      return enriched;
    };
    const fixtures2 = filterAndEnrich(activeFixtures);
    const prevEnriched = filterAndEnrich(previousFixtures);
    res.setHeader("Cache-Control", "no-store");
    res.json({
      round,
      serverTime: (/* @__PURE__ */ new Date()).toISOString(),
      leagues: VIRTUAL_LEAGUES,
      fixtures: fixtures2,
      previousRound: {
        roundNumber: Math.max(1, round.roundNumber - 1),
        endedAt: round.startedAt,
        totalGames: previousFixtures.length,
        fixtures: prevEnriched
      },
      settings: {
        useIndependentOdds: store.settings.useIndependentOdds,
        activeFootballProvider: store.settings.activeFootballProvider,
        minStakeGhs: store.settings.minStakeGhs,
        maxStakeGhs: store.settings.maxStakeGhs,
        maxSelectionsPerSlip: store.settings.maxSelectionsPerSlip,
        maxPotentialWinGhs: store.settings.maxPotentialWinGhs,
        realMoneyBettingEnabled: store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled),
        complianceNotice: store.settings.complianceNotice
      }
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/live", async (req, res, next) => {
  try {
    const store = getStore();
    const leagueParam = String(req.query.leagueId ?? req.query.league ?? "").trim();
    const search = String(req.query.search ?? "").trim().toLowerCase().slice(0, 80);
    const rawProviderParam = String(req.query.provider ?? "").trim().toUpperCase();
    const requestedProvider = rawProviderParam === "HIGHLIGHTLY" || rawProviderParam === "API_FOOTBALL" ? rawProviderParam : "UNIFIED";
    const forceRefresh = String(req.query.forceRefresh ?? "").toLowerCase() === "true";
    let fromCache = false;
    let stale = false;
    let warning = null;
    let fetchedAt = getLastHighlightlyLiveSync()?.syncedAt ?? (/* @__PURE__ */ new Date()).toISOString();
    let syncError = null;
    let statusCode = "SYNCED";
    let suppliedBy = requestedProvider === "API_FOOTBALL" ? "API_FOOTBALL" : "HIGHLIGHTLY";
    let failoverActive = false;
    let failoverReason = null;
    if (requestedProvider === "API_FOOTBALL") {
      if (readApiFootballKey()) {
        try {
          const afLive = await fetchApiFootballLiveFixtures(store, { forceRefresh });
          fromCache = afLive.fromCache;
          fetchedAt = afLive.fetchedAt;
          suppliedBy = "API_FOOTBALL";
        } catch (err) {
          statusCode = err instanceof ApiFootballError && err.status === 503 ? "UNCONFIGURED" : "ERROR";
          syncError = err instanceof Error ? err.message : "Unable to fetch live matches from API-Football.";
          warning = syncError;
        }
      } else {
        statusCode = "UNCONFIGURED";
        syncError = "API_FOOTBALL_KEY is not configured on this server.";
        warning = syncError;
      }
    } else {
      let highlightlyFailed = false;
      if (readHighlightlyApiKey()) {
        try {
          const liveRes = await fetchHighlightlyLiveFixtures(store, { forceRefresh });
          fromCache = liveRes.fromCache;
          stale = liveRes.stale;
          fetchedAt = liveRes.fetchedAt;
          suppliedBy = "HIGHLIGHTLY";
          if (liveRes.warning) {
            warning = liveRes.warning;
          }
          if (liveRes.stale) {
            highlightlyFailed = true;
            failoverReason = liveRes.warning ?? "Highlightly returned stale cached response.";
          }
        } catch (err) {
          highlightlyFailed = true;
          statusCode = err instanceof HighlightlyError && err.code === "UNCONFIGURED" ? "UNCONFIGURED" : "ERROR";
          syncError = err instanceof Error ? err.message : "Unable to fetch live matches from Highlightly API.";
          failoverReason = syncError;
          warning = syncError;
        }
      } else {
        highlightlyFailed = true;
        statusCode = "UNCONFIGURED";
        syncError = "HIGHLIGHTLY_API_KEY is not configured on this server.";
        failoverReason = syncError;
        warning = syncError;
      }
      if (highlightlyFailed && requestedProvider === "UNIFIED" && readApiFootballKey()) {
        try {
          const afLive = await fetchApiFootballLiveFixtures(store, { forceRefresh });
          fromCache = afLive.fromCache;
          stale = false;
          fetchedAt = afLive.fetchedAt;
          suppliedBy = "API_FOOTBALL";
          failoverActive = true;
          syncError = null;
          statusCode = "SYNCED";
          warning = "Highlightly live feed temporarily unavailable; seamlessly displaying live matches from API-Football.";
        } catch {
        }
      }
    }
    deduplicateFootballFixturesInStore(store);
    await refreshPublishedGamesFromSql();
    await syncScheduledPublishedGames(store);
    let liveFixtures = store.fixtures.filter((f) => {
      if (f.category !== "FOOTBALL" || f.status !== "LIVE" && f.status !== "HT") return false;
      if (requestedProvider === "HIGHLIGHTLY") {
        return f.provider === "HIGHLIGHTLY" || Boolean(f.highlightlyFixtureId);
      }
      if (requestedProvider === "API_FOOTBALL") {
        return f.provider === "API_FOOTBALL" || Boolean(f.apiFootballFixtureId);
      }
      return f.provider !== "CATALOG";
    }).map((f) => enrichFixture(f.id)).filter((x) => Boolean(x));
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
    const providerLabel = suppliedBy === "HIGHLIGHTLY" ? "Highlightly" : failoverActive ? "API-Football (Failover)" : "API-Football";
    res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=30");
    res.json({
      provider: suppliedBy,
      dataProvider: suppliedBy,
      liveProvider: suppliedBy,
      providerLabel,
      requestedProvider,
      failoverActive,
      failoverReason,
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
        provider: suppliedBy,
        status: statusCode,
        message: syncError,
        syncedAt: fetchedAt
      } : {
        ok: !isStaleFallback,
        provider: suppliedBy,
        status: isStaleFallback ? "ERROR" : "SYNCED",
        message: warning ?? `${liveFixtures.length} live match(es) streaming via ${providerLabel}.`,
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
    const rawProviderParam = String(req.query.provider ?? "").trim().toUpperCase();
    const requestedProvider = rawProviderParam === "HIGHLIGHTLY" || rawProviderParam === "API_FOOTBALL" ? rawProviderParam : "UNIFIED";
    if ((requestedProvider === "UNIFIED" || requestedProvider === "HIGHLIGHTLY") && readHighlightlyApiKey()) {
      try {
        const hlRes = await fetchHighlightlyLeagues({
          countryCode: country && country.length <= 3 ? country.toUpperCase() : void 0,
          leagueName: search
        });
        const normalizedLeagues = hlRes.data.map((raw, idx) => {
          const r = raw;
          const countryObj = r.country && typeof r.country === "object" ? r.country : null;
          const idVal = String(r.id ?? idx + 1);
          const nameVal = String(r.name ?? "League").trim();
          const countryName = String(countryObj?.name ?? r.country ?? "International").trim();
          const countryCode = countryObj?.code ? String(countryObj.code) : null;
          const logoUrl = typeof r.logo === "string" && r.logo.startsWith("http") ? r.logo : null;
          const flagUrl = countryObj && typeof countryObj.logo === "string" && countryObj.logo.startsWith("http") ? countryObj.logo : null;
          return {
            id: `highlightly-lg-${idVal}`,
            externalId: idVal,
            highlightlyLeagueId: idVal,
            name: nameVal,
            type: "League",
            country: countryName,
            countryCode,
            logoUrl,
            flagUrl,
            season: season ?? (/* @__PURE__ */ new Date()).getUTCFullYear(),
            priority: idx + 1
          };
        });
        return res.json({
          provider: "HIGHLIGHTLY",
          dataProvider: "HIGHLIGHTLY",
          providerLabel: "Highlightly",
          failoverActive: false,
          timezone: "Africa/Accra",
          count: normalizedLeagues.length,
          leagues: normalizedLeagues,
          fromCache: hlRes.fromCache,
          stale: hlRes.stale,
          fetchedAt: hlRes.fetchedAt,
          lastUpdated: hlRes.fetchedAt,
          warning: hlRes.warning ?? null
        });
      } catch (err) {
        if (requestedProvider === "HIGHLIGHTLY") {
          const status = err instanceof HighlightlyError ? err.status : 502;
          return res.status(status).json({
            provider: "HIGHLIGHTLY",
            error: err instanceof Error ? err.message : "Unable to load leagues from Highlightly.",
            leagues: []
          });
        }
      }
    }
    if ((requestedProvider === "UNIFIED" || requestedProvider === "API_FOOTBALL") && readApiFootballKey()) {
      try {
        const result = await fetchApiFootballLeagues(store, {
          country,
          season,
          search,
          current: currentParam
        });
        return res.json({
          provider: "API_FOOTBALL",
          dataProvider: "API_FOOTBALL",
          providerLabel: requestedProvider === "UNIFIED" ? "API-Football (Failover)" : "API-Football",
          failoverActive: requestedProvider === "UNIFIED",
          timezone: "Africa/Accra",
          count: result.leagues.length,
          leagues: result.leagues,
          fromCache: result.fromCache,
          fetchedAt: result.fetchedAt,
          lastUpdated: result.fetchedAt,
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
      message: "Neither HIGHLIGHTLY_API_KEY nor API_FOOTBALL_KEY is configured on this server.",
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
    const country = String(req.query.country ?? "").trim().slice(0, 10) || void 0;
    const rawSeason = Number.parseInt(String(req.query.season ?? ""), 10);
    const season = Number.isFinite(rawSeason) && rawSeason >= 2010 && rawSeason <= 2035 ? rawSeason : void 0;
    const rawProviderParam = String(req.query.provider ?? "").trim().toUpperCase();
    const requestedProvider = rawProviderParam === "HIGHLIGHTLY" || rawProviderParam === "API_FOOTBALL" ? rawProviderParam : "UNIFIED";
    if ((requestedProvider === "UNIFIED" || requestedProvider === "HIGHLIGHTLY") && readHighlightlyApiKey() && !league) {
      try {
        const hlRes = await fetchHighlightlyTeams({
          name: search,
          countryCode: country && country.length <= 3 ? country.toUpperCase() : void 0
        });
        const teams2 = hlRes.data.map((raw, idx) => {
          const r = raw;
          const idVal = String(r.id ?? idx + 1);
          const nameVal = String(r.name ?? "Team").trim();
          const logoUrl = typeof r.logo === "string" && r.logo.startsWith("http") ? r.logo : null;
          return {
            id: `highlightly-tm-${idVal}`,
            externalId: idVal,
            highlightlyTeamId: idVal,
            name: nameVal,
            shortName: nameVal.slice(0, 3).toUpperCase(),
            logoUrl,
            country: String(r.country?.name ?? r.country ?? "International")
          };
        });
        return res.json({
          provider: "HIGHLIGHTLY",
          dataProvider: "HIGHLIGHTLY",
          providerLabel: "Highlightly",
          failoverActive: false,
          timezone: "Africa/Accra",
          count: teams2.length,
          teams: teams2,
          fromCache: hlRes.fromCache,
          fetchedAt: hlRes.fetchedAt,
          lastUpdated: hlRes.fetchedAt,
          warning: hlRes.warning ?? null
        });
      } catch (err) {
        if (requestedProvider === "HIGHLIGHTLY") {
          const status = err instanceof HighlightlyError ? err.status : 502;
          return res.status(status).json({
            provider: "HIGHLIGHTLY",
            teams: [],
            error: err instanceof Error ? err.message : "Unable to fetch teams from Highlightly."
          });
        }
      }
    }
    if ((requestedProvider === "UNIFIED" || requestedProvider === "API_FOOTBALL") && readApiFootballKey()) {
      try {
        const result = await fetchApiFootballTeams({ id, league, season, search }, store);
        return res.json({
          provider: "API_FOOTBALL",
          dataProvider: "API_FOOTBALL",
          providerLabel: requestedProvider === "UNIFIED" ? "API-Football (Failover)" : "API-Football",
          failoverActive: requestedProvider === "UNIFIED",
          timezone: "Africa/Accra",
          count: result.teams.length,
          teams: result.teams,
          fromCache: result.fromCache,
          fetchedAt: result.fetchedAt,
          lastUpdated: result.fetchedAt,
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
    }
    const localTeams = store.teams.filter((t) => {
      if (id) return t.id === id || t.externalId === id;
      if (search) return t.name.toLowerCase().includes(search.toLowerCase());
      return true;
    }).slice(0, 40);
    return res.json({
      provider: store.settings.activeFootballProvider,
      configured: false,
      count: localTeams.length,
      teams: localTeams,
      quota: getApiFootballQuotaStatus()
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/fixture-details", async (req, res, next) => {
  try {
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const rawFixtureId = String(
      req.query.id ?? req.query.fixtureId ?? req.query.fixture ?? ""
    ).trim();
    if (!rawFixtureId) {
      return res.status(400).json({
        error: "Missing required fixture id query parameter (e.g. /api/fixture-details?id=hl-123456)."
      });
    }
    if (rawFixtureId.startsWith("vf-")) {
      const enriched2 = enrichFixture(rawFixtureId);
      if (!enriched2) {
        return res.status(404).json({ error: "Virtual fixture not found." });
      }
      const htGoalsHome = enriched2.events.filter(
        (e) => e.type === "GOAL" && e.team === "HOME" && e.minute <= 45
      ).length;
      const htGoalsAway = enriched2.events.filter(
        (e) => e.type === "GOAL" && e.team === "AWAY" && e.minute <= 45
      ).length;
      return res.json({
        provider: "VIRTUAL_ENGINE",
        timezone: "Africa/Accra",
        round: getVirtualRoundMeta(),
        fixture: enriched2,
        details: {
          fixtureId: enriched2.id,
          externalId: enriched2.id,
          provider: "VIRTUAL_ENGINE",
          timezone: "Africa/Accra",
          events: enriched2.events ?? [],
          statistics: enriched2.statistics ?? [],
          lineups: [],
          referee: "Virtual Match Official",
          venue: enriched2.venue ?? null,
          venueCity: enriched2.league.country ?? null,
          statusShort: enriched2.statusShort ?? enriched2.status,
          statusLong: enriched2.statusLong ?? null,
          halftimeScore: enriched2.minute >= 45 || enriched2.status === "HT" || enriched2.status === "FT" ? { home: htGoalsHome, away: htGoalsAway } : null,
          fulltimeScore: enriched2.status === "FT" ? { home: enriched2.homeScore, away: enriched2.awayScore } : null,
          fetchedAt: (/* @__PURE__ */ new Date()).toISOString(),
          fromCache: false
        }
      });
    }
    const matchedFixture = store.fixtures.find(
      (f) => f.id === rawFixtureId || f.highlightlyFixtureId && (`hl-${f.highlightlyFixtureId}` === rawFixtureId || f.highlightlyFixtureId === rawFixtureId) || f.apiFootballFixtureId && (`af-${f.apiFootballFixtureId}` === rawFixtureId || f.apiFootballFixtureId === rawFixtureId)
    );
    const hlExternalId = matchedFixture?.highlightlyFixtureId ?? (/^hl-([A-Za-z0-9_-]+)$/i.test(rawFixtureId) ? rawFixtureId.replace(/^hl-/i, "") : null);
    const afExternalId = matchedFixture?.apiFootballFixtureId ?? (/^af-(\d+)$/i.test(rawFixtureId) ? rawFixtureId.replace(/^af-/i, "") : /^\d+$/.test(rawFixtureId) ? rawFixtureId : null);
    if (readHighlightlyApiKey() && hlExternalId) {
      try {
        const details = await fetchHighlightlyMatchDetails(`hl-${hlExternalId}`, store);
        const enriched2 = enrichFixture(matchedFixture?.id ?? details.fixtureId);
        return res.json({
          provider: "HIGHLIGHTLY",
          dataProvider: "HIGHLIGHTLY",
          providerLabel: "Highlightly",
          timezone: "Africa/Accra",
          fixture: enriched2,
          details,
          quota: getApiFootballQuotaStatus()
        });
      } catch (err) {
        if (readApiFootballKey() && afExternalId) {
          try {
            const afDetails = await fetchApiFootballFixtureDetails(`af-${afExternalId}`, store);
            const enriched2 = enrichFixture(matchedFixture?.id ?? afDetails.fixtureId);
            return res.json({
              provider: "API_FOOTBALL",
              dataProvider: "API_FOOTBALL",
              providerLabel: "API-Football (Failover)",
              failoverActive: true,
              timezone: "Africa/Accra",
              fixture: enriched2,
              details: afDetails,
              quota: getApiFootballQuotaStatus()
            });
          } catch {
          }
        }
        const existingEnriched = enrichFixture(matchedFixture?.id ?? rawFixtureId);
        if (existingEnriched) {
          return res.json({
            provider: "HIGHLIGHTLY",
            dataProvider: "HIGHLIGHTLY",
            providerLabel: "Highlightly",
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
    if (readApiFootballKey() && afExternalId) {
      try {
        const details = await fetchApiFootballFixtureDetails(`af-${afExternalId}`, store);
        const enriched2 = enrichFixture(matchedFixture?.id ?? details.fixtureId);
        return res.json({
          provider: "API_FOOTBALL",
          dataProvider: "API_FOOTBALL",
          providerLabel: "API-Football",
          timezone: "Africa/Accra",
          fixture: enriched2,
          details,
          quota: getApiFootballQuotaStatus()
        });
      } catch (err) {
        const existingEnriched = enrichFixture(matchedFixture?.id ?? rawFixtureId);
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
    const enriched = enrichFixture(matchedFixture?.id ?? rawFixtureId);
    if (!enriched) {
      return res.status(404).json({
        error: "Fixture not found."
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
    primaryProvider: "HIGHLIGHTLY",
    secondaryProvider: "API_FOOTBALL",
    activeProvider: store.settings.activeFootballProvider,
    providers: getFootballProviderStatuses(),
    useIndependentOdds: store.settings.useIndependentOdds,
    liveProviderCount,
    quota: getApiFootballQuotaStatus(),
    highlightly: getHighlightlyMonitorStatus(),
    lastSync: getLastFootballSync(),
    lastLiveSync: getLastHighlightlyLiveSync(),
    unifiedSync: getLastUnifiedFootballSync()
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
  if (bet.status === "PENDING") return null;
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
    existing.settledAt = bet.settledAt ?? (/* @__PURE__ */ new Date()).toISOString();
    return existing;
  }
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
    finalReturnGhs: roundedReturn,
    profitGhs,
    voidReason: bet.voidReason ?? null,
    isPartialCashout: bet.isPartialCashout,
    selections: bet.selections.map((s) => ({ ...s })),
    settledAt: bet.settledAt ?? (/* @__PURE__ */ new Date()).toISOString()
  };
  store.betHistory.unshift(entry);
  return entry;
}
function sanitizePublicBooking(booking) {
  const nowMs = Date.now();
  const selections = booking.selections.map((leg) => {
    const enriched = enrichFixture(leg.fixtureId);
    const market = enriched?.markets.find((m) => m.marketKey === leg.marketKey);
    const oddItem = market?.selections.find((s) => s.selectionKey === leg.selectionKey);
    const kickoffIso = enriched?.kickoffAt ?? leg.kickoffAt;
    const kickoffMs = kickoffIso ? Date.parse(kickoffIso) : Number.NaN;
    let matchStatus = enriched?.status;
    let liveMinute = enriched?.minute ?? 0;
    if ((!matchStatus || matchStatus === "UPCOMING") && Number.isFinite(kickoffMs) && nowMs >= kickoffMs && nowMs < kickoffMs + 135 * 6e4) {
      matchStatus = "LIVE";
      liveMinute = Math.max(1, Math.min(90, Math.floor((nowMs - kickoffMs) / 6e4) + 1));
    } else if (matchStatus === "LIVE" && liveMinute <= 0 && Number.isFinite(kickoffMs) && nowMs >= kickoffMs) {
      liveMinute = Math.max(1, Math.min(90, Math.floor((nowMs - kickoffMs) / 6e4) + 1));
    }
    const closed = !enriched || enriched.status === "FT" || enriched.status === "CANCELLED" || enriched.status === "POSTPONED";
    const available = !closed && Boolean(market) && Boolean(oddItem);
    let unavailableReason = null;
    if (!enriched) {
      unavailableReason = "Match has ended or is no longer on the live board";
    } else if (enriched.status === "FT") {
      unavailableReason = `Match finished (${enriched.homeScore}-${enriched.awayScore})`;
    } else if (enriched.status === "CANCELLED") {
      unavailableReason = "Match cancelled";
    } else if (enriched.status === "POSTPONED") {
      unavailableReason = "Match postponed";
    } else if (!market || !oddItem) {
      unavailableReason = "Market temporarily suspended";
    }
    const currentOdds = oddItem?.odds;
    const oddsChanged = typeof currentOdds === "number" && Math.abs(currentOdds - leg.oddsTaken) > 5e-3;
    const homeTeam = leg.homeTeam ?? enriched?.homeTeam.name ?? leg.matchLabel.split(/\s+vs?\s+/i)[0];
    const awayTeam = leg.awayTeam ?? enriched?.awayTeam.name ?? leg.matchLabel.split(/\s+vs?\s+/i)[1];
    const leagueName = leg.leagueName || enriched?.league.name || "Football";
    return {
      ...leg,
      homeTeam,
      awayTeam,
      matchLabel: leg.matchLabel || (homeTeam && awayTeam ? `${homeTeam} vs ${awayTeam}` : "Match"),
      leagueName,
      leagueLogoUrl: enriched?.league.logoUrl ?? null,
      leagueBadgeCode: enriched?.league.badgeCode ?? leagueName.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase(),
      leagueAccentColor: enriched?.league.accentColor ?? "#E41827",
      kickoffAt: kickoffIso,
      currentOdds,
      oddsChanged,
      matchStatus: matchStatus ?? (enriched ? enriched.status : "FT"),
      liveMinute,
      homeScore: enriched?.homeScore ?? 0,
      awayScore: enriched?.awayScore ?? 0,
      available,
      unavailableReason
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
      status: "PENDING"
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
app.post("/api/bookings/validate", async (req, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const rawSelections = Array.isArray(req.body?.selections) ? req.body.selections : [];
    const check2 = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
    if (!check2.ok) {
      return res.status(400).json({
        valid: false,
        error: check2.error,
        oddsChanged: false,
        changes: [],
        combinedOdds: 0,
        selections: []
      });
    }
    res.json({
      valid: true,
      oddsChanged: check2.changes.length > 0,
      changes: check2.changes,
      combinedOdds: check2.combinedOdds,
      selections: check2.detailedSelections
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/bookings", requireAuth, betLimiter, async (req, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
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
    const check2 = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
    if (!check2.ok) {
      return res.status(400).json({ error: check2.error });
    }
    if (check2.changes.length > 0 && !acceptOddsChanges) {
      return res.status(409).json({
        code: "ODDS_CHANGED",
        error: "One or more odds changed. Please review and confirm the updated odds to generate your booking code.",
        changes: check2.changes,
        updatedSelections: check2.detailedSelections,
        combinedOdds: check2.combinedOdds
      });
    }
    const effectiveType = check2.verifiedSelections.length > 1 ? betType : "SINGLE";
    const potentialReturnGhs = effectiveType === "SINGLE" && check2.verifiedSelections.length > 1 ? Math.round(
      check2.verifiedSelections.reduce((sum, s) => sum + stakeGhs * s.oddsTaken, 0) * 100
    ) / 100 : Math.min(
      Math.round(stakeGhs * check2.combinedOdds * 100) / 100,
      store.settings.maxPotentialWinGhs
    );
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const earliestKickoff = check2.verifiedSelections.map((s) => s.kickoffAt ? new Date(s.kickoffAt).getTime() : NaN).filter((t) => Number.isFinite(t)).sort((a, b) => a - b)[0];
    const slip = {
      id: generateId("slip"),
      userId: user.id,
      betType: effectiveType,
      stakeGhs,
      combinedOdds: check2.combinedOdds,
      potentialWinGhs: potentialReturnGhs,
      selections: check2.verifiedSelections,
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
      combinedOdds: check2.combinedOdds,
      potentialReturnGhs,
      selections: check2.verifiedSelections,
      status: "BOOKED",
      linkedBetId: null,
      linkedBetReference: null,
      expiresAt: earliestKickoff ? new Date(earliestKickoff + 2 * 60 * 60 * 1e3).toISOString() : null,
      createdAt: now
    };
    store.betSlips.unshift(slip);
    store.bookingCodes.unshift(booking);
    await persistBookingCodesToSql();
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
app.get("/api/bookings/my", requireAuth, async (req, res, next) => {
  try {
    await Promise.all([refreshPublishedGamesFromSql(), refreshBookingCodesFromSql()]);
    const store = getStore();
    const bookings = (store.bookingCodes ?? []).filter((b) => b.userId === req.authUser.id).slice(0, 80).map(sanitizePublicBooking);
    res.json({ bookings });
  } catch (err) {
    next(err);
  }
});
app.get("/api/bookings/:code", async (req, res, next) => {
  try {
    await Promise.all([refreshPublishedGamesFromSql(), refreshBookingCodesFromSql()]);
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const rawCode = String(req.params.code ?? "").replace(/\s+/g, "").trim().toUpperCase();
    if (!rawCode || rawCode.length < 4 || rawCode.length > 32) {
      return res.status(400).json({ error: "Enter a valid 7-character STRIKEBET booking code." });
    }
    const hasRealFootball = store.fixtures.some(
      (f) => f.category === "FOOTBALL" && f.provider !== "CATALOG" && (f.status === "UPCOMING" || f.status === "LIVE" || f.status === "HT")
    );
    if (!hasRealFootball && (Boolean(readApiFootballKey()) || Boolean(readHighlightlyApiKey()))) {
      await maybeAutoSyncActiveFootballProvider(store, persistStore).catch(() => {
      });
    }
    const booking = (store.bookingCodes ?? []).find(
      (b) => b.code.toUpperCase() === rawCode || b.linkedBetReference && b.linkedBetReference.toUpperCase() === rawCode
    );
    if (booking) {
      return res.json({ booking: sanitizePublicBooking(booking) });
    }
    const matchedBet = store.bets.find(
      (b) => b.bookingCode && b.bookingCode.toUpperCase() === rawCode || b.reference.toUpperCase() === rawCode
    );
    if (matchedBet) {
      const syntheticBooking = {
        id: `bk_${matchedBet.id}`,
        code: (matchedBet.bookingCode || matchedBet.reference).toUpperCase(),
        slipId: null,
        userId: matchedBet.userId,
        betType: matchedBet.betType,
        stakeGhs: matchedBet.stakeGhs,
        combinedOdds: matchedBet.combinedOdds,
        potentialReturnGhs: matchedBet.potentialWinGhs,
        selections: matchedBet.selections.map((s) => ({ ...s })),
        status: "ACCEPTED",
        linkedBetId: matchedBet.id,
        linkedBetReference: matchedBet.reference,
        expiresAt: null,
        createdAt: matchedBet.createdAt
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
          availableCount: recommended.selections.filter((s) => s.available !== false).length
        }
      });
    }
    return res.status(404).json({ error: `Booking code "${rawCode}" was not found.` });
  } catch (err) {
    next(err);
  }
});
app.post("/api/bets", requireAuth, betLimiter, async (req, res, next) => {
  try {
    await Promise.all([refreshPlatformSettingsFromSql(true), refreshPublishedGamesFromSql()]);
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const user = req.authUser;
    if (!Array.isArray(store.betSlips)) store.betSlips = [];
    if (!Array.isArray(store.bookingCodes)) store.bookingCodes = [];
    const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim();
    const rawSelections = Array.isArray(req.body?.selections) ? req.body.selections : [];
    const stakeGhs = Number(req.body?.stakeGhs);
    const rawBetType = String(req.body?.betType ?? "SINGLE").trim().toUpperCase();
    const requestedBetType = rawBetType === "SYSTEM" ? "SYSTEM" : rawBetType === "MULTIPLE" ? "MULTIPLE" : "SINGLE";
    const requestedSystemType = req.body?.systemType ? String(req.body.systemType).trim().toUpperCase() : null;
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
        bet: enrichBetWithLiveFixtures(store, duplicateBet),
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
    if (!Number.isFinite(stakeGhs) || stakeGhs <= 0) {
      if (Number.isFinite(stakeGhs) && stakeGhs < 0) {
        void raiseFinancialSecurityAlert(store, {
          alertType: "NEGATIVE_BALANCE_ATTEMPT",
          severity: "HIGH",
          userId: user.id,
          userEmail: user.email,
          actorUserId: user.id,
          actorEmail: user.email,
          title: "Negative Bet Stake Attempt Blocked",
          details: `${user.email} attempted to place a bet with negative stake GHS ${stakeGhs}.`,
          metadata: { attemptedStakeGhs: stakeGhs }
        });
      }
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
    const check2 = validateSlipSelections(rawSelections, store.settings.maxSelectionsPerSlip);
    if (!check2.ok) {
      return res.status(400).json({ error: check2.error });
    }
    if (check2.changes.length > 0 && !acceptOddsChanges) {
      return res.status(409).json({
        code: "ODDS_CHANGED",
        error: "One or more odds changed. Please review and confirm the updated odds before placing your bet.",
        changes: check2.changes,
        updatedSelections: check2.detailedSelections,
        combinedOdds: check2.combinedOdds
      });
    }
    const verifiedSelections = check2.verifiedSelections;
    let effectiveType = requestedBetType === "SYSTEM" ? "SYSTEM" : verifiedSelections.length > 1 ? "MULTIPLE" : "SINGLE";
    let combinedOdds = check2.combinedOdds;
    let totalStakeGhs = fromPesewas(toPesewas(stakeGhs));
    let unitStakeGhs = null;
    let combinationCount = null;
    let validatedSystemType = null;
    let potentialWinGhs = fromPesewas(
      Math.min(
        Math.round(toPesewas(totalStakeGhs) * combinedOdds),
        toPesewas(store.settings.maxPotentialWinGhs)
      )
    );
    if (effectiveType === "SYSTEM") {
      const sysDef = getSystemBetDefinition(requestedSystemType);
      if (!sysDef) {
        return res.status(400).json({
          error: "Please select a supported system bet (Trixie, Patent, Yankee, Lucky 15, Heinz, Super Heinz, or Goliath)."
        });
      }
      const unitInput = Number.isFinite(Number(req.body?.unitStakeGhs)) && Number(req.body?.unitStakeGhs) > 0 ? Number(req.body.unitStakeGhs) : stakeGhs;
      const calc = calculateSystemBetSummary({
        systemType: sysDef.code,
        oddsList: verifiedSelections.map((s) => s.oddsTaken),
        unitStakeGhs: unitInput,
        maxPotentialWinGhs: store.settings.maxPotentialWinGhs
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
    if (totalStakeGhs < store.settings.minStakeGhs || totalStakeGhs > store.settings.maxStakeGhs) {
      return res.status(400).json({
        error: `Total stake must be between GHS ${store.settings.minStakeGhs.toFixed(2)} and GHS ${store.settings.maxStakeGhs.toFixed(2)}.`
      });
    }
    const allowRapidDuplicate = Boolean(req.body?.allowIdenticalResubmit);
    const selectionSig = verifiedSelections.map((s) => `${s.fixtureId}:${s.marketKey}:${s.selectionKey}`).sort().join("|");
    const betSignature = `${user.id}:${toPesewas(totalStakeGhs)}:${effectiveType}:${selectionSig}`;
    const nowMs = Date.now();
    for (const [sig, entry] of recentBetSignatures.entries()) {
      if (entry.expiresAt <= nowMs) recentBetSignatures.delete(sig);
    }
    const activeRecentSig = recentBetSignatures.get(betSignature);
    if (activeRecentSig && activeRecentSig.expiresAt > nowMs && !allowRapidDuplicate) {
      void raiseFinancialSecurityAlert(store, {
        alertType: "DUPLICATE_BET_SUBMISSION",
        severity: "MEDIUM",
        userId: user.id,
        userEmail: user.email,
        actorUserId: user.id,
        actorEmail: user.email,
        relatedEntityId: activeRecentSig.betId,
        title: "Rapid Duplicate Bet Submission Blocked",
        details: `${user.email} submitted an identical GHS ${totalStakeGhs.toFixed(2)} ticket within 5 seconds of ${activeRecentSig.reference}.`,
        metadata: {
          previousBetId: activeRecentSig.betId,
          previousReference: activeRecentSig.reference,
          stakeGhs: totalStakeGhs,
          selectionCount: verifiedSelections.length
        }
      });
      return res.status(409).json({
        code: "DUPLICATE_BET_SUBMISSION",
        error: `Duplicate bet blocked: identical ticket ${activeRecentSig.reference} was just accepted. Wait a few seconds before placing the same stake again.`,
        existingBetId: activeRecentSig.betId,
        existingReference: activeRecentSig.reference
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
      systemType: validatedSystemType,
      unitStakeGhs,
      combinationCount,
      mode: liveModeActive ? "LIVE" : "SANDBOX",
      stakeGhs: totalStakeGhs,
      combinedOdds,
      originalCombinedOdds: combinedOdds,
      potentialWinGhs,
      originalPotentialWinGhs: potentialWinGhs,
      status: "PENDING",
      selections: verifiedSelections,
      settledAt: null,
      createdAt: now
    };
    if (!allowRapidDuplicate) {
      recentBetSignatures.set(betSignature, {
        betId: bet.id,
        reference: bet.reference,
        expiresAt: nowMs + 5e3
      });
    }
    const atomicPlace = await placeBetAtomicallyToSql({
      bet,
      userEmail: user.email,
      txDescription: `${bet.betType === "SYSTEM" && bet.systemType ? `SYSTEM (${bet.systemType})` : bet.betType} bet stake \xB7 ${bet.reference}`,
      txMetadata: { betId: bet.id, combinedOdds, bookingCode: bookingCodeValue, systemType: validatedSystemType }
    });
    if (atomicPlace.duplicate) {
      const existingBet = store.bets.find((b) => b.id === atomicPlace.existingBetId || b.idempotencyKey === idempotencyKey) ?? bet;
      const linkedBooking = existingBet.bookingCode ? store.bookingCodes.find((bk) => bk.code === existingBet.bookingCode) : void 0;
      return res.json({
        duplicate: true,
        bet: enrichBetWithLiveFixtures(store, existingBet),
        booking: linkedBooking ? sanitizePublicBooking(linkedBooking) : null,
        wallet: atomicPlace.wallet ?? getOrCreateWallet(store, user.id),
        stakeTransaction: atomicPlace.tx
      });
    }
    if (!atomicPlace.ok) {
      if (!allowRapidDuplicate) {
        recentBetSignatures.delete(betSignature);
      }
      if (atomicPlace.code === "INSUFFICIENT_BALANCE") {
        void raiseFinancialSecurityAlert(store, {
          alertType: "NEGATIVE_BALANCE_ATTEMPT",
          severity: "MEDIUM",
          userId: user.id,
          userEmail: user.email,
          actorUserId: user.id,
          actorEmail: user.email,
          title: "Insufficient Balance Bet Attempt Blocked",
          details: `${user.email} attempted a GHS ${totalStakeGhs.toFixed(2)} stake with only GHS ${(atomicPlace.availableBalanceGhs ?? 0).toFixed(2)} available.`,
          metadata: {
            attemptedStakeGhs: totalStakeGhs,
            availableBalanceGhs: atomicPlace.availableBalanceGhs ?? 0
          }
        });
        return res.status(400).json({
          code: "INSUFFICIENT_BALANCE",
          error: atomicPlace.error || `Insufficient balance (GHS ${(atomicPlace.availableBalanceGhs ?? 0).toFixed(2)} available, GHS ${totalStakeGhs.toFixed(2)} required). Initiate a deposit first.`,
          wallet: atomicPlace.wallet ?? getOrCreateWallet(store, user.id)
        });
      }
      return res.status(400).json({
        error: atomicPlace.error || "Unable to accept bet at this time."
      });
    }
    trackFinancialVelocity(store, user, `BET_STAKE:${bet.reference}`);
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
    const updatedWallet = atomicPlace.wallet ?? getOrCreateWallet(store, user.id);
    pushNotification(store, {
      userId: user.id,
      category: "BET",
      title: "Bet Accepted",
      message: `${bet.reference} (Code ${bookingCodeValue}) accepted (${bet.mode} mode) \xB7 Stake GHS ${bet.stakeGhs.toFixed(2)} deducted \xB7 Potential win GHS ${bet.potentialWinGhs.toFixed(2)}.`
    });
    await Promise.all([
      persistBookingCodesToSql(),
      recordBetStatusAndAudit({
        bet,
        previousStatus: null,
        newStatus: "PENDING",
        actor: user,
        action: "BET_PLACED",
        reason: `Ticket ${bet.reference} placed (${bet.betType}, ${bet.selections.length} leg${bet.selections.length === 1 ? "" : "s"})`,
        beforeState: {},
        afterState: {
          status: "PENDING",
          stakeGhs: bet.stakeGhs,
          combinedOdds: bet.combinedOdds,
          potentialWinGhs: bet.potentialWinGhs,
          stakeTransactionRef: atomicPlace.tx?.reference ?? null
        }
      })
    ]);
    persistStore();
    res.status(201).json({
      bet: enrichBetWithLiveFixtures(store, bet),
      booking: sanitizePublicBooking(bookingRecord),
      wallet: updatedWallet,
      stakeTransaction: atomicPlace.tx
    });
  } catch (err) {
    next(err);
  }
});
function resolveFixtureForBet(store, fixtureId) {
  return store.fixtures.find((f) => f.id === fixtureId) ?? (fixtureId.startsWith("vf-") ? resolveVirtualFixtureById(fixtureId) : null);
}
function computeBetCashoutQuote(store, bet) {
  return computeValidatedCashoutPricing({
    bet,
    resolveFixture: (fixtureId) => resolveFixtureForBet(store, fixtureId),
    getLiveMarketsForFixture: (fx) => {
      const enriched = enrichFixture(fx.id);
      return enriched?.markets ?? null;
    },
    operatorMarginPercent: store.settings.globalMarginPercent ?? 6
  });
}
function enrichBetWithLiveFixtures(store, bet) {
  const nowMs = Date.now();
  const pricing = bet.status === "PENDING" ? computeBetCashoutQuote(store, bet) : null;
  const openBucket = bet.status === "PENDING" ? classifyOpenTicketBucket(bet, (fid) => resolveFixtureForBet(store, fid), nowMs) : void 0;
  const actualPayoutGhs = bet.actualPayoutGhs !== void 0 ? bet.actualPayoutGhs : bet.status === "WON" ? bet.potentialWinGhs : bet.status === "CASHED_OUT" ? bet.cashedOutAmountGhs ?? 0 : bet.status === "VOID" || bet.status === "CANCELLED" ? bet.stakeGhs : 0;
  const profitGhs = bet.profitGhs !== void 0 ? bet.profitGhs : bet.status === "PENDING" ? 0 : fromPesewas(calculateProfitPesewas(toPesewas(actualPayoutGhs), toPesewas(bet.stakeGhs)));
  return {
    ...bet,
    actualPayoutGhs,
    profitGhs,
    openBucket,
    cashoutAvailable: pricing ? pricing.available : false,
    cashoutQuoteGhs: pricing && pricing.available ? pricing.maxQuoteGhs : 0,
    cashoutUnavailableReason: pricing && !pricing.available ? pricing.reason ?? null : null,
    selections: bet.selections.map((sel) => {
      const fx = resolveFixtureForBet(store, sel.fixtureId);
      const homeTeamRec = fx ? store.teams.find((t) => t.id === fx.homeTeamId) : null;
      const awayTeamRec = fx ? store.teams.find((t) => t.id === fx.awayTeamId) : null;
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
      const displayStatus = deriveSelectionDisplayStatus(sel, fx, nowMs);
      const splitTeams = sel.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i);
      let currentOdds;
      if (bet.status === "PENDING" && fx) {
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
        homeTeam: sel.homeTeam || homeTeamRec?.name || splitTeams[0] || "Home",
        awayTeam: sel.awayTeam || awayTeamRec?.name || splitTeams[1] || "Away",
        homeTeamLogo: sel.homeTeamLogo ?? homeTeamRec?.logoUrl ?? null,
        awayTeamLogo: sel.awayTeamLogo ?? awayTeamRec?.logoUrl ?? null,
        homePrimaryColor: sel.homePrimaryColor ?? homeTeamRec?.primaryColor ?? "#E41827",
        homeSecondaryColor: sel.homeSecondaryColor ?? homeTeamRec?.secondaryColor ?? "#111827",
        awayPrimaryColor: sel.awayPrimaryColor ?? awayTeamRec?.primaryColor ?? "#1F2937",
        awaySecondaryColor: sel.awaySecondaryColor ?? awayTeamRec?.secondaryColor ?? "#9CA3AF",
        kickoffAt: kickoffIso,
        displayStatus,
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
    await ensureVirtualRoundSyncedAndSettled(store);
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
    const allUserBets = store.bets.filter((b) => b.userId === userId).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const counts = {
      all: allUserBets.length,
      open: allUserBets.filter((b) => b.status === "PENDING").length,
      won: allUserBets.filter((b) => b.status === "WON" || b.status === "CASHED_OUT").length,
      wonStrict: allUserBets.filter((b) => b.status === "WON").length,
      cashedOut: allUserBets.filter((b) => b.status === "CASHED_OUT").length,
      lost: allUserBets.filter((b) => b.status === "LOST").length,
      void: allUserBets.filter((b) => b.status === "VOID" || b.status === "CANCELLED").length
    };
    const status = String(req.query.status ?? "ALL").toUpperCase();
    const scope = forcedScope ?? String(req.query.scope ?? "").toUpperCase();
    const betType = String(req.query.betType ?? "ALL").toUpperCase();
    const search = String(req.query.search ?? "").trim().toLowerCase();
    const dateFrom = String(req.query.dateFrom ?? "").trim();
    const dateTo = String(req.query.dateTo ?? "").trim();
    let bets2 = allUserBets;
    if (scope === "OPEN") {
      bets2 = bets2.filter((b) => b.status === "PENDING");
    } else if (scope === "HISTORY") {
      bets2 = bets2.filter((b) => b.status !== "PENDING");
    }
    if (status !== "ALL") {
      if (status === "VOID") {
        bets2 = bets2.filter((b) => b.status === "VOID" || b.status === "CANCELLED");
      } else {
        bets2 = bets2.filter((b) => b.status === status);
      }
    }
    if (betType === "SINGLE" || betType === "MULTIPLE" || betType === "SYSTEM") {
      bets2 = bets2.filter((b) => b.betType === betType);
    }
    if (search) {
      bets2 = bets2.filter(
        (b) => b.reference.toLowerCase().includes(search) || b.id.toLowerCase().includes(search) || (b.bookingCode ?? "").toLowerCase().includes(search) || b.selections.some((s) => s.matchLabel.toLowerCase().includes(search))
      );
    }
    if (dateFrom) {
      const fromMs = Date.parse(dateFrom);
      if (Number.isFinite(fromMs)) {
        bets2 = bets2.filter((b) => Date.parse(b.createdAt) >= fromMs);
      }
    }
    if (dateTo) {
      const toMs = Date.parse(dateTo);
      if (Number.isFinite(toMs)) {
        bets2 = bets2.filter((b) => Date.parse(b.createdAt) <= toMs + 864e5 - 1);
      }
    }
    res.json({
      bets: bets2.map((b) => enrichBetWithLiveFixtures(store, b)),
      counts,
      wallet: getOrCreateWallet(store, userId),
      serverTime: (/* @__PURE__ */ new Date()).toISOString(),
      cashoutSupported: true,
      cashoutNotice: "Live Cash Out offers are server-validated with real-time match probabilities and expire after 25 seconds."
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
var verifyTicketLimiter = createRateLimiter({ bucket: "verify-ticket", windowMs: 6e4, max: 30 });
function deriveServerVerifyCode(bet) {
  const seed = `${bet.reference}|${bet.id}|${bet.createdAt}`;
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let h1 = 2166136261;
  let h2 = 2654435769;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c + i, 2246822507);
  }
  let out = "GH";
  for (let i = 0; i < 13; i++) {
    const mixed = Math.imul(h1 ^ h2 >>> i % 16, 668265261) + i * 31;
    h1 = h1 << 5 | h1 >>> 27;
    h2 = h2 << 7 | h2 >>> 25;
    out += alphabet[Math.abs(mixed) % alphabet.length];
  }
  return out;
}
app.get("/api/bets/verify/:code", verifyTicketLimiter, async (req, res, next) => {
  try {
    const rawCode = String(req.params.code ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9-]{6,36}$/.test(rawCode)) {
      return res.status(400).json({
        error: "Enter a valid verification code (e.g. GHKQ87HD8A9R0Z2Z)."
      });
    }
    let store = getStore();
    const findMatch = (betsList) => betsList.find(
      (b) => deriveServerVerifyCode(b) === rawCode || b.reference.toUpperCase() === rawCode
    );
    let matched = findMatch(store.bets);
    if (!matched && isDatabaseConfigured()) {
      store = await refreshAdminStoreFromSql();
      matched = findMatch(store.bets);
    }
    if (!matched) {
      return res.status(404).json({
        verified: false,
        error: "Verification code not found. Please check the code and try again."
      });
    }
    const enriched = enrichBetWithLiveFixtures(store, matched);
    const verifyCode = deriveServerVerifyCode(matched);
    const isCashedOut = enriched.status === "CASHED_OUT";
    const actualPayoutGhs = enriched.actualPayoutGhs !== void 0 ? enriched.actualPayoutGhs : enriched.status === "WON" ? enriched.potentialWinGhs : isCashedOut ? enriched.cashedOutAmountGhs ?? 0 : enriched.status === "VOID" || enriched.status === "CANCELLED" ? enriched.stakeGhs : 0;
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
          awayScore: s.awayScore
        }))
      }
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/bets/:id/details", requireAuth, async (req, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const user = req.authUser;
    const bet = store.bets.find(
      (b) => (b.id === req.params.id || b.reference === req.params.id) && b.userId === user.id
    );
    if (!bet) {
      return res.status(404).json({ error: "Bet ticket not found." });
    }
    await autoSettlePendingBetsForUser(store, user.id);
    const enriched = enrichBetWithLiveFixtures(store, bet);
    const relatedTxs = store.transactions.filter(
      (t) => t.userId === user.id && (t.metadata && String(t.metadata.betId ?? "") === bet.id || t.idempotencyKey === `stake:${bet.id}` || t.idempotencyKey === `win:${bet.id}` || t.idempotencyKey === `void:${bet.id}` || t.description.includes(bet.reference))
    ).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const stakeTx = relatedTxs.find((t) => t.type === "BET_STAKE");
    const payoutTx = relatedTxs.find(
      (t) => t.type === "BET_WIN" || t.type === "BET_REFUND" || t.type === "BET_CASHOUT"
    );
    const sqlDetails = await loadSqlBetDetailsForAdmin(bet.id).catch(() => ({
      statusHistory: [],
      cashoutTransactions: [],
      auditLogs: []
    }));
    const actualPayoutGhs = enriched.actualPayoutGhs ?? 0;
    const profitGhs = enriched.profitGhs ?? fromPesewas(calculateProfitPesewas(toPesewas(actualPayoutGhs), toPesewas(bet.stakeGhs)));
    res.json({
      bet: enriched,
      customer: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        accountId: user.accountId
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
          createdAt: t.createdAt
        }))
      },
      cashoutTransactions: sqlDetails.cashoutTransactions.map((c) => ({
        id: c.id,
        offerId: c.offerId,
        amountGhs: c.amountGhs,
        isPartial: c.isPartial,
        walletTxId: c.walletTxId,
        status: c.status,
        createdAt: c.createdAt
      })),
      statusHistory: sqlDetails.statusHistory.map((h) => ({
        id: h.id,
        previousStatus: h.previousStatus,
        newStatus: h.newStatus,
        reason: h.reason,
        createdAt: h.createdAt
      }))
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/bets/history", requireAuth, async (req, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const userId = req.authUser.id;
    await autoSettlePendingBetsForUser(store, userId);
    const userBetsById = new Map(
      store.bets.filter((b) => b.userId === userId).map((b) => [b.id, b])
    );
    const stored = (store.betHistory ?? []).filter((h) => h.userId === userId).map((h) => {
      const liveBet = userBetsById.get(h.betId);
      const enrichedBet = liveBet ? enrichBetWithLiveFixtures(store, liveBet) : null;
      return {
        ...h,
        profitGhs: h.profitGhs !== void 0 ? h.profitGhs : fromPesewas(calculateProfitPesewas(toPesewas(h.finalReturnGhs), toPesewas(h.stakeGhs))),
        voidReason: h.voidReason ?? liveBet?.voidReason ?? null,
        selections: enrichedBet ? enrichedBet.selections : h.selections
      };
    });
    const seenBetIds = new Set(stored.map((h) => h.betId));
    const fallback = store.bets.filter((b) => b.userId === userId && b.status !== "PENDING" && !seenBetIds.has(b.id)).map((b) => {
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
        outcome: b.status,
        stakeGhs: b.stakeGhs,
        combinedOdds: b.combinedOdds,
        finalReturnGhs: finalReturn,
        profitGhs: enriched.profitGhs ?? fromPesewas(calculateProfitPesewas(toPesewas(finalReturn), toPesewas(b.stakeGhs))),
        voidReason: b.voidReason ?? null,
        isPartialCashout: b.isPartialCashout,
        selections: enriched.selections,
        settledAt: b.settledAt ?? b.createdAt
      };
    });
    const history = [...stored, ...fallback].sort(
      (a, b) => new Date(b.settledAt).getTime() - new Date(a.settledAt).getTime()
    );
    const runningBets = store.bets.filter((b) => b.userId === userId && b.status === "PENDING").sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map((b) => enrichBetWithLiveFixtures(store, b));
    res.json({
      history,
      runningBets,
      counts: {
        all: history.length + runningBets.length,
        open: runningBets.length,
        running: runningBets.length,
        won: history.filter((h) => h.outcome === "WON").length,
        cashedOut: history.filter((h) => h.outcome === "CASHED_OUT").length,
        lost: history.filter((h) => h.outcome === "LOST").length,
        void: history.filter((h) => h.outcome === "VOID" || h.outcome === "CANCELLED").length,
        cancelled: history.filter((h) => h.outcome === "CANCELLED").length
      },
      wallet: getOrCreateWallet(store, userId)
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/bets/recent-wins", requireAuth, async (req, res, next) => {
  try {
    await Promise.all([refreshPublishedGamesFromSql(), syncWinCelebrationAcksFromSql()]);
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const userId = req.authUser.id;
    await autoSettlePendingBetsForUser(store, userId);
    const wins = store.bets.filter(
      (b) => b.userId === userId && (b.status === "WON" || b.status === "CASHED_OUT") && !b.winCelebratedAt
    ).sort(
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
var recentCashoutOffers = /* @__PURE__ */ new Map();
app.post("/api/bets/:id/cashout-offer", requireAuth, betLimiter, async (req, res, next) => {
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    const user = req.authUser;
    await autoSettlePendingBetsForUser(store, user.id);
    const bet = store.bets.find((b) => b.id === req.params.id);
    if (!bet) return res.status(404).json({ error: "Bet not found." });
    if (bet.userId !== user.id) {
      return res.status(403).json({ error: "You do not have permission to view or cash out this ticket." });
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
        expiresAt: (/* @__PURE__ */ new Date()).toISOString(),
        expiresInSeconds: 0,
        reason: pricing.reason ?? "Cash Out is currently unavailable for this ticket."
      });
    }
    const nowMs = Date.now();
    const expiresAtIso = new Date(nowMs + CASHOUT_OFFER_TTL_MS).toISOString();
    const offer = {
      id: generateId("co_off"),
      betId: bet.id,
      userId: user.id,
      offeredAmountPesewas: pricing.maxQuotePesewas,
      offeredAmountGhs: pricing.maxQuoteGhs,
      maxQuotePesewas: pricing.maxQuotePesewas,
      maxQuoteGhs: pricing.maxQuoteGhs,
      pricingMarginPercent: pricing.pricingMarginPercent,
      pricingSnapshot: pricing.pricingSnapshot,
      status: "ACTIVE",
      expiresAt: expiresAtIso,
      createdAt: new Date(nowMs).toISOString()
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
      expiresInSeconds: Math.floor(CASHOUT_OFFER_TTL_MS / 1e3),
      reason: null
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/bets/:id/cashout", requireAuth, betLimiter, async (req, res, next) => {
  const betIdParam = String(req.params.id ?? "");
  try {
    await refreshPublishedGamesFromSql();
    const store = getStore();
    await ensureVirtualRoundSyncedAndSettled(store);
    if (!Array.isArray(store.cashoutRequests)) store.cashoutRequests = [];
    const user = req.authUser;
    await autoSettlePendingBetsForUser(store, user.id);
    const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim() || generateId("co_key");
    const offerId = String(req.body?.offerId ?? "").trim();
    const bet = store.bets.find((b) => b.id === betIdParam);
    if (!bet) return res.status(404).json({ error: "Bet not found." });
    if (bet.userId !== user.id) {
      return res.status(403).json({ error: "You do not have permission to cash out this ticket." });
    }
    const existing = store.cashoutRequests.find(
      (r) => r.idempotencyKey === idempotencyKey && r.userId === user.id
    );
    if (existing && existing.status === "COMPLETED") {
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
        request: existing
      });
    }
    if (bet.status !== "PENDING") {
      return res.status(409).json({
        code: "TICKET_NOT_OPEN",
        error: `Cash Out is only available for open running bets (ticket is already ${bet.status}).`
      });
    }
    if (!acquireBetLock(bet.id)) {
      return res.status(409).json({
        code: "CASHOUT_LOCKED",
        error: "Cash Out is already being processed for this ticket. Please wait."
      });
    }
    try {
      if (bet.status !== "PENDING") {
        return res.status(409).json({
          code: "TICKET_NOT_OPEN",
          error: `Ticket is already ${bet.status}.`
        });
      }
      let verifiedOffer = null;
      if (offerId) {
        verifiedOffer = await findSqlCashoutOfferById(offerId) ?? recentCashoutOffers.get(offerId) ?? null;
        if (!verifiedOffer || verifiedOffer.betId !== bet.id || verifiedOffer.userId !== user.id) {
          return res.status(400).json({
            code: "INVALID_OFFER",
            error: "Cash Out offer is invalid or does not match this ticket. Please request a fresh offer."
          });
        }
        if (verifiedOffer.status !== "ACTIVE") {
          return res.status(409).json({
            code: "OFFER_ALREADY_USED",
            error: `Cash Out offer is no longer active (${verifiedOffer.status}). Please refresh.`
          });
        }
        if (Date.now() > Date.parse(verifiedOffer.expiresAt)) {
          verifiedOffer.status = "EXPIRED";
          await markSqlCashoutOfferStatus(verifiedOffer.id, "EXPIRED");
          return res.status(409).json({
            code: "OFFER_EXPIRED",
            error: "This Cash Out offer has expired. Please refresh to get the latest live offer."
          });
        }
      }
      const livePricing = computeBetCashoutQuote(store, bet);
      if (!livePricing.available || livePricing.maxQuotePesewas < MIN_CASHOUT_PESEWAS) {
        if (verifiedOffer) {
          verifiedOffer.status = "REJECTED";
          await markSqlCashoutOfferStatus(verifiedOffer.id, "REJECTED");
        }
        return res.status(409).json({
          code: "MARKET_SUSPENDED",
          error: livePricing.reason ?? "Cash Out is currently unavailable or market suspended."
        });
      }
      const effectiveMaxQuotePesewas = verifiedOffer ? Math.min(verifiedOffer.maxQuotePesewas, livePricing.maxQuotePesewas) : livePricing.maxQuotePesewas;
      const effectiveMaxQuoteGhs = fromPesewas(effectiveMaxQuotePesewas);
      const rawRequestedAmount = req.body?.amountGhs;
      const rawPercent = req.body?.percentage;
      let cashoutPesewas = effectiveMaxQuotePesewas;
      if (rawRequestedAmount !== void 0 && rawRequestedAmount !== null && rawRequestedAmount !== "") {
        const parsedPesewas = toPesewas(Number(rawRequestedAmount));
        if (!Number.isFinite(parsedPesewas) || parsedPesewas < MIN_CASHOUT_PESEWAS) {
          return res.status(400).json({
            error: "Cash Out amount must be at least GHS 0.10."
          });
        }
        if (parsedPesewas > effectiveMaxQuotePesewas + 1) {
          return res.status(409).json({
            code: "OFFER_PRICE_CHANGED",
            error: `Cash Out offer changed to GHS ${effectiveMaxQuoteGhs.toFixed(2)}. Please confirm the updated offer.`,
            updatedOfferGhs: effectiveMaxQuoteGhs
          });
        }
        cashoutPesewas = Math.min(parsedPesewas, effectiveMaxQuotePesewas);
      } else if (rawPercent !== void 0 && rawPercent !== null && rawPercent !== "") {
        const pct = Number(rawPercent);
        if (!Number.isFinite(pct) || pct < 10 || pct > 100) {
          return res.status(400).json({
            error: "Partial Cash Out percentage must be between 10% and 100%."
          });
        }
        cashoutPesewas = Math.max(
          MIN_CASHOUT_PESEWAS,
          Math.round(effectiveMaxQuotePesewas * (pct / 100))
        );
      }
      const cashoutAmountGhs = fromPesewas(cashoutPesewas);
      const isPartialCashout = Boolean(req.body?.isPartial) || cashoutPesewas < effectiveMaxQuotePesewas;
      const settledAt = (/* @__PURE__ */ new Date()).toISOString();
      const stakePesewas = toPesewas(bet.stakeGhs);
      const profitGhs = fromPesewas(calculateProfitPesewas(cashoutPesewas, stakePesewas));
      const coTxRecord = {
        id: generateId("cotx"),
        offerId: verifiedOffer?.id ?? null,
        betId: bet.id,
        userId: user.id,
        idempotencyKey,
        amountPesewas: cashoutPesewas,
        amountGhs: cashoutAmountGhs,
        maxQuotePesewas: effectiveMaxQuotePesewas,
        isPartial: isPartialCashout,
        walletTxId: null,
        status: "COMPLETED",
        createdAt: settledAt
      };
      const previousStatus = bet.status;
      bet.status = "CASHED_OUT";
      bet.cashedOutAmountGhs = cashoutAmountGhs;
      bet.actualPayoutGhs = cashoutAmountGhs;
      bet.profitGhs = profitGhs;
      bet.isPartialCashout = isPartialCashout;
      bet.settledAt = settledAt;
      bet.winCelebratedAt = null;
      const historyEntry = recordBetHistory(store, bet, cashoutAmountGhs);
      const record = {
        id: generateId("co"),
        betId: bet.id,
        userId: user.id,
        idempotencyKey,
        requestedAmountGhs: cashoutAmountGhs,
        providerQuoteGhs: effectiveMaxQuoteGhs,
        status: "COMPLETED",
        providerNote: isPartialCashout ? `Partial Cash Out settled for GHS ${cashoutAmountGhs.toFixed(2)} (max offer GHS ${effectiveMaxQuoteGhs.toFixed(2)}).` : `Full Cash Out settled for GHS ${cashoutAmountGhs.toFixed(2)}.`,
        createdAt: settledAt
      };
      const atomicCashout = await cashoutBetAtomicallyToSql({
        bet,
        userEmail: user.email,
        cashoutTx: coTxRecord,
        cashoutRequest: record,
        historyEntry,
        description: `${isPartialCashout ? "Partial Cash Out" : "Cash Out"} \xB7 ${bet.reference}`,
        metadata: {
          betId: bet.id,
          offerId: verifiedOffer?.id ?? null,
          reference: bet.reference,
          isPartialCashout,
          maxQuotePesewas: effectiveMaxQuotePesewas,
          cashoutPesewas,
          cashoutAmountGhs
        }
      });
      if (atomicCashout.alreadySettled) {
        void raiseFinancialSecurityAlert(store, {
          alertType: "DUPLICATE_PAYOUT_ATTEMPT",
          severity: "HIGH",
          userId: user.id,
          userEmail: user.email,
          actorUserId: user.id,
          actorEmail: user.email,
          relatedEntityId: bet.id,
          title: "Duplicate Cash Out Attempt Blocked",
          details: `${user.email} attempted a duplicate cash out on ticket ${bet.reference}.`,
          metadata: { betId: bet.id, reference: bet.reference }
        });
        return res.status(409).json({
          code: "DUPLICATE_CASHOUT",
          error: "This ticket has already been cashed out or settled."
        });
      }
      if (verifiedOffer) {
        verifiedOffer.status = "ACCEPTED";
        await markSqlCashoutOfferStatus(verifiedOffer.id, "ACCEPTED");
      }
      store.cashoutRequests.unshift(record);
      const updatedWallet = atomicCashout.wallet ?? getOrCreateWallet(store, user.id);
      pushNotification(store, {
        userId: user.id,
        category: "BET",
        title: isPartialCashout ? "Partial Cash Out Credited" : "Bet Cashed Out",
        message: `${bet.reference} settled as Cashed Out. GHS ${cashoutAmountGhs.toFixed(2)} has been added immediately to your wallet${atomicCashout.tx ? ` \xB7 Ref ${atomicCashout.tx.reference}` : ""}.`
      });
      pushAuditLog(
        store,
        user,
        isPartialCashout ? "BET_PARTIAL_CASHOUT" : "BET_FULL_CASHOUT",
        "BET",
        bet.id,
        `${bet.reference} \xB7 Stake GHS ${bet.stakeGhs.toFixed(2)} \xB7 Cashed out GHS ${cashoutAmountGhs.toFixed(2)} (Offer GHS ${effectiveMaxQuoteGhs.toFixed(2)})`
      );
      persistStore();
      await recordBetStatusAndAudit({
        bet,
        previousStatus,
        newStatus: "CASHED_OUT",
        actor: user,
        action: isPartialCashout ? "BET_PARTIAL_CASHOUT" : "BET_FULL_CASHOUT",
        reason: record.providerNote,
        beforeState: { status: previousStatus, stakeGhs: bet.stakeGhs },
        afterState: {
          status: "CASHED_OUT",
          cashoutAmountGhs,
          profitGhs,
          isPartialCashout,
          offerId: verifiedOffer?.id ?? null
        }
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
        payoutTransaction: atomicCashout.tx
      });
    } finally {
      releaseBetLock(bet.id);
    }
  } catch (err) {
    next(err);
  }
});
app.post("/api/bets/:id/cancel", requireAuth, async (req, res, next) => {
  try {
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
    const settled = await settleBetOutcome(
      store,
      bet,
      "CANCELLED",
      req.authUser,
      "Ticket cancelled by user before kickoff"
    );
    res.json({
      bet: enrichBetWithLiveFixtures(store, settled.bet),
      wallet: settled.wallet,
      refundedGhs: settled.creditedGhs,
      refundTransaction: settled.payoutTransaction ?? null
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/wallet", requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser;
    const [overview, effectiveRestriction] = await Promise.all([
      refreshWalletOverviewFromSql(user.id),
      getEffectiveWithdrawalRestrictionForUser(user)
    ]);
    const enrichedTransactions = overview.transactions.slice(0, 100).map((t) => ({
      ...t,
      userEmail: t.userEmail ?? user.email,
      status: t.status ?? "COMPLETED",
      direction: t.direction ?? (t.type === "BET_STAKE" || t.type === "WITHDRAWAL_HOLD" || t.type === "WITHDRAWAL_PAID" ? "DEBIT" : "CREDIT")
    }));
    const withdrawalRestriction = effectiveRestriction && effectiveRestriction.status === "RESTRICTED" ? {
      status: effectiveRestriction.status,
      restrictionType: effectiveRestriction.restrictionType,
      reason: effectiveRestriction.reason,
      disclaimerMessage: effectiveRestriction.disclaimerMessage,
      restrictedAt: effectiveRestriction.restrictedAt,
      updatedAt: effectiveRestriction.updatedAt,
      source: effectiveRestriction.source
    } : null;
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    res.json({
      wallet: overview.wallet,
      transactions: enrichedTransactions,
      deposits: overview.deposits.slice(0, 40),
      withdrawals: overview.withdrawals.slice(0, 40),
      withdrawalRestriction
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/payments/withdrawal-restriction", requireAuth, async (req, res, next) => {
  try {
    const user = req.authUser;
    const effectiveRestriction = await getEffectiveWithdrawalRestrictionForUser(user);
    if (!effectiveRestriction || effectiveRestriction.status !== "RESTRICTED") {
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
        source: effectiveRestriction.source
      }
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
    const network = rawNetwork === "TELECEL" || rawNetwork === "VODAFONE" ? "TELECEL" : rawNetwork === "ATL" || rawNetwork === "AIRTELTIGO" || rawNetwork === "AT" ? "ATL" : "MTN";
    const reference = generateReference("DEP");
    const requestHost = String(req.get("host") ?? "").toLowerCase().split(":")[0];
    const candidateBase = (requestHost === PRIMARY_DOMAIN || requestHost === `www.${PRIMARY_DOMAIN}` ? PUBLIC_SITE_URL : process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/+$/, "");
    const callbackBase = candidateBase.startsWith("https://") && !candidateBase.includes("localhost") && !candidateBase.includes("127.0.0.1") ? candidateBase : PUBLIC_SITE_URL;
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
      const isGatewayUnavailable = gatewayErr instanceof MarkupPayGatewayUnavailableError;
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
      return res.status(isGatewayUnavailable ? 502 : 502).json({
        code: isGatewayUnavailable ? gatewayErr.code : "DEPOSIT_INIT_FAILED",
        retryable: isGatewayUnavailable,
        providerHttpStatus: isGatewayUnavailable ? gatewayErr.providerHttpStatus : void 0,
        providerEndpoint: isGatewayUnavailable ? gatewayErr.providerEndpoint : void 0,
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
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
    const isMainAdmin = user.role === "ADMIN";
    const isAdminInstantWithdrawal = user.role === "ADMIN" || user.role === "SUB_ADMIN";
    const maintenance = getMaintenanceStatus(store);
    if (!isAdminInstantWithdrawal && maintenance.withdrawalsLocked) {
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
    if (!isMainAdmin) {
      const activeRestriction = await getEffectiveWithdrawalRestrictionForUser(user);
      if (activeRestriction && activeRestriction.status === "RESTRICTED") {
        await persistAuditLogToSql(
          store,
          user,
          "WITHDRAWAL_BLOCKED_RESTRICTED",
          "WITHDRAWAL_RESTRICTION",
          user.id,
          `Blocked withdrawal attempt of GHS ${Number.isFinite(amountGhs) ? amountGhs.toFixed(2) : "0.00"} for restricted account ${user.email} (Source: ${activeRestriction.source} \xB7 Reason: ${activeRestriction.reason}).`
        );
        return res.status(403).json({
          code: "WITHDRAWAL_RESTRICTED",
          error: "Your withdrawal functionality is currently restricted. Please review the notice on your withdrawal page or contact customer support.",
          restriction: {
            status: activeRestriction.status,
            restrictionType: activeRestriction.restrictionType,
            reason: activeRestriction.reason,
            disclaimerMessage: activeRestriction.disclaimerMessage,
            restrictedAt: activeRestriction.restrictedAt,
            updatedAt: activeRestriction.updatedAt,
            source: activeRestriction.source
          }
        });
      }
    }
    const provider = store.paymentProviders.find((p) => p.code === providerCode);
    if (!provider || !provider.enabled) {
      return res.status(400).json({ error: "Selected payout method is unavailable." });
    }
    const realMoneyAllowed = store.settings.realMoneyBettingEnabled && store.settings.ghanaLicenseVerified && Boolean(store.settings.sandboxTestingDisabled);
    if (!isAdminInstantWithdrawal && !realMoneyAllowed) {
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
    if (!isAdminInstantWithdrawal && store.settings.requireKycForWithdrawals && user.kycStatus !== "VERIFIED" && store.settings.realMoneyBettingEnabled) {
      return res.status(403).json({ error: "Identity verification (KYC) is required before live withdrawals." });
    }
    const idempotencyKeyRaw = String(req.body?.idempotencyKey ?? "").trim();
    if (isAdminInstantWithdrawal) {
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      const adminWithdrawal = {
        id: generateId("wd"),
        reference: generateReference("WD"),
        userId: user.id,
        providerCode,
        amountGhs: Math.round(amountGhs * 100) / 100,
        accountDetails: maskIdentifier(accountDetails),
        status: "PAID",
        reviewedBy: user.email,
        reviewNote: isMainAdmin ? "Instant Admin Withdrawal" : "Instant Sub-Admin Withdrawal",
        reviewedAt: nowIso,
        createdAt: nowIso
      };
      const adminWithdrawKey = idempotencyKeyRaw.length >= 8 ? `wd-admin:${idempotencyKeyRaw}` : `wd-admin:${adminWithdrawal.id}`;
      const atomicInstant = await createAdminInstantWithdrawalAtomicallyToSql({
        withdrawal: adminWithdrawal,
        userEmail: user.email,
        idempotencyKey: adminWithdrawKey
      });
      if (!atomicInstant.ok) {
        return res.status(400).json({
          error: atomicInstant.error || "Insufficient available balance for withdrawal.",
          wallet: atomicInstant.wallet ?? getOrCreateWallet(store, user.id)
        });
      }
      if (!atomicInstant.duplicate) {
        store.withdrawals.unshift(adminWithdrawal);
        await persistAuditLogToSql(
          store,
          user,
          "ADMIN_INSTANT_WITHDRAWAL",
          "WITHDRAWAL",
          adminWithdrawal.id,
          `${isMainAdmin ? "Admin" : "Sub-Admin"} ${user.email} completed instant withdrawal ${adminWithdrawal.reference} for GHS ${adminWithdrawal.amountGhs.toFixed(2)} (${adminWithdrawal.providerCode}). Balance permanently deducted.`
        );
        pushNotification(store, {
          userId: user.id,
          category: "WITHDRAWAL",
          title: "Withdrawal Successful",
          message: `${adminWithdrawal.reference} for GHS ${adminWithdrawal.amountGhs.toFixed(2)} completed and permanently deducted from your balance.`
        });
        persistStore();
      }
      const persistedWallet = atomicInstant.wallet ?? getOrCreateWallet(store, user.id);
      return res.status(atomicInstant.duplicate ? 200 : 201).json({
        duplicate: atomicInstant.duplicate,
        instantCompleted: true,
        withdrawal: adminWithdrawal,
        wallet: persistedWallet,
        transaction: atomicInstant.tx
      });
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
    const holdKey = idempotencyKeyRaw.length >= 8 ? `wd-hold:${idempotencyKeyRaw}` : `wd-hold:${withdrawal.id}`;
    const atomicHold = await createWithdrawalHoldAtomicallyToSql({
      withdrawal,
      userEmail: user.email,
      idempotencyKey: holdKey
    });
    if (!atomicHold.ok) {
      if (atomicHold.code === "INSUFFICIENT_BALANCE") {
        void raiseFinancialSecurityAlert(store, {
          alertType: "NEGATIVE_BALANCE_ATTEMPT",
          severity: "MEDIUM",
          userId: user.id,
          userEmail: user.email,
          actorUserId: user.id,
          actorEmail: user.email,
          title: "Insufficient Balance Withdrawal Blocked",
          details: `${user.email} requested a GHS ${withdrawal.amountGhs.toFixed(2)} withdrawal exceeding available balance.`,
          metadata: { requestedAmountGhs: withdrawal.amountGhs }
        });
      }
      return res.status(400).json({
        error: atomicHold.error || "Insufficient available balance for withdrawal.",
        wallet: atomicHold.wallet ?? getOrCreateWallet(store, user.id)
      });
    }
    if (!atomicHold.duplicate) {
      store.withdrawals.unshift(withdrawal);
      trackFinancialVelocity(store, user, `WITHDRAWAL_HOLD:${withdrawal.reference}`);
      pushNotification(store, {
        userId: user.id,
        category: "WITHDRAWAL",
        title: "Withdrawal Submitted",
        message: `${withdrawal.reference} for GHS ${withdrawal.amountGhs.toFixed(2)} is pending admin approval.`
      });
      persistStore();
    }
    res.status(atomicHold.duplicate ? 200 : 201).json({
      duplicate: atomicHold.duplicate,
      instantCompleted: false,
      withdrawal,
      wallet: atomicHold.wallet ?? getOrCreateWallet(store, user.id),
      transaction: atomicHold.tx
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
var ALLOWED_WHATSAPP_HOSTS = /* @__PURE__ */ new Set([
  "wa.me",
  "api.whatsapp.com",
  "chat.whatsapp.com",
  "whatsapp.com",
  "www.whatsapp.com"
]);
function normalizeAndValidateWhatsappUrl(rawInput) {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed) {
    return { ok: true, url: "" };
  }
  if (/^[+\d][\d\s\-().]{6,22}$/.test(trimmed)) {
    let digits = trimmed.replace(/\D/g, "");
    if (digits.length === 10 && digits.startsWith("0")) {
      digits = `233${digits.slice(1)}`;
    }
    if (digits.length < 7 || digits.length > 15) {
      return {
        ok: false,
        error: "Enter a valid WhatsApp phone number (7 to 15 digits) or an official https://wa.me/... link."
      };
    }
    return { ok: true, url: `https://wa.me/${digits}` };
  }
  const candidate = /^(wa\.me|api\.whatsapp\.com|chat\.whatsapp\.com|whatsapp\.com|www\.whatsapp\.com)\//i.test(
    trimmed
  ) ? `https://${trimmed}` : trimmed;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      error: "Enter a valid WhatsApp link (for example https://wa.me/233241234567) or WhatsApp phone number."
    };
  }
  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      error: "Only secure https:// WhatsApp links are allowed."
    };
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_WHATSAPP_HOSTS.has(host)) {
    return {
      ok: false,
      error: "Payout link must be an official WhatsApp URL (wa.me or api.whatsapp.com)."
    };
  }
  return { ok: true, url: parsed.toString() };
}
function getPayoutContactConfig(store) {
  return {
    whatsappUrl: store.settings.subAdminPayoutWhatsappUrl ?? "",
    contactName: store.settings.subAdminPayoutContactName ?? "",
    note: store.settings.subAdminPayoutNote ?? "",
    updatedAt: store.settings.subAdminPayoutUpdatedAt ?? null
  };
}
function getSubAdminSalesResetIso(store, subAdminId) {
  const iso = store.settings.subAdminSalesResetAt?.[subAdminId];
  return typeof iso === "string" && Number.isFinite(Date.parse(iso)) ? iso : null;
}
function getSubAdminSalesResetMs(store, subAdminId) {
  const iso = getSubAdminSalesResetIso(store, subAdminId);
  return iso ? Date.parse(iso) : 0;
}
app.get("/api/subadmin/dashboard", requireAuth, requireSubAdminOrAdmin, async (req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const user = req.authUser;
    const targetSubAdminId = user.role === "ADMIN" && req.query.subAdminId ? String(req.query.subAdminId) : user.id;
    const subAdmin = store.subAdmins.find((s) => s.userId === targetSubAdminId);
    if (!subAdmin) {
      return res.status(404).json({ error: "Sub-admin profile not found." });
    }
    const salesResetAt = getSubAdminSalesResetIso(store, targetSubAdminId);
    const salesResetMs = salesResetAt ? Date.parse(salesResetAt) : 0;
    const referredUsers = store.users.filter((u) => u.referredBySubAdminId === targetSubAdminId).map((u) => ({
      ...sanitizeUser(u),
      wallet: getOrCreateWallet(store, u.id)
    }));
    const referredUserIds = new Set(referredUsers.map((u) => u.id));
    const bets2 = store.bets.filter(
      (b) => (b.subAdminId === targetSubAdminId || referredUserIds.has(b.userId)) && Date.parse(b.createdAt) >= salesResetMs
    );
    const commissions2 = store.commissions.filter(
      (c) => c.subAdminId === targetSubAdminId && Date.parse(c.createdAt) >= salesResetMs
    );
    const deposits2 = store.deposits.filter(
      (d) => referredUserIds.has(d.userId) && Date.parse(d.verifiedAt ?? d.createdAt) >= salesResetMs
    );
    const totalSales = bets2.reduce((s, b) => s + b.stakeGhs, 0);
    const totalEligible = commissions2.reduce((s, c) => s + c.eligibleAmountGhs, 0);
    const agentShare = commissions2.reduce((s, c) => s + c.agentShareGhs, 0);
    const paidOutGhs = commissions2.filter((c) => c.status === "PAID").reduce((s, c) => s + c.agentShareGhs, 0);
    const outstandingGhs = Math.max(0, agentShare - paidOutGhs);
    const platformShare = commissions2.reduce((s, c) => s + c.platformShareGhs, 0);
    res.json({
      subAdmin,
      salesResetAt,
      operator: {
        fullName: user.fullName,
        email: user.email,
        referralCode: subAdmin.referralCode
      },
      stats: {
        referredUsersCount: referredUsers.length,
        totalBetsCount: bets2.length,
        totalSalesGhs: Math.round(totalSales * 100) / 100,
        totalEligibleGhs: Math.round(totalEligible * 100) / 100,
        agentCommissionGhs: Math.round(agentShare * 100) / 100,
        paidOutGhs: Math.round(paidOutGhs * 100) / 100,
        outstandingGhs: Math.round(outstandingGhs * 100) / 100,
        platformShareGhs: Math.round(platformShare * 100) / 100
      },
      payoutContact: getPayoutContactConfig(store),
      assignedWithdrawalRestriction: store.settings.assignedGroupWithdrawalRestrictions?.[targetSubAdminId] ?? null,
      referredUsers,
      commissions: commissions2,
      deposits: deposits2
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/admin/payout-link", requireAuth, requireSubAdminOrAdmin, async (_req, res, next) => {
  try {
    await refreshPlatformSettingsFromSql(true);
    const store = getStore();
    res.json({ payoutContact: getPayoutContactConfig(store) });
  } catch (err) {
    next(err);
  }
});
app.put("/api/admin/payout-link", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const actor = req.authUser;
    if (actor.role !== "ADMIN") {
      return res.status(403).json({ error: "Only the Main Admin can update the Sub-Admin payout link." });
    }
    const rawUrl = String(req.body?.whatsappUrl ?? "").trim();
    const validation = normalizeAndValidateWhatsappUrl(rawUrl);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    const contactName = String(req.body?.contactName ?? "").trim().slice(0, 80);
    const note = String(req.body?.note ?? "").trim().slice(0, 300);
    const updatedAt = (/* @__PURE__ */ new Date()).toISOString();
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
      "ADMIN_PAYOUT_LINK_UPDATED",
      "SETTINGS",
      "sub_admin_payout_link",
      validation.url ? `Updated Sub-Admin WhatsApp payout link to ${validation.url}${contactName ? ` (${contactName})` : ""}` : "Cleared Sub-Admin WhatsApp payout link"
    );
    persistStore();
    res.json({
      ok: true,
      payoutContact: getPayoutContactConfig(store)
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/admin/overview", requireAuth, requireSubAdminOrAdmin, async (req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const actor = req.authUser;
    const isOwner = actor.role === "ADMIN";
    const allowedUserIds = getAllowedUserIdsForOperator(store, actor);
    const { platformPct, agentPct } = getCommissionSplit(store);
    const operatorSa = getSubAdminRecord(store, actor.id);
    const subAdminSalesResetMs = isOwner ? 0 : getSubAdminSalesResetMs(store, actor.id);
    const now = Date.now();
    const dayMs = 864e5;
    const scopedUsers = store.users.filter((u) => allowedUserIds === null || allowedUserIds.has(u.id));
    const scopedCustomers = isOwner ? store.users.filter((u) => u.role === "USER") : store.users.filter((u) => u.referredBySubAdminId === actor.id);
    const scopedDeposits = store.deposits.filter(
      (d) => (allowedUserIds === null || allowedUserIds.has(d.userId)) && (isOwner || Date.parse(d.verifiedAt ?? d.createdAt) >= subAdminSalesResetMs)
    );
    const verifiedDeposits = scopedDeposits.filter((d) => d.status === "VERIFIED");
    const allScopedBets = store.bets.filter(
      (b) => allowedUserIds === null || allowedUserIds.has(b.userId)
    );
    const scopedBets = isOwner ? allScopedBets : allScopedBets.filter((b) => Date.parse(b.createdAt) >= subAdminSalesResetMs);
    const scopedWithdrawals = store.withdrawals.filter(
      (w) => allowedUserIds === null || allowedUserIds.has(w.userId)
    );
    const scopedCommissions = isOwner ? store.commissions : store.commissions.filter(
      (c) => c.subAdminId === actor.id && Date.parse(c.createdAt) >= subAdminSalesResetMs
    );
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
      const payouts = bets2.reduce((s, b) => {
        if (b.status === "WON") return s + b.potentialWinGhs;
        if (b.status === "CASHED_OUT") return s + (b.cashedOutAmountGhs ?? 0);
        return s;
      }, 0);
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
      payoutContact: getPayoutContactConfig(store),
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
app.get("/api/admin/wallet-credits", requireAuth, requireMainAdminFinancial, async (req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const userById = new Map(store.users.map((u) => [u.id, u]));
    const credits = store.transactions.filter((t) => t.type === "ADMIN_ADJUSTMENT" || t.type === "PROMOTIONAL_CREDIT" || t.type === "REVERSAL").sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 150).map((t) => {
      const target = userById.get(t.userId);
      const meta = t.metadata ?? {};
      return {
        id: t.id,
        reference: t.reference,
        userId: t.userId,
        type: t.type,
        direction: t.direction ?? (t.balanceAfterGhs >= t.balanceBeforeGhs ? "CREDIT" : "DEBIT"),
        action: typeof meta.action === "string" ? meta.action : "ADD",
        targetName: target?.fullName ?? String(meta.targetName ?? "Unknown"),
        targetEmail: target?.email ?? t.userEmail ?? String(meta.targetEmail ?? ""),
        targetAccountId: target?.accountId ?? String(meta.targetAccountId ?? ""),
        targetRole: target?.role ?? String(meta.targetRole ?? "USER"),
        amountGhs: t.amountGhs,
        balanceBeforeGhs: t.balanceBeforeGhs,
        balanceAfterGhs: t.balanceAfterGhs,
        description: t.description,
        note: typeof meta.reason === "string" ? meta.reason : typeof meta.note === "string" ? meta.note : "",
        creditedByEmail: typeof meta.adminEmail === "string" ? meta.adminEmail : typeof meta.creditedByEmail === "string" ? meta.creditedByEmail : "",
        creditedByName: typeof meta.adminName === "string" ? meta.adminName : typeof meta.creditedByName === "string" ? meta.creditedByName : "",
        selfCredit: Boolean(meta.selfCredit),
        createdAt: t.createdAt
      };
    });
    const totalCreditedGhs = Math.round(
      credits.filter((item) => item.direction === "CREDIT").reduce((sum, item) => sum + (Number.isFinite(item.amountGhs) ? item.amountGhs : 0), 0) * 100
    ) / 100;
    res.json({
      credits,
      summary: {
        totalCreditsCount: credits.length,
        totalCreditedGhs
      },
      ownerWallet: getOrCreateWallet(store, req.authUser.id)
    });
  } catch (err) {
    next(err);
  }
});
app.post("/api/admin/wallet-credits", requireAuth, requireMainAdminFinancial, paymentLimiter, async (req, res, next) => {
  try {
    const store = await refreshAdminStoreFromSql();
    const actor = req.authUser;
    const targetUserId = String(req.body?.targetUserId ?? "").trim();
    const amountRaw = Number(req.body?.amountGhs);
    const amountGhs = Math.round(amountRaw * 100) / 100;
    const note = String(req.body?.note ?? "").trim().slice(0, 240) || "Main Admin manual wallet credit";
    const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim();
    if (!targetUserId) {
      return res.status(400).json({ error: "Please select an account to credit." });
    }
    if (!Number.isFinite(amountRaw) || amountGhs < 0.5 || amountGhs > 5e5) {
      return res.status(400).json({
        error: "Enter a valid credit amount between GHS 0.50 and GHS 500,000.00."
      });
    }
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 120) {
      return res.status(400).json({ error: "Missing valid idempotency key." });
    }
    const target = store.users.find((u) => u.id === targetUserId);
    if (!target) {
      return res.status(404).json({ error: "Selected account was not found." });
    }
    const result = await adjustWalletAtomicallyToSql({
      action: "ADD",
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
      idempotencyKey: `admin_credit_${idempotencyKey}`
    });
    if (!result.ok || !result.wallet) {
      return res.status(400).json({ error: result.error || "Unable to credit wallet balance." });
    }
    if (!result.duplicate) {
      const txRef = result.tx?.reference ?? "MANUAL";
      pushNotification(store, {
        userId: target.id,
        category: "DEPOSIT",
        title: "Wallet Balance Credited",
        message: `GHS ${amountGhs.toFixed(2)} has been added to your STRIKEBET wallet (${note}). New balance: GHS ${result.newBalanceGhs.toFixed(2)} \xB7 Ref ${txRef}.`
      });
      await persistAuditLogToSql(
        store,
        actor,
        "ADMIN_MANUAL_BALANCE_CREDIT",
        "WALLET",
        target.id,
        `Credited GHS ${amountGhs.toFixed(2)} to ${target.email} (${target.role}) \xB7 GHS ${result.previousBalanceGhs.toFixed(2)} -> GHS ${result.newBalanceGhs.toFixed(2)} \xB7 Ref ${txRef} \xB7 Reason: ${note}`
      );
      persistStore();
    }
    return res.status(result.duplicate ? 200 : 201).json({
      duplicate: result.duplicate,
      transaction: result.tx,
      wallet: result.wallet,
      targetUser: {
        ...sanitizeUser(target),
        wallet: result.wallet
      }
    });
  } catch (err) {
    next(err);
  }
});
app.get(
  "/api/admin/wallet-control/accounts",
  requireAuth,
  requireMainAdminFinancial,
  async (req, res, next) => {
    try {
      const store = await refreshAdminStoreFromSql();
      const query = String(req.query?.email ?? req.query?.q ?? "").trim().toLowerCase();
      const roleFilter = String(req.query?.role ?? "ALL").trim().toUpperCase();
      const walletByUserId = new Map(store.wallets.map((w) => [w.userId, w]));
      const accounts = store.users.filter((u) => {
        if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
        if (!query) return true;
        return u.email.toLowerCase().includes(query) || u.fullName.toLowerCase().includes(query) || u.accountId.toLowerCase().includes(query) || u.phone.toLowerCase().includes(query);
      }).map((u) => {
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
          createdAt: u.createdAt
        };
      }).sort((a, b) => b.availableBalanceGhs - a.availableBalanceGhs);
      const userById = new Map(store.users.map((u) => [u.id, u]));
      const recentAdjustments = store.transactions.filter((t) => t.type === "ADMIN_ADJUSTMENT" || t.type === "PROMOTIONAL_CREDIT" || t.type === "REVERSAL").sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 100).map((t) => {
        const target = userById.get(t.userId);
        const meta = t.metadata ?? {};
        return {
          id: t.id,
          reference: t.reference,
          userId: t.userId,
          userEmail: t.userEmail ?? target?.email ?? String(meta.targetEmail ?? ""),
          targetName: target?.fullName ?? String(meta.targetName ?? "Unknown"),
          targetRole: target?.role ?? String(meta.targetRole ?? "USER"),
          type: t.type,
          action: typeof meta.action === "string" ? meta.action : t.type,
          direction: t.direction ?? (t.balanceAfterGhs >= t.balanceBeforeGhs ? "CREDIT" : "DEBIT"),
          status: t.status ?? "COMPLETED",
          amountGhs: t.amountGhs,
          balanceBeforeGhs: t.balanceBeforeGhs,
          balanceAfterGhs: t.balanceAfterGhs,
          reason: typeof meta.reason === "string" ? meta.reason : typeof meta.note === "string" ? meta.note : t.description,
          adminId: t.adminId ?? (typeof meta.adminUserId === "string" ? meta.adminUserId : null),
          adminEmail: typeof meta.adminEmail === "string" ? meta.adminEmail : typeof meta.creditedByEmail === "string" ? meta.creditedByEmail : "",
          relatedBetId: t.relatedBetId ?? null,
          description: t.description,
          createdAt: t.createdAt
        };
      });
      res.json({
        accounts,
        recentAdjustments,
        totalMatchingAccounts: accounts.length
      });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/wallet-control/adjust",
  requireAuth,
  requireMainAdminFinancial,
  paymentLimiter,
  async (req, res, next) => {
    try {
      const store = await refreshAdminStoreFromSql();
      const actor = req.authUser;
      const rawAction = String(req.body?.action ?? "").trim().toUpperCase();
      const allowedActions = [
        "CLEAR",
        "ADD",
        "DEDUCT",
        "SET",
        "PROMOTIONAL_CREDIT",
        "REVERSAL"
      ];
      if (!allowedActions.includes(rawAction)) {
        return res.status(400).json({
          error: "Invalid balance action. Supported actions: CLEAR, ADD, DEDUCT, SET, PROMOTIONAL_CREDIT, REVERSAL."
        });
      }
      const action = rawAction;
      if (req.body?.confirmed !== true) {
        return res.status(400).json({
          error: "Explicit confirmation (confirmed: true) is required before modifying any wallet balance."
        });
      }
      const reason = String(req.body?.reason ?? "").trim();
      if (reason.length < 5 || reason.length > 300) {
        return res.status(400).json({
          error: "A mandatory audit reason (5\u2013300 characters) is required for all balance modifications."
        });
      }
      const idempotencyKey = String(req.body?.idempotencyKey ?? "").trim();
      if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 140) {
        return res.status(400).json({ error: "Missing valid idempotency key." });
      }
      const targetUserId = String(req.body?.targetUserId ?? "").trim();
      const targetEmail = String(req.body?.targetEmail ?? "").trim().toLowerCase();
      const target = targetUserId ? store.users.find((u) => u.id === targetUserId) : targetEmail ? store.users.find((u) => u.email.trim().toLowerCase() === targetEmail) : void 0;
      if (!target) {
        return res.status(404).json({ error: "Target account not found." });
      }
      const amountGhs = req.body?.amountGhs !== void 0 && req.body?.amountGhs !== null && req.body?.amountGhs !== "" ? Number(req.body.amountGhs) : void 0;
      const targetBalanceGhs = req.body?.targetBalanceGhs !== void 0 && req.body?.targetBalanceGhs !== null && req.body?.targetBalanceGhs !== "" ? Number(req.body.targetBalanceGhs) : void 0;
      const reversalDirection = req.body?.reversalDirection === "CREDIT" ? "CREDIT" : req.body?.reversalDirection === "DEBIT" ? "DEBIT" : void 0;
      const relatedBetId = req.body?.relatedBetId ? String(req.body.relatedBetId).trim() : null;
      if (action === "SET" && targetBalanceGhs !== void 0 && targetBalanceGhs < 0) {
        void raiseFinancialSecurityAlert(store, {
          alertType: "NEGATIVE_BALANCE_ATTEMPT",
          severity: "HIGH",
          userId: target.id,
          userEmail: target.email,
          actorUserId: actor.id,
          actorEmail: actor.email,
          title: "Negative Wallet Balance Set Attempt Blocked",
          details: `${actor.email} attempted to set ${target.email} balance to negative GHS ${targetBalanceGhs}.`,
          metadata: { targetEmail: target.email, attemptedBalance: targetBalanceGhs }
        });
        return res.status(400).json({ error: "Target wallet balance cannot be negative." });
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
        idempotencyKey: `wctrl:${idempotencyKey}`
      });
      if (!result.ok) {
        if (result.code === "INSUFFICIENT_BALANCE" || result.code === "NEGATIVE_BALANCE") {
          void raiseFinancialSecurityAlert(store, {
            alertType: "NEGATIVE_BALANCE_ATTEMPT",
            severity: "MEDIUM",
            userId: target.id,
            userEmail: target.email,
            actorUserId: actor.id,
            actorEmail: actor.email,
            title: "Wallet Adjustment Would Cause Negative Balance",
            details: `${actor.email} attempted ${action} on ${target.email}: ${result.error}`,
            metadata: { action, amountGhs, targetBalanceGhs, previousBalanceGhs: result.previousBalanceGhs }
          });
        }
        return res.status(400).json({
          code: result.code ?? "ADJUSTMENT_REJECTED",
          error: result.error || "Wallet balance adjustment rejected.",
          previousBalanceGhs: result.previousBalanceGhs,
          wallet: result.wallet
        });
      }
      if (!result.duplicate) {
        const ref = result.tx?.reference ?? "ADJ";
        if (action === "CLEAR" || action === "SET" || Math.abs(result.deltaGhs) >= 5e3) {
          void raiseFinancialSecurityAlert(store, {
            alertType: "UNUSUAL_WALLET_CHANGE",
            severity: action === "CLEAR" || Math.abs(result.deltaGhs) >= 1e4 ? "HIGH" : "MEDIUM",
            userId: target.id,
            userEmail: target.email,
            actorUserId: actor.id,
            actorEmail: actor.email,
            relatedEntityId: result.tx?.id ?? target.id,
            title: `Major Admin Wallet Adjustment (${action})`,
            details: `${actor.email} executed ${action} on ${target.email} (${target.role}): GHS ${result.previousBalanceGhs.toFixed(2)} -> GHS ${result.newBalanceGhs.toFixed(2)} (Delta ${result.deltaGhs >= 0 ? "+" : ""}GHS ${result.deltaGhs.toFixed(2)}) \xB7 Ref ${ref} \xB7 Reason: ${reason}`,
            metadata: {
              action,
              reference: ref,
              previousBalanceGhs: result.previousBalanceGhs,
              newBalanceGhs: result.newBalanceGhs,
              deltaGhs: result.deltaGhs,
              reason
            }
          });
        }
        pushNotification(store, {
          userId: target.id,
          category: "ADMIN",
          title: action === "CLEAR" ? "Wallet Balance Cleared by Main Admin" : action === "PROMOTIONAL_CREDIT" ? "Promotional Credit Added" : "Wallet Balance Adjusted",
          message: `Your STRIKEBET wallet balance changed from GHS ${result.previousBalanceGhs.toFixed(2)} to GHS ${result.newBalanceGhs.toFixed(2)} (${action}: ${reason}) \xB7 Ref ${ref}.`
        });
        await persistAuditLogToSql(
          store,
          actor,
          `ADMIN_WALLET_${action}`,
          "WALLET",
          target.id,
          `${action} on ${target.email} (${target.role}) \xB7 GHS ${result.previousBalanceGhs.toFixed(2)} -> GHS ${result.newBalanceGhs.toFixed(2)} (Delta ${result.deltaGhs >= 0 ? "+" : ""}GHS ${result.deltaGhs.toFixed(2)}) \xB7 Ref ${ref} \xB7 Reason: ${reason}`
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
          wallet: result.wallet
        }
      });
    } catch (err) {
      next(err);
    }
  }
);
app.get(
  "/api/admin/financial/reconciliation",
  requireAuth,
  requireMainAdminFinancial,
  async (req, res, next) => {
    try {
      const [store, sqlSummary, alerts] = await Promise.all([
        refreshAdminStoreFromSql(),
        getFinancialReconciliationFromSql(),
        refreshSecurityAlertsFromSql(200)
      ]);
      const userById = new Map(store.users.map((u) => [u.id, u]));
      let summary = sqlSummary;
      if (!summary) {
        const sumWalletByRole = (role) => Math.round(
          store.wallets.filter((w) => userById.get(w.userId)?.role === role).reduce((acc, w) => acc + w.availableBalance + w.pendingBalance, 0) * 100
        ) / 100;
        const sumTx = (types, dir) => Math.round(
          store.transactions.filter((t) => types.includes(t.type) && (!dir || t.direction === dir)).reduce((acc, t) => acc + t.amountGhs, 0) * 100
        ) / 100;
        const pendingDeps = store.deposits.filter((d) => d.status === "INITIATED");
        const failedDeps = store.deposits.filter((d) => d.status === "FAILED");
        const pendingWds = store.withdrawals.filter((w) => w.status === "PENDING_REVIEW");
        const adjCredit = sumTx(["ADMIN_ADJUSTMENT"], "CREDIT");
        const adjDebit = sumTx(["ADMIN_ADJUSTMENT"], "DEBIT");
        summary = {
          totalUserWalletLiabilitiesGhs: sumWalletByRole("USER"),
          totalSubAdminWalletLiabilitiesGhs: sumWalletByRole("SUB_ADMIN"),
          totalAdminWalletBalancesGhs: sumWalletByRole("ADMIN"),
          totalPendingEscrowGhs: Math.round(store.wallets.reduce((acc, w) => acc + w.pendingBalance, 0) * 100) / 100,
          totalDepositsGhs: sumTx(["DEPOSIT"]),
          totalWithdrawalsGhs: sumTx(["WITHDRAWAL_PAID"]),
          totalStakesGhs: sumTx(["BET_STAKE"]),
          totalWinningPayoutsGhs: sumTx(["BET_WIN"]),
          totalCashoutPayoutsGhs: sumTx(["BET_CASHOUT"]),
          totalVoidRefundsGhs: sumTx(["BET_REFUND"]),
          totalAdminAdjustmentsCreditGhs: adjCredit,
          totalAdminAdjustmentsDebitGhs: adjDebit,
          totalAdminAdjustmentsNetGhs: Math.round((adjCredit - adjDebit) * 100) / 100,
          totalPromotionalCreditsGhs: sumTx(["PROMOTIONAL_CREDIT"]),
          totalReversalsGhs: sumTx(["REVERSAL"]),
          pendingTransactionsCount: pendingDeps.length + pendingWds.length,
          pendingTransactionsGhs: Math.round(
            (pendingDeps.reduce((a, d) => a + d.amountGhs, 0) + pendingWds.reduce((a, w) => a + w.amountGhs, 0)) * 100
          ) / 100,
          failedTransactionsCount: failedDeps.length,
          failedTransactionsGhs: Math.round(failedDeps.reduce((a, d) => a + d.amountGhs, 0) * 100) / 100,
          unreconciledTransactionsCount: 0,
          unreconciledTransactionsGhs: 0,
          openSecurityAlertsCount: alerts.filter((a) => a.status === "OPEN").length
        };
      }
      const txTypeFilter = String(req.query?.type ?? "ALL").trim().toUpperCase();
      const txSearch = String(req.query?.q ?? "").trim().toLowerCase();
      const ledgerEntries = store.transactions.filter((t) => {
        if (txTypeFilter !== "ALL" && t.type !== txTypeFilter) return false;
        if (!txSearch) return true;
        const u = userById.get(t.userId);
        return t.reference.toLowerCase().includes(txSearch) || (t.userEmail ?? u?.email ?? "").toLowerCase().includes(txSearch) || t.description.toLowerCase().includes(txSearch) || (t.relatedBetId ?? "").toLowerCase().includes(txSearch);
      }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 150).map((t) => {
        const u = userById.get(t.userId);
        const adminUser = t.adminId ? userById.get(t.adminId) : null;
        return {
          ...t,
          userEmail: t.userEmail ?? u?.email ?? "Unknown",
          userRole: u?.role ?? "USER",
          status: t.status ?? "COMPLETED",
          direction: t.direction ?? (t.balanceAfterGhs < t.balanceBeforeGhs || t.type === "BET_STAKE" || t.type === "WITHDRAWAL_HOLD" || t.type === "WITHDRAWAL_PAID" ? "DEBIT" : "CREDIT"),
          adminEmail: adminUser?.email ?? (t.metadata?.adminEmail ?? null)
        };
      });
      const financialAuditLogs = store.auditLogs.filter(
        (a) => /WALLET|BET_SETTLED|BET_MANUAL|WITHDRAWAL|DEPOSIT|SECURITY_ALERT|REVERSAL|CASHOUT/i.test(
          a.action
        )
      ).slice(0, 100);
      res.json({
        summary,
        ledgerEntries,
        securityAlerts: alerts,
        financialAuditLogs,
        pendingDepositsCount: store.deposits.filter((d) => d.status === "INITIATED").length,
        failedDepositsCount: store.deposits.filter((d) => d.status === "FAILED").length,
        pendingWithdrawalsCount: store.withdrawals.filter((w) => w.status === "PENDING_REVIEW").length
      });
    } catch (err) {
      next(err);
    }
  }
);
app.get(
  "/api/admin/security-alerts",
  requireAuth,
  requireMainAdminFinancial,
  async (_req, res, next) => {
    try {
      const alerts = await refreshSecurityAlertsFromSql(200);
      res.json({
        alerts,
        openCount: alerts.filter((a) => a.status === "OPEN").length
      });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/security-alerts/:id/resolve",
  requireAuth,
  requireMainAdminFinancial,
  async (req, res, next) => {
    try {
      const store = getStore();
      const actor = req.authUser;
      const resolved = await resolveSecurityAlertInSql(String(req.params.id), actor.email);
      if (!resolved) {
        return res.status(404).json({ error: "Security alert not found." });
      }
      await persistAuditLogToSql(
        store,
        actor,
        "SECURITY_ALERT_RESOLVED",
        "SECURITY_ALERT",
        resolved.id,
        `Resolved ${resolved.alertType} alert (${resolved.title})`
      );
      res.json({ alert: resolved });
    } catch (err) {
      next(err);
    }
  }
);
app.post("/api/admin/reset-dashboards", requireAuth, requireAdmin, paymentLimiter, async (req, res, next) => {
  try {
    const actor = req.authUser;
    if (actor.role !== "ADMIN") {
      return res.status(403).json({ error: "Only the Main Admin can reset dashboards." });
    }
    const confirmText = String(req.body?.confirmText ?? "").trim().toUpperCase();
    if (confirmText !== "RESET") {
      return res.status(400).json({
        error: "Confirmation required. Type RESET to confirm clearing dashboards to 0."
      });
    }
    const rawScope = String(req.body?.scope ?? "ALL").toUpperCase();
    const scope = rawScope === "SUB_ADMIN" ? "SUB_ADMIN" : "ALL";
    const subAdminId = scope === "SUB_ADMIN" ? String(req.body?.subAdminId ?? "").trim() : void 0;
    const isAll = scope === "ALL";
    const clearBetsAndBookings = isAll ? req.body?.clearBetsAndBookings !== false : false;
    const clearFinancialsAndCommissions = isAll ? req.body?.clearFinancialsAndCommissions !== false : true;
    const resetWallets = isAll ? req.body?.resetWallets !== false : false;
    const clearLogsAndSupport = isAll ? req.body?.clearLogsAndSupport !== false : false;
    const clearNonAdminCustomers = isAll ? req.body?.clearNonAdminCustomers === true : false;
    if (isAll && !clearBetsAndBookings && !clearFinancialsAndCommissions && !resetWallets && !clearLogsAndSupport && !clearNonAdminCustomers) {
      return res.status(400).json({
        error: "Select at least one dashboard category to clear."
      });
    }
    const store = await refreshAdminStoreFromSql();
    await refreshBookingCodesFromSql();
    let targetSubAdminLabel = "All Dashboards (Main Admin + All Sub-Admins)";
    let scopedUserIds = [];
    const nowIso = (/* @__PURE__ */ new Date()).toISOString();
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
      salesClearedGhs: 0
    };
    if (!isAll) {
      if (!subAdminId) {
        return res.status(400).json({ error: "Please select a Sub-Admin dashboard to clear." });
      }
      const saUser = store.users.find((u) => u.id === subAdminId && u.role === "SUB_ADMIN");
      const saRec = store.subAdmins.find((s) => s.userId === subAdminId);
      if (!saUser && !saRec) {
        return res.status(404).json({ error: "Selected Sub-Admin account not found." });
      }
      targetSubAdminLabel = saUser ? `${saUser.fullName} (${saUser.email})` : `Sub-Admin ${subAdminId}`;
      const prevResetMs = getSubAdminSalesResetMs(store, subAdminId);
      const referredIds = new Set(
        store.users.filter((u) => u.referredBySubAdminId === subAdminId).map((u) => u.id)
      );
      const priorDepositSales = store.deposits.filter(
        (d) => d.status === "VERIFIED" && referredIds.has(d.userId) && Date.parse(d.verifiedAt ?? d.createdAt) >= prevResetMs
      ).reduce((s, d) => s + d.amountGhs, 0);
      const priorBetSales = store.bets.filter(
        (b) => (b.subAdminId === subAdminId || referredIds.has(b.userId)) && Date.parse(b.createdAt) >= prevResetMs
      ).reduce((s, b) => s + b.stakeGhs, 0);
      cleared.salesClearedGhs = Math.round(Math.max(priorDepositSales, priorBetSales) * 100) / 100;
      const beforeComms = store.commissions.length;
      store.commissions = store.commissions.filter((c) => c.subAdminId !== subAdminId);
      cleared.commissions = beforeComms - store.commissions.length;
      store.settings.subAdminSalesResetAt = {
        ...store.settings.subAdminSalesResetAt ?? {},
        [subAdminId]: nowIso
      };
      const auditEntry2 = {
        id: generateId("aud"),
        actorUserId: actor.id,
        actorEmail: actor.email,
        action: "SUB_ADMIN_SALES_CLEARED",
        targetType: "SUB_ADMIN",
        targetId: subAdminId,
        details: `Cleared sales for ${targetSubAdminLabel} back to GHS 0.00 (previous sales: GHS ${cleared.salesClearedGhs.toFixed(2)}, commissions cleared: ${cleared.commissions}). All user bet history (won, running, lost, void) preserved intact.`,
        createdAt: nowIso
      };
      store.auditLogs.unshift(auditEntry2);
      if (isDatabaseConfigured()) {
        await resetDashboardsInSql({
          scope: "SUB_ADMIN",
          subAdminId,
          scopedUserIds: [],
          clearBetsAndBookings: false,
          clearFinancialsAndCommissions: true,
          resetWallets: false,
          clearLogsAndSupport: false,
          clearNonAdminCustomers: false,
          salesOnly: true,
          updatedSettings: store.settings,
          auditEntry: auditEntry2
        });
      } else {
        persistStore();
      }
      const ownerWallet2 = getOrCreateWallet(store, actor.id);
      return res.json({
        ok: true,
        scope: "SUB_ADMIN",
        salesOnly: true,
        salesResetAt: nowIso,
        subAdminId,
        targetLabel: targetSubAdminLabel,
        cleared,
        ownerWallet: ownerWallet2,
        message: `Sales for ${targetSubAdminLabel} have been cleared to \u20B50.00 so they can start fresh. All user bet history (won, running, lost, and void tickets) remains intact.`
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
      const removedCustomerIds = /* @__PURE__ */ new Set();
      for (const u of store.users) {
        if (u.role !== "USER") continue;
        removedCustomerIds.add(u.id);
      }
      if (removedCustomerIds.size > 0) {
        store.users = store.users.filter((u) => !removedCustomerIds.has(u.id));
        store.wallets = store.wallets.filter((w) => !removedCustomerIds.has(w.userId));
        cleared.customersRemoved = removedCustomerIds.size;
      }
    }
    const auditEntry = {
      id: generateId("aud"),
      actorUserId: actor.id,
      actorEmail: actor.email,
      action: "DASHBOARDS_RESET_ALL",
      targetType: "SYSTEM",
      targetId: "ALL_DASHBOARDS",
      details: `Cleared & refreshed ${targetSubAdminLabel} back to 0 (bets: ${cleared.bets}, deposits: ${cleared.deposits}, withdrawals: ${cleared.withdrawals}, commissions: ${cleared.commissions}, wallets reset: ${cleared.walletsReset}, tickets: ${cleared.supportTickets}, customers removed: ${cleared.customersRemoved})`,
      createdAt: nowIso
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
        auditEntry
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
      message: "All Main Admin and Sub-Admin dashboards have been cleared and refreshed to 0."
    });
  } catch (err) {
    next(err);
  }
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
app.post(
  "/api/admin/withdrawals/:id/decision",
  requireAuth,
  requireMainAdminFinancial,
  async (req, res, next) => {
    try {
      const store = await refreshAdminStoreFromSql();
      const withdrawal = store.withdrawals.find((w) => w.id === req.params.id);
      if (!withdrawal) return res.status(404).json({ error: "Withdrawal not found." });
      if (withdrawal.status !== "PENDING_REVIEW") {
        return res.status(409).json({ error: "Withdrawal has already been reviewed." });
      }
      const decision = req.body?.decision === "REJECT" ? "REJECT" : "APPROVE";
      const note = String(req.body?.note ?? "").trim();
      const targetUser = store.users.find((u) => u.id === withdrawal.userId);
      const atomicRes = await decideWithdrawalAtomicallyToSql({
        withdrawal,
        decision,
        userEmail: targetUser?.email ?? "",
        adminId: req.authUser.id,
        adminEmail: req.authUser.email,
        note: note || null
      });
      if (atomicRes.alreadyReviewed) {
        return res.status(409).json({ error: "Withdrawal has already been reviewed." });
      }
      withdrawal.reviewedBy = req.authUser.email;
      withdrawal.reviewNote = note || null;
      withdrawal.reviewedAt = (/* @__PURE__ */ new Date()).toISOString();
      withdrawal.status = decision === "APPROVE" ? "PAID" : "REJECTED";
      pushNotification(store, {
        userId: withdrawal.userId,
        category: "WITHDRAWAL",
        title: decision === "APPROVE" ? "Withdrawal Approved" : "Withdrawal Rejected",
        message: decision === "APPROVE" ? `${withdrawal.reference} for GHS ${withdrawal.amountGhs.toFixed(2)} has been approved.` : `${withdrawal.reference} was rejected${note ? `: ${note}` : ""}. GHS ${withdrawal.amountGhs.toFixed(2)} returned to your wallet.`
      });
      await persistAuditLogToSql(
        store,
        req.authUser,
        `WITHDRAWAL_${decision}`,
        "WITHDRAWAL",
        withdrawal.id,
        `${withdrawal.reference} \xB7 GHS ${withdrawal.amountGhs.toFixed(2)}${note ? ` \xB7 ${note}` : ""}`
      );
      persistStore();
      res.json({
        withdrawal,
        wallet: atomicRes.wallet ?? getOrCreateWallet(store, withdrawal.userId),
        transaction: atomicRes.tx
      });
    } catch (err) {
      next(err);
    }
  }
);
function requireAuthorizedRestrictionAdmin(req, res, next) {
  const actor = req.authUser;
  if (!actor || actor.role !== "ADMIN" && actor.role !== "SUB_ADMIN") {
    return res.status(403).json({
      error: "Authorized administrator or sub-admin access is required."
    });
  }
  if (actor.status !== "ACTIVE") {
    return res.status(403).json({
      error: "Your administrative account is not active."
    });
  }
  if (actor.role === "SUB_ADMIN") {
    const store = getStore();
    const sa = getSubAdminRecord(store, actor.id);
    if (!sa || sa.status !== "ACTIVE") {
      return res.status(403).json({
        error: "Your sub-admin account is suspended or inactive."
      });
    }
  }
  next();
}
function canManageCustomerForRestriction(actor, target) {
  if (target.role === "ADMIN") return false;
  if (actor.role === "ADMIN") return true;
  if (actor.role === "SUB_ADMIN") {
    return target.role === "USER" && target.referredBySubAdminId === actor.id;
  }
  return false;
}
function canModifyExistingRestriction(actor, existing) {
  if (actor.role === "ADMIN") return true;
  if (!existing || existing.status !== "RESTRICTED") return true;
  return existing.restrictedByUserId === actor.id;
}
function parseRestrictionType(value) {
  return String(value ?? "").toUpperCase() === "TEMPORARY" ? "TEMPORARY" : "MANUAL_REVIEW";
}
var MAIN_ADMIN_ASSIGNED_SCOPE_KEY = "MAIN_ADMIN_DIRECT";
function getAdminAssignedScopeKey(actor) {
  return actor.role === "ADMIN" ? MAIN_ADMIN_ASSIGNED_SCOPE_KEY : actor.id;
}
function getAssignedUsersForAdmin(store, actor) {
  if (actor.role === "SUB_ADMIN") {
    return store.users.filter((u) => u.role === "USER" && u.referredBySubAdminId === actor.id);
  }
  if (actor.role === "ADMIN") {
    return store.users.filter(
      (u) => u.role === "USER" && (!u.referredBySubAdminId || u.referredBySubAdminId === actor.id)
    );
  }
  return [];
}
function getAssignedGroupPolicyForUserFromStore(store, user) {
  if (user.role !== "USER") return null;
  const policies = store.settings.assignedGroupWithdrawalRestrictions;
  if (!policies) return null;
  const scopeKey = user.referredBySubAdminId ? user.referredBySubAdminId : MAIN_ADMIN_ASSIGNED_SCOPE_KEY;
  const policy = policies[scopeKey];
  if (!policy || !policy.active) return null;
  return policy;
}
async function getEffectiveWithdrawalRestrictionForUser(user) {
  if (user.role === "ADMIN") return null;
  const [individual] = await Promise.all([
    getWithdrawalRestrictionForUser(user.id),
    refreshPlatformSettingsFromSql(true).catch(() => null)
  ]);
  if (individual && individual.status === "RESTRICTED") {
    return {
      status: "RESTRICTED",
      restrictionType: individual.restrictionType,
      reason: individual.reason,
      disclaimerMessage: individual.disclaimerMessage,
      restrictedAt: individual.restrictedAt,
      updatedAt: individual.updatedAt,
      source: "INDIVIDUAL"
    };
  }
  const store = getStore();
  const groupPolicy = getAssignedGroupPolicyForUserFromStore(store, user);
  if (groupPolicy && groupPolicy.active) {
    return {
      status: "RESTRICTED",
      restrictionType: groupPolicy.restrictionType,
      reason: groupPolicy.reason,
      disclaimerMessage: groupPolicy.disclaimerMessage,
      restrictedAt: groupPolicy.restrictedAt,
      updatedAt: groupPolicy.updatedAt,
      source: "ASSIGNED_ADMIN_GROUP"
    };
  }
  return null;
}
app.get(
  "/api/admin/withdrawal-restrictions/assigned-group",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      const [store] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshPlatformSettingsFromSql(true)
      ]);
      const actor = req.authUser;
      const scopeKey = getAdminAssignedScopeKey(actor);
      const assignedUsers = getAssignedUsersForAdmin(store, actor);
      const policy = store.settings.assignedGroupWithdrawalRestrictions?.[scopeKey] ?? null;
      res.json({
        scopeKey,
        scopeLabel: actor.role === "ADMIN" ? "Direct Main Admin Users Only (Excludes Sub-Admin Networks)" : "Users Assigned to Your Sub-Admin Account Only",
        assignedUsersCount: assignedUsers.length,
        assignedUsersPreview: assignedUsers.slice(0, 8).map((u) => ({
          id: u.id,
          accountId: u.accountId,
          fullName: u.fullName,
          email: u.email
        })),
        policy
      });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/withdrawal-restrictions/assigned-group/restrict",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const [store] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshPlatformSettingsFromSql(true)
      ]);
      const actor = req.authUser;
      const scopeKey = getAdminAssignedScopeKey(actor);
      const assignedUsers = getAssignedUsersForAdmin(store, actor);
      const reason = String(req.body?.reason ?? "Assigned Network Withdrawal Review").trim();
      const disclaimerMessage = String(req.body?.disclaimerMessage ?? "").trim();
      const restrictionType = parseRestrictionType(req.body?.restrictionType);
      if (reason.length < 3 || reason.length > 200) {
        return res.status(400).json({
          error: "Please enter a clear restriction reason (3 to 200 characters)."
        });
      }
      if (disclaimerMessage.length < 10 || disclaimerMessage.length > 2e3) {
        return res.status(400).json({
          error: "Please enter a message for your assigned users to see on the withdrawal page (10 to 2,000 characters)."
        });
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const existingMap = { ...store.settings.assignedGroupWithdrawalRestrictions ?? {} };
      const existing = existingMap[scopeKey] ?? null;
      const isUpdate = Boolean(existing?.active);
      const nextPolicy = {
        scopeKey,
        adminUserId: actor.id,
        adminEmail: actor.email,
        adminRole: actor.role === "ADMIN" ? "ADMIN" : "SUB_ADMIN",
        active: true,
        restrictionType,
        reason,
        disclaimerMessage,
        restrictedAt: isUpdate && existing?.restrictedAt ? existing.restrictedAt : now,
        updatedAt: now,
        restoredAt: null,
        resolutionNote: null
      };
      existingMap[scopeKey] = nextPolicy;
      await persistSettingsToSql({
        ...store.settings,
        assignedGroupWithdrawalRestrictions: existingMap
      });
      for (const u of assignedUsers) {
        pushNotification(store, {
          userId: u.id,
          category: "WITHDRAWAL",
          title: "Withdrawal Access Notice",
          message: disclaimerMessage
        });
      }
      await persistAuditLogToSql(
        store,
        actor,
        isUpdate ? "ASSIGNED_USERS_WITHDRAWALS_MESSAGE_UPDATED" : "ASSIGNED_USERS_WITHDRAWALS_RESTRICTED",
        "WITHDRAWAL_RESTRICTION",
        scopeKey,
        `${actor.email} (${actor.role}) ${isUpdate ? "updated withdrawal notice for" : "restricted withdrawals for"} ${assignedUsers.length} assigned user(s) only (Scope: ${scopeKey} \xB7 Reason: ${reason}).`
      );
      persistStore();
      res.json({
        ok: true,
        policy: nextPolicy,
        affectedUsersCount: assignedUsers.length,
        message: isUpdate ? `Published withdrawal message updated for your ${assignedUsers.length} assigned user${assignedUsers.length === 1 ? "" : "s"} only.` : `Withdrawals restricted for your ${assignedUsers.length} assigned user${assignedUsers.length === 1 ? "" : "s"} only. Your published message is now live on their withdrawal page.`
      });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/withdrawal-restrictions/assigned-group/restore",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const [store] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshPlatformSettingsFromSql(true)
      ]);
      const actor = req.authUser;
      const scopeKey = getAdminAssignedScopeKey(actor);
      const assignedUsers = getAssignedUsersForAdmin(store, actor);
      const existingMap = { ...store.settings.assignedGroupWithdrawalRestrictions ?? {} };
      const existing = existingMap[scopeKey] ?? null;
      if (!existing || !existing.active) {
        return res.status(400).json({
          error: "Withdrawals for your assigned users are already active."
        });
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const resolutionNote = String(req.body?.resolutionNote ?? "").trim().slice(0, 500) || null;
      const nextPolicy = {
        ...existing,
        active: false,
        updatedAt: now,
        restoredAt: now,
        resolutionNote
      };
      existingMap[scopeKey] = nextPolicy;
      await persistSettingsToSql({
        ...store.settings,
        assignedGroupWithdrawalRestrictions: existingMap
      });
      for (const u of assignedUsers) {
        pushNotification(store, {
          userId: u.id,
          category: "WITHDRAWAL",
          title: "Withdrawal Access Restored",
          message: "Your withdrawal functionality has been restored. You may now submit withdrawal requests."
        });
      }
      await persistAuditLogToSql(
        store,
        actor,
        "ASSIGNED_USERS_WITHDRAWALS_RESTORED",
        "WITHDRAWAL_RESTRICTION",
        scopeKey,
        `${actor.email} (${actor.role}) restored withdrawals for ${assignedUsers.length} assigned user(s) only (Scope: ${scopeKey}${resolutionNote ? ` \xB7 Note: ${resolutionNote}` : ""}).`
      );
      persistStore();
      res.json({
        ok: true,
        policy: nextPolicy,
        affectedUsersCount: assignedUsers.length,
        message: `Withdrawal access restored for your ${assignedUsers.length} assigned user${assignedUsers.length === 1 ? "" : "s"} only.`
      });
    } catch (err) {
      next(err);
    }
  }
);
app.get(
  "/api/admin/withdrawal-restrictions/customers",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      const [store, { restrictions }] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshWithdrawalRestrictionsFromSql(),
        refreshPlatformSettingsFromSql(true)
      ]);
      const actor = req.authUser;
      const emailQuery = String(req.query.email ?? req.query.q ?? "").trim().toLowerCase();
      const statusFilter = String(req.query.status ?? "ALL").toUpperCase();
      const restrictionByUserId = /* @__PURE__ */ new Map();
      for (const r of restrictions) {
        restrictionByUserId.set(r.userId, r);
      }
      const eligibleUsers = store.users.filter((u) => canManageCustomerForRestriction(actor, u));
      const actorScopeKey = getAdminAssignedScopeKey(actor);
      const actorAssignedUsers = getAssignedUsersForAdmin(store, actor);
      const actorGroupPolicy = store.settings.assignedGroupWithdrawalRestrictions?.[actorScopeKey] ?? null;
      const customers = eligibleUsers.map((u) => {
        const wallet = getOrCreateWallet(store, u.id);
        const userWithdrawals = store.withdrawals.filter((w) => w.userId === u.id);
        const pendingWithdrawals = userWithdrawals.filter((w) => w.status === "PENDING_REVIEW");
        const individualRestriction = restrictionByUserId.get(u.id) ?? null;
        const groupPolicy = getAssignedGroupPolicyForUserFromStore(store, u);
        const isIndividualRestricted = individualRestriction?.status === "RESTRICTED";
        const isGroupRestricted = Boolean(groupPolicy?.active);
        const withdrawalAccessStatus = isIndividualRestricted || isGroupRestricted ? "RESTRICTED" : "ACTIVE";
        const effectiveRestriction = isIndividualRestricted ? individualRestriction : isGroupRestricted && groupPolicy ? {
          userId: u.id,
          userEmail: u.email,
          userAccountId: u.accountId,
          userFullName: u.fullName,
          status: "RESTRICTED",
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
          source: "ASSIGNED_ADMIN_GROUP"
        } : individualRestriction;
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
          createdAt: u.createdAt
        };
      }).filter((c) => {
        if (statusFilter === "RESTRICTED" && c.withdrawalAccessStatus !== "RESTRICTED") {
          return false;
        }
        if (statusFilter === "ACTIVE" && c.withdrawalAccessStatus !== "ACTIVE") {
          return false;
        }
        if (!emailQuery) return true;
        return c.email.toLowerCase().includes(emailQuery) || c.fullName.toLowerCase().includes(emailQuery) || c.accountId.toLowerCase().includes(emailQuery) || c.id.toLowerCase().includes(emailQuery);
      }).sort((a, b) => {
        if (a.withdrawalAccessStatus !== b.withdrawalAccessStatus) {
          return a.withdrawalAccessStatus === "RESTRICTED" ? -1 : 1;
        }
        return a.email.localeCompare(b.email);
      });
      const restrictedCount = eligibleUsers.filter(
        (u) => restrictionByUserId.get(u.id)?.status === "RESTRICTED" || Boolean(getAssignedGroupPolicyForUserFromStore(store, u)?.active)
      ).length;
      res.json({
        customers,
        assignedGroup: {
          scopeKey: actorScopeKey,
          scopeLabel: actor.role === "ADMIN" ? "Direct Main Admin Users Only (Excludes Sub-Admin Networks)" : "Users Assigned to Your Sub-Admin Account Only",
          assignedUsersCount: actorAssignedUsers.length,
          policy: actorGroupPolicy
        },
        summary: {
          totalManagedCustomers: eligibleUsers.length,
          restrictedCount,
          activeCount: Math.max(0, eligibleUsers.length - restrictedCount),
          scope: actor.role === "ADMIN" ? "PLATFORM_ALL" : "SUB_ADMIN_ASSIGNED"
        }
      });
    } catch (err) {
      next(err);
    }
  }
);
app.get(
  "/api/admin/withdrawal-restrictions/customers/:userId",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      const [store] = await Promise.all([
        refreshAdminStoreFromSql(),
        refreshPlatformSettingsFromSql(true)
      ]);
      const { history } = await refreshWithdrawalRestrictionsFromSql();
      const actor = req.authUser;
      const target = store.users.find((u) => u.id === req.params.userId);
      if (!target) {
        return res.status(404).json({ error: "Customer account not found." });
      }
      if (!canManageCustomerForRestriction(actor, target)) {
        return res.status(403).json({
          error: "You do not have permission to view or manage this customer account."
        });
      }
      const wallet = getOrCreateWallet(store, target.id);
      const individualRestriction = await getWithdrawalRestrictionForUser(target.id);
      const groupPolicy = getAssignedGroupPolicyForUserFromStore(store, target);
      const isIndividualRestricted = individualRestriction?.status === "RESTRICTED";
      const isGroupRestricted = Boolean(groupPolicy?.active);
      const restriction = isIndividualRestricted ? individualRestriction : isGroupRestricted && groupPolicy ? {
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        status: "RESTRICTED",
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
        source: "ASSIGNED_ADMIN_GROUP"
      } : individualRestriction;
      const canModifyGroup = Boolean(groupPolicy?.active) && groupPolicy?.scopeKey === getAdminAssignedScopeKey(actor);
      const userWithdrawals = store.withdrawals.filter((w) => w.userId === target.id).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const pendingWithdrawals = userWithdrawals.filter((w) => w.status === "PENDING_REVIEW");
      const customerHistory = history.filter((h) => h.userId === target.id).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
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
          withdrawalAccessStatus: restriction && restriction.status === "RESTRICTED" ? "RESTRICTED" : "ACTIVE",
          restriction,
          canModifyRestriction: restriction?.source === "ASSIGNED_ADMIN_GROUP" ? canModifyGroup : canModifyExistingRestriction(actor, individualRestriction),
          createdAt: target.createdAt
        },
        wallet,
        withdrawals: userWithdrawals.slice(0, 50),
        pendingWithdrawals,
        history: customerHistory
      });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/withdrawal-restrictions/:userId/restrict",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const store = await refreshAdminStoreFromSql();
      const actor = req.authUser;
      const target = store.users.find((u) => u.id === req.params.userId);
      if (!target) {
        return res.status(404).json({ error: "Customer account not found." });
      }
      if (!canManageCustomerForRestriction(actor, target)) {
        return res.status(403).json({
          error: "Forbidden: This customer is outside your assigned management permissions."
        });
      }
      const existing = await getWithdrawalRestrictionForUser(target.id);
      if (existing && existing.status === "RESTRICTED" && !canModifyExistingRestriction(actor, existing)) {
        return res.status(403).json({
          error: "Forbidden: Only the Main Admin or the administrator who placed this restriction can modify it."
        });
      }
      const reason = String(req.body?.reason ?? "").trim();
      const disclaimerMessage = String(req.body?.disclaimerMessage ?? "").trim();
      const restrictionType = parseRestrictionType(req.body?.restrictionType);
      if (reason.length < 3 || reason.length > 200) {
        return res.status(400).json({
          error: "Please select or enter a clear restriction reason (3 to 200 characters)."
        });
      }
      if (disclaimerMessage.length < 15 || disclaimerMessage.length > 2e3) {
        return res.status(400).json({
          error: "Please enter a custom disclaimer message for the customer (15 to 2,000 characters)."
        });
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const previousStatus = existing?.status === "RESTRICTED" ? "RESTRICTED" : "ACTIVE";
      const isNewRestriction = previousStatus !== "RESTRICTED";
      const nextRecord = {
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        status: "RESTRICTED",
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
        resolutionNote: null
      };
      const historyEntry = {
        id: generateId("wrh"),
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        action: isNewRestriction ? "RESTRICTED" : "DISCLAIMER_UPDATED",
        previousStatus,
        newStatus: "RESTRICTED",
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
        createdAt: now
      };
      await persistWithdrawalRestrictionToSql(nextRecord, historyEntry);
      pushNotification(store, {
        userId: target.id,
        category: "WITHDRAWAL",
        title: "Withdrawal Access Restricted",
        message: disclaimerMessage
      });
      await persistAuditLogToSql(
        store,
        actor,
        isNewRestriction ? "WITHDRAWAL_RESTRICTED" : "WITHDRAWAL_RESTRICTION_UPDATED",
        "WITHDRAWAL_RESTRICTION",
        target.id,
        `${target.email} (${target.accountId}) \xB7 Type: ${restrictionType} \xB7 Reason: ${reason}`
      );
      res.json({
        ok: true,
        restriction: nextRecord,
        historyEntry,
        message: `Withdrawal access restricted for ${target.email}. Customer wallet balance and pending withdrawals remain untouched.`
      });
    } catch (err) {
      next(err);
    }
  }
);
app.put(
  "/api/admin/withdrawal-restrictions/:userId/disclaimer",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const store = await refreshAdminStoreFromSql();
      const actor = req.authUser;
      const target = store.users.find((u) => u.id === req.params.userId);
      if (!target) {
        return res.status(404).json({ error: "Customer account not found." });
      }
      if (!canManageCustomerForRestriction(actor, target)) {
        return res.status(403).json({
          error: "Forbidden: This customer is outside your assigned management permissions."
        });
      }
      const existing = await getWithdrawalRestrictionForUser(target.id);
      if (!existing || existing.status !== "RESTRICTED") {
        return res.status(400).json({
          error: "This customer does not have an active withdrawal restriction to update."
        });
      }
      if (!canModifyExistingRestriction(actor, existing)) {
        return res.status(403).json({
          error: "Forbidden: Only the Main Admin or the administrator who applied this restriction can edit its disclaimer."
        });
      }
      const reason = String(req.body?.reason ?? existing.reason).trim();
      const disclaimerMessage = String(req.body?.disclaimerMessage ?? "").trim();
      const restrictionType = req.body?.restrictionType ? parseRestrictionType(req.body.restrictionType) : existing.restrictionType;
      if (reason.length < 3 || reason.length > 200) {
        return res.status(400).json({
          error: "Restriction reason must be between 3 and 200 characters."
        });
      }
      if (disclaimerMessage.length < 15 || disclaimerMessage.length > 2e3) {
        return res.status(400).json({
          error: "Disclaimer message must be between 15 and 2,000 characters."
        });
      }
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const nextRecord = {
        ...existing,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        reason,
        disclaimerMessage,
        restrictionType,
        updatedByUserId: actor.id,
        updatedByEmail: actor.email,
        updatedAt: now
      };
      const historyEntry = {
        id: generateId("wrh"),
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        action: "DISCLAIMER_UPDATED",
        previousStatus: "RESTRICTED",
        newStatus: "RESTRICTED",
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
        createdAt: now
      };
      await persistWithdrawalRestrictionToSql(nextRecord, historyEntry);
      await persistAuditLogToSql(
        store,
        actor,
        "WITHDRAWAL_DISCLAIMER_UPDATED",
        "WITHDRAWAL_RESTRICTION",
        target.id,
        `Updated withdrawal restriction disclaimer for ${target.email} (${target.accountId}) \xB7 Reason: ${reason}`
      );
      res.json({
        ok: true,
        restriction: nextRecord,
        historyEntry,
        message: `Updated custom withdrawal disclaimer for ${target.email}.`
      });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/withdrawal-restrictions/:userId/restore",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      assertProductionDatabaseConfigured();
      const store = await refreshAdminStoreFromSql();
      const actor = req.authUser;
      const target = store.users.find((u) => u.id === req.params.userId);
      if (!target) {
        return res.status(404).json({ error: "Customer account not found." });
      }
      if (!canManageCustomerForRestriction(actor, target)) {
        return res.status(403).json({
          error: "Forbidden: This customer is outside your assigned management permissions."
        });
      }
      const existing = await getWithdrawalRestrictionForUser(target.id);
      if (!existing || existing.status !== "RESTRICTED") {
        return res.status(400).json({
          error: "This customer currently has Active withdrawal access."
        });
      }
      if (!canModifyExistingRestriction(actor, existing)) {
        return res.status(403).json({
          error: "Forbidden: Only the Main Admin or the administrator who placed this restriction can restore withdrawal access."
        });
      }
      const resolutionNote = String(req.body?.resolutionNote ?? "").trim().slice(0, 500);
      const now = (/* @__PURE__ */ new Date()).toISOString();
      const nextRecord = {
        ...existing,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        status: "ACTIVE",
        updatedByUserId: actor.id,
        updatedByEmail: actor.email,
        updatedAt: now,
        restoredByUserId: actor.id,
        restoredByEmail: actor.email,
        restoredByRole: actor.role,
        restoredAt: now,
        resolutionNote: resolutionNote || "Review completed and withdrawal access restored."
      };
      const historyEntry = {
        id: generateId("wrh"),
        userId: target.id,
        userEmail: target.email,
        userAccountId: target.accountId,
        userFullName: target.fullName,
        action: "RESTORED",
        previousStatus: "RESTRICTED",
        newStatus: "ACTIVE",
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
        createdAt: now
      };
      await persistWithdrawalRestrictionToSql(nextRecord, historyEntry);
      pushNotification(store, {
        userId: target.id,
        category: "WITHDRAWAL",
        title: "Withdrawal Access Restored",
        message: "Your account review has been completed and your STRIKEBET withdrawal access has been restored."
      });
      await persistAuditLogToSql(
        store,
        actor,
        "WITHDRAWAL_ACCESS_RESTORED",
        "WITHDRAWAL_RESTRICTION",
        target.id,
        `Restored withdrawal access for ${target.email} (${target.accountId})${resolutionNote ? ` \xB7 Resolution: ${resolutionNote}` : ""}`
      );
      res.json({
        ok: true,
        restriction: nextRecord,
        historyEntry,
        message: `Withdrawal access restored for ${target.email}.`
      });
    } catch (err) {
      next(err);
    }
  }
);
app.get(
  "/api/admin/withdrawal-restrictions/history",
  requireAuth,
  requireAuthorizedRestrictionAdmin,
  async (req, res, next) => {
    try {
      const store = await refreshAdminStoreFromSql();
      const { history } = await refreshWithdrawalRestrictionsFromSql();
      const actor = req.authUser;
      const emailFilter = String(req.query.email ?? "").trim().toLowerCase();
      const actionFilter = String(req.query.action ?? "ALL").toUpperCase();
      const allowedUserIds = actor.role === "ADMIN" ? null : new Set(
        store.users.filter((u) => canManageCustomerForRestriction(actor, u)).map((u) => u.id)
      );
      const filtered = history.filter((h) => {
        if (allowedUserIds !== null && !allowedUserIds.has(h.userId)) return false;
        if (actionFilter !== "ALL" && h.action !== actionFilter) return false;
        if (emailFilter) {
          const matchEmail = h.userEmail.toLowerCase().includes(emailFilter);
          const matchAdmin = (h.actorEmail || "").toLowerCase().includes(emailFilter) || (h.restrictedByEmail || "").toLowerCase().includes(emailFilter) || (h.restoredByEmail || "").toLowerCase().includes(emailFilter);
          const matchAccount = (h.userAccountId || "").toLowerCase().includes(emailFilter);
          if (!matchEmail && !matchAdmin && !matchAccount) return false;
        }
        return true;
      }).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      res.json({
        history: filtered.slice(0, 300),
        scope: actor.role === "ADMIN" ? "PLATFORM_ALL" : "SUB_ADMIN_ASSIGNED"
      });
    } catch (err) {
      next(err);
    }
  }
);
app.get("/api/admin/bets", requireAuth, requireAdminPermission("MANAGE_BETS"), async (req, res, next) => {
  try {
    const store = getStore();
    const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
    const search = String(req.query.search ?? "").trim().toLowerCase();
    const statusFilter = String(req.query.status ?? "ALL").toUpperCase();
    const betTypeFilter = String(req.query.betType ?? "ALL").toUpperCase();
    const scopedBets = store.bets.filter((b) => allowedUserIds === null || allowedUserIds.has(b.userId)).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const enrichedAll = scopedBets.map((b) => {
      const u = store.users.find((x) => x.id === b.userId);
      return {
        ...enrichBetWithLiveFixtures(store, b),
        userEmail: u?.email ?? "Unknown",
        userAccountId: u?.accountId ?? "",
        userName: u?.fullName ?? "Unknown Customer"
      };
    });
    const unsettledLiabilityPesewas = enrichedAll.filter((b) => b.status === "PENDING").reduce((sum, b) => sum + toPesewas(b.potentialWinGhs), 0);
    const totalOpenStakePesewas = enrichedAll.filter((b) => b.status === "PENDING").reduce((sum, b) => sum + toPesewas(b.stakeGhs), 0);
    const totalStakesPesewas = enrichedAll.filter((b) => b.status !== "VOID" && b.status !== "CANCELLED").reduce((sum, b) => sum + toPesewas(b.stakeGhs), 0);
    const totalPayoutsPesewas = enrichedAll.filter((b) => b.status === "WON" || b.status === "CASHED_OUT").reduce(
      (sum, b) => sum + toPesewas(
        b.actualPayoutGhs ?? (b.status === "WON" ? b.potentialWinGhs : b.cashedOutAmountGhs ?? 0)
      ),
      0
    );
    const netGamingRevenuePesewas = totalStakesPesewas - totalPayoutsPesewas;
    const summary = {
      totalBets: enrichedAll.length,
      runningCount: enrichedAll.filter((b) => b.status === "PENDING").length,
      wonCount: enrichedAll.filter((b) => b.status === "WON").length,
      lostCount: enrichedAll.filter((b) => b.status === "LOST").length,
      voidCount: enrichedAll.filter((b) => b.status === "VOID" || b.status === "CANCELLED").length,
      cashedOutCount: enrichedAll.filter((b) => b.status === "CASHED_OUT").length,
      settlementFailuresCount: enrichedAll.filter((b) => Boolean(b.settlementError)).length,
      unsettledLiabilityGhs: fromPesewas(unsettledLiabilityPesewas),
      openStakeGhs: fromPesewas(totalOpenStakePesewas),
      totalStakesGhs: fromPesewas(totalStakesPesewas),
      totalPayoutsGhs: fromPesewas(totalPayoutsPesewas),
      netGamingRevenueGhs: fromPesewas(netGamingRevenuePesewas)
    };
    let filtered = enrichedAll;
    if (statusFilter !== "ALL") {
      if (statusFilter === "VOID") {
        filtered = filtered.filter((b) => b.status === "VOID" || b.status === "CANCELLED");
      } else if (statusFilter === "FAILED") {
        filtered = filtered.filter((b) => Boolean(b.settlementError));
      } else {
        filtered = filtered.filter((b) => b.status === statusFilter);
      }
    }
    if (betTypeFilter === "SINGLE" || betTypeFilter === "MULTIPLE" || betTypeFilter === "SYSTEM") {
      filtered = filtered.filter((b) => b.betType === betTypeFilter);
    }
    if (search) {
      filtered = filtered.filter(
        (b) => b.reference.toLowerCase().includes(search) || b.id.toLowerCase().includes(search) || (b.bookingCode ?? "").toLowerCase().includes(search) || b.userEmail.toLowerCase().includes(search) || b.userAccountId.toLowerCase().includes(search) || b.userName.toLowerCase().includes(search)
      );
    }
    const sqlOverview = await loadSqlAdminBetOverviewData().catch(() => ({
      cashoutTransactions: [],
      betAuditLogs: []
    }));
    const scopedBetIds = new Set(scopedBets.map((b) => b.id));
    const cashoutHistory = sqlOverview.cashoutTransactions.filter((c) => allowedUserIds === null || scopedBetIds.has(c.betId)).map((c) => {
      const b = store.bets.find((x) => x.id === c.betId);
      const u = store.users.find((x) => x.id === c.userId);
      return {
        ...c,
        betReference: b?.reference ?? c.betId,
        userEmail: u?.email ?? "Unknown"
      };
    });
    const betAuditLogsList = sqlOverview.betAuditLogs.filter((a) => allowedUserIds === null || scopedBetIds.has(a.betId)).map((a) => {
      const b = store.bets.find((x) => x.id === a.betId);
      return {
        ...a,
        betReference: b?.reference ?? a.betId
      };
    });
    res.json({
      bets: filtered,
      summary,
      cashoutHistory,
      betAuditLogs: betAuditLogsList,
      settlementFailures: enrichedAll.filter((b) => Boolean(b.settlementError))
    });
  } catch (err) {
    next(err);
  }
});
function sanitizeCsvCell(value) {
  const raw = String(value ?? "");
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}
app.get(
  "/api/admin/bets/export",
  requireAuth,
  requireAdminPermission("MANAGE_BETS"),
  async (req, res, next) => {
    try {
      const store = getStore();
      const allowedUserIds = getAllowedUserIdsForOperator(store, req.authUser);
      const search = String(req.query.search ?? "").trim().toLowerCase();
      const statusFilter = String(req.query.status ?? "ALL").toUpperCase();
      const betTypeFilter = String(req.query.betType ?? "ALL").toUpperCase();
      let rows = store.bets.filter((b) => allowedUserIds === null || allowedUserIds.has(b.userId)).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).map((b) => {
        const u = store.users.find((x) => x.id === b.userId);
        return {
          ...enrichBetWithLiveFixtures(store, b),
          userEmail: u?.email ?? "Unknown",
          userAccountId: u?.accountId ?? "",
          userName: u?.fullName ?? "Unknown Customer"
        };
      });
      if (statusFilter !== "ALL") {
        if (statusFilter === "VOID") {
          rows = rows.filter((b) => b.status === "VOID" || b.status === "CANCELLED");
        } else if (statusFilter === "FAILED") {
          rows = rows.filter((b) => Boolean(b.settlementError));
        } else {
          rows = rows.filter((b) => b.status === statusFilter);
        }
      }
      if (betTypeFilter === "SINGLE" || betTypeFilter === "MULTIPLE" || betTypeFilter === "SYSTEM") {
        rows = rows.filter((b) => b.betType === betTypeFilter);
      }
      if (search) {
        rows = rows.filter(
          (b) => b.reference.toLowerCase().includes(search) || b.id.toLowerCase().includes(search) || (b.bookingCode ?? "").toLowerCase().includes(search) || b.userEmail.toLowerCase().includes(search) || b.userAccountId.toLowerCase().includes(search) || b.userName.toLowerCase().includes(search)
        );
      }
      const header = [
        "Ticket Reference",
        "Booking Code",
        "Customer Name",
        "Customer Email",
        "Account ID",
        "Bet Type",
        "System Type",
        "Selections Count",
        "Stake (GHS)",
        "Total Odds",
        "Potential Payout (GHS)",
        "Actual Payout (GHS)",
        "Net Profit (GHS)",
        "Status",
        "Placed At",
        "Settled At",
        "Matches Summary"
      ];
      const csvLines = [
        header.map(sanitizeCsvCell).join(","),
        ...rows.map((b) => {
          const payout = b.status === "PENDING" ? 0 : b.actualPayoutGhs ?? (b.status === "WON" ? b.potentialWinGhs : b.status === "CASHED_OUT" ? b.cashedOutAmountGhs ?? 0 : b.status === "VOID" || b.status === "CANCELLED" ? b.stakeGhs : 0);
          const profit = b.status === "PENDING" ? 0 : b.profitGhs ?? Number((payout - b.stakeGhs).toFixed(2));
          const matchesSummary = b.selections.map((s) => `${s.matchLabel} [${s.marketLabel}: ${s.selectionLabel} @${s.oddsTaken.toFixed(2)}]`).join(" | ");
          return [
            b.reference,
            b.bookingCode ?? "",
            b.userName,
            b.userEmail,
            b.userAccountId,
            b.betType,
            b.systemType ?? "",
            b.selections.length,
            b.stakeGhs.toFixed(2),
            b.combinedOdds.toFixed(2),
            b.potentialWinGhs.toFixed(2),
            payout.toFixed(2),
            profit.toFixed(2),
            b.status,
            b.createdAt,
            b.settledAt ?? "",
            matchesSummary
          ].map(sanitizeCsvCell).join(",");
        })
      ];
      const dateTag = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="strikebet-bets-${dateTag}.csv"`
      );
      res.send(csvLines.join("\n"));
    } catch (err) {
      next(err);
    }
  }
);
app.get(
  "/api/admin/bets/:id/details",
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
      const user = store.users.find((u) => u.id === bet.userId);
      const sqlDetails = await loadSqlBetDetailsForAdmin(bet.id);
      res.json({
        bet: {
          ...enrichBetWithLiveFixtures(store, bet),
          userEmail: user?.email ?? "Unknown",
          userAccountId: user?.accountId ?? "",
          userName: user?.fullName ?? "Unknown Customer"
        },
        ...sqlDetails
      });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/bets/:id/settle",
  requireAuth,
  requireMainAdminFinancial,
  async (req, res, next) => {
    try {
      const store = getStore();
      const bet = store.bets.find((b) => b.id === req.params.id);
      if (!bet) return res.status(404).json({ error: "Bet not found." });
      const outcome = String(req.body?.outcome ?? "").toUpperCase();
      if (outcome !== "WON" && outcome !== "LOST" && outcome !== "VOID" && outcome !== "CANCELLED") {
        return res.status(400).json({ error: "Outcome must be WON, LOST, VOID, or CANCELLED." });
      }
      if (bet.status !== "PENDING") {
        const betOwner = store.users.find((u) => u.id === bet.userId);
        void raiseFinancialSecurityAlert(store, {
          alertType: "DUPLICATE_PAYOUT_ATTEMPT",
          severity: "HIGH",
          userId: bet.userId,
          userEmail: betOwner?.email ?? null,
          actorUserId: req.authUser.id,
          actorEmail: req.authUser.email,
          relatedEntityId: bet.id,
          title: "Duplicate Bet Settlement Blocked",
          details: `${req.authUser.email} attempted to settle already-${bet.status} ticket ${bet.reference} as ${outcome}.`,
          metadata: { betId: bet.id, reference: bet.reference, currentStatus: bet.status, attemptedOutcome: outcome }
        });
        return res.status(409).json({
          code: "ALREADY_SETTLED",
          error: "Bet is already settled. Use audited manual correction to dispute or adjust."
        });
      }
      const reason = String(req.body?.reason ?? "").trim();
      const auditReason = reason || `Manual settlement (${outcome}) by ${req.authUser.email}`;
      const settled = await settleBetOutcome(
        store,
        bet,
        outcome,
        req.authUser,
        auditReason
      );
      if (settled.alreadySettled) {
        return res.status(409).json({
          code: "ALREADY_SETTLED",
          error: "Bet was already settled. Duplicate payout prevented.",
          wallet: settled.wallet,
          creditedGhs: 0
        });
      }
      res.json({
        bet: enrichBetWithLiveFixtures(store, settled.bet),
        wallet: settled.wallet,
        creditedGhs: settled.creditedGhs,
        payoutTransaction: settled.payoutTransaction ?? null
      });
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/bets/:id/correct",
  requireAuth,
  requireMainAdminFinancial,
  async (req, res, next) => {
    try {
      const store = getStore();
      const actor = req.authUser;
      const bet = store.bets.find((b) => b.id === req.params.id);
      if (!bet) return res.status(404).json({ error: "Bet not found." });
      const newOutcome = String(req.body?.outcome ?? "").toUpperCase();
      const reason = String(req.body?.reason ?? "").trim();
      if (newOutcome !== "WON" && newOutcome !== "LOST" && newOutcome !== "VOID") {
        return res.status(400).json({ error: "Correction outcome must be WON, LOST, or VOID." });
      }
      if (reason.length < 5) {
        return res.status(400).json({
          error: "An audit reason (minimum 5 characters) is strictly required for manual settlement corrections."
        });
      }
      if (bet.status === "PENDING") {
        const settled = await settleBetOutcome(store, bet, newOutcome, actor, reason);
        return res.json({
          bet: enrichBetWithLiveFixtures(store, settled.bet),
          wallet: settled.wallet,
          deltaGhs: settled.creditedGhs
        });
      }
      if (!acquireBetLock(bet.id)) {
        return res.status(409).json({ error: "Ticket is currently locked for another operation." });
      }
      try {
        const previousStatus = bet.status;
        const previousPayoutPesewas = toPesewas(
          bet.actualPayoutGhs !== void 0 ? bet.actualPayoutGhs : bet.status === "WON" ? bet.potentialWinGhs : bet.status === "CASHED_OUT" ? bet.cashedOutAmountGhs ?? 0 : bet.status === "VOID" || bet.status === "CANCELLED" ? bet.stakeGhs : 0
        );
        const targetPayoutPesewas = newOutcome === "WON" ? toPesewas(bet.potentialWinGhs) : newOutcome === "VOID" ? toPesewas(bet.stakeGhs) : 0;
        const deltaPesewas = targetPayoutPesewas - previousPayoutPesewas;
        const deltaGhs = fromPesewas(deltaPesewas);
        const beforeState = {
          status: previousStatus,
          actualPayoutGhs: fromPesewas(previousPayoutPesewas),
          voidReason: bet.voidReason ?? null
        };
        const targetUser = store.users.find((u) => u.id === bet.userId);
        let wallet = getOrCreateWallet(store, bet.userId);
        let ledgerTx = null;
        if (deltaPesewas !== 0) {
          const adj = await adjustWalletAtomicallyToSql({
            action: "REVERSAL",
            targetUserId: bet.userId,
            targetEmail: targetUser?.email ?? "",
            targetRole: targetUser?.role ?? "USER",
            targetName: targetUser?.fullName ?? "Customer",
            targetAccountId: targetUser?.accountId ?? "",
            amountGhs: fromPesewas(Math.abs(deltaPesewas)),
            reversalDirection: deltaPesewas > 0 ? "CREDIT" : "DEBIT",
            reason: `Settlement correction (${previousStatus} -> ${newOutcome}) \xB7 ${bet.reference}: ${reason}`,
            adminUserId: actor.id,
            adminEmail: actor.email,
            adminName: actor.fullName,
            relatedBetId: bet.id,
            idempotencyKey: `correct:${bet.id}:${Date.now()}`
          });
          if (!adj.ok) {
            return res.status(400).json({
              code: adj.code ?? "CORRECTION_WALLET_ERROR",
              error: adj.error || "Unable to apply settlement correction wallet adjustment."
            });
          }
          wallet = adj.wallet ?? wallet;
          ledgerTx = adj.tx;
        }
        const settledAt = (/* @__PURE__ */ new Date()).toISOString();
        bet.status = newOutcome;
        bet.settledAt = settledAt;
        bet.actualPayoutGhs = fromPesewas(targetPayoutPesewas);
        bet.profitGhs = fromPesewas(calculateProfitPesewas(targetPayoutPesewas, toPesewas(bet.stakeGhs)));
        bet.voidReason = newOutcome === "VOID" ? reason : null;
        bet.settlementError = null;
        bet.selections = bet.selections.map((s) => ({
          ...s,
          status: newOutcome,
          voidReason: newOutcome === "VOID" ? reason : null,
          settledAt
        }));
        const historyEntry = recordBetHistory(store, bet, bet.actualPayoutGhs);
        pushAuditLog(
          store,
          actor,
          "BET_MANUAL_CORRECTION",
          "BET",
          bet.id,
          `${bet.reference} corrected ${previousStatus} -> ${newOutcome} \xB7 Wallet delta GHS ${deltaGhs.toFixed(2)} \xB7 Reason: ${reason}`
        );
        await persistSettledBetToSql(bet, wallet, ledgerTx, historyEntry);
        await recordBetStatusAndAudit({
          bet,
          previousStatus,
          newStatus: newOutcome,
          actor,
          action: "BET_MANUAL_CORRECTION",
          reason,
          beforeState,
          afterState: {
            status: newOutcome,
            actualPayoutGhs: bet.actualPayoutGhs,
            profitGhs: bet.profitGhs,
            deltaGhs
          },
          metadata: { deltaPesewas }
        });
        res.json({
          bet: enrichBetWithLiveFixtures(store, bet),
          wallet,
          deltaGhs,
          reversalTransaction: ledgerTx
        });
      } finally {
        releaseBetLock(bet.id);
      }
    } catch (err) {
      next(err);
    }
  }
);
app.post(
  "/api/admin/fixtures/:id/settle",
  requireAuth,
  requireMainAdminFinancial,
  async (req, res, next) => {
    try {
      const store = getStore();
      const actor = req.authUser;
      const fixture = store.fixtures.find((f) => f.id === req.params.id);
      if (!fixture) {
        return res.status(404).json({ error: "Fixture not found." });
      }
      const nextStatus = String(req.body?.status ?? "FT").trim().toUpperCase();
      if (nextStatus !== "FT" && nextStatus !== "CANCELLED" && nextStatus !== "POSTPONED") {
        return res.status(400).json({ error: "Official settlement status must be FT, CANCELLED, or POSTPONED." });
      }
      const homeScore = Number(req.body?.homeScore ?? fixture.homeScore ?? 0);
      const awayScore = Number(req.body?.awayScore ?? fixture.awayScore ?? 0);
      if (nextStatus === "FT" && (!Number.isInteger(homeScore) || !Number.isInteger(awayScore) || homeScore < 0 || awayScore < 0)) {
        return res.status(400).json({ error: "Valid non-negative integer homeScore and awayScore are required for FT settlement." });
      }
      fixture.status = nextStatus;
      if (nextStatus === "FT") {
        fixture.homeScore = homeScore;
        fixture.awayScore = awayScore;
        fixture.minute = 90;
      }
      fixture.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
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
        statusDetail: String(req.body?.reason ?? "").trim() || `Official result verified by ${actor.email}`
      });
      const summary = await evaluatePendingBetsForFixture(store, fixture, actor);
      await persistAuditLogToSql(
        store,
        actor,
        "FIXTURE_OFFICIAL_SETTLEMENT",
        "FIXTURE",
        fixture.id,
        `Settled fixture ${fixture.id} (${nextStatus} ${fixture.homeScore}-${fixture.awayScore}) \xB7 ${summary.settledBetsCount} bet(s) settled (Won: ${summary.wonBetsCount}, Lost: ${summary.lostBetsCount}, Void: ${summary.voidBetsCount}) \xB7 Credited GHS ${summary.totalCreditedGhs.toFixed(2)}`
      );
      persistStore();
      res.json({
        fixture,
        settlementSummary: summary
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
    goalSchedule: fixture.goalSchedule ?? null,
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
      await syncScheduledPublishedGames(store);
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
      let kickoffDate = rawKickoff ? new Date(rawKickoff) : new Date(Date.now() + 60 * 6e4);
      if (Number.isNaN(kickoffDate.getTime())) {
        return res.status(400).json({ error: "Invalid kickoff date/time." });
      }
      let goalSchedule = null;
      if (req.body?.goalSchedule !== void 0) {
        try {
          goalSchedule = parsePublishedGoalSchedule(req.body.goalSchedule);
        } catch (schedErr) {
          return res.status(400).json({
            error: schedErr instanceof Error ? schedErr.message : "Invalid goal schedule."
          });
        }
      }
      const initialMinute = status === "LIVE" ? Math.max(1, Math.min(90, Math.floor(Number(req.body?.minute) || 1))) : status === "HT" ? 45 : 0;
      if (goalSchedule?.enabled && (status === "LIVE" || status === "HT") && kickoffDate.getTime() > Date.now()) {
        kickoffDate = new Date(Date.now() - Math.max(1, initialMinute) * 6e4);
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
        updatedAt: now
      };
      store.fixtures.unshift(fixture);
      if (goalSchedule?.enabled) {
        await syncScheduledPublishedGames(store);
      }
      await persistPublishedGamesToSql();
      const scheduleSummary = goalSchedule?.enabled ? ` \xB7 Scheduled Goals: ${goalSchedule.plannedHomeGoals}-${goalSchedule.plannedAwayGoals} (${goalSchedule.events.map((ev) => `${ev.minute}' ${ev.team}${ev.goals > 1 ? ` x${ev.goals}` : ""}`).join(", ") || "0-0"})` : "";
      pushAuditLog(
        store,
        actor,
        "ADMIN_GAME_PUBLISHED",
        "FIXTURE",
        fixture.id,
        `${homeTeam.name} vs ${awayTeam.name} (${league.name}) \xB7 1=${customOdds.home} X=${customOdds.draw} 2=${customOdds.away}${scheduleSummary}`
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
      const hasGoalScheduleUpdate = req.body?.goalSchedule !== void 0;
      if (hasGoalScheduleUpdate) {
        let parsedSchedule = null;
        try {
          parsedSchedule = parsePublishedGoalSchedule(req.body.goalSchedule);
        } catch (schedErr) {
          return res.status(400).json({
            error: schedErr instanceof Error ? schedErr.message : "Invalid goal schedule."
          });
        }
        fixture.goalSchedule = parsedSchedule;
      }
      const hasManualResultUpdate = req.body?.status !== void 0 || req.body?.homeScore !== void 0 || req.body?.awayScore !== void 0 || req.body?.minute !== void 0;
      if (hasManualResultUpdate) {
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
        if (!hasGoalScheduleUpdate && fixture.goalSchedule?.enabled) {
          fixture.goalSchedule = {
            ...fixture.goalSchedule,
            manualOverride: true
          };
        }
      }
      fixture.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
      if (hasGoalScheduleUpdate && fixture.goalSchedule?.enabled && !fixture.goalSchedule.manualOverride) {
        await syncScheduledPublishedGames(store);
      }
      await persistPublishedGamesToSql();
      const settlement = await evaluatePendingBetsForFixture(store, fixture, actor);
      pushAuditLog(
        store,
        actor,
        "ADMIN_GAME_UPDATED",
        "FIXTURE",
        fixture.id,
        `Status=${fixture.status} Score=${fixture.homeScore}-${fixture.awayScore}${hasGoalScheduleUpdate && fixture.goalSchedule?.enabled ? ` \xB7 GoalSchedule=${fixture.goalSchedule.plannedHomeGoals}-${fixture.goalSchedule.plannedAwayGoals}` : ""} \xB7 Auto-settled ${settlement.settledBetsCount} bet(s) (${settlement.wonBetsCount} won, GHS ${settlement.totalCreditedGhs.toFixed(2)} credited)`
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
    const salesResetAt = getSubAdminSalesResetIso(store, sa.userId);
    const salesResetMs = salesResetAt ? Date.parse(salesResetAt) : 0;
    const comms = store.commissions.filter(
      (c) => c.subAdminId === sa.userId && Date.parse(c.createdAt) >= salesResetMs
    );
    const depositSalesGhs = store.deposits.filter(
      (d) => d.status === "VERIFIED" && referredIds.has(d.userId) && Date.parse(d.verifiedAt ?? d.createdAt) >= salesResetMs
    ).reduce((s, d) => s + d.amountGhs, 0);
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
      platformShareGhs: Math.round(comms.reduce((s, c) => s + c.platformShareGhs, 0) * 100) / 100,
      salesResetAt
    };
  });
  const commissions2 = isOwner ? store.commissions.slice(0, 100) : store.commissions.filter(
    (c) => c.subAdminId === req.authUser.id && Date.parse(c.createdAt) >= getSubAdminSalesResetMs(store, req.authUser.id)
  ).slice(0, 100);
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
    const runVirtualTick = async () => {
      try {
        await ensureStoreHydrated();
        await ensureVirtualRoundSyncedAndSettled(getStore());
      } catch {
      }
    };
    void runVirtualTick();
    setInterval(() => {
      void runVirtualTick();
    }, 15e3).unref();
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
