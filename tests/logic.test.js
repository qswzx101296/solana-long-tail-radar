/* Node tests for js/logic.js — run: node tests/logic.test.js */
'use strict';
const assert = require('node:assert');
const L = require('../js/logic.js');

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log('ok - ' + name);
}

const coins = [
  { id: 'solana', symbol: 'sol', name: 'Solana', current_price: 200, market_cap: 1e11, market_cap_rank: 5, total_volume: 4e9, price_change_percentage_24h: 3 },
  { id: 'pyth-network', symbol: 'pyth', name: 'Pyth Network', current_price: 0.17, market_cap: 9.4e8, market_cap_rank: 118, total_volume: 4.2e7, price_change_percentage_24h: 5.6 },
  { id: 'raydium', symbol: 'ray', name: 'Raydium', current_price: 1.9, market_cap: 5e8, market_cap_rank: 164, total_volume: 6.1e7, price_change_percentage_24h: 11.2 },
  { id: 'cope', symbol: 'cope', name: 'Cope', current_price: 0.12, market_cap: 4.2e6, market_cap_rank: 1380, total_volume: 1.8e5, price_change_percentage_24h: -14.6 },
  { id: 'norank', symbol: 'nrk', name: 'NoRank', current_price: 1, market_cap: 1e6, market_cap_rank: null, total_volume: 5e4, price_change_percentage_24h: 2 }
];

check('volMcapRatio computes and guards bad input', () => {
  assert.ok(Math.abs(L.volMcapRatio(coins[2]) - 0.122) < 1e-9);
  assert.strictEqual(L.volMcapRatio({ total_volume: 10, market_cap: 0 }), null);
  assert.strictEqual(L.volMcapRatio({}), null);
  assert.strictEqual(L.volMcapRatio(null), null);
});

check('filterTokens default long-tail keeps rank > 100 only', () => {
  const out = L.filterTokens(coins, {});
  assert.deepStrictEqual(out.map(c => c.id), ['pyth-network', 'raydium', 'cope']);
});

check('filterTokens mcap ceiling + min vol ratio + direction + query', () => {
  assert.deepStrictEqual(
    L.filterTokens(coins, { rankBeyond: 100, mcapCeiling: 6e8 }).map(c => c.id),
    ['raydium', 'cope']);
  assert.deepStrictEqual(
    L.filterTokens(coins, { rankBeyond: 100, minVolRatio: 0.1 }).map(c => c.id),
    ['raydium']);
  assert.deepStrictEqual(
    L.filterTokens(coins, { rankBeyond: 100, direction: 'losers' }).map(c => c.id),
    ['cope']);
  assert.deepStrictEqual(
    L.filterTokens(coins, { rankBeyond: null, query: 'PYTH' }).map(c => c.id),
    ['pyth-network']);
});

check('sortTokens orders desc with nulls last, asc for rank', () => {
  const byChg = L.sortTokens(coins, 'price_change_percentage_24h', 'desc');
  assert.strictEqual(byChg[0].id, 'raydium');
  assert.strictEqual(byChg[byChg.length - 1].id, 'cope');
  const byRatio = L.sortTokens(coins, 'vol_ratio', 'desc');
  assert.strictEqual(byRatio[0].id, 'raydium');
  const byRank = L.sortTokens(coins, 'market_cap_rank', 'asc');
  assert.strictEqual(byRank[0].id, 'solana');
  assert.strictEqual(byRank[byRank.length - 1].id, 'norank'); // null rank last
});

check('sparklinePoints normalizes, inverts y, handles flat/empty', () => {
  const pts = L.sparklinePoints([1, 2, 3], 100, 30, 2);
  assert.strictEqual(pts.length, 3);
  assert.strictEqual(pts[0].x, 2);
  assert.strictEqual(pts[2].x, 98);
  assert.ok(pts[2].y < pts[0].y, 'higher price -> smaller y');
  assert.strictEqual(pts[2].y, 2);
  assert.strictEqual(pts[0].y, 28);
  const flat = L.sparklinePoints([5, 5, 5], 100, 30, 2);
  assert.ok(flat.every(p => p.y === 15));
  assert.deepStrictEqual(L.sparklinePoints([], 100, 30), []);
  assert.deepStrictEqual(L.sparklinePoints([null, 'x'], 100, 30), []);
  const single = L.sparklinePoints([7], 100, 30, 2);
  assert.strictEqual(single.length, 1);
  assert.strictEqual(single[0].x, 50);
});

check('formatters', () => {
  assert.strictEqual(L.fmtUSD(2.14e9), '$2.14B');
  assert.strictEqual(L.fmtUSD(4.98e8), '$498.00M');
  assert.strictEqual(L.fmtUSD(null), '—');
  assert.strictEqual(L.fmtPct(-4.28), '-4.28%');
  assert.strictEqual(L.fmtPct(3.42), '+3.42%');
  assert.strictEqual(L.fmtRatio(0.122), '0.122×');
  assert.strictEqual(L.fmtPrice(0.0000312), '$0.0000312');
  assert.strictEqual(L.fmtPrice(1.37e-8), '$0.0000000137');
  assert.ok(L.fmtPrice(214.32).startsWith('$214'));
});

check('buildRecap contains sections, top mover first, source label', () => {
  const md = L.buildRecap(L.filterTokens(coins, {}), { dateLabel: '2026-12-08', sourceLabel: 'CoinGecko API (live)', topN: 2 });
  assert.ok(md.includes('# Solana Long-Tail Radar — Daily Recap (2026-12-08)'));
  assert.ok(md.includes('## Top movers (by |24h change|)'));
  assert.ok(md.includes('## Top gainers (24h)'));
  assert.ok(md.includes('## Top losers (24h)'));
  assert.ok(md.includes('## Highest volume / market-cap (liquidity heat)'));
  assert.ok(md.includes('Raydium (RAY)'));
  assert.ok(md.includes('CoinGecko API (live)'));
  assert.ok(md.includes('Not financial advice'));
  const moversSection = md.split('## Top movers')[1];
  assert.ok(moversSection.indexOf('Cope') < moversSection.indexOf('Raydium'), '|change| puts Cope (14.6) before Raydium (11.2)');
  const empty = L.buildRecap([], {});
  assert.ok(empty.includes('tracked: **0**'));
});

check('solanaMint + fmtSupply', () => {
  assert.strictEqual(L.solanaMint({ platforms: { solana: 'Mint111' } }), 'Mint111');
  assert.strictEqual(L.solanaMint({ platforms: {} }), null);
  assert.strictEqual(L.solanaMint(null), null);
  const f = L.fmtSupply({ amount: '1000000000', decimals: 6, uiAmount: 1000 });
  assert.strictEqual(f.uiAmount, '1,000');
  assert.strictEqual(f.decimals, 6);
  assert.strictEqual(L.fmtSupply(null), null);
});

console.log('\nAll ' + passed + ' test groups passed.');
