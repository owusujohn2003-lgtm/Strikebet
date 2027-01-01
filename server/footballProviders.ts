import type {
  AppStoreData,
  FixtureRecord,
  FixtureStatus,
  FootballProviderCode,
  LeagueRecord,
  StandingRow,
  TeamRecord,
} from './types.ts';
import {
  HIGHLIGHTLY_MAX_PAGE_LIMIT,
  HIGHLIGHTLY_TTL,
  HighlightlyError,
  getHighlightlyBaseUrl,
  highlightlyService,
  isHighlightlyRapidApiMode,
  readHighlightlyApiKey,
  type HighlightlyMonitorSnapshot,
} from './highlightlyService.ts';
import {
  buildCanonicalFixtureId,
  deduplicateFootballFixturesInStore,
  findMatchingCanonicalFixture,
  mergeIncomingFixtureSafely,
} from './unifiedFootballService.ts';

export {
  HighlightlyError,
  getHighlightlyBaseUrl,
  highlightlyService,
  isHighlightlyRapidApiMode,
  readHighlightlyApiKey,
  deduplicateFootballFixturesInStore,
  type HighlightlyMonitorSnapshot,
};

export function getHighlightlyMonitorStatus(): HighlightlyMonitorSnapshot {
  return highlightlyService.getMonitorSnapshot();
}

export interface ProviderStatusInfo {
  code: FootballProviderCode;
  name: string;
  baseUrl: string;
  configured: boolean;
  envKeyName: string;
  capabilities: string[];
  docsUrl: string;
  mode: 'LIVE_API' | 'UNCONFIGURED';
}

export interface ApiFootballQuotaStatus {
  provider: 'API_FOOTBALL';
  configured: boolean;
  baseUrl: string;
  timezone: 'Africa/Accra';
  requestsLimit: number | null;
  requestsRemaining: number | null;
  perMinuteLimit: number | null;
  perMinuteRemaining: number | null;
  requestsMade: number;
  cacheHits: number;
  cacheMisses: number;
  lastRequestAt: string | null;
  cooldownUntil: string | null;
  lastError: string | null;
}

export interface SyncResult {
  ok: boolean;
  provider: FootballProviderCode;
  status: 'SYNCED' | 'UNCONFIGURED' | 'ERROR';
  message: string;
  fixtureCount?: number;
  liveCount?: number;
  syncedAt: string;
}

export interface ApiFootballLeagueSummary {
  id: string;
  externalId: string;
  name: string;
  type: string;
  country: string;
  countryCode: string | null;
  logoUrl: string | null;
  flagUrl: string | null;
  season: number | null;
  priority: number;
}

export interface ApiFootballStandingEntry {
  leagueId: string;
  externalLeagueId: string;
  leagueName: string;
  leagueCountry: string;
  leagueLogo: string | null;
  season: number;
  group: string | null;
  position: number;
  teamId: string;
  externalTeamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  form: string | null;
  description: string | null;
  team: {
    id: string;
    externalId: string;
    name: string;
    shortName: string;
    country: string;
    logoUrl: string | null;
    primaryColor: string;
    secondaryColor: string;
  };
}

export interface ApiFootballTeamSummary {
  id: string;
  externalId: string;
  name: string;
  shortName: string;
  code: string | null;
  country: string;
  founded: number | null;
  national: boolean;
  logoUrl: string | null;
  venue: {
    id: number | null;
    name: string | null;
    address: string | null;
    city: string | null;
    capacity: number | null;
    surface: string | null;
    imageUrl: string | null;
  } | null;
}

export interface ApiFootballLineupTeam {
  teamId: string;
  teamName: string;
  teamLogo: string | null;
  formation: string | null;
  coachName: string | null;
  startXI: Array<{ id: number | null; name: string; number: number | null; pos: string | null }>;
  substitutes: Array<{ id: number | null; name: string; number: number | null; pos: string | null }>;
}

export interface ApiFootballFixtureDetailPayload {
  fixtureId: string;
  externalId: string;
  provider: 'API_FOOTBALL';
  timezone: 'Africa/Accra';
  events: FixtureRecord['events'];
  statistics: Array<{ label: string; home: string | number; away: string | number }>;
  lineups: ApiFootballLineupTeam[];
  referee: string | null;
  venue: string | null;
  venueCity: string | null;
  statusShort: string | null;
  statusLong: string | null;
  halftimeScore: { home: number | null; away: number | null } | null;
  fulltimeScore: { home: number | null; away: number | null } | null;
  fetchedAt: string;
  fromCache: boolean;
}

const API_FOOTBALL_BASE_URL = 'https://v3.football.api-sports.io';
const API_FOOTBALL_HOST = 'v3.football.api-sports.io';
const GHANA_TIMEZONE = 'Africa/Accra';

// Priority ordering for popular Ghanaian, African, and global football competitions
const MAJOR_LEAGUE_PRIORITY: Record<number, number> = {
  570: 1, // Ghana Premier League
  39: 2, // Premier League
  2: 3, // UEFA Champions League
  140: 4, // La Liga
  135: 5, // Serie A
  78: 6, // Bundesliga
  61: 7, // Ligue 1
  3: 8, // UEFA Europa League
  848: 9, // UEFA Europa Conference League
  12: 10, // CAF Champions League
  6: 11, // Africa Cup of Nations
  45: 12, // FA Cup
  48: 13, // EFL Cup
  40: 14, // Championship
  88: 15, // Eredivisie
  94: 16, // Primeira Liga
  253: 17, // MLS
  307: 18, // Saudi Pro League
  1: 19, // FIFA World Cup
};

const FRIENDLY_LEAGUE_ID_MAP: Record<string, number> = {
  gpl: 570,
  'ghana-premier-league': 570,
  epl: 39,
  'premier-league': 39,
  ucl: 2,
  'champions-league': 2,
  uel: 3,
  'europa-league': 3,
  laliga: 140,
  'la-liga': 140,
  seriea: 135,
  'serie-a': 135,
  bundesliga: 78,
  ligue1: 61,
  'ligue-1': 61,
  cafcl: 12,
  afcon: 6,
  facup: 45,
};

// Cache TTLs tailored to keep live scores responsive while staying well within API-Football quotas
const LIVE_CACHE_TTL_MS = 45_000;
const TODAY_CACHE_TTL_MS = 5 * 60_000;
const TOMORROW_CACHE_TTL_MS = 15 * 60_000;
const UPCOMING_DATE_CACHE_TTL_MS = 20 * 60_000;
const LEAGUES_CACHE_TTL_MS = 6 * 60 * 60_000;
const STANDINGS_CACHE_TTL_MS = 30 * 60_000;
const TEAMS_CACHE_TTL_MS = 6 * 60 * 60_000;
const DETAILS_LIVE_TTL_MS = 60_000;
const DETAILS_UPCOMING_TTL_MS = 15 * 60_000;
const DETAILS_FT_TTL_MS = 12 * 60 * 60_000;

const HEALTHY_SYNC_INTERVAL_MS = 45_000;
const RATE_LIMIT_COOLDOWN_MS = 10 * 60_000;
const ERROR_COOLDOWN_MS = 2 * 60_000;
const QUOTA_SAFETY_FLOOR = 3;

interface CacheEntry<T> {
  data: T;
  fetchedAtMs: number;
  expiresAtMs: number;
}

const apiCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

const quotaState: ApiFootballQuotaStatus = {
  provider: 'API_FOOTBALL',
  configured: false,
  baseUrl: API_FOOTBALL_BASE_URL,
  timezone: 'Africa/Accra',
  requestsLimit: null,
  requestsRemaining: null,
  perMinuteLimit: null,
  perMinuteRemaining: null,
  requestsMade: 0,
  cacheHits: 0,
  cacheMisses: 0,
  lastRequestAt: null,
  cooldownUntil: null,
  lastError: null,
};

let lastSyncSummary: SyncResult | null = null;
let inFlightSync: Promise<SyncResult> | null = null;
const nextAllowedSyncAtMs: Record<FootballProviderCode, number> = {
  API_FOOTBALL: 0,
  HIGHLIGHTLY: 0,
};

export function readApiFootballKey(): string {
  return process.env.API_FOOTBALL_KEY?.trim() || '';
}

export function getAccraDateString(offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: GHANA_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(target);
  } catch {
    return target.toISOString().slice(0, 10);
  }
}

export function getCurrentFootballSeasonYear(): number {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1; // 1-12
  // Most major European & Ghanaian seasons start around Aug/Sep and finish May/Jun
  return month >= 7 ? year : year - 1;
}

export function getApiFootballQuotaStatus(): ApiFootballQuotaStatus {
  const configured = Boolean(readApiFootballKey());
  const cooldownMs = nextAllowedSyncAtMs.API_FOOTBALL;
  return {
    ...quotaState,
    configured,
    cooldownUntil:
      cooldownMs > Date.now() + HEALTHY_SYNC_INTERVAL_MS
        ? new Date(cooldownMs).toISOString()
        : null,
  };
}

export function getLastFootballSync(): SyncResult | null {
  return lastSyncSummary;
}

export function getFootballProviderStatuses(): ProviderStatusInfo[] {
  const apiFootballConfigured = Boolean(readApiFootballKey());
  const highlightlyConfigured = Boolean(readHighlightlyApiKey());
  const hlBaseUrl = getHighlightlyBaseUrl();
  const hlRapid = isHighlightlyRapidApiMode(hlBaseUrl);
  return [
    {
      code: 'HIGHLIGHTLY',
      name: hlRapid
        ? 'Highlightly Football API (Primary · RapidAPI)'
        : 'Highlightly Football API (Primary)',
      baseUrl: hlBaseUrl,
      configured: highlightlyConfigured,
      envKeyName: 'HIGHLIGHTLY_API_KEY',
      capabilities: [
        'Primary football fixtures & live scores (Africa/Accra)',
        'Authentic team badges & competition logos',
        'Match statistics, events & detailed match timelines',
        'League & team metadata with 18h shared caching',
        'Rate-limit header tracking & exponential backoff',
      ],
      docsUrl: 'https://highlightly.net/documentation/football/',
      mode: highlightlyConfigured ? 'LIVE_API' : 'UNCONFIGURED',
    },
    {
      code: 'API_FOOTBALL',
      name: 'API-Football v3 (Secondary & Live Verification)',
      baseUrl: API_FOOTBALL_BASE_URL,
      configured: apiFootballConfigured,
      envKeyName: 'API_FOOTBALL_KEY',
      capabilities: [
        'Automatic secondary failover for live & scheduled fixtures',
        'Cross-provider live score verification & final match results',
        'Official league standings, lineups, events & statistics',
        'Real team names, badges & competition logos (Africa/Accra)',
        'Quota monitoring & smart server caching',
      ],
      docsUrl: 'https://www.api-football.com/documentation-v3',
      mode: apiFootballConfigured ? 'LIVE_API' : 'UNCONFIGURED',
    },
  ];
}

function parseRetryAfterMs(headerVal: string | null): number {
  if (!headerVal) return 0;
  const trimmed = headerVal.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(seconds * 1000, 60 * 60_000);
  }
  const targetMs = Date.parse(trimmed);
  if (Number.isFinite(targetMs) && targetMs > Date.now()) {
    return Math.min(targetMs - Date.now(), 60 * 60_000);
  }
  return 0;
}

function parseHeaderInt(val: string | null): number | null {
  if (!val) return null;
  const n = Number.parseInt(val.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function slugifyId(prefix: string, raw: string | number): string {
  const cleaned = String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return `${prefix}-${cleaned || 'unknown'}`;
}

function parseColorFromName(name: string, fallback: string): string {
  const palette = [
    '#DC2626',
    '#1D4ED8',
    '#059669',
    '#7C3AED',
    '#D97706',
    '#0F172A',
    '#BE123C',
    '#0284C7',
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return palette[Math.abs(hash) % palette.length] || fallback;
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
  } catch {
    return null;
  }
  return null;
}

function leaguePriorityForApiFootball(externalLeagueId: string | number): number {
  const numeric = Number.parseInt(String(externalLeagueId), 10);
  if (Number.isFinite(numeric) && MAJOR_LEAGUE_PRIORITY[numeric] !== undefined) {
    return MAJOR_LEAGUE_PRIORITY[numeric];
  }
  return 50;
}

function upsertTeam(
  store: AppStoreData,
  provider: FootballProviderCode,
  externalId: string | number,
  name: string,
  country: string,
  logoUrl?: string | null,
  extras?: {
    founded?: number | null;
    venueName?: string | null;
    venueCity?: string | null;
    venueCapacity?: number | null;
    recentForm?: string | null;
  }
): TeamRecord {
  const id = slugifyId(`${provider.toLowerCase()}-tm`, externalId || name);
  let team = store.teams.find((t) => t.id === id);
  const shortName =
    name
      .replace(/\b(FC|CF|SC|AC|AS|CD|Club|United|City|Sporting|Real)\b/gi, '')
      .trim()
      .slice(0, 3)
      .toUpperCase() || name.slice(0, 3).toUpperCase();

  // Deterministic slight strength variation per team so independent Poisson odds reflect realistic spreads
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 33 + name.charCodeAt(i)) | 0;
  const ratingOffset = (Math.abs(hash) % 190) - 95;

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
      primaryColor: parseColorFromName(name, '#DC2626'),
      secondaryColor: '#0F172A',
      rating: 1620 + ratingOffset,
      avgGoalsScored: Number((1.38 + ((Math.abs(hash) % 45) / 100)).toFixed(2)),
      avgGoalsConceded: Number((1.12 + ((Math.abs(hash >> 3) % 40) / 100)).toFixed(2)),
      recentForm: extras?.recentForm?.replace(/[^WDL]/gi, '').slice(-5).toUpperCase() || 'WDLWW',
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
      const cleaned = extras.recentForm.replace(/[^WDL]/gi, '').slice(-5).toUpperCase();
      if (cleaned.length >= 3) team.recentForm = cleaned;
    }
  }
  return team;
}

function upsertLeague(
  store: AppStoreData,
  provider: FootballProviderCode,
  externalId: string | number,
  name: string,
  country: string,
  logoUrl?: string | null,
  extras?: { flagUrl?: string | null; season?: number; priority?: number }
): LeagueRecord {
  const id = slugifyId(`${provider.toLowerCase()}-lg`, externalId || name);
  let league = store.leagues.find((l) => l.id === id);
  const priority =
    extras?.priority ??
    (provider === 'API_FOOTBALL' ? leaguePriorityForApiFootball(externalId) : 25);

  if (!league) {
    league = {
      id,
      externalId: String(externalId),
      provider,
      name,
      country,
      category: 'FOOTBALL',
      badgeCode: name.slice(0, 3).toUpperCase(),
      logoUrl: logoUrl ?? null,
      flagUrl: extras?.flagUrl ?? null,
      season: extras?.season,
      accentColor: parseColorFromName(name, '#DC2626'),
      priority,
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

function extractApiFootballErrors(errors: unknown): string | null {
  if (!errors) return null;
  if (Array.isArray(errors)) {
    const msgs = errors.map((e) => String(e ?? '').trim()).filter(Boolean);
    return msgs.length > 0 ? msgs.join('; ') : null;
  }
  if (typeof errors === 'object') {
    const entries = Object.entries(errors as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${String(v ?? '').trim()}`)
      .filter((s) => !s.endsWith(': '));
    return entries.length > 0 ? entries.join('; ') : null;
  }
  const s = String(errors).trim();
  return s || null;
}

export class ApiFootballError extends Error {
  status: number;
  code: 'UNCONFIGURED' | 'RATE_LIMITED' | 'QUOTA_EXCEEDED' | 'AUTH_ERROR' | 'UPSTREAM_ERROR';

  constructor(
    message: string,
    status: number,
    code: 'UNCONFIGURED' | 'RATE_LIMITED' | 'QUOTA_EXCEEDED' | 'AUTH_ERROR' | 'UPSTREAM_ERROR'
  ) {
    super(message);
    this.name = 'ApiFootballError';
    this.status = status;
    this.code = code;
  }
}

let detectedPlanMaxSeason: number | null = null;

function extractPlanMaxSeason(err: unknown): number | null {
  if (!(err instanceof ApiFootballError)) return null;
  const msg = err.message;
  if (!/plan|season/i.test(msg)) return null;
  // Matches API-Football messages like "try from 2022 to 2024" or "between 2021 and 2024"
  const rangeMatch = msg.match(/(?:from|between)\s+(20\d{2})\s+(?:to|and|-)\s+(20\d{2})/i);
  if (rangeMatch) {
    const upper = Number.parseInt(rangeMatch[2], 10);
    if (Number.isFinite(upper) && upper >= 2015 && upper <= 2035) return upper;
  }
  return null;
}

/**
 * Low-level server-only API-Football v3 client with:
 * - Strictly allowlisted host (https://v3.football.api-sports.io)
 * - x-apisports-key authentication header (never exposed to browser)
 * - TTL caching + stale-on-error fallback + in-flight request coalescing
 * - Quota header monitoring and automatic rate-limit cooldown protection
 */
async function callApiFootball<T = unknown[]>(
  endpointPath: string,
  params: Record<string, string | number | boolean | undefined>,
  ttlMs: number,
  options?: { forceRefresh?: boolean }
): Promise<{ data: T; fromCache: boolean; fetchedAt: string; stale?: boolean }> {
  const apiKey = readApiFootballKey();
  if (!apiKey) {
    throw new ApiFootballError(
      'API_FOOTBALL_KEY is not configured on this server. Add API_FOOTBALL_KEY in Vercel Environment Variables to stream live API-Football data.',
      503,
      'UNCONFIGURED'
    );
  }

  const safePath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  const url = new URL(`${API_FOOTBALL_BASE_URL}${safePath}`);
  if (url.hostname !== API_FOOTBALL_HOST || url.protocol !== 'https:') {
    throw new ApiFootballError('Invalid API-Football endpoint path.', 400, 'UPSTREAM_ERROR');
  }

  const sortedKeys = Object.keys(params).sort();
  for (const key of sortedKeys) {
    const value = params[key];
    if (value !== undefined && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  const cacheKey = url.toString();
  const now = Date.now();
  const cached = apiCache.get(cacheKey) as CacheEntry<T> | undefined;

  if (cached && !options?.forceRefresh && now < cached.expiresAtMs) {
    quotaState.cacheHits += 1;
    return {
      data: cached.data,
      fromCache: true,
      fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
    };
  }

  // Respect active quota/rate-limit cooldown by returning stale cached data if available
  const inHardCooldown = now < nextAllowedSyncAtMs.API_FOOTBALL && quotaState.lastError !== null;
  if (
    inHardCooldown ||
    (quotaState.requestsRemaining !== null && quotaState.requestsRemaining <= QUOTA_SAFETY_FLOOR)
  ) {
    if (cached) {
      quotaState.cacheHits += 1;
      return {
        data: cached.data,
        fromCache: true,
        fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
        stale: true,
      };
    }
    if (quotaState.requestsRemaining !== null && quotaState.requestsRemaining <= QUOTA_SAFETY_FLOOR) {
      throw new ApiFootballError(
        'API-Football daily request quota safety threshold reached. Cached data will resume automatically after quota reset.',
        429,
        'QUOTA_EXCEEDED'
      );
    }
  }

  const existingPromise = inFlightRequests.get(cacheKey) as
    | Promise<{ data: T; fromCache: boolean; fetchedAt: string; stale?: boolean }>
    | undefined;
  if (existingPromise) {
    return existingPromise;
  }

  const execPromise = (async () => {
    quotaState.cacheMisses += 1;
    try {
      const response = await fetch(url.toString(), {
        method: 'GET',
        headers: {
          'x-apisports-key': apiKey,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12_000),
      });

      quotaState.requestsMade += 1;
      quotaState.lastRequestAt = new Date().toISOString();

      const reqLimit = parseHeaderInt(response.headers.get('x-ratelimit-requests-limit'));
      const reqRemaining = parseHeaderInt(response.headers.get('x-ratelimit-requests-remaining'));
      const minLimit = parseHeaderInt(response.headers.get('x-ratelimit-limit'));
      const minRemaining = parseHeaderInt(response.headers.get('x-ratelimit-remaining'));
      if (reqLimit !== null) quotaState.requestsLimit = reqLimit;
      if (reqRemaining !== null) quotaState.requestsRemaining = reqRemaining;
      if (minLimit !== null) quotaState.perMinuteLimit = minLimit;
      if (minRemaining !== null) quotaState.perMinuteRemaining = minRemaining;

      if (!response.ok) {
        const isRateLimit = response.status === 429;
        const isAuth = response.status === 401 || response.status === 403;
        const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
        const cooldownMs = isRateLimit
          ? Math.max(RATE_LIMIT_COOLDOWN_MS, retryAfterMs)
          : ERROR_COOLDOWN_MS;
        nextAllowedSyncAtMs.API_FOOTBALL = Date.now() + cooldownMs;
        const waitMins = Math.ceil(cooldownMs / 60_000);
        const msg = isRateLimit
          ? `API-Football rate limit reached (HTTP 429). Requests paused for ${waitMins} min to protect quota.`
          : isAuth
            ? `API-Football authentication rejected (HTTP ${response.status}). Verify API_FOOTBALL_KEY in Vercel Environment Variables.`
            : `API-Football returned HTTP ${response.status}.`;
        quotaState.lastError = msg;

        if (cached) {
          return {
            data: cached.data,
            fromCache: true,
            fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
            stale: true,
          };
        }
        throw new ApiFootballError(
          msg,
          response.status,
          isRateLimit ? 'RATE_LIMITED' : isAuth ? 'AUTH_ERROR' : 'UPSTREAM_ERROR'
        );
      }

      const payload = (await response.json().catch(() => ({}))) as {
        errors?: unknown;
        response?: T;
      };

      const apiErrorMsg = extractApiFootballErrors(payload?.errors);
      if (apiErrorMsg) {
        const lower = apiErrorMsg.toLowerCase();
        const isQuota =
          lower.includes('request limit') ||
          lower.includes('too many requests') ||
          lower.includes('ratelimit') ||
          lower.includes('rate limit');
        const isAuth = lower.includes('token') || lower.includes('key') || lower.includes('account');
        if (isQuota) {
          nextAllowedSyncAtMs.API_FOOTBALL = Date.now() + RATE_LIMIT_COOLDOWN_MS;
          if (lower.includes('day')) quotaState.requestsRemaining = 0;
        }
        quotaState.lastError = `API-Football error: ${apiErrorMsg}`;

        if (cached) {
          return {
            data: cached.data,
            fromCache: true,
            fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
            stale: true,
          };
        }
        throw new ApiFootballError(
          `API-Football error: ${apiErrorMsg}`,
          isQuota ? 429 : isAuth ? 401 : 502,
          isQuota ? 'QUOTA_EXCEEDED' : isAuth ? 'AUTH_ERROR' : 'UPSTREAM_ERROR'
        );
      }

      const responseData = (payload?.response ?? ([] as unknown)) as T;
      const fetchedAtMs = Date.now();
      apiCache.set(cacheKey, {
        data: responseData,
        fetchedAtMs,
        expiresAtMs: fetchedAtMs + ttlMs,
      });
      quotaState.lastError = null;
      return {
        data: responseData,
        fromCache: false,
        fetchedAt: new Date(fetchedAtMs).toISOString(),
      };
    } catch (err) {
      if (err instanceof ApiFootballError) {
        throw err;
      }
      const msg =
        err instanceof Error && err.name === 'TimeoutError'
          ? 'API-Football request timed out. Showing cached data if available.'
          : 'Unable to reach API-Football right now.';
      quotaState.lastError = msg;
      nextAllowedSyncAtMs.API_FOOTBALL = Date.now() + ERROR_COOLDOWN_MS;
      if (cached) {
        return {
          data: cached.data,
          fromCache: true,
          fetchedAt: new Date(cached.fetchedAtMs).toISOString(),
          stale: true,
        };
      }
      throw new ApiFootballError(msg, 502, 'UPSTREAM_ERROR');
    } finally {
      inFlightRequests.delete(cacheKey);
    }
  })();

  inFlightRequests.set(cacheKey, execPromise);
  return execPromise;
}

function mapApiFootballStatus(shortRaw: unknown, elapsedRaw: unknown): {
  status: FixtureStatus;
  statusShort: string;
  minute: number;
} {
  const shortStatus = String(shortRaw ?? 'NS').trim().toUpperCase();
  const elapsed = Math.max(0, Number(elapsedRaw ?? 0) || 0);
  if (shortStatus === 'HT' || shortStatus === 'BT') {
    return { status: 'HT', statusShort: shortStatus, minute: 45 };
  }
  if (['1H', '2H', 'ET', 'P', 'LIVE', 'INT'].includes(shortStatus)) {
    return {
      status: 'LIVE',
      statusShort: shortStatus,
      minute: elapsed > 0 ? Math.min(125, elapsed) : 1,
    };
  }
  if (['FT', 'AET', 'PEN'].includes(shortStatus)) {
    return { status: 'FT', statusShort: shortStatus, minute: elapsed > 0 ? elapsed : 90 };
  }
  if (['PST', 'SUSP'].includes(shortStatus)) {
    return { status: 'POSTPONED', statusShort: shortStatus, minute: 0 };
  }
  if (['CANC', 'ABD', 'AWD', 'WO'].includes(shortStatus)) {
    return { status: 'CANCELLED', statusShort: shortStatus, minute: 0 };
  }
  return { status: 'UPCOMING', statusShort: shortStatus || 'NS', minute: 0 };
}

function parseApiFootballEvents(
  rawEvents: unknown[],
  homeExternalId: string
): FixtureRecord['events'] {
  const parsed: FixtureRecord['events'] = [];
  for (const raw of rawEvents) {
    if (!raw || typeof raw !== 'object') continue;
    const ev = raw as Record<string, unknown>;
    const timeObj = (ev.time ?? {}) as Record<string, unknown>;
    const teamObj = (ev.team ?? {}) as Record<string, unknown>;
    const playerObj = (ev.player ?? {}) as Record<string, unknown>;
    const assistObj = (ev.assist ?? {}) as Record<string, unknown>;

    const minute = Math.max(0, Number(timeObj.elapsed ?? 0) || 0);
    const extraMinute =
      typeof timeObj.extra === 'number' && timeObj.extra > 0 ? timeObj.extra : null;
    const teamSide: 'HOME' | 'AWAY' =
      String(teamObj.id ?? '') === homeExternalId ? 'HOME' : 'AWAY';

    const rawType = String(ev.type ?? '').toUpperCase();
    const detail = String(ev.detail ?? '').trim();
    const playerName = String(playerObj.name ?? '').trim();
    const assistName = String(assistObj.name ?? '').trim();

    let type: FixtureRecord['events'][number]['type'] = 'OTHER';
    if (rawType.includes('GOAL')) type = 'GOAL';
    else if (rawType.includes('CARD')) {
      type = detail.toUpperCase().includes('RED') ? 'RED' : 'YELLOW';
    } else if (rawType.includes('SUBST')) type = 'SUB';
    else if (rawType.includes('VAR')) type = 'VAR';

    const pieces = [
      type === 'GOAL'
        ? detail && detail !== 'Normal Goal'
          ? `Goal (${detail})`
          : 'Goal'
        : type === 'RED'
          ? 'Red Card'
          : type === 'YELLOW'
            ? 'Yellow Card'
            : type === 'SUB'
              ? 'Sub'
              : detail || rawType || 'Event',
      playerName || null,
      type === 'GOAL' && assistName ? `(Assist: ${assistName})` : null,
      type === 'SUB' && assistName ? `↔ ${assistName}` : null,
    ].filter(Boolean);

    parsed.push({
      minute,
      extraMinute,
      team: teamSide,
      type,
      detail: detail || null,
      player: playerName || null,
      assist: assistName || null,
      label: pieces.join(' · '),
    });
  }
  return parsed.slice(0, 60);
}

function parseApiFootballStatistics(
  rawStats: unknown[],
  homeExternalId: string
): Array<{ label: string; home: string | number; away: string | number }> {
  if (!Array.isArray(rawStats) || rawStats.length === 0) return [];
  let homeBlock: Record<string, unknown> | null = null;
  let awayBlock: Record<string, unknown> | null = null;

  for (const item of rawStats) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const teamObj = (obj.team ?? {}) as Record<string, unknown>;
    if (String(teamObj.id ?? '') === homeExternalId) {
      homeBlock = obj;
    } else if (!awayBlock) {
      awayBlock = obj;
    }
  }
  if (!homeBlock && rawStats[0] && typeof rawStats[0] === 'object') {
    homeBlock = rawStats[0] as Record<string, unknown>;
  }
  if (!awayBlock && rawStats[1] && typeof rawStats[1] === 'object') {
    awayBlock = rawStats[1] as Record<string, unknown>;
  }

  const homeList = Array.isArray(homeBlock?.statistics)
    ? (homeBlock!.statistics as Array<{ type?: string; value?: unknown }>)
    : [];
  const awayList = Array.isArray(awayBlock?.statistics)
    ? (awayBlock!.statistics as Array<{ type?: string; value?: unknown }>)
    : [];

  const awayByType = new Map<string, unknown>();
  for (const entry of awayList) {
    if (entry?.type) awayByType.set(entry.type, entry.value);
  }

  const merged: Array<{ label: string; home: string | number; away: string | number }> = [];
  for (const entry of homeList) {
    const label = String(entry?.type ?? '').trim();
    if (!label) continue;
    const hVal = entry.value ?? 0;
    const aVal = awayByType.get(label) ?? 0;
    if (hVal === null && aVal === null) continue;
    merged.push({
      label,
      home: typeof hVal === 'number' || typeof hVal === 'string' ? hVal : '0',
      away: typeof aVal === 'number' || typeof aVal === 'string' ? aVal : '0',
    });
  }
  return merged.slice(0, 20);
}

function parseApiFootballLineups(rawLineups: unknown[]): ApiFootballLineupTeam[] {
  if (!Array.isArray(rawLineups)) return [];
  const result: ApiFootballLineupTeam[] = [];
  for (const item of rawLineups) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const teamObj = (obj.team ?? {}) as Record<string, unknown>;
    const coachObj = (obj.coach ?? {}) as Record<string, unknown>;
    const mapPlayerList = (list: unknown) =>
      Array.isArray(list)
        ? list
            .map((entry) => {
              const p = ((entry as Record<string, unknown>)?.player ?? entry) as Record<
                string,
                unknown
              >;
              if (!p?.name) return null;
              return {
                id: typeof p.id === 'number' ? p.id : null,
                name: String(p.name),
                number: typeof p.number === 'number' ? p.number : null,
                pos: typeof p.pos === 'string' ? p.pos : null,
              };
            })
            .filter((x): x is NonNullable<typeof x> => Boolean(x))
        : [];

    result.push({
      teamId: String(teamObj.id ?? ''),
      teamName: String(teamObj.name ?? 'Team'),
      teamLogo: sanitizeHttpsUrl(teamObj.logo),
      formation: typeof obj.formation === 'string' ? obj.formation : null,
      coachName: typeof coachObj.name === 'string' ? coachObj.name : null,
      startXI: mapPlayerList(obj.startXI),
      substitutes: mapPlayerList(obj.substitutes),
    });
  }
  return result;
}

export function mergeApiFootballMatchesIntoStore(
  store: AppStoreData,
  rows: unknown[]
): { imported: number; live: number; fixtureIds: string[] } {
  let imported = 0;
  let live = 0;
  const fixtureIds: string[] = [];
  const now = new Date().toISOString();

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const fixtureObj = (item.fixture ?? {}) as Record<string, unknown>;
    const leagueObj = (item.league ?? {}) as Record<string, unknown>;
    const teamsObj = (item.teams ?? {}) as Record<string, unknown>;
    const goalsObj = (item.goals ?? {}) as Record<string, unknown>;
    const homeRaw = (teamsObj.home ?? {}) as Record<string, unknown>;
    const awayRaw = (teamsObj.away ?? {}) as Record<string, unknown>;
    if (!fixtureObj.id || !homeRaw.name || !awayRaw.name) continue;

    const countryName = String(leagueObj.country ?? 'International');
    const leagueName = String(leagueObj.name ?? 'Football');
    const seasonNum = typeof leagueObj.season === 'number' ? leagueObj.season : undefined;
    const leagueExtId = String(leagueObj.id ?? leagueName);
    const priority = leaguePriorityForApiFootball(leagueExtId);

    const league = upsertLeague(
      store,
      'API_FOOTBALL',
      leagueExtId,
      leagueName,
      countryName,
      sanitizeHttpsUrl(leagueObj.logo),
      {
        flagUrl: sanitizeHttpsUrl(leagueObj.flag),
        season: seasonNum,
        priority,
      }
    );
    const homeTeam = upsertTeam(
      store,
      'API_FOOTBALL',
      String(homeRaw.id ?? homeRaw.name),
      String(homeRaw.name),
      countryName,
      sanitizeHttpsUrl(homeRaw.logo)
    );
    const awayTeam = upsertTeam(
      store,
      'API_FOOTBALL',
      String(awayRaw.id ?? awayRaw.name),
      String(awayRaw.name),
      countryName,
      sanitizeHttpsUrl(awayRaw.logo)
    );

    const statusObj = (fixtureObj.status ?? {}) as Record<string, unknown>;
    const statusInfo = mapApiFootballStatus(statusObj.short, statusObj.elapsed);
    const statusLong = typeof statusObj.long === 'string' ? statusObj.long : null;

    if (statusInfo.status === 'LIVE' || statusInfo.status === 'HT') live += 1;

    const venueObj = (fixtureObj.venue ?? {}) as Record<string, unknown>;
    const venueName = String(venueObj.name ?? leagueName);
    const venueCity = typeof venueObj.city === 'string' ? venueObj.city : null;
    const referee = typeof fixtureObj.referee === 'string' ? fixtureObj.referee : null;
    const round = typeof leagueObj.round === 'string' ? leagueObj.round : null;

    const rawEvents = Array.isArray(item.events) ? item.events : [];
    const parsedEvents =
      rawEvents.length > 0 ? parseApiFootballEvents(rawEvents, String(homeRaw.id ?? '')) : [];

    const rawStats = Array.isArray(item.statistics) ? item.statistics : [];
    const parsedStats =
      rawStats.length > 0 ? parseApiFootballStatistics(rawStats, String(homeRaw.id ?? '')) : [];

    const kickoffAt =
      typeof fixtureObj.date === 'string' && !Number.isNaN(Date.parse(fixtureObj.date))
        ? new Date(fixtureObj.date).toISOString()
        : now;
    const extIdStr = String(fixtureObj.id);
    const existing = findMatchingCanonicalFixture(store, {
      provider: 'API_FOOTBALL',
      externalId: extIdStr,
      homeTeamName: String(homeRaw.name),
      awayTeamName: String(awayRaw.name),
      leagueName,
      countryName,
      kickoffAt,
    });

    if (existing) {
      mergeIncomingFixtureSafely(
        existing,
        {
          provider: 'API_FOOTBALL',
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
          popular: statusInfo.status === 'LIVE' || statusInfo.status === 'HT' || priority <= 12,
          venue: venueName,
          venueCity,
          referee,
          season: seasonNum ?? null,
          round,
          statistics: parsedStats,
          events: parsedEvents,
          now,
        },
        store
      );
      fixtureIds.push(existing.id);
    } else {
      const fixtureId = buildCanonicalFixtureId('API_FOOTBALL', extIdStr);
      fixtureIds.push(fixtureId);
      const nextRecord: FixtureRecord = {
        id: fixtureId,
        internalFixtureId: fixtureId,
        externalId: extIdStr,
        highlightlyFixtureId: null,
        apiFootballFixtureId: extIdStr,
        provider: 'API_FOOTBALL',
        verifiedByProvider: null,
        providerUpdatedAt: now,
        leagueId: league.id,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        category: 'FOOTBALL',
        kickoffAt,
        status: statusInfo.status,
        statusShort: statusInfo.statusShort,
        statusLong,
        minute: statusInfo.minute,
        homeScore: Math.max(0, Number(goalsObj.home ?? 0) || 0),
        awayScore: Math.max(0, Number(goalsObj.away ?? 0) || 0),
        popular: statusInfo.status === 'LIVE' || statusInfo.status === 'HT' || priority <= 12,
        h2hHomeEdge: 0,
        venue: venueName,
        venueCity: venueCity ?? null,
        referee: referee ?? null,
        season: seasonNum ?? null,
        round: round ?? null,
        statistics: parsedStats,
        events: parsedEvents,
        updatedAt: now,
      };
      store.fixtures.unshift(nextRecord);
    }
    imported += 1;
  }

  return { imported, live, fixtureIds };
}

/**
 * Resolves either a friendly slug ("gpl", "epl"), an internal ID ("af-lg-39"),
 * or a raw numeric API-Football league ID ("39") into a numeric API-Football league ID.
 */
export function resolveApiFootballLeagueId(
  rawInput: string | undefined,
  store?: AppStoreData
): number | null {
  const clean = String(rawInput ?? '').trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const n = Number.parseInt(clean, 10);
    return n > 0 && n < 100_000 ? n : null;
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
      (l) => l.id.toLowerCase() === lower && l.provider === 'API_FOOTBALL' && l.externalId
    );
    if (found?.externalId && /^\d+$/.test(found.externalId)) {
      return Number.parseInt(found.externalId, 10);
    }
  }
  return null;
}

export function resolveApiFootballFixtureId(rawInput: string | undefined): string | null {
  const clean = String(rawInput ?? '').trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) return clean;
  const match = clean.match(/^af-(\d+)$/i);
  if (match) return match[1];
  return null;
}

export function resolveApiFootballTeamId(
  rawInput: string | undefined,
  store?: AppStoreData
): number | null {
  const clean = String(rawInput ?? '').trim();
  if (!clean) return null;
  if (/^\d+$/.test(clean)) {
    const n = Number.parseInt(clean, 10);
    return n > 0 && n < 1_000_000 ? n : null;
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

/**
 * Fetches real-time live matches directly from API-Football (/fixtures?live=all&timezone=Africa/Accra)
 * with 45-second server-side caching.
 */
export async function fetchApiFootballLiveFixtures(
  store: AppStoreData,
  options?: { forceRefresh?: boolean }
): Promise<{ fixtureIds: string[]; liveCount: number; fromCache: boolean; fetchedAt: string }> {
  const res = await callApiFootball<unknown[]>(
    '/fixtures',
    { live: 'all', timezone: GHANA_TIMEZONE },
    LIVE_CACHE_TTL_MS,
    options
  );
  const rows = Array.isArray(res.data) ? res.data : [];
  const merged = mergeApiFootballMatchesIntoStore(store, rows);

  // If a previously LIVE API-Football fixture is no longer in live=all, keep its last known score
  // until the next date sync confirms FT (avoids ghost LIVE badges sticking forever after 120m)
  const liveSet = new Set(merged.fixtureIds);
  const twoHoursAgo = Date.now() - 135 * 60_000;
  for (const f of store.fixtures) {
    if (
      f.provider === 'API_FOOTBALL' &&
      (f.status === 'LIVE' || f.status === 'HT') &&
      !liveSet.has(f.id) &&
      Date.parse(f.kickoffAt) < twoHoursAgo
    ) {
      f.status = 'FT';
      f.statusShort = 'FT';
      f.minute = 90;
    }
  }

  return {
    fixtureIds: merged.fixtureIds,
    liveCount: merged.live,
    fromCache: res.fromCache,
    fetchedAt: res.fetchedAt,
  };
}

/**
 * Fetches fixtures for a specific YYYY-MM-DD calendar date in Ghana time (Africa/Accra).
 */
export async function fetchApiFootballFixturesByDate(
  dateStr: string,
  store: AppStoreData,
  options?: { leagueExternalId?: number | null; season?: number | null; forceRefresh?: boolean }
): Promise<{ fixtureIds: string[]; imported: number; live: number; fromCache: boolean; fetchedAt: string }> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    throw new ApiFootballError('Date must use YYYY-MM-DD format.', 400, 'UPSTREAM_ERROR');
  }
  const todayAccra = getAccraDateString(0);
  const tomorrowAccra = getAccraDateString(1);
  const ttlMs =
    dateStr === todayAccra
      ? TODAY_CACHE_TTL_MS
      : dateStr === tomorrowAccra
        ? TOMORROW_CACHE_TTL_MS
        : UPCOMING_DATE_CACHE_TTL_MS;

  const params: Record<string, string | number | undefined> = {
    date: dateStr,
    timezone: GHANA_TIMEZONE,
  };
  if (options?.leagueExternalId) {
    params.league = options.leagueExternalId;
    const defaultSeason = getCurrentFootballSeasonYear();
    params.season =
      options.season ??
      (detectedPlanMaxSeason !== null && detectedPlanMaxSeason < defaultSeason
        ? detectedPlanMaxSeason
        : defaultSeason);
  }

  let res;
  try {
    res = await callApiFootball<unknown[]>('/fixtures', params, ttlMs, {
      forceRefresh: options?.forceRefresh,
    });
  } catch (err) {
    const planMax = !options?.season && options?.leagueExternalId ? extractPlanMaxSeason(err) : null;
    if (planMax !== null && params.season !== planMax) {
      detectedPlanMaxSeason = planMax;
      params.season = planMax;
      res = await callApiFootball<unknown[]>('/fixtures', params, ttlMs, {
        forceRefresh: options?.forceRefresh,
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
    fetchedAt: res.fetchedAt,
  };
}

/**
 * Fetches active football leagues & competition logos from API-Football (/leagues).
 */
export async function fetchApiFootballLeagues(
  store: AppStoreData,
  filters?: { country?: string; season?: number; search?: string; current?: boolean }
): Promise<{ leagues: ApiFootballLeagueSummary[]; fromCache: boolean; fetchedAt: string }> {
  const params: Record<string, string | number | boolean | undefined> = {};
  if (filters?.country) params.country = filters.country.trim().slice(0, 60);
  if (filters?.season && Number.isFinite(filters.season)) params.season = filters.season;
  if (filters?.search && filters.search.trim().length >= 3) {
    params.search = filters.search.trim().slice(0, 60);
  }
  if (!filters?.season && !filters?.search) {
    params.current = filters?.current ?? true;
  }

  const res = await callApiFootball<unknown[]>('/leagues', params, LEAGUES_CACHE_TTL_MS);
  const rows = Array.isArray(res.data) ? res.data : [];
  const leagues: ApiFootballLeagueSummary[] = [];

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const leagueObj = (item.league ?? {}) as Record<string, unknown>;
    const countryObj = (item.country ?? {}) as Record<string, unknown>;
    const seasonsArr = Array.isArray(item.seasons) ? (item.seasons as Array<Record<string, unknown>>) : [];
    const currentSeason =
      seasonsArr.find((s) => s.current === true) ?? seasonsArr[seasonsArr.length - 1];
    if (!leagueObj.id || !leagueObj.name) continue;

    const extId = String(leagueObj.id);
    const name = String(leagueObj.name);
    const country = String(countryObj.name ?? 'International');
    const logoUrl = sanitizeHttpsUrl(leagueObj.logo);
    const flagUrl = sanitizeHttpsUrl(countryObj.flag);
    const seasonYear = typeof currentSeason?.year === 'number' ? currentSeason.year : null;
    const priority = leaguePriorityForApiFootball(extId);

    const record = upsertLeague(store, 'API_FOOTBALL', extId, name, country, logoUrl, {
      flagUrl,
      season: seasonYear ?? undefined,
      priority,
    });

    leagues.push({
      id: record.id,
      externalId: extId,
      name,
      type: String(leagueObj.type ?? 'League'),
      country,
      countryCode: typeof countryObj.code === 'string' ? countryObj.code : null,
      logoUrl,
      flagUrl,
      season: seasonYear,
      priority,
    });
  }

  leagues.sort((a, b) => a.priority - b.priority || a.name.localeCompare(b.name));
  return { leagues, fromCache: res.fromCache, fetchedAt: res.fetchedAt };
}

/**
 * Fetches official league standings from API-Football (/standings?league=...&season=...).
 * Automatically tries the current season and falls back to adjacent season if the table is empty.
 */
export async function fetchApiFootballStandings(
  leagueInput: string,
  seasonInput: number | undefined,
  store: AppStoreData
): Promise<{
  leagueId: string;
  externalLeagueId: string;
  leagueName: string;
  leagueCountry: string;
  leagueLogo: string | null;
  season: number;
  standings: ApiFootballStandingEntry[];
  fromCache: boolean;
  fetchedAt: string;
}> {
  const numericLeagueId = resolveApiFootballLeagueId(leagueInput, store);
  if (!numericLeagueId) {
    throw new ApiFootballError(
      'Provide a valid league ID (e.g., 570 for Ghana Premier League, 39 for Premier League, 140 for La Liga, 2 for Champions League).',
      400,
      'UPSTREAM_ERROR'
    );
  }

  const defaultSeason = getCurrentFootballSeasonYear();
  const primarySeason =
    seasonInput && Number.isFinite(seasonInput) && seasonInput >= 2010 && seasonInput <= 2035
      ? seasonInput
      : detectedPlanMaxSeason !== null && detectedPlanMaxSeason < defaultSeason
        ? detectedPlanMaxSeason
        : defaultSeason;

  const seasonsToTry = seasonInput
    ? [primarySeason]
    : Array.from(new Set([primarySeason, primarySeason - 1, new Date().getUTCFullYear()]));

  let matchedPayload: Record<string, unknown> | null = null;
  let usedSeason = primarySeason;
  let fromCache = false;
  let fetchedAt = new Date().toISOString();
  let lastPlanError: unknown = null;

  for (let i = 0; i < seasonsToTry.length; i += 1) {
    const candidateSeason = seasonsToTry[i];
    try {
      const res = await callApiFootball<unknown[]>(
        '/standings',
        { league: numericLeagueId, season: candidateSeason },
        STANDINGS_CACHE_TTL_MS
      );
      fromCache = res.fromCache;
      fetchedAt = res.fetchedAt;
      const rows = Array.isArray(res.data) ? res.data : [];
      if (rows.length > 0 && rows[0] && typeof rows[0] === 'object') {
        const leagueNode = (rows[0] as Record<string, unknown>).league as
          | Record<string, unknown>
          | undefined;
        const groups = Array.isArray(leagueNode?.standings) ? leagueNode!.standings : [];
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
      leagueId: slugifyId('api_football-lg', numericLeagueId),
      externalLeagueId: String(numericLeagueId),
      leagueName: `League ${numericLeagueId}`,
      leagueCountry: 'International',
      leagueLogo: null,
      season: primarySeason,
      standings: [],
      fromCache,
      fetchedAt,
    };
  }

  const leagueName = String(matchedPayload.name ?? `League ${numericLeagueId}`);
  const leagueCountry = String(matchedPayload.country ?? 'International');
  const leagueLogo = sanitizeHttpsUrl(matchedPayload.logo);
  const leagueFlag = sanitizeHttpsUrl(matchedPayload.flag);
  const leagueRec = upsertLeague(store, 'API_FOOTBALL', numericLeagueId, leagueName, leagueCountry, leagueLogo, {
    flagUrl: leagueFlag,
    season: usedSeason,
  });

  const rawGroups = Array.isArray(matchedPayload.standings) ? matchedPayload.standings : [];
  const flattenedRows: unknown[] = [];
  for (const grp of rawGroups) {
    if (Array.isArray(grp)) flattenedRows.push(...grp);
    else if (grp && typeof grp === 'object') flattenedRows.push(grp);
  }

  const standings: ApiFootballStandingEntry[] = [];
  const storeRows: StandingRow[] = [];

  for (const rawRow of flattenedRows) {
    if (!rawRow || typeof rawRow !== 'object') continue;
    const row = rawRow as Record<string, unknown>;
    const teamObj = (row.team ?? {}) as Record<string, unknown>;
    const allObj = (row.all ?? {}) as Record<string, unknown>;
    const goalsObj = (allObj.goals ?? {}) as Record<string, unknown>;
    if (!teamObj.id || !teamObj.name) continue;

    const teamRec = upsertTeam(
      store,
      'API_FOOTBALL',
      String(teamObj.id),
      String(teamObj.name),
      leagueCountry,
      sanitizeHttpsUrl(teamObj.logo),
      { recentForm: typeof row.form === 'string' ? row.form : null }
    );

    const played = Number(allObj.played ?? 0) || 0;
    const won = Number(allObj.win ?? 0) || 0;
    const drawn = Number(allObj.draw ?? 0) || 0;
    const lost = Number(allObj.lose ?? 0) || 0;
    const gf = Number(goalsObj.for ?? 0) || 0;
    const ga = Number(goalsObj.against ?? 0) || 0;
    const gd = Number(row.goalsDiff ?? gf - ga) || 0;
    const points = Number(row.points ?? 0) || 0;
    const position = Number(row.rank ?? standings.length + 1) || standings.length + 1;
    const form = typeof row.form === 'string' ? row.form : null;
    const description = typeof row.description === 'string' ? row.description : null;
    const group = typeof row.group === 'string' ? row.group : null;

    standings.push({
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
        secondaryColor: teamRec.secondaryColor,
      },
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
      description,
    });
  }

  // Update store standings for this league
  store.standings = [
    ...store.standings.filter((s) => s.leagueId !== leagueRec.id),
    ...storeRows,
  ];

  return {
    leagueId: leagueRec.id,
    externalLeagueId: String(numericLeagueId),
    leagueName,
    leagueCountry,
    leagueLogo,
    season: usedSeason,
    standings,
    fromCache,
    fetchedAt,
  };
}

/**
 * Fetches team profiles, crests, and venue details from API-Football (/teams).
 */
export async function fetchApiFootballTeams(
  filters: { id?: string; league?: string; season?: number; search?: string },
  store: AppStoreData
): Promise<{ teams: ApiFootballTeamSummary[]; fromCache: boolean; fetchedAt: string }> {
  const params: Record<string, string | number | undefined> = {};
  const numericTeamId = resolveApiFootballTeamId(filters.id, store);
  const numericLeagueId = resolveApiFootballLeagueId(filters.league, store);
  const cleanSearch = (filters.search ?? '').trim().slice(0, 60);

  if (numericTeamId) {
    params.id = numericTeamId;
  } else if (numericLeagueId) {
    params.league = numericLeagueId;
    const defaultSeason = getCurrentFootballSeasonYear();
    params.season =
      filters.season && Number.isFinite(filters.season)
        ? filters.season
        : detectedPlanMaxSeason !== null && detectedPlanMaxSeason < defaultSeason
          ? detectedPlanMaxSeason
          : defaultSeason;
  } else if (cleanSearch.length >= 3) {
    params.search = cleanSearch;
  } else {
    throw new ApiFootballError(
      'Provide a team id, league id (e.g., league=39 or league=570), or search query of at least 3 characters.',
      400,
      'UPSTREAM_ERROR'
    );
  }

  let res;
  try {
    res = await callApiFootball<unknown[]>('/teams', params, TEAMS_CACHE_TTL_MS);
  } catch (err) {
    const planMax = !filters.season && numericLeagueId ? extractPlanMaxSeason(err) : null;
    if (planMax !== null && params.season !== planMax) {
      detectedPlanMaxSeason = planMax;
      params.season = planMax;
      res = await callApiFootball<unknown[]>('/teams', params, TEAMS_CACHE_TTL_MS);
    } else {
      throw err;
    }
  }
  const rows = Array.isArray(res.data) ? res.data : [];
  const teams: ApiFootballTeamSummary[] = [];

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const teamObj = (item.team ?? {}) as Record<string, unknown>;
    const venueObj = (item.venue ?? null) as Record<string, unknown> | null;
    if (!teamObj.id || !teamObj.name) continue;

    const logoUrl = sanitizeHttpsUrl(teamObj.logo);
    const country = String(teamObj.country ?? 'International');
    const founded = typeof teamObj.founded === 'number' ? teamObj.founded : null;
    const venueName = typeof venueObj?.name === 'string' ? venueObj.name : null;
    const venueCity = typeof venueObj?.city === 'string' ? venueObj.city : null;
    const venueCapacity = typeof venueObj?.capacity === 'number' ? venueObj.capacity : null;

    const rec = upsertTeam(store, 'API_FOOTBALL', String(teamObj.id), String(teamObj.name), country, logoUrl, {
      founded,
      venueName,
      venueCity,
      venueCapacity,
    });

    teams.push({
      id: rec.id,
      externalId: String(teamObj.id),
      name: rec.name,
      shortName: rec.shortName,
      code: typeof teamObj.code === 'string' ? teamObj.code : null,
      country,
      founded,
      national: Boolean(teamObj.national),
      logoUrl,
      venue: venueObj
        ? {
            id: typeof venueObj.id === 'number' ? venueObj.id : null,
            name: venueName,
            address: typeof venueObj.address === 'string' ? venueObj.address : null,
            city: venueCity,
            capacity: venueCapacity,
            surface: typeof venueObj.surface === 'string' ? venueObj.surface : null,
            imageUrl: sanitizeHttpsUrl(venueObj.image),
          }
        : null,
    });
  }

  return { teams, fromCache: res.fromCache, fetchedAt: res.fetchedAt };
}

/**
 * Fetches full match details (fixture metadata, events, statistics, lineups) from API-Football
 * using a SINGLE /fixtures?id=<id>&timezone=Africa/Accra call (API-Football returns events,
 * lineups, statistics, scores, venue, and referee together on single-fixture lookup — saving 3x quota!).
 */
export async function fetchApiFootballFixtureDetails(
  fixtureIdInput: string,
  store: AppStoreData
): Promise<ApiFootballFixtureDetailPayload> {
  const externalId = resolveApiFootballFixtureId(fixtureIdInput);
  if (!externalId) {
    throw new ApiFootballError(
      'Invalid fixture id. Expected an API-Football fixture ID (e.g., af-123456 or 123456).',
      400,
      'UPSTREAM_ERROR'
    );
  }

  const existing = store.fixtures.find((f) => f.id === `af-${externalId}`);
  const ttlMs =
    existing?.status === 'LIVE' || existing?.status === 'HT'
      ? DETAILS_LIVE_TTL_MS
      : existing?.status === 'FT'
        ? DETAILS_FT_TTL_MS
        : DETAILS_UPCOMING_TTL_MS;

  const res = await callApiFootball<unknown[]>(
    '/fixtures',
    { id: externalId, timezone: GHANA_TIMEZONE },
    ttlMs
  );
  const rows = Array.isArray(res.data) ? res.data : [];
  if (rows.length === 0 || !rows[0] || typeof rows[0] !== 'object') {
    throw new ApiFootballError(`Fixture ${externalId} not found in API-Football.`, 404, 'UPSTREAM_ERROR');
  }

  mergeApiFootballMatchesIntoStore(store, rows);

  const item = rows[0] as Record<string, unknown>;
  const fixtureObj = (item.fixture ?? {}) as Record<string, unknown>;
  const teamsObj = (item.teams ?? {}) as Record<string, unknown>;
  const homeObj = (teamsObj.home ?? {}) as Record<string, unknown>;
  const scoreObj = (item.score ?? {}) as Record<string, unknown>;
  const htObj = (scoreObj.halftime ?? null) as Record<string, unknown> | null;
  const ftObj = (scoreObj.fulltime ?? null) as Record<string, unknown> | null;
  const statusObj = (fixtureObj.status ?? {}) as Record<string, unknown>;
  const venueObj = (fixtureObj.venue ?? {}) as Record<string, unknown>;

  const events = parseApiFootballEvents(
    Array.isArray(item.events) ? item.events : [],
    String(homeObj.id ?? '')
  );
  const statistics = parseApiFootballStatistics(
    Array.isArray(item.statistics) ? item.statistics : [],
    String(homeObj.id ?? '')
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
    provider: 'API_FOOTBALL',
    timezone: 'Africa/Accra',
    events,
    statistics,
    lineups,
    referee: typeof fixtureObj.referee === 'string' ? fixtureObj.referee : null,
    venue: typeof venueObj.name === 'string' ? venueObj.name : null,
    venueCity: typeof venueObj.city === 'string' ? venueObj.city : null,
    statusShort: typeof statusObj.short === 'string' ? statusObj.short : null,
    statusLong: typeof statusObj.long === 'string' ? statusObj.long : null,
    halftimeScore: htObj
      ? {
          home: typeof htObj.home === 'number' ? htObj.home : null,
          away: typeof htObj.away === 'number' ? htObj.away : null,
        }
      : null,
    fulltimeScore: ftObj
      ? {
          home: typeof ftObj.home === 'number' ? ftObj.home : null,
          away: typeof ftObj.away === 'number' ? ftObj.away : null,
        }
      : null,
    fetchedAt: res.fetchedAt,
    fromCache: res.fromCache,
  };
}

// ---------- OPTIONAL SECONDARY HIGHLIGHTLY SUPPORT ----------
function mapHighlightlyStatus(rawState: unknown): { status: FixtureStatus; minute: number } {
  let desc = '';
  let clockNum = 0;

  if (typeof rawState === 'string') {
    desc = rawState;
  } else if (rawState && typeof rawState === 'object') {
    const obj = rawState as Record<string, unknown>;
    desc = String(obj.description ?? obj.status ?? obj.short ?? obj.period ?? '');
    const clockVal = obj.clock;
    if (typeof clockVal === 'number') clockNum = clockVal;
    else if (typeof clockVal === 'string') {
      const m = clockVal.match(/\d+/);
      if (m) clockNum = Number(m[0]);
    } else if (clockVal && typeof clockVal === 'object') {
      const min = (clockVal as Record<string, unknown>).minute;
      if (typeof min === 'number') clockNum = min;
    }
  }

  const upper = desc.toUpperCase();
  if (upper.includes('HALF TIME') || upper === 'HT' || upper.includes('HALFTIME') || upper.includes('BREAK')) {
    return { status: 'HT', minute: 45 };
  }
  if (
    upper.includes('LIVE') ||
    upper.includes('IN PLAY') ||
    upper.includes('IN_PLAY') ||
    upper.includes('FIRST HALF') ||
    upper.includes('SECOND HALF') ||
    upper.includes('EXTRA TIME') ||
    upper.includes('1H') ||
    upper.includes('2H') ||
    upper.includes('PENALT')
  ) {
    return { status: 'LIVE', minute: clockNum > 0 ? Math.min(120, clockNum) : 1 };
  }
  if (upper.includes('FINISH') || upper === 'FT' || upper === 'AET' || upper === 'PEN' || upper.includes('ENDED')) {
    return { status: 'FT', minute: 90 };
  }
  if (upper.includes('POSTPON')) return { status: 'POSTPONED', minute: 0 };
  if (upper.includes('CANCEL')) return { status: 'CANCELLED', minute: 0 };
  return { status: 'UPCOMING', minute: 0 };
}

function parseHighlightlyScore(item: Record<string, unknown>): { home: number; away: number } {
  const scoreObj =
    (item.score as Record<string, unknown> | undefined) ??
    ((item.state as Record<string, unknown> | undefined)?.score as Record<string, unknown> | undefined);
  if (scoreObj) {
    if (typeof scoreObj.home === 'number' || typeof scoreObj.away === 'number') {
      return {
        home: Math.max(0, Number(scoreObj.home ?? 0) || 0),
        away: Math.max(0, Number(scoreObj.away ?? 0) || 0),
      };
    }
    const current = scoreObj.current;
    if (typeof current === 'string' && current.includes('-')) {
      const [h, a] = current.split('-').map((x) => Number(x.trim()));
      return {
        home: Number.isFinite(h) ? Math.max(0, h) : 0,
        away: Number.isFinite(a) ? Math.max(0, a) : 0,
      };
    }
  }
  return { home: 0, away: 0 };
}

let lastHighlightlyLiveSync: SyncResult | null = null;

export function getLastHighlightlyLiveSync(): SyncResult | null {
  return lastHighlightlyLiveSync;
}

function parseHighlightlyEvents(
  rawEvents: unknown[],
  homeTeamId: string,
  homeTeamName: string
): NonNullable<FixtureRecord['events']> {
  const out: NonNullable<FixtureRecord['events']> = [];
  for (const raw of rawEvents) {
    if (!raw || typeof raw !== 'object') continue;
    const ev = raw as Record<string, unknown>;
    const rawTime = ev.time ?? ev.minute ?? 0;
    const timeStr = String(rawTime);
    const minMatch = timeStr.match(/(\d+)/);
    const extraMatch = timeStr.match(/\+(\d+)/);
    const minute = minMatch ? Number.parseInt(minMatch[1], 10) : 0;
    const extraMinute = extraMatch ? Number.parseInt(extraMatch[1], 10) : null;

    const teamObj = (ev.team ?? {}) as Record<string, unknown>;
    const evTeamId = String(teamObj.id ?? ev.teamId ?? '');
    const evTeamName = String(teamObj.name ?? '');
    const side: 'HOME' | 'AWAY' =
      (evTeamId && homeTeamId && evTeamId === homeTeamId) ||
      (evTeamName && homeTeamName && evTeamName.toLowerCase() === homeTeamName.toLowerCase())
        ? 'HOME'
        : 'AWAY';

    const typeStr = String(ev.type ?? ev.eventType ?? '').toUpperCase();
    const detail = String(ev.detail ?? ev.description ?? ev.type ?? '').trim();
    const player =
      typeof ev.player === 'string'
        ? ev.player
        : typeof (ev.player as Record<string, unknown> | undefined)?.name === 'string'
          ? String((ev.player as Record<string, unknown>).name)
          : '';
    const assist =
      typeof ev.assist === 'string'
        ? ev.assist
        : typeof (ev.assist as Record<string, unknown> | undefined)?.name === 'string'
          ? String((ev.assist as Record<string, unknown>).name)
          : '';

    let type: 'GOAL' | 'YELLOW' | 'RED' | 'SUB' | 'VAR' | 'OTHER' = 'OTHER';
    if (typeStr.includes('GOAL') || typeStr.includes('PENALTY')) type = 'GOAL';
    else if (typeStr.includes('RED')) type = 'RED';
    else if (typeStr.includes('YELLOW') || typeStr.includes('CARD')) type = 'YELLOW';
    else if (typeStr.includes('SUB')) type = 'SUB';
    else if (typeStr.includes('VAR')) type = 'VAR';

    const label =
      player && detail
        ? `${player} (${detail})${assist ? ` · Assist: ${assist}` : ''}`
        : player || detail || 'Match Event';

    out.push({
      minute: Math.max(0, Math.min(130, minute)),
      extraMinute,
      team: side,
      type,
      detail: detail || undefined,
      player: player || undefined,
      assist: assist || null,
      label,
    });
  }
  return out.slice(0, 60);
}

function parseHighlightlyStatistics(
  rawStats: unknown[],
  homeTeamId: string
): Array<{ label: string; home: string | number; away: string | number }> {
  if (!Array.isArray(rawStats) || rawStats.length === 0) return [];
  if (rawStats.length >= 2) {
    const first = rawStats[0] as Record<string, unknown>;
    const second = rawStats[1] as Record<string, unknown>;
    if (Array.isArray(first?.statistics) && Array.isArray(second?.statistics)) {
      const firstTeamId = String((first.team as Record<string, unknown> | undefined)?.id ?? '');
      const homeBlock = firstTeamId && firstTeamId === homeTeamId ? first : first;
      const awayBlock = homeBlock === first ? second : first;
      const homeList = (homeBlock.statistics ?? []) as Array<{
        displayName?: string;
        type?: string;
        value?: unknown;
      }>;
      const awayList = (awayBlock.statistics ?? []) as Array<{
        displayName?: string;
        type?: string;
        value?: unknown;
      }>;
      const awayMap = new Map<string, unknown>();
      for (const a of awayList) {
        const key = String(a.displayName ?? a.type ?? '').trim();
        if (key) awayMap.set(key, a.value ?? 0);
      }
      const merged: Array<{ label: string; home: string | number; away: string | number }> = [];
      for (const h of homeList) {
        const label = String(h.displayName ?? h.type ?? '').trim();
        if (!label) continue;
        const hv = h.value ?? 0;
        const av = awayMap.get(label) ?? 0;
        merged.push({
          label,
          home: typeof hv === 'number' || typeof hv === 'string' ? hv : '0',
          away: typeof av === 'number' || typeof av === 'string' ? av : '0',
        });
      }
      return merged.slice(0, 20);
    }
  }
  return [];
}

function mergeHighlightlyMatchesIntoStore(
  store: AppStoreData,
  rows: unknown[]
): { imported: number; live: number; liveFixtureIds: string[] } {
  let imported = 0;
  let live = 0;
  const liveFixtureIds: string[] = [];
  const now = new Date().toISOString();

  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const extId = item.id ?? item.matchId;
    const homeRaw = item.homeTeam as Record<string, unknown> | undefined;
    const awayRaw = item.awayTeam as Record<string, unknown> | undefined;
    if (!extId || !homeRaw?.name || !awayRaw?.name) continue;

    const leagueRaw = (item.league ?? {}) as Record<string, unknown>;
    const countryRaw = (item.country ?? leagueRaw.country ?? {}) as Record<string, unknown>;
    const countryName =
      typeof countryRaw === 'string' ? countryRaw : String(countryRaw.name ?? 'International');
    const leagueName = String(leagueRaw.name ?? 'Highlightly Football');

    const league = upsertLeague(
      store,
      'HIGHLIGHTLY',
      String(leagueRaw.id ?? leagueName),
      leagueName,
      countryName,
      sanitizeHttpsUrl(leagueRaw.logo),
      {
        flagUrl:
          typeof countryRaw === 'object' && countryRaw
            ? sanitizeHttpsUrl((countryRaw as Record<string, unknown>).logo)
            : null,
        season: typeof leagueRaw.season === 'number' ? leagueRaw.season : undefined,
      }
    );
    const homeTeam = upsertTeam(
      store,
      'HIGHLIGHTLY',
      String(homeRaw.id ?? homeRaw.name),
      String(homeRaw.name),
      countryName,
      sanitizeHttpsUrl(homeRaw.logo)
    );
    const awayTeam = upsertTeam(
      store,
      'HIGHLIGHTLY',
      String(awayRaw.id ?? awayRaw.name),
      String(awayRaw.name),
      countryName,
      sanitizeHttpsUrl(awayRaw.logo)
    );

    const stateObj = (item.state && typeof item.state === 'object' ? item.state : null) as
      | Record<string, unknown>
      | null;
    const stateInfo = mapHighlightlyStatus(item.state ?? item.status);
    let minute = stateInfo.minute;
    if (item.clock && typeof item.clock === 'object') {
      const m = (item.clock as Record<string, unknown>).minute;
      if (typeof m === 'number' && m > 0) minute = Math.min(120, m);
    }
    const scores = parseHighlightlyScore(item);
    const kickoffAt =
      typeof item.date === 'string' && !Number.isNaN(Date.parse(item.date))
        ? new Date(item.date).toISOString()
        : now;

    const extIdStr = String(extId);
    const rawEvents = Array.isArray(item.events) ? item.events : [];
    const parsedEvents =
      rawEvents.length > 0
        ? parseHighlightlyEvents(rawEvents, String(homeRaw.id ?? ''), String(homeRaw.name ?? ''))
        : [];
    const rawStats = Array.isArray(item.statistics) ? item.statistics : [];
    const parsedStats =
      rawStats.length > 0 ? parseHighlightlyStatistics(rawStats, String(homeRaw.id ?? '')) : [];

    const existing = findMatchingCanonicalFixture(store, {
      provider: 'HIGHLIGHTLY',
      externalId: extIdStr,
      homeTeamName: String(homeRaw.name),
      awayTeamName: String(awayRaw.name),
      leagueName,
      countryName,
      kickoffAt,
    });

    const statusLong =
      typeof stateObj?.description === 'string' ? stateObj.description : existing?.statusLong ?? null;
    const statusShort =
      stateInfo.status === 'HT'
        ? 'HT'
        : stateInfo.status === 'LIVE'
          ? minute > 45
            ? '2H'
            : '1H'
          : stateInfo.status === 'FT'
            ? 'FT'
            : 'NS';

    const venueObj = (item.venue && typeof item.venue === 'object' ? item.venue : null) as
      | Record<string, unknown>
      | null;

    const hlPopular =
      stateInfo.status === 'LIVE' ||
      stateInfo.status === 'HT' ||
      /premier league|champions league|la liga|serie a|bundesliga|ligue 1|europa|ghana|world cup|afcon/i.test(
        leagueName
      );

    if (existing) {
      mergeIncomingFixtureSafely(
        existing,
        {
          provider: 'HIGHLIGHTLY',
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
          venueCity: typeof venueObj?.city === 'string' ? venueObj.city : null,
          referee: typeof item.referee === 'string' ? item.referee : null,
          season: typeof leagueRaw.season === 'number' ? leagueRaw.season : null,
          round: typeof item.round === 'string' ? item.round : null,
          statistics: parsedStats,
          events: parsedEvents,
          now,
        },
        store
      );
      if (stateInfo.status === 'LIVE' || stateInfo.status === 'HT') {
        live += 1;
        liveFixtureIds.push(existing.id);
      }
    } else {
      const fixtureId = buildCanonicalFixtureId('HIGHLIGHTLY', extIdStr);
      if (stateInfo.status === 'LIVE' || stateInfo.status === 'HT') {
        live += 1;
        liveFixtureIds.push(fixtureId);
      }
      const nextRecord: FixtureRecord = {
        id: fixtureId,
        internalFixtureId: fixtureId,
        externalId: extIdStr,
        highlightlyFixtureId: extIdStr,
        apiFootballFixtureId: null,
        provider: 'HIGHLIGHTLY',
        verifiedByProvider: null,
        providerUpdatedAt: now,
        leagueId: league.id,
        homeTeamId: homeTeam.id,
        awayTeamId: awayTeam.id,
        category: 'FOOTBALL',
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
        venueCity: typeof venueObj?.city === 'string' ? venueObj.city : null,
        referee: typeof item.referee === 'string' ? item.referee : null,
        season: typeof leagueRaw.season === 'number' ? leagueRaw.season : null,
        round: typeof item.round === 'string' ? item.round : null,
        statistics: parsedStats,
        events: parsedEvents,
        updatedAt: now,
      };
      store.fixtures.unshift(nextRecord);
    }
    imported += 1;
  }

  return { imported, live, liveFixtureIds };
}

/**
 * Fetches live football matches from Highlightly via the centralized service
 * (30s shared TTL, deduplication, concurrency cap, 429 exponential backoff, stale-cache fallback).
 */
export async function fetchHighlightlyLiveFixtures(
  store: AppStoreData,
  options?: { forceRefresh?: boolean }
): Promise<{
  fixtureIds: string[];
  liveCount: number;
  imported: number;
  fromCache: boolean;
  stale: boolean;
  warning?: string;
  fetchedAt: string;
}> {
  const todayAccra = getAccraDateString(0);
  const res = await highlightlyService.request<{ data?: unknown[] } | unknown[]>(
    '/matches',
    {
      date: todayAccra,
      limit: HIGHLIGHTLY_MAX_PAGE_LIMIT,
      timezone: GHANA_TIMEZONE,
    },
    HIGHLIGHTLY_TTL.LIVE_MS,
    options
  );
  const rows = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as { data?: unknown[] })?.data)
      ? ((res.data as { data?: unknown[] }).data ?? [])
      : [];

  const merged = mergeHighlightlyMatchesIntoStore(store, rows);

  // Mark stale Highlightly live matches as FT if they are no longer live after 135 minutes
  const liveSet = new Set(merged.liveFixtureIds);
  const cutoff = Date.now() - 135 * 60_000;
  for (const f of store.fixtures) {
    if (
      f.provider === 'HIGHLIGHTLY' &&
      (f.status === 'LIVE' || f.status === 'HT') &&
      !liveSet.has(f.id) &&
      Date.parse(f.kickoffAt) < cutoff
    ) {
      f.status = 'FT';
      f.statusShort = 'FT';
      f.minute = 90;
    }
  }

  lastHighlightlyLiveSync = {
    ok: !res.stale,
    provider: 'HIGHLIGHTLY',
    status: res.stale ? 'ERROR' : 'SYNCED',
    message: res.warning
      ? res.warning
      : `${merged.live} live football match(es) streaming via Highlightly API (${todayAccra}, Africa/Accra).`,
    fixtureCount: merged.imported,
    liveCount: merged.live,
    syncedAt: res.fetchedAt,
  };

  return {
    fixtureIds: merged.liveFixtureIds,
    liveCount: merged.live,
    imported: merged.imported,
    fromCache: res.fromCache,
    stale: res.stale,
    warning: res.warning,
    fetchedAt: res.fetchedAt,
  };
}

/**
 * Fetches football fixtures for a given date from Highlightly via the centralized service (60s TTL).
 */
export async function fetchHighlightlyFixturesByDate(
  dateStr: string,
  store: AppStoreData,
  options?: { forceRefresh?: boolean }
): Promise<{
  imported: number;
  live: number;
  fromCache: boolean;
  stale: boolean;
  warning?: string;
  fetchedAt: string;
}> {
  const res = await highlightlyService.request<{ data?: unknown[] } | unknown[]>(
    '/matches',
    {
      date: dateStr,
      limit: HIGHLIGHTLY_MAX_PAGE_LIMIT,
      timezone: GHANA_TIMEZONE,
    },
    HIGHLIGHTLY_TTL.FIXTURES_MS,
    options
  );
  const rows = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as { data?: unknown[] })?.data)
      ? ((res.data as { data?: unknown[] }).data ?? [])
      : [];
  const merged = mergeHighlightlyMatchesIntoStore(store, rows);
  return {
    imported: merged.imported,
    live: merged.live,
    fromCache: res.fromCache,
    stale: res.stale,
    warning: res.warning,
    fetchedAt: res.fetchedAt,
  };
}

/**
 * Fetches leagues from Highlightly via the centralized service (18h TTL).
 */
export async function fetchHighlightlyLeagues(options?: {
  countryCode?: string;
  leagueName?: string;
}): Promise<{ data: unknown[]; fromCache: boolean; stale: boolean; fetchedAt: string; warning?: string }> {
  const res = await highlightlyService.request<{ data?: unknown[] } | unknown[]>(
    '/leagues',
    {
      countryCode: options?.countryCode,
      leagueName: options?.leagueName,
      limit: HIGHLIGHTLY_MAX_PAGE_LIMIT,
    },
    HIGHLIGHTLY_TTL.LEAGUES_AND_TEAMS_MS
  );
  const rows = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as { data?: unknown[] })?.data)
      ? ((res.data as { data?: unknown[] }).data ?? [])
      : [];
  return {
    data: rows,
    fromCache: res.fromCache,
    stale: res.stale,
    fetchedAt: res.fetchedAt,
    warning: res.warning,
  };
}

/**
 * Fetches teams from Highlightly via the centralized service (18h TTL).
 */
export async function fetchHighlightlyTeams(options?: {
  name?: string;
  countryCode?: string;
}): Promise<{ data: unknown[]; fromCache: boolean; stale: boolean; fetchedAt: string; warning?: string }> {
  const res = await highlightlyService.request<{ data?: unknown[] } | unknown[]>(
    '/teams',
    {
      name: options?.name,
      countryCode: options?.countryCode,
      limit: HIGHLIGHTLY_MAX_PAGE_LIMIT,
    },
    HIGHLIGHTLY_TTL.LEAGUES_AND_TEAMS_MS
  );
  const rows = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as { data?: unknown[] })?.data)
      ? ((res.data as { data?: unknown[] }).data ?? [])
      : [];
  return {
    data: rows,
    fromCache: res.fromCache,
    stale: res.stale,
    fetchedAt: res.fetchedAt,
    warning: res.warning,
  };
}

export async function fetchHighlightlyMatchDetails(
  fixtureIdInput: string,
  store: AppStoreData
): Promise<ApiFootballFixtureDetailPayload> {
  const clean = String(fixtureIdInput ?? '').trim();
  const match = clean.match(/^hl-(.+)$/i);
  const externalId = match ? match[1] : clean;
  if (!externalId || !/^[A-Za-z0-9_-]+$/.test(externalId)) {
    throw new HighlightlyError('Invalid Highlightly match ID.', 400, 'UPSTREAM_ERROR');
  }

  const existing = store.fixtures.find((f) => f.id === `hl-${externalId}`);
  const ttlMs =
    existing?.status === 'LIVE' || existing?.status === 'HT'
      ? HIGHLIGHTLY_TTL.MATCH_DETAILS_LIVE_MS
      : existing?.status === 'FT'
        ? HIGHLIGHTLY_TTL.MATCH_DETAILS_COMPLETED_MS
        : HIGHLIGHTLY_TTL.MATCH_DETAILS_UPCOMING_MS;

  const res = await highlightlyService.request<unknown>(
    `/matches/${encodeURIComponent(externalId)}`,
    {},
    ttlMs
  );
  const rawList = Array.isArray(res.data)
    ? res.data
    : Array.isArray((res.data as { data?: unknown[] })?.data)
      ? ((res.data as { data?: unknown[] }).data ?? [])
      : res.data && typeof res.data === 'object'
        ? [res.data]
        : [];

  if (rawList.length > 0) {
    mergeHighlightlyMatchesIntoStore(store, rawList);
  }

  const updated = store.fixtures.find((f) => f.id === `hl-${externalId}`);
  const item = (rawList[0] && typeof rawList[0] === 'object' ? rawList[0] : {}) as Record<
    string,
    unknown
  >;
  const venueObj = (item.venue && typeof item.venue === 'object' ? item.venue : null) as
    | Record<string, unknown>
    | null;

  return {
    fixtureId: `hl-${externalId}`,
    externalId,
    provider: 'HIGHLIGHTLY' as unknown as 'API_FOOTBALL',
    timezone: 'Africa/Accra',
    events: updated?.events ?? [],
    statistics: updated?.statistics ?? [],
    lineups: [],
    referee: updated?.referee ?? (typeof item.referee === 'string' ? item.referee : null),
    venue: updated?.venue ?? (typeof venueObj?.name === 'string' ? venueObj.name : null),
    venueCity: updated?.venueCity ?? (typeof venueObj?.city === 'string' ? venueObj.city : null),
    statusShort: updated?.statusShort ?? null,
    statusLong: updated?.statusLong ?? null,
    halftimeScore: null,
    fulltimeScore: null,
    fetchedAt: res.fetchedAt,
    fromCache: res.fromCache,
  };
}

/**
 * Syncs live, today's, and tomorrow's fixtures from the selected football provider
 * strictly using server-side env credentials and Ghana timezone (Africa/Accra).
 */
export async function syncFootballFixturesFromProvider(
  provider: FootballProviderCode,
  store?: AppStoreData,
  options?: { forceRefresh?: boolean }
): Promise<SyncResult> {
  const syncedAt = new Date().toISOString();

  if (provider === 'API_FOOTBALL') {
    const apiKey = readApiFootballKey();
    if (!apiKey) {
      const result: SyncResult = {
        ok: false,
        provider,
        status: 'UNCONFIGURED',
        message:
          'API_FOOTBALL_KEY is not configured in server environment variables. Add API_FOOTBALL_KEY in Vercel to stream live API-Football fixtures.',
        syncedAt,
      };
      lastSyncSummary = result;
      return result;
    }

    const todayAccra = getAccraDateString(0);
    const tomorrowAccra = getAccraDateString(1);
    const targetStore = store;

    try {
      let totalImported = 0;
      let totalLive = 0;

      // 1. Live matches (45s TTL)
      const liveRes = targetStore
        ? await fetchApiFootballLiveFixtures(targetStore, { forceRefresh: options?.forceRefresh })
        : {
            fixtureIds: [],
            liveCount: (
              await callApiFootball<unknown[]>(
                '/fixtures',
                { live: 'all', timezone: GHANA_TIMEZONE },
                LIVE_CACHE_TTL_MS,
                options
              )
            ).data.length,
            fromCache: false,
            fetchedAt: syncedAt,
          };
      totalLive = liveRes.liveCount;
      totalImported += liveRes.fixtureIds.length;

      // 2. Today's matches in Ghana time (5m TTL)
      if (targetStore) {
        const todayRes = await fetchApiFootballFixturesByDate(todayAccra, targetStore, {
          forceRefresh: options?.forceRefresh,
        });
        totalImported = Math.max(totalImported, todayRes.imported);
        totalLive = Math.max(totalLive, todayRes.live);

        // 3. Tomorrow's upcoming matches in Ghana time (15m TTL, best-effort so quota limits never break today)
        try {
          const tomorrowRes = await fetchApiFootballFixturesByDate(tomorrowAccra, targetStore, {
            forceRefresh: options?.forceRefresh,
          });
          totalImported += tomorrowRes.imported;
        } catch {
          // Non-fatal: today's and live matches already loaded
        }

        // Remove stale CATALOG football placeholders while keeping Highlightly live matches intact
        const realApiFootballCount = targetStore.fixtures.filter(
          (f) => f.category === 'FOOTBALL' && f.provider === 'API_FOOTBALL'
        ).length;
        if (realApiFootballCount > 0) {
          targetStore.fixtures = targetStore.fixtures.filter(
            (f) => f.category !== 'FOOTBALL' || f.provider === 'API_FOOTBALL' || f.provider === 'HIGHLIGHTLY'
          );
        }
        const liveNow = targetStore.fixtures.filter(
          (f) =>
            f.category === 'FOOTBALL' &&
            (f.provider === 'HIGHLIGHTLY' || f.provider === 'API_FOOTBALL') &&
            (f.status === 'LIVE' || f.status === 'HT')
        ).length;
        totalLive = liveNow;
        totalImported = realApiFootballCount;
      }

      const result: SyncResult = {
        ok: true,
        provider,
        status: 'SYNCED',
        message: `Synced ${totalImported} API-Football fixtures (${totalLive} live now) for ${todayAccra} & ${tomorrowAccra} (Africa/Accra).`,
        fixtureCount: totalImported,
        liveCount: totalLive,
        syncedAt,
      };
      lastSyncSummary = result;
      nextAllowedSyncAtMs.API_FOOTBALL = Date.now() + HEALTHY_SYNC_INTERVAL_MS;
      return result;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to sync fixtures from API-Football.';
      const result: SyncResult = {
        ok: false,
        provider,
        status: err instanceof ApiFootballError && err.code === 'UNCONFIGURED' ? 'UNCONFIGURED' : 'ERROR',
        message: msg,
        syncedAt,
      };
      lastSyncSummary = result;
      return result;
    }
  }

  // Highlightly sync — ALWAYS routed through centralized highlightlyService (never bypasses cache/429 control)
  const apiKey = readHighlightlyApiKey();
  if (!apiKey) {
    const result: SyncResult = {
      ok: false,
      provider,
      status: 'UNCONFIGURED',
      message: 'HIGHLIGHTLY_API_KEY is not configured in server environment variables.',
      syncedAt,
    };
    lastSyncSummary = result;
    return result;
  }

  const todayAccra = getAccraDateString(0);
  const tomorrowAccra = getAccraDateString(1);
  try {
    const syncRes = store
      ? await fetchHighlightlyFixturesByDate(todayAccra, store, {
          forceRefresh: options?.forceRefresh,
        })
      : await (async () => {
          const r = await highlightlyService.request<{ data?: unknown[] } | unknown[]>(
            '/matches',
            { date: todayAccra, limit: HIGHLIGHTLY_MAX_PAGE_LIMIT, timezone: GHANA_TIMEZONE },
            HIGHLIGHTLY_TTL.FIXTURES_MS,
            options
          );
          const rows = Array.isArray(r.data)
            ? r.data
            : Array.isArray((r.data as { data?: unknown[] })?.data)
              ? ((r.data as { data?: unknown[] }).data ?? [])
              : [];
          return {
            imported: rows.length,
            live: 0,
            fromCache: r.fromCache,
            stale: r.stale,
            warning: r.warning,
            fetchedAt: r.fetchedAt,
          };
        })();

    let totalImported = syncRes.imported;
    let totalLive = syncRes.live;

    if (store) {
      // Best-effort fetch of tomorrow's upcoming Highlightly matches (cached 60s+)
      try {
        const tomorrowRes = await fetchHighlightlyFixturesByDate(tomorrowAccra, store, {
          forceRefresh: options?.forceRefresh,
        });
        totalImported += tomorrowRes.imported;
      } catch {
        // Non-fatal: today's fixtures already loaded
      }

      // Remove fake CATALOG football placeholders once real provider matches exist
      const realFootballCount = store.fixtures.filter(
        (f) => f.category === 'FOOTBALL' && (f.provider === 'HIGHLIGHTLY' || f.provider === 'API_FOOTBALL')
      ).length;
      if (realFootballCount > 0) {
        store.fixtures = store.fixtures.filter(
          (f) =>
            f.category !== 'FOOTBALL' ||
            f.provider === 'HIGHLIGHTLY' ||
            f.provider === 'API_FOOTBALL' ||
            f.provider === 'ADMIN_PUBLISHED'
        );
      }

      deduplicateFootballFixturesInStore(store);

      totalLive = store.fixtures.filter(
        (f) =>
          f.category === 'FOOTBALL' &&
          (f.provider === 'HIGHLIGHTLY' || f.provider === 'API_FOOTBALL') &&
          (f.status === 'LIVE' || f.status === 'HT')
      ).length;
    }

    const result: SyncResult = {
      ok: !syncRes.stale,
      provider,
      status: syncRes.stale ? 'ERROR' : 'SYNCED',
      message: syncRes.warning
        ? syncRes.warning
        : totalImported === 0
          ? `Connected to Highlightly (${todayAccra}, Africa/Accra). No scheduled matches for this window.`
          : `Synced ${totalImported} Highlightly fixtures (${totalLive} live now${syncRes.fromCache ? ', served from cache' : ''}).`,
      fixtureCount: totalImported,
      liveCount: totalLive,
      syncedAt: syncRes.fetchedAt,
    };
    lastSyncSummary = result;
    nextAllowedSyncAtMs.HIGHLIGHTLY = Date.now() + HEALTHY_SYNC_INTERVAL_MS;
    return result;
  } catch (err) {
    nextAllowedSyncAtMs.HIGHLIGHTLY = Date.now() + ERROR_COOLDOWN_MS;
    const msg =
      err instanceof Error ? err.message : 'Unable to reach Highlightly API within the timeout window.';
    const result: SyncResult = {
      ok: false,
      provider,
      status: err instanceof HighlightlyError && err.code === 'UNCONFIGURED' ? 'UNCONFIGURED' : 'ERROR',
      message: msg,
      syncedAt,
    };
    lastSyncSummary = result;
    return result;
  }
}

export interface UnifiedFootballSyncOutcome {
  ok: boolean;
  requestedProvider: FootballProviderCode | 'UNIFIED';
  suppliedBy: FootballProviderCode | 'CACHE';
  providerLabel: string;
  failoverActive: boolean;
  failoverReason: string | null;
  fromCache: boolean;
  stale: boolean;
  lastUpdated: string;
  warning: string | null;
  primaryResult: SyncResult;
  secondaryResult: SyncResult | null;
  duplicatesRemoved: number;
}

let lastUnifiedSyncOutcome: UnifiedFootballSyncOutcome | null = null;

export function getLastUnifiedFootballSync(): UnifiedFootballSyncOutcome | null {
  return lastUnifiedSyncOutcome;
}

function isProviderKeyPresent(provider: FootballProviderCode): boolean {
  return provider === 'API_FOOTBALL'
    ? Boolean(readApiFootballKey())
    : Boolean(readHighlightlyApiKey());
}

/**
 * Primary-First Unified Football Sync with Automatic Secondary Failover:
 * - Primary: Highlightly (https://soccer.highlightly.net)
 * - Secondary: API-Football v3 (https://v3.football.api-sports.io)
 * - Empty fixture list (HTTP 200 with 0 items) is NEVER treated as an API failure.
 * - Supports selecting `HIGHLIGHTLY` or `API_FOOTBALL` independently for testing.
 */
export async function syncUnifiedFootballWithFailover(
  store: AppStoreData,
  options?: {
    providerOverride?: FootballProviderCode | 'UNIFIED';
    requestedDate?: string;
    leagueExternalId?: number | null;
    forceRefresh?: boolean;
    persistFn?: () => void;
  }
): Promise<UnifiedFootballSyncOutcome> {
  const requestedMode = options?.providerOverride ?? 'UNIFIED';
  const primaryProvider: FootballProviderCode =
    requestedMode === 'API_FOOTBALL'
      ? 'API_FOOTBALL'
      : requestedMode === 'HIGHLIGHTLY'
        ? 'HIGHLIGHTLY'
        : store.settings.activeFootballProvider === 'API_FOOTBALL' && !isProviderKeyPresent('HIGHLIGHTLY')
          ? 'API_FOOTBALL'
          : 'HIGHLIGHTLY';
  const secondaryProvider: FootballProviderCode =
    primaryProvider === 'HIGHLIGHTLY' ? 'API_FOOTBALL' : 'HIGHLIGHTLY';

  const runDateOrFullSync = async (prov: FootballProviderCode): Promise<SyncResult> => {
    const syncedAt = new Date().toISOString();
    if (options?.requestedDate) {
      try {
        if (prov === 'HIGHLIGHTLY') {
          if (!readHighlightlyApiKey()) {
            return {
              ok: false,
              provider: 'HIGHLIGHTLY',
              status: 'UNCONFIGURED',
              message: 'HIGHLIGHTLY_API_KEY is not configured.',
              syncedAt,
            };
          }
          const r = await fetchHighlightlyFixturesByDate(options.requestedDate, store, {
            forceRefresh: options.forceRefresh,
          });
          return {
            ok: !r.stale,
            provider: 'HIGHLIGHTLY',
            status: r.stale ? 'ERROR' : 'SYNCED',
            message:
              r.warning ??
              `Synced ${r.imported} Highlightly fixture(s) for ${options.requestedDate} (Africa/Accra).`,
            fixtureCount: r.imported,
            liveCount: r.live,
            syncedAt: r.fetchedAt,
          };
        }
        if (!readApiFootballKey()) {
          return {
            ok: false,
            provider: 'API_FOOTBALL',
            status: 'UNCONFIGURED',
            message: 'API_FOOTBALL_KEY is not configured.',
            syncedAt,
          };
        }
        const r = await fetchApiFootballFixturesByDate(options.requestedDate, store, {
          leagueExternalId: options.leagueExternalId,
          forceRefresh: options.forceRefresh,
        });
        return {
          ok: true,
          provider: 'API_FOOTBALL',
          status: 'SYNCED',
          message: `Synced ${r.imported} API-Football fixture(s) for ${options.requestedDate} (Africa/Accra).`,
          fixtureCount: r.imported,
          liveCount: r.live,
          syncedAt: r.fetchedAt,
        };
      } catch (err) {
        return {
          ok: false,
          provider: prov,
          status: 'ERROR',
          message: err instanceof Error ? err.message : `Unable to sync ${prov}.`,
          syncedAt,
        };
      }
    }
    return syncFootballFixturesFromProvider(prov, store, { forceRefresh: options?.forceRefresh });
  };

  // Explicit single-provider mode (for independent provider testing)
  if (requestedMode === 'HIGHLIGHTLY' || requestedMode === 'API_FOOTBALL') {
    const primaryRes = await runDateOrFullSync(requestedMode);
    const duplicatesRemoved = deduplicateFootballFixturesInStore(store);
    if (primaryRes.ok && options?.persistFn) options.persistFn();
    const outcome: UnifiedFootballSyncOutcome = {
      ok: primaryRes.ok,
      requestedProvider: requestedMode,
      suppliedBy: requestedMode,
      providerLabel: requestedMode === 'HIGHLIGHTLY' ? 'Highlightly' : 'API-Football',
      failoverActive: false,
      failoverReason: null,
      fromCache: false,
      stale: !primaryRes.ok,
      lastUpdated: primaryRes.syncedAt,
      warning: primaryRes.ok ? null : primaryRes.message,
      primaryResult: primaryRes,
      secondaryResult: null,
      duplicatesRemoved,
    };
    return outcome;
  }

  // Unified Primary -> Secondary Failover mode
  const primaryRes = await runDateOrFullSync(primaryProvider);
  let secondaryRes: SyncResult | null = null;
  let failoverActive = false;
  let failoverReason: string | null = null;
  let suppliedBy: FootballProviderCode | 'CACHE' = primaryProvider;

  // Fail over ONLY on real failure/unconfigured (NEVER when primary returns HTTP 200 with 0 fixtures)
  if (!primaryRes.ok) {
    failoverReason = primaryRes.message;
    if (isProviderKeyPresent(secondaryProvider)) {
      secondaryRes = await runDateOrFullSync(secondaryProvider);
      if (secondaryRes.ok) {
        failoverActive = true;
        suppliedBy = secondaryProvider;
      } else {
        suppliedBy = 'CACHE';
      }
    } else {
      suppliedBy = 'CACHE';
    }
  }

  const duplicatesRemoved = deduplicateFootballFixturesInStore(store);
  const overallOk = primaryRes.ok || Boolean(secondaryRes?.ok);
  if (overallOk && options?.persistFn) options.persistFn();

  const effectiveRes = failoverActive && secondaryRes ? secondaryRes : primaryRes;
  const providerLabel =
    suppliedBy === 'HIGHLIGHTLY'
      ? 'Highlightly'
      : suppliedBy === 'API_FOOTBALL'
        ? failoverActive
          ? 'API-Football (Failover)'
          : 'API-Football'
        : 'Cached Snapshot';

  const outcome: UnifiedFootballSyncOutcome = {
    ok: overallOk,
    requestedProvider: 'UNIFIED',
    suppliedBy,
    providerLabel,
    failoverActive,
    failoverReason,
    fromCache: suppliedBy === 'CACHE',
    stale: !overallOk,
    lastUpdated: effectiveRes.syncedAt,
    warning: overallOk
      ? failoverActive
        ? `Primary provider temporarily unavailable; seamlessly displaying verified data from ${secondaryProvider === 'API_FOOTBALL' ? 'API-Football' : 'Highlightly'}.`
        : null
      : primaryRes.message,
    primaryResult: primaryRes,
    secondaryResult: secondaryRes,
    duplicatesRemoved,
  };
  lastUnifiedSyncOutcome = outcome;
  return outcome;
}

/**
 * Automatically refreshes live and scheduled football fixtures using Highlightly (primary)
 * with automatic failover to API-Football (secondary) approximately every 45s.
 */
export async function maybeAutoSyncActiveFootballProvider(
  store: AppStoreData,
  persistFn: () => void
): Promise<void> {
  const primary: FootballProviderCode =
    store.settings.activeFootballProvider === 'API_FOOTBALL' && !isProviderKeyPresent('HIGHLIGHTLY')
      ? 'API_FOOTBALL'
      : isProviderKeyPresent('HIGHLIGHTLY')
        ? 'HIGHLIGHTLY'
        : isProviderKeyPresent('API_FOOTBALL')
          ? 'API_FOOTBALL'
          : 'HIGHLIGHTLY';

  if (!isProviderKeyPresent('HIGHLIGHTLY') && !isProviderKeyPresent('API_FOOTBALL')) {
    lastSyncSummary = {
      ok: false,
      provider: 'HIGHLIGHTLY',
      status: 'UNCONFIGURED',
      message:
        'HIGHLIGHTLY_API_KEY and API_FOOTBALL_KEY are not configured on this server. Add credentials in Vercel Environment Variables to stream live football matches.',
      syncedAt: new Date().toISOString(),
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

  inFlightSync = syncUnifiedFootballWithFailover(store, { persistFn })
    .then((outcome) => (outcome.failoverActive && outcome.secondaryResult ? outcome.secondaryResult : outcome.primaryResult))
    .finally(() => {
      inFlightSync = null;
    });
  await inFlightSync;
}
