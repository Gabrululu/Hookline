# Hookline
- Data goes through `getApi()` in src/lib/api.ts (MockApi default, LiveApi stubs); why: switch to chain via VITE_USE_MOCK only.
- Wallet is a mock context (src/lib/wallet.tsx) mirroring wagmi; why: user asked for no external services yet.
- Addresses/names/fees only in src/config/contracts.ts + .env; never in components.
- Mock state is in-memory (resets on reload); queries poll for realtime feel.
