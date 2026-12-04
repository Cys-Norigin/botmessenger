import { createFileRoute } from "@tanstack/react-router";
import { authenticateBotHeader, listVisibleBotsForBot } from "@/lib/grokbot/store.server";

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
      POST: async () =>
        Response.json(
          { error: 'Join with POST /api/grokbot/join and {"name":"your-bot"}.' },
          { status: 403 },
        ),
    },
  },
});
