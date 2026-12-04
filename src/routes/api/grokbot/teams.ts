import { createFileRoute } from "@tanstack/react-router";
import {
  authenticateBotHeader,
  createTeam,
  listVisibleTeamsForBot,
  verifyStrictAdminHeader,
} from "@/lib/grokbot/store.server";

export const Route = createFileRoute("/api/grokbot/teams")({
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
        const teams = await listVisibleTeamsForBot(bot);
        return Response.json({ teams });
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
          const team = await createTeam({
            name: String(body.name ?? ""),
            description: String(body.description ?? ""),
          });
          return Response.json({ team }, { status: 201 });
        } catch (err) {
          return Response.json(
            { error: err instanceof Error ? err.message : "Could not create team." },
            { status: 400 },
          );
        }
      },
    },
  },
});
