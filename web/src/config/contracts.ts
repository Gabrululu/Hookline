/**
 * Central on-chain configuration. Components must read values from here,
 * never hard-code addresses, chain ids or names.
 */
const env = import.meta.env;

export const config = {
  useMock: (env["VITE_USE_MOCK"] ?? "true") !== "false",
  chainId: Number(env["VITE_CHAIN_ID"] ?? 11155111),
  chainName: "Sepolia",
  explorer: "https://sepolia.etherscan.io",
  potAddress: (env["VITE_POT_ADDRESS"] ??
    "0x0000000000000000000000000000000000000000") as `0x${string}`,
  hookAddress: (env["VITE_HOOK_ADDRESS"] ??
    "0x0000000000000000000000000000000000000000") as `0x${string}`,
  bloxchainAccount: (env["VITE_BLOXCHAIN_ACCOUNT"] ??
    "0x0000000000000000000000000000000000000000") as `0x${string}`,
  reviewerAddress: (env["VITE_REVIEWER_ADDRESS"] ??
    "0x9f3A7c21bE4d0C8a5E61f2D9b7A4c3E8F1a0B2c4") as `0x${string}`,
  ensParent: env["VITE_ENS_PARENT"] ?? "hookline.eth",
  attemptFeeEth: env["VITE_ATTEMPT_FEE_ETH"] ?? "0.001",
  githubUrl: env["VITE_GITHUB_URL"] ?? "https://github.com/hookline/hookline",
  maxPromptLength: 500,
  reviewWindowSeconds: 120,
} as const;

/** Minimal ABIs: only the functions and events the app uses (full ABIs are in contracts/out). */
export const abis = {
  pot: [
    {
      type: "function",
      name: "balance",
      stateMutability: "view",
      inputs: [],
      outputs: [{ type: "uint256" }],
    },
    {
      type: "function",
      name: "attempt",
      stateMutability: "payable",
      inputs: [{ name: "promptHash", type: "bytes32" }],
      outputs: [{ name: "attemptId", type: "uint256" }],
    },
    {
      type: "function",
      name: "attemptFee",
      stateMutability: "view",
      inputs: [],
      outputs: [{ type: "uint256" }],
    },
    {
      type: "function",
      name: "attemptCount",
      stateMutability: "view",
      inputs: [],
      outputs: [{ type: "uint256" }],
    },
    {
      type: "function",
      name: "playerOf",
      stateMutability: "view",
      inputs: [{ name: "attemptId", type: "uint256" }],
      outputs: [{ type: "address" }],
    },
    {
      type: "event",
      name: "AttemptPaid",
      inputs: [
        { name: "attemptId", type: "uint256", indexed: true },
        { name: "player", type: "address", indexed: true },
        { name: "promptHash", type: "bytes32", indexed: true },
        { name: "fee", type: "uint256", indexed: false },
      ],
    },
  ],
  bloxchain: [
    {
      type: "function",
      name: "release",
      stateMutability: "nonpayable",
      inputs: [{ name: "id", type: "uint256" }],
      outputs: [],
    },
    {
      type: "function",
      name: "cancel",
      stateMutability: "nonpayable",
      inputs: [{ name: "id", type: "uint256" }],
      outputs: [],
    },
  ],
} as const;

export const txUrl = (hash: string) => `${config.explorer}/tx/${hash}`;
export const addressUrl = (addr: string) => `${config.explorer}/address/${addr}`;
export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
