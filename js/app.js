/* Solana Long-Tail Radar — app wiring (CoinGecko fetch + Solana RPC + DOM). */
(function () {
  'use strict';
  var L = window.RadarLogic;

  /* Browser config carries NO API key. All CoinGecko calls go through the
     server-side proxy (local server.js or Vercel /api functions), which injects
     the key from server environment variables. */
  function resolveConfig() {
    var c = window.RADAR_CONFIG || {};
    return {
      apiBase: c.apiBase || '/api',
      solanaRpcUrl: c.solanaRpcUrl || 'https://api.mainnet-beta.solana.com'
    };
  }

  var cfg = resolveConfig();
  var state = {
    coins: [],
    trending: [],
    live: false,
    selectedId: null,
    view: 'table',
    sortKey: 'market_cap',
    sortDir: 'desc'
  };

  var els = {};
  ['data-badge', 'refresh-btn', 'trending-strip', 'search', 'rank-beyond', 'mcap-ceiling',
   'min-vol-ratio', 'direction', 'sort', 'view-table', 'view-cards', 'result-count',
   'table-wrap', 'token-rows', 'cards-wrap', 'empty-state', 'detail-body',
   'recap-generate', 'recap-copy', 'recap-download', 'recap-output', 'status-line'
  ].forEach(function (id) { els[id] = document.getElementById(id); });

  function setStatus(msg) { els['status-line'].textContent = msg || ''; }

  function setBadge(live, note) {
    var b = els['data-badge'];
    if (live) {
      b.className = 'badge badge-live';
      b.textContent = 'live CoinGecko data';
    } else {
      b.className = 'badge badge-sample';
      b.textContent = 'sample data — start the proxy with an API key for live data' + (note ? ' · ' + note : '');
    }
  }

  function cgFetch(path) {
    return fetch(cfg.apiBase + path, { headers: { accept: 'application/json' } }).then(function (res) {
      if (!res.ok) throw new Error('CoinGecko proxy HTTP ' + res.status);
      return res.json();
    });
  }

  function loadSample(note) {
    state.coins = (window.SAMPLE_DATA && window.SAMPLE_DATA.coins) || [];
    state.trending = (window.SAMPLE_DATA && window.SAMPLE_DATA.trending) || [];
    state.live = false;
    setBadge(false, note);
    renderAll();
    applyUrlParams();
  }

  function applyUrlParams() {
    try {
      var params = new URLSearchParams(window.location.search);
      if (params.get('view') === 'cards') state.view = 'cards';
      var token = params.get('token');
      if (token) selectToken(token, false);
      if (params.get('recap') === '1') generateRecap();
    } catch (e) { /* params are optional */ }
  }

  function loadData() {
    setStatus('Loading live CoinGecko data via server-side proxy…');
    var markets = cgFetch('/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=24h');
    var trending = cgFetch('/search/trending').catch(function () { return null; });
    return Promise.all([markets, trending]).then(function (pair) {
      var rows = pair[0];
      if (!Array.isArray(rows) || rows.length === 0) throw new Error('Empty markets response');
      state.coins = rows;
      state.trending = pair[1] && Array.isArray(pair[1].coins)
        ? pair[1].coins.map(function (x) { return x.item || x; })
        : [];
      state.live = true;
      setBadge(true);
      setStatus('Live data loaded: ' + rows.length + ' Solana-ecosystem coins.');
      renderAll();
      applyUrlParams();
    }).catch(function (err) {
      setStatus('Live fetch failed (' + err.message + ') — showing sample data instead.');
      loadSample('live fetch failed');
    });
  }

  function currentFilters() {
    function val(id) { var v = els[id].value; return v === '' ? null : Number(v); }
    return {
      rankBeyond: val('rank-beyond'),
      mcapCeiling: val('mcap-ceiling'),
      minVolRatio: val('min-vol-ratio'),
      direction: els.direction.value,
      query: els.search.value
    };
  }

  function visibleCoins() {
    var filtered = L.filterTokens(state.coins, currentFilters());
    var dir = state.sortKey === 'market_cap_rank' ? 'asc' : state.sortDir;
    return L.sortTokens(filtered, state.sortKey, dir);
  }

  function drawSpark(canvas, prices, up) {
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || 96;
    var h = canvas.clientHeight || 28;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    var pts = L.sparklinePoints(prices, w, h, 2);
    if (!pts.length) return;
    ctx.beginPath();
    pts.forEach(function (p, i) { if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); });
    ctx.strokeStyle = up ? '#2ee59d' : '#ff6b81';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    var last = pts[pts.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.fill();
  }

  function chgClass(v) { return Number(v) >= 0 ? 'up' : 'down'; }

  function renderTrending() {
    var strip = els['trending-strip'];
    strip.innerHTML = '';
    if (!state.trending.length) {
      strip.innerHTML = '<span class="hint">No trending data.</span>';
      return;
    }
    state.trending.slice(0, 10).forEach(function (t) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'trend-chip';
      btn.innerHTML = '<span class="sym"></span><span></span><span class="rank"></span>';
      btn.children[0].textContent = t.symbol || '';
      btn.children[1].textContent = t.name || t.id || '';
      btn.children[2].textContent = t.market_cap_rank ? '#' + t.market_cap_rank : '';
      btn.addEventListener('click', function () { selectToken(t.id, true); });
      strip.appendChild(btn);
    });
  }

  function tokenCell(c) {
    return '<span class="token-cell"><span class="token-icon">' +
      escapeHtml(String(c.symbol || '?').slice(0, 3)) + '</span>' +
      '<span><span class="token-name">' + escapeHtml(c.name || c.id || '') + '</span>' +
      '<span class="token-sym">' + escapeHtml(c.symbol || '') + '</span></span></span>';
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function renderTable(coins) {
    var tbody = els['token-rows'];
    tbody.innerHTML = '';
    coins.forEach(function (c, i) {
      var tr = document.createElement('tr');
      if (c.id === state.selectedId) tr.className = 'selected';
      tr.innerHTML =
        '<td>' + (c.market_cap_rank || i + 1) + '</td>' +
        '<td>' + tokenCell(c) + '</td>' +
        '<td>' + L.fmtPrice(c.current_price) + '</td>' +
        '<td class="' + chgClass(c.price_change_percentage_24h) + '">' + L.fmtPct(c.price_change_percentage_24h) + '</td>' +
        '<td>' + L.fmtUSD(c.market_cap) + '</td>' +
        '<td>' + L.fmtUSD(c.total_volume) + '</td>' +
        '<td>' + L.fmtRatio(L.volMcapRatio(c)) + '</td>' +
        '<td><canvas class="spark" aria-hidden="true"></canvas></td>';
      tr.addEventListener('click', function () { selectToken(c.id, false); });
      tbody.appendChild(tr);
      var prices = c.sparkline_in_7d && c.sparkline_in_7d.price;
      drawSpark(tr.querySelector('canvas.spark'), prices, Number(c.price_change_percentage_24h) >= 0);
    });
  }

  function renderCards(coins) {
    var wrap = els['cards-wrap'];
    wrap.innerHTML = '';
    coins.forEach(function (c) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'card' + (c.id === state.selectedId ? ' selected' : '');
      card.innerHTML =
        tokenCell(c) +
        '<div class="row"><span>Price</span><strong>' + L.fmtPrice(c.current_price) + '</strong></div>' +
        '<div class="row"><span>24h</span><strong class="' + chgClass(c.price_change_percentage_24h) + '">' + L.fmtPct(c.price_change_percentage_24h) + '</strong></div>' +
        '<div class="row"><span>Market cap</span><span>' + L.fmtUSD(c.market_cap) + '</span></div>' +
        '<div class="row"><span>Vol/Mcap</span><span>' + L.fmtRatio(L.volMcapRatio(c)) + '</span></div>' +
        '<canvas class="spark" aria-hidden="true"></canvas>';
      card.addEventListener('click', function () { selectToken(c.id, false); });
      wrap.appendChild(card);
      var prices = c.sparkline_in_7d && c.sparkline_in_7d.price;
      drawSpark(card.querySelector('canvas.spark'), prices, Number(c.price_change_percentage_24h) >= 0);
    });
  }

  function renderResults() {
    var coins = visibleCoins();
    els['result-count'].textContent =
      coins.length + ' of ' + state.coins.length + ' Solana-ecosystem tokens match · ' +
      (state.live ? 'live CoinGecko data' : 'sample data (development)');
    els['empty-state'].hidden = coins.length !== 0;
    els['table-wrap'].hidden = state.view !== 'table';
    els['cards-wrap'].hidden = state.view !== 'cards';
    if (state.view === 'table') renderTable(coins); else renderCards(coins);
    els['view-table'].classList.toggle('active', state.view === 'table');
    els['view-cards'].classList.toggle('active', state.view === 'cards');
  }

  function renderAll() { renderTrending(); renderResults(); }

  function fetchMint(coin) {
    var local = L.solanaMint(coin);
    if (local) return Promise.resolve(local);
    if (!state.live) return Promise.resolve(null);
    return cgFetch('/coins/' + encodeURIComponent(coin.id) +
      '?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false')
      .then(function (detail) { return L.solanaMint(detail); })
      .catch(function () { return null; });
  }

  function rpcCall(url, mint) {
    return fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenSupply', params: [mint] })
    }).then(function (res) {
      if (!res.ok) throw new Error('Solana RPC HTTP ' + res.status);
      return res.json();
    }).then(function (json) {
      if (json.error) throw new Error('Solana RPC: ' + (json.error.message || 'error'));
      return json.result && json.result.value;
    });
  }

  function fetchSupply(mint) {
    // Prefer the same-origin proxy (/api/rpc); fall back to the public RPC endpoint directly.
    return rpcCall('/api/rpc', mint).catch(function () { return rpcCall(cfg.solanaRpcUrl, mint); });
  }

  function selectToken(id, scroll) {
    var coin = state.coins.filter(function (c) { return c.id === id; })[0];
    if (!coin) { setStatus('Token ' + id + ' is not in the current list.'); return; }
    state.selectedId = id;
    renderResults();
    var body = els['detail-body'];
    body.innerHTML =
      '<h3 style="margin:4px 0 8px">' + escapeHtml(coin.name || '') +
      ' <span class="token-sym">' + escapeHtml(coin.symbol || '') + '</span></h3>' +
      '<canvas class="spark" aria-hidden="true"></canvas>' +
      '<dl>' +
      '<dt>Price</dt><dd>' + L.fmtPrice(coin.current_price) + '</dd>' +
      '<dt>24h change</dt><dd class="' + chgClass(coin.price_change_percentage_24h) + '">' + L.fmtPct(coin.price_change_percentage_24h) + '</dd>' +
      '<dt>Market cap</dt><dd>' + L.fmtUSD(coin.market_cap) + ' (rank ' + (coin.market_cap_rank || '—') + ')</dd>' +
      '<dt>24h volume</dt><dd>' + L.fmtUSD(coin.total_volume) + '</dd>' +
      '<dt>Vol / Mcap</dt><dd>' + L.fmtRatio(L.volMcapRatio(coin)) + '</dd>' +
      '<dt>Solana mint</dt><dd class="mint" id="detail-mint">looking up…</dd>' +
      '<dt>On-chain supply</dt><dd id="detail-supply">—</dd>' +
      '</dl>' +
      '<p class="rpc-status" id="detail-rpc-status"></p>';
    var prices = coin.sparkline_in_7d && coin.sparkline_in_7d.price;
    drawSpark(body.querySelector('canvas.spark'), prices, Number(coin.price_change_percentage_24h) >= 0);
    if (scroll) document.getElementById('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });

    fetchMint(coin).then(function (mint) {
      var mintEl = document.getElementById('detail-mint');
      var supplyEl = document.getElementById('detail-supply');
      var statusEl = document.getElementById('detail-rpc-status');
      if (!mintEl || state.selectedId !== id) return;
      if (!mint) {
        mintEl.textContent = 'none listed';
        statusEl.textContent = state.live
          ? 'CoinGecko lists no Solana platform address for this token.'
          : 'No mint in sample data for this token (live mode reads platforms.solana from /coins/{id}).';
        return;
      }
      mintEl.textContent = mint;
      statusEl.textContent = 'Querying Solana RPC getTokenSupply…';
      fetchSupply(mint).then(function (value) {
        if (state.selectedId !== id) return;
        var fmt = L.fmtSupply(value);
        if (!fmt) { statusEl.innerHTML = '<span class="rpc-error">RPC returned no supply value.</span>'; return; }
        supplyEl.textContent = fmt.uiAmount + ' (decimals ' + fmt.decimals + ')';
        statusEl.textContent = 'Supply from Solana mainnet RPC (getTokenSupply).';
      }).catch(function (err) {
        if (state.selectedId !== id) return;
        supplyEl.textContent = 'unavailable';
        statusEl.innerHTML = '<span class="rpc-error">Solana RPC lookup failed: ' + escapeHtml(err.message) + '. Market data above is unaffected.</span>';
      });
    });
  }

  function generateRecap() {
    var coins = visibleCoins();
    var label;
    try {
      label = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    } catch (e) {
      var today = new Date();
      label = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
    }
    var md = L.buildRecap(coins, {
      dateLabel: label,
      sourceLabel: state.live ? 'CoinGecko API (live)' : 'CoinGecko API shape — sample data (development)',
      topN: 5
    });
    els['recap-output'].value = md;
    els['recap-copy'].disabled = false;
    els['recap-download'].disabled = false;
    setStatus('Recap generated from ' + coins.length + ' filtered tokens.');
  }

  ['search', 'rank-beyond', 'mcap-ceiling', 'min-vol-ratio', 'direction'].forEach(function (id) {
    els[id].addEventListener('input', renderResults);
    els[id].addEventListener('change', renderResults);
  });
  els.sort.addEventListener('change', function () { state.sortKey = els.sort.value; renderResults(); });
  els['view-table'].addEventListener('click', function () { state.view = 'table'; renderResults(); });
  els['view-cards'].addEventListener('click', function () { state.view = 'cards'; renderResults(); });
  els['refresh-btn'].addEventListener('click', loadData);
  els['recap-generate'].addEventListener('click', generateRecap);
  els['recap-copy'].addEventListener('click', function () {
    var text = els['recap-output'].value;
    function done() { setStatus('Recap copied to clipboard.'); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {
        els['recap-output'].select(); document.execCommand('copy'); done();
      });
    } else {
      els['recap-output'].select(); document.execCommand('copy'); done();
    }
  });
  els['recap-download'].addEventListener('click', function () {
    var blob = new Blob([els['recap-output'].value], { type: 'text/markdown' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'solana-long-tail-recap.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
  });
  window.addEventListener('resize', function () { renderResults(); });

  loadData();
})();
