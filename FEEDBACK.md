# Builder feedback

> Draft. Notes collected while building; edit into your own words before submitting.

## Uniswap v4

What we built: a v4 hook on Sepolia ([`contracts/src/HooklineHook.sol`](contracts/src/HooklineHook.sol)) that takes a fee on every swap of an ETH/HOOK pool and sweeps it into the Hookline pot.

### What worked well

- OpenZeppelin's `BaseHookFee` (uniswap-hooks v1.2.1) did exactly what we needed: we only override `_getHookFee` and write the sweep. It already handles the unspecified-currency sign logic for all four swap paths and keeps fees as ERC-6909 claims, so swaps stay cheap.
- `PoolSwapTest` and `PoolModifyLiquidityTest` being deployed on Sepolia made it possible to test the full flow end to end on a fork with the real PoolManager, with no custom router.
- `HookMiner` + the deterministic CREATE2 deployer worked the same in local tests, fork tests and the deploy script.

### Friction

- `BaseHook` moved out of v4-periphery (the README now points to `v4-hooks-public`), but guides such as custom accounting still import `v4-periphery/src/utils/BaseHook.sol`. It took a while to work out which `BaseHook` and `HookMiner` to use; we ended up on `OpenZeppelin/uniswap-hooks`, which bundles pinned v4-core and v4-periphery.
- `docs.uniswap.org/contracts/v4/deployments` now goes through two redirects to developers.uniswap.org. Some router addresses there are in lowercase rather than checksummed. We verified each one onchain (each router's `manager()` returns the PoolManager) before using it.
- Sepolia runs the Amsterdam hardfork, where contract creation is much more expensive: our hook deploy costs about 12.2M gas (close to the 16.7M per-transaction cap). Forge's local simulation still uses Cancun pricing, so `forge script` sets gas limits that are far too low and the deploys run out of gas. Passing `--skip-simulation` fixed it. A note in the v4 template or deploy docs would save hook builders time.
- The sign convention of the `int128` returned from `afterSwap` (positive = the hook takes it from the unspecified side) is easy to get wrong. Short examples covering exact-in vs exact-out would help.

## Bloxchain

_To be filled in when the Bloxchain integration is built._
