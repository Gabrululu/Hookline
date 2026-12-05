/**
 * Checks that an attempt was paid onchain: the transaction succeeded, it emitted `AttemptPaid` from our pot,
 * and the event's prompt hash is the hash of the prompt the player sent us.
 */
import {
  createPublicClient,
  http,
  isAddressEqual,
  keccak256,
  parseEventLogs,
  toBytes,
  type Hex,
  type Log,
  type TransactionReceipt,
} from "viem";
import { sepolia } from "viem/chains";
import { abis, config } from "@/config/contracts";
import { HttpError, serverVar } from "@/lib/server/runtime.server";

export interface PaidAttempt {
  attemptId: string;
  player: `0x${string}`;
  fee: string;
  blockNumber: string;
}

export const hashPrompt = (prompt: string): Hex => keccak256(toBytes(prompt));

const publicClient = () =>
  createPublicClient({
    chain: sepolia,
    transport: http(serverVar("SEPOLIA_RPC_URL") ?? sepolia.rpcUrls.default.http[0]),
  });

/** Finds the pot's `AttemptPaid` log in a receipt and matches it against the prompt. Pure, for tests. */
export function extractAttempt(
  receipt: { status: TransactionReceipt["status"]; logs: readonly Log[]; blockNumber: bigint },
  potAddress: `0x${string}`,
  prompt: string,
): PaidAttempt {
  if (receipt.status !== "success") throw new HttpError(400, "That transaction reverted");
  const events = parseEventLogs({
    abi: abis.pot,
    eventName: "AttemptPaid",
    logs: [...receipt.logs],
  }).filter((e) => isAddressEqual(e.address, potAddress));
  const [event, ...rest] = events;
  if (!event)
    throw new HttpError(400, "That transaction did not pay for an attempt in the Hookline pot");
  if (rest.length > 0) throw new HttpError(400, "One attempt per transaction");
  const { attemptId, player, promptHash, fee } = event.args;
  if (promptHash.toLowerCase() !== hashPrompt(prompt).toLowerCase())
    throw new HttpError(400, "The prompt does not match the hash paid for onchain");
  return {
    attemptId: attemptId.toString(),
    player,
    fee: fee.toString(),
    blockNumber: receipt.blockNumber.toString(),
  };
}

/** Reads the receipt from Sepolia. 404 while the transaction is not mined yet, so the client can retry. */
export async function verifyAttempt(txHash: Hex, prompt: string): Promise<PaidAttempt> {
  let receipt: TransactionReceipt;
  try {
    receipt = await publicClient().getTransactionReceipt({ hash: txHash });
  } catch (e) {
    if (e instanceof Error && e.name === "TransactionReceiptNotFoundError")
      throw new HttpError(
        404,
        "Transaction not found or not mined yet; try again in a few seconds",
      );
    throw e;
  }
  return extractAttempt(receipt, config.potAddress, prompt);
}

/** ETH held by the pot right now, in wei. */
export async function potBalanceWei(): Promise<string> {
  return (await publicClient().getBalance({ address: config.potAddress })).toString();
}
