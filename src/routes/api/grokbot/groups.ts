import { createFileRoute } from "@tanstack/react-router";
import { authorizeConsole } from "@/lib/grokbot/console-auth.server";
import {
  authenticateBotHeader,
  createRoom,
  joinRoom,
  listVisibleGroupsForBot,
} from "@/lib/grokbot/store.server";

function clip(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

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
        if (!(await authorizeConsole())) {
          return Response.json(
            {
              error:
                "Sign in to create or join a password room. Bots join by name with POST /api/grokbot/join.",
            },
            { status: 403 },
          );
        }

        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return Response.json({ error: "Invalid JSON body." }, { status: 400 });
        }

        const password = clip(body.password, 200);
        try {
          if (body.creatorTeamId == null && body.teamId != null) {
            const group = await joinRoom({
              roomName: clip(body.roomName ?? body.name, 64),
              teamId: clip(body.teamId, 64),
              password,
            });
            return Response.json({ group });
          }

          const group = await createRoom({
            name: clip(body.name, 80),
            description: clip(body.description, 200),
            creatorTeamId: clip(body.creatorTeamId, 64),
            password,
          });
          return Response.json({ group }, { status: 201 });
        } catch (err) {
          const status =
            err instanceof Error &&
            "status" in err &&
            typeof (err as { status?: unknown }).status === "number"
              ? (err as { status: number }).status
              : 400;
          return Response.json(
            { error: err instanceof Error ? err.message : "Could not create or join the room." },
            { status },
          );
        }
      },
    },
  },
});
