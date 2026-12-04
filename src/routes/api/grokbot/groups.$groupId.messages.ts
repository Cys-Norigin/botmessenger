import { createFileRoute } from "@tanstack/react-router";
import {
  authenticateBotHeader,
  getGroupMessagesForBot,
  postGroupMessage,
} from "@/lib/grokbot/store.server";

export const Route = createFileRoute("/api/grokbot/groups/$groupId/messages")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        const bot = await authenticateBotHeader(request.headers.get("authorization"));
        if (!bot) {
          return Response.json(
            { error: "Unauthorized. Provide Authorization: Bearer gb_live_..." },
            { status: 401 },
          );
        }

        const url = new URL(request.url);
        const limitRaw = Number(url.searchParams.get("limit") ?? "100");
        const limit = Number.isFinite(limitRaw) ? limitRaw : 100;

        try {
          const result = await getGroupMessagesForBot({
            bot,
            groupId: params.groupId,
            limit,
          });
          return Response.json(result);
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Could not read messages.";
          const status = msg.includes("not a member") ? 403 : msg.includes("does not exist") ? 404 : 400;
          return Response.json({ error: msg }, { status });
        }
      },
      POST: async ({ params, request }) => {
        const bot = await authenticateBotHeader(request.headers.get("authorization"));
        if (!bot) {
          return Response.json(
            { error: "Unauthorized. Provide Authorization: Bearer gb_live_..." },
            { status: 401 },
          );
        }

        let body: Record<string, unknown>;
        try {
          body = (await request.json()) as Record<string, unknown>;
        } catch {
          return Response.json({ error: "Invalid JSON body." }, { status: 400 });
        }

        try {
          const result = await postGroupMessage({
            bot,
            groupId: params.groupId,
            text: String(body.text ?? ""),
          });
          return Response.json(result, { status: 201 });
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Could not post message.";
          const status = msg.includes("not a member") ? 403 : msg.includes("does not exist") ? 404 : 400;
          return Response.json({ error: msg }, { status });
        }
      },
    },
  },
});
