# Solana Long-Tail Radar

A dashboard that surfaces **long-tail Solana-ecosystem tokens** — the ones beyond the
top-100 headlines — using CoinGecko market data, enriched with live Solana on-chain
token supply. Built for the CoinGecko × Superteam **Long Tail** hackathon
(Analytics, Data & Media track).

![Dashboard (live data)](screenshots/dashboard-live.png)

## What it does

- **Long-tail discovery** — loads the Solana-ecosystem category from CoinGecko
  (`/coins/markets`, 250 coins, 7-day sparklines included) and filters to the long
  tail: market-cap rank beyond a threshold (default: beyond top 100), optional
  market-cap ceiling, minimum 24h volume / market-cap ratio, and 24h direction.
- **Heat ranking** — search, sort (market cap, volume, 24h change, vol/mcap, rank,
  price), table or cards view, canvas sparklines for every token.
- **Trending strip** — CoinGecko `/search/trending`, click a chip to jump to a token.
- **Token detail + on-chain enrichment** — selecting a token reads its Solana mint
  from CoinGecko `/coins/{id}` (`platforms.solana`) and queries Solana mainnet
  JSON-RPC `getTokenSupply` to show live on-chain supply next to market data.
- **Daily recap generator** — one click produces a markdown recap of the currently
  filtered long tail (top movers, gainers, losers, liquidity heat) ready to copy
  or download for a daily post.

## Screenshots

| Live dashboard | Token detail (on-chain supply) |
|---|---|
| ![Dashboard](screenshots/dashboard-live.png) | ![Raydium detail](screenshots/detail-raydium-live.png) |

| Cards view | Daily recap |
|---|---|
| ![Cards](screenshots/cards-live.png) | ![Recap](screenshots/recap-live.png) |

Sample-data fallback (no key / proxy down):

![Sample mode](screenshots/dashboard-sample.png)

## Architecture — the API key never reaches the browser

CoinGecko's terms require the API key to stay out of front-end code and public
repos. This project therefore ships a tiny **local proxy** (`server.js`, Node
stdlib only, zero dependencies):

```
Browser (static app, no key, no key header)
   │  GET /api/coins/markets?...        POST /rpc (getTokenSupply)
   ▼
server.js  (local proxy, reads COINGECKO_API_KEY from .env)
   │  adds x-cg-pro-api-key server-side · 60s in-memory cache
   ▼
CoinGecko Pro API (pro-api.coingecko.com) · Solana RPC (api.mainnet-beta.solana.com)
```

- The browser only ever calls same-origin `/api/*` and `/rpc`.
- Responses are cached for 60 seconds (`x-radar-cache: hit/miss`) to respect
  rate limits.
- If the proxy or key is unavailable, the app falls back to bundled sample data
  and shows a visible **“sample data — start the proxy with an API key for live
  data”** badge. Sample mode is for development only; the demo runs live.

## CoinGecko endpoints used

| Endpoint | Used for |
|---|---|
| `GET /ping` | Health check through the proxy |
| `GET /coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=24h` | Main token list + 7d sparklines |
| `GET /search/trending` | Trending strip |
| `GET /coins/{id}` | Token detail → `platforms.solana` mint address |

Plan support: Analyst/Pro (`pro-api.coingecko.com` + `x-cg-pro-api-key`) by
default; set `COINGECKO_PLAN=demo` for the demo host/header. The switch is
server-side only.

## Solana RPC usage

`getTokenSupply` (JSON-RPC 2.0) against Solana mainnet, proxied via `POST /rpc`
(with a direct-RPC fallback in the browser if the proxy is absent). The detail
panel shows the mint, UI supply, and decimals; RPC failures degrade gracefully
to a status message without breaking market data.

## Run locally

Requirements: Node.js ≥ 18 (stdlib only — nothing to install).

```bash
# 1. Put your key in .env (never commit it — .env is gitignored)
#    In this workspace layout the server also reads ../.env
printf 'COINGECKO_API_KEY=your_key_here\n' > .env

# 2. Start the proxy + static server
node server.js            # http://localhost:8787  (PORT=xxxx to change)

# 3. Open http://localhost:8787
```

Useful URLs: `/?token=raydium` (open a token detail), `/?view=cards`,
`/?recap=1` (auto-generate the recap), `/healthz` (proxy/key status, no key value).

No key handy? `node server.js` still runs — the UI switches to badged sample
data so you can develop offline.

## Tests

```bash
node tests/logic.test.js   # filter / sort / sparkline / recap / format logic
```

## Project layout

```
index.html            App shell
assets/styles.css     Dark dashboard theme
js/logic.js           Pure logic (filters, sorting, sparklines, recap) — Node-tested
js/app.js             Data loading (via proxy), rendering, detail panel, recap UI
js/sample-data.js     Development fallback data (CoinGecko-shaped)
js/config.example.js  Browser config template — NO secrets (apiBase, RPC URL);
                      copy to js/config.js (gitignored) to override — built-in defaults apply otherwise
server.js             Static server + CoinGecko/Solana proxy (key from .env)
tests/logic.test.js   Node test suite
screenshots/          Live + sample screenshots
```

## Data notes

- Market data by CoinGecko; on-chain supply by Solana JSON-RPC. Not financial advice.
- Sample data is illustrative (deterministically generated, CoinGecko-shaped) and
  is always badged in the UI; it is never presented as live market data.
