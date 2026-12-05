/**
 * Hookline's ENSv2 layout on Sepolia. Shared by the one-time setup script (scripts/ens-setup.ts) and the
 * Worker (src/lib/banker/ens.server.ts). Plain imports only: the setup script runs under Node directly.
 *
 *   hookline.eth              the game. Owner: deployer. Resolver: MAIN. addr = the pot.
 *   vaultmore.hookline.eth    the AI banker. Owner: deployer. Resolver: MAIN. addr = banker agent wallet,
 *                             ENSIP-26 agent records (agent-context, agent-endpoint[web]).
 *   <label>.hookline.eth      a winner. Owner: the winner (an ENSv2 token). Resolver: WINNERS.
 *
 * What the banker agent may do, enforced on chain by Enhanced Access Control:
 *   - hookline.eth subregistry (a UserRegistry): ROLE_REGISTRAR only. It can create new subnames, and
 *     cannot overwrite or take back a registered one.
 *   - MAIN resolver: only the text keys in AGENT_TEXT_KEYS, granted one by one (grantSetterRoles).
 *     It cannot change any address, so it cannot repoint hookline.eth or its own name.
 *   - WINNERS resolver: address and text records. That resolver serves winner names only.
 *
 * Contract addresses: ENSv2 Sepolia deployment (contracts-v2 v1.0.1, docs/addresses/sepolia.md).
 */
import { parseAbi, type Address } from "viem";

export const ENS_V2_SEPOLIA = {
  rootRegistry: "0xb458d6a3a77919449d03e7a6903c26827c1ec43f",
  ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
  ethRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
  verifiableFactory: "0xda70306c98e97ece36f997a21368e53298572991",
  permissionedResolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c",
  userRegistryImpl: "0x0822d199699f0a9d378617817a1439663234a126",
  /** The registrar's test payment token (open `mint`), 6 decimals. */
  mockUsdc: "0x240b0316df57887dbbe58b586508b19e633a14aa",
  /** What viem and the ENS app resolve through on Sepolia. */
  universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
} as const satisfies Record<string, Address>;

export const PARENT_LABEL = "hookline";
export const BANKER_LABEL = "vaultmore";
export const REGISTRATION_SECONDS = 365n * 24n * 60n * 60n;

/** Text keys on the MAIN resolver the banker agent may write (delegated one by one). */
export const AGENT_TEXT_KEYS = ["hookline.pot", "hookline.status", "hookline.last-winner"] as const;
export type AgentTextKey = (typeof AGENT_TEXT_KEYS)[number];

/** Text keys the agent writes on a winner's name. */
export const WINNER_TEXT_KEYS = {
  attempt: "hookline.attempt",
  description: "description",
} as const;

// EAC roles (contracts-v2 v1.0.1 RegistryRolesLib / PermissionedResolverLib).
export const ALL_ROLES = BigInt(`0x${"1".repeat(64)}`);
export const REGISTRY_ROLES = {
  REGISTRAR: 1n << 0n,
  SET_RESOLVER: 1n << 24n,
  SET_RESOLVER_ADMIN: (1n << 24n) << 128n,
  CAN_TRANSFER: 1n << 28n,
  CAN_TRANSFER_ADMIN: (1n << 28n) << 128n,
} as const;
export const RESOLVER_ROLES = {
  SET_ADDRESS: 1n << 0n,
  SET_TEXT: 1n << 4n,
} as const;
/** A winner owns their name: they may point it at their own resolver and transfer it. */
export const WINNER_ROLE_BITMAP =
  REGISTRY_ROLES.SET_RESOLVER |
  REGISTRY_ROLES.SET_RESOLVER_ADMIN |
  REGISTRY_ROLES.CAN_TRANSFER |
  REGISTRY_ROLES.CAN_TRANSFER_ADMIN;

export const ETH_COIN_TYPE = 60n;

/** Labels a winner may pick: 3-32 of a-z, 0-9 and inner hyphens. */
export const LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/;
export const RESERVED_LABELS = new Set([BANKER_LABEL, "banker", "admin", "hookline", "pot", "www"]);

export const ensAbis = {
  registrar: parseAbi([
    "function isAvailable(string label) view returns (bool)",
    "function MIN_COMMITMENT_AGE() view returns (uint64)",
    "function commitmentAt(bytes32 commitment) view returns (uint64)",
    "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
    "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
    "function commit(bytes32 commitment)",
    "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256 tokenId)",
  ]),
  registry: parseAbi([
    "function getSubregistry(string label) view returns (address)",
    "function getResolver(string label) view returns (address)",
    "function findOwner(string label) view returns (address)",
    "function findExpiry(string label) view returns (uint64)",
    "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256 tokenId)",
    "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
    "function initialize((address account, uint256 roleBitmap)[] grants)",
  ]),
  resolver: parseAbi([
    "function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)",
    "function grantSetterRoles(bytes setter, address account) returns (bool)",
    "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
    "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
    "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
    "function setText(bytes name, string key, string value)",
    "function multicall(bytes[] calls) returns (bytes[] results)",
  ]),
  factory: parseAbi([
    "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  ]),
  errors: parseAbi([
    "error EACUnauthorizedAccountRoles(uint256 resource, uint256 roleBitmap, address account)",
    "error LabelAlreadyRegistered(string label)",
    "error ERC1155InvalidReceiver(address receiver)",
  ]),
  token: parseAbi([
    "function mint(address to, uint256 amount)",
    "function approve(address spender, uint256 amount) returns (bool)",
    "function allowance(address owner, address spender) view returns (uint256)",
    "function balanceOf(address owner) view returns (uint256)",
  ]),
} as const;
