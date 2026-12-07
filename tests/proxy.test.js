/* Node tests for lib/proxy-core.js — run: node tests/proxy.test.js
   Uses a fake key and a stubbed fetch; no network and no real secret. */
'use strict';
const assert = require('node:assert');

process.env.COINGECKO_API_KEY = 'test-key-not-real';
process.env.COINGECKO_PLAN = 'analyst';
process.env.CACHE_TTL_MS = '60000';

const proxy = require('../lib/proxy-core');

let passed = 0;
function check(name) {
  passed += 1;
  console.log('ok - ' + name);
}

function mockRes() {
  return {
    statusCode: null,
    headers: {},
    body: '',
    writeHead: function (status, headers) {
      this.statusCode = status;
      this.headers = headers || {};
    },
    end: function (body) {
      this.body = body === undefined || body === null ? '' : String(body);
    }
  };
}

function upstreamJson(body) {
  return {
    status: 200,
    text: async function () { return JSON.stringify(body); }
  };
}

(async function main() {
  const calls = [];
  global.fetch = async function (url, options) {
    calls.push({ url: String(url), options: options || {} });
    if (String(url).includes('api.mainnet-beta.solana.com')) {
      return upstreamJson({ jsonrpc: '2.0', id: 1, result: { value: { amount: '1000', decimals: 6, uiAmount: 0.001 } } });
    }
    return upstreamJson({ ok: true });
  };

  // Ping injects the server-side header, returns cache headers, and never echoes the key.
  let res = mockRes();
  await proxy.handleCoinGecko({ method: 'GET', url: '/api/ping', headers: {} }, res, 'ping');
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(calls.length, 1);
  assert.ok(calls[0].url.startsWith('https://pro-api.coingecko.com/api/v3/ping'), 'ping upstream URL');
  assert.ok(calls[0].options.headers['x-cg-pro-api-key'] === process.env.COINGECKO_API_KEY, 'pro key header injected server-side');
  assert.ok(!res.body.includes(process.env.COINGECKO_API_KEY), 'response must not contain the key');
  assert.ok(String(res.headers['cache-control']).includes('s-maxage=60'), '60s shared cache header');
  assert.strictEqual(res.headers['x-radar-cache'], 'miss');
  check('ping injects key server-side with 60s cache header');

  // Second ping is served from the in-memory cache.
  res = mockRes();
  await proxy.handleCoinGecko({ method: 'GET', url: '/api/ping', headers: {} }, res, 'ping');
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(calls.length, 1, 'cache hit must not call upstream again');
  assert.strictEqual(res.headers['x-radar-cache'], 'hit');
  check('ping cache hit avoids a second upstream call');

  // Markets whitelist: valid app query passes, unknown parameters are rejected before fetch.
  const marketsUrl = '/api/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=24h';
  res = mockRes();
  await proxy.handleCoinGecko({ method: 'GET', url: marketsUrl, headers: {} }, res, 'markets');
  assert.strictEqual(res.statusCode, 200);
  assert.ok(calls[calls.length - 1].url.includes('/api/v3/coins/markets?'), 'markets upstream path');
  assert.ok(calls[calls.length - 1].url.includes('category=solana-ecosystem'), 'markets category preserved');

  const beforeReject = calls.length;
  res = mockRes();
  await proxy.handleCoinGecko({ method: 'GET', url: marketsUrl + '&foo=bar', headers: {} }, res, 'markets');
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(calls.length, beforeReject, 'rejected query must not reach upstream');
  check('markets whitelist accepts app query and rejects unknown parameters');

  // Coin detail validates ids and boolean query values.
  res = mockRes();
  await proxy.handleCoinGecko({
    method: 'GET',
    url: '/api/coins/raydium?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false',
    headers: {},
    query: { id: 'raydium' }
  }, res, 'coin', 'raydium');
  assert.strictEqual(res.statusCode, 200);
  assert.ok(calls[calls.length - 1].url.includes('/api/v3/coins/raydium?'), 'coin upstream path');

  res = mockRes();
  await proxy.handleCoinGecko({ method: 'GET', url: '/api/coins/..%2Fsecret', headers: {} }, res, 'coin', '../secret');
  assert.strictEqual(res.statusCode, 400);
  check('coin detail validates the coin id');

  // RPC proxy allows getTokenSupply only and caches by mint + id.
  const mint = '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
  const rpcBody = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenSupply', params: [mint] });
  const beforeRpc = calls.length;
  res = mockRes();
  await proxy.handleRpc({ method: 'POST', url: '/api/rpc', headers: {}, body: rpcBody }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(calls.length, beforeRpc + 1);
  assert.ok(res.body.includes('"uiAmount":0.001'), 'RPC supply returned');

  res = mockRes();
  await proxy.handleRpc({ method: 'POST', url: '/api/rpc', headers: {}, body: rpcBody }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(calls.length, beforeRpc + 1, 'RPC cache hit must not call upstream again');
  assert.strictEqual(res.headers['x-radar-cache'], 'hit');

  res = mockRes();
  await proxy.handleRpc({
    method: 'POST',
    url: '/api/rpc',
    headers: {},
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [mint] })
  }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(calls.length, beforeRpc + 1, 'rejected RPC method must not reach upstream');
  check('RPC proxy allows getTokenSupply only and caches responses');

  console.log('\nAll ' + passed + ' proxy test groups passed.');
})().catch(function (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
