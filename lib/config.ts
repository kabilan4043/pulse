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
  /** Optional plan override ("free", "pro", "team") for quota bars. */
  plan?: string;
};
export type VercelConfig = { token: string; project: string; teamId?: string };
/** Cloudflare R2 bucket, read through its S3-compatible API. */
export type R2Config = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string; publicUrl?: string };
/** A backend server checked over HTTP (e.g. Medusa on Hostinger). */
export type BackendConfig = { url: string; label: string; healthPath: string };

export type ProjectConfig = {
  /** 1-based slot number (PROJECT{n}_*) */
  n: number;
  name: string;
  /** Folder shown as a tab (PROJECTn_GROUP), e.g. "Clients". */
  group?: string;
  github?: GithubConfig;
  supabase?: SupabaseConfig;
  vercel?: VercelConfig;
  backend?: BackendConfig;
  r2?: R2Config;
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

  // Backend base URL, e.g. https://api.example.com (a trailing slash or path is trimmed off).
  let backend: BackendConfig | undefined;
  const beUrl = env(n, "BACKEND_URL");
  if (beUrl) {
    try {
      const u = new URL(/^https?:\/\//i.test(beUrl) ? beUrl : `https://${beUrl}`);
      const path = env(n, "BACKEND_HEALTH_PATH") ?? "/health";
      backend = { url: u.origin, label: env(n, "BACKEND_LABEL") ?? "Backend", healthPath: path.startsWith("/") ? path : `/${path}` };
    } catch {
      backend = undefined;
    }
  }

  const r2Endpoint = env(n, "R2_ENDPOINT")?.replace(/\/+$/, "");
  const r2Bucket = env(n, "R2_BUCKET");
  const r2Key = env(n, "R2_ACCESS_KEY_ID");
  const r2Secret = env(n, "R2_SECRET_ACCESS_KEY");
  const r2 =
    r2Endpoint && r2Bucket && r2Key && r2Secret
      ? { endpoint: r2Endpoint, bucket: r2Bucket, accessKeyId: r2Key, secretAccessKey: r2Secret, publicUrl: env(n, "R2_PUBLIC_URL")?.replace(/\/+$/, "") }
      : undefined;

  const vcToken = env(n, "VERCEL_TOKEN");
  const vcProject = env(n, "VERCEL_PROJECT");

  return {
    n,
    name,
    group: env(n, "GROUP"),
    github: ghToken && ghRepos.length ? { token: ghToken, repos: [...new Set(ghRepos)] } : undefined,
    supabase: sbRef && (sbToken || sbKey) ? { ref: sbRef, token: sbToken, serviceKey: sbKey, plan: env(n, "SUPABASE_PLAN") } : undefined,
    vercel: vcToken && vcProject ? { token: vcToken, project: vcProject, teamId: env(n, "VERCEL_TEAM_ID") } : undefined,
    backend,
    r2,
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
    const keywords = [...(p.github?.repos ?? []), p.supabase?.ref, p.vercel?.project, p.backend && new URL(p.backend.url).host, p.backend?.label, p.r2?.bucket, p.r2 && "r2 cloudflare"].filter(
      (k): k is string => !!k,
    );
    out.push({ n: p.n, name: p.name, group: p.group ?? null, keywords });
  }
  return out;
}

// ---------- account-wide providers ----------

/** Hostinger API token (hPanel → Profile → API). One per account, not per project. */
export function getHostingerToken(): string | undefined {
  const v = process.env.HOSTINGER_API_TOKEN?.trim();
  return v ? v : undefined;
}

/** Cache-key hash for the Hostinger token, like configVersion(). */
export function hostingerVersion(): string {
  return createHash("sha256").update(getHostingerToken() ?? "").digest("hex").slice(0, 12);
}
