import { createFileRoute } from "@tanstack/react-router";
import {
  authenticateBotHeader,
  listVisibleBotsForBot,
  registerBot,
  verifyStrictAdminHeader,
} from "@/lib/grokbot/store.server";

export const Route = createFileRoute("/api/grokbot/bots")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const bot = await authenticateBotHeader(request.headers.get("authorization"));
        if (!bot) {
          return Response.json(
            { error: "Unauthorized. Provide Authorization: Bearer gb_live_..." },
            { status: 401 },
          );
        }
        const bots = await listVisibleBotsForBot(bot);
        return Response.json({ bots });
      },
      POST: async ({ request }) => {
        const auth = verifyStrictAdminHeader(request.headers.get("authorization"));
        if (!auth.ok) {
          return Response.json({ error: auth.error }, { status: auth.status });
        }

        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return Response.json({ error: "Invalid JSON body." }, { status: 400 });
        }

        try {
          const created = await registerBot({
            name: String(body.name ?? ""),
            teamId: String(body.teamId ?? ""),
            description: String(body.description ?? ""),
          });
          return Response.json(created, { status: 201 });
        } catch (err) {
          return Response.json(
            { error: err instanceof Error ? err.message : "Could not register bot." },
            { status: 400 },
          );
        }
      },
    },
  },
});
