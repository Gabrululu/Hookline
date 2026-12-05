/**
 * Hookline's governance policy on its Bloxchain account. Shared by the one-time setup script
 * (scripts/bloxchain-setup.ts) and the Worker (bloxchain.server.ts), so both use the same names.
 *
 * Plain imports only (no `@/` alias): the setup script runs under Node directly.
 *
 * Who may do what, enforced by the account on chain:
 *   HOOKLINE_BANKER   (banker agent, server key)  request `pot.release` behind a time lock; relay signed
 *                                                 approvals and cancellations. Cannot approve on its own.
 *   HOOKLINE_REVIEWER (human reviewer wallet)     sign approvals and cancellations of a pending payout.
 * The guard whitelists exactly one call: `release(uint256,uint256,address[])` on the Hookline pot.
 */
import { keccak256, toBytes, toFunctionSelector, type Hex } from "viem";

export const RELEASE_SIGNATURE = "release(uint256,uint256,address[])";
export const RELEASE_SELECTOR: Hex = toFunctionSelector(RELEASE_SIGNATURE);
export const RELEASE_OPERATION_NAME = "HOOKLINE_PAYOUT";
export const RELEASE_OPERATION_TYPE: Hex = keccak256(toBytes(RELEASE_OPERATION_NAME));
/** Gas forwarded to `pot.release` when the account executes it (ETH + one ERC-20 transfer). */
export const RELEASE_GAS_LIMIT = 1_000_000n;

/**
 * Explicit gas for transactions whose inner execution the account catches. `eth_estimateGas` stops at the
 * least gas that lets the *outer* call succeed, which starves the inner call: it then fails (recorded
 * FAILED) while the receipt still says success. Sepolia's Amsterdam gas schedule makes this worse.
 */
export const OUTER_GAS = {
  configBatch: 30_000_000n,
  request: 3_000_000n,
  review: 6_000_000n,
} as const;

export const BANKER_ROLE_NAME = "HOOKLINE_BANKER";
export const REVIEWER_ROLE_NAME = "HOOKLINE_REVIEWER";
export const BANKER_ROLE: Hex = keccak256(toBytes(BANKER_ROLE_NAME));
export const REVIEWER_ROLE: Hex = keccak256(toBytes(REVIEWER_ROLE_NAME));

/** BasicAccount allows 1 to 90 days. Only a reviewer signature can settle a payout sooner. */
export const TIMELOCK_SECONDS = 86_400n;
/** How long a reviewer signature request stays valid. */
export const REVIEW_SIGNATURE_TTL_SECONDS = 15n * 60n;
