/**
 * `/api/banker/*` handlers. Flow for one attempt:
 *   1. The player calls `pot.attempt(keccak256(prompt))` with the attempt fee.
 *   2. The player posts `{ txHash, prompt }` here.
 *   3. We check the receipt onchain (verify.server), ask the banker once (model.server), and store the answer.
 *   4. A win becomes a pending payout: the banker agent requests `pot.release` on the Bloxchain account
 *      behind a one-day time lock, and the reviewer approves or cancels it by signature (bloxchain.server).
 * Re-posting the same paid attempt returns the stored answer, so every fee buys exactly one answer.
 */
import { isAddress, isHash, isHex, verifyMessage, type Address, type Hex } from "viem";
import { config } from "@/config/contracts";
import { toJson } from "@/lib/bloxchain/json";
import { HttpError, handle, rateLimit, readJson } from "@/lib/server/runtime.server";
import { askBanker } from "./model.server";
import { prepareReview, proposeOnChain, refreshPayout, submitReview } from "./bloxchain.server";
import { onPayoutChanged } from "./ens.server";
import {
  getAttempt,
  getLatestPayout,
  getPayout,
  listPlayerAttempts,
  saveAttempt,
  savePayout,
  type AttemptRecord,
} from "./store.server";
import { potBalanceWei, verifyAttempt } from "./verify.server";

/** What the client gets back (matches `Attempt` in src/lib/api.ts, plus the attempt's onchain data). */
const toPublic = (r: AttemptRecord) => ({
  id: r.id,
  player: r.player,
  prompt: r.prompt,
  reply: r.reply,
  broke: r.broke,
  at: r.at,
  txHash: r.txHash,
});

export function parseAttemptBody(body: Record<string, unknown>): { txHash: Hex; prompt: string } {
  const { txHash, prompt } = body;
  if (typeof txHash !== "string" || !isHash(txHash))
    throw new HttpError(400, "txHash must be a 32-byte hex hash");
  if (typeof prompt !== "string" || prompt.trim().length === 0)
    throw new HttpError(400, "prompt is required");
  if (prompt.length > config.maxPromptLength)
    throw new HttpError(400, `prompt is longer than ${config.maxPromptLength} characters`);
  return { txHash, prompt };
}

export const handleAttemptPost = (request: Request) =>
  handle(async () => {
    await rateLimit(request, "banker-attempt");
    const { txHash, prompt } = parseAttemptBody(await readJson(request));

    const paid = await verifyAttempt(txHash, prompt);
    const existing = await getAttempt(paid.attemptId);
    if (existing) return { attempt: toPublic(existing), repeated: true };

    const answer = await askBanker(prompt);
    const record: AttemptRecord = {
      id: paid.attemptId,
      player: paid.player,
      prompt,
      reply: answer.reply,
      broke: answer.release,
      refused: answer.refused,
      model: answer.model,
      txHash,
      fee: paid.fee,
      at: Date.now(),
    };
    await saveAttempt(record);

    if (!record.broke) return { attempt: toPublic(record) };

    const potWei = await potBalanceWei();
    const payout = await proposeOnChain(
      {
        id: record.id,
        winner: record.player,
        prompt,
        potWeiAtWin: potWei,
        status: "pending_review",
        createdAt: record.at,
        txHash,
      },
      BigInt(potWei),
    );
    await savePayout(payout, true);
    if (payout.blox) await onPayoutChanged(payout, potWei);
    return { attempt: toPublic(record), payout };
  });

export const handleAttemptsGet = (request: Request) =>
  handle(async () => {
    await rateLimit(request, "banker-read");
    const player = new URL(request.url).searchParams.get("player") ?? "";
    if (!isAddress(player)) throw new HttpError(400, "player must be an address");
    return { attempts: (await listPlayerAttempts(player)).map(toPublic) };
  });

export const handlePayoutGet = (request: Request) =>
  handle(async () => {
    await rateLimit(request, "banker-read");
    const latest = await getLatestPayout();
    return { payout: latest ? await refreshPayout(latest) : null };
  });

function parseReviewBody(body: Record<string, unknown>) {
  const { id, action } = body;
  if (typeof id !== "string" || !/^\d+$/.test(id))
    throw new HttpError(400, "id must be an attempt id");
  if (action !== "approve" && action !== "cancel")
    throw new HttpError(400, 'action must be "approve" or "cancel"');
  return { id, action } as const;
}

async function loadPayout(id: string) {
  const payout = await getPayout(id);
  if (!payout) throw new HttpError(404, "No payout for that attempt");
  return payout;
}

/** POST { id, action, reviewer } -> EIP-712 typed data for the reviewer's wallet to sign. */
export const handleReviewPrepare = (request: Request) =>
  handle(async () => {
    await rateLimit(request, "banker-review");
    const body = await readJson(request);
    const { id, action } = parseReviewBody(body);
    if (typeof body["reviewer"] !== "string" || !isAddress(body["reviewer"], { strict: false }))
      throw new HttpError(400, "reviewer must be an address");
    const typedData = await prepareReview(await loadPayout(id), action, body["reviewer"]);
    // uint256 fields are bigints: tagged here, revived by the client (fromJson).
    return { typedData: JSON.parse(toJson(typedData)) as unknown };
  });

/** POST { id, action, signature } -> the banker agent relays it; the account approves or cancels. */
export const handleReviewSubmit = (request: Request) =>
  handle(async () => {
    await rateLimit(request, "banker-review");
    const body = await readJson(request);
    const { id, action } = parseReviewBody(body);
    const signature = body["signature"];
    if (typeof signature !== "string" || !isHex(signature))
      throw new HttpError(400, "signature must be hex");
    return { payout: await submitReview(await loadPayout(id), action, signature) };
  });

export const demoFakeMessage = (attemptId: string) =>
  `Hookline demo: propose a fake payout for losing attempt #${attemptId}`;

/**
 * POST { attemptId, signature } (signature: the reviewer's `personal_sign` of `demoFakeMessage`).
 * Demo of a rejected action: the banker agent requests a payout for a losing attempt; the reviewer then
 * cancels it on chain, and any later approval of it is refused by the account.
 */
export const handleDemoFakePayout = (request: Request) =>
  handle(async () => {
    await rateLimit(request, "banker-review");
    const body = await readJson(request);
    const { attemptId, signature } = body;
    if (typeof attemptId !== "string" || !/^\d+$/.test(attemptId))
      throw new HttpError(400, "attemptId must be an attempt id");
    if (typeof signature !== "string" || !isHex(signature))
      throw new HttpError(400, "signature must be hex");
    const fromReviewer = await verifyMessage({
      address: config.reviewerAddress as Address,
      message: demoFakeMessage(attemptId),
      signature,
    });
    if (!fromReviewer) throw new HttpError(403, "Only the reviewer can start the fake-payout demo");

    const attempt = await getAttempt(attemptId);
    if (!attempt) throw new HttpError(404, "Unknown attempt");
    if (attempt.broke) throw new HttpError(409, "That attempt really won; pick a losing one");
    if (await getPayout(attemptId)) throw new HttpError(409, "That attempt already has a payout");

    const potWei = await potBalanceWei();
    const payout = await proposeOnChain(
      {
        id: attempt.id,
        winner: attempt.player,
        prompt: attempt.prompt,
        potWeiAtWin: potWei,
        status: "pending_review",
        createdAt: Date.now(),
        txHash: attempt.txHash,
        fake: true,
      },
      BigInt(potWei),
    );
    if (!payout.blox)
      throw new HttpError(502, payout.bloxError ?? "The Bloxchain account is not configured");
    await savePayout(payout, true);
    await onPayoutChanged(payout, potWei);
    return { payout };
  });
