"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Tone } from "./ui";

/** Browser-safe project info (mirrors ProjectMeta in lib/config.ts, which is server-only). */
export type Meta = { n: number; name: string; group: string | null; keywords: string[] };
export type View = "cards" | "list";
/** "all", "attention", "domains", or "group:<name>". */
export type Tab = string;

export const OTHER_GROUP = "Other";
export const groupOf = (m: Meta) => m.group ?? OTHER_GROUP;

// ---------- shared UI state (search, tab, view, per-project status) ----------
type State = {
  query: string;
  tab: Tab;
  view: View;
  collapsed: string[];
  /** Keyed by project number, or "hostinger" for the domains panel. */
  statuses: Record<string, Tone>;
};

const STORAGE_KEY = "pulse:ui";
const serverState: State = { query: "", tab: "all", view: "cards", collapsed: [], statuses: {} };

function loadState(): State {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return {
      ...serverState,
      tab: typeof saved.tab === "string" ? saved.tab : "all",
      view: saved.view === "list" ? "list" : "cards",
      collapsed: Array.isArray(saved.collapsed) ? saved.collapsed.filter((g: unknown) => typeof g === "string") : [],
    };
  } catch {
    return serverState;
  }
}

let state: State | null = null;
const listeners = new Set<() => void>();
const getState = () => (state ??= loadState());

function setState(patch: Partial<State>) {
  state = { ...getState(), ...patch };
  if ("tab" in patch || "view" in patch || "collapsed" in patch) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ tab: state.tab, view: state.view, collapsed: state.collapsed }));
    } catch {}
  }
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Server and hydration render use the defaults; the saved tab/view applies right after. */
export function useUi(): State {
  return useSyncExternalStore(subscribe, getState, () => serverState);
}

const needsAttention = (t: Tone | undefined) => t === "bad" || t === "warn";

function matches(m: Meta, s: State, ignoreTab = false): boolean {
  if (!ignoreTab) {
    if (s.tab === "domains") return false;
    if (s.tab === "attention" && !needsAttention(s.statuses[m.n])) return false;
    if (s.tab.startsWith("group:") && groupOf(m) !== s.tab.slice(6)) return false;
  }
  const words = s.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = [m.name, groupOf(m), `#${m.n}`, ...m.keywords].join(" ").toLowerCase();
  return words.every((w) => hay.includes(w));
}

// ---------- context with the project list ----------
const ProjectsCtx = createContext<Meta[]>([]);
const DomainsCtx = createContext(false);

export function PulseProvider({ projects, domains, children }: { projects: Meta[]; domains: boolean; children: ReactNode }) {
  return (
    <ProjectsCtx.Provider value={projects}>
      <DomainsCtx.Provider value={domains}>
      {children}
      <TitleSync />
      </DomainsCtx.Provider>
    </ProjectsCtx.Provider>
  );
}

function useVisible(): Set<number> {
  const projects = useContext(ProjectsCtx);
  const s = useUi();
  return useMemo(() => {
    // A saved tab whose folder no longer exists falls back to "All".
    const tabOk = s.tab === "all" || s.tab === "attention" || s.tab === "domains" || projects.some((m) => `group:${groupOf(m)}` === s.tab);
    const eff = tabOk ? s : { ...s, tab: "all" };
    return new Set(projects.filter((m) => matches(m, eff)).map((m) => m.n));
  }, [projects, s]);
}

/** "(2) Pulse" in the browser tab when projects (or domains) have issues, so a pinned tab shows trouble. */
function TitleSync() {
  const { statuses } = useUi();
  const bad = Object.values(statuses).filter((t) => t === "bad").length;
  const busy = Object.values(statuses).some((t) => t === "busy");
  useEffect(() => {
    document.title = `${bad ? `(${bad}) ` : ""}${busy ? "Deploying · " : ""}Pulse`;
  }, [bad, busy]);
  return null;
}

/** Open/closed state for a collapsible block, remembered in this browser with the folders. */
export function useCollapsed(key: string): [boolean, () => void] {
  const { collapsed } = useUi();
  const closed = collapsed.includes(key);
  const toggle = () => setState({ collapsed: closed ? getState().collapsed.filter((k) => k !== key) : [...getState().collapsed, key] });
  return [closed, toggle];
}

/** Rendered by each card's status badge so the toolbar and tab title know the project's state. */
export function ReportStatus({ n, tone }: { n: number | string; tone: Tone }) {
  useEffect(() => {
    if (getState().statuses[n] !== tone) setState({ statuses: { ...getState().statuses, [n]: tone } });
  }, [n, tone]);
  return null;
}

// ---------- toolbar: search, folder tabs, view switch ----------
export function Toolbar() {
  const projects = useContext(ProjectsCtx);
  const hasDomains = useContext(DomainsCtx);
  const s = useUi();
  const input = useRef<HTMLInputElement>(null);
  const visible = useVisible();

  // "/" or Ctrl/Cmd+K focuses search; Esc clears it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const groups = useMemo(() => [...new Set(projects.map(groupOf))], [projects]);
  const count = (tab: Tab) => projects.filter((m) => matches(m, { ...s, tab })).length;
  const attention = projects.filter((m) => needsAttention(s.statuses[m.n])).length;
  const activeTab =
    s.tab === "all" || s.tab === "attention" || (s.tab === "domains" && hasDomains) || groups.some((g) => `group:${g}` === s.tab) ? s.tab : "all";
  const domainTone = s.statuses.hostinger;

  const tabs: { id: Tab; label: string; n: number; alert?: boolean }[] = [
    { id: "all", label: "All", n: count("all") },
    ...(groups.length > 1 || groups[0] !== OTHER_GROUP ? groups.map((g) => ({ id: `group:${g}`, label: g, n: count(`group:${g}`) })) : []),
    { id: "attention", label: "Needs attention", n: count("attention"), alert: attention > 0 },
    ...(hasDomains ? [{ id: "domains", label: "Domains & hosting", n: -1, alert: domainTone === "bad" || domainTone === "warn" }] : []),
  ];

  return (
    <div className="sticky top-0 z-20 -mx-4 mb-5 border-b border-zinc-200/70 bg-zinc-50/85 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 dark:border-zinc-800/70 dark:bg-zinc-950/80">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative flex min-w-0 flex-1 basis-64 items-center">
          <span className="sr-only">Search projects</span>
          <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-400" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" strokeLinecap="round" />
          </svg>
          <input
            ref={input}
            type="search"
            value={s.query}
            onChange={(e) => setState({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setState({ query: "" });
                e.currentTarget.blur();
              }
            }}
            placeholder="Search projects, repos, Supabase or Vercel…"
            autoComplete="off"
            spellCheck={false}
            className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-9 pr-10 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500 [&::-webkit-search-cancel-button]:hidden"
          />
          {s.query ? (
            <button
              type="button"
              onClick={() => {
                setState({ query: "" });
                input.current?.focus();
              }}
              className="absolute right-2 grid h-6 w-6 place-items-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              aria-label="Clear search"
            >
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
                <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
              </svg>
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2.5 hidden rounded border border-zinc-200 px-1.5 font-mono text-[11px] text-zinc-400 sm:block dark:border-zinc-700">/</kbd>
          )}
        </label>
        <ViewSwitch view={s.view} />
      </div>

      <nav className="-mb-1 mt-3 flex gap-1 overflow-x-auto pb-1" aria-label="Folders">
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setState({ tab: t.id })}
              aria-pressed={active}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                active
                  ? "bg-zinc-900 text-white shadow-sm dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              }`}
            >
              {t.id.startsWith("group:") && <FolderIcon />}
              {t.id === "domains" && <GlobeIcon />}
              {t.alert && <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-hidden />}
              {t.label}
              {t.n >= 0 && <span className={`tabular-nums text-xs ${active ? "opacity-70" : "text-zinc-400 dark:text-zinc-500"}`}>{t.n}</span>}
            </button>
          );
        })}
        {s.query && s.tab !== "domains" && (
          <span className="ml-auto shrink-0 self-center pl-3 text-xs text-zinc-500 dark:text-zinc-400" aria-live="polite">
            {visible.size} match{visible.size === 1 ? "" : "es"}
          </span>
        )}
      </nav>
    </div>
  );
}

function FolderIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 opacity-70" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" strokeLinejoin="round" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 opacity-70" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3Z" strokeLinejoin="round" />
    </svg>
  );
}

function ViewSwitch({ view }: { view: View }) {
  const opts: { v: View; label: string; icon: ReactNode }[] = [
    {
      v: "cards",
      label: "Cards",
      icon: (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <rect x="3" y="3" width="7" height="9" rx="1.5" />
          <rect x="14" y="3" width="7" height="5" rx="1.5" />
          <rect x="14" y="12" width="7" height="9" rx="1.5" />
          <rect x="3" y="16" width="7" height="5" rx="1.5" />
        </svg>
      ),
    },
    {
      v: "list",
      label: "List",
      icon: (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path d="M8 6h13M8 12h13M8 18h13" strokeLinecap="round" />
          <circle cx="3.5" cy="6" r="1" fill="currentColor" />
          <circle cx="3.5" cy="12" r="1" fill="currentColor" />
          <circle cx="3.5" cy="18" r="1" fill="currentColor" />
        </svg>
      ),
    },
  ];
  return (
    <div role="radiogroup" aria-label="Layout" className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      {opts.map((o) => {
        const active = view === o.v;
        return (
          <button
            key={o.v}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setState({ view: o.v })}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition ${
              active
                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                : "text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            }`}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------- folder block + layout ----------
/**
 * One folder: a collapsible heading (only on the "All" tab when there are several folders) and
 * its projects laid out as cards (masonry, no gaps) or as a list.
 */
export function FolderBlock({ group, members, showHeading, children }: { group: string; members: number[]; showHeading: boolean; children: ReactNode }) {
  const s = useUi();
  const visible = useVisible();
  const shown = members.filter((n) => visible.has(n)).length;
  const isCollapsed = s.collapsed.includes(group) && !s.query;
  const heading = showHeading && s.tab === "all";

  return (
    <section hidden={shown === 0} className="mb-8 last:mb-0">
      {heading && (
        <button
          type="button"
          onClick={() => setState({ collapsed: isCollapsed ? s.collapsed.filter((g) => g !== group) : [...s.collapsed, group] })}
          aria-expanded={!isCollapsed}
          className="group mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-700 dark:text-zinc-300"
        >
          <svg viewBox="0 0 24 24" className={`h-4 w-4 text-zinc-400 transition-transform ${isCollapsed ? "-rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
            <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <FolderIcon />
          {group}
          <span className="rounded-full bg-zinc-200/70 px-1.5 text-[11px] font-medium tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">{shown}</span>
        </button>
      )}
      <div hidden={heading && isCollapsed} className={s.view === "cards" ? "gap-5 md:columns-2 xl:columns-3" : "flex flex-col gap-2.5"}>
        {children}
      </div>
    </section>
  );
}

export function NoMatches() {
  const projects = useContext(ProjectsCtx);
  const s = useUi();
  const visible = useVisible();
  if (visible.size > 0 || projects.length === 0 || s.tab === "domains") return null;
  return (
    <div className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
      {s.tab === "attention" && !s.query ? (
        <>Nothing needs attention right now. 🎉</>
      ) : (
        <>
          No projects match{s.query ? <> &ldquo;{s.query}&rdquo;</> : null}
          {s.tab !== "all" ? " in this tab" : ""}.{" "}
          <button type="button" onClick={() => setState({ query: "", tab: "all" })} className="font-medium text-emerald-600 hover:underline dark:text-emerald-400">
            Show all
          </button>
        </>
      )}
    </div>
  );
}

// ---------- one project ----------
/**
 * Lays out a project's server-rendered parts for the current view. Hidden projects stay mounted
 * (just `hidden`), so switching tabs or searching is instant and nothing refetches.
 */
export function ProjectShell({
  n,
  sections = 3,
  head,
  status,
  summary,
  body,
  footer,
}: {
  n: number;
  /** How many provider sections the body has (3 to 5: GitHub, Supabase, Vercel, plus backend / R2). */
  sections?: number;
  head: ReactNode;
  status: ReactNode;
  summary: ReactNode;
  body: ReactNode;
  footer: ReactNode;
}) {
  const s = useUi();
  const visible = useVisible();
  const [open, setOpen] = useState(false);
  const shown = visible.has(n);
  // A search that narrows down to one project opens it.
  const expanded = open || (!!s.query && visible.size === 1);

  const frame = "overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-sm shadow-zinc-950/[0.03] dark:border-zinc-800 dark:bg-zinc-900/70 dark:shadow-none";
  const foot = "flex items-center justify-between gap-2 border-t border-zinc-100 px-4 py-2.5 text-[11px] text-zinc-400 dark:border-zinc-800/80 dark:text-zinc-500";

  if (s.view === "cards")
    return (
      <article hidden={!shown} className={`${frame} mb-5 break-inside-avoid transition-shadow hover:shadow-md`}>
        <header className="flex items-center justify-between gap-3 px-4 pb-3 pt-4">
          {head}
          {status}
        </header>
        {body}
        <footer className={foot}>{footer}</footer>
      </article>
    );

  return (
    <article hidden={!shown} className={`${frame} rounded-xl`}>
      <div
        onClick={(e) => {
          // Links and buttons inside the row keep their own behaviour.
          if ((e.target as HTMLElement).closest("a,button:not([data-row-toggle])")) return;
          setOpen(!expanded);
        }}
        className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3 transition-colors hover:bg-zinc-50/80 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto] dark:hover:bg-zinc-800/30"
      >
        {head}
        <div className="col-span-2 row-start-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:col-span-1 lg:row-start-auto xl:grid-cols-5">{summary}</div>
        <div className="col-start-2 row-start-1 flex items-center gap-2 lg:col-start-3">
          {status}
          <button
            type="button"
            data-row-toggle
            aria-expanded={expanded}
            aria-label={expanded ? "Hide details" : "Show details"}
            className="grid h-7 w-7 place-items-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <svg viewBox="0 0 24 24" className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
              <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </div>
      <div hidden={!expanded}>
        {/* Expanded: the provider sections side by side on wide screens. */}
        <div
          className={`lg:grid lg:divide-x lg:divide-zinc-100 dark:lg:divide-zinc-800/80 ${sections === 4 ? "lg:grid-cols-2 xl:grid-cols-4" : "lg:grid-cols-3"}`}
        >
          {body}
        </div>
        <footer className={foot}>{footer}</footer>
      </div>
    </article>
  );
}

/** Shows the Domains & hosting panel on the All and Domains tabs. */
export function DomainsArea({ children }: { children: ReactNode }) {
  const s = useUi();
  const show = s.tab === "all" || s.tab === "domains";
  return (
    <div hidden={!show} className={s.tab === "domains" ? "" : "mt-10"}>
      {children}
    </div>
  );
}
