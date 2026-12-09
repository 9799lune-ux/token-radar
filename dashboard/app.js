// Token Launch Radar dashboard. Reads window.RADAR (written by main.ts beside this page) and
// renders the ranked board, filters, a per-protocol detail view with the model's full derivation
// and farm plan, the category anchor table and the live-token reference set. No network: every
// figure on the page comes from the sealed snapshot through data.js.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;

  var state = { q: '', category: 'all', chain: 'all', watchOnly: false, sort: 'implied', dir: -1, selected: null };

  // Screenshot/deep-link states: ?sel=slug&cat=Category&chain=Base&watch=1&sort=tvl&q=text
  var params = new URLSearchParams(location.search);
  if (params.get('q')) state.q = params.get('q');
  if (params.get('cat')) state.category = params.get('cat');
  if (params.get('chain')) state.chain = params.get('chain');
  if (params.get('watch') === '1') state.watchOnly = true;
  if (params.get('sort')) state.sort = params.get('sort');
  if (params.get('sel')) state.selected = params.get('sel');

  function el(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtUsd(n) {
    if (n === null || n === undefined) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function fmtFull(n) {
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return '<span class="chains">n/a</span>';
    var cls = n > 0 ? 'pos' : n < 0 ? 'neg' : '';
    return '<span class="' + cls + '">' + (n > 0 ? '+' : '') + n.toFixed(1) + '%</span>';
  }
  function fmtMult(n) { return n.toFixed(2) + '×'; }
  function ageText(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days < 60) return days + 'd';
    if (days < 730) return Math.round(days / 30.44) + ' mo';
    return (days / 365.25).toFixed(1) + ' yr';
  }

  var rows = DATA.rows;
  var bySlug = {};
  rows.forEach(function (r) { bySlug[r.slug] = r; });
  var maxImplied = rows.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
  if (!state.selected || !bySlug[state.selected]) state.selected = rows.length ? rows[0].slug : null;

  // ---------- header meta + stats ----------
  el('meta').innerHTML =
    '<span class="chip">snapshot <b>' + esc(DATA.as_of) + '</b></span>' +
    '<span class="chip">model <b>' + esc(DATA.model_version) + '</b></span>' +
    '<span class="chip">watchlist floor <b>' + fmtUsd(DATA.floor_usd) + '</b></span>';
  var st = DATA.stats;
  el('stats').innerHTML =
    stat(st.scanned, 'protocols scanned') +
    stat(st.pre_token, 'record no token') +
    stat(st.board_size, 'ranked on the board', true) +
    stat(st.watchlist_covered + '<small>/' + st.watchlist_size + '</small>', 'watchlist covered') +
    stat(fmtMult(DATA.global_median), 'global mcap/TVL median');
  function stat(v, k, hero) {
    return '<div class="stat' + (hero ? ' hero' : '') + '"><div class="v">' + v + '</div><div class="k">' + k + '</div></div>';
  }

  // ---------- category anchors (only categories the board actually ranks) ----------
  var boardCats = {};
  rows.forEach(function (r) { boardCats[r.category || '(uncategorised)'] = true; });
  var anchorRows = DATA.anchors
    .filter(function (a) { return boardCats[a.category]; })
    .sort(function (a, b) { return b.samples - a.samples || (a.category < b.category ? -1 : 1); })
    .slice(0, 12);
  el('anchors').innerHTML =
    '<table class="mini"><thead><tr><th>Category</th><th class="num">Live peers</th><th class="num">Median</th><th class="num">Anchor used</th><th>Source</th></tr></thead><tbody>' +
    anchorRows.map(function (a) {
      return '<tr><td>' + esc(a.category) + '</td><td class="num">' + a.samples + '</td><td class="num">' +
        (a.median === null ? '—' : fmtMult(a.median)) + '</td><td class="num">' + fmtMult(a.anchor) +
        '</td><td class="src">' + esc(a.source) + '</td></tr>';
    }).join('') +
    '</tbody></table>';

  // ---------- controls ----------
  var categories = [];
  var chains = [];
  rows.forEach(function (r) {
    var c = r.category || '(uncategorised)';
    if (categories.indexOf(c) < 0) categories.push(c);
    r.chains.forEach(function (ch) { if (chains.indexOf(ch) < 0) chains.push(ch); });
  });
  categories.sort();
  chains.sort();
  el('category').innerHTML = '<option value="all">All categories</option>' +
    categories.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
  el('chain').innerHTML = '<option value="all">All chains</option>' +
    chains.map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('');
  el('q').value = state.q;
  el('category').value = state.category;
  el('chain').value = state.chain;
  el('sort').value = state.sort;
  el('watchOnly').checked = state.watchOnly;

  el('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  el('category').addEventListener('change', function (e) { state.category = e.target.value; render(); });
  el('chain').addEventListener('change', function (e) { state.chain = e.target.value; render(); });
  el('sort').addEventListener('change', function (e) { state.sort = e.target.value; render(); });
  el('watchOnly').addEventListener('change', function (e) { state.watchOnly = e.target.checked; render(); });

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (r) {
      if (state.watchOnly && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || '(uncategorised)') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && r.name.toLowerCase().indexOf(q) < 0 && r.slug.indexOf(q) < 0) return false;
      return true;
    });
  }

  function sortKey(r) {
    if (state.sort === 'tvl') return r.tvl_usd;
    if (state.sort === 'growth') return r.change_7d === null ? -Infinity : r.change_7d;
    if (state.sort === 'age') return r.age_days === null ? -Infinity : r.age_days;
    return r.implied_value_usd;
  }

  // ---------- board ----------
  function renderBoard() {
    var list = filtered().slice().sort(function (a, b) {
      var d = (sortKey(a) - sortKey(b)) * state.dir;
      return d !== 0 ? d : a.rank - b.rank;
    });
    el('count').textContent = list.length + ' of ' + rows.length + ' protocols';
    el('empty').hidden = list.length > 0;
    el('rows').innerHTML = list.map(function (r) {
      var bar = Math.max(3, Math.round(100 * Math.log10(r.implied_value_usd + 1) / Math.log10(maxImplied + 1)));
      var chainText = r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '');
      return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === state.selected ? ' class="sel"' : '') + '>' +
        '<td class="num rank' + (r.rank <= 3 ? ' top' : '') + '">' + r.rank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
        '<span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + esc(chainText) + '</td>' +
        '<td class="num">' + fmtUsd(r.tvl_usd) + '</td>' +
        '<td class="num">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num"><span class="val"><span class="bar"><i style="width:' + bar + '%"></i></span>' + fmtUsd(r.implied_value_usd) + '</span></td>' +
        '</tr>';
    }).join('');
    Array.prototype.forEach.call(el('rows').querySelectorAll('tr'), function (tr) {
      tr.addEventListener('click', function () {
        state.selected = tr.getAttribute('data-slug');
        render();
      });
    });
  }

  // ---------- detail ----------
  function splitStep(s) {
    var m = s.match(/^(.*) Cost: (.+)\. Time: (.+)\.$/);
    if (!m) return { text: s, meta: '' };
    return { text: m[1], meta: 'Cost: ' + m[2] + ' · Time: ' + m[3] };
  }
  function brow(label, value, frac) {
    var w = Math.max(2, Math.min(100, Math.round(frac * 100)));
    return '<div class="brow"><span class="bl">' + label + '</span><span class="bt"><i style="width:' + w + '%"></i></span><span class="bv">' + value + '</span></div>';
  }
  function renderDetail() {
    var r = bySlug[state.selected];
    var box = el('detail');
    if (!r) {
      box.innerHTML = '<p class="hint">Select a protocol on the board to see its model derivation and farm plan.</p>';
      return;
    }
    var m = r.model;
    var anchorNote = m.anchor_source === 'global'
      ? 'global median (no live peer in category)'
      : m.anchor_source + ' median of ' + m.anchor_samples + ' live peers';
    var eq = fmtMult(m.anchor) + ' anchor × ' + fmtUsd(r.tvl_usd) + ' TVL × ' + m.damp.toFixed(3) + ' damp × ' +
      m.growth_mult.toFixed(3) + ' growth × ' + m.age_mult.toFixed(3) + ' age = <b>' + fmtFull(r.implied_value_usd) + '</b>';
    box.innerHTML =
      '<div class="d-head"><div><h2>' + esc(r.name) + (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</h2>' +
      '<div class="d-slug">' + esc(r.slug) + ' · rank #' + r.rank + ' of ' + rows.length + '</div></div></div>' +
      '<div class="big">' + fmtUsd(r.implied_value_usd) + ' <small>implied value if a token launched on this record</small></div>' +
      '<div class="facts">' +
      fact('Category', esc(r.category || '—')) +
      fact('TVL', fmtFull(r.tvl_usd)) +
      fact('7d TVL change', r.change_7d === null ? 'not reported' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(2) + '%') +
      fact('Tracked since', r.listed_at || 'not reported') +
      fact('Days tokenless', r.age_days === null ? 'unknown' : r.age_days + ' (' + ageText(r.age_days) + ')') +
      fact('Chains', esc(r.chains.slice(0, 4).join(', ') + (r.chains.length > 4 ? ' +' + (r.chains.length - 4) + ' more' : '') || '—')) +
      '</div>' +
      '<h3>Model derivation</h3>' +
      '<div class="breakdown">' +
      brow('Category anchor', fmtMult(m.anchor), m.anchor / 1.25) +
      brow('Whale damp', m.damp.toFixed(3), m.damp) +
      brow('Growth ×', m.growth_mult.toFixed(3), (m.growth_mult - 0.8) / 0.55) +
      brow('Age ×', m.age_mult.toFixed(3), (m.age_mult - 0.55) / 0.45) +
      '</div>' +
      '<p class="note">Anchor: ' + esc(anchorNote) + '. Growth uses the 7d change clamped to −50%…+100% at 0.35 weight; age rewards time run tokenless and discounts old protocols with shrinking TVL.</p>' +
      '<div class="eq">' + eq + '</div>' +
      '<h3>Farm plan</h3>' +
      '<ol class="farm">' + r.farm_steps.map(function (s) {
        var p = splitStep(s);
        return '<li>' + esc(p.text) + (p.meta ? '<span class="ct">' + esc(p.meta) + '</span>' : '') + '</li>';
      }).join('') + '</ol>';
    function fact(k, v) { return '<div><span>' + k + '</span><b>' + v + '</b></div>'; }
  }

  // ---------- live reference ----------
  el('live').innerHTML =
    '<table class="mini"><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">mcap/TVL</th><th class="num">7d</th></tr></thead><tbody>' +
    DATA.live.map(function (r) {
      return '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.category || '—') + '</td><td class="num">' + fmtUsd(r.tvl_usd) +
        '</td><td class="num">' + fmtUsd(r.mcap_usd) + '</td><td class="num">' + (r.mcap_tvl === null ? '—' : fmtMult(r.mcap_tvl)) +
        '</td><td class="num">' + fmtPct(r.change_7d) + '</td></tr>';
    }).join('') +
    '</tbody></table>';

  function render() {
    renderBoard();
    renderDetail();
  }
  render();
})();
