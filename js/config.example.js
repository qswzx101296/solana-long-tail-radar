/* Browser config — contains NO API key by design.
   The CoinGecko key lives only in the local proxy server (server.js reads .env).
   The browser talks to the proxy at apiBase ('/api'); the proxy injects the key
   server-side. Copy to js/config.js if you need to change the Solana RPC endpoint. */
window.RADAR_CONFIG = {
  apiBase: '/api',
  solanaRpcUrl: 'https://api.mainnet-beta.solana.com'
};
