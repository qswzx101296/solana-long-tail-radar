/* Solana Long-Tail Radar — local static server + CoinGecko/Solana proxy.
   Node stdlib only. The CoinGecko API key lives ONLY server-side (from .env);
   browser code never sees it. Run: node server.js  (PORT env optional, default 8787)

   Env lookup order for COINGECKO_API_KEY:
     1. process.env.COINGECKO_API_KEY
     2. ../.env  (~/workspace/superteam/coingecko/.env in this workspace layout)
     3. ./.env   (project root; copy .env.example to .env)
   Optional: COINGECKO_PLAN=analyst|demo (default analyst), PORT, CACHE_TTL_MS.
   The /api routes are the same whitelisted handlers used by the Vercel
   serverless functions in /api (shared logic in lib/proxy-core.js). */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const proxy = require('./lib/proxy-core');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 8787);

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

function serveStatic(req, res, url) {
  let rel;
  try {
    rel = decodeURIComponent(url.pathname);
  } catch (e) {
    res.writeHead(400, { 'content-type': 'text/plain' });
    res.end('Bad request');
    return;
  }
  if (rel === '/') rel = '/index.html';
  const filePath = path.normalize(path.join(ROOT, rel));
  const base = path.basename(filePath);
  if (!filePath.startsWith(ROOT) || base === '.env' || base.startsWith('.env.')) {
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

function routeApi(req, res, url) {
  const pathname = url.pathname;
  if (pathname === '/api/rpc') {
    proxy.handleRpc(req, res);
    return;
  }
  if (pathname === '/api/ping') {
    proxy.handleCoinGecko(req, res, 'ping');
    return;
  }
  if (pathname === '/api/coins/markets') {
    proxy.handleCoinGecko(req, res, 'markets');
    return;
  }
  if (pathname === '/api/search/trending') {
    proxy.handleCoinGecko(req, res, 'trending');
    return;
  }
  const coinMatch = pathname.match(/^\/api\/coins\/([^/]+)$/);
  if (coinMatch) {
    proxy.handleCoinGecko(req, res, 'coin', decodeURIComponent(coinMatch[1]));
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify({ error: 'Unsupported API route' }));
}

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(proxy.getStatus()));
    return;
  }
  if (url.pathname.startsWith('/api/')) { routeApi(req, res, url); return; }
  if (url.pathname === '/rpc' && req.method === 'POST') { proxy.handleRpc(req, res); return; }
  serveStatic(req, res, url);
});

server.listen(PORT, function () {
  const status = proxy.getStatus();
  console.log('Solana Long-Tail Radar: http://localhost:' + PORT +
    '  (CoinGecko plan: ' + status.plan + ', key configured: ' +
    (status.keyConfigured ? 'yes' : 'NO — sample mode') + ')');
});
