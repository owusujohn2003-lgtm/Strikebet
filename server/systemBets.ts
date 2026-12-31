export type SystemBetType =
  | 'TRIXIE'
  | 'PATENT'
  | 'YANKEE'
  | 'LUCKY_15'
  | 'HEINZ'
  | 'SUPER_HEINZ'
  | 'GOLIATH';

export interface SystemBetDefinition {
  code: SystemBetType;
  name: string;
  requiredSelections: number;
  combinationCount: number;
  minFoldSize: number;
  maxFoldSize: number;
  breakdown: string;
}

export const SYSTEM_BET_DEFINITIONS: readonly SystemBetDefinition[] = [
  {
    code: 'TRIXIE',
    name: 'Trixie',
    requiredSelections: 3,
    combinationCount: 4,
    minFoldSize: 2,
    maxFoldSize: 3,
    breakdown: '3 Doubles, 1 Treble (4 bets)',
  },
  {
    code: 'PATENT',
    name: 'Patent',
    requiredSelections: 3,
    combinationCount: 7,
    minFoldSize: 1,
    maxFoldSize: 3,
    breakdown: '3 Singles, 3 Doubles, 1 Treble (7 bets)',
  },
  {
    code: 'YANKEE',
    name: 'Yankee',
    requiredSelections: 4,
    combinationCount: 11,
    minFoldSize: 2,
    maxFoldSize: 4,
    breakdown: '6 Doubles, 4 Trebles, 1 Four-Fold (11 bets)',
  },
  {
    code: 'LUCKY_15',
    name: 'Lucky 15',
    requiredSelections: 4,
    combinationCount: 15,
    minFoldSize: 1,
    maxFoldSize: 4,
    breakdown: '4 Singles, 6 Doubles, 4 Trebles, 1 Four-Fold (15 bets)',
  },
  {
    code: 'HEINZ',
    name: 'Heinz',
    requiredSelections: 6,
    combinationCount: 57,
    minFoldSize: 2,
    maxFoldSize: 6,
    breakdown: '15 Doubles, 20 Trebles, 15 4-Folds, 6 5-Folds, 1 6-Fold (57 bets)',
  },
  {
    code: 'SUPER_HEINZ',
    name: 'Super Heinz',
    requiredSelections: 7,
    combinationCount: 120,
    minFoldSize: 2,
    maxFoldSize: 7,
    breakdown: '21 Doubles, 35 Trebles, 35 4-Folds, 21 5-Folds, 7 6-Folds, 1 7-Fold (120 bets)',
  },
  {
    code: 'GOLIATH',
    name: 'Goliath',
    requiredSelections: 8,
    combinationCount: 247,
    minFoldSize: 2,
    maxFoldSize: 8,
    breakdown: '28 Doubles, 56 Trebles, 70 4-Folds, 56 5-Folds, 28 6-Folds, 8 7-Folds, 1 8-Fold (247 bets)',
  },
] as const;

export function getSystemBetDefinition(code: string | null | undefined): SystemBetDefinition | null {
  if (!code) return null;
  const normalized = String(code).trim().toUpperCase().replace(/\s+/g, '_');
  return SYSTEM_BET_DEFINITIONS.find((d) => d.code === normalized) ?? null;
}

export function getAvailableSystemBets(selectionCount: number): SystemBetDefinition[] {
  return SYSTEM_BET_DEFINITIONS.filter((d) => d.requiredSelections === selectionCount);
}

/**
 * Generates all index combinations of sizes [minSize..maxSize] from 0..n-1.
 */
export function generateIndexCombinations(
  n: number,
  minSize: number,
  maxSize: number
): number[][] {
  const results: number[][] = [];
  const current: number[] = [];

  function backtrack(start: number, targetSize: number) {
    if (current.length === targetSize) {
      results.push([...current]);
      return;
    }
    const remaining = targetSize - current.length;
    for (let i = start; i <= n - remaining; i += 1) {
      current.push(i);
      backtrack(i + 1, targetSize);
      current.pop();
    }
  }

  for (let size = minSize; size <= maxSize; size += 1) {
    backtrack(0, size);
  }
  return results;
}

/**
 * Accurate pesewa-level system bet payout calculation.
 */
export function calculateSystemBetSummary(params: {
  systemType: SystemBetType;
  oddsList: number[];
  unitStakeGhs: number;
  maxPotentialWinGhs: number;
}): {
  ok: true;
  definition: SystemBetDefinition;
  unitStakePesewas: number;
  totalStakePesewas: number;
  totalStakeGhs: number;
  maxPayoutPesewas: number;
  maxPayoutGhs: number;
  capped: boolean;
  effectiveCombinedOdds: number;
  combinationCount: number;
} | {
  ok: false;
  error: string;
} {
  const def = getSystemBetDefinition(params.systemType);
  if (!def) {
    return { ok: false, error: `Unsupported system bet type: ${params.systemType}` };
  }
  if (params.oddsList.length !== def.requiredSelections) {
    return {
      ok: false,
      error: `${def.name} requires exactly ${def.requiredSelections} selections (currently ${params.oddsList.length}).`,
    };
  }
  const unitStakePesewas = Math.round(Math.max(0, Number(params.unitStakeGhs) || 0) * 100);
  const totalStakePesewas = unitStakePesewas * def.combinationCount;
  const maxWinPesewas = Math.round(Math.max(0, params.maxPotentialWinGhs) * 100);

  const combos = generateIndexCombinations(def.requiredSelections, def.minFoldSize, def.maxFoldSize);
  let rawPayoutPesewas = 0;
  for (const combo of combos) {
    let comboOdds = 1;
    for (const idx of combo) {
      comboOdds *= Math.max(1.0, Number(params.oddsList[idx]) || 1);
    }
    rawPayoutPesewas += Math.round(unitStakePesewas * comboOdds);
  }

  const capped = rawPayoutPesewas > maxWinPesewas;
  const maxPayoutPesewas = Math.min(rawPayoutPesewas, maxWinPesewas);
  const effectiveCombinedOdds =
    totalStakePesewas > 0
      ? Number((maxPayoutPesewas / totalStakePesewas).toFixed(4))
      : 1;

  return {
    ok: true,
    definition: def,
    unitStakePesewas,
    totalStakePesewas,
    totalStakeGhs: Number((totalStakePesewas / 100).toFixed(2)),
    maxPayoutPesewas,
    maxPayoutGhs: Number((maxPayoutPesewas / 100).toFixed(2)),
    capped,
    effectiveCombinedOdds,
    combinationCount: def.combinationCount,
  };
}

/**
 * Evaluates a system bet's selections during automatic settlement.
 * Handles WON, LOST, VOID (at odds 1.00), and still-PENDING legs.
 */
export function evaluateSystemBetSettlement(params: {
  systemType: SystemBetType;
  selections: Array<{ status: string; oddsTaken: number }>;
  unitStakeGhs: number;
  maxPotentialWinGhs: number;
}): {
  readyToSettle: boolean;
  outcome: 'WON' | 'LOST' | 'VOID' | 'PENDING';
  payoutPesewas: number;
  payoutGhs: number;
  winningCombosCount: number;
  totalCombosCount: number;
} {
  const def = getSystemBetDefinition(params.systemType);
  if (!def || params.selections.length !== def.requiredSelections) {
    return {
      readyToSettle: false,
      outcome: 'PENDING',
      payoutPesewas: 0,
      payoutGhs: 0,
      winningCombosCount: 0,
      totalCombosCount: 0,
    };
  }

  const combos = generateIndexCombinations(def.requiredSelections, def.minFoldSize, def.maxFoldSize);
  const unitStakePesewas = Math.round(Math.max(0, params.unitStakeGhs) * 100);
  const maxWinPesewas = Math.round(Math.max(0, params.maxPotentialWinGhs) * 100);

  const allVoid = params.selections.every((s) => s.status === 'VOID');
  if (allVoid) {
    const refundPesewas = unitStakePesewas * def.combinationCount;
    return {
      readyToSettle: true,
      outcome: 'VOID',
      payoutPesewas: refundPesewas,
      payoutGhs: Number((refundPesewas / 100).toFixed(2)),
      winningCombosCount: 0,
      totalCombosCount: combos.length,
    };
  }

  let hasLiveOrPendingCombo = false;
  let settledPayoutPesewas = 0;
  let winningCombosCount = 0;

  for (const combo of combos) {
    const legs = combo.map((idx) => params.selections[idx]);
    if (legs.some((l) => l.status === 'LOST')) {
      continue; // This combination lost
    }
    if (legs.some((l) => l.status === 'PENDING' || l.status === 'RUNNING')) {
      hasLiveOrPendingCombo = true;
      continue;
    }
    // Every leg in this combination is WON or VOID
    let comboOdds = 1;
    for (const l of legs) {
      comboOdds *= l.status === 'VOID' ? 1 : Math.max(1.0, Number(l.oddsTaken) || 1);
    }
    settledPayoutPesewas += Math.round(unitStakePesewas * comboOdds);
    winningCombosCount += 1;
  }

  if (hasLiveOrPendingCombo) {
    return {
      readyToSettle: false,
      outcome: 'PENDING',
      payoutPesewas: 0,
      payoutGhs: 0,
      winningCombosCount,
      totalCombosCount: combos.length,
    };
  }

  const finalPayoutPesewas = Math.min(settledPayoutPesewas, maxWinPesewas);
  if (finalPayoutPesewas > 0) {
    return {
      readyToSettle: true,
      outcome: 'WON',
      payoutPesewas: finalPayoutPesewas,
      payoutGhs: Number((finalPayoutPesewas / 100).toFixed(2)),
      winningCombosCount,
      totalCombosCount: combos.length,
    };
  }

  return {
    readyToSettle: true,
    outcome: 'LOST',
    payoutPesewas: 0,
    payoutGhs: 0,
    winningCombosCount: 0,
    totalCombosCount: combos.length,
  };
}
