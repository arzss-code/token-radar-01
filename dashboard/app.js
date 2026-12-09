(function () {
  'use strict';
  var R = window.RADAR;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  };
  var moneyFull = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var pct = function (x) { return (x * 100).toFixed(1) + '%'; };
  var ageText = function (d) { return d === null ? 'unknown' : d >= 365 ? (d / 365).toFixed(1) + 'y' : d + 'd'; };
  var chg = function (c) { return c === null ? '—' : (c > 0 ? '+' : '') + c.toFixed(1) + '%'; };

  var board = R.rows, live = R.live, excl = R.excluded;
  var wlOnBoard = board.filter(function (r) { return r.watchlist; }).length;
  var auditSum = board.length + live.length + excl.length;
  var decreasing = board.every(function (r, i) { return i === 0 || r.implied_value_usd < board[i - 1].implied_value_usd; });
  var stepsOk = board.every(function (r) { return r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every(function (s) { return s.length >= 20 && s.length <= 600; }); });
  var checks = [
    ['rows', board.length],
    ['watchlist', wlOnBoard + '/' + R.watchlist_size],
    ['audit', auditSum + ' = ' + R.audit.total],
    ['implied decreasing', decreasing ? 'yes' : 'NO'],
    ['farm steps ok', stepsOk ? 'yes' : 'NO'],
  ];
  var refitOk = false;
  if (window.RadarModel && R.training) {
    var rf = window.RadarModel.quadCurve(R.training);
    refitOk = Math.abs(rf.intercept - R.curve.intercept) < 1e-5 && Math.abs(rf.slope - R.curve.slope) < 1e-5 && Math.abs(rf.quad - R.curve.quad) < 1e-5;
  }
  checks.push(['live refit', refitOk ? 'matches shipped curve' : 'MISMATCH']);
  var allOk = wlOnBoard === R.watchlist_size && auditSum === R.audit.total && decreasing && stepsOk && refitOk;
  document.title = 'Token Launch Radar — ' + board.length + ' pre-token protocols';
  $('kicker').textContent = 'make.fun · token-radar-01 · model ' + R.model_version + ' · snapshot ' + R.as_of + ' (DefiLlama)';
  var v0 = R.validation, cv0 = R.odds_cv;
  $('kpis').innerHTML = [
    [board.length + ' ranked', wlOnBoard + '/' + R.watchlist_size + ' watchlist covered'],
    [live.length + ' live', 'set aside, never ranked'],
    [excl.length + ' excluded', board.length + ' + ' + live.length + ' + ' + excl.length + ' = ' + R.audit.total],
    [money(R.total_implied_usd) + ' implied', money(R.total_expected_usd) + ' expected'],
    [v0.curve_quadratic.walk_forward + '× / ' + v0.curve_quadratic.loo + '×', 'held-out WF / LOO · R² ' + R.curve.r2],
    ['AUC ' + cv0.five_fold.auc + ' / Brier ' + cv0.five_fold.brier, 'launch odds, 5-fold CV'],
  ].map(function (k) { return '<div class="kpi"><b>' + k[0] + '</b><span>' + k[1] + '</span></div>'; }).join('');
  var sc = $('selfcheck');
  sc.textContent = 'Self-check: ' + checks.map(function (c) { return c[0] + ' ' + c[1]; }).join(' · ');
  if (!allOk) sc.classList.add('bad');
  $('evidence').textContent = 'Evidence: quad error ' + v0.curve_quadratic.walk_forward + '× WF / ' + v0.curve_quadratic.loo + '× LOO · odds AUC ' + cv0.five_fold.auc + ' / Brier ' + cv0.five_fold.brier + ' (5-fold), ' + cv0.temporal.auc + ' / ' + cv0.temporal.brier + ' forward · rank range median ' + R.rank_width_median + ', max ' + R.rank_width_max + ' (200 refits) · placebo ' + v0.placebo_noise.walk_forward + '× / ' + v0.placebo_noise.loo + '× (control fails)';
  var topImplied = board[0];
  var topEv = board.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; })[0];
  var verdictCounts = ['FARM', 'THIN', 'SKIP'].map(function (v) {
    return v + ' ' + board.filter(function (r) { return r.verdict === v; }).length;
  }).join(', ');
  $('footer-line').textContent = 'Source: ' + R.source + '. Snapshot date ' + R.as_of + '; floor ' + moneyFull(R.floor_usd) +
    '. Implied ' + moneyFull(R.total_implied_usd) +
    ' · expected ' + moneyFull(R.total_expected_usd) + ' · top implied: ' + topImplied.name +
    ' (' + moneyFull(topImplied.implied_value_usd) + ') · top expected: ' + topEv.name +
    ' (' + moneyFull(topEv.expected_value_usd) + ') · verdicts ' + verdictCounts + '.';

  var views = ['board', 'model', 'live', 'audit'];
  function show(view) {
    views.forEach(function (v) {
      $('view-' + v).hidden = v !== view;
      var tab = document.querySelector('.tabs button[data-view="' + v + '"]');
      tab.classList.toggle('active', v === view);
      tab.setAttribute('aria-pressed', String(v === view));
    });
  }
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () { show(b.dataset.view); });
  });
  function hash() {
    var h = new URLSearchParams(location.hash.slice(1));
    var vw = h.get('view'); if (vw) show(vw);
    if (h.get('watchlist')) { $('f-watchlist').checked = true; }
    var ct = h.get('category'); if (ct) $('f-category').value = ct;
    var vd = h.get('verdict'); if (vd) $('f-verdict').value = vd;
    var dt = h.get('detail'); if (dt) openDetail(dt, true);
    renderBoard();
  }

  var sortKey = 'rank', sortDir = 1;
  var num = function (k) { return function (r) { return r[k]; }; };
  var txt = function (k) { return function (r) { return (r[k] || '').toLowerCase(); }; };
  var sorts = {
    rank: num('rank'), name: txt('name'), category: txt('category'),
    chains: function (r) { return (r.chains[0] || '').toLowerCase(); },
    tvl: num('tvl_usd'), change: function (r) { return r.change_7d === null ? -1e9 : r.change_7d; },
    age: function (r) { return r.age_days === null ? -1 : r.age_days; },
    implied: num('implied_value_usd'), odds: num('token_odds'), ev: num('expected_value_usd'),
    verdict: num('verdict'), net: num('net_usd'), hour: num('usd_per_hour'),
  };
  var td = function (x) { return '<td class="num">' + x + '</td>'; };
  var tvlBand = { '1': [1e9, 1e18], '2': [1e8, 1e9], '3': [5e7, 1e8], '4': [0, 5e7] };
  var catSel = $('f-category'), chainSel = $('f-chain');
  Array.from(new Set(board.map(function (r) { return r.category || '—'; }))).sort().forEach(function (c) {
    catSel.add(new Option(c, c === '—' ? '' : c));
  });
  Array.from(new Set(board.flatMap(function (r) { return r.chains; }))).sort().forEach(function (c) {
    chainSel.add(new Option(c, c));
  });
  function filtered() {
    var q = $('f-search').value.trim().toLowerCase();
    var cat = catSel.value, ch = chainSel.value, tvl = $('f-tvl').value;
    var ver = $('f-verdict').value, wl = $('f-watchlist').checked;
    return board.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      if (cat && (r.category || '') !== cat) return false;
      if (ch && r.chains.indexOf(ch) < 0) return false;
      if (tvl && (r.tvl_usd < tvlBand[tvl][0] || r.tvl_usd >= tvlBand[tvl][1])) return false;
      if (ver && r.verdict !== ver) return false;
      if (wl && !r.watchlist) return false;
      return true;
    });
  }
  function renderBoard() {
    var rows = filtered().slice();
    var key = sorts[sortKey];
    rows.sort(function (a, b) { return (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) * sortDir; });
    $('f-count').textContent = rows.length + ' of ' + board.length + ' rows';
    var banner = $('filter-banner');
    var watchlistOnly = $('f-watchlist').checked;
    banner.hidden = !watchlistOnly;
    if (watchlistOnly) banner.textContent = 'Watchlist only — ' + rows.length + ' of ' + board.length + ' ranked; every watchlist protocol is on the board.';
    document.querySelectorAll('#board th').forEach(function (th) {
      var active = th.dataset.sort === sortKey;
      th.classList.toggle('sorted', active);
      if (active) th.setAttribute('aria-sort', sortDir === 1 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
    $('board').querySelector('tbody').innerHTML = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '">' + td(r.rank) +
        '<td class="name"><button class="row-open" data-open="' + esc(r.slug) + '">' + esc(r.name) + '</button>' +
        (r.watchlist ? ' <span class="watch">★ watchlist</span>' : '') +
        '<span class="sub">' + esc(r.category || '—') + ' · ' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + ' · EV #' + r.ev_rank + '</span></td>' +
        td(money(r.tvl_usd)) + td(chg(r.change_7d)) + td(ageText(r.age_days)) +
        td(money(r.implied_value_usd) + '<span class="sub">' + money(r.implied_lo_usd) + ' – ' + money(r.implied_hi_usd) + '</span>') +
        td(pct(r.token_odds)) + td(money(r.expected_value_usd)) +
        '<td><span class="badge ' + r.verdict + '">' + r.verdict + '</span></td>' +
        td((r.net_usd >= 0 ? '+' : '') + moneyFull(r.net_usd)) + td('$' + r.usd_per_hour.toFixed(2)) + '</tr>';
    }).join('');
  }
  document.querySelectorAll('#board th').forEach(function (th) {
    th.addEventListener('click', function () {
      if (sortKey === th.dataset.sort) sortDir *= -1;
      else { sortKey = th.dataset.sort; sortDir = th.dataset.sort === 'name' || th.dataset.sort === 'category' || th.dataset.sort === 'chains' ? 1 : -1; }
      renderBoard();
    });
  });
  ['f-search', 'f-category', 'f-chain', 'f-tvl', 'f-verdict', 'f-watchlist'].forEach(function (id) {
    $(id).addEventListener('input', renderBoard);
  });
  $('board').addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (tr) openDetail(tr.dataset.slug);
  });

  function openDetail(slug, prominent) {
    var r = board.find(function (x) { return x.slug === slug; });
    if (!r) return;
    var logTvl = Math.log(r.tvl_usd);
    var dTvl = logTvl - R.curve.center;
    var fitted = R.curve.intercept + R.curve.slope * dTvl + R.curve.quad * dTvl * dTvl;
    var d = $('detail');
    // A #detail= link opens the detail as the view itself, above the board table.
    if (prominent) {
      document.body.classList.add('detail-mode');
      $('view-board').insertBefore(d, $('view-board').firstChild);
      ['.filters', '.tablewrap', '.hint'].forEach(function (s) { document.querySelector('#view-board ' + s).hidden = true; });
    }
    d.hidden = false;
    var de = function (k, v) { return '<dt>' + k + '</dt><dd>' + v + '</dd>'; };
    var wfr = function (a, b) { return '<div><span>' + a + '</span><span>' + b + '</span></div>'; };
    d.innerHTML =
      '<h2>#' + r.rank + ' ' + esc(r.name) + ' <span class="badge ' + r.verdict + '">' + r.verdict + '</span></h2>' +
      '<p>' + esc(r.slug) + ' · ' + esc(r.category || '—') + ' · ' + esc(r.chains.join(', ')) + ' · TVL ' + moneyFull(r.tvl_usd) +
      ' · listed ' + ageText(r.age_days) + ' ago' + (r.watchlist ? ' · ★ on the watchlist' : '') + '</p>' +
      '<div class="cols"><div><h3>Model breakdown</h3><dl>' +
      de('Implied value', moneyFull(r.implied_value_usd)) +
      de('90% interval', moneyFull(r.implied_lo_usd) + ' – ' + moneyFull(r.implied_hi_usd)) +
      de('Rank range', '#' + r.rank_lo + ' – #' + r.rank_hi) +
      de('log(TVL)', logTvl.toFixed(2)) +
      de('Fitted log(mcap)', fitted.toFixed(2) + ' = ' + R.curve.intercept + ' + ' + R.curve.slope + ' × (' + logTvl.toFixed(2) + ' − ' + R.curve.center + ') + ' + R.curve.quad + ' × (' + logTvl.toFixed(2) + ' − ' + R.curve.center + ')²') +
      de('Token odds', pct(r.token_odds) + ' — blend of cohort (age ' + esc(r.odds_age_bucket) + ' ' + pct(r.odds_age_rate) + ', category ' + pct(r.odds_category_rate) + '), nearest peers and ridge-logit') +
      de('Expected value', moneyFull(r.expected_value_usd) + ' (EV rank #' + r.ev_rank + ')') +
      '</dl></div><div><h3>Net waterfall</h3><div class="waterfall">' +
      wfr('Expected value', moneyFull(r.expected_farmer_value_usd)) +
      wfr('Gas (' + esc(r.chains[0] || 'chain') + ')', '−' + moneyFull(r.gas_usd)) +
      wfr('Capital cost (' + moneyFull(r.capital_usd) + ' deployed)', '−' + moneyFull(r.opportunity_cost_usd)) +
      wfr('Time ' + r.time_hours + 'h × $5', '−' + moneyFull(r.time_hours * 5)) +
      wfr('Net all-in · $' + r.usd_per_hour.toFixed(2) + '/hr', moneyFull(r.net_usd)) +
      '</div><dl>' +
      de('Break-even odds', r.breakeven_odds > 1 ? '>100%' : pct(r.breakeven_odds)) +
      de('Break-even share', (r.breakeven_share * 100).toFixed(4) + '% of implied value') +
      '</dl></div></div>' +
      '<h3>Farm plan — 10 costed, timed steps</h3><ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p><button id="detail-close">Close detail</button></p>';
    $('detail-close').addEventListener('click', function () {
      document.body.classList.remove('detail-mode');
      d.hidden = true;
      ['.filters', '.tablewrap', '.hint'].forEach(function (s) { document.querySelector('#view-board ' + s).hidden = false; });
    });
    window.scrollTo(0, d.offsetTop - 12);
  }

  (function () {
    var v = R.validation;
    $('model-intro').textContent = 'The size curve is fitted by least squares on the ' + R.curve.n +
      ' live-token protocols with a market cap, in every run, from this snapshot alone:';
    $('model-formula').textContent = 'log(market cap) = ' + R.curve.intercept + ' + ' + R.curve.slope +
      ' · (log(TVL) − ' + R.curve.center + ') + ' + R.curve.quad + ' · (log(TVL) − ' + R.curve.center + ')²,  R² = ' + R.curve.r2;
    $('odds-intro').textContent = 'Implied value = exp(fitted log market cap). Expected value = implied value × ' +
      'token odds. Odds are a blend: half a peer vote — 70% launch cohort (age bucket and category, shrunk to the global rate with k = 10) and 30% nearest peers (20 neighbours by TVL, category and age) — and half a ridge-logit on TVL, age, growth, chain count, peer bands and cohort rates. ' +
      'Measured honestly: 5-fold cross-validated AUC ' + R.odds_cv.five_fold.auc + ' / Brier ' + R.odds_cv.five_fold.brier +
      '; forward (temporal) AUC ' + R.odds_cv.temporal.auc + ' / Brier ' + R.odds_cv.temporal.brier +
      ' — predicting the next launch is hard, and the page says so.';
    $('range-note').textContent = 'Each row carries a 90% interval from the curve’s leave-one-out residuals ' +
      '(5th percentile ×' + v.factor_lo + ', 95th percentile ×' + v.factor_hi + '). Wide on purpose: ' +
      'the market’s dispersion, not a promise. The rank range is different: 200 bootstrap refits of the curve, ' +
      'tight because the order is a monotone transform of TVL — value uncertain, rank stable.';
    $('rejected-note').textContent = 'Rejected on at least one blind test: ' + v.rejected.join('; ') +
      '. The placebo is a control and must fail; it did (' + v.placebo_noise.walk_forward +
      '× WF / ' + v.placebo_noise.loo + '× LOO).';
    function row(name, h, kept) {
      return '<tr><td>' + name + '</td>' + td(h.loo + '×') + td(h.walk_forward + '×') + '<td>' + kept + '</td></tr>';
    }
    var spec = [
      ['Flat median', v.flat_median, 'baseline'],
      ['Log-log curve', v.curve, 'size curve'],
      ['Curve + quadratic', v.curve_quadratic, 'quadratic log-TVL term'],
      ['Curve + category k=10', v.curve_cat_k10, 'category offsets k=10'],
      ['Curve + category k=30', v.curve_cat_k30, 'category offsets k=30'],
      ['Curve + growth', v.curve_growth, 'growth term'],
      ['Curve + age', v.curve_age, 'age term'],
      ['Curve + growth + age', v.curve_growth_age, 'growth + age'],
      ['Category median', v.category_median_multiple, 'category median'],
      ['Placebo noise (20 seeds)', v.placebo_noise, 'placebo noise'],
    ];
    function keptFor(label) {
      if (label === 'baseline') return 'baseline';
      if (v.kept.indexOf(label) >= 0) return 'KEPT';
      if (label === 'placebo noise') return 'rejected (control)';
      return 'rejected';
    }
    $('valid-table').innerHTML = '<div class="tablewrap"><table><thead><tr><th>Term</th><th>LOO</th><th>WF</th><th>Kept?</th></tr></thead><tbody>' +
      spec.map(function (sp) { return row(sp[0], sp[1], keptFor(sp[2])); }).join('') +
      '</tbody></table></div><p>Kept: ' + esc(v.kept.join('; ') || 'none') + '. Rejected: ' + esc(v.rejected.join('; ')) + '.</p>';
    $('odds-table').innerHTML = '<div class="tablewrap"><table><thead><tr><th>Age bucket</th><th>Protocols</th><th>Token</th><th>Raw</th><th>Shrunk</th></tr></thead><tbody>' +
      R.odds_buckets.map(function (b) {
        return '<tr><td>' + esc(b.bucket) + '</td>' + td(b.n) + td(b.with_token) + td(pct(b.raw_rate)) + td(pct(b.shrunk_rate)) + '</tr>';
      }).join('') + '</tbody></table></div><p>Global token share ' + pct(R.odds_global) + '. Age-bucket rates are the cohort half of each row’s odds; the rest is peer kNN plus ridge-logit.</p>';
  })();

  (function () {
    $('live-intro').textContent = live.length + ' protocols already have a token. They are never ' +
      'mixed into the ranked board; market caps are shown as stated. The curve is fitted on the ' +
      R.curve.n + ' of them with a market cap.';
    $('livetable').querySelector('tbody').innerHTML = live.map(function (p) {
      var ratio = p.mcap_usd === null ? '—' : (p.mcap_usd / p.tvl_usd).toFixed(2) + '×';
      return '<tr><td class="name">' + esc(p.name) + '<span class="sub">' + esc(p.slug) + '</span></td>' +
        '<td>' + esc(p.category || '—') + '</td><td>' + esc(p.chains.slice(0, 2).join(', ')) + '</td>' +
        td(money(p.tvl_usd)) + td(p.mcap_usd === null ? '—' : money(p.mcap_usd)) + td(ratio) + td(chg(p.change_7d)) + '</tr>';
    }).join('');
  })();

  (function () {
    $('audit-title').textContent = R.audit.total + ' audit — every protocol accounted for';
    $('audit-line').textContent = R.audit.total + ' protocols: ' + board.length + ' ranked + ' + live.length +
      ' live-token + ' + excl.length + ' excluded (' + R.audit.by_reason.map(function (r) { return r.reason + ' ' + r.n; }).join(', ') + ').';
    $('excluded').querySelector('tbody').innerHTML = excl.map(function (p) {
      return '<tr><td class="name">' + esc(p.name) + '<span class="sub">' + esc(p.slug) + '</span></td>' +
        '<td>' + esc(p.category || '—') + '</td>' + td(money(p.tvl_usd)) + '<td>' + esc(p.reason) + '</td></tr>';
    }).join('');
  })();

  hash();
  window.addEventListener('hashchange', hash);
})();
