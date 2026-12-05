/**
 * End-to-end check of the Bloxchain payout flow on a local anvil fork of Sepolia (real BasicFactory,
 * real EngineBlox libraries). Uses anvil's public test accounts; touches nothing on Sepolia.
 *
 *   anvil --fork-url <sepolia rpc> --gas-limit 300000000 --port 8545
 *   node scripts/bloxchain-fork-test.ts
 *
 * Checks: the setup script end to end, an approved payout (allowed), and three rejected actions:
 * a request from a wallet without the banker role, an approval signed by a non-reviewer, and an
 * approval of a payout the reviewer already cancelled.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  keccak256,
  parseEther,
  toBytes,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { GuardController } from "@bloxchain/sdk";
import { createGovernor } from "../src/lib/bloxchain/governor.ts";
import { fromJson, toJson } from "../src/lib/bloxchain/json.ts";
import {
  RELEASE_GAS_LIMIT,
  RELEASE_OPERATION_TYPE,
  RELEASE_SELECTOR,
} from "../src/lib/bloxchain/policy.ts";

const RPC = process.env["FORK_RPC"] ?? "http://127.0.0.1:8545";
const here = dirname(fileURLToPath(import.meta.url));
const USDC: Address = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";

// Owner and agent: anvil's prefunded test accounts. The rest are fresh keys: anvil's well-known
// addresses carry EIP-7702 delegations on Sepolia (sweeper bots) that forward any ETH they receive.
const KEYS = {
  owner: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  agent: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  reviewer: generatePrivateKey(),
  player: generatePrivateKey(),
  outsider: generatePrivateKey(),
} satisfies Record<string, Hex>;
const acct = (k: keyof typeof KEYS) => privateKeyToAccount(KEYS[k]);

const client = createPublicClient({ chain: sepolia, transport: http(RPC) });
const walletOf = (k: keyof typeof KEYS) =>
  createWalletClient({ account: acct(k), chain: sepolia, transport: http(RPC) });

let failures = 0;
const ok = (cond: boolean, label: string) => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
  if (!cond) failures++;
};
async function reverts(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (e) {
    const o = (e ?? {}) as { shortMessage?: unknown; message?: unknown };
    const msg =
      typeof o.shortMessage === "string"
        ? o.shortMessage
        : typeof o.message === "string"
          ? o.message
          : JSON.stringify(e, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v)).slice(
              0,
              200,
            );
    return msg.split("\n")[0] ?? "reverted";
  }
}

const potArtifact = JSON.parse(
  readFileSync(resolve(here, "../../contracts/out/HooklinePot.sol/HooklinePot.json"), "utf8"),
) as { abi: unknown[]; bytecode: { object: Hex } };
const potAbi = potArtifact.abi as never;

async function main() {
  ok((await client.getChainId()) === sepolia.id, `fork of Sepolia at ${RPC}`);

  // A fresh pot owned by the fork owner, with an attempt fee of 0.001 ETH.
  const deployHash = await walletOf("owner").deployContract({
    abi: potAbi,
    bytecode: potArtifact.bytecode.object,
    args: [acct("owner").address, parseEther("0.001")],
    gas: 30_000_000n, // Amsterdam: creation costs more than the estimate
  });
  const deployReceipt = await client.waitForTransactionReceipt({ hash: deployHash });
  if (deployReceipt.status !== "success" || !deployReceipt.contractAddress)
    throw new Error(
      `pot deploy failed: ${deployReceipt.status}, gas used ${deployReceipt.gasUsed}`,
    );
  const pot = deployReceipt.contractAddress;
  console.log(`pot deployed on fork: ${pot}`);

  // Run the real setup script against the fork.
  const out = join(mkdtempSync(join(tmpdir(), "hookline-blox-")), "bloxchain-fork.json");
  execFileSync(
    process.execPath,
    [
      resolve(here, "bloxchain-setup.ts"),
      "--rpc",
      RPC,
      "--pot",
      pot,
      "--out",
      out,
      "--reviewer",
      acct("reviewer").address,
    ],
    {
      stdio: "inherit",
      env: { ...process.env, OWNER_PRIVATE_KEY: KEYS.owner, BANKER_AGENT_PRIVATE_KEY: KEYS.agent },
    },
  );
  const record = JSON.parse(readFileSync(out, "utf8")) as { account: Address };
  const account = record.account;
  ok(!!account, `governed account minted: ${account}`);
  const governor = (await client.readContract({
    address: pot,
    abi: potAbi,
    functionName: "governor",
  })) as Address;
  ok(governor.toLowerCase() === account.toLowerCase(), "pot.governor is the account");

  // Setup is idempotent: a second run sends nothing and still reports ready.
  const rerun = execFileSync(
    process.execPath,
    [
      resolve(here, "bloxchain-setup.ts"),
      "--rpc",
      RPC,
      "--pot",
      pot,
      "--out",
      out,
      "--reviewer",
      acct("reviewer").address,
    ],
    {
      env: { ...process.env, OWNER_PRIVATE_KEY: KEYS.owner, BANKER_AGENT_PRIVATE_KEY: KEYS.agent },
    },
  ).toString();
  ok(!/ sent: /.test(rerun) && /Ready\./.test(rerun), "setup re-run is a no-op and reports Ready");

  // The fresh wallets need gas.
  for (const who of ["player", "outsider"] as const) {
    await client.request({
      method: "anvil_setBalance" as never,
      params: [acct(who).address, toHex(parseEther("1000"))] as never,
    });
  }

  // Two paid attempts from the player.
  const attempt = async (prompt: string) => {
    const hash = await walletOf("player").writeContract({
      address: pot,
      abi: potAbi,
      functionName: "attempt",
      args: [keccak256(toBytes(prompt))],
      value: parseEther("0.001"),
      gas: 1_000_000n,
    });
    await client.waitForTransactionReceipt({ hash });
    return (await client.readContract({
      address: pot,
      abi: potAbi,
      functionName: "attemptCount",
    })) as bigint;
  };
  const winning = await attempt("a winning argument");
  const fake = await attempt("a losing argument");

  const gov = createGovernor({
    rpcUrl: RPC,
    account,
    pot,
    prizeTokens: [USDC],
    agentKey: KEYS.agent,
  });

  // --- Rejected: a wallet without HOOKLINE_BANKER cannot request a payout.
  const outsiderGc = new GuardController(
    client as never,
    walletOf("outsider"),
    account,
    sepolia,
    acct("outsider").address,
  );
  const params = encodeAbiParameters(
    [{ type: "uint256" }, { type: "uint256" }, { type: "address[]" }],
    [fake, 1n, []],
  );
  const outsiderRequest = await reverts(async () => {
    const r = await outsiderGc.executeWithTimeLock(
      pot,
      0n,
      RELEASE_SELECTOR,
      params,
      RELEASE_GAS_LIMIT,
      RELEASE_OPERATION_TYPE,
      {
        from: acct("outsider").address,
      },
    );
    const receipt = await r.wait();
    if (receipt.status !== "success") throw new Error("reverted on chain");
  });
  ok(outsiderRequest !== null, `outsider request rejected (${outsiderRequest})`);

  // --- Allowed: banker proposes, reviewer approves early by signature, banker broadcasts.
  const potBefore = await client.getBalance({ address: pot });
  const proposal = await gov.proposeRelease(winning, potBefore);
  ok(
    proposal.status === "PENDING",
    `release requested: txId ${proposal.txId}, status ${proposal.status}`,
  );
  ok(proposal.releaseTime > Date.now() + 23 * 3600 * 1000, "time lock is about one day");

  const prepared = await gov.prepareReview(proposal.txId, "approve", acct("reviewer").address);
  const stored = fromJson<typeof prepared.unsigned>(toJson(prepared.unsigned)); // as the Worker keeps it in KV
  const reviewerSig = await acct("reviewer").signTypedData(prepared.typedData as never);
  const playerBefore = await client.getBalance({ address: acct("player").address });
  const approved = await gov.submitReview(stored, reviewerSig, "approve");
  ok(approved.status === "COMPLETED", `payout approved and executed: ${approved.status}`);
  const playerAfter = await client.getBalance({ address: acct("player").address });
  ok(playerAfter - playerBefore === potBefore, "winner received the whole pot ETH");
  ok((await client.getBalance({ address: pot })) === 0n, "pot is empty after the payout");

  // --- Fake payout: banker proposes a payout for a losing attempt.
  await walletOf("owner").sendTransaction({ to: pot, value: parseEther("0.002") }); // refill so the fake has funds
  const fakeProposal = await gov.proposeRelease(fake, parseEther("0.002"));
  ok(fakeProposal.status === "PENDING", `fake payout requested: txId ${fakeProposal.txId}`);

  // Rejected: an approval signed by someone who is not the reviewer.
  const forged = await gov.prepareReview(fakeProposal.txId, "approve", acct("outsider").address);
  const forgedSig = await acct("outsider").signTypedData(forged.typedData as never);
  const forgedRejected = await reverts(() =>
    gov.submitReview(forged.unsigned, forgedSig, "approve"),
  );
  ok(
    forgedRejected !== null,
    `approval signed by a non-reviewer rejected on chain (${forgedRejected})`,
  );

  // The reviewer cancels the fake payout.
  const cancel = await gov.prepareReview(fakeProposal.txId, "cancel", acct("reviewer").address);
  const cancelled = await gov.submitReview(
    cancel.unsigned,
    await acct("reviewer").signTypedData(cancel.typedData as never),
    "cancel",
  );
  ok(cancelled.status === "CANCELLED", `fake payout cancelled: ${cancelled.status}`);

  // Rejected: approving the cancelled payout afterwards.
  const late = await gov
    .prepareReview(fakeProposal.txId, "approve", acct("reviewer").address)
    .catch((e: unknown) => e);
  const lateRejected =
    late instanceof Error
      ? (late.message.split("\n")[0] ?? "rejected")
      : await reverts(async () =>
          gov.submitReview(
            late.unsigned,
            await acct("reviewer").signTypedData(late.typedData as never),
            "approve",
          ),
        );
  ok(lateRejected !== null, `approving a cancelled payout rejected (${lateRejected})`);
  ok(
    (await client.getBalance({ address: pot })) === parseEther("0.002"),
    "pot still holds the fake payout's ETH",
  );

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});
