import { createFileRoute } from "@tanstack/react-router";

// POST { address, label, signature } -> the banker agent registers <label>.hookline.eth to a winner.
export const Route = createFileRoute("/api/ens/claim")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        (await import("@/lib/banker/ens.server")).handleClaimPost(request),
    },
  },
});
