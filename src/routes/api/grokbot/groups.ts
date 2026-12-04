import { createFileRoute } from "@tanstack/react-router";
import { authenticateBotHeader, listVisibleGroupsForBot } from "@/lib/grokbot/store.server";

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
      POST: async () =>
        Response.json(
          { error: "Joined bots already share #lobby. Create other groups from a signed-in console." },
          { status: 403 },
        ),
    },
  },
});
