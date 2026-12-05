/**
 * One-time (idempotent) setup of Hookline's Bloxchain governed account on Sepolia.
 *
 *   node scripts/bloxchain-setup.ts --check     read-only status, no password needed
 *   node scripts/bloxchain-setup.ts             run the missing steps (asks for the keystore password)
 *
 * Options: --keystore <name> (default hookline-deployer, in ~/.foundry/keystores),
 *          --reviewer <address> (default: the owner wallet).
 * Local fork tests only (scripts/bloxchain-fork-test.ts): --rpc <url>, --pot <address>, --out <file>, and the
 * OWNER_PRIVATE_KEY environment variable in place of the keystore. Never use those against Sepolia itself.
 * Reads BANKER_AGENT_PRIVATE_KEY (and optional SEPOLIA_RPC_URL) from web/.dev.vars.
 *
 * Steps, each skipped when already done:
 *   1. Fund the banker agent wallet with a little Sepolia ETH for gas (from the owner).
 *   2. Mint a BasicAccount through the official BasicFactory: owner + recovery = owner wallet,
 *      broadcaster = banker agent, 1-day time lock.
 *   3. Guard batch: register `release(uint256,uint256,address[])`, whitelist the Hookline pot for it.
 *   4. Role batch: HOOKLINE_BANKER (agent) and HOOKLINE_REVIEWER (reviewer) with their grants.
 *   5. Point the pot's governor at the account.
 *   6. Probe the release flow with flowReadiness and write contracts/deployments/bloxchain-sepolia.json.
 * The owner key is decrypted in memory only; it is never printed or written.
 */
import { createDecipheriv, scryptSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  decodeFunctionResult,
  encodeFunctionData,
  formatEther,
  getAddress,
  http,
  isAddress,
  keccak256,
  parseEther,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import official from "@bloxchain/contracts/official-deployed-addresses.json" with { type: "json" };
import {
  BasicFactory,
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GUARD_CONTROLLER_OPERATION_TYPES,
  GuardConfigActionType,
  GuardController,
  MetaTransactionSigner,
  RUNTIME_RBAC_FUNCTION_SELECTORS as RB,
  RUNTIME_RBAC_OPERATION_TYPES,
  RoleConfigActionType,
  RuntimeRBAC,
  TxAction,
  assertInnerSuccess,
  assertNetworkIsOfficial,
  assertOwnedAccount,
  basicFactorySendGasLimit,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  flowReadiness,
  formatFlowReadiness,
  getOfficialAddress,
  getOfficialBasicMint,
  guardConfigBatchExecutionParams,
  metaTxDeadlineFor,
  resolveHandlerForSelectors,
  resolveOfficialNetwork,
  roleConfigBatchExecutionParams,
} from "@bloxchain/sdk";
import {
  BANKER_ROLE,
  BANKER_ROLE_NAME,
  RELEASE_OPERATION_NAME,
  RELEASE_SELECTOR,
  RELEASE_SIGNATURE,
  REVIEWER_ROLE,
  REVIEWER_ROLE_NAME,
  OUTER_GAS,
  TIMELOCK_SECONDS,
} from "../src/lib/bloxchain/policy.ts";

const here = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(here, "..");
const DEPLOYMENTS = resolve(WEB, "../contracts/deployments");
const OUT_FILE = (() => {
  const i = process.argv.indexOf("--out");
  return i >= 0 && process.argv[i + 1]
    ? resolve(process.argv[i + 1] as string)
    : join(DEPLOYMENTS, "bloxchain-sepolia.json");
})();
const CLONE_BLOX_ABI = [
  {
    type: "function",
    name: "cloneBlox",
    stateMutability: "nonpayable",
    inputs: [
      { name: "initialOwner", type: "address" },
      { name: "broadcaster", type: "address" },
      { name: "recovery", type: "address" },
      { name: "timeLockPeriodSec", type: "uint256" },
    ],
    outputs: [{ name: "cloneAddress", type: "address" }],
  },
] as const;
const AGENT_MIN_BALANCE = parseEther("0.005");
const AGENT_TOP_UP = parseEther("0.01");

const potAbi = [
  {
    type: "function",
    name: "governor",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "address" }],
  },
  {
    type: "function",
    name: "owner",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "address" }],
  },
  {
    type: "function",
    name: "setGovernor",
    stateMutability: "nonpayable",
    inputs: [{ name: "g", type: "address" }],
    outputs: [],
  },
] as const;

// ---------------------------------------------------------------------------- inputs

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const CHECK_ONLY = flag("check");

function readDevVars(): Record<string, string> {
  const file = join(WEB, ".dev.vars");
  if (!existsSync(file)) return {};
  const vars: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m?.[1] && m[2] !== undefined) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return vars;
}

function readEnvFile(): Record<string, string> {
  const vars: Record<string, string> = {};
  const file = join(WEB, ".env");
  if (!existsSync(file)) return vars;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m?.[1] && m[2] !== undefined) vars[m[1]] = m[2];
  }
  return vars;
}

function promptHidden(question: string): Promise<string> {
  return new Promise((resolvePrompt) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let value = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", onData);
          process.stdout.write("\n");
          resolvePrompt(value);
          return;
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    stdin.setRawMode?.(true);
    stdin.setEncoding("utf8");
    stdin.resume();
    stdin.on("data", onData);
  });
}

/** Decrypts a Foundry (Web3 Secret Storage v3, scrypt) keystore. */
function decryptKeystore(path: string, password: string): Hex {
  const ks = JSON.parse(readFileSync(path, "utf8")) as {
    crypto: {
      cipher: string;
      ciphertext: string;
      cipherparams: { iv: string };
      kdf: string;
      kdfparams: { dklen: number; n: number; r: number; p: number; salt: string };
      mac: string;
    };
  };
  const c = ks.crypto;
  if (c.kdf !== "scrypt" || c.cipher !== "aes-128-ctr")
    throw new Error(`Unsupported keystore (${c.kdf}/${c.cipher})`);
  const { dklen, n, r, p, salt } = c.kdfparams;
  const derived = scryptSync(Buffer.from(password, "utf8"), Buffer.from(salt, "hex"), dklen, {
    N: n,
    r,
    p,
    maxmem: 512 * 1024 * 1024,
  });
  const ciphertext = Buffer.from(c.ciphertext, "hex");
  const mac = keccak256(Buffer.concat([derived.subarray(16, 32), ciphertext]));
  if (mac.slice(2).toLowerCase() !== c.mac.toLowerCase())
    throw new Error("Wrong keystore password");
  const decipher = createDecipheriv(
    "aes-128-ctr",
    derived.subarray(0, 16),
    Buffer.from(c.cipherparams.iv, "hex"),
  );
  return `0x${Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("hex")}`;
}

// ---------------------------------------------------------------------------- helpers

const bitmap = (actions: number[]) => actions.reduce((b, a) => b | (1 << a), 0);
const lower = (xs: readonly string[]) => xs.map((x) => x.toLowerCase());
const step = (n: number, text: string) => console.log(`\n[${n}] ${text}`);
const tx = (hash: string) => `https://sepolia.etherscan.io/tx/${hash}`;

interface Record_ {
  chainId: number;
  account?: Address;
  factory?: Address;
  owner?: Address;
  broadcaster?: Address;
  recovery?: Address;
  reviewer?: Address;
  pot?: Address;
  timeLockSeconds?: string;
  roles?: Record<string, Hex>;
  release?: { signature: string; selector: Hex; operationName: string };
  transactions: Record<string, string>;
  updatedAt?: string;
}

function loadRecord(): Record_ {
  if (!existsSync(OUT_FILE)) return { chainId: sepolia.id, transactions: {} };
  return JSON.parse(readFileSync(OUT_FILE, "utf8")) as Record_;
}
function saveRecord(record: Record_) {
  record.updatedAt = new Date().toISOString();
  writeFileSync(OUT_FILE, `${JSON.stringify(record, null, 2)}\n`);
}

// ---------------------------------------------------------------------------- main

async function main() {
  const devVars = readDevVars();
  const env = readEnvFile();
  const rpcUrl =
    option("rpc") ?? (devVars["SEPOLIA_RPC_URL"] || "https://ethereum-sepolia-rpc.publicnode.com");
  const pot = getAddress(option("pot") ?? env["VITE_POT_ADDRESS"] ?? "");
  const publicClient = createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl),
  }) as PublicClient;

  const network = resolveOfficialNetwork(official as never, sepolia.id);
  assertNetworkIsOfficial(network);
  const { factory } = getOfficialBasicMint(network);
  const gcDefinitions = getOfficialAddress(network, "GuardControllerDefinitions");
  const rbDefinitions = getOfficialAddress(network, "RuntimeRBACDefinitions");

  const agentKey = (process.env["BANKER_AGENT_PRIVATE_KEY"] ??
    devVars["BANKER_AGENT_PRIVATE_KEY"]) as Hex | undefined;
  const hasAgent = !!agentKey && /^0x[0-9a-fA-F]{64}$/.test(agentKey);
  if (!hasAgent && !CHECK_ONLY)
    throw new Error(
      "Set BANKER_AGENT_PRIVATE_KEY in web/.dev.vars (a new wallet: `cast wallet new`).",
    );
  const agent = hasAgent ? privateKeyToAccount(agentKey) : null;
  const potOwner = await publicClient.readContract({
    address: pot,
    abi: potAbi,
    functionName: "owner",
  });
  const reviewerArg = option("reviewer");
  if (reviewerArg && !isAddress(reviewerArg)) throw new Error("--reviewer must be an address");

  const record = loadRecord();
  console.log("Hookline Bloxchain setup (Sepolia)");
  console.log(`  RPC            ${new URL(rpcUrl).host}`);
  console.log(`  BasicFactory   ${factory}`);
  console.log(`  pot            ${pot} (owner ${potOwner})`);
  console.log(
    agent
      ? `  banker agent   ${agent.address} (${formatEther(await publicClient.getBalance({ address: agent.address }))} ETH)`
      : "  banker agent   BANKER_AGENT_PRIVATE_KEY not set in web/.dev.vars",
  );
  console.log(`  account        ${record.account ?? "not minted yet"}`);

  if (CHECK_ONLY || !agent) return report(publicClient, record, pot, potOwner);

  // The owner is the wallet that deployed the pot (it alone can call setGovernor).
  const keystoreName = option("keystore") ?? "hookline-deployer";
  const keystorePath = join(homedir(), ".foundry", "keystores", keystoreName);
  const forkOwnerKey = process.env["OWNER_PRIVATE_KEY"] as Hex | undefined;
  if (forkOwnerKey && !option("rpc"))
    throw new Error("OWNER_PRIVATE_KEY is for local fork tests only (with --rpc)");
  if (!forkOwnerKey && !existsSync(keystorePath))
    throw new Error(`Keystore not found: ${keystorePath}`);
  const ownerKey =
    forkOwnerKey ??
    decryptKeystore(keystorePath, await promptHidden(`Password for keystore "${keystoreName}": `));
  const owner = privateKeyToAccount(ownerKey);
  if (owner.address.toLowerCase() !== potOwner.toLowerCase())
    throw new Error(`Keystore wallet ${owner.address} is not the pot owner ${potOwner}`);
  const reviewer = getAddress(reviewerArg ?? owner.address);
  const ownerWallet = createWalletClient({
    account: owner,
    chain: sepolia,
    transport: http(rpcUrl),
  });
  const agentWallet = createWalletClient({
    account: agent,
    chain: sepolia,
    transport: http(rpcUrl),
  });
  console.log(
    `  owner          ${owner.address} (${formatEther(await publicClient.getBalance({ address: owner.address }))} ETH)`,
  );
  console.log(`  reviewer       ${reviewer}`);

  // 1. Gas for the banker agent.
  step(1, "Banker agent gas");
  const agentBalance = await publicClient.getBalance({ address: agent.address });
  if (agentBalance >= AGENT_MIN_BALANCE) console.log(`  ok: ${formatEther(agentBalance)} ETH`);
  else {
    const hash = await ownerWallet.sendTransaction({ to: agent.address, value: AGENT_TOP_UP });
    await publicClient.waitForTransactionReceipt({ hash });
    record.transactions["fundAgent"] = hash;
    console.log(`  sent ${formatEther(AGENT_TOP_UP)} ETH: ${tx(hash)}`);
  }

  // 2. The account.
  step(2, "Governed account (BasicFactory -> BasicAccount)");
  if (record.account) {
    await assertOwnedAccount(publicClient, record.account, owner.address);
    console.log(`  ok: ${record.account}`);
  } else {
    const basicFactory = new BasicFactory(
      publicClient,
      ownerWallet,
      factory,
      sepolia,
      basicFactorySendGasLimit(network),
    );
    // Not `basicFactory.cloneBlox`: it simulates with the explicit send limit (100M on Sepolia), and
    // public RPCs clamp eth_call gas below the ~77M the mint uses, so the simulation fails although
    // the transaction itself fits Sepolia's 200M block. Simulate without a limit, then send with it.
    const data = encodeFunctionData({
      abi: CLONE_BLOX_ABI,
      functionName: "cloneBlox",
      args: [owner.address, agent.address, owner.address, TIMELOCK_SECONDS],
    });
    const simulated = await publicClient.call({ account: owner.address, to: factory, data });
    if (!simulated.data) throw new Error("Mint simulation returned no clone address");
    const predicted = decodeFunctionResult({
      abi: CLONE_BLOX_ABI,
      functionName: "cloneBlox",
      data: simulated.data,
    });
    console.log(`  simulation ok, expected account ${predicted}`);
    const hash = await ownerWallet.sendTransaction({
      to: factory,
      data,
      gas: basicFactorySendGasLimit(network),
    });
    console.log(`  mint sent: ${tx(hash)}`);
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 300_000 });
    const account = basicFactory.cloneAddressFromReceipt(receipt);
    const result = { hash };
    if (receipt.status !== "success" || !account)
      throw new Error("Mint failed: no BloxCloned event in the receipt");
    Object.assign(record, {
      account,
      factory,
      owner: owner.address,
      broadcaster: agent.address,
      recovery: owner.address,
      pot,
      timeLockSeconds: TIMELOCK_SECONDS.toString(),
    });
    record.transactions["mint"] = result.hash;
    saveRecord(record);
    console.log(`  minted: ${account}`);
  }
  const account = record.account as Address;
  record.reviewer = reviewer;

  const ownerGc = new GuardController(publicClient, ownerWallet, account, sepolia, owner.address);
  const agentGc = new GuardController(publicClient, agentWallet, account, sepolia, agent.address);
  const agentRbac = new RuntimeRBAC(publicClient, agentWallet, account, sepolia, agent.address);
  const signer = new MetaTransactionSigner(publicClient, ownerWallet, account, sepolia);

  /** Owner signs a config batch (request-and-approve meta-tx); the agent broadcasts it. */
  async function configBatch(kind: "guard" | "role", executionParams: Hex, label: string) {
    const guard = kind === "guard";
    const metaTxParams = await ownerGc.createMetaTxParams(
      account,
      (guard ? GC.GUARD_CONFIG_BATCH_META_SELECTOR : RB.ROLE_CONFIG_BATCH_META_SELECTOR) as Hex,
      TxAction.SIGN_META_REQUEST_AND_APPROVE,
      await metaTxDeadlineFor(publicClient, 3600),
      0n,
      owner.address,
    );
    const unsigned = await signer.createUnsignedMetaTransactionForNew(
      {
        requester: owner.address,
        target: account,
        value: 0n,
        gasLimit: guard ? 10_000_000n : 14_000_000n, // inner gas: each grant costs ~0.6M on Amsterdam; 0 (contract default) is too little
        operationType: guard
          ? GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH
          : RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH,
        executionSelector: (guard
          ? GC.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR
          : RB.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR) as Hex,
        executionParams,
      },
      metaTxParams,
    );
    const signed = await signer.signMetaTransaction(unsigned, owner.address, ownerKey);
    const result = guard
      ? await agentGc.guardConfigBatchRequestAndApprove(signed, {
          from: agent.address,
          gas: OUTER_GAS.configBatch,
        })
      : await agentRbac.roleConfigBatchRequestAndApprove(signed, {
          from: agent.address,
          gas: OUTER_GAS.configBatch,
        });
    console.log(`  ${label} sent: ${tx(result.hash)}`);
    const receipt = await result.wait();
    if (receipt.status !== "success") throw new Error(`${label}: transaction reverted`);
    assertInnerSuccess(receipt, { address: account });
    record.transactions[label] = result.hash;
    saveRecord(record);
  }

  // 3. Guard: register release() and whitelist the pot.
  step(3, `Guard: ${RELEASE_SIGNATURE} on the pot`);
  const registered = lower(await ownerGc.getSupportedFunctions(owner.address)).includes(
    RELEASE_SELECTOR.toLowerCase(),
  );
  const targets = registered
    ? lower(await ownerGc.getFunctionWhitelistTargets(RELEASE_SELECTOR, owner.address))
    : [];
  const guardActions = [];
  if (!registered)
    guardActions.push({
      actionType: GuardConfigActionType.REGISTER_FUNCTION,
      data: encodeRegisterFunction(
        publicClient,
        gcDefinitions,
        RELEASE_SIGNATURE,
        RELEASE_OPERATION_NAME,
        [
          TxAction.EXECUTE_TIME_DELAY_REQUEST,
          TxAction.EXECUTE_TIME_DELAY_APPROVE,
          TxAction.EXECUTE_TIME_DELAY_CANCEL,
          TxAction.SIGN_META_APPROVE,
          TxAction.SIGN_META_CANCEL,
          TxAction.EXECUTE_META_APPROVE,
          TxAction.EXECUTE_META_CANCEL,
        ],
      ),
    });
  if (!targets.includes(pot.toLowerCase()))
    guardActions.push({
      actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
      data: encodeAddTargetToWhitelist(publicClient, gcDefinitions, RELEASE_SELECTOR, pot),
    });
  if (guardActions.length === 0) console.log("  ok: registered and whitelisted");
  else
    await configBatch(
      "guard",
      guardConfigBatchExecutionParams(publicClient, gcDefinitions, guardActions),
      "guardBatch",
    );

  // 4. Roles and grants.
  step(4, `Roles: ${BANKER_ROLE_NAME} (agent), ${REVIEWER_ROLE_NAME} (reviewer)`);
  const roles = lower(await ownerGc.getSupportedRoles(owner.address));
  const grant = async (role: Hex, selector: Hex, actions: number[]) => ({
    actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
    data: encodeAddFunctionToRole(publicClient, rbDefinitions, role, {
      functionSelector: selector,
      grantedActionsBitmap: bitmap(actions),
      handlerForSelectors: await resolveHandlerForSelectors(ownerGc, selector),
    }),
  });
  const roleActions = [];
  if (!roles.includes(BANKER_ROLE.toLowerCase()))
    roleActions.push(
      {
        actionType: RoleConfigActionType.CREATE_ROLE,
        data: encodeCreateRole(publicClient, rbDefinitions, BANKER_ROLE_NAME, 1n),
      },
      {
        actionType: RoleConfigActionType.ADD_WALLET,
        data: encodeAddWallet(publicClient, rbDefinitions, BANKER_ROLE, agent.address),
      },
      await grant(BANKER_ROLE, RELEASE_SELECTOR, [
        TxAction.EXECUTE_TIME_DELAY_REQUEST,
        TxAction.EXECUTE_META_APPROVE,
        TxAction.EXECUTE_META_CANCEL,
      ]),
      await grant(BANKER_ROLE, GC.EXECUTE_WITH_TIMELOCK_SELECTOR as Hex, [
        TxAction.EXECUTE_TIME_DELAY_REQUEST,
      ]),
      await grant(BANKER_ROLE, GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR as Hex, [
        TxAction.EXECUTE_META_APPROVE,
      ]),
      await grant(BANKER_ROLE, GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR as Hex, [
        TxAction.EXECUTE_META_CANCEL,
      ]),
    );
  if (!roles.includes(REVIEWER_ROLE.toLowerCase()))
    roleActions.push(
      {
        actionType: RoleConfigActionType.CREATE_ROLE,
        data: encodeCreateRole(publicClient, rbDefinitions, REVIEWER_ROLE_NAME, 1n),
      },
      {
        actionType: RoleConfigActionType.ADD_WALLET,
        data: encodeAddWallet(publicClient, rbDefinitions, REVIEWER_ROLE, reviewer),
      },
      await grant(REVIEWER_ROLE, RELEASE_SELECTOR, [
        TxAction.SIGN_META_APPROVE,
        TxAction.SIGN_META_CANCEL,
      ]),
      await grant(REVIEWER_ROLE, GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR as Hex, [
        TxAction.SIGN_META_APPROVE,
      ]),
      await grant(REVIEWER_ROLE, GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR as Hex, [
        TxAction.SIGN_META_CANCEL,
      ]),
    );
  if (roleActions.length === 0) console.log("  ok: both roles exist (grants checked in step 6)");
  else
    await configBatch(
      "role",
      roleConfigBatchExecutionParams(publicClient, rbDefinitions, roleActions),
      "roleBatch",
    );
  record.roles = { [BANKER_ROLE_NAME]: BANKER_ROLE, [REVIEWER_ROLE_NAME]: REVIEWER_ROLE };
  record.release = {
    signature: RELEASE_SIGNATURE,
    selector: RELEASE_SELECTOR,
    operationName: RELEASE_OPERATION_NAME,
  };

  // 5. Pot governor.
  step(5, "Pot governor");
  const governor = await publicClient.readContract({
    address: pot,
    abi: potAbi,
    functionName: "governor",
  });
  if (governor.toLowerCase() === account.toLowerCase()) console.log(`  ok: ${account}`);
  else {
    const hash = await ownerWallet.writeContract({
      address: pot,
      abi: potAbi,
      functionName: "setGovernor",
      args: [account],
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error("setGovernor reverted");
    record.transactions["setGovernor"] = hash;
    console.log(`  set: ${tx(hash)}`);
  }
  saveRecord(record);

  // 6. Probe.
  await report(publicClient, record, pot, potOwner);
}

async function report(
  publicClient: PublicClient,
  record: Record_,
  pot: Address,
  potOwner: Address,
) {
  step(6, "Release flow readiness");
  if (!record.account) {
    console.log("  no account yet");
    return;
  }
  const reader = new GuardController(publicClient, undefined, record.account, sepolia, potOwner);
  const readiness = await flowReadiness(reader, {
    selector: RELEASE_SELECTOR,
    targets: [pot],
    roles: [
      {
        role: BANKER_ROLE,
        actions: [
          TxAction.EXECUTE_TIME_DELAY_REQUEST,
          TxAction.EXECUTE_META_APPROVE,
          TxAction.EXECUTE_META_CANCEL,
        ],
      },
      { role: REVIEWER_ROLE, actions: [TxAction.SIGN_META_APPROVE, TxAction.SIGN_META_CANCEL] },
    ],
  });
  console.log(formatFlowReadiness(readiness).replace(/^/gm, "  "));
  const governor = await publicClient.readContract({
    address: pot,
    abi: potAbi,
    functionName: "governor",
  });
  console.log(
    `  pot governor: ${governor}${governor.toLowerCase() === record.account.toLowerCase() ? " (the account)" : " (NOT the account)"}`,
  );
  if (readiness.open && governor.toLowerCase() === record.account.toLowerCase()) {
    console.log("\nReady. Add to web/.env:");
    console.log(`  VITE_BLOXCHAIN_ACCOUNT=${record.account}`);
    if (record.reviewer) console.log(`  VITE_REVIEWER_ADDRESS=${record.reviewer}`);
  }
}

/** One readable line for viem errors and the plain objects the Bloxchain SDK throws. */
function describeError(e: unknown): string {
  if (e && typeof e === "object") {
    const o = e as {
      shortMessage?: unknown;
      message?: unknown;
      details?: unknown;
      cause?: unknown;
    };
    const head =
      typeof o.shortMessage === "string"
        ? o.shortMessage
        : typeof o.message === "string"
          ? o.message
          : "";
    const details = typeof o.details === "string" ? ` (${o.details})` : "";
    if (head) return `${head.split("\n")[0]}${details}`;
    if (o.cause) return describeError(o.cause);
    return JSON.stringify(e, (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v)).slice(
      0,
      500,
    );
  }
  return String(e);
}

main().catch((e: unknown) => {
  console.error(`\nSetup stopped: ${describeError(e)}`);
  process.exit(1);
});
