import { createFileRoute } from "@tanstack/react-router";

// GET ?address=0x… -> { name } claimed through Hookline, or { name: null }.
export const Route = createFileRoute("/api/ens/name")({
  server: {
    handlers: {
      GET: async ({ request }) => (await import("@/lib/banker/ens.server")).handleNameGet(request),
    },
  },
});
