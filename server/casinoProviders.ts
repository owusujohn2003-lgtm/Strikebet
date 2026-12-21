import crypto from 'crypto';
import type { CasinoCategoryConfig, CasinoCategoryKey, UserRecord } from './types.ts';

export const DEFAULT_CASINO_CATEGORIES: CasinoCategoryConfig[] = [
  { key: 'POPULAR', label: 'Popular Games', enabled: true },
  { key: 'SLOTS', label: 'Slots', enabled: true },
  { key: 'LIVE_CASINO', label: 'Live Casino', enabled: true },
  { key: 'TABLE_GAMES', label: 'Table Games', enabled: true },
  { key: 'CRASH_GAMES', label: 'Crash Games', enabled: true },
  { key: 'NEW_GAMES', label: 'New Games', enabled: true },
];

export interface CasinoGameRecord {
  id: string;
  name: string;
  provider: string;
  category: CasinoCategoryKey;
  thumbnailUrl: string | null;
  supportsDemo: boolean;
  available: boolean;
  rtpPercent?: number;
}

export interface CasinoProviderStatus {
  configured: boolean;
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

function mapCategory(raw: unknown): CasinoCategoryKey {
  const s = String(raw ?? '').toUpperCase();
  if (s.includes('LIVE')) return 'LIVE_CASINO';
  if (s.includes('TABLE') || s.includes('ROULETTE') || s.includes('BLACKJACK') || s.includes('BACCARAT')) {
    return 'TABLE_GAMES';
  }
  if (s.includes('CRASH') || s.includes('AVIATOR') || s.includes('INSTANT')) return 'CRASH_GAMES';
  if (s.includes('NEW')) return 'NEW_GAMES';
  if (s.includes('POPULAR') || s.includes('HOT') || s.includes('FEATURED')) return 'POPULAR';
  return 'SLOTS';
}

export function getCasinoProviderStatus(): CasinoProviderStatus {
  const missingEnvKeys: string[] = [];
  const safeBase = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL);
  if (!safeBase) missingEnvKeys.push('CASINO_AGGREGATOR_URL');
  if (!process.env.CASINO_AGGREGATOR_API_KEY?.trim()) missingEnvKeys.push('CASINO_AGGREGATOR_API_KEY');
  if (!process.env.CASINO_OPERATOR_ID?.trim()) missingEnvKeys.push('CASINO_OPERATOR_ID');
  if (!process.env.CASINO_SIGNING_SECRET?.trim()) missingEnvKeys.push('CASINO_SIGNING_SECRET');

  const providerName = process.env.CASINO_PROVIDER_NAME?.trim() || 'Licensed Casino Aggregator';
  const configured = missingEnvKeys.length === 0;

  return {
    configured,
    providerName,
    missingEnvKeys,
    message: configured
      ? `${providerName} API credentials detected.`
      : 'No licensed casino aggregator is connected yet. Add the required server-side environment variables and complete provider onboarding to display real playable casino titles.',
  };
}

let cachedCatalogue: { atMs: number; games: CasinoGameRecord[] } | null = null;
let lastCasinoError: { message: string; at: string } | null = null;

export function getLastCasinoError() {
  return lastCasinoError;
}

export async function fetchCasinoCatalogue(options: {
  category?: string;
  search?: string;
  allowedCategories?: Set<string>;
}): Promise<{
  status: CasinoProviderStatus;
  games: CasinoGameRecord[];
  error?: string;
}> {
  const status = getCasinoProviderStatus();
  if (!status.configured) {
    return { status, games: [] };
  }

  const baseUrl = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL)!;
  const apiKey = process.env.CASINO_AGGREGATOR_API_KEY!.trim();
  const operatorId = process.env.CASINO_OPERATOR_ID!.trim();

  let allGames: CasinoGameRecord[] = [];

  if (cachedCatalogue && Date.now() - cachedCatalogue.atMs < 120_000) {
    allGames = cachedCatalogue.games;
  } else {
    try {
      const endpoint = new URL('/games', baseUrl);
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
        return { status, games: [], error: message };
      }

      const payload = (await response.json()) as { games?: unknown[]; data?: unknown[] };
      const rows = Array.isArray(payload.games)
        ? payload.games
        : Array.isArray(payload.data)
          ? payload.data
          : [];

      allGames = rows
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
            provider: String(item.provider ?? item.studio ?? status.providerName).trim(),
            category: mapCategory(item.category ?? item.type),
            thumbnailUrl: sanitizeHttpsUrl(item.thumbnailUrl ?? item.image ?? item.thumbnail),
            supportsDemo: Boolean(item.supportsDemo ?? item.demo ?? false),
            available: item.available !== false,
            rtpPercent: Number.isFinite(rtpRaw) && rtpRaw > 0 && rtpRaw <= 100 ? rtpRaw : undefined,
          };
        })
        .filter((g): g is CasinoGameRecord => Boolean(g));

      cachedCatalogue = { atMs: Date.now(), games: allGames };
      lastCasinoError = null;
    } catch {
      const message = 'Unable to reach the configured casino aggregator within the timeout window.';
      lastCasinoError = { message, at: new Date().toISOString() };
      return { status, games: [], error: message };
    }
  }

  let filtered = allGames;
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

  return { status, games: filtered };
}

export async function launchCasinoGame(params: {
  gameId: string;
  user: UserRecord;
  mode: 'DEMO' | 'REAL';
}): Promise<
  | { ok: true; launchUrl: string; sessionRef: string }
  | { ok: false; code: 'UNCONFIGURED' | 'PROVIDER_ERROR'; message: string }
> {
  const status = getCasinoProviderStatus();
  if (!status.configured) {
    return {
      ok: false,
      code: 'UNCONFIGURED',
      message:
        'Casino launching is unavailable until CASINO_AGGREGATOR_URL, CASINO_AGGREGATOR_API_KEY, CASINO_OPERATOR_ID, and CASINO_SIGNING_SECRET are configured.',
    };
  }

  const baseUrl = validateSafeHttpsBaseUrl(process.env.CASINO_AGGREGATOR_URL)!;
  const apiKey = process.env.CASINO_AGGREGATOR_API_KEY!.trim();
  const operatorId = process.env.CASINO_OPERATOR_ID!.trim();
  const signingSecret = process.env.CASINO_SIGNING_SECRET!.trim();
  const sessionRef = `CSN-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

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
    return { ok: true, launchUrl: safeUrl, sessionRef };
  } catch {
    const message = 'Unable to connect to casino aggregator to launch this title.';
    lastCasinoError = { message, at: new Date().toISOString() };
    return { ok: false, code: 'PROVIDER_ERROR', message };
  }
}
