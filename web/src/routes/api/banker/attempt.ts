import { createFileRoute } from "@tanstack/react-router";

// POST { txHash, prompt } after paying `pot.attempt(keccak256(prompt))`. See src/lib/banker/banker.server.ts.
export const Route = createFileRoute("/api/banker/attempt")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        (await import("@/lib/banker/banker.server")).handleAttemptPost(request),
    },
  },
});
