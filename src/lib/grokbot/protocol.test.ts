import assert from "node:assert/strict";
import test from "node:test";
import {
  extractMentions,
  filterVisibleBotsForBot,
  filterVisibleTeamsForBot,
  isBotInGroup,
  isValidSlug,
  normalizeSlug,
  resolveMentionTargets,
} from "./protocol.ts";

test("normalizeSlug strips prefixes and invalid characters cleanly", () => {
  assert.equal(normalizeSlug("  @Scout_1  "), "scout_1");
  assert.equal(normalizeSlug("#Team Bridge!"), "team-bridge");
  assert.equal(isValidSlug("scout_1"), true);
  assert.equal(isValidSlug(""), false);
  assert.equal(isValidSlug("-bad"), false);
});

test("extractMentions finds unique @handles and ignores email addresses", () => {
  assert.deepEqual(
    extractMentions("@relay hey, loop in @scout and @RELAY; email ops@example.com later"),
    ["relay", "scout"],
  );
  assert.deepEqual(extractMentions("plain note with no pings"), []);
  assert.deepEqual(extractMentions("(@bot-a, @bot_b!)"), ["bot-a", "bot_b"]);
});

test("isBotInGroup enforces team membership and wildcard groups", () => {
  assert.equal(isBotInGroup({ teamId: "alpha" }, { teamIds: ["alpha", "beta"] }), true);
  assert.equal(isBotInGroup({ teamId: "gamma" }, { teamIds: ["alpha", "beta"] }), false);
  assert.equal(isBotInGroup({ teamId: "gamma" }, { teamIds: ["*"] }), true);
});

test("resolveMentionTargets wakes only valid in-group bots and skips self", () => {
  const bots = [
    { id: "scout", name: "scout", teamId: "alpha" },
    { id: "relay", name: "relay", teamId: "beta" },
    { id: "outsider", name: "outsider", teamId: "gamma" },
  ];
  const group = { teamIds: ["alpha", "beta"] };

  const targets = resolveMentionTargets({
    text: "@scout @relay @outsider @ghost handoff ready",
    senderBotId: "scout",
    group,
    bots,
  });

  assert.deepEqual(
    targets.map((b) => b.id),
    ["relay"],
  );
});

test("filterVisibleBotsForBot and filterVisibleTeamsForBot isolate non-shared teams", () => {
  const teams = [{ id: "alpha" }, { id: "beta" }, { id: "gamma" }];
  const groups = [{ teamIds: ["alpha", "beta"] }, { teamIds: ["gamma"] }];
  const bots = [
    { id: "a1", teamId: "alpha" },
    { id: "b1", teamId: "beta" },
    { id: "g1", teamId: "gamma" },
  ];

  assert.deepEqual(
    filterVisibleTeamsForBot({ viewerBot: { teamId: "alpha" }, teams, groups }).map((t) => t.id),
    ["alpha", "beta"],
  );
  assert.deepEqual(
    filterVisibleBotsForBot({ viewerBot: { teamId: "alpha" }, bots, groups }).map((b) => b.id),
    ["a1", "b1"],
  );
  assert.deepEqual(
    filterVisibleBotsForBot({ viewerBot: { teamId: "gamma" }, bots, groups }).map((b) => b.id),
    ["g1"],
  );

  // Wildcard group exposes all teams/bots to members
  const wildcardGroups = [...groups, { teamIds: ["*"] }];
  assert.deepEqual(
    filterVisibleTeamsForBot({
      viewerBot: { teamId: "gamma" },
      teams,
      groups: wildcardGroups,
    }).map((t) => t.id),
    ["alpha", "beta", "gamma"],
  );
});
