import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Dice5,
  Download,
  Flame,
  Gamepad2,
  LayoutGrid,
  Lock,
  MapPin,
  MoreHorizontal,
  PlaySquare,
  RefreshCw,
  Search,
  Share2,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import heroStadiumImg from '../assets/images/hero_stadium_night_1797864347264.jpg';
import virtualPitchImg from '../assets/images/promo_virtual_pitch_1797864347591.jpg';
import egamesArenaImg from '../assets/images/promo_egames_arena_1797864348009.jpg';
import { apiFetch, cachedApiFetch } from '../lib/api';
import {
  copyToClipboard,
  downloadReceiptPng,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import type {
  AppView,
  BookingCodeRecord,
  Fixture,
  FixtureDetailsPayload,
  FootballSyncMeta,
  League,
  MarketKey,
  PublicSettings,
  SlipSelection,
  StandingItem,
} from '../types';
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
}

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
  const dateFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: GHANA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const now = new Date();
  const isToday = dateFmt.format(d) === dateFmt.format(now);
  const time = d.toLocaleTimeString('en-GB', {
    timeZone: GHANA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  if (isToday) return { top: time.toUpperCase(), sub: 'Today' };
  const day = d.toLocaleDateString('en-GB', {
    timeZone: GHANA_TZ,
    day: 'numeric',
    month: 'short',
  });
  return { top: time.toUpperCase(), sub: day };
}

function formatMatchClock(iso: string, status: Fixture['status'], minute: number): string {
  if (status === 'LIVE') return `${String(minute).padStart(2, '0')}'`;
  if (status === 'HT') return 'HT';
  if (status === 'FT') return 'FT';
  if (status === 'POSTPONED') return 'PST';
  if (status === 'CANCELLED') return 'CANC';
  const d = new Date(iso);
  const dateFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: GHANA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const isToday = dateFmt.format(d) === dateFmt.format(new Date());
  const time = d.toLocaleTimeString('en-GB', {
    timeZone: GHANA_TZ,
    hour: '2-digit',
    minute: '2-digit',
  });
  if (isToday) return `Today ${time} GMT`;
  const day = d.toLocaleDateString('en-GB', {
    timeZone: GHANA_TZ,
    day: 'numeric',
    month: 'short',
  });
  return `${day} · ${time} GMT`;
}

function isFixtureClosed(status: Fixture['status']): boolean {
  return status === 'FT' || status === 'POSTPONED' || status === 'CANCELLED';
}

const MARKET_TABS: Array<{ key: MarketKey; label: string; cols: string[] }> = [
  { key: '1X2', label: '1X2', cols: ['1', 'X', '2'] },
  { key: 'OU_2_5', label: 'O/U 2.5', cols: ['Over', 'Under'] },
  { key: 'DOUBLE_CHANCE', label: 'DC', cols: ['1X', '12', 'X2'] },
  { key: 'OU_1_5', label: 'O/U 1.5', cols: ['Over', 'Under'] },
  { key: 'BTTS', label: 'BTTS', cols: ['Yes', 'No'] },
  { key: 'FIRST_HALF_OU_1_5', label: '1st Half O/U', cols: ['Over', 'Under'] },
  { key: 'ASIAN_HANDICAP', label: 'Handicap', cols: ['Home', 'Away'] },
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
  onOpenMobileMenu,
}: SportsbookViewProps) {
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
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
    'ALL' | 'MAIN' | 'GOALS' | 'HALVES' | 'HANDICAP' | 'SCORE'
  >('ALL');
  const [collapsedMarkets, setCollapsedMarkets] = useState<Record<string, boolean>>({});
  const [activeMarketKey, setActiveMarketKey] = useState<MarketKey>('1X2');
  const [homeTab, setHomeTab] = useState<HomeBoardTab>('ALL');
  const [boardLeagueId, setBoardLeagueId] = useState<string>('');
  const [loadCodeOpen, setLoadCodeOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [codeMsg, setCodeMsg] = useState<string | null>(null);
  const [codeLoading, setCodeLoading] = useState(false);
  const [loadedBooking, setLoadedBooking] = useState<BookingCodeRecord | null>(null);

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
  }, [view, selectedLeagueId]);

  async function loadFixtureDetails(fixtureId: string) {
    setDetailsLoading(true);
    setDetailsError(null);
    try {
      const res = await cachedApiFetch<{
        fixture?: Fixture | null;
        details?: FixtureDetailsPayload | null;
        warning?: string;
      }>(`/api/fixture-details?id=${encodeURIComponent(fixtureId)}`, 30_000);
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
    if (fixture.category === 'FOOTBALL') {
      void loadFixtureDetails(fixture.id);
    }
  }

  function closeMatch() {
    setActiveFixtureId(null);
    setActiveFixtureSnapshot(null);
    setFixtureDetails(null);
    setDetailsError(null);
  }

  function toggleMarketCollapse(key: string) {
    setCollapsedMarkets((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function loadFixtures(options?: { forceRefresh?: boolean; silent?: boolean }) {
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

      if (view === 'VIRTUAL') params.set('category', 'VIRTUAL');
      else if (view === 'EGAMES') params.set('category', 'EGAMES');
      else if (view !== 'LEAGUES' && view !== 'HOME') params.set('category', 'FOOTBALL');

      if (selectedLeagueId) params.set('leagueId', selectedLeagueId);
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());

      const qs = params.toString();
      const fixturesUrl = qs ? `/api/fixtures?${qs}` : '/api/fixtures';

      const res = await cachedApiFetch<{
        fixtures: Fixture[];
        leagues: League[];
        stale?: boolean;
        lastUpdated?: string;
        warning?: string | null;
        providerStatus?: string;
        lastSync?: FootballSyncMeta | null;
      }>(fixturesUrl, 55_000, { forceRefresh: options?.forceRefresh });

      setFixtures(Array.isArray(res.fixtures) ? res.fixtures : []);
      setLeagues(Array.isArray(res.leagues) ? res.leagues : []);
      setLastSync(res.lastSync ?? null);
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

    // Only poll views that contain live match updates; skip polling on static/upcoming/virtual tabs
    if (view !== 'LIVE' && view !== 'HOME' && view !== 'TODAY') {
      return;
    }

    const intervalMs = view === 'LIVE' ? 30_000 : 60_000;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      // Pause background polling when Highlightly daily quota is exhausted
      if (providerStatusRef.current === 'QUOTA_EXHAUSTED') return;
      void loadFixtures({ forceRefresh: true, silent: true });
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [view, selectedLeagueId, debouncedSearch]);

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
  const footballLeagues = leagues.filter((l) => l.category === 'FOOTBALL');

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
    (f) => f.category === 'FOOTBALL' && (f.status === 'LIVE' || f.status === 'HT')
  ).length;
  const completedFootballCount = fixtures.filter(
    (f) => f.category === 'FOOTBALL' && f.status === 'FT'
  ).length;

  const visibleFixtures = fixtures
    .filter((f) => {
      if (isHomeView) {
        if (homeTab === 'VIRTUAL') return f.category === 'VIRTUAL';
        if (homeTab === 'EGAMES') return f.category === 'EGAMES';
        if (f.category !== 'FOOTBALL') return false;
        if (boardLeagueId && f.leagueId !== boardLeagueId) return false;
        if (homeTab === 'LIVE') return f.status === 'LIVE' || f.status === 'HT';
        if (homeTab === 'COMPLETED') return f.status === 'FT';
        if (homeTab === 'TODAY') {
          return (
            accraDateFmt.format(new Date(f.kickoffAt)) === todayAccra ||
            f.status === 'LIVE' ||
            f.status === 'HT'
          );
        }
        if (homeTab === 'TOMORROW') {
          return accraDateFmt.format(new Date(f.kickoffAt)) === tomorrowAccra;
        }
        if (homeTab === 'NEXT3H') {
          const delta = new Date(f.kickoffAt).getTime() - Date.now();
          return (
            f.status === 'LIVE' ||
            f.status === 'HT' ||
            (delta >= -60 * 60_000 && delta <= 3 * 3600_000)
          );
        }
        if (homeTab === 'UPCOMING') return f.status === 'UPCOMING';
        return (
          f.status === 'LIVE' ||
          f.status === 'HT' ||
          f.status === 'UPCOMING' ||
          f.status === 'FT'
        );
      }
      if (boardLeagueId && f.leagueId !== boardLeagueId) return false;
      return true;
    })
    .sort((a, b) => {
      const rank = (s: Fixture['status']) =>
        s === 'LIVE' || s === 'HT' ? 0 : s === 'UPCOMING' ? 1 : 2;
      const ra = rank(a.status);
      const rb = rank(b.status);
      if (ra !== rb) return ra - rb;
      return new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime();
    });

  const activeMarketMeta = MARKET_TABS.find((t) => t.key === activeMarketKey) ?? MARKET_TABS[0];

  const openedFixture = activeFixtureId
    ? fixtures.find((f) => f.id === activeFixtureId) ?? activeFixtureSnapshot
    : null;

  function getMarketCategory(key: MarketKey): 'MAIN' | 'GOALS' | 'HALVES' | 'HANDICAP' | 'SCORE' {
    if (key === '1X2' || key === 'DOUBLE_CHANCE') return 'MAIN';
    if (key === 'OU_0_5' || key === 'OU_1_5' || key === 'OU_2_5' || key === 'BTTS') return 'GOALS';
    if (key === 'FIRST_HALF_OU_1_5') return 'HALVES';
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
      id: 'ALL' | 'MAIN' | 'GOALS' | 'HALVES' | 'HANDICAP' | 'SCORE';
      label: string;
    }> = [
      { id: 'ALL', label: `All (${openedFixture.markets.length})` },
      ...(availableCats.has('MAIN') ? [{ id: 'MAIN' as const, label: 'Main' }] : []),
      ...(availableCats.has('GOALS') ? [{ id: 'GOALS' as const, label: 'Goals' }] : []),
      ...(availableCats.has('HALVES') ? [{ id: 'HALVES' as const, label: '1st Half' }] : []),
      ...(availableCats.has('HANDICAP') ? [{ id: 'HANDICAP' as const, label: 'Handicap' }] : []),
      ...(availableCats.has('SCORE') ? [{ id: 'SCORE' as const, label: 'Correct Score' }] : []),
    ];

    const filteredMarkets =
      marketCategory === 'ALL'
        ? openedFixture.markets
        : openedFixture.markets.filter((m) => getMarketCategory(m.marketKey) === marketCategory);

    return (
      <div
        className={`-mx-4 -mt-5 min-h-[calc(100vh-3.5rem)] lg:mx-0 lg:mt-0 lg:min-h-0 lg:overflow-hidden lg:rounded-xl lg:border ${
          isLive
            ? 'bg-[#090B0E] text-white lg:border-neutral-800'
            : 'bg-white text-[#111827] lg:border-neutral-200'
        }`}
      >
        {/* Sticky Match Header */}
        <div
          className={`sticky top-14 z-30 flex items-center justify-between gap-2 border-b px-3 py-2.5 lg:px-4 ${
            isLive
              ? 'border-neutral-800 bg-[#0F1217] text-white'
              : 'border-neutral-200 bg-white text-[#111827]'
          }`}
        >
          <button
            type="button"
            onClick={closeMatch}
            className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-bold ${
              isLive ? 'text-white hover:bg-white/10' : 'text-[#111827] hover:bg-neutral-100'
            }`}
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p className={`truncate text-xs font-bold ${isLive ? 'text-white' : 'text-[#111827]'}`}>
              {openedFixture.league.country} · {openedFixture.league.name}
            </p>
            <p className={`truncate text-[10px] ${isLive ? 'text-neutral-400' : 'text-neutral-500'}`}>
              {openedFixture.markets.length} markets · {totalSelections} selections
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadFixtures();
              if (openedFixture.category === 'FOOTBALL') {
                void loadFixtureDetails(openedFixture.id);
              }
            }}
            aria-label="Refresh match details and odds"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              isLive
                ? 'text-neutral-300 hover:bg-white/10 hover:text-white'
                : 'text-neutral-600 hover:bg-neutral-100 hover:text-[#111827]'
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
              : 'bg-gradient-to-b from-[#F8F9FA] via-white to-white text-[#111827]'
          }`}
        >
          <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-[11px]">
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 rounded bg-[#E41827] px-2 py-0.5 font-mono text-[10px] font-black uppercase text-white">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                {openedFixture.status === 'HT' ? 'HALF TIME' : `LIVE ${openedFixture.minute}'`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-neutral-100 px-2 py-0.5 text-[10px] font-semibold text-neutral-700">
                <Clock className="h-3 w-3 text-[#0D9737]" />
                {fullKickoff.toUpperCase()} GMT
              </span>
            )}
            {openedFixture.venue && (
              <span
                className={`inline-flex items-center gap-1 text-[10px] ${
                  isLive ? 'text-neutral-400' : 'text-neutral-500'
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
                  isLive ? 'text-white' : 'text-[#111827]'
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
                      isLive ? 'text-white' : 'text-[#111827]'
                    }`}
                  >
                    {openedFixture.homeScore}
                    <span className="mx-1.5 text-neutral-500">:</span>
                    {openedFixture.awayScore}
                  </div>
                  <span
                    className={`mt-1 text-[11px] font-bold ${
                      isLive ? 'text-[#12C457]' : 'text-neutral-500'
                    }`}
                  >
                    {timeInfo.top}
                  </span>
                </>
              ) : (
                <>
                  <span className="text-lg font-black text-[#111827]">{timeInfo.top}</span>
                  <span className="mt-0.5 text-[11px] font-semibold text-neutral-500">
                    {timeInfo.sub}
                  </span>
                </>
              )}
              {isClosed && (
                <span className="mt-2 inline-flex items-center gap-1 rounded bg-neutral-200 px-2 py-0.5 text-[10px] font-bold text-neutral-700">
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
                  isLive ? 'text-white' : 'text-[#111827]'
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
                  : 'border-neutral-200 bg-neutral-50 text-neutral-600'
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
                  : 'border-amber-200 bg-amber-50 text-amber-900'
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
                  isLive ? 'border-white/10 bg-black/40' : 'border-neutral-200 bg-neutral-50'
                }`}
              >
                <p
                  className={`mb-2 text-[10px] font-bold uppercase tracking-wider ${
                    isLive ? 'text-neutral-400' : 'text-neutral-500'
                  }`}
                >
                  Match Statistics
                </p>
                <div className="space-y-1.5 text-[11px]">
                  {statsList.slice(0, 10).map((st, idx) => (
                    <div key={`${st.label}-${idx}`} className="grid grid-cols-3 items-center gap-2">
                      <span
                        className={`font-mono font-bold ${isLive ? 'text-white' : 'text-[#111827]'}`}
                      >
                        {st.home}
                      </span>
                      <span
                        className={`truncate text-center text-[10.5px] ${
                          isLive ? 'text-neutral-400' : 'text-neutral-600'
                        }`}
                      >
                        {st.label}
                      </span>
                      <span
                        className={`text-right font-mono font-bold ${
                          isLive ? 'text-white' : 'text-[#111827]'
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
                  isLive ? 'border-white/10 bg-black/40' : 'border-neutral-200 bg-neutral-50'
                }`}
              >
                <p
                  className={`mb-1.5 text-[10px] font-bold uppercase tracking-wider ${
                    isLive ? 'text-neutral-400' : 'text-neutral-500'
                  }`}
                >
                  Match Events
                </p>
                <div
                  className={`flex flex-wrap gap-x-3 gap-y-1.5 font-mono text-[11px] ${
                    isLive ? 'text-neutral-200' : 'text-neutral-700'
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
                isLive ? 'border-white/10 bg-black/40' : 'border-neutral-200 bg-neutral-50'
              }`}
            >
              <p
                className={`mb-2 text-[10px] font-bold uppercase tracking-wider ${
                  isLive ? 'text-neutral-400' : 'text-neutral-500'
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
              : 'border-neutral-200 bg-[#F4F5F7] text-neutral-600'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <span>
              Model xG:{' '}
              <strong className={`font-mono ${isLive ? 'text-white' : 'text-[#111827]'}`}>
                {openedFixture.expectedGoals.lambdaHome} – {openedFixture.expectedGoals.lambdaAway}
              </strong>
            </span>
            <span className={isLive ? 'text-neutral-600' : 'text-neutral-300'}>·</span>
            <span>
              Win %:{' '}
              <strong className={`font-mono ${isLive ? 'text-white' : 'text-[#111827]'}`}>
                {(openedFixture.expectedGoals.homeWinProb * 100).toFixed(0)} /{' '}
                {(openedFixture.expectedGoals.drawProb * 100).toFixed(0)} /{' '}
                {(openedFixture.expectedGoals.awayWinProb * 100).toFixed(0)}
              </strong>
            </span>
          </div>
          <span className={`font-semibold ${isLive ? 'text-[#12C457]' : 'text-[#0D9737]'}`}>
            Calculated Independent Odds
          </span>
        </div>

        {/* Market Category Tabs */}
        <div
          className={`no-scrollbar flex items-center gap-2 overflow-x-auto border-b px-3 py-2.5 lg:px-4 ${
            isLive ? 'border-neutral-800 bg-[#0F1217]' : 'border-neutral-200 bg-white'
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
                      : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* All Available Markets List */}
        <div
          className={`space-y-2.5 p-3 pb-8 lg:p-4 ${isLive ? 'bg-[#090B0E]' : 'bg-[#F4F5F7]'}`}
        >
          {filteredMarkets.length === 0 ? (
            <div
              className={`rounded-lg border px-4 py-10 text-center text-xs ${
                isLive
                  ? 'border-neutral-800 bg-[#12151B] text-neutral-400'
                  : 'border-neutral-200 bg-white text-neutral-500'
              }`}
            >
              No markets available in this category for this match.
            </div>
          ) : (
            filteredMarkets.map((market) => {
              const collapsed = Boolean(collapsedMarkets[market.marketKey]);
              const isCorrectScore = market.marketKey === 'CORRECT_SCORE';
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
                      : 'border-neutral-200 bg-white shadow-[0_1px_4px_rgba(0,0,0,0.03)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleMarketCollapse(market.marketKey)}
                    className={`flex w-full items-center justify-between px-3.5 py-3 text-left transition ${
                      isLive ? 'hover:bg-[#1A1F27]' : 'hover:bg-neutral-50'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`truncate text-[13px] font-bold ${
                          isLive ? 'text-white' : 'text-[#111827]'
                        }`}
                      >
                        {market.marketLabel}
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${
                          isLive ? 'bg-white/10 text-neutral-300' : 'bg-neutral-100 text-neutral-600'
                        }`}
                      >
                        {market.source === 'INDEPENDENT_ENGINE' ? 'Calculated' : 'Provider'}
                      </span>
                    </div>
                    <div
                      className={`flex shrink-0 items-center gap-2 text-[11px] ${
                        isLive ? 'text-neutral-400' : 'text-neutral-500'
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
                        isLive ? 'border-neutral-800/80' : 'border-neutral-100'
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
                                leagueName: openedFixture.league.name,
                                kickoffAt: openedFixture.kickoffAt,
                                matchStatus: openedFixture.status,
                                marketKey: market.marketKey,
                                marketLabel: market.marketLabel,
                                selectionKey: sel.selectionKey,
                                selectionLabel: sel.selectionLabel,
                                odds: sel.odds,
                                source: sel.source,
                              });
                            }}
                            className={`flex min-h-[44px] items-center justify-between gap-2 rounded-[5px] px-3 py-2 text-xs transition-colors ${
                              isClosed
                                ? isLive
                                  ? 'cursor-not-allowed bg-[#1F242C] text-neutral-500'
                                  : 'cursor-not-allowed bg-neutral-100 text-neutral-400'
                                : active
                                  ? 'bg-[#0D9737] font-bold text-white shadow-sm'
                                  : isLive
                                    ? 'bg-[#222832] text-neutral-100 hover:bg-[#2E3643]'
                                    : 'bg-[#E8F5E9] text-[#0D6B2A] hover:bg-[#D4EED6]'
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
                                    : 'text-neutral-400'
                                  : active
                                    ? 'text-white'
                                    : isLive
                                      ? 'text-[#12C457]'
                                      : 'text-[#0D6B2A]'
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
    <div className="-mx-4 -mt-5 overflow-x-hidden lg:mx-0 lg:mt-0">
      {/* Compact Top Navigation Shortcuts (HOME only — no duplicate fixture list) */}
      {isHomeView && (
        <div className="bg-white text-[#111827] lg:rounded-t-xl lg:border-x lg:border-t lg:border-neutral-200">
          {/* Quick Story / Product Shortcuts */}
          <section className="no-scrollbar flex gap-2.5 overflow-x-auto px-3 pb-2.5 pt-3 lg:px-4">
            <button
              type="button"
              onClick={() => onChangeView('CASINO')}
              className="group relative h-[76px] w-[82px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[#7A0C14] via-[#B91C1C] to-[#1A0406] p-1.5 text-left shadow-sm"
            >
              <div className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-full bg-amber-400/90 text-xs font-bold text-[#111827] shadow">
                7
              </div>
              <Dice5 className="h-4.5 w-4.5 text-amber-300" />
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10.5px] font-extrabold leading-[1.1] text-white drop-shadow">
                Lucky Numbers
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChangeView('CASINO')}
              className="relative h-[76px] w-[82px] shrink-0 overflow-hidden rounded-lg bg-[#09090B] shadow-sm"
            >
              <img
                src={egamesArenaImg}
                alt="Crash & Casino Games"
                className="h-full w-full object-cover opacity-80"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-red-900/35 to-transparent" />
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10.5px] font-extrabold leading-[1.1] text-white">
                Crash Games
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChangeView('VIRTUAL')}
              className="relative h-[76px] w-[82px] shrink-0 overflow-hidden rounded-lg bg-[#09090B] shadow-sm"
            >
              <img
                src={virtualPitchImg}
                alt="Virtual Football"
                className="h-full w-full object-cover opacity-85"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10.5px] font-extrabold leading-[1.1] text-white">
                Virtuals
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChangeView('PROMOTIONS')}
              className="relative h-[76px] w-[82px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[#CA8A04] via-[#15803D] to-[#052E16] p-1.5 text-left shadow-sm"
            >
              <img
                src={heroStadiumImg}
                alt="Promotions"
                className="absolute inset-0 h-full w-full object-cover opacity-35"
              />
              <Trophy className="relative h-4.5 w-4.5 text-amber-200" />
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[10.5px] font-extrabold leading-[1.1] text-white drop-shadow">
                Promos &amp; Bonus
              </span>
            </button>
          </section>

          {/* 6 Quick-Action Icon Row */}
          <section className="grid grid-cols-6 border-t border-neutral-100 bg-white px-2 py-2 text-center">
            {[
              {
                label: 'All Sports',
                icon: LayoutGrid,
                color: 'text-neutral-700',
                onClick: () => {
                  setHomeTab('ALL');
                  setBoardLeagueId('');
                },
              },
              {
                label: 'Live',
                icon: Tv,
                color: 'text-[#E41827]',
                onClick: () => setHomeTab('LIVE'),
              },
              {
                label: 'Games',
                icon: Gamepad2,
                color: 'text-neutral-700',
                onClick: () => onChangeView('CASINO'),
              },
              {
                label: 'Load Code',
                icon: Share2,
                color: 'text-neutral-700',
                onClick: () => {
                  setCodeMsg(null);
                  setLoadCodeOpen(true);
                },
              },
              {
                label: 'Virtuals',
                icon: PlaySquare,
                color: 'text-neutral-700',
                onClick: () => onChangeView('VIRTUAL'),
              },
              {
                label: 'Standings',
                icon: MoreHorizontal,
                color: 'text-neutral-700',
                onClick: () => {
                  if (onOpenMobileMenu) onOpenMobileMenu();
                  else onChangeView('LEAGUES');
                },
              },
            ].map(({ label, icon: Icon, color, onClick }) => (
              <button
                key={label}
                type="button"
                onClick={onClick}
                className="flex flex-col items-center justify-center gap-1 px-0.5 py-1 hover:opacity-80"
              >
                <Icon className={`h-4.5 w-4.5 ${color}`} strokeWidth={2} />
                <span className="truncate text-[10px] font-semibold text-neutral-700">{label}</span>
              </button>
            ))}
          </section>
        </div>
      )}

      {/* SINGLE UNIFIED SPORTSBOOK BOARD (Red / Black / White STRIKEBET branding) */}
      {view !== 'LEAGUES' && (
        <section
          id="strikebet-sportsbook-board"
          className="overflow-hidden border-t border-neutral-200 bg-white text-[#111827] lg:rounded-b-xl lg:border lg:border-neutral-200"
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
                      `Results${completedFootballCount > 0 ? ` (${completedFootballCount})` : ''}`,
                    ],
                    ['VIRTUAL', 'Virtual'],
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
                onClick={() => void loadFixtures()}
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
                              ? 'Virtual Football'
                              : view === 'EGAMES'
                                ? 'E-Games'
                                : 'Upcoming Matches'}
                  </h1>
                  <p className="text-[11px] text-neutral-400">
                    Kickoff times in Ghana GMT · Independent Poisson Odds Engine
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
                    onClick={() => void loadFixtures()}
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

          {/* Single Competition Filter Strip (football tabs only) */}
          {(!isHomeView || (homeTab !== 'VIRTUAL' && homeTab !== 'EGAMES')) &&
            view !== 'VIRTUAL' &&
            view !== 'EGAMES' &&
            footballLeagues.length > 0 && (
              <div className="no-scrollbar flex items-center gap-2 overflow-x-auto border-b border-neutral-200 bg-[#F8F9FA] px-3 py-2 lg:px-4">
                <button
                  type="button"
                  onClick={() => {
                    setBoardLeagueId('');
                    if (selectedLeagueId) onSelectLeague('');
                  }}
                  className={`shrink-0 rounded-md border px-2.5 py-1 text-xs font-bold transition-colors ${
                    boardLeagueId === ''
                      ? 'border-[#111419] bg-[#111419] text-white'
                      : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400'
                  }`}
                >
                  All Leagues
                </button>
                {footballLeagues.slice(0, 12).map((league) => {
                  const active = boardLeagueId === league.id;
                  return (
                    <button
                      key={league.id}
                      type="button"
                      onClick={() => setBoardLeagueId(active ? '' : league.id)}
                      className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#E41827] bg-[#E41827] text-white'
                          : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-400'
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
                })}
              </div>
            )}

          {/* Single Market Selector Bar */}
          <div className="no-scrollbar flex items-center gap-5 overflow-x-auto border-b border-neutral-200 bg-white px-3 lg:px-4">
            {MARKET_TABS.map((mTab) => {
              const active = activeMarketKey === mTab.key;
              return (
                <button
                  key={mTab.key}
                  type="button"
                  onClick={() => setActiveMarketKey(mTab.key)}
                  className={`relative shrink-0 py-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    active ? 'text-[#111827]' : 'text-neutral-500 hover:text-neutral-800'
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
          <div className="flex items-center justify-between border-b border-neutral-200 bg-[#F4F5F7] px-3 py-1.5 text-[11px] font-semibold text-neutral-600 lg:px-4">
            <span>
              Matches ({visibleFixtures.length})
            </span>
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
            <div className="divide-y divide-neutral-200">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center justify-between gap-3 px-3 py-4 lg:px-4">
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-32 animate-pulse rounded bg-neutral-200" />
                    <div className="h-4 w-44 animate-pulse rounded bg-neutral-200" />
                    <div className="h-4 w-40 animate-pulse rounded bg-neutral-200" />
                  </div>
                  <div className="grid w-[174px] grid-cols-3 gap-1.5 sm:w-[224px]">
                    <div className="h-10 animate-pulse rounded bg-neutral-200" />
                    <div className="h-10 animate-pulse rounded bg-neutral-200" />
                    <div className="h-10 animate-pulse rounded bg-neutral-200" />
                  </div>
                </div>
              ))}
            </div>
          ) : visibleFixtures.length === 0 ? (
            <div className="px-4 py-12 text-center">
              {(!isHomeView || (homeTab !== 'VIRTUAL' && homeTab !== 'EGAMES')) &&
              (lastSync?.status === 'UNCONFIGURED' || lastSync?.status === 'ERROR') ? (
                <div className="mx-auto max-w-md space-y-2">
                  <p className="text-sm font-bold text-[#111827]">
                    Live football feed is currently unavailable
                  </p>
                  <p className="text-xs leading-relaxed text-neutral-600">
                    {lastSync.status === 'UNCONFIGURED'
                      ? 'The live football data provider is not connected on this deployment yet. Matches will appear automatically once the provider connection is active.'
                      : lastSync.message || 'Unable to reach the live football provider right now. Please try again shortly.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadFixtures()}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-[#111419] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-neutral-800"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Retry Live Feed
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs font-medium text-neutral-600">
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
                const prevIsLive =
                  idx > 0 &&
                  (visibleFixtures[idx - 1].status === 'LIVE' ||
                    visibleFixtures[idx - 1].status === 'HT');
                const showLiveSectionLabel = idx === 0 && isLive;
                const showUpcomingSectionLabel = !isLive && (idx === 0 || prevIsLive);
                const isClosed = isFixtureClosed(fixture.status);
                const totalSelections = fixture.markets.reduce(
                  (sum, m) => sum + m.selections.length,
                  0
                );

                return (
                  <div key={fixture.id}>
                    {showLiveSectionLabel && (
                      <div className="flex items-center justify-between border-b border-neutral-800 bg-[#111419] px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-wider text-white lg:px-4">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 animate-pulse rounded-full bg-[#E41827]" />
                          Live Now
                        </span>
                        <span className="font-mono text-neutral-400">
                          {visibleFixtures.filter((f) => f.status === 'LIVE' || f.status === 'HT').length}
                        </span>
                      </div>
                    )}
                    {showUpcomingSectionLabel && (
                      <div className="flex items-center justify-between border-y border-neutral-200 bg-[#F4F5F7] px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#111827] lg:px-4">
                        <span>Today &amp; Upcoming</span>
                        <span className="font-mono text-neutral-500">
                          {visibleFixtures.filter((f) => f.status !== 'LIVE' && f.status !== 'HT').length}
                        </span>
                      </div>
                    )}

                    <div
                      className={`border-b px-3 py-3 lg:px-4 ${
                        isLive
                          ? 'border-neutral-800 bg-[#151921] text-white'
                          : 'border-neutral-200 bg-white text-[#111827]'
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
                            isLive ? 'text-neutral-400' : 'text-neutral-500'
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
                                  isLive ? 'text-white' : 'text-[#111827]'
                                }`}
                              >
                                {fixture.homeTeam.name}
                              </span>
                            </div>
                            {(isLive || fixture.status === 'FT') && (
                              <span
                                className={`shrink-0 font-mono text-sm font-extrabold tabular-nums ${
                                  isLive ? 'text-white' : 'text-[#111827]'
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
                                  isLive ? 'text-white' : 'text-[#111827]'
                                }`}
                              >
                                {fixture.awayTeam.name}
                              </span>
                            </div>
                            {(isLive || fixture.status === 'FT') && (
                              <span
                                className={`shrink-0 font-mono text-sm font-extrabold tabular-nums ${
                                  isLive ? 'text-white' : 'text-[#111827]'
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

                        {/* Odds Grid */}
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
                                        leagueName: fixture.league.name,
                                        kickoffAt: fixture.kickoffAt,
                                        matchStatus: fixture.status,
                                        marketKey: market.marketKey,
                                        marketLabel: market.marketLabel,
                                        selectionKey: sel.selectionKey,
                                        selectionLabel: sel.selectionLabel,
                                        odds: sel.odds,
                                        source: sel.source,
                                      });
                                    }}
                                    className={`flex h-11 items-center justify-center rounded-[4px] font-mono text-[12.5px] font-extrabold tabular-nums transition-colors ${
                                      isClosed
                                        ? isLive
                                          ? 'cursor-not-allowed bg-[#1F242C] text-neutral-500'
                                          : 'cursor-not-allowed bg-neutral-100 text-neutral-400'
                                        : active
                                          ? 'bg-[#0D9737] text-white'
                                          : isLive
                                            ? 'bg-[#222832] text-[#12C457] hover:bg-[#2E3643]'
                                            : 'bg-[#E8F5E9] text-[#0D6B2A] hover:bg-[#D4EED6]'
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
                                  : 'bg-neutral-100 text-neutral-400'
                              }`}
                            >
                              <Lock className="h-3.5 w-3.5" />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Compliance Note */}
          <div className="border-t border-neutral-200 bg-[#F8F9FA] px-4 py-2.5 text-[11px] text-neutral-500">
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
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Load Booking Code</h3>
              <button
                type="button"
                onClick={() => {
                  setLoadCodeOpen(false);
                  setLoadedBooking(null);
                  setCodeMsg(null);
                }}
                aria-label="Close load code modal"
                className="rounded-lg p-1 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-neutral-500">
              Enter a STRIKEBET booking code to preview its selections and load them into your Bet Slip.
            </p>
            <div className="mt-3 flex gap-2">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && codeInput.trim()) {
                    void (async () => {
                      setCodeLoading(true);
                      setCodeMsg(null);
                      setLoadedBooking(null);
                      try {
                        const res = await apiFetch<{ booking: BookingCodeRecord }>(
                          `/api/bookings/${encodeURIComponent(codeInput.trim().toUpperCase())}`
                        );
                        setLoadedBooking(res.booking);
                      } catch (err) {
                        setCodeMsg(err instanceof Error ? err.message : 'Booking code not found.');
                      } finally {
                        setCodeLoading(false);
                      }
                    })();
                  }
                }}
                placeholder="e.g. K9W4M2R"
                className="h-10 flex-1 rounded-lg border border-neutral-300 px-3 font-mono text-sm uppercase tracking-wider outline-none focus:border-[#E41827]"
              />
              <button
                type="button"
                disabled={codeLoading}
                onClick={() => {
                  const clean = codeInput.replace(/\s+/g, '').trim().toUpperCase();
                  if (!clean) {
                    setCodeMsg('Please enter a 7-character booking code first.');
                    return;
                  }
                  void (async () => {
                    setCodeLoading(true);
                    setCodeMsg(null);
                    setLoadedBooking(null);
                    try {
                      const res = await apiFetch<{ booking: BookingCodeRecord }>(
                        `/api/bookings/${encodeURIComponent(clean)}`
                      );
                      setLoadedBooking(res.booking);
                    } catch (err) {
                      setCodeMsg(err instanceof Error ? err.message : 'Booking code not found.');
                    } finally {
                      setCodeLoading(false);
                    }
                  })();
                }}
                className="h-10 rounded-lg bg-[#0B0D10] px-4 text-xs font-bold text-white disabled:opacity-50"
              >
                {codeLoading ? 'Checking...' : 'Find'}
              </button>
            </div>
            {codeMsg && <p className="mt-2 text-xs font-medium text-[#E41827]">{codeMsg}</p>}
            {loadedBooking && (
              <div className="mt-3 rounded-xl border border-neutral-200 bg-neutral-50 p-3 text-xs">
                <div className="flex items-center justify-between border-b border-neutral-200 pb-2">
                  <span className="font-mono text-sm font-black tracking-wider text-[#0B0D10]">
                    {loadedBooking.code}
                  </span>
                  <span className="font-mono font-bold text-[#E41827]">
                    {loadedBooking.selections.length} legs · Odds {loadedBooking.combinedOdds.toFixed(2)}
                  </span>
                </div>
                <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto">
                  {loadedBooking.selections.map((leg, i) => (
                    <div key={`${leg.fixtureId}-${i}`} className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{leg.matchLabel}</div>
                        <div className="truncate text-[11px] text-neutral-500">
                          {leg.marketLabel}: {leg.selectionLabel}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono font-bold">
                        {leg.available === false ? 'Closed' : (leg.currentOdds ?? leg.oddsTaken).toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        void copyToClipboard(loadedBooking.code).then((ok) => {
                          setCodeMsg(
                            ok
                              ? `Copied booking code ${loadedBooking.code}.`
                              : 'Clipboard copy unavailable.'
                          );
                        });
                      }}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2.5 text-[11px] font-bold text-neutral-800 hover:border-neutral-500"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy Code
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void downloadReceiptPng(receiptFromBooking(loadedBooking))
                          .then((file) => setCodeMsg(`Downloaded ${file}`))
                          .catch(() => setCodeMsg('Unable to download booking image.'));
                      }}
                      className="inline-flex h-9 items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2.5 text-[11px] font-bold text-neutral-800 hover:border-neutral-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Image
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const available = loadedBooking.selections.filter((s) => s.available !== false);
                      if (available.length === 0) {
                        setCodeMsg('All selections on this booking code are closed or expired.');
                        return;
                      }
                      const mapped: SlipSelection[] = available.map((s) => ({
                        fixtureId: s.fixtureId,
                        matchLabel: s.matchLabel,
                        homeTeam: s.homeTeam,
                        awayTeam: s.awayTeam,
                        leagueName: s.leagueName,
                        kickoffAt: s.kickoffAt,
                        matchStatus: s.matchStatus,
                        marketKey: s.marketKey,
                        marketLabel: s.marketLabel,
                        selectionKey: s.selectionKey,
                        selectionLabel: s.selectionLabel,
                        odds: s.currentOdds ?? s.oddsTaken,
                        source: s.oddsSource,
                      }));
                      onLoadSelections?.(mapped);
                      setLoadCodeOpen(false);
                      setLoadedBooking(null);
                    }}
                    className="h-9 rounded-lg bg-[#E41827] px-4 text-xs font-bold text-white hover:bg-[#C81220]"
                  >
                    Load into Bet Slip
                  </button>
                </div>
              </div>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setLoadCodeOpen(false);
                  setLoadedBooking(null);
                }}
                className="h-9 rounded-lg border border-neutral-300 px-4 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  setLoadCodeOpen(false);
                  setLoadedBooking(null);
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
