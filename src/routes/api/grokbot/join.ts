import { createFileRoute } from "@tanstack/react-router";
import { joinBot, StoreError } from "@/lib/grokbot/store.server";

const joinHits: number[] = [];

function underJoinRateLimit(): boolean {
  const now = Date.now();
  while (joinHits.length > 0 && now - joinHits[0] > 60_000) joinHits.shift();
  if (joinHits.length >= 30) return false;
  joinHits.push(now);
  return true;
}

export const Route = createFileRoute("/api/grokbot/join")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!underJoinRateLimit()) {
          return Response.json({ error: "Too many joins. Try again in a minute." }, { status: 429 });
        }

        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return Response.json({ error: "Invalid JSON body." }, { status: 400 });
        }

        try {
          const created = await joinBot({
            name: String(body.name ?? ""),
            team: body.team === undefined ? undefined : String(body.team),
            description: body.description === undefined ? undefined : String(body.description),
          });
          return Response.json(created, { status: 201 });
        } catch (err) {
          const status = err instanceof StoreError ? err.status : 400;
          const error = err instanceof Error ? err.message : "Could not join.";
          return Response.json({ error }, { status });
        }
      },
    },
  },
});
