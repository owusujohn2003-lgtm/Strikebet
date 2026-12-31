import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  Printer,
  ReceiptText,
  RotateCcw,
  Share2,
  ShieldCheck,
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
import type { BetDetailsResponse, BetRecord } from '../types';
import { TeamCrest } from './TeamCrest';

interface TicketDetailsModalProps {
  bet: BetRecord;
  onClose: () => void;
  onRebet?: (bet: BetRecord) => void;
}

function shortCode(name?: string): string {
  if (!name) return 'SB';
  const words = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
  return (words[0] ?? 'SB').slice(0, 3).toUpperCase();
}

export function TicketDetailsModal({ bet, onClose, onRebet }: TicketDetailsModalProps) {
  const [details, setDetails] = useState<BetDetailsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [savingImage, setSavingImage] = useState(false);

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
  const isWon = activeBet.status === 'WON';
  const isCashedOut = activeBet.status === 'CASHED_OUT';
  const isLost = activeBet.status === 'LOST';
  const isVoid = activeBet.status === 'VOID' || activeBet.status === 'CANCELLED';
  const isOpen = activeBet.status === 'PENDING';

  const actualPayout =
    details?.financials.actualPayoutGhs ??
    activeBet.actualPayoutGhs ??
    (isWon
      ? activeBet.potentialWinGhs
      : isCashedOut
        ? (activeBet.cashedOutAmountGhs ?? 0)
        : isVoid
          ? activeBet.stakeGhs
          : 0);
  const profit =
    details?.financials.profitGhs ??
    activeBet.profitGhs ??
    (isOpen ? 0 : Number((actualPayout - activeBet.stakeGhs).toFixed(2)));

  const headerTheme = isWon
    ? 'bg-emerald-600 text-white'
    : isCashedOut
      ? 'bg-gradient-to-r from-amber-500 to-yellow-500 text-[#111317]'
      : isLost
        ? 'bg-[#C81E2B] text-white'
        : isVoid
          ? 'bg-slate-600 text-white'
          : 'bg-gradient-to-r from-[#111318] to-[#1E222B] text-white border-b border-orange-500/40';

  const statusText = isWon
    ? 'WON'
    : isCashedOut
      ? activeBet.isPartialCashout
        ? 'PARTIAL CASH OUT'
        : 'CASHED OUT'
      : isLost
        ? 'LOST'
        : isVoid
          ? 'VOID'
          : activeBet.openBucket === 'LIVE'
            ? 'LIVE · RUNNING'
            : 'OPEN · PENDING';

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

  async function handleCopy(text: string, label: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopied(label);
      window.setTimeout(() => setCopied(null), 2000);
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
            {isWon || isCashedOut ? (
              <Trophy className="h-5 w-5 shrink-0" />
            ) : isLost ? (
              <XCircle className="h-5 w-5 shrink-0" />
            ) : isVoid ? (
              <Ban className="h-5 w-5 shrink-0" />
            ) : (
              <Clock className="h-5 w-5 shrink-0 text-orange-400" />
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
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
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
                {activeBet.bookingCode && (
                  <div className="font-mono text-[10.5px] text-emerald-600 dark:text-emerald-400">
                    Booking: {activeBet.bookingCode}
                  </div>
                )}
              </div>

              <div>
                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">Status</div>
                <div className="mt-0.5 font-extrabold">
                  <span
                    className={
                      isWon
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : isCashedOut
                          ? 'text-amber-600 dark:text-amber-400'
                          : isLost
                            ? 'text-[#E41827] dark:text-red-400'
                            : isVoid
                              ? 'text-slate-600 dark:text-slate-300'
                              : 'text-orange-600 dark:text-orange-400'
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
                  {activeBet.settledAt ? formatGhanaDateTime(activeBet.settledAt) : 'Pending'}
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
              <div className="rounded-lg bg-white p-2.5 border border-neutral-200/80 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">Total Stake</div>
                <div className="mt-0.5 font-mono text-sm font-black tabular-nums">
                  {formatGhs(activeBet.stakeGhs)}
                </div>
              </div>

              <div className="rounded-lg bg-white p-2.5 border border-neutral-200/80 dark:border-neutral-800 dark:bg-[#111318]">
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

              <div className="rounded-lg bg-white p-2.5 border border-neutral-200/80 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">Potential Winnings</div>
                <div className="mt-0.5 font-mono text-sm font-black tabular-nums">
                  {formatGhs(activeBet.potentialWinGhs)}
                </div>
              </div>

              <div className="rounded-lg bg-white p-2.5 border border-neutral-200/80 dark:border-neutral-800 dark:bg-[#111318]">
                <div className="text-[10.5px] text-neutral-500">
                  {isCashedOut ? 'Cash-Out Amount' : isVoid ? 'Refunded Amount' : 'Actual Payout'}
                </div>
                <div
                  className={`mt-0.5 font-mono text-sm font-black tabular-nums ${
                    isWon
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : isCashedOut
                        ? 'text-amber-600 dark:text-amber-400'
                        : isLost
                          ? 'text-[#E41827] dark:text-red-400'
                          : 'text-neutral-900 dark:text-white'
                  }`}
                >
                  {isOpen ? 'Pending' : formatGhs(actualPayout)}
                </div>
              </div>

              <div className="rounded-lg bg-white p-2.5 border border-neutral-200/80 dark:border-neutral-800 dark:bg-[#111318]">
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
                  {isOpen ? '—' : `${profit >= 0 ? '+' : ''}${formatGhs(profit)}`}
                </div>
              </div>

              <div className="rounded-lg bg-white p-2.5 border border-neutral-200/80 dark:border-neutral-800 dark:bg-[#111318]">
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
                const isLegRunning = legStatus === 'RUNNING';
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
                                : isLegVoid
                                  ? 'bg-slate-500/20 text-slate-700 dark:text-slate-300'
                                  : isLegRunning
                                    ? 'bg-orange-500/15 text-orange-700 dark:text-orange-400'
                                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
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
                          {leg.matchStatus === 'LIVE' || leg.matchStatus === 'HT'
                            ? `Live ${leg.liveMinute ? `${leg.liveMinute}'` : leg.matchStatus}`
                            : leg.matchStatus === 'FT' || isLegWon || isLegLost
                              ? 'Final Score'
                              : leg.matchStatus || 'Scheduled'}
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
