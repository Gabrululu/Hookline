import { createFileRoute } from "@tanstack/react-router";

// GET ?player=0x… lists that player's answered attempts, newest first.
export const Route = createFileRoute("/api/banker/attempts")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        (await import("@/lib/banker/banker.server")).handleAttemptsGet(request),
    },
  },
});
