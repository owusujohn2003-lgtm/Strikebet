import { useMemo, useState } from 'react';
import {
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
  Copy,
  Share2,
  Download,
  BookmarkCheck,
  RefreshCw,
  ArrowRight,
  Clock,
  Search,
  Ticket,
} from 'lucide-react';
import { ApiError, apiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import {
  copyToClipboard,
  downloadReceiptPng,
  formatBookingShareText,
  formatGhanaDateTime,
  receiptFromBet,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import { BookingCodeLoader } from './BookingCodeLoader';
import type {
  BetRecord,
  BookingCodeRecord,
  OddsChangeItem,
  PublicSettings,
  SlipSelection,
  SlipValidationResponse,
  UserProfile,
  Wallet,
} from '../types';

interface BetSlipProps {
  selections: SlipSelection[];
  onRemove: (fixtureId: string) => void;
  onClear: () => void;
  onUpdateSelections?: (next: SlipSelection[]) => void;
  settings: PublicSettings | null;
  user: UserProfile | null;
  wallet: Wallet | null;
  onRequireAuth: () => void;
  onBetPlaced: (bet: BetRecord, wallet: Wallet) => void;
  onOpenMyBets?: (tab?: 'OPEN' | 'HISTORY' | 'BOOKINGS') => void;
  onCloseSheet?: () => void;
}

const QUICK_STAKES = [10, 20, 50, 100];

export function BetSlip({
  selections,
  onRemove,
  onClear,
  onUpdateSelections,
  settings,
  user,
  wallet,
  onRequireAuth,
  onBetPlaced,
  onOpenMyBets,
  onCloseSheet,
}: BetSlipProps) {
  const [betMode, setBetMode] = useState<'SINGLE' | 'MULTIPLE'>('MULTIPLE');
  const [stakeInput, setStakeInput] = useState('20');
  const [submitting, setSubmitting] = useState<'NONE' | 'VALIDATE' | 'BOOK' | 'BET'>('NONE');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [oddsChanges, setOddsChanges] = useState<OddsChangeItem[] | null>(null);
  const [pendingAction, setPendingAction] = useState<'BOOK' | 'BET' | null>(null);
  const [validatedSnapshot, setValidatedSnapshot] = useState<SlipSelection[] | null>(null);
  const [bookedRecord, setBookedRecord] = useState<BookingCodeRecord | null>(null);
  const [acceptedBet, setAcceptedBet] = useState<BetRecord | null>(null);
  const [acceptedBooking, setAcceptedBooking] = useState<BookingCodeRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savingImage, setSavingImage] = useState(false);
  const [showCodeLoader, setShowCodeLoader] = useState(false);

  const effectiveMode = selections.length > 1 ? betMode : 'SINGLE';
  const stake = Math.max(0, Number(stakeInput) || 0);
  const minStake = settings?.minStakeGhs ?? 2;
  const maxStake = settings?.maxStakeGhs ?? 25000;
  const maxWin = settings?.maxPotentialWinGhs ?? 250000;

  const combinedOdds = useMemo(
    () => selections.reduce((acc, s) => acc * s.odds, 1),
    [selections]
  );

  const totalStake = effectiveMode === 'SINGLE' ? stake * selections.length : stake;
  const rawPotential =
    effectiveMode === 'SINGLE'
      ? selections.reduce((sum, s) => sum + stake * s.odds, 0)
      : stake * combinedOdds;
  const potentialWin = Math.min(rawPotential, maxWin);
  const winCapped = effectiveMode === 'MULTIPLE' && rawPotential > maxWin;

  const isBusy = submitting !== 'NONE';

  function resetOutcomePanels() {
    setError(null);
    setNotice(null);
    setOddsChanges(null);
    setPendingAction(null);
    setValidatedSnapshot(null);
  }

  function mapValidatedToSelections(validated: SlipValidationResponse['selections']): SlipSelection[] {
    return validated.map((item) => ({
      fixtureId: item.fixtureId,
      matchLabel: item.matchLabel,
      homeTeam: item.homeTeam,
      awayTeam: item.awayTeam,
      leagueName: item.leagueName,
      kickoffAt: item.kickoffAt,
      matchStatus: item.matchStatus,
      marketKey: item.marketKey,
      marketLabel: item.marketLabel,
      selectionKey: item.selectionKey,
      selectionLabel: item.selectionLabel,
      odds: item.odds,
      source: item.source,
    }));
  }

  function serializeSelections(list: SlipSelection[]) {
    return list.map((s) => ({
      fixtureId: s.fixtureId,
      marketKey: s.marketKey,
      selectionKey: s.selectionKey,
      expectedOdds: s.odds,
    }));
  }

  async function runSaveBooking(list: SlipSelection[], acceptOddsChanges: boolean) {
    if (!user) {
      onRequireAuth();
      return;
    }
    setSubmitting('BOOK');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ booking: BookingCodeRecord }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: createIdempotencyKey('book'),
          betType: list.length > 1 ? betMode : 'SINGLE',
          stakeGhs: stake > 0 ? stake : 0,
          acceptOddsChanges,
          selections: serializeSelections(list),
        }),
      });
      setOddsChanges(null);
      setPendingAction(null);
      setValidatedSnapshot(null);
      setAcceptedBet(null);
      setAcceptedBooking(null);
      setBookedRecord(res.booking);
      if (onUpdateSelections && acceptOddsChanges) {
        onUpdateSelections(list);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ODDS_CHANGED' && err.data) {
        const changes = (err.data.changes as OddsChangeItem[] | undefined) ?? [];
        const updated = (err.data.updatedSelections as SlipValidationResponse['selections'] | undefined) ?? [];
        setOddsChanges(changes);
        setValidatedSnapshot(mapValidatedToSelections(updated));
        setPendingAction('BOOK');
        setError(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to generate booking code.');
    } finally {
      setSubmitting('NONE');
    }
  }

  async function runPlaceBet(list: SlipSelection[], acceptOddsChanges: boolean) {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (stake < minStake || stake > maxStake) {
      setError(`Stake must be between GHS ${minStake} and GHS ${maxStake}.`);
      return;
    }
    setSubmitting('BET');
    setError(null);
    setNotice(null);
    try {
      if (effectiveMode === 'SINGLE' && list.length > 1) {
        let lastBet: BetRecord | null = null;
        let lastBooking: BookingCodeRecord | null = null;
        let lastWallet = wallet;
        for (const leg of list) {
          const res = await apiFetch<{
            bet: BetRecord;
            booking?: BookingCodeRecord | null;
            wallet: Wallet;
          }>('/api/bets', {
            method: 'POST',
            body: JSON.stringify({
              idempotencyKey: createIdempotencyKey('single'),
              betType: 'SINGLE',
              stakeGhs: stake,
              acceptOddsChanges,
              selections: serializeSelections([leg]),
            }),
          });
          lastBet = res.bet;
          lastBooking = res.booking ?? null;
          lastWallet = res.wallet;
        }
        if (lastBet && lastWallet && lastBet.status === 'PENDING') {
          setOddsChanges(null);
          setPendingAction(null);
          setBookedRecord(null);
          setAcceptedBet(lastBet);
          setAcceptedBooking(lastBooking);
          onBetPlaced(lastBet, lastWallet);
          onClear();
        }
      } else {
        const res = await apiFetch<{
          bet: BetRecord;
          booking?: BookingCodeRecord | null;
          wallet: Wallet;
        }>('/api/bets', {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey: createIdempotencyKey('slip'),
            betType: list.length > 1 ? 'MULTIPLE' : 'SINGLE',
            stakeGhs: stake,
            acceptOddsChanges,
            selections: serializeSelections(list),
          }),
        });
        if (res.bet.status === 'PENDING') {
          setOddsChanges(null);
          setPendingAction(null);
          setBookedRecord(null);
          setAcceptedBet(res.bet);
          setAcceptedBooking(res.booking ?? null);
          onBetPlaced(res.bet, res.wallet);
          onClear();
        } else {
          setError(`Bet status returned as ${res.bet.status}. Please check Open Bets.`);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ODDS_CHANGED' && err.data) {
        const changes = (err.data.changes as OddsChangeItem[] | undefined) ?? [];
        const updated = (err.data.updatedSelections as SlipValidationResponse['selections'] | undefined) ?? [];
        setOddsChanges(changes);
        setValidatedSnapshot(mapValidatedToSelections(updated));
        setPendingAction('BET');
        setError(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to place bet.');
    } finally {
      setSubmitting('NONE');
    }
  }

  async function handleConfirmAccumulator(action: 'BOOK' | 'BET') {
    if (selections.length === 0 || isBusy) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    if (action === 'BET' && (stake < minStake || stake > maxStake)) {
      setError(`Stake must be between GHS ${minStake} and GHS ${maxStake}.`);
      return;
    }

    resetOutcomePanels();
    setSubmitting('VALIDATE');

    try {
      const validation = await apiFetch<SlipValidationResponse>('/api/bookings/validate', {
        method: 'POST',
        body: JSON.stringify({
          selections: serializeSelections(selections),
        }),
      });

      if (!validation.valid) {
        setError(validation.error || 'One or more selections are unavailable.');
        setSubmitting('NONE');
        return;
      }

      const freshSelections = mapValidatedToSelections(validation.selections);
      if (validation.oddsChanged && validation.changes.length > 0) {
        setOddsChanges(validation.changes);
        setValidatedSnapshot(freshSelections);
        setPendingAction(action);
        setSubmitting('NONE');
        return;
      }

      setSubmitting('NONE');
      if (action === 'BOOK') {
        await runSaveBooking(freshSelections, false);
      } else {
        await runPlaceBet(freshSelections, false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not validate your selections.');
      setSubmitting('NONE');
    }
  }

  async function handleAcceptUpdatedOdds() {
    if (!validatedSnapshot || !pendingAction || isBusy) return;
    const action = pendingAction;
    if (onUpdateSelections) {
      onUpdateSelections(validatedSnapshot);
    }
    if (action === 'BOOK') {
      await runSaveBooking(validatedSnapshot, true);
    } else {
      await runPlaceBet(validatedSnapshot, true);
    }
  }

  async function handleCopyCode(text: string, label: string) {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(label);
      setError(null);
      setNotice(`Copied ${label} (${text}) to clipboard.`);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } else {
      setError('Clipboard copy is unavailable in this browser.');
    }
  }

  async function handleShare(text: string, code: string) {
    try {
      if (navigator.share) {
        await navigator.share({ title: `STRIKEBET ${code}`, text });
        return;
      }
      const ok = await copyToClipboard(text);
      if (ok) {
        setNotice('Share text copied — paste into WhatsApp or Telegram.');
      }
    } catch {
      // User dismissed native share sheet
    }
  }

  async function handleSaveImage(source: 'BOOKING' | 'BET') {
    setSavingImage(true);
    setError(null);
    try {
      const payload =
        source === 'BOOKING' && bookedRecord
          ? receiptFromBooking(bookedRecord)
          : acceptedBet
            ? receiptFromBet(acceptedBet)
            : null;
      if (!payload) return;
      const filename = await downloadReceiptPng(payload);
      setNotice(`Saved receipt image: ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save receipt image.');
    } finally {
      setSavingImage(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-white dark:bg-[#121216]">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3 dark:border-neutral-800">
        <div className="flex items-center gap-2">
          <Ticket className="h-4.5 w-4.5 text-[#E41827]" />
          <h2 className="font-display text-lg font-bold tracking-wide text-neutral-900 dark:text-white">
            Bet Slip
          </h2>
          <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded bg-[#E41827] px-1.5 font-mono text-[11px] font-bold tabular-nums text-white">
            {selections.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {selections.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setShowCodeLoader((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-bold transition-colors ${
                  showCodeLoader
                    ? 'bg-[#E41827] text-white'
                    : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200'
                }`}
              >
                <Search className="h-3 w-3" />
                Load Code
              </button>
              <button
                type="button"
                onClick={() => {
                  resetOutcomePanels();
                  onClear();
                }}
                className="text-xs font-semibold text-neutral-500 hover:text-[#E41827] dark:text-neutral-400"
              >
                Clear All
              </button>
            </>
          )}
          {onCloseSheet && (
            <button
              type="button"
              onClick={onCloseSheet}
              aria-label="Close bet slip"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Single vs Accumulator Toggle */}
      {selections.length > 1 && (
        <div className="grid grid-cols-2 border-b border-neutral-200 bg-neutral-50 p-1.5 dark:border-neutral-800 dark:bg-[#0B0D10]">
          {(['MULTIPLE', 'SINGLE'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setBetMode(m)}
              className={`rounded-md py-2 text-xs font-bold transition-colors ${
                betMode === m
                  ? 'bg-[#E41827] text-white shadow-sm'
                  : 'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white'
              }`}
            >
              {m === 'MULTIPLE' ? 'Multiple (Acca)' : 'Singles'}
            </button>
          ))}
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3">
        {/* BET ACCEPTED Screen — only rendered on confirmed HTTP 201 PENDING bet */}
        {acceptedBet && acceptedBet.status === 'PENDING' && (
          <div className="mb-3 overflow-hidden rounded-xl border border-[#0D9737]/50 bg-[#0B0D10] text-white shadow-lg">
            <div className="flex items-center justify-between bg-[#0D9737] px-3.5 py-2.5">
              <div className="flex items-center gap-2 text-xs font-black tracking-wide uppercase">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                BET ACCEPTED ({acceptedBet.mode})
              </div>
              <span className="font-mono text-[10px] font-bold uppercase text-white/90">
                {acceptedBet.status}
              </span>
            </div>
            <div className="space-y-2.5 p-3.5 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2">
                <div>
                  <div className="text-[10px] font-semibold uppercase text-neutral-400">
                    Receipt Reference
                  </div>
                  <div className="font-mono text-sm font-bold text-white">
                    {acceptedBet.reference}
                  </div>
                </div>
                {acceptedBet.bookingCode && (
                  <div className="text-right">
                    <div className="text-[10px] font-semibold uppercase text-neutral-400">
                      Booking Code
                    </div>
                    <div className="font-mono text-sm font-extrabold text-[#12C457]">
                      {acceptedBet.bookingCode}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1 border-t border-white/10 pt-2">
                {acceptedBet.selections.map((s, idx) => (
                  <div key={`${s.fixtureId}-${idx}`} className="flex items-start justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">{s.matchLabel}</div>
                      <div className="truncate text-neutral-400">
                        {s.marketLabel}: {s.selectionLabel}
                      </div>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#12C457]">
                      {s.oddsTaken.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-2.5 text-[11px]">
                <div>
                  <div className="text-neutral-400">Stake</div>
                  <div className="font-mono font-bold tabular-nums">{formatGhs(acceptedBet.stakeGhs)}</div>
                </div>
                <div>
                  <div className="text-neutral-400">Odds</div>
                  <div className="font-mono font-bold tabular-nums">{acceptedBet.combinedOdds.toFixed(2)}</div>
                </div>
                <div className="text-right">
                  <div className="text-neutral-400">Potential</div>
                  <div className="font-mono font-extrabold tabular-nums text-[#F87171]">
                    {formatGhs(acceptedBet.potentialWinGhs)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={savingImage}
                  onClick={() => void handleSaveImage('BET')}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-white px-2 text-[11px] font-bold text-[#0B0D10] hover:bg-neutral-200 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {savingImage ? 'Downloading...' : 'DOWNLOAD IMAGE'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyCode(
                      acceptedBet.bookingCode || acceptedBet.reference,
                      'Code'
                    )
                  }
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/10 px-2 text-[11px] font-bold text-white hover:bg-white/20"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedKey === 'Code' ? 'COPIED!' : 'COPY CODE'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleShare(
                      formatBookingShareText(receiptFromBet(acceptedBet)),
                      acceptedBet.bookingCode || acceptedBet.reference
                    )
                  }
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/10 px-2 text-[11px] font-bold text-white hover:bg-white/20"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  SHARE
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseSheet?.();
                    onOpenMyBets?.('OPEN');
                  }}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-[#E41827] px-2 text-[11px] font-bold text-white hover:bg-[#C81220]"
                >
                  OPEN BETS
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
              {acceptedBooking && (
                <p className="text-center text-[10px] text-neutral-400">
                  Saved to Open Bets &amp; Booking Code {acceptedBooking.code}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Standalone Booking Code Confirmation Screen */}
        {bookedRecord && (
          <div className="mb-3 overflow-hidden rounded-xl border border-[#E41827]/40 bg-[#0B0D10] text-white shadow-lg">
            <div className="flex items-center justify-between bg-[#E41827] px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide">
                <BookmarkCheck className="h-4 w-4 shrink-0" />
                Booking Saved
              </div>
              <span className="font-mono text-[10px] font-bold uppercase">
                {bookedRecord.status}
              </span>
            </div>
            <div className="space-y-2.5 p-3.5 text-xs">
              <button
                type="button"
                onClick={() => void handleCopyCode(bookedRecord.code, 'Booking code')}
                title="Tap to copy booking code"
                className="w-full rounded-lg bg-white/5 px-3 py-2.5 text-center transition-colors hover:bg-white/10"
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  Booking Code (Tap to Copy)
                </div>
                <div className="mt-0.5 flex items-center justify-center gap-2 font-mono text-2xl font-black tracking-[0.2em] text-white">
                  <span>{bookedRecord.code}</span>
                  <Copy className="h-4 w-4 text-neutral-400" />
                </div>
                <div className="mt-0.5 text-[10px] text-neutral-400">
                  {formatGhanaDateTime(bookedRecord.createdAt)}
                </div>
              </button>

              <div className="space-y-1 border-t border-white/10 pt-2">
                {bookedRecord.selections.map((s, idx) => (
                  <div key={`${s.fixtureId}-${idx}`} className="flex items-start justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">{s.matchLabel}</div>
                      <div className="truncate text-neutral-400">
                        {s.marketLabel}: {s.selectionLabel}
                      </div>
                    </div>
                    <span className="font-mono font-bold tabular-nums text-[#12C457]">
                      {s.oddsTaken.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-2.5 text-[11px]">
                <div>
                  <div className="text-neutral-400">Odds</div>
                  <div className="font-mono font-bold tabular-nums">
                    {bookedRecord.combinedOdds.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-neutral-400">Stake</div>
                  <div className="font-mono font-bold tabular-nums">
                    {formatGhs(bookedRecord.stakeGhs)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-neutral-400">Return</div>
                  <div className="font-mono font-extrabold tabular-nums text-[#F87171]">
                    {formatGhs(bookedRecord.potentialReturnGhs)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={savingImage}
                  onClick={() => void handleSaveImage('BOOKING')}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-white px-2 text-[11px] font-bold text-[#0B0D10] hover:bg-neutral-200 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {savingImage ? 'Downloading...' : 'DOWNLOAD IMAGE'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyCode(bookedRecord.code, 'Booking code')}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/10 px-2 text-[11px] font-bold text-white hover:bg-white/20"
                >
                  <Copy className="h-3.5 w-3.5" />
                  {copiedKey === 'Booking code' ? 'COPIED!' : 'COPY CODE'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleShare(
                      formatBookingShareText(receiptFromBooking(bookedRecord)),
                      bookedRecord.code
                    )
                  }
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/10 px-2 text-[11px] font-bold text-white hover:bg-white/20"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  SHARE BOOKING
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseSheet?.();
                    onOpenMyBets?.('BOOKINGS');
                  }}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-[#E41827] px-2 text-[11px] font-bold text-white hover:bg-[#C81220]"
                >
                  VIEW BOOKING
                </button>
              </div>
              <p className="text-center text-[10px] text-neutral-400">
                Booking saved separately — no wallet funds were debited.
              </p>
            </div>
          </div>
        )}

        {/* Odds Changed Confirmation Banner */}
        {oddsChanges && oddsChanges.length > 0 && (
          <div className="mb-3 rounded-xl border border-amber-400 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-100">
            <div className="flex items-center gap-1.5 font-bold">
              <RefreshCw className="h-4 w-4 shrink-0 text-amber-600" />
              Odds Updated — Confirmation Required
            </div>
            <p className="mt-1 text-[11px] text-amber-900/80 dark:text-amber-200/80">
              Review the updated prices below before confirming your slip.
            </p>
            <div className="mt-2 space-y-1">
              {oddsChanges.map((ch) => (
                <div
                  key={`${ch.fixtureId}-${ch.marketKey}-${ch.selectionKey}`}
                  className="flex items-center justify-between rounded bg-white/70 px-2 py-1 text-[11px] dark:bg-black/30"
                >
                  <span className="truncate pr-2 font-medium">{ch.matchLabel}</span>
                  <span className="shrink-0 font-mono font-bold tabular-nums">
                    <span className="text-neutral-500 line-through">{ch.previousOdds.toFixed(2)}</span>
                    {' → '}
                    <span className={ch.currentOdds >= ch.previousOdds ? 'text-[#0D9737]' : 'text-[#E41827]'}>
                      {ch.currentOdds.toFixed(2)}
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleAcceptUpdatedOdds()}
                className="flex-1 rounded-lg bg-[#E41827] py-2 text-[11px] font-bold text-white hover:bg-[#C81220] disabled:opacity-50"
              >
                Accept Updated Odds &amp; Confirm
              </button>
              <button
                type="button"
                onClick={() => {
                  setOddsChanges(null);
                  setPendingAction(null);
                }}
                className="rounded-lg border border-amber-400 px-3 py-2 text-[11px] font-semibold"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {notice && !error && (
          <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            {notice}
          </div>
        )}

        {/* Inline Booking Code Loader when toggled with active selections */}
        {selections.length > 0 && showCodeLoader && (
          <div className="mb-3">
            <BookingCodeLoader
              variant="betslip"
              autoFocus
              onClose={() => setShowCodeLoader(false)}
              onLoadSelections={(mapped, booking) => {
                resetOutcomePanels();
                onUpdateSelections?.(mapped);
                if (booking.stakeGhs > 0) {
                  setStakeInput(String(booking.stakeGhs));
                }
                setShowCodeLoader(false);
                setNotice(
                  `Loaded ${mapped.length} original game${mapped.length === 1 ? '' : 's'} from code ${booking.code}. Confirm stake below to place your bet.`
                );
              }}
            />
          </div>
        )}

        {/* Selections List */}
        {selections.length === 0 ? (
          <div className="space-y-4 py-2">
            <BookingCodeLoader
              variant="betslip"
              onLoadSelections={(mapped, booking) => {
                resetOutcomePanels();
                onUpdateSelections?.(mapped);
                if (booking.stakeGhs > 0) {
                  setStakeInput(String(booking.stakeGhs));
                }
                setNotice(
                  `Loaded ${mapped.length} original game${mapped.length === 1 ? '' : 's'} from code ${booking.code}. Enter your stake below and confirm.`
                );
              }}
            />
            <div className="flex flex-col items-center justify-center py-4 text-center">
              <Ticket className="mb-2 h-7 w-7 text-neutral-300 dark:text-neutral-600" />
              <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                Or pick matches from the board
              </p>
              <p className="mt-1 max-w-[220px] text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                Tap any odds button on a match to build a Single or Accumulator slip.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {selections.map((sel) => {
              const teams =
                sel.homeTeam && sel.awayTeam ? `${sel.homeTeam} vs ${sel.awayTeam}` : sel.matchLabel;
              return (
                <div
                  key={`${sel.fixtureId}-${sel.marketKey}`}
                  className="rounded-lg border border-neutral-200 bg-neutral-50 p-2.5 dark:border-neutral-800 dark:bg-[#191C22]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[10px] font-medium text-neutral-500 dark:text-neutral-400">
                        <span className="truncate">{sel.leagueName}</span>
                        {sel.kickoffAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex shrink-0 items-center gap-0.5">
                              <Clock className="h-2.5 w-2.5" />
                              {formatGhanaDateTime(sel.kickoffAt)}
                            </span>
                          </>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-xs font-bold text-neutral-900 dark:text-white">
                        {teams}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px]">
                        <span className="rounded bg-neutral-200 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {sel.marketLabel}
                        </span>
                        <span className="truncate font-bold text-[#E41827] dark:text-red-400">
                          {sel.selectionLabel}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-neutral-400">
                        {sel.source === 'INDEPENDENT_ENGINE' ? 'Calculated odds' : 'External odds'}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => onRemove(sel.fixtureId)}
                        aria-label={`Remove ${teams}`}
                        className="flex h-6 w-6 items-center justify-center rounded text-neutral-400 hover:bg-neutral-200 hover:text-[#E41827] dark:hover:bg-neutral-800"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <span className="rounded bg-[#0B0D10] px-2 py-0.5 font-mono text-xs font-extrabold tabular-nums text-[#12C457] dark:bg-black">
                        {sel.odds.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer Calculations & Actions */}
      <div className="border-t border-neutral-200 bg-neutral-50 p-3.5 dark:border-neutral-800 dark:bg-[#0B0D10]">
        <div className="mb-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
            <span>
              {effectiveMode === 'SINGLE' && selections.length > 1
                ? 'Stake per bet (GHS)'
                : 'Stake (GHS)'}
            </span>
            <span className="font-mono tabular-nums">
              Min {minStake} · Max {maxStake.toLocaleString()}
            </span>
          </div>
          <input
            type="number"
            min={minStake}
            max={maxStake}
            step="1"
            value={stakeInput}
            onChange={(e) => setStakeInput(e.target.value)}
            aria-label="Stake amount in GHS"
            className="h-10 w-full rounded-lg border border-neutral-300 bg-white px-3 font-mono text-sm font-bold tabular-nums outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#161920] dark:text-white"
          />
          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {QUICK_STAKES.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setStakeInput(String(amt))}
                className="h-8 rounded border border-neutral-200 bg-white font-mono text-xs font-bold tabular-nums text-neutral-700 hover:border-[#E41827] hover:text-[#E41827] dark:border-neutral-700 dark:bg-[#161920] dark:text-neutral-200"
              >
                {amt}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3 space-y-1 text-xs">
          {effectiveMode === 'MULTIPLE' && selections.length > 1 && (
            <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-400">
              <span>Combined odds ({selections.length} legs)</span>
              <span className="font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                {combinedOdds.toFixed(2)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-400">
            <span>Total stake</span>
            <span className="font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
              {formatGhs(totalStake)}
            </span>
          </div>
          <div className="flex items-center justify-between pt-0.5 text-sm font-extrabold text-neutral-900 dark:text-white">
            <span>Potential return</span>
            <span className="font-mono tabular-nums text-[#E41827] dark:text-red-500">
              {formatGhs(potentialWin)}
            </span>
          </div>
          {winCapped && (
            <p className="text-right text-[10px] text-amber-600">
              Capped at maximum payout {formatGhs(maxWin)}
            </p>
          )}
          {user && wallet && (
            <div className="flex items-center justify-between pt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
              <span>Available wallet</span>
              <span className="font-mono tabular-nums">{formatGhs(wallet.availableBalance)}</span>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <button
            type="button"
            disabled={isBusy || selections.length === 0}
            onClick={() => void handleConfirmAccumulator('BET')}
            className="h-11 w-full rounded-lg bg-[#E41827] text-xs font-black uppercase tracking-wide text-white shadow-sm transition-colors hover:bg-[#C81220] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting === 'VALIDATE'
              ? 'Validating Markets...'
              : submitting === 'BET'
                ? 'Submitting Bet...'
                : !user
                  ? 'Sign In to Confirm Accumulator'
                  : effectiveMode === 'MULTIPLE' && selections.length > 1
                    ? 'CONFIRM ACCUMULATOR'
                    : settings?.realMoneyBettingEnabled
                      ? `CONFIRM BET · ${formatGhs(totalStake)}`
                      : `CONFIRM SANDBOX BET · ${formatGhs(totalStake)}`}
          </button>

          <button
            type="button"
            disabled={isBusy || selections.length === 0}
            onClick={() => void handleConfirmAccumulator('BOOK')}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white text-[11px] font-bold text-neutral-800 transition-colors hover:border-[#0B0D10] hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-[#161920] dark:text-neutral-200 dark:hover:border-white"
          >
            <BookmarkCheck className="h-3.5 w-3.5 text-[#E41827]" />
            {submitting === 'BOOK' ? 'Saving Booking...' : 'Generate Booking Code (Save Slip)'}
          </button>
        </div>

        <p className="mt-2 text-center text-[10px] leading-snug text-neutral-500 dark:text-neutral-400">
          {settings?.realMoneyBettingEnabled
            ? 'Live betting active · 18+ play responsibly.'
            : 'Sandbox compliance mode · Real-money betting disabled pending licensing.'}
        </p>
      </div>
    </div>
  );
}
