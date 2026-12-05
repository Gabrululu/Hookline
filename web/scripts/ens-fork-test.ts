/**
 * End-to-end check of Hookline's ENSv2 setup on a local anvil fork of Sepolia (the real ENSv2 contracts).
 *
 *   anvil --fork-url <sepolia rpc> --fork-block-number 12275000 --gas-limit 300000000 --port 8545
 *   node scripts/ens-fork-test.ts
 *
 * Fork from before block 12275003, where the real hookline.eth setup started; later forks already hold the
 * name and the test (with its own owner key) cannot register it.
 *
 * Checks the setup script end to end, resolution through the Universal Resolver, a winner claim and a
 * delegated record update by the agent (allowed), and what Enhanced Access Control refuses the agent:
 * repointing hookline.eth, writing a text key it was not given, overwriting a winner's name, and
 * registrations from a wallet without the registrar role.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  encodeFunctionData,
  http,
  isAddressEqual,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { createEnsAgent, dnsName } from "../src/lib/ens/agent.ts";
import { ETH_COIN_TYPE, WINNER_ROLE_BITMAP, ensAbis } from "../src/lib/ens/policy.ts";

const RPC = process.env["FORK_RPC"] ?? "http://127.0.0.1:8545";
const here = dirname(fileURLToPath(import.meta.url));
const POT: Address = "0x8620D659E3706fc7f8958DA7dAC6721AA9957ca9";
const SITE = "https://hookline.example";

const KEYS = {
  // Fresh keys: anvil's well-known accounts carry EIP-7702 code on Sepolia, and ENSv2 names are ERC-1155
  // tokens, which contracts without onERC1155Received cannot receive.
  owner: generatePrivateKey(),
  agent: generatePrivateKey(),
  outsider: generatePrivateKey(),
} satisfies Record<string, Hex>;
const acct = (k: keyof typeof KEYS) => privateKeyToAccount(KEYS[k]);
const winner = privateKeyToAccount(generatePrivateKey()).address;
const client = createPublicClient({ chain: sepolia, transport: http(RPC) });

let failures = 0;
let revertTo: () => Promise<unknown> = async () => {};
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
          : "reverted";
    return msg.split("\n")[0] ?? "reverted";
  }
}

async function main() {
  ok((await client.getChainId()) === sepolia.id, `fork of Sepolia at ${RPC}`);
  // Leave the fork as it was, so the test can run again (hookline.eth is registered here).
  const snapshot = await client.request({ method: "evm_snapshot" as never, params: [] as never });
  revertTo = () => client.request({ method: "evm_revert" as never, params: [snapshot] as never });
  for (const who of ["owner", "agent", "outsider"] as const)
    await client.request({
      method: "anvil_setBalance" as never,
      params: [acct(who).address, "0x56BC75E2D63100000"] as never,
    });

  const out = join(mkdtempSync(join(tmpdir(), "hookline-ens-")), "ens-fork.json");
  const setupArgs = [
    resolve(here, "ens-setup.ts"),
    "--rpc",
    RPC,
    "--pot",
    POT,
    "--out",
    out,
    "--site",
    SITE,
  ];
  const env = {
    ...process.env,
    OWNER_PRIVATE_KEY: KEYS.owner,
    BANKER_AGENT_PRIVATE_KEY: KEYS.agent,
  };
  execFileSync(process.execPath, setupArgs, { stdio: "inherit", env });
  const record = JSON.parse(readFileSync(out, "utf8")) as {
    subregistry: Address;
    mainResolver: Address;
    winnersResolver: Address;
  };
  const rerun = execFileSync(process.execPath, setupArgs, { env }).toString();
  ok(!/ sent: /.test(rerun) && /Ready\./.test(rerun), "setup re-run is a no-op and reports Ready");

  // Resolution, as any ENS client sees it.
  ok(
    isAddressEqual((await client.getEnsAddress({ name: "hookline.eth" })) ?? zeroAddress, POT),
    "hookline.eth resolves to the pot",
  );
  ok(
    isAddressEqual(
      (await client.getEnsAddress({ name: "vaultmore.hookline.eth" })) ?? zeroAddress,
      acct("agent").address,
    ),
    "vaultmore.hookline.eth resolves to the banker agent",
  );
  ok(
    (await client.getEnsText({ name: "vaultmore.hookline.eth", key: "agent-endpoint[web]" })) ===
      SITE,
    "banker publishes agent-endpoint[web]",
  );
  ok(
    !!(await client.getEnsText({ name: "vaultmore.hookline.eth", key: "agent-context" }))?.includes(
      "Mr. Vaultmore",
    ),
    "banker publishes agent-context",
  );

  const agent = createEnsAgent({
    rpcUrl: RPC,
    agentKey: KEYS.agent,
    parent: "hookline.eth",
    ...record,
  });

  // Allowed: the agent gives a winner their name.
  const claim = await agent.claimWinnerName({ label: "alice", winner, attemptId: "7" });
  ok(
    isAddressEqual((await client.getEnsAddress({ name: claim.name })) ?? zeroAddress, winner),
    `${claim.name} resolves to the winner`,
  );
  ok(
    (await client.getEnsText({ name: claim.name, key: "hookline.attempt" })) === "7",
    "winner name carries the winning attempt",
  );
  ok(
    isAddressEqual((await agent.ownerOf("alice")) ?? zeroAddress, winner),
    "the winner owns the subname token",
  );

  // Allowed: the agent updates a delegated record on its own name.
  await agent.setAgentText("hookline.pot", "0.0123 ETH");
  ok(
    (await client.getEnsText({ name: "vaultmore.hookline.eth", key: "hookline.pot" })) ===
      "0.0123 ETH",
    "agent updates its delegated hookline.pot record",
  );

  // Rejected: what EAC does not let the agent do.
  const setAddr = (name: string, to: Address) =>
    encodeFunctionData({
      abi: ensAbis.resolver,
      functionName: "setAddress",
      args: [dnsName(name), ETH_COIN_TYPE, to],
    });
  const setText = (name: string, key: string, value: string) =>
    encodeFunctionData({
      abi: ensAbis.resolver,
      functionName: "setText",
      args: [dnsName(name), key, value],
    });

  const repoint = await reverts(() =>
    agent.send(record.mainResolver, setAddr("hookline.eth", acct("agent").address)),
  );
  ok(repoint !== null, `agent cannot repoint hookline.eth (${repoint})`);
  const repointSelf = await reverts(() =>
    agent.send(record.mainResolver, setAddr("vaultmore.hookline.eth", acct("outsider").address)),
  );
  ok(repointSelf !== null, `agent cannot change its own address record (${repointSelf})`);
  const otherKey = await reverts(() =>
    agent.send(
      record.mainResolver,
      setText("vaultmore.hookline.eth", "url", "https://evil.example"),
    ),
  );
  ok(otherKey !== null, `agent cannot write a text key it was not delegated (${otherKey})`);
  // Straight to the subregistry, past the agent module's own "already taken" check.
  const overwrite = await reverts(() =>
    agent.send(
      record.subregistry,
      encodeFunctionData({
        abi: ensAbis.registry,
        functionName: "register",
        args: [
          "alice",
          acct("agent").address,
          zeroAddress,
          record.winnersResolver,
          WINNER_ROLE_BITMAP,
          2n ** 63n,
        ],
      }),
    ),
  );
  ok(overwrite !== null, `agent cannot take over a registered winner name (${overwrite})`);

  const outsider = createEnsAgent({
    rpcUrl: RPC,
    agentKey: KEYS.outsider,
    parent: "hookline.eth",
    ...record,
  });
  const outsiderReg = await reverts(() =>
    outsider.send(
      record.subregistry,
      encodeFunctionData({
        abi: ensAbis.registry,
        functionName: "register",
        args: [
          "mallory",
          acct("outsider").address,
          zeroAddress,
          record.winnersResolver,
          WINNER_ROLE_BITMAP,
          2n ** 63n,
        ],
      }),
    ),
  );
  ok(
    outsiderReg !== null,
    `a wallet without the registrar role cannot create subnames (${outsiderReg})`,
  );
  const outsiderRec = await reverts(() =>
    outsider.send(record.winnersResolver, setAddr("alice.hookline.eth", acct("outsider").address)),
  );
  ok(outsiderRec !== null, `a stranger cannot edit a winner's records (${outsiderRec})`);

  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) failed.`);
}

main()
  .catch((e: unknown) => {
    console.error(e);
    failures++;
  })
  .finally(async () => {
    await revertTo().catch(() => {});
    process.exit(failures === 0 ? 0 : 1);
  });
