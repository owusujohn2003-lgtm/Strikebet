import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BadgeCheck,
  Ban,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  ShieldCheck,
  TrendingUp,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatMoneyPlain } from '../lib/ticketFormatters';
import { getSystemBetName } from '../lib/systemBets';
import type { BetRecord, SystemBetType } from '../types';

export interface VerifiedSelection {
  fixtureId: string;
  matchLabel: string;
  homeTeam?: string;
  awayTeam?: string;
  leagueName: string;
  kickoffAt: string;
  marketKey: string;
  marketLabel: string;
  selectionKey: string;
  selectionLabel: string;
  oddsTaken: number;
  oddsSource?: string;
  status: 'PENDING' | 'WON' | 'LOST' | 'VOID';
  displayStatus?: string;
  finalScore?: string | null;
  matchStatus?: string;
  homeScore?: number;
  awayScore?: number;
}

export interface VerifiedTicketPayload {
  verified: true;
  original: true;
  verifyCode: string;
  ticket: {
    id: string;
    reference: string;
    bookingCode: string | null;
    betType: 'SINGLE' | 'MULTIPLE' | 'SYSTEM';
    systemType?: SystemBetType | null;
    combinationCount?: number | null;
    status: BetRecord['status'];
    stakeGhs: number;
    combinedOdds: number;
    potentialWinGhs: number;
    actualPayoutGhs: number;
    cashedOutAmountGhs: number | null;
    isPartialCashout: boolean;
    voidReason: string | null;
    createdAt: string;
    settledAt: string | null;
    selections: VerifiedSelection[];
  };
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

function formatTicketType(ticket: VerifiedTicketPayload['ticket']): string {
  if (ticket.betType === 'SINGLE') return 'Singles';
  if (ticket.betType === 'SYSTEM') {
    return `System · ${getSystemBetName(ticket.systemType ?? undefined)}`;
  }
  return 'Multiple';
}

function formatMatchVersusTitle(leg: VerifiedSelection): string {
  if (leg.homeTeam && leg.awayTeam) {
    return `${leg.homeTeam} v ${leg.awayTeam}`;
  }
  const parts = leg.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i);
  if (parts.length >= 2) {
    return `${parts[0].trim()} v ${parts[1].trim()}`;
  }
  return leg.matchLabel;
}

function formatColonScore(leg: VerifiedSelection): string {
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

function formatOutcomeValue(leg: VerifiedSelection): string {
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

interface VerifyBetPanelProps {
  initialCode?: string;
  onClose?: () => void;
  showCloseButton?: boolean;
}

export function VerifyBetPanel({
  initialCode = '',
  onClose,
  showCloseButton = false,
}: VerifyBetPanelProps) {
  const [codeInput, setCodeInput] = useState(initialCode.trim().toUpperCase());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<VerifiedTicketPayload | null>(null);
  const [openTrackers, setOpenTrackers] = useState<Record<number, boolean>>({});

  async function runVerification(rawInput: string) {
    const cleaned = rawInput.replace(/\s+/g, '').trim().toUpperCase();
    if (!cleaned) {
      setError('Enter a verification code shown under a ticket slip.');
      setResult(null);
      return;
    }
    if (!/^[A-Z0-9-]{6,36}$/.test(cleaned)) {
      setError('Verification codes contain letters and numbers only (e.g. GHKQ87HD8A9R0Z2Z).');
      setResult(null);
      return;
    }

    setLoading(true);
    setError(null);
    setOpenTrackers({});
    try {
      const data = await apiFetch<VerifiedTicketPayload>(
        `/api/bets/verify/${encodeURIComponent(cleaned)}`
      );
      setResult(data);
      setCodeInput(data.verifyCode || cleaned);
    } catch (err) {
      setResult(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Verification code not found. Please check the code and try again.'
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const trimmed = initialCode.trim().toUpperCase();
    if (trimmed) {
      setCodeInput(trimmed);
      void runVerification(trimmed);
    }
  }, [initialCode]);

  const ticket = result?.ticket;
  const isWon = ticket?.status === 'WON';
  const isCashedOut = ticket?.status === 'CASHED_OUT';
  const isLost = ticket?.status === 'LOST';
  const isVoid = ticket?.status === 'VOID' || ticket?.status === 'CANCELLED';

  const statusText = isWon
    ? 'Won'
    : isCashedOut
      ? 'Cashout'
      : isLost
        ? 'Lost'
        : isVoid
          ? 'Void'
          : 'Running';

  const statusColorClass =
    isWon || isCashedOut
      ? 'text-[#28B446]'
      : isLost
        ? 'text-[#F41A2B]'
        : isVoid
          ? 'text-slate-300'
          : 'text-[#FACC15]';

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D11] text-white">
      <div className="p-4 sm:p-5">
        {/* Header Row: Green BadgeCheck + Bold White "Verify Bet" + optional Close × */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BadgeCheck className="h-6 w-6 shrink-0 text-[#28B446] stroke-[2.2]" />
            <h2
              id="verify-bet-heading"
              className="text-[20px] font-bold tracking-tight text-white"
            >
              Verify Bet
            </h2>
          </div>

          {showCloseButton && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Verify Bet"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9BA3B2] transition-colors hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Centered Muted Subtitle (Exact Image 2 copy) */}
        <p className="mx-auto mt-3.5 max-w-md text-center text-[13.5px] leading-relaxed text-[#9BA3B2]">
          Enter the verification code shown under a won slip to confirm the result was settled
          fairly.
        </p>

        {/* White Input + Vibrant Green Verify Button */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runVerification(codeInput);
          }}
          className="mt-4 flex items-center gap-2.5"
        >
          <input
            type="text"
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            placeholder="GHKQ87HD8A9R0Z2Z"
            aria-label="Ticket verification code"
            autoComplete="off"
            spellCheck={false}
            className="h-[48px] min-w-0 flex-1 rounded-[13px] bg-white px-4 font-mono text-[15px] font-bold uppercase tracking-wider text-[#111317] placeholder:font-normal placeholder:tracking-normal placeholder:text-neutral-400 outline-none ring-2 ring-transparent transition-shadow focus:ring-[#29B249]"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-[48px] shrink-0 items-center justify-center gap-2 rounded-[13px] bg-[#29B249] px-5 text-[15px] font-bold text-white transition-colors hover:bg-[#229B3E] active:scale-[0.98] disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-[18px] w-[18px] animate-spin" />
            ) : (
              <ShieldCheck className="h-[18px] w-[18px] stroke-[2.3]" />
            )}
            <span>{loading ? 'Checking' : 'Verify'}</span>
          </button>
        </form>

        {/* Error State */}
        {error && (
          <div className="mt-4 flex items-start gap-2.5 rounded-[13px] border border-[#F41A2B]/60 bg-[#1F1215] px-4 py-3 text-xs font-medium text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F41A2B]" />
            <span>{error}</span>
          </div>
        )}

        {/* Verified Result Stack (Exact Image 2 Layout) */}
        {result && ticket && (
          <div className="mt-4 space-y-3.5">
            {/* Crisp WHITE "Original ticket" Banner with Red Border */}
            <div className="flex items-center gap-2.5 rounded-[13px] border-[1.5px] border-[#F41A2B] bg-white px-4 py-3.5 text-[#5A6270] shadow-xs">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-[#5A6270] stroke-[2]" />
              <span className="text-[15px] font-semibold tracking-tight text-[#5A6270]">
                Original ticket
              </span>
            </div>

            {/* Dark Summary Card */}
            <div className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#13161C] text-white">
              <div className="px-4 pt-4 pb-4">
                <div className="text-[13px] font-normal text-[#8E95A2]">
                  Ticket ID: {ticket.reference}
                </div>

                {/* Singles / Multiple + Status */}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[17px] font-bold tracking-tight text-white">
                    {formatTicketType(ticket)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[17px] font-bold ${statusColorClass}`}
                  >
                    {isWon || isCashedOut ? (
                      <Trophy className="h-[18px] w-[18px] text-[#28B446] stroke-[2.2]" />
                    ) : isLost ? (
                      <XCircle className="h-[18px] w-[18px] text-[#F41A2B] stroke-[2.2]" />
                    ) : isVoid ? (
                      <Ban className="h-[18px] w-[18px] text-slate-300 stroke-[2.2]" />
                    ) : (
                      <Clock className="h-[18px] w-[18px] text-[#FACC15] stroke-[2.2]" />
                    )}
                    <span>{statusText}</span>
                  </span>
                </div>

                {/* Financial Rows */}
                <div className="mt-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14.5px] text-[#8E95A2]">Total Return (GHS)</span>
                    <span className={`text-[15.5px] font-bold tabular-nums ${statusColorClass}`}>
                      {ticket.status === 'PENDING'
                        ? '—'
                        : formatMoneyPlain(ticket.actualPayoutGhs)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14.5px] text-[#8E95A2]">Total Stake</span>
                    <span className="text-[15.5px] font-bold tabular-nums text-white">
                      {formatMoneyPlain(ticket.stakeGhs)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14.5px] text-[#8E95A2]">Total Odds</span>
                    <span className="text-[15.5px] font-bold tabular-nums text-white">
                      {ticket.combinedOdds.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bottom Inset Verify Code Strip */}
              <div className="flex items-center justify-center gap-2 border-t border-white/[0.06] bg-[#222630] px-4 py-3 text-center">
                <span className="text-[14px] text-[#8E95A2]">Verify Code:</span>
                <span className="font-mono text-[14px] font-bold tracking-wider text-[#28B446]">
                  {result.verifyCode}
                </span>
              </div>
            </div>

            {/* Dark Match Card(s) */}
            <div className="space-y-3">
              {ticket.selections.map((leg, idx) => {
                const ftScore = formatColonScore(leg);
                const outcomeValue = formatOutcomeValue(leg);
                const trackerOpen = Boolean(openTrackers[idx]);
                const legLost = leg.status === 'LOST';
                const legVoid = leg.status === 'VOID';

                return (
                  <div
                    key={`${leg.fixtureId}-${idx}`}
                    className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#13161C] p-4 text-white"
                  >
                    {/* Vertical top tick */}
                    <div className="mb-2 h-3.5 w-[1.5px] bg-[#6E7685]" aria-hidden="true" />

                    {/* Home v Away */}
                    <h3 className="text-[16px] font-bold leading-snug text-white">
                      {formatMatchVersusTitle(leg)}
                    </h3>

                    {/* Green Match Tracker > */}
                    <button
                      type="button"
                      onClick={() =>
                        setOpenTrackers((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className="mt-2 inline-flex items-center gap-1.5 text-[14px] font-semibold text-[#28B446] transition-opacity hover:opacity-85"
                    >
                      <TrendingUp className="h-4 w-4 stroke-[2.2]" />
                      <span>Match Tracker</span>
                      <ChevronRight
                        className={`h-4 w-4 transition-transform ${
                          trackerOpen ? 'rotate-90' : ''
                        }`}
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

                    {/* Status Circle + Inset Pick/Market/Outcome Box */}
                    <div className="mt-3 flex items-center gap-3">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${
                          legLost
                            ? 'bg-[#F41A2B]'
                            : legVoid
                              ? 'bg-slate-500'
                              : 'bg-[#28B446]'
                        }`}
                        aria-label={isCashedOut ? 'Cashout' : leg.status}
                      >
                        {legLost ? (
                          <X className="h-4 w-4 stroke-[3]" />
                        ) : legVoid ? (
                          <Ban className="h-4 w-4 stroke-[2.5]" />
                        ) : (
                          <Check className="h-4 w-4 stroke-[3]" />
                        )}
                      </div>

                      <div className="relative flex-1 overflow-hidden rounded-[10px] bg-[#1C2029] px-4 py-3">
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
                              {!legLost && !legVoid && (
                                <Check className="h-4 w-4 text-[#28B446] stroke-[2.8]" />
                              )}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-3">
                            <span className="text-[#8E95A2]">Market</span>
                            <span className="text-right font-bold text-white">
                              {leg.marketLabel}
                            </span>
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

            {/* Bottom Confirmation Text (Exact Image 2 footer line) */}
            <p className="pt-1 text-[12.5px] text-[#8E95A2]">This is the original ticket.</p>
          </div>
        )}
      </div>
    </div>
  );
}

interface VerifyBetModalProps {
  open: boolean;
  initialCode?: string;
  onClose: () => void;
}

export function VerifyBetModal({ open, initialCode = '', onClose }: VerifyBetModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-bet-heading"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl shadow-2xl">
        <VerifyBetPanel initialCode={initialCode} onClose={onClose} showCloseButton />
      </div>
    </div>
  );
}
