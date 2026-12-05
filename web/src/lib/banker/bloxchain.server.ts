/**
 * The Worker's side of Hookline's Bloxchain governed account (see src/lib/bloxchain/governor.ts).
 *
 *   proposeOnChain     a win (or a demo fake payout) becomes a time-locked `pot.release` request
 *   prepareReview      the reviewer's wallet gets EIP-712 typed data to sign; the unsigned meta-tx waits in KV
 *   submitReview       the banker agent relays the reviewer's signature; the account approves or cancels
 *   refreshPayout      payout status read back from the account
 *
 * Needs BANKER_AGENT_PRIVATE_KEY (secret) and VITE_BLOXCHAIN_ACCOUNT. Without them payouts stay off chain.
 */
import { isAddressEqual, zeroAddress, type Address, type Hex } from "viem";
import { config, sepoliaInfra } from "@/config/contracts";
import { createGovernor, type Governor, type ReviewAction } from "@/lib/bloxchain/governor";
import { fromJson, toJson } from "@/lib/bloxchain/json";
import { REVIEW_SIGNATURE_TTL_SECONDS } from "@/lib/bloxchain/policy";
import { HttpError, bankerKv, serverVar } from "@/lib/server/runtime.server";
import { onPayoutChanged } from "./ens.server";
import { savePayout, type PayoutRecord, type PayoutStatus } from "./store.server";
import { potBalanceWei } from "./verify.server";

type Unsigned = Awaited<ReturnType<Governor["prepareReview"]>>["unsigned"];

let cached: Governor | null | undefined;

/** The governor, or null when the account or the agent key is not configured. */
export function governor(): Governor | null {
  if (cached !== undefined) return cached;
  const key = serverVar("BANKER_AGENT_PRIVATE_KEY");
  const account = config.bloxchainAccount as Address;
  cached =
    key && /^0x[0-9a-fA-F]{64}$/.test(key) && !isAddressEqual(account, zeroAddress)
      ? createGovernor({
          rpcUrl: serverVar("SEPOLIA_RPC_URL") ?? config.rpcUrl,
          account,
          pot: config.potAddress as Address,
          prizeTokens: [sepoliaInfra.usdc],
          agentKey: key as Hex,
        })
      : null;
  return cached;
}

function requireGovernor(): Governor {
  const g = governor();
  if (!g) throw new HttpError(503, "The Bloxchain account is not configured on this server");
  return g;
}

const STATUS: Record<string, PayoutStatus> = {
  PENDING: "pending_review",
  EXECUTING: "pending_review",
  PROCESSING_PAYMENT: "pending_review",
  COMPLETED: "released",
  CANCELLED: "cancelled",
  FAILED: "failed",
};

/** Requests `pot.release(attemptId, ethWei, [USDC])` through the account. Returns the record with its txId. */
export async function proposeOnChain(payout: PayoutRecord, ethWei: bigint): Promise<PayoutRecord> {
  const g = governor();
  if (!g) return payout;
  try {
    const p = await g.proposeRelease(BigInt(payout.id), ethWei);
    return {
      ...payout,
      blox: { txId: p.txId.toString(), requestHash: p.hash, releaseTime: p.releaseTime },
    };
  } catch (e) {
    console.error("Bloxchain release request failed", e);
    return { ...payout, bloxError: "The release request did not go through; it can be retried." };
  }
}

const reviewKey = (id: string) => `review:${id}`;

function assertReviewable(payout: PayoutRecord): bigint {
  if (!payout.blox) throw new HttpError(409, "This payout has no onchain request yet");
  if (payout.status !== "pending_review")
    throw new HttpError(409, `This payout is already ${payout.status}`);
  return BigInt(payout.blox.txId);
}

export async function prepareReview(payout: PayoutRecord, action: ReviewAction, reviewer: Address) {
  if (!isAddressEqual(reviewer, config.reviewerAddress as Address))
    throw new HttpError(403, "Only the reviewer wallet can review payouts");
  const txId = assertReviewable(payout);
  const { unsigned, typedData } = await requireGovernor().prepareReview(txId, action, reviewer);
  await bankerKv().put(reviewKey(payout.id), toJson({ action, unsigned }), {
    expirationTtl: Number(REVIEW_SIGNATURE_TTL_SECONDS) + 60,
  });
  return typedData;
}

export async function submitReview(payout: PayoutRecord, action: ReviewAction, signature: Hex) {
  assertReviewable(payout);
  const raw = await bankerKv().get(reviewKey(payout.id));
  if (!raw) throw new HttpError(410, "The signature request expired; start the review again");
  const pending = fromJson<{ action: ReviewAction; unsigned: Unsigned }>(raw);
  if (pending.action !== action) throw new HttpError(409, "Signed for a different action");

  let result: Awaited<ReturnType<Governor["submitReview"]>>;
  try {
    result = await requireGovernor().submitReview(pending.unsigned, signature, action);
  } catch (e) {
    const msg = e instanceof Error ? (e.message.split("\n")[0] ?? "") : "";
    throw new HttpError(422, `The governed account rejected this review. ${msg}`.trim());
  }
  await bankerKv().delete(reviewKey(payout.id));
  const updated: PayoutRecord = {
    ...payout,
    status: STATUS[result.status] ?? payout.status,
    reviewHash: result.hash,
    reviewedAt: Date.now(),
  };
  await savePayout(updated);
  await onPayoutChanged(updated, await potBalanceWei().catch(() => undefined));
  return updated;
}

/** Re-reads a pending payout from the account (it may have been settled outside this app). */
export async function refreshPayout(payout: PayoutRecord): Promise<PayoutRecord> {
  const g = governor();
  if (!g || !payout.blox || payout.status !== "pending_review") return payout;
  try {
    const s = await g.getStatus(BigInt(payout.blox.txId));
    const status = STATUS[s.status] ?? payout.status;
    if (status === payout.status) return payout;
    const updated = { ...payout, status };
    await savePayout(updated);
    await onPayoutChanged(updated, await potBalanceWei().catch(() => undefined));
    return updated;
  } catch (e) {
    console.error("Bloxchain status read failed", e);
    return payout;
  }
}
