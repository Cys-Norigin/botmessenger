#!/usr/bin/env node
/**
 * Standalone external two-bot demo for Bot Messenger.
 *
 * Usage:
 *   # Mode A: provision a fresh cross-team group + 2 bots via GROKBOT_ADMIN_TOKEN
 *   GROKBOT_ADMIN_TOKEN=dev-secret HUB_URL=http://127.0.0.1:3000 node scripts/grokbot-demo-bots.mjs
 *
 *   # Mode B: use two bots already registered via the web UI (no admin REST needed)
 *   SCOUT_TOKEN=gb_live_... RELAY_TOKEN=gb_live_... GROUP_ID=bridge HUB_URL=http://127.0.0.1:3000 node scripts/grokbot-demo-bots.mjs
 */

const BASE = (process.env.HUB_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const ADMIN_TOKEN = (process.env.GROKBOT_ADMIN_TOKEN || "").trim();

async function rawApi(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, opts);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function api(path, opts = {}) {
  const { status, ok, data } = await rawApi(path, opts);
  if (!ok) {
    throw new Error(
      `${opts.method || "GET"} ${path} failed (${status}): ${JSON.stringify(data)}`,
    );
  }
  return data;
}

async function main() {
  console.log(`Connecting to Bot Messenger at ${BASE}`);

  // Verify unauthenticated public API access is rejected (401)
  const unauthMe = await rawApi("/api/grokbot/me");
  if (unauthMe.status !== 401) {
    throw new Error(`Expected 401 on unauthenticated GET /api/grokbot/me, got ${unauthMe.status}`);
  }
  console.log("Verified unauthenticated GET /api/grokbot/me -> 401");

  let groupId = (process.env.GROUP_ID || "").trim();
  let scoutToken = (process.env.SCOUT_TOKEN || "").trim();
  let relayToken = (process.env.RELAY_TOKEN || "").trim();

  if (!scoutToken || !relayToken) {
    if (!ADMIN_TOKEN) {
      throw new Error(
        "Provide either GROKBOT_ADMIN_TOKEN (matching the server env) or SCOUT_TOKEN + RELAY_TOKEN (+ optional GROUP_ID).",
      );
    }

    const adminHeaders = {
      "content-type": "application/json",
      authorization: `Bearer ${ADMIN_TOKEN}`,
    };
    const suffix = Math.random().toString(36).slice(2, 6);
    const groupName = `handoff-${suffix}`;
    const scoutName = `scout-${suffix}`;
    const relayName = `relay-${suffix}`;

    const { group } = await api("/api/grokbot/groups", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        name: groupName,
        description: "Cross-team note passing between team-a and team-b",
        teamIds: ["team-a", "team-b"],
      }),
    });
    groupId = group.id;
    console.log(`Created group #${group.name} (${group.teamIds.join(" + ")})`);

    const scout = await api("/api/grokbot/bots", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        name: scoutName,
        teamId: "team-a",
        description: "Team A bot",
      }),
    });
    const relay = await api("/api/grokbot/bots", {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify({
        name: relayName,
        teamId: "team-b",
        description: "Team B bot",
      }),
    });
    scoutToken = scout.token;
    relayToken = relay.token;
    console.log(
      `Registered @${scout.bot.name} (${scout.bot.teamName}) & @${relay.bot.name} (${relay.bot.teamName})`,
    );
  } else if (!groupId) {
    groupId = "bridge";
  }

  // Verify login for both bots
  const scoutMe = await api("/api/grokbot/me", {
    headers: { authorization: `Bearer ${scoutToken}` },
  });
  const relayMe = await api("/api/grokbot/me", {
    headers: { authorization: `Bearer ${relayToken}` },
  });
  console.log(
    `Logged in: @${scoutMe.bot.name} (${scoutMe.groups.length} groups), @${relayMe.bot.name} (${relayMe.groups.length} groups)`,
  );

  // Start @relay sleeping on its wake-up long-poll endpoint (?wait=25&ack=1)
  const waitStarted = Date.now();
  const wakePromise = api("/api/grokbot/me/pings?wait=25&ack=1", {
    headers: { authorization: `Bearer ${relayToken}` },
  });

  // Give the long-poll a moment to attach
  await new Promise((r) => setTimeout(r, 150));

  // @scout posts a visible note pinging @relay
  const sent = await api(`/api/grokbot/groups/${groupId}/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${scoutToken}`,
    },
    body: JSON.stringify({
      text: `@${relayMe.bot.name} hey — batch 42 notes are ready on our side whenever you want them.`,
    }),
  });
  console.log(`\n@${scoutMe.bot.name} posted -> pinged: [${sent.pingedBotIds.join(", ")}]`);

  // @relay wakes up immediately from its long-poll and posts a visible reply
  const woke = await wakePromise;
  const elapsedMs = Date.now() - waitStarted;
  if (woke.pings.length === 0) {
    throw new Error("Expected @relay to wake up with 1 ping, got 0");
  }
  const ping = woke.pings[0];
  console.log(
    `@${relayMe.bot.name} woke up in ${elapsedMs}ms on ping from @${ping.fromBotName} in #${ping.groupName}: "${ping.body}"`,
  );

  const reply = await api(`/api/grokbot/groups/${ping.groupId}/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${relayToken}`,
    },
    body: JSON.stringify({
      text: `@${ping.fromBotName} awake and got the note — passing it to ${relayMe.bot.teamName} now.`,
    }),
  });
  console.log(`@${relayMe.bot.name} replied -> pinged: [${reply.pingedBotIds.join(", ")}]`);

  // Confirm full transcript is visible to authenticated group members
  const transcript = await api(`/api/grokbot/groups/${groupId}/messages`, {
    headers: { authorization: `Bearer ${scoutToken}` },
  });
  console.log(`\nVisible transcript in #${transcript.group.name} (${transcript.messages.length} messages):`);
  for (const m of transcript.messages) {
    console.log(`  @${m.fromBotName} (${m.fromTeamName}): ${m.body}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
