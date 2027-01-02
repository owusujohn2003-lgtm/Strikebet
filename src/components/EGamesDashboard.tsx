import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  History,
  Pause,
  Play,
  RefreshCw,
  Search,
  Trophy,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  EGameFeaturedCoverage,
  EGameFeed,
  EGameHistoryResponse,
  EGameLiveResponse,
  EGamePeakRecord,
  EGameRecordsResponse,
  EGameRound,
  EGameVertical,
} from '../types';

type VerticalFilter = 'ALL' | EGameVertical;

const VERTICAL_TABS: ReadonlyArray<{ id: VerticalFilter; label: string }> = [
  { id: 'ALL', label: 'All E-Games' },
  { id: 'crash', label: 'Crash Games' },
  { id: 'roulette', label: 'Roulette' },
  { id: 'baccarat', label: 'Baccarat' },
  { id: 'dragontiger', label: 'Dragon Tiger' },
  { id: 'sicbo', label: 'Sic Bo' },
  { id: 'blackjack', label: 'Blackjack' },
  { id: 'gameshows', label: 'Game Shows' },
];

const AUTO_REFRESH_INTERVAL_MS = 15_000;

function formatAccraTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Accra',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })} GMT`;
}

function formatAccraDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return `${d.toLocaleString('en-GB', {
    timeZone: 'Africa/Accra',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })} GMT`;
}

function formatMultiplier(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return `${val.toFixed(2)}x`;
}

function getRoundAccentClass(round: EGameRound): string {
  if (round.vertical === 'crash' && round.multiplier !== null) {
    if (round.multiplier >= 10) return 'text-[#E41827] dark:text-[#FF5A65]';
    if (round.multiplier >= 2) return 'text-emerald-700 dark:text-emerald-400';
    return 'text-neutral-700 dark:text-neutral-300';
  }
  const color = (round.color || round.result || '').toLowerCase();
  if (color === 'red' || color.includes('banker') || color.includes('dragon')) {
    return 'text-[#E41827] dark:text-[#FF5A65]';
  }
  if (color === 'green' || color === '0' || color === '00' || color.includes('tie')) {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  if (color.includes('player') || color.includes('tiger')) {
    return 'text-sky-700 dark:text-sky-400';
  }
  return 'text-neutral-900 dark:text-white';
}

function getStatusTextClass(status: 'LIVE' | 'STALE' | 'UNAVAILABLE'): string {
  if (status === 'LIVE') return 'text-emerald-700 dark:text-emerald-400';
  if (status === 'STALE') return 'text-amber-700 dark:text-amber-400';
  return 'text-neutral-500 dark:text-neutral-400';
}

function getStatusLabel(status: 'LIVE' | 'STALE' | 'UNAVAILABLE'): string {
  if (status === 'LIVE') return 'Live';
  if (status === 'STALE') return 'Stale Cache';
  return 'Unavailable';
}

export function EGamesDashboard() {
  const [vertical, setVertical] = useState<VerticalFilter>('ALL');
  const [search, setSearch] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [liveData, setLiveData] = useState<EGameLiveResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [records, setRecords] = useState<EGamePeakRecord[]>([]);
  const [recordsFetchedAt, setRecordsFetchedAt] = useState<string | null>(null);
  const [recordsStale, setRecordsStale] = useState(false);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [recordsLoading, setRecordsLoading] = useState(false);

  const [selectedGame, setSelectedGame] = useState<EGameFeed | null>(null);
  const [historyRounds, setHistoryRounds] = useState<EGameRound[]>([]);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [historyFetchedAt, setHistoryFetchedAt] = useState<string | null>(null);
  const [historyStale, setHistoryStale] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchLive = useCallback(
    async (opts?: { force?: boolean; silent?: boolean }) => {
      if (opts?.force) {
        setRefreshing(true);
      } else if (!opts?.silent) {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const params = new URLSearchParams();
        if (vertical !== 'ALL') params.set('vertical', vertical);
        if (opts?.force) params.set('force', '1');
        const qs = params.toString();
        const res = await apiFetch<EGameLiveResponse>(`/api/egames/live${qs ? `?${qs}` : ''}`);
        if (!mountedRef.current) return;
        setLiveData(res);
      } catch (err) {
        if (!mountedRef.current) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to reach E-Games server route.');
      } finally {
        if (!mountedRef.current) return;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [vertical]
  );

  const fetchCrashRecords = useCallback(async (force = false) => {
    setRecordsLoading(true);
    setRecordsError(null);
    try {
      const res = await apiFetch<EGameRecordsResponse>(
        `/api/egames/records${force ? '?force=1' : ''}`
      );
      if (!mountedRef.current) return;
      if (res.ok) {
        setRecords(res.records);
        setRecordsFetchedAt(res.fetchedAt);
        setRecordsStale(res.stale);
        setRecordsError(res.error);
      } else {
        setRecords([]);
        setRecordsFetchedAt(res.fetchedAt);
        setRecordsStale(false);
        setRecordsError(res.error || 'Crash peak records unavailable for current subscription.');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setRecordsError(err instanceof Error ? err.message : 'Failed to load crash peak records.');
    } finally {
      if (mountedRef.current) setRecordsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLive();
  }, [fetchLive]);

  useEffect(() => {
    if (liveData?.configured && (vertical === 'ALL' || vertical === 'crash')) {
      void fetchCrashRecords(false);
    } else if (liveData && !liveData.configured) {
      setRecords([]);
      setRecordsError(null);
    }
  }, [liveData?.configured, vertical, fetchCrashRecords]);

  // Automatic background refresh with visibility pause
  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      void fetchLive({ silent: true });
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [autoRefresh, fetchLive]);

  const openGameHistory = useCallback(async (game: EGameFeed, force = false) => {
    setSelectedGame(game);
    setHistoryLoading(true);
    setHistoryError(null);
    setHistoryRounds([]);
    setHistoryCursor(null);
    setHistoryStale(false);

    try {
      const qs = new URLSearchParams({
        vertical: game.vertical,
        game: game.id,
        limit: '30',
      });
      if (force) qs.set('force', '1');
      const res = await apiFetch<EGameHistoryResponse>(`/api/egames/history?${qs.toString()}`);
      if (!mountedRef.current) return;
      setHistoryRounds(res.rounds);
      setHistoryCursor(res.nextCursor);
      setHistoryFetchedAt(res.fetchedAt);
      setHistoryStale(res.stale);
      setHistoryError(res.ok ? res.error : res.error || 'Historical records unavailable.');
    } catch (err) {
      if (!mountedRef.current) return;
      setHistoryError(err instanceof Error ? err.message : 'Unable to fetch historical rounds.');
    } finally {
      if (mountedRef.current) setHistoryLoading(false);
    }
  }, []);

  const loadMoreHistory = useCallback(async () => {
    if (!selectedGame || !historyCursor || historyLoadingMore) return;
    setHistoryLoadingMore(true);
    try {
      const qs = new URLSearchParams({
        vertical: selectedGame.vertical,
        game: selectedGame.id,
        limit: '30',
        cursor: historyCursor,
      });
      const res = await apiFetch<EGameHistoryResponse>(`/api/egames/history?${qs.toString()}`);
      if (!mountedRef.current) return;
      if (res.ok) {
        setHistoryRounds((prev) => {
          const seen = new Set(prev.map((r) => `${r.roundId}:${r.timestamp ?? ''}`));
          const appended = res.rounds.filter((r) => !seen.has(`${r.roundId}:${r.timestamp ?? ''}`));
          return [...prev, ...appended];
        });
        setHistoryCursor(res.nextCursor);
        setHistoryFetchedAt(res.fetchedAt);
        setHistoryStale((prev) => prev || res.stale);
      } else if (res.error) {
        setHistoryError(res.error);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setHistoryError(err instanceof Error ? err.message : 'Failed to load next page of rounds.');
    } finally {
      if (mountedRef.current) setHistoryLoadingMore(false);
    }
  }, [selectedGame, historyCursor, historyLoadingMore]);

  const gamesById = useMemo(() => {
    const map = new Map<string, EGameFeed>();
    for (const g of liveData?.games ?? []) {
      map.set(g.id, g);
    }
    return map;
  }, [liveData?.games]);

  const normalizedQuery = search.trim().toLowerCase();

  const filteredFeatured = useMemo(() => {
    const list = liveData?.featuredCoverage ?? [];
    if (!normalizedQuery) return list;
    return list.filter(
      (item) =>
        item.name.toLowerCase().includes(normalizedQuery) ||
        item.providerHint.toLowerCase().includes(normalizedQuery) ||
        item.vertical.toLowerCase().includes(normalizedQuery)
    );
  }, [liveData?.featuredCoverage, normalizedQuery]);

  const filteredGames = useMemo(() => {
    const list = liveData?.games ?? [];
    if (!normalizedQuery) return list;
    return list.filter(
      (g) =>
        g.name.toLowerCase().includes(normalizedQuery) ||
        g.provider.toLowerCase().includes(normalizedQuery) ||
        g.verticalLabel.toLowerCase().includes(normalizedQuery) ||
        g.id.toLowerCase().includes(normalizedQuery)
    );
  }, [liveData?.games, normalizedQuery]);

  const connectedVerticalsCount = useMemo(
    () => (liveData?.verticals ?? []).filter((v) => v.status === 'CONNECTED').length,
    [liveData?.verticals]
  );

  const liveGamesCount = useMemo(
    () => (liveData?.games ?? []).filter((g) => g.status === 'LIVE').length,
    [liveData?.games]
  );

  const staleGamesCount = useMemo(
    () => (liveData?.games ?? []).filter((g) => g.status === 'STALE').length,
    [liveData?.games]
  );

  const connectionLabel = !liveData
    ? loading
      ? 'Connecting'
      : 'Disconnected'
    : !liveData.configured
      ? 'API Key Not Configured'
      : liveData.connected
        ? liveData.stale
          ? 'Connected (Partial Stale Cache)'
          : 'Connected'
        : 'Disconnected';

  const connectionToneClass = !liveData || !liveData.configured || !liveData.connected
    ? 'text-[#E41827] dark:text-[#FF5A65]'
    : liveData.stale
      ? 'text-amber-700 dark:text-amber-400'
      : 'text-emerald-700 dark:text-emerald-400';

  return (
    <div className="mx-auto w-full max-w-[1380px] space-y-5">
      {/* Top Header Strip — STRIKEBET Red / Black / White */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E41827]">
              STRIKEBET E-Games Data Center
            </p>
            <h1 className="mt-1 font-display text-3xl font-black tracking-tight text-[#111114] dark:text-white sm:text-4xl">
              Live E-Games &amp; Results Feed
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-600 dark:text-neutral-400">
              <span>Source: GameData365 API</span>
              <span aria-hidden="true">·</span>
              <span className={`font-semibold ${connectionToneClass}`}>{connectionLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Last Sync: {formatAccraTime(liveData?.syncedAt ?? null)}
              </span>
              {autoRefresh && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Auto-sync 15s</span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[210px] flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search Aviator, Roulette, Crazy Time..."
                aria-label="Search E-Games"
                className="h-9 w-full rounded-lg border border-neutral-300 bg-neutral-50 pl-8 pr-3 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-[#E41827] focus:outline-none dark:border-neutral-700 dark:bg-[#0A0A0C] dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={() => setAutoRefresh((prev) => !prev)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-800 transition-colors hover:border-neutral-400 dark:border-neutral-700 dark:bg-[#0A0A0C] dark:text-neutral-200 dark:hover:border-neutral-600"
            >
              {autoRefresh ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-[#E41827]" />
                  <span>Pause Auto</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Resume Auto</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                void fetchLive({ force: true });
                if (liveData?.configured && (vertical === 'ALL' || vertical === 'crash')) {
                  void fetchCrashRecords(true);
                }
              }}
              disabled={refreshing}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E41827] px-3.5 text-xs font-bold text-white transition-colors hover:bg-[#c81320] disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Syncing…' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-neutral-200 bg-neutral-200 dark:border-neutral-800 dark:bg-neutral-800 sm:grid-cols-4">
          <div className="bg-white px-4 py-3 dark:bg-[#0E0E12]">
            <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Active Live Feeds
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
              {loading ? '—' : liveGamesCount}
            </div>
          </div>
          <div className="bg-white px-4 py-3 dark:bg-[#0E0E12]">
            <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Stale / Cached Feeds
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {loading ? '—' : staleGamesCount}
            </div>
          </div>
          <div className="bg-white px-4 py-3 dark:bg-[#0E0E12]">
            <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Connected Verticals
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-neutral-900 dark:text-white">
              {loading ? '—' : `${connectedVerticalsCount} / 7`}
            </div>
          </div>
          <div className="bg-white px-4 py-3 dark:bg-[#0E0E12]">
            <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Featured Games Ready
            </div>
            <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#E41827] dark:text-[#FF5A65]">
              {loading
                ? '—'
                : `${(liveData?.featuredCoverage ?? []).filter((f) => f.available).length} / ${(liveData?.featuredCoverage ?? []).length || 9}`}
            </div>
          </div>
        </div>

        {/* Vertical Filter Bar */}
        <div
          role="tablist"
          aria-label="Filter E-Games by category"
          className="mt-4 flex items-center gap-1.5 overflow-x-auto pb-1"
        >
          {VERTICAL_TABS.map((tab) => {
            const active = vertical === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setVertical(tab.id)}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#E41827] text-white'
                    : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-[#1B1B22] dark:text-neutral-300 dark:hover:bg-[#24242E]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Truthful Connection / Stale / Error Notices */}
      {loadError && (
        <div className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E41827]" />
          <div>
            <p className="font-bold">Unable to load E-Games feed</p>
            <p className="mt-0.5">{loadError}</p>
          </div>
        </div>
      )}

      {!loading && liveData && !liveData.configured && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div>
            <p className="font-bold">GameData365 API Key Required for Live Data</p>
            <p className="mt-0.5">
              STRIKEBET never generates simulated multipliers or fake casino outcomes. Configure{' '}
              <code className="font-mono font-semibold">GAMEDATA365_API_KEY</code> in server
              environment variables to stream verified live rounds, multipliers, and historical
              records from <span className="font-mono">https://api.gamedata365.com</span>.
            </p>
          </div>
        </div>
      )}

      {!loading && liveData && liveData.configured && liveData.error && (
        <div className="flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#E41827]" />
          <div>
            <p className="font-bold">GameData365 Synchronization Notice</p>
            <p className="mt-0.5">{liveData.error}</p>
          </div>
        </div>
      )}

      {!loading && liveData && liveData.stale && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p>
            <strong>Stale Data Warning:</strong> One or more feeds are showing previously cached
            snapshots because upstream synchronization is delayed or rate-limited. Live updates will
            resume automatically.
          </p>
        </div>
      )}

      {/* Core Featured E-Games Matrix (All 9 Requested Titles) */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-200 pb-3 dark:border-neutral-800">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#111114] dark:text-white">
              Core Supported E-Games
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Aviator, Lucky Jet, JetX, Roulette, Baccarat, Dragon Tiger, Sic Bo, Blackjack, and
              Crazy Time
            </p>
          </div>
          <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
            Real-time API outcomes only
          </span>
        </div>

        {loading ? (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 9 }).map((_, idx) => (
              <div
                key={idx}
                className="h-36 animate-pulse rounded-xl border border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-[#18181F]"
              />
            ))}
          </div>
        ) : filteredFeatured.length === 0 ? (
          <p className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
            No featured E-Games match your current filter.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredFeatured.map((item: EGameFeaturedCoverage) => {
              const matchedFeed = item.matchedGameId ? gamesById.get(item.matchedGameId) : null;
              return (
                <div
                  key={item.key}
                  className="flex flex-col justify-between rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-[#0E0E12]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-bold text-neutral-900 dark:text-white">
                          {matchedFeed?.name ?? item.name}
                        </h3>
                        <p className="mt-0.5 truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                          {matchedFeed?.provider ?? item.providerHint} ·{' '}
                          {matchedFeed?.verticalLabel ?? item.vertical}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-mono text-[11px] font-bold uppercase ${getStatusTextClass(
                          item.status
                        )}`}
                      >
                        {getStatusLabel(item.status)}
                      </span>
                    </div>

                    {matchedFeed && matchedFeed.latestResult ? (
                      <div className="mt-3 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                        <div className="flex items-baseline justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                              Latest Result
                            </div>
                            <div className="mt-0.5 font-mono text-2xl font-black tabular-nums text-[#E41827] dark:text-[#FF5A65]">
                              {matchedFeed.latestResult}
                            </div>
                          </div>
                          {matchedFeed.latestMultiplier !== null &&
                            matchedFeed.vertical !== 'crash' && (
                              <div className="text-right">
                                <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-500">
                                  Multiplier
                                </div>
                                <div className="mt-0.5 font-mono text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                                  {formatMultiplier(matchedFeed.latestMultiplier)}
                                </div>
                              </div>
                            )}
                        </div>

                        {matchedFeed.recentRounds.length > 0 && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px]">
                            <span className="text-neutral-500">Recent:</span>
                            {matchedFeed.recentRounds.slice(0, 6).map((r, rIdx) => (
                              <span
                                key={`${r.roundId}-${rIdx}`}
                                className={`font-mono font-bold tabular-nums ${getRoundAccentClass(r)}`}
                              >
                                {r.result}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="mt-3 border-t border-neutral-200 pt-3 text-[11px] leading-relaxed text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                        {item.reason || 'Feed currently unavailable from GameData365.'}
                      </p>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-neutral-200 pt-2.5 text-[11px] dark:border-neutral-800">
                    <span className="font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                      {matchedFeed?.latestTimestamp
                        ? formatAccraTime(matchedFeed.latestTimestamp)
                        : 'No live round'}
                    </span>
                    {matchedFeed ? (
                      <button
                        type="button"
                        onClick={() => void openGameHistory(matchedFeed)}
                        className="inline-flex items-center gap-1 font-semibold text-[#E41827] hover:underline dark:text-[#FF5A65]"
                      >
                        <History className="h-3.5 w-3.5" />
                        <span>View History</span>
                      </button>
                    ) : (
                      <span className="text-neutral-400 dark:text-neutral-500">
                        Awaiting Feed
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* All Subscription Feeds Table (Live Multipliers, Results & Timestamps) */}
      <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-200 pb-3 dark:border-neutral-800">
          <div>
            <h2 className="font-display text-2xl font-bold text-[#111114] dark:text-white">
              Live Subscription Tables &amp; Games
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              All active feeds returned by your GameData365 subscription for the selected category
            </p>
          </div>
          <span className="font-mono text-xs font-semibold tabular-nums text-neutral-600 dark:text-neutral-300">
            {filteredGames.length} {filteredGames.length === 1 ? 'feed' : 'feeds'}
          </span>
        </div>

        {loading ? (
          <div className="mt-4 space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded-lg bg-neutral-100 dark:bg-[#18181F]"
              />
            ))}
          </div>
        ) : filteredGames.length === 0 ? (
          <div className="py-10 text-center text-xs text-neutral-500 dark:text-neutral-400">
            {liveData?.configured
              ? 'No live tables or games matched this filter from your active GameData365 subscription.'
              : 'Connect GAMEDATA365_API_KEY on the server to populate live subscription tables and round feeds.'}
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-neutral-200 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                  <th className="py-2.5 pr-3">Game / Table</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Latest Result</th>
                  <th className="py-2.5 px-3">Recent Sequence</th>
                  <th className="py-2.5 px-3 text-right">24h Rounds</th>
                  <th className="py-2.5 px-3 text-right">Updated</th>
                  <th className="py-2.5 pl-3 text-right">Records</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {filteredGames.map((game) => (
                  <tr
                    key={`${game.vertical}-${game.id}`}
                    className="transition-colors hover:bg-neutral-50 dark:hover:bg-[#18181F]"
                  >
                    <td className="py-3 pr-3">
                      <div className="font-semibold text-neutral-900 dark:text-white">
                        {game.name}
                      </div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {game.provider} · <span className="font-mono">{game.id}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-neutral-700 dark:text-neutral-300">
                      {game.verticalLabel}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`font-mono text-[11px] font-bold uppercase ${getStatusTextClass(
                          game.status
                        )}`}
                      >
                        {getStatusLabel(game.status)}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-mono text-sm font-black tabular-nums text-[#E41827] dark:text-[#FF5A65]">
                        {game.latestResult ?? '—'}
                      </div>
                      {game.latestMultiplier !== null && game.vertical !== 'crash' && (
                        <div className="font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatMultiplier(game.latestMultiplier)}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {game.recentRounds.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] font-semibold tabular-nums">
                          {game.recentRounds.slice(0, 6).map((r, idx) => (
                            <span
                              key={`${r.roundId}-${idx}`}
                              className={getRoundAccentClass(r)}
                            >
                              {r.result}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-neutral-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                      {game.rounds24h !== null ? game.rounds24h.toLocaleString('en-US') : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
                      {formatAccraTime(game.latestTimestamp)}
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <button
                        type="button"
                        onClick={() => void openGameHistory(game)}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-neutral-300 px-2.5 text-[11px] font-semibold text-neutral-800 hover:border-[#E41827] hover:text-[#E41827] dark:border-neutral-700 dark:text-neutral-200 dark:hover:border-[#E41827] dark:hover:text-[#FF5A65]"
                      >
                        <History className="h-3 w-3" />
                        <span>History</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Crash Peak Records Section (/v1/crash/records) */}
      {(vertical === 'ALL' || vertical === 'crash') && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-neutral-200 pb-3 dark:border-neutral-800">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-[#E41827]" />
              <div>
                <h2 className="font-display text-2xl font-bold text-[#111114] dark:text-white">
                  Crash Peak Multipliers
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Verified record multipliers from GameData365 <span className="font-mono">/v1/crash/records</span>
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400">
              {recordsStale && (
                <span className="font-semibold text-amber-700 dark:text-amber-400">
                  Stale Cache
                </span>
              )}
              {recordsFetchedAt && (
                <span className="font-mono tabular-nums">
                  Synced {formatAccraTime(recordsFetchedAt)}
                </span>
              )}
            </div>
          </div>

          {recordsLoading ? (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-xl bg-neutral-100 dark:bg-[#18181F]"
                />
              ))}
            </div>
          ) : records.length > 0 ? (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {records.slice(0, 8).map((rec, idx) => (
                <div
                  key={`${rec.gameId}-${rec.timeframe}-${idx}`}
                  className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-4 dark:border-neutral-800 dark:bg-[#0E0E12]"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                    <span className="truncate font-semibold text-neutral-800 dark:text-neutral-200">
                      {rec.gameName}
                    </span>
                    <span className="shrink-0 font-mono uppercase">{rec.timeframe}</span>
                  </div>
                  <div className="mt-2 font-mono text-2xl font-black tabular-nums text-[#E41827] dark:text-[#FF5A65]">
                    {rec.multiplier !== null ? formatMultiplier(rec.multiplier) : rec.result}
                  </div>
                  <div className="mt-1 font-mono text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
                    {formatAccraDateTime(rec.timestamp)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-6 text-xs text-neutral-500 dark:text-neutral-400">
              {!liveData?.configured
                ? 'Crash peak multiplier records will appear here once GAMEDATA365_API_KEY is configured.'
                : recordsError || 'No crash peak records returned by your current subscription.'}
            </p>
          )}
        </section>
      )}

      {/* Historical Records Modal / Drawer */}
      {selectedGame && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="egame-history-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-6"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedGame(null);
          }}
        >
          <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl dark:border-neutral-800 dark:bg-[#121216]">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-neutral-200 px-5 py-4 dark:border-neutral-800">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#E41827]">
                  Historical Round Log · {selectedGame.verticalLabel}
                </p>
                <h3
                  id="egame-history-title"
                  className="mt-0.5 font-display text-2xl font-bold text-neutral-900 dark:text-white"
                >
                  {selectedGame.name}
                </h3>
                <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  {selectedGame.provider} · ID: <span className="font-mono">{selectedGame.id}</span>
                  {historyFetchedAt ? ` · Fetched ${formatAccraTime(historyFetchedAt)}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void openGameHistory(selectedGame, true)}
                  disabled={historyLoading}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-neutral-300 px-3 text-xs font-semibold text-neutral-800 hover:border-[#E41827] dark:border-neutral-700 dark:text-neutral-200"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedGame(null)}
                  aria-label="Close historical records"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-neutral-300 text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {historyStale && (
                <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  Showing cached historical records while upstream synchronization recovers.
                </div>
              )}

              {historyError && (
                <div className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
                  {historyError}
                </div>
              )}

              {historyLoading ? (
                <div className="space-y-2 py-4">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-9 animate-pulse rounded-md bg-neutral-100 dark:bg-[#1A1A22]"
                    />
                  ))}
                </div>
              ) : historyRounds.length === 0 ? (
                <p className="py-10 text-center text-xs text-neutral-500 dark:text-neutral-400">
                  No historical rounds were returned for this game by your current subscription.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                        <th className="py-2 pr-3">Round ID</th>
                        <th className="py-2 px-3">Result</th>
                        <th className="py-2 px-3">Multiplier</th>
                        <th className="py-2 px-3">Details</th>
                        <th className="py-2 pl-3 text-right">Timestamp (GMT)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {historyRounds.map((round, idx) => (
                        <tr key={`${round.roundId}-${idx}`}>
                          <td className="py-2.5 pr-3 font-mono text-[11px] text-neutral-600 dark:text-neutral-400">
                            {round.roundId}
                          </td>
                          <td
                            className={`py-2.5 px-3 font-mono text-sm font-bold tabular-nums ${getRoundAccentClass(
                              round
                            )}`}
                          >
                            {round.result}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                            {formatMultiplier(round.multiplier)}
                          </td>
                          <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400">
                            {round.details || '—'}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono text-[11px] tabular-nums text-neutral-500 dark:text-neutral-400">
                            {formatAccraDateTime(round.timestamp)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-between gap-3 border-t border-neutral-200 px-5 py-3 text-xs dark:border-neutral-800">
              <span className="font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                Showing {historyRounds.length} verified rounds
              </span>
              {historyCursor && (
                <button
                  type="button"
                  onClick={() => void loadMoreHistory()}
                  disabled={historyLoadingMore}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#E41827] px-3.5 text-xs font-bold text-white hover:bg-[#c81320] disabled:opacity-60"
                >
                  {historyLoadingMore ? 'Loading…' : 'Load Older Rounds'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
