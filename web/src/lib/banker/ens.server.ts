/**
 * The Worker's side of Hookline's ENSv2 names (layout and rights: src/lib/ens/policy.ts).
 *
 *   POST /api/ens/claim   a winner signs a claim; the banker agent registers <label>.hookline.eth to them
 *   GET  /api/ens/name    the name a wallet claimed here (the client then checks it resolves on chain)
 *   noteStatus            the agent keeps its delegated records on vaultmore.hookline.eth current
 *
 * Needs BANKER_AGENT_PRIVATE_KEY and the VITE_ENS_* addresses. Without them names are off and the rest works.
 */
import { waitUntil } from "cloudflare:workers";
import {
  formatEther,
  isAddress,
  isAddressEqual,
  isHex,
  verifyMessage,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { config } from "@/config/contracts";
import { checkLabel, createEnsAgent, type EnsAgent } from "@/lib/ens/agent";
import { claimMessage } from "@/lib/ens/claim";
import type { AgentTextKey } from "@/lib/ens/policy";
import {
  HttpError,
  bankerKv,
  handle,
  rateLimit,
  readJson,
  serverVar,
} from "@/lib/server/runtime.server";
import type { PayoutRecord } from "./store.server";

let cached: EnsAgent | null | undefined;

export function ensAgent(): EnsAgent | null {
  if (cached !== undefined) return cached;
  const key = serverVar("BANKER_AGENT_PRIVATE_KEY");
  const configured = [
    config.ensSubregistry,
    config.ensMainResolver,
    config.ensWinnersResolver,
  ].every((a) => !isAddressEqual(a, zeroAddress));
  cached =
    key && /^0x[0-9a-fA-F]{64}$/.test(key) && configured
      ? createEnsAgent({
          rpcUrl: serverVar("SEPOLIA_RPC_URL") ?? config.rpcUrl,
          agentKey: key as Hex,
          parent: config.ensParent,
          subregistry: config.ensSubregistry,
          mainResolver: config.ensMainResolver,
          winnersResolver: config.ensWinnersResolver,
        })
      : null;
  return cached;
}

/** Test hook: forget the cached agent (env changes between tests). */
export const resetEnsAgent = () => {
  cached = undefined;
};

const winnerKey = (address: string) => `winner:${address.toLowerCase()}`;
const nameKey = (address: string) => `ens:${address.toLowerCase()}`;

export interface NameRecord {
  name: string;
  label: string;
  address: Address;
  attemptId: string;
  registerHash: Hex;
  recordsHash: Hex;
  at: number;
}

/** Updates the agent's delegated records in the background; failures are logged, never surfaced. */
function noteStatus(updates: Partial<Record<AgentTextKey, string>>) {
  const agent = ensAgent();
  if (!agent) return;
  waitUntil(
    (async () => {
      for (const [key, value] of Object.entries(updates) as [AgentTextKey, string][]) {
        try {
          await agent.setAgentText(key, value);
        } catch (e) {
          console.error(`ENS ${key} update failed`, e);
        }
      }
    })(),
  );
}

const ethText = (wei: string | bigint) => `${Number(formatEther(BigInt(wei))).toFixed(4)} ETH`;

/** Called when a payout changes state: records winners and keeps the banker's ENS status current. */
export async function onPayoutChanged(payout: PayoutRecord, potWei?: string) {
  if (payout.status === "released") {
    await bankerKv().put(winnerKey(payout.winner), payout.id);
    noteStatus({ "hookline.status": "open", "hookline.pot": ethText(potWei ?? "0") });
  } else if (payout.status === "pending_review") {
    noteStatus({
      "hookline.status": `payout of ${ethText(payout.potWeiAtWin)} under review`,
      "hookline.pot": ethText(potWei ?? payout.potWeiAtWin),
    });
  } else {
    noteStatus({ "hookline.status": "open" });
  }
}

export function parseClaimBody(body: Record<string, unknown>) {
  const { address, label, signature } = body;
  if (typeof address !== "string" || !isAddress(address, { strict: false }))
    throw new HttpError(400, "address must be an address");
  if (typeof label !== "string") throw new HttpError(400, "label is required");
  const problem = checkLabel(label);
  if (problem) throw new HttpError(400, problem);
  if (typeof signature !== "string" || !isHex(signature))
    throw new HttpError(400, "signature must be hex");
  return { address: address as Address, label, signature };
}

export const handleClaimPost = (request: Request) =>
  handle(async () => {
    await rateLimit(request, "ens-claim");
    const { address, label, signature } = parseClaimBody(await readJson(request));
    const signed = await verifyMessage({
      address,
      message: claimMessage(label, config.ensParent, address),
      signature,
    });
    if (!signed) throw new HttpError(403, "Sign the claim with the winning wallet");

    const kv = bankerKv();
    const attemptId = await kv.get(winnerKey(address));
    if (!attemptId)
      throw new HttpError(403, "Only wallets whose payout was released can claim a name");
    const existing = await kv.get<NameRecord>(nameKey(address), "json");
    if (existing) throw new HttpError(409, `This wallet already claimed ${existing.name}`);

    const agent = ensAgent();
    if (!agent) throw new HttpError(503, "ENS names are not configured on this server");
    if (await agent.ownerOf(label))
      throw new HttpError(409, `${label}.${config.ensParent} is already taken`);

    let claimed: Awaited<ReturnType<EnsAgent["claimWinnerName"]>>;
    try {
      claimed = await agent.claimWinnerName({ label, winner: address, attemptId });
    } catch (e) {
      throw new HttpError(422, e instanceof Error ? e.message : "The name could not be registered");
    }
    const record: NameRecord = { ...claimed, label, address, attemptId, at: Date.now() };
    await kv.put(nameKey(address), JSON.stringify(record));
    noteStatus({ "hookline.last-winner": record.name });
    return { name: record };
  });

export const handleNameGet = (request: Request) =>
  handle(async () => {
    await rateLimit(request, "banker-read");
    const address = new URL(request.url).searchParams.get("address") ?? "";
    if (!isAddress(address, { strict: false }))
      throw new HttpError(400, "address must be an address");
    return { name: await bankerKv().get<NameRecord>(nameKey(address), "json") };
  });
