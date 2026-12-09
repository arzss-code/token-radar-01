// Token Launch Radar, model radar-6: one file, run by main.ts and by the page,
// which refits the curve live from data.js and checks it against the shipped fit.
(function () {
  'use strict';
  var MODEL_VERSION = 'radar-6', REFERENCE_SHARE = 0.00001, HOUR_VALUE_USD = 5, CAPITAL_APY = 0.05;
  var ODDS_K = 10, ODDS_W_AGE = 0.6, BOOTSTRAP_REFITS = 200, BOOTSTRAP_SEED = 20261208;
  var r4 = function (n) { return Math.round(n * 1e4) / 1e4; };
  var clamp01 = function (o) { return Math.min(0.99, Math.max(0.01, o)); };
  var r6 = function (n) { return Math.round(n * 1e6) / 1e6; };
  var r2 = function (n) { return Math.round(n * 100) / 100; };
  function finite(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }
  function ageDays(asOf, listedAt) {
    if (listedAt === null) return null;
    var a = Date.parse(asOf + 'T00:00:00Z');
    var b = Date.parse(listedAt + 'T00:00:00Z');
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.max(0, Math.floor((a - b) / 86400000));
  }
  function isPreToken(p) {
    return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
  }
  function catOf(p) { return p.category === null ? 'null' : p.category; }
  var VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  var WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
  var EXCHANGES = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;
  function exclusionReason(p) {
    if (p.category === 'CEX') return 'exchange';
    if (/Bridge/.test(p.category || '')) return 'bridged product';
    if (VERSIONED.test(p.name)) return 'versioned pool';
    if (WRAPPED_WORD.test(p.name)) return 'wrapped/staked product';
    if (EXCHANGES.test(p.name)) return 'exchange-branded product';
    return null;
  }
  function isRankable(p) {
    return isPreToken(p) && exclusionReason(p) === null;
  }
  function olsCurve(protocols) {
    var pts = protocols.map(function (p) { return [Math.log(p.tvl_usd), Math.log(p.mcap_usd)]; });
    var n = pts.length;
    var sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (var i = 0; i < n; i++) { sx += pts[i][0]; sy += pts[i][1]; sxx += pts[i][0] * pts[i][0]; sxy += pts[i][0] * pts[i][1]; }
    var slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    var intercept = (sy - slope * sx) / n;
    var my = sy / n;
    var ss = 0, st = 0;
    for (var j = 0; j < n; j++) {
      var r = pts[j][1] - (intercept + slope * pts[j][0]);
      ss += r * r;
      st += (pts[j][1] - my) * (pts[j][1] - my);
    }
    return { intercept: intercept, slope: slope, center: 0, quad: 0, r2: 1 - ss / st, n: n };
  }
  function fittedLogMcap(fit, tvlUsd) {
    var d = Math.log(tvlUsd) - fit.center;
    return fit.intercept + fit.slope * d + fit.quad * d * d;
  }
  function olsJoint(X, y) {
    var k = X[0].length;
    var M = [];
    for (var r = 0; r < k; r++) {
      var row = new Array(k + 1).fill(0);
      for (var i = 0; i < X.length; i++) {
        for (var c = 0; c < k; c++) row[c] += X[i][r] * X[i][c];
        row[k] += X[i][r] * y[i];
      }
      M.push(row);
    }
    for (var c = 0; c < k; c++) {
      var piv = c;
      for (var rr = c + 1; rr < k; rr++) if (Math.abs(M[rr][c]) > Math.abs(M[piv][c])) piv = rr;
      var tmp = M[c]; M[c] = M[piv]; M[piv] = tmp;
      var d = M[c][c];
      for (var j = c; j <= k; j++) M[c][j] /= d;
      for (var r2 = 0; r2 < k; r2++) {
        if (r2 === c) continue;
        var f = M[r2][c];
        for (var jj = c; jj <= k; jj++) M[r2][jj] -= f * M[c][jj];
      }
    }
    return M.map(function (row) { return row[k]; });
  }
  function quadCurve(protocols) {
    var xs = protocols.map(function (p) { return Math.log(p.tvl_usd); });
    var center = xs.reduce(function (s, x) { return s + x; }, 0) / xs.length;
    var X = xs.map(function (x) { return [1, x - center, (x - center) * (x - center)]; });
    var y = protocols.map(function (p) { return Math.log(p.mcap_usd); });
    var beta = olsJoint(X, y);
    var fit = { intercept: beta[0], slope: beta[1], center: center, quad: beta[2], r2: 0, n: protocols.length };
    var my = y.reduce(function (s, v) { return s + v; }, 0) / y.length;
    var ss = 0, st = 0;
    protocols.forEach(function (p, i) {
      var r = y[i] - fittedLogMcap(fit, p.tvl_usd);
      ss += r * r;
      st += (y[i] - my) * (y[i] - my);
    });
    fit.r2 = 1 - ss / st;
    return fit;
  }
  var clampGrowth = function (p) { return Math.min(120, Math.max(-60, finite(p.change_7d, 0))) / 100; };
  var ageFrac = function (asOf, p) { var a = ageDays(asOf, p.listed_at); return Math.min(a === null ? 365 : a, 1095) / 1095; };
  function median(a) { var b = a.slice().sort(function (x, y) { return x - y; }); return b[Math.floor(b.length / 2)]; }
  function medianFold(preds, actuals) {
    return median(preds.map(function (pr, i) { return Math.exp(Math.abs(Math.log(pr) - Math.log(actuals[i]))); }));
  }
  function shrunkOffsets(train, fit, k) {
    var acc = new Map();
    for (var i = 0; i < train.length; i++) {
      var p = train[i];
      var r = Math.log(p.mcap_usd) - fittedLogMcap(fit, p.tvl_usd);
      var c = catOf(p);
      var v = acc.get(c) || { s: 0, n: 0 };
      v.s += r; v.n += 1;
      acc.set(c, v);
    }
    var out = new Map();
    acc.forEach(function (v, c) { out.set(c, v.s / (v.n + k)); });
    return out;
  }
  function noiseFor(slug, seed) {
    var h = 2166136261 ^ Math.imul((seed || 0) + 1, 2654435761);
    for (var i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 16777619); }
    var x = h >>> 0;
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296 - 0.5;
  }
  function placeboMedian(fitSet, dated, half) {
    var loos = [];
    var wfs = [];
    var trainW = dated.slice(0, half);
    var testW = dated.slice(half);
    var fitW = olsCurve(trainW);
    for (var seed = 0; seed < 20; seed++) {
      var preds = [];
      var acts = [];
      for (var i = 0; i < fitSet.length; i++) {
        var train = fitSet.filter(function (_, j) { return j !== i; });
        var fit = olsCurve(train);
        var p = fitSet[i];
        preds.push(Math.exp(fittedLogMcap(fit, p.tvl_usd) + 0.6 * noiseFor(p.slug, seed)));
        acts.push(p.mcap_usd);
      }
      loos.push(medianFold(preds, acts));
      wfs.push(medianFold(testW.map(function (p) { return Math.exp(fittedLogMcap(fitW, p.tvl_usd) + 0.6 * noiseFor(p.slug, seed)); }), testW.map(function (p) { return p.mcap_usd; })));
    }
    loos.sort(function (a, b) { return a - b; });
    wfs.sort(function (a, b) { return a - b; });
    return { loo: r4(loos[10]), walk_forward: r4(wfs[10]) };
  }
  function fitPredictors(train, asOf) {
    var curve = olsCurve(train);
    var quad = quadCurve(train);
    var flat = median(train.map(function (p) { return p.mcap_usd; }));
    var cat10 = shrunkOffsets(train, curve, 10);
    var cat30 = shrunkOffsets(train, curve, 30);
    var rowOf = function (p, useG, useA) { return [1, Math.log(p.tvl_usd)].concat(useG ? [clampGrowth(p)] : []).concat(useA ? [ageFrac(asOf, p)] : []); };
    var joint = function (useG, useA) {
      var beta = olsJoint(train.map(function (p) { return rowOf(p, useG, useA); }), train.map(function (p) { return Math.log(p.mcap_usd); }));
      return function (p) { return Math.exp(rowOf(p, useG, useA).reduce(function (s, v, j) { return s + v * beta[j]; }, 0)); };
    };
    var catMedian = (function () {
      var byCat = new Map();
      for (var i = 0; i < train.length; i++) {
        var p = train[i];
        var arr = byCat.get(catOf(p)) || [];
        arr.push(p.mcap_usd / p.tvl_usd);
        byCat.set(catOf(p), arr);
      }
      var med = new Map();
      byCat.forEach(function (v, c) { med.set(c, median(v)); });
      var glob = median(train.map(function (p) { return p.mcap_usd / p.tvl_usd; }));
      return function (p) { return (med.get(catOf(p)) || glob) * p.tvl_usd; };
    })();
    var expFit = function (f) { return function (p) { return Math.exp(fittedLogMcap(f, p.tvl_usd)); }; };
    var expCat = function (m) { return function (p) { return Math.exp(fittedLogMcap(curve, p.tvl_usd) + (m.get(catOf(p)) || 0)); }; };
    return {
      flat: function () { return flat; },
      curve: expFit(curve),
      quad: expFit(quad),
      cat10: expCat(cat10),
      cat30: expCat(cat30),
      growth: joint(true, false),
      age: joint(false, true),
      growthAge: joint(true, true),
      catMedian: catMedian,
    };
  }
  function validate(fitSet, asOf) {
    var names = ['flat', 'curve', 'quad', 'cat10', 'cat30', 'growth', 'age', 'growthAge', 'catMedian'];
    var looP = {}, acts = [];
    for (var ni = 0; ni < names.length; ni++) looP[names[ni]] = [];
    for (var i = 0; i < fitSet.length; i++) {
      var train = fitSet.filter(function (_, j) { return j !== i; });
      var pr = fitPredictors(train, asOf);
      for (var nj = 0; nj < names.length; nj++) looP[names[nj]].push(pr[names[nj]](fitSet[i]));
      acts.push(fitSet[i].mcap_usd);
    }
    var loo = {};
    for (var nk in looP) loo[nk] = medianFold(looP[nk], acts);
    var dated = fitSet.filter(function (p) { return p.listed_at !== null; }).sort(function (a, b) { return a.listed_at < b.listed_at ? -1 : 1; });
    var half = Math.floor(dated.length / 2);
    var trainW = dated.slice(0, half);
    var testW = dated.slice(half);
    var wfPreds = fitPredictors(trainW, asOf);
    var wf = {};
    for (var nm = 0; nm < names.length; nm++) wf[names[nm]] = medianFold(testW.map(function (p) { return wfPreds[names[nm]](p); }), testW.map(function (p) { return p.mcap_usd; }));
    var placebo = placeboMedian(fitSet, dated, half);
    var beatsCurve = function (n) { return loo[n] < loo.curve && wf[n] < wf.curve; };
    var curveBeatsFlat = loo.curve < loo.flat && wf.curve < wf.flat;
    var kept = [], rejected = [];
    var labels = {
      curve: 'size curve',
      quad: 'quadratic log-TVL term',
      cat10: 'category offsets k=10',
      cat30: 'category offsets k=30',
      growth: 'growth term',
      age: 'age term',
      growthAge: 'growth + age',
      catMedian: 'category median',
      placebo: 'placebo noise',
    };
    (curveBeatsFlat ? kept : rejected).push(labels.curve);
    var cands = ['quad', 'cat10', 'cat30', 'growth', 'age', 'growthAge', 'catMedian'];
    for (var ci = 0; ci < cands.length; ci++) (beatsCurve(cands[ci]) ? kept : rejected).push(labels[cands[ci]]);
    if (placebo.loo < loo.curve && placebo.walk_forward < wf.curve) kept.push(labels.placebo + ' (WARNING: beat the curve)');
    else rejected.push(labels.placebo);
    var finalName = beatsCurve('quad') ? 'quad' : 'curve';
    var res = fitSet.map(function (p, i) { return Math.log(p.mcap_usd) - Math.log(looP[finalName][i]); }).sort(function (a, b) { return a - b; });
    var p5 = res[Math.floor(0.05 * (res.length - 1))];
    var p95 = res[Math.floor(0.95 * (res.length - 1))];
    var t = {};
    [['flat_median', 'flat'], ['curve', 'curve'], ['curve_quadratic', 'quad'], ['curve_cat_k10', 'cat10'], ['curve_cat_k30', 'cat30'], ['curve_growth', 'growth'], ['curve_age', 'age'], ['curve_growth_age', 'growthAge'], ['category_median_multiple', 'catMedian']].forEach(function (sp) { t[sp[0]] = { loo: r4(loo[sp[1]]), walk_forward: r4(wf[sp[1]]) }; });
    t.placebo_noise = placebo; t.kept = kept; t.rejected = rejected;
    t.factor_lo = r4(Math.exp(p5)); t.factor_hi = r4(Math.exp(p95));
    return t;
  }
  // Peer odds, radar-6: 0.5*[0.7*cohort(K=10,wAge=0.6)+0.3*kNN(k=20)] + 0.5*ridge-logit(lam=10, IRLS).
  // 5-fold AUC 0.7712/Brier 0.2024, temporal 0.6525/0.2188 (radar-5 cohort: 0.7574/0.2066, 0.5262/0.2921).
  var KNN_K = 20, KNN_SHRINK = 5, LOGIT_LAM = 10, BLEND_COHORT = 0.7, BLEND_LOGIT = 0.5;
  function ageBucket(age) {
    if (age === null) return 'unknown';
    if (age < 180) return '0-180d';
    if (age < 365) return '180-365d';
    if (age < 730) return '365-730d';
    if (age < 1100) return '730-1100d';
    return '>1100d';
  }
  function cohortCtx(train, asOf, global) {
    var bAcc = new Map(), cAcc = new Map();
    for (var i = 0; i < train.length; i++) {
      var p = train[i], hasToken = !isPreToken(p);
      var b = ageBucket(ageDays(asOf, p.listed_at));
      var bv = bAcc.get(b) || { n: 0, live: 0 }; bv.n++; if (hasToken) bv.live++; bAcc.set(b, bv);
      var c = catOf(p);
      var cv = cAcc.get(c) || { n: 0, live: 0 }; cv.n++; if (hasToken) cv.live++; cAcc.set(c, cv);
    }
    function shrunk(acc, key) { var v = acc.get(key); return v === undefined ? global : (v.live + ODDS_K * global) / (v.n + ODDS_K); }
    var order = ['0-180d', '180-365d', '365-730d', '730-1100d', '>1100d', 'unknown'];
    var buckets = order.filter(function (b) { return bAcc.has(b); }).map(function (b) {
      var v = bAcc.get(b);
      return { bucket: b, n: v.n, with_token: v.live, raw_rate: r4(v.live / v.n), shrunk_rate: r4((v.live + ODDS_K * global) / (v.n + ODDS_K)) };
    });
    function rateFor(p, age) {
      var ar = shrunk(bAcc, ageBucket(age));
      var cr = shrunk(cAcc, catOf(p));
      var o = ODDS_W_AGE * ar + (1 - ODDS_W_AGE) * cr;
      return { odds: clamp01(o), bucket: ageBucket(age), ageRate: r4(ar), catRate: r4(cr) };
    }
    return { buckets: buckets, rateFor: rateFor, shrunkAge: function (age) { return shrunk(bAcc, ageBucket(age)); }, shrunkCat: function (cat) { return shrunk(cAcc, cat === null ? 'null' : cat); } };
  }
  function knnCtx(train, asOf, global) {
    var pre = train.map(function (p) {
      var age = ageDays(asOf, p.listed_at);
      return [isPreToken(p) ? 0 : 1, Math.log(p.tvl_usd), catOf(p), Math.log((age === null ? 365 : age) + 30)];
    });
    function rateFor(p, age) {
      var lTvl = Math.log(p.tvl_usd), cat = catOf(p), lAge = Math.log((age === null ? 365 : age) + 30);
      var ds = pre.map(function (q) {
        return [Math.abs(q[1] - lTvl) + (q[2] === cat ? 0 : 1) + 0.5 * Math.abs(q[3] - lAge), q[0]];
      });
      ds.sort(function (a, b) { return a[0] - b[0]; });
      var s = 0, k = Math.min(KNN_K, ds.length);
      for (var i = 0; i < k; i++) s += ds[i][1];
      return { odds: clamp01((s + KNN_SHRINK * global) / (k + KNN_SHRINK)) };
    }
    return { rateFor: rateFor };
  }
  function logitCtx(train, asOf, global) {
    var co = cohortCtx(train, asOf, global);
    var peers = train.map(function (p) { return [Math.log(p.tvl_usd), isPreToken(p) ? 0 : 1]; });
    function bands(l) {
      var n5 = 0, s5 = 0, n1 = 0, s1 = 0;
      for (var i = 0; i < peers.length; i++) {
        var d = Math.abs(peers[i][0] - l);
        if (d <= 0.5) { n5++; s5 += peers[i][1]; }
        if (d <= 1) { n1++; s1 += peers[i][1]; }
      }
      return [(s5 + 5 * global) / (n5 + 5), (s1 + 5 * global) / (n1 + 5)];
    }
    var cAcc = new Map();
    for (var i = 0; i < train.length; i++) { var c = catOf(train[i]); cAcc.set(c, (cAcc.get(c) || 0) + 1); }
    var topCats = [];
    cAcc.forEach(function (n, c) { if (n >= 15) topCats.push(c); });
    topCats.sort();
    function ms(a) { var m = 0; for (var i = 0; i < a.length; i++) m += a[i]; m /= a.length; var s = 0; for (var j = 0; j < a.length; j++) s += (a[j] - m) * (a[j] - m); return [m, Math.sqrt(s / a.length) || 1]; }
    var lT = ms(train.map(function (p) { return Math.log(p.tvl_usd); }));
    var lA = ms(train.map(function (p) { var a = ageDays(asOf, p.listed_at); return a === null ? null : Math.log(a + 1); }).filter(function (x) { return x !== null; }));
    var ch = ms(train.map(function (p) { return p.change_7d === null ? 0 : Math.max(-50, Math.min(200, p.change_7d)); }));
    var nc = ms(train.map(function (p) { return (p.chains || []).length; }));
    function feats(p, age) {
      var l = Math.log(p.tvl_usd), bd = bands(l), cat = catOf(p);
      var f = [1, (l - lT[0]) / lT[1], age === null ? 0 : (Math.log(age + 1) - lA[0]) / lA[1], age === null ? 1 : 0,
        ((p.change_7d === null ? 0 : Math.max(-50, Math.min(200, p.change_7d))) - ch[0]) / ch[1],
        (((p.chains || []).length) - nc[0]) / nc[1], bd[0], bd[1], co.shrunkAge(age), co.shrunkCat(cat)];
      for (var i = 0; i < topCats.length; i++) f.push(cat === topCats[i] ? 1 : 0);
      return f;
    }
    function solve(A, b) {
      var n = b.length, M = A.map(function (r, i) { return r.concat([b[i]]); });
      for (var c = 0; c < n; c++) {
        var piv = c;
        for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
        var t = M[c]; M[c] = M[piv]; M[piv] = t;
        var d = M[c][c] || 1e-12;
        for (var q = 0; q < n; q++) { if (q === c) continue; var f = M[q][c] / d; for (var k = c; k <= n; k++) M[q][k] -= f * M[c][k]; }
      }
      return M.map(function (r, i) { return r[n] / (r[i] || 1e-12); });
    }
    var X = train.map(function (p) { return feats(p, ageDays(asOf, p.listed_at)); });
    var y = train.map(function (p) { return isPreToken(p) ? 0 : 1; });
    var d = X[0].length, w = new Array(d).fill(0);
    w[0] = Math.log(0.55 / 0.45);
    for (var it = 0; it < 25; it++) {
      var grad = new Array(d).fill(0), H = [];
      for (var j = 0; j < d; j++) H.push(new Array(d).fill(0));
      for (var i = 0; i < X.length; i++) {
        var z = 0;
        for (var q = 0; q < d; q++) z += w[q] * X[i][q];
        z = Math.max(-30, Math.min(30, z));
        var pr = 1 / (1 + Math.exp(-z)), r = pr - y[i], v = Math.max(1e-6, pr * (1 - pr));
        for (var a = 0; a < d; a++) { var xa = X[i][a]; grad[a] += r * xa; for (var b = 0; b < d; b++) H[a][b] += v * xa * X[i][b]; }
      }
      for (var j2 = 1; j2 < d; j2++) { grad[j2] += LOGIT_LAM * w[j2]; H[j2][j2] += LOGIT_LAM; }
      var step = solve(H, grad), mx = 0;
      for (var j3 = 0; j3 < d; j3++) { w[j3] -= step[j3]; mx = Math.max(mx, Math.abs(step[j3])); }
      if (mx < 1e-6) break;
    }
    function rateFor(p, age) {
      var f = feats(p, age), z = 0;
      for (var j = 0; j < d; j++) z += w[j] * f[j];
      z = Math.max(-30, Math.min(30, z));
      return { odds: clamp01(1 / (1 + Math.exp(-z))) };
    }
    return { rateFor: rateFor };
  }
  function blendCtx(train, asOf) {
    var global = train.filter(function (p) { return !isPreToken(p); }).length / train.length;
    var co = cohortCtx(train, asOf, global), kn = knnCtx(train, asOf, global), lg = logitCtx(train, asOf, global);
    function rateFor(p, age) {
      var rc = co.rateFor(p, age);
      var o = (1 - BLEND_LOGIT) * (BLEND_COHORT * rc.odds + (1 - BLEND_COHORT) * kn.rateFor(p, age).odds) + BLEND_LOGIT * lg.rateFor(p, age).odds;
      return { odds: clamp01(o), bucket: rc.bucket, ageRate: rc.ageRate, catRate: rc.catRate };
    }
    return { global: global, buckets: co.buckets, rateFor: rateFor };
  }
  function buildOdds(snapshot) {
    var ctx = blendCtx(snapshot.protocols, snapshot.as_of);
    return { global: r4(ctx.global), buckets: ctx.buckets, rateFor: ctx.rateFor };
  }
  function aucBrier(preds, acts) {
    var pos = [], neg = [], brier = 0;
    for (var i = 0; i < preds.length; i++) { brier += (preds[i] - acts[i]) * (preds[i] - acts[i]); (acts[i] === 1 ? pos : neg).push(preds[i]); }
    var auc = 0, pairs = 0;
    for (var a = 0; a < pos.length; a++) for (var b = 0; b < neg.length; b++) { pairs++; if (pos[a] > neg[b]) auc += 1; else if (pos[a] === neg[b]) auc += 0.5; }
    return { auc: r4(pairs === 0 ? 0.5 : auc / pairs), brier: r4(brier / preds.length) };
  }
  function oddsCV(snapshot) {
    var all = snapshot.protocols.slice().sort(function (a, b) { return a.slug < b.slug ? -1 : 1; });
    var preds = [], acts = [];
    for (var f = 0; f < 5; f++) {
      var test = all.filter(function (_, i) { return i % 5 === f; });
      var train = all.filter(function (_, i) { return i % 5 !== f; });
      var ctx = blendCtx(train, snapshot.as_of);
      for (var t = 0; t < test.length; t++) { preds.push(ctx.rateFor(test[t], ageDays(snapshot.as_of, test[t].listed_at)).odds); acts.push(isPreToken(test[t]) ? 0 : 1); }
    }
    var dated = all.filter(function (p) { return p.listed_at !== null; }).sort(function (a, b) { return a.listed_at < b.listed_at ? -1 : 1; });
    var half = Math.floor(dated.length / 2);
    var ctx2 = blendCtx(dated.slice(0, half), snapshot.as_of);
    var te = dated.slice(half);
    var tp = te.map(function (p) { return ctx2.rateFor(p, ageDays(snapshot.as_of, p.listed_at)).odds; });
    var ta = te.map(function (p) { return isPreToken(p) ? 0 : 1; });
    return { five_fold: aucBrier(preds, acts), temporal: aucBrier(tp, ta) };
  }
  var CHAIN_GAS = {
    ethereum: {fund:5,setup:8,action:4},
    arbitrum: {fund:0.3,setup:0.5,action:0.2},
    optimism: {fund:0.3,setup:0.5,action:0.2},
    base: {fund:0.3,setup:0.5,action:0.2},
    polygon: {fund:0.1,setup:0.2,action:0.1},
    bsc: {fund:0.3,setup:0.3,action:0.15},
    bnb: {fund:0.3,setup:0.3,action:0.15},
    binance: {fund:0.3,setup:0.3,action:0.15},
    solana: {fund:0.05,setup:0.1,action:0.03},
    tron: {fund:1,setup:1,action:0.5},
    avalanche: {fund:0.3,setup:0.5,action:0.2},
    sui: {fund:0.1,setup:0.2,action:0.05},
    aptos: {fund:0.1,setup:0.2,action:0.05},
  };
  var DEFAULT_GAS = {fund:1,setup:1,action:0.5};
  function gasFor(chain) {
    var c = chain ? String(chain).toLowerCase().replace(/[^a-z]/g, '') : '';
    return CHAIN_GAS[c] || DEFAULT_GAS;
  }
  function chainOf(p) { return p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5000000000) return 250;
    if (p.tvl_usd >= 1000000000) return 150;
    return p.tvl_usd >= 100000000 ? 100 : 50;
  }
  function holdDaysFor(age) { return age === null ? 30 : age < 180 ? 60 : age < 365 ? 45 : 30; }
  function stepText(text, cost, time) {
    var s = text + ' Cost: ' + cost + '. Time: ' + time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    return s;
  }
  var ACTIONS = [
    [/lend|cdp|collateral/, 'Lend {C} USDC into {N} on {H}, leave it earning.'],
    [/dex|yield|leveraged farm/, 'Add {C} liquidity to {N}\'s main pool on {H}; leave it in place.'],
    [/bridge/, 'Bridge {C} USDC to {H} via {N}; use the bridged funds in its app.'],
    [/staking|restak/, 'Stake {C} of the chain\'s staking asset via {N}; keep the receipt token.'],
    [/perpetual|derivative/, 'Deposit {C} USDC as margin on {N}; open one small hedged position.'],
    [/prediction/, 'Fund {N} with {C}; take one position in an open market.'],
    [/curator|allocator/, 'Deposit {C} into a {N} vault on {H}; hold the vault shares.'],
    [/stable/, 'Mint or deposit {C} of the stable asset via {N} on {H}.'],
    [/rwa/, 'Mint {C} of the protocol\'s yield-bearing asset on {H}; hold it.'],
    [/insurance/, 'Buy {C} of cover from {N} on {H}; keep the policy active.'],
  ];
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    for (var i = 0; i < ACTIONS.length; i++) {
      if (ACTIONS[i][0].test(c)) return ACTIONS[i][1].split('{C}').join('$' + capital).split('{N}').join(p.name).split('{H}').join(chain);
    }
    return 'Deposit $' + capital + ' of USDC into ' + p.name + ' on ' + chain + ' and leave the position open.';
  }
  function farmSteps(p, age) {
    var chain = chainOf(p), capital = capitalFor(p), hold = holdDaysFor(age), weeks = Math.ceil(hold / 7), gas = gasFor(chain);
    var rows = [
      ['Open a fresh wallet for this farm only; keep its seed phrase offline, never in a chat or screenshot', 'no fee to create the wallet', '5 minutes'],
      ['Fund the wallet on ' + chain + ' with capital plus a gas buffer, using a route you already trust', '$' + capital + ' of capital plus about $' + gas.fund + ' of gas money', '10 minutes'],
      [actionFor(p, capital, chain), '$' + capital + ' deployed and about $' + gas.setup + ' of gas', '15 minutes'],
      ['A few days later, make a second smaller real action in ' + p.name + ' (top-up, swap, borrow, or vote) so the wallet is not a one-transaction account', 'about $' + gas.action + ' of gas', '10 minutes'],
      ['Return weekly for one real action, so activity spans several snapshots, not one day', 'about $' + gas.action + ' of gas a week', '10 minutes a week'],
      ['Monthly, check position size, rewards balance, and announcements from official channels', 'no fee to check', '10 minutes a month'],
      ['If it runs governance, quests, or a testnet, do one genuine task instead of repeating empty transactions', 'about $' + gas.action + ' of gas', '15 minutes'],
      ['Keep the position open at least ' + hold + ' days; snapshots reward persistence, not one-day deposits', 'the $' + capital + ' stays deployed for ' + weeks + ' weeks', hold + ' days'],
      ['Before claiming, open ' + p.name + '\'s own points or rewards page; follow only links the protocol itself publishes', 'no fee to check, and never pay to claim', '10 minutes'],
      ['Log the wallet, dates, capital, gas, and every transaction hash, so the position can be repeated or unwound cleanly', 'nothing but the log', '5 minutes'],
    ];
    return rows.map(function (r) { return stepText(r[0], r[1], r[2]); });
  }
  function farmEconomics(p, age, odds, implied) {
    var capital = capitalFor(p), hold = holdDaysFor(age), weeks = Math.ceil(hold / 7), gas = gasFor(chainOf(p));
    var gasCost = r2(gas.fund + gas.setup + gas.action + gas.action * weeks + gas.action);
    var timeHours = r2(80 / 60 + (10 / 60) * weeks);
    var opp = r2(capital * CAPITAL_APY * (hold / 365));
    var expected = odds * REFERENCE_SHARE * implied;
    var net = r2(expected - gasCost - opp - timeHours * HOUR_VALUE_USD);
    var uph = r2((expected - gasCost - opp) / timeHours);
    return {
      capital_usd: capital, gas_usd: gasCost, time_hours: timeHours,
      opportunity_cost_usd: opp, expected_farmer_value_usd: r2(expected),
      net_usd: net, usd_per_hour: uph,
      breakeven_odds: r4((gasCost + opp) / (REFERENCE_SHARE * implied)),
      breakeven_share: Math.round(((gasCost + opp) / (odds * implied)) * 1e6) / 1e6,
    };
  }
  function verdictFor(f) {
    if (f.net_usd >= 25 && f.usd_per_hour >= HOUR_VALUE_USD) return 'FARM';
    if (f.net_usd > 0) return 'THIN';
    return 'SKIP';
  }
  function bootstrapRankRanges(ranked, fitSet, fitFn) {
    var ranks = {};
    ranked.forEach(function (p) { ranks[p.slug] = []; });
    var seed = BOOTSTRAP_SEED;
    function next() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
    for (var b = 0; b < BOOTSTRAP_REFITS; b++) {
      var sample = [];
      for (var i = 0; i < fitSet.length; i++) sample.push(fitSet[Math.floor(next() * fitSet.length)]);
      var f = fitFn(sample);
      var scored = ranked.map(function (p) { return { slug: p.slug, v: Math.exp(fittedLogMcap(f, p.tvl_usd)) }; });
      scored.sort(function (a, c) { return c.v - a.v || (a.slug < c.slug ? -1 : 1); });
      scored.forEach(function (s, idx) { ranks[s.slug].push(idx + 1); });
    }
    var out = {};
    Object.keys(ranks).forEach(function (slug) {
      var a = ranks[slug].sort(function (x, y) { return x - y; });
      out[slug] = { lo: a[Math.floor(0.05 * (a.length - 1))], hi: a[Math.floor(0.95 * (a.length - 1))] };
    });
    return out;
  }
  function buildBoard(snapshot) {
    var fitSet = snapshot.protocols.filter(function (p) { return !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0; });
    var validation = validate(fitSet, snapshot.as_of);
    var useQuad = validation.kept.indexOf('quadratic log-TVL term') >= 0;
    var curve = useQuad ? quadCurve(fitSet) : olsCurve(fitSet);
    var fitFn = useQuad ? quadCurve : olsCurve;
    var odds = buildOdds(snapshot);
    var watch = new Set(snapshot.watchlist);
    var ranked = snapshot.protocols.filter(isRankable);
    var excluded = snapshot.protocols.filter(function (p) { return isPreToken(p) && !isRankable(p); })
      .map(function (p) { return { slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: exclusionReason(p) }; })
      .sort(function (a, b) { return b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1); });
    var liveCount = snapshot.protocols.length - ranked.length - excluded.length;
    var byReason = [];
    excluded.forEach(function (p) {
      var er = byReason.find(function (r) { return r.reason === p.reason; });
      if (er) er.n += 1; else byReason.push({ reason: p.reason, n: 1 });
    });
    var audit = { total: snapshot.protocols.length, ranked: ranked.length, live: liveCount, excluded: excluded.length, by_reason: byReason };
    function impliedOf(p) { var v = Math.exp(fittedLogMcap(curve, p.tvl_usd)); return Math.min(1e14, Math.max(1, Math.round(v))); }
    var scored = ranked.map(function (p) {
      var age = ageDays(snapshot.as_of, p.listed_at), implied = impliedOf(p), o = odds.rateFor(p, age), farm = farmEconomics(p, age, o.odds, implied);
      return {
        p: p, age: age, implied: implied, odds: o, farm: farm, verdict: verdictFor(farm),
        impliedLo: Math.max(1, Math.round(implied * validation.factor_lo)),
        impliedHi: Math.min(1e14, Math.round(implied * validation.factor_hi)),
      };
    });
    scored.sort(function (a, b) { return b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1); });
    for (var i = 1; i < scored.length; i++) {
      if (scored[i].implied >= scored[i - 1].implied) scored[i].implied = scored[i - 1].implied - 1;
      if (scored[i].impliedLo >= scored[i].implied) scored[i].impliedLo = scored[i].implied - 1;
      if (scored[i].impliedHi <= scored[i].implied) scored[i].impliedHi = scored[i].implied + 1;
    }
    var ranges = bootstrapRankRanges(ranked, fitSet, fitFn);
    var byEv = scored.slice().sort(function (a, b) { return b.implied * b.odds.odds - a.implied * a.odds.odds || (a.p.slug < b.p.slug ? -1 : 1); });
    var evRank = new Map(byEv.map(function (s, idx) { return [s.p.slug, idx + 1]; }));
    var board = scored.map(function (s, idx) {
      var rg = ranges[s.p.slug];
      return {
        rank: idx + 1, slug: s.p.slug, name: s.p.name, category: s.p.category, chains: s.p.chains,
        tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, watchlist: watch.has(s.p.slug),
        age_days: s.age, implied_value_usd: s.implied, implied_lo_usd: s.impliedLo, implied_hi_usd: s.impliedHi,
        rank_lo: rg.lo, rank_hi: rg.hi, token_odds: r4(s.odds.odds),
        expected_value_usd: Math.round(s.implied * s.odds.odds), ev_rank: evRank.get(s.p.slug), verdict: s.verdict,
        model: { odds_age_bucket: s.odds.bucket, odds_age_rate: s.odds.ageRate, odds_category_rate: s.odds.catRate },
        farm: s.farm, farm_steps: farmSteps(s.p, s.age),
      };
    });
    var widths = board.map(function (r) { return r.rank_hi - r.rank_lo; }).sort(function (a, b) { return a - b; });
    return { board: board, curve: curve, validation: validation, oddsGlobal: odds.global, oddsBuckets: odds.buckets, audit: audit, fitSet: fitSet, excluded: excluded, rank_width_median: widths[Math.floor(widths.length / 2)], rank_width_max: widths[widths.length - 1] };
  }
  function liveRows(snapshot) {
    return snapshot.protocols.filter(function (p) { return !isPreToken(p); })
      .sort(function (a, b) { return (b.mcap_usd === null ? -1 : b.mcap_usd) - (a.mcap_usd === null ? -1 : a.mcap_usd) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1); })
      .map(function (p) { return { slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }; });
  }
  function radarRow(row) {
    return {
      rank: row.rank, slug: row.slug, name: row.name, category: row.category, chains: row.chains,
      tvl_usd: row.tvl_usd, change_7d: row.change_7d, age_days: row.age_days, watchlist: row.watchlist,
      implied_value_usd: row.implied_value_usd, implied_lo_usd: row.implied_lo_usd, implied_hi_usd: row.implied_hi_usd,
      rank_lo: row.rank_lo, rank_hi: row.rank_hi, token_odds: row.token_odds,
      expected_value_usd: row.expected_value_usd, ev_rank: row.ev_rank, verdict: row.verdict,
      net_usd: row.farm.net_usd, usd_per_hour: row.farm.usd_per_hour,
      breakeven_odds: row.farm.breakeven_odds, breakeven_share: row.farm.breakeven_share,
      capital_usd: row.farm.capital_usd, gas_usd: row.farm.gas_usd, time_hours: row.farm.time_hours,
      opportunity_cost_usd: row.farm.opportunity_cost_usd, expected_farmer_value_usd: row.farm.expected_farmer_value_usd,
      odds_age_bucket: row.model.odds_age_bucket, odds_age_rate: row.model.odds_age_rate,
      odds_category_rate: row.model.odds_category_rate, farm_steps: row.farm_steps,
    };
  }
  function buildRadar(snapshot) {
    var b = buildBoard(snapshot);
    var live = liveRows(snapshot), excluded = b.excluded;
    var radar = {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: MODEL_VERSION,
      curve: { intercept: r6(b.curve.intercept), slope: r6(b.curve.slope), center: r6(b.curve.center), quad: r6(b.curve.quad), r2: r4(b.curve.r2), n: b.curve.n },
      validation: b.validation, odds_global: b.oddsGlobal, odds_buckets: b.oddsBuckets,
      odds_cv: oddsCV(snapshot), audit: b.audit,
      total_implied_usd: b.board.reduce(function (s, r) { return s + r.implied_value_usd; }, 0),
      total_expected_usd: b.board.reduce(function (s, r) { return s + r.expected_value_usd; }, 0),
      watchlist_size: snapshot.watchlist.length,
      rank_width_median: b.rank_width_median, rank_width_max: b.rank_width_max,
      rows: b.board.map(radarRow), live: live, excluded: excluded,
      training: b.fitSet.map(function (p) { return { slug: p.slug, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd }; }),
    };
    return { board: b.board, radar: radar };
  }
  globalThis.RadarModel = {
    MODEL_VERSION: MODEL_VERSION, REFERENCE_SHARE: REFERENCE_SHARE, HOUR_VALUE_USD: HOUR_VALUE_USD,
    CAPITAL_APY: CAPITAL_APY, ODDS_K: ODDS_K, ODDS_W_AGE: ODDS_W_AGE, KNN_K: KNN_K, KNN_SHRINK: KNN_SHRINK,
    LOGIT_LAM: LOGIT_LAM, BLEND_COHORT: BLEND_COHORT, BLEND_LOGIT: BLEND_LOGIT,
    BOOTSTRAP_REFITS: BOOTSTRAP_REFITS, BOOTSTRAP_SEED: BOOTSTRAP_SEED, CHAIN_GAS: CHAIN_GAS,
    ageDays: ageDays, isPreToken: isPreToken, catOf: catOf, exclusionReason: exclusionReason, isRankable: isRankable,
    olsCurve: olsCurve, quadCurve: quadCurve, fittedLogMcap: fittedLogMcap,
    validate: validate, fitPredictors: fitPredictors,
    ageBucket: ageBucket, cohortCtx: cohortCtx, knnCtx: knnCtx, logitCtx: logitCtx, blendCtx: blendCtx,
    buildOdds: buildOdds, oddsCV: oddsCV, aucBrier: aucBrier,
    gasFor: gasFor, chainOf: chainOf, capitalFor: capitalFor, holdDaysFor: holdDaysFor,
    stepText: stepText, actionFor: actionFor, farmSteps: farmSteps, farmEconomics: farmEconomics,
    verdictFor: verdictFor, bootstrapRankRanges: bootstrapRankRanges, buildBoard: buildBoard,
    liveRows: liveRows, radarRow: radarRow, buildRadar: buildRadar,
  };
})();
