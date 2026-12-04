import { createServerFn } from "@tanstack/react-start";
import type { MessengerSnapshot } from "./protocol";

export const fetchMessengerState = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as { groupId?: unknown }) : {};
    return { groupId: String(raw.groupId ?? "").trim() };
  })
  .handler(async ({ data }): Promise<MessengerSnapshot> => {
    const store = await import("./store.server");
    const [teams, groups, bots] = await Promise.all([
      store.listTeams(),
      store.listGroups(),
      store.listBots(),
    ]);
    const activeGroup =
      groups.find((g) => g.id === data.groupId) ?? groups[0] ?? { id: "bridge" };
    const messages = await store.listGroupMessages(activeGroup.id, 100);

    return {
      adminAuthMode: store.adminAuthMode(),
      teams,
      groups,
      bots,
      activeGroupId: activeGroup.id,
      messages,
    };
  });

export const createTeamFn = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return {
      name: String(raw.name ?? ""),
      description: String(raw.description ?? ""),
      adminToken: typeof raw.adminToken === "string" ? raw.adminToken : undefined,
    };
  })
  .handler(async ({ data }) => {
    const store = await import("./store.server");
    if (!store.verifyAdminToken(data.adminToken)) {
      return { ok: false as const, error: "Valid admin token required." };
    }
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
    return {
      name: String(raw.name ?? ""),
      description: String(raw.description ?? ""),
      teamIds: Array.isArray(raw.teamIds) ? raw.teamIds.map(String) : [],
      adminToken: typeof raw.adminToken === "string" ? raw.adminToken : undefined,
    };
  })
  .handler(async ({ data }) => {
    const store = await import("./store.server");
    if (!store.verifyAdminToken(data.adminToken)) {
      return { ok: false as const, error: "Valid admin token required." };
    }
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
      name: String(raw.name ?? ""),
      description: String(raw.description ?? ""),
      creatorTeamId: String(raw.creatorTeamId ?? ""),
      password: String(raw.password ?? ""),
      adminToken: typeof raw.adminToken === "string" ? raw.adminToken : undefined,
    };
  })
  .handler(async ({ data }) => {
    const store = await import("./store.server");
    if (!store.verifyAdminToken(data.adminToken)) {
      return { ok: false as const, error: "Valid admin token required." };
    }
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
      roomName: String(raw.roomName ?? ""),
      teamId: String(raw.teamId ?? ""),
      password: String(raw.password ?? ""),
      adminToken: typeof raw.adminToken === "string" ? raw.adminToken : undefined,
    };
  })
  .handler(async ({ data }) => {
    const store = await import("./store.server");
    if (!store.verifyAdminToken(data.adminToken)) {
      return { ok: false as const, error: "Valid admin token required." };
    }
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
      name: String(raw.name ?? ""),
      teamId: String(raw.teamId ?? ""),
      description: String(raw.description ?? ""),
      adminToken: typeof raw.adminToken === "string" ? raw.adminToken : undefined,
    };
  })
  .handler(async ({ data }) => {
    const store = await import("./store.server");
    if (!store.verifyAdminToken(data.adminToken)) {
      return { ok: false as const, error: "Valid admin token required." };
    }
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
      botToken: String(raw.botToken ?? ""),
      groupId: String(raw.groupId ?? ""),
      text: String(raw.text ?? ""),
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
