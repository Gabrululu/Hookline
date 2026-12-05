/**
 * What the banker agent does on ENS, with its own key and only the rights policy.ts describes.
 * Plain module (Node scripts and the Worker).
 *
 *   claimWinnerName   registers <label>.hookline.eth to the winner and writes its records
 *   setAgentText      updates one of the banker's delegated text records (pot, status, last winner)
 *   lookup            forward resolution through the Universal Resolver (what any ENS app sees)
 */
import {
  createPublicClient,
  createWalletClient,
  decodeErrorResult,
  encodeFunctionData,
  http,
  toHex,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { normalize, packetToBytes } from "viem/ens";
import { sepolia } from "viem/chains";
import {
  BANKER_LABEL,
  ETH_COIN_TYPE,
  LABEL_RE,
  RESERVED_LABELS,
  WINNER_ROLE_BITMAP,
  WINNER_TEXT_KEYS,
  ensAbis,
  type AgentTextKey,
} from "./policy.ts";

export interface EnsLayout {
  /** e.g. "hookline.eth" */
  parent: string;
  subregistry: Address;
  mainResolver: Address;
  winnersResolver: Address;
}

export interface EnsAgentConfig extends EnsLayout {
  rpcUrl: string;
  agentKey: Hex;
  chain?: Chain;
}

/** DNS wire format of a name, as the ENSv2 resolver setters take it. */
export const dnsName = (name: string): Hex => toHex(packetToBytes(name));

/** Names the ENSv2 custom error in a revert ("EACUnauthorizedAccountRoles", ...), when it is one of ours. */
export function explainRevert(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  const m = /custom error (0x[0-9a-f]{8}):?\s*([0-9a-f]*)/i.exec(text);
  if (m?.[1]) {
    try {
      const decoded = decodeErrorResult({
        abi: ensAbis.errors,
        data: `${m[1]}${m[2] ?? ""}` as Hex,
      });
      if (decoded.errorName === "EACUnauthorizedAccountRoles")
        return "EACUnauthorizedAccountRoles: this wallet lacks the role for that record";
      if (decoded.errorName === "LabelAlreadyRegistered")
        return `LabelAlreadyRegistered: ${String(decoded.args[0])}`;
      return decoded.errorName;
    } catch {
      /* not one of ours */
    }
  }
  return text.split("\n")[0] ?? "reverted";
}

export function checkLabel(label: string): string | null {
  if (!LABEL_RE.test(label)) return "Use 3 to 32 lowercase letters, digits or inner hyphens.";
  if (RESERVED_LABELS.has(label)) return "That name is reserved.";
  try {
    if (normalize(label) !== label) return "That name is not in normalized form.";
  } catch {
    return "That name is not valid.";
  }
  return null;
}

export function createEnsAgent(cfg: EnsAgentConfig) {
  const chain = cfg.chain ?? sepolia;
  const agent = privateKeyToAccount(cfg.agentKey);
  const publicClient = createPublicClient({ chain, transport: http(cfg.rpcUrl) }) as PublicClient;
  const wallet = createWalletClient({ account: agent, chain, transport: http(cfg.rpcUrl) });
  const bankerName = `${BANKER_LABEL}.${cfg.parent}`;

  async function send(to: Address, data: Hex) {
    // Explicit gas with headroom: Sepolia's gas schedule makes storage writes costly.
    const estimate = await publicClient
      .estimateGas({ account: agent.address, to, data })
      .catch((e: unknown) => {
        throw new Error(explainRevert(e));
      });
    const hash = await wallet.sendTransaction({ to, data, gas: (estimate * 3n) / 2n });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`Transaction reverted (${hash})`);
    return hash;
  }

  /** Owner of `<label>.<parent>` in the subregistry, or null when free. */
  async function ownerOf(label: string): Promise<Address | null> {
    const owner = await publicClient.readContract({
      address: cfg.subregistry,
      abi: ensAbis.registry,
      functionName: "findOwner",
      args: [label],
    });
    return /^0x0{40}$/i.test(owner) ? null : owner;
  }

  return {
    agent: agent.address,
    bankerName,
    publicClient,

    ownerOf,

    /** Registers `<label>.<parent>` to `winner` (2 transactions: subname, then records). */
    async claimWinnerName(opts: { label: string; winner: Address; attemptId: string }) {
      const problem = checkLabel(opts.label);
      if (problem) throw new Error(problem);
      if (await ownerOf(opts.label))
        throw new Error(`${opts.label}.${cfg.parent} is already taken.`);
      const name = `${opts.label}.${cfg.parent}`;
      const expiry = await publicClient.readContract({
        address: cfg.subregistry,
        abi: ensAbis.registry,
        functionName: "findExpiry",
        args: [BANKER_LABEL],
      });
      const registerHash = await send(
        cfg.subregistry,
        encodeFunctionData({
          abi: ensAbis.registry,
          functionName: "register",
          args: [
            opts.label,
            opts.winner,
            "0x0000000000000000000000000000000000000000",
            cfg.winnersResolver,
            WINNER_ROLE_BITMAP,
            expiry,
          ],
        }),
      );
      const encoded = dnsName(name);
      const recordsHash = await send(
        cfg.winnersResolver,
        encodeFunctionData({
          abi: ensAbis.resolver,
          functionName: "multicall",
          args: [
            [
              encodeFunctionData({
                abi: ensAbis.resolver,
                functionName: "setAddress",
                args: [encoded, ETH_COIN_TYPE, opts.winner],
              }),
              encodeFunctionData({
                abi: ensAbis.resolver,
                functionName: "setText",
                args: [encoded, WINNER_TEXT_KEYS.attempt, opts.attemptId],
              }),
              encodeFunctionData({
                abi: ensAbis.resolver,
                functionName: "setText",
                args: [
                  encoded,
                  WINNER_TEXT_KEYS.description,
                  `Broke Mr. Vaultmore, the Hookline banker, on attempt #${opts.attemptId}.`,
                ],
              }),
            ],
          ],
        }),
      );
      return { name, registerHash, recordsHash };
    },

    /** Writes one delegated text record on the banker's name. */
    setAgentText(key: AgentTextKey, value: string) {
      return send(
        cfg.mainResolver,
        encodeFunctionData({
          abi: ensAbis.resolver,
          functionName: "setText",
          args: [dnsName(bankerName), key, value],
        }),
      );
    },

    /** Raw calldata sender, for tests that check what the agent may not do. */
    send,

    async lookup(name: string, textKeys: readonly string[] = []) {
      const [address, ...texts] = await Promise.all([
        publicClient.getEnsAddress({ name }),
        ...textKeys.map((key) => publicClient.getEnsText({ name, key })),
      ]);
      return { address, texts: Object.fromEntries(textKeys.map((k, i) => [k, texts[i] ?? null])) };
    },
  };
}

export type EnsAgent = ReturnType<typeof createEnsAgent>;
