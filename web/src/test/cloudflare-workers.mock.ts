/** Stand-in for `cloudflare:workers` in vitest: in-memory KV, no rate limit. */
export class MemoryKV {
  data = new Map<string, string>();
  async get(key: string, type?: "json") {
    const v = this.data.get(key);
    if (v === undefined) return null;
    return type === "json" ? JSON.parse(v) : v;
  }
  async put(key: string, value: string) {
    this.data.set(key, value);
  }
  async delete(key: string) {
    this.data.delete(key);
  }
  async list({ prefix = "" }: { prefix?: string } = {}) {
    const keys = [...this.data.keys()].filter((k) => k.startsWith(prefix)).sort();
    return { keys: keys.map((name) => ({ name })), list_complete: true };
  }
}

export const env: Record<string, unknown> = {
  BANKER: new MemoryKV(),
  ANTHROPIC_API_KEY: "test-key",
};

/** Background work in tests: tracked so a test can await it. */
export const pending: Promise<unknown>[] = [];
export function waitUntil(promise: Promise<unknown>) {
  pending.push(promise.catch(() => {}));
}
