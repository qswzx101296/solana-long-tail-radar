/* Solana Long-Tail Radar — local static server + CoinGecko proxy.
   Node stdlib only. The CoinGecko API key lives ONLY here (server-side, from .env);
   browser code never sees it. Run: node server.js  (PORT env optional, default 8787)

   Env lookup order for COINGECKO_API_KEY:
     1. process.env.COINGECKO_API_KEY
     2. ../.env  (~/workspace/superteam/coingecko/.env in this workspace layout)
     3. ./.env   (project root)
   Optional: COINGECKO_PLAN=analyst|demo (default analyst), PORT, CACHE_TTL_MS. */
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 8787);
const CACHE_TTL_MS = Number(process.env.CACHE_TTL_MS || 60000);

function loadEnvFile(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    text.split(/\r?\n/).forEach(function (line) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) return;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    });
    return true;
  } catch (e) { return false; }
}
loadEnvFile(path.join(ROOT, '..', '.env'));
loadEnvFile(path.join(ROOT, '.env'));

const API_KEY = (process.env.COINGECKO_API_KEY || '').trim();
const PLAN = (process.env.COINGECKO_PLAN || 'analyst').toLowerCase();
const UPSTREAM = PLAN === 'demo'
  ? { host: 'api.coingecko.com', header: 'x-cg-demo-api-key' }
  : { host: 'pro-api.coingecko.com', header: 'x-cg-pro-api-key' };

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const cache = new Map(); // url -> { at, status, contentType, body }

function proxyApi(req, res, url) {
  if (!API_KEY) {
    res.writeHead(503, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'COINGECKO_API_KEY not configured on server' }));
    return;
  }
  const upstreamPath = '/api/v3' + url.pathname.replace(/^\/api/, '') + url.search;
  const hit = cache.get(upstreamPath);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    res.writeHead(hit.status, { 'content-type': hit.contentType, 'x-radar-cache': 'hit' });
    res.end(hit.body);
    return;
  }
  const headers = { accept: 'application/json' };
  headers[UPSTREAM.header] = API_KEY;
  const upReq = https.request(
    { host: UPSTREAM.host, path: upstreamPath, method: 'GET', headers: headers },
    function (upRes) {
      const chunks = [];
      upRes.on('data', function (c) { chunks.push(c); });
      upRes.on('end', function () {
        const body = Buffer.concat(chunks);
        const contentType = upRes.headers['content-type'] || 'application/json';
        if (upRes.statusCode >= 200 && upRes.statusCode < 300) {
          cache.set(upstreamPath, { at: Date.now(), status: upRes.statusCode, contentType: contentType, body: body });
        }
        res.writeHead(upRes.statusCode, { 'content-type': contentType, 'x-radar-cache': 'miss' });
        res.end(body);
      });
    }
  );
  upReq.on('error', function (err) {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Upstream request failed: ' + err.message }));
  });
  upReq.end();
}

function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.normalize(path.join(ROOT, rel));
  if (!filePath.startsWith(ROOT) || path.basename(filePath).startsWith('.env')) {
    res.writeHead(403, { 'content-type': 'text/plain' });
    res.end('Forbidden');
    return;
  }
  fs.readFile(filePath, function (err, data) {
    if (err) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  });
}

const rpcCache = new Map(); // request body -> { at, body }

function proxyRpc(req, res) {
  const chunks = [];
  req.on('data', function (c) { chunks.push(c); });
  req.on('end', function () {
    const body = Buffer.concat(chunks).toString('utf8');
    const hit = rpcCache.get(body);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      res.writeHead(200, { 'content-type': 'application/json', 'x-radar-cache': 'hit' });
      res.end(hit.body);
      return;
    }
    const upReq = https.request(
      { host: 'api.mainnet-beta.solana.com', path: '/', method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' } },
      function (upRes) {
        const out = [];
        upRes.on('data', function (c) { out.push(c); });
        upRes.on('end', function () {
          const respBody = Buffer.concat(out);
          if (upRes.statusCode >= 200 && upRes.statusCode < 300) {
            rpcCache.set(body, { at: Date.now(), body: respBody });
          }
          res.writeHead(upRes.statusCode, { 'content-type': 'application/json', 'x-radar-cache': 'miss' });
          res.end(respBody);
        });
      }
    );
    upReq.on('error', function (err) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { message: 'Solana RPC upstream failed: ' + err.message } }));
    });
    upReq.end(body);
  });
}

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, keyConfigured: Boolean(API_KEY), plan: PLAN, cacheEntries: cache.size }));
    return;
  }
  if (url.pathname.startsWith('/api/')) { proxyApi(req, res, url); return; }
  if (url.pathname === '/rpc' && req.method === 'POST') { proxyRpc(req, res); return; }
  serveStatic(req, res, url);
});

server.listen(PORT, function () {
  console.log('Solana Long-Tail Radar: http://localhost:' + PORT +
    '  (CoinGecko plan: ' + PLAN + ', key configured: ' + (API_KEY ? 'yes' : 'NO — sample mode') +
    ', cache TTL: ' + CACHE_TTL_MS + 'ms)');
});
