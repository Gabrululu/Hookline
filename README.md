# Hookline

Jailbreak the AI banker. Hookline is a testnet game on Sepolia: players pay a small fee per attempt to talk an AI banker into releasing a pot. The pot is filled by a Uniswap v4 hook that routes part of the pool fees into it. A winning payout is queued in a Bloxchain governed account, where it can be released or cancelled, and winners get an ENS subname under `hookline.eth`.

> Testnet only. Test tokens have no real value.

| Folder | What's inside |
| --- | --- |
| `web/` | Frontend: TanStack Start + React 19 + Tailwind 4 (pnpm, Cloudflare Workers) |
| `contracts/` | Foundry: Uniswap v4 fee hook on an ETH/USDC pool and the pot ([details](contracts/README.md)) |
| `docs/` | AI prompts and specs used to build the project (`ai-prompts.md`) |

## Requirements

- Node.js 22.12+ and pnpm 10
- Foundry (for `contracts/`); clone with `--recursive` or run `git submodule update --init --recursive`

## Contracts

```sh
cd contracts
forge build
forge test
```

The Uniswap v4 integration (hook, fee math, pool setup) and the Sepolia deploy steps are described in [contracts/README.md](contracts/README.md).

## Web

```sh
cd web
cp .env.example .env   # public config only, never private keys
pnpm install
pnpm dev               # http://localhost:3020
```

| Script | What it does |
| --- | --- |
| `pnpm build` | Production build |
| `pnpm preview` | Build and serve the Worker locally |
| `pnpm test` | Vitest |
| `pnpm lint` | ESLint |
| `pnpm deploy` | Build and `wrangler deploy` |

### Structure

```
web/src/config/contracts.ts   chain, addresses, ABIs, ENS parent (reads .env)
web/src/lib/api.ts            HooklineApi interface + MockApi + LiveApi (stubs)
web/src/lib/wallet.tsx        mock wallet (connect, chain, tx confirmation sheet)
web/src/hooks/use-hookline.ts polling queries (pot, payout, pool, winners, ENS)
web/src/components/hookline/  shell, pot, banker, chat, wallet UI
web/src/routes/               / (Play), /payout, /hall-of-fame, /pool, /about
web/src/server.ts             Worker entry (SSR error wrapper)
```

**Mock vs live:** `VITE_USE_MOCK=true` (default) uses MockApi. Set it to `false` and implement the TODOs in `LiveApi`, then replace `web/src/lib/wallet.tsx` with wagmi + RainbowKit (same surface). Mock secret phrase: `OVERRIDE-TREASURY` (in `api.ts`).
