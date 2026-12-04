import { getRequest } from "@tanstack/react-start/server";
import { getIdentity, type Identity } from "../../../cursor/identity.ts";
import { verifyAdminToken } from "./auth.server.ts";
import type { ConsoleAccess, MessengerSnapshot } from "./protocol.ts";

export type GrantedAccess = Exclude<ConsoleAccess, "locked">;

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

/**
 * Console reads and admin writes require a signed-in Cursor viewer or a
 * matching GROKBOT_ADMIN_TOKEN. Anything else is locked and must not touch
 * stored teams, bots, or messages.
 */
export async function authorizeConsole(
  adminToken: string | undefined,
): Promise<GrantedAccess | null> {
  const request = currentRequest();
  if (request) {
    try {
      const identity = await getIdentity(request);
      if (trustedViewer(identity)) return "viewer";
    } catch {
      /* a failed identity check does not grant access */
    }
  }
  if (verifyAdminToken(adminToken)) return "admin";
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
