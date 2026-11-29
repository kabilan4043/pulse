import "server-only";
import { scrypt, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { authConfigured, authRequired, sessionCookieName, verifySessionToken } from "./session";

/**
 * Server-side auth checks (the "data access layer"). proxy.ts redirects signed-out visitors, but
 * every page render, server action and API route also calls these, so a proxy bypass alone
 * can't reach any data or action.
 */

export async function isAuthenticated(): Promise<boolean> {
  if (!authRequired()) return true; // local, no password set
  return verifySessionToken((await cookies()).get(sessionCookieName())?.value);
}

/** For server actions and API routes: throws when the request isn't signed in. */
export async function requireAuth(): Promise<void> {
  if (!(await isAuthenticated())) throw new Error("Not signed in. Reload the page and log in again.");
}

// ---------- password ----------
// Format (no "$" so .env files don't try to expand it): scrypt:N:r:p:<salt b64url>:<hash b64url>

function scryptAsync(password: string, salt: Buffer, len: number, N: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, len, { N, r, p, maxmem: 256 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function verifyPassword(password: string): Promise<boolean> {
  const stored = process.env.PULSE_PASSWORD_HASH?.trim() ?? "";
  const [algo, n, r, p, salt, hash] = stored.split(":");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64url"), expected.length, Number(n), Number(r), Number(p));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ---------- brute-force protection ----------
// Per address: 5 failures in 15 minutes locks it for 15 minutes. Across all addresses: 20 failures
// in 15 minutes locks logins for everyone for 15 minutes (slows attacks that rotate addresses).
// Kept in server memory: resets when the server restarts, and on Vercel each instance counts on
// its own, so the strong password and the slow hash remain the main protection.

const WINDOW_MS = 15 * 60_000;
const PER_IP = 5;
const GLOBAL = 20;
type Bucket = { fails: number; since: number; lockedUntil: number };
const g = globalThis as unknown as { __pulseLogin?: Map<string, Bucket> };
const buckets = (g.__pulseLogin ??= new Map());

function bucket(key: string, now: number): Bucket {
  let b = buckets.get(key);
  if (!b || now - b.since > WINDOW_MS) {
    b = { fails: 0, since: now, lockedUntil: b?.lockedUntil ?? 0 };
    buckets.set(key, b);
  }
  return b;
}

export async function clientAddress(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] || h.get("x-real-ip") || "local").trim().slice(0, 64);
}

/** Milliseconds until this address may try again (0 = allowed). */
export function loginLockedFor(ip: string, now = Date.now()): number {
  return Math.max(0, bucket(ip, now).lockedUntil - now, bucket("*", now).lockedUntil - now);
}

export function recordLoginFailure(ip: string, now = Date.now()) {
  for (const [key, limit] of [
    [ip, PER_IP],
    ["*", GLOBAL],
  ] as const) {
    const b = bucket(key, now);
    b.fails++;
    if (b.fails >= limit) {
      b.lockedUntil = now + WINDOW_MS;
      b.fails = 0;
      b.since = now;
    }
  }
}

export function recordLoginSuccess(ip: string) {
  buckets.delete(ip);
}

export { authConfigured, authRequired };
