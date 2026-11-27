import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getProject } from "./config";
import { CACHE_TAG, errorMessage, type Result } from "./http";

export type BackendState = "up" | "slow" | "waking" | "down";

export type BackendData = {
  label: string;
  url: string;
  host: string;
  healthUrl: string;
  /**
   * up: answered 2xx. slow: answered 2xx but took > 2s.
   * waking: first timeout in a row — hosts like Hostinger stop idle Node apps (after 5 min without
   * requests) and the next request has to start them again, which can take longer than the check.
   * down: refused, errored, non-2xx, or timed out on two checks in a row.
   */
  state: BackendState;
  /** True when the health endpoint answered 2xx. */
  up: boolean;
  /** HTTP status, or null when the server couldn't be reached at all. */
  httpStatus: number | null;
  /** Short body text ("OK") or the connection error. */
  detail: string;
  /** Round-trip time of the health check. */
  responseMs: number;
  /** Consecutive failed checks, including this one. */
  failsInRow: number;
};

// Kept under 10s: the dev server flags "use cache" fills that make no progress for 10s.
const HEALTH_TIMEOUT_MS = 8_000;
const SLOW_MS = 2_000;

// Consecutive failures per backend, kept in process memory (reset on server restart).
const g = globalThis as unknown as { __backendFails?: Map<string, number> };
const failures = (g.__backendFails ??= new Map());

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function getBackend(n: number, _version: string): Promise<Result<BackendData>> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  cacheTag(CACHE_TAG, `project-${n}`);

  const cfg = getProject(n)?.backend;
  if (!cfg) return { status: "not_configured" };

  const healthUrl = cfg.url + cfg.healthPath;
  const base = { label: cfg.label, url: cfg.url, host: new URL(cfg.url).host, healthUrl };
  const start = Date.now();
  // A down server is a normal result here (shown red), not a fetch error, so this never throws.
  try {
    // The query param defeats any intermediate/dev fetch cache so the timing is a real round trip.
    const res = await fetch(`${healthUrl}${healthUrl.includes("?") ? "&" : "?"}_=${start}`, {
      cache: "no-store",
      redirect: "follow",
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    const text = (await res.text()).trim();
    const ms = Date.now() - start;
    const fails = res.ok ? 0 : (failures.get(base.host) ?? 0) + 1;
    failures.set(base.host, fails);
    return {
      status: "ok",
      fetchedAt: Date.now(),
      ms,
      data: {
        ...base,
        state: !res.ok ? "down" : ms > SLOW_MS ? "slow" : "up",
        up: res.ok,
        httpStatus: res.status,
        detail: text.length <= 60 && !text.startsWith("<") ? text : res.statusText,
        responseMs: ms,
        failsInRow: fails,
      },
    };
  } catch (e) {
    const ms = Date.now() - start;
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    const code = (e as { cause?: { code?: string } })?.cause?.code;
    const msg = timedOut ? `No answer within ${HEALTH_TIMEOUT_MS / 1000}s` : code ? `Can't connect (${code})` : errorMessage(e);
    const fails = (failures.get(base.host) ?? 0) + 1;
    failures.set(base.host, fails);
    // One timeout is most likely a cold start; a second in a row (or a refused connection) is down.
    const state: BackendState = timedOut && fails === 1 ? "waking" : "down";
    return { status: "ok", fetchedAt: Date.now(), ms, data: { ...base, state, up: false, httpStatus: null, detail: msg, responseMs: ms, failsInRow: fails } };
  }
}
