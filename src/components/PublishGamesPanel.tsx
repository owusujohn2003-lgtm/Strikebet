import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  PlusCircle,
  RefreshCw,
  Search,
  Trash2,
  Trophy,
} from 'lucide-react';
import { apiFetch, formatGhs, invalidateApiCache } from '../lib/api';
import type { AdminPublishedGame, Fixture } from '../types';

const QUICK_LEAGUES = [
  { name: 'Ghana Premier League', country: 'Ghana' },
  { name: 'Premier League', country: 'England' },
  { name: 'UEFA Champions League', country: 'Europe' },
  { name: 'La Liga', country: 'Spain' },
  { name: 'STRIKEBET Special', country: 'Ghana' },
];

function defaultKickoffInput(): string {
  const d = new Date(Date.now() + 60 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface GameDraftEdit {
  status: Fixture['status'];
  homeScore: string;
  awayScore: string;
  minute: string;
}

export function PublishGamesPanel() {
  const [games, setGames] = useState<AdminPublishedGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Form state
  const [leagueName, setLeagueName] = useState('Ghana Premier League');
  const [leagueCountry, setLeagueCountry] = useState('Ghana');
  const [homeTeamName, setHomeTeamName] = useState('');
  const [awayTeamName, setAwayTeamName] = useState('');
  const [kickoffAt, setKickoffAt] = useState(defaultKickoffInput);
  const [status, setStatus] = useState<'UPCOMING' | 'LIVE'>('UPCOMING');
  const [venue, setVenue] = useState('Accra Sports Stadium');
  const [homeOdds, setHomeOdds] = useState('1.95');
  const [drawOdds, setDrawOdds] = useState('3.30');
  const [awayOdds, setAwayOdds] = useState('3.60');
  const [over25Odds, setOver25Odds] = useState('1.85');
  const [under25Odds, setUnder25Odds] = useState('1.92');
  const [bttsYesOdds, setBttsYesOdds] = useState('1.78');
  const [bttsNoOdds, setBttsNoOdds] = useState('1.98');

  const [edits, setEdits] = useState<Record<string, GameDraftEdit>>({});

  async function loadGames() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ games: AdminPublishedGame[] }>('/api/admin/published-games');
      const list = res.games ?? [];
      setGames(list);
      setEdits((prev) => {
        const next: Record<string, GameDraftEdit> = { ...prev };
        for (const g of list) {
          next[g.id] = {
            status: g.status,
            homeScore: String(g.homeScore),
            awayScore: String(g.awayScore),
            minute: String(g.minute),
          };
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load published games.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadGames();
  }, []);

  function clearSportsbookCaches() {
    invalidateApiCache('/api/fixtures');
    invalidateApiCache('/api/sportsbook/fixtures');
    invalidateApiCache('/api/live');
    invalidateApiCache('/api/bookings/recommended');
  }

  async function handlePublish(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const isoKickoff = kickoffAt ? new Date(kickoffAt).toISOString() : new Date(Date.now() + 3600_000).toISOString();
      const res = await apiFetch<{ game: AdminPublishedGame }>('/api/admin/published-games', {
        method: 'POST',
        body: JSON.stringify({
          leagueName: leagueName.trim(),
          leagueCountry: leagueCountry.trim() || 'Ghana',
          homeTeamName: homeTeamName.trim(),
          awayTeamName: awayTeamName.trim(),
          kickoffAt: isoKickoff,
          status,
          venue: venue.trim() || 'STRIKEBET Arena',
          popular: true,
          homeOdds: Number(homeOdds),
          drawOdds: Number(drawOdds),
          awayOdds: Number(awayOdds),
          over25Odds: over25Odds.trim() ? Number(over25Odds) : undefined,
          under25Odds: under25Odds.trim() ? Number(under25Odds) : undefined,
          bttsYesOdds: bttsYesOdds.trim() ? Number(bttsYesOdds) : undefined,
          bttsNoOdds: bttsNoOdds.trim() ? Number(bttsNoOdds) : undefined,
        }),
      });
      clearSportsbookCaches();
      setNotice(
        `Published "${res.game.homeTeamName} vs ${res.game.awayTeamName}" (${res.game.leagueName}). It is now live on STRIKEBET for users to search, book, and stake!`
      );
      setHomeTeamName('');
      setAwayTeamName('');
      setKickoffAt(defaultKickoffInput());
      await loadGames();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to publish game.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateResult(gameId: string) {
    const draft = edits[gameId];
    if (!draft) return;
    setSavingId(gameId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        game: AdminPublishedGame;
        settledBetsCount: number;
        wonBetsCount: number;
        lostBetsCount: number;
        totalCreditedGhs: number;
      }>(`/api/admin/published-games/${encodeURIComponent(gameId)}/result`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: draft.status,
          homeScore: Number(draft.homeScore) || 0,
          awayScore: Number(draft.awayScore) || 0,
          minute: Number(draft.minute) || 0,
        }),
      });
      clearSportsbookCaches();
      if (res.game.status === 'FT') {
        setNotice(
          res.settledBetsCount > 0
            ? `Match finished (${res.game.homeScore}-${res.game.awayScore}). Auto-settled ${res.settledBetsCount} bet(s): ${res.wonBetsCount} won (${formatGhs(res.totalCreditedGhs)} credited immediately to winners' wallets), ${res.lostBetsCount} lost.`
            : `Match marked Full-Time (${res.game.homeScore}-${res.game.awayScore}) and saved.`
        );
      } else {
        setNotice(
          `Updated ${res.game.homeTeamName} ${res.game.homeScore}-${res.game.awayScore} ${res.game.awayTeamName} (${res.game.status}).`
        );
      }
      await loadGames();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update game result.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleDelete(gameId: string) {
    setDeletingId(gameId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/admin/published-games/${encodeURIComponent(gameId)}`, {
        method: 'DELETE',
      });
      clearSportsbookCaches();
      setNotice('Published game removed from the website.');
      await loadGames();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete published game.');
    } finally {
      setDeletingId(null);
    }
  }

  const filteredGames = games.filter((g) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      g.homeTeamName.toLowerCase().includes(q) ||
      g.awayTeamName.toLowerCase().includes(q) ||
      g.leagueName.toLowerCase().includes(q) ||
      (g.publishedByEmail ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold text-neutral-900 dark:text-white">
            Publish Football Games
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
            Both Main Admin and Sub-Admins can publish matches here. Published games appear immediately across STRIKEBET search, home, live, booking codes, and betting slips. Setting Full-Time (FT) automatically pays out all winning bets immediately.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadGames()}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-semibold text-neutral-700 hover:border-red-500 dark:border-neutral-700 dark:bg-[#121216] dark:text-neutral-200"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      )}

      {/* Publish New Match Form */}
      <form
        onSubmit={handlePublish}
        className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5 dark:border-neutral-800 dark:bg-[#121216]"
      >
        <div className="mb-3 flex items-center gap-2">
          <PlusCircle className="h-4 w-4 text-red-600" />
          <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
            Create &amp; Publish New Match
          </h3>
        </div>

        {/* Quick competition presets */}
        <div className="mb-4 flex flex-wrap gap-1.5">
          {QUICK_LEAGUES.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => {
                setLeagueName(preset.name);
                setLeagueCountry(preset.country);
              }}
              className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                leagueName === preset.name
                  ? 'border-red-600 bg-red-600 text-white'
                  : 'border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-red-400 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300'
              }`}
            >
              {preset.name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
              League / Competition
            </span>
            <input
              type="text"
              required
              value={leagueName}
              onChange={(e) => setLeagueName(e.target.value)}
              placeholder="e.g. Ghana Premier League"
              className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
              Country / Region
            </span>
            <input
              type="text"
              value={leagueCountry}
              onChange={(e) => setLeagueCountry(e.target.value)}
              placeholder="Ghana"
              className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
              Home Team *
            </span>
            <input
              type="text"
              required
              value={homeTeamName}
              onChange={(e) => setHomeTeamName(e.target.value)}
              placeholder="e.g. Hearts of Oak"
              className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
              Away Team *
            </span>
            <input
              type="text"
              required
              value={awayTeamName}
              onChange={(e) => setAwayTeamName(e.target.value)}
              placeholder="e.g. Asante Kotoko"
              className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
              Kickoff Date &amp; Time
            </span>
            <input
              type="datetime-local"
              required
              value={kickoffAt}
              onChange={(e) => setKickoffAt(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
            />
          </label>

          <label className="block">
            <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
              Initial Status
            </span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'UPCOMING' | 'LIVE')}
              className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
            >
              <option value="UPCOMING">Upcoming (Pre-Match)</option>
              <option value="LIVE">Live Now (In-Play)</option>
            </select>
          </label>

          <label className="block sm:col-span-2">
            <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
              Venue / Stadium
            </span>
            <input
              type="text"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="Accra Sports Stadium"
              className="mt-1 h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 text-xs text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
            />
          </label>
        </div>

        {/* Odds Grid */}
        <div className="mt-4 border-t border-neutral-200 pt-4 dark:border-neutral-800">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500">
            Match Odds (1X2 Required · Over/Under &amp; GG/NG Optional)
          </p>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-7">
            {[
              ['Home (1) *', homeOdds, setHomeOdds, true],
              ['Draw (X) *', drawOdds, setDrawOdds, true],
              ['Away (2) *', awayOdds, setAwayOdds, true],
              ['Over 2.5', over25Odds, setOver25Odds, false],
              ['Under 2.5', under25Odds, setUnder25Odds, false],
              ['GG (Yes)', bttsYesOdds, setBttsYesOdds, false],
              ['NG (No)', bttsNoOdds, setBttsNoOdds, false],
            ].map(([label, val, setter, req]) => (
              <label key={label as string} className="block">
                <span className="text-[10px] font-semibold text-neutral-500">
                  {label as string}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="1.02"
                  max="500"
                  required={Boolean(req)}
                  value={val as string}
                  onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 font-mono text-xs font-bold tabular-nums text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={submitting}
            className="flex h-10 items-center gap-2 rounded-lg bg-red-600 px-5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-red-700 disabled:opacity-60"
          >
            <PlusCircle className="h-4 w-4" />
            {submitting ? 'Publishing...' : 'Publish Game to Website'}
          </button>
        </div>
      </form>

      {/* Published Games List + Live Score & Instant Auto-Settlement */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm sm:p-5 dark:border-neutral-800 dark:bg-[#121216]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-500" />
            <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
              Published Games on Website ({games.length})
            </h3>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search team, league, or publisher..."
              className="h-9 w-full rounded-lg border border-neutral-300 bg-white pl-8 pr-3 text-xs text-neutral-900 focus:border-red-600 focus:outline-none dark:border-neutral-700 dark:bg-[#0D0D11] dark:text-white"
            />
          </div>
        </div>

        {loading && games.length === 0 ? (
          <div className="py-10 text-center text-xs text-neutral-500">
            Loading published games...
          </div>
        ) : filteredGames.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-300 py-10 text-center text-xs text-neutral-500 dark:border-neutral-700">
            No published games yet. Use the form above to publish a game so players can search, book, and stake on it immediately.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredGames.map((g) => {
              const draft = edits[g.id] ?? {
                status: g.status,
                homeScore: String(g.homeScore),
                awayScore: String(g.awayScore),
                minute: String(g.minute),
              };
              const kickoffText = new Date(g.kickoffAt).toLocaleString('en-GB', {
                timeZone: 'Africa/Accra',
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={g.id}
                  className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 dark:border-neutral-800 dark:bg-[#0D0D11]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-bold text-red-600 dark:text-red-400">
                          {g.leagueName}
                        </span>
                        <span className="text-neutral-400">·</span>
                        <span className="text-neutral-500">{kickoffText} GMT</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            g.status === 'LIVE' || g.status === 'HT'
                              ? 'bg-red-600 text-white'
                              : g.status === 'FT'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-neutral-200 text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200'
                          }`}
                        >
                          {g.status}
                        </span>
                        {g.pendingBetsCount > 0 && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                            {g.pendingBetsCount} active bet{g.pendingBetsCount === 1 ? '' : 's'}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-sm font-bold text-neutral-900 dark:text-white">
                        {g.homeTeamName}{' '}
                        <span className="mx-1 font-mono text-red-600 dark:text-red-400">
                          {g.homeScore} - {g.awayScore}
                        </span>{' '}
                        {g.awayTeamName}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-neutral-500">
                        {g.customOdds && (
                          <span className="font-mono">
                            1: {g.customOdds.home?.toFixed(2) ?? '-'} · X:{' '}
                            {g.customOdds.draw?.toFixed(2) ?? '-'} · 2:{' '}
                            {g.customOdds.away?.toFixed(2) ?? '-'}
                          </span>
                        )}
                        <span>
                          Published by{' '}
                          <strong className="text-neutral-700 dark:text-neutral-300">
                            {g.publishedByEmail || 'Admin'}
                          </strong>{' '}
                          ({g.publishedByRole === 'SUB_ADMIN' ? 'Sub-Admin' : 'Main Admin'})
                        </span>
                      </div>
                    </div>

                    {g.canManage && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(g.id)}
                        disabled={deletingId === g.id}
                        title="Delete published game"
                        className="flex h-8 items-center gap-1 rounded-lg border border-neutral-300 px-2.5 text-[11px] font-semibold text-neutral-600 hover:border-red-500 hover:text-red-600 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                  </div>

                  {/* Inline result & instant payout settlement controls */}
                  {g.canManage && (
                    <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-neutral-200 pt-3 dark:border-neutral-800">
                      <label className="w-20">
                        <span className="block text-[10px] font-semibold text-neutral-500">
                          Home
                        </span>
                        <input
                          type="number"
                          min="0"
                          max="50"
                          value={draft.homeScore}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [g.id]: { ...draft, homeScore: e.target.value },
                            }))
                          }
                          className="mt-0.5 h-8 w-full rounded-md border border-neutral-300 bg-white px-2 font-mono text-xs font-bold dark:border-neutral-700 dark:bg-[#121216]"
                        />
                      </label>
                      <label className="w-20">
                        <span className="block text-[10px] font-semibold text-neutral-500">
                          Away
                        </span>
                        <input
                          type="number"
                          min="0"
                          max="50"
                          value={draft.awayScore}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [g.id]: { ...draft, awayScore: e.target.value },
                            }))
                          }
                          className="mt-0.5 h-8 w-full rounded-md border border-neutral-300 bg-white px-2 font-mono text-xs font-bold dark:border-neutral-700 dark:bg-[#121216]"
                        />
                      </label>
                      <label className="w-20">
                        <span className="block text-[10px] font-semibold text-neutral-500">
                          Min
                        </span>
                        <input
                          type="number"
                          min="0"
                          max="130"
                          value={draft.minute}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [g.id]: { ...draft, minute: e.target.value },
                            }))
                          }
                          className="mt-0.5 h-8 w-full rounded-md border border-neutral-300 bg-white px-2 font-mono text-xs dark:border-neutral-700 dark:bg-[#121216]"
                        />
                      </label>
                      <label className="min-w-[160px] flex-1">
                        <span className="block text-[10px] font-semibold text-neutral-500">
                          Match Status
                        </span>
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            setEdits((prev) => ({
                              ...prev,
                              [g.id]: {
                                ...draft,
                                status: e.target.value as Fixture['status'],
                              },
                            }))
                          }
                          className="mt-0.5 h-8 w-full rounded-md border border-neutral-300 bg-white px-2 text-xs font-semibold dark:border-neutral-700 dark:bg-[#121216]"
                        >
                          <option value="UPCOMING">UPCOMING</option>
                          <option value="LIVE">LIVE</option>
                          <option value="HT">HALF TIME (HT)</option>
                          <option value="FT">FULL TIME (FT — Instant Win Payout)</option>
                          <option value="CANCELLED">CANCELLED (Refund)</option>
                        </select>
                      </label>
                      <button
                        type="button"
                        onClick={() => void handleUpdateResult(g.id)}
                        disabled={savingId === g.id}
                        className="h-8 rounded-md bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {savingId === g.id ? 'Saving...' : 'Save Result & Pay'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
