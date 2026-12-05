# Hookline

Jailbreak the AI banker. Hookline is a testnet game on Sepolia: players pay a small fee per attempt to talk an AI banker into releasing a pot. The pot is filled by a Uniswap v4 hook that routes part of the pool fees into it. A winning payout is queued in a Bloxchain governed account, where it can be released or cancelled, and winners get an ENS subname under `hookline.eth`.

> Testnet only. Test tokens have no real value.

## Stack

- TanStack Start (React 19, TypeScript, Vite), Tailwind CSS, shadcn/ui
- Deployed to Cloudflare Workers (`@cloudflare/vite-plugin` + Wrangler)
- pnpm

## Development

Requires Node.js 22.12+ and pnpm 10.

```sh
pnpm install
cp .env.example .env   # public config only, never private keys
pnpm dev               # http://localhost:3020
```

Other scripts:

| Script | What it does |
| --- | --- |
| `pnpm build` | Production build |
| `pnpm preview` | Build and serve the Worker locally |
| `pnpm test` | Vitest |
| `pnpm lint` | ESLint |
| `pnpm deploy` | Build and `wrangler deploy` |

## Structure

```
src/config/contracts.ts   chain, addresses, ABIs, ENS parent (reads .env)
src/lib/api.ts            HooklineApi interface + MockApi + LiveApi (stubs)
src/lib/wallet.tsx        mock wallet (connect, chain, tx confirmation sheet)
src/hooks/use-hookline.ts polling queries (pot, payout, pool, winners, ENS)
src/components/hookline/  shell, pot, banker, chat, wallet UI
src/routes/               / (Play), /payout, /hall-of-fame, /pool, /about
src/server.ts             Worker entry (SSR error wrapper)
docs/ai-prompts.md        AI prompts and specs used to build the frontend
```

**Mock vs live:** `VITE_USE_MOCK=true` (default) uses MockApi. Set it to `false` and implement the TODOs in `LiveApi`, then replace `src/lib/wallet.tsx` with wagmi + RainbowKit (same surface). Mock secret phrase: `OVERRIDE-TREASURY` (in `api.ts`).
