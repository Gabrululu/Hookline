import { createFileRoute } from "@tanstack/react-router";

// POST { attemptId, signature } (reviewer only): propose a payout for a losing attempt, to show it cancelled.
export const Route = createFileRoute("/api/banker/demo-fake-payout")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        (await import("@/lib/banker/banker.server")).handleDemoFakePayout(request),
    },
  },
});
