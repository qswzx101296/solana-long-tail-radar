# BUILD-NOTES — Solana Long-Tail Radar v1

Build date: 2026-12-08 (CST). Deadline: 2026-12-16 07:59 CST.
Stack: plain HTML/CSS/JS front end + Node stdlib proxy (`server.js`). No build
step, no paid services, no dependencies to install. The CoinGecko Analyst key is
read by `server.js` from `~/workspace/superteam/coingecko/.env`
(`COINGECKO_API_KEY`); its value was never printed, logged, or written into any
project file. Access ends 2026-12-31.

## What was built

- `index.html` + `assets/styles.css` — dashboard shell: trending strip, filter
  controls (search, rank-beyond, mcap ceiling, min vol/mcap, direction, sort,
  table/cards toggle), results table/cards with canvas 7d sparklines, token
  detail panel, daily-recap generator (generate/copy/download markdown).
- `js/logic.js` — pure, Node-testable logic: `filterTokens`, `sortTokens`,
  `volMcapRatio`, `sparklinePoints`, formatters, `buildRecap`, `solanaMint`,
  `fmtSupply`.
- `js/app.js` — loads data through the same-origin proxy (`/api/*`), falls back
  to badged sample data on any failure; detail panel resolves the Solana mint
  via `/coins/{id}` and fetches supply via proxied Solana RPC (`/rpc`, direct
  RPC fallback). URL params: `?token=<id>`, `?view=cards`, `?recap=1`.
- `js/sample-data.js` — 20 CoinGecko-shaped sample coins with deterministic
  sparklines (development fallback only).
- `js/config.js` / `js/config.example.js` — browser config with **no key**
  (`apiBase: '/api'`, Solana RPC URL only).
- `server.js` — static server + proxy: `/api/*` → CoinGecko Pro API with
  `x-cg-pro-api-key` injected server-side; `POST /rpc` → Solana mainnet RPC;
  60s in-memory cache for both; `/healthz`; refuses to serve `.env` (403).
- `tests/logic.test.js`, `README.md`, `.gitignore` (`.env*` ignored).

## Verification evidence (all run locally, 2026-12-08)

### Unit tests
- `node tests/logic.test.js` → **8/8 test groups passed** (vol/mcap guard,
  long-tail filter, ceiling/ratio/direction/query filters, sorting with nulls
  last, sparkline normalization incl. flat/empty/single, formatters, recap
  sections + ordering, mint/supply helpers).
- Defects found & fixed during testing:
  1. `num(null)` returned 0 (`Number(null)`), so null-rank coins sorted first —
     fixed with an explicit null/undefined/'' guard; test now passes.
  2. Tiny-price formatting produced `$1.37e-8` — changed to fixed-point trim
     (`$0.0000000137`); regression assertion added.
  3. Sample RAY mint had a typo vs the live API value — corrected to the
     `/coins/raydium` `platforms.solana` value.

### Live proxy calls (through `http://localhost:8787`, key server-side)
- `GET /healthz` → 200 `{"ok":true,"keyConfigured":true,"plan":"analyst",...}`
- `GET /api/ping` → 200 `{"gecko_says":"(V3) To the Moon!"}`
- `GET /api/coins/markets?vs_currency=usd&category=solana-ecosystem&sparkline=true...`
  → 200, 985,009 bytes, **250 coins**; **183 long-tail** (rank > 100);
  246 with 7d sparklines (168 points each). First long-tail rows: SOFID #101,
  PYTH #111, RAY #112.
- `GET /api/search/trending` → 200, 15 trending coins.
- `GET /api/coins/raydium?...` → 200; `platforms.solana` =
  `4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R`.
- `POST /rpc` `getTokenSupply` (RAY mint) → 200; `uiAmount` 554,997,251.603002,
  decimals 6 (slot 478,680,995). Direct RPC to api.mainnet-beta.solana.com
  also verified 200 with the same value.
- Cache: repeat `GET /api/ping` → `x-radar-cache: miss` then `hit`.
- Static: `GET /` → 200. Secret guard: `GET /../.env` (path-as-is) → **403**.
- Sample fallback: server on :8788 with empty key → `/api/ping` 503
  `COINGECKO_API_KEY not configured`; UI rendered badged sample data
  (16 of 20 sample tokens match default filters).
- Key-safety grep: `x-cg-*-api-key` appears **only** in `server.js`;
  `COINGECKO_API_KEY` referenced only in `server.js`; no `.env` inside the
  project directory.

### Screenshots (headless Chrome, live data unless noted)
- `screenshots/dashboard-live.png` — live badge, 183/250 match, sparklines.
- `screenshots/detail-raydium-live.png` — Raydium detail: mint + on-chain
  supply 554,997,251.6 (decimals 6) from Solana RPC.
- `screenshots/cards-live.png` — cards view.
- `screenshots/recap-live.png` — generated daily recap (183 tokens, live).
- `screenshots/dashboard-sample.png` — sample-mode fallback with warning badge.
- UI defects found in screenshots & fixed: table Vol/Mcap + 7d columns clipped
  (tightened paddings, name ellipsis, narrower sparkline); browser-direct RPC
  fetch failed in this environment (routed RPC through `/rpc` proxy with
  direct fallback — detail screenshot re-verified with live supply).

## How to run for the demo

```bash
cd solana-long-tail-radar
# key in ../.env or ./.env as COINGECKO_API_KEY=... (gitignored, never commit)
node server.js        # http://localhost:8787
```

## Still needed (handled by parent, outside this build)

- Public GitHub repo (push without `.env`; `server.js` + static app only).
- Demo video ≤ 3 min (live mode: filters → detail/RPC → recap).
- X build-in-public posts tagging @coingecko_api @superteam.
- Final submission on Superteam Earn before 2026-12-16 07:59 CST.
- Note: Analyst API access ends 2026-12-31 — record the demo while the key is live.
