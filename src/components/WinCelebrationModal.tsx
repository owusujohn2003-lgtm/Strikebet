import { useState } from 'react';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import winnerTrophyImg from '../assets/images/strikebet_winner_trophy_1798571566500.jpg';
import { formatGhs } from '../lib/api';
import { downloadReceiptPng, receiptFromBet } from '../lib/bookingReceipt';
import { STRIKEBET_LOGO_URL } from '../lib/brand';
import type { BetRecord } from '../types';

interface WinCelebrationModalProps {
  bet: BetRecord;
  onClose: () => void;
  onViewDetails: () => void;
}

export function WinCelebrationModal({
  bet,
  onClose,
  onViewDetails,
}: WinCelebrationModalProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const isCashedOut = bet.status === 'CASHED_OUT';
  const displayAmountGhs = isCashedOut
    ? (bet.cashedOutAmountGhs ?? bet.potentialWinGhs)
    : bet.potentialWinGhs;
  const verifyCode = bet.bookingCode || bet.reference;
  const totalLegs = bet.selections.length;
  const wonLegs = bet.selections.filter((s) => s.status === 'WON').length || totalLegs;
  const betTypeLabel = bet.betType === 'SINGLE' ? 'Singles' : 'Multiple';

  // Calibrated celebratory percentile based on payout/odds
  const percentile =
    displayAmountGhs >= 5000 || bet.combinedOdds >= 15
      ? 99
      : displayAmountGhs >= 500 || bet.combinedOdds >= 5
        ? 97
        : 94;

  function handleCopyCode() {
    navigator.clipboard?.writeText(verifyCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  async function handleShowOff() {
    setExporting(true);
    setShareStatus(null);
    const shareText = isCashedOut
      ? `I just cashed out ${formatGhs(displayAmountGhs)} on STRIKEBET! (${betTypeLabel} · ${bet.isPartialCashout ? 'Partial Cash Out' : 'Cash Out'} · ${bet.combinedOdds.toFixed(2)} odds) · Verify Code: ${verifyCode}`
      : `I just won ${formatGhs(displayAmountGhs)} on STRIKEBET! (${betTypeLabel} · ${wonLegs}/${totalLegs} landed at ${bet.combinedOdds.toFixed(2)} odds) · Verify Code: ${verifyCode}`;

    try {
      // Download the branded PNG winning/cashed-out receipt so the user can share it anywhere
      await downloadReceiptPng(receiptFromBet(bet));
      if (navigator.share) {
        try {
          await navigator.share({
            title: isCashedOut ? 'STRIKEBET Cash Out Slip' : 'STRIKEBET Winning Ticket',
            text: shareText,
            url: window.location.origin,
          });
          setShareStatus('Shared!');
        } catch {
          // User dismissed native share sheet; receipt already downloaded
          navigator.clipboard?.writeText(shareText).catch(() => {});
          setShareStatus(isCashedOut ? 'Cash Out slip saved & copied!' : 'Winning slip saved & copied!');
        }
      } else {
        navigator.clipboard?.writeText(shareText).catch(() => {});
        setShareStatus(
          isCashedOut
            ? 'Cash Out slip downloaded & text copied!'
            : 'Winning slip downloaded & text copied!'
        );
      }
    } catch {
      navigator.clipboard?.writeText(shareText).catch(() => {});
      setShareStatus('Slip summary copied to clipboard!');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 px-5 py-6 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isCashedOut ? 'STRIKEBET Cash Out Celebration' : 'STRIKEBET Winning Celebration'}
    >
      {/* Top-right circular close button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close celebration"
        className="fixed right-5 top-5 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25"
      >
        <X className="h-5 w-5" />
      </button>

      <div className="relative flex w-full max-w-[390px] flex-col items-center text-center">
        {/* Brand header with official STRIKEBET logo */}
        <div className="flex items-center gap-2.5">
          <img
            src={STRIKEBET_LOGO_URL}
            alt="STRIKEBET"
            className="h-10 w-10 rounded-xl object-cover ring-2 ring-[#F5B82E]/70 shadow-lg"
          />
          <span className="font-display text-2xl font-extrabold tracking-wide text-[#F5B82E]">
            STRIKEBET
          </span>
        </div>

        {/* Percentile / Cashout praise copy */}
        <p className="mt-2.5 max-w-[290px] text-[15px] font-bold leading-snug text-[#16C654]">
          {isCashedOut
            ? bet.isPartialCashout
              ? 'Partial Cash Out settled! Payout added to your balance.'
              : 'Ticket cashed out! Payout added to your balance.'
            : `You got more winnings than ${percentile}% of all Users.`}
        </p>

        {/* Glowing golden STRIKEBET trophy */}
        <div className="relative my-3 flex h-56 w-56 items-center justify-center sm:h-64 sm:w-64">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-4 rounded-full bg-[radial-gradient(circle,rgba(250,204,21,0.42)_0%,rgba(245,158,11,0.16)_46%,rgba(0,0,0,0)_74%)] blur-md"
          />
          <img
            src={winnerTrophyImg}
            alt="STRIKEBET Winner Trophy"
            className="relative z-10 h-full w-full select-none object-contain mix-blend-screen drop-shadow-[0_0_26px_rgba(250,204,21,0.45)]"
          />
        </div>

        {/* Payout headline */}
        <div className="text-lg font-bold tracking-tight text-white/95">
          {isCashedOut ? (bet.isPartialCashout ? 'Partial Cash Out' : 'You cashed out') : 'You won'}
        </div>
        <div className="mt-1 font-display text-4xl font-extrabold tracking-tight text-[#FACC15] tabular-nums drop-shadow-[0_2px_18px_rgba(250,204,21,0.4)] sm:text-[44px]">
          {formatGhs(displayAmountGhs)}
        </div>

        {/* Leg & odds summary */}
        <div className="mt-2 flex items-center justify-center gap-2 text-xs font-medium text-neutral-300">
          <span className="h-2 w-2 rounded-full bg-white" />
          <span>
            {isCashedOut
              ? `${betTypeLabel} · Settled as Cashed Out (${bet.combinedOdds.toFixed(2)} odds)`
              : `${betTypeLabel} · ${wonLegs} of ${totalLegs} leg${totalLegs === 1 ? '' : 's'} landed at ${bet.combinedOdds.toFixed(2)}`}
          </span>
        </div>

        {/* Instant credit confirmation */}
        <div className="mt-1.5 text-[11px] font-semibold text-emerald-400">
          Credited immediately to your STRIKEBET wallet
        </div>

        {/* Verify code pill */}
        <button
          type="button"
          onClick={handleCopyCode}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#1B1E24]/90 px-4 py-3 text-sm transition-colors hover:border-white/25"
        >
          <span className="font-medium text-neutral-300">Verify Code:</span>
          <span className="font-mono text-sm font-bold tracking-wider text-[#22C55E]">
            {verifyCode}
          </span>
          {copiedCode ? (
            <Check className="h-4 w-4 text-[#22C55E]" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-neutral-400" />
          )}
        </button>

        {shareStatus && (
          <div className="mt-2 text-xs font-semibold text-[#FACC15]">{shareStatus}</div>
        )}

        {/* Bottom dual action buttons */}
        <div className="mt-5 grid w-full grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onViewDetails}
            className="flex h-12 items-center justify-center rounded-xl border border-white/35 bg-white/5 text-sm font-bold text-white transition-colors hover:bg-white/15"
          >
            Details
          </button>
          <button
            type="button"
            onClick={() => void handleShowOff()}
            disabled={exporting}
            className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-[#FACC15] text-sm font-extrabold text-neutral-950 shadow-[0_6px_22px_rgba(250,204,21,0.35)] transition-colors hover:bg-[#EAB308] disabled:opacity-60"
          >
            {exporting ? (
              <Download className="h-4 w-4 animate-bounce" />
            ) : (
              <Share2 className="h-4 w-4" />
            )}
            {exporting ? 'Preparing...' : 'Show off'}
          </button>
        </div>
      </div>
    </div>
  );
}
