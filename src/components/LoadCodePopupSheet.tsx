import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileSearch,
  Info,
  ListPlus,
  Loader2,
  Pin,
  Radio,
  RefreshCw,
  Share2,
  Ticket,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch, cachedApiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import {
  copyToClipboard,
  formatBookingShareText,
  formatGhanaDateTime,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import { deriveVerifyCode, formatMoneyPlain } from '../lib/ticketFormatters';
import type {
  BetRecord,
  BookingCodeRecord,
  Fixture,
  PublicSettings,
  SlipSelection,
  UserProfile,
  Wallet,
} from '../types';
import { LeagueBadge } from './TeamCrest';

interface RecommendedBookingCode extends BookingCodeRecord {
  folds?: number;
  recommendedTitle?: string;
}

interface LoadCodePopupSheetProps {
  open: boolean;
  onClose: () => void;
  slipSelections: SlipSelection[];
  user: UserProfile | null;
  wallet: Wallet | null;
  settings: PublicSettings | null;
  onRequireAuth: () => void;
  onOpenRegister: () => void;
  onOpenDeposit: () => void;
  onLoadToBetSlip: (selections: SlipSelection[]) => void;
  onBetPlaced: (bet: BetRecord, wallet: Wallet, allPlacedBets?: BetRecord[]) => void;
  onOpenMyBets: (tab?: 'OPEN' | 'HISTORY' | 'BOOKINGS') => void;
  onOpenFixtureById?: (fixtureId: string) => void;
}

const PINNED_STORAGE_KEY = 'strikebet_pinned_booking_codes';
const QUICK_STAKES = [10, 20, 50, 100];

function formatCompactKickoff(iso?: string | null): string {
  if (!iso) return 'Upcoming';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Upcoming';
  const weekday = d.toLocaleDateString('en-GB', {
    timeZone: 'Africa/Accra',
    weekday: 'short',
  });
  const dayMonth = d.toLocaleDateString('en-GB', {
    timeZone: 'Africa/Accra',
    day: '2-digit',
    month: '2-digit',
  });
  const time = d.toLocaleTimeString('en-US', {
    timeZone: 'Africa/Accra',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${weekday}, ${dayMonth}, ${time}`;
}

function mapBookingToSlipSelections(booking: BookingCodeRecord): SlipSelection[] {
  return booking.selections
    .filter((s) => s.available !== false)
    .map((s) => ({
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
      originalOdds: s.oddsTaken,
      source: s.oddsSource,
    }));
}

export const LoadCodePopupSheet: React.FC<LoadCodePopupSheetProps> = ({
  open,
  onClose,
  slipSelections,
  user,
  wallet,
  settings,
  onRequireAuth,
  onOpenRegister,
  onOpenDeposit,
  onLoadToBetSlip,
  onBetPlaced,
  onOpenMyBets,
  onOpenFixtureById,
}) => {
  const [sportMode, setSportMode] = useState<'REAL' | 'SIM'>('REAL');
  const [activeTab, setActiveTab] = useState<'CODE_HUB' | 'MY_PINS' | 'MULTI_MAKER'>('CODE_HUB');
  const [recExpanded, setRecExpanded] = useState(false);
  const [recommended, setRecommended] = useState<RecommendedBookingCode[]>([]);
  const [recLoading, setRecLoading] = useState(false);
  const [pinnedCodes, setPinnedCodes] = useState<RecommendedBookingCode[]>(() => {
    try {
      const raw = localStorage.getItem(PINNED_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as RecommendedBookingCode[]) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Booking Code Lookup & Loaded Matches state
  const [codeInput, setCodeInput] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [loadingCode, setLoadingCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedCodeLabel, setLoadedCodeLabel] = useState<string | null>(null);
  const [loadedSelections, setLoadedSelections] = useState<SlipSelection[]>([]);
  const [closedLegsCount, setClosedLegsCount] = useState(0);

  // Multi Maker state
  const [multiCount, setMultiCount] = useState<number>(4);
  const [buildingMulti, setBuildingMulti] = useState(false);

  // Direct Staking state
  const [betMode, setBetMode] = useState<'SINGLE' | 'MULTIPLE'>('MULTIPLE');
  const [stakeInput, setStakeInput] = useState('20');
  const [placingBet, setPlacingBet] = useState(false);
  const [placedBet, setPlacedBet] = useState<BetRecord | null>(null);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setPlacedBet(null);
    window.setTimeout(() => {
      if (loadedSelections.length === 0) {
        inputRef.current?.focus();
      }
    }, 120);
  }, [open, loadedSelections.length]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setRecLoading(true);
    cachedApiFetch<{ recommended: RecommendedBookingCode[] }>('/api/bookings/recommended', 45_000)
      .then((res) => {
        if (!active) return;
        setRecommended(Array.isArray(res.recommended) ? res.recommended : []);
      })
      .catch(() => {
        if (!active) return;
        setRecommended([]);
      })
      .finally(() => {
        if (active) setRecLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  function persistPins(next: RecommendedBookingCode[]) {
    setPinnedCodes(next);
    try {
      localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next.slice(0, 20)));
    } catch {
      // ignore
    }
  }

  function togglePin(card: RecommendedBookingCode) {
    const exists = pinnedCodes.some((p) => p.code === card.code);
    if (exists) persistPins(pinnedCodes.filter((p) => p.code !== card.code));
    else persistPins([card, ...pinnedCodes]);
  }

  async function handleShareCard(card: RecommendedBookingCode) {
    await copyToClipboard(formatBookingShareText(receiptFromBooking(card)));
    setCopiedCode(card.code);
    window.setTimeout(() => setCopiedCode((prev) => (prev === card.code ? null : prev)), 1800);
  }

  function applyLoadedBooking(booking: BookingCodeRecord) {
    const mapped = mapBookingToSlipSelections(booking);
    const total = booking.selections.length;
    const closed = Math.max(0, total - mapped.length);
    if (mapped.length === 0) {
      setError('All original games on this booking code have finished or closed.');
      return;
    }
    setError(null);
    setPlacedBet(null);
    setLoadedCodeLabel(booking.code);
    setLoadedSelections(mapped);
    setClosedLegsCount(closed);
    setBetMode(mapped.length > 1 ? 'MULTIPLE' : 'SINGLE');
    if (booking.stakeGhs && booking.stakeGhs >= (settings?.minStakeGhs ?? 2)) {
      setStakeInput(String(booking.stakeGhs));
    }
    onLoadToBetSlip(mapped);
  }

  async function handleLoadCodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = codeInput.replace(/\s+/g, '').trim().toUpperCase();
    if (!clean) {
      setError('Please enter a STRIKEBET booking code.');
      return;
    }
    setCodeInput(clean);
    setLoadingCode(true);
    setError(null);
    setPlacedBet(null);
    try {
      const res = await apiFetch<{ booking: BookingCodeRecord }>(
        `/api/bookings/${encodeURIComponent(clean)}`
      );
      applyLoadedBooking(res.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Booking code "${clean}" was not found.`);
    } finally {
      setLoadingCode(false);
    }
  }

  async function handleBuildMultiMaker() {
    setBuildingMulti(true);
    setError(null);
    setPlacedBet(null);
    try {
      const endpoint = sportMode === 'SIM' ? '/api/virtual/round' : '/api/fixtures';
      const data = await cachedApiFetch<{ fixtures?: Fixture[] }>(endpoint, 20_000);
      const pool = (data.fixtures ?? []).filter(
        (f) =>
          (sportMode === 'SIM' ? f.category === 'VIRTUAL' : f.category === 'FOOTBALL') &&
          (f.status === 'UPCOMING' || f.status === 'LIVE' || f.status === 'HT')
      );
      const picked: SlipSelection[] = [];
      for (const fx of pool) {
        if (picked.length >= multiCount) break;
        const m1x2 = fx.markets.find((m) => m.marketKey === '1X2') ?? fx.markets[0];
        if (!m1x2 || m1x2.selections.length === 0) continue;
        // Pick lowest odds favorite for a solid multi
        const best = [...m1x2.selections].sort((a, b) => a.odds - b.odds)[0];
        if (!best) continue;
        picked.push({
          fixtureId: fx.id,
          matchLabel: `${fx.homeTeam.name} vs ${fx.awayTeam.name}`,
          homeTeam: fx.homeTeam.name,
          awayTeam: fx.awayTeam.name,
          homeTeamLogo: fx.homeTeam.logoUrl ?? null,
          awayTeamLogo: fx.awayTeam.logoUrl ?? null,
          leagueName: fx.league.name,
          kickoffAt: fx.kickoffAt,
          matchStatus: fx.status,
          marketKey: m1x2.marketKey,
          marketLabel: m1x2.marketLabel,
          selectionKey: best.selectionKey,
          selectionLabel: best.selectionLabel,
          odds: best.odds,
          originalOdds: best.odds,
          source: best.source,
        });
      }
      if (picked.length === 0) {
        setError('No open matches available right now to build a multi.');
        return;
      }
      setLoadedCodeLabel(sportMode === 'SIM' ? 'VIRTUAL MULTI' : 'MULTI MAKER');
      setLoadedSelections(picked);
      setClosedLegsCount(0);
      setBetMode(picked.length > 1 ? 'MULTIPLE' : 'SINGLE');
      onLoadToBetSlip(picked);
    } catch {
      setError('Unable to generate multi right now. Please try again.');
    } finally {
      setBuildingMulti(false);
    }
  }

  const combinedOdds = useMemo(() => {
    if (loadedSelections.length === 0) return 0;
    return Number(loadedSelections.reduce((acc, s) => acc * s.odds, 1).toFixed(2));
  }, [loadedSelections]);

  const effectiveBetMode = loadedSelections.length <= 1 ? 'SINGLE' : betMode;
  const unitStake = Math.max(0, Number(stakeInput) || 0);
  const totalStakeGhs =
    effectiveBetMode === 'SINGLE'
      ? Number((unitStake * loadedSelections.length).toFixed(2))
      : unitStake;
  const minStake = settings?.minStakeGhs ?? 2;
  const maxStake = settings?.maxStakeGhs ?? 25000;
  const maxWin = settings?.maxPotentialWinGhs ?? 250000;

  const potentialWinGhs = useMemo(() => {
    if (loadedSelections.length === 0 || unitStake <= 0) return 0;
    if (effectiveBetMode === 'SINGLE') {
      return Number(
        loadedSelections
          .reduce((sum, s) => sum + Math.min(unitStake * s.odds, maxWin), 0)
          .toFixed(2)
      );
    }
    return Math.min(Number((unitStake * combinedOdds).toFixed(2)), maxWin);
  }, [loadedSelections, unitStake, effectiveBetMode, combinedOdds, maxWin]);

  const placingRef = useRef(false);

  async function handleStakeNow() {
    if (loadedSelections.length === 0 || placingRef.current) return;
    if (!user) {
      onClose();
      onRequireAuth();
      return;
    }
    if (unitStake < minStake || totalStakeGhs > maxStake) {
      setError(
        `Stake must be between GH₵ ${minStake.toFixed(2)} and GH₵ ${maxStake.toLocaleString()}.`
      );
      return;
    }
    if (wallet && Math.round(wallet.availableBalance * 100) < Math.round(totalStakeGhs * 100)) {
      setError(
        `Insufficient wallet balance (${formatGhs(wallet.availableBalance)} available, ${formatGhs(totalStakeGhs)} required).`
      );
      return;
    }

    placingRef.current = true;
    setPlacingBet(true);
    setError(null);
    try {
      if (effectiveBetMode === 'SINGLE' && loadedSelections.length > 1) {
        let lastBet: BetRecord | null = null;
        let lastWallet: Wallet | null = null;
        for (const leg of loadedSelections) {
          const res = await apiFetch<{ bet: BetRecord; wallet: Wallet }>('/api/bets', {
            method: 'POST',
            body: JSON.stringify({
              idempotencyKey: createIdempotencyKey('popup_s'),
              betType: 'SINGLE',
              stakeGhs: unitStake,
              acceptOddsChanges: true,
              selections: [
                {
                  fixtureId: leg.fixtureId,
                  marketKey: leg.marketKey,
                  selectionKey: leg.selectionKey,
                  expectedOdds: leg.odds,
                },
              ],
            }),
          });
          lastBet = res.bet;
          lastWallet = res.wallet;
          onBetPlaced(res.bet, res.wallet, [res.bet]);
        }
        if (lastBet && lastWallet) {
          setPlacedBet(lastBet);
          setLoadedSelections([]);
          setLoadedCodeLabel(null);
          setCodeInput('');
          onLoadToBetSlip([]);
        }
      } else {
        const res = await apiFetch<{ bet: BetRecord; wallet: Wallet }>('/api/bets', {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey: createIdempotencyKey('popup_m'),
            betType: loadedSelections.length > 1 ? 'MULTIPLE' : 'SINGLE',
            stakeGhs: unitStake,
            acceptOddsChanges: true,
            selections: loadedSelections.map((s) => ({
              fixtureId: s.fixtureId,
              marketKey: s.marketKey,
              selectionKey: s.selectionKey,
              expectedOdds: s.odds,
            })),
          }),
        });
        setPlacedBet(res.bet);
        setLoadedSelections([]);
        setLoadedCodeLabel(null);
        setCodeInput('');
        onLoadToBetSlip([]);
        onBetPlaced(res.bet, res.wallet, [res.bet]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to place bet right now.');
    } finally {
      placingRef.current = false;
      setPlacingBet(false);
    }
  }

  if (!open) return null;

  const badgeCount = loadedSelections.length > 0 ? loadedSelections.length : slipSelections.length;
  const displayedCards = activeTab === 'MY_PINS' ? pinnedCodes : recommended;

  return (
    <div
      className="fixed inset-0 z-[75] flex flex-col justify-end bg-black/65 backdrop-blur-[2px] sm:items-center sm:justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Load Booking Code"
    >
      {/* Backdrop click to dismiss */}
      <button
        type="button"
        aria-label="Close Load Code popup"
        onClick={onClose}
        className="flex-1 w-full cursor-default sm:fixed sm:inset-0"
      />

      {/* Popup Sheet Container — Matches IMG_2032_cdc78ef4.jpeg */}
      <div className="relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white text-[#1D2430] shadow-2xl dark:bg-[#131720] dark:text-white sm:max-w-[520px] sm:rounded-2xl">
        {/* 1. TOP DARK CHARCOAL HEADER BAR (Exact Reference Look) */}
        <div className="relative flex items-center justify-between bg-[#2C313A] px-3.5 py-2.5 text-white">
          {/* Left: Count Circle + REAL / SIM Pill Toggle */}
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 min-w-[28px] items-center justify-center rounded-full bg-[#4A505C] px-2 font-mono text-[13px] font-black tabular-nums text-white">
              {badgeCount}
            </span>

            <div className="inline-flex items-center rounded-full border border-white/25 bg-[#3D434E] p-0.5 text-[11px] font-black tracking-wide">
              <button
                type="button"
                onClick={() => setSportMode('REAL')}
                className={`rounded-full px-2.5 py-0.5 transition-colors ${
                  sportMode === 'REAL'
                    ? 'bg-[#0D9737] text-white shadow-xs'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                REAL
              </button>
              <button
                type="button"
                onClick={() => setSportMode('SIM')}
                className={`rounded-full px-2.5 py-0.5 transition-colors ${
                  sportMode === 'SIM'
                    ? 'bg-[#0D9737] text-white shadow-xs'
                    : 'text-neutral-300 hover:text-white'
                }`}
              >
                SIM
              </button>
            </div>
          </div>

          {/* Center: Downward Chevron Close Button */}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Load Code sheet"
            className="absolute left-1/2 top-1/2 flex h-9 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-lg text-white/90 transition-colors hover:bg-white/10 hover:text-white"
          >
            <ChevronDown className="h-6 w-6 stroke-[2.6]" />
          </button>

          {/* Right: Register | Login (or Balance | Deposit when logged in) */}
          {user ? (
            <div className="flex items-center gap-2 text-[12.5px] font-bold">
              <span className="font-mono tabular-nums text-[#28C76F]">
                {formatGhs(wallet?.availableBalance ?? 0)}
              </span>
              <span className="text-white/30">|</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDeposit();
                }}
                className="text-white hover:underline"
              >
                Deposit
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 text-[13.5px] font-bold">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenRegister();
                }}
                className="text-white transition-opacity hover:opacity-80"
              >
                Register
              </button>
              <span className="text-white/35">|</span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireAuth();
                }}
                className="text-white transition-opacity hover:opacity-80"
              >
                Login
              </button>
            </div>
          )}
        </div>

        {/* 2. TOP UTILITY TABS BAR — Code Hub | My Pins | Multi Maker */}
        <div className="flex items-center overflow-x-auto border-b border-neutral-200 bg-[#F4F5F7] px-2 dark:border-neutral-800 dark:bg-[#191D26] no-scrollbar">
          <div className="flex items-center divide-x divide-neutral-300 py-2.5 dark:divide-neutral-700">
            <button
              type="button"
              onClick={() => setActiveTab('CODE_HUB')}
              className={`inline-flex items-center gap-1.5 px-3 text-[13px] font-bold whitespace-nowrap transition-colors ${
                activeTab === 'CODE_HUB'
                  ? 'text-[#0D9737] dark:text-[#28C76F]'
                  : 'text-[#2B3240] hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white'
              }`}
            >
              <FileSearch className="h-4 w-4 shrink-0" />
              <span>Code Hub</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('MY_PINS');
                setRecExpanded(true);
              }}
              className={`inline-flex items-center gap-1.5 px-3 text-[13px] font-bold whitespace-nowrap transition-colors ${
                activeTab === 'MY_PINS'
                  ? 'text-[#0D9737] dark:text-[#28C76F]'
                  : 'text-[#2B3240] hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white'
              }`}
            >
              <Pin className="h-4 w-4 shrink-0" />
              <span>My Pins{pinnedCodes.length > 0 ? ` (${pinnedCodes.length})` : ''}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('MULTI_MAKER')}
              className={`inline-flex items-center gap-1.5 px-3 text-[13px] font-bold whitespace-nowrap transition-colors ${
                activeTab === 'MULTI_MAKER'
                  ? 'text-[#0D9737] dark:text-[#28C76F]'
                  : 'text-[#2B3240] hover:text-[#111827] dark:text-neutral-300 dark:hover:text-white'
              }`}
            >
              <ListPlus className="h-4 w-4 shrink-0" />
              <span>Multi Maker</span>
            </button>
          </div>
        </div>

        {/* 3. SCROLLABLE BODY */}
        <div className="flex-1 overflow-y-auto">
          {/* Bet Placed Confirmation Card */}
          {placedBet && (
            <div className="m-4 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-[#111827] dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-white">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[#0D9737] dark:text-[#28C76F]" />
                  <div>
                    <p className="text-sm font-extrabold">Bet Placed Successfully</p>
                    <p className="font-mono text-[11.5px] text-neutral-600 dark:text-neutral-300">
                      Ticket: {placedBet.reference}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPlacedBet(null)}
                  className="text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 space-y-1.5 border-t border-emerald-200 pt-2.5 text-xs dark:border-emerald-900/60">
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-400">Stake</span>
                  <strong className="font-mono tabular-nums">{formatGhs(placedBet.stakeGhs)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-400">Potential Win</span>
                  <strong className="font-mono tabular-nums text-[#0D9737] dark:text-[#28C76F]">
                    {formatGhs(placedBet.potentialWinGhs)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600 dark:text-neutral-400">Verify Code</span>
                  <strong className="font-mono text-[#0D9737] dark:text-[#28C76F]">
                    {deriveVerifyCode(placedBet)}
                  </strong>
                </div>
              </div>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenMyBets('OPEN');
                  }}
                  className="flex-1 rounded-lg bg-[#0D9737] py-2.5 text-xs font-extrabold text-white hover:bg-[#0B822F]"
                >
                  View in Open Bets
                </button>
                <button
                  type="button"
                  onClick={() => setPlacedBet(null)}
                  className="rounded-lg border border-neutral-300 bg-white px-3.5 py-2.5 text-xs font-bold text-neutral-800 dark:border-neutral-700 dark:bg-[#191E28] dark:text-white"
                >
                  Load Another
                </button>
              </div>
            </div>
          )}

          {/* MULTI MAKER TAB */}
          {activeTab === 'MULTI_MAKER' ? (
            <div className="border-b border-neutral-200 p-4 dark:border-neutral-800">
              <h3 className="text-[15px] font-extrabold text-[#1D2430] dark:text-white">
                Instant Multi Maker ({sportMode === 'SIM' ? 'Virtual Football' : 'Real Football'})
              </h3>
              <p className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                Choose how many matches to auto-select and stake immediately.
              </p>
              <div className="mt-3 grid grid-cols-4 gap-2">
                {[3, 4, 6, 8].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setMultiCount(n)}
                    className={`rounded-lg border py-2 text-xs font-extrabold transition-colors ${
                      multiCount === n
                        ? 'border-[#0D9737] bg-[#0D9737] text-white'
                        : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-500 dark:border-neutral-700 dark:bg-[#171C26] dark:text-neutral-200'
                    }`}
                  >
                    {n} Folds
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={buildingMulti}
                onClick={() => void handleBuildMultiMaker()}
                className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0D9737] text-sm font-extrabold text-white transition-colors hover:bg-[#0B822F] disabled:opacity-60"
              >
                {buildingMulti ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ListPlus className="h-4 w-4" />
                )}
                <span>{buildingMulti ? 'Building Multi...' : `Generate ${multiCount}-Fold Multi`}</span>
              </button>
            </div>
          ) : (
            /* RECOMMENDED FOOTBALL CODES COLLAPSIBLE ROW (Exact Reference Copy & Look) */
            <div className="border-b border-neutral-200 px-4 py-3.5 dark:border-neutral-800">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setRecExpanded((prev) => !prev)}
                  className="min-w-0 flex-1 text-left"
                >
                  <h3 className="text-[16px] font-extrabold leading-tight tracking-tight text-[#1D2430] dark:text-white">
                    {activeTab === 'MY_PINS' ? 'My Pinned Codes' : 'Recommended Football Codes'}
                  </h3>
                  <p className="mt-0.5 text-[13px] text-neutral-600 dark:text-neutral-400">
                    {activeTab === 'MY_PINS'
                      ? 'Your saved booking codes ready to load & stake'
                      : 'Save the effort of building it from scratch'}
                  </p>
                </button>
                <div className="flex items-center gap-1">
                  {recExpanded && activeTab === 'CODE_HUB' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRecLoading(true);
                        apiFetch<{ recommended: RecommendedBookingCode[] }>(
                          '/api/bookings/recommended'
                        )
                          .then((res) =>
                            setRecommended(Array.isArray(res.recommended) ? res.recommended : [])
                          )
                          .catch(() => {})
                          .finally(() => setRecLoading(false));
                      }}
                      aria-label="Refresh recommended codes"
                      className="flex h-8 w-8 items-center justify-center rounded-md text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${recLoading ? 'animate-spin' : ''}`} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRecExpanded((prev) => !prev)}
                    aria-label={recExpanded ? 'Collapse recommended codes' : 'Expand recommended codes'}
                    className="flex h-9 w-9 items-center justify-center rounded-md text-[#2B3240] hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                  >
                    {recExpanded ? (
                      <ChevronUp className="h-5 w-5" />
                    ) : (
                      <ChevronDown className="h-5 w-5" />
                    )}
                  </button>
                </div>
              </div>

              {recExpanded && (
                <div className="mt-3">
                  {recLoading && activeTab === 'CODE_HUB' ? (
                    <div className="h-44 animate-pulse rounded-lg bg-neutral-100 dark:bg-[#1A1F28]" />
                  ) : displayedCards.length === 0 ? (
                    <p className="rounded-lg bg-neutral-50 px-3 py-4 text-center text-xs text-neutral-500 dark:bg-[#101319] dark:text-neutral-400">
                      {activeTab === 'MY_PINS'
                        ? 'No pinned codes yet. Expand Recommended Football Codes and tap the pin icon to save one.'
                        : 'No recommended codes available right now. Insert a booking code below.'}
                    </p>
                  ) : (
                    <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1">
                      {displayedCards.map((card) => {
                        const folds = card.folds ?? card.selections.length;
                        const previewLegs = card.selections.slice(0, 4);
                        const isPinned = pinnedCodes.some((p) => p.code === card.code);
                        const isCopied = copiedCode === card.code;

                        return (
                          <div
                            key={card.code}
                            className="flex w-[290px] shrink-0 snap-start flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-[#171C25]"
                          >
                            <div className="flex items-center justify-between gap-2 bg-[#D7EFE0] px-3 py-2 text-[12.5px] dark:bg-[#123321]">
                              <span className="font-mono text-[13px] font-black tracking-wide text-[#1D2430] dark:text-white">
                                {card.code}
                              </span>
                              <span className="text-neutral-700 dark:text-neutral-300">
                                Folds:{' '}
                                <strong className="font-extrabold tabular-nums text-[#1D2430] dark:text-white">
                                  {folds}
                                </strong>
                              </span>
                              <span className="text-neutral-700 dark:text-neutral-300">
                                Odds:{' '}
                                <strong className="font-extrabold tabular-nums text-[#1D2430] dark:text-white">
                                  {card.combinedOdds.toFixed(2)}
                                </strong>
                              </span>
                            </div>

                            <div className="flex-1 divide-y divide-neutral-100 px-3 py-1 dark:divide-neutral-800/70">
                              {previewLegs.map((leg, idx) => (
                                <div
                                  key={`${card.code}-${leg.fixtureId}-${idx}`}
                                  className="flex items-start gap-2 py-1.5"
                                >
                                  <div className="mt-0.5 shrink-0">
                                    {leg.leagueLogoUrl ? (
                                      <img
                                        src={leg.leagueLogoUrl}
                                        alt={leg.leagueName}
                                        referrerPolicy="no-referrer"
                                        className="h-4.5 w-4.5 object-contain"
                                      />
                                    ) : (
                                      <LeagueBadge
                                        code={leg.leagueBadgeCode || 'FT'}
                                        name={leg.leagueName}
                                        accentColor={leg.leagueAccentColor || '#E41827'}
                                      />
                                    )}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-baseline gap-1 text-[12px]">
                                      <span className="truncate font-extrabold text-[#1D2430] dark:text-white">
                                        {leg.selectionLabel} @{(leg.currentOdds ?? leg.oddsTaken).toFixed(2)}
                                      </span>
                                      <span className="text-neutral-300 dark:text-neutral-600">|</span>
                                      <span className="truncate text-[11px] text-neutral-500 dark:text-neutral-400">
                                        {leg.marketLabel}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[11px]">
                                      <span className="truncate text-neutral-700 dark:text-neutral-300">
                                        {leg.homeTeam && leg.awayTeam
                                          ? `${leg.homeTeam} vs ${leg.awayTeam}`
                                          : leg.matchLabel}
                                      </span>
                                      <span className="shrink-0 whitespace-nowrap text-[10px] tabular-nums text-neutral-400">
                                        {formatCompactKickoff(leg.kickoffAt)}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>

                            <div className="flex items-stretch justify-between border-t border-neutral-100 bg-[#F5F6F8] dark:border-neutral-800 dark:bg-[#101319]">
                              <div className="flex items-center gap-1 px-2">
                                <button
                                  type="button"
                                  onClick={() => void handleShareCard(card)}
                                  className="inline-flex min-h-[38px] items-center gap-1 px-1.5 text-[12px] font-bold text-[#0D9737] hover:opacity-80 dark:text-[#28C76F]"
                                >
                                  {isCopied ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Share2 className="h-3.5 w-3.5" />
                                  )}
                                  <span>{isCopied ? 'Copied' : 'Share'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => togglePin(card)}
                                  aria-label={isPinned ? 'Unpin code' : 'Pin code'}
                                  className={`flex h-7 w-7 items-center justify-center rounded ${
                                    isPinned
                                      ? 'text-[#E41827]'
                                      : 'text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200'
                                  }`}
                                >
                                  <Pin className={`h-3.5 w-3.5 ${isPinned ? 'fill-current' : ''}`} />
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => applyLoadedBooking(card)}
                                className="inline-flex min-h-[38px] shrink-0 items-center justify-center bg-[#0D9737] px-3.5 text-[12.5px] font-extrabold text-white whitespace-nowrap transition-colors hover:bg-[#0B822F]"
                              >
                                Add to Betslip
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* PLEASE INSERT BOOKING CODE INPUT SECTION (Exact Reference Match) */}
          <div className="px-4 py-4">
            <div className="flex items-center gap-1.5">
              <h3 className="text-[16px] font-extrabold tracking-tight text-[#1D2430] dark:text-white">
                Please insert booking code
              </h3>
              <button
                type="button"
                onClick={() => setShowInfo((v) => !v)}
                aria-label="Booking code help"
                className="text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-white"
              >
                <Info className="h-4.5 w-4.5" />
              </button>
            </div>

            {showInfo && (
              <p className="mt-1.5 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
                Paste any STRIKEBET booking code to immediately reveal all original matches right here and stake directly.
              </p>
            )}

            <form onSubmit={(e) => void handleLoadCodeSubmit(e)} className="mt-3 flex items-stretch">
              <div className="relative flex-1">
                <input
                  ref={inputRef}
                  type="text"
                  value={codeInput}
                  maxLength={24}
                  onChange={(e) => {
                    setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''));
                    if (error) setError(null);
                  }}
                  placeholder="Booking Code"
                  aria-label="Booking Code"
                  className="h-12 w-full rounded-l-[4px] border border-r-0 border-neutral-400/80 bg-white px-3.5 pr-8 font-mono text-[15px] font-bold uppercase tracking-wider text-[#1D2430] outline-none placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-neutral-400 focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#0B0D11] dark:text-white"
                />
                {codeInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setCodeInput('');
                      setError(null);
                    }}
                    aria-label="Clear booking code"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={loadingCode}
                className={`inline-flex h-12 min-w-[92px] shrink-0 items-center justify-center rounded-r-[4px] px-5 text-[15px] font-bold whitespace-nowrap transition-colors disabled:opacity-60 ${
                  codeInput.trim().length > 0
                    ? 'bg-[#0D9737] text-white hover:bg-[#0B822F]'
                    : 'bg-[#DFE2E8] text-neutral-500 hover:bg-[#D4D8E0] dark:bg-[#222733] dark:text-neutral-300'
                }`}
              >
                {loadingCode ? <Loader2 className="h-4.5 w-4.5 animate-spin" /> : 'Load'}
              </button>
            </form>

            {error && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
          </div>

          {/* LOADED MATCHES LIST (Shown immediately once a code is loaded!) */}
          {loadedSelections.length > 0 && (
            <div className="border-t border-neutral-200 bg-[#F8F9FA] px-4 py-3 dark:border-neutral-800 dark:bg-[#0F1218]">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-black tracking-wider text-[#1D2430] dark:text-white">
                    {loadedCodeLabel}
                  </span>
                  <span className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
                    · {loadedSelections.length} Match{loadedSelections.length === 1 ? '' : 'es'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-extrabold tabular-nums text-[#0D9737] dark:text-[#28C76F]">
                    Odds {combinedOdds.toFixed(2)}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setLoadedSelections([]);
                      setLoadedCodeLabel(null);
                      setClosedLegsCount(0);
                    }}
                    className="text-xs font-bold text-[#E41827] hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {closedLegsCount > 0 && (
                <p className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
                  {closedLegsCount} finished/closed match{closedLegsCount === 1 ? ' was' : 'es were'} skipped automatically.
                </p>
              )}

              <div className="space-y-2">
                {loadedSelections.map((sel) => {
                  const isLive = sel.matchStatus === 'LIVE' || sel.matchStatus === 'HT';
                  return (
                    <div
                      key={`${sel.fixtureId}-${sel.marketKey}`}
                      className="flex items-start justify-between gap-2.5 rounded-lg border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-[#161B23]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold text-neutral-500 dark:text-neutral-400">
                          <span className="truncate">{sel.leagueName}</span>
                          {isLive ? (
                            <span className="inline-flex items-center gap-1 font-mono font-bold text-[#E41827]">
                              <Radio className="h-2.5 w-2.5" />
                              LIVE
                            </span>
                          ) : sel.kickoffAt ? (
                            <span className="inline-flex items-center gap-0.5 tabular-nums">
                              <Clock className="h-2.5 w-2.5" />
                              {formatGhanaDateTime(sel.kickoffAt)}
                            </span>
                          ) : null}
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenFixtureById?.(sel.fixtureId)}
                          className="mt-0.5 block w-full truncate text-left text-[13px] font-extrabold text-[#1D2430] transition-colors hover:text-[#0D9737] dark:text-white dark:hover:text-[#28C76F]"
                        >
                          {sel.homeTeam && sel.awayTeam
                            ? `${sel.homeTeam} vs ${sel.awayTeam}`
                            : sel.matchLabel}
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                          <span className="text-neutral-500 dark:text-neutral-400">
                            {sel.marketLabel}:
                          </span>
                          <strong className="text-[#0D9737] dark:text-[#28C76F]">
                            {sel.selectionLabel}
                          </strong>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <span className="rounded bg-[#0B0D10] px-2 py-0.5 font-mono text-xs font-extrabold tabular-nums text-[#28C76F]">
                          {sel.odds.toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const next = loadedSelections.filter(
                              (x) => x.fixtureId !== sel.fixtureId
                            );
                            setLoadedSelections(next);
                            onLoadToBetSlip(next);
                          }}
                          aria-label={`Remove ${sel.matchLabel}`}
                          className="text-neutral-400 hover:text-[#E41827]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 4. DIRECT STAKE FOOTER (When matches are loaded) OR SLEEK DARK BOTTOM BAR (Exact Reference Match) */}
        {loadedSelections.length > 0 ? (
          <div className="border-t border-neutral-200 bg-white px-4 py-3 dark:border-neutral-800 dark:bg-[#141820]">
            {loadedSelections.length > 1 && (
              <div className="mb-2.5 grid grid-cols-2 gap-1.5 rounded-lg bg-neutral-100 p-1 dark:bg-[#0D1016]">
                {(['MULTIPLE', 'SINGLE'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setBetMode(m)}
                    className={`rounded-md py-1.5 text-xs font-extrabold transition-colors ${
                      effectiveBetMode === m
                        ? 'bg-[#0D9737] text-white'
                        : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
                    }`}
                  >
                    {m === 'MULTIPLE' ? `Multiple (${loadedSelections.length})` : 'Singles'}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-bold text-neutral-500">
                  GHS
                </span>
                <input
                  type="number"
                  min={minStake}
                  step="1"
                  value={stakeInput}
                  onChange={(e) => setStakeInput(e.target.value)}
                  aria-label="Stake amount in GHS"
                  className="h-10 w-full rounded-lg border border-neutral-300 bg-white pl-11 pr-3 font-mono text-sm font-bold tabular-nums text-[#1D2430] outline-none focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#0B0D11] dark:text-white"
                />
              </div>
              <div className="flex items-center gap-1">
                {QUICK_STAKES.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setStakeInput(String(amt))}
                    className={`h-10 rounded-lg border px-2.5 font-mono text-xs font-bold tabular-nums transition-colors ${
                      Number(stakeInput) === amt
                        ? 'border-[#0D9737] bg-[#0D9737] text-white'
                        : 'border-neutral-300 bg-neutral-50 text-neutral-700 hover:border-neutral-500 dark:border-neutral-700 dark:bg-[#1B202A] dark:text-neutral-200'
                    }`}
                  >
                    {amt}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="text-neutral-500 dark:text-neutral-400">
                Total Stake:{' '}
                <strong className="font-mono tabular-nums text-[#1D2430] dark:text-white">
                  GHS {formatMoneyPlain(totalStakeGhs)}
                </strong>
              </span>
              <span className="text-neutral-500 dark:text-neutral-400">
                Potential Win:{' '}
                <strong className="font-mono text-sm font-black tabular-nums text-[#0D9737] dark:text-[#28C76F]">
                  GHS {formatMoneyPlain(potentialWinGhs)}
                </strong>
              </span>
            </div>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={placingBet}
                onClick={() => void handleStakeNow()}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-[#0D9737] px-4 text-sm font-extrabold text-white shadow-sm transition-colors hover:bg-[#0B822F] disabled:opacity-60"
              >
                {placingBet ? (
                  <Loader2 className="h-4.5 w-4.5 animate-spin" />
                ) : (
                  <Ticket className="h-4.5 w-4.5" />
                )}
                <span>
                  {placingBet
                    ? 'Placing Bet...'
                    : user
                      ? `Place Bet · GHS ${formatMoneyPlain(totalStakeGhs)}`
                      : 'Sign In to Stake'}
                </span>
              </button>
            </div>
          </div>
        ) : (
          <div className="h-6 w-full bg-[#2C313A]" aria-hidden="true" />
        )}
      </div>
    </div>
  );
};
