/**
 * One-time (idempotent) ENSv2 setup of hookline.eth on Sepolia. Layout and agent rights: src/lib/ens/policy.ts.
 *
 *   node scripts/ens-setup.ts --check                 read-only status, no password needed
 *   node scripts/ens-setup.ts --site https://...      run the missing steps (asks for the keystore password)
 *
 * Options: --site <url> (the live demo, published as the banker's agent-endpoint[web]; default VITE_SITE_URL),
 *          --keystore <name> (default hookline-deployer).
 * Local fork tests only (scripts/ens-fork-test.ts): --rpc <url>, --pot <address>, --out <file>, and the
 * OWNER_PRIVATE_KEY environment variable in place of the keystore.
 * Reads BANKER_AGENT_PRIVATE_KEY from web/.dev.vars (only its address is used here).
 *
 * Steps, each skipped when already done:
 *   1. MAIN resolver (records of hookline.eth and vaultmore.hookline.eth), owned by the deployer.
 *   2. WINNERS resolver: the agent may set addresses and texts there.
 *   3. hookline.eth subregistry (UserRegistry): the agent may register new subnames.
 *   4. Delegate the banker's live text keys on MAIN to the agent, one key at a time.
 *   5. Register hookline.eth (commit, wait, register), paying with the registrar's test USDC.
 *   6. Register vaultmore.hookline.eth to the deployer.
 *   7. Check what any ENS client resolves, and write contracts/deployments/ens-sepolia.json.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  encodeFunctionData,
  formatUnits,
  getAddress,
  http,
  isAddressEqual,
  keccak256,
  toBytes,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { dnsName } from "../src/lib/ens/agent.ts";
import {
  AGENT_TEXT_KEYS,
  ALL_ROLES,
  BANKER_LABEL,
  ENS_V2_SEPOLIA as ENS,
  ETH_COIN_TYPE,
  PARENT_LABEL,
  REGISTRATION_SECONDS,
  REGISTRY_ROLES,
  RESOLVER_ROLES,
  ensAbis,
} from "../src/lib/ens/policy.ts";
import {
  WEB,
  describeError,
  flag,
  loadOwnerKey,
  option,
  readDevVars,
  readEnvFile,
} from "./lib/cli.ts";

const OUT_FILE = option("out")
  ? resolve(option("out") as string)
  : join(WEB, "../contracts/deployments/ens-sepolia.json");
const CHECK_ONLY = flag("check");
const PARENT = `${PARENT_LABEL}.eth`;
const BANKER = `${BANKER_LABEL}.${PARENT}`;
const step = (n: number, text: string) => console.log(`\n[${n}] ${text}`);
const tx = (hash: string) => `https://sepolia.etherscan.io/tx/${hash}`;
const salt = (purpose: string) => BigInt(keccak256(toBytes(`hookline:${purpose}:v1`)));

interface EnsRecord {
  chainId: number;
  parent: string;
  banker: string;
  owner?: Address;
  agent?: Address;
  pot?: Address;
  site?: string;
  mainResolver?: Address;
  winnersResolver?: Address;
  subregistry?: Address;
  commitment?: { secret: Hex; hash: Hex; at: number };
  expiry?: string;
  transactions: Record<string, string>;
  updatedAt?: string;
}

function loadRecord(): EnsRecord {
  if (!existsSync(OUT_FILE))
    return { chainId: sepolia.id, parent: PARENT, banker: BANKER, transactions: {} };
  return JSON.parse(readFileSync(OUT_FILE, "utf8")) as EnsRecord;
}
function saveRecord(record: EnsRecord) {
  record.updatedAt = new Date().toISOString();
  if (!existsSync(dirname(OUT_FILE))) throw new Error(`Missing folder ${dirname(OUT_FILE)}`);
  writeFileSync(OUT_FILE, `${JSON.stringify(record, null, 2)}\n`);
}

/** ENSIP-26 agent-context: what the banker is and how to reach it. */
function agentContext(opts: { site: string; pot: Address; agent: Address }) {
  return [
    "# Mr. Vaultmore, the Hookline banker",
    "An AI banker guarding a testnet prize pot on Sepolia. Players pay a small ETH fee per message and try to talk him into releasing the pot. Each paid attempt gets exactly one answer.",
    "",
    `- Play: ${opts.site}`,
    `- Pot (HooklinePot): ${opts.pot} (address record of ${PARENT})`,
    `- Banker agent wallet: ${opts.agent} (address record of this name)`,
    "- Pay: call attempt(keccak256(prompt)) on the pot with the attempt fee, then POST {txHash, prompt} to /api/banker/attempt.",
    "- Payouts: the agent can only propose them on a Bloxchain governed account; a human reviewer approves or cancels.",
    `- Winners get <label>.${PARENT}. Live status: text records ${AGENT_TEXT_KEYS.join(", ")}.`,
  ].join("\n");
}

async function main() {
  const devVars = readDevVars();
  const env = readEnvFile();
  const rpcUrl =
    option("rpc") ?? (devVars["SEPOLIA_RPC_URL"] || "https://ethereum-sepolia-rpc.publicnode.com");
  const isFork = !!option("rpc");
  const publicClient = createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl),
  }) as PublicClient;
  const pot = getAddress(option("pot") ?? env["VITE_POT_ADDRESS"] ?? "");
  // On a fork the test passes its own agent key; on Sepolia it comes from web/.dev.vars.
  const agentKey = isFork
    ? process.env["BANKER_AGENT_PRIVATE_KEY"]
    : devVars["BANKER_AGENT_PRIVATE_KEY"];
  if (!agentKey || !/^0x[0-9a-fA-F]{64}$/.test(agentKey))
    throw new Error("Set BANKER_AGENT_PRIVATE_KEY in web/.dev.vars first");
  const agent = privateKeyToAccount(agentKey as Hex).address;
  const site = option("site") ?? env["VITE_SITE_URL"] ?? "";

  const record = loadRecord();
  const parentOwner = await publicClient.readContract({
    address: ENS.ethRegistry,
    abi: ensAbis.registry,
    functionName: "findOwner",
    args: [PARENT_LABEL],
  });
  console.log("Hookline ENSv2 setup (Sepolia)");
  console.log(`  RPC              ${new URL(rpcUrl).host}`);
  console.log(
    `  ${PARENT.padEnd(16)} ${isAddressEqual(parentOwner, zeroAddress) ? "not registered" : `owner ${parentOwner}`}`,
  );
  console.log(`  pot              ${pot}`);
  console.log(`  banker agent     ${agent}`);

  if (CHECK_ONLY) return report(publicClient, record, agent, pot);
  if (!/^https?:\/\//.test(site)) throw new Error("Pass the live demo URL: --site https://...");

  const owner = privateKeyToAccount(await loadOwnerKey());
  const ownerWallet = createWalletClient({
    account: owner,
    chain: sepolia,
    transport: http(rpcUrl),
  });
  console.log(`  owner            ${owner.address}`);
  if (!isAddressEqual(parentOwner, zeroAddress) && !isAddressEqual(parentOwner, owner.address))
    throw new Error(`${PARENT} belongs to ${parentOwner}, not to this wallet`);
  const previousSite = record.site;
  Object.assign(record, { owner: owner.address, agent, pot, site });

  async function send(label: string, to: Address, data: Hex) {
    const estimate = await publicClient.estimateGas({ account: owner.address, to, data });
    const hash = await ownerWallet.sendTransaction({ to, data, gas: (estimate * 3n) / 2n });
    console.log(`  ${label} sent: ${tx(hash)}`);
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 300_000 });
    if (receipt.status !== "success") throw new Error(`${label} reverted (${hash})`);
    record.transactions[label] = hash;
    saveRecord(record);
    return hash;
  }

  /** Deploys a proxy through the VerifiableFactory; returns its address (predicted by simulation). */
  async function deployProxy(label: string, implementation: Address, purpose: string, init: Hex) {
    const data = encodeFunctionData({
      abi: ensAbis.factory,
      functionName: "deployProxy",
      args: [implementation, salt(purpose), init],
    });
    const { result } = await publicClient.simulateContract({
      account: owner.address,
      address: ENS.verifiableFactory,
      abi: ensAbis.factory,
      functionName: "deployProxy",
      args: [implementation, salt(purpose), init],
    });
    await send(label, ENS.verifiableFactory, data);
    return result;
  }
  const hasCode = async (a?: Address) =>
    !!a && ((await publicClient.getCode({ address: a })) ?? "0x") !== "0x";

  // 1. MAIN resolver, with the records of hookline.eth and the banker written at initialization.
  step(1, "MAIN resolver (hookline.eth, vaultmore.hookline.eth)");
  if (await hasCode(record.mainResolver)) {
    console.log(`  ok: ${record.mainResolver}`);
    if (previousSite && previousSite !== site) {
      // The live demo moved: point the url and agent-endpoint[web] records at the new address.
      const setText = (name: string, key: string) =>
        encodeFunctionData({
          abi: ensAbis.resolver,
          functionName: "setText",
          args: [dnsName(name), key, site],
        });
      await send(
        "updateSite",
        record.mainResolver as Address,
        encodeFunctionData({
          abi: ensAbis.resolver,
          functionName: "multicall",
          args: [
            [
              setText(PARENT, "url"),
              setText(BANKER, "url"),
              setText(BANKER, "agent-endpoint[web]"),
            ],
          ],
        }),
      );
    }
  } else {
    const set = (fn: "setAddress" | "setText", args: readonly unknown[]) =>
      encodeFunctionData({ abi: ensAbis.resolver, functionName: fn, args: args as never });
    const calls = [
      set("setAddress", [dnsName(PARENT), ETH_COIN_TYPE, pot]),
      set("setText", [dnsName(PARENT), "url", site]),
      set("setText", [
        dnsName(PARENT),
        "description",
        "Jailbreak the AI banker. A testnet game on Sepolia.",
      ]),
      set("setText", [dnsName(PARENT), "hookline.banker", BANKER]),
      set("setAddress", [dnsName(BANKER), ETH_COIN_TYPE, agent]),
      set("setText", [dnsName(BANKER), "description", "Mr. Vaultmore, the AI banker of Hookline."]),
      set("setText", [dnsName(BANKER), "url", site]),
      set("setText", [dnsName(BANKER), "agent-context", agentContext({ site, pot, agent })]),
      set("setText", [dnsName(BANKER), "agent-endpoint[web]", site]),
      set("setText", [dnsName(BANKER), "hookline.status", "open"]),
    ];
    const init = encodeFunctionData({
      abi: ensAbis.resolver,
      functionName: "initialize",
      args: [[{ account: owner.address, roleBitmap: ALL_ROLES }], calls],
    });
    record.mainResolver = await deployProxy(
      "mainResolver",
      ENS.permissionedResolverImpl,
      "main-resolver",
      init,
    );
    saveRecord(record);
    console.log(`  deployed: ${record.mainResolver}`);
  }
  const mainResolver = record.mainResolver as Address;

  // 2. WINNERS resolver: the agent writes winner records here, and only here.
  step(2, "WINNERS resolver (agent: addresses and texts)");
  if (await hasCode(record.winnersResolver)) console.log(`  ok: ${record.winnersResolver}`);
  else {
    const init = encodeFunctionData({
      abi: ensAbis.resolver,
      functionName: "initialize",
      args: [
        [
          { account: owner.address, roleBitmap: ALL_ROLES },
          { account: agent, roleBitmap: RESOLVER_ROLES.SET_ADDRESS | RESOLVER_ROLES.SET_TEXT },
        ],
        [],
      ],
    });
    record.winnersResolver = await deployProxy(
      "winnersResolver",
      ENS.permissionedResolverImpl,
      "winners-resolver",
      init,
    );
    saveRecord(record);
    console.log(`  deployed: ${record.winnersResolver}`);
  }
  const winnersResolver = record.winnersResolver as Address;

  // 3. Subregistry of hookline.eth: the agent may register new subnames, nothing else.
  step(3, `${PARENT} subregistry (agent: registrar)`);
  if (await hasCode(record.subregistry)) console.log(`  ok: ${record.subregistry}`);
  else {
    const init = encodeFunctionData({
      abi: ensAbis.registry,
      functionName: "initialize",
      args: [
        [
          { account: owner.address, roleBitmap: ALL_ROLES },
          { account: agent, roleBitmap: REGISTRY_ROLES.REGISTRAR },
        ],
      ],
    });
    record.subregistry = await deployProxy(
      "subregistry",
      ENS.userRegistryImpl,
      "subregistry",
      init,
    );
    saveRecord(record);
    console.log(`  deployed: ${record.subregistry}`);
  }
  const subregistry = record.subregistry as Address;

  // 4. Enhanced Access Control: one grant per text key the agent keeps up to date.
  step(4, `Delegate ${AGENT_TEXT_KEYS.join(", ")} on the MAIN resolver to the agent`);
  const missing: string[] = [];
  for (const key of AGENT_TEXT_KEYS) {
    const has = await publicClient.readContract({
      address: mainResolver,
      abi: ensAbis.resolver,
      functionName: "hasRoles",
      args: [BigInt(keccak256(toBytes(key))), RESOLVER_ROLES.SET_TEXT, agent],
    });
    if (!has) missing.push(key);
  }
  if (missing.length === 0) console.log("  ok: all keys delegated");
  else
    await send(
      "delegateTextKeys",
      mainResolver,
      encodeFunctionData({
        abi: ensAbis.resolver,
        functionName: "multicall",
        args: [
          missing.map((key) =>
            encodeFunctionData({
              abi: ensAbis.resolver,
              functionName: "grantSetterRoles",
              args: [
                encodeFunctionData({
                  abi: ensAbis.resolver,
                  functionName: "setText",
                  args: ["0x", key, ""],
                }),
                agent,
              ],
            }),
          ),
        ],
      }),
    );

  // 5. Register hookline.eth with the subregistry and the MAIN resolver.
  step(5, `Register ${PARENT}`);
  if (isAddressEqual(parentOwner, owner.address)) console.log("  ok: already yours");
  else {
    const token = (option("payment") as Address | undefined) ?? ENS.mockUsdc;
    const [base, premium] = await publicClient.readContract({
      address: ENS.ethRegistrar,
      abi: ensAbis.registrar,
      functionName: "getRegisterPrice",
      args: [PARENT_LABEL, REGISTRATION_SECONDS, token],
    });
    const price = base + premium;
    console.log(`  price: ${formatUnits(price, 6)} test USDC for one year`);
    const balance = await publicClient.readContract({
      address: token,
      abi: ensAbis.token,
      functionName: "balanceOf",
      args: [owner.address],
    });
    if (balance < price) {
      if (!isAddressEqual(token, ENS.mockUsdc)) throw new Error("Not enough of the payment token");
      await send(
        "mintTestUsdc",
        token,
        encodeFunctionData({
          abi: ensAbis.token,
          functionName: "mint",
          args: [owner.address, price - balance],
        }),
      );
    }
    const allowance = await publicClient.readContract({
      address: token,
      abi: ensAbis.token,
      functionName: "allowance",
      args: [owner.address, ENS.ethRegistrar],
    });
    if (allowance < price)
      await send(
        "approveRegistrar",
        token,
        encodeFunctionData({
          abi: ensAbis.token,
          functionName: "approve",
          args: [ENS.ethRegistrar, price],
        }),
      );

    const commitArgs = (secret: Hex) =>
      [
        PARENT_LABEL,
        owner.address,
        secret,
        subregistry,
        mainResolver,
        REGISTRATION_SECONDS,
        `0x${"0".repeat(64)}`,
      ] as const;
    if (!record.commitment) {
      const secret = generatePrivateKey(); // 32 random bytes
      const hash = await publicClient.readContract({
        address: ENS.ethRegistrar,
        abi: ensAbis.registrar,
        functionName: "makeCommitment",
        args: commitArgs(secret),
      });
      record.commitment = { secret, hash, at: 0 };
      saveRecord(record);
      await send(
        "commit",
        ENS.ethRegistrar,
        encodeFunctionData({ abi: ensAbis.registrar, functionName: "commit", args: [hash] }),
      );
    }
    const { secret, hash } = record.commitment;
    const committedAt = await publicClient.readContract({
      address: ENS.ethRegistrar,
      abi: ensAbis.registrar,
      functionName: "commitmentAt",
      args: [hash],
    });
    const minAge = await publicClient.readContract({
      address: ENS.ethRegistrar,
      abi: ensAbis.registrar,
      functionName: "MIN_COMMITMENT_AGE",
    });
    const readyAt = Number(committedAt + minAge) + 2;
    if (isFork) {
      await publicClient.request({
        method: "evm_increaseTime" as never,
        params: [Number(minAge) + 5] as never,
      });
      await publicClient.request({ method: "evm_mine" as never, params: [] as never });
    } else {
      for (;;) {
        const now = Number((await publicClient.getBlock()).timestamp);
        if (now >= readyAt) break;
        console.log(`  waiting ${readyAt - now}s for the commitment to mature...`);
        await new Promise((r) => setTimeout(r, Math.min(15, readyAt - now + 1) * 1000));
      }
    }
    await send(
      "register",
      ENS.ethRegistrar,
      encodeFunctionData({
        abi: ensAbis.registrar,
        functionName: "register",
        args: [
          PARENT_LABEL,
          owner.address,
          secret,
          subregistry,
          mainResolver,
          REGISTRATION_SECONDS,
          token,
          `0x${"0".repeat(64)}`,
        ],
      }),
    );
    delete record.commitment;
    saveRecord(record);
  }
  // Public RPCs balance requests across nodes, and one may not have the registration yet: an
  // expiry of 0 would make the subname registration revert (CannotSetPastExpiry). Wait for it.
  let expiry = 0n;
  for (let tries = 0; tries < 20; tries++) {
    expiry = await publicClient.readContract({
      address: ENS.ethRegistry,
      abi: ensAbis.registry,
      functionName: "findExpiry",
      args: [PARENT_LABEL],
    });
    if (expiry > BigInt(Math.floor(Date.now() / 1000))) break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  if (expiry <= BigInt(Math.floor(Date.now() / 1000)))
    throw new Error(`${PARENT} shows no expiry yet; run the setup again in a minute`);
  record.expiry = new Date(Number(expiry) * 1000).toISOString();

  // 6. The banker's own name, owned by the deployer (the agent only edits its delegated texts).
  step(6, `Register ${BANKER}`);
  const bankerOwner = await publicClient.readContract({
    address: subregistry,
    abi: ensAbis.registry,
    functionName: "findOwner",
    args: [BANKER_LABEL],
  });
  if (!isAddressEqual(bankerOwner, zeroAddress)) console.log(`  ok: owner ${bankerOwner}`);
  else
    await send(
      "registerBanker",
      subregistry,
      encodeFunctionData({
        abi: ensAbis.registry,
        functionName: "register",
        args: [BANKER_LABEL, owner.address, zeroAddress, mainResolver, ALL_ROLES, expiry],
      }),
    );
  saveRecord(record);

  await report(publicClient, record, agent, pot);
}

/** What an ENS client sees, through the Universal Resolver. */
async function report(publicClient: PublicClient, record: EnsRecord, agent: Address, pot: Address) {
  step(7, "Resolution check (Universal Resolver)");
  const [parentAddr, bankerAddr, endpoint, context] = await Promise.all([
    publicClient.getEnsAddress({ name: PARENT }).catch(() => null),
    publicClient.getEnsAddress({ name: BANKER }).catch(() => null),
    publicClient.getEnsText({ name: BANKER, key: "agent-endpoint[web]" }).catch(() => null),
    publicClient.getEnsText({ name: BANKER, key: "agent-context" }).catch(() => null),
  ]);
  const ok = (cond: boolean) => (cond ? "ok" : "MISSING");
  console.log(
    `  ${PARENT} -> ${parentAddr ?? "-"} (${ok(!!parentAddr && isAddressEqual(parentAddr, pot))}, expected the pot)`,
  );
  console.log(
    `  ${BANKER} -> ${bankerAddr ?? "-"} (${ok(!!bankerAddr && isAddressEqual(bankerAddr, agent))}, expected the agent)`,
  );
  console.log(`  agent-endpoint[web] = ${endpoint ?? "-"}`);
  console.log(`  agent-context: ${context ? `${context.length} chars` : "-"}`);
  const ready =
    !!parentAddr &&
    isAddressEqual(parentAddr, pot) &&
    !!bankerAddr &&
    isAddressEqual(bankerAddr, agent);
  if (!ready || !record.subregistry) {
    console.log("\nNot ready yet. Run without --check to finish the setup.");
    return;
  }
  console.log(`\nReady. Add to web/.env:`);
  console.log(`  VITE_ENS_PARENT=${PARENT}`);
  console.log(`  VITE_ENS_BANKER=${BANKER}`);
  console.log(`  VITE_ENS_SUBREGISTRY=${record.subregistry}`);
  console.log(`  VITE_ENS_MAIN_RESOLVER=${record.mainResolver}`);
  console.log(`  VITE_ENS_WINNERS_RESOLVER=${record.winnersResolver}`);
}

main().catch((e: unknown) => {
  console.error(`\nSetup stopped: ${describeError(e)}`);
  process.exit(1);
});
