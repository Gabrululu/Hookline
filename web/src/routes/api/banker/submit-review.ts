import { createFileRoute } from "@tanstack/react-router";

// POST { id, action, signature } -> the banker agent relays the reviewer's signature to the Bloxchain account.
export const Route = createFileRoute("/api/banker/submit-review")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        (await import("@/lib/banker/banker.server")).handleReviewSubmit(request),
    },
  },
});
