// Minimal Workers runtime types used by the server code (no @cloudflare/workers-types, which clashes
// with the client's DOM types). Bindings are declared in wrangler.jsonc.

interface KVNamespaceListResult {
  keys: { name: string }[];
  list_complete: boolean;
  cursor?: string;
}

interface KVNamespace {
  get(key: string): Promise<string | null>;
  get<T>(key: string, type: "json"): Promise<T | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number; metadata?: unknown },
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: {
    prefix?: string;
    cursor?: string;
    limit?: number;
  }): Promise<KVNamespaceListResult>;
}

/** Workers Rate Limiting binding (`ratelimits` in wrangler.jsonc). */
interface RateLimit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

declare module "cloudflare:workers" {
  export const env: Record<string, unknown>;
  /** Keeps the Worker alive until the promise settles, after the response is sent. */
  export function waitUntil(promise: Promise<unknown>): void;
}
