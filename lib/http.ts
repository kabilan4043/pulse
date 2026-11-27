import "server-only";

export const CACHE_TAG = "pulse";
// Kept under 10s: a slower provider shouldn't hold a card up, and Next's dev server flags
// `"use cache"` fills that make no progress for 10s as possible deadlocks.
const TIMEOUT_MS = 8_000;

export class HttpError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** Every provider section resolves to one of these. Errors are values, never thrown to React. */
export type Result<T> =
  | { status: "not_configured" }
  | { status: "ok"; data: T; fetchedAt: number; ms: number }
  | { status: "error"; error: string; fetchedAt: number; ms: number };

/** Runs a loader, timing it and turning any thrown error into an error Result. */
export async function settle<T>(load: () => Promise<T>): Promise<Result<T>> {
  const start = Date.now();
  try {
    const data = await load();
    return { status: "ok", data, fetchedAt: Date.now(), ms: Date.now() - start };
  } catch (e) {
    return { status: "error", error: errorMessage(e), fetchedAt: Date.now(), ms: Date.now() - start };
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) {
    if (e.name === "TimeoutError" || e.name === "AbortError") return `Timed out after ${TIMEOUT_MS / 1000}s`;
    return e.message;
  }
  return String(e);
}

/** fetch with a timeout; throws HttpError with a readable message on non-2xx. */
export async function request(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) {
    let detail = "";
    try {
      const body = await res.text();
      try {
        const j = JSON.parse(body);
        detail = j.message ?? j.error?.message ?? j.error ?? j.msg ?? "";
        if (typeof detail !== "string") detail = JSON.stringify(detail);
      } catch {
        detail = body.slice(0, 200);
      }
    } catch {}
    const host = new URL(url).host;
    throw new HttpError(`${host} returned ${res.status}${detail ? `: ${detail}` : ""}`, res.status);
  }
  return res;
}

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await request(url, init);
  return (await res.json()) as T;
}
