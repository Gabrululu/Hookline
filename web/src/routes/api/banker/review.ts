import { createFileRoute } from "@tanstack/react-router";

// POST { id, action: "approve" | "cancel", reviewer } -> { typedData } for the reviewer's wallet to sign.
export const Route = createFileRoute("/api/banker/review")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        (await import("@/lib/banker/banker.server")).handleReviewPrepare(request),
    },
  },
});
