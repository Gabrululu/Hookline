/**
 * `/api/banker/*` handlers. Flow for one attempt:
 *   1. The player calls `pot.attempt(keccak256(prompt))` with the attempt fee.
 *   2. The player posts `{ txHash, prompt }` here.
 *   3. We check the receipt onchain (verify.server), ask the banker once (model.server), and store the answer.
 *   4. A win becomes a pending payout; the Bloxchain account releases it after review.
 * Re-posting the same paid attempt returns the stored answer, so every fee buys exactly one answer.
 */
import { isAddress, isHash, type Hex } from "viem";
import { config } from "@/config/contracts";
import { HttpError, handle, rateLimit, readJson } from "@/lib/server/runtime.server";
import { askBanker } from "./model.server";
import {
  getAttempt,
  getLatestPayout,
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

    const payout = {
      id: record.id,
      winner: record.player,
      prompt,
      potWeiAtWin: await potBalanceWei(),
      status: "pending_review" as const,
      createdAt: record.at,
      txHash,
    };
    await savePayout(payout);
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
    return { payout: await getLatestPayout() };
  });
