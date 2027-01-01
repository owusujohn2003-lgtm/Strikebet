import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  Radio,
  Search,
  Ticket,
  X,
} from 'lucide-react';
import { apiFetch, formatGhs } from '../lib/api';
import {
  copyToClipboard,
  downloadReceiptPng,
  formatGhanaDateTime,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import type { BookingCodeRecord, SlipSelection } from '../types';

interface BookingCodeLoaderProps {
  variant: 'banner' | 'betslip' | 'modal';
  onLoadSelections: (selections: SlipSelection[], booking: BookingCodeRecord) => void;
  onClose?: () => void;
  autoFocus?: boolean;
}

function mapBookingToSlipSelections(booking: BookingCodeRecord): SlipSelection[] {
  return booking.selections
    .filter((s) => s.available !== false)
    .map((s) => ({
      fixtureId: s.fixtureId,
      matchLabel: s.matchLabel,
      homeTeam: s.homeTeam,
      awayTeam: s.awayTeam,
      leagueName: s.leagueName,
      kickoffAt: s.kickoffAt,
      matchStatus: s.matchStatus,
      marketKey: s.marketKey,
      marketLabel: s.marketLabel,
      selectionKey: s.selectionKey,
      selectionLabel: s.selectionLabel,
      odds: s.currentOdds ?? s.oddsTaken,
      source: s.oddsSource,
    }));
}

export const BookingCodeLoader: React.FC<BookingCodeLoaderProps> = ({
  variant,
  onLoadSelections,
  onClose,
  autoFocus = false,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [booking, setBooking] = useState<BookingCodeRecord | null>(null);
  const [downloading, setDownloading] = useState(false);

  async function handleLookup(rawOverride?: string) {
    const clean = (rawOverride ?? codeInput).replace(/\s+/g, '').trim().toUpperCase();
    if (!clean) {
      setError('Enter a 7-character STRIKEBET booking code (e.g. K9W4M2R).');
      return;
    }
    setCodeInput(clean);
    setLoading(true);
    setError(null);
    setNotice(null);
    setBooking(null);
    try {
      const res = await apiFetch<{ booking: BookingCodeRecord }>(
        `/api/bookings/${encodeURIComponent(clean)}`
      );
      setBooking(res.booking);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Booking code "${clean}" was not found.`);
    } finally {
      setLoading(false);
    }
  }

  function handleLoadIntoSlip() {
    if (!booking) return;
    const mapped = mapBookingToSlipSelections(booking);
    if (mapped.length === 0) {
      setError('All original games on this booking code are closed or finished.');
      return;
    }
    onLoadSelections(mapped, booking);
    if (variant === 'modal') {
      setBooking(null);
      setCodeInput('');
      onClose?.();
    } else if (variant === 'banner') {
      setNotice(
        mapped.length < booking.selections.length
          ? `Loaded ${mapped.length} of ${booking.selections.length} open games from ${booking.code} into your Bet Slip.`
          : `Loaded all ${mapped.length} original game${mapped.length === 1 ? '' : 's'} from ${booking.code} into your Bet Slip.`
      );
    }
  }

  async function handleCopy() {
    if (!booking) return;
    const ok = await copyToClipboard(booking.code);
    setNotice(ok ? `Copied booking code ${booking.code}.` : 'Clipboard copy unavailable.');
  }

  async function handleDownloadImage() {
    if (!booking) return;
    setDownloading(true);
    try {
      const file = await downloadReceiptPng(receiptFromBooking(booking));
      setNotice(`Saved booking image: ${file}`);
    } catch {
      setError('Unable to download booking code image.');
    } finally {
      setDownloading(false);
    }
  }

  const totalCount = booking ? (booking.totalCount ?? booking.selections.length) : 0;
  const availableCount = booking
    ? (booking.availableCount ?? booking.selections.filter((s) => s.available !== false).length)
    : 0;
  const closedCount = Math.max(0, totalCount - availableCount);

  const isBanner = variant === 'banner';
  const isBetSlip = variant === 'betslip';

  return (
    <div
      className={
        isBanner
          ? 'border-y border-neutral-200 bg-white px-3 py-2.5 text-[#111827] dark:border-neutral-800 dark:bg-[#14171E] dark:text-white lg:rounded-t-xl lg:border lg:border-b-0 lg:px-4'
          : isBetSlip
            ? 'rounded-xl border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-[#191C22]'
            : 'w-full'
      }
    >
      {/* Top Label / Input Row */}
      <div className={isBanner ? 'flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between' : 'space-y-2'}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#E41827] text-white">
              <Ticket className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold tracking-tight text-[#111827] dark:text-white">
                Load Booking Code
              </div>
              {!isBanner && (
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Enter a 7-character code to reveal its original games and stake immediately.
                </p>
              )}
            </div>
          </div>
          {onClose && variant !== 'modal' && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close booking code loader"
              className="flex h-6 w-6 items-center justify-center rounded text-neutral-400 hover:bg-neutral-200 hover:text-neutral-700 dark:hover:bg-neutral-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleLookup();
          }}
          className={`flex items-center gap-1.5 ${isBanner ? 'w-full sm:w-auto sm:min-w-[340px]' : 'w-full'}`}
        >
          <div className="relative flex-1">
            <input
              type="text"
              value={codeInput}
              autoFocus={autoFocus}
              maxLength={24}
              onChange={(e) => {
                setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''));
                if (error) setError(null);
              }}
              placeholder="Enter 7-char code (e.g. K9W4M2R)"
              aria-label="Booking code"
              className="h-9 w-full rounded-lg border border-neutral-300 bg-white pl-3 pr-7 font-mono text-xs font-bold uppercase tracking-wider text-[#111827] outline-none placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-neutral-400 focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#0B0D10] dark:text-white"
            />
            {codeInput && (
              <button
                type="button"
                onClick={() => {
                  setCodeInput('');
                  setBooking(null);
                  setError(null);
                  setNotice(null);
                }}
                aria-label="Clear booking code"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#E41827] px-3.5 text-xs font-black uppercase tracking-wide text-white transition-colors hover:bg-[#C81220] disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5" />
            )}
            <span>{loading ? 'Loading' : 'Load'}</span>
          </button>
        </form>
      </div>

      {/* Feedback messages */}
      {error && (
        <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[11px] font-medium text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && !error && (
        <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[11px] font-semibold text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Revealed Original Games Panel */}
      {booking && (
        <div className="mt-2.5 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-sm dark:border-neutral-700 dark:bg-[#12141A]">
          {/* Booking Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B0D10] px-3 py-2 text-white">
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-black tracking-[0.18em] text-white">
                {booking.code}
              </span>
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-neutral-200">
                {totalCount} Original Game{totalCount === 1 ? '' : 's'}
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono font-extrabold text-[#12C457]">
                Odds {booking.combinedOdds.toFixed(2)}
              </span>
              <button
                type="button"
                onClick={() => {
                  setBooking(null);
                  setNotice(null);
                }}
                aria-label="Hide loaded booking"
                className="rounded p-0.5 text-neutral-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Availability Notice if any legs closed */}
          {closedCount > 0 && (
            <div className="border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-medium text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-200">
              {availableCount > 0
                ? `${closedCount} of ${totalCount} original game${closedCount === 1 ? ' is' : 's are'} closed/finished. Only the ${availableCount} open game${availableCount === 1 ? '' : 's'} will be loaded to stake.`
                : 'All original games on this booking code have finished or closed for betting.'}
            </div>
          )}

          {/* Original Games List */}
          <div className="max-h-72 divide-y divide-neutral-100 overflow-y-auto dark:divide-neutral-800">
            {booking.selections.map((leg, idx) => {
              const isClosed = leg.available === false;
              const isLive = leg.matchStatus === 'LIVE' || leg.matchStatus === 'HT';
              const teamsLabel =
                leg.homeTeam && leg.awayTeam
                  ? `${leg.homeTeam} vs ${leg.awayTeam}`
                  : leg.matchLabel;
              const displayOdds = leg.currentOdds ?? leg.oddsTaken;

              return (
                <div
                  key={`${leg.fixtureId}-${leg.marketKey}-${idx}`}
                  className={`px-3 py-2.5 text-xs ${
                    isClosed
                      ? 'bg-neutral-50/90 opacity-75 dark:bg-neutral-900/50'
                      : 'bg-white dark:bg-[#12141A]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      {/* League + Kickoff / Live Status */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                        <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded bg-neutral-200 px-1 font-mono text-[9px] font-bold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {idx + 1}
                        </span>
                        {leg.leagueLogoUrl ? (
                          <img
                            src={leg.leagueLogoUrl}
                            alt=""
                            className="h-3.5 w-3.5 shrink-0 object-contain"
                          />
                        ) : (
                          <span
                            className="inline-flex h-3.5 items-center rounded px-1 text-[8px] font-black text-white"
                            style={{ backgroundColor: leg.leagueAccentColor || '#E41827' }}
                          >
                            {leg.leagueBadgeCode || 'FT'}
                          </span>
                        )}
                        <span className="truncate">{leg.leagueName}</span>
                        {isLive ? (
                          <span className="inline-flex items-center gap-1 rounded bg-[#E41827] px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                            <Radio className="h-2.5 w-2.5 animate-pulse" />
                            {leg.matchStatus === 'HT'
                              ? 'HT'
                              : `LIVE ${leg.liveMinute ? `${leg.liveMinute}'` : ''}`}{' '}
                            · {leg.homeScore ?? 0}-{leg.awayScore ?? 0}
                          </span>
                        ) : leg.kickoffAt ? (
                          <span className="inline-flex items-center gap-0.5 text-neutral-500 dark:text-neutral-400">
                            <Clock className="h-2.5 w-2.5" />
                            {formatGhanaDateTime(leg.kickoffAt)}
                          </span>
                        ) : null}
                      </div>

                      {/* Exact Original Matchup */}
                      <div className="mt-1 text-xs font-extrabold text-[#111827] dark:text-white">
                        {teamsLabel}
                      </div>

                      {/* Market + Pick */}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {leg.marketLabel}
                        </span>
                        <span className="font-bold text-[#E41827] dark:text-red-400">
                          Pick: {leg.selectionLabel}
                        </span>
                      </div>

                      {isClosed && (
                        <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                          {leg.unavailableReason || 'Closed / expired for betting'}
                        </div>
                      )}
                    </div>

                    {/* Odds & Status Column */}
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      {isClosed ? (
                        <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                          Closed
                        </span>
                      ) : (
                        <span className="rounded bg-[#0B0D10] px-2 py-0.5 font-mono text-xs font-extrabold tabular-nums text-[#12C457]">
                          {displayOdds.toFixed(2)}
                        </span>
                      )}
                      {leg.oddsChanged && typeof leg.currentOdds === 'number' && !isClosed && (
                        <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">
                          was {leg.oddsTaken.toFixed(2)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Booking Metadata + Actions Footer */}
          <div className="border-t border-neutral-200 bg-neutral-50 px-3 py-2.5 dark:border-neutral-800 dark:bg-[#0B0D10]">
            {booking.stakeGhs > 0 && (
              <div className="mb-2 flex items-center justify-between text-[11px] text-neutral-600 dark:text-neutral-400">
                <span>
                  Booked Stake:{' '}
                  <strong className="font-mono text-[#111827] dark:text-white">
                    {formatGhs(booking.stakeGhs)}
                  </strong>
                </span>
                <span>
                  Est. Return:{' '}
                  <strong className="font-mono text-[#E41827]">
                    {formatGhs(booking.potentialReturnGhs)}
                  </strong>
                </span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={availableCount === 0}
                onClick={handleLoadIntoSlip}
                className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0D9737] px-3 text-xs font-black uppercase tracking-wide text-white shadow-sm transition-colors hover:bg-[#0B822F] disabled:cursor-not-allowed disabled:bg-neutral-400"
              >
                <Ticket className="h-4 w-4" />
                {availableCount === 0
                  ? 'No Open Games Available to Stake'
                  : availableCount < totalCount
                    ? `Load ${availableCount} of ${totalCount} Open Games to Stake`
                    : `Load ${availableCount} Game${availableCount === 1 ? '' : 's'} to Bet Slip & Stake`}
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-neutral-300 bg-white px-2 text-[11px] font-bold text-neutral-800 hover:border-neutral-500 dark:border-neutral-700 dark:bg-[#161920] dark:text-neutral-200"
                >
                  <Copy className="h-3 w-3" />
                  Copy Code
                </button>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownloadImage()}
                  className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-neutral-300 bg-white px-2 text-[11px] font-bold text-neutral-800 hover:border-neutral-500 disabled:opacity-60 dark:border-neutral-700 dark:bg-[#161920] dark:text-neutral-200"
                >
                  <Download className="h-3 w-3" />
                  {downloading ? 'Saving...' : 'Download Image'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
