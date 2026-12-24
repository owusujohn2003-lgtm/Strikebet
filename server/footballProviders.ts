import type {
  AppStoreData,
  FixtureRecord,
  FixtureStatus,
  FootballProviderCode,
  LeagueRecord,
  TeamRecord,
} from './types.ts';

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

const PROVIDER_HOSTS: Record<FootballProviderCode, string> = {
  HIGHLIGHTLY: 'sports.highlightly.net',
  API_FOOTBALL: 'v3.football.api-sports.io',
};

const ALLOWED_HIGHLIGHTLY_HOSTS = new Set([
  'sports.highlightly.net',
  'football-highlights-api.p.rapidapi.com',
]);

const DEFAULT_HIGHLIGHTLY_BASE_URL = 'https://sports.highlightly.net/football';

export function getHighlightlyBaseUrl(): string {
  const raw = process.env.HIGHLIGHTLY_BASE_URL?.trim();
  if (!raw) return DEFAULT_HIGHLIGHTLY_BASE_URL;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' && ALLOWED_HIGHLIGHTLY_HOSTS.has(parsed.hostname.toLowerCase())) {
      return parsed.toString().replace(/\/+$/, '');
    }
  } catch {
    // Fall back to canonical base URL if env var is malformed
  }
  return DEFAULT_HIGHLIGHTLY_BASE_URL;
}

export function getAccraDateString(offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Accra',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(target);
  } catch {
    return target.toISOString().slice(0, 10);
  }
}

const HEALTHY_SYNC_INTERVAL_MS = 60_000; // Refresh live scores and fixtures approximately every 60s
const RATE_LIMIT_COOLDOWN_MS = 10 * 60_000;
const ERROR_COOLDOWN_MS = 2 * 60_000;

let lastSyncSummary: SyncResult | null = null;
let inFlightSync: Promise<SyncResult> | null = null;
const nextAllowedSyncAtMs: Record<FootballProviderCode, number> = {
  HIGHLIGHTLY: 0,
  API_FOOTBALL: 0,
};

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

export function getLastFootballSync(): SyncResult | null {
  return lastSyncSummary;
}

export function readHighlightlyApiKey(): string {
  return (
    process.env.HIGHLIGHTLY_API_KEY?.trim() ||
    process.env.HIGHLIGHTLY_KEY?.trim() ||
    process.env.RAPIDAPI_KEY?.trim() ||
    process.env.X_RAPIDAPI_KEY?.trim() ||
    ''
  );
}

export function getFootballProviderStatuses(): ProviderStatusInfo[] {
  const highlightlyConfigured = Boolean(readHighlightlyApiKey());
  return [
    {
      code: 'HIGHLIGHTLY',
      name: 'Highlightly Football API',
      baseUrl: getHighlightlyBaseUrl(),
      configured: highlightlyConfigured,
      envKeyName: 'HIGHLIGHTLY_API_KEY',
      capabilities: [
        'Live in-play matches & scores',
        'Today, upcoming & completed fixtures',
        'Multi-league coverage & pagination',
        'Team metadata & logos',
        'Competition badges',
        'Africa/Accra timezone support',
      ],
      docsUrl: 'https://highlightly.net/documentation/football/',
      mode: highlightlyConfigured ? 'LIVE_API' : 'UNCONFIGURED',
    },
    {
      code: 'API_FOOTBALL',
      name: 'API-Football (v3)',
      baseUrl: 'https://v3.football.api-sports.io',
      configured: Boolean(process.env.API_FOOTBALL_KEY?.trim()),
      envKeyName: 'API_FOOTBALL_KEY',
      capabilities: [
        'Live & upcoming fixtures',
        'Match events & lineups',
        'League tables',
        'Head-to-head statistics',
        'Predictions & results',
      ],
      docsUrl: 'https://www.api-football.com/documentation-v3',
      mode: process.env.API_FOOTBALL_KEY?.trim() ? 'LIVE_API' : 'UNCONFIGURED',
    },
  ];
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
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return palette[Math.abs(hash) % palette.length] || fallback;
}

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
  if (
    upper.includes('HALF TIME') ||
    upper === 'HT' ||
    upper.includes('HALFTIME') ||
    upper.includes('BREAK')
  ) {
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
  if (
    upper.includes('FINISH') ||
    upper === 'FT' ||
    upper === 'AET' ||
    upper === 'PEN' ||
    upper.includes('ENDED')
  ) {
    return { status: 'FT', minute: 90 };
  }
  if (upper.includes('POSTPON')) return { status: 'POSTPONED', minute: 0 };
  if (upper.includes('CANCEL')) return { status: 'CANCELLED', minute: 0 };
  return { status: 'UPCOMING', minute: 0 };
}

function parseHighlightlyScore(item: Record<string, unknown>): { home: number; away: number } {
  const scoreObj =
    (item.score as Record<string, unknown> | undefined) ??
    ((item.state as Record<string, unknown> | undefined)?.score as
      | Record<string, unknown>
      | undefined);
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

function parseHighlightlyStatistics(
  rawStats: unknown
): Array<{ label: string; home: string | number; away: string | number }> {
  if (!Array.isArray(rawStats)) return [];
  const results: Array<{ label: string; home: string | number; away: string | number }> = [];
  for (const entry of rawStats) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const label = String(obj.displayName ?? obj.name ?? obj.type ?? obj.label ?? '').trim();
    if (!label) continue;
    const homeVal = obj.home ?? obj.homeValue ?? obj.valueHome;
    const awayVal = obj.away ?? obj.awayValue ?? obj.valueAway;
    if (homeVal === undefined && awayVal === undefined) continue;
    results.push({
      label,
      home: typeof homeVal === 'number' || typeof homeVal === 'string' ? homeVal : String(homeVal ?? '-'),
      away: typeof awayVal === 'number' || typeof awayVal === 'string' ? awayVal : String(awayVal ?? '-'),
    });
  }
  return results.slice(0, 16);
}

function upsertTeam(
  store: AppStoreData,
  provider: FootballProviderCode,
  externalId: string | number,
  name: string,
  country: string,
  logoUrl?: string | null
): TeamRecord {
  const id = slugifyId(`${provider.toLowerCase()}-tm`, externalId || name);
  let team = store.teams.find((t) => t.id === id);
  const shortName = name
    .replace(/\b(FC|CF|SC|AC|AS|CD|Club|United|City)\b/gi, '')
    .trim()
    .slice(0, 3)
    .toUpperCase() || name.slice(0, 3).toUpperCase();
  if (!team) {
    team = {
      id,
      externalId: String(externalId),
      provider,
      name,
      shortName,
      country,
      logoUrl: logoUrl ?? null,
      primaryColor: parseColorFromName(name, '#DC2626'),
      secondaryColor: '#0F172A',
      rating: 1620,
      avgGoalsScored: 1.45,
      avgGoalsConceded: 1.25,
      recentForm: 'WDLWW',
    };
    store.teams.push(team);
  } else {
    team.name = name;
    if (logoUrl) team.logoUrl = logoUrl;
  }
  return team;
}

function upsertLeague(
  store: AppStoreData,
  provider: FootballProviderCode,
  externalId: string | number,
  name: string,
  country: string,
  logoUrl?: string | null
): LeagueRecord {
  const id = slugifyId(`${provider.toLowerCase()}-lg`, externalId || name);
  let league = store.leagues.find((l) => l.id === id);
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
      accentColor: parseColorFromName(name, '#DC2626'),
      priority: 1,
    };
    store.leagues.unshift(league);
  } else {
    league.name = name;
    league.country = country;
    if (logoUrl) league.logoUrl = logoUrl;
  }
  return league;
}

function mergeHighlightlyMatchesIntoStore(
  store: AppStoreData,
  rows: unknown[]
): { imported: number; live: number } {
  let imported = 0;
  let live = 0;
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
      typeof countryRaw === 'string'
        ? countryRaw
        : String(countryRaw.name ?? 'International');
    const leagueName = String(leagueRaw.name ?? 'Highlightly Football');

    const league = upsertLeague(
      store,
      'HIGHLIGHTLY',
      String(leagueRaw.id ?? leagueName),
      leagueName,
      countryName,
      sanitizeHttpsUrl(leagueRaw.logo)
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

    const stateInfo = mapHighlightlyStatus(item.state ?? item.status);
    // Also attach clock from top-level item.clock if present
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

    if (stateInfo.status === 'LIVE' || stateInfo.status === 'HT') live += 1;

    const parsedStats = parseHighlightlyStatistics(item.statistics);
    const roundLabel = typeof item.round === 'string' && item.round.trim() ? item.round.trim() : null;

    const fixtureId = `hl-${String(extId)}`;
    const existing = store.fixtures.find((f) => f.id === fixtureId);
    const nextRecord: FixtureRecord = {
      id: fixtureId,
      externalId: String(extId),
      provider: 'HIGHLIGHTLY',
      leagueId: league.id,
      homeTeamId: homeTeam.id,
      awayTeamId: awayTeam.id,
      category: 'FOOTBALL',
      kickoffAt,
      status: stateInfo.status,
      minute,
      homeScore: scores.home,
      awayScore: scores.away,
      popular: stateInfo.status === 'LIVE' || stateInfo.status === 'HT',
      h2hHomeEdge: existing?.h2hHomeEdge ?? 0,
      venue: String((item.venue as Record<string, unknown> | undefined)?.name ?? leagueName),
      round: roundLabel ?? existing?.round ?? null,
      statistics: parsedStats.length > 0 ? parsedStats : existing?.statistics ?? [],
      events: existing?.events ?? [],
      updatedAt: now,
    };

    if (existing) {
      Object.assign(existing, nextRecord);
    } else {
      store.fixtures.unshift(nextRecord);
    }
    imported += 1;
  }

  return { imported, live };
}

function mergeApiFootballMatchesIntoStore(
  store: AppStoreData,
  rows: unknown[]
): { imported: number; live: number } {
  let imported = 0;
  let live = 0;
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
    const league = upsertLeague(
      store,
      'API_FOOTBALL',
      String(leagueObj.id ?? leagueName),
      leagueName,
      countryName,
      sanitizeHttpsUrl(leagueObj.logo)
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
    const shortStatus = String(statusObj.short ?? 'NS').toUpperCase();
    const elapsed = Number(statusObj.elapsed ?? 0) || 0;
    let status: FixtureStatus = 'UPCOMING';
    if (shortStatus === 'HT') status = 'HT';
    else if (['1H', '2H', 'ET', 'BT', 'P', 'LIVE'].includes(shortStatus)) status = 'LIVE';
    else if (['FT', 'AET', 'PEN'].includes(shortStatus)) status = 'FT';
    else if (shortStatus === 'PST') status = 'POSTPONED';
    else if (shortStatus === 'CANC' || shortStatus === 'ABD') status = 'CANCELLED';

    if (status === 'LIVE' || status === 'HT') live += 1;

    const fixtureId = `af-${String(fixtureObj.id)}`;
    const existing = store.fixtures.find((f) => f.id === fixtureId);
    const nextRecord: FixtureRecord = {
      id: fixtureId,
      externalId: String(fixtureObj.id),
      provider: 'API_FOOTBALL',
      leagueId: league.id,
      homeTeamId: homeTeam.id,
      awayTeamId: awayTeam.id,
      category: 'FOOTBALL',
      kickoffAt:
        typeof fixtureObj.date === 'string' && !Number.isNaN(Date.parse(fixtureObj.date))
          ? new Date(fixtureObj.date).toISOString()
          : now,
      status,
      minute: status === 'HT' ? 45 : elapsed,
      homeScore: Math.max(0, Number(goalsObj.home ?? 0) || 0),
      awayScore: Math.max(0, Number(goalsObj.away ?? 0) || 0),
      popular: status === 'LIVE' || status === 'HT',
      h2hHomeEdge: 0,
      venue: String((fixtureObj.venue as Record<string, unknown> | undefined)?.name ?? leagueName),
      events: existing?.events ?? [],
      updatedAt: now,
    };

    if (existing) Object.assign(existing, nextRecord);
    else store.fixtures.unshift(nextRecord);
    imported += 1;
  }

  return { imported, live };
}

/**
 * Queries the selected official football API strictly using server-side env credentials
 * and an allowlisted hostname (zero SSRF surface, zero frontend secret exposure).
 */
export async function syncFootballFixturesFromProvider(
  provider: FootballProviderCode,
  store?: AppStoreData
): Promise<SyncResult> {
  const syncedAt = new Date().toISOString();
  const allowedHost = PROVIDER_HOSTS[provider];

  if (provider === 'HIGHLIGHTLY') {
    const apiKey = readHighlightlyApiKey();
    if (!apiKey) {
      const result: SyncResult = {
        ok: false,
        provider,
        status: 'UNCONFIGURED',
        message:
          'HIGHLIGHTLY_API_KEY is not configured in server environment variables. Add it to stream live Highlightly Football matches.',
        syncedAt,
      };
      lastSyncSummary = result;
      return result;
    }

    const baseUrl = getHighlightlyBaseUrl();
    const baseHost = new URL(baseUrl).hostname;
    const todayAccra = getAccraDateString(0);
    const tomorrowAccra = getAccraDateString(1);
    const pageLimit = 100;
    const maxPagesToday = 2; // Up to 200 matches for today (live, upcoming, completed)
    const maxPagesTomorrow = 1; // Up to 100 upcoming matches for tomorrow

    const fetchHighlightlyPage = async (
      dateStr: string,
      offset: number,
      includeTimezone: boolean
    ): Promise<Response> => {
      const targetUrl = new URL(`${baseUrl}/matches`);
      targetUrl.searchParams.set('date', dateStr);
      targetUrl.searchParams.set('limit', String(pageLimit));
      targetUrl.searchParams.set('offset', String(offset));
      if (includeTimezone) {
        targetUrl.searchParams.set('timezone', 'Africa/Accra');
      }

      let response = await fetch(targetUrl.toString(), {
        headers: {
          'x-rapidapi-key': apiKey,
          'x-rapidapi-host': baseHost,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });

      // Fallback if timezone parameter is rejected with 400
      if (response.status === 400 && includeTimezone) {
        targetUrl.searchParams.delete('timezone');
        response = await fetch(targetUrl.toString(), {
          headers: {
            'x-rapidapi-key': apiKey,
            'x-rapidapi-host': baseHost,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10000),
        });
      }

      // Some Highlightly plans use direct x-api-key header
      if (response.status === 401 || response.status === 403) {
        response = await fetch(targetUrl.toString(), {
          headers: {
            'x-api-key': apiKey,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10000),
        });
      }

      // RapidAPI Marketplace Highlightly host fallback
      if (
        (response.status === 401 || response.status === 403 || response.status === 404) &&
        baseHost !== 'football-highlights-api.p.rapidapi.com'
      ) {
        const rapidHost = 'football-highlights-api.p.rapidapi.com';
        const rapidUrl = new URL(`https://${rapidHost}/matches`);
        rapidUrl.searchParams.set('date', dateStr);
        rapidUrl.searchParams.set('limit', String(pageLimit));
        rapidUrl.searchParams.set('offset', String(offset));
        if (includeTimezone) rapidUrl.searchParams.set('timezone', 'Africa/Accra');
        response = await fetch(rapidUrl.toString(), {
          headers: {
            'x-rapidapi-key': apiKey,
            'x-rapidapi-host': rapidHost,
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10000),
        });
      }

      return response;
    };

    try {
      const allRows: unknown[] = [];
      let pagesFetched = 0;

      const fetchDatePages = async (dateStr: string, maxPages: number) => {
        for (let page = 0; page < maxPages; page += 1) {
          const offset = page * pageLimit;
          const response = await fetchHighlightlyPage(dateStr, offset, true);
          if (!response.ok) {
            if (allRows.length > 0) {
              // We already collected valid fixtures from an earlier page; stop pagination cleanly
              break;
            }
            const isRateLimit = response.status === 429;
            const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
            const cooldownMs = isRateLimit
              ? Math.max(RATE_LIMIT_COOLDOWN_MS, retryAfterMs)
              : ERROR_COOLDOWN_MS;
            nextAllowedSyncAtMs[provider] = Date.now() + cooldownMs;
            const waitMins = Math.ceil(cooldownMs / 60_000);
            const result: SyncResult = {
              ok: false,
              provider,
              status: 'ERROR',
              message: isRateLimit
                ? `Highlightly API rate limit reached (HTTP 429). Auto-sync paused for ${waitMins} min; cached real fixtures remain active.`
                : `Highlightly API responded with HTTP ${response.status}. Auto-sync paused for ${waitMins} min; verify HIGHLIGHTLY_API_KEY and HIGHLIGHTLY_BASE_URL.`,
              syncedAt,
            };
            if (isRateLimit) {
              console.info(
                `[football] Highlightly quota rate-limited (HTTP 429); paused for ${waitMins}m, serving cached real fixtures.`
              );
            } else {
              console.warn(
                `[football] Highlightly sync failed: HTTP ${response.status} (cooldown ${waitMins}m)`
              );
            }
            lastSyncSummary = result;
            return { aborted: true as const, result };
          }

          const payload = (await response.json().catch(() => ({}))) as {
            data?: unknown[];
            pagination?: { totalCount?: number; limit?: number; offset?: number };
          };
          const rows = Array.isArray(payload?.data) ? payload.data : [];
          allRows.push(...rows);
          pagesFetched += 1;

          const totalCount = Number(payload?.pagination?.totalCount ?? 0);
          const hasMoreByTotal = totalCount > 0 && offset + rows.length < totalCount;
          const hasMoreByFullPage = rows.length >= pageLimit;
          if (!hasMoreByTotal && !hasMoreByFullPage) {
            break;
          }
        }
        return { aborted: false as const };
      };

      const todayRes = await fetchDatePages(todayAccra, maxPagesToday);
      if (todayRes.aborted) {
        return todayRes.result;
      }

      // Also fetch tomorrow's upcoming fixtures (best-effort; never fails today's sync)
      try {
        await fetchDatePages(tomorrowAccra, maxPagesTomorrow);
      } catch {
        // Ignore secondary tomorrow fetch failure when today already succeeded
      }

      let merged = { imported: allRows.length, live: 0 };
      if (store && allRows.length > 0) {
        merged = mergeHighlightlyMatchesIntoStore(store, allRows);
      }

      const result: SyncResult = {
        ok: true,
        provider,
        status: 'SYNCED',
        message: `Synced ${merged.imported} real Highlightly fixtures (${merged.live} live now) across ${pagesFetched} page(s) for ${todayAccra} & ${tomorrowAccra} (Africa/Accra).`,
        fixtureCount: merged.imported,
        liveCount: merged.live,
        syncedAt,
      };
      lastSyncSummary = result;
      nextAllowedSyncAtMs[provider] = Date.now() + HEALTHY_SYNC_INTERVAL_MS;
      return result;
    } catch (err) {
      nextAllowedSyncAtMs[provider] = Date.now() + ERROR_COOLDOWN_MS;
      console.warn(
        '[football] Highlightly network/timeout error:',
        err instanceof Error ? err.message : 'unknown'
      );
      const result: SyncResult = {
        ok: false,
        provider,
        status: 'ERROR',
        message: 'Unable to reach Highlightly API within the timeout window.',
        syncedAt,
      };
      lastSyncSummary = result;
      return result;
    }
  }

  const apiKey = process.env.API_FOOTBALL_KEY?.trim();
  if (!apiKey) {
    const result: SyncResult = {
      ok: false,
      provider,
      status: 'UNCONFIGURED',
      message:
        'API_FOOTBALL_KEY is not configured in server Secrets. Add it to enable live API-Football syncing.',
      syncedAt,
    };
    lastSyncSummary = result;
    return result;
  }

  const today = new Date().toISOString().slice(0, 10);
  const url = new URL(`https://${allowedHost}/fixtures`);
  url.searchParams.set('date', today);

  try {
    const response = await fetch(url.toString(), {
      headers: {
        'x-apisports-key': apiKey,
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      const isRateLimit = response.status === 429;
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
      const cooldownMs = isRateLimit
        ? Math.max(RATE_LIMIT_COOLDOWN_MS, retryAfterMs)
        : ERROR_COOLDOWN_MS;
      nextAllowedSyncAtMs[provider] = Date.now() + cooldownMs;
      const waitMins = Math.ceil(cooldownMs / 60_000);
      const result: SyncResult = {
        ok: false,
        provider,
        status: 'ERROR',
        message: isRateLimit
          ? `API-Football rate limit reached (HTTP 429). Auto-sync paused for ${waitMins} min to protect quota; cached fixtures remain active.`
          : `API-Football responded with HTTP ${response.status}. Auto-sync paused for ${waitMins} min; verify API_FOOTBALL_KEY and plan.`,
        syncedAt,
      };
      if (isRateLimit) {
        console.info(
          `[football] API-Football quota rate-limited (HTTP 429); paused for ${waitMins}m, serving cached fixtures.`
        );
      } else {
        console.warn(
          `[football] API-Football sync failed: HTTP ${response.status} (cooldown ${waitMins}m)`
        );
      }
      lastSyncSummary = result;
      return result;
    }

    const payload = (await response.json().catch(() => ({}))) as { response?: unknown[] };
    const rows = Array.isArray(payload?.response) ? payload.response : [];
    let merged = { imported: rows.length, live: 0 };
    if (store && rows.length > 0) {
      merged = mergeApiFootballMatchesIntoStore(store, rows);
    }

    const result: SyncResult = {
      ok: true,
      provider,
      status: 'SYNCED',
      message: `Synced ${merged.imported} API-Football fixtures (${merged.live} live now) for ${today}.`,
      fixtureCount: merged.imported,
      liveCount: merged.live,
      syncedAt,
    };
    lastSyncSummary = result;
    nextAllowedSyncAtMs[provider] = Date.now() + HEALTHY_SYNC_INTERVAL_MS;
    return result;
  } catch (err) {
    nextAllowedSyncAtMs[provider] = Date.now() + ERROR_COOLDOWN_MS;
    console.warn(
      '[football] API-Football network/timeout error:',
      err instanceof Error ? err.message : 'unknown'
    );
    const result: SyncResult = {
      ok: false,
      provider,
      status: 'ERROR',
      message: 'Unable to reach API-Football within the timeout window.',
      syncedAt,
    };
    lastSyncSummary = result;
    return result;
  }
}

function isProviderKeyPresent(provider: FootballProviderCode): boolean {
  return provider === 'HIGHLIGHTLY'
    ? Boolean(readHighlightlyApiKey())
    : Boolean(process.env.API_FOOTBALL_KEY?.trim());
}

/**
 * Automatically refreshes live football fixtures from the active configured provider
 * (falling back to any configured football provider if the saved setting has no key)
 * approximately every 60 seconds, backing off on HTTP 429.
 */
export async function maybeAutoSyncActiveFootballProvider(
  store: AppStoreData,
  persistFn: () => void
): Promise<void> {
  let target: FootballProviderCode = store.settings.activeFootballProvider;
  if (!isProviderKeyPresent(target)) {
    if (isProviderKeyPresent('HIGHLIGHTLY')) target = 'HIGHLIGHTLY';
    else if (isProviderKeyPresent('API_FOOTBALL')) target = 'API_FOOTBALL';
    else {
      lastSyncSummary = {
        ok: false,
        provider: target,
        status: 'UNCONFIGURED',
        message:
          'Live football data provider is not configured on this server. Configure HIGHLIGHTLY_API_KEY in server environment variables.',
        syncedAt: new Date().toISOString(),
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

  inFlightSync = syncFootballFixturesFromProvider(target, store)
    .then((res) => {
      if (res.ok) persistFn();
      return res;
    })
    .finally(() => {
      inFlightSync = null;
    });
  await inFlightSync;
}
