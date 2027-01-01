import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  FileSearch,
  Info,
  Loader2,
  Pin,
  RefreshCw,
  Share2,
  X,
} from 'lucide-react';
import { apiFetch, cachedApiFetch } from '../lib/api';
import {
  copyToClipboard,
  formatBookingShareText,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import type { BookingCodeRecord, SlipSelection } from '../types';
import { LeagueBadge } from './TeamCrest';

interface RecommendedBookingCode extends BookingCodeRecord {
  folds?: number;
  recommendedTitle?: string;
}

interface BetSlipCodeHubProps {
  onLoadSelections: (selections: SlipSelection[], booking: BookingCodeRecord) => void;
  onClose?: () => void;
  autoFocus?: boolean;
  compact?: boolean;
}

const PINNED_STORAGE_KEY = 'strikebet_pinned_booking_codes';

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

export const BetSlipCodeHub: React.FC<BetSlipCodeHubProps> = ({
  onLoadSelections,
  onClose,
  autoFocus = false,
  compact = false,
}) => {
  const [activeTab, setActiveTab] = useState<'CODE_HUB' | 'MY_PINS'>('CODE_HUB');
  const [recommended, setRecommended] = useState<RecommendedBookingCode[]>([]);
  const [recLoading, setRecLoading] = useState(true);
  const [recExpanded, setRecExpanded] = useState(!compact);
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
  const [codeInput, setCodeInput] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [loadingCode, setLoadingCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (autoFocus) {
      window.setTimeout(() => inputRef.current?.focus(), 80);
    }
  }, [autoFocus]);

  useEffect(() => {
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
  }, []);

  function persistPins(next: RecommendedBookingCode[]) {
    setPinnedCodes(next);
    try {
      localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next.slice(0, 20)));
    } catch {
      // ignore storage errors
    }
  }

  function togglePin(card: RecommendedBookingCode) {
    const exists = pinnedCodes.some((p) => p.code === card.code);
    if (exists) persistPins(pinnedCodes.filter((p) => p.code !== card.code));
    else persistPins([card, ...pinnedCodes]);
  }

  async function handleShare(card: RecommendedBookingCode) {
    await copyToClipboard(formatBookingShareText(receiptFromBooking(card)));
    setCopiedCode(card.code);
    window.setTimeout(() => setCopiedCode((prev) => (prev === card.code ? null : prev)), 1800);
  }

  function handleApplyBooking(booking: BookingCodeRecord) {
    const mapped = mapBookingToSlipSelections(booking);
    if (mapped.length === 0) {
      setError('All original games on this booking code are closed or finished.');
      return;
    }
    setError(null);
    setCodeInput('');
    onLoadSelections(mapped, booking);
  }

  async function handleLoadCode(e: React.FormEvent) {
    e.preventDefault();
    const clean = codeInput.replace(/\s+/g, '').trim().toUpperCase();
    if (!clean) {
      setError('Please enter a STRIKEBET booking code.');
      return;
    }
    setCodeInput(clean);
    setLoadingCode(true);
    setError(null);
    try {
      const res = await apiFetch<{ booking: BookingCodeRecord }>(
        `/api/bookings/${encodeURIComponent(clean)}`
      );
      handleApplyBooking(res.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Booking code "${clean}" was not found.`);
    } finally {
      setLoadingCode(false);
    }
  }

  function handleRefreshRecommended() {
    setRecLoading(true);
    apiFetch<{ recommended: RecommendedBookingCode[] }>('/api/bookings/recommended')
      .then((res) => setRecommended(Array.isArray(res.recommended) ? res.recommended : []))
      .catch(() => {})
      .finally(() => setRecLoading(false));
  }

  const displayedCards = activeTab === 'MY_PINS' ? pinnedCodes : recommended;

  return (
    <div className="overflow-hidden rounded-xl border border-neutral-200 bg-white text-[#1D2430] dark:border-neutral-800 dark:bg-[#14171F] dark:text-white">
      {/* Top Tabs Strip — Code Hub | My Pins */}
      <div className="flex items-center justify-between border-b border-neutral-200 bg-[#F4F5F7] px-2 py-1.5 dark:border-neutral-800 dark:bg-[#191D26]">
        <div className="flex items-center divide-x divide-neutral-300 dark:divide-neutral-700">
          <button
            type="button"
            onClick={() => {
              setActiveTab('CODE_HUB');
              setRecExpanded(true);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
              activeTab === 'CODE_HUB'
                ? 'text-[#0D9737] dark:text-[#28C76F]'
                : 'text-neutral-700 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white'
            }`}
          >
            <FileSearch className="h-3.5 w-3.5 shrink-0" />
            <span>Code Hub</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('MY_PINS');
              setRecExpanded(true);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors ${
              activeTab === 'MY_PINS'
                ? 'text-[#0D9737] dark:text-[#28C76F]'
                : 'text-neutral-700 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white'
            }`}
          >
            <Pin className="h-3.5 w-3.5 shrink-0" />
            <span>My Pins{pinnedCodes.length > 0 ? ` (${pinnedCodes.length})` : ''}</span>
          </button>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide code hub"
            className="flex h-6 w-6 items-center justify-center rounded text-neutral-400 hover:bg-neutral-200 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* Collapsible Recommended Football Codes */}
      <div className="border-b border-neutral-200 px-3 py-2.5 dark:border-neutral-800">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setRecExpanded((prev) => !prev)}
            className="text-left"
          >
            <div className="text-[13px] font-extrabold tracking-tight text-[#1D2430] dark:text-white">
              {activeTab === 'MY_PINS' ? 'My Pinned Codes' : 'Recommended Football Codes'}
            </div>
            {activeTab === 'CODE_HUB' && (
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Save the effort of building it from scratch
              </div>
            )}
          </button>
          <div className="flex items-center gap-0.5">
            {activeTab === 'CODE_HUB' && (
              <button
                type="button"
                onClick={handleRefreshRecommended}
                aria-label="Refresh recommended codes"
                className="flex h-7 w-7 items-center justify-center rounded text-neutral-500 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
              >
                <RefreshCw className={`h-3 w-3 ${recLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setRecExpanded((prev) => !prev)}
              aria-label={recExpanded ? 'Collapse codes' : 'Expand codes'}
              className="flex h-7 w-7 items-center justify-center rounded text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              {recExpanded ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {recExpanded && (
          <div className="mt-2">
            {recLoading && activeTab === 'CODE_HUB' ? (
              <div className="h-44 animate-pulse rounded-lg bg-neutral-100 dark:bg-[#1B202A]" />
            ) : displayedCards.length === 0 ? (
              <p className="rounded-lg bg-neutral-50 px-3 py-3 text-center text-[11px] text-neutral-500 dark:bg-[#101319] dark:text-neutral-400">
                {activeTab === 'MY_PINS'
                  ? 'Tap the pin icon on any recommended code to save it here.'
                  : 'No recommended codes right now. Insert a booking code below.'}
              </p>
            ) : (
              <div className="no-scrollbar flex snap-x snap-mandatory gap-2.5 overflow-x-auto pb-1">
                {displayedCards.map((card) => {
                  const folds = card.folds ?? card.selections.length;
                  const previewLegs = card.selections.slice(0, 4);
                  const isPinned = pinnedCodes.some((p) => p.code === card.code);
                  const isCopied = copiedCode === card.code;

                  return (
                    <div
                      key={card.code}
                      className="flex w-[268px] shrink-0 snap-start flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-[#171B24]"
                    >
                      {/* Mint Green Header Strip */}
                      <div className="flex items-center justify-between gap-1.5 bg-[#D7EFE0] px-2.5 py-1.5 text-[11.5px] dark:bg-[#123321]">
                        <span className="font-mono text-xs font-black tracking-wide text-[#1D2430] dark:text-white">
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

                      {/* Selection Rows */}
                      <div className="flex-1 divide-y divide-neutral-100 px-2.5 py-0.5 dark:divide-neutral-800/70">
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
                                  className="h-4 w-4 object-contain"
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
                              <div className="flex items-baseline gap-1 text-[11.5px] leading-snug">
                                <span className="truncate font-extrabold text-[#1D2430] dark:text-white">
                                  {leg.selectionLabel} @{(leg.currentOdds ?? leg.oddsTaken).toFixed(2)}
                                </span>
                                <span className="text-neutral-300 dark:text-neutral-600">|</span>
                                <span className="truncate text-[10.5px] text-neutral-500 dark:text-neutral-400">
                                  {leg.marketLabel}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-baseline justify-between gap-1.5 text-[10.5px]">
                                <span className="truncate text-neutral-700 dark:text-neutral-300">
                                  {leg.homeTeam && leg.awayTeam
                                    ? `${leg.homeTeam} vs ${leg.awayTeam}`
                                    : leg.matchLabel}
                                </span>
                                <span className="shrink-0 whitespace-nowrap text-[9.5px] tabular-nums text-neutral-400">
                                  {formatCompactKickoff(leg.kickoffAt)}
                                </span>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Footer: Share + Pin + Green Add to Betslip */}
                      <div className="flex items-stretch justify-between border-t border-neutral-100 bg-[#F5F6F8] dark:border-neutral-800 dark:bg-[#101319]">
                        <div className="flex items-center gap-0.5 px-1.5">
                          <button
                            type="button"
                            onClick={() => void handleShare(card)}
                            className="inline-flex min-h-[36px] items-center gap-1 px-1.5 text-[11.5px] font-bold text-[#0D9737] hover:opacity-80 dark:text-[#28C76F]"
                          >
                            {isCopied ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Share2 className="h-3 w-3" />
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
                            <Pin className={`h-3 w-3 ${isPinned ? 'fill-current' : ''}`} />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyBooking(card)}
                          className="inline-flex min-h-[36px] shrink-0 items-center justify-center bg-[#0D9737] px-3 text-[12px] font-extrabold text-white whitespace-nowrap transition-colors hover:bg-[#0B822F]"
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

      {/* Please Insert Booking Code Section (Matching IMG_2026) */}
      <div className="p-3">
        <div className="flex items-center gap-1.5">
          <h4 className="text-[13.5px] font-extrabold tracking-tight text-[#1D2430] dark:text-white">
            Please insert booking code
          </h4>
          <button
            type="button"
            onClick={() => setShowInfo((v) => !v)}
            aria-label="Booking code info"
            className="text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-white"
          >
            <Info className="h-3.5 w-3.5" />
          </button>
        </div>

        {showInfo && (
          <p className="mt-1 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            Enter a STRIKEBET booking code to load all open selections directly into your Bet Slip so you can stake immediately.
          </p>
        )}

        <form onSubmit={(e) => void handleLoadCode(e)} className="mt-2 flex items-stretch">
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
              className="h-10 w-full rounded-l-md border border-r-0 border-neutral-300 bg-white px-3 pr-7 font-mono text-[13px] font-bold uppercase tracking-wider text-[#1D2430] outline-none placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-neutral-400 focus:border-[#0D9737] dark:border-neutral-700 dark:bg-[#0B0D11] dark:text-white"
            />
            {codeInput && (
              <button
                type="button"
                onClick={() => {
                  setCodeInput('');
                  setError(null);
                }}
                aria-label="Clear booking code"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={loadingCode}
            className={`inline-flex h-10 min-w-[74px] shrink-0 items-center justify-center rounded-r-md px-3.5 text-[13px] font-bold whitespace-nowrap transition-colors disabled:opacity-60 ${
              codeInput.trim().length > 0
                ? 'bg-[#0D9737] text-white hover:bg-[#0B822F]'
                : 'border border-l-0 border-neutral-300 bg-[#E6E8EC] text-neutral-500 hover:bg-neutral-300/80 dark:border-neutral-700 dark:bg-[#1E232D] dark:text-neutral-300'
            }`}
          >
            {loadingCode ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Load'}
          </button>
        </form>

        {error && (
          <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
};
