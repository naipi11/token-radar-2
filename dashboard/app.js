/* Token Radar 2 — board rendering, filters, sort and detail view. No network. */
(function () {
  var data = window.TOKEN_RADAR;
  var rowsEl = document.getElementById('rows');
  var countEl = document.getElementById('count');
  var detailEl = document.getElementById('detail');
  var qEl = document.getElementById('q');
  var catEl = document.getElementById('cat');
  var chainEl = document.getElementById('chain');
  var watchEl = document.getElementById('watch');
  var sortEl = document.getElementById('sort');
  var statsEl = document.getElementById('stats');

  if (!data || !Array.isArray(data.rows_data)) {
    rowsEl.innerHTML = '<tr><td colspan="8" class="empty">No board data loaded.</td></tr>';
    return;
  }
  var rows = data.rows_data;

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function usd(v) {
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(v);
  }
  function pct(v) {
    if (v === null || v === undefined) return '—';
    var s = (v >= 0 ? '+' : '') + v.toFixed(1) + '%';
    return '<span class="' + (v >= 0 ? 'pos' : 'neg') + '">' + s + '</span>';
  }
  function fillSelect(el, values) {
    values.forEach(function (v) {
      var o = document.createElement('option');
      o.value = v;
      o.textContent = v;
      el.appendChild(o);
    });
  }
  var cats = Array.from(new Set(rows.map(function (r) { return r.category; }))).sort();
  var chains = Array.from(new Set(rows.flatMap(function (r) { return r.chains; }))).sort();
  fillSelect(catEl, cats);
  fillSelect(chainEl, chains);

  var top = rows[0];
  statsEl.innerHTML =
    '<span>Board: <b>' + rows.length + '</b> protocols</span>' +
    '<span>Watchlist: <b>' + rows.filter(function (r) { return r.is_watchlist; }).length + '</b></span>' +
    '<span>Top implied value: <b>' + usd(top.implied_value_usd) + '</b> (' + esc(top.name) + ')</span>' +
    '<span>Model: <b>radar-3</b> · launch-odds FDV</span>';

  function currentFilter() {
    return {
      q: qEl.value.trim().toLowerCase(),
      cat: catEl.value,
      chain: chainEl.value,
      watch: watchEl.checked,
      sort: sortEl.value,
    };
  }
  function applyFilter(list, f) {
    var out = list.filter(function (r) {
      if (f.watch && !r.is_watchlist) return false;
      if (f.cat && r.category !== f.cat) return false;
      if (f.chain && r.chains.indexOf(f.chain) === -1) return false;
      if (f.q && (r.name + ' ' + r.slug).toLowerCase().indexOf(f.q) === -1) return false;
      return true;
    });
    var key = f.sort;
    out.sort(function (a, b) {
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (key === 'odds') return b.launch_probability - a.launch_probability;
      if (key === 'growth') return (b.change_7d || 0) - (a.change_7d || 0);
      return b.implied_value_usd - a.implied_value_usd;
    });
    return out;
  }
  function render() {
    var f = currentFilter();
    var list = applyFilter(rows, f);
    countEl.textContent = 'Showing ' + list.length + ' of ' + rows.length + ' protocols';
    if (list.length === 0) {
      rowsEl.innerHTML = '<tr><td colspan="8" class="empty">Nothing matches these filters.</td></tr>';
      return;
    }
    rowsEl.innerHTML = list.map(function (r) {
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' +
        (r.is_watchlist ? '<span class="badge">WATCHLIST</span>' : '') +
        '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category) + '</td>' +
        '<td>' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + usd(r.tvl_usd) + '</td>' +
        '<td class="num">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + Math.round(r.launch_probability * 100) + '%</td>' +
        '<td class="num"><b>' + usd(r.implied_value_usd) + '</b></td>' +
        '</tr>';
    }).join('');
  }
  function openDetail(slug) {
    var r = rows.find(function (x) { return x.slug === slug; });
    if (!r) { detailEl.hidden = true; return; }
    document.querySelectorAll('#rows tr.open').forEach(function (tr) { tr.classList.remove('open'); });
    var tr = document.querySelector('#rows tr[data-slug="' + CSS.escape(slug) + '"]');
    if (tr) tr.classList.add('open');
    var formula = usd(r.tvl_usd) + ' TVL × ' + r.fdv_multiple.toFixed(3) + ' ' + r.category +
      ' multiple × ' + Math.round(r.launch_probability * 100) + '% launch odds × ' +
      r.momentum.toFixed(2) + ' momentum = ' + usd(r.implied_value_usd);
    var age = r.age_years === null ? 'unknown' : r.age_years + ' yrs';
    detailEl.innerHTML =
      '<h2>' + esc(r.name) + '</h2>' +
      '<p class="sub">Rank #' + r.rank + ' · ' + esc(r.slug) + ' · ' + esc(r.category) + ' · ' +
      (r.is_watchlist ? 'Watchlist' : 'Rising') + ' · listed ' + esc(r.listed_at || 'unknown') + ' (' + age + ')</p>' +
      '<div class="grid">' +
      '<div class="cell"><div class="k">Implied value</div><div class="v">' + usd(r.implied_value_usd) + '</div></div>' +
      '<div class="cell"><div class="k">TVL</div><div class="v">' + usd(r.tvl_usd) + '</div></div>' +
      '<div class="cell"><div class="k">7-day change</div><div class="v">' + (r.change_7d === null ? '—' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(1) + '%') + '</div></div>' +
      '<div class="cell"><div class="k">Launch odds</div><div class="v">' + Math.round(r.launch_probability * 100) + '%</div></div>' +
      '<div class="cell"><div class="k">FDV/TVL multiple</div><div class="v">' + r.fdv_multiple.toFixed(3) + '×</div></div>' +
      '<div class="cell"><div class="k">Chains</div><div class="v">' + r.chains.length + '</div></div>' +
      '</div>' +
      '<p class="formula">' + esc(formula) + '</p>' +
      '<h3>How to farm it</h3><ol>' +
      r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') +
      '</ol>';
    detailEl.hidden = false;
    detailEl.scrollIntoView({ block: 'nearest' });
  }
  rowsEl.addEventListener('click', function (e) {
    var tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    var slug = tr.getAttribute('data-slug');
    if (location.hash === '#detail=' + slug) openDetail(slug);
    else location.hash = 'detail=' + slug;
  });
  [qEl, catEl, chainEl, watchEl, sortEl].forEach(function (el) {
    el.addEventListener('input', render);
    el.addEventListener('change', render);
  });
  function applyHash() {
    var h = location.hash;
    var fm = h.match(/filter=cat:([^&]+)/);
    if (fm) { catEl.value = decodeURIComponent(fm[1]); }
    watchEl.checked = /filter=watchlist/.test(h);
    render();
    var dm = h.match(/detail=([^&]+)/);
    if (dm) openDetail(decodeURIComponent(dm[1]));
    else detailEl.hidden = true;
  }
  window.addEventListener('hashchange', applyHash);

  // Deep links for screenshots: #detail=<slug>, #filter=cat:<name>, #filter=watchlist
  applyHash();
})();
