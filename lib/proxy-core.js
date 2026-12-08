/* Solana Long-Tail Radar — shared server-side proxy core.
   Used by local server.js and by the Vercel serverless functions in /api.
   The CoinGecko API key is read from process.env.COINGECKO_API_KEY on the
   server only; it is never sent to the browser or included in responses. */
'use strict';

const cache = new Map(); // cacheKey -> { at, status, body }
const rpcCache = new Map(); // mint + id -> { at, body }

function cacheTtlMs() {
  const n = Number(process.env.CACHE_TTL_MS || 60000);
  return Number.isFinite(n) && n >= 0 ? n : 60000;
}

function config() {
  const key = String(process.env.COINGECKO_API_KEY || '').trim();
  const plan = String(process.env.COINGECKO_PLAN || 'analyst').toLowerCase();
  const upstream = plan === 'demo'
    ? { host: 'api.coingecko.com', header: 'x-cg-demo-api-key' }
    : { host: 'pro-api.coingecko.com', header: 'x-cg-pro-api-key' };
  return { key: key, plan: plan, upstream: upstream };
}

function getStatus() {
  const cfg = config();
  return {
    ok: true,
    keyConfigured: Boolean(cfg.key),
    plan: cfg.plan,
    cacheEntries: cache.size + rpcCache.size
  };
}

function cacheControl() {
  const seconds = Math.max(0, Math.round(cacheTtlMs() / 1000));
  return 'public, max-age=0, s-maxage=' + seconds + ', stale-while-revalidate=30';
}

function send(res, status, body, headers) {
  const finalHeaders = Object.assign({ 'content-type': 'application/json; charset=utf-8' }, headers || {});
  if (typeof res.writeHead === 'function') {
    res.writeHead(status, finalHeaders);
    res.end(body);
    return;
  }
  if (typeof res.status === 'function') {
    Object.keys(finalHeaders).forEach(function (name) {
      if (typeof res.setHeader === 'function') res.setHeader(name, finalHeaders[name]);
    });
    res.status(status).send(body);
    return;
  }
  throw new Error('Unsupported response object');
}

function sendJson(res, status, obj, headers) {
  send(res, status, JSON.stringify(obj), Object.assign({ 'cache-control': 'no-store' }, headers || {}));
}

function sanitizeBody(text, key) {
  if (!key) return text;
  return String(text).split(key).join('[redacted]');
}

function parseUrl(req) {
  return new URL((req && req.url) || '/', 'http://localhost');
}

function badRequest(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

function requireOnlyParams(params, allowed) {
  const allowedSet = new Set(allowed);
  for (const name of params.keys()) {
    if (!allowedSet.has(name)) throw badRequest('Unsupported query parameter: ' + name);
  }
}

function buildMarketsQuery(params) {
  requireOnlyParams(params, [
    'vs_currency', 'category', 'order', 'per_page', 'page', 'sparkline',
    'price_change_percentage'
  ]);
  const out = new URLSearchParams();
  const vsCurrency = params.get('vs_currency') || 'usd';
  if (vsCurrency !== 'usd') throw badRequest('vs_currency must be usd');
  out.set('vs_currency', vsCurrency);

  const category = params.get('category') || 'solana-ecosystem';
  if (category !== 'solana-ecosystem') throw badRequest('category must be solana-ecosystem');
  out.set('category', category);

  const order = params.get('order') || 'market_cap_desc';
  if (order !== 'market_cap_desc') throw badRequest('order must be market_cap_desc');
  out.set('order', order);

  const perPage = Number(params.get('per_page') || '250');
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 250) {
    throw badRequest('per_page must be an integer from 1 to 250');
  }
  out.set('per_page', String(perPage));

  const page = Number(params.get('page') || '1');
  if (!Number.isInteger(page) || page < 1 || page > 10) {
    throw badRequest('page must be an integer from 1 to 10');
  }
  out.set('page', String(page));

  const sparkline = params.get('sparkline') || 'true';
  if (sparkline !== 'true' && sparkline !== 'false') throw badRequest('sparkline must be true or false');
  out.set('sparkline', sparkline);

  const pct = params.get('price_change_percentage') || '24h';
  if (pct !== '24h') throw badRequest('price_change_percentage must be 24h');
  out.set('price_change_percentage', pct);
  return out;
}

function buildCoinQuery(params) {
  const allowed = ['localization', 'tickers', 'market_data', 'community_data', 'developer_data', 'sparkline'];
  requireOnlyParams(params, allowed);
  const out = new URLSearchParams();
  allowed.forEach(function (name) {
    const value = params.get(name) || 'false';
    if (value !== 'true' && value !== 'false') throw badRequest(name + ' must be true or false');
    out.set(name, value);
  });
  return out;
}

function buildCoinGeckoPath(route, params, id) {
  if (route === 'ping') {
    requireOnlyParams(params, []);
    return '/api/v3/ping';
  }
  if (route === 'trending') {
    requireOnlyParams(params, []);
    return '/api/v3/search/trending';
  }
  if (route === 'markets') {
    return '/api/v3/coins/markets?' + buildMarketsQuery(params).toString();
  }
  if (route === 'coin') {
    const coinId = String(id || '').trim();
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/.test(coinId)) throw badRequest('Invalid coin id');
    // Vercel merges the [id] route param into the query string; it is the
    // path id, not a client-supplied CoinGecko parameter.
    const clean = new URLSearchParams(params);
    clean.delete('id');
    return '/api/v3/coins/' + encodeURIComponent(coinId) + '?' + buildCoinQuery(clean).toString();
  }
  const err = new Error('Unsupported CoinGecko route');
  err.statusCode = 404;
  throw err;
}

async function handleCoinGecko(req, res, route, id) {
  try {
    if (!req || req.method !== 'GET') {
      sendJson(res, 405, { error: 'Method not allowed' });
      return;
    }
    const cfg = config();
    if (!cfg.key) {
      sendJson(res, 503, { error: 'COINGECKO_API_KEY not configured on server' });
      return;
    }
    const url = parseUrl(req);
    let coinId = id;
    if (route === 'coin' && !coinId) {
      if (req.query && req.query.id) coinId = req.query.id;
      else coinId = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
    }
    const upstreamPath = buildCoinGeckoPath(route, url.searchParams, coinId);
    const cacheKey = cfg.upstream.host + upstreamPath;
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < cacheTtlMs()) {
      send(res, hit.status, hit.body, {
        'cache-control': cacheControl(),
        'x-radar-cache': 'hit'
      });
      return;
    }

    const headers = { accept: 'application/json' };
    headers[cfg.upstream.header] = cfg.key;
    const upstream = await fetch('https://' + cfg.upstream.host + upstreamPath, {
      method: 'GET',
      headers: headers
    });
    const rawBody = await upstream.text();
    const body = sanitizeBody(rawBody, cfg.key);
    const status = upstream.status || 502;
    if (status >= 200 && status < 300) {
      cache.set(cacheKey, { at: Date.now(), status: status, body: body });
      send(res, status, body, {
        'cache-control': cacheControl(),
        'x-radar-cache': 'miss'
      });
    } else {
      send(res, status, body, {
        'cache-control': 'no-store',
        'x-radar-cache': 'miss'
      });
    }
  } catch (err) {
    const status = err && err.statusCode ? err.statusCode : 502;
    const message = status === 502 ? 'Upstream request failed' : err.message;
    sendJson(res, status, { error: message });
  }
}

async function readBody(req) {
  if (!req) return '';
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return req.body;
    if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
    return JSON.stringify(req.body);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.length;
    if (total > 16384) throw badRequest('RPC request body too large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function validateRpcBody(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw || '{}');
  } catch (e) {
    throw badRequest('RPC body must be JSON');
  }
  if (!parsed || parsed.jsonrpc !== '2.0') throw badRequest('jsonrpc must be 2.0');
  if (parsed.method !== 'getTokenSupply') throw badRequest('Only getTokenSupply is allowed');
  if (!Array.isArray(parsed.params) || parsed.params.length !== 1) {
    throw badRequest('getTokenSupply requires exactly one mint parameter');
  }
  const mint = String(parsed.params[0] || '');
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) throw badRequest('Invalid Solana mint address');
  const id = parsed.id === undefined ? 1 : parsed.id;
  if (!(typeof id === 'string' || typeof id === 'number' || id === null)) {
    throw badRequest('Invalid JSON-RPC id');
  }
  return { jsonrpc: '2.0', id: id, method: 'getTokenSupply', params: [mint] };
}

async function handleRpc(req, res) {
  try {
    if (!req || req.method !== 'POST') {
      sendJson(res, 405, { jsonrpc: '2.0', id: null, error: { message: 'Method not allowed' } });
      return;
    }
    const rpcRequest = validateRpcBody(await readBody(req));
    const cacheKey = rpcRequest.params[0] + '|' + JSON.stringify(rpcRequest.id);
    const hit = rpcCache.get(cacheKey);
    if (hit && Date.now() - hit.at < cacheTtlMs()) {
      send(res, 200, hit.body, {
        'cache-control': cacheControl(),
        'x-radar-cache': 'hit'
      });
      return;
    }
    const upstream = await fetch('https://api.mainnet-beta.solana.com', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(rpcRequest)
    });
    const cfg = config();
    const body = sanitizeBody(await upstream.text(), cfg.key);
    const status = upstream.status || 502;
    if (status >= 200 && status < 300) {
      rpcCache.set(cacheKey, { at: Date.now(), body: body });
      send(res, status, body, {
        'cache-control': cacheControl(),
        'x-radar-cache': 'miss'
      });
    } else {
      send(res, status, body, {
        'cache-control': 'no-store',
        'x-radar-cache': 'miss'
      });
    }
  } catch (err) {
    const status = err && err.statusCode ? err.statusCode : 502;
    const message = status === 502 ? 'Solana RPC upstream failed' : err.message;
    sendJson(res, status, { jsonrpc: '2.0', id: null, error: { message: message } });
  }
}

module.exports = {
  getStatus: getStatus,
  handleCoinGecko: handleCoinGecko,
  handleRpc: handleRpc,
  _internals: {
    buildCoinGeckoPath: buildCoinGeckoPath,
    validateRpcBody: validateRpcBody,
    cache: cache,
    rpcCache: rpcCache
  }
};
