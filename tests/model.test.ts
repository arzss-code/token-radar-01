// Token Launch Radar, model radar-6: the model in dashboard/model.js, tested
// here. The driver (parsing, gate checks, dossier) lives in main.ts and is
// covered by running it, not by these tests.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import '../dashboard/model.js';

const M = (globalThis as any).RadarModel;

type P = {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
};

function protocol(overrides: Partial<P> & Pick<P, 'slug'>): P {
  return {
    name: overrides.slug, category: 'Dexes', chains: ['Ethereum'],
    tvl_usd: 10_000_000, change_7d: 1, mcap_usd: null,
    listed_at: '2024-01-01', gecko_id: null, symbol: null, ...overrides,
  };
}

function syntheticSnapshot(): { as_of: string; source: string; floor_usd: number; protocols: P[]; watchlist: string[] } {
  const live = Array.from({ length: 40 }, (_, i) => {
    const tvl = 5_000_000 * (i + 1);
    return protocol({
      slug: `live-${i}`, tvl_usd: tvl,
      mcap_usd: Math.round(Math.exp(7 + 0.5 * Math.log(tvl))),
      gecko_id: `live-${i}`, symbol: `L${i}`,
      listed_at: `202${3 + (i % 3)}-${String(1 + (i % 12)).padStart(2, '0')}-15`,
    });
  });
  const pre = Array.from({ length: 12 }, (_, i) => protocol({
    slug: `pre-${i}`, tvl_usd: 8_000_000 * (i + 1),
    listed_at: i % 3 === 0 ? '2025-06-01' : '2023-06-01',
  }));
  return { as_of: '2026-11-14', source: 'test', floor_usd: 50_000_000, protocols: [...live, ...pre], watchlist: ['pre-0', 'pre-1'] };
}

function devSnapshot(): any {
  return JSON.parse(readFileSync(new URL('../../token-radar-01-kit/input/snapshot.json', import.meta.url), 'utf8'));
}

test('quadCurve recovers a known log-log line', () => {
  const snap = syntheticSnapshot();
  const fitSet = snap.protocols.filter((p) => p.mcap_usd !== null);
  const fit = M.quadCurve(fitSet);
  assert.ok(Math.abs(fit.slope - 0.5) < 0.05, `slope ${fit.slope}`);
  assert.ok(fit.r2 > 0.99, `r2 ${fit.r2}`);
  assert.equal(fit.n, 40);
});

test('validate returns the full table with kept and rejected terms', () => {
  const snap = syntheticSnapshot();
  const fitSet = snap.protocols.filter((p) => p.mcap_usd !== null);
  const v = M.validate(fitSet, snap.as_of);
  for (const k of ['flat_median', 'curve', 'curve_quadratic', 'curve_cat_k10', 'curve_cat_k30', 'curve_growth', 'curve_age', 'curve_growth_age', 'category_median_multiple', 'placebo_noise']) {
    assert.equal(typeof v[k].loo, 'number', k);
    assert.equal(typeof v[k].walk_forward, 'number', k);
    assert.ok(v[k].loo > 0 && v[k].walk_forward > 0, k);
  }
  assert.ok(Array.isArray(v.kept) && Array.isArray(v.rejected));
  assert.ok(v.factor_lo > 0 && v.factor_hi >= v.factor_lo);
});

test('exclusion rules: exchanges, bridges, versioned and wrapped are out; liquid staking stays', () => {
  assert.equal(M.exclusionReason(protocol({ slug: 'x', category: 'CEX' })), 'exchange');
  assert.equal(M.exclusionReason(protocol({ slug: 'x', category: 'Bridge' })), 'bridged product');
  assert.equal(M.exclusionReason(protocol({ slug: 'x', name: 'Foo V2' })), 'versioned pool');
  assert.equal(M.exclusionReason(protocol({ slug: 'x', name: 'Wrapped Foo' })), 'wrapped/staked product');
  assert.equal(M.exclusionReason(protocol({ slug: 'x', name: 'Binance Foo' })), 'exchange-branded product');
  assert.equal(M.exclusionReason(protocol({ slug: 'x', category: 'Liquid Staking' })), null);
  assert.equal(M.isRankable(protocol({ slug: 'x', category: 'Liquid Staking' })), true);
  assert.equal(M.isRankable(protocol({ slug: 'x', category: 'CEX' })), false);
});

test('chain gas: Ethereum costs far more than Solana, and the waterfall uses it', () => {
  const eth = M.gasFor('Ethereum');
  const sol = M.gasFor('Solana');
  assert.ok(eth.fund > sol.fund && eth.setup > sol.setup && eth.action > sol.action);
  const pEth = protocol({ slug: 'e', chains: ['Ethereum'], tvl_usd: 200_000_000 });
  const pSol = protocol({ slug: 's', chains: ['Solana'], tvl_usd: 200_000_000 });
  const fEth = M.farmEconomics(pEth, 60, 0.4, 50_000_000);
  const fSol = M.farmEconomics(pSol, 60, 0.4, 50_000_000);
  assert.ok(fEth.gas_usd > fSol.gas_usd, `${fEth.gas_usd} vs ${fSol.gas_usd}`);
  assert.ok(fSol.gas_usd < 1, `solana gas ${fSol.gas_usd}`);
});

test('farm steps: exactly 10 strings, each 20 to 600 characters, with cost and time', () => {
  const snap = syntheticSnapshot();
  const p = snap.protocols.find((x) => x.slug === 'pre-0')!;
  const steps = M.farmSteps(p, 60);
  assert.equal(steps.length, 10);
  for (const s of steps) {
    assert.equal(typeof s, 'string');
    assert.match(s, /Cost:/);
    assert.match(s, /Time:/);
    assert.ok(s.length >= 20 && s.length <= 600, `${s.length}: ${s.slice(0, 60)}`);
  }
});

test('verdict: FARM needs net >= 25 and >= $5/hour', () => {
  assert.equal(M.verdictFor({ net_usd: 30, usd_per_hour: 6 }), 'FARM');
  assert.equal(M.verdictFor({ net_usd: 30, usd_per_hour: 4 }), 'THIN');
  assert.equal(M.verdictFor({ net_usd: 10, usd_per_hour: 6 }), 'THIN');
  assert.equal(M.verdictFor({ net_usd: -1, usd_per_hour: 6 }), 'SKIP');
});

test('odds CV on the dev snapshot: the radar-6 blend beats the radar-5 cohort', () => {
  const snap = devSnapshot();
  const cv = M.oddsCV(snap);
  assert.equal(cv.five_fold.auc, 0.7712);
  assert.equal(cv.five_fold.brier, 0.2024);
  assert.equal(cv.temporal.auc, 0.6525);
  assert.equal(cv.temporal.brier, 0.2188);
});

test('odds rateFor stays in [0.01, 0.99] with no NaN on every board row', () => {
  const snap = devSnapshot();
  const odds = M.buildOdds(snap);
  assert.ok(odds.global > 0 && odds.global < 1, `global ${odds.global}`);
  assert.ok(Array.isArray(odds.buckets) && odds.buckets.length > 0);
  const { board } = M.buildBoard(snap);
  for (const r of board) {
    const o = odds.rateFor({ slug: r.slug, category: r.category, tvl_usd: r.tvl_usd, chains: r.chains, mcap_usd: null, gecko_id: null, symbol: null, listed_at: r.listed_at, change_7d: r.change_7d }, r.age_days).odds;
    assert.ok(Number.isFinite(o) && o >= 0.01 && o <= 0.99, `${r.slug}: ${o}`);
    assert.equal(Math.round(o * 1e4) / 1e4, r.token_odds);
  }
});

test('buildOdds is deterministic and exposes the blend components', () => {
  const snap = devSnapshot();
  const a = M.buildOdds(snap);
  const b = M.buildOdds(snap);
  assert.equal(JSON.stringify(a.buckets), JSON.stringify(b.buckets));
  assert.equal(a.global, b.global);
  const p = snap.protocols.find((x: any) => x.slug === 'sentora-curator')!;
  assert.equal(a.rateFor(p, M.ageDays(snap.as_of, p.listed_at)).odds, b.rateFor(p, M.ageDays(snap.as_of, p.listed_at)).odds);
  for (const k of ['cohortCtx', 'knnCtx', 'logitCtx', 'blendCtx']) assert.equal(typeof M[k], 'function', k);
  assert.equal(M.KNN_K, 20);
  assert.equal(M.KNN_SHRINK, 5);
  assert.equal(M.LOGIT_LAM, 10);
  assert.equal(M.BLEND_COHORT, 0.7);
  assert.equal(M.BLEND_LOGIT, 0.5);
});

test('buildBoard on the dev snapshot: 226 rows, ranks 1..N, strictly decreasing implied, watchlist covered', () => {
  const snap = devSnapshot();
  const { board, audit } = M.buildBoard(snap);
  assert.equal(board.length, 226);
  assert.equal(audit.live, 416);
  assert.equal(audit.excluded, 116);
  assert.equal(audit.ranked, 226);
  const ranks = board.map((r: any) => r.rank).sort((a: number, b: number) => a - b);
  for (let i = 0; i < ranks.length; i++) assert.equal(ranks[i], i + 1);
  for (let i = 1; i < board.length; i++) assert.ok(board[i].implied_value_usd < board[i - 1].implied_value_usd);
  const slugs = new Set(board.map((r: any) => r.slug));
  for (const w of snap.watchlist) assert.ok(slugs.has(w), `watchlist ${w} missing`);
});

test('bootstrap rank ranges are tight and in bounds', () => {
  const snap = devSnapshot();
  const { board } = M.buildBoard(snap);
  for (const r of board) {
    assert.ok(typeof r.rank_lo === 'number' && typeof r.rank_hi === 'number');
    assert.ok(r.rank_lo <= r.rank_hi, `${r.slug}: ${r.rank_lo} > ${r.rank_hi}`);
    assert.ok(r.rank_lo >= 1 && r.rank_hi <= board.length, `${r.slug} out of bounds`);
  }
  assert.equal(board[0].rank_lo, 1);
  assert.equal(board[0].rank_hi, 1);
  const widths = board.map((r: any) => r.rank_hi - r.rank_lo).sort((a: number, b: number) => a - b);
  assert.equal(widths[Math.floor(widths.length / 2)], 0);
});

test('buildRadar is deterministic and carries the radar-6 evidence', () => {
  const snap = devSnapshot();
  const a = M.buildRadar(snap);
  const b = M.buildRadar(snap);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.radar.model_version, 'radar-6');
  assert.ok(a.radar.odds_cv && typeof a.radar.odds_cv.five_fold.auc === 'number');
  assert.equal(a.radar.odds_cv.five_fold.auc, 0.7712);
  assert.equal(a.radar.odds_cv.temporal.auc, 0.6525);
  assert.ok(Array.isArray(a.radar.training) && a.radar.training.length === 128);
  assert.equal(a.radar.rank_width_median, 0);
  assert.equal(a.radar.rank_width_max, 17);
  assert.equal(a.radar.rows.length, 226);
  assert.equal(a.radar.live.length, 416);
  assert.equal(a.radar.excluded.length, 116);
  for (const r of a.radar.rows) {
    assert.equal(r.farm_steps.length, 10);
    assert.ok(r.net_usd !== undefined && r.usd_per_hour !== undefined);
  }
});

test('live refit: the shipped curve refits from the training set', () => {
  const snap = devSnapshot();
  const { radar } = M.buildRadar(snap);
  const refit = M.quadCurve(radar.training);
  assert.ok(Math.abs(refit.intercept - radar.curve.intercept) < 1e-5, `intercept ${refit.intercept} vs ${radar.curve.intercept}`);
  assert.ok(Math.abs(refit.slope - radar.curve.slope) < 1e-5);
  assert.ok(Math.abs(refit.quad - radar.curve.quad) < 1e-5);
});
