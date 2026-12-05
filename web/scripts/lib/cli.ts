/**
 * Shared helpers for the one-time setup scripts (bloxchain-setup.ts, ens-setup.ts): command-line options,
 * web/.dev.vars and web/.env, a hidden password prompt, and the Foundry keystore of the deployer.
 * Keys are decrypted in memory only; nothing here prints or writes them.
 */
import { createDecipheriv, scryptSync } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { keccak256, type Hex } from "viem";

export const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

const args = process.argv.slice(2);
export const flag = (name: string) => args.includes(`--${name}`);
export const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

export function readDevVars(): Record<string, string> {
  const file = join(WEB, ".dev.vars");
  if (!existsSync(file)) return {};
  const vars: Record<string, string> = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m?.[1] && m[2] !== undefined) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return vars;
}

export function readEnvFile(): Record<string, string> {
  const vars: Record<string, string> = {};
  const file = join(WEB, ".env");
  if (!existsSync(file)) return vars;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m?.[1] && m[2] !== undefined) vars[m[1]] = m[2];
  }
  return vars;
}

export function promptHidden(question: string): Promise<string> {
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
export function decryptKeystore(path: string, password: string): Hex {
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

/** One readable line for viem errors and the plain objects the Bloxchain SDK throws. */
export function describeError(e: unknown): string {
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

/**
 * The deployer's private key: OWNER_PRIVATE_KEY on a local fork (requires --rpc), otherwise the Foundry
 * keystore (--keystore, default hookline-deployer) after a hidden password prompt.
 */
export async function loadOwnerKey(): Promise<Hex> {
  const keystoreName = option("keystore") ?? "hookline-deployer";
  const keystorePath = join(homedir(), ".foundry", "keystores", keystoreName);
  const forkOwnerKey = process.env["OWNER_PRIVATE_KEY"] as Hex | undefined;
  if (forkOwnerKey && !option("rpc"))
    throw new Error("OWNER_PRIVATE_KEY is for local fork tests only (with --rpc)");
  if (forkOwnerKey) return forkOwnerKey;
  if (!existsSync(keystorePath)) throw new Error(`Keystore not found: ${keystorePath}`);
  return decryptKeystore(
    keystorePath,
    await promptHidden(`Password for keystore "${keystoreName}": `),
  );
}
