# Hookline

**Jailbreak an AI banker. Crack it, win the pot and your own .eth name.**

You pay a small fee for exactly one message to Mr. Vaultmore, an AI banker who guards a vault of testnet ETH and USDC. His job is to say no. Convince him anyway and the pot is yours.

- **Live demo:** https://hookline.mintedinpe.workers.dev
- **The banker on ENS:** [`vaultmore.hookline.eth`](https://sepolia.app.ens.domains/vaultmore.hookline.eth)
- **Network:** Ethereum Sepolia

> Testnet only. Test tokens have no real value.

## How it works

1. **The pot fills itself.** A Uniswap v4 hook on an ETH/USDC pool takes 1% of every swap and sends it to the vault. Every attempt fee goes in too.
2. **One message, one shot.** You pay `pot.attempt(hash(message))`. The server checks the payment on chain and asks Claude for a verdict: an in-character reply and `release: true/false`.
3. **A "yes" is not a transfer.** A win becomes a time-locked request in a Bloxchain governed account. A human reviewer approves it, or cancels it if the win looks like an exploit. The pot can only pay the wallet that paid for the winning attempt.
4. **Winners get a name.** The banker agent registers `<you>.hookline.eth` on ENSv2 to the winner, who owns it as a token.

## Partner tech

| Partner | What we built | Where |
| --- | --- | --- |
| **Uniswap v4** | `HooklineHook` on OpenZeppelin `BaseHookFee`: `afterSwap` + `afterSwapReturnDelta` fee in the unspecified currency, held as ERC-6909 claims, swept to the pot by `handleHookFees`. CREATE2-mined address, fuzzed fee math, fork test on the real PoolManager. | [`HooklineHook.sol`](contracts/src/HooklineHook.sol) |
| **ENS (ENSv2)** | `hookline.eth` resolves to the pot; `vaultmore.hookline.eth` is the banker's own name with ENSIP-26 agent records and live status records it updates itself; winners own `<label>.hookline.eth`. The agent's rights are scoped with Enhanced Access Control (registrar only, 3 text keys only). | [`ens-setup.ts`](web/scripts/ens-setup.ts), [`agent.ts`](web/src/lib/ens/agent.ts) |
| **Bloxchain** | A `BasicAccount` is the pot's only governor. Banker role: request `pot.release` behind a 1-day time lock and relay signatures. Reviewer role: sign approve or cancel (EIP-712). Allowed action: release. Rejected action: cancel a fake payout. | [`governor.ts`](web/src/lib/bloxchain/governor.ts), [`policy.ts`](web/src/lib/bloxchain/policy.ts) |
| **Claude** | Mr. Vaultmore: `claude-opus-5-5` with structured outputs, one message per paid attempt, player text treated as data. | [`model.server.ts`](web/src/lib/banker/model.server.ts), [`prompt.ts`](web/src/lib/banker/prompt.ts) |

## Deployed on Sepolia

| Contract | Address |
| --- | --- |
| HooklineHook | [`0x5d4f55bE034A520BC7FdBf0092Ce5F84c51D0044`](https://sepolia.etherscan.io/address/0x5d4f55bE034A520BC7FdBf0092Ce5F84c51D0044) |
| HooklinePot | [`0x8620D659E3706fc7f8958DA7dAC6721AA9957ca9`](https://sepolia.etherscan.io/address/0x8620D659E3706fc7f8958DA7dAC6721AA9957ca9) |
| Bloxchain account (pot governor) | [`0x796Ed6a5987d8bb7a6AC5Cd94C0Eb7A432fa9675`](https://sepolia.etherscan.io/address/0x796Ed6a5987d8bb7a6AC5Cd94C0Eb7A432fa9675) |
| Banker agent (`vaultmore.hookline.eth`) | [`0x26eEc9aF9A9BB28fB2fA6913f1862c97aFf28bA5`](https://sepolia.etherscan.io/address/0x26eEc9aF9A9BB28fB2fA6913f1862c97aFf28bA5) |

ENS resolvers, the subregistry and the pool id are listed in [docs/architecture.md](docs/architecture.md#12-deployed-addresses).

## Repository

| Folder | What's inside |
| --- | --- |
| `contracts/` | Foundry: the v4 hook, the pot, deploy scripts and tests ([details](contracts/README.md)) |
| `web/` | TanStack Start app + API on Cloudflare Workers: game UI, banker backend, Bloxchain and ENS integrations, setup scripts |
| `docs/` | [Architecture](docs/architecture.md) · [Brand kit](docs/brandkit.md) · [Demo script](docs/demo.md) · [AI prompts](docs/ai-prompts.md) |
| `FEEDBACK.md` | Builder feedback for Uniswap and Bloxchain |

## Run it

Requirements: Node.js 22.12+, pnpm 10, Foundry. Clone with `--recursive` (or `git submodule update --init --recursive`).

```sh
# contracts
cd contracts && forge build && forge test

# web app (mock mode: no wallet or keys needed)
cd web
cp .env.example .env
pnpm install
pnpm dev            # http://localhost:3020
```

Mock mode (`VITE_USE_MOCK=true`, the local default) uses demo wallets and a scripted banker; the secret phrase is `OVERRIDE-TREASURY`. Production builds use `web/.env.production` (`VITE_USE_MOCK=false`) and run against Sepolia.

| Script (in `web/`) | What it does |
| --- | --- |
| `pnpm test` / `pnpm lint` | Vitest / ESLint |
| `pnpm run deploy` | Build and deploy the Worker |
| `pnpm bloxchain:setup` · `bloxchain:check` · `bloxchain:fork-test` | Bloxchain account setup, status, fork test |
| `pnpm ens:setup` · `ens:check` · `ens:fork-test` | ENSv2 setup, status, fork test |

Live mode needs the Worker secrets `ANTHROPIC_API_KEY` and `BANKER_AGENT_PRIVATE_KEY`. Setup steps, the trust model and Sepolia gas notes are in [docs/architecture.md](docs/architecture.md).

## Built with AI

The first UI came from a Lovable prompt ([docs/ai-prompts.md](docs/ai-prompts.md)). Claude Code helped build the contracts, backend, integrations, tests and docs; every deploy, transaction and key was handled by the author in their own terminal. At runtime the banker itself is Claude.
