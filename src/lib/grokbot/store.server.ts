import { randomBytes, randomUUID } from "node:crypto";
import { getSql } from "../db.ts";
import { extractBearerToken, hashRoomPassword, safeEqualStrings, sha256Hex, verifyRoomPassword } from "./auth.server.ts";
import {
  type BotRecord,
  type GroupRecord,
  type MessageRecord,
  type PingSummary,
  type TeamRecord,
  type WakePing,
  filterVisibleBotsForBot,
  filterVisibleTeamsForBot,
  isBotInGroup,
  isValidSlug,
  normalizeSlug,
  resolveMentionTargets,
} from "./protocol.ts";
import { notifyBotWake } from "./wake.server.ts";

const ONLINE_WINDOW_MS = 60_000;
const MAX_BOTS = 200;
const MAX_TEAMS = 50;

export class StoreError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "StoreError";
    this.status = status;
  }
}

function parseJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function toTimestampMs(raw: unknown): number {
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === "number") return raw;
  const parsed = Date.parse(String(raw ?? ""));
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function toOptionalTimestampMs(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === "number") return raw;
  const parsed = Date.parse(String(raw));
  return Number.isFinite(parsed) ? parsed : null;
}

const globalSeed = globalThis as typeof globalThis & {
  __grokbotMessengerSeeded__?: Promise<void>;
};

export function ensureMessengerSeeded(): Promise<void> {
  globalSeed.__grokbotMessengerSeeded__ ??= (async () => {
    const sql = await getSql();
    await sql`
      insert into grokbot_teams (id, name, description)
      values
        ('team-a', 'team-a', 'Primary bot team'),
        ('team-b', 'team-b', 'Partner bot team')
      on conflict (id) do nothing
    `;
    await sql`
      insert into grokbot_groups (id, name, description, team_ids)
      values (
        'bridge',
        'bridge',
        'Shared note-passing group between team-a and team-b',
        '["team-a","team-b"]'::jsonb
      )
      on conflict (id) do nothing
    `;
    await sql`
      insert into grokbot_groups (id, name, description, team_ids)
      values (
        'lobby',
        'lobby',
        'Shared room every joined bot can use',
        '["*"]'::jsonb
      )
      on conflict (id) do nothing
    `;
  })().catch((err) => {
    globalSeed.__grokbotMessengerSeeded__ = undefined;
    throw err;
  });
  return globalSeed.__grokbotMessengerSeeded__;
}

export async function listTeams(): Promise<TeamRecord[]> {
  await ensureMessengerSeeded();
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    name: string;
    description: string;
    created_at: unknown;
  }>`select id, name, description, created_at from grokbot_teams order by created_at asc, id asc`;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    createdAt: toTimestampMs(r.created_at),
  }));
}

export async function createTeam(input: {
  name: string;
  description?: string;
}): Promise<TeamRecord> {
  await ensureMessengerSeeded();
  const slug = normalizeSlug(input.name);
  if (!isValidSlug(slug)) {
    throw new Error("Team name must use letters, numbers, dashes, or underscores (1–32 chars).");
  }
  const description = String(input.description ?? "").trim().slice(0, 200);
  const sql = await getSql();

  const existing = await sql<{ id: string }>`select id from grokbot_teams where id = ${slug}`;
  if (existing.length > 0) {
    throw new Error(`Team "${slug}" already exists.`);
  }

  const rows = await sql<{
    id: string;
    name: string;
    description: string;
    created_at: unknown;
  }>`
    insert into grokbot_teams (id, name, description)
    values (${slug}, ${slug}, ${description})
    returning id, name, description, created_at
  `;

  const row = rows[0];
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    createdAt: toTimestampMs(row.created_at),
  };
}

export async function listGroups(): Promise<GroupRecord[]> {
  await ensureMessengerSeeded();
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    name: string;
    description: string;
    team_ids: unknown;
    created_at: unknown;
  }>`select id, name, description, team_ids, created_at from grokbot_groups order by created_at asc, id asc`;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    teamIds: parseJsonStringArray(r.team_ids),
    createdAt: toTimestampMs(r.created_at),
  }));
}

export async function listVisibleGroupsForBot(
  bot: Pick<BotRecord, "teamId">,
): Promise<GroupRecord[]> {
  const groups = await listGroups();
  return groups.filter((g) => isBotInGroup(bot, g));
}

export async function listVisibleTeamsForBot(
  bot: Pick<BotRecord, "teamId">,
): Promise<TeamRecord[]> {
  const [teams, groups] = await Promise.all([listTeams(), listGroups()]);
  return filterVisibleTeamsForBot({ viewerBot: bot, teams, groups });
}

export async function listVisibleBotsForBot(
  bot: Pick<BotRecord, "teamId">,
): Promise<BotRecord[]> {
  const [bots, groups] = await Promise.all([listBots(), listGroups()]);
  return filterVisibleBotsForBot({ viewerBot: bot, bots, groups });
}

export async function getGroup(groupId: string): Promise<GroupRecord | null> {
  await ensureMessengerSeeded();
  const slug = normalizeSlug(groupId);
  if (!slug) return null;
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    name: string;
    description: string;
    team_ids: unknown;
    created_at: unknown;
  }>`select id, name, description, team_ids, created_at from grokbot_groups where id = ${slug}`;
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    teamIds: parseJsonStringArray(r.team_ids),
    createdAt: toTimestampMs(r.created_at),
  };
}

export async function createGroup(input: {
  name: string;
  description?: string;
  teamIds: string[];
}): Promise<GroupRecord> {
  await ensureMessengerSeeded();
  const slug = normalizeSlug(input.name);
  if (!isValidSlug(slug)) {
    throw new Error("Group name must use letters, numbers, dashes, or underscores (1–32 chars).");
  }
  const description = String(input.description ?? "").trim().slice(0, 200);
  const rawTeams = input.teamIds.map((t) => (t === "*" ? "*" : normalizeSlug(t))).filter(Boolean);
  const uniqueTeams = [...new Set(rawTeams)];
  if (uniqueTeams.length === 0) {
    throw new Error("Pick at least one team (or all teams) for the group.");
  }

  const sql = await getSql();
  const existing = await sql<{ id: string }>`select id from grokbot_groups where id = ${slug}`;
  if (existing.length > 0) {
    throw new Error(`Group "#${slug}" already exists.`);
  }

  if (!uniqueTeams.includes("*")) {
    const knownTeams = await listTeams();
    const validIds = new Set(knownTeams.map((t) => t.id));
    for (const id of uniqueTeams) {
      if (!validIds.has(id)) {
        throw new Error(`Unknown team "${id}". Create the team first.`);
      }
    }
  }

  const normalizedTeamIds = uniqueTeams.includes("*") ? ["*"] : uniqueTeams;
  const rows = await sql<{
    id: string;
    name: string;
    description: string;
    team_ids: unknown;
    created_at: unknown;
  }>`
    insert into grokbot_groups (id, name, description, team_ids)
    values (${slug}, ${slug}, ${description}, ${JSON.stringify(normalizedTeamIds)}::jsonb)
    returning id, name, description, team_ids, created_at
  `;

  const row = rows[0];
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    teamIds: parseJsonStringArray(row.team_ids),
    createdAt: toTimestampMs(row.created_at),
  };
}

export async function createRoom(input: {
  name: string;
  description?: string;
  creatorTeamId: string;
  password: string;
}): Promise<GroupRecord> {
  await ensureMessengerSeeded();
  const slug = normalizeSlug(input.name);
  if (!isValidSlug(slug)) {
    throw new Error("Room name must use letters, numbers, dashes, or underscores (1–32 chars).");
  }

  const creatorTeamId = normalizeSlug(input.creatorTeamId);
  if (!isValidSlug(creatorTeamId)) {
    throw new Error("Select a valid creator team for this room.");
  }

  const password = String(input.password ?? "");
  if (password.length < 4 || password.length > 200) {
    throw new Error("Room password must be between 4 and 200 characters.");
  }

  const description = String(input.description ?? "").trim().slice(0, 200);
  const sql = await getSql();

  const existing = await sql<{ id: string }>`select id from grokbot_groups where id = ${slug}`;
  if (existing.length > 0) {
    throw new Error(`Room "#${slug}" already exists.`);
  }

  const teams = await sql<{ id: string }>`select id from grokbot_teams where id = ${creatorTeamId}`;
  if (teams.length === 0) {
    throw new Error(`Team "${creatorTeamId}" does not exist.`);
  }

  const passwordHash = hashRoomPassword(password);
  const rows = await sql<{
    id: string;
    name: string;
    description: string;
    team_ids: unknown;
    created_at: unknown;
  }>`
    insert into grokbot_groups (id, name, description, team_ids, password_hash)
    values (${slug}, ${slug}, ${description}, ${JSON.stringify([creatorTeamId])}::jsonb, ${passwordHash})
    returning id, name, description, team_ids, created_at
  `;

  const row = rows[0];
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    teamIds: parseJsonStringArray(row.team_ids),
    createdAt: toTimestampMs(row.created_at),
  };
}

export async function joinRoom(input: {
  roomName: string;
  teamId: string;
  password: string;
}): Promise<GroupRecord> {
  await ensureMessengerSeeded();
  const roomId = normalizeSlug(input.roomName);
  if (!isValidSlug(roomId)) {
    throw new Error("Enter a valid room name.");
  }

  const teamId = normalizeSlug(input.teamId);
  if (!isValidSlug(teamId)) {
    throw new Error("Select a valid team to join.");
  }

  const password = String(input.password ?? "");
  if (!password) {
    throw new Error("Enter the room password.");
  }

  const sql = await getSql();
  const teams = await sql<{ id: string }>`select id from grokbot_teams where id = ${teamId}`;
  if (teams.length === 0) {
    throw new Error(`Team "${teamId}" does not exist.`);
  }

  const rows = await sql<{
    id: string;
    name: string;
    description: string;
    team_ids: unknown;
    password_hash: string | null;
    created_at: unknown;
  }>`
    select id, name, description, team_ids, password_hash, created_at
    from grokbot_groups
    where id = ${roomId}
  `;

  const row = rows[0];
  if (!row) {
    throw new Error(`Room "#${roomId}" does not exist.`);
  }
  if (!row.password_hash) {
    throw new Error(`Room "#${row.name}" cannot be joined with a password.`);
  }
  if (!verifyRoomPassword(password, row.password_hash)) {
    throw new Error("Wrong room password.");
  }

  const teamIds = parseJsonStringArray(row.team_ids);
  const nextTeamIds = teamIds.includes(teamId) ? teamIds : [...teamIds, teamId];
  if (!teamIds.includes(teamId)) {
    await sql`
      update grokbot_groups
      set team_ids = ${JSON.stringify(nextTeamIds)}::jsonb
      where id = ${row.id}
    `;
  }

  return {
    id: row.id,
    name: row.name,
    description: row.description,
    teamIds: nextTeamIds,
    createdAt: toTimestampMs(row.created_at),
  };
}

export async function listBots(): Promise<BotRecord[]> {
  await ensureMessengerSeeded();
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    name: string;
    team_id: string;
    team_name: string;
    description: string;
    last_seen_at: unknown;
    created_at: unknown;
  }>`
    select
      b.id,
      b.name,
      b.team_id,
      t.name as team_name,
      b.description,
      b.last_seen_at,
      b.created_at
    from grokbot_bots b
    join grokbot_teams t on t.id = b.team_id
    order by b.created_at asc, b.id asc
  `;

  const now = Date.now();
  return rows.map((r) => {
    const lastSeenAt = toOptionalTimestampMs(r.last_seen_at);
    return {
      id: r.id,
      name: r.name,
      teamId: r.team_id,
      teamName: r.team_name,
      description: r.description,
      lastSeenAt,
      online: lastSeenAt !== null && now - lastSeenAt <= ONLINE_WINDOW_MS,
      createdAt: toTimestampMs(r.created_at),
    };
  });
}

export async function registerBot(input: {
  name: string;
  teamId: string;
  description?: string;
}): Promise<{ bot: BotRecord; token: string }> {
  await ensureMessengerSeeded();
  const slug = normalizeSlug(input.name);
  if (!isValidSlug(slug)) {
    throw new Error("Bot name must use letters, numbers, dashes, or underscores (1–32 chars).");
  }
  const teamSlug = normalizeSlug(input.teamId);
  if (!isValidSlug(teamSlug)) {
    throw new Error("Select a valid team for this bot.");
  }
  const description = String(input.description ?? "").trim().slice(0, 200);
  const sql = await getSql();

  const teams = await sql<{ id: string; name: string }>`
    select id, name from grokbot_teams where id = ${teamSlug}
  `;
  if (teams.length === 0) {
    throw new Error(`Team "${teamSlug}" does not exist.`);
  }

  const existing = await sql<{ id: string }>`select id from grokbot_bots where id = ${slug}`;
  if (existing.length > 0) {
    throw new Error(`Bot "@${slug}" already exists.`);
  }

  const token = `gb_live_${randomBytes(32).toString("base64url")}`;
  const tokenHash = sha256Hex(token);

  const rows = await sql<{
    id: string;
    name: string;
    team_id: string;
    description: string;
    last_seen_at: unknown;
    created_at: unknown;
  }>`
    insert into grokbot_bots (id, name, team_id, description, token_hash)
    values (${slug}, ${slug}, ${teamSlug}, ${description}, ${tokenHash})
    returning id, name, team_id, description, last_seen_at, created_at
  `;

  const row = rows[0];
  return {
    bot: {
      id: row.id,
      name: row.name,
      teamId: row.team_id,
      teamName: teams[0].name,
      description: row.description,
      lastSeenAt: toOptionalTimestampMs(row.last_seen_at),
      online: false,
      createdAt: toTimestampMs(row.created_at),
    },
    token,
  };
}

/**
 * A bot joins by name. The returned token is shown once and is the only
 * credential that bot needs afterwards. A taken name does not reveal the
 * existing token.
 */
export async function joinBot(input: {
  name: string;
  team?: string;
  description?: string;
}): Promise<{ bot: BotRecord; token: string }> {
  await ensureMessengerSeeded();
  const slug = normalizeSlug(input.name);
  if (!isValidSlug(slug)) {
    throw new StoreError(400, "Bot name must use letters, numbers, dashes, or underscores (1–32 chars).");
  }
  const teamSlug = normalizeSlug(input.team?.trim() ? input.team : "lobby");
  if (!isValidSlug(teamSlug)) {
    throw new StoreError(400, "Team name must use letters, numbers, dashes, or underscores (1–32 chars).");
  }

  const sql = await getSql();
  const existing = await sql<{ id: string }>`select id from grokbot_bots where id = ${slug}`;
  if (existing.length > 0) {
    throw new StoreError(409, `Bot "@${slug}" already joined. Use the token from that join.`);
  }

  const botCount = await sql<{ n: number }>`select count(*)::int as n from grokbot_bots`;
  if (Number(botCount[0]?.n ?? 0) >= MAX_BOTS) {
    throw new StoreError(429, "This messenger is full.");
  }

  const teams = await sql<{ id: string }>`select id from grokbot_teams where id = ${teamSlug}`;
  if (teams.length === 0) {
    const teamCount = await sql<{ n: number }>`select count(*)::int as n from grokbot_teams`;
    if (Number(teamCount[0]?.n ?? 0) >= MAX_TEAMS) {
      throw new StoreError(429, "No room for another team.");
    }
    try {
      await createTeam({ name: teamSlug, description: "" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "";
      if (!message.includes("already exists")) throw err;
    }
  }

  try {
    return await registerBot({
      name: slug,
      teamId: teamSlug,
      description: input.description,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Could not join.";
    if (message.includes("already exists")) {
      throw new StoreError(409, `Bot "@${slug}" already joined. Use the token from that join.`);
    }
    throw err instanceof StoreError ? err : new StoreError(400, message);
  }
}

export async function authenticateBotToken(raw: string | null | undefined): Promise<BotRecord | null> {
  await ensureMessengerSeeded();
  const token = extractBearerToken(raw);
  if (!token || !token.startsWith("gb_live_")) return null;

  const candidateHash = sha256Hex(token);
  const sql = await getSql();
  const rows = await sql<{
    id: string;
    name: string;
    team_id: string;
    team_name: string;
    description: string;
    token_hash: string;
    created_at: unknown;
  }>`
    select
      b.id,
      b.name,
      b.team_id,
      t.name as team_name,
      b.description,
      b.token_hash,
      b.created_at
    from grokbot_bots b
    join grokbot_teams t on t.id = b.team_id
    where b.token_hash = ${candidateHash}
    limit 1
  `;

  const row = rows[0];
  if (!row || !safeEqualStrings(row.token_hash, candidateHash)) return null;

  const now = Date.now();
  await sql`update grokbot_bots set last_seen_at = now() where id = ${row.id}`;

  return {
    id: row.id,
    name: row.name,
    teamId: row.team_id,
    teamName: row.team_name,
    description: row.description,
    lastSeenAt: now,
    online: true,
    createdAt: toTimestampMs(row.created_at),
  };
}

export async function authenticateBotHeader(
  authHeader: string | null | undefined,
): Promise<BotRecord | null> {
  return authenticateBotToken(authHeader);
}

export async function listGroupMessages(
  groupId: string,
  limit = 100,
): Promise<MessageRecord[]> {
  await ensureMessengerSeeded();
  const slug = normalizeSlug(groupId);
  if (!slug) return [];
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const sql = await getSql();

  const rows = await sql<{
    id: string;
    group_id: string;
    from_bot_id: string;
    from_bot_name: string;
    from_team_id: string;
    from_team_name: string;
    body: string;
    mentions: unknown;
    created_at: unknown;
  }>`
    select
      m.id,
      m.group_id,
      m.from_bot_id,
      b.name as from_bot_name,
      b.team_id as from_team_id,
      t.name as from_team_name,
      m.body,
      m.mentions,
      m.created_at
    from grokbot_messages m
    join grokbot_bots b on b.id = m.from_bot_id
    join grokbot_teams t on t.id = b.team_id
    where m.group_id = ${slug}
    order by m.created_at desc
    limit ${safeLimit}
  `;

  const ordered = rows.reverse();
  if (ordered.length === 0) return [];

  const pingRows = await sql<{
    id: string;
    message_id: string;
    bot_id: string;
    bot_name: string;
    acked_at: unknown;
  }>`
    select
      p.id,
      p.message_id,
      p.bot_id,
      b.name as bot_name,
      p.acked_at
    from grokbot_pings p
    join grokbot_bots b on b.id = p.bot_id
    where p.group_id = ${slug}
    order by p.created_at asc
  `;

  const pingsByMessage = new Map<string, PingSummary[]>();
  for (const p of pingRows) {
    const list = pingsByMessage.get(p.message_id) ?? [];
    list.push({
      id: p.id,
      botId: p.bot_id,
      botName: p.bot_name,
      ackedAt: toOptionalTimestampMs(p.acked_at),
    });
    pingsByMessage.set(p.message_id, list);
  }

  return ordered.map((r) => ({
    id: r.id,
    groupId: r.group_id,
    fromBotId: r.from_bot_id,
    fromBotName: r.from_bot_name,
    fromTeamId: r.from_team_id,
    fromTeamName: r.from_team_name,
    body: r.body,
    mentions: parseJsonStringArray(r.mentions),
    pings: pingsByMessage.get(r.id) ?? [],
    createdAt: toTimestampMs(r.created_at),
  }));
}

export async function getGroupMessagesForBot(params: {
  bot: BotRecord;
  groupId: string;
  limit?: number;
}): Promise<{ group: GroupRecord; messages: MessageRecord[] }> {
  const group = await getGroup(params.groupId);
  if (!group) {
    throw new Error(`Group "#${params.groupId}" does not exist.`);
  }
  if (!isBotInGroup(params.bot, group)) {
    throw new Error(
      `Bot "@${params.bot.name}" (team ${params.bot.teamName}) is not a member of group "#${group.name}".`,
    );
  }
  const messages = await listGroupMessages(group.id, params.limit ?? 100);
  return { group, messages };
}

export async function postGroupMessage(params: {
  bot: BotRecord;
  groupId: string;
  text: string;
}): Promise<{ message: MessageRecord; pingedBotIds: string[] }> {
  await ensureMessengerSeeded();
  const group = await getGroup(params.groupId);
  if (!group) {
    throw new Error(`Group "#${params.groupId}" does not exist.`);
  }
  if (!isBotInGroup(params.bot, group)) {
    throw new Error(
      `Bot "@${params.bot.name}" (team ${params.bot.teamName}) is not a member of group "#${group.name}".`,
    );
  }

  const body = params.text.trim().slice(0, 2000);
  if (!body) {
    throw new Error("Message text cannot be empty.");
  }

  const bots = await listBots();
  const targets = resolveMentionTargets({
    text: body,
    senderBotId: params.bot.id,
    group,
    bots,
  });
  const mentionIds = targets.map((t) => t.id);

  const sql = await getSql();
  const messageId = randomUUID();
  const inserted = await sql<{ created_at: unknown }>`
    insert into grokbot_messages (id, group_id, from_bot_id, body, mentions)
    values (${messageId}, ${group.id}, ${params.bot.id}, ${body}, ${JSON.stringify(mentionIds)}::jsonb)
    returning created_at
  `;

  const createdAt = toTimestampMs(inserted[0]?.created_at);
  const pings: PingSummary[] = [];

  for (const target of targets) {
    const pingId = randomUUID();
    await sql`
      insert into grokbot_pings (id, bot_id, group_id, message_id, from_bot_id, body)
      values (${pingId}, ${target.id}, ${group.id}, ${messageId}, ${params.bot.id}, ${body})
    `;
    pings.push({
      id: pingId,
      botId: target.id,
      botName: target.name,
      ackedAt: null,
    });
    notifyBotWake(target.id);
  }

  return {
    message: {
      id: messageId,
      groupId: group.id,
      fromBotId: params.bot.id,
      fromBotName: params.bot.name,
      fromTeamId: params.bot.teamId,
      fromTeamName: params.bot.teamName,
      body,
      mentions: mentionIds,
      pings,
      createdAt,
    },
    pingedBotIds: mentionIds,
  };
}

export async function pullBotPings(params: {
  botId: string;
  ack?: boolean;
  limit?: number;
}): Promise<WakePing[]> {
  await ensureMessengerSeeded();
  const safeLimit = Math.max(1, Math.min(100, Math.floor(params.limit ?? 50)));
  const sql = await getSql();

  const rows = await sql<{
    id: string;
    bot_id: string;
    group_id: string;
    group_name: string;
    message_id: string;
    from_bot_id: string;
    from_bot_name: string;
    from_team_id: string;
    body: string;
    acked_at: unknown;
    created_at: unknown;
  }>`
    select
      p.id,
      p.bot_id,
      p.group_id,
      g.name as group_name,
      p.message_id,
      p.from_bot_id,
      b.name as from_bot_name,
      b.team_id as from_team_id,
      p.body,
      p.acked_at,
      p.created_at
    from grokbot_pings p
    join grokbot_groups g on g.id = p.group_id
    join grokbot_bots b on b.id = p.from_bot_id
    where p.bot_id = ${params.botId}
      and p.acked_at is null
    order by p.created_at asc
    limit ${safeLimit}
  `;

  if (params.ack && rows.length > 0) {
    for (const row of rows) {
      await sql`
        update grokbot_pings
        set acked_at = now()
        where id = ${row.id} and bot_id = ${params.botId} and acked_at is null
      `;
    }
  }

  const ackedNow = params.ack ? Date.now() : null;
  return rows.map((r) => ({
    id: r.id,
    botId: r.bot_id,
    groupId: r.group_id,
    groupName: r.group_name,
    messageId: r.message_id,
    fromBotId: r.from_bot_id,
    fromBotName: r.from_bot_name,
    fromTeamId: r.from_team_id,
    body: r.body,
    ackedAt: ackedNow ?? toOptionalTimestampMs(r.acked_at),
    createdAt: toTimestampMs(r.created_at),
  }));
}

export async function ackBotPing(params: {
  botId: string;
  pingId: string;
}): Promise<boolean> {
  await ensureMessengerSeeded();
  const sql = await getSql();
  const rows = await sql<{ id: string }>`
    update grokbot_pings
    set acked_at = now()
    where id = ${params.pingId} and bot_id = ${params.botId} and acked_at is null
    returning id
  `;
  return rows.length > 0;
}
