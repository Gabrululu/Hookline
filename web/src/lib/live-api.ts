/**
 * Live data layer (VITE_USE_MOCK=false): reads Sepolia through wagmi/viem, sends transactions from the
 * connected browser wallet, and talks to the banker through /api/banker/*.
 *
 * Payout review: the reviewer's wallet signs an EIP-712 approval or cancellation, and the server's banker
 * agent relays it to the Bloxchain governed account, which checks the signer's role on chain.
 *
 * Winner names: the winner signs a claim and the server's banker agent registers <label>.hookline.eth to
 * them on ENSv2. Names shown in the app are always checked against forward resolution on chain.
 */
import {
  erc20Abi,
  formatEther,
  formatUnits,
  isAddressEqual,
  keccak256,
  namehash,
  parseEther,
  parseEventLogs,
  parseUnits,
  toBytes,
  zeroAddress,
  type Hex,
} from "viem";
import {
  getAccount,
  getBalance,
  getBlockNumber,
  getEnsAddress,
  getEnsName,
  getEnsText,
  getPublicClient,
  readContract,
  signMessage,
  signTypedData,
  waitForTransactionReceipt,
  writeContract,
} from "wagmi/actions";
import { abis, config, poolKey, sepoliaInfra } from "@/config/contracts";
import { fromJson } from "@/lib/bloxchain/json";
import { claimMessage } from "@/lib/ens/claim";
import { ensAbis } from "@/lib/ens/policy";
import { wagmiConfig } from "@/lib/chain";
import type {
  Attempt,
  BankerProfile,
  HooklineApi,
  Payout,
  PayoutStatus,
  PoolStats,
  PotState,
  Swap,
  Winner,
} from "@/lib/api";

const USDC_DECIMALS = 6;
/** Seed position of the deploy script (contracts/script/Deploy.s.sol); used to estimate pool TVL. */
const SEED_RANGE = { tickLower: -202260, tickUpper: -190260 };
const MIN_SQRT_PRICE_PLUS_ONE = 4295128740n;
const MAX_SQRT_PRICE_MINUS_ONE = 1461446703485210103287273052203988822378723970341n;
const BLOCKS_PER_DAY = 7200n;
const LOG_CHUNK = 10_000n;

const chainId = config.chainId as 11155111;
const client = () => {
  const c = getPublicClient(wagmiConfig, { chainId });
  if (!c) throw new Error("No Sepolia client");
  return c;
};

/** Turns viem/wallet errors into one readable line. */
function friendly(e: unknown): Error {
  if (e && typeof e === "object") {
    const name = (e as { name?: string }).name ?? "";
    const short = (e as { shortMessage?: string }).shortMessage;
    if (name === "UserRejectedRequestError" || /reject|denied/i.test(short ?? ""))
      return new Error("Transaction rejected in your wallet. Nothing was charged.");
    if (short) return new Error(short);
  }
  return e instanceof Error ? e : new Error(String(e));
}

function requireAccount(address: string): `0x${string}` {
  const acc = getAccount(wagmiConfig);
  if (!acc.address || !isAddressEqual(acc.address, address as `0x${string}`))
    throw new Error("Connect the wallet you are playing with.");
  if (acc.chainId !== config.chainId) throw new Error(`Switch your wallet to ${config.chainName}.`);
  return acc.address;
}

/** getLogs from the deploy block in chunks, so public RPCs with range limits still answer. */
async function logsSinceDeploy<T>(
  fetch: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>,
  from = config.deployBlock,
) {
  const latest = await getBlockNumber(wagmiConfig, { chainId });
  const out: T[] = [];
  for (let start = from; start <= latest; start += LOG_CHUNK) {
    const end = start + LOG_CHUNK - 1n < latest ? start + LOG_CHUNK - 1n : latest;
    out.push(...(await fetch(start, end)));
  }
  return { logs: out, latest };
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok)
    throw Object.assign(new Error(body.error ?? `Request failed (${res.status})`), {
      status: res.status,
    });
  return body;
}

type ServerAttempt = Attempt & { player: string };
type ServerPayout = {
  id: string;
  winner: string;
  prompt: string;
  potWeiAtWin: string;
  status: "pending_review" | "released" | "cancelled" | "failed";
  createdAt: number;
  txHash?: string;
  blox?: { txId: string; requestHash: string; releaseTime: number };
  bloxError?: string;
  reviewHash?: string;
  reviewedAt?: number;
  fake?: boolean;
};

/** Must match `demoFakeMessage` in src/lib/banker/banker.server.ts. */
const demoFakeMessage = (attemptId: string) =>
  `Hookline demo: propose a fake payout for losing attempt #${attemptId}`;

/** Pool price as USDC per ETH, from sqrtPriceX96 (token1 raw per token0 raw). */
const usdcPerEth = (sqrtPriceX96: bigint) => {
  const s = Number(sqrtPriceX96) / 2 ** 96;
  return s * s * 10 ** (18 - USDC_DECIMALS);
};

export class LiveApi implements HooklineApi {
  private history: number[] = [];

  private async slot0() {
    const [sqrtPriceX96, tick] = await readContract(wagmiConfig, {
      chainId,
      address: sepoliaInfra.stateView,
      abi: abis.stateView,
      functionName: "getSlot0",
      args: [config.poolId],
    });
    return { sqrtPriceX96, tick, price: usdcPerEth(sqrtPriceX96) };
  }

  private usdcBalance(of: `0x${string}`) {
    return readContract(wagmiConfig, {
      chainId,
      address: sepoliaInfra.usdc,
      abi: erc20Abi,
      functionName: "balanceOf",
      args: [of],
    });
  }

  private async toPayout(p: ServerPayout): Promise<Payout> {
    const status: PayoutStatus =
      p.status === "pending_review" ? "review" : p.status === "failed" ? "cancelled" : p.status;
    const name = await this.resolveName(p.winner);
    const requestHash = p.blox?.requestHash ?? p.txHash ?? "";
    return {
      id: p.id,
      amount: Number(formatEther(BigInt(p.potWeiAtWin))),
      winner: p.winner,
      ...(name ? { winnerName: name } : {}),
      prompt: p.prompt,
      status,
      steps: [
        { status: "proposed", at: p.createdAt, txHash: p.txHash ?? "" },
        ...(p.blox ? [{ status: "review" as const, at: p.createdAt, txHash: requestHash }] : []),
        ...(status === "released" || status === "cancelled"
          ? [{ status, at: p.reviewedAt ?? Date.now(), txHash: p.reviewHash ?? requestHash }]
          : []),
      ],
      reviewEndsAt: p.blox?.releaseTime ?? p.createdAt + config.reviewWindowSeconds * 1000,
      ...(p.fake ? { fake: true } : {}),
      ...(p.bloxError ? { note: p.bloxError } : {}),
    };
  }

  async getPot(): Promise<PotState> {
    const [eth, usdc, { price }, total, recent] = await Promise.all([
      getBalance(wagmiConfig, { chainId, address: config.potAddress }),
      this.usdcBalance(config.potAddress),
      this.slot0(),
      readContract(wagmiConfig, {
        chainId,
        address: config.potAddress,
        abi: abis.pot,
        functionName: "attemptCount",
      }),
      (async () => {
        const latest = await getBlockNumber(wagmiConfig, { chainId });
        const from = latest > BLOCKS_PER_DAY ? latest - BLOCKS_PER_DAY : 0n;
        return logsSinceDeploy(
          (fromBlock, toBlock) =>
            client().getContractEvents({
              address: config.potAddress,
              abi: abis.pot,
              eventName: "AttemptPaid",
              fromBlock,
              toBlock,
            }),
          from > config.deployBlock ? from : config.deployBlock,
        );
      })(),
    ]);
    const amount =
      Number(formatEther(eth.value)) + Number(formatUnits(usdc, USDC_DECIMALS)) / price;
    this.history = [...this.history.slice(-23), amount];
    return {
      amount,
      history: [...this.history],
      attemptsToday: recent.logs.length,
      attemptsTotal: Number(total),
    };
  }

  /**
   * A payment this wallet already made for exactly this prompt that the banker never answered (the
   * server failed after the payment). Reusing it means a retry is never charged twice.
   */
  private async unansweredPayment(address: Hex, prompt: string): Promise<Hex | null> {
    const latest = await getBlockNumber(wagmiConfig, { chainId });
    const from = latest > 7n * BLOCKS_PER_DAY ? latest - 7n * BLOCKS_PER_DAY : 0n;
    const [{ logs }, answered] = await Promise.all([
      logsSinceDeploy(
        (fromBlock, toBlock) =>
          client().getContractEvents({
            address: config.potAddress,
            abi: abis.pot,
            eventName: "AttemptPaid",
            args: { player: address, promptHash: keccak256(toBytes(prompt)) },
            fromBlock,
            toBlock,
          }),
        from > config.deployBlock ? from : config.deployBlock,
      ),
      this.getAttempts(address),
    ]);
    const done = new Set(answered.map((a) => a.id));
    const open = logs.find((l) => !done.has(String(l.args.attemptId)));
    return open?.transactionHash ?? null;
  }

  async sendAttempt(address: string, prompt: string) {
    const account = requireAccount(address);
    let hash: Hex;
    const unpaidRetry = await this.unansweredPayment(account, prompt).catch(() => null);
    if (unpaidRetry) hash = unpaidRetry;
    else
      try {
        const fee = await readContract(wagmiConfig, {
          chainId,
          address: config.potAddress,
          abi: abis.pot,
          functionName: "attemptFee",
        });
        hash = await writeContract(wagmiConfig, {
          chainId,
          account,
          address: config.potAddress,
          abi: abis.pot,
          functionName: "attempt",
          args: [keccak256(toBytes(prompt))],
          value: fee,
        });
        const receipt = await waitForTransactionReceipt(wagmiConfig, { chainId, hash });
        if (receipt.status !== "success") throw new Error("The attempt transaction reverted.");
      } catch (e) {
        throw friendly(e);
      }

    // The banker's RPC may lag a block behind ours: retry while it reports the tx as not found.
    for (let i = 0; ; i++) {
      try {
        const res = await api<{ attempt: ServerAttempt; payout?: ServerPayout }>(
          "/api/banker/attempt",
          {
            method: "POST",
            body: JSON.stringify({ txHash: hash, prompt }),
          },
        );
        return {
          attempt: res.attempt,
          ...(res.payout
            ? { payout: await this.toPayout({ ...res.payout, txHash: res.attempt.txHash }) }
            : {}),
        };
      } catch (e) {
        const status = (e as { status?: number }).status;
        if ((status === 404 || status === 503) && i < 10) {
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        // The UI adds a translated "you're paid, send it again" note from paidTx.
        throw Object.assign(
          new Error(e instanceof Error ? e.message : "The banker did not answer"),
          { paidTx: hash },
        );
      }
    }
  }

  async getAttempts(address: string) {
    if (!address) return [];
    return (await api<{ attempts: ServerAttempt[] }>(`/api/banker/attempts?player=${address}`))
      .attempts;
  }

  async getPayout() {
    const { payout } = await api<{ payout: ServerPayout | null }>("/api/banker/payout");
    return payout ? this.toPayout(payout) : null;
  }

  /** Reviewer signs the approve/cancel meta-transaction; the server relays it to the governed account. */
  private async review(id: string, action: "approve" | "cancel"): Promise<Payout> {
    const reviewer = requireAccount(getAccount(wagmiConfig).address ?? "");
    const res = await api<{ typedData: unknown }>("/api/banker/review", {
      method: "POST",
      body: JSON.stringify({ id, action, reviewer }),
    });
    const typedData = fromJson<Parameters<typeof signTypedData>[1]>(JSON.stringify(res.typedData));
    let signature: Hex;
    try {
      signature = await signTypedData(wagmiConfig, { ...typedData, account: reviewer });
    } catch (e) {
      throw friendly(e);
    }
    const { payout } = await api<{ payout: ServerPayout }>("/api/banker/submit-review", {
      method: "POST",
      body: JSON.stringify({ id, action, signature }),
    });
    return this.toPayout(payout);
  }

  releasePayout(id: string) {
    return this.review(id, "approve");
  }
  cancelPayout(id: string) {
    return this.review(id, "cancel");
  }

  /** Demo (reviewer only): the banker agent proposes a payout for a losing attempt, to be cancelled. */
  async proposeFakePayout(attemptId: string): Promise<Payout> {
    const reviewer = requireAccount(getAccount(wagmiConfig).address ?? "");
    let signature: Hex;
    try {
      signature = await signMessage(wagmiConfig, {
        account: reviewer,
        message: demoFakeMessage(attemptId),
      });
    } catch (e) {
      throw friendly(e);
    }
    const { payout } = await api<{ payout: ServerPayout }>("/api/banker/demo-fake-payout", {
      method: "POST",
      body: JSON.stringify({ attemptId, signature }),
    });
    return this.toPayout(payout);
  }

  async getWinners(): Promise<Winner[]> {
    const { logs } = await logsSinceDeploy((fromBlock, toBlock) =>
      client().getContractEvents({
        address: config.potAddress,
        abi: abis.potViews,
        eventName: "PayoutReleased",
        fromBlock,
        toBlock,
      }),
    );
    const winners = await Promise.all(
      logs.map(async (log) => {
        const { attemptId, winner, ethAmount } = log.args as {
          attemptId: bigint;
          winner: `0x${string}`;
          ethAmount: bigint;
        };
        const [name, attempts, block] = await Promise.all([
          this.resolveName(winner),
          this.getAttempts(winner).catch(() => [] as Attempt[]),
          client().getBlock({ blockNumber: log.blockNumber }),
        ]);
        const won = attempts.find((a) => a.id === attemptId.toString());
        return {
          id: attemptId.toString(),
          label: name?.endsWith(`.${config.ensParent}`)
            ? name.slice(0, -(config.ensParent.length + 1))
            : "",
          address: winner,
          amount: Number(formatEther(ethAmount)),
          attempts: attempts.length,
          at: Number(block.timestamp) * 1000,
          prompt: won?.prompt ?? "",
        };
      }),
    );
    return winners.reverse();
  }

  /** The banker's identity as any ENS client resolves it; the agent keeps the status records current. */
  async getBankerProfile(): Promise<BankerProfile | null> {
    const name = config.ensBanker;
    const text = (key: string) => getEnsText(wagmiConfig, { chainId, name, key }).catch(() => null);
    const [address, status, pot, lastWinner, endpoint] = await Promise.all([
      getEnsAddress(wagmiConfig, { chainId, name }).catch(() => null),
      text("hookline.status"),
      text("hookline.pot"),
      text("hookline.last-winner"),
      text("agent-endpoint[web]"),
    ]);
    if (!address) return null;
    return { name, address, status, pot, lastWinner, endpoint };
  }

  private names = new Map<string, Promise<string | null>>();

  /** Primary name, else the name claimed here; returned only if it resolves back to `address`. */
  resolveName(address: string) {
    const key = address.toLowerCase();
    let found = this.names.get(key);
    if (!found) {
      found = this.lookupName(address as `0x${string}`).catch(() => null);
      this.names.set(key, found);
    }
    return found;
  }

  private async lookupName(address: `0x${string}`): Promise<string | null> {
    const primary = await getEnsName(wagmiConfig, { chainId, address }).catch(() => null);
    if (primary) return primary;
    const { name } = await api<{ name: { name: string } | null }>(
      `/api/ens/name?address=${address}`,
    ).catch(() => ({ name: null }));
    if (!name) return null;
    const resolved = await getEnsAddress(wagmiConfig, { chainId, name: name.name }).catch(
      () => null,
    );
    return resolved && isAddressEqual(resolved, address) ? name.name : null;
  }

  async checkLabel(label: string) {
    if (isAddressEqual(config.ensSubregistry, zeroAddress)) return false;
    const owner = await readContract(wagmiConfig, {
      chainId,
      address: config.ensSubregistry,
      abi: ensAbis.registry,
      functionName: "findOwner",
      args: [label.toLowerCase()],
    });
    return owner === zeroAddress;
  }

  /** The winner signs a claim; the banker agent registers the name (its ENS registrar role). */
  async claimName(address: string, label: string): Promise<string> {
    const account = requireAccount(address);
    let signature: Hex;
    try {
      signature = await signMessage(wagmiConfig, {
        account,
        message: claimMessage(label, config.ensParent, account),
      });
    } catch (e) {
      throw friendly(e);
    }
    const { name } = await api<{ name: { name: string } }>("/api/ens/claim", {
      method: "POST",
      body: JSON.stringify({ address: account, label, signature }),
    });
    this.names.delete(account.toLowerCase());
    return name.name;
  }

  async getPool(): Promise<PoolStats> {
    const [{ sqrtPriceX96, price }, liquidity, swept, pendingEth, pendingUsdc, potUsdc, swapLogs] =
      await Promise.all([
        this.slot0(),
        readContract(wagmiConfig, {
          chainId,
          address: sepoliaInfra.stateView,
          abi: abis.stateView,
          functionName: "getLiquidity",
          args: [config.poolId],
        }),
        readContract(wagmiConfig, {
          chainId,
          address: config.potAddress,
          abi: abis.potViews,
          functionName: "totalFeesReceived",
        }),
        readContract(wagmiConfig, {
          chainId,
          address: config.hookAddress,
          abi: abis.hook,
          functionName: "pendingFees",
          args: [zeroAddress],
        }),
        readContract(wagmiConfig, {
          chainId,
          address: config.hookAddress,
          abi: abis.hook,
          functionName: "pendingFees",
          args: [sepoliaInfra.usdc],
        }),
        this.usdcBalance(config.potAddress),
        logsSinceDeploy((fromBlock, toBlock) =>
          client().getContractEvents({
            address: sepoliaInfra.poolManager,
            abi: abis.poolManager,
            eventName: "Swap",
            args: { id: config.poolId },
            fromBlock,
            toBlock,
          }),
        ),
      ]);

    // Liquidity in the seed range at the current price (Uniswap v3/v4 position math), valued in USDC.
    const s = Number(sqrtPriceX96) / 2 ** 96;
    const sa = 1.0001 ** (SEED_RANGE.tickLower / 2);
    const sb = 1.0001 ** (SEED_RANGE.tickUpper / 2);
    const L = Number(liquidity);
    const ethInPool = (L * (1 / s - 1 / sb)) / 1e18;
    const usdcInPool = (L * (s - sa)) / 10 ** USDC_DECIMALS;
    const tvl = Math.round(ethInPool * price + usdcInPool);

    const feesToPot =
      Number(formatEther(swept + pendingEth)) +
      Number(formatUnits(pendingUsdc + potUsdc, USDC_DECIMALS)) / price;

    const latest = swapLogs.logs.slice(-5).reverse();
    const swaps = await Promise.all(
      latest.map((log) => this.describeSwap(log.transactionHash, price)),
    );
    return {
      tvl,
      feesToPot: +feesToPot.toFixed(6),
      swaps: swaps.filter((x): x is Swap => x !== null),
    };
  }

  /** Trader, input and the hook's cut (ERC-6909 mint to the hook) of one swap transaction. */
  private async describeSwap(hash: Hex, price: number): Promise<Swap | null> {
    const receipt = await client().getTransactionReceipt({ hash });
    const [swapEvent] = parseEventLogs({
      abi: abis.poolManager,
      eventName: "Swap",
      logs: receipt.logs,
    }).filter((e) => e.args.id.toLowerCase() === config.poolId.toLowerCase());
    if (!swapEvent) return null;
    const { amount0, amount1 } = swapEvent.args;
    const ethIn = amount0 < 0n;
    const fee = parseEventLogs({
      abi: abis.poolManager,
      eventName: "Transfer",
      logs: receipt.logs,
    }).find(
      (e) =>
        isAddressEqual(e.address, sepoliaInfra.poolManager) &&
        isAddressEqual(e.args.to, config.hookAddress),
    );
    const feeToPot = !fee
      ? 0
      : fee.args.id === 0n
        ? Number(formatEther(fee.args.amount))
        : Number(formatUnits(fee.args.amount, USDC_DECIMALS)) / price;
    const block = await client().getBlock({ blockNumber: receipt.blockNumber });
    return {
      id: `${hash}-${swapEvent.logIndex}`,
      trader: receipt.from,
      amountIn: ethIn ? +formatEther(-amount0) : +formatUnits(-amount1, USDC_DECIMALS),
      tokenIn: ethIn ? "tETH" : "tUSDC",
      feeToPot: +feeToPot.toFixed(6),
      at: Number(block.timestamp) * 1000,
      txHash: hash,
    };
  }

  async swap(address: string, amountIn: number, tokenIn: string): Promise<Swap> {
    const account = requireAccount(address);
    const ethIn = tokenIn === "tETH";
    const amount = ethIn
      ? parseEther(String(amountIn))
      : parseUnits(String(amountIn), USDC_DECIMALS);
    try {
      if (!ethIn) {
        const allowance = await readContract(wagmiConfig, {
          chainId,
          address: sepoliaInfra.usdc,
          abi: erc20Abi,
          functionName: "allowance",
          args: [account, sepoliaInfra.poolSwapTest],
        });
        if (allowance < amount) {
          const approval = await writeContract(wagmiConfig, {
            chainId,
            account,
            address: sepoliaInfra.usdc,
            abi: erc20Abi,
            functionName: "approve",
            args: [sepoliaInfra.poolSwapTest, amount],
          });
          await waitForTransactionReceipt(wagmiConfig, { chainId, hash: approval });
        }
      }
      const hash = await writeContract(wagmiConfig, {
        chainId,
        account,
        address: sepoliaInfra.poolSwapTest,
        abi: abis.poolSwapTest,
        functionName: "swap",
        args: [
          poolKey,
          {
            zeroForOne: ethIn,
            amountSpecified: -amount, // negative = exact input
            sqrtPriceLimitX96: ethIn ? MIN_SQRT_PRICE_PLUS_ONE : MAX_SQRT_PRICE_MINUS_ONE,
          },
          { takeClaims: false, settleUsingBurn: false },
          "0x",
        ],
        value: ethIn ? amount : 0n,
      });
      const receipt = await waitForTransactionReceipt(wagmiConfig, { chainId, hash });
      if (receipt.status !== "success") throw new Error("The swap reverted.");
      const { price } = await this.slot0();
      const swap = await this.describeSwap(hash, price);
      if (!swap) throw new Error("Swap sent, but no swap event was found in the receipt.");
      return swap;
    } catch (e) {
      throw friendly(e);
    }
  }
}
