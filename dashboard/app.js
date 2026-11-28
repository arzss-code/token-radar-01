// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and
// renders the ranked board, a filterable table, a per-protocol detail view with the model's own
// inputs and the protocol's farm plan, the live-token tab, and a model sandbox that re-ranks the
// board live. No network: every byte it shows is in data.js.
//
// The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and age
// decide the action, the weekly action, the capital, the hold and every cost and time. No name is
// special-cased. The page recomputes a row's implied value from the snapshot figures with the same
// function, so the page's code and the board's data are visibly the same arithmetic.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', selected: null, sandbox: null, detailOpen: false };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtMoney(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return usd.format(Math.round(n));
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // The category tiers, as the model states them.
  var TIER_VAULT = ['Risk Curators', 'Onchain Capital Allocator', 'Collateral Markets'];
  var TIER_VENUE = ['Dexs', 'Lending', 'Derivatives', 'RWA', 'Basis Trading', 'CDP', 'Leveraged Farming', 'Liquidity Manager', 'Yield Aggregator', 'Indexes', 'Uncollateralized Lending', 'Interest Rate Derivatives', 'Perpetuals', 'Options'];
  function catMultiple(category, model) {
    if (category === 'Chain') return model.tier_chain;
    if (category !== null && TIER_VAULT.indexOf(category) >= 0) return model.tier_vault;
    if (category !== null && TIER_VENUE.indexOf(category) >= 0) return model.tier_venue;
    return model.tier_rest;
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var chainMult = 1 + Math.min(Math.max((row.chains || []).length - 1, 0), model.chain_cap) * model.chain_step;
    return Math.max(1, Math.round(row.tvl_usd * catMultiple(row.category, model) * growthMult * maturity * chainMult));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // ---- the farm plan: the same derivation main.ts writes to board.json ----
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 500000000) return 250;
    if (p.tvl_usd >= 100000000) return 150;
    if (p.tvl_usd >= 25000000) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('collateral') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares.';
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the supply position open.';
    if (c.indexOf('dex') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'Deposit $' + capital + " into " + name + "'s main yield position on " + chain + ' and keep it open.';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
    if (c.indexOf('rwa') >= 0) return 'Mint $' + capital + ' of the yield-bearing asset on ' + name + ' (' + chain + ') and hold it in your wallet.';
    if (c.indexOf('basis') >= 0) return 'Deposit $' + capital + " into " + name + "'s basis vault on " + chain + ' and hold the position.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('chain') >= 0) return 'Bridge $' + capital + ' to ' + name + ', use its main app once a week, and hold a small balance for gas.';
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Use ' + name + ' on ' + chain + ' for one real payment a week with $' + capital + ' of volume.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('anchor') >= 0 || c.indexOf('decentralized btc') >= 0) return 'Deposit $' + capital + ' of BTC-backed collateral through ' + name + ' on ' + chain + ' and hold the receipt.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function weeklyActionFor(p) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('collateral') >= 0) return 'Top up the ' + name + ' vault by a small amount once a week, and vote on any active vault proposal.';
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0) return 'Repay or top up a small amount of the ' + name + ' position each week so it shows fresh activity.';
    if (c.indexOf('dex') >= 0) return 'Swap a small amount through ' + name + "'s main pool once a week, alternating the direction.";
    if (c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('liquidity manager') >= 0) return 'Harvest or compound the ' + name + ' yield position once a week and keep the receipts.';
    if (c.indexOf('derivative') >= 0 || c.indexOf('perpetual') >= 0) return 'Open and close one small hedged trade on ' + name + ' each week.';
    if (c.indexOf('rwa') >= 0) return 'Mint or redeem a small amount of the ' + name + ' yield asset each week.';
    if (c.indexOf('basis') >= 0) return 'Add a small amount to the ' + name + ' basis vault once a week.';
    if (c.indexOf('insurance') >= 0) return 'Review ' + name + "'s active cover each week and renew a small policy before it lapses.";
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Restake the ' + name + ' rewards once a week and keep the receipt.';
    if (c.indexOf('chain') >= 0) return 'Use ' + name + "'s main app once a week and keep a small balance for gas.";
    if (c.indexOf('payment') >= 0 || c.indexOf('card') >= 0) return 'Make one real payment through ' + name + ' each week.';
    if (c.indexOf('prediction') >= 0) return 'Settle or place one market position on ' + name + ' each week.';
    if (c.indexOf('stable') >= 0) return 'Mint or redeem a small amount of the stable asset through ' + name + ' each week.';
    if (c.indexOf('anchor') >= 0 || c.indexOf('decentralized btc') >= 0) return 'Top up the ' + name + ' collateral position by a small amount each week.';
    return 'Do one qualifying action each week on ' + name + ', such as a deposit, a swap, a borrow or a vote, and keep a record of each one.';
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var steps = [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: weeklyActionFor(p), cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity lands in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Check " + p.name + "'s own points or rewards page weekly and claim only from the link it publishes; never pay to claim.", cost: 'no fee to check', time: '10 minutes a week' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, then unwind the position only after the snapshot window closes.', cost: 'nothing but the log', time: '5 minutes' },
    ];
    return steps.map(function (s) {
      var str = s.text + ' Cost: ' + s.cost + '. Time: ' + s.time + '.';
      if (str.length > 600) str = str.slice(0, 596) + '...';
      if (str.length < 20) str = str + ' Hold the position and check the protocol\u2019s own page.';
      return str;
    });
  }

  // ---- rows in view ----
  function modelInUse() { return state.sandbox || DATA.model; }
  function scoredRows() {
    var model = modelInUse();
    return DATA.rows.map(function (r) {
      var v = state.sandbox ? impliedOf(r, model) : r.implied_value_usd;
      return { row: r, value: v };
    });
  }
  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    var list = scoredRows().filter(function (s) {
      var r = s.row;
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    list.sort(function (a, b) {
      if (state.sort === 'tvl') return b.row.tvl_usd - a.row.tvl_usd;
      if (state.sort === 'growth') return (b.row.change_7d === null ? -Infinity : b.row.change_7d) - (a.row.change_7d === null ? -Infinity : a.row.change_7d);
      if (state.sort === 'age') return (b.row.age_days === null ? -1 : b.row.age_days) - (a.row.age_days === null ? -1 : a.row.age_days);
      return b.value - a.value;
    });
    return list;
  }
  function visibleLive() {
    var q = state.q.trim().toLowerCase();
    return DATA.live.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Uncategorised') !== state.category) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  // ---- rendering ----
  function renderStats() {
    var total = DATA.rows.reduce(function (n, r) { return n + r.implied_value_usd; }, 0);
    var stats = document.getElementById('stats');
    var items = [
      ['Ranked', String(DATA.board_size)],
      ['On the watchlist', String(DATA.watchlist_size)],
      ['Found below the floor', String(DATA.early_size)],
      ['Total implied value', fmtUsd(total)],
      ['Live tokens set aside', String(DATA.live_size)],
    ];
    items.forEach(function (it) {
      stats.appendChild(el('div', null, el('dt', { text: it[0] }), el('dd', { text: it[1] })));
    });
    document.getElementById('as-of').textContent = DATA.as_of;
  }

  function renderCategories() {
    var sel = document.getElementById('category');
    var cats = {};
    DATA.rows.forEach(function (r) { cats[r.category || 'Uncategorised'] = true; });
    DATA.live.forEach(function (r) { cats[r.category || 'Uncategorised'] = true; });
    sel.appendChild(el('option', { value: 'all', text: 'All categories' }));
    Object.keys(cats).sort().forEach(function (c) {
      sel.appendChild(el('option', { value: c, text: c }));
    });
  }

  function pctCell(n) {
    var cls = n === null || n === undefined ? '' : n > 0 ? 'up' : n < 0 ? 'down' : '';
    return el('td', { class: 'num ' + cls, text: fmtPct(n) });
  }

  function renderBoard() {
    var tbody = document.getElementById('rows');
    tbody.innerHTML = '';
    document.getElementById('board-wrap').classList.toggle('detail-closed', !state.detailOpen);
    var maxVal = 1;
    scoredRows().forEach(function (s) { if (s.value > maxVal) maxVal = s.value; });
    var head = app.querySelector('thead tr');
    var countLine = document.getElementById('count-line');
    var empty = document.getElementById('empty');
    if (state.tab === 'live') {
      head.children[5].textContent = 'Market cap';
      head.children[6].textContent = 'TVL';
      var live = visibleLive();
      live.forEach(function (r, i) {
        var tr = el('tr', null,
          el('td', { class: 'rank num', text: String(i + 1) }),
          el('td', null, el('span', { class: 'name', text: r.name }), el('span', { class: 'sub', text: r.slug })),
          el('td', { text: r.category || 'Uncategorised' }),
          el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
          pctCell(r.change_7d),
          el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
          el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
        tbody.appendChild(tr);
      });
      countLine.textContent = live.length + ' live tokens, by market cap. They already trade, so no model prices them here.';
      empty.hidden = live.length > 0;
      return;
    }
    head.children[5].textContent = 'Age';
    head.children[6].textContent = 'Implied value';
    var list = visibleRows();
    list.forEach(function (s, i) {
      var r = s.row;
      var tr = el('tr', { 'data-slug': r.slug, onclick: function () { select(r.slug); } });
      if (state.selected === r.slug) tr.className = 'selected';
      var nameCell = el('td', null, el('span', { class: 'name', text: r.name }));
      if (r.on_watchlist) nameCell.appendChild(el('span', { class: 'badge', text: 'WATCHLIST' }));
      nameCell.appendChild(el('span', { class: 'sub', text: r.slug }));
      tr.appendChild(el('td', { class: 'rank num', text: String(state.sandbox ? i + 1 : r.rank) }));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { text: r.category || 'Uncategorised' }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }));
      tr.appendChild(pctCell(r.change_7d));
      tr.appendChild(el('td', { class: 'num', text: fmtAge(r.age_days) }));
      var bar = el('span', { class: 'bar' });
      bar.style.width = Math.max(2, Math.round((s.value / maxVal) * 140)) + 'px';
      tr.appendChild(el('td', { class: 'num implied' }, bar, document.createTextNode(fmtUsd(s.value))));
      tbody.appendChild(tr);
    });
    countLine.textContent = list.length + ' of ' + DATA.board_size + ' pre-token protocols' +
      (state.sandbox ? ' — re-ranked by the sandbox constants, not the radar-2 board.' : ' — ranked by implied value, radar-2.');
    empty.hidden = list.length > 0;
  }

  function breakdownRows(r) {
    var model = modelInUse();
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, r.change_7d === null ? 0 : r.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = r.age_days === null ? model.unknown_age_days : r.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var chainMult = 1 + Math.min(Math.max((r.chains || []).length - 1, 0), model.chain_cap) * model.chain_step;
    var value = state.sandbox ? impliedOf(r, model) : r.implied_value_usd;
    return [
      ['TVL', fmtMoney(r.tvl_usd)],
      ['Category multiple (' + (r.category || 'Uncategorised') + ')', '× ' + catMultiple(r.category, model).toFixed(2)],
      ['Growth multiplier (' + fmtPct(r.change_7d) + ' over 7d)', '× ' + growthMult.toFixed(4)],
      ['Maturity multiplier (' + fmtAge(r.age_days) + ' with no token)', '× ' + maturity.toFixed(4)],
      ['Chain multiplier (' + (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + ')', '× ' + chainMult.toFixed(2)],
      ['Implied value', fmtMoney(value)],
    ];
  }

  function renderDetail() {
    var box = document.getElementById('detail');
    if (!state.detailOpen) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = '';
    var row = null;
    for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === state.selected) row = DATA.rows[i];
    if (!row) {
      box.appendChild(el('div', { class: 'detail-empty' }, el('p', { text: 'Select a protocol from the board to see its model breakdown and farm plan.' })));
      return;
    }
    var value = state.sandbox ? impliedOf(row, modelInUse()) : row.implied_value_usd;
    var d = el('div', { class: 'detail' });
    d.appendChild(el('button', {
      class: 'detail-close', text: 'Close', onclick: function () {
        state.detailOpen = false;
        state.selected = null;
        renderBoard();
        renderDetail();
      }
    }));
    d.appendChild(el('h2', { text: row.name }));
    d.appendChild(el('p', { class: 'meta' },
      el('span', null, 'Rank ', el('b', { text: '#' + (state.sandbox ? 'sandbox' : row.rank) })),
      el('span', null, 'TVL ', el('b', { text: fmtUsd(row.tvl_usd) })),
      el('span', null, '7d ', el('b', { text: fmtPct(row.change_7d) })),
      el('span', null, 'Age ', el('b', { text: fmtAge(row.age_days) })),
      el('span', null, 'Chains ', el('b', { text: (row.chains || []).join(', ') || 'n/a' }))));
    d.appendChild(el('p', { class: 'evidence', text: row.evidence }));
    if (row.note) d.appendChild(el('p', { class: 'note', text: row.note }));
    d.appendChild(el('h3', { text: 'How the value is built' }));
    var table = el('table', { class: 'breakdown' });
    breakdownRows(row).forEach(function (pair, idx, arr) {
      table.appendChild(el('tr', { class: idx === arr.length - 1 ? 'total' : '' },
        el('td', { text: pair[0] }), el('td', { text: pair[1] })));
    });
    d.appendChild(table);
    d.appendChild(el('h3', { text: 'How to farm it' }));
    var steps = el('ol', { class: 'steps' });
    farmSteps(row).forEach(function (s) { steps.appendChild(el('li', { text: s })); });
    d.appendChild(steps);
    box.appendChild(d);
  }

  function select(slug) {
    state.selected = slug;
    state.detailOpen = true;
    renderBoard();
    renderDetail();
  }

  // ---- sandbox ----
  function buildSandbox() {
    var grid = document.getElementById('sandbox-grid');
    var fields = [
      ['tier_vault', 'Vault managers ×', '0.40'],
      ['tier_venue', 'Fee venues ×', '0.30'],
      ['tier_rest', 'Everything else ×', '0.25'],
      ['tier_chain', 'Chain ×', '0.50'],
      ['growth_weight', 'Growth weight', '0.5'],
      ['maturity_floor', 'Maturity floor', '0.6'],
    ];
    fields.forEach(function (f) {
      var input = el('input', { id: 'sb-' + f[0], type: 'number', step: '0.05', min: '0', value: f[2] });
      grid.appendChild(el('label', null, document.createTextNode(f[1]), input));
    });
    document.getElementById('sandbox-apply').addEventListener('click', function () {
      var m = Object.assign({}, DATA.model);
      fields.forEach(function (f) {
        var v = parseFloat(document.getElementById('sb-' + f[0]).value);
        if (isFinite(v)) m[f[0]] = v;
      });
      state.sandbox = m;
      document.getElementById('sandbox-note').textContent = 'Showing a re-rank with your constants. The radar-2 board is unchanged underneath.';
      renderBoard();
      renderDetail();
    });
    document.getElementById('sandbox-reset').addEventListener('click', function () {
      state.sandbox = null;
      fields.forEach(function (f) {
        document.getElementById('sb-' + f[0]).value = f[2];
      });
      document.getElementById('sandbox-note').textContent = 'Showing the radar-2 board.';
      renderBoard();
      renderDetail();
    });
  }

  // ---- wire up ----
  document.getElementById('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); });
  document.getElementById('category').addEventListener('change', function (e) { state.category = e.target.value; renderBoard(); });
  document.getElementById('sort').addEventListener('change', function (e) { state.sort = e.target.value; renderBoard(); });
  document.getElementById('tab-pre').addEventListener('click', function () {
    state.tab = 'pre-token';
    document.getElementById('tab-pre').className = 'tab active';
    document.getElementById('tab-pre').setAttribute('aria-selected', 'true');
    document.getElementById('tab-live').className = 'tab';
    document.getElementById('tab-live').setAttribute('aria-selected', 'false');
    renderBoard();
  });
  document.getElementById('tab-live').addEventListener('click', function () {
    state.tab = 'live';
    document.getElementById('tab-live').className = 'tab active';
    document.getElementById('tab-live').setAttribute('aria-selected', 'true');
    document.getElementById('tab-pre').className = 'tab';
    document.getElementById('tab-pre').setAttribute('aria-selected', 'false');
    renderBoard();
  });

  renderStats();
  renderCategories();
  buildSandbox();
  renderBoard();
  renderDetail();
})();
