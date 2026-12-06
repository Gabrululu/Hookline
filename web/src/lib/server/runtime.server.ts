/**
 * Shared helpers for the `/api/*` routes (server only, Workers runtime): HTTP errors, JSON responses,
 * Cloudflare bindings, secrets and rate limiting.
 */
import { env } from "cloudflare:workers";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

/** Runs a handler and turns `HttpError` (and unexpected errors) into JSON responses. */
export async function handle(fn: () => Promise<Response | unknown>): Promise<Response> {
  try {
    const out = await fn();
    return out instanceof Response ? out : json(out);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: "Internal error" }, 500);
  }
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = (await request.json()) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

interface Bindings {
  BANKER?: KVNamespace;
  API_LIMITER?: RateLimit;
  ANTHROPIC_API_KEY?: string;
  BANKER_MODEL?: string;
  SEPOLIA_RPC_URL?: string;
  BANKER_AGENT_PRIVATE_KEY?: string;
}
const bindings = () => env as Bindings;

export function bankerKv(): KVNamespace {
  const ns = bindings().BANKER;
  if (!ns) throw new HttpError(503, "Missing KV binding `BANKER` (see wrangler.jsonc)");
  return ns;
}

/** A Worker variable or secret (wrangler.jsonc `vars`, `wrangler secret put`, or `.dev.vars` locally). */
export function serverVar(
  name: "ANTHROPIC_API_KEY" | "BANKER_MODEL" | "SEPOLIA_RPC_URL" | "BANKER_AGENT_PRIVATE_KEY",
): string | undefined {
  // Trimmed: a secret pasted or piped in a terminal can carry a trailing newline.
  const value = bindings()[name];
  const trimmed = typeof value === "string" ? value.trim() : "";
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Per-IP rate limit for a bucket. No-op without the binding (tests, other runtimes). Throws 429. */
export async function rateLimit(request: Request, bucket: string): Promise<void> {
  const limiter = bindings().API_LIMITER;
  if (!limiter) return;
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const { success } = await limiter.limit({ key: `${bucket}:${ip}` });
  if (!success) throw new HttpError(429, "Too many requests; wait a minute");
}
