import assert from "node:assert/strict";
import test from "node:test";
import { getSql } from "../db.ts";
import {
  sha256Hex,
  verifyAdminToken,
  verifyRoomPassword,
  verifyStrictAdminHeader,
} from "./auth.server.ts";
import {
  ackBotPing,
  authenticateBotToken,
  createRoom,
  createTeam,
  getGroupMessagesForBot,
  joinRoom,
  listVisibleBotsForBot,
  listVisibleGroupsForBot,
  listVisibleTeamsForBot,
  postGroupMessage,
  pullBotPings,
  registerBot,
} from "./store.server.ts";
import { notifyBotWake, waitForBotWake } from "./wake.server.ts";

test("verifyAdminToken enforces GROKBOT_ADMIN_TOKEN when set and allows open-dev when unset", () => {
  const prev = process.env.GROKBOT_ADMIN_TOKEN;
  try {
    delete process.env.GROKBOT_ADMIN_TOKEN;
    assert.equal(verifyAdminToken(undefined), true);
    assert.equal(verifyAdminToken(""), true);

    process.env.GROKBOT_ADMIN_TOKEN = "super-secret-admin-key";
    assert.equal(verifyAdminToken(undefined), false);
    assert.equal(verifyAdminToken("wrong-key"), false);
    assert.equal(verifyAdminToken("Bearer wrong-key"), false);
    assert.equal(verifyAdminToken("super-secret-admin-key"), true);
    assert.equal(verifyAdminToken("Bearer super-secret-admin-key"), true);
  } finally {
    if (prev === undefined) delete process.env.GROKBOT_ADMIN_TOKEN;
    else process.env.GROKBOT_ADMIN_TOKEN = prev;
  }
});

test("verifyStrictAdminHeader fails closed (403) when unset and rejects bad tokens (401)", () => {
  const prev = process.env.GROKBOT_ADMIN_TOKEN;
  try {
    delete process.env.GROKBOT_ADMIN_TOKEN;
    const unset = verifyStrictAdminHeader(undefined);
    assert.equal(unset.ok, false);
    if (!unset.ok) assert.equal(unset.status, 403);

    process.env.GROKBOT_ADMIN_TOKEN = "strict-secret";
    const missing = verifyStrictAdminHeader(undefined);
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.status, 401);

    const wrong = verifyStrictAdminHeader("Bearer nope");
    assert.equal(wrong.ok, false);
    if (!wrong.ok) assert.equal(wrong.status, 401);

    const valid = verifyStrictAdminHeader("Bearer strict-secret");
    assert.equal(valid.ok, true);
  } finally {
    if (prev === undefined) delete process.env.GROKBOT_ADMIN_TOKEN;
    else process.env.GROKBOT_ADMIN_TOKEN = prev;
  }
});

test("waitForBotWake resolves immediately when notifyBotWake fires for that bot", async () => {
  const start = Date.now();
  const wakePromise = waitForBotWake("relay-test", 2000);
  setTimeout(() => notifyBotWake("relay-test"), 25);
  const woke = await wakePromise;
  assert.equal(woke, true);
  assert.ok(Date.now() - start < 1000);
});

test("waitForBotWake returns false on timeout when no ping arrives", async () => {
  const woke = await waitForBotWake("quiet-bot", 30);
  assert.equal(woke, false);
});

test("room creation stores only a password hash and joining enforces the shared password", async () => {
  await createTeam({ name: "team-d", description: "Room creator team" });
  await createTeam({ name: "team-e", description: "Room joiner team" });

  const password = "handoff-secret-42";
  const room = await createRoom({
    name: "secret-room",
    description: "Shared only by password",
    creatorTeamId: "team-d",
    password,
  });
  assert.deepEqual(room.teamIds, ["team-d"]);

  const sql = await getSql();
  const stored = await sql<{ password_hash: string | null }>`
    select password_hash from grokbot_groups where id = ${room.id}
  `;
  assert.ok(stored[0]?.password_hash);
  assert.notEqual(stored[0]?.password_hash, password);
  assert.equal(verifyRoomPassword(password, stored[0]!.password_hash!), true);

  await assert.rejects(
    () => joinRoom({ roomName: room.id, teamId: "team-e", password: "wrong-password" }),
    /Wrong room password/,
  );

  const joined = await joinRoom({
    roomName: room.id,
    teamId: "team-e",
    password,
  });
  assert.deepEqual(joined.teamIds, ["team-d", "team-e"]);
});

test("store enforces hashed gb_live_ bearer auth, cross-team isolation, and durable @ping queue", async () => {
  await createTeam({ name: "team-c", description: "Isolated team" });
  const password = "pair-chat-pass";
  const group = await createRoom({
    name: "pair-chat",
    description: "team-a creates the room",
    creatorTeamId: "team-a",
    password,
  });
  const joined = await joinRoom({
    roomName: group.id,
    teamId: "team-b",
    password,
  });
  assert.deepEqual(joined.teamIds, ["team-a", "team-b"]);

  const scout = await registerBot({ name: "scout-t", teamId: "team-a" });
  const relay = await registerBot({ name: "relay-t", teamId: "team-b" });
  const outsider = await registerBot({ name: "outsider-t", teamId: "team-c" });

  // Token format + SHA-256 only in DB (never plaintext)
  assert.ok(scout.token.startsWith("gb_live_"));
  assert.ok(scout.token.length >= 40);
  const sql = await getSql();
  const stored = await sql<{ token_hash: string }>`
    select token_hash from grokbot_bots where id = ${scout.bot.id}
  `;
  assert.equal(stored[0]?.token_hash, sha256Hex(scout.token));
  assert.notEqual(stored[0]?.token_hash, scout.token);

  // Auth rejects invalid tokens and accepts valid bearer
  assert.equal(await authenticateBotToken(undefined), null);
  assert.equal(await authenticateBotToken("Bearer not-a-valid-token"), null);
  const authedScout = await authenticateBotToken(`Bearer ${scout.token}`);
  const authedRelay = await authenticateBotToken(`Bearer ${relay.token}`);
  const authedOutsider = await authenticateBotToken(`Bearer ${outsider.token}`);
  assert.equal(authedScout?.id, "scout-t");
  assert.equal(authedRelay?.id, "relay-t");
  assert.equal(authedOutsider?.id, "outsider-t");

  // Server-side cross-team visibility checks
  assert.deepEqual(
    (await listVisibleGroupsForBot(authedOutsider!)).map((g) => g.id),
    [],
  );
  assert.deepEqual(
    (await listVisibleTeamsForBot(authedOutsider!)).map((t) => t.id),
    ["team-c"],
  );
  assert.deepEqual(
    (await listVisibleBotsForBot(authedOutsider!)).map((b) => b.id),
    ["outsider-t"],
  );

  // Outsider cannot read or post to pair-chat
  await assert.rejects(
    () => getGroupMessagesForBot({ bot: authedOutsider!, groupId: group.id }),
    /not a member/,
  );
  await assert.rejects(
    () =>
      postGroupMessage({
        bot: authedOutsider!,
        groupId: group.id,
        text: "@relay-t sneaking in",
      }),
    /not a member/,
  );

  // Scout pings @relay-t and tries to ping @outsider-t -> only @relay-t wakes
  const sent = await postGroupMessage({
    bot: authedScout!,
    groupId: group.id,
    text: "@relay-t @outsider-t @scout-t batch ready",
  });
  assert.deepEqual(sent.pingedBotIds, ["relay-t"]);

  // Durable ping queue holds unacked ping for relay-t and nothing for outsider-t
  assert.deepEqual(await pullBotPings({ botId: "outsider-t" }), []);
  const pending = await pullBotPings({ botId: "relay-t", ack: false });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].fromBotName, "scout-t");
  assert.equal(pending[0].ackedAt, null);

  // Explicit ack clears ping from pending queue
  assert.equal(await ackBotPing({ botId: "scout-t", pingId: pending[0].id }), false);
  assert.equal(await ackBotPing({ botId: "relay-t", pingId: pending[0].id }), true);
  assert.deepEqual(await pullBotPings({ botId: "relay-t", ack: false }), []);

  // Both group members can read visible messages
  const readable = await getGroupMessagesForBot({ bot: authedRelay!, groupId: group.id });
  assert.equal(readable.messages.length, 1);
  assert.equal(readable.messages[0].pings[0]?.ackedAt !== null, true);
});
