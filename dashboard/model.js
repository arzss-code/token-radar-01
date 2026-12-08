// Token Launch Radar, model radar-5: one model file, run by main.ts and by the
// dashboard page itself (the page refits the curve live from the training set
// in data.js and checks it against the shipped fit).
(function () {
  'use strict';
  var MODEL_VERSION = 'radar-5';
  var REFERENCE_SHARE = 0.00001;
  var HOUR_VALUE_USD = 5;
  var CAPITAL_APY = 0.05;
  var ODDS_K = 10;
  var ODDS_W_AGE = 0.6;
  var BOOTSTRAP_REFITS = 200;
  var BOOTSTRAP_SEED = 20261208;
  var DAY_MS = 86400000;
  var round4 = function (n) { return Math.round(n * 1e4) / 1e4; };
  var round6 = function (n) { return Math.round(n * 1e6) / 1e6; };
  var round2 = function (n) { return Math.round(n * 100) / 100; };
  function finite(value, fallback) {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }
  function ageDays(asOf, listedAt) {
    if (listedAt === null) return null;
    var a = Date.parse(asOf + 'T00:00:00Z');
    var b = Date.parse(listedAt + 'T00:00:00Z');
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return Math.max(0, Math.floor((a - b) / DAY_MS));
  }
  function isPreToken(p) {
    return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
  }
  var VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
  var WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
  var EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
  function exclusionReason(p) {
    if (p.category === 'CEX') return 'exchange';
    if (p.category === 'Bridge' || p.category === 'Canonical Bridge' || p.category === 'Cross Chain Bridge') return 'bridged product';
    if (VERSIONED.test(p.name)) return 'versioned pool';
    if (WRAPPED_WORD.test(p.name)) return 'wrapped/staked product';
    if (EXCHANGES.some(function (e) { return p.name.startsWith(e); })) return 'exchange-branded product';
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
  var ageFrac = function (asOf, p) {
    var a = ageDays(asOf, p.listed_at);
    return Math.min(a === null ? 365 : a, 1095) / 1095;
  };
  function medianFold(preds, actuals) {
    var e = preds.map(function (pr, i) { return Math.exp(Math.abs(Math.log(pr) - Math.log(actuals[i]))); });
    e.sort(function (a, b) { return a - b; });
    return e[Math.floor(e.length / 2)];
  }
  function shrunkOffsets(train, fit, k) {
    var acc = new Map();
    for (var i = 0; i < train.length; i++) {
      var p = train[i];
      var r = Math.log(p.mcap_usd) - fittedLogMcap(fit, p.tvl_usd);
      var c = p.category === null ? 'null' : p.category;
      var v = acc.get(c) || { s: 0, n: 0 };
      v.s += r; v.n += 1;
      acc.set(c, v);
    }
    var out = new Map();
    acc.forEach(function (v, c) { out.set(c, v.s / (v.n + k)); });
    return out;
  }
  function noiseFor(slug, seed) {
    var s = seed || 0;
    var h = 2166136261 ^ Math.imul(s + 1, 2654435761);
    for (var i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 16777619); }
    var x = h >>> 0;
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296 - 0.5;
  }
  function placeboMedian(fitSet, dated, half) {
    var loos = [];
    var wfs = [];
    for (var seed = 0; seed < 20; seed++) {
      var preds = [];
      var acts = [];
      for (var i = 0; i < fitSet.length; i++) {
        var train = fitSet.filter(function (_, j) { return j !== i; });
        var fit = olsCurve(train);
        var p = fitSet[i];
        preds.push(Math.exp(fit.intercept + fit.slope * Math.log(p.tvl_usd) + 0.6 * noiseFor(p.slug, seed)));
        acts.push(p.mcap_usd);
      }
      loos.push(medianFold(preds, acts));
      var trainW = dated.slice(0, half);
      var testW = dated.slice(half);
      var fitW = olsCurve(trainW);
      wfs.push(medianFold(testW.map(function (p) { return Math.exp(fitW.intercept + fitW.slope * Math.log(p.tvl_usd) + 0.6 * noiseFor(p.slug, seed)); }), testW.map(function (p) { return p.mcap_usd; })));
    }
    loos.sort(function (a, b) { return a - b; });
    wfs.sort(function (a, b) { return a - b; });
    return { loo: round4(loos[10]), walk_forward: round4(wfs[10]) };
  }
  function fitPredictors(train, asOf) {
    var curve = olsCurve(train);
    var quad = quadCurve(train);
    var flat = (function () {
      var ms = train.map(function (p) { return p.mcap_usd; }).sort(function (a, b) { return a - b; });
      return ms[Math.floor(ms.length / 2)];
    })();
    var cat10 = shrunkOffsets(train, curve, 10);
    var cat30 = shrunkOffsets(train, curve, 30);
    var joint = function (useG, useA) {
      var X = train.map(function (p) {
        return [1, Math.log(p.tvl_usd)].concat(useG ? [clampGrowth(p)] : []).concat(useA ? [ageFrac(asOf, p)] : []);
      });
      var beta = olsJoint(X, train.map(function (p) { return Math.log(p.mcap_usd); }));
      return function (p) {
        var x = [1, Math.log(p.tvl_usd)].concat(useG ? [clampGrowth(p)] : []).concat(useA ? [ageFrac(asOf, p)] : []);
        return Math.exp(x.reduce(function (s, v, j) { return s + v * beta[j]; }, 0));
      };
    };
    var catMedian = (function () {
      var byCat = new Map();
      for (var i = 0; i < train.length; i++) {
        var p = train[i];
        var arr = byCat.get(p.category === null ? 'null' : p.category) || [];
        arr.push(p.mcap_usd / p.tvl_usd);
        byCat.set(p.category === null ? 'null' : p.category, arr);
      }
      var med = new Map();
      byCat.forEach(function (v, c) { v.sort(function (a, b) { return a - b; }); med.set(c, v[Math.floor(v.length / 2)]); });
      var all = train.map(function (p) { return p.mcap_usd / p.tvl_usd; }).sort(function (a, b) { return a - b; });
      var glob = all[Math.floor(all.length / 2)];
      return function (p) { return (med.get(p.category === null ? 'null' : p.category) || glob) * p.tvl_usd; };
    })();
    return {
      flat: function () { return flat; },
      curve: function (p) { return Math.exp(fittedLogMcap(curve, p.tvl_usd)); },
      quad: function (p) { return Math.exp(fittedLogMcap(quad, p.tvl_usd)); },
      cat10: function (p) { return Math.exp(fittedLogMcap(curve, p.tvl_usd) + (cat10.get(p.category === null ? 'null' : p.category) || 0)); },
      cat30: function (p) { return Math.exp(fittedLogMcap(curve, p.tvl_usd) + (cat30.get(p.category === null ? 'null' : p.category) || 0)); },
      growth: joint(true, false),
      age: joint(false, true),
      growthAge: joint(true, true),
      catMedian: catMedian,
    };
  }
  function validate(fitSet, asOf) {
    var names = ['flat', 'curve', 'quad', 'cat10', 'cat30', 'growth', 'age', 'growthAge', 'catMedian'];
    var loo = {};
    for (var ni = 0; ni < names.length; ni++) {
      var name = names[ni];
      var preds = [];
      var acts = [];
      for (var i = 0; i < fitSet.length; i++) {
        var train = fitSet.filter(function (_, j) { return j !== i; });
        var pred = fitPredictors(train, asOf)[name];
        preds.push(pred(fitSet[i]));
        acts.push(fitSet[i].mcap_usd);
      }
      loo[name] = medianFold(preds, acts);
    }
    var dated = fitSet.filter(function (p) { return p.listed_at !== null; }).sort(function (a, b) { return a.listed_at < b.listed_at ? -1 : 1; });
    var half = Math.floor(dated.length / 2);
    var trainW = dated.slice(0, half);
    var testW = dated.slice(half);
    var wfPreds = fitPredictors(trainW, asOf);
    var wf = {};
    for (var nj = 0; nj < names.length; nj++) {
      var nm = names[nj];
      wf[nm] = medianFold(testW.map(function (p) { return wfPreds[nm](p); }), testW.map(function (p) { return p.mcap_usd; }));
    }
    var placebo = placeboMedian(fitSet, dated, half);
    var beatsCurve = function (nm) { return loo[nm] < loo.curve && wf[nm] < wf.curve; };
    var curveBeatsFlat = loo.curve < loo.flat && wf.curve < wf.flat;
    var kept = [];
    var rejected = [];
    var labels = {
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
    if (curveBeatsFlat) kept.push(labels.curve); else rejected.push(labels.curve);
    var cands = ['quad', 'cat10', 'cat30', 'growth', 'age', 'growthAge', 'catMedian'];
    for (var ci = 0; ci < cands.length; ci++) {
      if (beatsCurve(cands[ci])) kept.push(labels[cands[ci]]); else rejected.push(labels[cands[ci]]);
    }
    if (placebo.loo < loo.curve && placebo.walk_forward < wf.curve) kept.push(labels.placebo + ' (WARNING: beat the curve)');
    else rejected.push(labels.placebo);
    var finalName = beatsCurve('quad') ? 'quad' : 'curve';
    var residuals = [];
    for (var ri = 0; ri < fitSet.length; ri++) {
      var tr = fitSet.filter(function (_, j) { return j !== ri; });
      var pr = fitPredictors(tr, asOf)[finalName](fitSet[ri]);
      residuals.push(Math.log(fitSet[ri].mcap_usd) - Math.log(pr));
    }
    residuals.sort(function (a, b) { return a - b; });
    var p5 = residuals[Math.floor(0.05 * (residuals.length - 1))];
    var p95 = residuals[Math.floor(0.95 * (residuals.length - 1))];
    var t = { metric: 'median fold error = median(exp(|log predicted - log actual|)); lower is better, 1 is perfect' };
    [['flat_median', 'flat'], ['curve', 'curve'], ['curve_quadratic', 'quad'], ['curve_cat_k10', 'cat10'], ['curve_cat_k30', 'cat30'], ['curve_growth', 'growth'], ['curve_age', 'age'], ['curve_growth_age', 'growthAge'], ['category_median_multiple', 'catMedian']].forEach(function (sp) { t[sp[0]] = { loo: round4(loo[sp[1]]), walk_forward: round4(wf[sp[1]]) }; });
    t.placebo_noise = placebo; t.kept = kept; t.rejected = rejected;
    t.residual_p5 = round4(p5); t.residual_p95 = round4(p95);
    t.factor_lo = round4(Math.exp(p5)); t.factor_hi = round4(Math.exp(p95));
    return t;
  }
  var ODDS_K = 10;
  var ODDS_W_AGE = 0.6;
  var BOOTSTRAP_REFITS = 200;
  var BOOTSTRAP_SEED = 20261208;
  function ageBucket(age) {
    if (age === null) return 'unknown';
    if (age < 180) return '0-180d';
    if (age < 365) return '180-365d';
    if (age < 730) return '365-730d';
    if (age < 1100) return '730-1100d';
    return '>1100d';
  }
  function oddsCtx(peers, asOf, global) {
    var bAcc = new Map(), cAcc = new Map();
    for (var i = 0; i < peers.length; i++) {
      var p = peers[i];
      var b = ageBucket(ageDays(asOf, p.listed_at));
      var bv = bAcc.get(b) || { n: 0, live: 0 }; bv.n++; if (!isPreToken(p)) bv.live++; bAcc.set(b, bv);
      var c = p.category === null ? 'null' : p.category;
      var cv = cAcc.get(c) || { n: 0, live: 0 }; cv.n++; if (!isPreToken(p)) cv.live++; cAcc.set(c, cv);
    }
    var order = ['0-180d', '180-365d', '365-730d', '730-1100d', '>1100d', 'unknown'];
    var buckets = order.filter(function (b) { return bAcc.has(b); }).map(function (b) {
      var v = bAcc.get(b);
      return { bucket: b, n: v.n, with_token: v.live, raw_rate: round4(v.live / v.n), shrunk_rate: round4((v.live + ODDS_K * global) / (v.n + ODDS_K)) };
    });
    function shrunk(acc, key) { var v = acc.get(key); return v === undefined ? global : (v.live + ODDS_K * global) / (v.n + ODDS_K); }
    function rateFor(p, age) {
      var ar = shrunk(bAcc, ageBucket(age));
      var cr = shrunk(cAcc, p.category === null ? 'null' : p.category);
      var o = ODDS_W_AGE * ar + (1 - ODDS_W_AGE) * cr;
      return { odds: Math.min(0.99, Math.max(0.01, o)), bucket: ageBucket(age), ageRate: round4(ar), catRate: round4(cr) };
    }
    return { buckets: buckets, rateFor: rateFor };
  }
  function buildOdds(snapshot) {
    var g = snapshot.protocols.filter(function (p) { return !isPreToken(p); }).length / snapshot.protocols.length;
    var ctx = oddsCtx(snapshot.protocols, snapshot.as_of, g);
    return { global: round4(g), buckets: ctx.buckets, rateFor: ctx.rateFor };
  }
  function aucBrier(preds, acts) {
    var pos = [], neg = [], brier = 0;
    for (var i = 0; i < preds.length; i++) { brier += (preds[i] - acts[i]) * (preds[i] - acts[i]); (acts[i] === 1 ? pos : neg).push(preds[i]); }
    var auc = 0, pairs = 0;
    for (var a = 0; a < pos.length; a++) for (var b = 0; b < neg.length; b++) { pairs++; if (pos[a] > neg[b]) auc += 1; else if (pos[a] === neg[b]) auc += 0.5; }
    return { auc: round4(pairs === 0 ? 0.5 : auc / pairs), brier: round4(brier / preds.length) };
  }
  function oddsCV(snapshot) {
    var all = snapshot.protocols.slice().sort(function (a, b) { return a.slug < b.slug ? -1 : 1; });
    var preds = [], acts = [];
    for (var f = 0; f < 5; f++) {
      var test = all.filter(function (_, i) { return i % 5 === f; });
      var train = all.filter(function (_, i) { return i % 5 !== f; });
      var g = train.filter(function (p) { return !isPreToken(p); }).length / train.length;
      var ctx = oddsCtx(train, snapshot.as_of, g);
      for (var t = 0; t < test.length; t++) { preds.push(ctx.rateFor(test[t], ageDays(snapshot.as_of, test[t].listed_at)).odds); acts.push(isPreToken(test[t]) ? 0 : 1); }
    }
    var dated = all.filter(function (p) { return p.listed_at !== null; }).sort(function (a, b) { return a.listed_at < b.listed_at ? -1 : 1; });
    var half = Math.floor(dated.length / 2);
    var tr = dated.slice(0, half), te = dated.slice(half);
    var g2 = tr.filter(function (p) { return !isPreToken(p); }).length / tr.length;
    var ctx2 = oddsCtx(tr, snapshot.as_of, g2);
    var tp = te.map(function (p) { return ctx2.rateFor(p, ageDays(snapshot.as_of, p.listed_at)).odds; });
    var ta = te.map(function (p) { return isPreToken(p) ? 0 : 1; });
    return { five_fold: aucBrier(preds, acts), temporal: aucBrier(tp, ta) };
  }
  var CHAIN_GAS = {
    ethereum: { fund: 5, setup: 8, action: 4 },
    arbitrum: { fund: 0.3, setup: 0.5, action: 0.2 },
    optimism: { fund: 0.3, setup: 0.5, action: 0.2 },
    base: { fund: 0.3, setup: 0.5, action: 0.2 },
    polygon: { fund: 0.1, setup: 0.2, action: 0.1 },
    bsc: { fund: 0.3, setup: 0.3, action: 0.15 },
    bnb: { fund: 0.3, setup: 0.3, action: 0.15 },
    binance: { fund: 0.3, setup: 0.3, action: 0.15 },
    solana: { fund: 0.05, setup: 0.1, action: 0.03 },
    tron: { fund: 1, setup: 1, action: 0.5 },
    avalanche: { fund: 0.3, setup: 0.5, action: 0.2 },
    sui: { fund: 0.1, setup: 0.2, action: 0.05 },
    aptos: { fund: 0.1, setup: 0.2, action: 0.05 },
  };
  var DEFAULT_GAS = { fund: 1, setup: 1, action: 0.5 };
  function gasFor(chain) {
    if (!chain) return DEFAULT_GAS;
    var c = String(chain).toLowerCase().replace(/[^a-z]/g, '');
    return CHAIN_GAS[c] || DEFAULT_GAS;
  }
  function chainOf(p) { return p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5000000000) return 250;
    if (p.tvl_usd >= 1000000000) return 150;
    if (p.tvl_usd >= 100000000) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function stepText(text, cost, time) {
    var s = text + ' Cost: ' + cost + '. Time: ' + time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + ' Keep the position and check the protocol\'s own page.';
    return s;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase(), name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Lend $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the deposit earning.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Add $' + capital + ' of liquidity to ' + name + '\'s main pool on ' + chain + ' and leave the position in place.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ', then use the bridged funds inside its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + ' of the chain\'s staking asset through ' + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
    if (c.indexOf('prediction') >= 0) return 'Fund ' + name + ' with $' + capital + ' and take one position in an open market.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + ' of the protocol\'s yield-bearing asset on ' + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and leave the position open.';
  }
  function farmSteps(p, age) {
    var chain = chainOf(p), capital = capitalFor(p), hold = holdDaysFor(age), weeks = Math.ceil(hold / 7), gas = gasFor(chain);
    return [
      stepText('Open a fresh wallet for this farm only and keep its seed phrase offline, never in a chat or a screenshot', 'no fee to create the wallet', '5 minutes'),
      stepText('Fund the wallet on ' + chain + ' with the farm capital plus a gas buffer, using a route you have used before', '$' + capital + ' of capital plus about $' + gas.fund + ' of gas money', '10 minutes'),
      stepText(actionFor(p, capital, chain), '$' + capital + ' deployed and about $' + gas.setup + ' of gas', '15 minutes to set up'),
      stepText('Make one second, smaller real action in ' + p.name + ' a few days later, such as a top-up, swap, borrow, or vote, so the wallet is not a one-transaction account', 'about $' + gas.action + ' of gas', '10 minutes'),
      stepText('Return once a week and do one real action so the activity spans several snapshots instead of a single day', 'about $' + gas.action + ' of gas a week', '10 minutes a week'),
      stepText('Once a month, check the position size, rewards balance, and any protocol announcement from its official channels', 'no fee to check', '10 minutes a month'),
      stepText('If the protocol runs governance, quests, or a testnet, complete one genuine task rather than repeating empty transactions', 'about $' + gas.action + ' of gas', '15 minutes'),
      stepText('Keep the position open for at least ' + hold + ' days; airdrop snapshots reward persistence, not one-day deposits', 'the $' + capital + ' stays deployed for ' + weeks + ' weeks', hold + ' days'),
      stepText('Before claiming anything, open ' + p.name + '\'s own points or rewards page and only ever follow a link the protocol itself publishes', 'no fee to check, and never pay to claim', '10 minutes'),
      stepText('Record the wallet, dates, capital, gas, and every transaction hash in a farm log so the position can be repeated or unwound cleanly', 'nothing but the log', '5 minutes'),
    ];
  }
  function farmEconomics(p, age, odds, implied) {
    var capital = capitalFor(p), hold = holdDaysFor(age), weeks = Math.ceil(hold / 7), gas = gasFor(chainOf(p));
    var gasCost = round2(gas.fund + gas.setup + gas.action + gas.action * weeks + gas.action);
    var timeHours = round2(80 / 60 + (10 / 60) * weeks);
    var opp = round2(capital * CAPITAL_APY * (hold / 365));
    var expected = odds * REFERENCE_SHARE * implied;
    var net = round2(expected - gasCost - opp - timeHours * HOUR_VALUE_USD);
    var uph = round2((expected - gasCost - opp) / timeHours);
    return {
      capital_usd: capital, gas_usd: gasCost, time_hours: timeHours,
      opportunity_cost_usd: opp, expected_farmer_value_usd: round2(expected),
      net_usd: net, usd_per_hour: uph,
      breakeven_odds: round4((gasCost + opp) / (REFERENCE_SHARE * implied)),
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
    var liveCount = snapshot.protocols.filter(function (p) { return !isPreToken(p); }).length;
    var byReason = [];
    for (var ei = 0; ei < excluded.length; ei++) {
      var er = byReason.find(function (r) { return r.reason === excluded[ei].reason; });
      if (er) er.n += 1; else byReason.push({ reason: excluded[ei].reason, n: 1 });
    }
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
        tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d, mcap_usd: s.p.mcap_usd, listed_at: s.p.listed_at,
        gecko_id: s.p.gecko_id, symbol: s.p.symbol, token_status: 'pre-token', watchlist: watch.has(s.p.slug),
        age_days: s.age, implied_value_usd: s.implied, implied_lo_usd: s.impliedLo, implied_hi_usd: s.impliedHi,
        rank_lo: rg.lo, rank_hi: rg.hi, token_odds: round4(s.odds.odds),
        expected_value_usd: Math.round(s.implied * s.odds.odds), ev_rank: evRank.get(s.p.slug), verdict: s.verdict,
        model: {
          intercept: round6(curve.intercept), slope: round6(curve.slope), center: round6(curve.center), quad: round6(curve.quad),
          log_tvl: round4(Math.log(s.p.tvl_usd)), fitted_log_mcap: round4(fittedLogMcap(curve, s.p.tvl_usd)),
          odds_age_bucket: s.odds.bucket, odds_age_rate: s.odds.ageRate, odds_category_rate: s.odds.catRate, age_days: s.age,
        },
        farm: s.farm, farm_steps: farmSteps(s.p, s.age),
      };
    });
    return { board: board, curve: curve, validation: validation, oddsGlobal: odds.global, oddsBuckets: odds.buckets, audit: audit, fitSet: fitSet };
  }
  function liveRows(snapshot) {
    return snapshot.protocols.filter(function (p) { return !isPreToken(p); })
      .sort(function (a, b) { return (b.mcap_usd === null ? -1 : b.mcap_usd) - (a.mcap_usd === null ? -1 : a.mcap_usd) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1); })
      .map(function (p) { return { slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, age_days: ageDays(snapshot.as_of, p.listed_at) }; });
  }
  function excludedRows(snapshot) {
    return snapshot.protocols.filter(function (p) { return isPreToken(p) && !isRankable(p); })
      .map(function (p) { return { slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: exclusionReason(p) }; })
      .sort(function (a, b) { return b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1); });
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
    var live = liveRows(snapshot), excluded = excludedRows(snapshot);
    var radar = {
      as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: MODEL_VERSION,
      curve: { intercept: round6(b.curve.intercept), slope: round6(b.curve.slope), center: round6(b.curve.center), quad: round6(b.curve.quad), r2: round4(b.curve.r2), n: b.curve.n },
      validation: b.validation, odds_global: b.oddsGlobal, odds_buckets: b.oddsBuckets,
      odds_cv: oddsCV(snapshot), chain_gas: CHAIN_GAS, audit: b.audit,
      total_implied_usd: b.board.reduce(function (s, r) { return s + r.implied_value_usd; }, 0),
      total_expected_usd: b.board.reduce(function (s, r) { return s + r.expected_value_usd; }, 0),
      board_size: b.board.length, watchlist_size: snapshot.watchlist.length,
      live_size: live.length, excluded_size: excluded.length,
      rows: b.board.map(radarRow), live: live, excluded: excluded,
      training: b.fitSet.map(function (p) { return { slug: p.slug, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, listed_at: p.listed_at, category: p.category }; }),
    };
    return { board: b.board, radar: radar };
  }
  globalThis.RadarModel = {
    MODEL_VERSION: MODEL_VERSION, REFERENCE_SHARE: REFERENCE_SHARE, HOUR_VALUE_USD: HOUR_VALUE_USD,
    CAPITAL_APY: CAPITAL_APY, ODDS_K: ODDS_K, ODDS_W_AGE: ODDS_W_AGE,
    BOOTSTRAP_REFITS: BOOTSTRAP_REFITS, BOOTSTRAP_SEED: BOOTSTRAP_SEED, CHAIN_GAS: CHAIN_GAS,
    ageDays: ageDays, isPreToken: isPreToken, exclusionReason: exclusionReason, isRankable: isRankable,
    olsCurve: olsCurve, quadCurve: quadCurve, fittedLogMcap: fittedLogMcap,
    validate: validate, fitPredictors: fitPredictors,
    ageBucket: ageBucket, buildOdds: buildOdds, oddsCV: oddsCV, aucBrier: aucBrier,
    gasFor: gasFor, chainOf: chainOf, capitalFor: capitalFor, holdDaysFor: holdDaysFor,
    stepText: stepText, actionFor: actionFor, farmSteps: farmSteps, farmEconomics: farmEconomics,
    verdictFor: verdictFor, bootstrapRankRanges: bootstrapRankRanges, buildBoard: buildBoard,
    liveRows: liveRows, excludedRows: excludedRows, radarRow: radarRow, buildRadar: buildRadar,
  };
})();
