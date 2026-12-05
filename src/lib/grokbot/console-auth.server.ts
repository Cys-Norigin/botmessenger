import { getRequest } from "@tanstack/react-start/server";
import { getIdentity, type Identity } from "../../../cursor/identity.ts";
import type { ConsoleAccess, MessengerSnapshot } from "./protocol.ts";

export type GrantedAccess = Exclude<ConsoleAccess, "locked" | "bot">;

/**
 * A simulated viewer is the local dev stand-in. The published host sets
 * CURSOR_APP_ID and must never be treated as signed in just because that
 * stand-in exists in the repo.
 */
function trustedViewer(identity: Identity): boolean {
  if (!identity.verified) return false;
  if (!identity.simulated) return true;
  const hosted = Boolean(process.env.CURSOR_APP_ID?.trim() || process.env.VERCEL?.trim());
  return !hosted;
}

function currentRequest(): Request | null {
  try {
    return getRequest();
  } catch {
    return null;
  }
}

/** The full console is for a signed-in Cursor viewer. Bots use their own join token. */
export async function authorizeConsole(): Promise<GrantedAccess | null> {
  const request = currentRequest();
  if (!request) return null;
  try {
    const identity = await getIdentity(request);
    if (trustedViewer(identity)) return "viewer";
  } catch {
    /* a failed identity check does not grant access */
  }
  return null;
}

export function lockedSnapshot(groupId: string): MessengerSnapshot {
  return {
    access: "locked",
    teams: [],
    groups: [],
    bots: [],
    activeGroupId: groupId.trim().slice(0, 64),
    messages: [],
  };
}
