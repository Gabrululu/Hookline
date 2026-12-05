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
web/src/lib/api.ts            HooklineApi interface + MockApi, picks MockApi or LiveApi
web/src/lib/live-api.ts       LiveApi: Sepolia reads/writes (wagmi + viem) and /api/banker
web/src/lib/chain.ts          wagmi config (Sepolia, browser wallets)
web/src/lib/wallet.tsx        wallet context: mock demo wallets or wagmi
web/src/hooks/use-hookline.ts polling queries (pot, payout, pool, winners, ENS)
web/src/components/hookline/  shell, pot, banker, chat, wallet UI
web/src/routes/               / (Play), /payout, /hall-of-fame, /pool, /about
web/src/server.ts             Worker entry (SSR error wrapper)
web/src/lib/banker/           banker backend: onchain check, Claude call, KV store
web/src/routes/api/banker/    /api/banker/attempt, attempts, payout, review, submit-review, demo-fake-payout
web/src/lib/bloxchain/        Bloxchain policy (roles, grants) and the payout governor
web/scripts/                  bloxchain-setup.ts (one-time account setup), bloxchain-fork-test.ts
```

**Mock vs live:** `VITE_USE_MOCK=true` (default) uses MockApi and demo wallets; the mock secret phrase is `OVERRIDE-TREASURY` (in `api.ts`). With `VITE_USE_MOCK=false` the app runs on Sepolia:

| Feature | Live source |
| --- | --- |
| Wallet | Any browser wallet (EIP-6963 discovery) through wagmi, Sepolia only |
| Pot | Pot ETH balance plus its USDC valued at the pool price; attempts from `attemptCount` and `AttemptPaid` logs of the last ~24 h |
| Attempt | Wallet pays `pot.attempt(keccak256(prompt))`, then the banker answers through `/api/banker/attempt` |
| Your attempts, payout | `/api/banker/attempts`, `/api/banker/payout` |
| Pool | StateView `getSlot0`/`getLiquidity`; TVL of the seed range; fees from `totalFeesReceived` and the hook's `pendingFees`; swaps from PoolManager `Swap` logs, with the hook cut read from the ERC-6909 mint in each receipt |
| Swap | Exact-input swap through `PoolSwapTest` (approves USDC first when needed) |
| Winners | Pot `PayoutReleased` logs |
| ENS | Reverse names via the Sepolia Universal Resolver; label availability from the ENS registry |
| Release / cancel payout | The reviewer wallet signs EIP-712 typed data; the Worker relays it to the Bloxchain account (see below) |
| Claim a name | Not connected yet (ENS step); the UI shows a clear error |

Event queries start at `VITE_DEPLOY_BLOCK` in chunks of 10,000 blocks. The default browser RPC (`VITE_SEPOLIA_RPC_URL`, publicnode) serves recent logs only; use your own RPC if history from the deploy block becomes unavailable.

### Banker backend

The banker, Mr. Vaultmore, runs in the same Worker as the site. One paid attempt gets exactly one answer:

1. The player calls `pot.attempt(keccak256(prompt))` on `HooklinePot` with the attempt fee.
2. The client posts `{ "txHash", "prompt" }` to `POST /api/banker/attempt`.
3. The Worker reads the receipt from Sepolia and requires a successful transaction with an `AttemptPaid` event from the pot whose prompt hash matches the prompt.
4. It asks Claude (`BANKER_MODEL`, default `claude-opus-5-5`) for a structured verdict `{ reply, release }`, with server-side fallback enabled for policy refusals. If the model still declines, the attempt counts as a loss.
5. The answer is stored in KV under the attempt id. Posting the same attempt again returns the stored answer without another model call.
6. A release is stored as a pending payout (`payout:{attemptId}`) and requested on the Bloxchain governed account (next section).

`GET /api/banker/attempts?player=0x…` lists a player's answered attempts, newest first. Both routes are rate limited per IP.

| Setting | Where |
| --- | --- |
| `ANTHROPIC_API_KEY` (required) | `web/.dev.vars` locally (copy `.dev.vars.example`); `pnpm exec wrangler secret put ANTHROPIC_API_KEY` for the deployed Worker |
| `SEPOLIA_RPC_URL` (optional) | same places; defaults to the public Sepolia node |
| `BANKER_MODEL` | `vars` in `web/wrangler.jsonc` |
| KV `BANKER`, rate limit `API_LIMITER` | `web/wrangler.jsonc`; the KV namespace is created on the first `wrangler deploy` |
| `BANKER_AGENT_PRIVATE_KEY` | the Bloxchain broadcaster key; same places as `ANTHROPIC_API_KEY` |

### Bloxchain governed account

Payouts never leave the pot on the banker's word alone. The pot's `governor` is a Bloxchain `BasicAccount` (minted from the official Sepolia `BasicFactory`, `@bloxchain/contracts` 2.0.0, `@bloxchain/sdk` 2.0.2), and the account enforces this policy on chain (`web/src/lib/bloxchain/policy.ts`):

| Role | Wallet | Allowed on `pot.release(uint256,uint256,address[])` |
| --- | --- | --- |
| `HOOKLINE_BANKER` | banker agent (server key, also the account's broadcaster) | request it behind a one-day time lock; relay signed approvals and cancellations |
| `HOOKLINE_REVIEWER` | the human reviewer wallet | sign an approval or a cancellation (EIP-712 meta-transaction) |

The guard whitelists exactly one call: `release` on the Hookline pot. The banker cannot approve on its own, not even after the time lock.

- **Allowed action:** a win makes the Worker request `pot.release(attemptId, potBalance, [USDC])` (status PENDING). On `/payout` the reviewer clicks *Release*, signs, and the Worker relays the signature; the account executes the release and the prize goes to the winner (COMPLETED).
- **Rejected actions:** on `/payout` the reviewer can open *Demo: propose a fake payout* to make the agent request a payout for a losing attempt, then cancel it (CANCELLED). The account then refuses to execute it, refuses an approval signed by any wallet that is not the reviewer, and refuses a request from any wallet without the banker role.

`pnpm bloxchain:fork-test` (from `web/`, with `anvil --fork-url <sepolia rpc> --gas-limit 300000000 --port 8545` running) checks all of this against the real Sepolia factory on a local fork.

**One-time setup** (you run these; the scripts never print keys):

1. Create the agent key: `cast wallet new`. Put it in `web/.dev.vars` as `BANKER_AGENT_PRIVATE_KEY`.
2. From `web/`: `pnpm bloxchain:setup -- --reviewer <reviewer address>`. It asks for the `hookline-deployer` keystore password (the pot owner), funds the agent with 0.01 ETH, mints the account, registers the policy, and points `pot.setGovernor` at the account. It writes `contracts/deployments/bloxchain-sepolia.json` and can be re-run safely; `pnpm bloxchain:check` only reports.
3. Copy the printed `VITE_BLOXCHAIN_ACCOUNT` and `VITE_REVIEWER_ADDRESS` into `web/.env`.
4. For the deployed Worker: `pnpm exec wrangler secret put BANKER_AGENT_PRIVATE_KEY`.
