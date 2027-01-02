import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Flame,
  Lock,
  MapPin,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { cachedApiFetch } from '../lib/api';
import type {
  AppView,
  BetRecord,
  Fixture,
  FixtureDetailsPayload,
  FootballSyncMeta,
  League,
  MarketKey,
  PublicSettings,
  SlipSelection,
  StandingItem,
  UserProfile,
  VirtualRoundMeta,
  Wallet,
} from '../types';
import { BookingCodeLoader } from './BookingCodeLoader';
import { HomeReferenceShowcase } from './HomeReferenceShowcase';
import { LeagueBadge, TeamCrest } from './TeamCrest';

const GHANA_TZ = 'Africa/Accra';

const STANDINGS_LEAGUE_OPTIONS: Array<{ id: string; label: string }> = [
  { id: '570', label: 'Ghana Premier' },
  { id: '39', label: 'Premier League' },
  { id: '2', label: 'Champions League' },
  { id: '140', label: 'La Liga' },
  { id: '135', label: 'Serie A' },
  { id: '78', label: 'Bundesliga' },
  { id: '61', label: 'Ligue 1' },
];

type HomeBoardTab =
  | 'ALL'
  | 'LIVE'
  | 'TODAY'
  | 'TOMORROW'
  | 'NEXT3H'
  | 'UPCOMING'
  | 'COMPLETED'
  | 'VIRTUAL'
  | 'EGAMES';

interface SportsbookViewProps {
  view: AppView;
  selectedLeagueId: string;
  onSelectLeague: (leagueId: string) => void;
  onChangeView: (view: AppView) => void;
  slipSelections: SlipSelection[];
  onToggleSelection: (sel: SlipSelection) => void;
  onLoadSelections?: (selections: SlipSelection[]) => void;
  settings: PublicSettings | null;
  searchQuery?: string;
  onOpenMobileMenu?: () => void;
  onOpenBetSlipCodeHub?: () => void;
  onOpenVerifyBet?: (code?: string) => void;
  externalOpenFixtureId?: string | null;
  externalOpenFixtureSeq?: number;
  user?: UserProfile | null;
  wallet?: Wallet | null;
  onRequireAuth?: () => void;
  onBetPlaced?: (bet: BetRecord, wallet: Wallet) => void;
  onOpenMyBets?: (tab?: 'OPEN' | 'HISTORY' | 'BOOKINGS') => void;
}

const GHANA_DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: GHANA_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const GHANA_TIME_12_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: GHANA_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});
const GHANA_TIME_24_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: GHANA_TZ,
  hour: '2-digit',
  minute: '2-digit',
});
const GHANA_DAY_SHORT_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: GHANA_TZ,
  day: 'numeric',
  month: 'short',
});

function formatCardTime(iso: string, status: Fixture['status'], minute: number): {
  top: string;
  sub: string;
} {
  if (status === 'LIVE') return { top: `${minute}'`, sub: 'LIVE' };
  if (status === 'HT') return { top: 'HT', sub: 'Break' };
  if (status === 'FT') return { top: 'FT', sub: 'Ended' };
  if (status === 'POSTPONED') return { top: 'PST', sub: 'Postponed' };
  if (status === 'CANCELLED') return { top: 'CANC', sub: 'Cancelled' };
  const d = new Date(iso);
  const now = new Date();
  const isToday = GHANA_DATE_FMT.format(d) === GHANA_DATE_FMT.format(now);
  const time = GHANA_TIME_12_FMT.format(d);
  if (isToday) return { top: time.toUpperCase(), sub: 'Today' };
  const day = GHANA_DAY_SHORT_FMT.format(d);
  return { top: time.toUpperCase(), sub: day };
}

function formatMatchClock(iso: string, status: Fixture['status'], minute: number): string {
  if (status === 'LIVE') return `${String(minute).padStart(2, '0')}'`;
  if (status === 'HT') return 'HT';
  if (status === 'FT') return 'FT';
  if (status === 'POSTPONED') return 'PST';
  if (status === 'CANCELLED') return 'CANC';
  const d = new Date(iso);
  const isToday = GHANA_DATE_FMT.format(d) === GHANA_DATE_FMT.format(new Date());
  const time = GHANA_TIME_24_FMT.format(d);
  if (isToday) return `Today ${time} GMT`;
  const day = GHANA_DAY_SHORT_FMT.format(d);
  return `${day} · ${time} GMT`;
}

function isFixtureClosed(status: Fixture['status']): boolean {
  return status === 'FT' || status === 'POSTPONED' || status === 'CANCELLED';
}

function formatCountdownMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function interleaveCategoryBucket(bucket: Fixture[]): Fixture[] {
  const sortBucket = (arr: Fixture[]) =>
    [...arr].sort((a, b) => {
      if (a.category === 'VIRTUAL' && b.category === 'VIRTUAL') {
        return a.id.localeCompare(b.id);
      }
      return new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime();
    });

  const football = sortBucket(bucket.filter((f) => f.category === 'FOOTBALL'));
  const virtual = sortBucket(bucket.filter((f) => f.category === 'VIRTUAL'));
  const other = sortBucket(
    bucket.filter((f) => f.category !== 'FOOTBALL' && f.category !== 'VIRTUAL')
  );

  if (football.length === 0) return [...virtual, ...other];
  if (virtual.length === 0) return [...football, ...other];

  const mixed: Fixture[] = [];
  let fi = 0;
  let vi = 0;
  const footballStep = football.length > virtual.length ? 2 : 1;
  const virtualStep = virtual.length > football.length ? 2 : 1;

  while (fi < football.length || vi < virtual.length) {
    for (let k = 0; k < footballStep && fi < football.length; k += 1) {
      mixed.push(football[fi++]);
    }
    for (let k = 0; k < virtualStep && vi < virtual.length; k += 1) {
      mixed.push(virtual[vi++]);
    }
  }
  return [...mixed, ...other];
}

function interleaveHomeFixtures(items: Fixture[]): Fixture[] {
  // Always keep Live games standalone and Upcoming games standalone,
  // mixing Football and Virtuals strictly within each standalone status group.
  const live = items.filter((f) => f.status === 'LIVE' || f.status === 'HT');
  const upcoming = items.filter((f) => f.status === 'UPCOMING');
  const completed = items.filter(
    (f) => f.status !== 'LIVE' && f.status !== 'HT' && f.status !== 'UPCOMING'
  );

  return [
    ...interleaveCategoryBucket(live),
    ...interleaveCategoryBucket(upcoming),
    ...interleaveCategoryBucket(completed),
  ];
}

const MARKET_TABS: Array<{
  key: MarketKey;
  label: string;
  cols: string[];
  multiGrid?: boolean;
}> = [
  { key: '1X2', label: '1X2', cols: ['1', 'X', '2'] },
  { key: 'OU_2_5', label: 'O/U 2.5', cols: ['Over', 'Under'] },
  { key: 'DOUBLE_CHANCE', label: 'Double Chance', cols: ['1X', '12', 'X2'] },
  { key: 'BTTS', label: 'GG / NG', cols: ['Yes', 'No'] },
  { key: 'HT_FT', label: 'HT / FT', cols: ['All 9'], multiGrid: true },
  { key: 'CORRECT_SCORE', label: 'Correct Score', cols: ['Scores'], multiGrid: true },
  { key: 'BTTS_AND_WIN', label: 'Result & GG/NG', cols: ['Combos'], multiGrid: true },
  { key: 'DOUBLE_CHANCE_AND_BTTS', label: 'DC & GG/NG', cols: ['Combos'], multiGrid: true },
  { key: 'DRAW_NO_BET', label: 'Draw No Bet', cols: ['1', '2'] },
  { key: 'FIRST_HALF_1X2', label: '1st Half 1X2', cols: ['1', 'X', '2'] },
  { key: 'FIRST_HALF_OU_0_5', label: '1H O/U 0.5', cols: ['Over', 'Under'] },
  { key: 'FIRST_HALF_OU_1_5', label: '1H O/U 1.5', cols: ['Over', 'Under'] },
  { key: 'FIRST_HALF_CORRECT_SCORE', label: '1H Correct Score', cols: ['Scores'], multiGrid: true },
  { key: 'SECOND_HALF_1X2', label: '2nd Half 1X2', cols: ['1', 'X', '2'] },
  { key: 'SECOND_HALF_OU_0_5', label: '2H O/U 0.5', cols: ['Over', 'Under'] },
  { key: 'SECOND_HALF_OU_1_5', label: '2H O/U 1.5', cols: ['Over', 'Under'] },
  { key: 'HIGHEST_SCORING_HALF', label: 'Highest Half', cols: ['1st', 'Eq', '2nd'] },
  { key: 'EXACT_GOALS', label: 'Exact Goals', cols: ['Goals'], multiGrid: true },
  { key: 'WIN_TO_NIL', label: 'Win to Nil', cols: ['Home', 'Away', 'No'] },
  { key: 'OU_0_5', label: 'O/U 0.5', cols: ['Over', 'Under'] },
  { key: 'OU_1_5', label: 'O/U 1.5', cols: ['Over', 'Under'] },
  { key: 'OU_3_5', label: 'O/U 3.5', cols: ['Over', 'Under'] },
  { key: 'OU_4_5', label: 'O/U 4.5', cols: ['Over', 'Under'] },
  { key: 'ODD_EVEN', label: 'Odd / Even', cols: ['Odd', 'Even'] },
  { key: 'HOME_TEAM_OU_1_5', label: 'Home O/U 1.5', cols: ['Over', 'Under'] },
  { key: 'AWAY_TEAM_OU_1_5', label: 'Away O/U 1.5', cols: ['Over', 'Under'] },
  { key: 'CLEAN_SHEET_HOME', label: 'Home Clean Sheet', cols: ['Yes', 'No'] },
  { key: 'CLEAN_SHEET_AWAY', label: 'Away Clean Sheet', cols: ['Yes', 'No'] },
  { key: 'ASIAN_HANDICAP', label: 'Handicap', cols: ['Lines'], multiGrid: true },
];

export function SportsbookView({
  view,
  selectedLeagueId,
  onSelectLeague,
  onChangeView,
  slipSelections,
  onToggleSelection,
  onLoadSelections,
  settings,
  searchQuery = '',
  onOpenBetSlipCodeHub,
  externalOpenFixtureId = null,
  externalOpenFixtureSeq = 0,
}: SportsbookViewProps) {
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [completedFixtures, setCompletedFixtures] = useState<Fixture[]>([]);
  const [leagues, setLeagues] = useState<League[]>([]);
  const [standings, setStandings] = useState<StandingItem[]>([]);
  const [standingsLeague, setStandingsLeague] = useState('570');
  const [standingsMeta, setStandingsMeta] = useState<{
    leagueName?: string;
    leagueLogo?: string | null;
    season?: number;
  } | null>(null);
  const [standingsLoading, setStandingsLoading] = useState(false);
  const [standingsError, setStandingsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<FootballSyncMeta | null>(null);
  const [feedMeta, setFeedMeta] = useState<{
    dataProvider: string;
    providerLabel: string;
    failoverActive: boolean;
    lastUpdated: string | null;
  } | null>(null);
  const [cacheNotice, setCacheNotice] = useState<{
    stale: boolean;
    lastUpdated: string | null;
    warning: string | null;
    providerStatus?: string;
  } | null>(null);
  const providerStatusRef = useRef<string | undefined>(undefined);
  const [search, setSearch] = useState(searchQuery);
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);
  const [activeFixtureId, setActiveFixtureId] = useState<string | null>(null);
  const [activeFixtureSnapshot, setActiveFixtureSnapshot] = useState<Fixture | null>(null);
  const [fixtureDetails, setFixtureDetails] = useState<FixtureDetailsPayload | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [marketCategory, setMarketCategory] = useState<
    'ALL' | 'MAIN' | 'GOALS' | 'HALVES' | 'TEAMS' | 'HTFT' | 'HANDICAP' | 'SCORE'
  >('ALL');
  const [collapsedMarkets, setCollapsedMarkets] = useState<Record<string, boolean>>({});
  const [activeMarketKey, setActiveMarketKey] = useState<MarketKey>('1X2');
  const [homeTab, setHomeTab] = useState<HomeBoardTab>('ALL');
  const [boardLeagueId, setBoardLeagueId] = useState<string>('');
  const [loadCodeOpen, setLoadCodeOpen] = useState(false);

  // Virtual Football 50-game / 90-minute round state
  const [virtualRound, setVirtualRound] = useState<VirtualRoundMeta | null>(null);
  const [virtualActiveFixtures, setVirtualActiveFixtures] = useState<Fixture[]>([]);
  const [virtualPrevFixtures, setVirtualPrevFixtures] = useState<Fixture[]>([]);
  const [virtualPrevRoundNumber, setVirtualPrevRoundNumber] = useState<number | null>(null);
  const [virtualLeagues, setVirtualLeagues] = useState<League[]>([]);
  const [virtualTab, setVirtualTab] = useState<'ACTIVE' | 'RESULTS'>('ACTIVE');
  const [virtualRemainingSec, setVirtualRemainingSec] = useState<number>(0);
  const virtualRolloverTriggeredRef = useRef<number | null>(null);

  useEffect(() => {
    setSearch(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setActiveFixtureId(null);
    setActiveFixtureSnapshot(null);
    setFixtureDetails(null);
    setDetailsError(null);
    setBoardLeagueId(selectedLeagueId || '');
    if (view === 'VIRTUAL') {
      setVirtualTab('ACTIVE');
    }
  }, [view, selectedLeagueId]);

  async function loadFixtureDetails(fixtureId: string) {
    setDetailsLoading(true);
    setDetailsError(null);
    try {
      const res = await cachedApiFetch<{
        fixture?: Fixture | null;
        details?: FixtureDetailsPayload | null;
        warning?: string;
      }>(`/api/fixture-details?id=${encodeURIComponent(fixtureId)}`, 20_000);
      if (res.fixture) {
        setActiveFixtureSnapshot(res.fixture);
      }
      if (res.details) {
        setFixtureDetails(res.details);
      }
      if (res.warning) {
        setDetailsError(res.warning);
      }
    } catch (err) {
      setDetailsError(
        err instanceof Error ? err.message : 'Match events and statistics are temporarily unavailable.'
      );
    } finally {
      setDetailsLoading(false);
    }
  }

  function openMatch(fixture: Fixture) {
    setActiveFixtureId(fixture.id);
    setActiveFixtureSnapshot(fixture);
    setFixtureDetails(null);
    setDetailsError(null);
    setMarketCategory('ALL');
    setCollapsedMarkets({});
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (fixture.category === 'FOOTBALL' || fixture.category === 'VIRTUAL') {
      void loadFixtureDetails(fixture.id);
    }
  }

  useEffect(() => {
    if (!externalOpenFixtureId || externalOpenFixtureSeq === 0) return;
    const found =
      fixtures.find((f) => f.id === externalOpenFixtureId) ??
      virtualActiveFixtures.find((f) => f.id === externalOpenFixtureId) ??
      virtualPrevFixtures.find((f) => f.id === externalOpenFixtureId);
    if (found) {
      openMatch(found);
      return;
    }
    let active = true;
    Promise.all([
      cachedApiFetch<{ fixtures?: Fixture[] }>('/api/fixtures', 15_000).catch(() => ({
        fixtures: [] as Fixture[],
      })),
      cachedApiFetch<{ fixtures?: Fixture[] }>('/api/virtual', 15_000).catch(() => ({
        fixtures: [] as Fixture[],
      })),
    ]).then(([mainRes, virtRes]) => {
      if (!active) return;
      const match =
        (mainRes.fixtures ?? []).find((f) => f.id === externalOpenFixtureId) ??
        (virtRes.fixtures ?? []).find((f) => f.id === externalOpenFixtureId);
      if (match) openMatch(match);
    });
    return () => {
      active = false;
    };
  }, [externalOpenFixtureId, externalOpenFixtureSeq]);

  function closeMatch() {
    setActiveFixtureId(null);
    setActiveFixtureSnapshot(null);
    setFixtureDetails(null);
    setDetailsError(null);
  }

  function toggleMarketCollapse(key: string) {
    setCollapsedMarkets((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function loadVirtualRound(options?: { forceRefresh?: boolean; silent?: boolean }) {
    if (!options?.silent) setLoading(true);
    setError(null);
    try {
      const vParams = new URLSearchParams();
      if (debouncedSearch.trim()) vParams.set('search', debouncedSearch.trim());
      const vUrl = `/api/virtual${vParams.toString() ? `?${vParams.toString()}` : ''}`;
      const res = await cachedApiFetch<{
        round: VirtualRoundMeta;
        leagues: League[];
        fixtures: Fixture[];
        previousRound?: {
          roundNumber: number;
          endedAt: string;
          totalGames: number;
          fixtures: Fixture[];
        };
      }>(vUrl, 12_000, { forceRefresh: options?.forceRefresh });

      const activeList = Array.isArray(res.fixtures) ? res.fixtures : [];
      const prevList = Array.isArray(res.previousRound?.fixtures)
        ? res.previousRound.fixtures
        : [];
      const leagueList = Array.isArray(res.leagues) ? res.leagues : [];

      setVirtualRound(res.round ?? null);
      setVirtualActiveFixtures(activeList);
      setVirtualPrevFixtures(prevList);
      setVirtualPrevRoundNumber(res.previousRound?.roundNumber ?? null);
      setVirtualLeagues(leagueList);
      if (res.round) {
        const secs = Math.max(
          0,
          Math.ceil((new Date(res.round.endsAt).getTime() - Date.now()) / 1000)
        );
        setVirtualRemainingSec(secs);
      }

      if (view === 'VIRTUAL') {
        setFixtures(activeList);
        setLeagues(leagueList);
        setCacheNotice(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load virtual games right now.');
    } finally {
      setLoading(false);
    }
  }

  async function loadFixtures(options?: { forceRefresh?: boolean; silent?: boolean }) {
    if (view === 'VIRTUAL') {
      await loadVirtualRound(options);
      return;
    }

    if (!options?.silent) setLoading(true);
    setError(null);
    try {
      if (view === 'LIVE') {
        const liveParams = new URLSearchParams();
        if (selectedLeagueId) liveParams.set('leagueId', selectedLeagueId);
        if (debouncedSearch.trim()) liveParams.set('search', debouncedSearch.trim());
        const liveUrl = `/api/live${liveParams.toString() ? `?${liveParams.toString()}` : ''}`;
        const liveRes = await cachedApiFetch<{
          fixtures: Fixture[];
          provider?: string;
          dataProvider?: string;
          providerLabel?: string;
          failoverActive?: boolean;
          stale?: boolean;
          lastUpdated?: string;
          fetchedAt?: string;
          warning?: string | null;
          providerStatus?: string;
          lastSync?: FootballSyncMeta | null;
        }>(liveUrl, 25_000, { forceRefresh: options?.forceRefresh });
        const liveItems = Array.isArray(liveRes.fixtures) ? liveRes.fixtures : [];
        setFixtures(liveItems);
        const liveLeaguesMap = new Map<string, League>();
        for (const f of liveItems) {
          if (f.league) liveLeaguesMap.set(f.league.id, f.league);
        }
        setLeagues(Array.from(liveLeaguesMap.values()));
        setLastSync(liveRes.lastSync ?? null);
        setFeedMeta({
          dataProvider: liveRes.dataProvider ?? liveRes.provider ?? 'HIGHLIGHTLY',
          providerLabel: liveRes.providerLabel ?? 'Highlightly',
          failoverActive: Boolean(liveRes.failoverActive),
          lastUpdated: liveRes.lastUpdated ?? liveRes.fetchedAt ?? liveRes.lastSync?.syncedAt ?? null,
        });
        providerStatusRef.current = liveRes.providerStatus;
        setCacheNotice(
          liveRes.stale
            ? {
                stale: true,
                lastUpdated: liveRes.lastUpdated ?? liveRes.fetchedAt ?? null,
                warning: liveRes.warning ?? null,
                providerStatus: liveRes.providerStatus,
              }
            : null
        );
        return;
      }

      const params = new URLSearchParams();
      if (view === 'UPCOMING') params.set('filter', 'UPCOMING');
      else if (view === 'POPULAR') params.set('filter', 'POPULAR');
      else if (view === 'TODAY') params.set('filter', 'TODAY');
      else if (view === 'TOMORROW') params.set('filter', 'TOMORROW');

      if (view === 'EGAMES') params.set('category', 'EGAMES');
      else if (view !== 'LEAGUES' && view !== 'HOME') params.set('category', 'FOOTBALL');

      if (selectedLeagueId) params.set('leagueId', selectedLeagueId);
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());

      const qs = params.toString();
      const fixturesUrl = qs ? `/api/fixtures?${qs}` : '/api/fixtures';

      const res = await cachedApiFetch<{
        fixtures: Fixture[];
        leagues: League[];
        provider?: string;
        dataProvider?: string;
        providerLabel?: string;
        failoverActive?: boolean;
        virtualRound?: VirtualRoundMeta;
        stale?: boolean;
        lastUpdated?: string;
        warning?: string | null;
        providerStatus?: string;
        lastSync?: FootballSyncMeta | null;
      }>(fixturesUrl, 55_000, { forceRefresh: options?.forceRefresh });

      setFixtures(Array.isArray(res.fixtures) ? res.fixtures : []);
      setLeagues(Array.isArray(res.leagues) ? res.leagues : []);
      if (res.virtualRound) {
        setVirtualRound(res.virtualRound);
        setVirtualRemainingSec(
          Math.max(0, Math.ceil((new Date(res.virtualRound.endsAt).getTime() - Date.now()) / 1000))
        );
      }
      setLastSync(res.lastSync ?? null);
      setFeedMeta({
        dataProvider: res.dataProvider ?? res.provider ?? 'HIGHLIGHTLY',
        providerLabel: res.providerLabel ?? 'Highlightly',
        failoverActive: Boolean(res.failoverActive),
        lastUpdated: res.lastUpdated ?? res.lastSync?.syncedAt ?? null,
      });
      providerStatusRef.current = res.providerStatus;
      setCacheNotice(
        res.stale
          ? {
              stale: true,
              lastUpdated: res.lastUpdated ?? res.lastSync?.syncedAt ?? null,
              warning: res.warning ?? null,
              providerStatus: res.providerStatus,
            }
          : null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load fixtures right now.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (view === 'LEAGUES') return;
    void loadFixtures();

    if (view === 'VIRTUAL') {
      const timer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        void loadVirtualRound({ forceRefresh: true, silent: true });
      }, 15_000);
      return () => window.clearInterval(timer);
    }

    // Only poll views that contain live match updates
    if (view !== 'LIVE' && view !== 'HOME' && view !== 'TODAY') {
      return;
    }

    const intervalMs = view === 'LIVE' ? 20_000 : 30_000;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      // Pause background polling when Highlightly daily quota is exhausted
      if (providerStatusRef.current === 'QUOTA_EXHAUSTED') return;
      void loadFixtures({ forceRefresh: true, silent: true });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [view, selectedLeagueId, debouncedSearch]);

  // Load finished matches on demand when user opens Home -> Completed tab (keeps Home/Live free of finished games)
  useEffect(() => {
    if (view !== 'HOME' || homeTab !== 'COMPLETED') return;
    let active = true;
    cachedApiFetch<{ fixtures?: Fixture[] }>('/api/fixtures?filter=COMPLETED', 15_000, {
      forceRefresh: true,
    })
      .then((res) => {
        if (!active) return;
        setCompletedFixtures(Array.isArray(res.fixtures) ? res.fixtures : []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [view, homeTab]);

  // Load full 50-game virtual feed + previous results whenever user switches to Home -> Virtual (50) tab
  useEffect(() => {
    if (view !== 'HOME' || homeTab !== 'VIRTUAL') return;
    void loadVirtualRound({ forceRefresh: true, silent: virtualActiveFixtures.length > 0 });
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void loadVirtualRound({ forceRefresh: true, silent: true });
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [view, homeTab, debouncedSearch]);

  // Live 1-second countdown ticker for the 90-minute Virtual Football round with automatic rollover refresh
  useEffect(() => {
    if (!virtualRound) return;
    const endsAtMs = new Date(virtualRound.endsAt).getTime();
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((endsAtMs - Date.now()) / 1000));
      setVirtualRemainingSec(remaining);
      if (
        remaining === 0 &&
        virtualRolloverTriggeredRef.current !== virtualRound.cycleIndex &&
        (view === 'VIRTUAL' || view === 'HOME')
      ) {
        virtualRolloverTriggeredRef.current = virtualRound.cycleIndex;
        window.setTimeout(() => {
          if (view === 'VIRTUAL' || homeTab === 'VIRTUAL') {
            void loadVirtualRound({ forceRefresh: true, silent: true });
          } else {
            void loadFixtures({ forceRefresh: true, silent: true });
          }
        }, 1200);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [virtualRound?.cycleIndex, virtualRound?.endsAt, view, homeTab]);

  async function loadStandings(leagueKey: string) {
    setStandingsLoading(true);
    setStandingsError(null);
    try {
      const res = await cachedApiFetch<{
        standings: StandingItem[];
        leagueName?: string;
        leagueLogo?: string | null;
        season?: number;
        message?: string;
        error?: string;
      }>(`/api/standings?league=${encodeURIComponent(leagueKey)}`, 10 * 60_000);
      setStandings(Array.isArray(res.standings) ? res.standings : []);
      setStandingsMeta({
        leagueName: res.leagueName,
        leagueLogo: res.leagueLogo,
        season: res.season,
      });
      if (res.error) setStandingsError(res.error);
      else if (res.message && (!res.standings || res.standings.length === 0)) {
        setStandingsError(res.message);
      }
    } catch (err) {
      setStandings([]);
      setStandingsError(
        err instanceof Error ? err.message : 'Unable to load league standings right now.'
      );
    } finally {
      setStandingsLoading(false);
    }
  }

  useEffect(() => {
    if (view !== 'LEAGUES') return;
    void loadStandings(standingsLeague);
  }, [view, standingsLeague]);

  function isSelected(fixtureId: string, marketKey: string, selectionKey: string) {
    return slipSelections.some(
      (s) =>
        s.fixtureId === fixtureId &&
        s.marketKey === marketKey &&
        s.selectionKey === selectionKey
    );
  }

  const isHomeView = view === 'HOME' && !selectedLeagueId && !search.trim();
  const isVirtualMode = view === 'VIRTUAL' || (isHomeView && homeTab === 'VIRTUAL');
  const footballLeagues = leagues.filter((l) => l.category === 'FOOTBALL');
  const activeVirtualLeagues =
    virtualLeagues.length > 0
      ? virtualLeagues
      : leagues.filter((l) => l.category === 'VIRTUAL');
  const homeBoardLeagues = [...footballLeagues.slice(0, 10), ...activeVirtualLeagues];

  // Filter fixtures for the single unified match board using Africa/Accra calendar date
  const accraDateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: GHANA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayAccra = accraDateFmt.format(new Date());
  const tomorrowAccra = accraDateFmt.format(new Date(Date.now() + 86_400_000));
  const liveFootballCount = fixtures.filter(
    (f) =>
      (f.category === 'FOOTBALL' || f.category === 'VIRTUAL') &&
      (f.status === 'LIVE' || f.status === 'HT')
  ).length;
  const completedFootballCount = completedFixtures.filter(
    (f) => f.category === 'FOOTBALL' && f.status === 'FT'
  ).length;

  const virtualSourceList = isVirtualMode
    ? virtualTab === 'RESULTS'
      ? virtualPrevFixtures
      : virtualActiveFixtures.length > 0
        ? virtualActiveFixtures
        : fixtures.filter((f) => f.category === 'VIRTUAL' && f.status !== 'FT')
    : isHomeView && homeTab === 'COMPLETED'
      ? completedFixtures
      : fixtures;

  const isHomeMixedTab =
    isHomeView &&
    (homeTab === 'ALL' ||
      homeTab === 'LIVE' ||
      homeTab === 'UPCOMING' ||
      homeTab === 'TODAY' ||
      homeTab === 'NEXT3H');

  const isFinishedFixture = (f: Fixture) =>
    f.status === 'FT' || f.status === 'CANCELLED' || f.status === 'POSTPONED';

  const filteredRawFixtures = virtualSourceList.filter((f) => {
    if (isVirtualMode) {
      if (boardLeagueId && f.leagueId !== boardLeagueId) return false;
      if (virtualTab !== 'RESULTS' && isFinishedFixture(f)) return false;
      return true;
    }
    if (isHomeView) {
      if (homeTab === 'EGAMES') return f.category === 'EGAMES' && !isFinishedFixture(f);
      if (boardLeagueId && f.leagueId !== boardLeagueId) return false;

      if (homeTab === 'COMPLETED') {
        return f.category === 'FOOTBALL' && f.status === 'FT';
      }

      // Immediately hide any finished virtual, real, or admin-published game from Home & Live tabs
      if (isFinishedFixture(f)) return false;

      if (homeTab === 'ALL') {
        if (f.category === 'VIRTUAL') return true;
        if (f.category !== 'FOOTBALL') return false;
        return f.status === 'LIVE' || f.status === 'HT' || f.status === 'UPCOMING';
      }
      if (homeTab === 'LIVE') {
        if (f.category !== 'FOOTBALL' && f.category !== 'VIRTUAL') return false;
        return f.status === 'LIVE' || f.status === 'HT';
      }
      if (homeTab === 'UPCOMING') {
        if (f.category !== 'FOOTBALL' && f.category !== 'VIRTUAL') return false;
        return f.status === 'UPCOMING';
      }
      if (homeTab === 'TODAY') {
        if (f.category === 'VIRTUAL') return true;
        if (f.category !== 'FOOTBALL') return false;
        return (
          accraDateFmt.format(new Date(f.kickoffAt)) === todayAccra ||
          f.status === 'LIVE' ||
          f.status === 'HT'
        );
      }
      if (homeTab === 'NEXT3H') {
        if (f.category === 'VIRTUAL') return true;
        if (f.category !== 'FOOTBALL') return false;
        const delta = new Date(f.kickoffAt).getTime() - Date.now();
        return (
          f.status === 'LIVE' ||
          f.status === 'HT' ||
          (delta >= -60 * 60_000 && delta <= 3 * 3600_000)
        );
      }

      if (f.category !== 'FOOTBALL') return false;
      if (homeTab === 'TOMORROW') {
        return accraDateFmt.format(new Date(f.kickoffAt)) === tomorrowAccra;
      }
      return true;
    }
    if (boardLeagueId && f.leagueId !== boardLeagueId) return false;
    if (view !== 'LEAGUES' && isFinishedFixture(f)) return false;
    return true;
  });

  const visibleFixtures = isVirtualMode
    ? [...filteredRawFixtures].sort((a, b) => {
        const rank = (s: Fixture['status']) =>
          s === 'LIVE' || s === 'HT' ? 0 : s === 'UPCOMING' ? 1 : 2;
        const ra = rank(a.status);
        const rb = rank(b.status);
        if (ra !== rb) return ra - rb;
        return a.id.localeCompare(b.id);
      })
    : isHomeMixedTab
      ? interleaveHomeFixtures(filteredRawFixtures)
      : [...filteredRawFixtures].sort((a, b) => {
          const rank = (s: Fixture['status']) =>
            s === 'LIVE' || s === 'HT' ? 0 : s === 'UPCOMING' ? 1 : 2;
          const ra = rank(a.status);
          const rb = rank(b.status);
          if (ra !== rb) return ra - rb;
          return new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime();
        });

  const liveVisibleCount = visibleFixtures.filter(
    (f) => f.status === 'LIVE' || f.status === 'HT'
  ).length;
  const upcomingVisibleCount = visibleFixtures.filter((f) => f.status === 'UPCOMING').length;
  const completedVisibleCount = visibleFixtures.filter(
    (f) => f.status !== 'LIVE' && f.status !== 'HT' && f.status !== 'UPCOMING'
  ).length;

  const activeMarketMeta = MARKET_TABS.find((t) => t.key === activeMarketKey) ?? MARKET_TABS[0];

  const openedFixture = activeFixtureId
    ? virtualActiveFixtures.find((f) => f.id === activeFixtureId) ??
      virtualPrevFixtures.find((f) => f.id === activeFixtureId) ??
      fixtures.find((f) => f.id === activeFixtureId) ??
      activeFixtureSnapshot
    : null;

  function getMarketCategory(
    key: MarketKey
  ): 'MAIN' | 'GOALS' | 'HALVES' | 'TEAMS' | 'HTFT' | 'HANDICAP' | 'SCORE' {
    if (
      key === '1X2' ||
      key === 'DOUBLE_CHANCE' ||
      key === 'DRAW_NO_BET' ||
      key === 'BTTS_AND_WIN' ||
      key === 'DOUBLE_CHANCE_AND_BTTS' ||
      key === 'WIN_TO_NIL'
    ) {
      return 'MAIN';
    }
    if (
      key === 'OU_0_5' ||
      key === 'OU_1_5' ||
      key === 'OU_2_5' ||
      key === 'OU_3_5' ||
      key === 'OU_4_5' ||
      key === 'BTTS' ||
      key === 'ODD_EVEN' ||
      key === 'EXACT_GOALS'
    ) {
      return 'GOALS';
    }
    if (
      key === 'FIRST_HALF_1X2' ||
      key === 'FIRST_HALF_OU_0_5' ||
      key === 'FIRST_HALF_OU_1_5' ||
      key === 'SECOND_HALF_1X2' ||
      key === 'SECOND_HALF_OU_0_5' ||
      key === 'SECOND_HALF_OU_1_5' ||
      key === 'HIGHEST_SCORING_HALF'
    ) {
      return 'HALVES';
    }
    if (
      key === 'HOME_TEAM_OU_1_5' ||
      key === 'AWAY_TEAM_OU_1_5' ||
      key === 'CLEAN_SHEET_HOME' ||
      key === 'CLEAN_SHEET_AWAY'
    ) {
      return 'TEAMS';
    }
    if (key === 'HT_FT') return 'HTFT';
    if (key === 'ASIAN_HANDICAP') return 'HANDICAP';
    return 'SCORE';
  }

  // ---------- MATCH DETAIL VIEW ----------
  if (openedFixture) {
    const isLive = openedFixture.status === 'LIVE' || openedFixture.status === 'HT';
    const isClosed = isFixtureClosed(openedFixture.status);
    const timeInfo = formatCardTime(
      openedFixture.kickoffAt,
      openedFixture.status,
      openedFixture.minute
    );
    const fullKickoff = new Date(openedFixture.kickoffAt).toLocaleString('en-GB', {
      timeZone: GHANA_TZ,
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });

    const totalSelections = openedFixture.markets.reduce(
      (sum, m) => sum + m.selections.length,
      0
    );

    const availableCats = new Set(openedFixture.markets.map((m) => getMarketCategory(m.marketKey)));
    const categoryTabs: Array<{
      id: 'ALL' | 'MAIN' | 'GOALS' | 'HALVES' | 'TEAMS' | 'HTFT' | 'HANDICAP' | 'SCORE';
      label: string;
    }> = [
      { id: 'ALL', label: `All (${openedFixture.markets.length})` },
      ...(availableCats.has('MAIN') ? [{ id: 'MAIN' as const, label: 'Main' }] : []),
      ...(availableCats.has('GOALS') ? [{ id: 'GOALS' as const, label: 'Goals' }] : []),
      ...(availableCats.has('HALVES') ? [{ id: 'HALVES' as const, label: 'Halves' }] : []),
      ...(availableCats.has('TEAMS') ? [{ id: 'TEAMS' as const, label: 'Team Goals & CS' }] : []),
      ...(availableCats.has('HTFT') ? [{ id: 'HTFT' as const, label: 'HT / FT' }] : []),
      ...(availableCats.has('HANDICAP') ? [{ id: 'HANDICAP' as const, label: 'Handicap' }] : []),
      ...(availableCats.has('SCORE') ? [{ id: 'SCORE' as const, label: 'Correct Score' }] : []),
    ];

    const filteredMarkets =
      marketCategory === 'ALL'
        ? openedFixture.markets
        : openedFixture.markets.filter((m) => getMarketCategory(m.marketKey) === marketCategory);

    return (
      <div
        className={`w-full min-h-[calc(100vh-3.5rem)] lg:min-h-0 lg:overflow-hidden lg:rounded-xl lg:border ${
          isLive
            ? 'bg-[#090B0E] text-white lg:border-neutral-800'
            : 'bg-white text-[#111827] dark:bg-[#111419] dark:text-white lg:border-neutral-200 dark:lg:border-neutral-800'
        }`}
      >
        {/* Sticky Match Header */}
        <div
          className={`sticky top-14 z-30 flex items-center justify-between gap-2 border-b px-3 py-2.5 lg:px-4 ${
            isLive
              ? 'border-neutral-800 bg-[#0F1217] text-white'
              : 'border-neutral-200 bg-white text-[#111827] dark:border-neutral-800 dark:bg-[#161B22] dark:text-white'
          }`}
        >
          <button
            type="button"
            onClick={closeMatch}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-bold ${
              isLive
                ? 'text-white hover:bg-white/10'
                : 'text-[#111827] hover:bg-neutral-100 dark:text-white dark:hover:bg-white/10'
            }`}
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p
              className={`truncate text-xs font-bold ${
                isLive ? 'text-white' : 'text-[#111827] dark:text-white'
              }`}
            >
              {openedFixture.league.country} · {openedFixture.league.name}
            </p>
            <p
              className={`truncate text-[10px] ${
                isLive ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'
              }`}
            >
              {openedFixture.markets.length} markets · {totalSelections} selections
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (openedFixture.category === 'VIRTUAL') {
                void loadVirtualRound({ forceRefresh: true });
              } else {
                void loadFixtures({ forceRefresh: true });
              }
              if (openedFixture.category === 'FOOTBALL' || openedFixture.category === 'VIRTUAL') {
                void loadFixtureDetails(openedFixture.id);
              }
            }}
            aria-label="Refresh match details and odds"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              isLive
                ? 'text-neutral-300 hover:bg-white/10 hover:text-white'
                : 'text-neutral-600 hover:bg-neutral-100 hover:text-[#111827] dark:text-neutral-300 dark:hover:bg-white/10 dark:hover:text-white'
            }`}
          >
            <RefreshCw className={`h-4 w-4 ${loading || detailsLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Scoreboard Hero Card */}
        <div
          className={`relative overflow-hidden px-4 pb-5 pt-5 ${
            isLive
              ? 'bg-gradient-to-b from-[#171B22] via-[#0F1217] to-[#090B0E] text-white'
              : 'bg-gradient-to-b from-[#F8F9FA] via-white to-white text-[#111827] dark:from-[#1B2028] dark:via-[#14181F] dark:to-[#111419] dark:text-white'
          }`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-[11px]">
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 rounded bg-[#E41827] px-2 py-0.5 font-mono text-[10px] font-black uppercase text-white">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                {openedFixture.status === 'HT' ? 'HALF TIME' : `LIVE ${openedFixture.minute}'`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-neutral-700 dark:bg-white/10 dark:text-neutral-200">
                <Clock className="h-3 w-3 text-[#0D9737]" />
                {fullKickoff.toUpperCase()} GMT
              </span>
            )}
            {openedFixture.venue && (
              <span
                className={`inline-flex items-center gap-1 text-[10px] ${
                  isLive ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                <MapPin className="h-3 w-3" />
                {openedFixture.venue}
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 items-center gap-2 text-center">
            <div className="flex flex-col items-center">
              <TeamCrest
                name={openedFixture.homeTeam.name}
                shortName={openedFixture.homeTeam.shortName}
                primaryColor={openedFixture.homeTeam.primaryColor}
                secondaryColor={openedFixture.homeTeam.secondaryColor}
                logoUrl={openedFixture.homeTeam.logoUrl}
                size={46}
              />
              <h2
                className={`mt-2 text-sm font-bold leading-tight sm:text-base ${
                  isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                }`}
              >
                {openedFixture.homeTeam.name}
              </h2>
              {openedFixture.homeTeam.recentForm && (
                <div className="mt-1.5 flex items-center gap-0.5">
                  {openedFixture.homeTeam.recentForm
                    .slice(-5)
                    .split('')
                    .map((ch, i) => (
                      <span
                        key={i}
                        className={`flex h-4 w-4 items-center justify-center rounded-[2px] text-[9px] font-black text-white ${
                          ch === 'W'
                            ? 'bg-[#0D9737]'
                            : ch === 'D'
                              ? 'bg-neutral-500'
                              : 'bg-[#E41827]'
                        }`}
                      >
                        {ch}
                      </span>
                    ))}
                </div>
              )}
            </div>

            <div className="flex flex-col items-center justify-center">
              {isLive || openedFixture.status === 'FT' ? (
                <>
                  <div
                    className={`font-mono text-3xl font-black tracking-tight tabular-nums sm:text-4xl ${
                      isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                    }`}
                  >
                    {openedFixture.homeScore}
                    <span className="mx-1.5 text-neutral-500">:</span>
                    {openedFixture.awayScore}
                  </div>
                  <span
                    className={`mt-1 text-[11px] font-bold ${
                      isLive ? 'text-[#12C457]' : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {timeInfo.top}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-lg font-black text-[#111827] dark:text-white">{timeInfo.top}</span>
                  <span className="mt-0.5 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                    {timeInfo.sub}
                  </span>
                </>
              )}
              {isClosed && (
                <span className="mt-2 inline-flex items-center gap-1 rounded bg-neutral-200 px-2 py-0.5 text-[10px] font-bold text-neutral-700 dark:bg-white/10 dark:text-neutral-300">
                  <Lock className="h-3 w-3" />
                  Markets Closed
                </span>
              )}
            </div>

            <div className="flex flex-col items-center">
              <TeamCrest
                name={openedFixture.awayTeam.name}
                shortName={openedFixture.awayTeam.shortName}
                primaryColor={openedFixture.awayTeam.primaryColor}
                secondaryColor={openedFixture.awayTeam.secondaryColor}
                logoUrl={openedFixture.awayTeam.logoUrl}
                size={46}
              />
              <h2
                className={`mt-2 text-sm font-bold leading-tight sm:text-base ${
                  isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                }`}
              >
                {openedFixture.awayTeam.name}
              </h2>
              {openedFixture.awayTeam.recentForm && (
                <div className="mt-1.5 flex items-center gap-0.5">
                  {openedFixture.awayTeam.recentForm
                    .slice(-5)
                    .split('')
                    .map((ch, i) => (
                      <span
                        key={i}
                        className={`flex h-4 w-4 items-center justify-center rounded-[2px] text-[9px] font-black text-white ${
                          ch === 'W'
                            ? 'bg-[#0D9737]'
                            : ch === 'D'
                              ? 'bg-neutral-500'
                              : 'bg-[#E41827]'
                        }`}
                      >
                        {ch}
                      </span>
                    ))}
                </div>
              )}
            </div>
          </div>

          {/* Match Details Loading / Warning */}
          {detailsLoading && (
            <div
              className={`mt-4 flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-[11px] ${
                isLive
                  ? 'border-white/10 bg-black/30 text-neutral-300'
                  : 'border-neutral-200 bg-neutral-50 text-neutral-600 dark:border-white/10 dark:bg-black/30 dark:text-neutral-300'
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#E41827]" />
              Loading live match events, statistics &amp; lineups...
            </div>
          )}

          {detailsError && !detailsLoading && (
            <div
              className={`mt-3 rounded-lg border px-3 py-2 text-[11px] ${
                isLive
                  ? 'border-amber-500/30 bg-amber-950/30 text-amber-200'
                  : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200'
              }`}
            >
              {detailsError}
            </div>
          )}

          {/* Match Statistics (from API-Football /fixture-details) */}
          {(() => {
            const statsList =
              fixtureDetails?.statistics && fixtureDetails.statistics.length > 0
                ? fixtureDetails.statistics
                : openedFixture.statistics ?? [];
            if (statsList.length === 0) return null;
            return (
              <div
                className={`mt-4 rounded-lg border px-3 py-2.5 ${
                  isLive
                    ? 'border-white/10 bg-black/40'
                    : 'border-neutral-200 bg-neutral-50 dark:border-white/10 dark:bg-black/40'
                }`}
              >
                <p
                  className={`mb-2 text-[10px] font-bold uppercase tracking-wider ${
                    isLive ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  Match Statistics
                </p>
                <div className="space-y-1.5 text-[11px]">
                  {statsList.slice(0, 10).map((st, idx) => (
                    <div key={`${st.label}-${idx}`} className="grid grid-cols-3 items-center gap-2">
                      <span
                        className={`font-mono font-bold ${
                          isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                        }`}
                      >
                        {st.home}
                      </span>
                      <span
                        className={`truncate text-center text-[10.5px] ${
                          isLive ? 'text-neutral-400' : 'text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        {st.label}
                      </span>
                      <span
                        className={`text-right font-mono font-bold ${
                          isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                        }`}
                      >
                        {st.away}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Match Events Timeline */}
          {(() => {
            const eventsList =
              fixtureDetails?.events && fixtureDetails.events.length > 0
                ? fixtureDetails.events
                : openedFixture.events;
            if (eventsList.length === 0) return null;
            return (
              <div
                className={`mt-4 rounded-lg border px-3 py-2 ${
                  isLive
                    ? 'border-white/10 bg-black/40'
                    : 'border-neutral-200 bg-neutral-50 dark:border-white/10 dark:bg-black/40'
                }`}
              >
                <p
                  className={`mb-1.5 text-[10px] font-bold uppercase tracking-wider ${
                    isLive ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  Match Events
                </p>
                <div
                  className={`flex flex-wrap gap-x-3 gap-y-1.5 font-mono text-[11px] ${
                    isLive ? 'text-neutral-200' : 'text-neutral-700 dark:text-neutral-200'
                  }`}
                >
                  {eventsList.map((ev, idx) => (
                    <span key={idx} className="inline-flex items-center gap-1">
                      <span className={`font-bold ${isLive ? 'text-[#12C457]' : 'text-[#0D9737]'}`}>
                        {ev.minute}
                        {ev.extraMinute ? `+${ev.extraMinute}` : ''}&apos;
                      </span>
                      <span>{ev.label}</span>
                    </span>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Starting Lineups (when announced by API-Football) */}
          {fixtureDetails?.lineups && fixtureDetails.lineups.length > 0 && (
            <div
              className={`mt-4 rounded-lg border px-3 py-2.5 ${
                isLive
                  ? 'border-white/10 bg-black/40'
                  : 'border-neutral-200 bg-neutral-50 dark:border-white/10 dark:bg-black/40'
              }`}
            >
              <p
                className={`mb-2 text-[10px] font-bold uppercase tracking-wider ${
                  isLive ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'
                }`}
              >
                Starting Lineups
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {fixtureDetails.lineups.slice(0, 2).map((lu) => (
                  <div key={lu.teamId || lu.teamName} className="text-[11px]">
                    <div className="mb-1 flex items-center justify-between font-bold">
                      <span>{lu.teamName}</span>
                      {lu.formation && (
                        <span className="font-mono text-[10px] text-[#E41827]">{lu.formation}</span>
                      )}
                    </div>
                    <div
                      className={`space-y-0.5 ${isLive ? 'text-neutral-300' : 'text-neutral-700'}`}
                    >
                      {lu.startXI.slice(0, 11).map((p, idx) => (
                        <div key={`${p.name}-${idx}`} className="flex items-center justify-between gap-2">
                          <span className="truncate">
                            {p.number !== null ? `${p.number}. ` : ''}
                            {p.name}
                          </span>
                          {p.pos && (
                            <span className="font-mono text-[10px] text-neutral-400">{p.pos}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Independent Odds Engine Strip */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 border-y px-3.5 py-2.5 text-[11px] lg:px-4 ${
            isLive
              ? 'border-neutral-800 bg-[#12151B] text-neutral-300'
              : 'border-neutral-200 bg-[#F4F5F7] text-neutral-600 dark:border-neutral-800 dark:bg-[#151921] dark:text-neutral-300'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span>
              Model xG:{' '}
              <strong className={`font-mono ${isLive ? 'text-white' : 'text-[#111827] dark:text-white'}`}>
                {openedFixture.expectedGoals.lambdaHome} – {openedFixture.expectedGoals.lambdaAway}
              </strong>
            </span>
            <span className={isLive ? 'text-neutral-600' : 'text-neutral-300 dark:text-neutral-600'}>·</span>
            <span>
              Win %:{' '}
              <strong className={`font-mono ${isLive ? 'text-white' : 'text-[#111827] dark:text-white'}`}>
                {(openedFixture.expectedGoals.homeWinProb * 100).toFixed(0)} /{' '}
                {(openedFixture.expectedGoals.drawProb * 100).toFixed(0)} /{' '}
                {(openedFixture.expectedGoals.awayWinProb * 100).toFixed(0)}
              </strong>
            </span>
          </div>
          <span className={`font-semibold ${isLive ? 'text-[#12C457]' : 'text-[#0D9737] dark:text-[#28C76F]'}`}>
            Calculated Independent Odds
          </span>
        </div>

        {/* Market Category Tabs */}
        <div
          className={`no-scrollbar flex items-center gap-2 overflow-x-auto border-b px-3 py-2.5 lg:px-4 ${
            isLive
              ? 'border-neutral-800 bg-[#0F1217]'
              : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#111419]'
          }`}
        >
          {categoryTabs.map((cat) => {
            const active = marketCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setMarketCategory(cat.id)}
                className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#E41827] text-white'
                    : isLive
                      ? 'bg-[#1F242D] text-neutral-300 hover:bg-[#2A313D] hover:text-white'
                      : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-[#1B202A] dark:text-neutral-200 dark:hover:bg-[#252B37]'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* All Available Markets List */}
        <div
          className={`space-y-2.5 p-3 pb-8 lg:p-4 ${
            isLive ? 'bg-[#090B0E]' : 'bg-[#F4F5F7] dark:bg-[#0B0D11]'
          }`}
        >
          {filteredMarkets.length === 0 ? (
            <div
              className={`rounded-lg border px-4 py-10 text-center text-xs ${
                isLive
                  ? 'border-neutral-800 bg-[#12151B] text-neutral-400'
                  : 'border-neutral-200 bg-white text-neutral-500 dark:border-neutral-800 dark:bg-[#141820] dark:text-neutral-400'
              }`}
            >
              No markets available in this category for this match.
            </div>
          ) : (
            filteredMarkets.map((market) => {
              const collapsed = Boolean(collapsedMarkets[market.marketKey]);
              const isCorrectScore =
                market.marketKey === 'CORRECT_SCORE' ||
                market.marketKey === 'FIRST_HALF_CORRECT_SCORE';
              const gridClass = isCorrectScore
                ? 'grid-cols-3 sm:grid-cols-4'
                : market.selections.length === 2
                  ? 'grid-cols-2'
                  : market.selections.length === 3
                    ? 'grid-cols-3'
                    : 'grid-cols-2 sm:grid-cols-3';

              return (
                <div
                  key={market.marketKey}
                  className={`overflow-hidden rounded-lg border ${
                    isLive
                      ? 'border-neutral-800 bg-[#12151B]'
                      : 'border-neutral-200 bg-white shadow-[0_1px_4px_rgba(0,0,0,0.03)] dark:border-neutral-800 dark:bg-[#151921]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleMarketCollapse(market.marketKey)}
                    className={`flex w-full items-center justify-between px-3.5 py-3 text-left transition ${
                      isLive ? 'hover:bg-[#1A1F27]' : 'hover:bg-neutral-50 dark:hover:bg-[#1B202A]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`truncate text-[13px] font-bold ${
                          isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                        }`}
                      >
                        {market.marketLabel}
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                          isLive
                            ? 'bg-white/10 text-neutral-300'
                            : 'bg-neutral-100 text-neutral-600 dark:bg-white/10 dark:text-neutral-300'
                        }`}
                      >
                        {market.source === 'INDEPENDENT_ENGINE' ? 'Calculated' : 'Provider'}
                      </span>
                    </div>
                    <div
                      className={`flex shrink-0 items-center gap-2 text-[11px] ${
                        isLive ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      <span className="hidden font-mono sm:inline">
                        Margin {market.marginPercent}%
                      </span>
                      {collapsed ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronUp className="h-4 w-4" />
                      )}
                    </div>
                  </button>

                  {!collapsed && (
                    <div
                      className={`grid gap-2 border-t p-3 ${
                        isLive ? 'border-neutral-800/80' : 'border-neutral-100 dark:border-neutral-800/80'
                      } ${gridClass}`}
                    >
                      {market.selections.map((sel) => {
                        const active = isSelected(
                          openedFixture.id,
                          market.marketKey,
                          sel.selectionKey
                        );
                        return (
                          <button
                            key={sel.selectionKey}
                            type="button"
                            disabled={isClosed}
                            onClick={() => {
                              if (isClosed) return;
                              onToggleSelection({
                                fixtureId: openedFixture.id,
                                matchLabel: `${openedFixture.homeTeam.name} vs ${openedFixture.awayTeam.name}`,
                                homeTeam: openedFixture.homeTeam.name,
                                awayTeam: openedFixture.awayTeam.name,
                                homeTeamLogo: openedFixture.homeTeam.logoUrl ?? null,
                                awayTeamLogo: openedFixture.awayTeam.logoUrl ?? null,
                                homePrimaryColor: openedFixture.homeTeam.primaryColor,
                                homeSecondaryColor: openedFixture.homeTeam.secondaryColor,
                                awayPrimaryColor: openedFixture.awayTeam.primaryColor,
                                awaySecondaryColor: openedFixture.awayTeam.secondaryColor,
                                leagueName: openedFixture.league.name,
                                kickoffAt: openedFixture.kickoffAt,
                                matchStatus: openedFixture.status,
                                marketKey: market.marketKey,
                                marketLabel: market.marketLabel,
                                selectionKey: sel.selectionKey,
                                selectionLabel: sel.selectionLabel,
                                odds: sel.odds,
                                originalOdds: sel.odds,
                                source: sel.source,
                              });
                            }}
                            className={`flex min-h-[44px] items-center justify-between gap-2 rounded-[5px] px-3 py-2 text-xs transition-colors ${
                              isClosed
                                ? isLive
                                  ? 'cursor-not-allowed bg-[#1F242C] text-neutral-500'
                                  : 'cursor-not-allowed bg-neutral-100 text-neutral-400 dark:bg-[#1D222B] dark:text-neutral-500'
                                : active
                                  ? 'bg-[#0D9737] font-bold text-white shadow-sm'
                                  : isLive
                                    ? 'bg-[#222832] text-neutral-100 hover:bg-[#2E3643]'
                                    : 'bg-[#E8F5E9] text-[#0D6B2A] hover:bg-[#D4EED6] dark:bg-[#192B22] dark:text-neutral-100 dark:hover:bg-[#213A2D]'
                            }`}
                          >
                            <span className="truncate text-[11.5px] font-medium">
                              {sel.selectionLabel}
                            </span>
                            <span
                              className={`shrink-0 font-mono text-[13px] font-extrabold tabular-nums ${
                                isClosed
                                  ? isLive
                                    ? 'text-neutral-500'
                                    : 'text-neutral-400 dark:text-neutral-500'
                                  : active
                                    ? 'text-white'
                                    : isLive
                                      ? 'text-[#12C457]'
                                      : 'text-[#0D6B2A] dark:text-[#22C55E]'
                              }`}
                            >
                              {isClosed ? <Lock className="h-3.5 w-3.5" /> : sel.odds.toFixed(2)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  // ---------- UNIFIED SINGLE SPORTSBOOK INTERFACE ----------
  return (
    <div className="w-full overflow-x-clip">
      {/* HOME REFERENCE SHOWCASE: Story Cards + 6 Icons + 4 Filter Tiles + Hot Matches + Verify Code + Dark LIVE Section */}
      {isHomeView && (
        <HomeReferenceShowcase
          fixtures={fixtures}
          leagues={leagues}
          slipSelections={slipSelections}
          onToggleSelection={onToggleSelection}
          onOpenFixture={(fx) => openMatch(fx)}
          onChangeView={onChangeView}
          onSelectHomeBoardFilter={({ tab, leagueId }) => {
            if (tab) setHomeTab(tab);
            if (typeof leagueId === 'string') setBoardLeagueId(leagueId);
            window.setTimeout(() => {
              document
                .getElementById('strikebet-sportsbook-board')
                ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 60);
          }}
          onOpenBetSlipCodeHub={() => {
            if (onOpenBetSlipCodeHub) onOpenBetSlipCodeHub();
            else setLoadCodeOpen(true);
          }}
        />
      )}

      {/* SINGLE UNIFIED SPORTSBOOK BOARD (Sports / Upcoming / All Matches below LIVE) */}
      {view !== 'LEAGUES' && (
        <section
          id="strikebet-sportsbook-board"
          className={`w-full overflow-hidden border-t border-neutral-200 bg-white text-[#111827] dark:border-neutral-800 dark:bg-[#111419] dark:text-white lg:rounded-xl lg:border lg:border-neutral-200 dark:lg:border-neutral-800 ${
            isHomeView ? 'mt-0 lg:mt-3' : ''
          }`}
        >
          {/* Unified Board Header Bar */}
          {isHomeView ? (
            <div className="flex items-center justify-between gap-2 bg-[#111419] px-3 text-white lg:px-4">
              <div className="no-scrollbar flex items-center gap-4 overflow-x-auto">
                {(
                  [
                    ['ALL', 'All Matches'],
                    ['LIVE', `Live${liveFootballCount > 0 ? ` (${liveFootballCount})` : ''}`],
                    ['TODAY', 'Today'],
                    ['TOMORROW', 'Tomorrow'],
                    ['NEXT3H', 'Next 3h'],
                    ['UPCOMING', 'Upcoming'],
                    [
                      'COMPLETED',
                      `Finished${completedFootballCount > 0 ? ` (${completedFootballCount})` : ''}`,
                    ],
                    ['VIRTUAL', 'Virtual (50)'],
                    ['EGAMES', 'E-Games'],
                  ] as Array<[HomeBoardTab, string]>
                ).map(([key, label]) => {
                  const active = homeTab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setHomeTab(key);
                        if (key === 'VIRTUAL' || key === 'EGAMES') setBoardLeagueId('');
                        if (key === 'VIRTUAL') setVirtualTab('ACTIVE');
                      }}
                      className={`relative shrink-0 py-3 text-xs font-bold whitespace-nowrap transition-colors ${
                        active ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      {key === 'LIVE' && (
                        <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[#E41827]" />
                      )}
                      {label}
                      {active && (
                        <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#E41827]" />
                      )}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() =>
                  homeTab === 'VIRTUAL'
                    ? void loadVirtualRound({ forceRefresh: true })
                    : void loadFixtures({ forceRefresh: true })
                }
                aria-label="Refresh fixtures"
                className="shrink-0 rounded-md p-1.5 text-neutral-300 hover:bg-white/10 hover:text-white"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          ) : (
            <div className="bg-[#111419] px-3 py-3 text-white lg:px-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h1 className="font-display text-xl font-bold tracking-wide sm:text-2xl">
                    {view === 'LIVE'
                      ? 'Live Football'
                      : view === 'TODAY'
                        ? "Today's Matches"
                        : view === 'TOMORROW'
                          ? "Tomorrow's Matches"
                          : view === 'POPULAR'
                            ? 'Popular Matches'
                            : view === 'VIRTUAL'
                              ? 'Virtual Football — 50 Live Games'
                              : view === 'EGAMES'
                                ? 'E-Games'
                                : 'Upcoming Matches'}
                  </h1>
                  <p className="text-[11px] text-neutral-400">
                    {view === 'VIRTUAL'
                      ? '100 unique virtual clubs · 50 simultaneous 90-min games · Auto-rolls to 50 new games at FT · All 19 bet markets'
                      : 'Kickoff times in Ghana GMT · Independent Poisson Odds Engine'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="relative w-40 sm:w-52">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search team..."
                      className="h-8 w-full rounded-md border border-neutral-700 bg-[#1B2028] pl-8 pr-2.5 text-xs text-white placeholder-neutral-400 outline-none focus:border-[#E41827]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadFixtures({ forceRefresh: true })}
                    aria-label="Refresh fixtures"
                    className="flex h-8 w-8 items-center justify-center rounded-md border border-neutral-700 bg-[#1B2028] text-neutral-300 hover:text-white"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>
              {selectedLeagueId && (
                <div className="mt-2 flex items-center justify-between text-xs text-neutral-300">
                  <span>
                    Competition:{' '}
                    <strong className="text-white">
                      {leagues.find((l) => l.id === selectedLeagueId)?.name ?? selectedLeagueId}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectLeague('')}
                    className="font-semibold text-[#12C457] hover:underline"
                  >
                    Clear filter
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Virtual Football 90-Minute Round Control Bar & 5 Division Filters */}
          {isVirtualMode && (
            <div className="border-b border-neutral-800 bg-[#151921] text-white">
              <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3 lg:px-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-extrabold tracking-tight text-white">
                      Virtual Round #{virtualRound?.roundNumber ?? '—'}
                    </span>
                    <span className="text-neutral-500">·</span>
                    <span className="font-mono font-bold tabular-nums text-[#12C457]">
                      {virtualRound
                        ? virtualRound.phase === 'HALF_TIME'
                          ? 'HT (45\')'
                          : `${Math.min(90, Math.max(1, Math.floor((5400 - virtualRemainingSec) / 60) + 1))}' / 90'`
                        : '01\' / 90\''}
                    </span>
                    <span className="text-neutral-500">·</span>
                    <span className="text-neutral-300">
                      {virtualActiveFixtures.length || 50} Active Games · 100 Unique Teams
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2.5">
                    <svg
                      viewBox="0 0 100 4"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                      className="h-1.5 w-36 overflow-hidden rounded-full bg-neutral-800 sm:w-52"
                    >
                      <rect
                        x="0"
                        y="0"
                        height="4"
                        rx="2"
                        fill="#0D9737"
                        width={Math.min(100, Math.max(2, ((5400 - virtualRemainingSec) / 5400) * 100))}
                      />
                    </svg>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-neutral-300">
                      Next 50 Games in{' '}
                      <strong className="text-amber-300">
                        {formatCountdownMmSs(virtualRemainingSec)}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Active Round (50) vs Previous Results (50) Switcher */}
                <div className="flex items-center gap-1 rounded-md border border-neutral-800 bg-[#0F1217] p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setVirtualTab('ACTIVE')}
                    className={`rounded px-2.5 py-1.5 transition-colors ${
                      virtualTab === 'ACTIVE'
                        ? 'bg-[#E41827] text-white'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Live Round ({virtualActiveFixtures.length || 50})
                  </button>
                  <button
                    type="button"
                    onClick={() => setVirtualTab('RESULTS')}
                    className={`rounded px-2.5 py-1.5 transition-colors ${
                      virtualTab === 'RESULTS'
                        ? 'bg-[#1F2530] text-white'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    Prev Results ({virtualPrevFixtures.length || 50})
                  </button>
                </div>
              </div>

              {/* 5 Virtual Divisions Strip */}
              {activeVirtualLeagues.length > 0 && (
                <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-t border-neutral-800 bg-[#0F1217] px-3 py-2 lg:px-4">
                  <button
                    type="button"
                    onClick={() => setBoardLeagueId('')}
                    className={`shrink-0 rounded-md border px-2.5 py-1 text-xs font-bold transition-colors ${
                      boardLeagueId === ''
                        ? 'border-[#E41827] bg-[#E41827] text-white'
                        : 'border-neutral-800 bg-[#181D26] text-neutral-300 hover:border-neutral-600'
                    }`}
                  >
                    All Divisions ({virtualTab === 'RESULTS' ? virtualPrevFixtures.length : virtualActiveFixtures.length || 50})
                  </button>
                  {activeVirtualLeagues.map((league) => {
                    const active = boardLeagueId === league.id;
                    const divCount = (
                      virtualTab === 'RESULTS' ? virtualPrevFixtures : virtualActiveFixtures
                    ).filter((f) => f.leagueId === league.id).length;
                    return (
                      <button
                        key={league.id}
                        type="button"
                        onClick={() => setBoardLeagueId(active ? '' : league.id)}
                        className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[#0D9737] bg-[#0D9737] text-white'
                            : 'border-neutral-800 bg-[#181D26] text-neutral-300 hover:border-neutral-600'
                        }`}
                      >
                        <LeagueBadge
                          code={league.badgeCode}
                          name={league.name}
                          accentColor={league.accentColor}
                          logoUrl={league.logoUrl}
                        />
                        <span className="whitespace-nowrap">{league.name}</span>
                        {divCount > 0 && (
                          <span className="font-mono text-[10px] opacity-80">({divCount})</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Compact Virtual Round Live Strip on Home Mixed Board */}
          {!isVirtualMode && isHomeMixedTab && virtualRound && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 bg-[#151921] px-3 py-2 text-xs text-white lg:px-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-white">
                  Virtual Round #{virtualRound.roundNumber}
                </span>
                <span className="text-neutral-500">·</span>
                <span className="font-mono font-bold tabular-nums text-[#12C457]">
                  {virtualRound.phase === 'HALF_TIME'
                    ? "HT (45')"
                    : `${Math.min(90, Math.max(1, Math.floor((5400 - virtualRemainingSec) / 60) + 1))}' / 90'`}
                </span>
                <span className="text-neutral-500">·</span>
                <span className="font-mono text-[11px] tabular-nums text-neutral-300">
                  Next 50 games in{' '}
                  <strong className="text-amber-300">
                    {formatCountdownMmSs(virtualRemainingSec)}
                  </strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => onChangeView('VIRTUAL')}
                className="shrink-0 text-[11px] font-bold text-[#12C457] hover:underline"
              >
                Virtual Hub (50) →
              </button>
            </div>
          )}

          {/* Single Competition Filter Strip (football + virtual divisions on Home) */}
          {!isVirtualMode &&
            (!isHomeView || homeTab !== 'EGAMES') &&
            view !== 'EGAMES' &&
            (isHomeMixedTab ? homeBoardLeagues : footballLeagues).length > 0 && (
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-neutral-200 bg-[#F8F9FA] px-3 py-2 dark:border-neutral-800 dark:bg-[#151921] lg:px-4">
                <button
                  type="button"
                  onClick={() => {
                    setBoardLeagueId('');
                    if (selectedLeagueId) onSelectLeague('');
                  }}
                  className={`shrink-0 rounded-md border px-2.5 py-1 text-xs font-bold transition-colors ${
                    boardLeagueId === ''
                      ? 'border-[#111419] bg-[#111419] text-white dark:border-[#E41827] dark:bg-[#E41827]'
                      : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400 dark:border-neutral-700 dark:bg-[#1C212B] dark:text-neutral-200 dark:hover:border-neutral-500'
                  }`}
                >
                  All Leagues
                </button>
                {(isHomeMixedTab ? homeBoardLeagues : footballLeagues.slice(0, 12)).map(
                  (league) => {
                    const active = boardLeagueId === league.id;
                    return (
                      <button
                        key={league.id}
                        type="button"
                        onClick={() => setBoardLeagueId(active ? '' : league.id)}
                        className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[#E41827] bg-[#E41827] text-white'
                            : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400 dark:border-neutral-700 dark:bg-[#1C212B] dark:text-neutral-200 dark:hover:border-neutral-500'
                        }`}
                      >
                        <LeagueBadge
                          code={league.badgeCode}
                          name={league.name}
                          accentColor={league.accentColor}
                          logoUrl={league.logoUrl}
                        />
                        <span className="whitespace-nowrap">{league.name}</span>
                      </button>
                    );
                  }
                )}
              </div>
            )}

          {/* Single Market Selector Bar */}
          <div className="no-scrollbar flex items-center gap-5 overflow-x-auto border-b border-neutral-200 bg-white px-3 dark:border-neutral-800 dark:bg-[#111419] lg:px-4">
            {MARKET_TABS.map((mTab) => {
              const active = activeMarketKey === mTab.key;
              return (
                <button
                  key={mTab.key}
                  type="button"
                  onClick={() => setActiveMarketKey(mTab.key)}
                  className={`relative shrink-0 py-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    active
                      ? 'text-[#111827] dark:text-white'
                      : 'text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200'
                  }`}
                >
                  {mTab.label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#0D9737]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Single Column Header Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-[#F4F5F7] px-3 py-1.5 text-[11px] font-semibold text-neutral-600 dark:border-neutral-800 dark:bg-[#171B24] dark:text-neutral-400 lg:px-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-neutral-800 dark:text-neutral-200">
                Matches ({visibleFixtures.length})
              </span>
              {!isVirtualMode && view !== 'EGAMES' && (!isHomeView || homeTab !== 'EGAMES') && feedMeta && (
                <span className="flex items-center gap-1.5 text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                  <span aria-hidden="true">·</span>
                  <span>
                    Source:{' '}
                    <strong className={feedMeta.failoverActive ? 'text-amber-700 dark:text-amber-400' : 'text-neutral-700 dark:text-neutral-200'}>
                      {feedMeta.providerLabel}
                    </strong>
                  </span>
                  {feedMeta.lastUpdated && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        Updated{' '}
                        {new Date(feedMeta.lastUpdated).toLocaleTimeString('en-GB', {
                          timeZone: 'Africa/Accra',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        GMT
                      </span>
                    </>
                  )}
                </span>
              )}
            </div>
            {activeMarketMeta.multiGrid ? (
              <span className="text-[11px] font-bold text-[#0D9737]">
                {activeMarketMeta.label} Options
              </span>
            ) : (
              <div
                className={`grid gap-1.5 text-center ${
                  activeMarketMeta.cols.length === 2
                    ? 'w-[138px] grid-cols-2 sm:w-[192px]'
                    : 'w-[174px] grid-cols-3 sm:w-[224px]'
                }`}
              >
                {activeMarketMeta.cols.map((col) => (
                  <span key={col}>{col}</span>
                ))}
              </div>
            )}
          </div>

          {/* Cached Data Fallback Notice (shown only when upstream temporarily fails & cached fixtures are displayed) */}
          {cacheNotice?.stale && visibleFixtures.length > 0 && (
            <div className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span>
                  Showing cached match data
                  {cacheNotice.lastUpdated
                    ? ` · Last updated ${new Date(cacheNotice.lastUpdated).toLocaleTimeString('en-GB', {
                        timeZone: 'Africa/Accra',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })} GMT`
                    : ''}
                  {cacheNotice.providerStatus === 'QUOTA_EXHAUSTED'
                    ? ' (Live provider daily quota reached)'
                    : ' (Live feed temporarily busy)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void loadFixtures({ forceRefresh: true })}
                className="shrink-0 rounded border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-950 hover:bg-amber-100"
              >
                Refresh
              </button>
            </div>
          )}

          {/* Single Error Banner */}
          {error && (
            <div className="m-3 flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadFixtures({ forceRefresh: true })}
                className="shrink-0 rounded bg-[#E41827] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#C81220]"
              >
                Retry
              </button>
            </div>
          )}

          {/* Single Unified Fixtures List */}
          {loading && visibleFixtures.length === 0 ? (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center justify-between gap-3 px-3 py-4 lg:px-4">
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-32 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                    <div className="h-4 w-44 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                    <div className="h-4 w-40 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                  </div>
                  <div className="grid w-[174px] grid-cols-3 gap-1.5 sm:w-[224px]">
                    <div className="h-10 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                    <div className="h-10 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                    <div className="h-10 animate-pulse rounded bg-neutral-200 dark:bg-neutral-800" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleFixtures.length === 0 ? (
            <div className="px-4 py-12 text-center">
              {(!isHomeView || (homeTab !== 'VIRTUAL' && homeTab !== 'EGAMES')) &&
              (lastSync?.status === 'UNCONFIGURED' || lastSync?.status === 'ERROR') ? (
                <div className="mx-auto max-w-md space-y-2">
                  <p className="text-sm font-bold text-[#111827] dark:text-white">
                    Live football feed is currently unavailable
                  </p>
                  <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-400">
                    {lastSync.status === 'UNCONFIGURED'
                      ? 'The live football data provider is not connected on this deployment yet. Matches will appear automatically once the provider connection is active.'
                      : lastSync.message || 'Unable to reach the live football provider right now. Please try again shortly.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadFixtures()}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#111419] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-neutral-800 dark:bg-[#E41827] dark:hover:bg-[#C81220]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Live Feed
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
                    No fixtures available right now for this filter.
                  </p>
                  {(boardLeagueId || homeTab !== 'ALL' || search.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setBoardLeagueId('');
                        setHomeTab('ALL');
                        setSearch('');
                        if (selectedLeagueId) onSelectLeague('');
                      }}
                      className="mt-3 rounded-md bg-[#111419] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-neutral-800"
                    >
                      Show All Matches
                    </button>
                  )}
                </>
              )}
            </div>
          ) : (
            <div>
              {visibleFixtures.map((fixture, idx) => {
                const market = fixture.markets.find((m) => m.marketKey === activeMarketKey);
                const isLive = fixture.status === 'LIVE' || fixture.status === 'HT';
                const isUpcoming = fixture.status === 'UPCOMING';
                const isCompleted = !isLive && !isUpcoming;

                const prev = idx > 0 ? visibleFixtures[idx - 1] : null;
                const prevIsLive = prev ? prev.status === 'LIVE' || prev.status === 'HT' : false;
                const prevIsUpcoming = prev ? prev.status === 'UPCOMING' : false;

                const showLiveSectionLabel = isLive && (idx === 0 || !prevIsLive);
                const showUpcomingSectionLabel = isUpcoming && (idx === 0 || !prevIsUpcoming);
                const showCompletedSectionLabel =
                  isCompleted && (idx === 0 || prevIsLive || prevIsUpcoming);
                const isClosed = isFixtureClosed(fixture.status);
                const totalSelections = fixture.markets.reduce(
                  (sum, m) => sum + m.selections.length,
                  0
                );

                return (
                  <div key={fixture.id}>
                    {showLiveSectionLabel && (
                      <div className="flex items-center justify-between border-b border-neutral-800 bg-[#111419] px-3 py-2 text-[11px] font-extrabold uppercase tracking-wider text-white lg:px-4">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-[#E41827]" />
                          {isVirtualMode
                            ? `Live Virtual Games · Round #${virtualRound?.roundNumber ?? ''}`
                            : 'Live Games'}
                        </span>
                        <span className="font-mono tabular-nums text-neutral-300">
                          {liveVisibleCount}
                        </span>
                      </div>
                    )}
                    {showUpcomingSectionLabel && (
                      <div
                        className={`flex items-center justify-between border-y border-neutral-200 bg-[#F4F5F7] px-3 py-2 text-[11px] font-extrabold uppercase tracking-wider text-[#111827] dark:border-neutral-800 dark:bg-[#171B24] dark:text-white lg:px-4 ${
                          prevIsLive ? 'mt-3 border-t-2 border-t-[#E41827]/30' : ''
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-[#0D9737]" />
                          {isVirtualMode ? 'Upcoming Virtual Games' : 'Upcoming Games'}
                        </span>
                        <span className="font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                          {upcomingVisibleCount}
                        </span>
                      </div>
                    )}
                    {showCompletedSectionLabel && (
                      <div
                        className={`flex items-center justify-between border-y border-neutral-200 bg-neutral-100 px-3 py-2 text-[11px] font-extrabold uppercase tracking-wider text-neutral-700 dark:border-neutral-800 dark:bg-[#171B24] dark:text-neutral-300 lg:px-4 ${
                          idx > 0 ? 'mt-3' : ''
                        }`}
                      >
                        <span>
                          {isVirtualMode && virtualTab === 'RESULTS'
                            ? `Virtual Round #${virtualPrevRoundNumber ?? ''} · Full-Time Results`
                            : 'Completed Results'}
                        </span>
                        <span className="font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                          {completedVisibleCount}
                        </span>
                      </div>
                    )}

                    <div
                      className={`border-b px-3 py-3 lg:px-4 ${
                        isLive
                          ? 'border-neutral-800 bg-[#151921] text-white'
                          : 'border-neutral-200 bg-white text-[#111827] dark:border-neutral-800 dark:bg-[#111419] dark:text-white'
                      }`}
                    >
                      {/* Match Meta Row */}
                      <button
                        type="button"
                        onClick={() => openMatch(fixture)}
                        className="mb-2 flex w-full items-center gap-2 text-left text-[11px] hover:opacity-85"
                      >
                        {(fixture.popular || isLive) && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-[3px] bg-[#E41827] px-1.5 py-0.5 text-[9.5px] font-black italic text-white">
                            {isLive ? 'LIVE' : 'HOT'}
                            <Flame className="h-2.5 w-2.5 text-amber-300" />
                          </span>
                        )}
                        <span
                          className={`shrink-0 font-mono font-bold tabular-nums ${
                            isLive ? 'text-[#12C457]' : 'text-[#0D9737]'
                          }`}
                        >
                          {formatMatchClock(fixture.kickoffAt, fixture.status, fixture.minute)}
                        </span>
                        <LeagueBadge
                          code={fixture.league.badgeCode}
                          name={fixture.league.name}
                          accentColor={fixture.league.accentColor}
                          logoUrl={fixture.league.logoUrl}
                        />
                        <span
                          className={`truncate ${
                            isLive ? 'text-neutral-400' : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          {fixture.league.country} · {fixture.league.name}
                        </span>
                      </button>

                      {/* Teams & Odds Row */}
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => openMatch(fixture)}
                          className="min-w-0 flex-1 space-y-1.5 text-left transition hover:opacity-85"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <TeamCrest
                                name={fixture.homeTeam.name}
                                shortName={fixture.homeTeam.shortName}
                                primaryColor={fixture.homeTeam.primaryColor}
                                secondaryColor={fixture.homeTeam.secondaryColor}
                                logoUrl={fixture.homeTeam.logoUrl}
                                size={18}
                              />
                              <span
                                className={`truncate text-[13px] font-semibold ${
                                  isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                                }`}
                              >
                                {fixture.homeTeam.name}
                              </span>
                            </div>
                            {(isLive || fixture.status === 'FT') && (
                              <span
                                className={`shrink-0 font-mono text-sm font-extrabold tabular-nums ${
                                  isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                                }`}
                              >
                                {fixture.homeScore}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <TeamCrest
                                name={fixture.awayTeam.name}
                                shortName={fixture.awayTeam.shortName}
                                primaryColor={fixture.awayTeam.primaryColor}
                                secondaryColor={fixture.awayTeam.secondaryColor}
                                logoUrl={fixture.awayTeam.logoUrl}
                                size={18}
                              />
                              <span
                                className={`truncate text-[13px] font-semibold ${
                                  isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                                }`}
                              >
                                {fixture.awayTeam.name}
                              </span>
                            </div>
                            {(isLive || fixture.status === 'FT') && (
                              <span
                                className={`shrink-0 font-mono text-sm font-extrabold tabular-nums ${
                                  isLive ? 'text-white' : 'text-[#111827] dark:text-white'
                                }`}
                              >
                                {fixture.awayScore}
                              </span>
                            )}
                          </div>
                          <span
                            className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${
                              isLive ? 'text-[#12C457]' : 'text-[#0D9737]'
                            }`}
                          >
                            +{totalSelections} markets
                            <ChevronRight className="h-3 w-3" />
                          </span>
                        </button>

                        {/* Standard 2/3-Column Odds Grid */}
                        {!activeMarketMeta.multiGrid && (
                          <div
                            className={`grid shrink-0 gap-1.5 ${
                              activeMarketMeta.cols.length === 2
                                ? 'w-[138px] grid-cols-2 sm:w-[192px]'
                                : 'w-[174px] grid-cols-3 sm:w-[224px]'
                            }`}
                          >
                            {market ? (
                              market.selections
                                .slice(0, activeMarketMeta.cols.length)
                                .map((sel) => {
                                  const active = isSelected(
                                    fixture.id,
                                    market.marketKey,
                                    sel.selectionKey
                                  );
                                  return (
                                    <button
                                      key={sel.selectionKey}
                                      type="button"
                                      disabled={isClosed}
                                      onClick={() => {
                                        if (isClosed) return;
                                        onToggleSelection({
                                          fixtureId: fixture.id,
                                          matchLabel: `${fixture.homeTeam.name} vs ${fixture.awayTeam.name}`,
                                          homeTeam: fixture.homeTeam.name,
                                          awayTeam: fixture.awayTeam.name,
                                          homeTeamLogo: fixture.homeTeam.logoUrl ?? null,
                                          awayTeamLogo: fixture.awayTeam.logoUrl ?? null,
                                          homePrimaryColor: fixture.homeTeam.primaryColor,
                                          homeSecondaryColor: fixture.homeTeam.secondaryColor,
                                          awayPrimaryColor: fixture.awayTeam.primaryColor,
                                          awaySecondaryColor: fixture.awayTeam.secondaryColor,
                                          leagueName: fixture.league.name,
                                          kickoffAt: fixture.kickoffAt,
                                          matchStatus: fixture.status,
                                          marketKey: market.marketKey,
                                          marketLabel: market.marketLabel,
                                          selectionKey: sel.selectionKey,
                                          selectionLabel: sel.selectionLabel,
                                          odds: sel.odds,
                                          originalOdds: sel.odds,
                                          source: sel.source,
                                        });
                                      }}
                                      className={`flex h-11 items-center justify-center rounded-[4px] font-mono text-[12.5px] font-extrabold tabular-nums transition-colors ${
                                        isClosed
                                          ? isLive
                                            ? 'cursor-not-allowed bg-[#1F242C] text-neutral-500'
                                            : 'cursor-not-allowed bg-neutral-100 text-neutral-400 dark:bg-[#1C212A] dark:text-neutral-500'
                                          : active
                                            ? 'bg-[#0D9737] text-white'
                                            : isLive
                                              ? 'bg-[#222832] text-[#12C457] hover:bg-[#2E3643]'
                                              : 'bg-[#E8F5E9] text-[#0D6B2A] hover:bg-[#D4EED6] dark:bg-[#192921] dark:text-[#22C55E] dark:hover:bg-[#20362B]'
                                      }`}
                                    >
                                      {isClosed ? (
                                        <Lock className="h-3.5 w-3.5" />
                                      ) : (
                                        sel.odds.toFixed(2)
                                      )}
                                    </button>
                                  );
                                })
                            ) : (
                              <div
                                className={`col-span-full flex h-11 items-center justify-center rounded-[4px] ${
                                  isLive
                                    ? 'bg-[#1F242C] text-neutral-500'
                                    : 'bg-neutral-100 text-neutral-400 dark:bg-[#1C212A] dark:text-neutral-500'
                                }`}
                              >
                                <Lock className="h-3.5 w-3.5" />
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Multi-Option Inline Grid (Correct Score, HT/FT, Result & GG, Exact Goals, Handicap, 1H Correct Score) */}
                      {activeMarketMeta.multiGrid && (
                        <div className="mt-2.5">
                          {market && market.selections.length > 0 ? (
                            <>
                              <div
                                className={`grid gap-1.5 ${
                                  activeMarketMeta.key === 'CORRECT_SCORE' ||
                                  activeMarketMeta.key === 'FIRST_HALF_CORRECT_SCORE'
                                    ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6'
                                    : activeMarketMeta.key === 'HT_FT'
                                      ? 'grid-cols-3'
                                      : 'grid-cols-2 sm:grid-cols-3'
                                }`}
                              >
                                {market.selections
                                  .slice(
                                    0,
                                    activeMarketMeta.key === 'CORRECT_SCORE' ? 12 : market.selections.length
                                  )
                                  .map((sel) => {
                                    const active = isSelected(
                                      fixture.id,
                                      market.marketKey,
                                      sel.selectionKey
                                    );
                                    return (
                                      <button
                                        key={sel.selectionKey}
                                        type="button"
                                        disabled={isClosed}
                                        onClick={() => {
                                          if (isClosed) return;
                                          onToggleSelection({
                                            fixtureId: fixture.id,
                                            matchLabel: `${fixture.homeTeam.name} vs ${fixture.awayTeam.name}`,
                                            homeTeam: fixture.homeTeam.name,
                                            awayTeam: fixture.awayTeam.name,
                                            homeTeamLogo: fixture.homeTeam.logoUrl ?? null,
                                            awayTeamLogo: fixture.awayTeam.logoUrl ?? null,
                                            homePrimaryColor: fixture.homeTeam.primaryColor,
                                            homeSecondaryColor: fixture.homeTeam.secondaryColor,
                                            awayPrimaryColor: fixture.awayTeam.primaryColor,
                                            awaySecondaryColor: fixture.awayTeam.secondaryColor,
                                            leagueName: fixture.league.name,
                                            kickoffAt: fixture.kickoffAt,
                                            matchStatus: fixture.status,
                                            marketKey: market.marketKey,
                                            marketLabel: market.marketLabel,
                                            selectionKey: sel.selectionKey,
                                            selectionLabel: sel.selectionLabel,
                                            odds: sel.odds,
                                            originalOdds: sel.odds,
                                            source: sel.source,
                                          });
                                        }}
                                        className={`flex min-h-[42px] items-center justify-between gap-1.5 rounded-[4px] px-2.5 py-1.5 text-[11px] transition-colors ${
                                          isClosed
                                            ? isLive
                                              ? 'cursor-not-allowed bg-[#1F242C] text-neutral-500'
                                              : 'cursor-not-allowed bg-neutral-100 text-neutral-400 dark:bg-[#1C212A] dark:text-neutral-500'
                                            : active
                                              ? 'bg-[#0D9737] text-white'
                                              : isLive
                                                ? 'bg-[#222832] text-white hover:bg-[#2E3643]'
                                                : 'bg-[#E8F5E9] text-[#111827] hover:bg-[#D4EED6] dark:bg-[#192921] dark:text-neutral-100 dark:hover:bg-[#20362B]'
                                        }`}
                                      >
                                        <span className="truncate font-semibold">
                                          {sel.selectionLabel}
                                        </span>
                                        <span
                                          className={`shrink-0 font-mono text-[12px] font-extrabold tabular-nums ${
                                            active
                                              ? 'text-white'
                                              : isLive
                                                ? 'text-[#12C457]'
                                                : 'text-[#0D6B2A] dark:text-[#22C55E]'
                                          }`}
                                        >
                                          {isClosed ? (
                                            <Lock className="h-3 w-3" />
                                          ) : (
                                            sel.odds.toFixed(2)
                                          )}
                                        </span>
                                      </button>
                                    );
                                  })}
                              </div>
                              {market.selections.length > 12 &&
                                activeMarketMeta.key === 'CORRECT_SCORE' && (
                                  <button
                                    type="button"
                                    onClick={() => openMatch(fixture)}
                                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#0D9737] hover:underline"
                                  >
                                    <span>
                                      View all {market.selections.length} Correct Score options &amp;{' '}
                                      {fixture.markets.length} markets
                                    </span>
                                    <ChevronRight className="h-3 w-3" />
                                  </button>
                                )}
                            </>
                          ) : (
                            <div
                              className={`flex h-10 items-center justify-center gap-1.5 rounded-[4px] text-[11px] ${
                                isLive
                                  ? 'bg-[#1F242C] text-neutral-500'
                                  : 'bg-neutral-100 text-neutral-400 dark:bg-[#1C212A] dark:text-neutral-500'
                              }`}
                            >
                              <Lock className="h-3.5 w-3.5" />
                              <span>Market closed for current match period</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Compliance Note */}
          <div className="border-t border-neutral-200 bg-[#F8F9FA] px-4 py-2.5 text-[11px] text-neutral-500 dark:border-neutral-800 dark:bg-[#151921] dark:text-neutral-400">
            {settings?.realMoneyBettingEnabled
              ? 'STRIKEBET · 18+ Licensed live sportsbook · Independent Poisson Odds Engine'
              : 'Independent Poisson odds · Sandbox mode active until Ghanaian regulatory licensing is verified.'}
          </div>
        </section>
      )}

      {/* League Standings View */}
      {view === 'LEAGUES' && (
        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
            <div className="flex items-center gap-2">
              {standingsMeta?.leagueLogo && (
                <img
                  src={standingsMeta.leagueLogo}
                  alt={standingsMeta.leagueName ?? 'League logo'}
                  className="h-6 w-6 rounded object-contain"
                />
              )}
              <div>
                <h2 className="font-display text-xl font-bold tracking-wide text-neutral-900 dark:text-white">
                  {standingsMeta?.leagueName || 'League Standings'}
                </h2>
                {standingsMeta?.season && (
                  <p className="text-[11px] text-neutral-500">
                    Season {standingsMeta.season}/{String(standingsMeta.season + 1).slice(-2)}
                  </p>
                )}
              </div>
            </div>
            <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto">
              {STANDINGS_LEAGUE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStandingsLeague(opt.id)}
                  className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    standingsLeague === opt.id
                      ? 'bg-[#E41827] text-white'
                      : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {standingsError && (
            <div className="m-4 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
              <span>{standingsError}</span>
              <button
                type="button"
                onClick={() => void loadStandings(standingsLeague)}
                className="shrink-0 rounded bg-[#111419] px-2.5 py-1 text-[11px] font-bold text-white"
              >
                Retry
              </button>
            </div>
          )}

          {standingsLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-neutral-500">
              <RefreshCw className="h-4 w-4 animate-spin text-[#E41827]" />
              Loading league standings...
            </div>
          ) : standings.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-neutral-500">
              No standings rows available for this competition right now.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[580px] text-left text-xs">
                <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">#</th>
                    <th className="px-4 py-2.5 font-medium">Club</th>
                    <th className="px-3 py-2.5 text-right font-medium">P</th>
                    <th className="px-3 py-2.5 text-right font-medium">W</th>
                    <th className="px-3 py-2.5 text-right font-medium">D</th>
                    <th className="px-3 py-2.5 text-right font-medium">L</th>
                    <th className="px-3 py-2.5 text-right font-medium">GF:GA</th>
                    <th className="px-3 py-2.5 text-right font-medium">GD</th>
                    <th className="px-3 py-2.5 text-center font-medium">Form</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {standings.map((row) => (
                    <tr key={`${row.position}-${row.teamId}`} className="hover:bg-neutral-50 dark:hover:bg-[#17171D]">
                      <td className="px-4 py-2.5 font-mono tabular-nums text-neutral-500">
                        {row.position}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2 font-semibold text-neutral-900 dark:text-white">
                          {row.team && (
                            <TeamCrest
                              name={row.team.name}
                              shortName={row.team.shortName}
                              primaryColor={row.team.primaryColor}
                              secondaryColor={row.team.secondaryColor}
                              logoUrl={row.team.logoUrl}
                              size={20}
                            />
                          )}
                          <span>{row.team?.name ?? row.teamId}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.played}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.won}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.drawn}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.lost}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {row.gf}:{row.ga}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                        {typeof row.gd === 'number' ? (row.gd > 0 ? `+${row.gd}` : row.gd) : row.gf - row.ga}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-center gap-0.5">
                          {(row.form || '')
                            .slice(-5)
                            .split('')
                            .map((ch, idx) => (
                              <span
                                key={idx}
                                className={`flex h-4 w-4 items-center justify-center rounded-[2px] text-[9px] font-black text-white ${
                                  ch === 'W'
                                    ? 'bg-[#0D9737]'
                                    : ch === 'D'
                                      ? 'bg-neutral-500'
                                      : 'bg-[#E41827]'
                                }`}
                              >
                                {ch}
                              </span>
                            ))}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                        {row.points}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Load Code Modal */}
      {loadCodeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 text-[#111827] shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-extrabold tracking-tight">Load Booking Code</h3>
              <button
                type="button"
                onClick={() => setLoadCodeOpen(false)}
                aria-label="Close load code modal"
                className="rounded-lg p-1 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <BookingCodeLoader
              variant="modal"
              autoFocus
              onClose={() => setLoadCodeOpen(false)}
              onLoadSelections={(mapped) => {
                onLoadSelections?.(mapped);
              }}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLoadCodeOpen(false)}
                className="h-9 rounded-lg border border-neutral-300 px-4 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoadCodeOpen(false);
                  onChangeView('MY_BETS');
                }}
                className="h-9 rounded-lg bg-[#0D9737] px-4 text-xs font-semibold text-white"
              >
                Open My Bets
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
