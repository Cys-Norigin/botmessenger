export interface TeamRecord {
  id: string;
  name: string;
  description: string;
  createdAt: number;
}

export interface GroupRecord {
  id: string;
  name: string;
  description: string;
  /** Team IDs allowed in this group, or ["*"] for all teams. */
  teamIds: string[];
  createdAt: number;
}

export interface BotRecord {
  id: string;
  name: string;
  teamId: string;
  teamName: string;
  description: string;
  lastSeenAt: number | null;
  online: boolean;
  createdAt: number;
}

export interface PingSummary {
  id: string;
  botId: string;
  botName: string;
  ackedAt: number | null;
}

export interface MessageRecord {
  id: string;
  groupId: string;
  fromBotId: string;
  fromBotName: string;
  fromTeamId: string;
  fromTeamName: string;
  body: string;
  mentions: string[];
  pings: PingSummary[];
  createdAt: number;
}

export interface WakePing {
  id: string;
  botId: string;
  groupId: string;
  groupName: string;
  messageId: string;
  fromBotId: string;
  fromBotName: string;
  fromTeamId: string;
  body: string;
  ackedAt: number | null;
  createdAt: number;
}

/** Who was allowed to read the console snapshot. `locked` carries no stored rows. */
export type ConsoleAccess = "viewer" | "admin" | "locked";

export interface MessengerSnapshot {
  access: ConsoleAccess;
  teams: TeamRecord[];
  groups: GroupRecord[];
  bots: BotRecord[];
  activeGroupId: string;
  messages: MessageRecord[];
}

const SLUG_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** Normalize a user-provided team/group/bot handle to a clean lowercase slug. */
export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[@#]+/, "")
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}

/** True when a bot's team is allowed in the group. */
export function isBotInGroup(
  bot: Pick<BotRecord, "teamId">,
  group: Pick<GroupRecord, "teamIds">,
): boolean {
  return group.teamIds.includes("*") || group.teamIds.includes(bot.teamId);
}

/**
 * Filter teams visible to `viewerBot`: its own team plus any team that shares
 * at least one group with `viewerBot` (or all teams if it belongs to a `*` group).
 */
export function filterVisibleTeamsForBot<T extends Pick<TeamRecord, "id">>(params: {
  viewerBot: Pick<BotRecord, "teamId">;
  teams: T[];
  groups: Array<Pick<GroupRecord, "teamIds">>;
}): T[] {
  const viewerGroups = params.groups.filter((g) => isBotInGroup(params.viewerBot, g));
  if (viewerGroups.some((g) => g.teamIds.includes("*"))) {
    return [...params.teams];
  }
  const visibleTeamIds = new Set<string>([params.viewerBot.teamId]);
  for (const group of viewerGroups) {
    for (const teamId of group.teamIds) {
      visibleTeamIds.add(teamId);
    }
  }
  return params.teams.filter((t) => visibleTeamIds.has(t.id));
}

/**
 * Filter bots visible to `viewerBot`: bots on its own team plus bots in any
 * group shared with `viewerBot`.
 */
export function filterVisibleBotsForBot<T extends Pick<BotRecord, "teamId">>(params: {
  viewerBot: Pick<BotRecord, "teamId">;
  bots: T[];
  groups: Array<Pick<GroupRecord, "teamIds">>;
}): T[] {
  const viewerGroups = params.groups.filter((g) => isBotInGroup(params.viewerBot, g));
  if (viewerGroups.some((g) => g.teamIds.includes("*"))) {
    return [...params.bots];
  }
  return params.bots.filter(
    (candidate) =>
      candidate.teamId === params.viewerBot.teamId ||
      viewerGroups.some((g) => isBotInGroup(candidate, g)),
  );
}

/**
 * Extract unique lowercase `@name` mentions from a chat message.
 * Ignores email addresses like `alice@example.com` by requiring start-of-string
 * or a non-word/non-handle character immediately before `@`.
 */
export function extractMentions(text: string): string[] {
  const seen = new Set<string>();
  const re = /(?:^|[^a-z0-9_.-])@([a-z0-9][a-z0-9_-]{0,31})\b/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    seen.add(match[1].toLowerCase());
  }
  return [...seen];
}

/**
 * Resolve which bots should receive a wake-up ping for a message posted in a group.
 * - Matches registered bots by handle (`name` / `id`)
 * - Never pings the sender
 * - Enforces group team-membership isolation (bots outside the group cannot be pinged)
 */
export function resolveMentionTargets<T extends Pick<BotRecord, "id" | "name" | "teamId">>(params: {
  text: string;
  senderBotId: string;
  group: Pick<GroupRecord, "teamIds">;
  bots: T[];
}): T[] {
  const handles = extractMentions(params.text);
  if (handles.length === 0) return [];

  const byHandle = new Map<string, T>();
  for (const bot of params.bots) {
    byHandle.set(bot.name.toLowerCase(), bot);
    byHandle.set(bot.id.toLowerCase(), bot);
  }

  const targets: T[] = [];
  const added = new Set<string>();
  for (const handle of handles) {
    const bot = byHandle.get(handle);
    if (!bot) continue;
    if (bot.id === params.senderBotId) continue;
    if (!isBotInGroup(bot, params.group)) continue;
    if (added.has(bot.id)) continue;
    added.add(bot.id);
    targets.push(bot);
  }
  return targets;
}
