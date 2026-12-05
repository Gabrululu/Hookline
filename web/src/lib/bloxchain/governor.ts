/**
 * Payouts through Hookline's Bloxchain governed account. Plain module (Node scripts and the Worker).
 *
 *   proposeRelease  banker agent requests `pot.release(...)` behind the account's time lock -> PENDING
 *   prepareReview   builds the EIP-712 meta-transaction the reviewer signs (approve or cancel)
 *   submitReview    banker agent broadcasts the reviewer-signed meta-transaction -> COMPLETED / CANCELLED
 *   getStatus       reads the account's record for a payout
 * The account checks every step on chain: roles, the whitelisted target, and the reviewer's signature.
 */
import {
  createPublicClient,
  createWalletClient,
  encodeAbiParameters,
  http,
  isAddressEqual,
  recoverTypedDataAddress,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import {
  GUARD_CONTROLLER_FUNCTION_SELECTORS as GC,
  GuardController,
  MetaTransactionSigner,
  TxAction,
  buildMetaTxTypedData,
  metaTxDeadlineFor,
  txIdFromReceipt,
  type MetaTransaction,
} from "@bloxchain/sdk";
import {
  OUTER_GAS,
  RELEASE_GAS_LIMIT,
  RELEASE_OPERATION_TYPE,
  RELEASE_SELECTOR,
  REVIEW_SIGNATURE_TTL_SECONDS,
} from "./policy.ts";

export type ReviewAction = "approve" | "cancel";

/** EngineBlox TxStatus. */
export const BloxStatus = {
  UNDEFINED: 0,
  PENDING: 1,
  EXECUTING: 2,
  PROCESSING_PAYMENT: 3,
  CANCELLED: 4,
  COMPLETED: 5,
  FAILED: 6,
} as const;
export type BloxStatusName = keyof typeof BloxStatus;
export const bloxStatusName = (n: number): BloxStatusName =>
  (Object.keys(BloxStatus) as BloxStatusName[]).find((k) => BloxStatus[k] === n) ?? "UNDEFINED";

/** EIP-712 payload for a browser wallet (`signTypedData`); `EIP712Domain` left out, wallets derive it. */
export interface ReviewTypedData {
  domain: { name: string; version: string; chainId: number; verifyingContract: Address };
  types: Record<string, readonly { name: string; type: string }[]>;
  primaryType: "MetaTransaction";
  message: Record<string, unknown>;
}

export interface GovernorConfig {
  rpcUrl: string;
  account: Address;
  pot: Address;
  /** ERC-20 prizes released together with the ETH (the pot's USDC). */
  prizeTokens: readonly Address[];
  agentKey: Hex;
  chain?: Chain;
}

export function createGovernor(cfg: GovernorConfig) {
  const chain = cfg.chain ?? sepolia;
  const agent = privateKeyToAccount(cfg.agentKey);
  const publicClient = createPublicClient({ chain, transport: http(cfg.rpcUrl) }) as PublicClient;
  const wallet = createWalletClient({ account: agent, chain, transport: http(cfg.rpcUrl) });
  const gc = new GuardController(publicClient, wallet, cfg.account, chain, agent.address);
  const signer = new MetaTransactionSigner(publicClient, wallet, cfg.account, chain);

  async function getStatus(txId: bigint) {
    const record = await gc.getTransaction(txId, agent.address);
    return {
      status: bloxStatusName(Number(record.status)),
      releaseTime: Number(record.releaseTime) * 1000,
      target: record.params.target,
      selector: record.params.executionSelector,
    };
  }

  return {
    agent: agent.address,
    publicClient,
    getStatus,

    async proposeRelease(attemptId: bigint, ethAmount: bigint) {
      const params = encodeAbiParameters(
        [{ type: "uint256" }, { type: "uint256" }, { type: "address[]" }],
        [attemptId, ethAmount, [...cfg.prizeTokens]],
      );
      const result = await gc.executeWithTimeLock(
        cfg.pot,
        0n,
        RELEASE_SELECTOR,
        params,
        RELEASE_GAS_LIMIT,
        RELEASE_OPERATION_TYPE,
        { from: agent.address, gas: OUTER_GAS.request },
      );
      const receipt = await result.wait();
      if (receipt.status !== "success")
        throw new Error(`Release request reverted (${result.hash})`);
      const txId = txIdFromReceipt(receipt, { address: cfg.account });
      if (txId === undefined) throw new Error(`No Bloxchain record in ${result.hash}`);
      return { txId, hash: result.hash, ...(await getStatus(txId)) };
    },

    async prepareReview(txId: bigint, action: ReviewAction, reviewer: Address) {
      const approve = action === "approve";
      const metaTxParams = await gc.createMetaTxParams(
        cfg.account,
        (approve
          ? GC.APPROVE_TIMELOCK_EXECUTION_META_SELECTOR
          : GC.CANCEL_TIMELOCK_EXECUTION_META_SELECTOR) as Hex,
        approve ? TxAction.SIGN_META_APPROVE : TxAction.SIGN_META_CANCEL,
        await metaTxDeadlineFor(publicClient, REVIEW_SIGNATURE_TTL_SECONDS),
        0n,
        reviewer,
      );
      const unsigned = await signer.createUnsignedMetaTransactionForExisting(txId, metaTxParams);
      return { unsigned, typedData: toWalletTypedData(unsigned, cfg.account) };
    },

    async submitReview(unsigned: MetaTransaction, signature: Hex, action: ReviewAction) {
      const typedData = toWalletTypedData(unsigned, cfg.account);
      const recovered = await recoverTypedDataAddress({
        ...(typedData as unknown as Parameters<typeof recoverTypedDataAddress>[0]),
        signature,
      });
      if (!isAddressEqual(recovered, unsigned.params.signer))
        throw new Error("Signature is not from the reviewer this payout was prepared for");
      const signed = { ...unsigned, signature };
      const result =
        action === "approve"
          ? await gc.approveTimeLockExecutionWithMetaTx(signed, {
              from: agent.address,
              gas: OUTER_GAS.review,
            })
          : await gc.cancelTimeLockExecutionWithMetaTx(signed, {
              from: agent.address,
              gas: OUTER_GAS.review,
            });
      const receipt = await result.wait();
      if (receipt.status !== "success")
        throw new Error(`Review transaction reverted (${result.hash})`);
      return { hash: result.hash, ...(await getStatus(unsigned.txRecord.txId)) };
    },
  };
}

export type Governor = ReturnType<typeof createGovernor>;

/** The SDK's typed data without `EIP712Domain`, which viem and wallets derive from `domain`. */
export function toWalletTypedData(unsigned: MetaTransaction, account: Address): ReviewTypedData {
  const full = buildMetaTxTypedData(unsigned, account);
  const { EIP712Domain: _domainType, ...types } = full.types as Record<
    string,
    readonly { name: string; type: string }[]
  >;
  return {
    domain: full.domain as ReviewTypedData["domain"],
    types,
    primaryType: "MetaTransaction",
    message: full.message as Record<string, unknown>,
  };
}
