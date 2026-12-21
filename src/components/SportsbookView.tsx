import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Dice5,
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
import { apiFetch } from '../lib/api';
import type {
  AppView,
  BookingCodeRecord,
  Fixture,
  FootballSyncMeta,
  League,
  MarketKey,
  PublicSettings,
  SlipSelection,
  StandingItem,
} from '../types';
import { LeagueBadge, TeamCrest } from './TeamCrest';

const HERO_IMG = '/src/assets/images/hero_stadium_night_1797864347264.jpg';
const VIRTUAL_IMG = '/src/assets/images/promo_virtual_pitch_1797864347591.jpg';
const EGAMES_IMG = '/src/assets/images/promo_egames_arena_1797864348009.jpg';

const GHANA_TZ = 'Africa/Accra';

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

function formatLiveClock(iso: string, status: Fixture['status'], minute: number): string {
  if (status === 'LIVE') return `${String(minute).padStart(2, '0')}:00`;
  if (status === 'HT') return 'HT 45:00';
  if (status === 'FT') return 'FT';
  if (status === 'POSTPONED') return 'PST';
  if (status === 'CANCELLED') return 'CANC';
  return new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: GHANA_TZ,
    hour: '2-digit',
    minute: '2-digit',
  }) + ' GMT';
}

function isFixtureClosed(status: Fixture['status']): boolean {
  return status === 'FT' || status === 'POSTPONED' || status === 'CANCELLED';
}

const LIVE_MARKET_TABS: Array<{ key: MarketKey; label: string; cols: string[] }> = [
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
  const [allFootball, setAllFootball] = useState<Fixture[]>([]);
  const [leagues, setLeagues] = useState<League[]>([]);
  const [standings, setStandings] = useState<StandingItem[]>([]);
  const [standingsLeague, setStandingsLeague] = useState('gpl');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState(searchQuery);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [activeFixtureId, setActiveFixtureId] = useState<string | null>(null);
  const [activeFixtureSnapshot, setActiveFixtureSnapshot] = useState<Fixture | null>(null);
  const [marketCategory, setMarketCategory] = useState<
    'ALL' | 'MAIN' | 'GOALS' | 'HALVES' | 'HANDICAP' | 'SCORE'
  >('ALL');
  const [collapsedMarkets, setCollapsedMarkets] = useState<Record<string, boolean>>({});
  const [syncError, setSyncError] = useState<string | null>(null);
  const [activeMarketKey, setActiveMarketKey] = useState<MarketKey>('1X2');
  const [hotLeagueId, setHotLeagueId] = useState<string>('');
  const [liveSubTab, setLiveSubTab] = useState<'FOOTBALL' | 'VIRTUAL' | 'EGAMES'>('FOOTBALL');
  const [next3HoursOnly, setNext3HoursOnly] = useState(false);
  const [loadCodeOpen, setLoadCodeOpen] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [codeMsg, setCodeMsg] = useState<string | null>(null);
  const [codeLoading, setCodeLoading] = useState(false);
  const [loadedBooking, setLoadedBooking] = useState<BookingCodeRecord | null>(null);

  useEffect(() => {
    setSearch(searchQuery);
  }, [searchQuery]);

  useEffect(() => {
    setActiveFixtureId(null);
    setActiveFixtureSnapshot(null);
  }, [view, selectedLeagueId]);

  function openMatch(fixture: Fixture) {
    setActiveFixtureId(fixture.id);
    setActiveFixtureSnapshot(fixture);
    setMarketCategory('ALL');
    setCollapsedMarkets({});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeMatch() {
    setActiveFixtureId(null);
    setActiveFixtureSnapshot(null);
  }

  function toggleMarketCollapse(key: string) {
    setCollapsedMarkets((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function loadFixtures() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (view === 'LIVE') params.set('filter', 'LIVE');
      else if (view === 'UPCOMING') params.set('filter', 'UPCOMING');
      else if (view === 'POPULAR') params.set('filter', 'POPULAR');
      else if (view === 'TODAY') params.set('filter', 'TODAY');
      else if (view === 'TOMORROW') params.set('filter', 'TOMORROW');

      if (view === 'VIRTUAL') params.set('category', 'VIRTUAL');
      else if (view === 'EGAMES') params.set('category', 'EGAMES');
      else if (view !== 'LEAGUES' && view !== 'HOME') params.set('category', 'FOOTBALL');

      if (selectedLeagueId) params.set('leagueId', selectedLeagueId);
      if (search.trim()) params.set('search', search.trim());

      const res = await apiFetch<{
        fixtures: Fixture[];
        leagues: League[];
        lastSync?: FootballSyncMeta | null;
      }>(`/api/sportsbook/fixtures?${params.toString()}`);

      setFixtures(res.fixtures);
      setLeagues(res.leagues);
      if (view === 'HOME') {
        setAllFootball(res.fixtures);
      }
      if (res.lastSync?.status === 'ERROR') {
        setSyncError(res.lastSync.message);
      } else {
        setSyncError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load fixtures.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadFixtures();
    const timer = window.setInterval(() => {
      if (view === 'LIVE' || view === 'HOME' || view === 'TODAY') {
        void loadFixtures();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [view, selectedLeagueId, search]);

  useEffect(() => {
    if (view !== 'LEAGUES') return;
    apiFetch<{ standings: StandingItem[] }>(
      `/api/sportsbook/standings?leagueId=${encodeURIComponent(standingsLeague)}`
    )
      .then((res) => setStandings(res.standings))
      .catch(() => setStandings([]));
  }, [view, standingsLeague]);

  function isSelected(fixtureId: string, marketKey: string, selectionKey: string) {
    return slipSelections.some(
      (s) =>
        s.fixtureId === fixtureId &&
        s.marketKey === marketKey &&
        s.selectionKey === selectionKey
    );
  }

  const isHomeShowcase = view === 'HOME' && !selectedLeagueId && !search.trim();

  // Compute featured Hot matches for horizontal carousel
  const footballLeagues = leagues.filter((l) => l.category === 'FOOTBALL');
  const hotCandidates = (isHomeShowcase ? allFootball : fixtures).filter(
    (f) => f.category === 'FOOTBALL' && (!hotLeagueId || f.leagueId === hotLeagueId)
  );
  const hotMatches = (
    next3HoursOnly
      ? hotCandidates.filter((f) => {
          const delta = new Date(f.kickoffAt).getTime() - Date.now();
          return (
            f.status === 'LIVE' ||
            f.status === 'HT' ||
            (delta >= -60 * 60_000 && delta <= 3 * 3600_000)
          );
        })
      : hotCandidates
  ).slice(0, 8);

  const featuredTwo = hotCandidates.slice(0, 2);

  // Dark LIVE / upcoming section matches
  const liveSectionItems = (isHomeShowcase ? allFootball : fixtures).filter((f) => {
    if (isHomeShowcase) {
      if (liveSubTab === 'VIRTUAL') return f.category === 'VIRTUAL';
      if (liveSubTab === 'EGAMES') return f.category === 'EGAMES';
      return f.category === 'FOOTBALL' && (f.status === 'LIVE' || f.status === 'HT' || f.status === 'UPCOMING');
    }
    return true;
  });

  const sortedLiveItems = [...liveSectionItems].sort((a, b) => {
    const la = a.status === 'LIVE' || a.status === 'HT' ? 0 : 1;
    const lb = b.status === 'LIVE' || b.status === 'HT' ? 0 : 1;
    if (la !== lb) return la - lb;
    return new Date(a.kickoffAt).getTime() - new Date(b.kickoffAt).getTime();
  });

  const activeMarketMeta =
    LIVE_MARKET_TABS.find((t) => t.key === activeMarketKey) ?? LIVE_MARKET_TABS[0];

  function renderExpandedMarkets(fixture: Fixture) {
    const isClosed = isFixtureClosed(fixture.status);
    return (
      <div className="border-t border-neutral-700/70 bg-[#12151B] px-3.5 py-4 text-neutral-200">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-400">
          <div className="flex flex-wrap items-center gap-2.5">
            <span>
              Model xG:{' '}
              <strong className="font-mono text-white">
                {fixture.expectedGoals.lambdaHome} – {fixture.expectedGoals.lambdaAway}
              </strong>
            </span>
            <span>·</span>
            <span>
              Win %:{' '}
              <strong className="font-mono text-white">
                {(fixture.expectedGoals.homeWinProb * 100).toFixed(0)} /{' '}
                {(fixture.expectedGoals.drawProb * 100).toFixed(0)} /{' '}
                {(fixture.expectedGoals.awayWinProb * 100).toFixed(0)}
              </strong>
            </span>
          </div>
          <span>Calculated Independent Odds</span>
        </div>

        {fixture.externalBookmakerOdds && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-y border-neutral-800 py-2 text-[11px]">
            <span className="text-neutral-300">
              Benchmark ({fixture.externalBookmakerOdds.providerName})
            </span>
            <div className="flex items-center gap-3 font-mono text-neutral-400">
              <span>1: {fixture.externalBookmakerOdds.home.toFixed(2)}</span>
              <span>X: {fixture.externalBookmakerOdds.draw.toFixed(2)}</span>
              <span>2: {fixture.externalBookmakerOdds.away.toFixed(2)}</span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {fixture.markets.map((market) => (
            <div key={market.marketKey}>
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-white">{market.marketLabel}</span>
                <span className="font-mono text-neutral-500">Margin {market.marginPercent}%</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {market.selections.map((sel) => {
                  const active = isSelected(fixture.id, market.marketKey, sel.selectionKey);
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
                      className={`flex min-h-[38px] items-center justify-between rounded-[4px] px-2.5 text-xs transition-colors ${
                        isClosed
                          ? 'cursor-not-allowed bg-[#232830] text-neutral-500'
                          : active
                            ? 'bg-[#0D9737] font-bold text-white'
                            : 'bg-[#2B313B] text-neutral-100 hover:bg-[#363E4B]'
                      }`}
                    >
                      <span className="truncate pr-1 text-[11px]">{sel.selectionLabel}</span>
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          isClosed ? 'text-neutral-500' : active ? 'text-white' : 'text-[#12C457]'
                        }`}
                      >
                        {isClosed ? 'Susp' : sel.odds.toFixed(2)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {fixture.events.length > 0 && (
          <div className="mt-3.5 border-t border-neutral-800 pt-2.5">
            <p className="mb-1 text-[11px] font-semibold text-neutral-300">Match Events</p>
            <div className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[11px] text-neutral-400">
              {fixture.events.map((ev, idx) => (
                <span key={idx}>
                  {ev.minute}&apos; {ev.label}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const openedFixture = activeFixtureId
    ? fixtures.find((f) => f.id === activeFixtureId) ??
      allFootball.find((f) => f.id === activeFixtureId) ??
      activeFixtureSnapshot
    : null;

  function getMarketCategory(key: MarketKey): 'MAIN' | 'GOALS' | 'HALVES' | 'HANDICAP' | 'SCORE' {
    if (key === '1X2' || key === 'DOUBLE_CHANCE') return 'MAIN';
    if (key === 'OU_0_5' || key === 'OU_1_5' || key === 'OU_2_5' || key === 'BTTS') return 'GOALS';
    if (key === 'FIRST_HALF_OU_1_5') return 'HALVES';
    if (key === 'ASIAN_HANDICAP') return 'HANDICAP';
    return 'SCORE';
  }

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
            onClick={() => void loadFixtures()}
            aria-label="Refresh match odds"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
              isLive
                ? 'text-neutral-300 hover:bg-white/10 hover:text-white'
                : 'text-neutral-600 hover:bg-neutral-100 hover:text-[#111827]'
            }`}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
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

          {/* Match Events Timeline */}
          {openedFixture.events.length > 0 && (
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
                {openedFixture.events.map((ev, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1">
                    <span className={`font-bold ${isLive ? 'text-[#12C457]' : 'text-[#0D9737]'}`}>
                      {ev.minute}&apos;
                    </span>
                    <span>{ev.label}</span>
                  </span>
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

        {openedFixture.externalBookmakerOdds && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2 text-[11px] lg:px-4 ${
              isLive
                ? 'border-neutral-800 bg-[#0D1014] text-neutral-400'
                : 'border-neutral-200 bg-white text-neutral-600'
            }`}
          >
            <span>Benchmark ({openedFixture.externalBookmakerOdds.providerName})</span>
            <div
              className={`flex items-center gap-3 font-mono ${
                isLive ? 'text-neutral-300' : 'text-neutral-800'
              }`}
            >
              <span>1: {openedFixture.externalBookmakerOdds.home.toFixed(2)}</span>
              <span>X: {openedFixture.externalBookmakerOdds.draw.toFixed(2)}</span>
              <span>2: {openedFixture.externalBookmakerOdds.away.toFixed(2)}</span>
            </div>
          </div>
        )}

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
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[#0D9737] text-white'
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

  return (
    <div className="-mx-4 -mt-5 lg:mx-0 lg:mt-0">
      {/* HOME: Exact Reference Layout */}
      {isHomeShowcase && (
        <div className="bg-white text-[#111827]">
          {/* Story / Featured Square Tiles Strip */}
          <section className="no-scrollbar flex gap-2.5 overflow-x-auto bg-white px-3 pb-3 pt-3 lg:px-4">
            {/* Tile 1: Casino / Lucky Numbers */}
            <button
              type="button"
              onClick={() => onChangeView('CASINO')}
              className="group relative h-[86px] w-[76px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[#7A0C14] via-[#B91C1C] to-[#260406] p-1.5 text-left shadow-sm"
            >
              <div className="absolute -right-2 -top-2 flex h-9 w-9 items-center justify-center rounded-full bg-amber-400/90 text-[#111827] font-bold text-xs shadow">
                7
              </div>
              <Dice5 className="h-5 w-5 text-amber-300" />
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[11px] font-extrabold leading-[1.1] text-white drop-shadow">
                Lucky Numbers
              </span>
            </button>

            {/* Tile 2: Featured Match #1 */}
            {featuredTwo[0] && (
              <button
                type="button"
                onClick={() => openMatch(featuredTwo[0])}
                className="relative h-[86px] w-[76px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-b from-[#0E2F1B] to-[#0A130D] p-1.5 text-left shadow-sm"
              >
                <div className="flex items-center justify-between pt-1">
                  <TeamCrest
                    name={featuredTwo[0].homeTeam.name}
                    shortName={featuredTwo[0].homeTeam.shortName}
                    primaryColor={featuredTwo[0].homeTeam.primaryColor}
                    secondaryColor={featuredTwo[0].homeTeam.secondaryColor}
                    size={24}
                  />
                  <TeamCrest
                    name={featuredTwo[0].awayTeam.name}
                    shortName={featuredTwo[0].awayTeam.shortName}
                    primaryColor={featuredTwo[0].awayTeam.primaryColor}
                    secondaryColor={featuredTwo[0].awayTeam.secondaryColor}
                    size={24}
                  />
                </div>
                <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[11px] font-extrabold leading-[1.1] text-white drop-shadow">
                  {featuredTwo[0].homeTeam.shortName} vs {featuredTwo[0].awayTeam.shortName}
                </span>
              </button>
            )}

            {/* Tile 3: Crash / Casino */}
            <button
              type="button"
              onClick={() => onChangeView('CASINO')}
              className="relative h-[86px] w-[76px] shrink-0 overflow-hidden rounded-lg bg-[#09090B] shadow-sm"
            >
              <img
                src={EGAMES_IMG}
                alt="Crash & Casino Games"
                className="h-full w-full object-cover opacity-80"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-red-900/35 to-transparent" />
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[11px] font-extrabold leading-[1.1] text-white">
                Crash Games
              </span>
            </button>

            {/* Tile 4: Virtuals */}
            <button
              type="button"
              onClick={() => onChangeView('VIRTUAL')}
              className="relative h-[86px] w-[76px] shrink-0 overflow-hidden rounded-lg bg-[#09090B] shadow-sm"
            >
              <img
                src={VIRTUAL_IMG}
                alt="Virtual Football"
                className="h-full w-full object-cover opacity-85"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent" />
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[11px] font-extrabold leading-[1.1] text-white">
                Virtuals
              </span>
            </button>

            {/* Tile 5: Featured Match #2 */}
            {featuredTwo[1] && (
              <button
                type="button"
                onClick={() => openMatch(featuredTwo[1])}
                className="relative h-[86px] w-[76px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-b from-[#172554] to-[#0B101F] p-1.5 text-left shadow-sm"
              >
                <div className="flex items-center justify-between pt-1">
                  <TeamCrest
                    name={featuredTwo[1].homeTeam.name}
                    shortName={featuredTwo[1].homeTeam.shortName}
                    primaryColor={featuredTwo[1].homeTeam.primaryColor}
                    secondaryColor={featuredTwo[1].homeTeam.secondaryColor}
                    size={24}
                  />
                  <TeamCrest
                    name={featuredTwo[1].awayTeam.name}
                    shortName={featuredTwo[1].awayTeam.shortName}
                    primaryColor={featuredTwo[1].awayTeam.primaryColor}
                    secondaryColor={featuredTwo[1].awayTeam.secondaryColor}
                    size={24}
                  />
                </div>
                <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[11px] font-extrabold leading-[1.1] text-white drop-shadow">
                  {featuredTwo[1].homeTeam.shortName} vs {featuredTwo[1].awayTeam.shortName}
                </span>
              </button>
            )}

            {/* Tile 6: Promotions */}
            <button
              type="button"
              onClick={() => onChangeView('PROMOTIONS')}
              className="relative h-[86px] w-[76px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-[#CA8A04] via-[#15803D] to-[#052E16] p-1.5 text-left shadow-sm"
            >
              <img
                src={HERO_IMG}
                alt="Promotions"
                className="absolute inset-0 h-full w-full object-cover opacity-35"
              />
              <Trophy className="relative h-5 w-5 text-amber-200" />
              <span className="absolute bottom-1.5 left-1.5 right-1.5 text-[11px] font-extrabold leading-[1.1] text-white drop-shadow">
                Promos &amp; Bonus
              </span>
            </button>
          </section>

          {/* 6 Quick-Action Icon Row */}
          <section className="grid grid-cols-6 border-y border-neutral-100 bg-white px-2 py-2.5 text-center">
            {[
              {
                label: 'All Sports',
                icon: LayoutGrid,
                color: 'text-neutral-700',
                onClick: () => {
                  setNext3HoursOnly(false);
                  onChangeView('UPCOMING');
                },
              },
              {
                label: 'Live',
                icon: Tv,
                color: 'text-neutral-700',
                onClick: () => onChangeView('LIVE'),
              },
              {
                label: 'Games',
                icon: Gamepad2,
                color: 'text-[#E41827]',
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
                label: 'More',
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
                <Icon className={`h-5 w-5 ${color}`} strokeWidth={1.9} />
                <span className="truncate text-[10px] font-medium text-neutral-700">{label}</span>
              </button>
            ))}
          </section>

          {/* Colored-Top-Border Quick Filter Cards */}
          <section className="no-scrollbar flex gap-2.5 overflow-x-auto bg-[#F4F5F7] px-3 py-3 lg:px-4">
            {[
              {
                label: "TODAY'S FOOTBALL",
                border: 'border-t-[#E41827]',
                onClick: () => {
                  setNext3HoursOnly(false);
                  onChangeView('TODAY');
                },
              },
              {
                label: 'FOOTBALL IN NEXT 3 HOURS',
                border: 'border-t-[#7E22CE]',
                onClick: () => {
                  setNext3HoursOnly((p) => !p);
                  setHotLeagueId('');
                },
              },
              {
                label: 'GHANA PREMIER LEAGUE',
                border: 'border-t-[#0D9737]',
                onClick: () => setHotLeagueId(hotLeagueId === 'gpl' ? '' : 'gpl'),
              },
              {
                label: 'ENGLAND PREMIER LEAGUE',
                border: 'border-t-[#1D4ED8]',
                onClick: () => setHotLeagueId(hotLeagueId === 'epl' ? '' : 'epl'),
              },
              {
                label: 'SPAIN LA LIGA',
                border: 'border-t-[#CA8A04]',
                onClick: () => setHotLeagueId(hotLeagueId === 'laliga' ? '' : 'laliga'),
              },
            ].map((card) => (
              <button
                key={card.label}
                type="button"
                onClick={card.onClick}
                className={`min-w-[116px] max-w-[132px] shrink-0 rounded-md border border-neutral-200 border-t-[3px] ${card.border} bg-white px-2.5 py-2.5 text-left text-[11px] font-extrabold leading-tight tracking-tight text-neutral-900 shadow-[0_1px_4px_rgba(0,0,0,0.04)] hover:bg-neutral-50`}
              >
                {card.label}
              </button>
            ))}
          </section>

          {/* Hot Section Header Tabs */}
          <section className="flex items-center justify-between border-b border-neutral-200 bg-white px-3 lg:px-4">
            <div className="no-scrollbar flex items-center gap-4 overflow-x-auto">
              <span className="shrink-0 py-2.5 text-lg font-black tracking-tight text-[#1F2937]">
                Hot
              </span>
              {[
                { label: 'Matches', active: true, onClick: () => setHotLeagueId('') },
                { label: 'Games', active: false, onClick: () => onChangeView('CASINO') },
                { label: 'Virtuals', active: false, onClick: () => onChangeView('VIRTUAL') },
                { label: 'Standings', active: false, onClick: () => onChangeView('LEAGUES') },
              ].map((t) => (
                <button
                  key={t.label}
                  type="button"
                  onClick={t.onClick}
                  className={`relative shrink-0 py-3 text-[13px] font-bold transition-colors ${
                    t.active ? 'text-[#0D9737]' : 'text-[#374151] hover:text-[#111827]'
                  }`}
                >
                  {t.label}
                  {t.active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#0D9737]" />
                  )}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadFixtures()}
              aria-label="Refresh matches"
              className="ml-2 shrink-0 p-1.5 text-[#0D9737]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </section>

          {/* League Pill Selector Row */}
          <section className="no-scrollbar flex items-center gap-2 overflow-x-auto bg-white px-3 py-2.5 lg:px-4">
            <button
              type="button"
              onClick={() => setHotLeagueId('')}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                hotLeagueId === ''
                  ? 'border-neutral-800 bg-white text-neutral-900'
                  : 'border-neutral-200 bg-neutral-50 text-neutral-600'
              }`}
            >
              All Top
            </button>
            {footballLeagues.slice(0, 10).map((league) => (
              <button
                key={league.id}
                type="button"
                onClick={() => setHotLeagueId(league.id)}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                  hotLeagueId === league.id
                    ? 'border-neutral-800 bg-white text-neutral-900 shadow-sm'
                    : 'border-neutral-200 bg-neutral-50 text-neutral-600'
                }`}
              >
                <LeagueBadge
                  code={league.badgeCode}
                  name={league.name}
                  accentColor={league.accentColor}
                />
                <span className="whitespace-nowrap">{league.name}</span>
              </button>
            ))}
          </section>

          {/* Featured Horizontal Match Cards Carousel */}
          <section className="no-scrollbar flex gap-3 overflow-x-auto bg-[#F4F5F7] px-3 pb-4 pt-2 lg:px-4">
            {loading && hotMatches.length === 0 ? (
              [1, 2].map((i) => (
                <div
                  key={i}
                  className="h-[178px] w-[308px] shrink-0 animate-pulse rounded-lg bg-white"
                />
              ))
            ) : hotMatches.length === 0 ? (
              <div className="w-full rounded-lg bg-white p-6 text-center text-xs text-neutral-500">
                No fixtures match the current filter.
              </div>
            ) : (
              hotMatches.map((fixture) => {
                const main1X2 = fixture.markets.find((m) => m.marketKey === '1X2');
                const timeInfo = formatCardTime(fixture.kickoffAt, fixture.status, fixture.minute);
                const isClosed = isFixtureClosed(fixture.status);
                const isLive = fixture.status === 'LIVE' || fixture.status === 'HT';

                return (
                  <article
                    key={fixture.id}
                    className="relative w-[304px] shrink-0 overflow-hidden rounded-lg border border-neutral-200/80 bg-white shadow-[0_2px_10px_rgba(0,0,0,0.06)]"
                  >
                    {/* Clickable Match Header & Teams Center -> Opens All Markets */}
                    <button
                      type="button"
                      onClick={() => openMatch(fixture)}
                      className="block w-full text-left transition hover:bg-neutral-50"
                    >
                      {/* Top Ribbon: HOT + BEST ODDS + League */}
                      <div className="flex items-center justify-between gap-1.5 border-b border-neutral-100 pr-2.5 text-[10px]">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="inline-flex shrink-0 items-center gap-0.5 bg-[#E41827] px-2 py-1 font-black italic text-white">
                            HOT
                            <Flame className="h-3 w-3 text-amber-300" />
                          </span>
                          <span className="shrink-0 bg-[#0D9737] px-2 py-1 font-black italic text-white">
                            1X2
                          </span>
                          <span className="truncate font-semibold text-[#0D9737] underline">
                            {fixture.league.name}
                          </span>
                        </div>
                        <span className="inline-flex shrink-0 items-center text-[10px] font-semibold text-neutral-500">
                          +{fixture.markets.length}
                          <ChevronRight className="h-3 w-3" />
                        </span>
                      </div>

                      {/* Teams & Kickoff Center */}
                      <div className="px-3 pb-2 pt-3">
                        <div className="grid grid-cols-3 items-center gap-1 text-center">
                          <div className="flex flex-col items-center">
                            <TeamCrest
                              name={fixture.homeTeam.name}
                              shortName={fixture.homeTeam.shortName}
                              primaryColor={fixture.homeTeam.primaryColor}
                              secondaryColor={fixture.homeTeam.secondaryColor}
                              size={34}
                            />
                            <span className="mt-1.5 w-full truncate text-xs font-semibold text-neutral-700">
                              {fixture.homeTeam.name}
                            </span>
                          </div>

                          <div className="flex flex-col items-center">
                            <div className="flex items-center gap-1">
                              {isLive ? (
                                <span className="font-mono text-lg font-black text-[#E41827]">
                                  {fixture.homeScore} - {fixture.awayScore}
                                </span>
                              ) : (
                                <span className="text-[13px] font-black text-neutral-900">
                                  {timeInfo.top}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-semibold text-neutral-500">
                              {isLive ? timeInfo.top : `${timeInfo.sub} · GMT`}
                            </span>
                            <span className="mt-1 text-[11px] font-bold text-[#0D9737]">1X2</span>
                          </div>

                          <div className="flex flex-col items-center">
                            <TeamCrest
                              name={fixture.awayTeam.name}
                              shortName={fixture.awayTeam.shortName}
                              primaryColor={fixture.awayTeam.primaryColor}
                              secondaryColor={fixture.awayTeam.secondaryColor}
                              size={34}
                            />
                            <span className="mt-1.5 w-full truncate text-xs font-semibold text-neutral-700">
                              {fixture.awayTeam.name}
                            </span>
                          </div>
                        </div>
                      </div>
                    </button>

                    <div className="px-3 pb-3 pt-1">
                      {/* 3 Big Green-Tinted Odds Buttons */}
                      <div className="grid grid-cols-3 gap-1.5">
                        {main1X2?.selections.map((sel) => {
                          const active = isSelected(
                            fixture.id,
                            main1X2.marketKey,
                            sel.selectionKey
                          );
                          const label =
                            sel.selectionKey === 'HOME'
                              ? '1'
                              : sel.selectionKey === 'DRAW'
                                ? 'X'
                                : '2';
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
                                  marketKey: main1X2.marketKey,
                                  marketLabel: main1X2.marketLabel,
                                  selectionKey: sel.selectionKey,
                                  selectionLabel: sel.selectionLabel,
                                  odds: sel.odds,
                                  source: sel.source,
                                });
                              }}
                              className={`flex h-9 items-center justify-between rounded-[4px] px-2.5 text-xs transition-colors ${
                                isClosed
                                  ? 'cursor-not-allowed bg-neutral-100 text-neutral-400'
                                  : active
                                    ? 'bg-[#0D9737] text-white'
                                    : 'bg-[#E8F5E9] text-[#0D6B2A] hover:bg-[#D4EED6]'
                              }`}
                            >
                              <span className="font-semibold">{label}</span>
                              <span className="font-mono font-extrabold tabular-nums">
                                {isClosed ? 'Susp' : sel.odds.toFixed(2)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        </div>
      )}

      {/* Non-Home Sub-View Header & Search (Black for Live, White for Upcoming) */}
      {!isHomeShowcase && view !== 'LEAGUES' && (() => {
        const isDarkHeader = view === 'LIVE';
        return (
          <div
            className={`px-3 py-3 lg:rounded-t-lg lg:px-4 ${
              isDarkHeader
                ? 'bg-[#0B0D10] text-white'
                : 'border-b border-neutral-200 bg-white text-[#111827]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-wide">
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
                <p
                  className={`text-[11px] ${
                    isDarkHeader ? 'text-neutral-400' : 'text-neutral-500'
                  }`}
                >
                  Kickoff times in Ghana GMT · Independent Poisson Odds Engine
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative w-44 sm:w-56">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search team..."
                    className={`h-8 w-full rounded-md border pl-8 pr-2.5 text-xs placeholder-neutral-500 outline-none focus:border-[#0D9737] ${
                      isDarkHeader
                        ? 'border-neutral-700 bg-[#14171D] text-white'
                        : 'border-neutral-300 bg-neutral-50 text-[#111827]'
                    }`}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void loadFixtures()}
                  aria-label="Refresh fixtures"
                  className={`flex h-8 w-8 items-center justify-center rounded-md border ${
                    isDarkHeader
                      ? 'border-neutral-700 bg-[#14171D] text-neutral-300'
                      : 'border-neutral-300 bg-white text-neutral-600'
                  }`}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>
            {selectedLeagueId && (
              <div
                className={`mt-2 flex items-center justify-between text-xs ${
                  isDarkHeader ? 'text-neutral-300' : 'text-neutral-600'
                }`}
              >
                <span>
                  League:{' '}
                  <strong className={isDarkHeader ? 'text-white' : 'text-[#111827]'}>
                    {leagues.find((l) => l.id === selectedLeagueId)?.name ?? selectedLeagueId}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => onSelectLeague('')}
                  className="font-semibold text-[#0D9737] hover:underline"
                >
                  Clear filter
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* Dark LIVE Sportsbook Section (Reference Bottom Half) */}
      {view !== 'LEAGUES' && (
        <section
          id="strikebet-live-section"
          className="overflow-hidden bg-[#1A1E24] text-white lg:rounded-b-lg"
        >
          {/* API Error Banner */}
          {error && (
            <div className="m-3 rounded-lg border border-red-700 bg-red-950/60 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}
          {syncError && !error && (
            <div className="m-3 rounded-lg border border-amber-700 bg-amber-950/50 px-3 py-2 text-xs text-amber-200">
              Live feed notice: {syncError}
            </div>
          )}

          {/* LIVE | Football | Virtual | E-Games */}
          {isHomeShowcase && (
            <div className="no-scrollbar flex items-center gap-5 overflow-x-auto border-b border-neutral-700/70 bg-[#1C2128] px-3 py-3 lg:px-4">
              <span className="shrink-0 border-r border-neutral-600 pr-4 text-base font-black tracking-wide text-white">
                LIVE
              </span>
              {(
                [
                  ['FOOTBALL', 'Football'],
                  ['VIRTUAL', 'Virtual'],
                  ['EGAMES', 'E-Games'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLiveSubTab(key)}
                  className={`shrink-0 text-sm font-bold transition-colors ${
                    liveSubTab === key ? 'text-[#12C457]' : 'text-neutral-200 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => onChangeView('UPCOMING')}
                className="shrink-0 text-sm font-bold text-neutral-300 hover:text-white"
              >
                Upcoming
              </button>
            </div>
          )}

          {/* Market Selector Underline Tabs */}
          <div className="no-scrollbar flex items-center gap-5 overflow-x-auto border-b border-neutral-700/70 bg-[#1C2128] px-3 lg:px-4">
            {LIVE_MARKET_TABS.map((mTab) => {
              const active = activeMarketKey === mTab.key;
              return (
                <button
                  key={mTab.key}
                  type="button"
                  onClick={() => setActiveMarketKey(mTab.key)}
                  className={`relative shrink-0 py-2.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    active ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {mTab.label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-[#12C457]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Column Header Strip */}
          <div className="flex items-center justify-between bg-[#2A303A] px-3 py-1.5 text-[11px] font-medium text-neutral-400 lg:px-4">
            <span>{isHomeShowcase ? 'Live & Upcoming Matches' : 'Fixtures'}</span>
            <div
              className={`grid gap-1.5 text-center ${
                activeMarketMeta.cols.length === 2
                  ? 'w-[144px] grid-cols-2 sm:w-[196px]'
                  : 'w-[186px] grid-cols-3 sm:w-[228px]'
              }`}
            >
              {activeMarketMeta.cols.map((col) => (
                <span key={col}>{col}</span>
              ))}
            </div>
          </div>

          {/* Match Rows: Live = Black, Upcoming = White */}
          {loading && sortedLiveItems.length === 0 ? (
            <div className="space-y-px bg-neutral-800 p-2">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded bg-[#1F242D]" />
              ))}
            </div>
          ) : sortedLiveItems.length === 0 ? (
            <div
              className={`px-4 py-12 text-center text-xs ${
                view === 'LIVE' ? 'bg-[#0B0D10] text-neutral-400' : 'bg-white text-neutral-500'
              }`}
            >
              No matches available right now for this filter.
            </div>
          ) : (
            <div>
              {sortedLiveItems.map((fixture, idx) => {
                const market = fixture.markets.find((m) => m.marketKey === activeMarketKey);
                const isLive = fixture.status === 'LIVE' || fixture.status === 'HT';
                const prevIsLive =
                  idx > 0 &&
                  (sortedLiveItems[idx - 1].status === 'LIVE' ||
                    sortedLiveItems[idx - 1].status === 'HT');
                const showLiveHeader = idx === 0 && isLive;
                const showUpcomingHeader = !isLive && (idx === 0 || prevIsLive);
                const isClosed = isFixtureClosed(fixture.status);
                const expanded = expandedId === fixture.id;
                const totalSelections = fixture.markets.reduce(
                  (sum, m) => sum + m.selections.length,
                  0
                );

                return (
                  <div key={fixture.id}>
                    {showLiveHeader && (
                      <div className="flex items-center justify-between border-y border-neutral-800 bg-black px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#12C457] lg:px-4">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 animate-pulse rounded-full bg-[#E41827]" />
                          Live Games
                        </span>
                        <span className="font-mono text-neutral-400">
                          {sortedLiveItems.filter((f) => f.status === 'LIVE' || f.status === 'HT').length}
                        </span>
                      </div>
                    )}
                    {showUpcomingHeader && (
                      <div className="flex items-center justify-between border-y border-neutral-200 bg-[#F4F5F7] px-3 py-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#111827] lg:px-4">
                        <span>Upcoming Games</span>
                        <span className="font-mono text-neutral-500">
                          {sortedLiveItems.filter((f) => f.status !== 'LIVE' && f.status !== 'HT').length}
                        </span>
                      </div>
                    )}
                    <div
                      className={`border-b ${
                        isLive
                          ? 'border-neutral-800 bg-[#0B0D10] text-white'
                          : 'border-neutral-200 bg-white text-[#111827]'
                      }`}
                    >
                      <div className="flex flex-col gap-2 px-3 py-3 lg:px-4">
                        {/* Top line: HOT/LIVE tag + Clock + League */}
                        <button
                          type="button"
                          onClick={() => openMatch(fixture)}
                          className="flex w-full items-center gap-2 text-left text-[11px] hover:opacity-85"
                        >
                          {(fixture.popular || isLive) && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 bg-[#E41827] px-1.5 py-0.5 text-[10px] font-black italic text-white">
                              {isLive ? 'LIVE' : 'HOT'}
                              <Flame className="h-2.5 w-2.5 text-amber-300" />
                            </span>
                          )}
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              isLive ? 'text-[#12C457]' : 'text-[#0D9737]'
                            }`}
                          >
                            {formatLiveClock(fixture.kickoffAt, fixture.status, fixture.minute)}
                          </span>
                          <span
                            className={`truncate ${
                              isLive ? 'text-neutral-400' : 'text-neutral-500'
                            }`}
                          >
                            {fixture.league.country} - {fixture.league.name}
                          </span>
                        </button>

                        {/* Main row: Teams & Score + Odds Buttons */}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openMatch(fixture)}
                            className="min-w-0 flex-1 space-y-1 text-left transition hover:opacity-85"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`truncate text-[13.5px] font-semibold ${
                                  isLive ? 'text-white' : 'text-[#111827]'
                                }`}
                              >
                                {fixture.homeTeam.name}
                              </span>
                              {isLive && (
                                <span className="font-mono text-sm font-bold tabular-nums text-white">
                                  {fixture.homeScore}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`truncate text-[13.5px] font-semibold ${
                                  isLive ? 'text-white' : 'text-[#111827]'
                                }`}
                              >
                                {fixture.awayTeam.name}
                              </span>
                              {isLive && (
                                <span className="font-mono text-sm font-bold tabular-nums text-white">
                                  {fixture.awayScore}
                                </span>
                              )}
                            </div>
                            <span
                              className={`inline-flex items-center gap-0.5 text-[11px] font-medium ${
                                isLive ? 'text-[#12C457]' : 'text-[#0D9737]'
                              }`}
                            >
                              +{totalSelections} markets
                              <ChevronRight className="h-3 w-3" />
                            </span>
                          </button>

                          {/* Odds Grid: Dark for Live, Light Green-Tinted for Upcoming */}
                          <div
                            className={`grid shrink-0 gap-1.5 ${
                              activeMarketMeta.cols.length === 2
                                ? 'w-[144px] grid-cols-2 sm:w-[196px]'
                                : 'w-[186px] grid-cols-3 sm:w-[228px]'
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
                                      className={`flex h-11 items-center justify-center rounded-[4px] font-mono text-[13px] font-extrabold tabular-nums transition-colors ${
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

                      {expanded && renderExpandedMarkets(fixture)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Subtle Compliance Footer inside Sportsbook */}
          <div className="border-t border-neutral-800 bg-[#12151B] px-4 py-3 text-[11px] text-neutral-500">
            {settings?.realMoneyBettingEnabled
              ? 'STRIKEBET · 18+ Licensed live sportsbook mode'
              : 'Independent Poisson odds · Sandbox mode active until Ghanaian regulatory licensing is verified.'}
          </div>
        </section>
      )}

      {/* League Standings View */}
      {view === 'LEAGUES' && (
        <section className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
            <h2 className="font-display text-xl font-bold tracking-wide text-neutral-900 dark:text-white">
              League Standings
            </h2>
            <div className="flex items-center gap-1">
              {[
                ['gpl', 'Ghana Premier'],
                ['epl', 'Premier League'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStandingsLeague(id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    standingsLeague === id
                      ? 'bg-[#E41827] text-white'
                      : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="border-b border-neutral-200 text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">#</th>
                  <th className="px-4 py-2.5 font-medium">Club</th>
                  <th className="px-3 py-2.5 text-right font-medium">P</th>
                  <th className="px-3 py-2.5 text-right font-medium">W</th>
                  <th className="px-3 py-2.5 text-right font-medium">D</th>
                  <th className="px-3 py-2.5 text-right font-medium">L</th>
                  <th className="px-3 py-2.5 text-right font-medium">GF:GA</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Pts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {standings.map((row) => (
                  <tr key={row.teamId} className="hover:bg-neutral-50 dark:hover:bg-[#17171D]">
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
                    <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                      {row.points}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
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
                placeholder="e.g. SB-K9W4M2RP"
                className="h-10 flex-1 rounded-lg border border-neutral-300 px-3 font-mono text-sm uppercase outline-none focus:border-[#E41827]"
              />
              <button
                type="button"
                disabled={codeLoading}
                onClick={() => {
                  const clean = codeInput.trim().toUpperCase();
                  if (!clean) {
                    setCodeMsg('Please enter a booking code first.');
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
                  <span className="font-mono font-black text-[#0B0D10]">{loadedBooking.code}</span>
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
                <div className="mt-3 flex justify-end gap-2">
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
