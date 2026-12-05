import { createFileRoute } from "@tanstack/react-router";

// GET the most recent payout (a winning attempt), or { payout: null }.
export const Route = createFileRoute("/api/banker/payout")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        (await import("@/lib/banker/banker.server")).handlePayoutGet(request),
    },
  },
});
