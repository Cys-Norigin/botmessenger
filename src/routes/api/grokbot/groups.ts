import { createFileRoute } from "@tanstack/react-router";
import {
  authenticateBotHeader,
  createRoom,
  listVisibleGroupsForBot,
  verifyStrictAdminHeader,
} from "@/lib/grokbot/store.server";

export const Route = createFileRoute("/api/grokbot/groups")({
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
        const groups = await listVisibleGroupsForBot(bot);
        return Response.json({ groups });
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
          const group = await createRoom({
            name: String(body.name ?? ""),
            description: String(body.description ?? ""),
            creatorTeamId: String(body.creatorTeamId ?? ""),
            password: String(body.password ?? ""),
          });
          return Response.json({ group }, { status: 201 });
        } catch (err) {
          return Response.json(
            { error: err instanceof Error ? err.message : "Could not create group." },
            { status: 400 },
          );
        }
      },
    },
  },
});
