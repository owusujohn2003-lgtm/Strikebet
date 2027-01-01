import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Home,
  Info,
  Loader2,
  Printer,
  ReceiptText,
  RotateCcw,
  RotateCw,
  Share2,
  ShieldCheck,
  Ticket,
  Trash2,
  Trophy,
  Wallet as WalletIcon,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import {
  copyToClipboard,
  downloadReceiptPng,
  formatBookingShareText,
  formatGhanaDateTime,
  receiptFromBet,
} from '../lib/bookingReceipt';
import { getSystemBetName } from '../lib/systemBets';
import {
  computeLiveOddsTrend,
  deriveBookingCode,
  formatBetTypeTitle,
  formatMatchVersus,
  formatMoneyPlain,
  formatSpacedColonScore,
  formatStartsShort,
} from '../lib/ticketFormatters';
import type { BetDetailsResponse, BetRecord, Wallet } from '../types';
import { TeamCrest } from './TeamCrest';
import { WonTicketSlip } from './WonTicketSlip';

interface TicketDetailsModalProps {
  bet: BetRecord;
  onClose: () => void;
  onRebet?: (bet: BetRecord) => void;
  onNavigateHome?: () => void;
  onOpenSupport?: () => void;
  onOpenVerifyModal?: (verifyCode: string) => void;
  onTicketCancelled?: (betId: string, wallet?: Wallet) => void;
}

function shortCode(name?: string): string {
  if (!name) return 'SB';
  const words = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
  return (words[0] ?? 'SB').slice(0, 3).toUpperCase();
}

function getMatchPillLabel(leg: BetRecord['selections'][number]): string {
  const st = (leg.matchStatus || '').toUpperCase();
  if (st === 'FT' || leg.status === 'WON' || leg.status === 'LOST') return 'Full Time';
  if (st === 'HT') return 'Half Time';
  if (st === 'LIVE') {
    return typeof leg.liveMinute === 'number' && leg.liveMinute > 0
      ? `Live ${leg.liveMinute}'`
      : 'Live';
  }
  if (st === 'CANCELLED' || st === 'POSTPONED') return st === 'POSTPONED' ? 'Postponed' : 'Cancelled';
  return 'Upcoming';
}

function getMatchStatusLine(leg: BetRecord['selections'][number]): string {
  const st = (leg.matchStatus || '').toUpperCase();
  const score = formatSpacedColonScore(leg);
  if (st === 'FT' || leg.status === 'WON' || leg.status === 'LOST') {
    return `Full time · ${score}`;
  }
  if (st === 'HT') {
    return `Half time · ${score}`;
  }
  if (st === 'LIVE') {
    const min = typeof leg.liveMinute === 'number' && leg.liveMinute > 0 ? `${leg.liveMinute}'` : 'Live';
    return `Live ${min} · ${score}`;
  }
  return formatStartsShort(leg.kickoffAt);
}

export function TicketDetailsModal({
  bet,
  onClose,
  onRebet,
  onNavigateHome,
  onOpenSupport,
  onOpenVerifyModal,
  onTicketCancelled,
}: TicketDetailsModalProps) {
  const [details, setDetails] = useState<BetDetailsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);
  const [savingImage, setSavingImage] = useState(false);

  // Open Running Ticket interactive disclosures (Image 3)
  const [showAuditInfo, setShowAuditInfo] = useState(false);
  const [hiddenMatchCards, setHiddenMatchCards] = useState<Record<number, boolean>>({});
  const [openTrackers, setOpenTrackers] = useState<Record<number, boolean>>({});
  const [betsCountOpen, setBetsCountOpen] = useState(false);
  const [txHistoryOpen, setTxHistoryOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void (async () => {
      try {
        const res = await apiFetch<BetDetailsResponse>(
          `/api/bets/${encodeURIComponent(bet.id)}/details`
        );
        if (active) setDetails(res);
      } catch {
        // Fallback smoothly to initial bet object
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [bet.id]);

  const activeBet = details?.bet ?? bet;
  const bookingCode = useMemo(() => deriveBookingCode(activeBet), [activeBet]);
  const isWon = activeBet.status === 'WON';
  const isCashedOut = activeBet.status === 'CASHED_OUT';
  const isLost = activeBet.status === 'LOST';
  const isVoid = activeBet.status === 'VOID' || activeBet.status === 'CANCELLED';
  const isOpen = activeBet.status === 'PENDING';

  async function handleCopy(text: string, label: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(label);
      setCopiedValue(text);
      window.setTimeout(() => {
        setCopied(null);
        setCopiedValue(null);
      }, 2000);
    }
  }

  async function handleShare() {
    const text = formatBookingShareText(receiptFromBet(activeBet));
    try {
      if (navigator.share) {
        await navigator.share({ title: `STRIKEBET ${activeBet.reference}`, text });
        return;
      }
      await handleCopy(text, 'share');
    } catch {
      // cancelled
    }
  }

  async function handleDownload() {
    setSavingImage(true);
    try {
      await downloadReceiptPng(receiptFromBet(activeBet));
    } finally {
      setSavingImage(false);
    }
  }

  async function handleCancelOpenTicket() {
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await apiFetch<{ bet?: BetRecord; wallet?: Wallet }>(
        `/api/bets/${encodeURIComponent(activeBet.id)}/cancel`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      onTicketCancelled?.(activeBet.id, res.wallet);
      onClose();
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Running or live tickets cannot be deleted once staked. Use Cash Out if available.'
      );
    } finally {
      setDeleting(false);
    }
  }

  // ── WON & CASHED OUT TICKET DETAILS (Exact Image 1 WonTicketSlip inside modal) ──
  if (isWon || isCashedOut) {
    return (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-2 backdrop-blur-sm sm:p-4 print:static print:bg-white print:p-0"
        role="dialog"
        aria-modal="true"
        aria-labelledby="won-ticket-details-heading"
      >
        <div className="flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-[#0B0D11] shadow-2xl print:max-h-none print:max-w-full print:rounded-none">
          <div className="flex-1 overflow-y-auto">
            <WonTicketSlip
              bet={activeBet}
              showTopHeader
              onBack={onClose}
              onNavigateHome={() => {
                onClose();
                onNavigateHome?.();
              }}
              onOpenSupport={() => {
                onClose();
                onOpenSupport?.();
              }}
              onOpenVerifyModal={
                onOpenVerifyModal
                  ? (code) => {
                      onClose();
                      onOpenVerifyModal(code);
                    }
                  : undefined
              }
              onShowOff={() => void handleShare()}
              onBetAgain={
                onRebet
                  ? (b) => {
                      onRebet(b);
                      onClose();
                    }
                  : undefined
              }
              onCopyText={(text, label) => void handleCopy(text, label)}
              copiedCode={copiedValue}
            />
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-white/[0.08] bg-[#12151B] px-4 py-2.5 print:hidden">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1B1F28] px-3 text-xs font-bold text-white hover:bg-[#232834]"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>Print</span>
              </button>
              <button
                type="button"
                disabled={savingImage}
                onClick={() => void handleDownload()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-[#1B1F28] px-3 text-xs font-bold text-white hover:bg-[#232834] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{savingImage ? 'Saving...' : 'Save Slip'}</span>
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg bg-white/10 px-4 text-xs font-bold text-white hover:bg-white/15"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── OPEN / RUNNING TICKET DETAILS (Exact Image 3 Design) ──
  if (isOpen) {
    const betCount =
      activeBet.betType === 'SYSTEM' && activeBet.combinationCount
        ? activeBet.combinationCount
        : 1;

    return (
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-2 backdrop-blur-sm sm:p-4 print:static print:bg-white print:p-0"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-details-heading"
      >
        <div className="flex max-h-[94vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0B0D11] text-white shadow-2xl print:max-h-none print:max-w-full print:rounded-none">
          {/* Exact Vibrant Red Top Bar */}
          <div className="flex h-[52px] shrink-0 items-center justify-between bg-[#F41A2B] px-3 text-white">
            <button
              type="button"
              onClick={onClose}
              aria-label="Back to Open Bets"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-white transition-opacity hover:opacity-85"
            >
              <ArrowLeft className="h-5 w-5 stroke-[2.4]" />
            </button>

            <h2
              id="ticket-details-heading"
              className="text-[17px] font-bold tracking-tight text-white"
            >
              Ticket Details
            </h2>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => void handleCopy(activeBet.reference, 'ref')}
                aria-label="Copy Ticket ID"
                title="Copy Ticket ID"
                className="flex h-10 w-9 items-center justify-center rounded-lg text-white transition-opacity hover:opacity-85"
              >
                {copied === 'ref' ? (
                  <Check className="h-5 w-5 stroke-[2.4]" />
                ) : (
                  <Ticket className="h-5 w-5 stroke-[2]" />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateHome?.();
                }}
                aria-label="Go to home"
                className="flex h-10 w-9 items-center justify-center rounded-lg text-white transition-opacity hover:opacity-85"
              >
                <Home className="h-5 w-5 stroke-[2]" />
              </button>
            </div>
          </div>

          {/* Scrollable Dark Stack */}
          <div className="flex-1 space-y-3 overflow-y-auto p-3.5 sm:p-4">
            {/* Card 1: Running Summary Card */}
            <div className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#13161C]">
              <div className="px-4 pt-4 pb-4">
                {/* Ticket ID + Singles / Multiple */}
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(activeBet.reference, 'ref')}
                    className="text-left text-[13.5px] text-[#8E95A2] transition-colors hover:text-white"
                  >
                    <span>Ticket ID: </span>
                    <span className="font-bold text-white">{activeBet.reference}</span>
                    {copied === 'ref' && (
                      <span className="ml-1.5 text-[11px] font-semibold text-[#29B249]">
                        Copied
                      </span>
                    )}
                  </button>
                  <span className="text-[14.5px] font-bold text-white">
                    {formatBetTypeTitle(activeBet)}
                  </span>
                </div>

                {/* Edit Bet (Gold Outline) + Running (Warm Amber) */}
                <div className="mt-3.5 flex items-center justify-end gap-2.5">
                  {onRebet && (
                    <button
                      type="button"
                      onClick={() => {
                        onRebet(activeBet);
                        onClose();
                      }}
                      className="inline-flex h-[34px] items-center justify-center rounded-full border border-[#EAB308] px-4 text-[13px] font-bold text-[#FACC15] transition-colors hover:bg-[#EAB308]/10"
                    >
                      Edit Bet
                    </button>
                  )}
                  <span className="inline-flex h-[34px] items-center justify-center rounded-full bg-[#3A2E14] px-4 text-[13px] font-bold text-[#FACC15]">
                    Running
                  </span>
                </div>

                {/* Financial Rows */}
                <div className="mt-4 space-y-2.5 text-[14.5px]">
                  <div className="flex items-center justify-between gap-3">
                    <span className="uppercase tracking-wide text-[13px] text-[#8E95A2]">
                      TOTAL RETURN
                    </span>
                    <span className="font-bold text-[#FACC15]">—</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#8E95A2]">Total Stake</span>
                    <span className="font-bold tabular-nums text-white">
                      GHS {formatMoneyPlain(activeBet.stakeGhs)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#8E95A2]">Total Odds</span>
                    <span className="font-bold tabular-nums text-white">
                      {activeBet.combinedOdds.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#8E95A2]">Total Pot. Win</span>
                    <span className="font-bold tabular-nums text-white">
                      GHS {formatMoneyPlain(activeBet.potentialWinGhs)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Booking Code Strip + Green Rebet Button */}
              <div className="border-t border-white/[0.06] bg-[#191D26] px-4 pt-3.5 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="text-[13.5px] text-[#8E95A2]">Booking Code</span>
                    <span className="font-mono text-[15px] font-extrabold tracking-wide text-[#29B249]">
                      {bookingCode}
                    </span>
                    {copied === 'code' && (
                      <span className="text-[11px] font-semibold text-emerald-300">Copied</span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleCopy(bookingCode, 'code')}
                      aria-label="Copy Booking Code"
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-300 transition-colors hover:bg-white/[0.07] hover:text-white"
                    >
                      {copied === 'code' ? (
                        <Check className="h-[18px] w-[18px] text-[#29B249]" />
                      ) : (
                        <Copy className="h-[18px] w-[18px]" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShare()}
                      aria-label="Share Ticket"
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-300 transition-colors hover:bg-white/[0.07] hover:text-white"
                    >
                      <Share2 className="h-[18px] w-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAuditInfo((v) => !v)}
                      aria-label="Ticket Information"
                      className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                        showAuditInfo
                          ? 'bg-white/10 text-white'
                          : 'text-neutral-300 hover:bg-white/[0.07] hover:text-white'
                      }`}
                    >
                      <Info className="h-[18px] w-[18px]" />
                    </button>
                  </div>
                </div>

                {showAuditInfo && (
                  <div className="mt-3 space-y-1.5 rounded-lg bg-[#12151C] px-3 py-2.5 text-xs text-neutral-300">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#8E95A2]">Placed</span>
                      <span className="font-semibold tabular-nums text-white">
                        {formatGhanaDateTime(activeBet.createdAt)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#8E95A2]">Customer</span>
                      <span className="font-semibold text-white">
                        {details?.customer.fullName || activeBet.userName || 'Verified Account'}
                      </span>
                    </div>
                    {details?.financials.walletTransactionReference && (
                      <div className="flex justify-between gap-2">
                        <span className="text-[#8E95A2]">Stake Tx Ref</span>
                        <span className="font-mono text-[11px] text-white">
                          {details.financials.walletTransactionReference}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {/* Full-width Green Rebet Button */}
                <button
                  type="button"
                  onClick={() => {
                    if (onRebet) {
                      onRebet(activeBet);
                      onClose();
                    } else {
                      void handleCopy(bookingCode, 'code');
                    }
                  }}
                  className="mt-3.5 flex h-[46px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#29B249] px-4 text-[15.5px] font-bold text-white transition-colors hover:bg-[#229B3E] active:scale-[0.99]"
                >
                  <RotateCw className="h-[18px] w-[18px] stroke-[2.4]" />
                  <span>Rebet</span>
                </button>
              </div>
            </div>

            {/* Card 2: Match Details Card(s) */}
            {activeBet.selections.map((leg, idx) => {
              const hidden = Boolean(hiddenMatchCards[idx]);
              const trackerOpen = Boolean(openTrackers[idx]);
              const trend = computeLiveOddsTrend(leg);
              const pillLabel = getMatchPillLabel(leg);
              const statusLine = getMatchStatusLine(leg);

              return (
                <div
                  key={`${leg.fixtureId}-${idx}`}
                  className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#13161C] p-4"
                >
                  <div className="text-[12.5px] text-[#8E95A2]">
                    Game ID: <span className="font-mono">{leg.fixtureId}</span> |
                  </div>

                  <h3 className="mt-1.5 text-[16.5px] font-bold leading-snug text-white">
                    {formatMatchVersus(leg)}
                  </h3>

                  <div className="mt-1 text-[13.5px] text-[#9BA3B2] tabular-nums">{statusLine}</div>

                  {/* Green Match Tracker Button */}
                  <button
                    type="button"
                    onClick={() =>
                      setOpenTrackers((prev) => ({ ...prev, [idx]: !prev[idx] }))
                    }
                    className="mt-2.5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[#29B249] transition-opacity hover:opacity-85"
                  >
                    <Clock className="h-4 w-4 stroke-[2.2]" />
                    <span>Match Tracker</span>
                  </button>

                  {trackerOpen && (
                    <div className="mt-2.5 space-y-1.5 rounded-lg bg-[#1A1F29] px-3 py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8E95A2]">Competition</span>
                        <span className="font-semibold text-white">{leg.leagueName}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8E95A2]">Kickoff</span>
                        <span className="font-semibold tabular-nums text-white">
                          {formatGhanaDateTime(leg.kickoffAt)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#8E95A2]">Selection Status</span>
                        <span className="font-semibold text-[#FACC15]">
                          {leg.displayStatus || leg.status || 'RUNNING'}
                        </span>
                      </div>
                    </div>
                  )}

                  {!hidden && (
                    <div className="mt-4 flex items-end justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-[15.5px] font-bold text-white tabular-nums">
                          Pick {leg.selectionLabel} @{leg.oddsTaken.toFixed(2)}
                        </div>
                        <div className="text-[13.5px] text-[#8E95A2]">
                          Market {leg.marketLabel}
                        </div>
                        <div className="flex items-center gap-1.5 text-[13px] font-bold tabular-nums">
                          <span className="text-[#FACC15]">
                            Live odds {trend.liveOdds.toFixed(2)}
                          </span>
                          {trend.direction === 'down' ? (
                            <span className="text-[#F41A2B]" aria-label="Odds decreased">
                              ▼
                            </span>
                          ) : trend.direction === 'up' ? (
                            <span className="text-[#29B249]" aria-label="Odds increased">
                              ▲
                            </span>
                          ) : (
                            <span className="font-normal text-[#8E95A2]">· steady</span>
                          )}
                        </div>
                      </div>

                      <span className="inline-flex shrink-0 items-center rounded-full bg-[#163156] px-3.5 py-1 text-[12.5px] font-semibold text-[#60A5FA]">
                        {pillLabel}
                      </span>
                    </div>
                  )}

                  {/* Centered Green Hide / Show Match Details Toggle */}
                  <div className="mt-4 border-t border-white/[0.06] pt-3 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setHiddenMatchCards((prev) => ({ ...prev, [idx]: !prev[idx] }))
                      }
                      className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#29B249] transition-opacity hover:opacity-85"
                    >
                      {hidden ? (
                        <>
                          <ChevronDown className="h-4 w-4" />
                          <span>Show Match Details</span>
                        </>
                      ) : (
                        <>
                          <ChevronUp className="h-4 w-4" />
                          <span>Hide Match Details</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Card 3: Number of Bets + Check Transaction History */}
            <div className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#13161C] divide-y divide-white/[0.06]">
              <div>
                <button
                  type="button"
                  onClick={() => setBetsCountOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-4 text-left text-[15px] font-medium text-white transition-colors hover:bg-white/[0.03]"
                >
                  <span>Number of Bets: {betCount}</span>
                  <ChevronRight
                    className={`h-4.5 w-4.5 text-[#8E95A2] transition-transform ${
                      betsCountOpen ? 'rotate-90' : ''
                    }`}
                  />
                </button>
                {betsCountOpen && (
                  <div className="border-t border-white/[0.06] bg-[#181C24] px-4 py-3 text-xs text-neutral-300 space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-[#8E95A2]">Bet Format</span>
                      <span className="font-bold text-white">{formatBetTypeTitle(activeBet)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#8E95A2]">Selections Included</span>
                      <span className="font-bold tabular-nums text-white">
                        {activeBet.selections.length}
                      </span>
                    </div>
                    {activeBet.unitStakeGhs && (
                      <div className="flex justify-between">
                        <span className="text-[#8E95A2]">Unit Stake</span>
                        <span className="font-bold tabular-nums text-white">
                          GHS {formatMoneyPlain(activeBet.unitStakeGhs)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setTxHistoryOpen((v) => !v)}
                  className="flex w-full items-center justify-between px-4 py-4 text-left text-[15px] font-medium text-white transition-colors hover:bg-white/[0.03]"
                >
                  <span>Check Transaction History</span>
                  <ChevronRight
                    className={`h-4.5 w-4.5 text-[#8E95A2] transition-transform ${
                      txHistoryOpen ? 'rotate-90' : ''
                    }`}
                  />
                </button>
                {txHistoryOpen && (
                  <div className="border-t border-white/[0.06] bg-[#181C24] px-4 py-3 space-y-2 text-xs">
                    {loading ? (
                      <div className="flex items-center gap-2 text-[#8E95A2]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Loading linked wallet ledger...</span>
                      </div>
                    ) : details && details.financials.walletTransactions.length > 0 ? (
                      details.financials.walletTransactions.map((tx) => (
                        <div
                          key={tx.id}
                          className="flex items-center justify-between gap-2 rounded-lg bg-[#12151C] px-3 py-2"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-white">{tx.type}</div>
                            <div className="truncate font-mono text-[10.5px] text-[#8E95A2]">
                              {tx.id}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 font-mono font-bold tabular-nums ${
                              tx.type === 'BET_STAKE' ? 'text-[#F41A2B]' : 'text-[#29B249]'
                            }`}
                          >
                            {tx.type === 'BET_STAKE' ? '-' : '+'}GHS{' '}
                            {formatMoneyPlain(tx.amountGhs)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="flex items-center justify-between rounded-lg bg-[#12151C] px-3 py-2">
                        <span className="text-[#8E95A2]">Stake Debited</span>
                        <span className="font-mono font-bold tabular-nums text-[#F41A2B]">
                          -GHS {formatMoneyPlain(activeBet.stakeGhs)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Red Delete Ticket Bar */}
            {!deleteConfirmOpen ? (
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteConfirmOpen(true);
                }}
                className="flex h-[48px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#F41A2B] px-4 text-[15px] font-bold text-white transition-colors hover:bg-[#D81322] active:scale-[0.99]"
              >
                <Trash2 className="h-[18px] w-[18px]" />
                <span>Delete Ticket</span>
              </button>
            ) : (
              <div className="space-y-2.5 rounded-[12px] border border-[#F41A2B]/40 bg-[#1C1216] p-3.5 text-xs">
                <p className="font-semibold text-white">
                  Cancel this open pre-match ticket and refund GHS{' '}
                  {formatMoneyPlain(activeBet.stakeGhs)} to your wallet?
                </p>
                <p className="text-[#9BA3B2]">
                  Live or started matches cannot be cancelled; use Cash Out on the Open Bets card
                  instead. Cancelled tickets remain archived under Void history.
                </p>
                {deleteError && (
                  <div className="rounded-lg bg-[#F41A2B]/15 px-3 py-2 font-semibold text-red-300">
                    {deleteError}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleCancelOpenTicket()}
                    className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#F41A2B] px-3 text-xs font-bold text-white hover:bg-[#D81322] disabled:opacity-60"
                  >
                    {deleting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    <span>{deleting ? 'Cancelling...' : 'Confirm Cancel & Refund'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteConfirmOpen(false);
                      setDeleteError(null);
                    }}
                    className="h-10 rounded-lg bg-white/10 px-4 text-xs font-bold text-white hover:bg-white/15"
                  >
                    Keep
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── LOST / VOID / CASHED OUT FULL TICKET DETAILS MODAL ──
  const actualPayout =
    details?.financials.actualPayoutGhs ??
    activeBet.actualPayoutGhs ??
    (isCashedOut
      ? (activeBet.cashedOutAmountGhs ?? 0)
      : isVoid
        ? activeBet.stakeGhs
        : 0);
  const profit =
    details?.financials.profitGhs ??
    activeBet.profitGhs ??
    Number((actualPayout - activeBet.stakeGhs).toFixed(2));

  const headerTheme = isCashedOut
    ? 'bg-gradient-to-r from-amber-500 to-yellow-500 text-[#111317]'
    : isLost
      ? 'bg-[#C81E2B] text-white'
      : 'bg-slate-600 text-white';

  const statusText = isCashedOut
    ? activeBet.isPartialCashout
      ? 'PARTIAL CASH OUT'
      : 'CASHED OUT'
    : isLost
      ? 'LOST'
      : 'VOID';

  const betTypeLabel =
    activeBet.betType === 'SYSTEM'
      ? `System · ${getSystemBetName(activeBet.systemType)}${
          activeBet.combinationCount ? ` (${activeBet.combinationCount} Bets)` : ''
        }`
      : activeBet.betType === 'MULTIPLE'
        ? `Multiple (${activeBet.selections.length} Selections)`
        : 'Single Bet';

  const hasAdjustedOdds =
    typeof activeBet.originalCombinedOdds === 'number' &&
    Math.abs(activeBet.originalCombinedOdds - activeBet.combinedOdds) > 0.005;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-5 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ticket-details-heading"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-neutral-800 bg-white text-neutral-900 shadow-2xl dark:bg-[#111318] dark:text-white print:max-h-none print:max-w-full print:rounded-none print:shadow-none">
        {/* Colored Status Header */}
        <div className={`flex items-center justify-between px-5 py-4 ${headerTheme}`}>
          <div className="flex items-center gap-2.5">
            {isCashedOut ? (
              <Trophy className="h-5 w-5 shrink-0" />
            ) : isLost ? (
              <XCircle className="h-5 w-5 shrink-0" />
            ) : (
              <Ban className="h-5 w-5 shrink-0" />
            )}
            <div>
              <h2
                id="ticket-details-heading"
                className="font-display text-base font-black tracking-wide uppercase"
              >
                Ticket Details · {statusText}
              </h2>
              <p className="font-mono text-xs opacity-90">#{activeBet.reference}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close ticket details"
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-black/15 hover:bg-black/25 print:hidden"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Scrollable Details Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* 1. TICKET INFORMATION */}
          <section className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-[#171A21]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                <ReceiptText className="h-3.5 w-3.5 text-[#E41827]" />
                1. Ticket Information
              </h3>
              <button
                type="button"
                onClick={() => void handleCopy(activeBet.reference, 'ref')}
                className="inline-flex items-center gap-1 rounded bg-neutral-200/80 px-2 py-1 font-mono text-[11px] font-bold text-neutral-800 hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-200"
              >
                {copied === 'ref' ? (
                  <Check className="h-3 w-3 text-emerald-500" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copied === 'ref' ? 'Copied' : activeBet.reference}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div>
                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">Customer</div>
                <div className="mt-0.5 font-bold text-neutral-900 dark:text-white">
                  {details?.customer.fullName || activeBet.userName || 'Verified Account'}
                </div>
                {details?.customer.accountId && (
                  <div className="font-mono text-[10.5px] text-neutral-500">
                    ID: {details.customer.accountId}
                  </div>
                )}
              </div>

              <div>
                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">Bet Type</div>
                <div className="mt-0.5 font-bold text-neutral-900 dark:text-white">
                  {betTypeLabel}
                </div>
                <div className="font-mono text-[10.5px] text-emerald-600 dark:text-emerald-400">
                  Booking: {bookingCode}
                </div>
              </div>

              <div>
                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">Status</div>
                <div className="mt-0.5 font-extrabold">
                  <span
                    className={
                      isCashedOut
                        ? 'text-amber-600 dark:text-amber-400'
                        : isLost
                          ? 'text-[#E41827] dark:text-red-400'
                          : 'text-slate-600 dark:text-slate-300'
                    }
                  >
                    {statusText}
                  </span>
                </div>
              </div>

              <div>
                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                  Date &amp; Time Placed
                </div>
                <div className="mt-0.5 font-semibold tabular-nums">
                  {formatGhanaDateTime(activeBet.createdAt)}
                </div>
              </div>

              <div>
                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                  Date &amp; Time Settled
                </div>
                <div className="mt-0.5 font-semibold tabular-nums">
                  {activeBet.settledAt ? formatGhanaDateTime(activeBet.settledAt) : '—'}
                </div>
              </div>

              <div>
                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                  Selections
                </div>
                <div className="mt-0.5 font-bold tabular-nums">
                  {activeBet.selections.length}{' '}
                  {activeBet.selections.length === 1 ? 'Match' : 'Matches'}
                </div>
              </div>
            </div>

            {isVoid && activeBet.voidReason && (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-300 bg-slate-200/70 px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                <Ban className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div>
                  <strong>Void Reason: </strong>
                  {activeBet.voidReason}
                </div>
              </div>
            )}
          </section>

          {/* 2. FINANCIAL INFORMATION */}
          <section className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-[#171A21]">
            <h3 className="mb-3 flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
              <WalletIcon className="h-3.5 w-3.5 text-[#E41827]" />
              2. Financial Information
            </h3>

            <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3">
              <div className="rounded-lg border border-neutral-200/80 bg-white p-2.5 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">Total Stake</div>
                <div className="mt-0.5 font-mono text-sm font-black tabular-nums">
                  {formatGhs(activeBet.stakeGhs)}
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200/80 bg-white p-2.5 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">Total Odds</div>
                <div className="mt-0.5 flex items-baseline gap-1.5 font-mono text-sm font-black tabular-nums">
                  <span>{activeBet.combinedOdds.toFixed(2)}</span>
                  {hasAdjustedOdds && activeBet.originalCombinedOdds && (
                    <span className="text-[11px] font-medium text-neutral-400 line-through">
                      {activeBet.originalCombinedOdds.toFixed(2)}
                    </span>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200/80 bg-white p-2.5 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">Potential Winnings</div>
                <div className="mt-0.5 font-mono text-sm font-black tabular-nums">
                  {formatGhs(activeBet.potentialWinGhs)}
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200/80 bg-white p-2.5 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">
                  {isCashedOut ? 'Cash-Out Amount' : isVoid ? 'Refunded Amount' : 'Actual Payout'}
                </div>
                <div
                  className={`mt-0.5 font-mono text-sm font-black tabular-nums ${
                    isCashedOut
                      ? 'text-amber-600 dark:text-amber-400'
                      : isLost
                        ? 'text-[#E41827] dark:text-red-400'
                        : 'text-neutral-900 dark:text-white'
                  }`}
                >
                  {formatGhs(actualPayout)}
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200/80 bg-white p-2.5 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">Net Profit</div>
                <div
                  className={`mt-0.5 font-mono text-sm font-black tabular-nums ${
                    profit > 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : profit < 0
                        ? 'text-[#E41827] dark:text-red-400'
                        : 'text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  {profit >= 0 ? '+' : ''}
                  {formatGhs(profit)}
                </div>
              </div>

              <div className="rounded-lg border border-neutral-200/80 bg-white p-2.5 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">Wallet Tx Ref</div>
                <div className="mt-0.5 truncate font-mono text-[11px] font-bold text-neutral-800 dark:text-neutral-200">
                  {loading
                    ? 'Loading...'
                    : details?.financials.payoutTransactionReference ||
                      details?.financials.walletTransactionReference ||
                      `stake:${activeBet.id.slice(0, 12)}`}
                </div>
              </div>
            </div>

            {details && details.financials.walletTransactions.length > 0 && (
              <div className="mt-3 border-t border-neutral-200 pt-2.5 dark:border-neutral-800">
                <div className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wide text-neutral-500">
                  Linked Wallet Ledger Transactions
                </div>
                <div className="space-y-1">
                  {details.financials.walletTransactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 text-[11px] dark:bg-[#111318]"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-neutral-800 dark:text-neutral-200">
                          {tx.type}
                        </span>
                        <span className="mx-1.5 text-neutral-400">·</span>
                        <span className="font-mono text-[10px] text-neutral-500">{tx.id}</span>
                      </div>
                      <span
                        className={`shrink-0 font-mono font-bold tabular-nums ${
                          tx.type === 'BET_STAKE'
                            ? 'text-[#E41827] dark:text-red-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {tx.type === 'BET_STAKE' ? '-' : '+'}
                        {formatGhs(tx.amountGhs)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 3. MATCH INFORMATION */}
          <section className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 dark:border-neutral-800 dark:bg-[#171A21]">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                <ShieldCheck className="h-3.5 w-3.5 text-[#E41827]" />
                3. Match Information ({activeBet.selections.length})
              </h3>
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-neutral-400" />}
            </div>

            <div className="space-y-2.5">
              {activeBet.selections.map((leg, idx) => {
                const split = leg.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i);
                const home = leg.homeTeam || split[0] || 'Home';
                const away = leg.awayTeam || split[1] || 'Away';
                const legStatus = (leg.displayStatus || leg.status || 'PENDING').toUpperCase();
                const isLegLost = legStatus === 'LOST';
                const isLegWon = legStatus === 'WON';
                const isLegVoid = legStatus === 'VOID';
                const score =
                  leg.finalScore ||
                  (typeof leg.homeScore === 'number' && typeof leg.awayScore === 'number'
                    ? `${leg.homeScore} - ${leg.awayScore}`
                    : null);

                return (
                  <div
                    key={`${leg.fixtureId}-${idx}`}
                    className={`rounded-xl border p-3 ${
                      isLegLost && isLost
                        ? 'border-red-500/60 bg-red-50/70 dark:border-red-700/70 dark:bg-red-950/30'
                        : isLegWon
                          ? 'border-emerald-500/35 bg-white dark:border-emerald-800/50 dark:bg-[#111318]'
                          : isLegVoid
                            ? 'border-slate-300 bg-slate-100/80 dark:border-slate-700 dark:bg-slate-900/40'
                            : 'border-neutral-200 bg-white dark:border-neutral-800 dark:bg-[#111318]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                      <div className="font-bold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                        {leg.leagueName}
                        {leg.kickoffAt ? ` · ${formatGhanaDateTime(leg.kickoffAt)}` : ''}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {isLegLost && isLost && activeBet.selections.length > 1 && (
                          <span className="inline-flex items-center gap-1 rounded bg-[#C81E2B] px-2 py-0.5 text-[10px] font-black uppercase text-white">
                            <AlertTriangle className="h-3 w-3" />
                            Losing Leg
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-black uppercase ${
                            isLegWon
                              ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400'
                              : isLegLost
                                ? 'bg-red-600/15 text-red-700 dark:text-red-400'
                                : 'bg-slate-500/20 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {legStatus}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2">
                          <TeamCrest
                            name={home}
                            shortName={shortCode(home)}
                            primaryColor={leg.homePrimaryColor || '#E41827'}
                            secondaryColor={leg.homeSecondaryColor || '#111827'}
                            logoUrl={leg.homeTeamLogo}
                            size={20}
                          />
                          <span className="truncate text-xs font-extrabold">{home}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <TeamCrest
                            name={away}
                            shortName={shortCode(away)}
                            primaryColor={leg.awayPrimaryColor || '#1F2937'}
                            secondaryColor={leg.awaySecondaryColor || '#9CA3AF'}
                            logoUrl={leg.awayTeamLogo}
                            size={20}
                          />
                          <span className="truncate text-xs font-extrabold">{away}</span>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div className="text-[10px] font-semibold uppercase text-neutral-500">
                          Final Score
                        </div>
                        <div className="font-mono text-sm font-black tabular-nums">
                          {score || '—'}
                        </div>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-neutral-100/80 px-3 py-1.5 text-xs dark:bg-black/30">
                      <div>
                        <span className="text-[10.5px] font-semibold text-neutral-500">
                          {leg.marketLabel}:{' '}
                        </span>
                        <span className="font-extrabold text-neutral-900 dark:text-white">
                          {leg.selectionLabel}
                        </span>
                      </div>
                      <span className="font-mono font-black tabular-nums text-[#E41827] dark:text-red-400">
                        {isLegVoid ? (
                          <span>
                            <span className="mr-1 text-neutral-400 line-through">
                              {leg.oddsTaken.toFixed(2)}
                            </span>
                            1.00
                          </span>
                        ) : (
                          `@${leg.oddsTaken.toFixed(2)}`
                        )}
                      </span>
                    </div>

                    {isLegVoid && leg.voidReason && (
                      <div className="mt-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                        Void reason: {leg.voidReason}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 bg-neutral-50 px-4 py-3 dark:border-neutral-800 dark:bg-[#0B0D10] print:hidden">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-bold text-neutral-800 hover:border-neutral-400 dark:border-neutral-700 dark:bg-[#171A21] dark:text-neutral-200"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-bold text-neutral-800 hover:border-neutral-400 dark:border-neutral-700 dark:bg-[#171A21] dark:text-neutral-200"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>
            <button
              type="button"
              disabled={savingImage}
              onClick={() => void handleDownload()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 text-xs font-bold text-neutral-800 hover:border-neutral-400 disabled:opacity-50 dark:border-neutral-700 dark:bg-[#171A21] dark:text-neutral-200"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{savingImage ? 'Saving...' : 'Image'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {onRebet && (
              <button
                type="button"
                onClick={() => {
                  onRebet(activeBet);
                  onClose();
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#E41827] px-3.5 text-xs font-extrabold text-white hover:bg-[#C81220]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Rebet</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-neutral-300 bg-white px-4 text-xs font-bold text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:bg-[#171A21] dark:text-neutral-200"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
