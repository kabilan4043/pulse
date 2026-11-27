import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getProject } from "./config";
import { CACHE_TAG, getJson, settle, type Result } from "./http";

export type DeployState = "BUILDING" | "ERROR" | "INITIALIZING" | "QUEUED" | "READY" | "CANCELED" | "DELETED" | string;

export type Deployment = {
  id: string;
  state: DeployState;
  target: string | null;
  branch: string | null;
  commitMessage: string | null;
  /** When the deployment was created (queued). */
  createdAt: number;
  /** When the build actually started, if known. */
  buildingAt: number | null;
  /** When it finished (READY, ERROR or CANCELED). Null while still building. */
  readyAt: number | null;
  /** readyAt - (buildingAt ?? createdAt), in ms. */
  buildMs: number | null;
  trigger: { kind: "git" | "cli" | "redeploy" | "api" | "other"; label: string; by: string | null };
  url: string;
  inspectorUrl: string | null;
};

export type VercelData = {
  projectName: string;
  /** Production domain if one is assigned, otherwise null. */
  productionUrl: string | null;
  latest: Deployment | null;
  /** Up to 5 most recent deployments (newest first), for the status strip. */
  recent: Deployment[];
};

type VcProject = { id: string; name: string; targets?: { production?: { alias?: string[] } }; alias?: { domain: string }[] };
type VcDeployment = {
  uid: string;
  url: string;
  state?: string;
  readyState?: string;
  target?: string | null;
  created?: number;
  createdAt?: number;
  buildingAt?: number;
  ready?: number;
  /** e.g. "git", "cli", "redeploy", "import", "api-trigger-git-deploy" */
  source?: string;
  creator?: { username?: string; githubLogin?: string } | null;
  inspectorUrl?: string | null;
  meta?: Record<string, string | undefined>;
};

const FINISHED = new Set(["READY", "ERROR", "CANCELED"]);

// `_version` is unused in the body; it only makes config changes part of the cache key.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function getVercel(n: number, _version: string): Promise<Result<VercelData>> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  cacheTag(CACHE_TAG, `project-${n}`);

  const cfg = getProject(n)?.vercel;
  if (!cfg) return { status: "not_configured" };

  return settle(async () => {
    const qs = (extra: Record<string, string> = {}) => {
      const p = new URLSearchParams(extra);
      if (cfg.teamId) p.set("teamId", cfg.teamId);
      const s = p.toString();
      return s ? `?${s}` : "";
    };
    const headers = { Authorization: `Bearer ${cfg.token}` };
    const projectReq = getJson<VcProject>(`https://api.vercel.com/v9/projects/${encodeURIComponent(cfg.project)}${qs()}`, { headers });
    const deploymentsFor = (projectId: string) =>
      getJson<{ deployments: VcDeployment[] }>(`https://api.vercel.com/v6/deployments${qs({ projectId, limit: "5" })}`, { headers });

    // If we already have a project ID, fetch both in parallel; a name needs resolving first.
    const [project, deps] = cfg.project.startsWith("prj_")
      ? await Promise.all([projectReq, deploymentsFor(cfg.project)])
      : await projectReq.then(async (p) => [p, await deploymentsFor(p.id)] as const);

    const recent = (deps.deployments ?? []).map(toDeployment);
    const prodAlias = project.targets?.production?.alias?.[0] ?? project.alias?.[0]?.domain ?? null;

    return {
      projectName: project.name,
      productionUrl: prodAlias ? `https://${prodAlias}` : null,
      latest: recent[0] ?? null,
      recent,
    };
  });
}

function toDeployment(d: VcDeployment): Deployment {
  const m = d.meta ?? {};
  const state = (d.readyState ?? d.state ?? "UNKNOWN").toUpperCase();
  const branch = m.githubCommitRef ?? m.gitlabCommitRef ?? m.bitbucketCommitRef ?? null;
  const createdAt = d.createdAt ?? d.created ?? 0;
  const buildingAt = d.buildingAt ?? null;
  // `ready` is only meaningful once the deployment has finished.
  const readyAt = FINISHED.has(state) && d.ready ? d.ready : null;
  const start = buildingAt ?? createdAt;
  return {
    id: d.uid,
    state,
    target: d.target ?? null,
    branch,
    commitMessage: (m.githubCommitMessage ?? m.gitlabCommitMessage ?? m.bitbucketCommitMessage ?? "").split("\n")[0] || null,
    createdAt,
    buildingAt,
    readyAt,
    buildMs: readyAt && start && readyAt >= start ? readyAt - start : null,
    trigger: toTrigger(d, branch),
    url: `https://${d.url}`,
    inspectorUrl: d.inspectorUrl ?? null,
  };
}

function toTrigger(d: VcDeployment, branch: string | null): Deployment["trigger"] {
  const m = d.meta ?? {};
  const by = m.githubCommitAuthorLogin ?? m.githubCommitAuthorName ?? d.creator?.githubLogin ?? d.creator?.username ?? null;
  const cliBy = d.creator?.username ?? d.creator?.githubLogin ?? null;
  const hasGitMeta = !!(m.githubCommitSha || m.gitlabCommitSha || m.bitbucketCommitSha);
  const source = d.source ?? (hasGitMeta ? "git" : undefined);

  switch (source) {
    case "git":
      return { kind: "git", label: branch ? `Git push · ${branch}` : "Git push", by };
    case "cli":
      return { kind: "cli", label: "CLI", by: cliBy };
    case "redeploy":
      return { kind: "redeploy", label: branch ? `Redeploy · ${branch}` : "Redeploy", by: cliBy };
    case "api-trigger-git-deploy":
    case "import":
    case "import/repo":
    case "clone/repo":
      return { kind: "api", label: `${source === "api-trigger-git-deploy" ? "API (Git)" : "Import"}${branch ? ` · ${branch}` : ""}`, by: cliBy };
    case undefined:
      // No source and no git metadata: almost always a CLI deploy.
      return { kind: "cli", label: "CLI", by: cliBy };
    default:
      return { kind: "other", label: source + (branch ? ` · ${branch}` : ""), by: cliBy };
  }
}
