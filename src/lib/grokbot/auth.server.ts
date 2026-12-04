import { createHash, timingSafeEqual } from "node:crypto";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function safeEqualStrings(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function hasConfiguredAdminToken(): boolean {
  return Boolean(process.env.GROKBOT_ADMIN_TOKEN?.trim());
}

/**
 * Fail closed. The console and admin checks accept this token only when
 * `GROKBOT_ADMIN_TOKEN` is set and the candidate matches. An unset token
 * never authorizes a caller.
 */
export function verifyAdminToken(candidate: string | null | undefined): boolean {
  const configured = process.env.GROKBOT_ADMIN_TOKEN?.trim();
  if (!configured || !candidate) return false;
  const trimmed = candidate.trim().slice(0, 256).replace(/^Bearer\s+/i, "");
  if (!trimmed) return false;
  return safeEqualStrings(trimmed, configured);
}

export function verifyAdminHeader(authHeader: string | null | undefined): boolean {
  return verifyAdminToken(authHeader);
}

/**
 * Fail-closed check for REST admin provisioning endpoints: never allows
 * unauthenticated writes. Requires `GROKBOT_ADMIN_TOKEN` to be explicitly
 * configured and matched via constant-time comparison.
 */
export function verifyStrictAdminHeader(
  authHeader: string | null | undefined,
): { ok: true } | { ok: false; status: 401 | 403; error: string } {
  const configured = process.env.GROKBOT_ADMIN_TOKEN?.trim();
  if (!configured) {
    return {
      ok: false,
      status: 403,
      error:
        "Admin REST writes are disabled when GROKBOT_ADMIN_TOKEN is unset. Use the web UI server actions or configure GROKBOT_ADMIN_TOKEN.",
    };
  }
  const candidate = extractBearerToken(authHeader);
  if (!candidate || !safeEqualStrings(candidate, configured)) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized. Provide Authorization: Bearer <GROKBOT_ADMIN_TOKEN>.",
    };
  }
  return { ok: true };
}

export function extractBearerToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = /^Bearer\s+(.+)$/i.exec(trimmed);
  return (match ? match[1] : trimmed).trim() || null;
}
