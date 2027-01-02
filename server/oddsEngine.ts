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
  const homeRating = Number.isFinite(home.rating) ? home.rating : 75;
  const awayRating = Number.isFinite(away.rating) ? away.rating : 75;
  const eloDiff = (homeRating - awayRating) / 400;
  const formEdge = (formScore(home.recentForm) - formScore(away.recentForm)) * 0.28;
  const h2hEdge = (Number.isFinite(fixture.h2hHomeEdge) ? fixture.h2hHomeEdge : 0) * 0.35;
  const homeAdvantage = fixture.category === 'EGAMES' ? 0.08 : 0.24;

  const hScored = Number.isFinite(home.avgGoalsScored) ? home.avgGoalsScored : 1.45;
  const hConceded = Number.isFinite(home.avgGoalsConceded) ? home.avgGoalsConceded : 1.2;
  const aScored = Number.isFinite(away.avgGoalsScored) ? away.avgGoalsScored : 1.35;
  const aConceded = Number.isFinite(away.avgGoalsConceded) ? away.avgGoalsConceded : 1.3;

  const baseHome = (hScored + aConceded) / 2;
  const baseAway = (aScored + hConceded) / 2;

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

  // When an admin publishes custom odds, calibrate Poisson scoring rates to align all 19 markets coherently
  if (
    fixture.customOdds &&
    typeof fixture.customOdds.home === 'number' &&
    fixture.customOdds.home > 1.01 &&
    typeof fixture.customOdds.draw === 'number' &&
    fixture.customOdds.draw > 1.01 &&
    typeof fixture.customOdds.away === 'number' &&
    fixture.customOdds.away > 1.01
  ) {
    const invH = 1 / fixture.customOdds.home;
    const invD = 1 / fixture.customOdds.draw;
    const invA = 1 / fixture.customOdds.away;
    const invSum = invH + invD + invA || 1;
    const pH = invH / invSum;
    const pD = invD / invSum;
    const pA = invA / invSum;

    let totalGoals = 2.65;
    if (
      typeof fixture.customOdds.over25 === 'number' &&
      fixture.customOdds.over25 > 1.01 &&
      typeof fixture.customOdds.under25 === 'number' &&
      fixture.customOdds.under25 > 1.01
    ) {
      const invO = 1 / fixture.customOdds.over25;
      const invU = 1 / fixture.customOdds.under25;
      const pOver25 = invO / (invO + invU);
      totalGoals = clamp(1.55 + pOver25 * 2.35, 1.65, 3.9);
    }
    const homeShare = clamp(pH + 0.5 * pD, 0.18, 0.82);
    lambdaHome = clamp(totalGoals * homeShare, 0.4, 3.6);
    lambdaAway = clamp(totalGoals * (1 - homeShare), 0.35, 3.2);
  }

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
  const oddGoalsProb = matrix.filter((x) => (x.h + x.a) % 2 === 1).reduce((s, x) => s + x.p, 0);
  const homeOver15 = matrix.filter((x) => x.h > 1.5).reduce((s, x) => s + x.p, 0);
  const awayOver15 = matrix.filter((x) => x.a > 1.5).reduce((s, x) => s + x.p, 0);

  // First-half Poisson matrix (~44% of full-match scoring intensity)
  const lh1 = lambdaHome * 0.44;
  const la1 = lambdaAway * 0.44;
  let fhHome = 0;
  let fhDraw = 0;
  let fhAway = 0;
  let fhOver05 = 0;
  let fhOver15 = 0;
  const fhScoreMatrix: Array<{ h: number; a: number; p: number }> = [];
  for (let h = 0; h <= 4; h += 1) {
    const ph1 = poissonPmf(lh1, h);
    for (let a = 0; a <= 4; a += 1) {
      const p1 = ph1 * poissonPmf(la1, a);
      const totalH = isLive && fixture.minute < 45 ? curH + h : h;
      const totalA = isLive && fixture.minute < 45 ? curA + a : a;
      fhScoreMatrix.push({ h: totalH, a: totalA, p: p1 });
      if (totalH > totalA) fhHome += p1;
      else if (totalH === totalA) fhDraw += p1;
      else fhAway += p1;
      if (totalH + totalA > 0.5) fhOver05 += p1;
      if (totalH + totalA > 1.5) fhOver15 += p1;
    }
  }
  const fhTotal = fhHome + fhDraw + fhAway || 1;
  const nFhHome = fhHome / fhTotal;
  const nFhDraw = fhDraw / fhTotal;
  const nFhAway = fhAway / fhTotal;

  // Second-half conditional distribution (~56% of full-match scoring intensity)
  const lh2 = lambdaHome * 0.56;
  const la2 = lambdaAway * 0.56;
  const shMatrix: Array<{ h: number; a: number; p: number }> = [];
  let shHome = 0;
  let shDraw = 0;
  let shAway = 0;
  let shOver05 = 0;
  let shOver15 = 0;
  for (let h = 0; h <= 4; h += 1) {
    const ph2 = poissonPmf(lh2, h);
    for (let a = 0; a <= 4; a += 1) {
      const p2 = ph2 * poissonPmf(la2, a);
      shMatrix.push({ h, a, p: p2 });
      if (h > a) shHome += p2;
      else if (h === a) shDraw += p2;
      else shAway += p2;
      if (h + a > 0.5) shOver05 += p2;
      if (h + a > 1.5) shOver15 += p2;
    }
  }
  const shTotal = shHome + shDraw + shAway || 1;
  const nShHome = shHome / shTotal;
  const nShDraw = shDraw / shTotal;
  const nShAway = shAway / shTotal;

  // Halftime / Fulltime & Highest Scoring Half joint probabilities
  const htFtProbs: Record<string, number> = {
    '1/1': 0,
    '1/X': 0,
    '1/2': 0,
    'X/1': 0,
    'X/X': 0,
    'X/2': 0,
    '2/1': 0,
    '2/X': 0,
    '2/2': 0,
  };
  let highFirstHalf = 0;
  let highEqualHalf = 0;
  let highSecondHalf = 0;
  for (let h1 = 0; h1 <= 3; h1 += 1) {
    const ph1 = poissonPmf(lh1, h1);
    for (let a1 = 0; a1 <= 3; a1 += 1) {
      const p1 = ph1 * poissonPmf(la1, a1);
      const htCode = h1 > a1 ? '1' : h1 === a1 ? 'X' : '2';
      const g1 = h1 + a1;
      for (const sh of shMatrix) {
        const joint = p1 * sh.p;
        const ftH = h1 + sh.h;
        const ftA = a1 + sh.a;
        const ftCode = ftH > ftA ? '1' : ftH === ftA ? 'X' : '2';
        htFtProbs[`${htCode}/${ftCode}`] += joint;
        const g2 = sh.h + sh.a;
        if (g1 > g2) highFirstHalf += joint;
        else if (g1 === g2) highEqualHalf += joint;
        else highSecondHalf += joint;
      }
    }
  }
  const highHalfSum = highFirstHalf + highEqualHalf + highSecondHalf || 1;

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

  const dnbDenom = Math.max(nHome + nAway, 0.04);
  pushMarket('DRAW_NO_BET', [
    { selectionKey: 'HOME', selectionLabel: `${home.shortName} (DNB)`, prob: clamp(nHome / dnbDenom, 0.05, 0.95) },
    { selectionKey: 'AWAY', selectionLabel: `${away.shortName} (DNB)`, prob: clamp(nAway / dnbDenom, 0.05, 0.95) },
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

  const pO35 = clamp(overProb(3.5), 0.02, 0.94);
  pushMarket('OU_3_5', [
    { selectionKey: 'OVER', selectionLabel: 'Over 3.5', prob: pO35 },
    { selectionKey: 'UNDER', selectionLabel: 'Under 3.5', prob: 1 - pO35 },
  ]);

  const pO45 = clamp(overProb(4.5), 0.02, 0.92);
  pushMarket('OU_4_5', [
    { selectionKey: 'OVER', selectionLabel: 'Over 4.5', prob: pO45 },
    { selectionKey: 'UNDER', selectionLabel: 'Under 4.5', prob: 1 - pO45 },
  ]);

  const pBtts = clamp(bttsYes, 0.02, 0.95);
  pushMarket('BTTS', [
    { selectionKey: 'YES', selectionLabel: 'Yes (GG)', prob: pBtts },
    { selectionKey: 'NO', selectionLabel: 'No (NG)', prob: 1 - pBtts },
  ]);

  const homeAndBtts = matrix.filter((x) => x.h > x.a && x.h > 0 && x.a > 0).reduce((s, x) => s + x.p, 0);
  const drawAndBtts = matrix.filter((x) => x.h === x.a && x.h > 0 && x.a > 0).reduce((s, x) => s + x.p, 0);
  const awayAndBtts = matrix.filter((x) => x.h < x.a && x.h > 0 && x.a > 0).reduce((s, x) => s + x.p, 0);
  const homeAndNg = matrix.filter((x) => x.h > x.a && (x.h === 0 || x.a === 0)).reduce((s, x) => s + x.p, 0);
  const drawAndNg = matrix.filter((x) => x.h === x.a && x.h === 0 && x.a === 0).reduce((s, x) => s + x.p, 0);
  const awayAndNg = matrix.filter((x) => x.h < x.a && (x.h === 0 || x.a === 0)).reduce((s, x) => s + x.p, 0);
  pushMarket('BTTS_AND_WIN', [
    { selectionKey: 'HOME_YES', selectionLabel: `${home.shortName} & GG`, prob: clamp(homeAndBtts, 0.015, 0.7) },
    { selectionKey: 'DRAW_YES', selectionLabel: 'Draw & GG', prob: clamp(drawAndBtts, 0.015, 0.5) },
    { selectionKey: 'AWAY_YES', selectionLabel: `${away.shortName} & GG`, prob: clamp(awayAndBtts, 0.015, 0.7) },
    { selectionKey: 'HOME_NO', selectionLabel: `${home.shortName} & NG`, prob: clamp(homeAndNg, 0.015, 0.7) },
    { selectionKey: 'DRAW_NO', selectionLabel: 'Draw & NG (0-0)', prob: clamp(drawAndNg, 0.015, 0.45) },
    { selectionKey: 'AWAY_NO', selectionLabel: `${away.shortName} & NG`, prob: clamp(awayAndNg, 0.015, 0.7) },
  ]);

  pushMarket('DOUBLE_CHANCE_AND_BTTS', [
    { selectionKey: '1X_YES', selectionLabel: '1X & GG', prob: clamp(homeAndBtts + drawAndBtts, 0.02, 0.85) },
    { selectionKey: '1X_NO', selectionLabel: '1X & NG', prob: clamp(homeAndNg + drawAndNg, 0.02, 0.85) },
    { selectionKey: 'X2_YES', selectionLabel: 'X2 & GG', prob: clamp(awayAndBtts + drawAndBtts, 0.02, 0.85) },
    { selectionKey: 'X2_NO', selectionLabel: 'X2 & NG', prob: clamp(awayAndNg + drawAndNg, 0.02, 0.85) },
    { selectionKey: '12_YES', selectionLabel: '12 & GG', prob: clamp(homeAndBtts + awayAndBtts, 0.02, 0.85) },
    { selectionKey: '12_NO', selectionLabel: '12 & NG', prob: clamp(homeAndNg + awayAndNg, 0.02, 0.85) },
  ]);

  const pOdd = clamp(oddGoalsProb, 0.25, 0.75);
  pushMarket('ODD_EVEN', [
    { selectionKey: 'ODD', selectionLabel: 'Odd Goals', prob: pOdd },
    { selectionKey: 'EVEN', selectionLabel: 'Even Goals', prob: 1 - pOdd },
  ]);

  const exactGoalProb = (n: number) =>
    matrix.filter((x) => (n >= 5 ? x.h + x.a >= 5 : x.h + x.a === n)).reduce((s, x) => s + x.p, 0);
  pushMarket('EXACT_GOALS', [
    { selectionKey: '0', selectionLabel: '0 Goals', prob: clamp(exactGoalProb(0), 0.015, 0.45) },
    { selectionKey: '1', selectionLabel: '1 Goal', prob: clamp(exactGoalProb(1), 0.02, 0.45) },
    { selectionKey: '2', selectionLabel: '2 Goals', prob: clamp(exactGoalProb(2), 0.03, 0.45) },
    { selectionKey: '3', selectionLabel: '3 Goals', prob: clamp(exactGoalProb(3), 0.025, 0.45) },
    { selectionKey: '4', selectionLabel: '4 Goals', prob: clamp(exactGoalProb(4), 0.02, 0.4) },
    { selectionKey: '5+', selectionLabel: '5+ Goals', prob: clamp(exactGoalProb(5), 0.015, 0.45) },
  ]);

  const homeWinToNil = matrix.filter((x) => x.h > 0 && x.a === 0).reduce((s, x) => s + x.p, 0);
  const awayWinToNil = matrix.filter((x) => x.a > 0 && x.h === 0).reduce((s, x) => s + x.p, 0);
  const eitherWinToNil = clamp(homeWinToNil + awayWinToNil, 0.04, 0.92);
  pushMarket('WIN_TO_NIL', [
    { selectionKey: 'HOME', selectionLabel: `${home.shortName} Win to Nil`, prob: clamp(homeWinToNil, 0.02, 0.72) },
    { selectionKey: 'AWAY', selectionLabel: `${away.shortName} Win to Nil`, prob: clamp(awayWinToNil, 0.02, 0.72) },
    { selectionKey: 'NEITHER', selectionLabel: 'Neither Win to Nil', prob: clamp(1 - eitherWinToNil, 0.08, 0.92) },
  ]);

  const homeCleanSheet = clamp(matrix.filter((x) => x.a === 0).reduce((s, x) => s + x.p, 0), 0.04, 0.92);
  pushMarket('CLEAN_SHEET_HOME', [
    { selectionKey: 'YES', selectionLabel: `${home.shortName} CS Yes`, prob: homeCleanSheet },
    { selectionKey: 'NO', selectionLabel: `${home.shortName} CS No`, prob: 1 - homeCleanSheet },
  ]);

  const awayCleanSheet = clamp(matrix.filter((x) => x.h === 0).reduce((s, x) => s + x.p, 0), 0.04, 0.92);
  pushMarket('CLEAN_SHEET_AWAY', [
    { selectionKey: 'YES', selectionLabel: `${away.shortName} CS Yes`, prob: awayCleanSheet },
    { selectionKey: 'NO', selectionLabel: `${away.shortName} CS No`, prob: 1 - awayCleanSheet },
  ]);

  // First-half markets stay open pre-match and during 1st half (before minute 44)
  if (!isLive || fixture.minute < 44) {
    pushMarket('FIRST_HALF_1X2', [
      { selectionKey: 'HOME', selectionLabel: `1H · ${home.shortName}`, prob: clamp(nFhHome, 0.04, 0.85) },
      { selectionKey: 'DRAW', selectionLabel: '1H · Draw', prob: clamp(nFhDraw, 0.06, 0.85) },
      { selectionKey: 'AWAY', selectionLabel: `1H · ${away.shortName}`, prob: clamp(nFhAway, 0.04, 0.85) },
    ]);

    const pFh05 = clamp(fhOver05, 0.04, 0.94);
    pushMarket('FIRST_HALF_OU_0_5', [
      { selectionKey: 'OVER', selectionLabel: '1H Over 0.5', prob: pFh05 },
      { selectionKey: 'UNDER', selectionLabel: '1H Under 0.5', prob: 1 - pFh05 },
    ]);

    const pFh15 = clamp(fhOver15, 0.03, 0.92);
    pushMarket('FIRST_HALF_OU_1_5', [
      { selectionKey: 'OVER', selectionLabel: '1H Over 1.5', prob: pFh15 },
      { selectionKey: 'UNDER', selectionLabel: '1H Under 1.5', prob: 1 - pFh15 },
    ]);

    const fhScorePairs = [
      [0, 0],
      [1, 0],
      [2, 0],
      [1, 1],
      [0, 1],
      [0, 2],
      [2, 1],
      [1, 2],
      [2, 2],
    ];
    const fhScoreRaw = fhScorePairs.map(([h, a]) => {
      const targetH = isLive && fixture.minute < 45 ? Math.max(h, curH) : h;
      const targetA = isLive && fixture.minute < 45 ? Math.max(a, curA) : a;
      const p = fhScoreMatrix.find((m) => m.h === targetH && m.a === targetA)?.p ?? 0.015;
      return {
        selectionKey: `${targetH}-${targetA}`,
        selectionLabel: `1H ${targetH} - ${targetA}`,
        prob: clamp(p, 0.01, 0.55),
      };
    });
    const dedupedFhScores = Array.from(
      new Map(fhScoreRaw.map((item) => [item.selectionKey, item])).values()
    );
    pushMarket('FIRST_HALF_CORRECT_SCORE', dedupedFhScores);
  }

  pushMarket('SECOND_HALF_1X2', [
    { selectionKey: 'HOME', selectionLabel: `2H · ${home.shortName}`, prob: clamp(nShHome, 0.04, 0.85) },
    { selectionKey: 'DRAW', selectionLabel: '2H · Draw', prob: clamp(nShDraw, 0.06, 0.85) },
    { selectionKey: 'AWAY', selectionLabel: `2H · ${away.shortName}`, prob: clamp(nShAway, 0.04, 0.85) },
  ]);

  const pSh05 = clamp(shOver05, 0.04, 0.95);
  pushMarket('SECOND_HALF_OU_0_5', [
    { selectionKey: 'OVER', selectionLabel: '2H Over 0.5', prob: pSh05 },
    { selectionKey: 'UNDER', selectionLabel: '2H Under 0.5', prob: 1 - pSh05 },
  ]);

  const pSh15 = clamp(shOver15, 0.03, 0.92);
  pushMarket('SECOND_HALF_OU_1_5', [
    { selectionKey: 'OVER', selectionLabel: '2H Over 1.5', prob: pSh15 },
    { selectionKey: 'UNDER', selectionLabel: '2H Under 1.5', prob: 1 - pSh15 },
  ]);

  pushMarket('HIGHEST_SCORING_HALF', [
    { selectionKey: 'FIRST', selectionLabel: '1st Half', prob: clamp(highFirstHalf / highHalfSum, 0.08, 0.72) },
    { selectionKey: 'EQUAL', selectionLabel: 'Equal', prob: clamp(highEqualHalf / highHalfSum, 0.08, 0.55) },
    { selectionKey: 'SECOND', selectionLabel: '2nd Half', prob: clamp(highSecondHalf / highHalfSum, 0.12, 0.78) },
  ]);

  pushMarket('HT_FT', [
    { selectionKey: '1/1', selectionLabel: `${home.shortName}/${home.shortName}`, prob: clamp(htFtProbs['1/1'], 0.015, 0.65) },
    { selectionKey: '1/X', selectionLabel: `${home.shortName}/Draw`, prob: clamp(htFtProbs['1/X'], 0.01, 0.3) },
    { selectionKey: '1/2', selectionLabel: `${home.shortName}/${away.shortName}`, prob: clamp(htFtProbs['1/2'], 0.008, 0.25) },
    { selectionKey: 'X/1', selectionLabel: `Draw/${home.shortName}`, prob: clamp(htFtProbs['X/1'], 0.015, 0.45) },
    { selectionKey: 'X/X', selectionLabel: 'Draw/Draw', prob: clamp(htFtProbs['X/X'], 0.015, 0.45) },
    { selectionKey: 'X/2', selectionLabel: `Draw/${away.shortName}`, prob: clamp(htFtProbs['X/2'], 0.015, 0.45) },
    { selectionKey: '2/1', selectionLabel: `${away.shortName}/${home.shortName}`, prob: clamp(htFtProbs['2/1'], 0.008, 0.25) },
    { selectionKey: '2/X', selectionLabel: `${away.shortName}/Draw`, prob: clamp(htFtProbs['2/X'], 0.01, 0.3) },
    { selectionKey: '2/2', selectionLabel: `${away.shortName}/${away.shortName}`, prob: clamp(htFtProbs['2/2'], 0.015, 0.65) },
  ]);

  const pHomeO15 = clamp(homeOver15, 0.03, 0.94);
  pushMarket('HOME_TEAM_OU_1_5', [
    { selectionKey: 'OVER', selectionLabel: `${home.shortName} Over 1.5`, prob: pHomeO15 },
    { selectionKey: 'UNDER', selectionLabel: `${home.shortName} Under 1.5`, prob: 1 - pHomeO15 },
  ]);

  const pAwayO15 = clamp(awayOver15, 0.03, 0.94);
  pushMarket('AWAY_TEAM_OU_1_5', [
    { selectionKey: 'OVER', selectionLabel: `${away.shortName} Over 1.5`, prob: pAwayO15 },
    { selectionKey: 'UNDER', selectionLabel: `${away.shortName} Under 1.5`, prob: 1 - pAwayO15 },
  ]);

  const ahHomeMinus15 = matrix.filter((x) => x.h - 1.5 > x.a).reduce((s, x) => s + x.p, 0);
  const ahHomeMinus05 = matrix.filter((x) => x.h - 0.5 > x.a).reduce((s, x) => s + x.p, 0);
  const ahHomePlus05 = matrix.filter((x) => x.h + 0.5 > x.a).reduce((s, x) => s + x.p, 0);
  const ahHomePlus15 = matrix.filter((x) => x.h + 1.5 > x.a).reduce((s, x) => s + x.p, 0);
  const ahAwayPlus05 = 1 - ahHomeMinus05;
  const ahAwayPlus15 = 1 - ahHomeMinus15;
  const ahAwayMinus05 = 1 - ahHomePlus05;
  const ahAwayMinus15 = 1 - ahHomePlus15;

  pushMarket('ASIAN_HANDICAP', [
    { selectionKey: 'H-1.5', selectionLabel: `${home.shortName} -1.5`, prob: clamp(ahHomeMinus15, 0.03, 0.95) },
    { selectionKey: 'A+1.5', selectionLabel: `${away.shortName} +1.5`, prob: clamp(ahAwayPlus15, 0.05, 0.97) },
    { selectionKey: 'H-0.5', selectionLabel: `${home.shortName} -0.5`, prob: clamp(ahHomeMinus05, 0.04, 0.95) },
    { selectionKey: 'A+0.5', selectionLabel: `${away.shortName} +0.5`, prob: clamp(ahAwayPlus05, 0.05, 0.96) },
    { selectionKey: 'H+0.5', selectionLabel: `${home.shortName} +0.5`, prob: clamp(ahHomePlus05, 0.05, 0.96) },
    { selectionKey: 'A-0.5', selectionLabel: `${away.shortName} -0.5`, prob: clamp(ahAwayMinus05, 0.04, 0.95) },
    { selectionKey: 'H+1.5', selectionLabel: `${home.shortName} +1.5`, prob: clamp(ahHomePlus15, 0.05, 0.97) },
    { selectionKey: 'A-1.5', selectionLabel: `${away.shortName} -1.5`, prob: clamp(ahAwayMinus15, 0.03, 0.95) },
  ]);

  const baseScorePairs: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 0],
    [4, 0],
    [5, 0],
    [1, 1],
    [2, 1],
    [3, 1],
    [4, 1],
    [2, 2],
    [3, 2],
    [4, 2],
    [3, 3],
    [4, 3],
    [4, 4],
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [0, 5],
    [1, 2],
    [1, 3],
    [1, 4],
    [2, 3],
    [2, 4],
    [3, 4],
  ];
  const scoreRaw = baseScorePairs.map(([h, a]) => {
    const targetH = Math.max(h, curH);
    const targetA = Math.max(a, curA);
    const p =
      matrix.find((m) => m.h === targetH && m.a === targetA)?.p ?? 0.008;
    return {
      selectionKey: `${targetH}-${targetA}`,
      selectionLabel: `${targetH} - ${targetA}`,
      prob: clamp(p, 0.005, 0.45),
    };
  });
  // Also guarantee live next-goal scorelines if a live game already exceeds 4 goals
  if (isLive && (curH >= 3 || curA >= 3)) {
    for (let dh = 0; dh <= 2; dh += 1) {
      for (let da = 0; da <= 2; da += 1) {
        const targetH = curH + dh;
        const targetA = curA + da;
        const p = matrix.find((m) => m.h === targetH && m.a === targetA)?.p ?? 0.01;
        scoreRaw.push({
          selectionKey: `${targetH}-${targetA}`,
          selectionLabel: `${targetH} - ${targetA}`,
          prob: clamp(p, 0.005, 0.45),
        });
      }
    }
  }
  const dedupedScores = Array.from(
    new Map(scoreRaw.map((item) => [item.selectionKey, item])).values()
  );
  pushMarket('CORRECT_SCORE', dedupedScores);

  return { expectedGoals: expected, markets };
}
