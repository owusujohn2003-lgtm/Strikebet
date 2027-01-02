import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsUpDown,
  Clock,
  Copy,
  Crown,
  Download,
  HelpCircle,
  Loader2,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, cachedApiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import {
  copyToClipboard,
  downloadReceiptPng,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import {
  computeLiveOddsTrend,
  deriveBookingCode,
  deriveVerifyCode,
  formatAllFullTimeScores,
  formatBetTypeTitle,
  formatDayAndMonth,
  formatMatchVersus,
  formatMoneyPlain,
  formatStartsShort,
} from '../lib/ticketFormatters';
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
import { LeagueBadge } from './TeamCrest';
import { TicketDetailsModal } from './TicketDetailsModal';
import { VerifyBetPanel } from './VerifyBetModal';

export type MyBetsTab =
  | 'OPEN'
  | 'WON'
  | 'LOST'
  | 'VOID'
  | 'CASHED_OUT'
  | 'ALL'
  | 'HISTORY'
  | 'VERIFY'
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
  onWinDetected?: (bet: BetRecord) => void;
  onLoadSelections?: (selections: SlipSelection[]) => void;
  onNavigateHome?: () => void;
  onOpenDeposit?: () => void;
  onOpenSupport?: () => void;
  onOpenVerifyModal?: (verifyCode: string) => void;
  initialTab?: MyBetsTab;
  refreshTrigger?: number;
  recentPlacedBets?: BetRecord[];
  onBetsLoaded?: (bets: BetRecord[]) => void;
}

function SoccerBallIcon({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <circle cx="12" cy="12" r="10" fill="#F3F4F6" stroke="#9CA3AF" strokeWidth="1.2" />
      <polygon points="12,7 15.8,9.8 14.3,14.2 9.7,14.2 8.2,9.8" fill="#1F2937" />
      <path
        d="M12 2v5M12 14.2l-2.3 5.2M14.3 14.2l2.3 5.2M8.2 9.8L3 8.4M15.8 9.8L21 8.4"
        stroke="#374151"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

const ACCRA_DAY_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Accra',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const ACCRA_TIME_12_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Accra',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});
const ACCRA_WEEKDAY_MD_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Africa/Accra',
  weekday: 'short',
  month: '2-digit',
  day: '2-digit',
});

function formatCompactKickoff(iso?: string | null): string {
  if (!iso) return 'TBD';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'TBD';
  const now = new Date();
  const timeStr = ACCRA_TIME_12_FMT.format(d).replace('am', 'AM').replace('pm', 'PM');
  if (ACCRA_DAY_FMT.format(d) === ACCRA_DAY_FMT.format(now)) {
    return `Today ${timeStr}`;
  }
  const parts = ACCRA_WEEKDAY_MD_FMT.formatToParts(d);
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  return `${weekday}, ${month}/${day}, ${timeStr}`;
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
  return {
    state: 'UPCOMING',
    label: formatStartsShort(leg.kickoffAt),
  };
}

function normalizeInitialSection(t: MyBetsTab): 'OPEN' | 'HISTORY' | 'VERIFY' | 'BOOKINGS' {
  if (t === 'OPEN') return 'OPEN';
  if (t === 'VERIFY') return 'VERIFY';
  if (t === 'BOOKINGS') return 'BOOKINGS';
  return 'HISTORY';
}

function initialStatusFromTab(t: MyBetsTab): StatusFilter {
  if (t === 'WON') return 'WON';
  if (t === 'LOST') return 'LOST';
  if (t === 'VOID') return 'VOID';
  if (t === 'CASHED_OUT') return 'CASHED_OUT';
  return 'ALL';
}

export function MyBetsView({
  user,
  wallet,
  onRequireAuth,
  onOpenRegister,
  onWalletUpdated,
  onCashoutCelebration,
  onWinDetected,
  onLoadSelections,
  onNavigateHome,
  onOpenDeposit,
  onOpenSupport,
  onOpenVerifyModal,
  initialTab = 'OPEN',
  refreshTrigger = 0,
  recentPlacedBets = [],
  onBetsLoaded,
}: MyBetsViewProps) {
  const [section, setSection] = useState<'OPEN' | 'HISTORY' | 'VERIFY' | 'BOOKINGS'>(() =>
    normalizeInitialSection(initialTab)
  );
  const [allBets, setAllBets] = useState<BetRecord[]>(() => recentPlacedBets);
  const [bookings, setBookings] = useState<BookingCodeRecord[]>([]);
  const [recommendedCodes, setRecommendedCodes] = useState<BookingCodeRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  // History Filters & Pagination (matching Image 2 sleek dropdowns + calendar/search drawer)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() =>
    initialStatusFromTab(initialTab)
  );
  const [betTypeFilter, setBetTypeFilter] = useState<BetTypeFilter>('ALL');
  const [datePreset, setDatePreset] = useState<DateRangePreset>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateDrawerOpen, setDateDrawerOpen] = useState(false);
  const [cashoutGuideOpen, setCashoutGuideOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [selectedDetailBet, setSelectedDetailBet] = useState<BetRecord | null>(null);

  // Open Bet card expand/collapse state (default expanded just like Image 1)
  const [expandedTickets, setExpandedTickets] = useState<Record<string, boolean>>({});

  // Two-step server-validated Cash Out state
  const [offerLoadingBetId, setOfferLoadingBetId] = useState<string | null>(null);
  const [activeOffer, setActiveOffer] = useState<CashoutOfferQuote | null>(null);
  const [cashoutMode, setCashoutMode] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [partialAmountInput, setPartialAmountInput] = useState('');
  const [cashoutSubmittingId, setCashoutSubmittingId] = useState<string | null>(null);
  const [offerError, setOfferError] = useState<string | null>(null);

  // Booking code lookup + clipboard feedback
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [codeQuery, setCodeQuery] = useState('');
  const [lookupResult, setLookupResult] = useState<BookingCodeRecord | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  // Clock sync for live match minutes & cash-out offer countdown
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setSection(normalizeInitialSection(initialTab));
    if (
      initialTab === 'WON' ||
      initialTab === 'LOST' ||
      initialTab === 'VOID' ||
      initialTab === 'CASHED_OUT'
    ) {
      setStatusFilter(initialTab);
    } else if (initialTab === 'ALL' || initialTab === 'HISTORY') {
      setStatusFilter('ALL');
    }
  }, [initialTab]);

  // Tick every 1s only while a cash-out offer countdown is open; otherwise every 5s to keep UI snappy
  useEffect(() => {
    const intervalMs = activeOffer ? 1000 : 5000;
    const tick = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, intervalMs);
    return () => window.clearInterval(tick);
  }, [serverOffsetMs, activeOffer]);

  // Merge newly placed server-confirmed bets immediately so Open Bets has 0ms latency and never flickers
  const mergedBets = useMemo(() => {
    if (recentPlacedBets.length === 0) return allBets;
    const map = new Map<string, BetRecord>();
    for (const b of allBets) {
      map.set(b.id, b);
    }
    for (const fresh of recentPlacedBets) {
      if (!fresh?.id) continue;
      if (!map.has(fresh.id)) {
        map.set(fresh.id, fresh);
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [allBets, recentPlacedBets]);

  async function loadAll(silent = false) {
    if (!user) return;
    const reqSeq = ++loadSeqRef.current;
    const hasImmediateBets = allBets.length > 0 || recentPlacedBets.length > 0;
    if (!silent && !hasImmediateBets) {
      setLoading(true);
      setError(null);
    }

    // Load bookings independently so Open Bets never blocks waiting for booking codes
    apiFetch<{ bookings: BookingCodeRecord[] }>('/api/bookings/my')
      .then((bookRes) => {
        if (loadSeqRef.current === reqSeq) {
          setBookings(bookRes.bookings ?? []);
        }
      })
      .catch(() => {
        // Non-fatal
      });

    try {
      const betsRes = await apiFetch<{
        bets: BetRecord[];
        wallet?: Wallet;
        serverTime?: string;
      }>('/api/bets/my');
      if (loadSeqRef.current !== reqSeq) return;
      const incomingBets = betsRes.bets ?? [];
      setAllBets(incomingBets);
      onBetsLoaded?.(incomingBets);
      if (betsRes.wallet) onWalletUpdated(betsRes.wallet);
      if (onWinDetected) {
        const uncelebratedWin = incomingBets.find(
          (b) => b.status === 'WON' && !b.winCelebratedAt
        );
        if (uncelebratedWin) onWinDetected(uncelebratedWin);
      }
      if (betsRes.serverTime) {
        const srv = Date.parse(betsRes.serverTime);
        if (Number.isFinite(srv)) {
          const offset = srv - Date.now();
          setServerOffsetMs(offset);
          setNowMs(Date.now() + offset);
        }
      }
    } catch (err) {
      if (!silent && loadSeqRef.current === reqSeq) {
        setError(err instanceof Error ? err.message : 'Unable to load your bet tickets.');
      }
    } finally {
      if (loadSeqRef.current === reqSeq) setLoading(false);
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
    void loadAll(allBets.length > 0 || recentPlacedBets.length > 0);
  }, [user, refreshTrigger]);

  // Periodic live sync every 15 seconds while viewing My Bets
  useEffect(() => {
    if (!user) return;
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadAll(true);
      }
    }, 15_000);
    return () => window.clearInterval(poll);
  }, [user]);

  const openBets = useMemo(
    () => mergedBets.filter((b) => b.status === 'PENDING'),
    [mergedBets]
  );

  // Reset pagination whenever section or filters change
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [section, searchQuery, datePreset, dateFrom, dateTo, betTypeFilter, statusFilter]);

  const historyBets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayStartMs = todayStart.getTime();
    const yesterdayStartMs = todayStartMs - 86_400_000;

    return mergedBets.filter((b) => {
      // Bet History displays settled tickets by default unless user picks Open / Pending explicitly
      if (statusFilter === 'ALL') {
        if (b.status === 'PENDING') return false;
      } else if (statusFilter === 'VOID') {
        if (b.status !== 'VOID' && b.status !== 'CANCELLED') return false;
      } else if (b.status !== statusFilter) {
        return false;
      }

      if (betTypeFilter !== 'ALL' && b.betType !== betTypeFilter) return false;

      if (q) {
        const hit =
          b.reference.toLowerCase().includes(q) ||
          b.id.toLowerCase().includes(q) ||
          (b.bookingCode ?? '').toLowerCase().includes(q) ||
          deriveVerifyCode(b).toLowerCase().includes(q) ||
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
  }, [allBets, searchQuery, betTypeFilter, statusFilter, datePreset, dateFrom, dateTo]);

  const paginatedHistory = useMemo(
    () => historyBets.slice(0, visibleCount),
    [historyBets, visibleCount]
  );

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
    setDateDrawerOpen(false);
    setNotice('History filters reset.');
  }

  function isTicketExpanded(bet: BetRecord): boolean {
    if (expandedTickets[bet.id] !== undefined) return expandedTickets[bet.id];
    return true;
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
      setOfferError('This offer has expired. Tap Refresh Live Offer to get the latest price.');
      return;
    }

    const amountToUse =
      cashoutMode === 'PARTIAL' ? Number(partialAmountInput) : activeOffer.maxQuoteGhs;
    if (
      !Number.isFinite(amountToUse) ||
      amountToUse < 0.1 ||
      amountToUse > activeOffer.maxQuoteGhs + 0.005
    ) {
      setOfferError(
        `Enter an amount between GHS 0.10 and GHS ${formatMoneyPlain(activeOffer.maxQuoteGhs)}.`
      );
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
    setNotice(
      `Loaded ${mapped.length} selection${mapped.length === 1 ? '' : 's'} into your Betslip.`
    );
  }

  async function copyText(text: string, label: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedCode(text);
      setNotice(`Copied ${label} (${text}).`);
      window.setTimeout(() => setCopiedCode((prev) => (prev === text ? null : prev)), 2000);
    }
  }

  async function handleLookupCode() {
    const clean = codeQuery.replace(/\s+/g, '').trim().toUpperCase();
    if (!clean) {
      setError('Enter a STRIKEBET booking code.');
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

  // ── IMAGE 1: STAKED OPEN BET CARD ──
  function renderOpenBetCard(bet: BetRecord) {
    const expanded = isTicketExpanded(bet);
    const bookingCode = deriveBookingCode(bet);
    const hasOfferOpen = activeOffer && activeOffer.betId === bet.id;
    const offerSecondsLeft = hasOfferOpen
      ? Math.max(0, Math.ceil((Date.parse(activeOffer.expiresAt) - nowMs) / 1000))
      : 0;
    const offerExpired = hasOfferOpen && offerSecondsLeft <= 0;

    return (
      <article
        key={bet.id}
        className="overflow-hidden rounded-[16px] border border-neutral-200 bg-white text-[#111317] shadow-sm dark:border-white/[0.08] dark:bg-[#13161C] dark:text-white"
      >
        {/* Header: Singles / Multiple (Left) · Red Open > (Right) */}
        <div className="flex items-center justify-between gap-2 border-b border-neutral-200 px-4 py-3.5 dark:border-white/[0.07]">
          <span className="text-[16px] font-bold tracking-tight text-[#111317] dark:text-white">
            {formatBetTypeTitle(bet)}
          </span>
          <button
            type="button"
            onClick={() => setSelectedDetailBet(bet)}
            className="inline-flex items-center gap-0.5 text-[15px] font-semibold text-[#F41A2B] transition-opacity hover:opacity-85"
          >
            <span>Open</span>
            <ChevronRight className="h-4 w-4 stroke-[2.5]" />
          </button>
        </div>

        {/* Collapsible Match Selections Body */}
        {expanded && (
          <div className="divide-y divide-neutral-200 px-4 dark:divide-white/[0.06]">
            {bet.selections.map((leg, idx) => {
              const timing = computeLegTiming(leg, nowMs);
              const trend = computeLiveOddsTrend(leg);

              return (
                <div key={`${leg.fixtureId}-${idx}`} className="py-3.5">
                  {/* Row 1: Soccer ball + Pick @ Odds (Left) · Market > (Right) */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2">
                      <SoccerBallIcon className="h-5 w-5 shrink-0" />
                      <span className="truncate text-[15.5px] font-bold text-[#111317] dark:text-white">
                        {leg.selectionLabel}
                      </span>
                      <span className="shrink-0 font-bold tabular-nums text-[15px] text-[#F41A2B]">
                        @ {leg.oddsTaken.toFixed(2)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedDetailBet(bet)}
                      className="inline-flex shrink-0 items-center gap-1 text-[13.5px] text-neutral-500 transition-colors hover:text-[#111317] dark:text-[#9BA3B2] dark:hover:text-white"
                    >
                      <span className="max-w-[130px] truncate sm:max-w-[180px]">
                        {leg.marketLabel}
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#F41A2B] stroke-[2.4]" />
                    </button>
                  </div>

                  {/* Row 2: Match Title (Home v Away) */}
                  <button
                    type="button"
                    onClick={() => setSelectedDetailBet(bet)}
                    className="mt-1.5 block text-left text-[15.5px] font-bold leading-snug text-[#111317] transition-opacity hover:opacity-90 dark:text-white"
                  >
                    {formatMatchVersus(leg)}
                  </button>

                  {/* Row 3: Clock + Starts DD/MM HH:mm OR Live Score */}
                  <div className="mt-2 flex items-center gap-1.5 text-[13px] text-[#8E95A2] tabular-nums">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    {timing.state === 'LIVE' || timing.state === 'HT' ? (
                      <span className="font-semibold text-amber-400">
                        Live {timing.label} · {timing.scoreText}
                      </span>
                    ) : timing.state === 'FT' ? (
                      <span>Full time · {timing.scoreText}</span>
                    ) : (
                      <span>{timing.label}</span>
                    )}
                  </div>

                  {/* Row 4: Live odds indicator */}
                  <div className="mt-1.5 flex items-center gap-1.5 text-[13px] text-[#8E95A2] tabular-nums">
                    <span
                      className={`inline-block h-2.5 w-2.5 rounded-[2px] ${
                        trend.direction === 'up'
                          ? 'bg-[#29B249]'
                          : trend.direction === 'down'
                            ? 'bg-[#F41A2B]'
                            : 'bg-[#6E7685]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      Live odds {trend.liveOdds.toFixed(2)} ·{' '}
                      {trend.direction === 'up' ? (
                        <span className="font-semibold text-[#29B249]">rising ▲</span>
                      ) : trend.direction === 'down' ? (
                        <span className="font-semibold text-[#F41A2B]">falling ▼</span>
                      ) : (
                        'steady'
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Centered Red Hide / Show Match Details Strip */}
        <button
          type="button"
          onClick={() => toggleTicketExpanded(bet.id, expanded)}
          className="flex w-full items-center justify-center gap-1.5 border-y border-neutral-200 py-2.5 text-[13.5px] font-semibold text-[#F41A2B] transition-colors hover:bg-neutral-50 dark:border-white/[0.07] dark:hover:bg-white/[0.02]"
        >
          {expanded ? (
            <>
              <ChevronUp className="h-4 w-4 stroke-[2.4]" />
              <span>Hide Match Details</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-4 w-4 stroke-[2.4]" />
              <span>Show Match Details</span>
            </>
          )}
        </button>

        {/* Financial Summary Rows (Stake & Pot. Win) */}
        <div className="space-y-2.5 px-4 pt-3.5 pb-3.5 text-[14.5px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-neutral-500 dark:text-[#8E95A2]">Stake</span>
            <span className="font-bold tabular-nums text-[#111317] dark:text-white">
              GHS {formatMoneyPlain(bet.stakeGhs)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-neutral-500 dark:text-[#8E95A2]">Pot. Win</span>
            <span className="font-bold tabular-nums text-[#29B249]">
              GHS {formatMoneyPlain(bet.potentialWinGhs)}
            </span>
          </div>
        </div>

        {/* Inset Booking Code Row */}
        <div className="mx-4 mb-3 flex items-center justify-between rounded-[10px] bg-neutral-100 px-3.5 py-2.5 dark:bg-[#1B1F28]">
          <span className="text-[13.5px] text-neutral-600 dark:text-[#8E95A2]">Booking Code</span>
          <button
            type="button"
            onClick={() => void copyText(bookingCode, 'Booking Code')}
            className="inline-flex items-center gap-2 font-mono text-[14.5px] font-extrabold tracking-wide text-[#F41A2B] transition-opacity hover:opacity-85"
          >
            <span>{bookingCode}</span>
            {copiedCode === bookingCode ? (
              <Check className="h-4 w-4 text-[#29B249]" />
            ) : (
              <Copy className="h-4 w-4 text-[#8E95A2]" />
            )}
          </button>
        </div>

        {/* Full-Width Vibrant Green Cashout Button + Server-Validated Drawer */}
        <div className="px-4 pb-4">
          {bet.cashoutAvailable && (bet.cashoutQuoteGhs ?? 0) >= 0.1 ? (
            !hasOfferOpen ? (
              <button
                type="button"
                disabled={offerLoadingBetId === bet.id}
                onClick={() => void openCashoutOffer(bet, 'FULL')}
                className="flex h-[48px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#29B249] px-4 text-[16px] font-bold text-white transition-colors hover:bg-[#229B3E] active:scale-[0.99] disabled:opacity-60"
              >
                {offerLoadingBetId === bet.id ? (
                  <>
                    <Loader2 className="h-4.5 w-4.5 animate-spin" />
                    <span>Calculating Live Offer...</span>
                  </>
                ) : (
                  <span className="tabular-nums">
                    Cashout GHS {formatMoneyPlain(bet.cashoutQuoteGhs ?? 0)}
                  </span>
                )}
              </button>
            ) : (
              /* Server-Validated Cash Out Confirmation Drawer (Full & Partial) */
              <div className="space-y-3 rounded-xl border border-amber-500/50 bg-[#1B1912] p-3.5 text-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                    <ShieldCheck className="h-4 w-4 text-amber-400" />
                    <span>Confirm Cash Out</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono text-xs font-bold tabular-nums ${
                        offerExpired
                          ? 'text-[#F41A2B]'
                          : offerSecondsLeft <= 7
                            ? 'text-orange-400'
                            : 'text-amber-300'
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
                      className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Comparison Strip */}
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-black/40 p-2.5 text-center">
                  <div>
                    <div className="text-[10px] uppercase text-[#8E95A2]">Stake</div>
                    <div className="font-mono text-xs font-bold tabular-nums text-white">
                      GHS {formatMoneyPlain(bet.stakeGhs)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-[#8E95A2]">Pot. Win</div>
                    <div className="font-mono text-xs font-bold tabular-nums text-white">
                      GHS {formatMoneyPlain(bet.potentialWinGhs)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-amber-400">Cash Out</div>
                    <div className="font-mono text-xs font-bold tabular-nums text-[#29B249]">
                      GHS {formatMoneyPlain(activeOffer.maxQuoteGhs)}
                    </div>
                  </div>
                </div>

                {/* Full vs Partial Toggle */}
                <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-black/35 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setCashoutMode('FULL');
                      setPartialAmountInput(activeOffer.maxQuoteGhs.toFixed(2));
                    }}
                    className={`h-8 rounded-md text-xs font-bold transition-colors ${
                      cashoutMode === 'FULL'
                        ? 'bg-[#29B249] text-white'
                        : 'text-neutral-300 hover:bg-white/5'
                    }`}
                  >
                    Full (GHS {formatMoneyPlain(activeOffer.maxQuoteGhs)})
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
                        ? 'bg-[#29B249] text-white'
                        : 'text-neutral-300 hover:bg-white/5'
                    }`}
                  >
                    Partial Cashout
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
                            className="h-8 rounded border border-white/10 bg-[#13161C] font-mono text-[11px] font-bold text-neutral-200 hover:border-[#29B249]"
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
                        className="h-2 flex-1 cursor-pointer accent-[#29B249]"
                      />
                      <div className="relative w-28 shrink-0">
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-bold text-[#8E95A2]">
                          GHS
                        </span>
                        <input
                          type="number"
                          min={0.1}
                          max={activeOffer.maxQuoteGhs}
                          step={0.1}
                          value={partialAmountInput}
                          onChange={(e) => setPartialAmountInput(e.target.value)}
                          className="h-9 w-full rounded border border-white/15 bg-[#13161C] pl-10 pr-2 font-mono text-xs font-bold tabular-nums text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {offerError && (
                  <div className="rounded-lg bg-red-500/15 px-3 py-2 text-xs font-medium text-red-300">
                    {offerError}
                  </div>
                )}

                <div className="flex gap-2">
                  {offerExpired || offerError ? (
                    <button
                      type="button"
                      disabled={offerLoadingBetId === bet.id}
                      onClick={() => void openCashoutOffer(bet, cashoutMode)}
                      className="flex h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#F41A2B] px-4 text-sm font-bold text-white hover:bg-[#D81322]"
                    >
                      <RefreshCw className="h-4 w-4" />
                      <span>Refresh Live Offer</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={cashoutSubmittingId === bet.id}
                      onClick={() => void confirmCashout(bet)}
                      className="flex h-[44px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#29B249] px-4 text-sm font-bold text-white hover:bg-[#229B3E] disabled:opacity-60"
                    >
                      {cashoutSubmittingId === bet.id ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Processing...</span>
                        </>
                      ) : (
                        <span className="tabular-nums">
                          Confirm Cashout GHS{' '}
                          {formatMoneyPlain(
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
                    className="h-[44px] rounded-lg bg-white/10 px-4 text-xs font-bold text-neutral-200 hover:bg-white/15"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )
          ) : (
            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-white/[0.06] bg-[#1B1F28] px-3.5 py-2.5 text-xs text-[#8E95A2]">
              <span className="font-semibold text-neutral-300">Cashout Unavailable</span>
              <span className="truncate text-right text-[11px]">
                {bet.cashoutUnavailableReason || 'Awaiting live market eligibility'}
              </span>
            </div>
          )}
        </div>
      </article>
    );
  }

  // ── IMAGE 2: BET HISTORY TIMELINE CARD (EXACT WON LAYOUT + SETTLED STATES) ──
  function formatMatchVsLine(leg: BetRecord['selections'][number]): string {
    if (leg.homeTeam && leg.awayTeam) {
      return `${leg.homeTeam} vs ${leg.awayTeam}`;
    }
    return leg.matchLabel.replace(/\s+v\.?\s+/i, ' vs ');
  }

  function renderHistoryTimelineCard(bet: BetRecord, showDateLabel: boolean) {
    const isWon = bet.status === 'WON';
    const isCashedOut = bet.status === 'CASHED_OUT';
    const isLost = bet.status === 'LOST';
    const isVoid = bet.status === 'VOID' || bet.status === 'CANCELLED';
    const isPending = bet.status === 'PENDING';

    if (isPending) {
      return renderOpenBetCard(bet);
    }

    const { day, month } = formatDayAndMonth(bet.settledAt || bet.createdAt);

    const actualPayout =
      bet.actualPayoutGhs !== undefined
        ? bet.actualPayoutGhs
        : isWon
          ? bet.potentialWinGhs
          : isCashedOut
            ? (bet.cashedOutAmountGhs ?? 0)
            : isVoid
              ? bet.stakeGhs
              : 0;

    const bannerClass = isWon
      ? 'bg-[#0E9F3E] text-white'
      : isCashedOut
        ? 'bg-[#0E9F3E] text-white'
        : isLost
          ? 'bg-[#374151] text-white'
          : 'bg-[#64748B] text-white';

    const statusWord = isWon
      ? 'Won'
      : isCashedOut
        ? bet.isPartialCashout
          ? 'Partial Cashout'
          : 'Cashout'
        : isLost
          ? 'Lost'
          : 'Void';

    const returnColorClass =
      isWon || isCashedOut
        ? 'text-[#0E9F3E] dark:text-[#25C25A]'
        : isLost
          ? 'text-[#DC2626] dark:text-[#F41A2B]'
          : 'text-neutral-600 dark:text-neutral-300';

    const visibleLegs = bet.selections.slice(0, 3);
    const extraLegsCount = Math.max(0, bet.selections.length - visibleLegs.length);

    return (
      <div key={bet.id} className="flex items-start gap-2.5">
        {/* Left Date Column (Shown ONLY on first ticket of each date group, exact Image 2) */}
        <div className="w-10 shrink-0 pt-0.5 text-left select-none">
          {showDateLabel && (
            <>
              <div className="text-[19px] font-bold leading-none tabular-nums text-[#6B7280] dark:text-[#9CA3AF]">
                {day}
              </div>
              <div className="mt-1 text-[12.5px] font-medium text-[#9CA3AF] dark:text-[#6B7280]">
                {month}
              </div>
            </>
          )}
        </div>

        {/* Right Clean Flat Ticket Block (Exact Image 2) */}
        <article className="min-w-0 flex-1 pb-4">
          {/* Vibrant Green / Status Header Strip */}
          <button
            type="button"
            onClick={() => setSelectedDetailBet(bet)}
            className={`flex h-[36px] w-full items-center justify-between rounded-[2px] px-3 text-left transition-opacity hover:opacity-95 ${bannerClass}`}
          >
            <span className="text-[15.5px] font-bold tracking-tight">
              {formatBetTypeTitle(bet)}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[15.5px] font-bold whitespace-nowrap">
              {isWon || isCashedOut ? (
                <Trophy className="h-[16px] w-[16px] fill-white text-white stroke-[1.8]" />
              ) : isLost ? (
                <XCircle className="h-[16px] w-[16px] stroke-[2.2]" />
              ) : (
                <Ban className="h-[16px] w-[16px] stroke-[2.2]" />
              )}
              <span>{statusWord}</span>
              <ChevronRight className="h-4 w-4 stroke-[2.5]" />
            </span>
          </button>

          {/* Clickable Financial Rows */}
          <button
            type="button"
            onClick={() => setSelectedDetailBet(bet)}
            className="mt-2.5 block w-full space-y-1.5 text-left"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[14.5px] text-[#6B7280] dark:text-[#9CA3AF]">
                Total Stake(GHS)
              </span>
              <span className="text-[15.5px] font-semibold tabular-nums text-[#111827] dark:text-white">
                {formatMoneyPlain(bet.stakeGhs)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[14.5px] text-[#6B7280] dark:text-[#9CA3AF]">
                Total Return
              </span>
              <span className={`text-[19px] font-extrabold tabular-nums ${returnColorClass}`}>
                {formatMoneyPlain(actualPayout)}
              </span>
            </div>
          </button>

          {/* Hairline Divider */}
          <div className="my-2.5 border-t border-neutral-200 dark:border-white/[0.08]" />

          {/* Bottom Match Previews + Green "Remix Bet" Button (Exact Image 2) */}
          <div className="flex items-end justify-between gap-3">
            <button
              type="button"
              onClick={() => setSelectedDetailBet(bet)}
              className="min-w-0 flex-1 space-y-1 text-left text-[14px] leading-snug text-[#4B5563] transition-colors hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white"
            >
              {visibleLegs.map((leg, i) => (
                <div key={`${leg.fixtureId}-${i}`} className="truncate">
                  {formatMatchVsLine(leg)}
                </div>
              ))}
              {extraLegsCount > 0 && (
                <div className="text-[12px] font-medium text-[#6B7280] dark:text-[#9CA3AF]">
                  +{extraLegsCount} more selection{extraLegsCount === 1 ? '' : 's'}
                </div>
              )}
              {isVoid && bet.voidReason && (
                <div className="pt-0.5 text-[12px] text-neutral-500 dark:text-neutral-400">
                  Void: {bet.voidReason}
                </div>
              )}
            </button>

            {onLoadSelections && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleRebet(bet);
                }}
                className="inline-flex h-[34px] shrink-0 items-center justify-center rounded-[3px] bg-[#0E9F3E] px-3.5 text-[13px] font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#0B8634] active:scale-[0.98]"
              >
                Remix Bet
              </button>
            )}
          </div>
        </article>
      </div>
    );
  }

  // Unauthenticated View (Users can still verify any ticket Verify Code publicly)
  if (!user) {
    return (
      <section className="mx-auto max-w-2xl space-y-5 py-6">
        <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#13161C] text-white shadow-sm">
          <div className="border-b border-white/[0.07] bg-[#0B0D11] px-6 py-5">
            <h1 className="font-display text-2xl font-black tracking-tight uppercase">
              STRIKEBET · My Bets
            </h1>
            <p className="mt-1 text-xs text-[#8E95A2]">
              Track staked open bets, live scores, instant Cash Out offers, and verify settled
              ticket codes.
            </p>
          </div>
          <div className="space-y-4 p-6 text-center">
            <ReceiptText className="mx-auto h-10 w-10 text-[#F41A2B]" />
            <p className="text-sm text-neutral-300">
              Sign in to view your Open Bets, Bet History, and instant Cash Out offers.
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[44px] rounded-xl bg-[#F41A2B] px-6 text-sm font-bold text-white hover:bg-[#D81322]"
              >
                Log In to My Bets
              </button>
              {onOpenRegister && (
                <button
                  type="button"
                  onClick={onOpenRegister}
                  className="min-h-[44px] rounded-xl border border-white/15 px-6 text-sm font-bold text-white hover:bg-white/5"
                >
                  Create Account
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Public Verify Code Section accessible even when signed out */}
        <VerifyBetPanel />
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-2xl pb-16">
      {/* Unified Top Dark Header + Seamless Open Bets | Bet History Tabs (Exact Image 2 Style) */}
      <div className="overflow-hidden rounded-t-xl border border-neutral-200 bg-[#1B1F27] text-white shadow-sm dark:border-white/[0.08]">
        {/* Top Row: ? How to Cashout? + Gold Balance & Deposit */}
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-3">
          <button
            type="button"
            onClick={() => setCashoutGuideOpen((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-[14.5px] font-medium text-neutral-100 transition-opacity hover:opacity-85"
          >
            <HelpCircle className="h-[18px] w-[18px] shrink-0 text-neutral-200 stroke-[2]" />
            <span>How to Cashout?</span>
          </button>

          <div className="flex items-center gap-2">
            {wallet && (
              <button
                type="button"
                onClick={onOpenDeposit}
                className="inline-flex min-h-[36px] items-center gap-2 rounded-full px-1 text-[16px] font-extrabold tabular-nums text-[#FACC15] transition-opacity hover:opacity-90"
                title="Available wallet balance"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-[#FDE68A] to-[#D97706] text-[10px] font-black text-[#1B1F27] shadow-sm">
                  ₵
                </span>
                <span>GHS {formatMoneyPlain(wallet.availableBalance)}</span>
              </button>
            )}

            {onOpenDeposit && (
              <button
                type="button"
                onClick={onOpenDeposit}
                aria-label="Deposit funds"
                className="inline-flex h-[30px] items-center gap-1 rounded-[4px] bg-[#E41827] px-2.5 text-[12px] font-bold text-white transition-colors hover:bg-[#C81320]"
              >
                <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
                <span>Deposit</span>
              </button>
            )}
          </div>
        </div>

        {/* Expandable Cashout Help Panel */}
        {cashoutGuideOpen && (
          <div className="mx-4 mb-3 rounded-lg border border-white/10 bg-[#252A34] px-3.5 py-2.5 text-xs leading-relaxed text-neutral-200">
            <div className="flex items-center justify-between gap-2 font-bold text-[#FACC15]">
              <span>How STRIKEBET Cashout Works</span>
              <button
                type="button"
                onClick={() => setCashoutGuideOpen(false)}
                aria-label="Close Cashout help"
                className="text-neutral-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-neutral-300">
              Open any running ticket in Open Bets to request a live Full or Partial Cash Out
              quote. Accepted cashouts credit your available GHS balance immediately and appear
              with a Cashout label in Bet History.
            </p>
          </div>
        )}

        {/* Full-Width 2-Segment Tab Bar: Open Bets | Bet History (Exact Image 2) */}
        <div className="grid grid-cols-2 gap-1 px-4">
          <button
            type="button"
            onClick={() => setSection('OPEN')}
            className={`flex h-[46px] items-center justify-center rounded-t-[3px] text-[15.5px] font-bold whitespace-nowrap transition-colors ${
              section === 'OPEN'
                ? 'bg-white text-[#111317] dark:bg-[#13161C] dark:text-white'
                : 'bg-[#383D47] text-neutral-200 hover:bg-[#434955]'
            }`}
          >
            Open Bets{openBets.length > 0 ? ` (${openBets.length})` : ''}
          </button>

          <button
            type="button"
            onClick={() => setSection('HISTORY')}
            className={`flex h-[46px] items-center justify-center rounded-t-[3px] text-[15.5px] font-bold whitespace-nowrap transition-colors ${
              section === 'HISTORY'
                ? 'bg-white text-[#111317] dark:bg-[#13161C] dark:text-white'
                : 'bg-[#383D47] text-neutral-200 hover:bg-[#434955]'
            }`}
          >
            Bet History
          </button>
        </div>
      </div>

      {/* Quiet Secondary Access Strip: Verify Bet · Booking Codes · Refresh */}
      <div className="flex items-center justify-between gap-2 border-x border-b border-neutral-200 bg-white px-4 py-2 text-[13px] dark:border-white/[0.08] dark:bg-[#13161C]">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setSection('VERIFY')}
            className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap transition-colors ${
              section === 'VERIFY'
                ? 'text-[#0E9F3E] dark:text-[#25C25A]'
                : 'text-neutral-500 hover:text-neutral-900 dark:text-[#9CA3AF] dark:hover:text-white'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[#0E9F3E] dark:text-[#25C25A]" />
            <span>Verify Bet</span>
          </button>

          <span className="text-neutral-300 dark:text-white/15" aria-hidden="true">
            ·
          </span>

          <button
            type="button"
            onClick={() => setSection('BOOKINGS')}
            className={`font-semibold whitespace-nowrap transition-colors ${
              section === 'BOOKINGS'
                ? 'text-[#E41827]'
                : 'text-neutral-500 hover:text-neutral-900 dark:text-[#9CA3AF] dark:hover:text-white'
            }`}
          >
            Booking Codes
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          aria-label="Refresh tickets"
          className="inline-flex h-8 items-center gap-1 rounded px-2 text-xs font-medium text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900 dark:text-[#9CA3AF] dark:hover:bg-white/[0.06] dark:hover:text-white disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Main Content Container */}
      <div className={section === 'HISTORY' ? 'space-y-4' : 'space-y-4 pt-3'}>

      {/* Inline Feedback Banners */}
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-[#1F1215] px-4 py-3 text-xs font-semibold text-red-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#F41A2B]" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-[#102018] px-4 py-3 text-xs font-semibold text-emerald-200">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#29B249]" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ── SECTION 1: OPEN BETS (Exact Image 1 Cards) ── */}
      {section === 'OPEN' && (
        <>
          {loading && allBets.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-neutral-200 bg-white py-14 text-neutral-500 dark:border-white/[0.07] dark:bg-[#13161C] dark:text-[#8E95A2]">
              <Loader2 className="h-6 w-6 animate-spin text-[#F41A2B]" />
              <p className="mt-2 text-xs font-semibold">Loading your open bets...</p>
            </div>
          ) : openBets.length === 0 ? (
            <div className="rounded-2xl border border-neutral-200 bg-white px-6 py-12 text-center text-[#111317] dark:border-white/[0.07] dark:bg-[#13161C] dark:text-white">
              <ReceiptText className="mx-auto h-9 w-9 text-neutral-400 dark:text-[#8E95A2]" />
              <h3 className="mt-3 text-base font-bold">No Open Bets Right Now</h3>
              <p className="mt-1 text-xs text-neutral-500 dark:text-[#8E95A2]">
                Place a Single, Multiple, or System bet on live or upcoming games and your staked
                ticket will appear here immediately.
              </p>
              {onNavigateHome && (
                <button
                  type="button"
                  onClick={onNavigateHome}
                  className="mt-4 inline-flex h-10 items-center justify-center rounded-xl bg-[#F41A2B] px-5 text-xs font-bold text-white hover:bg-[#D81322]"
                >
                  Browse Matches
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-4">{openBets.map(renderOpenBetCard)}</div>
          )}
        </>
      )}

      {/* ── SECTION 2: BET HISTORY (Exact Image 2 Filter Bar & Date-Grouped Green Timeline) ── */}
      {section === 'HISTORY' && (
        <div className="-mt-3 overflow-hidden rounded-b-xl border-x border-b border-neutral-200 bg-white text-[#111827] shadow-sm dark:border-white/[0.08] dark:bg-[#13161C] dark:text-white">
          {/* Exact Image 2 Filter Controls Row */}
          <div className="flex flex-wrap items-center gap-2.5 px-4 py-3.5">
            {/* Dropdown 1: Bet Status: Settled */}
            <div className="relative">
              <select
                aria-label="Filter by Bet Status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="h-9 appearance-none rounded-[3px] bg-[#E6F4EA] pl-3 pr-7 text-[13.5px] font-medium text-[#111827] outline-none transition-colors hover:bg-[#D9EFE0] focus:ring-2 focus:ring-[#0E9F3E]/30 dark:bg-[#1A2E22] dark:text-emerald-200 dark:hover:bg-[#223B2B]"
              >
                <option value="ALL">Bet Status: Settled</option>
                <option value="WON">Bet Status: Won</option>
                <option value="CASHED_OUT">Bet Status: Cashout</option>
                <option value="LOST">Bet Status: Lost</option>
                <option value="VOID">Bet Status: Void</option>
                <option value="PENDING">Bet Status: Open</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4B5563] dark:text-emerald-300" />
            </div>

            {/* Dropdown 2: Bet Result */}
            <div className="relative">
              <select
                aria-label="Filter by Bet Result"
                value={betTypeFilter}
                onChange={(e) => setBetTypeFilter(e.target.value as BetTypeFilter)}
                className="h-9 appearance-none rounded-[3px] border border-neutral-200 bg-white pl-3 pr-7 text-[13.5px] font-medium text-[#111827] outline-none transition-colors hover:border-neutral-300 focus:border-[#0E9F3E] dark:border-white/[0.1] dark:bg-[#1B1F27] dark:text-white dark:hover:border-white/20"
              >
                <option value="ALL">Bet Result</option>
                <option value="SINGLE">Singles</option>
                <option value="MULTIPLE">Multiple</option>
                <option value="SYSTEM">System Bets</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B7280] dark:text-[#9CA3AF]" />
            </div>

            {/* Right-side Clean Outline Calendar & Trash/Clear Filter Icons (Exact Image 2) */}
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDateDrawerOpen((v) => !v)}
                aria-label="Filter by date or search ticket"
                title="Date range & search"
                className={`flex h-9 w-9 items-center justify-center rounded transition-colors ${
                  dateDrawerOpen || datePreset !== 'ALL' || searchQuery.trim()
                    ? 'bg-[#E6F4EA] text-[#0E9F3E] dark:bg-[#1A2E22] dark:text-[#25C25A]'
                    : 'text-[#374151] hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-white/[0.06]'
                }`}
              >
                <Calendar className="h-[20px] w-[20px] stroke-[1.9]" />
              </button>

              <button
                type="button"
                onClick={clearFilters}
                disabled={!hasActiveFilters}
                aria-label="Reset history filters"
                title="Clear filters"
                className="flex h-9 w-9 items-center justify-center rounded text-[#374151] transition-colors hover:bg-neutral-100 hover:text-[#E41827] dark:text-neutral-300 dark:hover:bg-white/[0.06] disabled:opacity-35"
              >
                <Trash2 className="h-[20px] w-[20px] stroke-[1.9]" />
              </button>
            </div>
          </div>

          {/* Expandable Date & Ticket Search Drawer */}
          {dateDrawerOpen && (
            <div className="mx-4 mb-3.5 space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3.5 text-[#111317] dark:border-white/[0.08] dark:bg-[#1B1F27] dark:text-white">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400 dark:text-[#8E95A2]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search Ticket ID, Verify Code, Booking Code, or team..."
                  className="h-10 w-full rounded-lg border border-neutral-200 bg-white pl-9 pr-3 text-xs text-[#111317] outline-none focus:border-[#0E9F3E] dark:border-white/[0.1] dark:bg-[#11141B] dark:text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                {(
                  [
                    { id: 'ALL', label: 'All Dates' },
                    { id: 'TODAY', label: 'Today' },
                    { id: 'YESTERDAY', label: 'Yesterday' },
                    { id: '7D', label: '7 Days' },
                    { id: '30D', label: '30 Days' },
                    { id: 'CUSTOM', label: 'Custom' },
                  ] as const
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setDatePreset(preset.id)}
                    className={`h-8 rounded text-xs font-semibold transition-colors ${
                      datePreset === preset.id
                        ? 'bg-[#0E9F3E] text-white'
                        : 'bg-white text-neutral-600 hover:text-[#111317] dark:bg-[#13161C] dark:text-[#9BA3B2] dark:hover:text-white'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              {datePreset === 'CUSTOM' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-neutral-500 dark:text-[#8E95A2]">
                      From Date
                    </label>
                    <input
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                      className="h-9 w-full rounded border border-neutral-200 bg-white px-2.5 text-xs text-[#111317] dark:border-white/10 dark:bg-[#11141B] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-neutral-500 dark:text-[#8E95A2]">
                      To Date
                    </label>
                    <input
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                      className="h-9 w-full rounded border border-neutral-200 bg-white px-2.5 text-xs text-[#111317] dark:border-white/10 dark:bg-[#11141B] dark:text-white"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Date-Grouped History Tickets Timeline (Exact Image 2) */}
          {loading && allBets.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-neutral-500 dark:text-[#8E95A2]">
              <Loader2 className="h-6 w-6 animate-spin text-[#0E9F3E]" />
              <p className="mt-2 text-xs font-semibold">Loading your bet history...</p>
            </div>
          ) : historyBets.length === 0 ? (
            <div className="px-6 py-12 text-center text-[#111317] dark:text-white">
              <Trophy className="mx-auto h-9 w-9 text-neutral-400 dark:text-[#8E95A2]" />
              <h3 className="mt-3 text-base font-bold">No Settled Tickets Found</h3>
              <p className="mt-1 text-xs text-neutral-500 dark:text-[#8E95A2]">
                {hasActiveFilters
                  ? 'Try adjusting or clearing your filters to view more tickets.'
                  : 'Once your open bets settle or are cashed out, your tickets will appear here permanently.'}
              </p>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="mt-4 h-10 rounded bg-[#E41827] px-5 text-xs font-bold text-white hover:bg-[#C81320]"
                >
                  Clear All Filters
                </button>
              )}
            </div>
          ) : (
            <div className="px-4 pb-5">
              {paginatedHistory.map((bet, index) => {
                const currDate = formatDayAndMonth(bet.settledAt || bet.createdAt);
                const prevBet = index > 0 ? paginatedHistory[index - 1] : null;
                const prevDate = prevBet
                  ? formatDayAndMonth(prevBet.settledAt || prevBet.createdAt)
                  : null;
                const isNewDateGroup =
                  !prevDate || prevDate.day !== currDate.day || prevDate.month !== currDate.month;

                return (
                  <div
                    key={bet.id}
                    className={
                      index > 0 && isNewDateGroup
                        ? 'mt-1 border-t border-neutral-200 pt-4 dark:border-white/[0.08]'
                        : index > 0
                          ? 'pt-2'
                          : ''
                    }
                  >
                    {renderHistoryTimelineCard(bet, isNewDateGroup)}
                  </div>
                );
              })}

              {historyBets.length > paginatedHistory.length && (
                <div className="flex flex-col items-center gap-2 border-t border-neutral-200 pt-4 dark:border-white/[0.08]">
                  <p className="text-xs text-neutral-500 dark:text-[#8E95A2]">
                    Showing {paginatedHistory.length} of {historyBets.length} tickets
                  </p>
                  <button
                    type="button"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                    className="min-h-[42px] rounded border border-neutral-300 bg-white px-6 text-xs font-bold text-[#111827] transition-colors hover:border-[#0E9F3E] hover:text-[#0E9F3E] dark:border-white/10 dark:bg-[#1B1F27] dark:text-white dark:hover:border-[#25C25A] dark:hover:text-[#25C25A]"
                  >
                    Load More Tickets ({historyBets.length - paginatedHistory.length} remaining)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── SECTION 3: VERIFY BET (Exact Image 2 Ticket Verification Section) ── */}
      {section === 'VERIFY' && <VerifyBetPanel />}

      {/* ── SECTION 4: BOOKING CODES (Preserved Existing Feature) ── */}
      {section === 'BOOKINGS' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/[0.08] bg-[#13161C] p-4 text-white">
            <h2 className="text-sm font-bold">Load a STRIKEBET Booking Code</h2>
            <div className="mt-2.5 flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E95A2]" />
                <input
                  type="text"
                  value={codeQuery}
                  onChange={(e) => setCodeQuery(e.target.value.toUpperCase())}
                  placeholder="Enter booking code (e.g. K9W4M2R)"
                  className="h-11 w-full rounded-xl border border-white/10 bg-[#0B0D11] pl-9 pr-3 font-mono text-sm uppercase text-white outline-none focus:border-[#29B249]"
                />
              </div>
              <button
                type="button"
                disabled={lookupLoading}
                onClick={() => void handleLookupCode()}
                className="min-h-[44px] rounded-xl bg-[#F41A2B] px-5 text-xs font-bold text-white hover:bg-[#D81322] disabled:opacity-50"
              >
                {lookupLoading ? 'Checking...' : 'Load Code'}
              </button>
            </div>
            {lookupResult && (
              <div className="mt-4 rounded-xl border border-[#29B249]/40 bg-[#29B249]/10 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-sm font-black">{lookupResult.code}</span>
                    <span className="ml-2 text-xs text-neutral-300">
                      {lookupResult.selections.length} legs · Odds{' '}
                      {lookupResult.combinedOdds.toFixed(2)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadBookingIntoSlip(lookupResult)}
                    className="rounded-lg bg-[#29B249] px-4 py-2 text-xs font-bold text-white hover:bg-[#229B3E]"
                  >
                    Add to Betslip
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="space-y-3">
            {[
              ...bookings,
              ...recommendedCodes.filter((r) => !bookings.some((b) => b.code === r.code)),
            ].map((card) => (
              <article
                key={card.id}
                className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#13161C] text-white"
              >
                <div className="flex items-center justify-between border-b border-white/[0.07] bg-[#181C24] px-4 py-3">
                  <button
                    type="button"
                    onClick={() => void copyText(card.code, 'booking code')}
                    className="inline-flex items-center gap-1.5 font-mono text-sm font-black text-[#29B249] hover:opacity-85"
                  >
                    <span>{card.code}</span>
                    <Copy className="h-3.5 w-3.5 opacity-80" />
                  </button>
                  <div className="font-mono text-xs font-bold tabular-nums text-neutral-200">
                    {card.selections.length} Folds · @{card.combinedOdds.toFixed(2)}
                  </div>
                </div>
                <div className="max-h-52 divide-y divide-white/[0.06] overflow-y-auto px-4 py-2">
                  {card.selections.map((leg, i) => (
                    <div
                      key={`${leg.fixtureId}-${i}`}
                      className="flex items-center justify-between gap-2 py-2 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <LeagueBadge
                          code={leg.leagueBadgeCode || leg.leagueName.slice(0, 3).toUpperCase()}
                          name={leg.leagueName}
                          accentColor={leg.leagueAccentColor || '#E41827'}
                          logoUrl={leg.leagueLogoUrl}
                        />
                        <div className="min-w-0">
                          <div className="truncate font-bold text-white">
                            {leg.selectionLabel} @{(leg.currentOdds ?? leg.oddsTaken).toFixed(2)}
                          </div>
                          <div className="truncate text-[11px] text-[#8E95A2]">
                            {leg.matchLabel} · {leg.marketLabel}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] tabular-nums text-[#8E95A2]">
                        {formatCompactKickoff(leg.kickoffAt)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between border-t border-white/[0.07] bg-[#181C24] px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => void downloadReceiptPng(receiptFromBooking(card))}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#8E95A2] hover:text-white"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Save Slip</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => loadBookingIntoSlip(card)}
                    className="rounded-lg bg-[#29B249] px-4 py-2 text-xs font-bold text-white hover:bg-[#229B3E]"
                  >
                    Add to Betslip
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
      </div>

      {/* Full Ticket Details Modal (Open Bets · Won & Cashout Slip · Lost/Void Details) */}
      {selectedDetailBet && (
        <TicketDetailsModal
          bet={selectedDetailBet}
          onClose={() => setSelectedDetailBet(null)}
          onRebet={onLoadSelections ? handleRebet : undefined}
          onNavigateHome={onNavigateHome}
          onOpenSupport={onOpenSupport}
          onOpenVerifyModal={onOpenVerifyModal}
          onTicketCancelled={(betId, updatedWallet) => {
            if (updatedWallet) onWalletUpdated(updatedWallet);
            setAllBets((prev) =>
              prev.map((b) => (b.id === betId ? { ...b, status: 'CANCELLED' } : b))
            );
            setNotice('Ticket cancelled and stake refunded to your wallet.');
            void loadAll(true);
          }}
        />
      )}
    </section>
  );
}
