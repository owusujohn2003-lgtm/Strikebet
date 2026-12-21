import type {
  ComputedMarket,
  ComputedOddSelection,
  FixtureRecord,
  MarketConfig,
  MarketKey,
  TeamRecord,
} from './types.ts';

const MAX_GOALS = 6;

function factorial(n: number): number {
  let result = 1;
  for (let i = 2; i <= n; i += 1) result *= i;
  return result;
}

function poissonPmf(lambda: number, k: number): number {
  const safeLambda = Math.max(0.05, Math.min(lambda, 6.5));
  return (Math.exp(-safeLambda) * Math.pow(safeLambda, k)) / factorial(k);
}

function formScore(form: string): number {
  const chars = (form || 'DDDDD').toUpperCase().slice(0, 5).split('');
  if (chars.length === 0) return 0.5;
  const total = chars.reduce((acc, ch) => {
    if (ch === 'W') return acc + 1;
    if (ch === 'D') return acc + 0.45;
    return acc;
  }, 0);
  return total / chars.length;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundOdds(value: number, min: number, max: number): number {
  return Number(clamp(value, min, max).toFixed(2));
}

function applyMargin(
  raw: Array<{ selectionKey: string; selectionLabel: string; prob: number }>,
  marginPercent: number,
  minOdds: number,
  maxOdds: number
): ComputedOddSelection[] {
  const totalProb = raw.reduce((sum, item) => sum + Math.max(item.prob, 0.002), 0) || 1;
  const overround = 1 + clamp(marginPercent, 0, 25) / 100;

  return raw.map((item) => {
    const normProb = Math.max(item.prob, 0.002) / totalProb;
    const fairOdds = 1 / normProb;
    const priced = fairOdds / overround;
    return {
      selectionKey: item.selectionKey,
      selectionLabel: item.selectionLabel,
      probability: Number(normProb.toFixed(4)),
      fairOdds: Number(fairOdds.toFixed(2)),
      odds: roundOdds(priced, minOdds, maxOdds),
      source: 'INDEPENDENT_ENGINE',
    };
  });
}

export interface ExpectedGoalsResult {
  lambdaHome: number;
  lambdaAway: number;
  homeWinProb: number;
  drawProb: number;
  awayWinProb: number;
}

export function estimateExpectedGoals(
  fixture: FixtureRecord,
  home: TeamRecord,
  away: TeamRecord
): ExpectedGoalsResult {
  const eloDiff = (home.rating - away.rating) / 400;
  const formEdge = (formScore(home.recentForm) - formScore(away.recentForm)) * 0.28;
  const h2hEdge = fixture.h2hHomeEdge * 0.35;
  const homeAdvantage = fixture.category === 'EGAMES' ? 0.08 : 0.24;

  const baseHome = (home.avgGoalsScored + away.avgGoalsConceded) / 2;
  const baseAway = (away.avgGoalsScored + home.avgGoalsConceded) / 2;

  let lambdaHome = clamp(
    baseHome + homeAdvantage + eloDiff * 0.36 + formEdge + h2hEdge,
    0.45,
    3.6
  );
  let lambdaAway = clamp(
    baseAway - eloDiff * 0.32 - formEdge * 0.8 - h2hEdge * 0.7,
    0.35,
    3.1
  );

  // For in-play fixtures, scale remaining expected goals by remaining time
  if (fixture.status === 'LIVE' || fixture.status === 'HT') {
    const elapsed = fixture.status === 'HT' ? 45 : clamp(fixture.minute, 1, 89);
    const remainingFraction = clamp((90 - elapsed) / 90, 0.06, 0.98);
    lambdaHome = clamp(lambdaHome * remainingFraction, 0.08, 2.8);
    lambdaAway = clamp(lambdaAway * remainingFraction, 0.08, 2.5);
  }

  let homeWinProb = 0;
  let drawProb = 0;
  let awayWinProb = 0;

  for (let h = 0; h <= MAX_GOALS; h += 1) {
    const ph = poissonPmf(lambdaHome, h);
    for (let a = 0; a <= MAX_GOALS; a += 1) {
      const pa = poissonPmf(lambdaAway, a);
      const p = ph * pa;
      const finalH = fixture.status === 'LIVE' || fixture.status === 'HT' ? fixture.homeScore + h : h;
      const finalA = fixture.status === 'LIVE' || fixture.status === 'HT' ? fixture.awayScore + a : a;
      if (finalH > finalA) homeWinProb += p;
      else if (finalH === finalA) drawProb += p;
      else awayWinProb += p;
    }
  }

  const total = homeWinProb + drawProb + awayWinProb || 1;
  return {
    lambdaHome: Number(lambdaHome.toFixed(2)),
    lambdaAway: Number(lambdaAway.toFixed(2)),
    homeWinProb: Number((homeWinProb / total).toFixed(4)),
    drawProb: Number((drawProb / total).toFixed(4)),
    awayWinProb: Number((awayWinProb / total).toFixed(4)),
  };
}

export function generateFixtureMarkets(
  fixture: FixtureRecord,
  home: TeamRecord,
  away: TeamRecord,
  marketConfigs: MarketConfig[],
  globalMarginPercent: number
): { expectedGoals: ExpectedGoalsResult; markets: ComputedMarket[] } {
  const expected = estimateExpectedGoals(fixture, home, away);
  const { lambdaHome, lambdaAway } = expected;
  const isLive = fixture.status === 'LIVE' || fixture.status === 'HT';
  const curH = isLive ? fixture.homeScore : 0;
  const curA = isLive ? fixture.awayScore : 0;

  const matrix: Array<{ h: number; a: number; p: number }> = [];
  for (let h = 0; h <= MAX_GOALS; h += 1) {
    const ph = poissonPmf(lambdaHome, h);
    for (let a = 0; a <= MAX_GOALS; a += 1) {
      matrix.push({ h: curH + h, a: curA + a, p: ph * poissonPmf(lambdaAway, a) });
    }
  }

  const pHome = matrix.filter((x) => x.h > x.a).reduce((s, x) => s + x.p, 0);
  const pDraw = matrix.filter((x) => x.h === x.a).reduce((s, x) => s + x.p, 0);
  const pAway = matrix.filter((x) => x.h < x.a).reduce((s, x) => s + x.p, 0);
  const total3 = pHome + pDraw + pAway || 1;

  const nHome = pHome / total3;
  const nDraw = pDraw / total3;
  const nAway = pAway / total3;

  const overProb = (line: number) =>
    matrix.filter((x) => x.h + x.a > line).reduce((s, x) => s + x.p, 0);
  const bttsYes = matrix.filter((x) => x.h > 0 && x.a > 0).reduce((s, x) => s + x.p, 0);

  // First-half Poisson matrix (~44% of full-match scoring intensity)
  const lh1 = lambdaHome * 0.44;
  const la1 = lambdaAway * 0.44;
  let fhOver15 = 0;
  for (let h = 0; h <= 4; h += 1) {
    for (let a = 0; a <= 4; a += 1) {
      if (h + a > 1.5) fhOver15 += poissonPmf(lh1, h) * poissonPmf(la1, a);
    }
  }

  const configMap = new Map<MarketKey, MarketConfig>();
  for (const cfg of marketConfigs) configMap.set(cfg.key, cfg);

  const effectiveMargin = (cfg: MarketConfig) =>
    cfg.marginPercent > 0 ? cfg.marginPercent : globalMarginPercent;

  const markets: ComputedMarket[] = [];

  const pushMarket = (
    key: MarketKey,
    raw: Array<{ selectionKey: string; selectionLabel: string; prob: number }>
  ) => {
    const cfg = configMap.get(key);
    if (!cfg || !cfg.enabled) return;
    const margin = effectiveMargin(cfg);
    markets.push({
      marketKey: key,
      marketLabel: cfg.label,
      marginPercent: margin,
      source: 'INDEPENDENT_ENGINE',
      selections: applyMargin(raw, margin, cfg.minOdds, cfg.maxOdds),
    });
  };

  pushMarket('1X2', [
    { selectionKey: 'HOME', selectionLabel: `1 · ${home.shortName}`, prob: nHome },
    { selectionKey: 'DRAW', selectionLabel: 'X · Draw', prob: nDraw },
    { selectionKey: 'AWAY', selectionLabel: `2 · ${away.shortName}`, prob: nAway },
  ]);

  pushMarket('DOUBLE_CHANCE', [
    { selectionKey: '1X', selectionLabel: '1X', prob: nHome + nDraw },
    { selectionKey: '12', selectionLabel: '12', prob: nHome + nAway },
    { selectionKey: 'X2', selectionLabel: 'X2', prob: nDraw + nAway },
  ]);

  const pO05 = clamp(overProb(0.5), 0.02, 0.99);
  pushMarket('OU_0_5', [
    { selectionKey: 'OVER', selectionLabel: 'Over 0.5', prob: pO05 },
    { selectionKey: 'UNDER', selectionLabel: 'Under 0.5', prob: 1 - pO05 },
  ]);

  const pO15 = clamp(overProb(1.5), 0.02, 0.98);
  pushMarket('OU_1_5', [
    { selectionKey: 'OVER', selectionLabel: 'Over 1.5', prob: pO15 },
    { selectionKey: 'UNDER', selectionLabel: 'Under 1.5', prob: 1 - pO15 },
  ]);

  const pO25 = clamp(overProb(2.5), 0.02, 0.96);
  pushMarket('OU_2_5', [
    { selectionKey: 'OVER', selectionLabel: 'Over 2.5', prob: pO25 },
    { selectionKey: 'UNDER', selectionLabel: 'Under 2.5', prob: 1 - pO25 },
  ]);

  const pBtts = clamp(bttsYes, 0.02, 0.95);
  pushMarket('BTTS', [
    { selectionKey: 'YES', selectionLabel: 'Yes', prob: pBtts },
    { selectionKey: 'NO', selectionLabel: 'No', prob: 1 - pBtts },
  ]);

  const pFh = clamp(fhOver15, 0.03, 0.92);
  pushMarket('FIRST_HALF_OU_1_5', [
    { selectionKey: 'OVER', selectionLabel: '1H Over 1.5', prob: pFh },
    { selectionKey: 'UNDER', selectionLabel: '1H Under 1.5', prob: 1 - pFh },
  ]);

  const ahHomeMinus15 = matrix.filter((x) => x.h - 1.5 > x.a).reduce((s, x) => s + x.p, 0);
  const ahHomeMinus05 = matrix.filter((x) => x.h - 0.5 > x.a).reduce((s, x) => s + x.p, 0);
  const ahAwayPlus05 = 1 - ahHomeMinus05;
  const ahAwayPlus15 = 1 - ahHomeMinus15;

  pushMarket('ASIAN_HANDICAP', [
    { selectionKey: 'H-1.5', selectionLabel: `${home.shortName} -1.5`, prob: clamp(ahHomeMinus15, 0.03, 0.95) },
    { selectionKey: 'A+1.5', selectionLabel: `${away.shortName} +1.5`, prob: clamp(ahAwayPlus15, 0.05, 0.97) },
    { selectionKey: 'H-0.5', selectionLabel: `${home.shortName} -0.5`, prob: clamp(ahHomeMinus05, 0.04, 0.95) },
    { selectionKey: 'A+0.5', selectionLabel: `${away.shortName} +0.5`, prob: clamp(ahAwayPlus05, 0.05, 0.96) },
  ]);

  const scorePairs = [
    [1, 0],
    [2, 0],
    [2, 1],
    [0, 0],
    [1, 1],
    [2, 2],
    [0, 1],
    [1, 2],
    [0, 2],
  ];
  const scoreRaw = scorePairs.map(([h, a]) => {
    const targetH = Math.max(h, curH);
    const targetA = Math.max(a, curA);
    const p =
      matrix.find((m) => m.h === targetH && m.a === targetA)?.p ?? 0.015;
    return {
      selectionKey: `${targetH}-${targetA}`,
      selectionLabel: `${targetH} - ${targetA}`,
      prob: clamp(p, 0.012, 0.45),
    };
  });
  const dedupedScores = Array.from(
    new Map(scoreRaw.map((item) => [item.selectionKey, item])).values()
  );
  pushMarket('CORRECT_SCORE', dedupedScores);

  return { expectedGoals: expected, markets };
}
