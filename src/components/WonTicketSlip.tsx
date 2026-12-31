import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Headphones,
  Home,
  Megaphone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import type { BetRecord } from '../types';

interface WonTicketSlipProps {
  bet: BetRecord;
  showTopHeader?: boolean;
  onBack?: () => void;
  onNavigateHome?: () => void;
  onOpenSupport?: () => void;
  onShowOff: (bet: BetRecord) => void;
  onBetAgain?: (bet: BetRecord) => void;
  onCopyText: (text: string, label: string) => void;
  copiedCode: string | null;
}

function formatMoney(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDateTimeGhana(iso: string | null | undefined): string {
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

/**
 * Generates a deterministic 15-character uppercase verification code from a ticket's
 * ID and reference so every won slip has a stable, scannable Verify Code.
 */
function deriveVerifyCode(bet: BetRecord): string {
  const seed = `${bet.reference}|${bet.id}|${bet.createdAt}`;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const c = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  let out = 'GH';
  for (let i = 0; i < 13; i++) {
    const mixed = Math.imul(h1 ^ (h2 >>> (i % 16)), 0x27d4eb2d) + i * 31;
    h1 = (h1 << 5) | (h1 >>> 27);
    h2 = (h2 << 7) | (h2 >>> 25);
    out += alphabet[Math.abs(mixed) % alphabet.length];
  }
  return out;
}

function deriveBookingCode(bet: BetRecord): string {
  if (bet.bookingCode && bet.bookingCode.trim()) return bet.bookingCode.trim().toUpperCase();
  const clean = bet.reference.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.slice(-6) || 'SB1000';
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
  const dashScore = hasScores
    ? `${leg.homeScore}-${leg.awayScore}`
    : leg.finalScore
      ? leg.finalScore.replace(/\s*:\s*/, '-').replace(/\s+/g, '')
      : '';

  if (market.includes('correct score') && dashScore) {
    return dashScore;
  }
  if (leg.status === 'WON') {
    return leg.selectionLabel;
  }
  if (leg.status === 'VOID') {
    return 'Void';
  }
  return dashScore || leg.selectionLabel;
}

export function WonTicketSlip({
  bet,
  showTopHeader = true,
  onBack,
  onNavigateHome,
  onOpenSupport,
  onShowOff,
  onBetAgain,
  onCopyText,
  copiedCode,
}: WonTicketSlipProps) {
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [transactionsOpen, setTransactionsOpen] = useState(false);
  const [openTrackerIndices, setOpenTrackerIndices] = useState<Record<number, boolean>>({});

  const isCashedOut = bet.status === 'CASHED_OUT';
  const actualPayout =
    bet.actualPayoutGhs !== undefined
      ? bet.actualPayoutGhs
      : isCashedOut
        ? (bet.cashedOutAmountGhs ?? 0)
        : bet.potentialWinGhs;
  const netProfit = Number((actualPayout - bet.stakeGhs).toFixed(2));
  const bookingCode = useMemo(() => deriveBookingCode(bet), [bet]);
  const verifyCode = useMemo(() => deriveVerifyCode(bet), [bet]);

  const statusText = isCashedOut
    ? bet.isPartialCashout
      ? 'Cashed Out'
      : 'Cashed Out'
    : 'Won';

  function toggleTracker(index: number) {
    setOpenTrackerIndices((prev) => ({ ...prev, [index]: !prev[index] }));
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-neutral-200/90 bg-[#F3F4F6] shadow-sm dark:border-neutral-800 dark:bg-[#0D0F13]">
      {/* Exact Red "Ticket Details" Top Bar */}
      {showTopHeader && (
        <div className="flex h-[52px] items-center justify-between bg-[#D8000C] px-3.5 text-white">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to ticket list"
            className="flex h-10 w-10 items-center justify-start text-white transition-opacity hover:opacity-85"
          >
            <ArrowLeft className="h-5 w-5 stroke-[2.2]" />
          </button>

          <h2 className="text-[17px] font-bold tracking-tight text-white">Ticket Details</h2>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onOpenSupport}
              aria-label="Customer support"
              className="flex h-10 w-9 items-center justify-center text-white transition-opacity hover:opacity-85"
            >
              <Headphones className="h-[20px] w-[20px] stroke-[2]" />
            </button>
            <button
              type="button"
              onClick={onNavigateHome}
              aria-label="Go to home"
              className="flex h-10 w-9 items-center justify-center text-white transition-opacity hover:opacity-85"
            >
              <Home className="h-[20px] w-[20px] stroke-[2]" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Stack */}
      <div className="space-y-3 p-3 sm:p-4">
        {/* Card 1: Top Dark Charcoal Summary Card */}
        <div className="overflow-hidden rounded-[14px] bg-[#1E2127] text-white shadow-sm">
          <div className="px-4 pt-4 pb-4">
            {/* Ticket ID */}
            <button
              type="button"
              onClick={() => onCopyText(bet.reference, 'Ticket ID')}
              className="text-left text-[13px] font-normal text-[#8E95A2] transition-colors hover:text-neutral-200"
              title="Tap to copy Ticket ID"
            >
              Ticket ID: {bet.reference}
              {copiedCode === bet.reference ? ' (Copied)' : ''}
            </button>

            {/* Singles / Multiple + Green Trophy Won */}
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[17px] font-bold tracking-tight text-white">
                {bet.betType === 'SINGLE'
                  ? 'Singles'
                  : bet.betType === 'SYSTEM'
                    ? `System${bet.systemType ? ` · ${bet.systemType.replace(/_/g, ' ')}` : ''}`
                    : 'Multiple'}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[17px] font-bold text-[#28B446]">
                <Trophy className="h-[18px] w-[18px] text-[#28B446] stroke-[2.2]" />
                <span>{statusText}</span>
              </span>
            </div>

            {/* Financial Rows */}
            <div className="mt-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14.5px] font-normal text-[#8E95A2]">Total Return (GHS)</span>
                <span className="text-[15.5px] font-bold tabular-nums text-[#28B446]">
                  {formatMoney(actualPayout)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14.5px] font-normal text-[#8E95A2]">Total Stake</span>
                <span className="text-[15.5px] font-bold tabular-nums text-white">
                  {formatMoney(bet.stakeGhs)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14.5px] font-normal text-[#8E95A2]">Total Odds</span>
                <span className="text-[15.5px] font-bold tabular-nums text-white">
                  {bet.combinedOdds.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Yellow "Show Off" + Green "Bet Again" Buttons */}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onShowOff(bet)}
                className="flex h-[46px] items-center justify-center gap-2 rounded-[10px] bg-[#FFCC00] px-3 text-[15px] font-bold text-[#111317] transition-colors hover:bg-[#F2C200] active:scale-[0.99]"
              >
                <Megaphone className="h-[18px] w-[18px] stroke-[2.2]" />
                <span>Show Off</span>
              </button>

              <button
                type="button"
                onClick={() => onBetAgain?.(bet)}
                disabled={!onBetAgain}
                className="flex h-[46px] items-center justify-center gap-2 rounded-[10px] bg-[#29B249] px-3 text-[15px] font-bold text-white transition-colors hover:bg-[#229B3E] active:scale-[0.99] disabled:opacity-60"
              >
                <Sparkles className="h-[18px] w-[18px] stroke-[2.2]" />
                <span>Bet Again</span>
              </button>
            </div>
          </div>

          {/* Booking Code Band */}
          <button
            type="button"
            onClick={() => onCopyText(bookingCode, 'Booking Code')}
            className="flex w-full items-center justify-center gap-2 border-t border-white/[0.06] bg-[#252830] px-4 py-3 text-center transition-colors hover:bg-[#2A2E38]"
          >
            <span className="text-[14px] text-[#8E95A2]">Booking Code:</span>
            <span className="text-[14.5px] font-bold tracking-wide text-[#28B446]">
              {bookingCode}
            </span>
            {copiedCode === bookingCode && (
              <span className="text-[11px] font-semibold text-emerald-300">Copied</span>
            )}
          </button>

          {/* Verify Code Band */}
          <button
            type="button"
            onClick={() => onCopyText(verifyCode, 'Verify Code')}
            className="flex w-full items-center justify-center gap-2 border-t border-white/[0.06] bg-[#2B2F38] px-4 py-3 text-center transition-colors hover:bg-[#313640]"
          >
            <span className="text-[14px] text-[#8E95A2]">Verify Code:</span>
            <span className="font-mono text-[14px] font-bold tracking-wider text-[#28B446]">
              {verifyCode}
            </span>
            {copiedCode === verifyCode && (
              <span className="text-[11px] font-semibold text-emerald-300">Copied</span>
            )}
          </button>
        </div>

        {/* Card 2: Dark Charcoal Match Selection Card(s) */}
        <div className="space-y-3">
          {bet.selections.map((leg, idx) => {
            const parts = leg.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i);
            const homeName = leg.homeTeam || parts[0] || 'Home';
            const awayName = leg.awayTeam || parts[1] || 'Away';
            const ftScore = formatColonScore(leg);
            const outcomeValue = formatOutcomeValue(leg);
            const legWon = leg.status === 'WON' || (!isCashedOut && leg.status !== 'VOID' && leg.status !== 'LOST');
            const trackerOpen = Boolean(openTrackerIndices[idx]);

            return (
              <div
                key={`${leg.fixtureId}-${idx}`}
                className="overflow-hidden rounded-[14px] bg-[#1E2127] p-4 text-white shadow-sm"
              >
                {/* Thin vertical top tick matching reference */}
                <div className="mb-2 h-3.5 w-[1.5px] bg-[#6E7685]" aria-hidden="true" />

                {/* Home v Away Headline */}
                <h3 className="text-[16px] font-bold leading-snug text-white">
                  {homeName} v {awayName}
                </h3>

                {/* Green Match Tracker > */}
                <button
                  type="button"
                  onClick={() => toggleTracker(idx)}
                  className="mt-2 inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#28B446] transition-opacity hover:opacity-85"
                >
                  <TrendingUp className="h-4 w-4 stroke-[2.2]" />
                  <span>Match Tracker</span>
                  <ChevronRight
                    className={`h-4 w-4 transition-transform ${trackerOpen ? 'rotate-90' : ''}`}
                  />
                </button>

                {trackerOpen && (
                  <div className="mt-2.5 rounded-lg bg-[#262A33] px-3 py-2.5 text-xs text-neutral-300 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#8E95A2]">Competition</span>
                      <span className="font-semibold text-white">{leg.leagueName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#8E95A2]">Kickoff</span>
                      <span className="font-semibold tabular-nums text-white">
                        {formatDateTimeGhana(leg.kickoffAt)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#8E95A2]">Match Status</span>
                      <span className="font-semibold text-[#28B446]">
                        {leg.matchStatus || 'FT'} · {leg.status}
                      </span>
                    </div>
                  </div>
                )}

                {/* FT Score */}
                <div className="mt-3 flex items-center gap-3 text-[14.5px]">
                  <span className="text-[#8E95A2]">FT Score</span>
                  <span className="font-bold tabular-nums text-white">{ftScore}</span>
                </div>

                {/* Green Circle Checkmark + Inner Pick/Market/Outcome Box */}
                <div className="mt-3 flex items-center gap-3">
                  <div
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                      legWon
                        ? 'bg-[#28B446] text-white'
                        : leg.status === 'VOID'
                          ? 'bg-neutral-500 text-white'
                          : 'bg-[#28B446] text-white'
                    }`}
                    aria-label={leg.status}
                  >
                    <Check className="h-4 w-4 stroke-[3]" />
                  </div>

                  <div className="relative flex-1 overflow-hidden rounded-[10px] bg-[#292D36] px-4 py-3">
                    {/* Subtle Faded Green Trophy Watermark in bottom-right */}
                    <Trophy
                      aria-hidden="true"
                      className="pointer-events-none absolute -bottom-2 right-2 h-16 w-16 text-[#28B446]/[0.14]"
                    />

                    <div className="relative z-10 space-y-2.5 text-[14px]">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#8E95A2]">Pick</span>
                        <span className="inline-flex items-center gap-1.5 font-bold tabular-nums text-white">
                          <span>
                            {leg.selectionLabel}@{leg.oddsTaken.toFixed(2)}
                          </span>
                          <Check className="h-4 w-4 text-[#28B446] stroke-[2.8]" />
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#8E95A2]">Market</span>
                        <span className="text-right font-bold text-white">{leg.marketLabel}</span>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[#8E95A2]">Outcome</span>
                        <span className="text-right font-bold tabular-nums text-white">
                          {outcomeValue}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Card 3: Expandable White "Verify this bet" Card */}
        <div className="overflow-hidden rounded-[14px] border border-neutral-200/80 bg-white text-[#14171D] shadow-xs dark:border-neutral-800 dark:bg-[#161920] dark:text-white">
          <button
            type="button"
            onClick={() => setVerifyOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-4 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
          >
            <span className="inline-flex items-center gap-2.5 text-[15px] font-bold">
              <ShieldCheck className="h-5 w-5 text-[#28B446] stroke-[2.2]" />
              <span>Verify this bet</span>
            </span>
            {verifyOpen ? (
              <ChevronUp className="h-5 w-5 text-neutral-500" />
            ) : (
              <ChevronDown className="h-5 w-5 text-neutral-500" />
            )}
          </button>

          {verifyOpen && (
            <div className="space-y-2 border-t border-neutral-200/80 px-4 py-3.5 text-xs dark:border-neutral-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">Verification Code</span>
                <span className="font-mono font-bold text-[#28B446]">{verifyCode}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">Ticket Reference</span>
                <span className="font-mono font-semibold">{bet.reference}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">Placed Time</span>
                <span className="font-semibold tabular-nums">
                  {formatDateTimeGhana(bet.createdAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">Settled Time</span>
                <span className="font-semibold tabular-nums">
                  {formatDateTimeGhana(bet.settledAt || bet.createdAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">Payout Status</span>
                <span className="font-bold text-[#28B446]">Verified &amp; Credited to Wallet</span>
              </div>
            </div>
          )}
        </div>

        {/* Card 4: Bottom White "Number of Bets / Bet Transactions >" Card */}
        <div className="overflow-hidden rounded-[14px] border border-neutral-200/80 bg-white text-[#14171D] shadow-xs dark:border-neutral-800 dark:bg-[#161920] dark:text-white">
          <button
            type="button"
            onClick={() => setTransactionsOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-4 text-left transition-colors hover:bg-neutral-50 dark:hover:bg-white/[0.03]"
          >
            <span className="text-[15px] font-semibold">
              Number of Bets: {bet.selections.length}
            </span>
            <span className="inline-flex items-center gap-1 text-[15px] font-semibold text-[#28B446]">
              <span>Bet Transactions</span>
              <ChevronRight
                className={`h-4 w-4 transition-transform ${transactionsOpen ? 'rotate-90' : ''}`}
              />
            </span>
          </button>

          {transactionsOpen && (
            <div className="space-y-2 border-t border-neutral-200/80 px-4 py-3.5 text-xs dark:border-neutral-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">Stake Debited</span>
                <span className="font-mono font-bold tabular-nums text-red-600 dark:text-red-400">
                  -GHS {formatMoney(bet.stakeGhs)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500 dark:text-neutral-400">
                  {isCashedOut ? 'Cash Out Credited' : 'Winning Payout Credited'}
                </span>
                <span className="font-mono font-bold tabular-nums text-[#28B446]">
                  +GHS {formatMoney(actualPayout)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-neutral-200/70 pt-2 dark:border-neutral-800">
                <span className="font-semibold text-neutral-700 dark:text-neutral-200">
                  Net Profit
                </span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    netProfit >= 0 ? 'text-[#28B446]' : 'text-amber-600'
                  }`}
                >
                  {netProfit >= 0 ? '+' : ''}GHS {formatMoney(netProfit)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
