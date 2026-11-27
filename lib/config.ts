import "server-only";
import { createHash } from "node:crypto";

/** Slots PROJECT1_* … PROJECT50_* are read; gaps are fine. */
export const MAX_PROJECTS = 50;

/** One token, one or more repos (PROJECTn_GITHUB_REPO="owner/a,owner/b"). */
export type GithubConfig = { token: string; repos: string[] };
export type SupabaseConfig = {
  ref: string;
  /** Management API personal access token (sbp_...). Needed for health + SQL. */
  token?: string;
  /** Service role / secret key. Needed for the Prometheus metrics endpoint. */
  serviceKey?: string;
};
export type VercelConfig = { token: string; project: string; teamId?: string };

export type ProjectConfig = {
  /** 1-based slot number (PROJECT{n}_*) */
  n: number;
  name: string;
  /** Folder shown as a tab (PROJECTn_GROUP), e.g. "Clients". */
  group?: string;
  github?: GithubConfig;
  supabase?: SupabaseConfig;
  vercel?: VercelConfig;
};

function env(n: number, key: string): string | undefined {
  const v = process.env[`PROJECT${n}_${key}`]?.trim();
  return v ? v : undefined;
}

/**
 * Reads PROJECT{n}_* config for one slot. Returns undefined when the slot has no NAME.
 * Server-only: this module must never be imported from a client component.
 */
export function getProject(n: number): ProjectConfig | undefined {
  const name = env(n, "NAME");
  if (!name) return undefined;

  const ghToken = env(n, "GITHUB_TOKEN");
  const ghRepos = (env(n, "GITHUB_REPO") ?? "")
    .split(/[\s,]+/)
    // Accept "owner/repo" or a pasted https://github.com/owner/repo(.git) URL.
    .map((r) => r.trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, ""))
    .filter((r) => /^[\w.-]+\/[\w.-]+$/.test(r));

  const sbRef = env(n, "SUPABASE_REF");
  const sbToken = env(n, "SUPABASE_TOKEN");
  const sbKey = env(n, "SUPABASE_SERVICE_KEY");

  const vcToken = env(n, "VERCEL_TOKEN");
  const vcProject = env(n, "VERCEL_PROJECT");

  return {
    n,
    name,
    group: env(n, "GROUP"),
    github: ghToken && ghRepos.length ? { token: ghToken, repos: [...new Set(ghRepos)] } : undefined,
    supabase: sbRef && (sbToken || sbKey) ? { ref: sbRef, token: sbToken, serviceKey: sbKey } : undefined,
    vercel: vcToken && vcProject ? { token: vcToken, project: vcProject, teamId: env(n, "VERCEL_TEAM_ID") } : undefined,
  };
}

/**
 * Short one-way hash of a project's config. Passed into the cached fetchers so it becomes part of
 * the cache key: editing a token/repo in .env.local immediately invalidates that project's cache.
 */
export function configVersion(n: number): string {
  const p = getProject(n);
  return createHash("sha256").update(JSON.stringify(p ?? null)).digest("hex").slice(0, 12);
}

/** What the browser gets about a project: no tokens, only names that are shown on the page anyway. */
export type ProjectMeta = {
  n: number;
  name: string;
  group: string | null;
  /** Extra search terms: repo names, Supabase ref, Vercel project. */
  keywords: string[];
};

/** Public-safe summary of configured projects (names, folders and search terms only, no secrets). */
export function listProjects(): ProjectMeta[] {
  const out: ProjectMeta[] = [];
  for (let n = 1; n <= MAX_PROJECTS; n++) {
    const p = getProject(n);
    if (!p) continue;
    const keywords = [...(p.github?.repos ?? []), p.supabase?.ref, p.vercel?.project].filter((k): k is string => !!k);
    out.push({ n: p.n, name: p.name, group: p.group ?? null, keywords });
  }
  return out;
}
