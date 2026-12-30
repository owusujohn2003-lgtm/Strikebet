import type {
  BetRecord,
  BetSelectionRecord,
  ComputedMarket,
  FixtureRecord,
  MarketKey,
} from './types.ts';

export const CASHOUT_OFFER_TTL_MS = 25_000;
export const MIN_CASHOUT_PESEWAS = 10; // GH₵ 0.10

export function toPesewas(amountGhs: number): number {
  if (!Number.isFinite(amountGhs)) return 0;
  return Math.round(amountGhs * 100);
}

export function fromPesewas(pesewas: number): number {
  if (!Number.isFinite(pesewas)) return 0;
  return Number((Math.round(pesewas) / 100).toFixed(2));
}

export function calculatePayoutPesewas(
  stakePesewas: number,
  combinedOdds: number,
  maxPotentialWinGhs: number
): number {
  const maxPesewas = toPesewas(maxPotentialWinGhs);
  const raw = Math.round(stakePesewas * combinedOdds);
  return Math.max(0, Math.min(raw, maxPesewas));
}

export function calculateProfitPesewas(payoutPesewas: number, stakePesewas: number): number {
  return Math.round(payoutPesewas - stakePesewas);
}

export function recalculateAccumulatorForVoids(
  bet: BetRecord,
  maxPotentialWinGhs: number
): {
  allVoid: boolean;
  hasVoid: boolean;
  adjustedOdds: number;
  adjustedPayoutPesewas: number;
  adjustedPayoutGhs: number;
} {
  const hasVoid = bet.selections.some((s) => s.status === 'VOID');
  const activeLegs = bet.selections.filter((s) => s.status !== 'VOID');

  if (activeLegs.length === 0) {
    const stakePesewas = toPesewas(bet.stakeGhs);
    return {
      allVoid: true,
      hasVoid: true,
      adjustedOdds: 1,
      adjustedPayoutPesewas: stakePesewas,
      adjustedPayoutGhs: fromPesewas(stakePesewas),
    };
  }

  const adjustedOdds = Number(
    activeLegs.reduce((acc, s) => acc * Number(s.oddsTaken || 1), 1).toFixed(4)
  );
  const stakePesewas = toPesewas(bet.stakeGhs);
  const adjustedPayoutPesewas = calculatePayoutPesewas(
    stakePesewas,
    adjustedOdds,
    maxPotentialWinGhs
  );

  return {
    allVoid: false,
    hasVoid,
    adjustedOdds,
    adjustedPayoutPesewas,
    adjustedPayoutGhs: fromPesewas(adjustedPayoutPesewas),
  };
}

export function deriveSelectionDisplayStatus(
  sel: BetSelectionRecord,
  fixture: FixtureRecord | null | undefined,
  nowMs: number
): 'PENDING' | 'RUNNING' | 'WON' | 'LOST' | 'VOID' {
  if (sel.status === 'WON' || sel.status === 'LOST' || sel.status === 'VOID') {
    return sel.status;
  }
  if (!fixture) return 'PENDING';
  if (fixture.status === 'LIVE' || fixture.status === 'HT') {
    return 'RUNNING';
  }
  if (fixture.status === 'UPCOMING') {
    const kickoffMs = Date.parse(fixture.kickoffAt);
    if (Number.isFinite(kickoffMs) && nowMs >= kickoffMs) {
      return 'RUNNING';
    }
  }
  return 'PENDING';
}

export function classifyOpenTicketBucket(
  bet: BetRecord,
  resolveFixture: (fixtureId: string) => FixtureRecord | null,
  nowMs: number
): 'LIVE' | 'UPCOMING' | 'PENDING_SETTLEMENT' {
  let hasLive = false;
  let hasUpcoming = false;
  let allFinishedOrSettled = bet.selections.length > 0;

  for (const sel of bet.selections) {
    const fx = resolveFixture(sel.fixtureId);
    const display = deriveSelectionDisplayStatus(sel, fx, nowMs);
    if (display === 'RUNNING') {
      hasLive = true;
      allFinishedOrSettled = false;
      continue;
    }
    if (sel.status === 'WON' || sel.status === 'LOST' || sel.status === 'VOID') {
      continue;
    }
    if (fx && (fx.status === 'FT' || fx.status === 'POSTPONED' || fx.status === 'CANCELLED')) {
      continue;
    }
    hasUpcoming = true;
    allFinishedOrSettled = false;
  }

  if (allFinishedOrSettled) return 'PENDING_SETTLEMENT';
  if (hasLive) return 'LIVE';
  return hasUpcoming ? 'UPCOMING' : 'PENDING_SETTLEMENT';
}

// Per-bet concurrency lock to prevent double settlement / double cash-out race conditions
const activeBetLocks = new Map<string, number>();

export function acquireBetLock(betId: string, ttlMs = 15_000): boolean {
  const now = Date.now();
  const existing = activeBetLocks.get(betId);
  if (existing && now - existing < ttlMs) {
    return false;
  }
  activeBetLocks.set(betId, now);
  return true;
}

export function releaseBetLock(betId: string): void {
  activeBetLocks.delete(betId);
}

export interface CashoutPricingResult {
  available: boolean;
  maxQuotePesewas: number;
  maxQuoteGhs: number;
  pricingMarginPercent: number;
  reason?: string;
  pricingSnapshot: {
    stakePesewas: number;
    potentialWinPesewas: number;
    wonLegs: number;
    voidLegs: number;
    remainingLegs: number;
    impliedProbability: number;
    marginFactor: number;
    legs: Array<{
      fixtureId: string;
      status: string;
      matchStatus: string;
      minute: number;
      score: string;
      oddsTaken: number;
      currentOdds: number | null;
      estimatedWinProb: number;
    }>;
    computedAt: string;
  };
}

function estimateLiveSelectionProbability(
  sel: BetSelectionRecord,
  fx: FixtureRecord,
  liveMarkets: ComputedMarket[] | null
): number {
  const baseProb = Math.max(0.03, Math.min(0.95, 1 / Math.max(1.05, sel.oddsTaken)));

  // Prefer live market odds probability when available from the pricing engine
  const currentMarket = liveMarkets?.find((m) => m.marketKey === sel.marketKey);
  const currentSel = currentMarket?.selections.find(
    (s) => s.selectionKey.toUpperCase() === sel.selectionKey.toUpperCase()
  );
  const marketProb =
    currentSel && Number.isFinite(currentSel.odds) && currentSel.odds >= 1.02
      ? Math.max(0.03, Math.min(0.96, 1 / currentSel.odds))
      : baseProb;

  if (fx.status !== 'LIVE' && fx.status !== 'HT') {
    return marketProb;
  }

  // Adjust live probability cleanly using verified live score & elapsed match progress
  const h = Number(fx.homeScore ?? 0);
  const a = Number(fx.awayScore ?? 0);
  const total = h + a;
  const progress = Math.max(0.05, Math.min(0.96, Number(fx.minute ?? 0) / 90));
  const key = String(sel.selectionKey ?? '').toUpperCase();
  const marketKey: MarketKey = sel.marketKey;

  let isCurrentlyWinning: boolean | null = null;
  let alreadyImpossible = false;

  if (marketKey === '1X2') {
    if (key === 'HOME' || key === '1') isCurrentlyWinning = h > a;
    else if (key === 'DRAW' || key === 'X') isCurrentlyWinning = h === a;
    else if (key === 'AWAY' || key === '2') isCurrentlyWinning = a > h;
  } else if (marketKey === 'DOUBLE_CHANCE') {
    if (key === '1X') isCurrentlyWinning = h >= a;
    else if (key === '12') isCurrentlyWinning = h !== a;
    else if (key === 'X2') isCurrentlyWinning = a >= h;
  } else if (marketKey === 'DRAW_NO_BET') {
    if (key === 'HOME' || key === '1') isCurrentlyWinning = h > a;
    else if (key === 'AWAY' || key === '2') isCurrentlyWinning = a > h;
  } else if (marketKey === 'BTTS') {
    const bothScored = h > 0 && a > 0;
    if (key === 'YES') {
      if (bothScored) return 0.99;
      isCurrentlyWinning = false;
    } else if (key === 'NO') {
      if (bothScored) alreadyImpossible = true;
      isCurrentlyWinning = !bothScored;
    }
  } else if (
    marketKey === 'OU_0_5' ||
    marketKey === 'OU_1_5' ||
    marketKey === 'OU_2_5' ||
    marketKey === 'OU_3_5' ||
    marketKey === 'OU_4_5'
  ) {
    const line =
      marketKey === 'OU_0_5'
        ? 0.5
        : marketKey === 'OU_1_5'
          ? 1.5
          : marketKey === 'OU_2_5'
            ? 2.5
            : marketKey === 'OU_3_5'
              ? 3.5
              : 4.5;
    if (key === 'OVER') {
      if (total > line) return 0.99;
      isCurrentlyWinning = false;
    } else if (key === 'UNDER') {
      if (total > line) alreadyImpossible = true;
      isCurrentlyWinning = total < line;
    }
  }

  if (alreadyImpossible) return 0.01;
  if (isCurrentlyWinning === true) {
    return Math.min(0.95, marketProb + (1 - marketProb) * progress * 0.58);
  }
  if (isCurrentlyWinning === false) {
    return Math.max(0.03, marketProb * (1 - progress * 0.55));
  }
  return marketProb;
}

export function computeValidatedCashoutPricing(params: {
  bet: BetRecord;
  resolveFixture: (fixtureId: string) => FixtureRecord | null;
  getLiveMarketsForFixture: (fixture: FixtureRecord) => ComputedMarket[] | null;
  operatorMarginPercent?: number;
}): CashoutPricingResult {
  const { bet, resolveFixture, getLiveMarketsForFixture } = params;
  const pricingMarginPercent = Math.max(
    4,
    Math.min(12, Number(params.operatorMarginPercent ?? 6))
  );
  const marginFactor = Number((1 - pricingMarginPercent / 100).toFixed(4));
  const stakePesewas = toPesewas(bet.stakeGhs);
  const potentialWinPesewas = toPesewas(bet.potentialWinGhs);

  const emptySnapshot = {
    stakePesewas,
    potentialWinPesewas,
    wonLegs: 0,
    voidLegs: 0,
    remainingLegs: 0,
    impliedProbability: 0,
    marginFactor,
    legs: [] as CashoutPricingResult['pricingSnapshot']['legs'],
    computedAt: new Date().toISOString(),
  };

  if (bet.status !== 'PENDING') {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: 'Cash Out is only available for open unsettled tickets.',
      pricingSnapshot: emptySnapshot,
    };
  }

  if (bet.selections.length === 0) {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: 'Ticket has no active selections.',
      pricingSnapshot: emptySnapshot,
    };
  }

  if (bet.selections.some((s) => s.status === 'LOST')) {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: 'A selection on this ticket has already lost.',
      pricingSnapshot: emptySnapshot,
    };
  }

  let wonLegs = 0;
  let voidLegs = 0;
  let remainingLegs = 0;
  let wonOddsProduct = 1;
  let remainingWinProbProduct = 1;
  let remainingOriginalOddsProduct = 1;
  const legSnapshots: CashoutPricingResult['pricingSnapshot']['legs'] = [];

  for (const sel of bet.selections) {
    const fx = resolveFixture(sel.fixtureId);

    if (sel.status === 'WON') {
      wonLegs += 1;
      wonOddsProduct *= Math.max(1.01, Number(sel.oddsTaken || 1));
      legSnapshots.push({
        fixtureId: sel.fixtureId,
        status: 'WON',
        matchStatus: fx?.status ?? 'FT',
        minute: fx?.minute ?? 90,
        score: fx ? `${fx.homeScore}-${fx.awayScore}` : sel.finalScore ?? 'FT',
        oddsTaken: sel.oddsTaken,
        currentOdds: sel.oddsTaken,
        estimatedWinProb: 1,
      });
      continue;
    }

    if (sel.status === 'VOID') {
      voidLegs += 1;
      legSnapshots.push({
        fixtureId: sel.fixtureId,
        status: 'VOID',
        matchStatus: fx?.status ?? 'CANCELLED',
        minute: fx?.minute ?? 0,
        score: fx ? `${fx.homeScore}-${fx.awayScore}` : 'VOID',
        oddsTaken: sel.oddsTaken,
        currentOdds: 1,
        estimatedWinProb: 1,
      });
      continue;
    }

    // Open leg must have a real fixture reference to price accurately
    if (!fx) {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: 'Live pricing feed unavailable for one or more matches.',
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots },
      };
    }

    if (fx.status === 'POSTPONED' || fx.status === 'CANCELLED') {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: `Market suspended (${fx.status.toLowerCase()} match awaiting official void settlement).`,
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots },
      };
    }

    if (fx.status === 'FT') {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: 'Match finished — awaiting official settlement.',
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots },
      };
    }

    if (fx.status === 'LIVE' && fx.minute >= 88) {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: 'Cash Out suspended during final minutes of play.',
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots },
      };
    }

    remainingLegs += 1;
    const liveMarkets = getLiveMarketsForFixture(fx);
    const estProb = estimateLiveSelectionProbability(sel, fx, liveMarkets);
    const liveMkt = liveMarkets?.find((m) => m.marketKey === sel.marketKey);
    const liveSel = liveMkt?.selections.find(
      (s) => s.selectionKey.toUpperCase() === sel.selectionKey.toUpperCase()
    );

    if (estProb <= 0.015) {
      return {
        available: false,
        maxQuotePesewas: 0,
        maxQuoteGhs: 0,
        pricingMarginPercent,
        reason: 'Selection outcome can no longer be met.',
        pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots },
      };
    }

    remainingWinProbProduct *= estProb;
    remainingOriginalOddsProduct *= Math.max(1.01, Number(sel.oddsTaken || 1));

    legSnapshots.push({
      fixtureId: sel.fixtureId,
      status: fx.status === 'LIVE' || fx.status === 'HT' ? 'RUNNING' : 'PENDING',
      matchStatus: fx.status,
      minute: fx.minute ?? 0,
      score: `${fx.homeScore ?? 0}-${fx.awayScore ?? 0}`,
      oddsTaken: sel.oddsTaken,
      currentOdds: liveSel ? liveSel.odds : null,
      estimatedWinProb: Number(estProb.toFixed(4)),
    });
  }

  if (remainingLegs === 0) {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: 'All selections completed — awaiting settlement.',
      pricingSnapshot: { ...emptySnapshot, wonLegs, voidLegs, remainingLegs, legs: legSnapshots },
    };
  }

  // Fair Cash-Out Value = Stake * WonOdds * RemainingOriginalOdds * RemainingWinProb * (1 - OperatorMargin)
  // Notice: for pre-match tickets where RemainingOriginalOdds * RemainingWinProb ≈ 1/(1+bookMargin),
  // this yields a realistic ~88%–94% of stake pre-match and scales dynamically with live probabilities & settled winning legs!
  const effectivePotentialPesewas = Math.min(
    potentialWinPesewas,
    Math.round(stakePesewas * wonOddsProduct * remainingOriginalOddsProduct)
  );
  const fairValuePesewas = Math.round(
    effectivePotentialPesewas * remainingWinProbProduct * marginFactor
  );

  // Never offer more than 96% of effective potential return
  const upperCapPesewas = Math.max(MIN_CASHOUT_PESEWAS, Math.floor(effectivePotentialPesewas * 0.96));
  const clampedPesewas = Math.min(upperCapPesewas, fairValuePesewas);

  if (clampedPesewas < MIN_CASHOUT_PESEWAS) {
    return {
      available: false,
      maxQuotePesewas: 0,
      maxQuoteGhs: 0,
      pricingMarginPercent,
      reason: 'Cash Out value is currently below the GH₵ 0.10 minimum threshold.',
      pricingSnapshot: {
        stakePesewas,
        potentialWinPesewas,
        wonLegs,
        voidLegs,
        remainingLegs,
        impliedProbability: Number(remainingWinProbProduct.toFixed(6)),
        marginFactor,
        legs: legSnapshots,
        computedAt: new Date().toISOString(),
      },
    };
  }

  return {
    available: true,
    maxQuotePesewas: clampedPesewas,
    maxQuoteGhs: fromPesewas(clampedPesewas),
    pricingMarginPercent,
    pricingSnapshot: {
      stakePesewas,
      potentialWinPesewas,
      wonLegs,
      voidLegs,
      remainingLegs,
      impliedProbability: Number(remainingWinProbProduct.toFixed(6)),
      marginFactor,
      legs: legSnapshots,
      computedAt: new Date().toISOString(),
    },
  };
}
