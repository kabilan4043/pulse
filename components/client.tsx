"use client";

import { useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { hostingerAppAction, redeploy, refreshAll, type AppActionResult, type RedeployResult } from "@/app/actions";
import { timeAgo } from "@/lib/format";

// ---------- shared "now" clock (ticks every 5s) ----------
let now = Date.now();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function subscribe(cb: () => void) {
  listeners.add(cb);
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((l) => l());
    }, 5_000);
  }
  return () => {
    listeners.delete(cb);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

// The server renders relative times with its own clock (rounded to the second so repeated calls
// in one render agree), so text is visible before the browser's JS loads. After hydration the
// client clock takes over and keeps it ticking.
const serverNow = () => Math.floor(Date.now() / 1000) * 1000;

function useNow(): number {
  return useSyncExternalStore(subscribe, () => now, serverNow);
}

const noopSubscribe = () => () => {};
/** false on the server and during hydration, true afterwards. Used for locale/timezone-dependent text. */
function useHydrated(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

const exactFmt = (t: number) =>
  new Date(t).toLocaleString(undefined, {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  });

/**
 * Relative time ("3m ago") that keeps ticking, with the exact date/time in your own timezone on
 * hover (added after hydration so the server's timezone never leaks into it).
 */
export function TimeAgo({ ts, className = "" }: { ts: number | string; className?: string }) {
  const n = useNow();
  const hydrated = useHydrated();
  const t = typeof ts === "string" ? Date.parse(ts) : ts;
  if (!Number.isFinite(t) || t <= 0) return null;
  return (
    <time
      dateTime={new Date(t).toISOString()}
      title={hydrated ? exactFmt(t) : undefined}
      className={`cursor-help underline decoration-zinc-300 decoration-dotted underline-offset-2 dark:decoration-zinc-600 ${className}`}
      suppressHydrationWarning
    >
      {timeAgo(t, n)}
    </time>
  );
}

// ---------- Theme (System / Light / Dark) ----------
type Theme = "system" | "light" | "dark";
const THEME_KEY = "theme";
const themeListeners = new Set<() => void>();

function readTheme(): Theme {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function applyTheme(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

function subscribeTheme(cb: () => void) {
  themeListeners.add(cb);
  // Follow the OS setting live while in "system" mode.
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onOs = () => {
    if (readTheme() === "system") applyTheme("system");
  };
  mq.addEventListener("change", onOs);
  return () => {
    themeListeners.delete(cb);
    mq.removeEventListener("change", onOs);
  };
}

function setTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {}
  applyTheme(theme);
  themeListeners.forEach((l) => l());
}

const themeOptions: { value: Theme; label: string; icon: ReactNode }[] = [
  {
    value: "system",
    label: "System",
    icon: (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <rect x="3" y="4" width="18" height="12" rx="1.5" />
        <path d="M8 20h8M12 16v4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    value: "light",
    label: "Light",
    icon: (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    value: "dark",
    label: "Dark",
    icon: (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" strokeLinejoin="round" />
      </svg>
    ),
  },
];

/** Segmented System / Light / Dark switch. The choice is remembered in this browser. */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => null);
  return (
    <div role="radiogroup" aria-label="Color theme" className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      {themeOptions.map((o) => {
        const active = theme === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={o.label}
            title={o.label}
            onClick={() => setTheme(o.value)}
            className={`grid h-7 w-8 place-items-center rounded-md transition ${
              active
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            }`}
          >
            {o.icon}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Refresh button ----------
export const REFRESH_EVENT = "pulse:refreshed";

export function RefreshButton() {
  const [pending, start] = useTransition();
  const started = useRef<number | null>(null);

  useEffect(() => {
    if (!pending && started.current != null) {
      const ms = performance.now() - started.current;
      started.current = null;
      window.dispatchEvent(new CustomEvent(REFRESH_EVENT, { detail: ms }));
    }
  }, [pending]);

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        started.current = performance.now();
        start(async () => {
          await refreshAll();
        });
      }}
      className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-800 shadow-sm transition hover:bg-zinc-50 disabled:cursor-wait disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
    >
      <svg viewBox="0 0 24 24" className={`h-4 w-4 ${pending ? "animate-spin" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path d="M21 12a9 9 0 1 1-2.64-6.36" strokeLinecap="round" />
        <path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {pending ? "Refreshing…" : "Refresh now"}
    </button>
  );
}

// ---------- Vercel redeploy ----------
export function RedeployButton({
  n,
  deploymentId,
  target,
  busy,
}: {
  n: number;
  deploymentId: string;
  target: string | null;
  /** Latest deployment is still queued/building. */
  busy: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<RedeployResult | null>(null);
  const where = target === "production" ? "production" : "preview";

  const btn =
    "rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset transition disabled:cursor-not-allowed disabled:opacity-50";

  if (pending) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-sky-700 dark:text-sky-400">
        <svg viewBox="0 0 24 24" className="h-3 w-3 animate-spin" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" strokeLinecap="round" />
        </svg>
        Starting redeploy…
      </span>
    );
  }

  if (confirming) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-zinc-600 dark:text-zinc-300">Redeploy to {where}?</span>
        <button
          type="button"
          autoFocus
          className={`${btn} bg-zinc-900 text-white ring-zinc-900 hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:ring-zinc-100 dark:hover:bg-zinc-300`}
          onClick={() => {
            setConfirming(false);
            setResult(null);
            start(async () => {
              setResult(await redeploy(n, deploymentId));
            });
          }}
        >
          Confirm
        </button>
        <button
          type="button"
          className={`${btn} text-zinc-600 ring-zinc-200 hover:bg-zinc-50 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800`}
          onClick={() => setConfirming(false)}
        >
          Cancel
        </button>
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <button
        type="button"
        disabled={busy}
        title={busy ? "A deployment is already in progress" : `Rebuild this commit and deploy to ${where}`}
        onClick={() => setConfirming(true)}
        className={`${btn} inline-flex items-center gap-1 text-zinc-700 ring-zinc-200 hover:bg-zinc-50 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800`}
      >
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" strokeLinecap="round" />
          <path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Redeploy
      </button>
      {result?.ok && (
        <span className="text-emerald-700 dark:text-emerald-400" role="status">
          Redeploy started
          {result.inspectorUrl && (
            <>
              {" · "}
              <a href={result.inspectorUrl} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                Watch build ↗
              </a>
            </>
          )}
        </span>
      )}
      {result && !result.ok && (
        <span className="text-red-700 dark:text-red-400" role="alert">
          Redeploy failed: {result.error}
        </span>
      )}
    </span>
  );
}

// ---------- Hostinger Node.js app: Redeploy / Restart ----------
/**
 * Two confirm-first buttons for a backend hosted as a Hostinger Node.js app. "Redeploy" starts a
 * new build from the same Git repo and branch; "Restart" restarts the running process.
 */
export function AppActionButtons({ n, busy, branchLabel }: { n: number; busy: boolean; branchLabel: string | null }) {
  const [confirming, setConfirming] = useState<null | "redeploy" | "restart">(null);
  const [pending, start] = useTransition();
  const [running, setRunning] = useState<null | "redeploy" | "restart">(null);
  const [result, setResult] = useState<AppActionResult | null>(null);

  const btn = "rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset transition disabled:cursor-not-allowed disabled:opacity-50";
  const plain = `${btn} inline-flex items-center gap-1 text-zinc-700 ring-zinc-200 hover:bg-zinc-50 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-zinc-800`;

  if (pending) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-sky-700 dark:text-sky-400">
        <svg viewBox="0 0 24 24" className="h-3 w-3 animate-spin" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" strokeLinecap="round" />
        </svg>
        {running === "restart" ? "Restarting…" : "Starting build…"}
      </span>
    );
  }

  if (confirming) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-zinc-600 dark:text-zinc-300">
          {confirming === "redeploy" ? `Rebuild and redeploy${branchLabel ? ` from ${branchLabel}` : ""}?` : "Restart the server?"}
        </span>
        <button
          type="button"
          autoFocus
          className={`${btn} bg-zinc-900 text-white ring-zinc-900 hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:ring-zinc-100 dark:hover:bg-zinc-300`}
          onClick={() => {
            const action = confirming;
            setConfirming(null);
            setResult(null);
            setRunning(action);
            start(async () => {
              setResult(await hostingerAppAction(n, action));
            });
          }}
        >
          Confirm
        </button>
        <button
          type="button"
          className={`${btn} text-zinc-600 ring-zinc-200 hover:bg-zinc-50 dark:text-zinc-300 dark:ring-zinc-700 dark:hover:bg-zinc-800`}
          onClick={() => setConfirming(null)}
        >
          Cancel
        </button>
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-xs">
      <button
        type="button"
        disabled={busy}
        title={busy ? "A build is already in progress" : "Pull the latest code from Git, rebuild and redeploy"}
        onClick={() => setConfirming("redeploy")}
        className={plain}
      >
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path d="M21 12a9 9 0 1 1-2.64-6.36" strokeLinecap="round" />
          <path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Redeploy
      </button>
      <button type="button" disabled={busy} title="Restart the Node.js process without rebuilding" onClick={() => setConfirming("restart")} className={plain}>
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
          <path d="M12 3v9" strokeLinecap="round" />
          <path d="M6.3 7.5a8 8 0 1 0 11.4 0" strokeLinecap="round" />
        </svg>
        Restart
      </button>
      {result?.ok && (
        <span className="text-emerald-700 dark:text-emerald-400" role="status">
          {result.message}
        </span>
      )}
      {result && !result.ok && (
        <span className="text-red-700 dark:text-red-400" role="alert">
          Failed: {result.error}
        </span>
      )}
    </span>
  );
}

// ---------- Footer timing ----------
export function LoadTimer() {
  const [nav, setNav] = useState<{ load: number; ttfb: number } | null>(null);
  const [refreshMs, setRefreshMs] = useState<number | null>(null);

  useEffect(() => {
    const read = () => {
      const e = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (e && e.loadEventEnd > 0) setNav({ load: e.loadEventEnd - e.startTime, ttfb: e.responseStart - e.startTime });
      else setNav({ load: performance.now(), ttfb: e ? e.responseStart - e.startTime : 0 });
    };
    if (document.readyState === "complete") {
      setTimeout(read, 0);
    } else {
      const onLoad = () => setTimeout(read, 0);
      window.addEventListener("load", onLoad, { once: true });
      return () => window.removeEventListener("load", onLoad);
    }
  }, []);

  useEffect(() => {
    const onRefresh = (e: Event) => setRefreshMs((e as CustomEvent<number>).detail);
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh);
  }, []);

  const fmt = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);
  return (
    <span className="tabular-nums" title="Page load = navigation start → load event (includes all streamed cards). TTFB = time to first byte.">
      {nav ? (
        <>
          Page load {fmt(nav.load)} · TTFB {fmt(nav.ttfb)}
        </>
      ) : (
        "Measuring…"
      )}
      {refreshMs != null && <> · Last refresh {fmt(refreshMs)}</>}
    </span>
  );
}
