import React, { useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  ChevronRight,
  Dice5,
  FileSearch,
  Flame,
  Gamepad2,
  LayoutGrid,
  Lock,
  Plane,
  PlaySquare,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
  Tv,
  X,
} from 'lucide-react';
import heroStadiumImg from '../assets/images/hero_stadium_night_1797864347264.jpg';
import virtualPitchImg from '../assets/images/promo_virtual_pitch_1797864347591.jpg';
import egamesArenaImg from '../assets/images/promo_egames_arena_1797864348009.jpg';
import type { AppView, Fixture, League, MarketKey, SlipSelection } from '../types';
import { LeagueBadge, TeamCrest } from './TeamCrest';
import { VerifyBetPanel } from './VerifyBetModal';

const GHANA_TZ = 'Africa/Accra';

interface HomeReferenceShowcaseProps {
  fixtures: Fixture[];
  leagues: League[];
  slipSelections: SlipSelection[];
  onToggleSelection: (sel: SlipSelection) => void;
  onOpenFixture: (fixture: Fixture) => void;
  onChangeView: (view: AppView) => void;
  onSelectHomeBoardFilter: (opts: {
    tab?: 'ALL' | 'LIVE' | 'TODAY' | 'NEXT3H' | 'UPCOMING' | 'VIRTUAL' | 'EGAMES';
    leagueId?: string;
  }) => void;
  onOpenBetSlipCodeHub: () => void;
}

const LIVE_MARKET_TABS: Array<{
  key: MarketKey;
  label: string;
  cols: string[];
  multiGrid?: boolean;
}> = [
  { key: '1X2', label: '1X2', cols: ['1', 'X', '2'] },
  { key: 'OU_2_5', label: 'O/U', cols: ['Over', 'Under'] },
  { key: 'DOUBLE_CHANCE', label: 'DC', cols: ['1X', '12', 'X2'] },
  { key: 'BTTS', label: 'GG / NG', cols: ['Yes', 'No'] },
  { key: 'HT_FT', label: 'HT / FT', cols: ['All 9'], multiGrid: true },
  { key: 'CORRECT_SCORE', label: 'Correct Score', cols: ['Scores'], multiGrid: true },
  { key: 'FIRST_HALF_1X2', label: '1st Half 1X2', cols: ['1', 'X', '2'] },
  { key: 'FIRST_HALF_OU_0_5', label: '1st Half O/U', cols: ['Over', 'Under'] },
  { key: 'SECOND_HALF_1X2', label: '2nd Half 1X2', cols: ['1', 'X', '2'] },
  { key: 'EXACT_GOALS', label: 'Exact Goals', cols: ['Goals'], multiGrid: true },
  { key: 'ASIAN_HANDICAP', label: 'Handicap', cols: ['Lines'], multiGrid: true },
];

function formatHotTime(iso: string, status: Fixture['status'], minute: number) {
  if (status === 'LIVE') return { time: `${minute}'`, day: 'LIVE' };
  if (status === 'HT') return { time: 'HT', day: 'Break' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { time: 'Soon', day: 'Today' };
  const dateFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: GHANA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const isToday = dateFmt.format(d) === dateFmt.format(new Date());
  const time = d.toLocaleTimeString('en-US', {
    timeZone: GHANA_TZ,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const day = isToday
    ? 'Today'
    : d.toLocaleDateString('en-GB', {
        timeZone: GHANA_TZ,
        day: 'numeric',
        month: 'short',
      });
  return { time, day };
}

export const HomeReferenceShowcase: React.FC<HomeReferenceShowcaseProps> = ({
  fixtures,
  leagues,
  slipSelections,
  onToggleSelection,
  onOpenFixture,
  onChangeView,
  onSelectHomeBoardFilter,
  onOpenBetSlipCodeHub,
}) => {
  const [hotSubTab, setHotSubTab] = useState<'MATCHES' | 'VIRTUALS' | 'VERIFY'>('MATCHES');
  const [hotLeagueId, setHotLeagueId] = useState<string>('');
  const [liveCategory, setLiveCategory] = useState<'FOOTBALL' | 'VIRTUAL' | 'EGAMES'>('FOOTBALL');
  const [liveMarketKey, setLiveMarketKey] = useState<MarketKey>('1X2');
  const [verifyInput, setVerifyInput] = useState('');
  const [activeVerifyCode, setActiveVerifyCode] = useState('');
  const [verifyPanelOpen, setVerifyPanelOpen] = useState(false);

  const verifySectionRef = useRef<HTMLDivElement | null>(null);
  const verifyInputRef = useRef<HTMLInputElement | null>(null);
  const liveSectionRef = useRef<HTMLDivElement | null>(null);

  const footballLeagues = useMemo(
    () => leagues.filter((l) => l.category === 'FOOTBALL'),
    [leagues]
  );

  // Determine available leagues that actually have fixtures for the Hot strip
  const hotLeagues = useMemo(() => {
    const pool =
      hotSubTab === 'VIRTUALS'
        ? leagues.filter((l) => l.category === 'VIRTUAL')
        : footballLeagues;
    const withMatches = pool.filter((l) =>
      fixtures.some(
        (f) => f.leagueId === l.id && (f.status === 'UPCOMING' || f.status === 'LIVE' || f.status === 'HT')
      )
    );
    return (withMatches.length > 0 ? withMatches : pool).slice(0, 10);
  }, [footballLeagues, leagues, fixtures, hotSubTab]);

  const effectiveHotLeagueId = useMemo(() => {
    if (hotLeagueId && hotLeagues.some((l) => l.id === hotLeagueId)) return hotLeagueId;
    return hotLeagues[0]?.id ?? '';
  }, [hotLeagueId, hotLeagues]);

  const hotFeaturedFixtures = useMemo(() => {
    const pool = fixtures.filter((f) => {
      if (f.status === 'FT' || f.status === 'POSTPONED' || f.status === 'CANCELLED') return false;
      if (hotSubTab === 'VIRTUALS') return f.category === 'VIRTUAL';
      return f.category === 'FOOTBALL';
    });
    const byLeague = effectiveHotLeagueId
      ? pool.filter((f) => f.leagueId === effectiveHotLeagueId)
      : pool;
    const list = byLeague.length > 0 ? byLeague : pool;
    return list.slice(0, 8);
  }, [fixtures, hotSubTab, effectiveHotLeagueId]);

  const standaloneLiveFixtures = useMemo(() => {
    const allLive = fixtures.filter((f) => f.status === 'LIVE' || f.status === 'HT');
    const byCat = allLive.filter((f) => f.category === liveCategory);
    return byCat.slice(0, 6);
  }, [fixtures, liveCategory]);

  const liveCounts = useMemo(() => {
    const allLive = fixtures.filter((f) => f.status === 'LIVE' || f.status === 'HT');
    return {
      FOOTBALL: allLive.filter((f) => f.category === 'FOOTBALL').length,
      VIRTUAL: allLive.filter((f) => f.category === 'VIRTUAL').length,
      EGAMES: allLive.filter((f) => f.category === 'EGAMES').length,
    };
  }, [fixtures]);

  // Quick league lookup for the 4 colored-top cards
  const premierLeague = useMemo(
    () =>
      footballLeagues.find((l) => /premier league/i.test(l.name) && !/ghana/i.test(l.name)) ||
      footballLeagues[0],
    [footballLeagues]
  );
  const laLiga = useMemo(
    () => footballLeagues.find((l) => /la liga/i.test(l.name)) || footballLeagues[1],
    [footballLeagues]
  );

  function isSelected(fixtureId: string, marketKey: string, selectionKey: string) {
    return slipSelections.some(
      (s) =>
        s.fixtureId === fixtureId &&
        s.marketKey === marketKey &&
        s.selectionKey === selectionKey
    );
  }

  function handleSelectOdd(
    fx: Fixture,
    marketKey: MarketKey,
    marketLabel: string,
    selectionKey: string,
    selectionLabel: string,
    odds: number,
    source: SlipSelection['source']
  ) {
    onToggleSelection({
      fixtureId: fx.id,
      matchLabel: `${fx.homeTeam.name} vs ${fx.awayTeam.name}`,
      homeTeam: fx.homeTeam.name,
      awayTeam: fx.awayTeam.name,
      homeTeamLogo: fx.homeTeam.logoUrl ?? null,
      awayTeamLogo: fx.awayTeam.logoUrl ?? null,
      homePrimaryColor: fx.homeTeam.primaryColor,
      homeSecondaryColor: fx.homeTeam.secondaryColor,
      awayPrimaryColor: fx.awayTeam.primaryColor,
      awaySecondaryColor: fx.awayTeam.secondaryColor,
      leagueName: fx.league.name,
      kickoffAt: fx.kickoffAt,
      matchStatus: fx.status,
      marketKey,
      marketLabel,
      selectionKey,
      selectionLabel,
      odds,
      originalOdds: odds,
      source,
    });
  }

  function focusVerifyOnHome() {
    setVerifyPanelOpen(true);
    window.setTimeout(() => {
      verifySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      verifyInputRef.current?.focus();
    }, 60);
  }

  const activeLiveMarketMeta =
    LIVE_MARKET_TABS.find((t) => t.key === liveMarketKey) ?? LIVE_MARKET_TABS[0];

  return (
    <div className="w-full">
      {/* 1. TOP STORY / PRODUCT CARDS + 6 QUICK-ACTION ICONS + 4 COLORED-TOP FILTER CARDS */}
      <div className="bg-white text-[#1D2430] dark:bg-[#111419] dark:text-white lg:rounded-t-xl lg:border-x lg:border-t lg:border-neutral-200 dark:lg:border-neutral-800">
        {/* Story Visual Cards Strip */}
        <section
          aria-label="Featured games"
          className="no-scrollbar flex gap-2 overflow-x-auto px-3 pb-2.5 pt-3 lg:grid lg:grid-cols-6 lg:gap-2.5 lg:px-4"
        >
          {[
            {
              title: 'One Cut Championship',
              bg: 'from-[#1D4ED8] via-[#4F46E5] to-[#0F172A]',
              img: heroStadiumImg,
              badge: '1',
              onClick: () => onChangeView('PROMOTIONS'),
            },
            {
              title: 'Jet Set Go',
              bg: 'from-[#0F172A] via-[#1E3A8A] to-[#090D16]',
              img: egamesArenaImg,
              icon: Plane,
              onClick: () => onChangeView('CASINO'),
            },
            {
              title: 'Aviatrix',
              bg: 'from-[#581C87] via-[#7E22CE] to-[#1E1B4B]',
              img: egamesArenaImg,
              icon: Sparkles,
              onClick: () => onChangeView('CASINO'),
            },
            {
              title: 'Jackpot',
              bg: 'from-[#713F12] via-[#CA8A04] to-[#1C1917]',
              img: heroStadiumImg,
              icon: Trophy,
              onClick: () => onChangeView('PROMOTIONS'),
            },
            {
              title: 'STRIKE Hero',
              bg: 'from-[#991B1B] via-[#DC2626] to-[#1C0708]',
              img: virtualPitchImg,
              icon: Flame,
              onClick: () => onChangeView('CASINO'),
            },
            {
              title: 'Spin2Win',
              bg: 'from-[#14532D] via-[#15803D] to-[#052E16]',
              img: virtualPitchImg,
              icon: Dice5,
              onClick: () => onChangeView('CASINO'),
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.title}
                type="button"
                onClick={card.onClick}
                className={`group relative h-[82px] w-[84px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-br ${card.bg} p-1.5 text-left shadow-xs transition-transform active:scale-[0.98] lg:w-full`}
              >
                <img
                  src={card.img}
                  alt={card.title}
                  className="absolute inset-0 h-full w-full object-cover opacity-55 transition-transform duration-300 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent" />
                {card.badge ? (
                  <span className="relative inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#E41827] font-display text-xs font-black text-white shadow">
                    {card.badge}
                  </span>
                ) : Icon ? (
                  <Icon className="relative h-4 w-4 text-amber-300 drop-shadow" />
                ) : null}
                <span className="absolute bottom-1.5 left-1.5 right-1.5 line-clamp-2 text-[10.5px] font-extrabold leading-[1.12] text-white drop-shadow">
                  {card.title}
                </span>
              </button>
            );
          })}
        </section>

        {/* 6 Quick-Action Icon Row */}
        <section className="grid grid-cols-6 border-t border-neutral-100 bg-white px-1.5 py-2 text-center dark:border-neutral-800 dark:bg-[#111419]">
          {[
            {
              label: 'All Sports',
              icon: LayoutGrid,
              color: 'text-[#1D2430] dark:text-neutral-200',
              onClick: () => onSelectHomeBoardFilter({ tab: 'ALL', leagueId: '' }),
            },
            {
              label: 'Live',
              icon: Tv,
              color: 'text-[#1D2430] dark:text-neutral-200',
              onClick: () => {
                liveSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            },
            {
              label: 'Aviator',
              icon: Plane,
              color: 'text-[#E41827]',
              onClick: () => onChangeView('CASINO'),
            },
            {
              label: 'Load Code',
              icon: Share2,
              color: 'text-[#1D2430] dark:text-neutral-200',
              onClick: onOpenBetSlipCodeHub,
            },
            {
              label: 'Virtuals',
              icon: PlaySquare,
              color: 'text-[#1D2430] dark:text-neutral-200',
              onClick: () => onChangeView('VIRTUAL'),
            },
            {
              label: 'Verify Code',
              icon: ShieldCheck,
              color: 'text-[#0D9737] dark:text-[#28C76F]',
              onClick: focusVerifyOnHome,
            },
          ].map(({ label, icon: Icon, color, onClick }) => (
            <button
              key={label}
              type="button"
              onClick={onClick}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 px-0.5 py-1 transition-opacity hover:opacity-80"
            >
              <Icon className={`h-5 w-5 ${color}`} strokeWidth={1.9} />
              <span className="max-w-full truncate text-[10.5px] font-semibold text-neutral-700 dark:text-neutral-300">
                {label}
              </span>
            </button>
          ))}
        </section>

        {/* 4 Quick Category Cards with Colored Top Bars (Exact Reference Look) */}
        <section className="no-scrollbar flex gap-2.5 overflow-x-auto bg-[#F4F5F7] px-3 py-3 dark:bg-[#0D1015] lg:grid lg:grid-cols-4 lg:px-4">
          {[
            {
              title: "TODAY'S FOOTBALL",
              bar: 'bg-[#E41827]',
              onClick: () => onSelectHomeBoardFilter({ tab: 'TODAY', leagueId: '' }),
            },
            {
              title: 'FOOTBALL IN NEXT 3 HOURS',
              bar: 'bg-[#9333EA]',
              onClick: () => onSelectHomeBoardFilter({ tab: 'NEXT3H', leagueId: '' }),
            },
            {
              title: (premierLeague?.name || 'ENGLAND PREMIER LEAGUE').toUpperCase(),
              bar: 'bg-[#0D9737]',
              onClick: () =>
                onSelectHomeBoardFilter({ tab: 'ALL', leagueId: premierLeague?.id ?? '' }),
            },
            {
              title: (laLiga?.name || 'SPAIN LA LIGA').toUpperCase(),
              bar: 'bg-[#0284C7]',
              onClick: () => onSelectHomeBoardFilter({ tab: 'ALL', leagueId: laLiga?.id ?? '' }),
            },
          ].map((tile) => (
            <button
              key={tile.title}
              type="button"
              onClick={tile.onClick}
              className="flex min-h-[62px] min-w-[138px] shrink-0 flex-col overflow-hidden rounded-[6px] border border-neutral-200/90 bg-white text-left shadow-xs transition-transform active:scale-[0.98] dark:border-neutral-800 dark:bg-[#161B23] lg:min-w-0"
            >
              <span className={`block h-[3px] w-full ${tile.bar}`} />
              <span className="flex flex-1 items-center px-3 py-2 text-[11.5px] font-extrabold leading-tight tracking-tight text-[#272E3B] dark:text-neutral-100">
                {tile.title}
              </span>
            </button>
          ))}
        </section>

        {/* 2. HOT FEATURED SECTION */}
        <section className="border-t border-neutral-200 bg-white px-3 pb-4 pt-3 dark:border-neutral-800 dark:bg-[#111419] lg:px-4">
          {/* Hot Header Row: Hot | Matches | Games | Codes | Virtuals | Verify + Code Hub Icon */}
          <div className="flex items-center justify-between gap-2">
            <div className="no-scrollbar flex items-center gap-4 overflow-x-auto">
              <span className="shrink-0 text-[18px] font-black tracking-tight text-[#1D2430] dark:text-white">
                Hot
              </span>
              <button
                type="button"
                onClick={() => setHotSubTab('MATCHES')}
                className={`shrink-0 whitespace-nowrap text-[14.5px] font-bold transition-colors ${
                  hotSubTab === 'MATCHES'
                    ? 'text-[#0D9737] dark:text-[#28C76F]'
                    : 'text-[#2B3240] hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white'
                }`}
              >
                Matches
              </button>
              <button
                type="button"
                onClick={() => onChangeView('CASINO')}
                className="shrink-0 whitespace-nowrap text-[14.5px] font-semibold text-[#2B3240] transition-colors hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white"
              >
                Games
              </button>
              <button
                type="button"
                onClick={onOpenBetSlipCodeHub}
                className="shrink-0 whitespace-nowrap text-[14.5px] font-semibold text-[#2B3240] transition-colors hover:text-[#0D9737] dark:text-neutral-300 dark:hover:text-[#28C76F]"
              >
                Codes
              </button>
              <button
                type="button"
                onClick={() => setHotSubTab('VIRTUALS')}
                className={`relative shrink-0 whitespace-nowrap text-[14.5px] font-bold transition-colors ${
                  hotSubTab === 'VIRTUALS'
                    ? 'text-[#0D9737] dark:text-[#28C76F]'
                    : 'text-[#2B3240] hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white'
                }`}
              >
                Virtuals
              </button>
              <button
                type="button"
                onClick={() => {
                  setHotSubTab('VERIFY');
                  setVerifyPanelOpen(true);
                }}
                className={`shrink-0 whitespace-nowrap text-[14.5px] font-bold transition-colors ${
                  hotSubTab === 'VERIFY'
                    ? 'text-[#0D9737] dark:text-[#28C76F]'
                    : 'text-[#2B3240] hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white'
                }`}
              >
                Verify
              </button>
            </div>
            <button
              type="button"
              onClick={onOpenBetSlipCodeHub}
              aria-label="Open Bet Slip Code Hub"
              title="Load Booking Code in Bet Slip"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#0D9737] transition-colors hover:bg-emerald-50 dark:text-[#28C76F] dark:hover:bg-emerald-950/40"
            >
              <FileSearch className="h-5 w-5" />
            </button>
          </div>

          {/* When Hot -> Verify is selected, show Verify Bet Panel inline right here */}
          {hotSubTab === 'VERIFY' ? (
            <div className="mt-3">
              <VerifyBetPanel initialCode={activeVerifyCode} />
            </div>
          ) : (
            <>
              {/* League Selector Strip (Active expanded pill with name + circular crest icons) */}
              {hotLeagues.length > 0 && (
                <div className="no-scrollbar mt-3 flex items-center gap-2.5 overflow-x-auto pb-1.5">
                  {hotLeagues.map((league) => {
                    const active = league.id === effectiveHotLeagueId;
                    return (
                      <button
                        key={league.id}
                        type="button"
                        onClick={() => setHotLeagueId(league.id)}
                        aria-label={league.name}
                        className={`relative flex shrink-0 items-center justify-center transition-all ${
                          active
                            ? 'h-9 gap-2 rounded-full border border-neutral-300 bg-white px-3.5 text-[12.5px] font-bold text-[#1D2430] shadow-xs dark:border-neutral-600 dark:bg-[#1A1F29] dark:text-white'
                            : 'h-9 w-9 rounded-full border border-neutral-200 bg-white hover:border-neutral-400 dark:border-neutral-800 dark:bg-[#161A22] dark:hover:border-neutral-600'
                        }`}
                      >
                        {league.logoUrl ? (
                          <img
                            src={league.logoUrl}
                            alt={league.name}
                            referrerPolicy="no-referrer"
                            className="h-5 w-5 shrink-0 object-contain"
                          />
                        ) : (
                          <LeagueBadge
                            code={league.badgeCode}
                            name={league.name}
                            accentColor={league.accentColor}
                          />
                        )}
                        {active && (
                          <span className="max-w-[140px] truncate whitespace-nowrap">
                            {league.name}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Featured HOT · BEST ODDS Match Cards Horizontal Carousel */}
              {hotFeaturedFixtures.length > 0 && (
                <div className="no-scrollbar mt-2.5 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1">
                  {hotFeaturedFixtures.map((fx) => {
                    const m1x2 = fx.markets.find((m) => m.marketKey === '1X2') ?? fx.markets[0];
                    const tInfo = formatHotTime(fx.kickoffAt, fx.status, fx.minute);
                    const isLiveFx = fx.status === 'LIVE' || fx.status === 'HT';

                    return (
                      <article
                        key={fx.id}
                        className="flex w-[312px] shrink-0 snap-start flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-[#161B23] sm:w-[346px]"
                      >
                        {/* Top Ribbon: HOT + BEST ODDS + Green Underlined League */}
                        <button
                          type="button"
                          onClick={() => onOpenFixture(fx)}
                          className="flex w-full items-center gap-2 border-b border-neutral-100 pr-3 text-left dark:border-neutral-800/80"
                        >
                          <div className="flex shrink-0 items-center">
                            <span className="inline-flex items-center gap-0.5 bg-[#E41827] px-2 py-1 text-[10px] font-black italic uppercase tracking-wide text-white">
                              HOT
                              <Flame className="h-3 w-3 fill-amber-300 text-amber-300" />
                            </span>
                            <span className="inline-flex items-center bg-[#0D9737] px-2 py-1 text-[10px] font-black italic uppercase tracking-wide text-white">
                              BEST ODDS
                            </span>
                          </div>
                          <span className="min-w-0 flex-1 truncate text-[11.5px] font-semibold text-[#0D9737] underline decoration-[#0D9737]/50 underline-offset-2 dark:text-[#28C76F]">
                            Football - {fx.league.country} - {fx.league.name}
                          </span>
                        </button>

                        {/* Center Teams & Time */}
                        <button
                          type="button"
                          onClick={() => onOpenFixture(fx)}
                          className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pb-3 pt-3.5 text-center"
                        >
                          <div className="flex flex-col items-center">
                            <TeamCrest
                              name={fx.homeTeam.name}
                              shortName={fx.homeTeam.shortName}
                              primaryColor={fx.homeTeam.primaryColor}
                              secondaryColor={fx.homeTeam.secondaryColor}
                              logoUrl={fx.homeTeam.logoUrl}
                              size={42}
                            />
                            <span className="mt-2 line-clamp-1 text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-200">
                              {fx.homeTeam.name}
                            </span>
                          </div>

                          <div className="flex flex-col items-center px-1">
                            {isLiveFx ? (
                              <div className="font-mono text-lg font-black tabular-nums text-[#E41827]">
                                {fx.homeScore} : {fx.awayScore}
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 text-[13.5px]">
                                <strong className="font-extrabold tabular-nums text-[#1D2430] dark:text-white">
                                  {tInfo.time}
                                </strong>
                                <span className="text-neutral-300 dark:text-neutral-600">|</span>
                                <span className="font-medium text-neutral-500 dark:text-neutral-400">
                                  {tInfo.day}
                                </span>
                              </div>
                            )}
                            <span className="mt-2 text-[12px] font-extrabold text-[#0D9737] dark:text-[#28C76F]">
                              {m1x2?.marketLabel === 'Match Result (1X2)'
                                ? '1X2'
                                : m1x2?.marketLabel || '1X2'}
                            </span>
                          </div>

                          <div className="flex flex-col items-center">
                            <TeamCrest
                              name={fx.awayTeam.name}
                              shortName={fx.awayTeam.shortName}
                              primaryColor={fx.awayTeam.primaryColor}
                              secondaryColor={fx.awayTeam.secondaryColor}
                              logoUrl={fx.awayTeam.logoUrl}
                              size={42}
                            />
                            <span className="mt-2 line-clamp-1 text-[12.5px] font-semibold text-neutral-600 dark:text-neutral-200">
                              {fx.awayTeam.name}
                            </span>
                          </div>
                        </button>

                        {/* Bottom 3 Soft-Mint Odds Buttons */}
                        <div className="grid grid-cols-3 gap-2 px-3 pb-3">
                          {(m1x2?.selections ?? []).slice(0, 3).map((sel, idx) => {
                            const active = isSelected(
                              fx.id,
                              m1x2!.marketKey,
                              sel.selectionKey
                            );
                            const shortLbl =
                              idx === 0 ? '1' : idx === 1 ? 'X' : '2';
                            return (
                              <button
                                key={sel.selectionKey}
                                type="button"
                                onClick={() =>
                                  handleSelectOdd(
                                    fx,
                                    m1x2!.marketKey,
                                    m1x2!.marketLabel,
                                    sel.selectionKey,
                                    sel.selectionLabel,
                                    sel.odds,
                                    sel.source
                                  )
                                }
                                className={`flex h-10 items-center justify-between rounded-[5px] px-2.5 text-[13px] font-extrabold transition-colors ${
                                  active
                                    ? 'bg-[#0D9737] text-white'
                                    : 'bg-[#DDF3E4] text-[#0D6B2A] hover:bg-[#CBEAD5] dark:bg-[#192B22] dark:text-[#22C55E] dark:hover:bg-[#213A2D]'
                                }`}
                              >
                                <span
                                  className={`text-[12px] font-bold ${
                                    active
                                      ? 'text-white/90'
                                      : 'text-[#0D6B2A]/80 dark:text-[#22C55E]/80'
                                  }`}
                                >
                                  {shortLbl}
                                </span>
                                <span className="font-mono tabular-nums">
                                  {sel.odds.toFixed(2)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </section>

        {/* 3. INLINE VERIFY TICKET CODE BAR ON HOME PAGE (Always easy to find!) */}
        <section
          ref={verifySectionRef}
          className="border-t border-neutral-200 bg-[#F8F9FA] px-3 py-2.5 dark:border-neutral-800 dark:bg-[#151921] lg:px-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <BadgeCheck className="h-4.5 w-4.5 shrink-0 text-[#0D9737] dark:text-[#28C76F]" />
              <span className="text-[13px] font-extrabold text-[#1D2430] dark:text-white">
                Verify Ticket Code
              </span>
              <span className="hidden text-[11.5px] text-neutral-500 dark:text-neutral-400 md:inline">
                · Confirm any won or cashout slip directly on Home
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = verifyInput.replace(/\s+/g, '').trim().toUpperCase();
                if (!clean) return;
                setVerifyInput(clean);
                setActiveVerifyCode(clean);
                setVerifyPanelOpen(true);
              }}
              className="flex w-full items-stretch sm:w-auto sm:min-w-[330px]"
            >
              <div className="relative flex-1">
                <input
                  ref={verifyInputRef}
                  type="text"
                  value={verifyInput}
                  maxLength={36}
                  onChange={(e) =>
                    setVerifyInput(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
                  }
                  placeholder="Enter Verify Code (e.g. GHKQ87HD...)"
                  aria-label="Verify Ticket Code"
                  className="h-9 w-full rounded-l-md border border-r-0 border-neutral-300 bg-white px-3 pr-7 font-mono text-xs font-bold uppercase tracking-wider text-[#1D2430] outline-none placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-neutral-400 focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#0B0D11] dark:text-white"
                />
                {verifyInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setVerifyInput('');
                      setActiveVerifyCode('');
                      setVerifyPanelOpen(false);
                    }}
                    aria-label="Clear verify code"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-r-md bg-[#0D9737] px-3.5 text-xs font-extrabold text-white whitespace-nowrap transition-colors hover:bg-[#0B822F]"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Verify</span>
              </button>
            </form>
          </div>

          {verifyPanelOpen && hotSubTab !== 'VERIFY' && (
            <div className="mt-3">
              <VerifyBetPanel
                initialCode={activeVerifyCode}
                showCloseButton
                onClose={() => setVerifyPanelOpen(false)}
              />
            </div>
          )}
        </section>
      </div>

      {/* 4. STANDALONE DARK LIVE SECTION BLOCK (Exact Reference Match) */}
      <section
        ref={liveSectionRef}
        aria-label="Live Matches"
        className="w-full bg-[#1B2028] text-white lg:mt-3 lg:overflow-hidden lg:rounded-xl lg:border lg:border-neutral-800"
      >
        {/* Top LIVE Header Row */}
        <div className="no-scrollbar flex items-center gap-4 overflow-x-auto border-b border-white/[0.06] px-3.5 py-3 lg:px-4">
          <span className="shrink-0 font-display text-[20px] font-black tracking-wide text-white">
            LIVE
          </span>
          <span className="h-4 w-[1px] shrink-0 bg-white/20" aria-hidden="true" />
          {(
            [
              ['FOOTBALL', `Football${liveCounts.FOOTBALL > 0 ? ` (${liveCounts.FOOTBALL})` : ''}`],
              ['VIRTUAL', `Virtuals${liveCounts.VIRTUAL > 0 ? ` (${liveCounts.VIRTUAL})` : ''}`],
              ['EGAMES', `E-Games${liveCounts.EGAMES > 0 ? ` (${liveCounts.EGAMES})` : ''}`],
            ] as const
          ).map(([cat, label]) => {
            const active = liveCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setLiveCategory(cat)}
                className={`shrink-0 whitespace-nowrap text-[14px] font-bold transition-colors ${
                  active ? 'text-[#12C457]' : 'text-neutral-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Live Market Tabs Strip */}
        <div className="no-scrollbar flex items-center gap-5 overflow-x-auto border-b border-white/[0.06] px-3.5 lg:px-4">
          {LIVE_MARKET_TABS.map((mTab) => {
            const active = liveMarketKey === mTab.key;
            return (
              <button
                key={mTab.key}
                type="button"
                onClick={() => setLiveMarketKey(mTab.key)}
                className={`relative shrink-0 whitespace-nowrap py-2.5 text-[12.5px] font-bold transition-colors ${
                  active ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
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

        {/* Odds Column Header Bar */}
        <div className="flex items-center justify-between bg-[#252B36] px-3.5 py-1.5 text-[11px] font-bold text-neutral-400 lg:px-4">
          <span>Match</span>
          {activeLiveMarketMeta.multiGrid ? (
            <span className="text-[#12C457]">{activeLiveMarketMeta.label} Options</span>
          ) : (
            <div
              className={`grid w-[168px] gap-1.5 text-center sm:w-[210px] ${
                activeLiveMarketMeta.cols.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
              }`}
            >
              {activeLiveMarketMeta.cols.map((col) => (
                <span key={col}>{col}</span>
              ))}
            </div>
          )}
        </div>

        {/* Live Rows */}
        {standaloneLiveFixtures.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-neutral-400">
            No {liveCategory === 'FOOTBALL' ? 'live football' : liveCategory === 'VIRTUAL' ? 'live virtual' : 'live e-games'} matches right now.
            {liveCategory === 'FOOTBALL' && liveCounts.VIRTUAL > 0 && (
              <button
                type="button"
                onClick={() => setLiveCategory('VIRTUAL')}
                className="ml-2 font-bold text-[#12C457] hover:underline"
              >
                View {liveCounts.VIRTUAL} Live Virtuals →
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {standaloneLiveFixtures.map((fx) => {
              const market =
                fx.markets.find((m) => m.marketKey === liveMarketKey) ?? fx.markets[0];
              const isHalfTime = fx.status === 'HT';
              const clockLabel = isHalfTime
                ? 'HT'
                : `${String(fx.minute).padStart(2, '0')}' ${fx.minute > 45 ? 'H2' : 'H1'}`;

              return (
                <div key={fx.id} className="px-3.5 py-3 lg:px-4">
                  {/* Top clock + league (clickable to open Match Marketplace) */}
                  <button
                    type="button"
                    onClick={() => onOpenFixture(fx)}
                    className="mb-1.5 flex w-full items-center justify-between gap-2 text-left text-[11.5px] hover:opacity-85"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 font-mono font-bold tabular-nums text-[#12C457]">
                        {clockLabel}
                      </span>
                      <span className="truncate text-neutral-400">
                        {fx.league.country} - {fx.league.name}
                      </span>
                    </div>
                  </button>

                  {/* Teams + Scores + Standard or Multi-Option Odds Buttons */}
                  <div
                    className={
                      activeLiveMarketMeta.multiGrid
                        ? 'space-y-2'
                        : 'grid grid-cols-[1fr_168px] items-center gap-2.5 sm:grid-cols-[1fr_210px]'
                    }
                  >
                    <button
                      type="button"
                      onClick={() => onOpenFixture(fx)}
                      className="group w-full min-w-0 space-y-1 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13.5px] font-semibold text-white transition-colors group-hover:text-[#12C457]">
                          {fx.homeTeam.name}
                        </span>
                        <span className="shrink-0 font-mono text-[13.5px] font-black tabular-nums text-white">
                          {fx.homeScore}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[13.5px] font-semibold text-white transition-colors group-hover:text-[#12C457]">
                          {fx.awayTeam.name}
                        </span>
                        <span className="shrink-0 font-mono text-[13.5px] font-black tabular-nums text-white">
                          {fx.awayScore}
                        </span>
                      </div>
                    </button>

                    {activeLiveMarketMeta.multiGrid ? (
                      <div
                        className={`grid gap-1.5 ${
                          activeLiveMarketMeta.key === 'CORRECT_SCORE'
                            ? 'grid-cols-3 sm:grid-cols-4'
                            : 'grid-cols-3'
                        }`}
                      >
                        {market && market.selections.length > 0 ? (
                          market.selections
                            .slice(0, activeLiveMarketMeta.key === 'CORRECT_SCORE' ? 12 : 9)
                            .map((sel) => {
                              const active = isSelected(fx.id, market.marketKey, sel.selectionKey);
                              return (
                                <button
                                  key={sel.selectionKey}
                                  type="button"
                                  onClick={() =>
                                    handleSelectOdd(
                                      fx,
                                      market.marketKey,
                                      market.marketLabel,
                                      sel.selectionKey,
                                      sel.selectionLabel,
                                      sel.odds,
                                      sel.source
                                    )
                                  }
                                  className={`flex h-10 items-center justify-between gap-1 rounded-[4px] px-2 text-[11px] transition-colors ${
                                    active
                                      ? 'bg-[#0D9737] text-white'
                                      : 'bg-[#2A313D] text-white hover:bg-[#343C4A]'
                                  }`}
                                >
                                  <span className="truncate font-semibold">
                                    {sel.selectionLabel}
                                  </span>
                                  <span
                                    className={`shrink-0 font-mono text-[12px] font-extrabold tabular-nums ${
                                      active ? 'text-white' : 'text-[#12C457]'
                                    }`}
                                  >
                                    {sel.odds.toFixed(2)}
                                  </span>
                                </button>
                              );
                            })
                        ) : (
                          <div className="col-span-full flex h-10 items-center justify-center rounded-[4px] bg-[#252B36] text-neutral-500">
                            <Lock className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                    ) : (
                      <div
                        className={`grid gap-1.5 ${
                          activeLiveMarketMeta.cols.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
                        }`}
                      >
                        {market && market.selections.length > 0 ? (
                          market.selections
                            .slice(0, activeLiveMarketMeta.cols.length)
                            .map((sel) => {
                              const active = isSelected(fx.id, market.marketKey, sel.selectionKey);
                              return (
                                <button
                                  key={sel.selectionKey}
                                  type="button"
                                  onClick={() =>
                                    handleSelectOdd(
                                      fx,
                                      market.marketKey,
                                      market.marketLabel,
                                      sel.selectionKey,
                                      sel.selectionLabel,
                                      sel.odds,
                                      sel.source
                                    )
                                  }
                                  className={`flex h-11 items-center justify-center rounded-[4px] font-mono text-[13px] font-extrabold tabular-nums transition-colors ${
                                    active
                                      ? 'bg-[#0D9737] text-white'
                                      : 'bg-[#2A313D] text-[#12C457] hover:bg-[#343C4A]'
                                  }`}
                                >
                                  {sel.odds.toFixed(2)}
                                </button>
                              );
                            })
                        ) : (
                          <div className="col-span-full flex h-11 items-center justify-center rounded-[4px] bg-[#252B36] text-neutral-500">
                            <Lock className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Bottom +markets count */}
                  <div className="mt-1.5 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => onOpenFixture(fx)}
                      className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[#12C457] hover:underline"
                    >
                      <span>All {fx.markets.length} markets (Correct Score, HT/FT &amp; more)</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Right-Aligned All Live Events Link */}
        <div className="flex items-center justify-end border-t border-white/[0.06] px-4 py-3">
          <button
            type="button"
            onClick={() =>
              liveCategory === 'VIRTUAL' ? onChangeView('VIRTUAL') : onChangeView('LIVE')
            }
            className="inline-flex items-center gap-1 text-[13px] font-bold text-[#12C457] hover:underline"
          >
            <span>All Live Events</span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    </div>
  );
};
