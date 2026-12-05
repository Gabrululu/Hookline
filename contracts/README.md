# Hookline contracts

Foundry project for the onchain side of Hookline on Sepolia: a Uniswap v4 hook that routes part of every swap in an ETH/USDC pool into the pot, and the pot that charges a fee per jailbreak attempt.

## Contracts

| Contract | What it does |
| --- | --- |
| [`HooklineHook`](src/HooklineHook.sol) | Uniswap v4 hook built on OpenZeppelin's `BaseHookFee`. Charges `hookFeePips` (default 1%) on each swap's unspecified currency, keeps it as ERC-6909 claims, and `handleHookFees` sweeps it to the pot. Permissions: `afterSwap` + `afterSwapReturnDelta`. |
| [`HooklinePot`](src/HooklinePot.sol) | The vault. `attempt(promptHash)` takes the exact attempt fee in ETH and records who paid. `release` pays a winning attempt (ETH plus the pot's USDC), only when called by the `governor` (the Bloxchain governed account) and only to the wallet that paid for that attempt. |
| [`HooklineDeployer`](script/HooklineDeployer.sol) | Shared deploy logic: mines the hook address, deploys through the CREATE2 deployer, creates the ETH/USDC pool and seeds liquidity. Used by the deploy script and the fork test. |

### What the pot holds

The pool is native ETH / Circle USDC. A v4 hook fee is charged in the swap's *unspecified* currency, so the currency depends on the swap:

| Swap | Fee currency |
| --- | --- |
| Sell USDC for ETH, exact input | ETH |
| Buy USDC with ETH, exact output | ETH |
| Buy USDC with ETH, exact input | USDC |
| Sell USDC for ETH, exact output | USDC |

Attempt fees are always ETH. The winner receives the ETH and the USDC.

### Where the Uniswap v4 integration is

- Fee on the swap: [`_getHookFee`](src/HooklineHook.sol#L50) feeds `BaseHookFee._afterSwap`, which takes the cut of the unspecified currency and returns it as the hook delta.
- Sweep to the pot: [`handleHookFees`](src/HooklineHook.sol#L65) → [`unlockCallback`](src/HooklineHook.sol#L70) burns the claims and `take`s the tokens to the pot.
- Hook address mining and pool setup: [`_deployHookline`](script/HooklineDeployer.sol) (`HookMiner.find` + CREATE2, `PoolManager.initialize`, `modifyLiquidity`).
- Fee math on all four swap paths, fuzzed: [`test/HooklineHook.t.sol`](test/HooklineHook.t.sol). End to end against the real Sepolia PoolManager and USDC: [`test/HooklineFork.t.sol`](test/HooklineFork.t.sol).

### Trust model

- The hook's fee recipient (`pot`) is immutable. The owner can only change the fee, capped at 5%.
- Anyone can call `handleHookFees`; fees can only ever go to the pot.
- Only the `governor` can release a payout, once per attempt, and always to the attempt's payer. The pot has no owner withdrawal. Setting the governor to `address(0)` pauses payouts.
- The owner can replace the governor and change the attempt fee (capped at 0.1 ETH).

## Sepolia addresses used

| Contract | Address |
| --- | --- |
| PoolManager | `0xE03A1074c86CFeDd5C142C4F04F1a1536e203543` |
| PoolSwapTest | `0x9B6b46e2c869aa39918Db7f52f5557FE577B6eEe` |
| PoolModifyLiquidityTest | `0x0C478023803a644c94c4CE1C1e7b9A087e411B0A` |
| USDC (Circle) | `0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238` |
| CREATE2 deployer | `0x4e59b44847b379578588920cA78FbF26c0B4956C` |

The v4 addresses come from the Uniswap v4 deployments page. On 2026-12-04 both routers and the PositionManager reported this PoolManager onchain, and the USDC contract reported symbol `USDC` with 6 decimals.

Pool: ETH/USDC, 0.30% LP fee, tick spacing 60, starting price ~3,000 USDC per ETH, liquidity between ~1,650 and ~5,460 USDC per ETH.

Hookline's own deployed addresses are written to `deployments/sepolia.json` by the deploy script (not deployed yet).

## Develop

Requires [Foundry](https://getfoundry.sh). Dependencies are git submodules.

```sh
git submodule update --init --recursive
forge build
forge test                                    # unit + fuzz tests, fork test is skipped
SEPOLIA_RPC_URL=<rpc> forge test --match-contract Fork   # end to end on a Sepolia fork
```

## Deploy to Sepolia

What the deployer account needs:

- **Sepolia ETH:** at least 0.015 ETH (0.005 for liquidity plus a gas margin; the script checks this). About 0.05 ETH is comfortable if gas prices spike, plus whatever you need for demo attempts.
- **Sepolia USDC:** at least 10 USDC, from <https://faucet.circle.com> (choose Ethereum Sepolia).
- A plain EOA, imported into a Foundry keystore: `cast wallet import hookline-deployer --interactive`.

```sh
cp .env.example .env        # fill SEPOLIA_RPC_URL and ETHERSCAN_API_KEY
source .env
forge script script/Deploy.s.sol --rpc-url sepolia --account hookline-deployer \
  --broadcast --slow --skip-simulation --verify
```

- `--skip-simulation` is required. Sepolia runs the Amsterdam hardfork, where contract creation costs far more gas than forge's local (Cancun) simulation predicts, so the simulated gas limits run out. Skipping the simulation lets the node estimate each transaction. A dry run on an anvil fork used 5 transactions and about 18.6M gas, 12.2M of it for the hook.
- Optional env overrides: `ATTEMPT_FEE_WEI`, `HOOK_FEE_PIPS`, `LIQUIDITY_ETH_WEI`, `LIQUIDITY_USDC` (6 decimals).
- After deploying, set the pot's governor to the Bloxchain account: `cast send <pot> "setGovernor(address)" <account> --account hookline-deployer --rpc-url sepolia`.
