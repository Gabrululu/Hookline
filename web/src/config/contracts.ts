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
  /** The AI banker's ENS name (resolves to the banker agent wallet). */
  ensBanker: env["VITE_ENS_BANKER"] ?? "vaultmore.hookline.eth",
  /** ENSv2 contracts of hookline.eth (scripts/ens-setup.ts prints them). Zero until the setup ran. */
  ensSubregistry: (env["VITE_ENS_SUBREGISTRY"] ??
    "0x0000000000000000000000000000000000000000") as `0x${string}`,
  ensMainResolver: (env["VITE_ENS_MAIN_RESOLVER"] ??
    "0x0000000000000000000000000000000000000000") as `0x${string}`,
  ensWinnersResolver: (env["VITE_ENS_WINNERS_RESOLVER"] ??
    "0x0000000000000000000000000000000000000000") as `0x${string}`,
  attemptFeeEth: env["VITE_ATTEMPT_FEE_ETH"] ?? "0.001",
  githubUrl: env["VITE_GITHUB_URL"] ?? "https://github.com/hookline/hookline",
  /** Browser-side Sepolia RPC for reads and logs. Must serve logs from `deployBlock` onward. */
  rpcUrl: env["VITE_SEPOLIA_RPC_URL"] ?? "https://ethereum-sepolia-rpc.publicnode.com",
  /** Block of the Hookline deployment; event queries start here. */
  deployBlock: BigInt(env["VITE_DEPLOY_BLOCK"] ?? 0),
  poolId: (env["VITE_POOL_ID"] ?? `0x${"0".repeat(64)}`) as `0x${string}`,
  maxPromptLength: 500,
  reviewWindowSeconds: 120,
} as const;

/**
 * Uniswap v4 and token contracts on Sepolia (public infrastructure, same as contracts/script/HooklineDeployer.sol).
 * The Hookline pool is ETH (currency0) / USDC (currency1), LP fee 0.30%, tick spacing 60, hooked by `hookAddress`.
 */
export const sepoliaInfra = {
  poolManager: "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543",
  stateView: "0xE1Dd9c3fA50EDB962E442f60DfBc432e24537E4C",
  poolSwapTest: "0x9B6b46e2c869aa39918Db7f52f5557FE577B6eEe",
  usdc: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
  ensRegistry: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e",
} as const;

export const poolKey = {
  currency0: "0x0000000000000000000000000000000000000000",
  currency1: sepoliaInfra.usdc,
  fee: 3000,
  tickSpacing: 60,
  hooks: config.hookAddress,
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
  hook: [
    {
      type: "function",
      name: "hookFeePips",
      stateMutability: "view",
      inputs: [],
      outputs: [{ type: "uint24" }],
    },
    {
      type: "function",
      name: "pendingFees",
      stateMutability: "view",
      inputs: [{ name: "currency", type: "address" }],
      outputs: [{ type: "uint256" }],
    },
  ],
  potViews: [
    {
      type: "function",
      name: "totalFeesReceived",
      stateMutability: "view",
      inputs: [],
      outputs: [{ type: "uint256" }],
    },
    {
      type: "event",
      name: "PayoutReleased",
      inputs: [
        { name: "attemptId", type: "uint256", indexed: true },
        { name: "winner", type: "address", indexed: true },
        { name: "ethAmount", type: "uint256", indexed: false },
      ],
    },
  ],
  stateView: [
    {
      type: "function",
      name: "getSlot0",
      stateMutability: "view",
      inputs: [{ name: "poolId", type: "bytes32" }],
      outputs: [
        { name: "sqrtPriceX96", type: "uint160" },
        { name: "tick", type: "int24" },
        { name: "protocolFee", type: "uint24" },
        { name: "lpFee", type: "uint24" },
      ],
    },
    {
      type: "function",
      name: "getLiquidity",
      stateMutability: "view",
      inputs: [{ name: "poolId", type: "bytes32" }],
      outputs: [{ name: "liquidity", type: "uint128" }],
    },
  ],
  poolManager: [
    {
      type: "event",
      name: "Swap",
      inputs: [
        { name: "id", type: "bytes32", indexed: true },
        { name: "sender", type: "address", indexed: true },
        { name: "amount0", type: "int128", indexed: false },
        { name: "amount1", type: "int128", indexed: false },
        { name: "sqrtPriceX96", type: "uint160", indexed: false },
        { name: "liquidity", type: "uint128", indexed: false },
        { name: "tick", type: "int24", indexed: false },
        { name: "fee", type: "uint24", indexed: false },
      ],
    },
    {
      type: "event",
      name: "Transfer",
      inputs: [
        { name: "caller", type: "address", indexed: false },
        { name: "from", type: "address", indexed: true },
        { name: "to", type: "address", indexed: true },
        { name: "id", type: "uint256", indexed: true },
        { name: "amount", type: "uint256", indexed: false },
      ],
    },
  ],
  poolSwapTest: [
    {
      type: "function",
      name: "swap",
      stateMutability: "payable",
      inputs: [
        {
          name: "key",
          type: "tuple",
          components: [
            { name: "currency0", type: "address" },
            { name: "currency1", type: "address" },
            { name: "fee", type: "uint24" },
            { name: "tickSpacing", type: "int24" },
            { name: "hooks", type: "address" },
          ],
        },
        {
          name: "params",
          type: "tuple",
          components: [
            { name: "zeroForOne", type: "bool" },
            { name: "amountSpecified", type: "int256" },
            { name: "sqrtPriceLimitX96", type: "uint160" },
          ],
        },
        {
          name: "testSettings",
          type: "tuple",
          components: [
            { name: "takeClaims", type: "bool" },
            { name: "settleUsingBurn", type: "bool" },
          ],
        },
        { name: "hookData", type: "bytes" },
      ],
      outputs: [{ name: "delta", type: "int256" }],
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
