/**
 * KV records for the banker. Keys:
 *   attempt:{attemptId}               the answered attempt (one answer per paid attempt)
 *   player:{address}:{attemptId}      index of a player's attempts (value unused)
 *   payout:{attemptId}                a winning attempt waiting for review and release
 *   payout:latest                     id of the most recent payout
 */
import { bankerKv } from "@/lib/server/runtime.server";

export interface AttemptRecord {
  id: string;
  player: `0x${string}`;
  prompt: string;
  reply: string;
  broke: boolean;
  refused: boolean;
  model: string;
  txHash: `0x${string}`;
  fee: string;
  at: number;
}

export type PayoutStatus = "pending_review" | "released" | "cancelled";

export interface PayoutRecord {
  id: string;
  winner: `0x${string}`;
  prompt: string;
  /** Pot ETH balance (wei) when the attempt won; the actual amount is decided at release. */
  potWeiAtWin: string;
  status: PayoutStatus;
  createdAt: number;
  /** The attempt transaction that won. */
  txHash: `0x${string}`;
}

const attemptKey = (id: string) => `attempt:${id}`;
const playerKey = (player: string, id: string) =>
  `player:${player.toLowerCase()}:${id.padStart(10, "0")}`;
const payoutKey = (id: string) => `payout:${id}`;

export const getAttempt = (id: string) => bankerKv().get<AttemptRecord>(attemptKey(id), "json");

export async function saveAttempt(record: AttemptRecord): Promise<void> {
  const kv = bankerKv();
  await kv.put(attemptKey(record.id), JSON.stringify(record));
  await kv.put(playerKey(record.player, record.id), "1");
}

export async function listPlayerAttempts(player: string, limit = 20): Promise<AttemptRecord[]> {
  const { keys } = await bankerKv().list({ prefix: `player:${player.toLowerCase()}:` });
  const ids = keys
    .map((k) => (k.name.split(":")[2] ?? "").replace(/^0+(?=\d)/, ""))
    .reverse()
    .slice(0, limit);
  const records = await Promise.all(ids.map(getAttempt));
  return records.filter((r): r is AttemptRecord => r !== null);
}

export const getPayout = (id: string) => bankerKv().get<PayoutRecord>(payoutKey(id), "json");

export async function savePayout(record: PayoutRecord): Promise<void> {
  const kv = bankerKv();
  await kv.put(payoutKey(record.id), JSON.stringify(record));
  await kv.put("payout:latest", record.id);
}

export async function getLatestPayout(): Promise<PayoutRecord | null> {
  const id = await bankerKv().get("payout:latest");
  return id ? getPayout(id) : null;
}
