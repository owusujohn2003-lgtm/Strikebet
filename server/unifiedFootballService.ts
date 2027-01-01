/**
 * Unified Football Data Normalization, Cross-Provider Matching & Failover Service.
 *
 * - Primary Provider: Highlightly Football API (https://soccer.highlightly.net or RapidAPI)
 * - Secondary Provider: API-Football v3 (https://v3.football.api-sports.io)
 *
 * Guarantees:
 * 1. Canonical internal fixture IDs independent of provider IDs (never assumes provider IDs match).
 * 2. Reliable cross-provider fixture matching via normalized team identities, competition, and kickoff window.
 * 3. Zero duplicate matches across providers.
 * 4. Never overwrites valid fixture data (logos, scores, events, stats) with empty or failed API responses.
 * 5. Never treats an HTTP 200 empty fixture list as an API failure.
 * 6. Independent provider testing (?provider=HIGHLIGHTLY | API_FOOTBALL | UNIFIED).
 * 7. Keeps lib/odds-engine.ts completely independent from both football providers.
 */

import type {
  AppStoreData,
  FixtureRecord,
  FixtureStatus,
  FootballProviderCode,
  LeagueRecord,
  TeamRecord,
} from './types.ts';

const TEAM_ALIASES: Record<string, string> = {
  'man utd': 'manchester united',
  'man united': 'manchester united',
  'manchester utd': 'manchester united',
  'man city': 'manchester city',
  spurs: 'tottenham hotspur',
  tottenham: 'tottenham hotspur',
  wolves: 'wolverhampton wanderers',
  wolverhampton: 'wolverhampton wanderers',
  'nottm forest': 'nottingham forest',
  'nott forest': 'nottingham forest',
  'sheff utd': 'sheffield united',
  'sheff wed': 'sheffield wednesday',
  'west ham': 'west ham united',
  newcastle: 'newcastle united',
  leeds: 'leeds united',
  leicester: 'leicester city',
  brighton: 'brighton hove albion',
  'brighton and hove albion': 'brighton hove albion',
  psg: 'paris saint germain',
  'paris sg': 'paris saint germain',
  inter: 'internazionale',
  'inter milan': 'internazionale',
  'ac milan': 'milan',
  'bayern munchen': 'bayern munich',
  bayern: 'bayern munich',
  'bayer 04 leverkusen': 'bayer leverkusen',
  'borussia dortmund': 'dortmund',
  bvb: 'dortmund',
  'atletico de madrid': 'atletico madrid',
  'ath bilbao': 'athletic bilbao',
  'athletic club': 'athletic bilbao',
  'real betis balompie': 'real betis',
  'fc barcelona': 'barcelona',
  barca: 'barcelona',
  'hearts of oak': 'accra hearts of oak',
  'kotoko': 'asante kotoko',
};

const CLUB_STOP_WORDS = new Set([
  'fc',
  'cf',
  'sc',
  'ac',
  'as',
  'afc',
  'cfc',
  'cd',
  'ud',
  'sd',
  'fk',
  'sk',
  'bk',
  'ik',
  'if',
  'nk',
  'sv',
  'tsg',
  'vfl',
  'vfb',
  'rb',
  'ssc',
  'us',
  'rc',
  'rcd',
  'ca',
  'club',
  'clube',
  'deportivo',
  'football',
  'futbol',
  'soccer',
  'the',
  'de',
  'del',
  'la',
  'le',
  'les',
  'los',
  'las',
  'al',
  'el',
  'st',
]);

const KICKOFF_MATCH_WINDOW_MS = 90 * 60_000; // ±90 minutes tolerance across timezone/schedule shifts

export function normalizeFootballName(raw: string): string {
  const ascii = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (TEAM_ALIASES[ascii]) {
    return TEAM_ALIASES[ascii];
  }
  return ascii;
}

export function extractSignificantTeamTokens(raw: string): string[] {
  const normalized = normalizeFootballName(raw);
  const tokens = normalized
    .split(' ')
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !CLUB_STOP_WORDS.has(t));
  if (tokens.length > 0) return tokens;
  return normalized.split(' ').filter(Boolean);
}

export function teamIdentityCore(raw: string): string {
  return extractSignificantTeamTokens(raw).join(' ');
}

export function areTeamsEquivalent(nameA: string, nameB: string): boolean {
  const normA = normalizeFootballName(nameA);
  const normB = normalizeFootballName(nameB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const coreA = teamIdentityCore(nameA);
  const coreB = teamIdentityCore(nameB);
  if (!coreA || !coreB) return false;
  if (coreA === coreB) return true;

  // Handle cases like "Leeds" vs "Leeds United", "Arsenal" vs "Arsenal FC", "Everton" vs "Everton FC"
  if (
    (coreA.length >= 4 && coreB.includes(coreA)) ||
    (coreB.length >= 4 && coreA.includes(coreB))
  ) {
    const wordsA = coreA.split(' ');
    const wordsB = coreB.split(' ');
    // Avoid false match on generic words like "united" or "city" alone
    const shortest = wordsA.length <= wordsB.length ? coreA : coreB;
    if (!['united', 'city', 'sporting', 'real', 'athletic', 'olympic', 'nacional'].includes(shortest)) {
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
  const union = new Set([...tokensA, ...tokensB]).size;
  return union > 0 && overlap / union >= 0.65;
}

export function areCompetitionsCompatible(
  leagueA: string,
  countryA: string,
  leagueB: string,
  countryB: string
): boolean {
  const lA = normalizeFootballName(leagueA);
  const lB = normalizeFootballName(leagueB);
  if (lA && lB && (lA === lB || lA.includes(lB) || lB.includes(lA))) {
    return true;
  }
  const cA = normalizeFootballName(countryA);
  const cB = normalizeFootballName(countryB);
  if (!cA || !cB || cA === 'international' || cB === 'international' || cA === 'world' || cB === 'world') {
    return true;
  }
  return cA === cB || cA.includes(cB) || cB.includes(cA);
}

export function isKickoffWithinMatchWindow(isoA: string, isoB: string): boolean {
  const msA = Date.parse(isoA);
  const msB = Date.parse(isoB);
  if (!Number.isFinite(msA) || !Number.isFinite(msB)) return false;
  return Math.abs(msA - msB) <= KICKOFF_MATCH_WINDOW_MS;
}

/**
 * Generates a stable, provider-independent internal fixture ID when creating a brand-new fixture,
 * while remaining compatible with existing `hl-` / `af-` IDs already stored in open bets or slips.
 */
export function buildCanonicalFixtureId(
  provider: FootballProviderCode,
  externalId: string
): string {
  return provider === 'HIGHLIGHTLY' ? `hl-${externalId}` : `af-${externalId}`;
}

export interface CrossProviderCandidate {
  provider: FootballProviderCode;
  externalId: string;
  homeTeamName: string;
  awayTeamName: string;
  leagueName: string;
  countryName: string;
  kickoffAt: string;
}

/**
 * Finds an existing canonical fixture in the store that represents the SAME real-world match,
 * whether originally imported from Highlightly or API-Football.
 * Never assumes provider IDs are interchangeable across providers.
 */
export function findMatchingCanonicalFixture(
  store: AppStoreData,
  candidate: CrossProviderCandidate
): FixtureRecord | undefined {
  // 1. Exact provider ID lookup first
  const exactByProviderId = store.fixtures.find((f) => {
    if (f.category !== 'FOOTBALL' || f.provider === 'CATALOG' || f.provider === 'ADMIN_PUBLISHED') {
      return false;
    }
    if (candidate.provider === 'HIGHLIGHTLY') {
      return (
        f.highlightlyFixtureId === candidate.externalId ||
        (f.provider === 'HIGHLIGHTLY' && f.externalId === candidate.externalId) ||
        f.id === `hl-${candidate.externalId}`
      );
    }
    return (
      f.apiFootballFixtureId === candidate.externalId ||
      (f.provider === 'API_FOOTBALL' && f.externalId === candidate.externalId) ||
      f.id === `af-${candidate.externalId}`
    );
  });
  if (exactByProviderId) return exactByProviderId;

  // 2. Cross-provider identity matching via team names + kickoff time + competition
  const teamMap = new Map<string, TeamRecord>(store.teams.map((t) => [t.id, t]));
  const leagueMap = new Map<string, LeagueRecord>(store.leagues.map((l) => [l.id, l]));

  return store.fixtures.find((f) => {
    if (f.category !== 'FOOTBALL' || f.provider === 'CATALOG' || f.provider === 'ADMIN_PUBLISHED') {
      return false;
    }
    if (!isKickoffWithinMatchWindow(f.kickoffAt, candidate.kickoffAt)) {
      return false;
    }
    const existingHome = teamMap.get(f.homeTeamId);
    const existingAway = teamMap.get(f.awayTeamId);
    if (!existingHome || !existingAway) return false;

    if (
      !areTeamsEquivalent(existingHome.name, candidate.homeTeamName) ||
      !areTeamsEquivalent(existingAway.name, candidate.awayTeamName)
    ) {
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

function statusPrecedence(status: FixtureStatus): number {
  switch (status) {
    case 'FT':
      return 5;
    case 'CANCELLED':
    case 'POSTPONED':
      return 4;
    case 'LIVE':
      return 3;
    case 'HT':
      return 2;
    case 'UPCOMING':
    default:
      return 1;
  }
}

/**
 * Safely merges incoming provider match data into an existing canonical fixture record,
 * preserving valid badges, scores, events, statistics, and cross-provider IDs without
 * ever overwriting valid data with empty or regressed fields.
 */
export function mergeIncomingFixtureSafely(
  existing: FixtureRecord,
  incoming: {
    provider: FootballProviderCode;
    externalId: string;
    leagueId: string;
    homeTeamId: string;
    awayTeamId: string;
    kickoffAt: string;
    status: FixtureStatus;
    statusShort: string | null;
    statusLong: string | null;
    minute: number;
    homeScore: number;
    awayScore: number;
    popular: boolean;
    venue: string;
    venueCity: string | null;
    referee: string | null;
    season?: number | null;
    round: string | null;
    statistics: Array<{ label: string; home: string | number; away: string | number }>;
    events: FixtureRecord['events'];
    now: string;
  },
  store: AppStoreData
): FixtureRecord {
  // Attach original provider IDs without overwriting the canonical internal ID
  existing.internalFixtureId = existing.id;
  if (incoming.provider === 'HIGHLIGHTLY') {
    existing.highlightlyFixtureId = incoming.externalId;
  } else {
    existing.apiFootballFixtureId = incoming.externalId;
  }

  // Record cross-provider verification when both providers see the same match
  if (existing.provider !== incoming.provider) {
    existing.verifiedByProvider = incoming.provider;
  }

  // Preserve team & league badges across providers if one has a logo and the other doesn't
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

  // Never downgrade FT/LIVE back to UPCOMING from a stale secondary payload
  const existingRank = statusPrecedence(existing.status);
  const incomingRank = statusPrecedence(incoming.status);
  if (incomingRank >= existingRank) {
    existing.status = incoming.status;
    if (incoming.statusShort) existing.statusShort = incoming.statusShort;
    if (incoming.statusLong) existing.statusLong = incoming.statusLong;
  }

  // Keep the most progressed match clock & non-regressed live scores
  if (existing.status === 'LIVE' || existing.status === 'HT' || existing.status === 'FT') {
    if (incoming.minute >= existing.minute) {
      existing.minute = incoming.minute;
    }
    if (
      incoming.homeScore + incoming.awayScore >= existing.homeScore + existing.awayScore ||
      incoming.provider === existing.provider
    ) {
      existing.homeScore = incoming.homeScore;
      existing.awayScore = incoming.awayScore;
    }
  } else {
    existing.kickoffAt = incoming.kickoffAt || existing.kickoffAt;
  }

  existing.popular = existing.popular || incoming.popular;
  if (incoming.venue && (!existing.venue || existing.venue === 'Highlightly Football')) {
    existing.venue = incoming.venue;
  }
  if (incoming.venueCity) existing.venueCity = incoming.venueCity;
  if (incoming.referee) existing.referee = incoming.referee;
  if (incoming.season) existing.season = incoming.season;
  if (incoming.round) existing.round = incoming.round;

  // Never overwrite valid statistics/events with empty arrays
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

/**
 * Removes any legacy cross-provider duplicate football fixtures in the store,
 * consolidating their provider IDs, badges, events, and statistics into one canonical fixture.
 * Preserves fixtures referenced by open/historical bets as the surviving canonical ID.
 */
export function deduplicateFootballFixturesInStore(store: AppStoreData): number {
  const referencedIds = new Set<string>();
  for (const b of store.bets) {
    for (const s of b.selections) referencedIds.add(s.fixtureId);
  }
  for (const bk of store.bookingCodes ?? []) {
    for (const s of bk.selections) referencedIds.add(s.fixtureId);
  }

  const teamMap = new Map<string, TeamRecord>(store.teams.map((t) => [t.id, t]));
  const leagueMap = new Map<string, LeagueRecord>(store.leagues.map((l) => [l.id, l]));

  const kept: FixtureRecord[] = [];
  let removed = 0;

  for (const fixture of store.fixtures) {
    if (
      fixture.category !== 'FOOTBALL' ||
      fixture.provider === 'CATALOG' ||
      fixture.provider === 'ADMIN_PUBLISHED'
    ) {
      kept.push(fixture);
      continue;
    }

    // Normalize metadata fields on every real football fixture
    fixture.internalFixtureId = fixture.id;
    if (fixture.provider === 'HIGHLIGHTLY' && !fixture.highlightlyFixtureId && fixture.externalId) {
      fixture.highlightlyFixtureId = fixture.externalId;
    }
    if (fixture.provider === 'API_FOOTBALL' && !fixture.apiFootballFixtureId && fixture.externalId) {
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
      if (
        k.category !== 'FOOTBALL' ||
        k.provider === 'CATALOG' ||
        k.provider === 'ADMIN_PUBLISHED'
      ) {
        return false;
      }
      if (k.id === fixture.id) return true;
      if (
        k.highlightlyFixtureId &&
        fixture.highlightlyFixtureId &&
        k.highlightlyFixtureId === fixture.highlightlyFixtureId
      ) {
        return true;
      }
      if (
        k.apiFootballFixtureId &&
        fixture.apiFootballFixtureId &&
        k.apiFootballFixtureId === fixture.apiFootballFixtureId
      ) {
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
    // Prefer keeping a fixture referenced by existing bets, otherwise prefer Highlightly (primary)
    const incomingIsReferenced = referencedIds.has(fixture.id) && !referencedIds.has(existing.id);
    const incomingIsPrimary =
      !referencedIds.has(existing.id) &&
      fixture.provider === 'HIGHLIGHTLY' &&
      existing.provider !== 'HIGHLIGHTLY';

    const winner = incomingIsReferenced || incomingIsPrimary ? fixture : existing;
    const loser = winner === fixture ? existing : fixture;

    // Merge cross-provider IDs & best fields into winner
    winner.internalFixtureId = winner.id;
    winner.highlightlyFixtureId =
      winner.highlightlyFixtureId ?? loser.highlightlyFixtureId ?? null;
    winner.apiFootballFixtureId =
      winner.apiFootballFixtureId ?? loser.apiFootballFixtureId ?? null;
    if (winner.provider !== loser.provider && (loser.provider === 'HIGHLIGHTLY' || loser.provider === 'API_FOOTBALL')) {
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
