# Hookline
- Data goes through `getApi()` in src/lib/api.ts: MockApi when VITE_USE_MOCK=true, LiveApi (src/lib/live-api.ts) otherwise; why: switch to chain via VITE_USE_MOCK only.
- Wallet context (src/lib/wallet.tsx) has one surface, two implementations: mock demo wallets, or wagmi with browser wallets on Sepolia (src/lib/chain.ts). In live mode the wallet confirms transactions, so `requestTx` resolves at once and LiveApi sends them.
- Addresses/names/fees only in src/config/contracts.ts + .env; never in components.
- Banker answers come from the Worker (/api/banker/*, src/lib/banker); the browser never sees the model key.
- Mock state is in-memory (resets on reload); queries poll for realtime feel.
