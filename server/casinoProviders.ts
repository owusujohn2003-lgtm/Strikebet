import crypto from 'crypto';
import type { CasinoCategoryConfig, CasinoCategoryKey, UserRecord } from './types.ts';
import {
  GAMEDATA365_VERTICALS,
  SAFE_EGAME_ID_RE,
  fetchGameData365History,
  fetchGameData365LiveDashboard,
  getGameData365MonitorStatus,
  readGameData365ApiKey,
  type GameData365Vertical,
} from './gamedata365.ts';

export const DEFAULT_CASINO_CATEGORIES: CasinoCategoryConfig[] = [
  { key: 'POPULAR', label: 'Popular Games', enabled: true },
  { key: 'SLOTS', label: 'Slots', enabled: true },
  { key: 'LIVE_CASINO', label: 'Live Casino', enabled: true },
  { key: 'TABLE_GAMES', label: 'Table Games', enabled: true },
  { key: 'CRASH_GAMES', label: 'Crash Games', enabled: true },
  { key: 'NEW_GAMES', label: 'New Games', enabled: true },
];

export interface CasinoRoundResult {
  roundId: string;
  outcome: string;
  multiplier?: number | null;
  color?: string | null;
  timestamp: string;
}

export interface CasinoGameRecord {
  id: string;
  slug?: string;
  name: string;
  provider: string;
  category: CasinoCategoryKey;
  thumbnailUrl: string | null;
  supportsDemo: boolean;
  available: boolean;
  rtpPercent?: number;
  feedSource?: 'GAMEDATA365' | 'AGGREGATOR';
  lastResult?: string | null;
  recentResults?: CasinoRoundResult[];
  lastUpdated?: string | null;
}

export interface CasinoProviderStatus {
  configured: boolean;
  gamedata365Configured: boolean;
  aggregatorConfigured: boolean;
  providerMode: 'BOTH' | 'GAMEDATA365' | 'AGGREGATOR' | 'UNCONFIGURED';
  providerName: string;
  missingEnvKeys: string[];
  message: string;
}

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

function validateSafeHttpsBaseUrl(raw: string | undefined): URL | null {
  if (!raw?.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    if (PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    if (PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function mapCategory(raw: unknown, nameHint = ''): CasinoCategoryKey {
  const s = `${String(raw ?? '')} ${nameHint}`.toUpperCase();
  if (
    s.includes('CRASH') ||
    s.includes('AVIATOR') ||
    s.includes('SPACEMAN') ||
    s.includes('JETX') ||
    s.includes('FLYER') ||
    s.includes('MULTIPLIER') ||
    s.includes('INSTANT')
  ) {
    return 'CRASH_GAMES';
  }
  if (
    s.includes('ROULETTE') ||
    s.includes('BLACKJACK') ||
    s.includes('BACCARAT') ||
    s.includes('DRAGON TIGER') ||
    s.includes('SIC BO') ||
    s.includes('CRAZY TIME') ||
    s.includes('MONOPOLY') ||
    s.includes('GAME SHOW') ||
    s.includes('LIVE')
  ) {
    return s.includes('TABLE') || s.includes('BLACKJACK') || s.includes('BACCARAT')
      ? 'TABLE_GAMES'
      : 'LIVE_CASINO';
  }
  if (s.includes('NEW')) return 'NEW_GAMES';
  if (s.includes('POPULAR') || s.includes('HOT') || s.includes('FEATURED')) return 'POPULAR';
  return 'SLOTS';
}


function readGameData365Key(): string {
  return readGameData365ApiKey();
}

export function getCasinoProviderStatus(): CasinoProviderStatus {
  const gamedata365Configured = Boolean(readGameData365Key());

  const aggregatorMissing: string[] = [];
  const safeBase = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL);
  if (!safeBase) aggregatorMissing.push('CASINO_AGGREGATOR_URL');
  if (!process.env.CASINO_AGGREGATOR_API_KEY?.trim()) {
    aggregatorMissing.push('CASINO_AGGREGATOR_API_KEY');
  }
  if (!process.env.CASINO_OPERATOR_ID?.trim()) aggregatorMissing.push('CASINO_OPERATOR_ID');
  if (!process.env.CASINO_SIGNING_SECRET?.trim()) aggregatorMissing.push('CASINO_SIGNING_SECRET');
  const aggregatorConfigured = aggregatorMissing.length === 0;

  const providerMode: CasinoProviderStatus['providerMode'] =
    gamedata365Configured && aggregatorConfigured
      ? 'BOTH'
      : gamedata365Configured
        ? 'GAMEDATA365'
        : aggregatorConfigured
          ? 'AGGREGATOR'
          : 'UNCONFIGURED';

  const configured = gamedata365Configured || aggregatorConfigured;
  const customAggName = process.env.CASINO_PROVIDER_NAME?.trim() || 'Licensed Casino Aggregator';
  const providerName =
    providerMode === 'BOTH'
      ? `GameData365 + ${customAggName}`
      : providerMode === 'GAMEDATA365'
        ? 'GameData365 Live Data API'
        : customAggName;

  const missingEnvKeys = configured
    ? []
    : ['GAMEDATA365_API_KEY', ...aggregatorMissing];

  const message =
    providerMode === 'BOTH'
      ? `GameData365 API (api.gamedata365.com) and ${customAggName} are connected.`
      : providerMode === 'GAMEDATA365'
        ? 'GameData365 API (api.gamedata365.com) is connected via X-API-Key for live crash, roulette, baccarat, dragon tiger, sic bo, blackjack, and game shows data.'
        : providerMode === 'AGGREGATOR'
          ? `${customAggName} API credentials detected.`
          : 'Set GAMEDATA365_API_KEY in server environment variables to connect live GameData365 E-Games feeds, or add licensed aggregator credentials for embedded game sessions.';

  return {
    configured,
    gamedata365Configured,
    aggregatorConfigured,
    providerMode,
    providerName,
    missingEnvKeys,
    message,
  };
}

let cachedAggregatorCatalogue: { atMs: number; games: CasinoGameRecord[] } | null = null;
let lastCasinoError: { message: string; at: string } | null = null;

export function getLastCasinoError() {
  const gdMon = getGameData365MonitorStatus();
  if (gdMon.lastError && gdMon.lastFailedAt) {
    return { message: gdMon.lastError, at: gdMon.lastFailedAt };
  }
  return lastCasinoError;
}

function mapVerticalToCasinoCategory(vertical: GameData365Vertical): CasinoCategoryKey {
  if (vertical === 'crash') return 'CRASH_GAMES';
  if (vertical === 'baccarat' || vertical === 'blackjack' || vertical === 'dragontiger') {
    return 'TABLE_GAMES';
  }
  return 'LIVE_CASINO';
}

export async function fetchGameData365Catalogue(options?: {
  forceRefresh?: boolean;
}): Promise<{
  games: CasinoGameRecord[];
  error?: string;
}> {
  if (!readGameData365Key()) return { games: [] };
  const live = await fetchGameData365LiveDashboard({ forceRefresh: options?.forceRefresh });
  const games: CasinoGameRecord[] = live.games.map((g) => ({
    id: g.id,
    slug: g.slug,
    name: g.name,
    provider: g.provider,
    category: mapVerticalToCasinoCategory(g.vertical),
    thumbnailUrl: null,
    supportsDemo: true,
    available: g.status !== 'UNAVAILABLE',
    feedSource: 'GAMEDATA365',
    lastResult: g.latestResult,
    recentResults: g.recentRounds.map((r) => ({
      roundId: r.roundId,
      outcome: r.result,
      multiplier: r.multiplier,
      color: r.color,
      timestamp: r.timestamp ?? live.syncedAt,
    })),
    lastUpdated: g.latestTimestamp ?? live.syncedAt,
  }));
  return { games, error: live.error ?? undefined };
}

export async function fetchGameData365GameResults(params: {
  gameId: string;
  limit?: number;
  vertical?: GameData365Vertical;
}): Promise<{
  ok: boolean;
  gameId: string;
  results: CasinoRoundResult[];
  fetchedAt: string;
  error?: string;
}> {
  const safeId = params.gameId.trim();
  const limit = Math.max(1, Math.min(50, Math.floor(params.limit || 20)));
  if (!SAFE_EGAME_ID_RE.test(safeId)) {
    return {
      ok: false,
      gameId: safeId,
      results: [],
      fetchedAt: new Date().toISOString(),
      error: 'Invalid casino game identifier.',
    };
  }
  if (!readGameData365Key()) {
    return {
      ok: false,
      gameId: safeId,
      results: [],
      fetchedAt: new Date().toISOString(),
      error: 'GAMEDATA365_API_KEY is not configured on this server.',
    };
  }

  let resolvedVertical: GameData365Vertical = params.vertical ?? 'crash';
  if (!params.vertical) {
    const lower = safeId.toLowerCase();
    if (lower.includes('roulette')) resolvedVertical = 'roulette';
    else if (lower.includes('baccarat')) resolvedVertical = 'baccarat';
    else if (lower.includes('dragon')) resolvedVertical = 'dragontiger';
    else if (lower.includes('sic')) resolvedVertical = 'sicbo';
    else if (lower.includes('blackjack')) resolvedVertical = 'blackjack';
    else if (lower.includes('crazy') || lower.includes('funky') || lower.includes('monopoly')) {
      resolvedVertical = 'gameshows';
    } else if (!GAMEDATA365_VERTICALS.includes(resolvedVertical)) {
      resolvedVertical = 'crash';
    }
  }

  const hist = await fetchGameData365History({
    vertical: resolvedVertical,
    gameId: safeId,
    limit,
  });

  return {
    ok: hist.ok,
    gameId: safeId,
    results: hist.rounds.map((r) => ({
      roundId: r.roundId,
      outcome: r.result,
      multiplier: r.multiplier,
      color: r.color,
      timestamp: r.timestamp ?? hist.fetchedAt,
    })),
    fetchedAt: hist.fetchedAt,
    error: hist.error ?? undefined,
  };
}

async function fetchAggregatorCatalogue(): Promise<{
  games: CasinoGameRecord[];
  error?: string;
}> {
  const safeBase = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL);
  const apiKey = process.env.CASINO_AGGREGATOR_API_KEY?.trim();
  const operatorId = process.env.CASINO_OPERATOR_ID?.trim();
  const signingSecret = process.env.CASINO_SIGNING_SECRET?.trim();
  if (!safeBase || !apiKey || !operatorId || !signingSecret) {
    return { games: [] };
  }

  if (cachedAggregatorCatalogue && Date.now() - cachedAggregatorCatalogue.atMs < 120_000) {
    return { games: cachedAggregatorCatalogue.games };
  }

  const providerName = process.env.CASINO_PROVIDER_NAME?.trim() || 'Licensed Casino Aggregator';
  try {
    const endpoint = new URL('/games', safeBase);
    endpoint.searchParams.set('operatorId', operatorId);

    const response = await fetch(endpoint.toString(), {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      const message = `Casino aggregator responded with HTTP ${response.status}. Verify CASINO_AGGREGATOR_URL and CASINO_AGGREGATOR_API_KEY.`;
      lastCasinoError = { message, at: new Date().toISOString() };
      return { games: [], error: message };
    }

    const payload = (await response.json()) as { games?: unknown[]; data?: unknown[] };
    const rows = Array.isArray(payload.games)
      ? payload.games
      : Array.isArray(payload.data)
        ? payload.data
        : [];

    const games = rows
      .map((raw): CasinoGameRecord | null => {
        if (!raw || typeof raw !== 'object') return null;
        const item = raw as Record<string, unknown>;
        const id = String(item.id ?? item.gameId ?? item.code ?? '').trim();
        const name = String(item.name ?? item.title ?? '').trim();
        if (!id || !name) return null;
        const rtpRaw = Number(item.rtp ?? item.rtpPercent);
        return {
          id,
          name,
          provider: String(item.provider ?? item.studio ?? providerName).trim(),
          category: mapCategory(item.category ?? item.type, name),
          thumbnailUrl: sanitizeHttpsUrl(item.thumbnailUrl ?? item.image ?? item.thumbnail),
          supportsDemo: Boolean(item.supportsDemo ?? item.demo ?? false),
          available: item.available !== false,
          rtpPercent: Number.isFinite(rtpRaw) && rtpRaw > 0 && rtpRaw <= 100 ? rtpRaw : undefined,
          feedSource: 'AGGREGATOR',
        };
      })
      .filter((g): g is CasinoGameRecord => Boolean(g));

    cachedAggregatorCatalogue = { atMs: Date.now(), games };
    lastCasinoError = null;
    return { games };
  } catch {
    const message = 'Unable to reach the configured casino aggregator within the timeout window.';
    lastCasinoError = { message, at: new Date().toISOString() };
    return { games: [], error: message };
  }
}

export async function fetchCasinoCatalogue(options: {
  category?: string;
  search?: string;
  allowedCategories?: Set<string>;
  forceRefresh?: boolean;
}): Promise<{
  status: CasinoProviderStatus;
  games: CasinoGameRecord[];
  error?: string;
}> {
  const status = getCasinoProviderStatus();
  if (!status.configured) {
    return { status, games: [] };
  }

  const [gdRes, aggRes] = await Promise.all([
    status.gamedata365Configured
      ? fetchGameData365Catalogue({ forceRefresh: options.forceRefresh })
      : Promise.resolve({ games: [] as CasinoGameRecord[], error: undefined }),
    status.aggregatorConfigured
      ? fetchAggregatorCatalogue()
      : Promise.resolve({ games: [] as CasinoGameRecord[], error: undefined }),
  ]);

  const byId = new Map<string, CasinoGameRecord>();
  for (const g of aggRes.games) byId.set(g.id, g);
  for (const g of gdRes.games) {
    const existing = byId.get(g.id);
    if (existing) {
      byId.set(g.id, {
        ...existing,
        lastResult: g.lastResult ?? existing.lastResult,
        recentResults: g.recentResults?.length ? g.recentResults : existing.recentResults,
        lastUpdated: g.lastUpdated ?? existing.lastUpdated,
      });
    } else {
      byId.set(g.id, g);
    }
  }

  let filtered = Array.from(byId.values());
  if (options.allowedCategories && options.allowedCategories.size > 0) {
    filtered = filtered.filter((g) => options.allowedCategories!.has(g.category));
  }
  const cat = String(options.category ?? '').toUpperCase();
  if (cat && cat !== 'ALL') {
    filtered = filtered.filter((g) => g.category === cat);
  }
  const q = String(options.search ?? '').trim().toLowerCase();
  if (q) {
    filtered = filtered.filter(
      (g) => g.name.toLowerCase().includes(q) || g.provider.toLowerCase().includes(q)
    );
  }

  const combinedError =
    filtered.length === 0 ? gdRes.error ?? aggRes.error : undefined;

  return { status, games: filtered, error: combinedError };
}

export async function launchCasinoGame(params: {
  gameId: string;
  user: UserRecord;
  mode: 'DEMO' | 'REAL';
}): Promise<
  | {
      ok: true;
      launchType: 'IFRAME_SESSION';
      launchUrl: string;
      sessionRef: string;
    }
  | {
      ok: true;
      launchType: 'GAMEDATA365_LIVE_FEED';
      sessionRef: string;
      gameId: string;
      results: CasinoRoundResult[];
      fetchedAt: string;
      notice: string;
    }
  | { ok: false; code: 'UNCONFIGURED' | 'PROVIDER_ERROR'; message: string }
> {
  const status = getCasinoProviderStatus();
  if (!status.configured) {
    return {
      ok: false,
      code: 'UNCONFIGURED',
      message:
        'Casino launching requires GAMEDATA365_API_KEY (for live GameData365 casino feeds) or licensed casino aggregator credentials on the server.',
    };
  }

  const sessionRef = `CSN-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

  // If a playable casino aggregator is configured, launch the certified HTTPS game session
  if (status.aggregatorConfigured) {
    const baseUrl = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL)!;
    const apiKey = process.env.CASINO_AGGREGATOR_API_KEY!.trim();
    const operatorId = process.env.CASINO_OPERATOR_ID!.trim();
    const signingSecret = process.env.CASINO_SIGNING_SECRET!.trim();

    const body = JSON.stringify({
      operatorId,
      playerId: params.user.accountId,
      currency: 'GHS',
      gameId: params.gameId,
      mode: params.mode,
      sessionRef,
    });

    const signature = crypto.createHmac('sha256', signingSecret).update(body).digest('hex');

    try {
      const endpoint = new URL('/launch', baseUrl);
      const response = await fetch(endpoint.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          'X-Operator-Signature': signature,
        },
        body,
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {
        const message = `Casino launch rejected by aggregator (HTTP ${response.status}).`;
        lastCasinoError = { message, at: new Date().toISOString() };
        return { ok: false, code: 'PROVIDER_ERROR', message };
      }

      const payload = (await response.json()) as { launchUrl?: unknown; url?: unknown };
      const safeUrl = sanitizeHttpsUrl(payload.launchUrl ?? payload.url);
      if (!safeUrl) {
        return {
          ok: false,
          code: 'PROVIDER_ERROR',
          message: 'Aggregator returned an invalid or non-HTTPS launch URL.',
        };
      }
      return { ok: true, launchType: 'IFRAME_SESSION', launchUrl: safeUrl, sessionRef };
    } catch {
      const message = 'Unable to connect to casino aggregator to launch this title.';
      lastCasinoError = { message, at: new Date().toISOString() };
      return { ok: false, code: 'PROVIDER_ERROR', message };
    }
  }

  // GameData365 connected: return real-time live round feed for this game
  const liveFeed = await fetchGameData365GameResults({
    gameId: params.gameId,
    limit: 25,
  });
  return {
    ok: true,
    launchType: 'GAMEDATA365_LIVE_FEED',
    sessionRef,
    gameId: params.gameId,
    results: liveFeed.results,
    fetchedAt: liveFeed.fetchedAt,
    notice: liveFeed.error
      ? liveFeed.error
      : 'Connected to GameData365 live results feed. To enable embedded real-money game iframes, also configure a licensed casino game studio aggregator.',
  };
}
