import { useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Home,
  Megaphone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import {
  deriveBookingCode,
  deriveVerifyCode,
  formatBetTypeTitle,
  formatMoneyPlain,
} from '../lib/ticketFormatters';
import type { BetRecord } from '../types';

interface WonTicketSlipProps {
  bet: BetRecord;
  showTopHeader?: boolean;
  onBack?: () => void;
  onNavigateHome?: () => void;
  onOpenSupport?: () => void;
  onOpenVerifyModal?: (verifyCode: string) => void;
  onShowOff: (bet: BetRecord) => void;
  onBetAgain?: (bet: BetRecord) => void;
  onCopyText: (text: string, label: string) => void;
  copiedCode: string | null;
}

function formatSlashDateTimeGhana(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Accra',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('month')}/${get('day')}, ${get('hour')}:${get('minute')}`;
}

function formatDateTimeFullGhana(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    timeZone: 'Africa/Accra',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function deriveNumericGameId(fixtureId: string, index: number): string {
  const digits = fixtureId.replace(/\D/g, '');
  if (digits.length >= 5) return digits.slice(-5);
  let hash = 0;
  for (let i = 0; i < fixtureId.length; i += 1) {
    hash = (hash * 31 + fixtureId.charCodeAt(i)) % 90000;
  }
  return String(10000 + ((hash + index * 137) % 89999));
}

function formatColonScore(leg: BetRecord['selections'][number]): string {
  if (typeof leg.homeScore === 'number' && typeof leg.awayScore === 'number') {
    return `${leg.homeScore}:${leg.awayScore}`;
  }
  if (leg.finalScore) {
    const m = leg.finalScore.match(/(\d+)\s*[-:]\s*(\d+)/);
    if (m) return `${m[1]}:${m[2]}`;
    return leg.finalScore;
  }
  return '—';
}

function formatOutcomeValue(leg: BetRecord['selections'][number]): string {
  const market = leg.marketLabel.toLowerCase();
  const hasScores = typeof leg.homeScore === 'number' && typeof leg.awayScore === 'number';
  const colonScore = hasScores
    ? `${leg.homeScore}:${leg.awayScore}`
    : leg.finalScore
      ? leg.finalScore.replace(/\s*-\s*/, ':').replace(/\s+/g, '')
      : '';

  if (market.includes('correct score') && colonScore) {
    return colonScore;
  }
  if (leg.status === 'WON') {
    return leg.selectionLabel;
  }
  if (leg.status === 'VOID') {
    return 'Void';
  }
  return colonScore || leg.selectionLabel;
}

function splitHomeAway(leg: BetRecord['selections'][number]): { home: string; away: string } {
  if (leg.homeTeam && leg.awayTeam) {
    return { home: leg.homeTeam, away: leg.awayTeam };
  }
  const parts = leg.matchLabel.split(/\s+(?:vs?\.?)\s+/i);
  if (parts.length >= 2) {
    return { home: parts[0].trim(), away: parts.slice(1).join(' ').trim() };
  }
  return { home: leg.matchLabel, away: '' };
}

export function WonTicketSlip({
  bet,
  showTopHeader = true,
  onBack,
  onNavigateHome,
  onOpenSupport,
  onOpenVerifyModal,
  onShowOff,
  onBetAgain,
  onCopyText,
  copiedCode,
}: WonTicketSlipProps) {
  const [betDetailsOpen, setBetDetailsOpen] = useState(false);
  const [transactionsOpen, setTransactionsOpen] = useState(false);
  const [openTrackerIndices, setOpenTrackerIndices] = useState<Record<number, boolean>>({});

  const isCashedOut = bet.status === 'CASHED_OUT';
  const actualPayout =
    bet.actualPayoutGhs !== undefined
      ? bet.actualPayoutGhs
      : isCashedOut
        ? (bet.cashedOutAmountGhs ?? 0)
        : bet.potentialWinGhs;
  const baseReturn = Number((bet.stakeGhs * bet.combinedOdds).toFixed(2));
  const totalBonus =
    !isCashedOut && actualPayout > baseReturn + 0.01
      ? Number((actualPayout - baseReturn).toFixed(2))
      : 0;
  const netProfit = Number((actualPayout - bet.stakeGhs).toFixed(2));
  const bookingCode = useMemo(() => deriveBookingCode(bet), [bet]);
  const verifyCode = useMemo(() => deriveVerifyCode(bet), [bet]);
  const betCount =
    bet.betType === 'SYSTEM' && bet.combinationCount
      ? bet.combinationCount
      : 1;

  // Won slips strictly show "Won" (zero cashout indication); cashed-out slips explicitly show "Cashout"
  const statusText = isCashedOut
    ? bet.isPartialCashout
      ? 'Partial Cashout'
      : 'Cashout'
    : 'Won';

  function toggleTracker(index: number) {
    setOpenTrackerIndices((prev) => ({ ...prev, [index]: !prev[index] }));
  }

  return (
    <article className="overflow-hidden bg-[#1B1F27] text-white">
      {/* Vibrant Crimson Red "Ticket Details" Top Bar (Exact Image 3) */}
      {showTopHeader && (
        <div className="flex h-[52px] items-center justify-between bg-[#E41827] px-3 text-white">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to ticket list"
            className="flex h-11 items-center gap-0.5 pr-2 text-[16px] font-semibold text-white transition-opacity hover:opacity-85"
          >
            <ChevronLeft className="h-6 w-6 stroke-[2.4]" />
            <span>Back</span>
          </button>

          <h2
            id="won-ticket-details-heading"
            className="text-[17.5px] font-bold tracking-tight text-white"
          >
            Ticket Details
          </h2>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenSupport}
              aria-label="Customer support"
              className="flex h-11 w-10 items-center justify-center text-white transition-opacity hover:opacity-85"
            >
              <Headphones className="h-[21px] w-[21px] stroke-[2]" />
            </button>
            <button
              type="button"
              onClick={onNavigateHome}
              aria-label="Go to home"
              className="flex h-11 w-10 items-center justify-center text-white transition-opacity hover:opacity-85"
            >
              <Home className="h-[21px] w-[21px] fill-white stroke-[1.8]" />
            </button>
          </div>
        </div>
      )}

      {/* Top Dark Slate Summary Block (Seamless full-bleed Image 3 layout) */}
      <div className="bg-[#1B1F27] px-4 pt-3.5 pb-4 text-white">
        {/* Ticket ID & Timestamp Row */}
        <div className="flex items-center justify-between gap-2 text-[13px] text-[#9CA3AF]">
          <button
            type="button"
            onClick={() => onCopyText(bet.reference, 'Ticket ID')}
            className="truncate text-left transition-colors hover:text-white"
            title="Tap to copy Ticket ID"
          >
            Ticket ID: {bet.reference}
            {copiedCode === bet.reference ? ' (Copied)' : ''}
          </button>
          <span className="shrink-0 tabular-nums">
            {formatSlashDateTimeGhana(bet.createdAt)}
          </span>
        </div>

        {/* Bet Type + Green Trophy Won / Cashout */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-[19px] font-bold tracking-tight text-white">
            {formatBetTypeTitle(bet)}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[18px] font-bold text-[#22C55E]">
            <Trophy className="h-[18px] w-[18px] fill-[#22C55E] text-[#22C55E] stroke-[1.8]" />
            <span>{statusText}</span>
          </span>
        </div>

        {/* Total STRIKEBET Return Highlight Row */}
        <div className="mt-2 flex items-baseline justify-between gap-3">
          <span className="text-[15px] text-[#9CA3AF]">
            {isCashedOut ? 'Total STRIKEBET Cashout' : 'Total STRIKEBET Return'}
          </span>
          <span className="text-[22px] font-extrabold tabular-nums text-[#22C55E]">
            {formatMoneyPlain(actualPayout)}
          </span>
        </div>

        {/* Stake / Odds / Bonus Rows */}
        <div className="mt-4 space-y-2 text-[15px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#9CA3AF]">Total Stake</span>
            <span className="font-bold tabular-nums text-white">
              {formatMoneyPlain(bet.stakeGhs)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-[#9CA3AF]">Total Odds</span>
            <span className="font-bold tabular-nums text-white">
              {bet.combinedOdds.toFixed(2)}
            </span>
          </div>

          {totalBonus > 0 && (
            <div className="flex items-center justify-between gap-3">
              <span className="text-[#9CA3AF]">Total Bonus</span>
              <span className="font-bold tabular-nums text-white">
                {formatMoneyPlain(totalBonus)}
              </span>
            </div>
          )}
        </div>

        {/* Dual Action Buttons: Yellow "Show Off" + Green "Remix Bet" */}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onShowOff(bet)}
            className="flex h-[46px] items-center justify-center gap-2 rounded-[4px] bg-[#FFCC00] px-3 text-[15.5px] font-bold text-[#111317] transition-colors hover:bg-[#F2C200] active:scale-[0.99]"
          >
            <Megaphone className="h-[18px] w-[18px] stroke-[2.2]" />
            <span>Show Off</span>
          </button>

          <button
            type="button"
            onClick={() => onBetAgain?.(bet)}
            disabled={!onBetAgain}
            className="flex h-[46px] items-center justify-center gap-2 rounded-[4px] bg-[#16A34A] px-3 text-[15.5px] font-bold text-white transition-colors hover:bg-[#15803D] active:scale-[0.99] disabled:opacity-60"
          >
            <Sparkles className="h-[18px] w-[18px] stroke-[2.2]" />
            <span>Remix Bet</span>
          </button>
        </div>
      </div>

      {/* Full-Width Mid-Dark Verify Code Band (Exact Image 3) */}
      <button
        type="button"
        onClick={() => onCopyText(verifyCode, 'Verify Code')}
        title="Tap to copy Verify Code"
        className="flex w-full items-center justify-center gap-1.5 bg-[#2F343D] px-4 py-2.5 text-center transition-colors hover:bg-[#363C47]"
      >
        <span className="text-[13.5px] font-medium text-[#9CA3AF]">Verify Code:</span>
        <span className="font-mono text-[13.5px] font-bold tracking-wide text-[#22C55E]">
          {verifyCode}
        </span>
        {copiedCode === verifyCode && (
          <span className="ml-1 text-[11px] font-semibold text-emerald-300">Copied</span>
        )}
      </button>

      {/* Match Selection Legs List (Exact Image 3 Left Checkmark + Right Inset Charcoal Pick Box) */}
      <div className="divide-y divide-white/[0.08] bg-[#1B1F27]">
        {bet.selections.map((leg, idx) => {
          const ftScore = formatColonScore(leg);
          const outcomeValue = formatOutcomeValue(leg);
          const gameId = deriveNumericGameId(leg.fixtureId, idx);
          const { home, away } = splitHomeAway(leg);
          const legWon =
            leg.status === 'WON' ||
            (!isCashedOut && leg.status !== 'VOID' && leg.status !== 'LOST');
          const trackerOpen = Boolean(openTrackerIndices[idx]);

          return (
            <div key={`${leg.fixtureId}-${idx}`} className="px-4 py-4">
              {/* Top Meta + Match Title + Tracker + FT Score (Indented cleanly past left checkmark column) */}
              <div className="pl-9">
                <div className="text-[12.5px] tabular-nums text-[#9CA3AF]">
                  Game ID: {gameId} | {formatSlashDateTimeGhana(leg.kickoffAt)}
                </div>

                <h3 className="mt-1 text-[15.5px] font-bold leading-snug text-white">
                  <span>{home}</span>
                  {away && (
                    <>
                      <span className="font-normal text-[#9CA3AF]"> v </span>
                      <span>{away}</span>
                    </>
                  )}
                </h3>

                <button
                  type="button"
                  onClick={() => toggleTracker(idx)}
                  className="mt-1.5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#22C55E] transition-opacity hover:opacity-85"
                >
                  <TrendingUp className="h-4 w-4 stroke-[2.2]" />
                  <span>Match Tracker</span>
                </button>

                {trackerOpen && (
                  <div className="mt-2 space-y-1 rounded-[4px] bg-[#262B34] px-3 py-2 text-xs text-neutral-300">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9CA3AF]">Competition</span>
                      <span className="font-semibold text-white">{leg.leagueName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9CA3AF]">Kickoff</span>
                      <span className="font-semibold tabular-nums text-white">
                        {formatDateTimeFullGhana(leg.kickoffAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#9CA3AF]">Status</span>
                      <span className="font-semibold text-[#22C55E]">
                        {leg.matchStatus || 'FT'} · {isCashedOut ? statusText : leg.status}
                      </span>
                    </div>
                  </div>
                )}

                <div className="mt-2 flex items-center gap-2.5 text-[14.5px]">
                  <span className="text-[#9CA3AF]">FT Score</span>
                  <span className="font-bold tabular-nums text-white">{ftScore}</span>
                </div>
              </div>

              {/* Left Green Circle Checkmark + Right Inset Charcoal Pick/Market/Outcome Box */}
              <div className="mt-2.5 flex items-center gap-3">
                <div
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                    legWon
                      ? 'bg-[#1DB954] text-white'
                      : leg.status === 'VOID'
                        ? 'bg-neutral-500 text-white'
                        : 'bg-[#1DB954] text-white'
                  }`}
                  aria-label={isCashedOut ? statusText : leg.status}
                >
                  <Check className="h-3.5 w-3.5 stroke-[3.2]" />
                </div>

                <div className="relative flex-1 overflow-hidden rounded-[3px] bg-[#2D323B] px-3.5 py-3">
                  {/* Subtle Trophy Silhouette Watermark on Right (Exact Image 3) */}
                  <Trophy
                    aria-hidden="true"
                    className="pointer-events-none absolute right-3 top-1/2 h-16 w-16 -translate-y-1/2 text-white/[0.045]"
                  />

                  <div className="relative z-10 grid grid-cols-[72px_1fr] gap-x-3 gap-y-2 text-[14px]">
                    <span className="text-right text-[#9CA3AF]">Pick</span>
                    <span className="inline-flex items-center gap-1.5 font-bold tabular-nums text-white">
                      <span>
                        {leg.selectionLabel}@{leg.oddsTaken.toFixed(2)}
                      </span>
                      <Check className="h-4 w-4 text-[#22C55E] stroke-[2.8]" />
                    </span>

                    <span className="text-right text-[#9CA3AF]">Market</span>
                    <span className="font-bold text-white">{leg.marketLabel}</span>

                    <span className="text-right text-[#9CA3AF]">Outcome</span>
                    <span className="font-bold tabular-nums text-white">{outcomeValue}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Bottom Row 1: Number of Bets / Bet Details > (Exact Image 3) */}
      <div className="border-t border-white/[0.08] bg-[#1B1F27]">
        <button
          type="button"
          onClick={() => setBetDetailsOpen((v) => !v)}
          className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
        >
          <span className="text-[15px] font-medium text-white">
            Number of Bets: {betCount}
          </span>
          <span className="inline-flex items-center gap-1 text-[15px] font-semibold text-[#22C55E]">
            <span>Bet Details</span>
            <ChevronRight
              className={`h-4 w-4 transition-transform ${betDetailsOpen ? 'rotate-90' : ''}`}
            />
          </span>
        </button>

        {betDetailsOpen && (
          <div className="space-y-2 border-t border-white/[0.07] bg-[#222731] px-4 py-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Booking Code</span>
              <button
                type="button"
                onClick={() => onCopyText(bookingCode, 'Booking Code')}
                className="font-mono font-bold text-[#22C55E] hover:underline"
              >
                {bookingCode}
                {copiedCode === bookingCode ? ' (Copied)' : ''}
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Verify Code</span>
              <span className="font-mono font-bold text-[#22C55E]">{verifyCode}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Placed Time</span>
              <span className="font-semibold tabular-nums text-white">
                {formatDateTimeFullGhana(bet.createdAt)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Settled Time</span>
              <span className="font-semibold tabular-nums text-white">
                {formatDateTimeFullGhana(bet.settledAt || bet.createdAt)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Settlement Status</span>
              <span className="font-bold text-[#22C55E]">
                {statusText} · Verified & Credited
              </span>
            </div>
            {onOpenVerifyModal && (
              <button
                type="button"
                onClick={() => onOpenVerifyModal(verifyCode)}
                className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-[4px] bg-[#16A34A] px-4 text-xs font-bold text-white transition-colors hover:bg-[#15803D]"
              >
                <ShieldCheck className="h-4 w-4 stroke-[2.2]" />
                <span>Verify This Ticket Code</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Thick Dark Divider Strip (Exact Image 3) */}
      <div className="h-2.5 bg-[#12151B]" aria-hidden="true" />

      {/* Bottom Row 2: Check Transaction History > (Exact Image 3) */}
      <div className="bg-[#1B1F27]">
        <button
          type="button"
          onClick={() => setTransactionsOpen((v) => !v)}
          className="flex min-h-[52px] w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
        >
          <span className="text-[15px] font-medium text-white">
            Check Transaction History
          </span>
          <ChevronRight
            className={`h-5 w-5 text-[#22C55E] transition-transform ${transactionsOpen ? 'rotate-90' : ''}`}
          />
        </button>

        {transactionsOpen && (
          <div className="space-y-2 border-t border-white/[0.07] bg-[#222731] px-4 py-3.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Stake Debited</span>
              <span className="font-mono font-bold tabular-nums text-[#F41A2B]">
                -GHS {formatMoneyPlain(bet.stakeGhs)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">
                {isCashedOut ? 'Cashout Credited' : 'Winning Payout Credited'}
              </span>
              <span className="font-mono font-bold tabular-nums text-[#22C55E]">
                +GHS {formatMoneyPlain(actualPayout)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] pt-2">
              <span className="font-semibold text-neutral-200">Net Profit</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  netProfit >= 0 ? 'text-[#22C55E]' : 'text-amber-400'
                }`}
              >
                {netProfit >= 0 ? '+' : ''}GHS {formatMoneyPlain(netProfit)}
              </span>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
