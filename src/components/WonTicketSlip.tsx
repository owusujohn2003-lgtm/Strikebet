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
import {
  deriveBookingCode,
  deriveVerifyCode,
  formatBetTypeTitle,
  formatMatchVersus,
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
  onOpenVerifyModal,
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
  const betCount =
    bet.betType === 'SYSTEM' && bet.combinationCount
      ? bet.combinationCount
      : bet.selections.length;

  // Won slips show "Won" with zero cashout indication; cashed-out slips explicitly show "Cashout"
  const statusText = isCashedOut ? 'Cashout' : 'Won';

  function toggleTracker(index: number) {
    setOpenTrackerIndices((prev) => ({ ...prev, [index]: !prev[index] }));
  }

  return (
    <article className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D11] text-white shadow-sm">
      {/* Vibrant Red "Ticket Details" Top Bar */}
      {showTopHeader && (
        <div className="flex h-[52px] items-center justify-between bg-[#E50914] px-3.5 text-white">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to ticket list"
            className="flex h-10 w-10 items-center justify-start text-white transition-opacity hover:opacity-85"
          >
            <ArrowLeft className="h-5 w-5 stroke-[2.3]" />
          </button>

          <h2
            id="won-ticket-details-heading"
            className="text-[17px] font-bold tracking-tight text-white"
          >
            Ticket Details
          </h2>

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

      {/* Main Dark Stack */}
      <div className="space-y-3 p-3 sm:p-4">
        {/* Card 1: Dark Charcoal Summary Card */}
        <div className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#13161C] text-white">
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

            {/* Singles / Multiple + Green Trophy Won / Cashout */}
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[17px] font-bold tracking-tight text-white">
                {formatBetTypeTitle(bet)}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[17px] font-bold text-[#28B446]">
                <Trophy className="h-[18px] w-[18px] text-[#28B446] stroke-[2.2]" />
                <span>{statusText}</span>
              </span>
            </div>

            {/* Financial Rows */}
            <div className="mt-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14.5px] font-normal text-[#8E95A2]">
                  Total Return (GHS)
                </span>
                <span className="text-[15.5px] font-bold tabular-nums text-[#28B446]">
                  {formatMoneyPlain(actualPayout)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14.5px] font-normal text-[#8E95A2]">Total Stake</span>
                <span className="text-[15.5px] font-bold tabular-nums text-white">
                  {formatMoneyPlain(bet.stakeGhs)}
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
            className="flex w-full items-center justify-center gap-2 border-t border-white/[0.06] bg-[#191D26] px-4 py-3 text-center transition-colors hover:bg-[#202530]"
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
            className="flex w-full items-center justify-center gap-2 border-t border-white/[0.06] bg-[#222630] px-4 py-3 text-center transition-colors hover:bg-[#2A2F3B]"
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
            const ftScore = formatColonScore(leg);
            const outcomeValue = formatOutcomeValue(leg);
            const legWon =
              leg.status === 'WON' ||
              (!isCashedOut && leg.status !== 'VOID' && leg.status !== 'LOST');
            const trackerOpen = Boolean(openTrackerIndices[idx]);

            return (
              <div
                key={`${leg.fixtureId}-${idx}`}
                className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#13161C] p-4 text-white"
              >
                {/* Thin vertical top tick */}
                <div className="mb-2 h-3.5 w-[1.5px] bg-[#6E7685]" aria-hidden="true" />

                {/* Home v Away Headline */}
                <h3 className="text-[16px] font-bold leading-snug text-white">
                  {formatMatchVersus(leg)}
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
                  <div className="mt-2.5 space-y-1 rounded-lg bg-[#1C2029] px-3 py-2.5 text-xs text-neutral-300">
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
                        {leg.matchStatus || 'FT'} · {isCashedOut ? 'Cashout' : leg.status}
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
                    aria-label={isCashedOut ? 'Cashout' : leg.status}
                  >
                    <Check className="h-4 w-4 stroke-[3]" />
                  </div>

                  <div className="relative flex-1 overflow-hidden rounded-[10px] bg-[#1C2029] px-4 py-3">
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

        {/* Card 3: Crisp WHITE "Verify this bet" Card (Exact Image 1 contrast card) */}
        <div className="overflow-hidden rounded-[14px] bg-white text-[#14171D] shadow-sm">
          <button
            type="button"
            onClick={() => setVerifyOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-4 text-left transition-colors hover:bg-neutral-50"
          >
            <span className="inline-flex items-center gap-2.5 text-[15px] font-bold text-[#14171D]">
              <ShieldCheck className="h-5 w-5 text-[#28B446] stroke-[2.2]" />
              <span>Verify this bet</span>
            </span>
            {verifyOpen ? (
              <ChevronUp className="h-5 w-5 text-[#14171D]" />
            ) : (
              <ChevronDown className="h-5 w-5 text-[#14171D]" />
            )}
          </button>

          {verifyOpen && (
            <div className="space-y-2.5 border-t border-neutral-200 px-4 py-3.5 text-xs text-[#14171D]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500">Verification Code</span>
                <span className="font-mono font-bold text-[#28B446]">{verifyCode}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500">Ticket Reference</span>
                <span className="font-mono font-semibold">{bet.reference}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500">Placed Time</span>
                <span className="font-semibold tabular-nums">
                  {formatDateTimeGhana(bet.createdAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500">Settled Time</span>
                <span className="font-semibold tabular-nums">
                  {formatDateTimeGhana(bet.settledAt || bet.createdAt)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-500">Settlement</span>
                <span className="font-bold text-[#28B446]">
                  {isCashedOut
                    ? 'Cashout · Verified & Credited'
                    : 'Won · Verified & Credited'}
                </span>
              </div>
              {onOpenVerifyModal && (
                <button
                  type="button"
                  onClick={() => onOpenVerifyModal(verifyCode)}
                  className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-[10px] bg-[#29B249] px-4 text-xs font-bold text-white transition-colors hover:bg-[#229B3E]"
                >
                  <ShieldCheck className="h-4 w-4 stroke-[2.2]" />
                  <span>Open Verify Bet Checker</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Card 4: Dark "Number of Bets / Bet Transactions >" Card (Exact Image 1 bottom bar) */}
        <div className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#13161C] text-white">
          <button
            type="button"
            onClick={() => setTransactionsOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-4 text-left transition-colors hover:bg-white/[0.03]"
          >
            <span className="text-[15px] font-semibold text-neutral-200">
              Number of Bets: {betCount}
            </span>
            <span className="inline-flex items-center gap-1 text-[15px] font-semibold text-[#28B446]">
              <span>Bet Transactions</span>
              <ChevronRight
                className={`h-4 w-4 transition-transform ${transactionsOpen ? 'rotate-90' : ''}`}
              />
            </span>
          </button>

          {transactionsOpen && (
            <div className="space-y-2 border-t border-white/[0.07] bg-[#181C24] px-4 py-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8E95A2]">Stake Debited</span>
                <span className="font-mono font-bold tabular-nums text-[#F41A2B]">
                  -GHS {formatMoneyPlain(bet.stakeGhs)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8E95A2]">
                  {isCashedOut ? 'Cashout Credited' : 'Winning Payout Credited'}
                </span>
                <span className="font-mono font-bold tabular-nums text-[#28B446]">
                  +GHS {formatMoneyPlain(actualPayout)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] pt-2">
                <span className="font-semibold text-neutral-200">Net Profit</span>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    netProfit >= 0 ? 'text-[#28B446]' : 'text-amber-400'
                  }`}
                >
                  {netProfit >= 0 ? '+' : ''}GHS {formatMoneyPlain(netProfit)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
