import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Clock,
  Copy,
  Download,
  HelpCircle,
  Info,
  LayoutGrid,
  ReceiptText,
  RotateCcw,
  Search,
  Share2,
  X,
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
  MarketKey,
  SlipSelection,
  UserProfile,
  Wallet,
} from '../types';
import { LeagueBadge } from './TeamCrest';

export type MyBetsTab = 'OPEN' | 'HISTORY' | 'BOOKINGS';
type OpenFilter = 'ALL' | 'CASHOUT' | 'LIVE' | 'SAVED_CODES';

interface MyBetsViewProps {
  user: UserProfile | null;
  wallet?: Wallet | null;
  onRequireAuth: () => void;
  onOpenRegister?: () => void;
  onWalletUpdated: (wallet: Wallet) => void;
  onCashoutCelebration?: (bet: BetRecord, wallet: Wallet) => void;
  onLoadSelections?: (selections: SlipSelection[]) => void;
  initialTab?: MyBetsTab;
  refreshTrigger?: number;
}

function RecommendedRibbonIcon() {
  return (
    <svg
      width="22"
      height="26"
      viewBox="0 0 22 26"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M2.5 1.5C2.5 0.947715 2.94772 0.5 3.5 0.5H18.5C19.0523 0.5 19.5 0.947715 19.5 1.5V24.2C19.5 24.9949 18.6152 25.4712 17.9519 25.0329L11 20.4444L4.04808 25.0329C3.38484 25.4712 2.5 24.9949 2.5 24.2V1.5Z"
        fill="#0D9737"
      />
      <path
        d="M11 5.4L12.56 8.56L16.05 9.07L13.52 11.53L14.12 15.01L11 13.36L7.88 15.01L8.48 11.53L5.95 9.07L9.44 8.56L11 5.4Z"
        fill="#FFFFFF"
      />
    </svg>
  );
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

function formatPlainAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return safe.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatCountdown(remainingSec: number): string {
  const clamped = Math.max(0, Math.floor(remainingSec));
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  if (hours > 0) return `${pad(hours)}h ${pad(mins)}m ${pad(secs)}s`;
  return `${pad(mins)}m ${pad(secs)}s`;
}

type LegTiming =
  | {
      state: 'LIVE';
      livePillText: string;
      elapsedClock: string;
      scoreText: string;
    }
  | {
      state: 'HT';
      livePillText: string;
      elapsedClock: string;
      scoreText: string;
    }
  | {
      state: 'UPCOMING';
      countdownText: string;
    }
  | {
      state: 'FT';
      scoreText: string;
    };

function computeLegTiming(
  leg: BetRecord['selections'][number],
  nowMs: number
): LegTiming {
  const h = Number.isFinite(leg.homeScore) ? (leg.homeScore as number) : 0;
  const a = Number.isFinite(leg.awayScore) ? (leg.awayScore as number) : 0;
  const scoreText = `${h} - ${a}`;
  const kickoffMs = leg.kickoffAt ? Date.parse(leg.kickoffAt) : Number.NaN;

  if (leg.matchStatus === 'FT') {
    return { state: 'FT', scoreText };
  }

  if (leg.matchStatus === 'HT') {
    return {
      state: 'HT',
      livePillText: "LIVE HT",
      elapsedClock: '45:00',
      scoreText,
    };
  }

  const startedByClock =
    leg.matchStatus !== 'POSTPONED' &&
    leg.matchStatus !== 'CANCELLED' &&
    Number.isFinite(kickoffMs) &&
    nowMs >= kickoffMs;

  if (leg.matchStatus === 'LIVE' || startedByClock) {
    let elapsedSec = 0;
    if (typeof leg.liveMinute === 'number' && leg.liveMinute > 0 && leg.fixtureUpdatedAt) {
      const updatedMs = Date.parse(leg.fixtureUpdatedAt);
      const driftSec = Number.isFinite(updatedMs)
        ? Math.max(0, Math.floor((nowMs - updatedMs) / 1000))
        : 0;
      elapsedSec = Math.max(0, (leg.liveMinute - 1) * 60 + Math.min(driftSec, 300));
    } else if (Number.isFinite(kickoffMs) && nowMs >= kickoffMs) {
      elapsedSec = Math.max(0, Math.floor((nowMs - kickoffMs) / 1000));
    } else if (typeof leg.liveMinute === 'number' && leg.liveMinute > 0) {
      elapsedSec = leg.liveMinute * 60;
    }

    const cappedSec = Math.min(elapsedSec, 120 * 60);
    const totalMin = Math.floor(cappedSec / 60);
    const displayMin = Math.max(1, totalMin + 1);
    const mm = String(Math.min(120, totalMin)).padStart(2, '0');
    const ss = String(cappedSec % 60).padStart(2, '0');
    const minuteLabel = displayMin > 90 ? `90+${displayMin - 90}'` : `${displayMin}'`;

    return {
      state: 'LIVE',
      livePillText: `LIVE ${minuteLabel}`,
      elapsedClock: `${mm}:${ss}`,
      scoreText,
    };
  }

  const remainingSec = Number.isFinite(kickoffMs)
    ? Math.max(0, Math.floor((kickoffMs - nowMs) / 1000))
    : 0;
  return {
    state: 'UPCOMING',
    countdownText: Number.isFinite(kickoffMs) ? formatCountdown(remainingSec) : 'TBD',
  };
}

function LegLeagueIcon({
  logoUrl,
  badgeCode,
  leagueName,
  accentColor,
}: {
  logoUrl?: string | null;
  badgeCode?: string | null;
  leagueName: string;
  accentColor?: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  if (logoUrl && !imgFailed) {
    return (
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white p-0.5 ring-1 ring-neutral-200/80">
        <img
          src={logoUrl}
          alt={leagueName}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="h-5 w-5 object-contain"
        />
      </div>
    );
  }
  return (
    <LeagueBadge
      code={badgeCode || leagueName.slice(0, 3).toUpperCase()}
      name={leagueName}
      accentColor={accentColor || '#3B1D60'}
    />
  );
}

export function MyBetsView({
  user,
  wallet,
  onRequireAuth,
  onOpenRegister,
  onWalletUpdated,
  onCashoutCelebration,
  onLoadSelections,
  initialTab = 'OPEN',
  refreshTrigger = 0,
}: MyBetsViewProps) {
  const [tab, setTab] = useState<MyBetsTab>(initialTab);
  const [openFilter, setOpenFilter] = useState<OpenFilter>('ALL');
  const [compactView, setCompactView] = useState(false);
  const [showAutoCashoutBanner, setShowAutoCashoutBanner] = useState(true);
  const [collapsedDetails, setCollapsedDetails] = useState<Record<string, boolean>>({});
  const [openBets, setOpenBets] = useState<BetRecord[]>([]);
  const [historyItems, setHistoryItems] = useState<BetHistoryRecord[]>([]);
  const [bookings, setBookings] = useState<BookingCodeRecord[]>([]);
  const [recommendedCodes, setRecommendedCodes] = useState<BookingCodeRecord[]>([]);
  const [recommendedLoading, setRecommendedLoading] = useState(true);
  const [recommendedOpen, setRecommendedOpen] = useState(true);
  const [historyFilter, setHistoryFilter] = useState<
    'ALL' | 'RUNNING' | 'WON' | 'CASHED_OUT' | 'LOST' | 'VOID' | 'CANCELLED'
  >('ALL');
  const [cashoutSupported, setCashoutSupported] = useState(true);
  const [cashoutNotice, setCashoutNotice] = useState(
    'Full and Partial Cash Out are active on open running tickets. Cashed out tickets settle immediately and credit your STRIKEBET balance.'
  );
  const [cashoutModalOpen, setCashoutModalOpen] = useState(false);
  const [cashoutBusyId, setCashoutBusyId] = useState<string | null>(null);
  const [partialOpenBetId, setPartialOpenBetId] = useState<string | null>(null);
  const [partialAmounts, setPartialAmounts] = useState<Record<string, string>>({});
  const [lookupPanelOpen, setLookupPanelOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [codeQuery, setCodeQuery] = useState('');
  const [lookupResult, setLookupResult] = useState<BookingCodeRecord | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setTab(initialTab);
    if (initialTab === 'BOOKINGS') {
      setOpenFilter('SAVED_CODES');
    } else if (initialTab === 'OPEN') {
      setOpenFilter((prev) => (prev === 'SAVED_CODES' ? 'ALL' : prev));
    }
  }, [initialTab]);

  // 1-second live ticker so pre-match countdowns and LIVE elapsed match clocks tick in real time
  useEffect(() => {
    const tick = window.setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [serverOffsetMs]);

  async function loadRecommended() {
    setRecommendedLoading(true);
    try {
      const res = await cachedApiFetch<{ recommended: BookingCodeRecord[] }>(
        '/api/bookings/recommended',
        45_000
      );
      setRecommendedCodes(res.recommended ?? []);
    } catch {
      setRecommendedCodes([]);
    } finally {
      setRecommendedLoading(false);
    }
  }

  async function loadAll(silent = false) {
    if (!user) return;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const [openRes, histRes, bookRes] = await Promise.all([
        apiFetch<{
          bets: BetRecord[];
          wallet?: Wallet;
          serverTime?: string;
          cashoutSupported?: boolean;
          cashoutNotice?: string;
        }>('/api/bets/open'),
        apiFetch<{
          history: BetHistoryRecord[];
          runningBets?: BetRecord[];
          wallet?: Wallet;
        }>('/api/bets/history'),
        apiFetch<{ bookings: BookingCodeRecord[] }>('/api/bookings/my'),
      ]);
      const resolvedOpen =
        (openRes.bets && openRes.bets.length > 0 ? openRes.bets : histRes.runningBets) ?? [];
      setOpenBets(resolvedOpen);
      if (openRes.wallet) onWalletUpdated(openRes.wallet);
      else if (histRes.wallet) onWalletUpdated(histRes.wallet);
      if (openRes.serverTime) {
        const srv = Date.parse(openRes.serverTime);
        if (Number.isFinite(srv)) {
          const offset = srv - Date.now();
          setServerOffsetMs(offset);
          setNowMs(Date.now() + offset);
        }
      }
      setCashoutSupported(Boolean(openRes.cashoutSupported));
      if (openRes.cashoutNotice) setCashoutNotice(openRes.cashoutNotice);
      setHistoryItems(histRes.history ?? []);
      setBookings(bookRes.bookings ?? []);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load bets and bookings.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void loadRecommended();
  }, []);

  useEffect(() => {
    void loadAll();
  }, [user, refreshTrigger]);

  // Periodically refresh open tickets & settled history every 12s while user views My Bets
  useEffect(() => {
    if (!user) return;
    const poll = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadAll(true);
      }
    }, 12_000);
    return () => window.clearInterval(poll);
  }, [user, tab]);

  function getBetMaxQuote(bet: BetRecord): number {
    if (typeof bet.cashoutQuoteGhs === 'number' && bet.cashoutQuoteGhs > 0) {
      return Math.round(bet.cashoutQuoteGhs * 100) / 100;
    }
    return Math.round(Math.max(0.1, bet.stakeGhs * 0.9) * 100) / 100;
  }

  async function requestCashout(
    bet: BetRecord,
    options?: { amountGhs?: number; isPartial?: boolean }
  ) {
    setCashoutBusyId(bet.id);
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
          idempotencyKey: createIdempotencyKey(`co_${bet.id}`),
          amountGhs: options?.amountGhs,
          isPartial: options?.isPartial,
        }),
      });

      // Immediately update wallet balance & move ticket from Open Bets to Bet History
      onWalletUpdated(res.wallet);
      setOpenBets((prev) => prev.filter((item) => item.id !== bet.id));
      if (res.historyEntry) {
        setHistoryItems((prev) => [
          res.historyEntry!,
          ...prev.filter((h) => h.betId !== bet.id),
        ]);
      }
      setPartialOpenBetId((prev) => (prev === bet.id ? null : prev));
      setNotice(
        res.isPartialCashout
          ? `Partial Cash Out settled! ${formatGhs(res.cashoutAmountGhs)} has been added to your balance.`
          : `Cash Out settled! ${formatGhs(res.cashoutAmountGhs)} has been added to your balance.`
      );

      // Immediately trigger the Golden Won Trophy Celebration modal
      onCashoutCelebration?.(res.bet, res.wallet);

      void loadAll(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process Cash Out right now.');
    } finally {
      setCashoutBusyId(null);
    }
  }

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
      source:
        s.oddsSource === 'EXTERNAL_PROVIDER' ? 'EXTERNAL_PROVIDER' : 'INDEPENDENT_ENGINE',
    }));
    onLoadSelections(mapped);
    setError(null);
    setNotice(`Reloaded ${mapped.length} selection${mapped.length === 1 ? '' : 's'} into your Betslip.`);
  }

  async function handleLookupCode() {
    const clean = codeQuery.replace(/\s+/g, '').trim().toUpperCase();
    if (!clean) {
      setError('Enter a 7-character STRIKEBET booking code (e.g. K9W4M2R).');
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
    setError(null);
    setNotice(
      available.length < booking.selections.length
        ? `Added ${available.length} of ${booking.selections.length} available selections from ${booking.code} to your Betslip.`
        : `Added ${mapped.length} selections from ${booking.code} to your Betslip.`
    );
  }

  async function copyText(text: string, label: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setError(null);
      setCopiedCode(text);
      setNotice(`Copied ${label} (${text}).`);
      window.setTimeout(() => setCopiedCode((prev) => (prev === text ? null : prev)), 2000);
    } else {
      setError('Clipboard copy is unavailable in this browser.');
    }
  }

  async function shareReceipt(text: string, code: string) {
    try {
      if (navigator.share) {
        await navigator.share({ title: `STRIKEBET ${code}`, text });
        return;
      }
      const ok = await copyToClipboard(text);
      if (ok) {
        setError(null);
        setNotice(`Copied share details for ${code} — paste into WhatsApp or Telegram.`);
      }
    } catch {
      // User dismissed share sheet
    }
  }

  async function saveBetImage(bet: BetRecord) {
    setSavingId(bet.id);
    try {
      const name = await downloadReceiptPng(receiptFromBet(bet));
      setError(null);
      setNotice(`Downloaded ${name}`);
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
      setError(null);
      setNotice(`Downloaded ${name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create booking slip image.');
    } finally {
      setSavingId(null);
    }
  }

  const liveOpenBetsCount = openBets.filter((b) =>
    b.selections.some((s) => {
      const t = computeLegTiming(s, nowMs);
      return t.state === 'LIVE' || t.state === 'HT';
    })
  ).length;

  const filteredOpenBets = openBets.filter((b) => {
    if (openFilter === 'LIVE') {
      return b.selections.some((s) => {
        const t = computeLegTiming(s, nowMs);
        return t.state === 'LIVE' || t.state === 'HT';
      });
    }
    if (openFilter === 'CASHOUT') {
      return cashoutSupported && b.cashoutAvailable !== false && getBetMaxQuote(b) >= 0.1;
    }
    return true;
  });

  type UnifiedHistoryEntry =
    | {
        kind: 'RUNNING';
        id: string;
        betId: string;
        outcome: 'RUNNING';
        sortMs: number;
        bet: BetRecord;
      }
    | {
        kind: 'SETTLED';
        id: string;
        betId: string;
        outcome: BetHistoryRecord['outcome'];
        sortMs: number;
        item: BetHistoryRecord;
      };

  const settledBetIds = new Set(historyItems.map((h) => h.betId));
  const unifiedHistoryEntries: UnifiedHistoryEntry[] = [
    ...openBets
      .filter((b) => !settledBetIds.has(b.id))
      .map((bet): UnifiedHistoryEntry => ({
        kind: 'RUNNING',
        id: `run_${bet.id}`,
        betId: bet.id,
        outcome: 'RUNNING',
        sortMs: Date.parse(bet.createdAt) || 0,
        bet,
      })),
    ...historyItems.map((item): UnifiedHistoryEntry => ({
      kind: 'SETTLED',
      id: item.id,
      betId: item.betId,
      outcome: item.outcome,
      sortMs: Date.parse(item.settledAt) || 0,
      item,
    })),
  ].sort((a, b) => b.sortMs - a.sortMs);

  const historyCounts = {
    ALL: unifiedHistoryEntries.length,
    RUNNING: unifiedHistoryEntries.filter((e) => e.outcome === 'RUNNING').length,
    WON: unifiedHistoryEntries.filter((e) => e.outcome === 'WON').length,
    CASHED_OUT: unifiedHistoryEntries.filter((e) => e.outcome === 'CASHED_OUT').length,
    LOST: unifiedHistoryEntries.filter((e) => e.outcome === 'LOST').length,
    VOID: unifiedHistoryEntries.filter((e) => e.outcome === 'VOID').length,
    CANCELLED: unifiedHistoryEntries.filter((e) => e.outcome === 'CANCELLED').length,
  };

  const filteredHistoryEntries =
    historyFilter === 'ALL'
      ? unifiedHistoryEntries
      : unifiedHistoryEntries.filter((e) => e.outcome === historyFilter);

  function renderCodeCard(card: BookingCodeRecord) {
    const isCopied = copiedCode === card.code;
    return (
      <article
        key={card.id}
        className="overflow-hidden rounded-[6px] border border-[#E4E7EC] bg-white shadow-[0_2px_10px_rgba(15,23,42,0.06)]"
      >
        {/* Mint-Green Header Strip: CODE | Folds: N | Odds: X.XX */}
        <div className="flex items-center justify-between gap-2 bg-[#D8EBD9] px-3.5 py-2">
          <button
            type="button"
            onClick={() => void copyText(card.code, 'booking code')}
            title="Tap to copy 7-character booking code"
            className="inline-flex items-center gap-1.5 font-sans text-[16px] font-black tracking-wide text-[#1E232B] hover:text-[#0D9737]"
          >
            <span>{card.code}</span>
            {isCopied ? (
              <Check className="h-3.5 w-3.5 text-[#0D9737]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#52606D]" />
            )}
          </button>

          <div className="flex items-baseline gap-1 text-[12.5px] font-medium text-[#5B6470]">
            <span>Folds:</span>
            <span className="font-sans text-[16px] font-extrabold tabular-nums text-[#1E232B]">
              {card.folds ?? card.selections.length}
            </span>
          </div>

          <div className="flex items-baseline gap-1 text-[12.5px] font-medium text-[#5B6470]">
            <span>Odds:</span>
            <span className="font-sans text-[16px] font-extrabold tabular-nums text-[#1E232B]">
              {card.combinedOdds.toFixed(2)}
            </span>
          </div>
        </div>

        {/* Scrollable Match Legs List */}
        <div className="max-h-[260px] divide-y divide-[#F1F3F5] overflow-y-auto bg-white px-3 py-1">
          {card.selections.map((leg, i) => {
            const isClosed = leg.available === false;
            const isLive = leg.matchStatus === 'LIVE' || leg.matchStatus === 'HT';
            return (
              <div
                key={`${leg.fixtureId}-${i}`}
                className={`flex items-center justify-between gap-2.5 py-2 ${isClosed ? 'opacity-65' : ''}`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <LegLeagueIcon
                    logoUrl={leg.leagueLogoUrl}
                    badgeCode={leg.leagueBadgeCode}
                    leagueName={leg.leagueName}
                    accentColor={leg.leagueAccentColor}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[10.5px] font-semibold text-[#6B7280]">
                      {leg.leagueName}
                    </div>
                    <div className="truncate leading-snug">
                      <span className="text-[13.5px] font-extrabold tabular-nums text-[#1E232B]">
                        {leg.selectionLabel} @{(leg.currentOdds ?? leg.oddsTaken).toFixed(2)}
                      </span>
                      <span className="mx-1.5 text-[#CBD2D9]">|</span>
                      <span className="text-[12.5px] font-medium text-[#8B939E]">
                        {leg.marketLabel}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[12.5px] font-medium text-[#2E3440]">
                      {leg.homeTeam && leg.awayTeam ? (
                        <>
                          <span>{leg.homeTeam}</span>
                          <span className="mx-1 font-normal text-[#9CA3AF]">vs</span>
                          <span>{leg.awayTeam}</span>
                        </>
                      ) : (
                        leg.matchLabel
                      )}
                    </div>
                    {isClosed && (
                      <div className="mt-0.5 truncate text-[10.5px] font-semibold text-[#C81220]">
                        {leg.unavailableReason || 'Closed / expired'}
                      </div>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right text-[11.5px] font-medium whitespace-nowrap tabular-nums text-[#8B939E]">
                  {isClosed ? (
                    <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-neutral-600">
                      Closed
                    </span>
                  ) : isLive ? (
                    <span className="inline-flex items-center gap-1 rounded bg-[#E41827] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                      {leg.matchStatus === 'HT'
                        ? 'HT'
                        : `LIVE ${leg.liveMinute ? `${leg.liveMinute}'` : ''}`}{' '}
                      · {leg.homeScore ?? 0}-{leg.awayScore ?? 0}
                    </span>
                  ) : (
                    formatCompactKickoff(leg.kickoffAt)
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom Footer Strip: Share + Copy + Image | Green Add to Betslip */}
        <div className="flex items-stretch justify-between border-t border-[#ECEFF2] bg-[#F4F6F8]">
          <div className="flex flex-1 items-center gap-2.5 px-3.5">
            <button
              type="button"
              onClick={() =>
                void shareReceipt(formatBookingShareText(receiptFromBooking(card)), card.code)
              }
              className="inline-flex min-h-[42px] items-center gap-1.5 text-[13.5px] font-bold text-[#0D9737] transition-colors hover:text-[#0A812E]"
            >
              <Share2 className="h-4 w-4" />
              <span>Share</span>
            </button>

            <button
              type="button"
              onClick={() => void copyText(card.code, 'booking code')}
              aria-label={`Copy booking code ${card.code}`}
              title="Copy 7-character code"
              className="inline-flex min-h-[36px] items-center gap-1 rounded px-2 text-[11.5px] font-semibold text-[#5B6470] transition-colors hover:bg-white hover:text-[#1E232B]"
            >
              {isCopied ? <Check className="h-3.5 w-3.5 text-[#0D9737]" /> : <Copy className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isCopied ? 'Copied' : 'Copy'}</span>
            </button>

            <button
              type="button"
              disabled={savingId === card.id}
              onClick={() => void saveBookingImage(card)}
              aria-label={`Download booking image ${card.code}`}
              title="Download booking slip PNG"
              className="inline-flex min-h-[36px] items-center gap-1 rounded px-2 text-[11.5px] font-semibold text-[#5B6470] transition-colors hover:bg-white hover:text-[#1E232B] disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Image</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => loadBookingIntoSlip(card)}
            className="min-h-[42px] shrink-0 whitespace-nowrap bg-[#0D9737] px-5 text-[14px] font-bold text-white transition-colors hover:bg-[#0A812E] active:bg-[#086F27]"
          >
            Add to Betslip
          </button>
        </div>
      </article>
    );
  }

  function renderOpenTicketCard(bet: BetRecord) {
    const detailsHidden = Boolean(collapsedDetails[bet.id]);
    const hasStartedLeg = bet.selections.some((s) => {
      const t = computeLegTiming(s, nowMs);
      return t.state === 'LIVE' || t.state === 'HT' || t.state === 'FT';
    });
    const codeLabel = bet.bookingCode || bet.reference;
    const isCopied = copiedCode === codeLabel;

    return (
      <article
        key={bet.id}
        className="overflow-hidden rounded-[6px] border border-[#DFE3E8] bg-white shadow-[0_1px_5px_rgba(15,23,42,0.06)]"
      >
        {/* Top Ticket Header: Singles / Multiple (N) | Rebet | Code/Image | Share */}
        <div className="flex items-center justify-between gap-2 border-b border-[#ECEFF2] px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-[16px] font-bold tracking-tight text-[#1E232B] truncate">
              {bet.betType === 'SINGLE'
                ? 'Singles'
                : `Multiple (${bet.selections.length})`}
            </h3>
            {bet.bookingCode && (
              <button
                type="button"
                onClick={() => void copyText(bet.bookingCode!, 'booking code')}
                title="Copy 7-character code"
                className="inline-flex items-center gap-1 rounded bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#4B5563] hover:text-[#0B7A2C]"
              >
                <span>{bet.bookingCode}</span>
                {isCopied ? (
                  <Check className="h-3 w-3 text-[#0D9737]" />
                ) : (
                  <Copy className="h-2.5 w-2.5" />
                )}
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center text-[13px] font-semibold">
            <button
              type="button"
              onClick={() => handleRebet(bet)}
              className="inline-flex items-center gap-1.5 pr-3 text-[#1E232B] transition-colors hover:text-[#0D9737]"
            >
              <RotateCcw className="h-4 w-4 text-[#0D9737]" />
              <span>Rebet</span>
            </button>

            <button
              type="button"
              disabled={savingId === bet.id}
              onClick={() => void saveBetImage(bet)}
              title="Download ticket PNG"
              className="inline-flex items-center gap-1 border-l border-[#E5E7EB] px-3 text-[#1E232B] transition-colors hover:text-[#0D9737] disabled:opacity-50"
            >
              <Download className="h-4 w-4 text-[#0D9737]" />
              <span className="hidden sm:inline">Slip</span>
            </button>

            <button
              type="button"
              onClick={() =>
                void shareReceipt(formatBookingShareText(receiptFromBet(bet)), codeLabel)
              }
              aria-label="Share ticket"
              title="Share ticket"
              className="inline-flex items-center border-l border-[#E5E7EB] pl-3 text-[#0D9737] transition-opacity hover:opacity-75"
            >
              <Share2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Match Legs Body (Collapsible) */}
        <div className="px-4 pt-3.5 pb-2.5">
          {!detailsHidden && (
            <div className="space-y-4">
              {bet.selections.map((leg, idx) => {
                const timing = computeLegTiming(leg, nowMs);
                const matchTitle =
                  leg.homeTeam && leg.awayTeam
                    ? `${leg.homeTeam} v ${leg.awayTeam}`
                    : leg.matchLabel.replace(/\s+vs\.?\s+/i, ' v ');

                return (
                  <div
                    key={`${leg.fixtureId}-${idx}`}
                    className={idx > 0 ? 'border-t border-[#F1F3F5] pt-3.5' : ''}
                  >
                    <div className="flex items-start gap-3">
                      {/* Left clock / status icon */}
                      <div className="mt-6 shrink-0">
                        {leg.status === 'WON' ? (
                          <CheckCircle2 className="h-4 w-4 text-[#0D9737]" />
                        ) : (
                          <Clock className="h-4 w-4 text-[#9CA3AF]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        {/* Line 1: (dot) Selection @ Odds   MARKET NAME */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="inline-flex items-center gap-1.5 text-[15px] font-extrabold tracking-tight text-[#111827] tabular-nums">
                            <CircleDot className="h-3.5 w-3.5 shrink-0 text-[#1F2937]" />
                            <span>
                              {leg.selectionLabel} @ {leg.oddsTaken.toFixed(2)}
                            </span>
                          </span>
                          <span className="text-[12.5px] font-medium uppercase tracking-wide text-[#8B939E]">
                            {leg.marketLabel}
                          </span>
                        </div>

                        {/* Line 2: Underlined Match Title */}
                        <div>
                          <span className="text-[14px] font-medium text-[#1F2937] underline decoration-[#4B5563] underline-offset-[3px]">
                            {matchTitle}
                          </span>
                        </div>

                        {/* Line 3: Kickoff Date/Time (DD/MM/YYYY, HH:mm) */}
                        <div className="text-[12.5px] font-normal tabular-nums text-[#6B7280]">
                          {formatTicketKickoff(leg.kickoffAt)}
                        </div>

                        {/* Line 4: LIVE Pill + Elapsed Match Clock OR Pre-Match Countdown Clock */}
                        {timing.state === 'LIVE' || timing.state === 'HT' ? (
                          <div className="space-y-1 pt-0.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E11D48] px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide text-white shadow-xs">
                                <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                                <span>{timing.livePillText}</span>
                              </span>
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#FECDD3] bg-[#FFF1F2] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#BE123C]">
                                <Clock className="h-3 w-3" />
                                <span>{timing.elapsedClock}</span>
                              </span>
                            </div>
                            <div className="text-[12.5px] font-medium tabular-nums text-[#6B7280]">
                              Score: {timing.scoreText}
                            </div>
                          </div>
                        ) : timing.state === 'FT' ? (
                          <div className="space-y-1 pt-0.5">
                            <span className="inline-flex items-center rounded-full bg-[#374151] px-2.5 py-0.5 text-[11px] font-bold text-white">
                              FT · Settling
                            </span>
                            <div className="text-[12.5px] font-medium tabular-nums text-[#6B7280]">
                              Score: {timing.scoreText}
                            </div>
                          </div>
                        ) : (
                          <div className="pt-0.5">
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-[#F3F4F6] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#374151]">
                              <Clock className="h-3 w-3 text-[#0B7A2C]" />
                              <span>Starts in {timing.countdownText}</span>
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Right-aligned Hide / Show Match Details toggle */}
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() =>
                setCollapsedDetails((prev) => ({ ...prev, [bet.id]: !prev[bet.id] }))
              }
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#6B7280] transition-colors hover:text-[#1E232B]"
            >
              <span>{detailsHidden ? 'Show Match Details' : 'Hide Match Details'}</span>
              {detailsHidden ? (
                <ChevronDown className="h-4 w-4 text-[#1E232B]" />
              ) : (
                <ChevronUp className="h-4 w-4 text-[#1E232B]" />
              )}
            </button>
          </div>
        </div>

        {/* Stake / Pot. Win + Full & Partial Cash Out Footer */}
        <div className="border-t border-[#ECEFF2] px-4 pb-4 pt-3">
          <div className="space-y-1.5 text-[14px]">
            <div className="flex items-center justify-between">
              <span className="text-[#6B7280]">Stake</span>
              <span className="font-bold tabular-nums text-[#111827]">
                {formatPlainAmount(bet.stakeGhs)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#6B7280]">Pot. Win</span>
              <span className="font-bold tabular-nums text-[#111827]">
                {formatPlainAmount(bet.potentialWinGhs)}
              </span>
            </div>
          </div>

          {(() => {
            const maxQuote = getBetMaxQuote(bet);
            const canCashout = cashoutSupported && bet.cashoutAvailable !== false && maxQuote >= 0.1;
            const partialExpanded = partialOpenBetId === bet.id;
            const defaultPartial = Math.round(Math.max(0.1, maxQuote * 0.5) * 100) / 100;
            const rawPartialStr = partialAmounts[bet.id] ?? defaultPartial.toFixed(2);
            const parsedPartial = Number(rawPartialStr);
            const validPartial =
              Number.isFinite(parsedPartial) &&
              parsedPartial >= 0.1 &&
              parsedPartial <= maxQuote + 0.005;

            return (
              <div className="mt-3.5 space-y-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={cashoutBusyId === bet.id || !canCashout}
                    onClick={() => void requestCashout(bet)}
                    className="flex h-11 flex-1 items-center justify-center rounded-[4px] bg-[#0B7A2C] px-4 text-[14px] font-bold text-white transition-colors hover:bg-[#096424] active:bg-[#07531E] disabled:opacity-55"
                  >
                    {cashoutBusyId === bet.id
                      ? 'Cashing Out...'
                      : canCashout
                        ? `Cash Out GH₵ ${formatPlainAmount(maxQuote)}`
                        : 'Cash Out Unavailable'}
                  </button>
                  {canCashout && (
                    <button
                      type="button"
                      disabled={cashoutBusyId === bet.id}
                      onClick={() => {
                        setPartialOpenBetId((prev) => (prev === bet.id ? null : bet.id));
                        if (!partialAmounts[bet.id]) {
                          setPartialAmounts((prev) => ({
                            ...prev,
                            [bet.id]: defaultPartial.toFixed(2),
                          }));
                        }
                      }}
                      className={`h-11 shrink-0 rounded-[4px] border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                        partialExpanded
                          ? 'border-[#0B7A2C] bg-[#0B7A2C]/10 text-[#0B7A2C]'
                          : 'border-[#D1D5DB] bg-[#F9FAFB] text-[#1F2937] hover:border-[#0B7A2C]'
                      }`}
                    >
                      Partial
                    </button>
                  )}
                </div>

                {partialExpanded && canCashout && (
                  <div className="space-y-2.5 rounded-[6px] border border-[#DCE5DE] bg-[#F6FAF7] p-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#1E232B]">Partial Cash Out Amount</span>
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-[#0B7A2C]">
                        Max: GH₵ {formatPlainAmount(maxQuote)}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5">
                      {[25, 50, 75, 100].map((pct) => {
                        const val = Math.round(Math.max(0.1, maxQuote * (pct / 100)) * 100) / 100;
                        return (
                          <button
                            key={pct}
                            type="button"
                            onClick={() =>
                              setPartialAmounts((prev) => ({
                                ...prev,
                                [bet.id]: val.toFixed(2),
                              }))
                            }
                            className="h-8 rounded-[4px] border border-[#CBD5E1] bg-white font-mono text-[11px] font-bold text-[#1E232B] hover:border-[#0B7A2C] hover:text-[#0B7A2C]"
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
                        max={maxQuote}
                        step={0.1}
                        value={
                          Number.isFinite(parsedPartial)
                            ? Math.min(maxQuote, Math.max(0.1, parsedPartial))
                            : defaultPartial
                        }
                        onChange={(e) =>
                          setPartialAmounts((prev) => ({
                            ...prev,
                            [bet.id]: Number(e.target.value).toFixed(2),
                          }))
                        }
                        className="h-2 flex-1 cursor-pointer accent-[#0B7A2C]"
                      />
                      <div className="relative w-28 shrink-0">
                        <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] font-bold text-[#6B7280]">
                          GH₵
                        </span>
                        <input
                          type="number"
                          min={0.1}
                          max={maxQuote}
                          step={0.1}
                          value={rawPartialStr}
                          onChange={(e) =>
                            setPartialAmounts((prev) => ({
                              ...prev,
                              [bet.id]: e.target.value,
                            }))
                          }
                          className="h-9 w-full rounded-[4px] border border-[#D1D5DB] bg-white pl-10 pr-2 font-mono text-xs font-bold tabular-nums text-[#1E232B] outline-none focus:border-[#0B7A2C]"
                        />
                      </div>
                    </div>

                    <p className="text-[11px] leading-snug text-[#4B5563]">
                      Your ticket will settle immediately as <strong>Cashed Out</strong> and{' '}
                      <strong className="font-mono text-[#0B7A2C]">
                        GH₵ {formatPlainAmount(validPartial ? parsedPartial : 0)}
                      </strong>{' '}
                      will be added directly to your balance.
                    </p>

                    <button
                      type="button"
                      disabled={cashoutBusyId === bet.id || !validPartial}
                      onClick={() =>
                        void requestCashout(bet, {
                          amountGhs: Math.round(parsedPartial * 100) / 100,
                          isPartial: parsedPartial < maxQuote - 0.005,
                        })
                      }
                      className="flex h-10 w-full items-center justify-center rounded-[4px] bg-[#14171C] px-4 text-xs font-bold text-white transition-colors hover:bg-[#232830] disabled:opacity-45"
                    >
                      {cashoutBusyId === bet.id
                        ? 'Processing Partial Cash Out...'
                        : `Confirm Partial Cash Out · GH₵ ${formatPlainAmount(validPartial ? parsedPartial : 0)}`}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {!hasStartedLeg && (
            <div className="mt-2 flex items-center justify-between text-[11.5px] text-[#6B7280]">
              <span>Pre-match bet · Auto-settles at FT</span>
              <button
                type="button"
                onClick={() => void cancelBet(bet.id)}
                className="font-semibold text-[#DC2626] hover:underline"
              >
                Cancel Bet
              </button>
            </div>
          )}
        </div>
      </article>
    );
  }

  return (
    <div className="-mx-4 -mt-5 min-h-[calc(100vh-4rem)] bg-[#F5F6F8] text-[#1E232B] lg:mx-0 lg:mt-0 lg:min-h-0 lg:overflow-hidden lg:rounded-xl lg:border lg:border-neutral-200 lg:shadow-sm">
      {/* Dark Charcoal Header Bar matching reference */}
      <div className="bg-[#232830] text-white">
        {/* Top Row: ? How to Cashout? | Avatar + Gold Balance (or Register | Login) */}
        <div className="flex items-center justify-between gap-2 px-4 pb-3.5 pt-3.5">
          <button
            type="button"
            onClick={() => setCashoutModalOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-[13.5px] font-semibold text-white/95 transition-opacity hover:opacity-80 whitespace-nowrap shrink-0"
          >
            <HelpCircle className="h-4.5 w-4.5 shrink-0" strokeWidth={2} />
            <span>How to Cashout?</span>
          </button>

          {user ? (
            <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
              <button
                type="button"
                onClick={() => setLookupPanelOpen((prev) => !prev)}
                title="Find 7-character booking code"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/90 hover:bg-white/20"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-[10px] font-black text-white ring-1 ring-white/25">
                  SB
                </span>
                <span className="font-sans text-[14.5px] font-extrabold tracking-tight tabular-nums text-[#FACC15]">
                  {formatGhs(wallet?.availableBalance ?? 0)}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 text-[14px] font-semibold whitespace-nowrap shrink-0">
              <button
                type="button"
                onClick={() => {
                  if (onOpenRegister) onOpenRegister();
                  else onRequireAuth();
                }}
                className="min-h-[36px] text-white transition-opacity hover:opacity-80"
              >
                Register
              </button>
              <span className="h-4 w-px bg-white/35" aria-hidden="true" />
              <button
                type="button"
                onClick={onRequireAuth}
                className="min-h-[36px] text-white transition-opacity hover:opacity-80"
              >
                Login
              </button>
            </div>
          )}
        </div>

        {/* Bottom 2-Tab Bar Flush to Bottom Edge: Open Bets (N) | Bet History */}
        <div className="grid grid-cols-2 gap-2.5 px-5">
          <button
            type="button"
            onClick={() => {
              setTab('OPEN');
              if (openFilter === 'SAVED_CODES') setOpenFilter('ALL');
            }}
            className={`h-11 rounded-t-[6px] text-[14.5px] font-bold transition-colors whitespace-nowrap ${
              tab === 'OPEN' || tab === 'BOOKINGS'
                ? 'bg-[#F5F6F8] text-[#1E232B]'
                : 'bg-[#3B4049] text-white hover:bg-[#494F5A]'
            }`}
          >
            Open Bets{user ? ` (${openBets.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('HISTORY');
              void loadAll(true);
            }}
            className={`h-11 rounded-t-[6px] text-[14.5px] font-bold transition-colors whitespace-nowrap ${
              tab === 'HISTORY'
                ? 'bg-[#F5F6F8] text-[#1E232B]'
                : 'bg-[#3B4049] text-white hover:bg-[#494F5A]'
            }`}
          >
            Bet History
            {user && unifiedHistoryEntries.length > 0 ? ` (${unifiedHistoryEntries.length})` : ''}
          </button>
        </div>
      </div>

      {/* Feedback Banners */}
      {(error || notice) && (
        <div className="space-y-2 bg-[#F5F6F8] px-3.5 pt-3">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="flex-1">{error}</span>
              <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {notice && !error && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9737]" />
              <span className="flex-1">{notice}</span>
              <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Optional Collapsible 7-Character Code Lookup Bar */}
      {lookupPanelOpen && (
        <div className="border-b border-[#E6E9EE] bg-white px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B939E]" />
              <input
                type="text"
                value={codeQuery}
                onChange={(e) => setCodeQuery(e.target.value.toUpperCase())}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleLookupCode();
                }}
                placeholder="Enter 7-character booking code (e.g. K9W4M2R)"
                className="h-10 w-full rounded-[4px] border border-[#D1D5DB] bg-[#FAFAFB] pl-9 pr-3 font-mono text-xs uppercase tracking-wider text-[#1E232B] outline-none focus:border-[#0D9737]"
              />
            </div>
            <button
              type="button"
              disabled={lookupLoading}
              onClick={() => void handleLookupCode()}
              className="h-10 shrink-0 rounded-[4px] bg-[#0D9737] px-4 text-xs font-bold text-white hover:bg-[#0A812E] disabled:opacity-50"
            >
              {lookupLoading ? 'Finding...' : 'Load Code'}
            </button>
          </div>
          {lookupResult && (
            <div className="mt-3">{renderCodeCard(lookupResult)}</div>
          )}
        </div>
      )}

      {/* Upper Open Bets / Bet History Content Area */}
      <section className="bg-[#F5F6F8]">
        {!user ? (
          /* Logged-Out Prompt */
          <div className="px-6 py-12 text-center">
            <p className="mx-auto max-w-[260px] text-[15.5px] font-medium leading-[1.45] text-[#22262E]">
              {tab === 'HISTORY' ? (
                <>
                  Please Log In to see your
                  <br />
                  Bet History and Settled Bets
                </>
              ) : (
                <>
                  Please Log In to see your
                  <br />
                  Open Bets and Cashout Bets
                </>
              )}
            </p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="mt-5 inline-flex min-h-[40px] min-w-[104px] items-center justify-center rounded-[3px] border border-[#0D9737] bg-white px-7 py-2 text-[14.5px] font-semibold text-[#0D9737] transition-colors hover:bg-[#0D9737]/5 active:bg-[#0D9737]/10"
            >
              Login
            </button>
          </div>
        ) : (
          <div className="space-y-3 px-3.5 py-3.5">
            {/* Reference Filter Bar: All | Cashout Available | Live Games | Saved Codes + View Icons */}
            {(tab === 'OPEN' || tab === 'BOOKINGS') && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {(
                      [
                        ['ALL', 'All'],
                        ['CASHOUT', 'Cashout Available'],
                        [
                          'LIVE',
                          liveOpenBetsCount > 0
                            ? `Live Games (${liveOpenBetsCount})`
                            : 'Live Games',
                        ],
                        ['SAVED_CODES', `Codes (${bookings.length})`],
                      ] as Array<[OpenFilter, string]>
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setOpenFilter(id);
                          setTab(id === 'SAVED_CODES' ? 'BOOKINGS' : 'OPEN');
                        }}
                        className={`h-8 shrink-0 rounded-[4px] px-3 text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                          openFilter === id
                            ? 'bg-[#2B3038] text-white'
                            : 'bg-[#E5E7EB] text-[#374151] hover:bg-[#D8DCE2]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 pl-1">
                    <button
                      type="button"
                      onClick={() => setCompactView(false)}
                      aria-label="Ticket view"
                      className={`flex h-7 w-7 items-center justify-center rounded ${
                        !compactView ? 'text-[#0D9737]' : 'text-[#9CA3AF]'
                      }`}
                    >
                      <ReceiptText className="h-4.5 w-4.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCompactView(true)}
                      aria-label="Compact grid view"
                      className={`flex h-7 w-7 items-center justify-center rounded ${
                        compactView ? 'text-[#0D9737]' : 'text-[#9CA3AF]'
                      }`}
                    >
                      <LayoutGrid className="h-4.5 w-4.5" />
                    </button>
                  </div>
                </div>

                {/* Dismissible Auto Cashout Info Strip */}
                {showAutoCashoutBanner && tab === 'OPEN' && (
                  <div className="flex items-center justify-between gap-2 rounded-[6px] border border-[#E2E6EB] bg-white px-3.5 py-2.5 text-[13px] text-[#1F2937] shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                    <div className="flex items-center gap-1.5">
                      <span>
                        Set a rule to <strong className="font-bold">Auto Cashout</strong> your bet.
                      </span>
                      <button
                        type="button"
                        onClick={() => setCashoutModalOpen(true)}
                        aria-label="Auto Cashout information"
                        className="text-[#6B7280] hover:text-[#1E232B]"
                      >
                        <Info className="h-4 w-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAutoCashoutBanner(false)}
                      aria-label="Dismiss Auto Cashout banner"
                      className="text-[#6B7280] hover:text-[#1E232B]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </>
            )}

            {/* Complete Bet History Filters: All | Running | Won | Cashed Out | Lost | Void */}
            {tab === 'HISTORY' && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                {(
                  [
                    ['ALL', 'All Tickets'],
                    ['RUNNING', 'Running'],
                    ['WON', 'Won'],
                    ['CASHED_OUT', 'Cashed Out'],
                    ['LOST', 'Lost'],
                    ['VOID', 'Void'],
                    ...(historyCounts.CANCELLED > 0 ? ([['CANCELLED', 'Cancelled']] as const) : []),
                  ] as Array<
                    [
                      'ALL' | 'RUNNING' | 'WON' | 'CASHED_OUT' | 'LOST' | 'VOID' | 'CANCELLED',
                      string,
                    ]
                  >
                ).map(([st, label]) => {
                  const cnt = historyCounts[st];
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setHistoryFilter(st)}
                      className={`rounded-[4px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                        historyFilter === st
                          ? 'bg-[#2B3038] text-white'
                          : 'border border-[#DDE1E6] bg-white text-[#5B6470] hover:text-[#1E232B]'
                      }`}
                    >
                      {label}
                      {cnt > 0 ? ` (${cnt})` : ''}
                    </button>
                  );
                })}
              </div>
            )}

            {loading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-44 animate-pulse rounded-[6px] bg-neutral-200" />
                ))}
              </div>
            ) : tab === 'OPEN' ? (
              filteredOpenBets.length === 0 ? (
                <div className="rounded-[6px] border border-[#E5E8EC] bg-white px-5 py-8 text-center">
                  <p className="text-[14.5px] font-semibold text-[#1E232B]">
                    {openFilter === 'LIVE'
                      ? 'No Live Open Bets right now'
                      : openFilter === 'CASHOUT'
                        ? 'No Cashout-eligible bets right now'
                        : 'No Open Bets right now'}
                  </p>
                  <p className="mt-1 text-xs text-[#6B7280]">
                    {openFilter === 'ALL'
                      ? 'Pick matches from Recommended Football Codes below or place a bet to track it live here.'
                      : 'Switch back to All to see all of your open tickets.'}
                  </p>
                </div>
              ) : (
                <div
                  className={
                    compactView
                      ? 'grid grid-cols-1 gap-3 md:grid-cols-2'
                      : 'space-y-3.5'
                  }
                >
                  {filteredOpenBets.map((bet) => renderOpenTicketCard(bet))}
                </div>
              )
            ) : tab === 'BOOKINGS' ? (
              bookings.length === 0 ? (
                <div className="rounded-[6px] border border-[#E5E8EC] bg-white px-5 py-8 text-center text-xs text-[#6B7280]">
                  No saved 7-character booking codes yet. Build a slip and tap{' '}
                  <strong className="text-[#1E232B]">Generate Booking Code</strong>.
                </div>
              ) : (
                <div className="space-y-3">{bookings.map((bk) => renderCodeCard(bk))}</div>
              )
            ) : filteredHistoryEntries.length === 0 ? (
              <div className="rounded-[6px] border border-[#E5E8EC] bg-white px-5 py-8 text-center text-xs text-[#6B7280]">
                No{' '}
                {historyFilter === 'ALL'
                  ? 'tickets'
                  : historyFilter === 'CASHED_OUT'
                    ? 'cashed out tickets'
                    : `${historyFilter.toLowerCase()} tickets`}{' '}
                found yet.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredHistoryEntries.map((entry) => {
                  if (entry.kind === 'RUNNING') {
                    const bet = entry.bet;
                    const maxQuote = getBetMaxQuote(bet);
                    const hasLiveLeg = bet.selections.some((s) => {
                      const t = computeLegTiming(s, nowMs);
                      return t.state === 'LIVE' || t.state === 'HT';
                    });
                    return (
                      <article
                        key={entry.id}
                        className="overflow-hidden rounded-[6px] border border-[#DCE5DE] bg-white shadow-[0_2px_8px_rgba(15,23,42,0.05)]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#EEF6F0] px-3.5 py-2 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#1E232B]">
                              {bet.bookingCode || bet.reference}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#5B6470]">
                              <Clock className="h-3 w-3" />
                              {formatGhanaDateTime(bet.createdAt)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {hasLiveLeg && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#E11D48] px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
                                <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                                LIVE
                              </span>
                            )}
                            <span className="text-xs font-extrabold uppercase text-[#B45309]">
                              RUNNING
                            </span>
                          </div>
                        </div>

                        <div className="divide-y divide-[#F1F3F5] px-3.5 py-1.5">
                          {bet.selections.map((leg, i) => {
                            const timing = computeLegTiming(leg, nowMs);
                            return (
                              <div
                                key={`${leg.fixtureId}-${i}`}
                                className="flex items-center justify-between gap-2 py-1.5 text-xs"
                              >
                                <div className="min-w-0 truncate">
                                  <span className="font-bold text-[#1E232B]">{leg.matchLabel}</span>
                                  <span className="ml-2 text-[#6B7280]">
                                    {leg.marketLabel}: {leg.selectionLabel}
                                  </span>
                                  {(timing.state === 'LIVE' || timing.state === 'HT') && (
                                    <span className="ml-2 font-mono text-[11px] font-bold text-[#E11D48]">
                                      ({timing.scoreText})
                                    </span>
                                  )}
                                </div>
                                <span className="shrink-0 font-mono font-bold tabular-nums text-[#1E232B]">
                                  {leg.oddsTaken.toFixed(2)}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF2] bg-[#F4F6F8] px-3.5 py-2 text-xs font-mono tabular-nums text-[#1E232B]">
                          <div className="flex flex-wrap items-center gap-3">
                            <span>Stake: {formatGhs(bet.stakeGhs)}</span>
                            <span>Odds: {bet.combinedOdds.toFixed(2)}</span>
                            <span className="font-extrabold text-[#0D9737]">
                              Pot. Win: {formatGhs(bet.potentialWinGhs)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setTab('OPEN');
                              setOpenFilter('ALL');
                            }}
                            className="rounded-[4px] bg-[#0B7A2C] px-2.5 py-1 font-sans text-[11px] font-bold text-white transition-colors hover:bg-[#096424]"
                          >
                            {cashoutSupported && bet.cashoutAvailable !== false && maxQuote >= 0.1
                              ? `Cash Out ${formatGhs(maxQuote)}`
                              : 'Track Live'}
                          </button>
                        </div>
                      </article>
                    );
                  }

                  const item = entry.item;
                  const isWinOrCashout = item.outcome === 'WON' || item.outcome === 'CASHED_OUT';
                  const outcomeLabel =
                    item.outcome === 'CASHED_OUT'
                      ? item.isPartialCashout
                        ? 'PARTIAL CASHOUT'
                        : 'CASHED OUT'
                      : item.outcome;
                  return (
                    <article
                      key={item.id}
                      className="overflow-hidden rounded-[6px] border border-[#E4E7EC] bg-white shadow-[0_2px_8px_rgba(15,23,42,0.05)]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#ECEFF3] px-3.5 py-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#1E232B]">
                            {item.bookingCode || item.reference}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#5B6470]">
                            <Clock className="h-3 w-3" />
                            {formatGhanaDateTime(item.settledAt)}
                          </span>
                        </div>
                        <span
                          className={`text-xs font-extrabold uppercase ${
                            item.outcome === 'WON'
                              ? 'text-[#0D9737]'
                              : item.outcome === 'CASHED_OUT'
                                ? 'text-[#0B7A2C]'
                                : item.outcome === 'LOST'
                                  ? 'text-[#E41827]'
                                  : 'text-[#5B6470]'
                          }`}
                        >
                          {outcomeLabel}
                        </span>
                      </div>

                      <div className="divide-y divide-[#F1F3F5] px-3.5 py-1.5">
                        {item.selections.map((leg, i) => (
                          <div key={i} className="flex items-center justify-between gap-2 py-1.5 text-xs">
                            <div className="min-w-0 truncate">
                              <span className="font-bold text-[#1E232B]">{leg.matchLabel}</span>
                              <span className="ml-2 text-[#6B7280]">
                                {leg.marketLabel}: {leg.selectionLabel}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono font-bold tabular-nums text-[#1E232B]">
                              {leg.oddsTaken.toFixed(2)}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFF2] bg-[#F4F6F8] px-3.5 py-2 text-xs font-mono tabular-nums text-[#1E232B]">
                        <span>Stake: {formatGhs(item.stakeGhs)}</span>
                        <span>Odds: {item.combinedOdds.toFixed(2)}</span>
                        <span
                          className={`font-extrabold ${
                            isWinOrCashout ? 'text-[#0D9737]' : 'text-[#1E232B]'
                          }`}
                        >
                          {item.outcome === 'CASHED_OUT'
                            ? 'Cashed Out: '
                            : item.outcome === 'VOID' || item.outcome === 'CANCELLED'
                              ? 'Refunded: '
                              : 'Final Return: '}
                          {formatGhs(item.finalReturnGhs)}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Recommended Football Codes Section */}
      <section className="border-t border-[#E6E9EE] bg-white">
        <button
          type="button"
          onClick={() => setRecommendedOpen((prev) => !prev)}
          className="flex w-full items-center justify-between px-4 py-3.5 text-left transition-colors hover:bg-[#FAFAFB]"
        >
          <div className="flex items-center gap-2.5">
            <RecommendedRibbonIcon />
            <h2 className="font-sans text-[18px] font-extrabold tracking-tight text-[#1E232B]">
              Recommended Football Codes
            </h2>
          </div>
          {recommendedOpen ? (
            <ChevronUp className="h-5 w-5 text-[#1E232B]" />
          ) : (
            <ChevronDown className="h-5 w-5 text-[#1E232B]" />
          )}
        </button>

        {recommendedOpen && (
          <div className="space-y-3.5 bg-[#F7F8FA] px-3.5 pb-6 pt-1">
            {recommendedLoading ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-64 animate-pulse rounded-[6px] bg-neutral-200/80" />
                ))}
              </div>
            ) : recommendedCodes.length === 0 ? (
              <div className="rounded-[6px] border border-[#E4E7EC] bg-white px-4 py-8 text-center text-xs text-[#6B7280]">
                No upcoming football fixtures available right now to build recommended codes.
              </div>
            ) : (
              recommendedCodes.map((card) => renderCodeCard(card))
            )}
          </div>
        )}
      </section>

      {/* How to Cashout? Modal */}
      {cashoutModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-sm rounded-xl bg-white p-5 text-[#1E232B] shadow-xl">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-3">
              <div className="flex items-center gap-2 font-bold text-sm">
                <HelpCircle className="h-4.5 w-4.5 text-[#0D9737]" />
                <span>How to Cashout?</span>
              </div>
              <button
                type="button"
                onClick={() => setCashoutModalOpen(false)}
                aria-label="Close Cashout info"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#4B5563]">
              <p>{cashoutNotice}</p>
              <p>
                Open tickets automatically switch to <strong>LIVE</strong> with a live match clock
                and score the moment kickoff begins, and winning bets are credited immediately to
                your STRIKEBET wallet as soon as official full-time results are confirmed.
              </p>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setCashoutModalOpen(false)}
                className="h-9 rounded-[4px] bg-[#0D9737] px-5 text-xs font-bold text-white hover:bg-[#0A812E]"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
