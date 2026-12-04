import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function safeEqualStrings(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

const SCRYPT_N = 1 << 14;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

export function hashRoomPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  }).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyRoomPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  }).toString("hex");
  return safeEqualStrings(derived, expectedHex);
}

export function hasConfiguredAdminToken(): boolean {
  return Boolean(process.env.GROKBOT_ADMIN_TOKEN?.trim());
}

export function adminAuthMode(): "token-required" | "open-dev" {
  return hasConfiguredAdminToken() ? "token-required" : "open-dev";
}

/**
 * Used by dedicated UI server actions: enforces `GROKBOT_ADMIN_TOKEN` whenever
 * configured, and allows local open-dev UI usage when unset.
 */
export function verifyAdminToken(candidate: string | null | undefined): boolean {
  const configured = process.env.GROKBOT_ADMIN_TOKEN?.trim();
  if (!configured) return true;
  if (!candidate) return false;
  const trimmed = candidate.trim().replace(/^Bearer\s+/i, "");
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
