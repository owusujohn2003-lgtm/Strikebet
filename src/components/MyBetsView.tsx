import { useEffect, useState } from 'react';
import {
  Download,
  Copy,
  Share2,
  Search,
  Lock,
  Clock,
  CheckCircle2,
  AlertCircle,
  Upload,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import {
  downloadReceiptPng,
  formatBookingShareText,
  formatGhanaDateTime,
  receiptFromBet,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import type {
  BetHistoryRecord,
  BetRecord,
  BookingCodeRecord,
  SlipSelection,
  UserProfile,
  Wallet,
} from '../types';

export type MyBetsTab = 'OPEN' | 'HISTORY' | 'BOOKINGS';

interface MyBetsViewProps {
  user: UserProfile | null;
  onRequireAuth: () => void;
  onWalletUpdated: (wallet: Wallet) => void;
  onLoadSelections?: (selections: SlipSelection[]) => void;
  initialTab?: MyBetsTab;
}

export function MyBetsView({
  user,
  onRequireAuth,
  onWalletUpdated,
  onLoadSelections,
  initialTab = 'OPEN',
}: MyBetsViewProps) {
  const [tab, setTab] = useState<MyBetsTab>(initialTab);
  const [historyFilter, setHistoryFilter] = useState<'ALL' | 'WON' | 'LOST' | 'CANCELLED' | 'VOID'>('ALL');
  const [openBets, setOpenBets] = useState<BetRecord[]>([]);
  const [historyItems, setHistoryItems] = useState<BetHistoryRecord[]>([]);
  const [bookings, setBookings] = useState<BookingCodeRecord[]>([]);
  const [cashoutSupported, setCashoutSupported] = useState(false);
  const [cashoutNotice, setCashoutNotice] = useState(
    'Cash Out is unavailable until an authorized live sportsbook cash-out provider is connected.'
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [codeQuery, setCodeQuery] = useState('');
  const [lookupResult, setLookupResult] = useState<BookingCodeRecord | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  async function loadAll() {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [openRes, histRes, bookRes] = await Promise.all([
        apiFetch<{
          bets: BetRecord[];
          cashoutSupported?: boolean;
          cashoutNotice?: string;
        }>('/api/bets/my?scope=OPEN'),
        apiFetch<{ history: BetHistoryRecord[] }>('/api/bets/history'),
        apiFetch<{ bookings: BookingCodeRecord[] }>('/api/bookings/my'),
      ]);
      setOpenBets(openRes.bets);
      setCashoutSupported(Boolean(openRes.cashoutSupported));
      if (openRes.cashoutNotice) setCashoutNotice(openRes.cashoutNotice);
      setHistoryItems(histRes.history);
      setBookings(bookRes.bookings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load bets and bookings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, [user]);

  async function cancelBet(betId: string) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ bet: BetRecord; wallet: Wallet }>(`/api/bets/${betId}/cancel`, {
        method: 'POST',
      });
      onWalletUpdated(res.wallet);
      setNotice(`Bet ${res.bet.reference} cancelled and stake refunded to your wallet.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel bet.');
    }
  }

  async function handleLookupCode() {
    const clean = codeQuery.trim().toUpperCase();
    if (!clean) {
      setError('Enter a STRIKEBET booking code (e.g. SB-XXXXXXXX).');
      return;
    }
    setLookupLoading(true);
    setError(null);
    setNotice(null);
    setLookupResult(null);
    try {
      const res = await apiFetch<{ booking: BookingCodeRecord }>(
        `/api/bookings/${encodeURIComponent(clean)}`
      );
      setLookupResult(res.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Booking code not found.');
    } finally {
      setLookupLoading(false);
    }
  }

  function loadBookingIntoSlip(booking: BookingCodeRecord) {
    if (!onLoadSelections) return;
    const available = booking.selections.filter((s) => s.available !== false);
    if (available.length === 0) {
      setError('All matches on this booking code are closed or unavailable.');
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
    onLoadSelections(mapped);
    setNotice(
      available.length < booking.selections.length
        ? `Loaded ${available.length} of ${booking.selections.length} available selections from ${booking.code}.`
        : `Loaded ${mapped.length} selections from booking code ${booking.code} into your Bet Slip.`
    );
  }

  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`Copied ${label} (${text}).`);
    } catch {
      setError('Clipboard copy is unavailable in this browser.');
    }
  }

  async function shareReceipt(text: string, code: string) {
    try {
      if (navigator.share) {
        await navigator.share({ title: `STRIKEBET ${code}`, text });
        return;
      }
      await navigator.clipboard.writeText(text);
      setNotice('Share text copied — paste into WhatsApp or Telegram.');
    } catch {
      // user cancelled share
    }
  }

  async function saveBetImage(bet: BetRecord) {
    setSavingId(bet.id);
    try {
      const name = await downloadReceiptPng(receiptFromBet(bet));
      setNotice(`Saved ${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create receipt image.');
    } finally {
      setSavingId(null);
    }
  }

  async function saveBookingImage(booking: BookingCodeRecord) {
    setSavingId(booking.id);
    try {
      const name = await downloadReceiptPng(receiptFromBooking(booking));
      setNotice(`Saved ${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create receipt image.');
    } finally {
      setSavingId(null);
    }
  }

  const filteredHistory =
    historyFilter === 'ALL'
      ? historyItems
      : historyItems.filter((h) => h.outcome === historyFilter);

  if (!user) {
    return (
      <div className="space-y-4">
        <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center dark:border-neutral-800 dark:bg-[#121216]">
          <h1 className="font-display text-2xl font-bold text-neutral-900 dark:text-white">
            Open Bets, History &amp; Booking Codes
          </h1>
          <p className="mt-2 text-sm text-neutral-500 dark:text-neutral-400">
            Sign in to view your open bets, settled bet history, and saved booking codes.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="mt-4 h-10 rounded-lg bg-[#E41827] px-6 text-xs font-bold text-white hover:bg-[#C81220]"
          >
            Sign In
          </button>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-5 dark:border-neutral-800 dark:bg-[#121216]">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-white">Retrieve a Booking Code</h2>
          <p className="mt-1 text-xs text-neutral-500">
            Enter a booking code to inspect its selections and load them onto your slip.
          </p>
          <div className="mt-3 flex gap-2">
            <input
              type="text"
              value={codeQuery}
              onChange={(e) => setCodeQuery(e.target.value.toUpperCase())}
              placeholder="e.g. SB-K9W4M2RP"
              className="h-10 flex-1 rounded-lg border border-neutral-300 bg-white px-3 font-mono text-sm uppercase outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#191C22] dark:text-white"
            />
            <button
              type="button"
              disabled={lookupLoading}
              onClick={() => void handleLookupCode()}
              className="h-10 rounded-lg bg-[#0B0D10] px-4 text-xs font-bold text-white hover:bg-neutral-800 disabled:opacity-50"
            >
              {lookupLoading ? 'Loading...' : 'Find Code'}
            </button>
          </div>
          {error && <p className="mt-2 text-xs text-[#E41827]">{error}</p>}
          {lookupResult && (
            <div className="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs dark:border-neutral-800 dark:bg-[#191C22]">
              <div className="flex items-center justify-between font-bold">
                <span className="font-mono">{lookupResult.code}</span>
                <span>{lookupResult.selections.length} legs · Odds {lookupResult.combinedOdds.toFixed(2)}</span>
              </div>
              {onLoadSelections && (
                <button
                  type="button"
                  onClick={() => loadBookingIntoSlip(lookupResult)}
                  className="mt-2.5 h-8 rounded-md bg-[#E41827] px-3 text-[11px] font-bold text-white"
                >
                  Load to Bet Slip
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Page Header & Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-neutral-200 pb-4 dark:border-neutral-800">
        <div>
          <h1 className="font-display text-3xl font-bold text-neutral-900 dark:text-white">
            {tab === 'OPEN' ? 'Open Bets' : tab === 'HISTORY' ? 'Bet History' : 'Saved Bookings'}
          </h1>
          <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
            Account-scoped records with unique booking codes, references, and ledger tracking
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-neutral-200 bg-neutral-100 p-1 dark:border-neutral-800 dark:bg-[#0B0D10]">
          {(
            [
              ['OPEN', `Open Bets (${openBets.length})`],
              ['HISTORY', `Bet History (${historyItems.length})`],
              ['BOOKINGS', `Bookings (${bookings.length})`],
            ] as Array<[MyBetsTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                tab === id
                  ? 'bg-[#E41827] text-white shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Booking Code Lookup Bar */}
      <div className="rounded-xl border border-neutral-200 bg-white p-3.5 dark:border-neutral-800 dark:bg-[#121216]">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
            <input
              type="text"
              value={codeQuery}
              onChange={(e) => setCodeQuery(e.target.value.toUpperCase())}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleLookupCode();
              }}
              placeholder="Retrieve saved booking by code (e.g. SB-K9W4M2RP)"
              className="h-9 w-full rounded-lg border border-neutral-300 bg-neutral-50 pl-9 pr-3 font-mono text-xs uppercase outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#191C22] dark:text-white"
            />
          </div>
          <button
            type="button"
            disabled={lookupLoading}
            onClick={() => void handleLookupCode()}
            className="h-9 shrink-0 rounded-lg bg-[#0B0D10] px-4 text-xs font-bold text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-[#E41827] dark:hover:bg-[#C81220]"
          >
            {lookupLoading ? 'Searching...' : 'Load Booking Code'}
          </button>
        </div>

        {lookupResult && (
          <div className="mt-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs dark:border-neutral-700 dark:bg-[#191C22]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-black text-neutral-900 dark:text-white">
                  {lookupResult.code}
                </span>
                <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                  {lookupResult.status}
                </span>
              </div>
              <div className="font-mono text-[11px] font-semibold">
                {lookupResult.selections.length} legs · Odds {lookupResult.combinedOdds.toFixed(2)}
              </div>
            </div>
            <div className="mt-2 space-y-1">
              {lookupResult.selections.map((s, idx) => (
                <div key={`${s.fixtureId}-${idx}`} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate">
                    <span className="font-semibold">{s.matchLabel}</span> — {s.marketLabel}: {s.selectionLabel}
                  </span>
                  <span className="shrink-0 font-mono font-bold">
                    {s.available === false ? 'Closed' : (s.currentOdds ?? s.oddsTaken).toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {onLoadSelections && (
                <button
                  type="button"
                  onClick={() => loadBookingIntoSlip(lookupResult)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#E41827] px-3 text-[11px] font-bold text-white hover:bg-[#C81220]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Load to Slip
                </button>
              )}
              <button
                type="button"
                onClick={() => void saveBookingImage(lookupResult)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 text-[11px] font-bold text-neutral-800 dark:border-neutral-600 dark:bg-[#121216] dark:text-white"
              >
                <Download className="h-3.5 w-3.5" />
                Save Image
              </button>
              <button
                type="button"
                onClick={() => setLookupResult(null)}
                className="h-8 rounded-md px-2 text-[11px] text-neutral-500 hover:text-neutral-800"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && !error && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Honest Cash Out Availability Banner on Open Bets */}
      {tab === 'OPEN' && !cashoutSupported && (
        <div className="flex items-center gap-2.5 rounded-xl border border-neutral-200 bg-neutral-100 px-4 py-2.5 text-xs text-neutral-700 dark:border-neutral-800 dark:bg-[#161920] dark:text-neutral-300">
          <Lock className="h-4 w-4 shrink-0 text-neutral-500" />
          <span>{cashoutNotice}</span>
        </div>
      )}

      {/* History outcome sub-filters */}
      {tab === 'HISTORY' && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {(['ALL', 'WON', 'LOST', 'VOID', 'CANCELLED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setHistoryFilter(st)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                historyFilter === st
                  ? 'bg-[#0B0D10] text-white dark:bg-white dark:text-[#0B0D10]'
                  : 'border border-neutral-200 bg-white text-neutral-600 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-400'
              }`}
            >
              {st === 'ALL' ? 'All Settled' : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-xl bg-neutral-200 dark:bg-[#121216]" />
          ))}
        </div>
      ) : tab === 'OPEN' ? (
        openBets.length === 0 ? (
          <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-400">
            No open unsettled bets right now.
          </div>
        ) : (
          <div className="space-y-3">
            {openBets.map((bet) => (
              <article
                key={bet.id}
                className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B0D10] px-4 py-2.5 text-xs text-white">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold">{bet.reference}</span>
                    {bet.bookingCode && (
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#12C457]">
                        {bet.bookingCode}
                      </span>
                    )}
                    <span className="text-neutral-400">
                      {bet.betType} · {bet.mode}
                    </span>
                  </div>
                  <span className="font-bold text-amber-400">OPEN · {bet.status}</span>
                </div>

                <div className="p-4">
                  <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                    {bet.selections.map((leg, i) => (
                      <div key={i} className="flex items-start justify-between gap-2 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-bold text-neutral-900 dark:text-white">
                            {leg.homeTeam && leg.awayTeam
                              ? `${leg.homeTeam} vs ${leg.awayTeam}`
                              : leg.matchLabel}
                          </div>
                          <div className="mt-0.5 text-neutral-500 dark:text-neutral-400">
                            {leg.marketLabel}: <strong className="text-[#E41827]">{leg.selectionLabel}</strong>
                          </div>
                          {leg.kickoffAt && (
                            <div className="mt-0.5 inline-flex items-center gap-1 text-[10px] text-neutral-400">
                              <Clock className="h-2.5 w-2.5" />
                              {formatGhanaDateTime(leg.kickoffAt)} · {leg.leagueName}
                            </div>
                          )}
                        </div>
                        <span className="shrink-0 rounded bg-neutral-100 px-2 py-1 font-mono font-extrabold tabular-nums text-neutral-900 dark:bg-[#191C22] dark:text-[#12C457]">
                          {leg.oddsTaken.toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-3 text-xs dark:border-neutral-800">
                    <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                      <span>Stake: <strong>{formatGhs(bet.stakeGhs)}</strong></span>
                      <span>Odds: <strong>{bet.combinedOdds.toFixed(2)}</strong></span>
                      <span className="font-extrabold text-[#E41827]">
                        Potential Return: {formatGhs(bet.potentialWinGhs)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled
                        title={cashoutNotice}
                        className="inline-flex h-8 cursor-not-allowed items-center gap-1 rounded-lg border border-neutral-300 bg-neutral-100 px-2.5 text-[11px] font-semibold text-neutral-400 dark:border-neutral-700 dark:bg-neutral-800/60"
                      >
                        <Lock className="h-3 w-3" />
                        Cash Out Unavailable
                      </button>
                      <button
                        type="button"
                        disabled={savingId === bet.id}
                        onClick={() => void saveBetImage(bet)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-neutral-300 px-2.5 text-[11px] font-semibold text-neutral-700 hover:border-[#0B0D10] dark:border-neutral-700 dark:text-neutral-200"
                      >
                        <Download className="h-3 w-3" />
                        Receipt
                      </button>
                      <button
                        type="button"
                        onClick={() => void cancelBet(bet.id)}
                        className="h-8 rounded-lg border border-red-300 px-2.5 text-[11px] font-semibold text-[#E41827] hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/30"
                      >
                        Cancel &amp; Refund
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )
      ) : tab === 'HISTORY' ? (
        filteredHistory.length === 0 ? (
          <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-400">
            No {historyFilter === 'ALL' ? 'settled' : historyFilter.toLowerCase()} bets found yet.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredHistory.map((item) => (
              <article
                key={item.id}
                className="rounded-xl border border-neutral-200 bg-white p-4 dark:border-neutral-800 dark:bg-[#121216]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 pb-2.5 text-xs dark:border-neutral-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-neutral-900 dark:text-white">
                      {item.reference}
                    </span>
                    {item.bookingCode && (
                      <span className="font-mono text-[10px] font-semibold text-neutral-500">
                        Code {item.bookingCode}
                      </span>
                    )}
                    <span className="text-neutral-400">·</span>
                    <span className="text-neutral-500">{formatGhanaDateTime(item.settledAt)}</span>
                  </div>
                  <span
                    className={`rounded px-2 py-0.5 text-[11px] font-black uppercase ${
                      item.outcome === 'WON'
                        ? 'bg-emerald-100 text-[#0D9737] dark:bg-emerald-950/50 dark:text-emerald-400'
                        : item.outcome === 'LOST'
                          ? 'bg-red-100 text-[#E41827] dark:bg-red-950/50 dark:text-red-400'
                          : 'bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300'
                    }`}
                  >
                    {item.outcome}
                  </span>
                </div>

                <div className="divide-y divide-neutral-100 py-2 dark:divide-neutral-800/70">
                  {item.selections.map((leg, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                      <div className="min-w-0 truncate">
                        <span className="font-semibold text-neutral-900 dark:text-white">
                          {leg.matchLabel}
                        </span>
                        <span className="ml-2 text-neutral-500 dark:text-neutral-400">
                          {leg.marketLabel}: {leg.selectionLabel}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono font-semibold tabular-nums text-neutral-700 dark:text-neutral-200">
                        {leg.oddsTaken.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-2.5 text-xs font-mono tabular-nums dark:border-neutral-800">
                  <span>Stake: {formatGhs(item.stakeGhs)}</span>
                  <span>Odds: {item.combinedOdds.toFixed(2)}</span>
                  <span
                    className={`font-extrabold ${
                      item.outcome === 'WON' ? 'text-[#0D9737]' : 'text-neutral-900 dark:text-white'
                    }`}
                  >
                    Final Return: {formatGhs(item.finalReturnGhs)}
                  </span>
                </div>
              </article>
            ))}
          </div>
        )
      ) : bookings.length === 0 ? (
        <div className="rounded-xl border border-neutral-200 bg-white p-10 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:bg-[#121216] dark:text-neutral-400">
          No saved booking codes yet. Build a slip and tap <strong>Generate Booking Code</strong>.
        </div>
      ) : (
        <div className="space-y-3">
          {bookings.map((bk) => (
            <article
              key={bk.id}
              className="overflow-hidden rounded-xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121216]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 bg-neutral-50 px-4 py-2.5 text-xs dark:border-neutral-800 dark:bg-[#0B0D10]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-black tracking-wide text-neutral-900 dark:text-white">
                    {bk.code}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      bk.status === 'ACCEPTED'
                        ? 'bg-[#0D9737] text-white'
                        : 'bg-[#E41827] text-white'
                    }`}
                  >
                    {bk.status}
                  </span>
                  <span className="text-neutral-500">{formatGhanaDateTime(bk.createdAt)}</span>
                </div>
                <span className="font-mono text-xs font-bold">
                  {bk.selections.length} legs · Odds {bk.combinedOdds.toFixed(2)}
                </span>
              </div>

              <div className="p-4">
                <div className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                  {bk.selections.map((leg, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-neutral-900 dark:text-white">
                          {leg.matchLabel}
                        </div>
                        <div className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                          {leg.marketLabel}: {leg.selectionLabel}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono font-bold tabular-nums text-[#E41827]">
                        {leg.oddsTaken.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 pt-3 text-xs dark:border-neutral-800">
                  <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
                    <span>Stake: {formatGhs(bk.stakeGhs)}</span>
                    <span className="font-bold text-[#E41827]">
                      Return: {formatGhs(bk.potentialReturnGhs)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onLoadSelections && (
                      <button
                        type="button"
                        onClick={() => loadBookingIntoSlip(bk)}
                        className="inline-flex h-8 items-center gap-1 rounded-md bg-[#E41827] px-2.5 text-[11px] font-bold text-white hover:bg-[#C81220]"
                      >
                        <Upload className="h-3 w-3" />
                        Load
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingId === bk.id}
                      onClick={() => void saveBookingImage(bk)}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-neutral-300 px-2.5 text-[11px] font-semibold dark:border-neutral-700"
                    >
                      <Download className="h-3 w-3" />
                      Image
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText(bk.code, 'booking code')}
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-neutral-300 px-2.5 text-[11px] font-semibold dark:border-neutral-700"
                    >
                      <Copy className="h-3 w-3" />
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void shareReceipt(formatBookingShareText(receiptFromBooking(bk)), bk.code)
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-md border border-neutral-300 px-2.5 text-[11px] font-semibold dark:border-neutral-700"
                    >
                      <Share2 className="h-3 w-3" />
                      Share
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
