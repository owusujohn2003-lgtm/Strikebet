import { useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  PlusCircle,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import { formatGhs } from '../lib/api';
import {
  copyToClipboard,
  downloadReceiptPng,
  formatBookingShareText,
  formatGhanaDateTime,
  receiptFromBet,
} from '../lib/bookingReceipt';
import { getSystemBetName } from '../lib/systemBets';
import type { BetRecord, UserProfile } from '../types';
import { TeamCrest } from './TeamCrest';

interface BetConfirmationModalProps {
  bets: BetRecord[];
  user: UserProfile | null;
  onClose: () => void;
  onViewMyBets: () => void;
  onPlaceAnotherBet: () => void;
}

function shortCode(name?: string): string {
  if (!name) return 'SB';
  const parts = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return parts.slice(0, 3).map((p) => p[0]).join('').toUpperCase();
  return (parts[0] ?? 'SB').slice(0, 3).toUpperCase();
}

export function BetConfirmationModal({
  bets,
  user,
  onClose,
  onViewMyBets,
  onPlaceAnotherBet,
}: BetConfirmationModalProps) {
  const [copiedRef, setCopiedRef] = useState(false);
  const [copiedBooking, setCopiedBooking] = useState(false);
  const [savingImg, setSavingImg] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (bets.length === 0) return null;

  const primaryBet = bets[0];
  const isBatchSingles = bets.length > 1;
  const totalStakeGhs = bets.reduce((sum, b) => sum + b.stakeGhs, 0);
  const totalPotentialGhs = bets.reduce((sum, b) => sum + b.potentialWinGhs, 0);
  const totalProfitGhs = Math.max(0, Number((totalPotentialGhs - totalStakeGhs).toFixed(2)));
  const totalSelections = bets.reduce((sum, b) => sum + b.selections.length, 0);

  const betTypeLabel = isBatchSingles
    ? `Single Bets (${bets.length} Tickets)`
    : primaryBet.betType === 'SYSTEM'
      ? `System · ${getSystemBetName(primaryBet.systemType)}${
          primaryBet.combinationCount ? ` (${primaryBet.combinationCount} Bets)` : ''
        }`
      : primaryBet.betType === 'MULTIPLE'
        ? `Multiple (${primaryBet.selections.length}-Fold)`
        : 'Single Bet';

  async function handleCopyReference() {
    const refValue = isBatchSingles ? bets.map((b) => b.reference).join(', ') : primaryBet.reference;
    const ok = await copyToClipboard(refValue);
    if (ok) {
      setCopiedRef(true);
      setFeedback(`Copied ticket reference: ${refValue}`);
      window.setTimeout(() => setCopiedRef(false), 2200);
    }
  }

  async function handleCopyBooking() {
    if (!primaryBet.bookingCode) return;
    const ok = await copyToClipboard(primaryBet.bookingCode);
    if (ok) {
      setCopiedBooking(true);
      setFeedback(`Copied booking code: ${primaryBet.bookingCode}`);
      window.setTimeout(() => setCopiedBooking(false), 2200);
    }
  }

  async function handleShare() {
    const text = formatBookingShareText(receiptFromBet(primaryBet));
    try {
      if (navigator.share) {
        await navigator.share({
          title: `STRIKEBET Ticket ${primaryBet.reference}`,
          text,
        });
        return;
      }
      const ok = await copyToClipboard(text);
      if (ok) setFeedback('Ticket summary copied — ready to share.');
    } catch {
      // user cancelled native share
    }
  }

  async function handleDownloadPng() {
    setSavingImg(true);
    try {
      const filename = await downloadReceiptPng(receiptFromBet(primaryBet));
      setFeedback(`Saved receipt image: ${filename}`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to save receipt image.');
    } finally {
      setSavingImg(false);
    }
  }

  function handlePrint() {
    window.print();
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-5 print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="strikebet-confirmation-title"
    >
      <div className="relative flex max-h-[92vh] w-full max-w-[460px] flex-col overflow-hidden rounded-2xl border border-neutral-800 bg-[#111318] text-white shadow-2xl print:max-h-none print:max-w-full print:rounded-none print:border-neutral-300 print:bg-white print:text-black print:shadow-none">
        {/* Top STRIKEBET Red Header */}
        <div className="flex items-center justify-between bg-[#E41827] px-4 py-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <img
              src="/strikebet-logo.png"
              alt="STRIKEBET"
              className="h-8 w-8 rounded-lg bg-black/20 object-contain p-0.5"
            />
            <div>
              <div className="font-display text-base font-black tracking-wider uppercase leading-none">
                STRIKEBET
              </div>
              <div
                id="strikebet-confirmation-title"
                className="mt-0.5 flex items-center gap-1 text-[11px] font-bold text-white/95"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Bet Confirmed &amp; Accepted</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close confirmation ticket"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/20 text-white hover:bg-black/35 print:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Official Ticket Receipt */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5">
          {/* Ticket Metadata Block */}
          <div className="rounded-xl border border-neutral-800 bg-[#181B22] p-3.5 space-y-2 print:border-neutral-300 print:bg-neutral-50">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                  Ticket Reference
                </div>
                <div className="font-mono text-sm font-black text-white print:text-black">
                  {primaryBet.reference}
                </div>
                {isBatchSingles && (
                  <div className="mt-0.5 text-[10.5px] text-neutral-400">
                    +{bets.length - 1} additional single ticket{bets.length - 1 > 1 ? 's' : ''}
                  </div>
                )}
              </div>
              <span className="inline-flex items-center gap-1 rounded bg-emerald-600/20 px-2.5 py-1 text-[10.5px] font-black uppercase tracking-wide text-emerald-400 border border-emerald-500/30 print:text-emerald-700">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                OPEN
              </span>
            </div>

            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 border-t border-white/10 pt-2.5 text-[11.5px] print:border-neutral-200">
              <div>
                <span className="text-neutral-400">Date &amp; Time:</span>
                <div className="font-semibold tabular-nums text-white print:text-black">
                  {formatGhanaDateTime(primaryBet.createdAt)}
                </div>
              </div>
              <div className="text-right">
                <span className="text-neutral-400">Customer:</span>
                <div className="truncate font-semibold text-white print:text-black">
                  {user?.fullName || user?.email || 'Verified Member'}
                </div>
              </div>
              <div>
                <span className="text-neutral-400">Bet Type:</span>
                <div className="font-bold text-white print:text-black">{betTypeLabel}</div>
              </div>
              <div className="text-right">
                <span className="text-neutral-400">Selections:</span>
                <div className="font-bold tabular-nums text-white print:text-black">
                  {totalSelections} {totalSelections === 1 ? 'Match' : 'Matches'}
                </div>
              </div>
            </div>

            {primaryBet.bookingCode && !isBatchSingles && (
              <div className="flex items-center justify-between rounded-lg bg-black/35 px-3 py-2 text-xs print:bg-neutral-100">
                <span className="text-neutral-400">Booking Code</span>
                <button
                  type="button"
                  onClick={() => void handleCopyBooking()}
                  className="inline-flex items-center gap-1.5 font-mono font-black tracking-wider text-emerald-400 hover:text-emerald-300 print:text-emerald-700"
                >
                  <span>{primaryBet.bookingCode}</span>
                  {copiedBooking ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
          </div>

          {/* Selections Breakdown */}
          <div className="rounded-xl border border-neutral-800 bg-[#181B22] divide-y divide-white/10 print:border-neutral-300 print:bg-white print:divide-neutral-200">
            {bets.flatMap((b) =>
              b.selections.map((sel, idx) => {
                const split = sel.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i);
                const home = sel.homeTeam || split[0] || 'Home';
                const away = sel.awayTeam || split[1] || 'Away';
                return (
                  <div key={`${b.id}-${sel.fixtureId}-${idx}`} className="p-3">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                      <span className="truncate">{sel.leagueName}</span>
                      {sel.kickoffAt && (
                        <span className="shrink-0 tabular-nums">
                          {formatGhanaDateTime(sel.kickoffAt)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5">
                          <TeamCrest
                            name={home}
                            shortName={shortCode(home)}
                            primaryColor={sel.homePrimaryColor || '#E41827'}
                            secondaryColor={sel.homeSecondaryColor || '#111827'}
                            logoUrl={sel.homeTeamLogo}
                            size={18}
                          />
                          <span className="truncate text-xs font-bold text-white print:text-black">
                            {home}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <TeamCrest
                            name={away}
                            shortName={shortCode(away)}
                            primaryColor={sel.awayPrimaryColor || '#1F2937'}
                            secondaryColor={sel.awaySecondaryColor || '#9CA3AF'}
                            logoUrl={sel.awayTeamLogo}
                            size={18}
                          />
                          <span className="truncate text-xs font-bold text-white print:text-black">
                            {away}
                          </span>
                        </div>
                      </div>
                      <span className="shrink-0 rounded bg-black/50 px-2.5 py-1 font-mono text-xs font-black tabular-nums text-emerald-400 print:bg-neutral-100 print:text-emerald-700">
                        {sel.oddsTaken.toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px]">
                      <span className="text-neutral-400">{sel.marketLabel}</span>
                      <span className="font-bold text-red-400 print:text-red-700">
                        {sel.selectionLabel}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Financial Totals Summary */}
          <div className="rounded-xl border border-neutral-800 bg-[#0B0D10] p-3.5 space-y-2 text-xs print:border-neutral-300 print:bg-neutral-50">
            <div className="flex items-center justify-between">
              <span className="text-neutral-400">Total Stake</span>
              <span className="font-mono font-bold tabular-nums text-white print:text-black">
                {formatGhs(totalStakeGhs)}
              </span>
            </div>
            {!isBatchSingles && (
              <div className="flex items-center justify-between">
                <span className="text-neutral-400">
                  {primaryBet.betType === 'SYSTEM' ? 'Effective Combined Odds' : 'Total Odds'}
                </span>
                <span className="font-mono font-bold tabular-nums text-white print:text-black">
                  {primaryBet.combinedOdds.toFixed(2)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-neutral-400">Potential Profit</span>
              <span className="font-mono font-bold tabular-nums text-emerald-400 print:text-emerald-700">
                +{formatGhs(totalProfitGhs)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-white/10 pt-2 text-sm font-black print:border-neutral-200">
              <span className="text-white print:text-black">Potential Payout</span>
              <span className="font-mono tabular-nums text-[#E41827] print:text-red-700">
                {formatGhs(totalPotentialGhs)}
              </span>
            </div>
          </div>

          {feedback && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-center text-[11px] font-semibold text-emerald-300 print:hidden">
              {feedback}
            </div>
          )}
        </div>

        {/* Bottom 5 Action Buttons + Download Image */}
        <div className="border-t border-neutral-800 bg-[#0B0D10] p-3.5 space-y-2 print:hidden">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onViewMyBets}
              className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#E41827] px-3 text-xs font-extrabold text-white transition-colors hover:bg-[#C81220]"
            >
              <span>View My Bets</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onPlaceAnotherBet}
              className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-white px-3 text-xs font-extrabold text-[#0B0D10] transition-colors hover:bg-neutral-200"
            >
              <PlusCircle className="h-3.5 w-3.5 text-[#E41827]" />
              <span>Place Another Bet</span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyReference()}
              className="flex h-9 items-center justify-center gap-1 rounded-lg border border-neutral-700 bg-[#181B22] px-2 text-[11px] font-bold text-neutral-200 hover:border-white/40 hover:text-white"
            >
              {copiedRef ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedRef ? 'Copied' : 'Copy Ref'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex h-9 items-center justify-center gap-1 rounded-lg border border-neutral-700 bg-[#181B22] px-2 text-[11px] font-bold text-neutral-200 hover:border-white/40 hover:text-white"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="flex h-9 items-center justify-center gap-1 rounded-lg border border-neutral-700 bg-[#181B22] px-2 text-[11px] font-bold text-neutral-200 hover:border-white/40 hover:text-white"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Share</span>
            </button>
            <button
              type="button"
              disabled={savingImg}
              onClick={() => void handleDownloadPng()}
              className="flex h-9 items-center justify-center gap-1 rounded-lg border border-neutral-700 bg-[#181B22] px-2 text-[11px] font-bold text-neutral-200 hover:border-white/40 hover:text-white disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{savingImg ? '...' : 'Image'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
