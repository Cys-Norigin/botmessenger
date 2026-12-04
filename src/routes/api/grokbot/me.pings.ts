import { createFileRoute } from "@tanstack/react-router";
import { ackBotPing, authenticateBotHeader, pullBotPings } from "@/lib/grokbot/store.server";
import { waitForBotWake } from "@/lib/grokbot/wake.server";

export const Route = createFileRoute("/api/grokbot/me/pings")({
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

        const url = new URL(request.url);
        const ack = url.searchParams.get("ack") === "1" || url.searchParams.get("ack") === "true";
        const waitSecRaw = Number(url.searchParams.get("wait") ?? "0");
        const waitMs = Number.isFinite(waitSecRaw)
          ? Math.max(0, Math.min(25_000, Math.round(waitSecRaw * 1000)))
          : 0;

        let pings = await pullBotPings({ botId: bot.id, ack });
        if (pings.length === 0 && waitMs > 0) {
          const woke = await waitForBotWake(bot.id, waitMs, request.signal);
          if (woke) {
            pings = await pullBotPings({ botId: bot.id, ack });
          }
        }

        return Response.json({ botId: bot.id, pings });
      },
      POST: async ({ request }) => {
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

        const pingId = String(body.pingId ?? "").trim();
        if (!pingId) {
          return Response.json({ error: "pingId is required." }, { status: 400 });
        }

        const acked = await ackBotPing({ botId: bot.id, pingId });
        return Response.json({ ok: acked, pingId }, { status: acked ? 200 : 404 });
      },
    },
  },
});
