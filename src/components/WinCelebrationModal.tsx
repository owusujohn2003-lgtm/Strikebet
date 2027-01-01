import { useState } from 'react';
import { Check, Copy, Crown, X } from 'lucide-react';
import transparentTrophyImg from '../assets/images/strikebet_trophy_transparent.png';
import { formatGhs } from '../lib/api';
import { downloadReceiptPng, receiptFromBet } from '../lib/bookingReceipt';
import { deriveVerifyCode, formatBetTypeTitle, formatMoneyPlain } from '../lib/ticketFormatters';
import type { BetRecord } from '../types';

interface WinCelebrationModalProps {
  bet: BetRecord;
  onClose: () => void;
  onViewDetails: (bet: BetRecord) => void;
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
    ? (bet.actualPayoutGhs ?? bet.cashedOutAmountGhs ?? bet.potentialWinGhs)
    : (bet.actualPayoutGhs ?? bet.potentialWinGhs);
  const verifyCode = deriveVerifyCode(bet);
  const totalLegs = bet.selections.length;
  const wonLegs = bet.selections.filter((s) => s.status === 'WON').length || totalLegs;
  const betTypeLabel = formatBetTypeTitle(bet);

  const percentile =
    displayAmountGhs >= 5000 || bet.combinedOdds >= 15
      ? 99
      : displayAmountGhs >= 500 || bet.combinedOdds >= 5
        ? 97
        : 94;

  function handleCopyCode() {
    navigator.clipboard?.writeText(verifyCode).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 2000);
  }

  async function handleShowOff() {
    setExporting(true);
    setShareStatus(null);
    const shareText = isCashedOut
      ? `I just cashed out ${formatGhs(displayAmountGhs)} on STRIKEBET! (${bet.isPartialCashout ? 'Partial Cashout Ticket' : 'Cashout Ticket'} · ${betTypeLabel} · ${bet.combinedOdds.toFixed(2)} odds) · Verify Code: ${verifyCode}`
      : `I just won ${formatGhs(displayAmountGhs)} on STRIKEBET! (${betTypeLabel} · ${wonLegs} of ${totalLegs} leg${totalLegs === 1 ? '' : 's'} landed at ${bet.combinedOdds.toFixed(2)}) · Verify Code: ${verifyCode}`;

    try {
      await downloadReceiptPng(receiptFromBet(bet));
      if (navigator.share) {
        try {
          await navigator.share({
            title: isCashedOut ? 'STRIKEBET Cashout Slip' : 'STRIKEBET Winning Ticket',
            text: shareText,
            url: window.location.origin,
          });
          setShareStatus('Shared!');
        } catch {
          navigator.clipboard?.writeText(shareText).catch(() => {});
          setShareStatus(
            isCashedOut ? 'Cashout slip saved & copied!' : 'Winning slip saved & copied!'
          );
        }
      } else {
        navigator.clipboard?.writeText(shareText).catch(() => {});
        setShareStatus(
          isCashedOut
            ? 'Cashout slip downloaded & text copied!'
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
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/72 px-5 py-6 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isCashedOut ? 'STRIKEBET Cashout Celebration' : 'STRIKEBET Winning Celebration'}
    >
      {/* Top-right circular translucent close button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close celebration"
        className="fixed right-5 top-5 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25"
      >
        <X className="h-5 w-5" />
      </button>

      <div className="relative flex w-full max-w-[390px] flex-col items-center text-center">
        {/* Clean Floating Gold Crown + STRIKEBET Brand Header */}
        <div className="flex items-center gap-2">
          <Crown className="h-5 w-5 text-[#FACC15] stroke-[2.3]" />
          <span className="font-sans text-[20px] font-bold tracking-tight text-[#EAB308]">
            strikebet
          </span>
        </div>

        {/* Cashout Ticket Indicator Badge (ONLY shown for Cashout / Partial Cashout tickets) */}
        {isCashedOut && (
          <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-[#FACC15]/45 bg-[#FACC15]/15 px-3.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#FACC15]">
            <span>{bet.isPartialCashout ? 'Partial Cashout Ticket' : 'Cashout Ticket'}</span>
          </div>
        )}

        {/* Vibrant Green Headline Copy */}
        <p className="mt-3 max-w-[290px] text-[16px] font-bold leading-snug text-[#1CC95A]">
          {isCashedOut
            ? bet.isPartialCashout
              ? 'Partial Cashout settled! Payout added to your balance.'
              : 'Cashout settled! Payout added to your balance.'
            : `You got more winnings than ${percentile}% of all Users.`}
        </p>

        {/* Transparent Floating STRIKEBET Golden Trophy + Translucent Golden Sunburst Rays */}
        <div className="relative my-3 flex h-60 w-60 items-center justify-center sm:h-64 sm:w-64">
          {/* Translucent golden starburst rays behind the transparent trophy */}
          <div
            aria-hidden="true"
            className="trophy-sunburst-rays pointer-events-none absolute -inset-6 rounded-full opacity-85"
          />
          {/* Soft warm radial aura */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-2 rounded-full bg-[radial-gradient(circle,rgba(255,216,102,0.68)_0%,rgba(245,176,40,0.28)_38%,rgba(245,158,11,0.06)_62%,rgba(0,0,0,0)_76%)] blur-md"
          />
          {/* True Transparent PNG Trophy */}
          <img
            src={transparentTrophyImg}
            alt="STRIKEBET Winner Trophy"
            className="relative z-10 h-full w-full select-none object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.55)]"
          />
        </div>

        {/* White Headline + Giant Vibrant Gold Payout */}
        <div className="text-[24px] font-bold tracking-tight text-white">
          {isCashedOut ? (bet.isPartialCashout ? 'Partial Cashout' : 'Cashout') : 'You won'}
        </div>
        <div className="mt-1 font-sans text-[38px] font-extrabold leading-none tracking-tight text-[#FFC800] tabular-nums drop-shadow-[0_2px_18px_rgba(250,204,21,0.38)] sm:text-[44px]">
          GHS {formatMoneyPlain(displayAmountGhs)}
        </div>

        {/* Single-line Summary with White Dot */}
        <div className="mt-3 flex items-center justify-center gap-2 text-[14px] font-medium text-white/90">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" />
          <span>
            {isCashedOut
              ? `${bet.isPartialCashout ? 'Partial Cashout' : 'Cashout'} Ticket · ${betTypeLabel} at ${bet.combinedOdds.toFixed(2)}`
              : `${betTypeLabel} · ${wonLegs} of ${totalLegs} leg${totalLegs === 1 ? '' : 's'} landed at ${bet.combinedOdds.toFixed(2)}`}
          </span>
        </div>

        {/* Frosted Translucent Verify Code Pill */}
        <button
          type="button"
          onClick={handleCopyCode}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-[13px] bg-white/[0.15] px-4 py-3.5 text-[14px] backdrop-blur-md transition-colors hover:bg-white/[0.22]"
        >
          <span className="font-medium text-white/75">Verify Code:</span>
          <span className="font-mono text-[14px] font-bold tracking-wider text-[#22C55E]">
            {verifyCode}
          </span>
          {copiedCode ? (
            <Check className="h-4 w-4 text-[#22C55E]" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-white/60" />
          )}
        </button>

        {shareStatus && (
          <div className="mt-2 text-xs font-semibold text-[#FFC800]">{shareStatus}</div>
        )}

        {/* Bottom Dual Action Buttons (Details + Yellow Show off) */}
        <div className="mt-5 grid w-full grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onViewDetails(bet)}
            className="flex h-[50px] items-center justify-center rounded-[13px] border border-white/25 bg-black/25 text-[15px] font-bold text-white backdrop-blur-sm transition-colors hover:bg-white/10"
          >
            Details
          </button>
          <button
            type="button"
            onClick={() => void handleShowOff()}
            disabled={exporting}
            className="flex h-[50px] items-center justify-center rounded-[13px] bg-[#FFCC00] text-[15px] font-extrabold text-[#111317] shadow-[0_6px_22px_rgba(255,204,0,0.3)] transition-colors hover:bg-[#F2C200] disabled:opacity-60"
          >
            {exporting ? 'Preparing...' : 'Show off'}
          </button>
        </div>
      </div>
    </div>
  );
}
