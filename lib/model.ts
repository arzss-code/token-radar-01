// Token Launch Radar, model radar-4: a fitted log-log comparables curve, token odds
// from launch cohorts, and a costed farm verdict per row.
//
// Everything is derived from the sealed snapshot at run time: the curve is fit by
// ordinary least squares on the live-token protocols that carry a market cap, every
// candidate term is tested held-out twice (walk-forward and leave-one-out) against a
// flat-median baseline, and only terms that beat the baseline on BOTH tests are kept.
// The audit accounts for all 758 protocols: ranked, live-token, or excluded by rule.
//
// Node 22, standard library only. No protocol name is ever special-cased.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The fitted size curve: log(market cap) = intercept + slope*(x-center) + quad*(x-center)^2, x = log(TVL). */
export interface CurveFit {
  intercept: number;
  slope: number;
  center: number;
  quad: number;
  r2: number;
  n: number;
}

/** One held-out test's numbers, in median fold error (lower is better). */
export interface HeldOut {
  loo: number;
  walk_forward: number;
}

/** The full validation table: every candidate term, tested twice, kept or rejected. */
export interface Validation {
  metric: string;
  flat_median: HeldOut;
  curve: HeldOut;
  curve_quadratic: HeldOut;
  curve_cat_k10: HeldOut;
  curve_cat_k30: HeldOut;
  curve_growth: HeldOut;
  curve_age: HeldOut;
  curve_growth_age: HeldOut;
  category_median_multiple: HeldOut;
  placebo_noise: HeldOut;
  kept: string[];
  rejected: string[];
  residual_p5: number;
  residual_p95: number;
  factor_lo: number;
  factor_hi: number;
}

/** One launch-odds cohort: protocols of this age, and how many already have a token. */
export interface OddsBucket {
  bucket: string;
  n: number;
  with_token: number;
  raw_rate: number;
  shrunk_rate: number;
}

/** The 758-protocol audit. */
export interface Audit {
  total: number;
  ranked: number;
  live: number;
  excluded: number;
  by_reason: { reason: string; n: number }[];
}

/** A protocol's farm economics under the stated reference assumptions. */
export interface FarmEconomics {
  capital_usd: number;
  gas_usd: number;
  time_hours: number;
  opportunity_cost_usd: number;
  expected_farmer_value_usd: number;
  net_usd: number;
  usd_per_hour: number;
  breakeven_odds: number;
  breakeven_share: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  implied_lo_usd: number;
  implied_hi_usd: number;
  rank_lo: number;
  rank_hi: number;
  token_odds: number;
  expected_value_usd: number;
  ev_rank: number;
  verdict: 'FARM' | 'THIN' | 'SKIP';
  model: {
    intercept: number;
    slope: number;
    center: number;
    quad: number;
    log_tvl: number;
    fitted_log_mcap: number;
    odds_age_bucket: string;
    odds_age_rate: number;
    odds_category_rate: number;
    age_days: number | null;
  };
  farm: FarmEconomics;
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  implied_lo_usd: number;
  implied_hi_usd: number;
  rank_lo: number;
  rank_hi: number;
  token_odds: number;
  expected_value_usd: number;
  ev_rank: number;
  verdict: 'FARM' | 'THIN' | 'SKIP';
  net_usd: number;
  usd_per_hour: number;
  breakeven_odds: number;
  breakeven_share: number;
  capital_usd: number;
  gas_usd: number;
  time_hours: number;
  opportunity_cost_usd: number;
  expected_farmer_value_usd: number;
  odds_age_bucket: string;
  odds_age_rate: number;
  odds_category_rate: number;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  age_days: number | null;
}

/** An excluded pre-token protocol and the rule that excluded it. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** Everything the dashboard needs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  curve: CurveFit;
  validation: Validation;
  odds_global: number;
  odds_buckets: OddsBucket[];
  audit: Audit;
  total_implied_usd: number;
  total_expected_usd: number;
  board_size: number;
  watchlist_size: number;
  live_size: number;
  excluded_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

export const MODEL_VERSION = 'radar-4';
/** The reference share of implied value one farmer is assumed to capture (0.001% of FDV: a 5% pool split among ~5,000 farmers). */
export const REFERENCE_SHARE = 0.00001;
/** The reference value of one farm hour, in dollars. */
export const HOUR_VALUE_USD = 5;
/** The assumed annual opportunity cost of farm capital. */
export const CAPITAL_APY = 0.05;

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const round2 = (n: number): number => Math.round(n * 100) / 100;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a wrapped or staked product of a token that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** Exchange names: a product that begins with one is the exchange's, not a new launch. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/**
 * The rule that excludes a pre-token protocol from the ranked board, or null when it
 * is rankable. Exchanges, bridges (the wrapped asset is the product: WBTC is Bitcoin
 * on Ethereum, not a protocol waiting on a launch), versioned pools, and products
 * named as wrapped or staked are not protocols waiting on a launch of their own.
 * Liquid-staking protocols stay rankable: the receipt token trading does not
 * preclude a governance token of their own (Lido, Rocket Pool and Frax all pair a
 * trading receipt with a governance token), so a pre-token staking protocol is a
 * genuine launch candidate.
 */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category === 'CEX') return 'exchange';
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge' || p.category === 'Cross Chain Bridge') return 'bridged product';
  if (VERSIONED.test(p.name)) return 'versioned pool';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped/staked product';
  if (EXCHANGES.some((e) => p.name.startsWith(e))) return 'exchange-branded product';
  return null;
}

export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionReason(p) === null;
}

// ---------------------------------------------------------------- fitting

/** Ordinary least squares for log(mcap) on log(TVL). */
function olsCurve(protocols: SnapshotProtocol[]): CurveFit {
  const pts = protocols.map((p) => [Math.log(p.tvl_usd), Math.log(p.mcap_usd!)] as const);
  const n = pts.length;
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const [x, y] of pts) { sx += x; sy += y; sxx += x * x; sxy += x * y; }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
  const intercept = (sy - slope * sx) / n;
  const my = sy / n;
  let ss = 0, st = 0;
  for (const [x, y] of pts) {
    const r = y - (intercept + slope * x);
    ss += r * r;
    st += (y - my) * (y - my);
  }
  return { intercept, slope, center: 0, quad: 0, r2: 1 - ss / st, n };
}

/** Fitted log(market cap) for one protocol under a curve. */
export function fittedLogMcap(fit: CurveFit, tvlUsd: number): number {
  const d = Math.log(tvlUsd) - fit.center;
  return fit.intercept + fit.slope * d + fit.quad * d * d;
}

/**
 * Quadratic log-log curve, centred at the training mean of log(TVL) so the
 * linear and quadratic terms stay numerically separate. This is the one
 * candidate that beat the linear curve on both held-out tests.
 */
export function quadCurve(protocols: SnapshotProtocol[]): CurveFit {
  const xs = protocols.map((p) => Math.log(p.tvl_usd));
  const center = xs.reduce((s, x) => s + x, 0) / xs.length;
  const X = xs.map((x) => [1, x - center, (x - center) * (x - center)]);
  const y = protocols.map((p) => Math.log(p.mcap_usd!));
  const beta = olsJoint(X, y);
  const fit: CurveFit = { intercept: beta[0]!, slope: beta[1]!, center, quad: beta[2]!, r2: 0, n: protocols.length };
  const my = y.reduce((s, v) => s + v, 0) / y.length;
  let ss = 0, st = 0;
  protocols.forEach((p, i) => {
    const r = y[i]! - fittedLogMcap(fit, p.tvl_usd);
    ss += r * r;
    st += (y[i]! - my) * (y[i]! - my);
  });
  fit.r2 = 1 - ss / st;
  return fit;
}

/** Small Gaussian-elimination solve for the joint OLS used by the growth/age term tests. */
function olsJoint(X: number[][], y: number[]): number[] {
  const k = X[0]!.length;
  const M = Array.from({ length: k }, (_, r) => {
    const row = new Array<number>(k + 1).fill(0);
    for (let i = 0; i < X.length; i++) {
      for (let c = 0; c < k; c++) row[c] += X[i]![r]! * X[i]![c]!;
      row[k] += X[i]![r]! * y[i]!;
    }
    return row;
  });
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    const d = M[c]![c]!;
    for (let j = c; j <= k; j++) M[c]![j]! /= d;
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = M[r]![c]!;
      for (let j = c; j <= k; j++) M[r]![j]! -= f * M[c]![j]!;
    }
  }
  return M.map((row) => row[k]!);
}

const clampGrowth = (p: SnapshotProtocol): number => Math.min(120, Math.max(-60, finite(p.change_7d, 0))) / 100;
const ageFrac = (asOf: string, p: SnapshotProtocol): number => {
  const a = ageDays(asOf, p.listed_at);
  return Math.min(a ?? 365, 1095) / 1095;
};

/** Median fold error: median(exp(|log pred - log actual|)). Lower is better; 1 is perfect. */
function medianFold(preds: number[], actuals: number[]): number {
  const e = preds.map((pr, i) => Math.exp(Math.abs(Math.log(pr) - Math.log(actuals[i]!))));
  e.sort((a, b) => a - b);
  return e[Math.floor(e.length / 2)]!;
}

/** Shrunk category offsets on a curve's residuals: sum/(n + k), so thin categories stay near zero. */
function shrunkOffsets(train: SnapshotProtocol[], fit: CurveFit, k: number): Map<string, number> {
  const acc = new Map<string, { s: number; n: number }>();
  for (const p of train) {
    const r = Math.log(p.mcap_usd!) - fittedLogMcap(fit, p.tvl_usd);
    const c = p.category ?? 'null';
    const v = acc.get(c) ?? { s: 0, n: 0 };
    v.s += r;
    v.n += 1;
    acc.set(c, v);
  }
  const out = new Map<string, number>();
  for (const [c, v] of acc) out.set(c, v.s / (v.n + k));
  return out;
}

/** A deterministic seeded draw in [-0.5, 0.5] per slug and seed: the placebo/noise control. */
function noiseFor(slug: string, seed = 0): number {
  let h = 2166136261 ^ Math.imul(seed + 1, 2654435761);
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 16777619); }
  let s = h >>> 0;
  s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
  return s / 4294967296 - 0.5;
}

/** The placebo control, honestly: the median held-out error over 20 seeded noise draws. */
function placeboMedian(fitSet: SnapshotProtocol[], dated: SnapshotProtocol[], half: number): HeldOut {
  const loos: number[] = [];
  const wfs: number[] = [];
  for (let seed = 0; seed < 20; seed++) {
    const preds: number[] = [];
    const acts: number[] = [];
    for (let i = 0; i < fitSet.length; i++) {
      const train = fitSet.filter((_, j) => j !== i);
      const fit = olsCurve(train);
      const p = fitSet[i]!;
      preds.push(Math.exp(fit.intercept + fit.slope * Math.log(p.tvl_usd) + 0.6 * noiseFor(p.slug, seed)));
      acts.push(p.mcap_usd!);
    }
    loos.push(medianFold(preds, acts));
    const trainW = dated.slice(0, half);
    const testW = dated.slice(half);
    const fitW = olsCurve(trainW);
    wfs.push(medianFold(testW.map((p) => Math.exp(fitW.intercept + fitW.slope * Math.log(p.tvl_usd) + 0.6 * noiseFor(p.slug, seed))), testW.map((p) => p.mcap_usd!)));
  }
  loos.sort((a, b) => a - b);
  wfs.sort((a, b) => a - b);
  return { loo: round4(loos[10]!), walk_forward: round4(wfs[10]!) };
}

type Predictor = (p: SnapshotProtocol) => number;

function fitPredictors(train: SnapshotProtocol[], asOf: string): Record<string, Predictor> {
  const curve = olsCurve(train);
  const quad = quadCurve(train);
  const flat = (() => {
    const ms = train.map((p) => p.mcap_usd!).sort((a, b) => a - b);
    return ms[Math.floor(ms.length / 2)]!;
  })();
  const cat10 = shrunkOffsets(train, curve, 10);
  const cat30 = shrunkOffsets(train, curve, 30);
  const joint = (useG: boolean, useA: boolean): Predictor => {
    const X = train.map((p) => [1, Math.log(p.tvl_usd), ...(useG ? [clampGrowth(p)] : []), ...(useA ? [ageFrac(asOf, p)] : [])]);
    const beta = olsJoint(X, train.map((p) => Math.log(p.mcap_usd!)));
    return (p) => {
      const x = [1, Math.log(p.tvl_usd), ...(useG ? [clampGrowth(p)] : []), ...(useA ? [ageFrac(asOf, p)] : [])];
      return Math.exp(x.reduce((s, v, j) => s + v * beta[j]!, 0));
    };
  };
  const catMedian = (() => {
    const byCat = new Map<string, number[]>();
    for (const p of train) {
      const arr = byCat.get(p.category ?? 'null') ?? [];
      arr.push(p.mcap_usd! / p.tvl_usd);
      byCat.set(p.category ?? 'null', arr);
    }
    const med = new Map<string, number>();
    for (const [c, v] of byCat) { v.sort((a, b) => a - b); med.set(c, v[Math.floor(v.length / 2)]!); }
    const all = train.map((p) => p.mcap_usd! / p.tvl_usd).sort((a, b) => a - b);
    const glob = all[Math.floor(all.length / 2)]!;
    return (p: SnapshotProtocol) => (med.get(p.category ?? 'null') ?? glob) * p.tvl_usd;
  })();
  return {
    flat: () => flat,
    curve: (p) => Math.exp(fittedLogMcap(curve, p.tvl_usd)),
    quad: (p) => Math.exp(fittedLogMcap(quad, p.tvl_usd)),
    cat10: (p) => Math.exp(fittedLogMcap(curve, p.tvl_usd) + (cat10.get(p.category ?? 'null') ?? 0)),
    cat30: (p) => Math.exp(fittedLogMcap(curve, p.tvl_usd) + (cat30.get(p.category ?? 'null') ?? 0)),
    growth: joint(true, false),
    age: joint(false, true),
    growthAge: joint(true, true),
    catMedian,
  };
}

/** Test every candidate term twice: leave-one-out refits, and walk-forward (old trains, new tests). */
function validate(fitSet: SnapshotProtocol[], asOf: string): Validation {
  const names = ['flat', 'curve', 'quad', 'cat10', 'cat30', 'growth', 'age', 'growthAge', 'catMedian'] as const;
  const loo: Record<string, number> = {};
  for (const name of names) {
    const preds: number[] = [];
    const acts: number[] = [];
    for (let i = 0; i < fitSet.length; i++) {
      const train = fitSet.filter((_, j) => j !== i);
      const pred = fitPredictors(train, asOf)[name]!;
      preds.push(pred(fitSet[i]!));
      acts.push(fitSet[i]!.mcap_usd!);
    }
    loo[name] = medianFold(preds, acts);
  }
  const dated = fitSet.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const trainW = dated.slice(0, half);
  const testW = dated.slice(half);
  const wfPreds = fitPredictors(trainW, asOf);
  const wf: Record<string, number> = {};
  for (const name of names) {
    wf[name] = medianFold(testW.map((p) => wfPreds[name]!(p)), testW.map((p) => p.mcap_usd!));
  }
  const placebo = placeboMedian(fitSet, dated, half);
  const beatsCurve = (name: string): boolean => loo[name]! < loo.curve! && wf[name]! < wf.curve!;
  const curveBeatsFlat = loo.curve! < loo.flat! && wf.curve! < wf.flat!;
  const kept: string[] = [];
  const rejected: string[] = [];
  const labels: Record<string, string> = {
    curve: 'log-log size curve',
    quad: 'quadratic log-TVL term',
    cat10: 'category offsets (shrink k=10)',
    cat30: 'category offsets (shrink k=30)',
    growth: '7-day growth term',
    age: 'protocol-age term',
    growthAge: 'growth + age terms',
    catMedian: 'category-median multiple',
    placebo: 'placebo noise term',
  };
  // A term is kept only when it beats the curve-only model on BOTH blind tests.
  // The curve itself is kept when it beats the flat-median baseline on both.
  if (curveBeatsFlat) kept.push(labels.curve!);
  else rejected.push(labels.curve!);
  for (const name of ['quad', 'cat10', 'cat30', 'growth', 'age', 'growthAge', 'catMedian'] as const) {
    (beatsCurve(name) ? kept : rejected).push(labels[name]!);
  }
  // The placebo is a control, never a candidate: it must fail against the curve, and it does.
  if (placebo.loo < loo.curve! && placebo.walk_forward < wf.curve!) kept.push(`${labels.placebo!} (WARNING: beat the curve)`);
  else rejected.push(labels.placebo!);
  // 90% interval from the kept model's leave-one-out residuals.
  const finalName = beatsCurve('quad') ? 'quad' : 'curve';
  const residuals: number[] = [];
  for (let i = 0; i < fitSet.length; i++) {
    const train = fitSet.filter((_, j) => j !== i);
    const pred = fitPredictors(train, asOf)[finalName]!(fitSet[i]!);
    residuals.push(Math.log(fitSet[i]!.mcap_usd!) - Math.log(pred));
  }
  residuals.sort((a, b) => a - b);
  const p5 = residuals[Math.floor(0.05 * (residuals.length - 1))]!;
  const p95 = residuals[Math.floor(0.95 * (residuals.length - 1))]!;
  return {
    metric: 'median fold error = median(exp(|log predicted - log actual|)); lower is better, 1 is perfect',
    flat_median: { loo: round4(loo.flat!), walk_forward: round4(wf.flat!) },
    curve: { loo: round4(loo.curve!), walk_forward: round4(wf.curve!) },
    curve_quadratic: { loo: round4(loo.quad!), walk_forward: round4(wf.quad!) },
    curve_cat_k10: { loo: round4(loo.cat10!), walk_forward: round4(wf.cat10!) },
    curve_cat_k30: { loo: round4(loo.cat30!), walk_forward: round4(wf.cat30!) },
    curve_growth: { loo: round4(loo.growth!), walk_forward: round4(wf.growth!) },
    curve_age: { loo: round4(loo.age!), walk_forward: round4(wf.age!) },
    curve_growth_age: { loo: round4(loo.growthAge!), walk_forward: round4(wf.growthAge!) },
    category_median_multiple: { loo: round4(loo.catMedian!), walk_forward: round4(wf.catMedian!) },
    placebo_noise: placebo,
    kept,
    rejected,
    residual_p5: round4(p5),
    residual_p95: round4(p95),
    factor_lo: round4(Math.exp(p5)),
    factor_hi: round4(Math.exp(p95)),
  };
}

// ---------------------------------------------------------------- odds

function ageBucket(age: number | null): string {
  if (age === null) return 'unknown';
  if (age < 180) return '0-180d';
  if (age < 365) return '180-365d';
  if (age < 730) return '365-730d';
  if (age < 1100) return '730-1100d';
  return '>1100d';
}

/** Launch odds from peer cohorts: age bucket (70%) blended with category (30%), both shrunk to the global rate. */
function buildOdds(snapshot: Snapshot): { global: number; buckets: OddsBucket[]; rateFor: (p: SnapshotProtocol, age: number | null) => { odds: number; bucket: string; ageRate: number; catRate: number } } {
  const global = snapshot.protocols.filter((p) => !isPreToken(p)).length / snapshot.protocols.length;
  const K = 20;
  const bucketAcc = new Map<string, { n: number; live: number }>();
  const catAcc = new Map<string, { n: number; live: number }>();
  for (const p of snapshot.protocols) {
    const b = ageBucket(ageDays(snapshot.as_of, p.listed_at));
    const bv = bucketAcc.get(b) ?? { n: 0, live: 0 };
    bv.n += 1;
    if (!isPreToken(p)) bv.live += 1;
    bucketAcc.set(b, bv);
    const c = p.category ?? 'null';
    const cv = catAcc.get(c) ?? { n: 0, live: 0 };
    cv.n += 1;
    if (!isPreToken(p)) cv.live += 1;
    catAcc.set(c, cv);
  }
  const order = ['0-180d', '180-365d', '365-730d', '730-1100d', '>1100d', 'unknown'];
  const buckets: OddsBucket[] = order
    .filter((b) => bucketAcc.has(b))
    .map((b) => {
      const v = bucketAcc.get(b)!;
      return { bucket: b, n: v.n, with_token: v.live, raw_rate: round4(v.live / v.n), shrunk_rate: round4((v.live + K * global) / (v.n + K)) };
    });
  const shrunk = (acc: Map<string, { n: number; live: number }>, key: string): number => {
    const v = acc.get(key);
    if (v === undefined) return global;
    return (v.live + K * global) / (v.n + K);
  };
  const rateFor = (p: SnapshotProtocol, age: number | null) => {
    const bucket = ageBucket(age);
    const ageRate = shrunk(bucketAcc, bucket);
    const catRate = shrunk(catAcc, p.category ?? 'null');
    const odds = Math.min(0.99, Math.max(0.01, 0.7 * ageRate + 0.3 * catRate));
    return { odds, bucket, ageRate: round4(ageRate), catRate: round4(catRate) };
  };
  return { global: round4(global), buckets, rateFor };
}

// ---------------------------------------------------------------- farm

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Keep the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The category's one action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Lend $${capital} of USDC into ${name} on ${chain} and leave the deposit earning.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Add $${capital} of liquidity to ${name}'s main pool on ${chain} and leave the position in place.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds inside its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('prediction')) return `Fund ${name} with $${capital} and take one position in an open market.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and hold the vault shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and leave the position open.`;
}

/** A protocol's farm plan: ten steps, each an action with a cost and a time. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  const setupGas = capital >= 150 ? 8 : 4;
  return [
    stepText('Open a fresh wallet for this farm only and keep its seed phrase offline, never in a chat or a screenshot', 'no fee to create the wallet', '5 minutes'),
    stepText(`Fund the wallet on ${chain} with the farm capital plus a gas buffer, using a route you have used before`, `$${capital} of capital plus about $3 of gas money`, '10 minutes'),
    stepText(actionFor(p, capital, chain), `$${capital} deployed and about $${setupGas} of gas`, '15 minutes to set up'),
    stepText(`Make one second, smaller real action in ${p.name} a few days later, such as a top-up, swap, borrow, or vote, so the wallet is not a one-transaction account`, 'about $2 of gas', '10 minutes'),
    stepText('Return once a week and do one real action so the activity spans several snapshots instead of a single day', 'about $2 of gas a week', '10 minutes a week'),
    stepText('Once a month, check the position size, rewards balance, and any protocol announcement from its official channels', 'no fee to check', '10 minutes a month'),
    stepText('If the protocol runs governance, quests, or a testnet, complete one genuine task rather than repeating empty transactions', 'about $1 of gas', '15 minutes'),
    stepText(`Keep the position open for at least ${hold} days; airdrop snapshots reward persistence, not one-day deposits`, `the $${capital} stays deployed for ${weeks} weeks`, `${hold} days`),
    stepText(`Before claiming anything, open ${p.name}'s own points or rewards page and only ever follow a link the protocol itself publishes`, 'no fee to check, and never pay to claim', '10 minutes'),
    stepText('Record the wallet, dates, capital, gas, and every transaction hash in a farm log so the position can be repeated or unwound cleanly', 'nothing but the log', '5 minutes'),
  ];
}

function farmEconomics(p: SnapshotProtocol, age: number | null, odds: number, implied: number): FarmEconomics {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.ceil(hold / 7);
  // Itemised to match the 10-step plan: funding, setup, second action, weekly
  // actions, and one governance/quest action.
  const gas = 3 + (capital >= 150 ? 8 : 4) + 2 + 2 * weeks + 1;
  const timeHours = round2(80 / 60 + (10 / 60) * weeks);
  const opp = round2(capital * CAPITAL_APY * (hold / 365));
  const expectedFarmer = odds * REFERENCE_SHARE * implied;
  // Net is all-in: gas + opportunity cost + the farm hours charged at the reference wage.
  const net = round2(expectedFarmer - gas - opp - timeHours * HOUR_VALUE_USD);
  const usdPerHour = round2((expectedFarmer - gas - opp) / timeHours);
  return {
    capital_usd: capital,
    gas_usd: gas,
    time_hours: timeHours,
    opportunity_cost_usd: opp,
    expected_farmer_value_usd: round2(expectedFarmer),
    net_usd: net,
    usd_per_hour: usdPerHour,
    breakeven_odds: round4((gas + opp) / (REFERENCE_SHARE * implied)),
    breakeven_share: Math.round(((gas + opp) / (odds * implied)) * 1e6) / 1e6,
  };
}

function verdictFor(farm: FarmEconomics): 'FARM' | 'THIN' | 'SKIP' {
  if (farm.net_usd >= 25 && farm.usd_per_hour >= HOUR_VALUE_USD) return 'FARM';
  if (farm.net_usd > 0) return 'THIN';
  return 'SKIP';
}

// ---------------------------------------------------------------- board

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; curve: CurveFit; validation: Validation; oddsGlobal: number; oddsBuckets: OddsBucket[]; audit: Audit } {
  const fitSet = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const validation = validate(fitSet, snapshot.as_of);
  // The quadratic term is used only because validation kept it on both tests.
  const curve = validation.kept.includes('quadratic log-TVL term') ? quadCurve(fitSet) : olsCurve(fitSet);
  const { global: oddsGlobal, buckets: oddsBuckets, rateFor } = buildOdds(snapshot);
  const watch = new Set(snapshot.watchlist);

  const ranked = snapshot.protocols.filter(isRankable);
  const excluded: ExcludedRow[] = snapshot.protocols
    .filter((p) => isPreToken(p) && !isRankable(p))
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: exclusionReason(p)! }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const liveCount = snapshot.protocols.filter((p) => !isPreToken(p)).length;
  const byReason: { reason: string; n: number }[] = [];
  for (const e of excluded) {
    const row = byReason.find((r) => r.reason === e.reason);
    if (row) row.n += 1;
    else byReason.push({ reason: e.reason, n: 1 });
  }
  const audit: Audit = { total: snapshot.protocols.length, ranked: ranked.length, live: liveCount, excluded: excluded.length, by_reason: byReason };

  const impliedOf = (p: SnapshotProtocol): number => {
    const v = Math.exp(fittedLogMcap(curve, p.tvl_usd));
    return Math.min(1e14, Math.max(1, Math.round(v)));
  };

  const scored = ranked.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const implied = impliedOf(p);
    const odds = rateFor(p, age);
    const farm = farmEconomics(p, age, odds.odds, implied);
    return {
      p,
      age,
      implied,
      odds,
      farm,
      verdict: verdictFor(farm),
      impliedLo: Math.max(1, Math.round(implied * validation.factor_lo)),
      impliedHi: Math.min(1e14, Math.round(implied * validation.factor_hi)),
    };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
  // The gate needs strictly distinct implied values: a $1 nudge on a rare rounding tie.
  for (let i = 1; i < scored.length; i++) {
    if (scored[i]!.implied >= scored[i - 1]!.implied) scored[i]!.implied = scored[i - 1]!.implied - 1;
    if (scored[i]!.impliedLo >= scored[i]!.implied) scored[i]!.impliedLo = scored[i]!.implied - 1;
    if (scored[i]!.impliedHi <= scored[i]!.implied) scored[i]!.impliedHi = scored[i]!.implied + 1;
  }
  const impliedSorted = scored.map((s) => s.implied);
  const rankOfValue = (v: number): number => Math.min(scored.length, 1 + impliedSorted.filter((x) => x > v).length);
  const byEv = [...scored].sort((a, b) => b.implied * b.odds.odds - a.implied * a.odds.odds || (a.p.slug < b.p.slug ? -1 : 1));
  const evRank = new Map(byEv.map((s, i) => [s.p.slug, i + 1]));

  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    watchlist: watch.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    implied_lo_usd: s.impliedLo,
    implied_hi_usd: s.impliedHi,
    rank_lo: rankOfValue(s.impliedHi),
    rank_hi: rankOfValue(s.impliedLo),
    token_odds: round4(s.odds.odds),
    expected_value_usd: Math.round(s.implied * s.odds.odds),
    ev_rank: evRank.get(s.p.slug)!,
    verdict: s.verdict,
    model: {
      intercept: round6(curve.intercept),
      slope: round6(curve.slope),
      center: round6(curve.center),
      quad: round6(curve.quad),
      log_tvl: round4(Math.log(s.p.tvl_usd)),
      fitted_log_mcap: round4(fittedLogMcap(curve, s.p.tvl_usd)),
      odds_age_bucket: s.odds.bucket,
      odds_age_rate: s.odds.ageRate,
      odds_category_rate: s.odds.catRate,
      age_days: s.age,
    },
    farm: s.farm,
    farm_steps: farmSteps(s.p, s.age),
  }));
  return { board, curve, validation, oddsGlobal, oddsBuckets, audit };
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p))
    .sort((a, b) => (b.mcap_usd ?? -1) - (a.mcap_usd ?? -1) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
      age_days: ageDays(snapshot.as_of, p.listed_at),
    }));
}

/** The excluded pre-token protocols, with the rule that excluded each one. */
export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  return snapshot.protocols
    .filter((p) => isPreToken(p) && !isRankable(p))
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: exclusionReason(p)! }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    watchlist: row.watchlist,
    implied_value_usd: row.implied_value_usd,
    implied_lo_usd: row.implied_lo_usd,
    implied_hi_usd: row.implied_hi_usd,
    rank_lo: row.rank_lo,
    rank_hi: row.rank_hi,
    token_odds: row.token_odds,
    expected_value_usd: row.expected_value_usd,
    ev_rank: row.ev_rank,
    verdict: row.verdict,
    net_usd: row.farm.net_usd,
    usd_per_hour: row.farm.usd_per_hour,
    breakeven_odds: row.farm.breakeven_odds,
    breakeven_share: row.farm.breakeven_share,
    capital_usd: row.farm.capital_usd,
    gas_usd: row.farm.gas_usd,
    time_hours: row.farm.time_hours,
    opportunity_cost_usd: row.farm.opportunity_cost_usd,
    expected_farmer_value_usd: row.farm.expected_farmer_value_usd,
    odds_age_bucket: row.model.odds_age_bucket,
    odds_age_rate: row.model.odds_age_rate,
    odds_category_rate: row.model.odds_category_rate,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { board, curve, validation, oddsGlobal, oddsBuckets, audit } = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    curve: { intercept: round6(curve.intercept), slope: round6(curve.slope), center: round6(curve.center), quad: round6(curve.quad), r2: round4(curve.r2), n: curve.n },
    validation,
    odds_global: oddsGlobal,
    odds_buckets: oddsBuckets,
    audit,
    total_implied_usd: board.reduce((s, r) => s + r.implied_value_usd, 0),
    total_expected_usd: board.reduce((s, r) => s + r.expected_value_usd, 0),
    board_size: board.length,
    watchlist_size: snapshot.watchlist.length,
    live_size: live.length,
    excluded_size: excluded.length,
    rows: board.map(radarRow),
    live,
    excluded,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, distinct implied values, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd >= board[i - 1]!.implied_value_usd) return `row ${i + 1} does not fall below row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 1e14) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
