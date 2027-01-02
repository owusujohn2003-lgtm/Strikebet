import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Trash2,
  AlertCircle,
  X,
  Copy,
  Share2,
  Download,
  BookmarkCheck,
  RefreshCw,
  Clock,
  Search,
  Ticket,
  Layers,
  Check,
} from 'lucide-react';
import { ApiError, apiFetch, createIdempotencyKey, formatGhs } from '../lib/api';
import {
  copyToClipboard,
  downloadReceiptPng,
  formatBookingShareText,
  formatGhanaDateTime,
  receiptFromBooking,
} from '../lib/bookingReceipt';
import {
  SYSTEM_BET_DEFINITIONS,
  calculateClientSystemBet,
  getAvailableSystemBets,
} from '../lib/systemBets';
import { BetConfirmationModal } from './BetConfirmationModal';
import { BetSlipCodeHub } from './BetSlipCodeHub';
import { TeamCrest } from './TeamCrest';
import type {
  BetRecord,
  BookingCodeRecord,
  OddsChangeItem,
  PublicSettings,
  SlipSelection,
  SlipValidationResponse,
  SystemBetType,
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
  onBetPlaced: (bet: BetRecord, wallet: Wallet, allPlacedBets?: BetRecord[]) => void;
  onOpenMyBets?: (tab?: 'OPEN' | 'HISTORY' | 'BOOKINGS') => void;
  onCloseSheet?: () => void;
  openCodeHubTrigger?: number;
  onOpenFixtureById?: (fixtureId: string) => void;
}

const QUICK_STAKES = [10, 20, 50, 100];

function shortCode(name?: string): string {
  if (!name) return 'SB';
  const parts = name.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return parts.slice(0, 3).map((p) => p[0]).join('').toUpperCase();
  return (parts[0] ?? 'SB').slice(0, 3).toUpperCase();
}

function toPesewas(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
}

function fromPesewas(pesewas: number): number {
  return Number((Math.round(pesewas) / 100).toFixed(2));
}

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
  openCodeHubTrigger = 0,
  onOpenFixtureById,
}: BetSlipProps) {
  const [betMode, setBetMode] = useState<'SINGLE' | 'MULTIPLE' | 'SYSTEM'>('MULTIPLE');
  const [selectedSystemType, setSelectedSystemType] = useState<SystemBetType | null>(null);
  const [stakeInput, setStakeInput] = useState('20');
  const [submitting, setSubmitting] = useState<'NONE' | 'VALIDATE' | 'BOOK' | 'BET'>('NONE');
  const submittingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [oddsChanges, setOddsChanges] = useState<OddsChangeItem[] | null>(null);
  const [pendingAction, setPendingAction] = useState<'BOOK' | 'BET' | null>(null);
  const [validatedSnapshot, setValidatedSnapshot] = useState<SlipSelection[] | null>(null);
  const [bookedRecord, setBookedRecord] = useState<BookingCodeRecord | null>(null);
  const [confirmedBets, setConfirmedBets] = useState<BetRecord[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savingImage, setSavingImage] = useState(false);
  const [showCodeLoader, setShowCodeLoader] = useState(false);

  useEffect(() => {
    if (openCodeHubTrigger > 0) {
      setShowCodeLoader(true);
    }
  }, [openCodeHubTrigger]);

  const availableSystems = useMemo(
    () => getAvailableSystemBets(selections.length),
    [selections.length]
  );

  // Auto-select first eligible system bet when selection count matches a system tier
  useEffect(() => {
    if (availableSystems.length === 0) {
      setSelectedSystemType(null);
      if (betMode === 'SYSTEM') {
        setBetMode(selections.length > 1 ? 'MULTIPLE' : 'SINGLE');
      }
      return;
    }
    if (!selectedSystemType || !availableSystems.some((d) => d.code === selectedSystemType)) {
      setSelectedSystemType(availableSystems[0].code);
    }
  }, [availableSystems, betMode, selectedSystemType, selections.length]);

  const effectiveMode: 'SINGLE' | 'MULTIPLE' | 'SYSTEM' =
    selections.length <= 1
      ? 'SINGLE'
      : betMode === 'SYSTEM' && availableSystems.length > 0 && selectedSystemType
        ? 'SYSTEM'
        : betMode === 'SINGLE'
          ? 'SINGLE'
          : 'MULTIPLE';

  const unitStake = Math.max(0, Number(stakeInput) || 0);
  const unitStakePesewas = toPesewas(unitStake);
  const minStake = settings?.minStakeGhs ?? 2;
  const maxStake = settings?.maxStakeGhs ?? 25000;
  const maxWin = settings?.maxPotentialWinGhs ?? 250000;
  const maxWinPesewas = toPesewas(maxWin);

  const combinedOdds = useMemo(
    () => Number(selections.reduce((acc, s) => acc * s.odds, 1).toFixed(4)),
    [selections]
  );

  const systemCalc = useMemo(() => {
    if (effectiveMode !== 'SYSTEM' || !selectedSystemType) return null;
    return calculateClientSystemBet({
      systemType: selectedSystemType,
      oddsList: selections.map((s) => s.odds),
      unitStakeGhs: unitStake,
      maxPotentialWinGhs: maxWin,
    });
  }, [effectiveMode, selectedSystemType, selections, unitStake, maxWin]);

  const { totalStakeGhs, displayOdds, potentialPayoutGhs, potentialProfitGhs, winCapped, betCount } =
    useMemo(() => {
      if (selections.length === 0) {
        return {
          totalStakeGhs: 0,
          displayOdds: 0,
          potentialPayoutGhs: 0,
          potentialProfitGhs: 0,
          winCapped: false,
          betCount: 0,
        };
      }

      if (effectiveMode === 'SYSTEM' && systemCalc) {
        const profit = Math.max(
          0,
          fromPesewas(toPesewas(systemCalc.maxPayoutGhs) - toPesewas(systemCalc.totalStakeGhs))
        );
        return {
          totalStakeGhs: systemCalc.totalStakeGhs,
          displayOdds: systemCalc.effectiveCombinedOdds,
          potentialPayoutGhs: systemCalc.maxPayoutGhs,
          potentialProfitGhs: profit,
          winCapped: systemCalc.capped,
          betCount: systemCalc.combinationCount,
        };
      }

      if (effectiveMode === 'SINGLE') {
        const totalStakeP = unitStakePesewas * selections.length;
        const rawPayoutP = selections.reduce(
          (sum, s) => sum + Math.min(Math.round(unitStakePesewas * s.odds), maxWinPesewas),
          0
        );
        const profitP = Math.max(0, rawPayoutP - totalStakeP);
        return {
          totalStakeGhs: fromPesewas(totalStakeP),
          displayOdds: selections.length === 1 ? selections[0].odds : combinedOdds,
          potentialPayoutGhs: fromPesewas(rawPayoutP),
          potentialProfitGhs: fromPesewas(profitP),
          winCapped: false,
          betCount: selections.length,
        };
      }

      const rawPayoutP = Math.round(unitStakePesewas * combinedOdds);
      const cappedP = Math.min(rawPayoutP, maxWinPesewas);
      const profitP = Math.max(0, cappedP - unitStakePesewas);
      return {
        totalStakeGhs: fromPesewas(unitStakePesewas),
        displayOdds: combinedOdds,
        potentialPayoutGhs: fromPesewas(cappedP),
        potentialProfitGhs: fromPesewas(profitP),
        winCapped: rawPayoutP > maxWinPesewas,
        betCount: 1,
      };
    }, [effectiveMode, systemCalc, selections, unitStakePesewas, maxWinPesewas, combinedOdds]);

  const insufficientBalance =
    Boolean(user && wallet) && totalStakeGhs > 0 && toPesewas(wallet!.availableBalance) < toPesewas(totalStakeGhs);

  const isBusy = submitting !== 'NONE';

  function resetOutcomePanels() {
    setError(null);
    setNotice(null);
    setOddsChanges(null);
    setPendingAction(null);
    setValidatedSnapshot(null);
  }

  function mapValidatedToSelections(
    validated: SlipValidationResponse['selections'],
    previousList: SlipSelection[]
  ): SlipSelection[] {
    const prevByFixture = new Map(previousList.map((s) => [s.fixtureId, s]));
    return validated.map((item) => {
      const prev = prevByFixture.get(item.fixtureId);
      return {
        fixtureId: item.fixtureId,
        matchLabel: item.matchLabel,
        homeTeam: item.homeTeam,
        awayTeam: item.awayTeam,
        homeTeamLogo: item.homeTeamLogo ?? prev?.homeTeamLogo ?? null,
        awayTeamLogo: item.awayTeamLogo ?? prev?.awayTeamLogo ?? null,
        homePrimaryColor: item.homePrimaryColor ?? prev?.homePrimaryColor,
        homeSecondaryColor: item.homeSecondaryColor ?? prev?.homeSecondaryColor,
        awayPrimaryColor: item.awayPrimaryColor ?? prev?.awayPrimaryColor,
        awaySecondaryColor: item.awaySecondaryColor ?? prev?.awaySecondaryColor,
        leagueName: item.leagueName,
        kickoffAt: item.kickoffAt,
        matchStatus: item.matchStatus,
        marketKey: item.marketKey,
        marketLabel: item.marketLabel,
        selectionKey: item.selectionKey,
        selectionLabel: item.selectionLabel,
        odds: item.odds,
        originalOdds: prev?.originalOdds ?? prev?.odds ?? item.odds,
        source: item.source,
      };
    });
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
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting('BOOK');
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ booking: BookingCodeRecord }>('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          idempotencyKey: createIdempotencyKey('book'),
          betType: list.length > 1 ? (effectiveMode === 'SYSTEM' ? 'MULTIPLE' : effectiveMode) : 'SINGLE',
          stakeGhs: totalStakeGhs > 0 ? totalStakeGhs : 0,
          acceptOddsChanges,
          selections: serializeSelections(list),
        }),
      });
      setOddsChanges(null);
      setPendingAction(null);
      setValidatedSnapshot(null);
      setConfirmedBets([]);
      setBookedRecord(res.booking);
      if (onUpdateSelections && acceptOddsChanges) {
        onUpdateSelections(list);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ODDS_CHANGED' && err.data) {
        const changes = (err.data.changes as OddsChangeItem[] | undefined) ?? [];
        const updated =
          (err.data.updatedSelections as SlipValidationResponse['selections'] | undefined) ?? [];
        setOddsChanges(changes);
        setValidatedSnapshot(mapValidatedToSelections(updated, list));
        setPendingAction('BOOK');
        setError(err.message);
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to generate booking code.');
    } finally {
      submittingRef.current = false;
      setSubmitting('NONE');
    }
  }

  async function runPlaceBet(list: SlipSelection[], acceptOddsChanges: boolean) {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (submittingRef.current) return;

    if (effectiveMode === 'SINGLE') {
      if (unitStake < minStake || unitStake > maxStake) {
        setError(
          `Stake per selection must be between GH₵ ${minStake.toFixed(2)} and GH₵ ${maxStake.toLocaleString()}.`
        );
        return;
      }
    } else if (totalStakeGhs < minStake || totalStakeGhs > maxStake) {
      setError(
        `Total stake must be between GH₵ ${minStake.toFixed(2)} and GH₵ ${maxStake.toLocaleString()}.`
      );
      return;
    }

    if (wallet && toPesewas(wallet.availableBalance) < toPesewas(totalStakeGhs)) {
      setError(
        `Insufficient wallet balance (${formatGhs(wallet.availableBalance)} available, ${formatGhs(totalStakeGhs)} required).`
      );
      return;
    }

    submittingRef.current = true;
    setSubmitting('BET');
    setError(null);
    setNotice(null);

    try {
      if (effectiveMode === 'SINGLE' && list.length > 1) {
        const placedBatch: BetRecord[] = [];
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
              stakeGhs: unitStake,
              acceptOddsChanges,
              selections: serializeSelections([leg]),
            }),
          });
          placedBatch.push(res.bet);
          lastWallet = res.wallet;
          // Reflect wallet deduction and open bet immediately after each accepted single ticket
          onBetPlaced(res.bet, res.wallet, [res.bet]);
        }
        if (placedBatch.length > 0 && lastWallet) {
          setOddsChanges(null);
          setPendingAction(null);
          setValidatedSnapshot(null);
          setBookedRecord(null);
          setConfirmedBets(placedBatch);
          onClear();
        }
      } else if (effectiveMode === 'SYSTEM' && selectedSystemType) {
        const res = await apiFetch<{
          bet: BetRecord;
          booking?: BookingCodeRecord | null;
          wallet: Wallet;
        }>('/api/bets', {
          method: 'POST',
          body: JSON.stringify({
            idempotencyKey: createIdempotencyKey('sys'),
            betType: 'SYSTEM',
            systemType: selectedSystemType,
            unitStakeGhs: unitStake,
            stakeGhs: totalStakeGhs,
            acceptOddsChanges,
            selections: serializeSelections(list),
          }),
        });
        if (res.bet.status === 'PENDING') {
          setOddsChanges(null);
          setPendingAction(null);
          setValidatedSnapshot(null);
          setBookedRecord(null);
          setConfirmedBets([res.bet]);
          onBetPlaced(res.bet, res.wallet, [res.bet]);
          onClear();
        } else {
          setError(`Bet status returned as ${res.bet.status}. Please check My Bets.`);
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
            stakeGhs: unitStake,
            acceptOddsChanges,
            selections: serializeSelections(list),
          }),
        });
        if (res.bet.status === 'PENDING') {
          setOddsChanges(null);
          setPendingAction(null);
          setValidatedSnapshot(null);
          setBookedRecord(null);
          setConfirmedBets([res.bet]);
          onBetPlaced(res.bet, res.wallet, [res.bet]);
          onClear();
        } else {
          setError(`Bet status returned as ${res.bet.status}. Please check My Bets.`);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ODDS_CHANGED' && err.data) {
        const changes = (err.data.changes as OddsChangeItem[] | undefined) ?? [];
        const updated =
          (err.data.updatedSelections as SlipValidationResponse['selections'] | undefined) ?? [];
        setOddsChanges(changes);
        setValidatedSnapshot(mapValidatedToSelections(updated, list));
        setPendingAction('BET');
        setError(err.message);
        return;
      }
      if (err instanceof ApiError && err.code === 'INSUFFICIENT_BALANCE' && err.data?.wallet) {
        // Keep displayed wallet synced with server-authoritative balance
        const serverWallet = err.data.wallet as Wallet;
        if (typeof serverWallet.availableBalance === 'number') {
          onBetPlaced({} as BetRecord, serverWallet, []);
        }
      }
      setError(err instanceof Error ? err.message : 'Unable to place bet.');
    } finally {
      submittingRef.current = false;
      setSubmitting('NONE');
    }
  }

  async function handleConfirmSlip(action: 'BOOK' | 'BET') {
    if (selections.length === 0 || isBusy || submittingRef.current) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    if (action === 'BET') {
      if (effectiveMode === 'SINGLE' && (unitStake < minStake || unitStake > maxStake)) {
        setError(`Stake must be between GH₵ ${minStake} and GH₵ ${maxStake.toLocaleString()}.`);
        return;
      }
      if (effectiveMode !== 'SINGLE' && (totalStakeGhs < minStake || totalStakeGhs > maxStake)) {
        setError(`Total stake must be between GH₵ ${minStake} and GH₵ ${maxStake.toLocaleString()}.`);
        return;
      }
      if (insufficientBalance) {
        setError(
          `Insufficient wallet balance (${formatGhs(wallet?.availableBalance ?? 0)} available, ${formatGhs(totalStakeGhs)} required).`
        );
        return;
      }
    }

    resetOutcomePanels();
    // Single atomic round-trip: POST /api/bets and POST /api/bookings both perform
    // full server-authoritative odds/market validation and return 409 ODDS_CHANGED if prices shifted.
    if (action === 'BOOK') {
      await runSaveBooking(selections, false);
    } else {
      await runPlaceBet(selections, false);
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

  function handleRejectUpdatedOdds() {
    setOddsChanges(null);
    setPendingAction(null);
    setValidatedSnapshot(null);
    setError(null);
    setNotice('Odds update rejected. Review or remove selections before placing your bet.');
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
      // dismissed
    }
  }

  async function handleSaveBookingImage() {
    if (!bookedRecord) return;
    setSavingImage(true);
    setError(null);
    try {
      const filename = await downloadReceiptPng(receiptFromBooking(bookedRecord));
      setNotice(`Saved receipt image: ${filename}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save receipt image.');
    } finally {
      setSavingImage(false);
    }
  }

  return (
    <div className="flex h-full flex-col bg-white dark:bg-[#111318]">
      {/* Branded STRIKEBET Header */}
      <div className="flex items-center justify-between border-b border-neutral-800 bg-[#0B0D10] px-4 py-3 text-white">
        <div className="flex items-center gap-2">
          <Ticket className="h-4.5 w-4.5 text-[#E41827]" />
          <h2 className="font-display text-base font-black tracking-wide uppercase">
            Bet Slip
          </h2>
          <span className="inline-flex h-5 min-w-[22px] items-center justify-center rounded bg-[#E41827] px-1.5 font-mono text-[11px] font-black tabular-nums text-white">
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
                    ? 'bg-[#0D9737] text-white'
                    : 'bg-white/10 text-neutral-200 hover:bg-white/20'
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
                className="text-[11px] font-bold text-neutral-400 hover:text-[#E41827]"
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
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Single / Multiple / System Mode Switcher */}
      {selections.length > 0 && (
        <div className="grid grid-cols-3 border-b border-neutral-200 bg-neutral-100 p-1 dark:border-neutral-800 dark:bg-[#0B0D10]">
          {(
            [
              { id: 'SINGLE', label: 'Single', enabled: true },
              { id: 'MULTIPLE', label: 'Multiple', enabled: selections.length >= 2 },
              { id: 'SYSTEM', label: 'System', enabled: availableSystems.length > 0 },
            ] as const
          ).map((tab) => {
            const active = effectiveMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={!tab.enabled}
                onClick={() => tab.enabled && setBetMode(tab.id)}
                className={`rounded-md py-2 text-[11.5px] font-extrabold tracking-wide transition-colors ${
                  active
                    ? 'bg-[#E41827] text-white shadow-xs'
                    : tab.enabled
                      ? 'text-neutral-700 hover:text-neutral-950 dark:text-neutral-300 dark:hover:text-white'
                      : 'cursor-not-allowed text-neutral-400 opacity-50 dark:text-neutral-600'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* System Bet Selector Strip when System mode is active */}
      {effectiveMode === 'SYSTEM' && selections.length >= 3 && (
        <div className="border-b border-neutral-200 bg-neutral-50 px-3 py-2.5 dark:border-neutral-800 dark:bg-[#151820]">
          <div className="mb-1.5 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1">
              <Layers className="h-3 w-3 text-[#E41827]" />
              System Bet Type ({selections.length} legs)
            </span>
            {systemCalc && (
              <span className="font-mono text-[#E41827]">{systemCalc.combinationCount} bets</span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {SYSTEM_BET_DEFINITIONS.map((def) => {
              const eligible = def.requiredSelections === selections.length;
              const active = selectedSystemType === def.code && eligible;
              return (
                <button
                  key={def.code}
                  type="button"
                  disabled={!eligible}
                  onClick={() => eligible && setSelectedSystemType(def.code)}
                  title={
                    eligible
                      ? def.breakdown
                      : `Requires exactly ${def.requiredSelections} selections`
                  }
                  className={`rounded-md border px-2 py-1 text-[10.5px] font-bold transition-colors ${
                    active
                      ? 'border-[#E41827] bg-[#E41827] text-white'
                      : eligible
                        ? 'border-neutral-300 bg-white text-neutral-800 hover:border-[#E41827] dark:border-neutral-700 dark:bg-[#0B0D10] dark:text-neutral-200'
                        : 'cursor-not-allowed border-neutral-200 bg-neutral-100 text-neutral-400 opacity-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-600'
                  }`}
                >
                  {def.name} ({def.combinationCount})
                </button>
              );
            })}
          </div>
          {systemCalc && (
            <p className="mt-1.5 text-[10.5px] text-neutral-600 dark:text-neutral-400">
              {systemCalc.definition.breakdown} · Unit stake × {systemCalc.combinationCount} ={' '}
              <strong className="font-mono text-neutral-900 dark:text-white">
                {formatGhs(systemCalc.totalStakeGhs)}
              </strong>
            </p>
          )}
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-3 py-3">
        {/* Standalone Booking Code Confirmation Card */}
        {bookedRecord && (
          <div className="mb-3 overflow-hidden rounded-xl border border-[#E41827]/40 bg-[#0B0D10] text-white shadow-lg">
            <div className="flex items-center justify-between bg-[#E41827] px-3.5 py-2.5">
              <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide">
                <BookmarkCheck className="h-4 w-4 shrink-0" />
                Booking Code Saved
              </div>
              <button
                type="button"
                onClick={() => setBookedRecord(null)}
                aria-label="Dismiss booking card"
                className="rounded p-0.5 text-white/80 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-2.5 p-3.5 text-xs">
              <button
                type="button"
                onClick={() => void handleCopyCode(bookedRecord.code, 'Booking code')}
                className="w-full rounded-lg bg-white/5 px-3 py-2.5 text-center transition-colors hover:bg-white/10"
              >
                <div className="text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  Booking Code (Tap to Copy)
                </div>
                <div className="mt-0.5 flex items-center justify-center gap-2 font-mono text-2xl font-black tracking-[0.2em] text-white">
                  <span>{bookedRecord.code}</span>
                  {copiedKey === 'Booking code' ? (
                    <Check className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Copy className="h-4 w-4 text-neutral-400" />
                  )}
                </div>
                <div className="mt-0.5 text-[10px] text-neutral-400">
                  {formatGhanaDateTime(bookedRecord.createdAt)}
                </div>
              </button>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={savingImage}
                  onClick={() => void handleSaveBookingImage()}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-md bg-white px-2 text-[11px] font-bold text-[#0B0D10] hover:bg-neutral-200 disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {savingImage ? 'Saving...' : 'Download PNG'}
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
                  Share
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  onCloseSheet?.();
                  onOpenMyBets?.('BOOKINGS');
                }}
                className="flex h-8 w-full items-center justify-center rounded-md bg-[#E41827] text-[11px] font-extrabold text-white hover:bg-[#C81220]"
              >
                View Saved Bookings
              </button>
            </div>
          </div>
        )}

        {/* Odds Changed Confirmation Banner — Accept or Reject */}
        {oddsChanges && oddsChanges.length > 0 && (
          <div className="mb-3 rounded-xl border border-amber-500/70 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-600/70 dark:bg-amber-950/50 dark:text-amber-100">
            <div className="flex items-center gap-1.5 font-extrabold">
              <RefreshCw className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              Odds Changed — Review &amp; Confirm
            </div>
            <p className="mt-1 text-[11px] text-amber-900/80 dark:text-amber-200/80">
              Live market prices shifted since you added these selections. Accept the updated odds or reject to edit your slip.
            </p>
            <div className="mt-2 space-y-1">
              {oddsChanges.map((ch) => (
                <div
                  key={`${ch.fixtureId}-${ch.marketKey}-${ch.selectionKey}`}
                  className="flex items-center justify-between rounded bg-white/80 px-2 py-1.5 text-[11px] dark:bg-black/35"
                >
                  <div className="min-w-0 pr-2">
                    <div className="truncate font-bold">{ch.matchLabel}</div>
                    <div className="truncate text-[10px] opacity-75">{ch.selectionLabel}</div>
                  </div>
                  <span className="shrink-0 font-mono font-extrabold tabular-nums">
                    <span className="text-neutral-500 line-through">
                      {ch.previousOdds.toFixed(2)}
                    </span>
                    {' → '}
                    <span
                      className={
                        ch.currentOdds >= ch.previousOdds
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[#E41827] dark:text-red-400'
                      }
                    >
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
                className="flex-1 rounded-lg bg-[#E41827] py-2 text-[11px] font-extrabold text-white hover:bg-[#C81220] disabled:opacity-50"
              >
                Accept New Odds
              </button>
              <button
                type="button"
                onClick={handleRejectUpdatedOdds}
                className="rounded-lg border border-amber-500/70 px-3 py-2 text-[11px] font-bold hover:bg-black/5 dark:hover:bg-white/10"
              >
                Reject
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-400/60 bg-red-50 p-3 text-xs font-medium text-red-900 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#E41827]" />
            <span>{error}</span>
          </div>
        )}

        {notice && !error && (
          <div className="mb-3 rounded-lg border border-emerald-400/50 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            {notice}
          </div>
        )}

        {/* Inline Booking Code Hub inside Bet Slip (when games are selected & Load Code toggled) */}
        {selections.length > 0 && showCodeLoader && (
          <div className="mb-3">
            <BetSlipCodeHub
              autoFocus
              compact
              onClose={() => setShowCodeLoader(false)}
              onLoadSelections={(mapped, booking) => {
                resetOutcomePanels();
                onUpdateSelections?.(mapped);
                if (booking.stakeGhs > 0) setStakeInput(String(booking.stakeGhs));
                setShowCodeLoader(false);
                setNotice(
                  `Loaded ${mapped.length} selection${mapped.length === 1 ? '' : 's'} from code ${booking.code}.`
                );
              }}
            />
          </div>
        )}

        {/* Selections List — When Empty, Show Full Code Hub & Booking Code Loader Right Here */}
        {selections.length === 0 ? (
          <div className="space-y-3 py-1">
            <BetSlipCodeHub
              autoFocus={openCodeHubTrigger > 0}
              onLoadSelections={(mapped, booking) => {
                resetOutcomePanels();
                onUpdateSelections?.(mapped);
                if (booking.stakeGhs > 0) setStakeInput(String(booking.stakeGhs));
                setNotice(
                  `Loaded ${mapped.length} selection${mapped.length === 1 ? '' : 's'} from code ${booking.code}.`
                );
              }}
            />
            <div className="flex flex-col items-center justify-center py-3 text-center">
              <p className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                Or tap any odds on the page to build your slip
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            {selections.map((sel) => {
              const split = sel.matchLabel.split(/\s+vs\.?\s+|\s+v\s+/i);
              const homeName = sel.homeTeam || split[0] || 'Home';
              const awayName = sel.awayTeam || split[1] || 'Away';
              const origOdds = sel.originalOdds ?? sel.odds;
              const oddsMoved = Math.abs(sel.odds - origOdds) > 0.005;
              const isLive = sel.matchStatus === 'LIVE' || sel.matchStatus === 'HT';

              return (
                <div
                  key={`${sel.fixtureId}-${sel.marketKey}`}
                  className="rounded-xl border border-neutral-200 bg-neutral-50 p-3 transition-colors dark:border-neutral-800 dark:bg-[#171A21]"
                >
                  {/* Competition + Kickoff + Match Status + Remove */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate uppercase tracking-wide">{sel.leagueName}</span>
                      {isLive ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-[#E41827] px-1.5 py-0.5 text-[9.5px] font-black text-white">
                          <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                          {sel.matchStatus === 'HT' ? 'HT' : 'LIVE'}
                        </span>
                      ) : (
                        <span className="shrink-0 rounded bg-neutral-200 px-1.5 py-0.5 text-[9.5px] font-bold uppercase text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                          {sel.matchStatus || 'UPCOMING'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemove(sel.fixtureId)}
                      aria-label={`Remove ${homeName} vs ${awayName}`}
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-neutral-400 hover:bg-red-50 hover:text-[#E41827] dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Teams with Crests (clickable to open Match Marketplace) */}
                  <button
                    type="button"
                    onClick={() => onOpenFixtureById?.(sel.fixtureId)}
                    className="group mt-2 block w-full space-y-1 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <TeamCrest
                        name={homeName}
                        shortName={shortCode(homeName)}
                        primaryColor={sel.homePrimaryColor || '#E41827'}
                        secondaryColor={sel.homeSecondaryColor || '#111827'}
                        logoUrl={sel.homeTeamLogo}
                        size={18}
                      />
                      <span className="truncate text-xs font-extrabold text-neutral-900 transition-colors group-hover:text-[#0D9737] dark:text-white dark:group-hover:text-[#28C76F]">
                        {homeName}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <TeamCrest
                        name={awayName}
                        shortName={shortCode(awayName)}
                        primaryColor={sel.awayPrimaryColor || '#1F2937'}
                        secondaryColor={sel.awaySecondaryColor || '#9CA3AF'}
                        logoUrl={sel.awayTeamLogo}
                        size={18}
                      />
                      <span className="truncate text-xs font-extrabold text-neutral-900 transition-colors group-hover:text-[#0D9737] dark:text-white dark:group-hover:text-[#28C76F]">
                        {awayName}
                      </span>
                    </div>
                  </button>

                  {/* Kickoff Date & Time */}
                  {sel.kickoffAt && (
                    <div className="mt-1.5 flex items-center gap-1 text-[10.5px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                      <Clock className="h-3 w-3 shrink-0" />
                      <span>{formatGhanaDateTime(sel.kickoffAt)}</span>
                    </div>
                  )}

                  {/* Selected Market, Prediction & Odds */}
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-neutral-200/80 bg-white px-2.5 py-1.5 dark:border-neutral-800 dark:bg-[#0E1015]">
                    <div className="min-w-0">
                      <div className="truncate text-[10px] font-semibold uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
                        {sel.marketLabel}
                      </div>
                      <div className="truncate text-xs font-extrabold text-[#E41827] dark:text-red-400">
                        {sel.selectionLabel}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {oddsMoved && (
                        <div className="font-mono text-[10px] text-neutral-400 line-through tabular-nums">
                          {origOdds.toFixed(2)}
                        </div>
                      )}
                      <span className="inline-block rounded bg-[#0B0D10] px-2 py-0.5 font-mono text-xs font-black tabular-nums text-emerald-400">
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

      {/* Real-Time Stake & Payout Calculator Footer */}
      <div className="border-t border-neutral-200 bg-neutral-50 p-3.5 dark:border-neutral-800 dark:bg-[#0B0D10]">
        <div className="mb-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
            <span>
              {effectiveMode === 'SYSTEM'
                ? 'Unit Stake per Combo (GH₵)'
                : effectiveMode === 'SINGLE' && selections.length > 1
                  ? 'Stake per Single (GH₵)'
                  : 'Stake Amount (GH₵)'}
            </span>
            <span className="font-mono text-[10.5px] tabular-nums">
              Min {minStake} · Max {maxStake.toLocaleString()}
            </span>
          </div>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs font-black text-neutral-500">
              GH₵
            </span>
            <input
              type="number"
              min={minStake}
              max={maxStake}
              step="1"
              value={stakeInput}
              onChange={(e) => setStakeInput(e.target.value)}
              aria-label="Stake amount in GH₵"
              className="h-10 w-full rounded-lg border border-neutral-300 bg-white pl-11 pr-3 font-mono text-sm font-black tabular-nums outline-none focus:border-[#E41827] dark:border-neutral-700 dark:bg-[#161920] dark:text-white"
            />
          </div>
          <div className="mt-1.5 grid grid-cols-4 gap-1.5">
            {QUICK_STAKES.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setStakeInput(String(amt))}
                className="h-8 rounded border border-neutral-200 bg-white font-mono text-xs font-bold tabular-nums text-neutral-800 transition-colors hover:border-[#E41827] hover:text-[#E41827] dark:border-neutral-700 dark:bg-[#161920] dark:text-neutral-200"
              >
                +{amt}
              </button>
            ))}
          </div>
        </div>

        {/* Accurate Decimal Calculator Breakdown */}
        <div className="mb-3 space-y-1 rounded-lg border border-neutral-200 bg-white p-2.5 text-xs dark:border-neutral-800 dark:bg-[#14171F]">
          {selections.length > 0 && (
            <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-400">
              <span>
                {effectiveMode === 'SYSTEM'
                  ? `System Bets (${betCount} combos)`
                  : effectiveMode === 'MULTIPLE'
                    ? `Total Combined Odds (${selections.length} legs)`
                    : selections.length > 1
                      ? `Single Bets (${selections.length} tickets)`
                      : 'Total Odds'}
              </span>
              <span className="font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
                {effectiveMode === 'SINGLE' && selections.length > 1
                  ? `${selections.length} × ${formatGhs(unitStake)}`
                  : displayOdds.toFixed(2)}
              </span>
            </div>
          )}

          <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-400">
            <span>Total Stake</span>
            <span className="font-mono font-bold tabular-nums text-neutral-900 dark:text-white">
              {formatGhs(totalStakeGhs)}
            </span>
          </div>

          <div className="flex items-center justify-between text-neutral-600 dark:text-neutral-400">
            <span>Potential Profit</span>
            <span className="font-mono font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
              +{formatGhs(potentialProfitGhs)}
            </span>
          </div>

          <div className="flex items-center justify-between border-t border-neutral-200 pt-1.5 text-sm font-black text-neutral-900 dark:border-neutral-800 dark:text-white">
            <span>Potential Payout</span>
            <span className="font-mono tabular-nums text-[#E41827] dark:text-red-400">
              {formatGhs(potentialPayoutGhs)}
            </span>
          </div>

          {winCapped && (
            <p className="text-right text-[10px] font-semibold text-amber-600 dark:text-amber-400">
              Capped at maximum payout {formatGhs(maxWin)}
            </p>
          )}
        </div>

        {user && wallet && (
          <div className="mb-2.5 flex items-center justify-between px-0.5 text-[11px]">
            <span className="text-neutral-500 dark:text-neutral-400">Available Wallet</span>
            <span
              className={`font-mono font-bold tabular-nums ${
                insufficientBalance
                  ? 'text-[#E41827]'
                  : 'text-neutral-800 dark:text-neutral-200'
              }`}
            >
              {formatGhs(wallet.availableBalance)}
            </span>
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={isBusy || selections.length === 0}
            onClick={() => void handleConfirmSlip('BET')}
            className="h-11 w-full rounded-lg bg-[#E41827] text-xs font-black uppercase tracking-wide text-white shadow-sm transition-colors hover:bg-[#C81220] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting === 'VALIDATE'
              ? 'Validating Markets & Odds...'
              : submitting === 'BET'
                ? 'Placing Bet...'
                : !user
                  ? 'Sign In to Place Bet'
                  : `PLACE BET · ${formatGhs(totalStakeGhs)}`}
          </button>

          <button
            type="button"
            disabled={isBusy || selections.length === 0}
            onClick={() => void handleConfirmSlip('BOOK')}
            className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-neutral-300 bg-white text-[11px] font-bold text-neutral-800 transition-colors hover:border-[#0B0D10] hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-neutral-700 dark:bg-[#161920] dark:text-neutral-200 dark:hover:border-white"
          >
            <BookmarkCheck className="h-3.5 w-3.5 text-[#E41827]" />
            {submitting === 'BOOK' ? 'Saving Booking...' : 'Generate Booking Code (Save Slip)'}
          </button>
        </div>

        <p className="mt-2 text-center text-[10px] leading-snug text-neutral-500 dark:text-neutral-400">
          {settings?.realMoneyBettingEnabled
            ? 'Live sportsbook active · 18+ play responsibly.'
            : 'Sandbox compliance mode · Official GH₵ ledger active.'}
        </p>
      </div>

      {/* Professional Bet Confirmation Ticket Modal */}
      {confirmedBets.length > 0 && (
        <BetConfirmationModal
          bets={confirmedBets}
          user={user}
          onClose={() => setConfirmedBets([])}
          onViewMyBets={() => {
            setConfirmedBets([]);
            onCloseSheet?.();
            onOpenMyBets?.('OPEN');
          }}
          onPlaceAnotherBet={() => {
            setConfirmedBets([]);
            onCloseSheet?.();
          }}
        />
      )}
    </div>
  );
}
