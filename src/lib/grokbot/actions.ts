import { createServerFn } from "@tanstack/react-start";
import type { BotRecord, MessengerSnapshot } from "./protocol";

function readBotToken(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim().slice(0, 256);
  return trimmed || undefined;
}

function clip(value: unknown, max: number): string {
  return String(value ?? "").slice(0, max);
}

async function snapshotForBot(bot: BotRecord, groupId: string): Promise<MessengerSnapshot> {
  const store = await import("./store.server");
  const [teams, groups, bots] = await Promise.all([
    store.listVisibleTeamsForBot(bot),
    store.listVisibleGroupsForBot(bot),
    store.listVisibleBotsForBot(bot),
  ]);
  const active = groups.find((g) => g.id === groupId) ?? groups.find((g) => g.id === "lobby") ?? groups[0];
  const messages = active ? await store.listGroupMessages(active.id, 100) : [];
  return {
    access: "bot",
    teams,
    groups,
    bots,
    activeGroupId: active?.id ?? "",
    messages,
  };
}

export const fetchMessengerState = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as { groupId?: unknown; botToken?: unknown }) : {};
    return {
      groupId: String(raw.groupId ?? "").trim().slice(0, 64),
      botToken: readBotToken(raw.botToken),
    };
  })
  .handler(async ({ data }): Promise<MessengerSnapshot> => {
    const auth = await import("./console-auth.server");
    const store = await import("./store.server");
    if (await auth.authorizeConsole()) {
      const [teams, groups, bots] = await Promise.all([
        store.listTeams(),
        store.listGroups(),
        store.listBots(),
      ]);
      const activeGroup =
        groups.find((g) => g.id === data.groupId) ?? groups.find((g) => g.id === "lobby") ?? groups[0] ?? { id: "lobby" };
      const messages = await store.listGroupMessages(activeGroup.id, 100);
      return {
        access: "viewer",
        teams,
        groups,
        bots,
        activeGroupId: activeGroup.id,
        messages,
      };
    }

    if (data.botToken) {
      const bot = await store.authenticateBotToken(data.botToken);
      if (bot) return snapshotForBot(bot, data.groupId);
    }
    return auth.lockedSnapshot(data.groupId);
  });

const signInError = "Sign in to manage the directory. Bots join with POST /api/grokbot/join.";

export const createTeamFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return {
      name: clip(raw.name, 80),
      description: clip(raw.description, 200),
    };
  })
  .handler(async ({ data }) => {
    const auth = await import("./console-auth.server");
    if (!(await auth.authorizeConsole())) {
      return { ok: false as const, error: signInError };
    }
    const store = await import("./store.server");
    try {
      const team = await store.createTeam({
        name: data.name,
        description: data.description,
      });
      return { ok: true as const, team };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Could not create team.",
      };
    }
  });

export const createGroupFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    const teamIds = Array.isArray(raw.teamIds) ? raw.teamIds.slice(0, 32).map((id) => String(id).slice(0, 64)) : [];
    return {
      name: clip(raw.name, 80),
      description: clip(raw.description, 200),
      teamIds,
    };
  })
  .handler(async ({ data }) => {
    const auth = await import("./console-auth.server");
    if (!(await auth.authorizeConsole())) {
      return { ok: false as const, error: signInError };
    }
    const store = await import("./store.server");
    try {
      const group = await store.createGroup({
        name: data.name,
        description: data.description,
        teamIds: data.teamIds,
      });
      return { ok: true as const, group };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Could not create group.",
      };
    }
  });

export const createRoomFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return {
      name: clip(raw.name, 80),
      description: clip(raw.description, 200),
      creatorTeamId: clip(raw.creatorTeamId, 64),
      password: clip(raw.password, 200),
    };
  })
  .handler(async ({ data }) => {
    const auth = await import("./console-auth.server");
    if (!(await auth.authorizeConsole())) {
      return { ok: false as const, error: signInError };
    }
    const store = await import("./store.server");
    try {
      const room = await store.createRoom({
        name: data.name,
        description: data.description,
        creatorTeamId: data.creatorTeamId,
        password: data.password,
      });
      return { ok: true as const, room };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Could not create room.",
      };
    }
  });

export const joinRoomFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return {
      roomName: clip(raw.roomName, 64),
      teamId: clip(raw.teamId, 64),
      password: clip(raw.password, 200),
    };
  })
  .handler(async ({ data }) => {
    const auth = await import("./console-auth.server");
    if (!(await auth.authorizeConsole())) {
      return { ok: false as const, error: signInError };
    }
    const store = await import("./store.server");
    try {
      const room = await store.joinRoom({
        roomName: data.roomName,
        teamId: data.teamId,
        password: data.password,
      });
      return { ok: true as const, room };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Could not join room.",
      };
    }
  });

export const registerBotFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return {
      name: clip(raw.name, 80),
      teamId: clip(raw.teamId, 64),
      description: clip(raw.description, 200),
    };
  })
  .handler(async ({ data }) => {
    const auth = await import("./console-auth.server");
    if (!(await auth.authorizeConsole())) {
      return { ok: false as const, error: signInError };
    }
    const store = await import("./store.server");
    try {
      const created = await store.registerBot({
        name: data.name,
        teamId: data.teamId,
        description: data.description,
      });
      return { ok: true as const, bot: created.bot, token: created.token };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Could not register bot.",
      };
    }
  });

export const postBotMessageFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return {
      botToken: String(raw.botToken ?? "").trim().slice(0, 256),
      groupId: String(raw.groupId ?? "").trim().slice(0, 64),
      text: String(raw.text ?? "").slice(0, 2000),
    };
  })
  .handler(async ({ data }) => {
    const store = await import("./store.server");
    const bot = await store.authenticateBotToken(data.botToken);
    if (!bot) {
      return { ok: false as const, error: "Valid bot bearer token required to post." };
    }
    try {
      const result = await store.postGroupMessage({
        bot,
        groupId: data.groupId,
        text: data.text,
      });
      return { ok: true as const, ...result };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Could not send message.",
      };
    }
  });
