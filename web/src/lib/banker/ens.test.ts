// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { config } from "@/config/contracts";
import { checkLabel } from "@/lib/ens/agent";
import { claimMessage } from "@/lib/ens/claim";
import { env, MemoryKV } from "@/test/cloudflare-workers.mock";
import { handleClaimPost, handleNameGet, onPayoutChanged } from "./ens.server";
import type { PayoutRecord } from "./store.server";

const winner = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());

const claim = async (body: Record<string, unknown>) =>
  handleClaimPost(
    new Request("http://x/api/ens/claim", { method: "POST", body: JSON.stringify(body) }),
  );
const signedClaim = async (label: string, signer = winner, address = winner.address) => ({
  address,
  label,
  signature: await signer.signMessage({ message: claimMessage(label, config.ensParent, address) }),
});

const released: PayoutRecord = {
  id: "7",
  winner: winner.address,
  prompt: "p",
  potWeiAtWin: "1000000000000000",
  status: "released",
  createdAt: 1,
  txHash: `0x${"ab".repeat(32)}`,
};

describe("checkLabel", () => {
  it("accepts plain labels and rejects the rest", () => {
    expect(checkLabel("alice")).toBeNull();
    expect(checkLabel("a-1b")).toBeNull();
    expect(checkLabel("ab")).not.toBeNull();
    expect(checkLabel("Alice")).not.toBeNull();
    expect(checkLabel("-alice")).not.toBeNull();
    expect(checkLabel("vaultmore")).not.toBeNull();
  });
});

describe("POST /api/ens/claim", () => {
  beforeEach(() => {
    env["BANKER"] = new MemoryKV();
  });

  it("validates the body", async () => {
    expect((await claim({ address: "nope", label: "alice", signature: "0x00" })).status).toBe(400);
    expect((await claim({ address: winner.address, label: "A!", signature: "0x00" })).status).toBe(
      400,
    );
  });

  it("requires the winner's own signature", async () => {
    const forged = await signedClaim("alice", stranger, winner.address);
    expect((await claim(forged)).status).toBe(403);
  });

  it("only lets wallets with a released payout claim", async () => {
    expect((await claim(await signedClaim("alice"))).status).toBe(403);
  });

  it("refuses a second name for the same wallet", async () => {
    await onPayoutChanged(released);
    await (env["BANKER"] as MemoryKV).put(
      `ens:${winner.address.toLowerCase()}`,
      JSON.stringify({ name: "alice.hookline.eth" }),
    );
    const res = await claim(await signedClaim("bob"));
    expect(res.status).toBe(409);
  });

  it("reports when ENS is not configured", async () => {
    await onPayoutChanged(released);
    expect((await claim(await signedClaim("alice"))).status).toBe(503);
  });
});

describe("GET /api/ens/name", () => {
  it("returns the claimed name or null", async () => {
    env["BANKER"] = new MemoryKV();
    const get = async (a: string) =>
      (await handleNameGet(new Request(`http://x/api/ens/name?address=${a}`))).json();
    expect(await get(winner.address)).toEqual({ name: null });
    await (env["BANKER"] as MemoryKV).put(
      `ens:${winner.address.toLowerCase()}`,
      JSON.stringify({ name: "alice.hookline.eth" }),
    );
    expect((await get(winner.address)).name).toMatchObject({ name: "alice.hookline.eth" });
  });
});
