import { useEffect, useRef, useState } from 'react';
import { Check, Volume2, VolumeX, X } from 'lucide-react';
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

function playCelebrationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);
      gain.gain.setValueAtTime(0.001, now + idx * 0.085);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.085 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.48);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Ignore autoplay restriction errors silently
  }
}

export function WinCelebrationModal({
  bet,
  onClose,
  onViewDetails,
}: WinCelebrationModalProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [muted, setMuted] = useState(false);
  const chimePlayedRef = useRef(false);

  const isCashedOut = bet.status === 'CASHED_OUT';
  const displayAmountGhs = isCashedOut
    ? (bet.actualPayoutGhs ?? bet.cashedOutAmountGhs ?? bet.potentialWinGhs)
    : (bet.actualPayoutGhs ?? bet.potentialWinGhs);
  const verifyCode = deriveVerifyCode(bet);
  const totalLegs = bet.selections.length;
  const wonLegs = bet.selections.filter((s) => s.status === 'WON').length || totalLegs;
  const betTypeLabel = formatBetTypeTitle(bet);

  const percentile =
    displayAmountGhs >= 50000 || bet.combinedOdds >= 50
      ? 99
      : displayAmountGhs >= 10000 || bet.combinedOdds >= 20
        ? 92
        : displayAmountGhs >= 1000 || bet.combinedOdds >= 6
          ? 84
          : 76;

  useEffect(() => {
    if (!chimePlayedRef.current && !muted) {
      chimePlayedRef.current = true;
      playCelebrationChime();
    }
  }, [muted]);

  function handleToggleSound() {
    setMuted((prev) => {
      const next = !prev;
      if (!next) {
        playCelebrationChime();
      }
      return next;
    });
  }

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
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/78 px-4 py-6"
      role="dialog"
      aria-modal="true"
      aria-label={isCashedOut ? 'STRIKEBET Cashout Celebration' : 'STRIKEBET Winning Celebration'}
    >
      {/* Top-Left Translucent Circular Sound Toggle */}
      <button
        type="button"
        onClick={handleToggleSound}
        aria-label={muted ? 'Unmute celebration sound' : 'Mute celebration sound'}
        className="fixed left-4 top-4 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-white/18 text-white transition-colors hover:bg-white/28 sm:left-6 sm:top-6"
      >
        {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
      </button>

      {/* Top-Right Crisp White Close Button */}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close celebration"
        className="fixed right-4 top-4 z-20 flex h-11 w-11 items-center justify-center rounded-full text-white transition-colors hover:bg-white/12 sm:right-6 sm:top-6"
      >
        <X className="h-7 w-7 stroke-[2.2]" />
      </button>

      <div className="relative flex w-full max-w-[400px] flex-col items-center text-center">
        {/* Cashout Ticket Indicator (ONLY displayed for Cashout / Partial Cashout tickets) */}
        {isCashedOut && (
          <div className="mb-2 text-[12px] font-extrabold tracking-widest text-[#FACC15] uppercase">
            {bet.isPartialCashout ? 'Partial Cashout Ticket' : 'Cashout Ticket'}
          </div>
        )}

        {/* Top Two-Line White Percentile Copy with Green Percentage */}
        <p className="max-w-[300px] text-[17px] font-medium leading-[1.35] text-white">
          {isCashedOut ? (
            <>
              {bet.isPartialCashout ? 'Partial Cashout settled' : 'Cashout settled'}
              <br />
              and credited to your <span className="font-bold text-[#25C25A]">STRIKEBET</span> wallet.
            </>
          ) : (
            <>
              You got more winnings
              <br />
              than <span className="font-bold text-[#25C25A]">{percentile}%</span> of all Users.
            </>
          )}
        </p>

        {/* Giant Bold White "YOU WON" / "CASHED OUT" */}
        <h2 className="mt-2 font-sans text-[46px] font-black leading-[1.02] tracking-tight text-white uppercase drop-shadow-[0_4px_18px_rgba(0,0,0,0.45)] sm:text-[54px]">
          {isCashedOut ? (bet.isPartialCashout ? 'CASHED OUT' : 'CASHED OUT') : 'YOU WON'}
        </h2>

        {/* Bold White Payout Line */}
        <div className="mt-1.5 font-sans text-[33px] font-extrabold leading-none tracking-tight text-white tabular-nums drop-shadow-[0_3px_14px_rgba(0,0,0,0.45)] sm:text-[38px]">
          GHS {formatMoneyPlain(displayAmountGhs)}
        </div>

        {/* Sculpted Transparent Golden Champion Trophy + Upward Radiant Light Burst */}
        <div className="relative my-3 flex h-[250px] w-[280px] items-center justify-center sm:h-[270px] sm:w-[300px]">
          {/* Upward radiant golden rays bursting from the top rim of the cup */}
          <div
            aria-hidden="true"
            className="trophy-sunburst-rays pointer-events-none absolute -top-14 -right-12 -bottom-6 -left-12 opacity-90"
          />
          {/* Luminous warm golden glow concentrated at the upper cup opening */}
          <div
            aria-hidden="true"
            className="trophy-top-radiance pointer-events-none absolute -top-10 -right-8 bottom-8 -left-8 blur-xl"
          />
          {/* True Transparent Sculpted Golden Trophy with Athletic Handles & SB Emblem */}
          <img
            src={transparentTrophyImg}
            alt="STRIKEBET Champion Trophy"
            referrerPolicy="no-referrer"
            className="relative z-10 h-[238px] w-auto max-w-full select-none object-contain drop-shadow-[0_14px_26px_rgba(0,0,0,0.65)] sm:h-[258px]"
          />
        </div>

        {/* Single-Line Verify Code (White Label + Vibrant Green Code) */}
        <button
          type="button"
          onClick={handleCopyCode}
          title="Tap to copy Verify Code"
          className="mt-1 inline-flex min-h-[36px] items-center justify-center gap-1.5 px-2 text-[14.5px] transition-opacity hover:opacity-85"
        >
          <span className="font-bold text-white">Verify Code:</span>
          <span className="font-mono font-extrabold tracking-wide text-[#25C25A]">
            {verifyCode}
          </span>
          {copiedCode && <Check className="h-4 w-4 text-[#25C25A] stroke-[2.8]" />}
        </button>

        {shareStatus && (
          <div className="mt-1 text-xs font-semibold text-[#25C25A]">{shareStatus}</div>
        )}

        {/* Dual Rectangular Action Buttons: Green-Outlined "Details" + Solid Green "Show Off" */}
        <div className="mt-3.5 grid w-full grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onViewDetails(bet)}
            className="flex h-[48px] items-center justify-center rounded-[4px] border-[1.5px] border-[#25C25A] bg-black/35 text-[16px] font-bold text-white transition-colors hover:bg-[#25C25A]/15 active:scale-[0.99]"
          >
            Details
          </button>
          <button
            type="button"
            onClick={() => void handleShowOff()}
            disabled={exporting}
            className="flex h-[48px] items-center justify-center rounded-[4px] bg-[#25C25A] text-[16px] font-bold text-white transition-colors hover:bg-[#1FAD4F] active:scale-[0.99] disabled:opacity-60"
          >
            {exporting ? 'Preparing...' : 'Show Off'}
          </button>
        </div>

        {/* Clean White STRIKEBET Brand Wordmark at Bottom */}
        <div className="mt-5 select-none font-display text-[26px] font-black italic tracking-tight text-white">
          STRIKEBET
        </div>
      </div>
    </div>
  );
}
