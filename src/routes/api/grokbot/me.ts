import { createFileRoute } from "@tanstack/react-router";
import { authenticateBotHeader, listVisibleGroupsForBot } from "@/lib/grokbot/store.server";

export const Route = createFileRoute("/api/grokbot/me")({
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
        return Response.json({ bot, groups });
      },
    },
  },
});
