// Token Launch Radar dashboard: static, no framework, no network.
// Reads window.RADAR from ../data.js and renders board, detail, live, audit and sandbox.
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

  // ---- KPI strip + self-check (computed live from the data, not typed in) ----
  var board = R.rows, live = R.live, excl = R.excluded;
  var wlOnBoard = board.filter(function (r) { return r.watchlist; }).length;
  var auditSum = board.length + live.length + excl.length;
  var decreasing = board.every(function (r, i) { return i === 0 || r.implied_value_usd < board[i - 1].implied_value_usd; });
  var stepsOk = board.every(function (r) { return r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every(function (s) { return s.length >= 20 && s.length <= 600; }); });
  var checks = [
    ['board rows', board.length + ''],
    ['watchlist', wlOnBoard + '/' + R.watchlist_size],
    ['audit', auditSum + ' = ' + R.audit.total],
    ['implied strictly decreasing', decreasing ? 'yes' : 'NO'],
    ['farm steps 3–12, 20–600 chars', stepsOk ? 'yes' : 'NO'],
  ];
  var allOk = wlOnBoard === R.watchlist_size && auditSum === R.audit.total && decreasing && stepsOk;
  document.title = 'Token Launch Radar — ' + board.length + ' pre-token protocols, fitted and odds-weighted';
  $('kicker').textContent = 'make.fun · token-radar-01 · model ' + R.model_version + ' · snapshot ' + R.as_of + ' (DefiLlama)';
  $('kpis').innerHTML = [
    [board.length + ' ranked', wlOnBoard + '/' + R.watchlist_size + ' watchlist covered'],
    [live.length + ' live', 'tokens set aside, never ranked'],
    [excl.length + ' excluded', board.length + ' + ' + live.length + ' + ' + excl.length + ' = ' + R.audit.total + ' audited'],
    [money(R.total_implied_usd) + ' implied', money(R.total_expected_usd) + ' expected value'],
    [R.validation.curve_quadratic.walk_forward + '× / ' + R.validation.curve_quadratic.loo + '×', 'held-out error WF / LOO · R² ' + R.curve.r2],
  ].map(function (k) { return '<div class="kpi"><b>' + k[0] + '</b><span>' + k[1] + '</span></div>'; }).join('');
  var sc = $('selfcheck');
  sc.textContent = 'Self-check: ' + checks.map(function (c) { return c[0] + ' ' + c[1]; }).join(' · ');
  if (!allOk) sc.classList.add('bad');
  var topImplied = board[0];
  var topEv = board.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; })[0];
  var verdictCounts = ['FARM', 'THIN', 'SKIP'].map(function (v) {
    return v + ' ' + board.filter(function (r) { return r.verdict === v; }).length;
  }).join(', ');
  $('footer-line').textContent = 'Source: ' + R.source + '. Snapshot date ' + R.as_of + '; floor ' + moneyFull(R.floor_usd) +
    '. Board ' + board.length + ' rows · total implied ' + moneyFull(R.total_implied_usd) +
    ' · total expected ' + moneyFull(R.total_expected_usd) + ' · top by implied value: ' + topImplied.name +
    ' (' + moneyFull(topImplied.implied_value_usd) + ') · top by expected value: ' + topEv.name +
    ' (' + moneyFull(topEv.expected_value_usd) + ') · verdicts ' + verdictCounts + '.';

  // ---- Tabs + hash routing ----
  var views = ['board', 'model', 'live', 'audit', 'sandbox'];
  function show(view) {
    views.forEach(function (v) {
      $('view-' + v).hidden = v !== view;
      var tab = document.querySelector('.tabs button[data-view="' + v + '"]');
      tab.classList.toggle('active', v === view);
      tab.setAttribute('aria-pressed', v === view ? 'true' : 'false');
    });
  }
  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () { show(b.dataset.view); });
  });
  function hash() {
    var h = new URLSearchParams(location.hash.slice(1));
    if (h.get('view')) show(h.get('view'));
    if (h.get('watchlist')) { $('f-watchlist').checked = true; }
    if (h.get('category')) { $('f-category').value = h.get('category'); }
    if (h.get('verdict')) { $('f-verdict').value = h.get('verdict'); }
    if (h.get('detail')) openDetail(h.get('detail'), true);
    renderBoard();
  }

  // ---- Board: filters + sorting ----
  var sortKey = 'rank', sortDir = 1;
  var sorts = {
    rank: function (r) { return r.rank; }, name: function (r) { return r.name.toLowerCase(); },
    category: function (r) { return (r.category || '').toLowerCase(); },
    chains: function (r) { return (r.chains[0] || '').toLowerCase(); },
    tvl: function (r) { return r.tvl_usd; }, change: function (r) { return r.change_7d === null ? -1e9 : r.change_7d; },
    age: function (r) { return r.age_days === null ? -1 : r.age_days; },
    implied: function (r) { return r.implied_value_usd; }, odds: function (r) { return r.token_odds; },
    ev: function (r) { return r.expected_value_usd; }, verdict: function (r) { return r.verdict; },
    net: function (r) { return r.net_usd; }, hour: function (r) { return r.usd_per_hour; },
  };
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
      if (tvl === '1' && r.tvl_usd < 1e9) return false;
      if (tvl === '2' && (r.tvl_usd < 1e8 || r.tvl_usd >= 1e9)) return false;
      if (tvl === '3' && (r.tvl_usd < 5e7 || r.tvl_usd >= 1e8)) return false;
      if (tvl === '4' && r.tvl_usd >= 5e7) return false;
      if (ver && r.verdict !== ver) return false;
      if (wl && !r.watchlist) return false;
      return true;
    });
  }
  function renderBoard() {
    var rows = filtered().slice();
    var key = sorts[sortKey];
    rows.sort(function (a, b) {
      var x = key(a), y = key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sortDir;
    });
    $('f-count').textContent = rows.length + ' of ' + board.length + ' rows';
    var banner = $('filter-banner');
    var watchlistOnly = $('f-watchlist').checked;
    banner.hidden = !watchlistOnly;
    if (watchlistOnly) banner.textContent = 'Watchlist only — ' + rows.length + ' of ' + board.length + ' ranked protocols; every watchlist protocol is on the board.';
    document.querySelectorAll('#board th').forEach(function (th) {
      var active = th.dataset.sort === sortKey;
      th.classList.toggle('sorted', active);
      if (active) th.setAttribute('aria-sort', sortDir === 1 ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    });
    $('board').querySelector('tbody').innerHTML = rows.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
        '<td class="name"><button type="button" class="row-open" data-open="' + esc(r.slug) + '">' + esc(r.name) + '</button>' +
        (r.watchlist ? ' <span class="watch">★ watchlist</span>' : '') +
        '<span class="sub">' + esc(r.category || '—') + ' · ' + esc(r.chains.slice(0, 2).join(', ')) + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') + ' · EV #' + r.ev_rank + '</span></td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td><td class="num">' + chg(r.change_7d) + '</td>' +
        '<td class="num">' + ageText(r.age_days) + '</td>' +
        '<td class="num">' + money(r.implied_value_usd) + '<span class="sub">' + money(r.implied_lo_usd) + ' – ' + money(r.implied_hi_usd) + '</span></td>' +
        '<td class="num">' + pct(r.token_odds) + '</td>' +
        '<td class="num">' + money(r.expected_value_usd) + '</td>' +
        '<td><span class="badge ' + r.verdict + '">' + r.verdict + '</span></td>' +
        '<td class="num">' + (r.net_usd >= 0 ? '+' : '') + moneyFull(r.net_usd) + '</td>' +
        '<td class="num">$' + r.usd_per_hour.toFixed(2) + '</td></tr>';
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

  // ---- Detail view ----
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
      var sec = $('view-board');
      sec.insertBefore(d, sec.firstChild);
      document.querySelector('#view-board .filters').hidden = true;
      document.querySelector('#view-board .tablewrap').hidden = true;
      document.querySelector('#view-board .hint').hidden = true;
    }
    d.hidden = false;
    d.innerHTML =
      '<h2>#' + r.rank + ' ' + esc(r.name) + ' <span class="badge ' + r.verdict + '">' + r.verdict + '</span></h2>' +
      '<p>' + esc(r.slug) + ' · ' + esc(r.category || '—') + ' · ' + esc(r.chains.join(', ')) + ' · TVL ' + moneyFull(r.tvl_usd) +
      ' · listed ' + ageText(r.age_days) + ' ago' + (r.watchlist ? ' · ★ on the watchlist' : '') + '</p>' +
      '<div class="cols"><div><h3>Model breakdown</h3><dl>' +
      '<dt>Implied value</dt><dd>' + moneyFull(r.implied_value_usd) + '</dd>' +
      '<dt>90% interval</dt><dd>' + moneyFull(r.implied_lo_usd) + ' – ' + moneyFull(r.implied_hi_usd) + '</dd>' +
      '<dt>Rank range</dt><dd>#' + r.rank_lo + ' – #' + r.rank_hi + '</dd>' +
      '<dt>log(TVL)</dt><dd>' + logTvl.toFixed(2) + '</dd>' +
      '<dt>Fitted log(market cap)</dt><dd>' + fitted.toFixed(2) + ' = ' + R.curve.intercept + ' + ' + R.curve.slope + ' × (' + logTvl.toFixed(2) + ' − ' + R.curve.center + ') + ' + R.curve.quad + ' × (' + logTvl.toFixed(2) + ' − ' + R.curve.center + ')²</dd>' +
      '<dt>Token odds</dt><dd>' + pct(r.token_odds) + ' — age bucket ' + esc(r.odds_age_bucket) + ' (' + pct(r.odds_age_rate) + ') blended with category (' + pct(r.odds_category_rate) + ')</dd>' +
      '<dt>Expected value</dt><dd>' + moneyFull(r.expected_value_usd) + ' (EV rank #' + r.ev_rank + ')</dd>' +
      '</dl></div><div><h3>Net waterfall</h3><div class="waterfall">' +
      '<div><span>Expected farmer value</span><span>' + moneyFull(r.expected_farmer_value_usd) + '</span></div>' +
      '<div><span>Gas</span><span>−' + moneyFull(r.gas_usd) + '</span></div>' +
      '<div><span>Capital opportunity cost (' + moneyFull(r.capital_usd) + ' deployed)</span><span>−' + moneyFull(r.opportunity_cost_usd) + '</span></div>' +
      '<div><span>Time ' + r.time_hours + 'h × $5</span><span>−' + moneyFull(r.time_hours * 5) + '</span></div>' +
      '<div><span>Net all-in · $' + r.usd_per_hour.toFixed(2) + '/hr</span><span>' + moneyFull(r.net_usd) + '</span></div>' +
      '</div><dl>' +
      '<dt>Break-even odds</dt><dd>' + (r.breakeven_odds > 1 ? '>100%' : pct(r.breakeven_odds)) + '</dd>' +
      '<dt>Break-even airdrop share</dt><dd>' + (r.breakeven_share * 100).toFixed(4) + '% of implied value</dd>' +
      '</dl></div></div>' +
      '<h3>Farm plan — 10 steps, each costed and timed</h3><ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<p><button type="button" id="detail-close">Close detail</button></p>';
    $('detail-close').addEventListener('click', function () {
      document.body.classList.remove('detail-mode');
      d.hidden = true;
      document.querySelector('#view-board .filters').hidden = false;
      document.querySelector('#view-board .tablewrap').hidden = false;
      document.querySelector('#view-board .hint').hidden = false;
    });
    window.scrollTo(0, Math.max(0, d.offsetTop - 12));
  }

  // ---- Model & validation tables ----
  (function () {
    var v = R.validation;
    $('model-intro').textContent = 'The size curve is fitted by least squares on the ' + R.curve.n +
      ' live-token protocols that carry a market cap, in every run, from this snapshot alone:';
    $('model-formula').textContent = 'log(market cap) = ' + R.curve.intercept + ' + ' + R.curve.slope +
      ' · (log(TVL) − ' + R.curve.center + ') + ' + R.curve.quad + ' · (log(TVL) − ' + R.curve.center + ')²,  R² = ' + R.curve.r2;
    $('odds-intro').textContent = 'Implied value = exp(fitted log market cap). Expected value = implied value × ' +
      'token odds. Odds come from launch cohorts: the share of protocols that already have a token, by age bucket (70%) ' +
      'blended with the same share by category (30%), both shrunk toward the global rate ' + pct(R.odds_global) + ' with k = 20.';
    $('range-note').textContent = 'Each row carries a 90% interval from the curve’s leave-one-out residuals ' +
      '(5th percentile ×' + v.factor_lo + ', 95th percentile ×' + v.factor_hi + '), and the rank range that interval implies. ' +
      'The fit is weak (R² = ' + R.curve.r2 + ') and the intervals are wide on purpose: the market’s own dispersion, not a promise.';
    $('rejected-note').textContent = 'Rejected on at least one blind test: ' + v.rejected.join('; ') +
      '. The placebo is a control and must fail; it did (walk-forward ' + v.placebo_noise.walk_forward +
      '×, leave-one-out ' + v.placebo_noise.loo + '×).';
    function row(name, h, kept) {
      return '<tr><td>' + name + '</td><td class="num">' + h.loo + '×</td><td class="num">' + h.walk_forward + '×</td><td>' + kept + '</td></tr>';
    }
    $('valid-table').innerHTML = '<div class="tablewrap"><table><thead><tr><th>Term</th><th>Leave-one-out</th><th>Walk-forward</th><th>Kept?</th></tr></thead><tbody>' +
      row('Flat median (baseline)', v.flat_median, 'baseline') +
      row('Log-log size curve', v.curve, v.kept.indexOf('log-log size curve') >= 0 ? 'KEPT' : 'rejected') +
      row('Curve + quadratic log-TVL term', v.curve_quadratic, v.kept.indexOf('quadratic log-TVL term') >= 0 ? 'KEPT' : 'rejected') +
      row('Curve + category offsets, shrink k=10', v.curve_cat_k10, v.kept.indexOf('category offsets (shrink k=10)') >= 0 ? 'KEPT' : 'rejected') +
      row('Curve + category offsets, shrink k=30', v.curve_cat_k30, v.kept.indexOf('category offsets (shrink k=30)') >= 0 ? 'KEPT' : 'rejected') +
      row('Curve + 7-day growth term', v.curve_growth, v.kept.indexOf('7-day growth term') >= 0 ? 'KEPT' : 'rejected') +
      row('Curve + protocol-age term', v.curve_age, v.kept.indexOf('protocol-age term') >= 0 ? 'KEPT' : 'rejected') +
      row('Curve + growth + age', v.curve_growth_age, v.kept.indexOf('growth + age terms') >= 0 ? 'KEPT' : 'rejected') +
      row('Category-median multiple', v.category_median_multiple, v.kept.indexOf('category-median multiple') >= 0 ? 'KEPT' : 'rejected') +
      row('Placebo noise term (median of 20 seeds)', v.placebo_noise, 'rejected (control)') +
      '</tbody></table></div><p>Kept: ' + esc(v.kept.join('; ') || 'none') + '. Rejected: ' + esc(v.rejected.join('; ')) + '.</p>';
    $('odds-table').innerHTML = '<div class="tablewrap"><table><thead><tr><th>Age bucket</th><th>Protocols</th><th>With token</th><th>Raw rate</th><th>Shrunk rate</th></tr></thead><tbody>' +
      R.odds_buckets.map(function (b) {
        return '<tr><td>' + esc(b.bucket) + '</td><td class="num">' + b.n + '</td><td class="num">' + b.with_token + '</td><td class="num">' + pct(b.raw_rate) + '</td><td class="num">' + pct(b.shrunk_rate) + '</td></tr>';
      }).join('') + '</tbody></table></div><p>Global token share ' + pct(R.odds_global) + '. Odds per row = 70% age-bucket rate + 30% category rate, both shrunk toward the global rate.</p>';
  })();

  // ---- Live tokens ----
  (function () {
    $('live-intro').textContent = live.length + ' protocols in the snapshot already have a token. They are never ' +
      'mixed into the ranked board; their market caps are shown as the market states them. The curve is fitted on the ' +
      R.curve.n + ' of them that carry a market cap.';
    $('livetable').querySelector('tbody').innerHTML = live.map(function (p) {
      var ratio = p.mcap_usd === null ? '—' : (p.mcap_usd / p.tvl_usd).toFixed(2) + '×';
      return '<tr><td class="name">' + esc(p.name) + '<span class="sub">' + esc(p.slug) + '</span></td>' +
        '<td>' + esc(p.category || '—') + '</td><td>' + esc(p.chains.slice(0, 2).join(', ')) + '</td>' +
        '<td class="num">' + money(p.tvl_usd) + '</td><td class="num">' + (p.mcap_usd === null ? '—' : money(p.mcap_usd)) + '</td>' +
        '<td class="num">' + ratio + '</td><td class="num">' + chg(p.change_7d) + '</td></tr>';
    }).join('');
  })();

  // ---- Audit ----
  (function () {
    $('audit-title').textContent = R.audit.total + ' audit — every protocol accounted for';
    $('audit-line').textContent = R.audit.total + ' protocols: ' + board.length + ' ranked + ' + live.length +
      ' live-token + ' + excl.length + ' excluded (' + R.audit.by_reason.map(function (r) { return r.reason + ' ' + r.n; }).join(', ') + ').';
    $('excluded').querySelector('tbody').innerHTML = excl.map(function (p) {
      return '<tr><td class="name">' + esc(p.name) + '<span class="sub">' + esc(p.slug) + '</span></td>' +
        '<td>' + esc(p.category || '—') + '</td><td class="num">' + money(p.tvl_usd) + '</td><td>' + esc(p.reason) + '</td></tr>';
    }).join('');
  })();

  // ---- Sandbox: change the constants, re-rank live ----
  (function () {
    var aIn = $('s-intercept'), bIn = $('s-slope'), sIn = $('s-share');
    aIn.min = Math.floor(R.curve.intercept - 3);
    aIn.max = Math.ceil(R.curve.intercept + 3);
    aIn.value = R.curve.intercept;
    bIn.value = R.curve.slope;
    $('sandbox-intro').textContent = 'This re-ranks the board in your browser only. It never changes the scored ' +
      'board, which uses the fitted constants (intercept ' + R.curve.intercept + ', slope ' + R.curve.slope +
      ', centre ' + R.curve.center + ', quadratic ' + R.curve.quad + ' held fixed here).';
    function verdict(net, uph) {
      if (net >= 25 && uph >= 5) return 'FARM';
      if (net > 0) return 'THIN';
      return 'SKIP';
    }
    function render() {
      var a = parseFloat(aIn.value), b = parseFloat(bIn.value), share = parseFloat(sIn.value);
      $('s-intercept-out').textContent = a.toFixed(2);
      $('s-slope-out').textContent = b.toFixed(2);
      $('s-share-out').textContent = (share * 100).toFixed(4) + '%';
      var rows = board.map(function (r) {
        var d = Math.log(r.tvl_usd) - R.curve.center;
        var implied = Math.min(1e14, Math.max(1, Math.round(Math.exp(a + b * d + R.curve.quad * d * d))));
        var ev = implied * r.token_odds;
        var gross = r.token_odds * share * implied;
        var net = gross - r.gas_usd - r.opportunity_cost_usd - r.time_hours * 5;
        var uph = (gross - r.gas_usd - r.opportunity_cost_usd) / r.time_hours;
        return { r: r, implied: implied, ev: ev, verdict: verdict(net, uph) };
      });
      rows.sort(function (x, y) { return y.implied - x.implied; });
      $('sandbox-note').textContent = 'Showing the top 25 of ' + rows.length + ' rows under intercept ' + a.toFixed(2) +
        ', slope ' + b.toFixed(2) + ', farmer share ' + (share * 100).toFixed(4) + '%. The scored board is unchanged.';
      $('sandtable').querySelector('tbody').innerHTML = rows.slice(0, 25).map(function (x, i) {
        return '<tr><td class="num">' + (i + 1) + '</td><td class="name">' + esc(x.r.name) + '</td>' +
          '<td class="num">' + money(x.r.tvl_usd) + '</td><td class="num">' + money(x.implied) + '</td>' +
          '<td class="num">' + pct(x.r.token_odds) + '</td><td class="num">' + money(x.ev) + '</td>' +
          '<td><span class="badge ' + x.verdict + '">' + x.verdict + '</span></td></tr>';
      }).join('');
    }
    [aIn, bIn, sIn].forEach(function (el) { el.addEventListener('input', render); });
    $('s-reset').addEventListener('click', function () {
      aIn.value = R.curve.intercept; bIn.value = R.curve.slope; sIn.value = '0.00001'; render();
    });
    render();
  })();

  hash();
  window.addEventListener('hashchange', hash);
})();
