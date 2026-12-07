/* Bundled sample data (development fallback only).
   Shape mirrors CoinGecko /coins/markets rows so live mode is a drop-in swap.
   Prices/sparklines are illustrative, generated deterministically — NOT live market data. */
(function () {
  'use strict';

  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function spark(seed, endPrice, driftPct) {
    const rnd = mulberry32(seed);
    const points = 42;
    const start = endPrice / (1 + driftPct / 100);
    const out = [];
    for (let i = 0; i < points; i++) {
      const t = i / (points - 1);
      const base = start + (endPrice - start) * t;
      const noise = (rnd() - 0.5) * 0.06 * endPrice;
      out.push(Math.max(endPrice * 0.05, base + noise));
    }
    out[points - 1] = endPrice;
    return out;
  }

  // id, symbol, name, price, mcap, rank, volume, chg24h, mint (null = none known)
  const RAW = [
    ['solana', 'sol', 'Solana', 214.32, 116400000000, 5, 4200000000, 3.42, null],
    ['bonk', 'bonk', 'Bonk', 0.0000312, 2140000000, 61, 210000000, 8.15, 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'],
    ['dogwifhat', 'wif', 'dogwifhat', 1.842, 1840000000, 72, 164000000, -4.28, 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'],
    ['jupiter-exchange-solana', 'jup', 'Jupiter', 0.812, 2210000000, 58, 98000000, 2.07, 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN'],
    ['pyth-network', 'pyth', 'Pyth Network', 0.168, 940000000, 118, 42000000, 5.63, 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3'],
    ['raydium', 'ray', 'Raydium', 1.934, 498000000, 164, 61000000, 11.24, '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R'],
    ['orca', 'orca', 'Orca', 2.41, 168000000, 287, 9400000, -2.86, 'orcaEKTdK7LKz57vaAYr9QeNsVEPfiu6QeMU1kektZE'],
    ['jito-governance-token', 'jto', 'Jito', 2.97, 412000000, 186, 28000000, 6.91, 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL'],
    ['marinade', 'mnde', 'Marinade', 0.121, 61000000, 512, 1800000, -6.44, 'MNDEFzGvMt87ueuHvVU9VcTqsAP5b3fTGPsHuuPA5ey'],
    ['stepn', 'gmt', 'STEPN', 0.142, 85000000, 448, 5200000, 1.93, null],
    ['samoyedcoin', 'samo', 'Samoyedcoin', 0.00412, 19600000, 812, 2600000, 18.72, '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'],
    ['bonfida', 'fida', 'Bonfida', 0.238, 64000000, 492, 3100000, -9.31, 'EchesyfXePKdLtoiZSL8pBe8Myagyy8ZRqsACNCFGnvp'],
    ['star-atlas', 'atlas', 'Star Atlas', 0.00184, 9800000, 1044, 740000, 4.55, null],
    ['cope', 'cope', 'Cope', 0.118, 4200000, 1380, 180000, -14.62, null],
    ['media-network', 'media', 'Media Network', 0.212, 2600000, 1620, 42000, 22.48, null],
    ['solanium', 'slim', 'Solanium', 0.062, 1800000, 1785, 96000, -3.18, null],
    ['chick', 'chick', 'Chick', 0.0034, 890000, 2110, 210000, 31.05, null],
    ['radiant', 'rdd', 'Radiant', 0.047, 640000, 2340, 58000, -18.94, null],
    ['sunny-aggregator', 'sunny', 'Sunny Aggregator', 0.0021, 410000, 2560, 12500, 7.27, null],
    ['tulip-protocol', 'tulip', 'Tulip Protocol', 0.089, 320000, 2690, 8900, -1.42, null]
  ];

  const coins = RAW.map(function (r, i) {
    return {
      id: r[0],
      symbol: r[1],
      name: r[2],
      image: '',
      current_price: r[3],
      market_cap: r[4],
      market_cap_rank: r[5],
      total_volume: r[6],
      price_change_percentage_24h: r[7],
      sparkline_in_7d: { price: spark(20261208 + i * 97, r[3], r[7] * 2.2) },
      platforms: r[8] ? { solana: r[8] } : {}
    };
  });

  const trending = [
    { id: 'raydium', symbol: 'ray', name: 'Raydium', market_cap_rank: 164, score: 0 },
    { id: 'samoyedcoin', symbol: 'samo', name: 'Samoyedcoin', market_cap_rank: 812, score: 1 },
    { id: 'pyth-network', symbol: 'pyth', name: 'Pyth Network', market_cap_rank: 118, score: 2 },
    { id: 'chick', symbol: 'chick', name: 'Chick', market_cap_rank: 2110, score: 3 },
    { id: 'jito-governance-token', symbol: 'jto', name: 'Jito', market_cap_rank: 186, score: 4 }
  ];

  window.SAMPLE_DATA = { coins: coins, trending: trending, generated_note: 'Illustrative sample data for development only.' };
})();
