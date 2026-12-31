import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Filter,
  Loader2,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  ShieldCheck,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, cachedApiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import {
  copyToClipboard,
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
  CashoutOfferQuote,
  MarketKey,
  SlipSelection,
  UserProfile,
  Wallet,
} from '../types';
import { LeagueBadge, TeamCrest } from './TeamCrest';
import { TicketDetailsModal } from './TicketDetailsModal';
import { WonTicketSlip } from './WonTicketSlip';
import { getSystemBetName } from '../lib/systemBets';

export type MyBetsTab =
  | 'OPEN'
  | 'WON'
  | 'LOST'
  | 'VOID'
  | 'CASHED_OUT'
  | 'ALL'
  | 'HISTORY'
  | 'BOOKINGS';
type DateRangePreset = 'ALL' | 'TODAY' | 'YESTERDAY' | '7D' | '30D' | 'CUSTOM';
type BetTypeFilter = 'ALL' | 'SINGLE' | 'MULTIPLE' | 'SYSTEM';
type StatusFilter = 'ALL' | 'PENDING' | 'WON' | 'CASHED_OUT' | 'LOST' | 'VOID';
const PAGE_SIZE = 10;

interface MyBetsViewProps {
  user: UserProfile | null;
  wallet?: Wallet | null;
  onRequireAuth: () => void;
  onOpenRegister?: () => void;
  onWalletUpdated: (wallet: Wallet) => void;
  onCashoutCelebration?: (bet: BetRecord, wallet: Wallet) => void;
  onLoadSelections?: (selections: SlipSelection[]) => void;
  onNavigateHome?: () => void;
  onOpenSupport?: () => void;
  initialTab?: MyBetsTab;
  refreshTrigger?: number;
}

function formatPlainAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return safe.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatTicketKickoff(iso?: string | null): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('day')}/${get('month')}/${get('year')}, ${get('hour')}:${get('minute')}`;
}

function formatCompactKickoff(iso?: string | null): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const now = new Date();
  const fmtDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Accra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeStr = d
    .toLocaleTimeString('en-US', {
      timeZone: 'Africa/Accra',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
    .replace('am', 'AM')
    .replace('pm', 'PM');
  if (fmtDay.format(d) === fmtDay.format(now)) {
    return `Today ${timeStr}`;
  }
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Accra',
    weekday: 'short',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${weekday}, ${month}/${day}, ${timeStr}`;
}

function formatCountdown(remainingSec: number): string {
  const clamped = Math.max(0, Math.floor(remainingSec));
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m`;
  if (hours > 0) return `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  return `${pad(mins)}m ${pad(secs)}s`;
}

function deriveShortCode(name?: string): string {
  if (!name) return 'SB';
  const words = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return words
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase();
  }
  return (words[0] ?? 'SB').slice(0, 3).toUpperCase();
}

type LegTiming =
  | { state: 'LIVE'; label: string; scoreText: string }
  | { state: 'HT'; label: string; scoreText: string }
  | { state: 'FT'; label: string; scoreText: string }
  | { state: 'CANCELLED'; label: string; scoreText: string }
  | { state: 'UPCOMING'; label: string };

function computeLegTiming(leg: BetRecord['selections'][number], nowMs: number): LegTiming {
  const h = Number.isFinite(leg.homeScore) ? (leg.homeScore as number) : 0;
  const a = Number.isFinite(leg.awayScore) ? (leg.awayScore as number) : 0;
  const scoreText = leg.finalScore || `${h} - ${a}`;
  const kickoffMs = leg.kickoffAt ? Date.parse(leg.kickoffAt) : Number.NaN;

  if (leg.matchStatus === 'CANCELLED' || leg.matchStatus === 'POSTPONED') {
    return { state: 'CANCELLED', label: leg.matchStatus, scoreText };
  }
  if (leg.matchStatus === 'FT' || leg.status === 'WON' || leg.status === 'LOST') {
    return { state: 'FT', label: 'FT', scoreText };
  }
  if (leg.matchStatus === 'HT') {
    return { state: 'HT', label: 'HT', scoreText };
  }
  const startedByClock =
    Number.isFinite(kickoffMs) && nowMs >= kickoffMs && nowMs < kickoffMs + 135 * 60_000;
  if (leg.matchStatus === 'LIVE' || startedByClock) {
    let min = typeof leg.liveMinute === 'number' && leg.liveMinute > 0 ? leg.liveMinute : 1;
    if (leg.fixtureUpdatedAt && typeof leg.liveMinute === 'number' && leg.liveMinute > 0) {
      const updatedMs = Date.parse(leg.fixtureUpdatedAt);
      if (Number.isFinite(updatedMs)) {
        const driftMin = Math.max(0, Math.min(5, Math.floor((nowMs - updatedMs) / 60_000)));
        min = Math.min(95, leg.liveMinute + driftMin);
      }
    } else if (Number.isFinite(kickoffMs) && nowMs >= kickoffMs) {
      min = Math.max(1, Math.min(95, Math.floor((nowMs - kickoffMs) / 60_000) + 1));
    }
    const label = min > 90 ? `90+${min - 90}'` : `${min}'`;
    return { state: 'LIVE', label, scoreText };
  }
  const remainingSec = Number.isFinite(kickoffMs)
    ? Math.max(0, Math.floor((kickoffMs - nowMs) / 1000))
    : 0;
  return {
    state: 'UPCOMING',
    label: Number.isFinite(kickoffMs) ? `Starts in ${formatCountdown(remainingSec)}` : 'Scheduled',
  };
}

function getLegStatusBadge(leg: BetRecord['selections'][number], timing: LegTiming) {
  const effective = (leg.displayStatus || leg.status || 'PENDING').toUpperCase();
  if (effective === 'WON') {
    return {
      label: 'Won',
      className: 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 border border-emerald-600/30',
      icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />,
    };
  }
  if (effective === 'LOST') {
    return {
      label: 'Lost',
      className: 'bg-red-600/15 text-red-700 dark:text-red-400 border border-red-600/30',
      icon: <XCircle className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />,
    };
  }
  if (effective === 'VOID') {
    return {
      label: 'Void',
      className: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border border-slate-500/30',
      icon: <Ban className="h-3.5 w-3.5 text-slate-500" />,
    };
  }
  if (effective === 'RUNNING' || timing.state === 'LIVE' || timing.state === 'HT') {
    return {
      label: 'Running',
      className: 'bg-orange-500/15 text-orange-700 dark:text-orange-400 border border-orange-500/35',
      icon: <span className="h-2 w-2 rounded-full bg-orange-500 animate-pulse" />,
    };
  }
  return {
    label: 'Pending',
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/30',
    icon: <Clock className="h-3.5 w-3.5 text-amber-500" />,
  };
}

function normalizeInitialTab(
  t: MyBetsTab
): 'OPEN' | 'WON' | 'LOST' | 'VOID' | 'CASHED_OUT' | 'ALL' | 'BOOKINGS' {
  if (t === 'HISTORY') return 'ALL';
  return t;
}

export function MyBetsView({
  user,
  wallet,
  onRequireAuth,
  onOpenRegister,
  onWalletUpdated,
  onCashoutCelebration,
  onLoadSelections,
  onNavigateHome,
  onOpenSupport,
  initialTab = 'OPEN',
  refreshTrigger = 0,
}: MyBetsViewProps) {
  const [activeTab, setActiveTab] = useState<
    'OPEN' | 'WON' | 'LOST' | 'VOID' | 'CASHED_OUT' | 'ALL' | 'BOOKINGS'
  >(() => normalizeInitialTab(initialTab));
  const [allBets, setAllBets] = useState<BetRecord[]>([]);
  const [bookings, setBookings] = useState<BookingCodeRecord[]>([]);
  const [recommendedCodes, setRecommendedCodes] = useState<BookingCodeRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [betTypeFilter, setBetTypeFilter] = useState<BetTypeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [selectedDetailBet, setSelectedDetailBet] = useState<BetRecord | null>(null);

  // Expandable tickets state (default open tickets expanded, settled tickets expandable)
  const [expandedTickets, setExpandedTickets] = useState<Record<string, boolean>>({});

  // Two-step server-validated Cash Out state
  const [offerLoadingBetId, setOfferLoadingBetId] = useState<string | null>(null);
  const [activeOffer, setActiveOffer] = useState<CashoutOfferQuote | null>(null);
  const [cashoutMode, setCashoutMode] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [partialAmountInput, setPartialAmountInput] = useState('');
  const [cashoutSubmittingId, setCashoutSubmittingId] = useState<string | null>(null);
  const [offerError, setOfferError] = useState<string | null>(null);

  // Booking code lookup + receipts
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [codeQuery, setCodeQuery] = useState('');
  const [lookupResult, setLookupResult] = useState<BookingCodeRecord | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Clock sync for live match minutes & cash-out offer countdown
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setActiveTab(normalizeInitialTab(initialTab));
  }, [initialTab]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [serverOffsetMs]);

  async function loadAll(silent = false) {
    if (!user) return;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [betsRes, bookRes] = await Promise.all([
        apiFetch<{
          bets: BetRecord[];
          wallet?: Wallet;
          serverTime?: string;
        }>('/api/bets/my'),
        apiFetch<{ bookings: BookingCodeRecord[] }>('/api/bookings/my'),
      ]);
      setAllBets(betsRes.bets ?? []);
      if (betsRes.wallet) onWalletUpdated(betsRes.wallet);
      if (betsRes.serverTime) {
        const srv = Date.parse(betsRes.serverTime);
        if (Number.isFinite(srv)) {
          const offset = srv - Date.now();
          setServerOffsetMs(offset);
          setNowMs(Date.now() + offset);
        }
      }
      setBookings(bookRes.bookings ?? []);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load your bet tickets.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void (async () => {
      try {
        const res = await cachedApiFetch<{ recommended: BookingCodeRecord[] }>(
          '/api/bookings/recommended',
          45_000
        );
        setRecommendedCodes(res.recommended ?? []);
      } catch {
        setRecommendedCodes([]);
      }
    })();
  }, []);

  useEffect(() => {
    void loadAll();
  }, [user, refreshTrigger]);

  // Periodic live sync every 12 seconds while viewing My Bets
  useEffect(() => {
    if (!user) return;
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadAll(true);
      }
    }, 12_000);
    return () => window.clearInterval(poll);
  }, [user]);

  // Dynamic ticket counters for the 6 dashboard tabs + Booking Codes
  const tabCounts = useMemo(
    () => ({
      OPEN: allBets.filter((b) => b.status === 'PENDING').length,
      WON: allBets.filter((b) => b.status === 'WON').length,
      LOST: allBets.filter((b) => b.status === 'LOST').length,
      VOID: allBets.filter((b) => b.status === 'VOID' || b.status === 'CANCELLED').length,
      CASHED_OUT: allBets.filter((b) => b.status === 'CASHED_OUT').length,
      ALL: allBets.length,
      BOOKINGS: bookings.length,
    }),
    [allBets, bookings.length]
  );

  // Reset pagination whenever tab or filters change
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeTab, searchQuery, datePreset, dateFrom, dateTo, betTypeFilter, statusFilter]);

  // Apply tab + search + date + betType + settlement status filters
  const filteredBets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayStartMs = todayStart.getTime();
    const yesterdayStartMs = todayStartMs - 86_400_000;

    return allBets.filter((b) => {
      if (activeTab === 'OPEN' && b.status !== 'PENDING') return false;
      if (activeTab === 'WON' && b.status !== 'WON') return false;
      if (activeTab === 'CASHED_OUT' && b.status !== 'CASHED_OUT') return false;
      if (activeTab === 'LOST' && b.status !== 'LOST') return false;
      if (activeTab === 'VOID' && b.status !== 'VOID' && b.status !== 'CANCELLED') return false;

      if (betTypeFilter !== 'ALL' && b.betType !== betTypeFilter) return false;

      if (statusFilter !== 'ALL') {
        if (statusFilter === 'VOID') {
          if (b.status !== 'VOID' && b.status !== 'CANCELLED') return false;
        } else if (b.status !== statusFilter) {
          return false;
        }
      }

      if (q) {
        const hit =
          b.reference.toLowerCase().includes(q) ||
          b.id.toLowerCase().includes(q) ||
          (b.bookingCode ?? '').toLowerCase().includes(q) ||
          b.selections.some(
            (s) =>
              s.matchLabel.toLowerCase().includes(q) ||
              (s.homeTeam ?? '').toLowerCase().includes(q) ||
              (s.awayTeam ?? '').toLowerCase().includes(q) ||
              s.leagueName.toLowerCase().includes(q)
          );
        if (!hit) return false;
      }

      const createdMs = Date.parse(b.createdAt);
      if (Number.isFinite(createdMs)) {
        if (datePreset === 'TODAY' && createdMs < todayStartMs) return false;
        if (
          datePreset === 'YESTERDAY' &&
          (createdMs < yesterdayStartMs || createdMs >= todayStartMs)
        ) {
          return false;
        }
        if (datePreset === '7D' && createdMs < Date.now() - 7 * 86_400_000) return false;
        if (datePreset === '30D' && createdMs < Date.now() - 30 * 86_400_000) return false;
        if (datePreset === 'CUSTOM') {
          if (dateFrom) {
            const fMs = Date.parse(dateFrom);
            if (Number.isFinite(fMs) && createdMs < fMs) return false;
          }
          if (dateTo) {
            const tMs = Date.parse(dateTo);
            if (Number.isFinite(tMs) && createdMs > tMs + 86_400_000 - 1) return false;
          }
        }
      }

      return true;
    });
  }, [allBets, activeTab, searchQuery, betTypeFilter, statusFilter, datePreset, dateFrom, dateTo]);

  const paginatedBets = useMemo(
    () => filteredBets.slice(0, visibleCount),
    [filteredBets, visibleCount]
  );

  // Separate Open Bets into Live Matches, Pending Settlement, and Upcoming Matches
  const groupedOpenBets = useMemo(() => {
    const live: BetRecord[] = [];
    const pendingSettlement: BetRecord[] = [];
    const upcoming: BetRecord[] = [];

    for (const bet of filteredBets) {
      if (bet.status !== 'PENDING') continue;
      const bucket =
        bet.openBucket ??
        (bet.selections.some((s) => {
          const t = computeLegTiming(s, nowMs);
          return t.state === 'LIVE' || t.state === 'HT';
        })
          ? 'LIVE'
          : bet.selections.every((s) => {
                const t = computeLegTiming(s, nowMs);
                return t.state === 'FT' || t.state === 'CANCELLED';
              })
            ? 'PENDING_SETTLEMENT'
            : 'UPCOMING');

      if (bucket === 'LIVE') live.push(bet);
      else if (bucket === 'PENDING_SETTLEMENT') pendingSettlement.push(bet);
      else upcoming.push(bet);
    }

    return { live, pendingSettlement, upcoming };
  }, [filteredBets, nowMs]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    datePreset !== 'ALL' ||
    betTypeFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  function clearFilters() {
    setSearchQuery('');
    setDatePreset('ALL');
    setDateFrom('');
    setDateTo('');
    setBetTypeFilter('ALL');
    setStatusFilter('ALL');
  }

  function isTicketExpanded(bet: BetRecord): boolean {
    if (expandedTickets[bet.id] !== undefined) return expandedTickets[bet.id];
    // Open bets default expanded so users immediately see live scores & match details
    return bet.status === 'PENDING' || bet.selections.length === 1;
  }

  function toggleTicketExpanded(betId: string, currentlyExpanded: boolean) {
    setExpandedTickets((prev) => ({ ...prev, [betId]: !currentlyExpanded }));
  }

  // Step 1 of Cash Out: Request validated server offer with explicit expiry
  async function openCashoutOffer(bet: BetRecord, mode: 'FULL' | 'PARTIAL') {
    setOfferLoadingBetId(bet.id);
    setOfferError(null);
    setError(null);
    setNotice(null);
    try {
      const offer = await apiFetch<CashoutOfferQuote>(
        `/api/bets/${encodeURIComponent(bet.id)}/cashout-offer`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      if (!offer.available || !offer.offerId) {
        setActiveOffer(null);
        setError(offer.reason || 'Cash Out is currently unavailable for this ticket.');
        void loadAll(true);
        return;
      }
      setActiveOffer(offer);
      setCashoutMode(mode);
      const half = Math.max(0.1, Math.round(offer.maxQuoteGhs * 50) / 100);
      setPartialAmountInput(mode === 'PARTIAL' ? half.toFixed(2) : offer.maxQuoteGhs.toFixed(2));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live Cash Out offer.');
    } finally {
      setOfferLoadingBetId(null);
    }
  }

  // Step 2 of Cash Out: Confirm and execute validated offer on server
  async function confirmCashout(bet: BetRecord) {
    if (!activeOffer || activeOffer.betId !== bet.id) return;
    const expiresRemaining = Math.ceil((Date.parse(activeOffer.expiresAt) - nowMs) / 1000);
    if (expiresRemaining <= 0) {
      setOfferError('This offer has expired. Tap Refresh Offer to get the latest live price.');
      return;
    }

    const amountToUse =
      cashoutMode === 'PARTIAL' ? Number(partialAmountInput) : activeOffer.maxQuoteGhs;
    if (!Number.isFinite(amountToUse) || amountToUse < 0.1 || amountToUse > activeOffer.maxQuoteGhs + 0.005) {
      setOfferError(`Enter an amount between GH₵ 0.10 and GH₵ ${formatPlainAmount(activeOffer.maxQuoteGhs)}.`);
      return;
    }

    setCashoutSubmittingId(bet.id);
    setOfferError(null);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        bet: BetRecord;
        wallet: Wallet;
        cashoutAmountGhs: number;
        isPartialCashout: boolean;
        historyEntry?: BetHistoryRecord | null;
      }>(`/api/bets/${encodeURIComponent(bet.id)}/cashout`, {
        method: 'POST',
        body: JSON.stringify({
          offerId: activeOffer.offerId,
          idempotencyKey: createIdempotencyKey(`co_${bet.id}`),
          amountGhs: Number(amountToUse.toFixed(2)),
          isPartial: cashoutMode === 'PARTIAL',
        }),
      });

      onWalletUpdated(res.wallet);
      setActiveOffer(null);
      setAllBets((prev) => prev.map((b) => (b.id === bet.id ? res.bet : b)));
      setNotice(
        res.isPartialCashout
          ? `Partial Cash Out confirmed! ${formatGhs(res.cashoutAmountGhs)} credited to your wallet.`
          : `Cash Out confirmed! ${formatGhs(res.cashoutAmountGhs)} credited to your wallet.`
      );
      onCashoutCelebration?.(res.bet, res.wallet);
      void loadAll(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete Cash Out.';
      setOfferError(msg);
    } finally {
      setCashoutSubmittingId(null);
    }
  }

  function handleRebet(bet: BetRecord) {
    if (!onLoadSelections) return;
    const mapped: SlipSelection[] = bet.selections.map((s) => ({
      fixtureId: s.fixtureId,
      matchLabel: s.matchLabel,
      homeTeam: s.homeTeam,
      awayTeam: s.awayTeam,
      leagueName: s.leagueName,
      kickoffAt: s.kickoffAt,
      matchStatus: s.matchStatus,
      marketKey: s.marketKey as MarketKey,
      marketLabel: s.marketLabel,
      selectionKey: s.selectionKey,
      selectionLabel: s.selectionLabel,
      odds: s.oddsTaken,
      source: s.oddsSource === 'EXTERNAL_PROVIDER' ? 'EXTERNAL_PROVIDER' : 'INDEPENDENT_ENGINE',
    }));
    onLoadSelections(mapped);
    setNotice(`Loaded ${mapped.length} selection${mapped.length === 1 ? '' : 's'} into your Betslip.`);
  }

  async function copyText(text: string, label: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedCode(text);
      setNotice(`Copied ${label} (${text}).`);
      window.setTimeout(() => setCopiedCode((prev) => (prev === text ? null : prev)), 2000);
    }
  }

  async function shareTicket(bet: BetRecord) {
    const codeLabel = bet.bookingCode || bet.reference;
    const text = formatBookingShareText(receiptFromBet(bet));
    try {
      if (navigator.share) {
        await navigator.share({ title: `STRIKEBET ${codeLabel}`, text });
        return;
      }
      await copyText(text, `ticket ${codeLabel}`);
    } catch {
      // dismissed
    }
  }

  async function saveBetImage(bet: BetRecord) {
    setSavingId(bet.id);
    try {
      const name = await downloadReceiptPng(receiptFromBet(bet));
      setNotice(`Downloaded ${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate receipt image.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleLookupCode() {
    const clean = codeQuery.replace(/\s+/g, '').trim().toUpperCase();
    if (!clean) {
      setError('Enter a 7-character STRIKEBET booking code.');
      return;
    }
    setLookupLoading(true);
    setError(null);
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
    onLoadSelections(
      available.map((s) => ({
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
      }))
    );
    setNotice(`Added ${available.length} selections from ${booking.code} to Betslip.`);
  }

  // Render a single unified, color-coded sportsbook ticket card
  function renderTicketCard(bet: BetRecord) {
    const expanded = isTicketExpanded(bet);
    const isWon = bet.status === 'WON';
    const isCashedOut = bet.status === 'CASHED_OUT';
    const isLost = bet.status === 'LOST';
    const isVoid = bet.status === 'VOID' || bet.status === 'CANCELLED';
    const isOpen = bet.status === 'PENDING';

    if (isWon) {
      return (
        <div key={bet.id} className="space-y-1.5">
          <WonTicketSlip
            bet={bet}
            showTopHeader
            onBack={() => setActiveTab('OPEN')}
            onNavigateHome={onNavigateHome}
            onOpenSupport={onOpenSupport}
            onShowOff={(b) => void shareTicket(b)}
            onBetAgain={onLoadSelections ? handleRebet : undefined}
            onCopyText={(text, label) => void copyText(text, label)}
            copiedCode={copiedCode}
          />
          <div className="flex justify-end px-1">
            <button
              type="button"
              onClick={() => setSelectedDetailBet(bet)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600/40 bg-emerald-600/10 px-3 py-1.5 text-xs font-extrabold text-emerald-700 hover:bg-emerald-600/20 dark:text-emerald-300"
            >
              <ReceiptText className="h-3.5 w-3.5" />
              <span>View Full Ticket &amp; Ledger Details</span>
            </button>
          </div>
        </div>
      );
    }

    const actualPayout =
      bet.actualPayoutGhs !== undefined
        ? bet.actualPayoutGhs
        : isCashedOut
          ? (bet.cashedOutAmountGhs ?? 0)
          : isVoid
            ? bet.stakeGhs
            : 0;
    const profit =
      bet.profitGhs !== undefined ? bet.profitGhs : Number((actualPayout - bet.stakeGhs).toFixed(2));

    // Ticket theme styling (Gold Cashed Out, Red Lost, Grey Void, Orange-accented Open)
    const cardChrome = isCashedOut
      ? 'border-amber-500/50 bg-white dark:bg-[#17150F] ring-1 ring-amber-500/20'
      : isLost
        ? 'border-red-600/35 bg-white dark:bg-[#161112] ring-1 ring-red-500/10'
        : isVoid
          ? 'border-slate-400/50 bg-slate-50/70 dark:bg-[#15171B] dark:border-slate-700'
          : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#121317]';

    const headerBar = isCashedOut
      ? 'bg-gradient-to-r from-amber-500 to-yellow-500 text-[#111317]'
      : isLost
        ? 'bg-[#C81E2B] text-white'
        : isVoid
          ? 'bg-slate-600 text-white'
          : 'bg-[#14151A] text-white border-b border-orange-500/30';

    const statusLabel = isCashedOut
      ? bet.isPartialCashout
        ? 'PARTIAL CASH OUT'
        : 'CASHED OUT'
      : isLost
        ? 'LOST'
        : isVoid
          ? 'VOID'
          : bet.openBucket === 'LIVE'
            ? 'LIVE · RUNNING'
            : bet.openBucket === 'PENDING_SETTLEMENT'
              ? 'PENDING SETTLEMENT'
              : 'OPEN · PENDING';

    const betTypeHeading =
      bet.betType === 'SYSTEM'
        ? `System · ${getSystemBetName(bet.systemType)}${
            bet.combinationCount ? ` (${bet.combinationCount} Bets)` : ''
          }`
        : bet.betType === 'SINGLE'
          ? 'Single Bet'
          : `Multiple (${bet.selections.length} Selections)`;

    const hasAdjustedOdds =
      typeof bet.originalCombinedOdds === 'number' &&
      Math.abs(bet.originalCombinedOdds - bet.combinedOdds) > 0.005;

    const hasOfferOpen = activeOffer && activeOffer.betId === bet.id;
    const offerSecondsLeft = hasOfferOpen
      ? Math.max(0, Math.ceil((Date.parse(activeOffer.expiresAt) - nowMs) / 1000))
      : 0;
    const offerExpired = hasOfferOpen && offerSecondsLeft <= 0;

    const wonLegsCount = bet.selections.filter((s) => s.status === 'WON').length;
    const voidLegsCount = bet.selections.filter((s) => s.status === 'VOID').length;

    return (
      <article
        key={bet.id}
        className={`overflow-hidden rounded-xl border shadow-sm transition-shadow hover:shadow-md ${cardChrome}`}
      >
        {/* Top Ticket Status Header Bar (Clickable to open full Ticket Details) */}
        <div className={`flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 ${headerBar}`}>
          <button
            type="button"
            onClick={() => setSelectedDetailBet(bet)}
            className="flex min-w-0 items-center gap-2.5 text-left hover:opacity-90"
          >
            {isCashedOut ? (
              <Trophy className="h-4 w-4 shrink-0 text-[#111317]" />
            ) : isLost ? (
              <XCircle className="h-4 w-4 shrink-0 text-red-100" />
            ) : isVoid ? (
              <Ban className="h-4 w-4 shrink-0 text-slate-200" />
            ) : (
              <ReceiptText className="h-4 w-4 shrink-0 text-orange-400" />
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-black tracking-wide uppercase">
                  {statusLabel}
                </span>
                <span className="opacity-40">·</span>
                <span className="text-[12.5px] font-bold">
                  {betTypeHeading}
                </span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-2 text-[11.5px] font-mono">
            <button
              type="button"
              onClick={() => void copyText(bet.reference, 'ticket ID')}
              title="Copy Ticket ID"
              className="inline-flex items-center gap-1 rounded bg-black/25 px-2 py-0.5 font-bold text-white/95 hover:bg-black/40"
            >
              <span>#{bet.reference}</span>
              {copiedCode === bet.reference ? (
                <Check className="h-3 w-3 text-emerald-300" />
              ) : (
                <Copy className="h-3 w-3 opacity-80" />
              )}
            </button>
            {bet.bookingCode && (
              <button
                type="button"
                onClick={() => void copyText(bet.bookingCode!, 'booking code')}
                title="Copy Booking Code"
                className="hidden sm:inline-flex items-center gap-1 rounded bg-white/15 px-2 py-0.5 font-bold text-white hover:bg-white/25"
              >
                <span>Code: {bet.bookingCode}</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-header metadata row: Placed Date/Time + Quick Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200/80 bg-neutral-50/70 px-4 py-2 text-[11.5px] text-neutral-600 dark:border-neutral-800 dark:bg-black/20 dark:text-neutral-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Placed:{' '}
              <strong className="font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
                {formatGhanaDateTime(bet.createdAt)}
              </strong>
            </span>
            {bet.settledAt && (
              <span>
                Settled:{' '}
                <strong className="font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums">
                  {formatGhanaDateTime(bet.settledAt)}
                </strong>
              </span>
            )}
            {isOpen && bet.selections.length > 1 && (wonLegsCount > 0 || voidLegsCount > 0) && (
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {wonLegsCount}/{bet.selections.length} Won
                {voidLegsCount > 0 ? ` · ${voidLegsCount} Void` : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedDetailBet(bet)}
              className="inline-flex items-center gap-1 rounded bg-[#E41827]/10 px-2.5 py-1 font-extrabold text-[#E41827] hover:bg-[#E41827]/20"
            >
              <ReceiptText className="h-3.5 w-3.5" />
              <span>Ticket Details</span>
            </button>
            {onLoadSelections && (
              <button
                type="button"
                onClick={() => handleRebet(bet)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 font-semibold text-neutral-700 hover:bg-neutral-200/70 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[#E41827]" />
                <span>Rebet</span>
              </button>
            )}
            <button
              type="button"
              disabled={savingId === bet.id}
              onClick={() => void saveBetImage(bet)}
              className="inline-flex items-center gap-1 rounded px-2 py-1 font-semibold text-neutral-700 hover:bg-neutral-200/70 dark:text-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Slip</span>
            </button>
            <button
              type="button"
              onClick={() => void shareTicket(bet)}
              className="inline-flex items-center gap-1 rounded px-2 py-1 font-semibold text-neutral-700 hover:bg-neutral-200/70 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Share</span>
            </button>
          </div>
        </div>

        {/* Void Reason Banner (for Void / Cancelled tickets) */}
        {isVoid && (
          <div className="flex items-start gap-2.5 border-b border-slate-300/80 bg-slate-200/60 px-4 py-2.5 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" />
            <div>
              <span className="font-bold">Void Reason: </span>
              <span>
                {bet.voidReason || 'Match cancelled/postponed or market push — stake returned.'}
              </span>
            </div>
          </div>
        )}

        {/* Expandable Selections List */}
        <div className="px-4 py-3">
          {/* Compact summary when collapsed */}
          {!expanded ? (
            <button
              type="button"
              onClick={() => toggleTicketExpanded(bet.id, expanded)}
              className="flex w-full items-center justify-between gap-3 rounded-lg bg-neutral-50 px-3 py-2.5 text-left transition-colors hover:bg-neutral-100 dark:bg-neutral-900/70 dark:hover:bg-neutral-800/80"
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-neutral-900 dark:text-white">
                  {bet.selections[0]?.matchLabel || 'Match Selection'}
                  {bet.selections.length > 1
                    ? ` + ${bet.selections.length - 1} more match${bet.selections.length > 2 ? 'es' : ''}`
                    : ''}
                </div>
                <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                  {bet.selections[0]?.marketLabel} · {bet.selections[0]?.selectionLabel} @{' '}
                  {bet.selections[0]?.oddsTaken.toFixed(2)}
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-[#E41827]">
                <span>Details</span>
                <ChevronDown className="h-4 w-4" />
              </span>
            </button>
          ) : (
            <div className="divide-y divide-neutral-200/80 dark:divide-neutral-800">
              {bet.selections.map((leg, idx) => {
                const timing = computeLegTiming(leg, nowMs);
                const badge = getLegStatusBadge(leg, timing);
                const homeName = leg.homeTeam || leg.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i)[0] || 'Home';
                const awayName = leg.awayTeam || leg.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i)[1] || 'Away';

                const isLosingLegOnLostMulti =
                  isLost && bet.selections.length > 1 && leg.status === 'LOST';

                return (
                  <div
                    key={`${leg.fixtureId}-${idx}`}
                    className={`${idx > 0 ? 'pt-3.5 mt-3.5' : ''} ${
                      isLosingLegOnLostMulti
                        ? 'rounded-lg border border-red-400/50 bg-red-50/70 p-2.5 dark:border-red-800/60 dark:bg-red-950/30'
                        : ''
                    }`}
                  >
                    {/* Competition + Kickoff + Independent Leg Status */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 text-neutral-500 dark:text-neutral-400">
                        <span className="font-bold uppercase tracking-wide text-neutral-700 dark:text-neutral-300">
                          {leg.leagueName}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">{formatTicketKickoff(leg.kickoffAt)}</span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isLosingLegOnLostMulti && (
                          <span className="inline-flex items-center rounded bg-[#C81E2B] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-white">
                            Caused Loss
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wide ${badge.className}`}
                        >
                          {badge.icon}
                          <span>{badge.label}</span>
                        </span>
                      </div>
                    </div>

                    {/* Teams with Logos + Live Score / Match Minute */}
                    <div className="mt-2 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <TeamCrest
                            name={homeName}
                            shortName={deriveShortCode(homeName)}
                            primaryColor={leg.homePrimaryColor || '#E41827'}
                            secondaryColor={leg.homeSecondaryColor || '#111827'}
                            logoUrl={leg.homeTeamLogo}
                            size={22}
                          />
                          <span className="truncate text-[13.5px] font-bold text-neutral-900 dark:text-white">
                            {homeName}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <TeamCrest
                            name={awayName}
                            shortName={deriveShortCode(awayName)}
                            primaryColor={leg.awayPrimaryColor || '#1F2937'}
                            secondaryColor={leg.awaySecondaryColor || '#9CA3AF'}
                            logoUrl={leg.awayTeamLogo}
                            size={22}
                          />
                          <span className="truncate text-[13.5px] font-bold text-neutral-900 dark:text-white">
                            {awayName}
                          </span>
                        </div>
                      </div>

                      {/* Score / Live Minute / Countdown box */}
                      <div className="shrink-0 text-right">
                        {timing.state === 'LIVE' || timing.state === 'HT' ? (
                          <div className="space-y-1">
                            <div className="inline-flex items-center gap-1.5 rounded bg-[#E41827] px-2 py-0.5 font-mono text-[11px] font-extrabold text-white tabular-nums">
                              <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                              <span>LIVE {timing.label}</span>
                            </div>
                            <div className="font-mono text-base font-black tracking-wider text-neutral-900 dark:text-white tabular-nums">
                              {timing.scoreText}
                            </div>
                          </div>
                        ) : timing.state === 'FT' ? (
                          <div className="space-y-0.5">
                            <div className="text-[10.5px] font-bold uppercase tracking-wider text-neutral-500">
                              Full Time
                            </div>
                            <div className="font-mono text-base font-black tracking-wider text-neutral-900 dark:text-white tabular-nums">
                              {timing.scoreText}
                            </div>
                          </div>
                        ) : timing.state === 'CANCELLED' ? (
                          <span className="inline-flex rounded bg-slate-200 px-2 py-0.5 text-[10.5px] font-bold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {timing.label}
                          </span>
                        ) : (
                          <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 tabular-nums">
                            {timing.label}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Preserved Original Market, Selection & Placement Odds */}
                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200/80 bg-neutral-50 px-3 py-2 dark:border-neutral-800 dark:bg-[#191B22]">
                      <div className="min-w-0">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                          {leg.marketLabel}
                        </div>
                        <div className="text-[13px] font-extrabold text-neutral-900 dark:text-white">
                          {leg.selectionLabel}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">
                          Placed Odds
                        </div>
                        <div className="font-mono text-[14px] font-black tabular-nums text-[#E41827] dark:text-red-400">
                          {leg.oddsTaken.toFixed(2)}
                        </div>
                      </div>
                    </div>

                    {leg.status === 'VOID' && leg.voidReason && (
                      <div className="mt-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Void note: {leg.voidReason}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Collapse / Expand toggle button */}
          <div className="mt-2.5 flex justify-end">
            <button
              type="button"
              onClick={() => toggleTicketExpanded(bet.id, expanded)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
            >
              <span>{expanded ? 'Hide Match Details' : 'Expand Match Details'}</span>
              {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>

        {/* Financial Summary Footer */}
        <div
          className={`border-t px-4 py-3 ${
            isCashedOut
              ? 'border-amber-300/70 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/25'
              : isLost
                ? 'border-red-200 bg-red-50/60 dark:border-red-900/50 dark:bg-red-950/20'
                : isVoid
                  ? 'border-slate-200 bg-slate-100/70 dark:border-slate-800 dark:bg-slate-900/40'
                  : 'border-neutral-200 bg-neutral-50/80 dark:border-neutral-800 dark:bg-[#0E1015]'
          }`}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Stake
              </div>
              <div className="font-mono text-sm font-bold tabular-nums text-neutral-900 dark:text-white">
                GH₵ {formatPlainAmount(bet.stakeGhs)}
              </div>
            </div>

            <div>
              <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                {hasAdjustedOdds ? 'Adjusted Odds' : 'Total Odds'}
              </div>
              <div className="flex items-baseline gap-1.5 font-mono text-sm font-bold tabular-nums text-neutral-900 dark:text-white">
                <span>{bet.combinedOdds.toFixed(2)}</span>
                {hasAdjustedOdds && bet.originalCombinedOdds && (
                  <span className="text-[11px] font-medium text-neutral-400 line-through">
                    {bet.originalCombinedOdds.toFixed(2)}
                  </span>
                )}
              </div>
            </div>

            {isOpen ? (
              <div className="col-span-2 sm:col-span-2 sm:text-right">
                <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  Potential Payout
                </div>
                <div className="font-mono text-base font-black tabular-nums text-emerald-700 dark:text-emerald-400">
                  GH₵ {formatPlainAmount(bet.potentialWinGhs)}
                </div>
              </div>
            ) : isCashedOut ? (
              <>
                <div>
                  <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    Cash-Out Payout
                  </div>
                  <div className="font-mono text-sm font-black tabular-nums text-amber-700 dark:text-amber-300">
                    GH₵ {formatPlainAmount(actualPayout)}
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                    Net Profit
                  </div>
                  <div
                    className={`font-mono text-sm font-black tabular-nums ${
                      profit >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {profit >= 0 ? '+' : ''}GH₵ {formatPlainAmount(profit)}
                  </div>
                </div>
              </>
            ) : isLost ? (
              <div className="col-span-2 sm:col-span-2 sm:text-right">
                <div className="text-[11px] font-medium text-red-700 dark:text-red-400">
                  Payout
                </div>
                <div className="font-mono text-base font-black tabular-nums text-red-700 dark:text-red-400">
                  GH₵ 0.00
                </div>
              </div>
            ) : (
              <div className="col-span-2 sm:col-span-2 sm:text-right">
                <div className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                  Refunded Stake
                </div>
                <div className="font-mono text-base font-black tabular-nums text-slate-800 dark:text-slate-200">
                  GH₵ {formatPlainAmount(actualPayout)}
                </div>
              </div>
            )}
          </div>

          {/* Open Ticket Cash Out Engine Controls */}
          {isOpen && (
            <div className="mt-3.5 border-t border-neutral-200/80 pt-3 dark:border-neutral-800">
              {bet.cashoutAvailable && (bet.cashoutQuoteGhs ?? 0) >= 0.1 ? (
                <>
                  {!hasOfferOpen ? (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <button
                        type="button"
                        disabled={offerLoadingBetId === bet.id}
                        onClick={() => void openCashoutOffer(bet, 'FULL')}
                        className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#0B8A3E] px-4 text-sm font-extrabold text-white transition-colors hover:bg-[#097233] disabled:opacity-60"
                      >
                        {offerLoadingBetId === bet.id ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>Calculating Live Offer...</span>
                          </>
                        ) : (
                          <span>
                            Cash Out GH₵ {formatPlainAmount(bet.cashoutQuoteGhs ?? 0)}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={offerLoadingBetId === bet.id}
                        onClick={() => void openCashoutOffer(bet, 'PARTIAL')}
                        className="min-h-[44px] shrink-0 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-bold text-neutral-800 transition-colors hover:border-[#0B8A3E] hover:text-[#0B8A3E] dark:border-neutral-700 dark:bg-[#16181F] dark:text-neutral-200"
                      >
                        Partial Cash Out
                      </button>
                    </div>
                  ) : (
                    /* Two-Step Validated Cash Out Confirmation Drawer (Gold Theme) */
                    <div className="space-y-3 rounded-xl border border-amber-500/60 bg-amber-50/80 p-3.5 dark:border-amber-600/60 dark:bg-amber-950/30">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-950 dark:text-amber-200">
                          <ShieldCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                          <span>Confirm Server-Validated Cash Out</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`font-mono text-xs font-bold tabular-nums ${
                              offerExpired
                                ? 'text-red-600 dark:text-red-400'
                                : offerSecondsLeft <= 7
                                  ? 'text-orange-600 dark:text-orange-400'
                                  : 'text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {offerExpired ? 'Offer Expired' : `Expires in ${offerSecondsLeft}s`}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveOffer(null);
                              setOfferError(null);
                            }}
                            aria-label="Cancel Cash Out"
                            className="rounded p-1 text-neutral-500 hover:bg-black/5 hover:text-neutral-800 dark:hover:bg-white/10"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {/* Original Stake vs Potential Payout vs Current Cash-Out Offer */}
                      <div className="grid grid-cols-3 gap-2 rounded-lg border border-amber-400/40 bg-white/90 p-2.5 text-center dark:border-amber-700/40 dark:bg-black/35">
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-neutral-500">
                            Original Stake
                          </div>
                          <div className="font-mono text-xs font-black tabular-nums text-neutral-900 dark:text-white">
                            GH₵ {formatPlainAmount(bet.stakeGhs)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-neutral-500">
                            Potential Win
                          </div>
                          <div className="font-mono text-xs font-black tabular-nums text-neutral-900 dark:text-white">
                            GH₵ {formatPlainAmount(bet.potentialWinGhs)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold uppercase text-amber-700 dark:text-amber-400">
                            Cash-Out Value
                          </div>
                          <div className="font-mono text-xs font-black tabular-nums text-amber-600 dark:text-amber-300">
                            GH₵ {formatPlainAmount(activeOffer.maxQuoteGhs)}
                          </div>
                        </div>
                      </div>

                      {/* Mode Switch: Full vs Partial */}
                      <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-white/80 p-1 dark:bg-black/30">
                        <button
                          type="button"
                          onClick={() => {
                            setCashoutMode('FULL');
                            setPartialAmountInput(activeOffer.maxQuoteGhs.toFixed(2));
                          }}
                          className={`h-8 rounded-md text-xs font-bold transition-colors ${
                            cashoutMode === 'FULL'
                              ? 'bg-[#0B8A3E] text-white'
                              : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800'
                          }`}
                        >
                          Full (GH₵ {formatPlainAmount(activeOffer.maxQuoteGhs)})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCashoutMode('PARTIAL');
                            const half = Math.max(0.1, Math.round(activeOffer.maxQuoteGhs * 50) / 100);
                            setPartialAmountInput(half.toFixed(2));
                          }}
                          className={`h-8 rounded-md text-xs font-bold transition-colors ${
                            cashoutMode === 'PARTIAL'
                              ? 'bg-[#0B8A3E] text-white'
                              : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800'
                          }`}
                        >
                          Partial Amount
                        </button>
                      </div>

                      {cashoutMode === 'PARTIAL' && (
                        <div className="space-y-2">
                          <div className="grid grid-cols-4 gap-1.5">
                            {[25, 50, 75, 100].map((pct) => {
                              const val = Math.max(
                                0.1,
                                Math.round(activeOffer.maxQuoteGhs * pct) / 100
                              );
                              return (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => setPartialAmountInput(val.toFixed(2))}
                                  className="h-8 rounded border border-neutral-300 bg-white font-mono text-[11px] font-bold text-neutral-800 hover:border-[#0B8A3E] dark:border-neutral-700 dark:bg-[#14161C] dark:text-neutral-200"
                                >
                                  {pct}%
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="range"
                              min={0.1}
                              max={activeOffer.maxQuoteGhs}
                              step={0.1}
                              value={Math.min(
                                activeOffer.maxQuoteGhs,
                                Math.max(0.1, Number(partialAmountInput) || 0.1)
                              )}
                              onChange={(e) =>
                                setPartialAmountInput(Number(e.target.value).toFixed(2))
                              }
                              className="h-2 flex-1 cursor-pointer accent-[#0B8A3E]"
                            />
                            <div className="relative w-28 shrink-0">
                              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-neutral-500">
                                GH₵
                              </span>
                              <input
                                type="number"
                                min={0.1}
                                max={activeOffer.maxQuoteGhs}
                                step={0.1}
                                value={partialAmountInput}
                                onChange={(e) => setPartialAmountInput(e.target.value)}
                                className="h-9 w-full rounded border border-neutral-300 bg-white pl-10 pr-2 font-mono text-xs font-bold tabular-nums text-neutral-900 dark:border-neutral-700 dark:bg-[#111318] dark:text-white"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {offerError && (
                        <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
                          {offerError}
                        </div>
                      )}

                      <div className="flex flex-col gap-2 sm:flex-row">
                        {offerExpired || offerError ? (
                          <button
                            type="button"
                            disabled={offerLoadingBetId === bet.id}
                            onClick={() => void openCashoutOffer(bet, cashoutMode)}
                            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#E41827] px-4 text-sm font-extrabold text-white hover:bg-[#C81220]"
                          >
                            <RefreshCw className="h-4 w-4" />
                            <span>Refresh Live Offer</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={cashoutSubmittingId === bet.id}
                            onClick={() => void confirmCashout(bet)}
                            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#0B8A3E] px-4 text-sm font-extrabold text-white hover:bg-[#097233] disabled:opacity-60"
                          >
                            {cashoutSubmittingId === bet.id ? (
                              <>
                                <Loader2 className="h-4 w-4 animate-spin" />
                                <span>Processing & Crediting Wallet...</span>
                              </>
                            ) : (
                              <span>
                                Confirm Cash Out GH₵{' '}
                                {formatPlainAmount(
                                  cashoutMode === 'PARTIAL'
                                    ? Number(partialAmountInput) || 0
                                    : activeOffer.maxQuoteGhs
                                )}
                              </span>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setActiveOffer(null);
                            setOfferError(null);
                          }}
                          className="min-h-[44px] rounded-lg border border-neutral-300 bg-white px-4 text-xs font-bold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#14161C] dark:text-neutral-200"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-neutral-100/80 px-3 py-2.5 text-xs text-neutral-600 dark:border-neutral-800 dark:bg-neutral-900/70 dark:text-neutral-400">
                  <span className="font-bold">Cash Out Unavailable</span>
                  <span className="text-right text-[11px]">
                    {bet.cashoutUnavailableReason || 'Market suspended or awaiting official settlement'}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </article>
    );
  }

  // Unauthenticated View
  if (!user) {
    return (
      <section className="mx-auto max-w-3xl space-y-5 py-6">
        <div className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121317]">
          <div className="bg-[#111217] px-6 py-5 text-white">
            <h1 className="font-display text-2xl font-black tracking-tight uppercase">
              STRIKEBET · My Bets
            </h1>
            <p className="mt-1 text-xs text-neutral-300">
              Track open tickets, live scores, verified Cash Out offers, and your complete settlement history.
            </p>
          </div>
          <div className="p-6 text-center space-y-4">
            <ReceiptText className="mx-auto h-10 w-10 text-[#E41827]" />
            <p className="text-sm text-neutral-600 dark:text-neutral-300">
              Sign in to access your personal bet tickets, instant winning payouts, and live Cash Out.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[44px] rounded-lg bg-[#E41827] px-6 text-sm font-extrabold text-white hover:bg-[#C81220]"
              >
                Log In to My Bets
              </button>
              {onOpenRegister && (
                <button
                  type="button"
                  onClick={onOpenRegister}
                  className="min-h-[44px] rounded-lg border border-neutral-300 px-6 text-sm font-bold text-neutral-800 hover:bg-neutral-50 dark:border-neutral-700 dark:text-white dark:hover:bg-neutral-800"
                >
                  Create Account
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl space-y-4 pb-12">
      {/* Header Banner */}
      <div className="overflow-hidden rounded-2xl border border-neutral-800 bg-[#101116] text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#E41827]" />
              <h1 className="font-display text-xl font-black tracking-wide uppercase sm:text-2xl">
                My Bets & Ticket History
              </h1>
            </div>
            <p className="mt-0.5 text-xs text-neutral-400">
              Real-time ticket tracking, automatic settlement, and server-validated Cash Out.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {wallet && (
              <div className="rounded-lg border border-neutral-700/80 bg-black/40 px-3 py-1.5 text-right">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  Wallet Balance
                </div>
                <div className="font-mono text-sm font-black tabular-nums text-emerald-400">
                  GH₵ {formatPlainAmount(wallet.availableBalance)}
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={loading}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 text-xs font-bold text-white hover:border-[#E41827] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Primary 6 Required Dashboard Tabs + Booking Codes Utility Tab with Ticket Counters */}
        <div className="flex overflow-x-auto border-t border-neutral-800 bg-[#171920] px-2">
          {(
            [
              { id: 'OPEN', label: 'Open Bets', count: tabCounts.OPEN },
              { id: 'WON', label: 'Won', count: tabCounts.WON },
              { id: 'LOST', label: 'Lost', count: tabCounts.LOST },
              { id: 'VOID', label: 'Void', count: tabCounts.VOID },
              { id: 'CASHED_OUT', label: 'Cashed Out', count: tabCounts.CASHED_OUT },
              { id: 'ALL', label: 'All Bets', count: tabCounts.ALL },
              { id: 'BOOKINGS', label: 'Booking Codes', count: tabCounts.BOOKINGS },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex min-h-[46px] shrink-0 items-center gap-1.5 border-b-2 px-3.5 text-xs font-extrabold tracking-wide whitespace-nowrap transition-colors sm:px-4 sm:text-[13px] ${
                  active
                    ? 'border-[#E41827] text-white'
                    : 'border-transparent text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded px-1.5 font-mono text-[10.5px] font-black tabular-nums ${
                    active
                      ? item.id === 'CASHED_OUT'
                        ? 'bg-amber-400 text-[#111317]'
                        : item.id === 'WON'
                          ? 'bg-emerald-500 text-white'
                          : 'bg-[#E41827] text-white'
                      : 'bg-white/10 text-neutral-300'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Feedback Banners */}
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs font-semibold text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Booking Codes Tab View (Preserved Existing Feature) */}
      {activeTab === 'BOOKINGS' ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-[#121317]">
            <h2 className="text-sm font-extrabold text-neutral-900 dark:text-white">
              Load a 7-Character Booking Code
            </h2>
            <div className="mt-2.5 flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                <input
                  type="text"
                  value={codeQuery}
                  onChange={(e) => setCodeQuery(e.target.value.toUpperCase())}
                  placeholder="Enter booking code (e.g. K9W4M2R)"
                  className="h-11 w-full rounded-lg border border-neutral-300 bg-white pl-9 pr-3 font-mono text-sm uppercase dark:border-neutral-700 dark:bg-[#0B0C10] dark:text-white"
                />
              </div>
              <button
                type="button"
                disabled={lookupLoading}
                onClick={() => void handleLookupCode()}
                className="min-h-[44px] rounded-lg bg-[#E41827] px-5 text-xs font-extrabold text-white hover:bg-[#C81220] disabled:opacity-50"
              >
                {lookupLoading ? 'Checking...' : 'Load Code'}
              </button>
            </div>
            {lookupResult && (
              <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-50/50 p-3.5 dark:bg-emerald-950/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-sm font-black">{lookupResult.code}</span>
                    <span className="ml-2 text-xs text-neutral-500">
                      {lookupResult.selections.length} legs · Odds {lookupResult.combinedOdds.toFixed(2)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadBookingIntoSlip(lookupResult)}
                    className="rounded-lg bg-[#0B8A3E] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#097233]"
                  >
                    Add to Betslip
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Saved Booking Codes + Recommended */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {[...bookings, ...recommendedCodes.filter((r) => !bookings.some((b) => b.code === r.code))].map(
              (card) => (
                <article
                  key={card.id}
                  className="overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-[#121317]"
                >
                  <div className="flex items-center justify-between bg-[#14151A] px-4 py-2.5 text-white">
                    <button
                      type="button"
                      onClick={() => void copyText(card.code, 'booking code')}
                      className="inline-flex items-center gap-1.5 font-mono text-sm font-black hover:text-emerald-400"
                    >
                      <span>{card.code}</span>
                      <Copy className="h-3.5 w-3.5 opacity-75" />
                    </button>
                    <div className="text-xs font-mono font-bold tabular-nums text-neutral-200">
                      {card.selections.length} Folds · @{card.combinedOdds.toFixed(2)}
                    </div>
                  </div>
                  <div className="max-h-52 divide-y divide-neutral-100 overflow-y-auto px-4 py-2 dark:divide-neutral-800">
                    {card.selections.map((leg, i) => (
                      <div key={`${leg.fixtureId}-${i}`} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2">
                          <LeagueBadge
                            code={leg.leagueBadgeCode || leg.leagueName.slice(0, 3).toUpperCase()}
                            name={leg.leagueName}
                            accentColor={leg.leagueAccentColor || '#E41827'}
                            logoUrl={leg.leagueLogoUrl}
                          />
                          <div className="min-w-0">
                            <div className="truncate font-bold text-neutral-900 dark:text-white">
                              {leg.selectionLabel} @{(leg.currentOdds ?? leg.oddsTaken).toFixed(2)}
                            </div>
                            <div className="truncate text-[11px] text-neutral-500">
                              {leg.matchLabel} · {leg.marketLabel}
                            </div>
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] text-neutral-400 tabular-nums">
                          {formatCompactKickoff(leg.kickoffAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between border-t border-neutral-200 bg-neutral-50 px-4 py-2.5 dark:border-neutral-800 dark:bg-black/20">
                    <button
                      type="button"
                      onClick={() => void downloadReceiptPng(receiptFromBooking(card))}
                      className="inline-flex items-center gap-1 text-xs font-bold text-neutral-600 hover:text-neutral-900 dark:text-neutral-300"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Slip</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => loadBookingIntoSlip(card)}
                      className="rounded-lg bg-[#0B8A3E] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#097233]"
                    >
                      Add to Betslip
                    </button>
                  </div>
                </article>
              )
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Filter Bar: Ticket Search, Date Range, Bet Type, Settlement Status */}
          <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-sm dark:border-neutral-800 dark:bg-[#121317]">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search by Ticket ID, booking code, team, or competition..."
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white pl-9 pr-3 text-xs text-neutral-900 outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#0A0B0F] dark:text-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFiltersExpanded((v) => !v)}
                  className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-bold transition-colors ${
                    filtersExpanded || hasActiveFilters
                      ? 'border-[#E41827] bg-[#E41827]/10 text-[#E41827]'
                      : 'border-neutral-300 bg-white text-neutral-700 dark:border-neutral-700 dark:bg-[#0A0B0F] dark:text-neutral-200'
                  }`}
                >
                  <Filter className="h-3.5 w-3.5" />
                  <span>Filters</span>
                </button>

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="h-10 rounded-lg px-2.5 text-xs font-bold text-neutral-500 hover:text-[#E41827]"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {filtersExpanded && (
              <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-neutral-200 pt-3 sm:grid-cols-3 dark:border-neutral-800">
                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-neutral-500">
                    <Calendar className="h-3 w-3" />
                    <span>Date Range</span>
                  </label>
                  <select
                    value={datePreset}
                    onChange={(e) => setDatePreset(e.target.value as DateRangePreset)}
                    className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-medium dark:border-neutral-700 dark:bg-[#0A0B0F] dark:text-white"
                  >
                    <option value="ALL">All Dates</option>
                    <option value="TODAY">Today</option>
                    <option value="YESTERDAY">Yesterday</option>
                    <option value="7D">Last 7 Days</option>
                    <option value="30D">Last 30 Days</option>
                    <option value="CUSTOM">Custom Range</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-neutral-500">
                    Bet Type
                  </label>
                  <select
                    value={betTypeFilter}
                    onChange={(e) => setBetTypeFilter(e.target.value as BetTypeFilter)}
                    className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-medium dark:border-neutral-700 dark:bg-[#0A0B0F] dark:text-white"
                  >
                    <option value="ALL">All Bet Types</option>
                    <option value="SINGLE">Single Bets</option>
                    <option value="MULTIPLE">Multiple / Accumulators</option>
                    <option value="SYSTEM">System Bets</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-neutral-500">
                    Settlement Status
                  </label>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                    className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs font-medium dark:border-neutral-700 dark:bg-[#0A0B0F] dark:text-white"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="PENDING">Open / Unsettled</option>
                    <option value="WON">Won</option>
                    <option value="CASHED_OUT">Cashed Out</option>
                    <option value="LOST">Lost</option>
                    <option value="VOID">Void / Cancelled</option>
                  </select>
                </div>

                {datePreset === 'CUSTOM' && (
                  <div className="grid grid-cols-2 gap-2 sm:col-span-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-neutral-500">
                        From Date
                      </label>
                      <input
                        type="date"
                        value={dateFrom}
                        onChange={(e) => setDateFrom(e.target.value)}
                        className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs dark:border-neutral-700 dark:bg-[#0A0B0F] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-neutral-500">
                        To Date
                      </label>
                      <input
                        type="date"
                        value={dateTo}
                        onChange={(e) => setDateTo(e.target.value)}
                        className="h-9 w-full rounded-lg border border-neutral-300 bg-white px-2.5 text-xs dark:border-neutral-700 dark:bg-[#0A0B0F] dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Tickets Content */}
          {loading && allBets.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-neutral-200 bg-white py-14 text-neutral-500 dark:border-neutral-800 dark:bg-[#121317]">
              <Loader2 className="h-6 w-6 animate-spin text-[#E41827]" />
              <p className="mt-2 text-xs font-semibold">Loading your STRIKEBET tickets...</p>
            </div>
          ) : filteredBets.length === 0 ? (
            <div className="rounded-2xl border border-neutral-200 bg-white px-6 py-12 text-center dark:border-neutral-800 dark:bg-[#121317]">
              <ReceiptText className="mx-auto h-9 w-9 text-neutral-400" />
              <h3 className="mt-3 text-sm font-extrabold text-neutral-900 dark:text-white">
                {activeTab === 'OPEN'
                  ? 'No Open Bets Right Now'
                  : activeTab === 'WON'
                    ? 'No Winning Tickets Yet'
                    : activeTab === 'CASHED_OUT'
                      ? 'No Cashed Out Tickets Yet'
                      : activeTab === 'LOST'
                        ? 'No Lost Tickets Found'
                        : activeTab === 'VOID'
                          ? 'No Void Tickets Found'
                          : 'No Matching Bet Tickets'}
              </h3>
              <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                {hasActiveFilters
                  ? 'Try adjusting or clearing your filters to view more tickets.'
                  : 'Place a Single, Multiple, or System bet on live or upcoming fixtures and it will appear here immediately.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-4 rounded-lg bg-[#E41827] px-4 py-2 text-xs font-bold text-white hover:bg-[#C81220]"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          ) : activeTab === 'OPEN' ? (
            /* Open Bets Separated Cleanly into Live Matches, Pending Settlement, and Upcoming Matches */
            <div className="space-y-6">
              {groupedOpenBets.live.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-neutral-200 pb-2 dark:border-neutral-800">
                    <div className="flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full bg-orange-500 animate-pulse" />
                      <h2 className="text-sm font-black tracking-wide uppercase text-neutral-900 dark:text-white">
                        Live Matches ({groupedOpenBets.live.length})
                      </h2>
                    </div>
                  </div>
                  <div className="space-y-3">{groupedOpenBets.live.map(renderTicketCard)}</div>
                </div>
              )}

              {groupedOpenBets.pendingSettlement.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-neutral-200 pb-2 dark:border-neutral-800">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-500" />
                      <h2 className="text-sm font-black tracking-wide uppercase text-neutral-900 dark:text-white">
                        Pending Settlement ({groupedOpenBets.pendingSettlement.length})
                      </h2>
                    </div>
                  </div>
                  <div className="space-y-3">
                    {groupedOpenBets.pendingSettlement.map(renderTicketCard)}
                  </div>
                </div>
              )}

              {groupedOpenBets.upcoming.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b border-neutral-200 pb-2 dark:border-neutral-800">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-neutral-500" />
                      <h2 className="text-sm font-black tracking-wide uppercase text-neutral-900 dark:text-white">
                        Upcoming Matches ({groupedOpenBets.upcoming.length})
                      </h2>
                    </div>
                  </div>
                  <div className="space-y-3">{groupedOpenBets.upcoming.map(renderTicketCard)}</div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-3">{paginatedBets.map(renderTicketCard)}</div>

              {filteredBets.length > paginatedBets.length && (
                <div className="flex flex-col items-center gap-2 pt-2">
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Showing {paginatedBets.length} of {filteredBets.length} tickets
                  </p>
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="min-h-[42px] rounded-lg border border-neutral-300 bg-white px-6 text-xs font-extrabold text-neutral-900 transition-colors hover:border-[#E41827] hover:text-[#E41827] dark:border-neutral-700 dark:bg-[#171A21] dark:text-white"
                  >
                    Load More Tickets ({filteredBets.length - paginatedBets.length} remaining)
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Full Ticket Details Modal (Ticket Info, Financial Info + Wallet Tx Ref, Match Info) */}
      {selectedDetailBet && (
        <TicketDetailsModal
          bet={selectedDetailBet}
          onClose={() => setSelectedDetailBet(null)}
          onRebet={onLoadSelections ? handleRebet : undefined}
        />
      )}
    </section>
  );
}
