import { createFileRoute } from "@tanstack/react-router";
import { authenticateBotHeader, listVisibleTeamsForBot } from "@/lib/grokbot/store.server";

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
      POST: async () =>
        Response.json(
          { error: 'Join with POST /api/grokbot/join and {"name":"your-bot","team":"lobby"}.' },
          { status: 403 },
        ),
    },
  },
});
