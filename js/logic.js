/* Solana Long-Tail Radar — pure logic (browser + Node testable, no DOM). */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.RadarLogic = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  function num(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  /** 24h volume / market cap ratio; null when not computable. */
  function volMcapRatio(coin) {
    const vol = num(coin && coin.total_volume);
    const mcap = num(coin && coin.market_cap);
    if (vol === null || mcap === null || mcap <= 0) return null;
    return vol / mcap;
  }

  /**
   * Long-tail filter.
   * opts: {
   *   rankBeyond: number|null  — keep coins with market_cap_rank > rankBeyond (default 100; null disables)
   *   mcapCeiling: number|null — keep coins with market_cap <= ceiling (USD)
   *   minVolRatio: number|null — keep coins with vol/mcap >= value
   *   direction: 'all'|'gainers'|'losers'
   *   query: string            — name/symbol substring, case-insensitive
   * }
   */
  function filterTokens(coins, opts) {
    const o = Object.assign(
      { rankBeyond: 100, mcapCeiling: null, minVolRatio: null, direction: 'all', query: '' },
      opts || {}
    );
    const q = String(o.query || '').trim().toLowerCase();
    return (coins || []).filter(function (c) {
      if (!c) return false;
      if (o.rankBeyond !== null && o.rankBeyond !== undefined) {
        const rank = num(c.market_cap_rank);
        if (rank === null || rank <= o.rankBeyond) return false;
      }
      if (o.mcapCeiling !== null && o.mcapCeiling !== undefined) {
        const mcap = num(c.market_cap);
        if (mcap === null || mcap > o.mcapCeiling) return false;
      }
      if (o.minVolRatio !== null && o.minVolRatio !== undefined) {
        const r = volMcapRatio(c);
        if (r === null || r < o.minVolRatio) return false;
      }
      const chg = num(c.price_change_percentage_24h);
      if (o.direction === 'gainers' && (chg === null || chg <= 0)) return false;
      if (o.direction === 'losers' && (chg === null || chg >= 0)) return false;
      if (q) {
        const hay = ((c.name || '') + ' ' + (c.symbol || '') + ' ' + (c.id || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  const SORT_KEYS = {
    market_cap: function (c) { return num(c.market_cap); },
    total_volume: function (c) { return num(c.total_volume); },
    price_change_percentage_24h: function (c) { return num(c.price_change_percentage_24h); },
    vol_ratio: function (c) { return volMcapRatio(c); },
    market_cap_rank: function (c) { return num(c.market_cap_rank); },
    current_price: function (c) { return num(c.current_price); }
  };

  /** Stable sort; nulls always last. dir: 'desc' (default) | 'asc'. Rank sorts ascending by default use. */
  function sortTokens(coins, key, dir) {
    const get = SORT_KEYS[key] || SORT_KEYS.market_cap;
    const sign = dir === 'asc' ? 1 : -1;
    return (coins || []).slice().sort(function (a, b) {
      const va = get(a);
      const vb = get(b);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      if (va === vb) return String(a.symbol || '').localeCompare(String(b.symbol || ''));
      return (va - vb) * sign;
    });
  }

  /**
   * Normalize a price series to canvas points.
   * Returns [{x,y},...] within [pad, width-pad] x [pad, height-pad]; y inverted (higher price = smaller y).
   * Flat series renders as a mid-height line. Empty/invalid -> [].
   */
  function sparklinePoints(prices, width, height, pad) {
    const p = pad === undefined ? 2 : pad;
    const vals = (prices || []).map(num).filter(function (v) { return v !== null; });
    if (vals.length === 0 || !(width > 0) || !(height > 0)) return [];
    const min = Math.min.apply(null, vals);
    const max = Math.max.apply(null, vals);
    const span = max - min;
    const innerW = Math.max(0, width - p * 2);
    const innerH = Math.max(0, height - p * 2);
    return vals.map(function (v, i) {
      const x = vals.length === 1 ? p + innerW / 2 : p + (innerW * i) / (vals.length - 1);
      const y = span === 0 ? p + innerH / 2 : p + innerH - ((v - min) / span) * innerH;
      return { x: round2(x), y: round2(y) };
    });
  }

  function round2(n) { return Math.round(n * 100) / 100; }

  function fmtUSD(v) {
    const n = num(v);
    if (n === null) return '—';
    const abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(2) + 'K';
    return '$' + n.toFixed(2);
  }

  function fmtPrice(v) {
    const n = num(v);
    if (n === null) return '—';
    if (n >= 1) return '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (n >= 0.01) return '$' + n.toFixed(4);
    return '$' + n.toFixed(10).replace(/0+$/, '').replace(/\.$/, '.0');
  }

  function fmtPct(v) {
    const n = num(v);
    if (n === null) return '—';
    return (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
  }

  function fmtRatio(v) {
    const n = num(v);
    if (n === null) return '—';
    return n.toFixed(3) + '×';
  }

  function topBy(coins, get, n, dir) {
    const sign = dir === 'asc' ? 1 : -1;
    return (coins || [])
      .map(function (c) { return { c: c, v: get(c) }; })
      .filter(function (x) { return x.v !== null; })
      .sort(function (a, b) { return (a.v - b.v) * sign; })
      .slice(0, n)
      .map(function (x) { return x.c; });
  }

  /**
   * Daily recap markdown from a (filtered) coin list.
   * opts: { dateLabel: string, sourceLabel: string, topN: number }
   */
  function buildRecap(coins, opts) {
    const o = Object.assign({ dateLabel: '', sourceLabel: 'CoinGecko', topN: 5 }, opts || {});
    const list = coins || [];
    const gainers = topBy(list, function (c) { return num(c.price_change_percentage_24h); }, o.topN, 'desc');
    const losers = topBy(list, function (c) { return num(c.price_change_percentage_24h); }, o.topN, 'asc');
    const liquid = topBy(list, volMcapRatio, o.topN, 'desc');
    const movers = topBy(list, function (c) {
      const chg = num(c.price_change_percentage_24h);
      return chg === null ? null : Math.abs(chg);
    }, 10, 'desc');

    function row(c, i) {
      return '| ' + (i + 1) + ' | ' + (c.name || c.id || '?') + ' (' + String(c.symbol || '').toUpperCase() + ') | ' +
        fmtPrice(c.current_price) + ' | ' + fmtPct(c.price_change_percentage_24h) + ' | ' +
        fmtUSD(c.market_cap) + ' | ' + fmtUSD(c.total_volume) + ' | ' + fmtRatio(volMcapRatio(c)) + ' |';
    }
    function section(title, arr) {
      const lines = ['## ' + title, ''];
      if (!arr.length) { lines.push('_No tokens match._', ''); return lines; }
      lines.push('| # | Token | Price | 24h | Market cap | 24h volume | Vol/Mcap |');
      lines.push('|---|-------|-------|-----|------------|------------|----------|');
      arr.forEach(function (c, i) { lines.push(row(c, i)); });
      lines.push('');
      return lines;
    }

    const out = [];
    out.push('# Solana Long-Tail Radar — Daily Recap' + (o.dateLabel ? ' (' + o.dateLabel + ')' : ''));
    out.push('');
    out.push('Long-tail Solana-ecosystem tokens tracked: **' + list.length + '**. Data: ' + o.sourceLabel + '.');
    out.push('');
    out.push.apply(out, section('Top movers (by |24h change|)', movers));
    out.push.apply(out, section('Top gainers (24h)', gainers));
    out.push.apply(out, section('Top losers (24h)', losers));
    out.push.apply(out, section('Highest volume / market-cap (liquidity heat)', liquid));
    out.push('---');
    out.push('Generated by Solana Long-Tail Radar. Market data by CoinGecko; on-chain supply via Solana JSON-RPC. Not financial advice.');
    out.push('');
    return out.join('\n');
  }

  /** Extract Solana mint from a CoinGecko /coins/{id} payload (platforms.solana). */
  function solanaMint(detail) {
    if (!detail || typeof detail !== 'object') return null;
    const p = detail.platforms || {};
    const mint = p.solana || p.Solana || null;
    return typeof mint === 'string' && mint.length > 0 ? mint : null;
  }

  /** Format a getTokenSupply result value ({amount, decimals, uiAmount}) for display. */
  function fmtSupply(value) {
    if (!value || typeof value !== 'object') return null;
    const ui = num(value.uiAmount);
    const dec = num(value.decimals);
    if (ui === null && !value.amount) return null;
    const uiStr = ui === null ? String(value.amount) : ui.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return { uiAmount: uiStr, decimals: dec, rawAmount: value.amount ? String(value.amount) : null };
  }

  return {
    volMcapRatio: volMcapRatio,
    filterTokens: filterTokens,
    sortTokens: sortTokens,
    sparklinePoints: sparklinePoints,
    fmtUSD: fmtUSD,
    fmtPrice: fmtPrice,
    fmtPct: fmtPct,
    fmtRatio: fmtRatio,
    buildRecap: buildRecap,
    solanaMint: solanaMint,
    fmtSupply: fmtSupply
  };
});
