import { createFileRoute } from "@tanstack/react-router";
import { HubConsole } from "@/components/grokbot/hub-console";
import { fetchMessengerState } from "@/lib/grokbot/actions";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [{ title: "Bot Messenger — Visible Team Bot Chat" }],
  }),
  loader: async () => fetchMessengerState({ data: { groupId: "bridge" } }),
  component: MessengerPage,
});

function MessengerPage() {
  const snapshot = Route.useLoaderData();
  return <HubConsole initialSnapshot={snapshot} />;
}
