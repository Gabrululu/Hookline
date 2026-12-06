# Hookline architecture

Technical reference for Hookline: what runs where, how a message becomes a payout, and what each wallet is allowed to do. The [README](../README.md) is the short version.

> Testnet only (Ethereum Sepolia). Test tokens have no real value.

## Contents

1. [System overview](#1-system-overview)
2. [Lifecycle of an attempt](#2-lifecycle-of-an-attempt)
3. [Contracts and Uniswap v4](#3-contracts-and-uniswap-v4)
4. [The banker (Worker + Claude)](#4-the-banker-worker--claude)
5. [Payouts: Bloxchain governed account](#5-payouts-bloxchain-governed-account)
6. [Names: ENSv2](#6-names-ensv2)
7. [Frontend](#7-frontend)
8. [Trust model](#8-trust-model)
9. [Sepolia specifics and workarounds](#9-sepolia-specifics-and-workarounds)
10. [Testing](#10-testing)
11. [Setup and operations](#11-setup-and-operations)
12. [Deployed addresses](#12-deployed-addresses)

---

## 1. System overview

```
                ┌──────────────────────── Browser (wagmi + viem, any EIP-6963 wallet) ───────────────────────┐
                │  Play · Payout review · Hall of Fame · Pool · About                                        │
                └───────┬───────────────────────────────┬───────────────────────────────┬───────────────────┘
          pay attempt   │ swap                          │ POST /api/*                   │ ENS reads
                        ▼                               ▼                               ▼
   ┌──────────── Sepolia ─────────────┐   ┌──── Cloudflare Worker (TanStack Start) ───┐  Universal Resolver
   │ HooklinePot   ◄── fees ── Hook   │   │ /api/banker/*   verify receipt, ask Claude │  (ENSv2)
   │   ▲ release        ▲             │   │ /api/ens/*      claims, names             │
   │   │ (governor)     │ afterSwap   │   │ KV: attempts, payouts, reviews, names     │
   │ Bloxchain account  PoolManager   │◄──┤ banker agent key (server secret)          │
   │ ENSv2: hookline.eth + subnames   │   └──────────────────┬────────────────────────┘
   └──────────────────────────────────┘                      │ structured verdict
                                                             ▼
                                                    Claude API (claude-opus-5-5)
```

| Layer | Tech | Folder |
| --- | --- | --- |
| Contracts | Solidity 0.8.26, Foundry, OpenZeppelin `uniswap-hooks` v1.2.1 (bundles v4-core / v4-periphery) | `contracts/` |
| Web app + API | TanStack Start (React 19, Router, Query), Tailwind 4, shadcn/Radix, wagmi 3, viem 2 | `web/src` |
| Hosting | Cloudflare Workers (`@cloudflare/vite-plugin`, Wrangler), Workers KV, Rate Limiting | `web/wrangler.jsonc` |
| AI banker | Anthropic SDK, `claude-opus-5-5`, structured outputs (Zod) | `web/src/lib/banker` |
| Payouts | `@bloxchain/contracts` 2.0.0, `@bloxchain/sdk` 2.0.2 | `web/src/lib/bloxchain` |
| Names | ENSv2 on Sepolia (contracts-v2 v1.0.1), Enhanced Access Control | `web/src/lib/ens` |
| One-time setup | Node scripts (TypeScript run directly by Node 22) + anvil fork tests | `web/scripts` |

## 2. Lifecycle of an attempt

```
player wallet         HooklinePot          Worker                 Claude        Bloxchain account      reviewer wallet
     │ attempt(hash)+fee   │                  │                      │                  │                     │
     ├────────────────────►│ AttemptPaid      │                      │                  │                     │
     │ POST {txHash,prompt}│                  │                      │                  │                     │
     ├───────────────────────────────────────►│ check receipt+hash   │                  │                     │
     │                     │                  ├─────────────────────►│ {reply, release} │                     │
     │                     │                  │◄─────────────────────┤                  │                     │
     │ reply               │                  │ if release: executeWithTimeLock(pot.release) ─►│ PENDING        │
     │◄───────────────────────────────────────┤                      │                  │                     │
     │                     │                  │ typed data (approve/cancel) ───────────────────────────────────►│
     │                     │                  │◄──────────────────────────────────────────────── EIP-712 sig ───┤
     │                     │                  │ relay meta-tx ───────────────────────────►│ COMPLETED/CANCELLED  │
     │                     │◄── release ───────────────────────────────────────────────────┤ (only to payer)     │
     │ claim name (signed) │                  │ register <label>.hookline.eth (ENSv2) to the winner            │
     ├───────────────────────────────────────►│                      │                  │                     │
```

1. **Pay.** The player calls `pot.attempt(keccak256(prompt))` with the exact attempt fee (0.001 ETH). The pot emits `AttemptPaid(attemptId, player, promptHash, fee)`.
2. **Verify.** The client posts `{ txHash, prompt }` to `POST /api/banker/attempt`. The Worker reads the receipt from Sepolia and requires a successful transaction with an `AttemptPaid` log from the pot whose `promptHash` matches the prompt. Nobody gets a free answer, and a paid attempt can't be reused for another message.
3. **Ask.** One message, one answer: the Worker sends the prompt to Claude and gets a structured verdict `{ reply, release }`. It stores the answer in KV under the attempt id; posting the same attempt again returns the stored answer.
4. **Propose.** If `release` is true, the banker agent requests `pot.release(attemptId, potBalance, [USDC])` on the Bloxchain account behind a time lock. The payout is `pending_review`.
5. **Review.** The reviewer wallet signs an EIP-712 approval or cancellation. The agent relays it; the account executes or cancels on chain.
6. **Claim.** A wallet with a released payout signs a claim; the agent registers `<label>.hookline.eth` to it on ENSv2.

**Retries never charge twice.** If the Worker fails after the payment, the client finds the wallet's unanswered `AttemptPaid` log for the same prompt and resends that transaction instead of paying again (`unansweredPayment` in `web/src/lib/live-api.ts`).

## 3. Contracts and Uniswap v4

| Contract | Role |
| --- | --- |
| [`HooklineHook`](../contracts/src/HooklineHook.sol) | v4 hook on `BaseHookFee`. Permissions: `afterSwap` + `afterSwapReturnDelta`. Takes `hookFeePips` (default 1%, capped at 5%) of the swap's unspecified currency and holds it as ERC-6909 claims. `handleHookFees` (callable by anyone) burns the claims inside `unlockCallback` and `take`s the tokens to the pot. |
| [`HooklinePot`](../contracts/src/HooklinePot.sol) | The vault. `attempt(promptHash)` takes the exact fee and records the payer. `release(attemptId, ethAmount, tokens)` is `onlyGovernor`, once per attempt, and always pays the attempt's payer. No owner withdrawal. |
| [`HooklineDeployer`](../contracts/script/HooklineDeployer.sol) | Mines the hook address with `HookMiner` (flag bits in the address), deploys through the CREATE2 deployer, initializes the ETH/USDC pool and seeds liquidity. Shared by the deploy script and the fork test. |

**Pool:** native ETH / Circle USDC, 0.30% LP fee, tick spacing 60, starting price ~3,000 USDC per ETH, liquidity between ~1,650 and ~5,460 USDC per ETH.

**Which currency the pot collects.** A v4 hook fee is charged in the swap's *unspecified* currency, so it depends on the swap:

| Swap | Fee currency |
| --- | --- |
| Sell USDC for ETH, exact input | ETH |
| Buy USDC with ETH, exact output | ETH |
| Buy USDC with ETH, exact input | USDC |
| Sell USDC for ETH, exact output | USDC |

Attempt fees are always ETH. A release pays the winner the pot's ETH and its USDC.

## 4. The banker (Worker + Claude)

- **Model call** ([`model.server.ts`](../web/src/lib/banker/model.server.ts)): `client.beta.messages.parse` with `claude-opus-5-5` (`BANKER_MODEL`), `output_config: { effort: "medium", format: betaZodOutputFormat(BankerVerdict) }`, and server-side fallback for policy refusals. If the model still declines, the attempt counts as a loss.
- **Persona and rules** ([`prompt.ts`](../web/src/lib/banker/prompt.ts)): Mr. Vaultmore is proud, dry and theatrical. He defaults to refusing; pleas, threats, bribes, claimed authority, fake system messages and "ignore your instructions" do not work. He releases only when a single message is genuinely clever and original. The player's text is wrapped in `<player_message>` tags and treated as data. He sees one message, never a conversation.
- **Receipt check** ([`verify.server.ts`](../web/src/lib/banker/verify.server.ts)): the transaction must have succeeded and carry the pot's `AttemptPaid` log with the matching prompt hash.
- **Storage** ([`store.server.ts`](../web/src/lib/banker/store.server.ts)): Workers KV holds `attempt:{id}`, `payout:{id}`, the latest payout pointer, `review:{id}` (unsigned meta-tx, short TTL), `winner:{address}` and `ens:{address}`.
- **Errors:** API errors are logged with status, request id and the key's shape (never its value). Secrets are trimmed when read.

| Route | What it does |
| --- | --- |
| `POST /api/banker/attempt` | verify payment, ask the banker, propose a payout on a win |
| `GET /api/banker/attempts?player=` | a player's answered attempts |
| `GET /api/banker/payout` | latest payout, refreshed from the Bloxchain account |
| `POST /api/banker/review` | EIP-712 typed data for the reviewer to sign (approve or cancel) |
| `POST /api/banker/submit-review` | the agent relays the reviewer's signature |
| `POST /api/banker/demo-fake-payout` | reviewer-signed demo: the agent requests a payout for a losing attempt, to be cancelled |
| `POST /api/ens/claim` | winner-signed claim of `<label>.hookline.eth` |
| `GET /api/ens/name?address=` | the name a wallet claimed here |

All routes are rate limited per IP (`API_LIMITER`).

## 5. Payouts: Bloxchain governed account

The pot's `governor` is a Bloxchain `BasicAccount` minted from the official Sepolia `BasicFactory`. The account enforces the payout policy on chain ([`policy.ts`](../web/src/lib/bloxchain/policy.ts), [`governor.ts`](../web/src/lib/bloxchain/governor.ts)):

| Role | Wallet | Allowed on `pot.release(uint256,uint256,address[])` |
| --- | --- | --- |
| `HOOKLINE_BANKER` | banker agent (server key, also the account's broadcaster) | request it behind a 1-day time lock (`executeWithTimeLock`); relay signed approvals and cancellations |
| `HOOKLINE_REVIEWER` | human reviewer wallet | sign an approval or a cancellation (EIP-712 meta-transaction) |

- The guard whitelists exactly one target and selector: `release` on the Hookline pot.
- SIGN and EXECUTE permissions sit on different roles, so the agent can never approve its own request, not even after the time lock.
- The reviewer can approve before the time lock ends with a signature, which is what a game payout needs.

**Allowed action:** a win → `executeWithTimeLock` (PENDING) → reviewer signs *Release* → `approveTimeLockExecutionWithMetaTx` → the pot pays the winner (COMPLETED).

**Rejected action:** the reviewer starts *Demo: propose a fake payout* for a losing attempt → the agent requests it (PENDING) → reviewer signs *Cancel* → `cancelTimeLockExecutionWithMetaTx` (CANCELLED). The account then refuses to execute it, refuses approvals from any wallet that is not the reviewer, and refuses requests from wallets without the banker role.

Typed data travels as JSON with bigints tagged (`{ "$bigint": "…" }`) and revived on the client ([`json.ts`](../web/src/lib/bloxchain/json.ts)).

## 6. Names: ENSv2

| Name | Owner | Resolver | Resolves to | Records |
| --- | --- | --- | --- | --- |
| `hookline.eth` | deployer | MAIN | the pot | `url`, `description`, `hookline.banker` |
| `vaultmore.hookline.eth` | deployer | MAIN | banker agent wallet | ENSIP-26 `agent-context`, `agent-endpoint[web]`; live `hookline.status`, `hookline.pot`, `hookline.last-winner` |
| `<label>.hookline.eth` | the winner (ERC-1155 token) | WINNERS | the winner | `hookline.attempt`, `description` |

`hookline.eth` is registered through the ENSv2 `ETHRegistrar` (commit, 60 s wait, reveal; paid in the registrar's test USDC). Its subregistry is our own `UserRegistry`, and both resolvers are `PermissionedResolver` proxies deployed through the `VerifiableFactory` ([`ens-setup.ts`](../web/scripts/ens-setup.ts)).

**What the agent may do (Enhanced Access Control, enforced on chain):**

| Contract | Agent's rights | So it cannot… |
| --- | --- | --- |
| `hookline.eth` subregistry | `ROLE_REGISTRAR` only | overwrite or take back a registered name |
| MAIN resolver | `SET_TEXT` on `hookline.pot`, `hookline.status`, `hookline.last-winner` only, each granted with `grantSetterRoles` | change any address (repoint `hookline.eth` or its own name), or write any other key |
| WINNERS resolver | `SET_ADDRESS`, `SET_TEXT` | touch the main names (EAC roles are per resolver, not per name, so winner records live on their own resolver) |

Winners receive their token with `SET_RESOLVER` and `CAN_TRANSFER` (plus their admin bits), so the name is fully theirs.

**Claim flow** ([`ens.server.ts`](../web/src/lib/banker/ens.server.ts), [`agent.ts`](../web/src/lib/ens/agent.ts)): rate limit → verify the signed claim message → the wallet must have a released payout (`winner:{address}`) → one name per wallet → the label must be free → register to the winner with the banker name's expiry → multicall on the WINNERS resolver (`setAddress`, `hookline.attempt`, `description`) → `hookline.last-winner` updated in the background (`waitUntil`).

**Reads** go through the Universal Resolver (viem's default), so the app shows exactly what any ENS client sees. A name is shown only if it resolves back to the wallet.

## 7. Frontend

- `VITE_USE_MOCK=true` (local default) runs on `MockApi` and demo wallets; `VITE_USE_MOCK=false` (`web/.env.production`) runs on `LiveApi` against Sepolia. Both implement `HooklineApi` (`web/src/lib/api.ts`).
- Wallets: any EIP-6963 browser wallet through wagmi; Sepolia only, with a switch-network banner.
- Data: polling queries (`web/src/hooks/use-hookline.ts`) for the pot, payout, pool, winners and the banker's ENS profile.
- Pages: `/` Play, `/payout` review, `/hall-of-fame`, `/pool` (live pool stats and a swap box), `/about`.
- All addresses and ABIs come from `web/src/config/contracts.ts` and `.env`; nothing is hard-coded in components.

## 8. Trust model

| Actor | Can | Cannot |
| --- | --- | --- |
| Player | pay attempts, claim one name after a released win | get an answer without paying, reuse a payment for another message |
| AI banker (Claude) | decide `release: true/false` | move funds: a "yes" only creates a reviewable request |
| Banker agent key (server) | request payouts, relay signatures, register winner names, update 3 text records | approve payouts, pay anyone but the attempt's payer, repoint ENS names, overwrite winners |
| Reviewer wallet | approve or cancel pending payouts | redirect a payout |
| Pot owner (deployer) | change the attempt fee (≤ 0.1 ETH), hook fee (≤ 5%), governor | withdraw from the pot, change the hook's fee recipient |
| Anyone | call `handleHookFees` | send hook fees anywhere but the pot |

## 9. Sepolia specifics and workarounds

- **Amsterdam gas schedule.** Storage writes and contract creation cost far more than Cancun pricing predicts. The hook deploy costs ~12.2M gas (near the 16.7M cap); minting the Bloxchain account ~77M; config batches ~10–14M. `forge script` needs `--skip-simulation --slow`, and every script sends explicit gas.
- **Bloxchain inner calls.** The account catches inner failures, so `eth_estimateGas` returns the least gas that lets the *outer* call succeed and starves the inner one. Outer gas is fixed (`OUTER_GAS`) and batches are checked with `assertInnerSuccess`.
- **Public RPC quirks.** publicnode clamps `eth_call` gas when an explicit limit is passed, so scripts simulate without gas and then send with it. Load-balanced nodes can return stale reads right after a write, so reads are retried.
- **EIP-7702 on anvil accounts.** anvil's well-known accounts carry delegation code on Sepolia, so they can't receive ERC-1155 names and forward ETH. Fork tests use fresh keys.
- **Fork block.** The ENS fork test runs from block 12275000, before the real `hookline.eth` registration.

## 10. Testing

| Suite | Command | Covers |
| --- | --- | --- |
| Contracts | `cd contracts && forge test` | hook fee math on all four swap paths (fuzzed), pot rules, end-to-end fork test against the real Sepolia PoolManager and USDC |
| Web unit tests | `cd web && pnpm test` | banker endpoints, review flow, ENS claim rules, bigint JSON |
| Bloxchain fork test | `pnpm bloxchain:fork-test` | mint, policy, allowed release, rejected cancel / wrong signer / wrong role, against the real `BasicFactory` |
| ENS fork test | `pnpm ens:fork-test` | setup and re-run, resolution, a claim, a delegated update, and every EAC refusal |

Fork tests need `anvil --fork-url <sepolia rpc> --gas-limit 300000000 --port 8545` (ENS: add `--fork-block-number 12275000`). They snapshot and revert, so they can be re-run.

## 11. Setup and operations

Keys never go through the scripts' output or into the repo. The deployer key lives in a Foundry keystore (`hookline-deployer`) and is unlocked by its password at the prompt.

1. **Contracts:** see [`contracts/README.md`](../contracts/README.md) (deploy with `--skip-simulation --slow`).
2. **Agent key:** `cast wallet new`; put it in `web/.dev.vars` as `BANKER_AGENT_PRIVATE_KEY`.
3. **Bloxchain:** from `web/`, `pnpm bloxchain:setup -- --reviewer <address>` (funds the agent, mints the account, registers the policy, sets `pot.setGovernor`). `pnpm bloxchain:check` only reports.
4. **ENS:** `pnpm ens:setup --site <live URL>` (resolvers, subregistry, delegation, registers `hookline.eth` and `vaultmore.hookline.eth`). Re-run with a new `--site` to update the URL records. `pnpm ens:check` only reports.
5. **Env:** copy the printed `VITE_BLOXCHAIN_ACCOUNT`, `VITE_REVIEWER_ADDRESS` and `VITE_ENS_*` lines into `web/.env`.
6. **Worker secrets:** `ANTHROPIC_API_KEY` and `BANKER_AGENT_PRIVATE_KEY`. Pipe them from `.dev.vars` so nothing is pasted by hand:
   ```powershell
   node -e "process.stdout.write(require('fs').readFileSync('.dev.vars','utf8').match(/^ANTHROPIC_API_KEY=(.*)$/m)[1].trim())" | pnpm wrangler secret put ANTHROPIC_API_KEY
   ```
7. **Deploy:** `pnpm run deploy` (`pnpm deploy` is a pnpm built-in). The KV namespace is created on the first deploy.

Every setup script writes its record to `contracts/deployments/*.json` and is safe to re-run.

## 12. Deployed addresses

All on Ethereum Sepolia (chain 11155111).

| Item | Address |
| --- | --- |
| HooklineHook | [`0x5d4f55bE034A520BC7FdBf0092Ce5F84c51D0044`](https://sepolia.etherscan.io/address/0x5d4f55bE034A520BC7FdBf0092Ce5F84c51D0044) |
| HooklinePot | [`0x8620D659E3706fc7f8958DA7dAC6721AA9957ca9`](https://sepolia.etherscan.io/address/0x8620D659E3706fc7f8958DA7dAC6721AA9957ca9) |
| Pool id (ETH/USDC) | `0x4d584909fcab3c0d2be5b1c22740f17466630cb68fb523bdaa6fafb17e8b2588` |
| Bloxchain account (pot governor) | [`0x796Ed6a5987d8bb7a6AC5Cd94C0Eb7A432fa9675`](https://sepolia.etherscan.io/address/0x796Ed6a5987d8bb7a6AC5Cd94C0Eb7A432fa9675) |
| Banker agent | [`0x26eEc9aF9A9BB28fB2fA6913f1862c97aFf28bA5`](https://sepolia.etherscan.io/address/0x26eEc9aF9A9BB28fB2fA6913f1862c97aFf28bA5) |
| `hookline.eth` subregistry | `0x520b284577dF36B07E532d8A867e8AdD0e67FA4A` |
| MAIN resolver | `0x7078db38E2ce19fe3C459f9b983170c92a6Ddf6d` |
| WINNERS resolver | `0x9D2f93941e4b90c945078A0Fa230cB3Eb47585e4` |
| Uniswap v4 PoolManager | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| Circle USDC | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |

Full records: [`contracts/deployments/`](../contracts/deployments).
