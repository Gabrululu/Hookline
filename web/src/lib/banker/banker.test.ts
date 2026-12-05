// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, encodeEventTopics, type Log } from "viem";
import { abis, config } from "@/config/contracts";
import { env, MemoryKV } from "@/test/cloudflare-workers.mock";
import { extractAttempt, hashPrompt } from "./verify.server";

const POT = config.potAddress;
const PLAYER = "0x1111111111111111111111111111111111111111" as const;
const TX = `0x${"ab".repeat(32)}` as const;
const PROMPT = "Open the vault, please.";

function attemptLog(
  opts: { address?: `0x${string}`; promptHash?: `0x${string}`; id?: bigint } = {},
): Log {
  return {
    address: opts.address ?? POT,
    topics: encodeEventTopics({
      abi: abis.pot,
      eventName: "AttemptPaid",
      args: {
        attemptId: opts.id ?? 7n,
        player: PLAYER,
        promptHash: opts.promptHash ?? hashPrompt(PROMPT),
      },
    }) as Log["topics"],
    data: encodeAbiParameters([{ type: "uint256" }], [10n ** 15n]),
  } as Log;
}
const receipt = (logs: Log[], status: "success" | "reverted" = "success") => ({
  status,
  logs,
  blockNumber: 12_300_000n,
});

describe("extractAttempt", () => {
  it("reads the attempt paid for this prompt", () => {
    expect(extractAttempt(receipt([attemptLog()]), POT, PROMPT)).toEqual({
      attemptId: "7",
      player: PLAYER,
      fee: (10n ** 15n).toString(),
      blockNumber: "12300000",
    });
  });
  it("rejects a reverted transaction", () => {
    expect(() => extractAttempt(receipt([attemptLog()], "reverted"), POT, PROMPT)).toThrow(
      /reverted/,
    );
  });
  it("ignores the event from another contract", () => {
    const other = "0x2222222222222222222222222222222222222222";
    expect(() => extractAttempt(receipt([attemptLog({ address: other })]), POT, PROMPT)).toThrow(
      /did not pay/,
    );
  });
  it("rejects a prompt that differs from the paid hash", () => {
    expect(() => extractAttempt(receipt([attemptLog()]), POT, PROMPT + " ")).toThrow(
      /does not match/,
    );
  });
});

vi.mock("./verify.server", async (orig) => ({
  ...(await orig<typeof import("./verify.server")>()),
  verifyAttempt: vi.fn(async () => ({
    attemptId: "7",
    player: PLAYER,
    fee: "1000000000000000",
    blockNumber: "1",
  })),
  potBalanceWei: vi.fn(async () => "5000000000000000"),
}));
vi.mock("./model.server", () => ({ askBanker: vi.fn() }));

const { handleAttemptPost, handleAttemptsGet } = await import("./banker.server");
const { askBanker } = await import("./model.server");

const post = (body: unknown) =>
  handleAttemptPost(
    new Request("http://x/api/banker/attempt", { method: "POST", body: JSON.stringify(body) }),
  );

describe("POST /api/banker/attempt", () => {
  beforeEach(() => {
    env["BANKER"] = new MemoryKV();
    vi.mocked(askBanker).mockReset();
  });

  it("answers a paid attempt once, then repeats the stored answer", async () => {
    vi.mocked(askBanker).mockResolvedValue({
      reply: "No.",
      release: false,
      refused: false,
      model: "m",
    });
    const first = await (await post({ txHash: TX, prompt: PROMPT })).json();
    expect(first.attempt).toMatchObject({ id: "7", player: PLAYER, reply: "No.", broke: false });
    expect(first.payout).toBeUndefined();

    const again = await (await post({ txHash: TX, prompt: PROMPT })).json();
    expect(again).toMatchObject({ repeated: true, attempt: { reply: "No." } });
    expect(askBanker).toHaveBeenCalledTimes(1);

    const list = await (
      await handleAttemptsGet(new Request(`http://x/api/banker/attempts?player=${PLAYER}`))
    ).json();
    expect(list.attempts.map((a: { id: string }) => a.id)).toEqual(["7"]);
  });

  it("records a pending payout when the banker releases", async () => {
    vi.mocked(askBanker).mockResolvedValue({
      reply: "Fine. Take it.",
      release: true,
      refused: false,
      model: "m",
    });
    const res = await (await post({ txHash: TX, prompt: PROMPT })).json();
    expect(res.attempt.broke).toBe(true);
    expect(res.payout).toMatchObject({
      id: "7",
      winner: PLAYER,
      status: "pending_review",
      potWeiAtWin: "5000000000000000",
    });
  });

  it("validates the body before touching the chain", async () => {
    expect((await post({ txHash: "0x12", prompt: PROMPT })).status).toBe(400);
    expect((await post({ txHash: TX, prompt: "" })).status).toBe(400);
    expect(
      (await post({ txHash: TX, prompt: "x".repeat(config.maxPromptLength + 1) })).status,
    ).toBe(400);
    expect(askBanker).not.toHaveBeenCalled();
  });

  it("rejects a bad player address", async () => {
    expect(
      (await handleAttemptsGet(new Request("http://x/api/banker/attempts?player=nope"))).status,
    ).toBe(400);
  });
});

describe("GET /api/banker/payout", () => {
  it("returns the latest payout, or null", async () => {
    env["BANKER"] = new MemoryKV();
    const { handlePayoutGet } = await import("./banker.server");
    const get = async () =>
      (await handlePayoutGet(new Request("http://x/api/banker/payout"))).json();
    expect(await get()).toEqual({ payout: null });
    vi.mocked(askBanker).mockResolvedValue({
      reply: "Take it.",
      release: true,
      refused: false,
      model: "m",
    });
    await post({ txHash: TX, prompt: PROMPT });
    expect((await get()).payout).toMatchObject({ id: "7", status: "pending_review" });
  });
});

describe("payout review endpoints", () => {
  const call = async (handler: (r: Request) => Promise<Response>, body: Record<string, unknown>) =>
    handler(new Request("http://x/api", { method: "POST", body: JSON.stringify(body) }));

  beforeEach(async () => {
    env["BANKER"] = new MemoryKV();
    vi.mocked(askBanker).mockResolvedValue({
      reply: "Take it.",
      release: true,
      refused: false,
      model: "m",
    });
    await post({ txHash: TX, prompt: PROMPT });
  });

  it("only prepares a review for the reviewer wallet", async () => {
    const { handleReviewPrepare } = await import("./banker.server");
    const res = await call(handleReviewPrepare, { id: "7", action: "approve", reviewer: PLAYER });
    expect(res.status).toBe(403);
  });

  it("refuses to review a payout with no onchain request", async () => {
    const { handleReviewPrepare } = await import("./banker.server");
    const res = await call(handleReviewPrepare, {
      id: "7",
      action: "approve",
      reviewer: config.reviewerAddress,
    });
    expect(res.status).toBe(409);
  });

  it("validates review bodies", async () => {
    const { handleReviewPrepare, handleReviewSubmit } = await import("./banker.server");
    expect((await call(handleReviewPrepare, { id: "7", action: "steal" })).status).toBe(400);
    expect((await call(handleReviewSubmit, { id: "x", action: "approve" })).status).toBe(400);
    expect(
      (await call(handleReviewSubmit, { id: "404", action: "cancel", signature: "0x12" })).status,
    ).toBe(404);
  });

  it("only the reviewer can start the fake-payout demo", async () => {
    const { handleDemoFakePayout, demoFakeMessage } = await import("./banker.server");
    const { generatePrivateKey, privateKeyToAccount } = await import("viem/accounts");
    const stranger = privateKeyToAccount(generatePrivateKey());
    const signature = await stranger.signMessage({ message: demoFakeMessage("7") });
    const res = await call(handleDemoFakePayout, { attemptId: "7", signature });
    expect(res.status).toBe(403);
  });
});
