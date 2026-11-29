import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Signed session tokens. Shared by proxy.ts and server code, so this file must not import
 * "server-only" or next/headers.
 *
 * Token: v1.<expiry-unix-seconds>.<random nonce>.<HMAC-SHA256 signature>
 * The HMAC key is derived from PULSE_SESSION_SECRET *and* the password hash, so changing the
 * password (or the secret) instantly invalidates every existing session.
 */

export const SESSION_TTL_SEC = 12 * 60 * 60; // 12 hours

/** `__Host-` cookies must be Secure, path=/ and host-only, which browsers enforce. Needs HTTPS, so production only. */
export const sessionCookieName = () => (process.env.NODE_ENV === "production" ? "__Host-pulse_session" : "pulse_session");

const env = (k: string) => process.env[k]?.trim() || "";

/** A password hash and a session secret are both set. */
export function authConfigured(): boolean {
  return !!env("PULSE_PASSWORD_HASH") && env("PULSE_SESSION_SECRET").length >= 32;
}

/** Login is enforced whenever a password is set, and always in production (fail closed). */
export function authRequired(): boolean {
  return authConfigured() || process.env.NODE_ENV === "production";
}

function signingKey(): Buffer {
  return createHash("sha256").update(`${env("PULSE_SESSION_SECRET")}|${env("PULSE_PASSWORD_HASH")}`).digest();
}

const sign = (body: string) => createHmac("sha256", signingKey()).update(body).digest("base64url");

export function createSessionToken(now = Date.now()): string {
  const exp = Math.floor(now / 1000) + SESSION_TTL_SEC;
  const body = `v1.${exp}.${randomBytes(16).toString("base64url")}`;
  return `${body}.${sign(body)}`;
}

export function verifySessionToken(token: string | null | undefined): boolean {
  if (!token || !authConfigured() || token.length > 200) return false;
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  const exp = Number(parts[1]);
  if (!Number.isInteger(exp) || exp * 1000 < Date.now()) return false;
  const expected = Buffer.from(sign(parts.slice(0, 3).join(".")));
  const given = Buffer.from(parts[3]);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Only allow redirects to a local path ("/x"), never "//evil.com" or "https://…". */
export function safeNextPath(next: unknown): string {
  return typeof next === "string" && /^\/(?!\/)[\w\-./?=&%#]*$/.test(next) && !next.startsWith("/login") ? next : "/";
}
