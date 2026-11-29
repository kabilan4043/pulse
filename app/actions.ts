"use server";

import { updateTag } from "next/cache";
import { getHostingerToken, getProject } from "@/lib/config";
import { CACHE_TAG, errorMessage, getJson } from "@/lib/http";
import { appBase, type RawBuild } from "@/lib/hostinger";
import { requireAuth } from "@/lib/auth";

export type AppActionResult = { ok: true; message: string } | { ok: false; error: string };

/**
 * Hostinger Node.js app actions for a project's BACKEND_URL:
 * - "redeploy": start a new build from the same Git repo/branch and settings as the latest Git
 *   build (pulls the branch's current head), like Hostinger's own Redeploy.
 * - "restart": restart the running Node.js process without rebuilding.
 * The browser only sends the slot number; the app is looked up on the server from config.
 */
export async function hostingerAppAction(n: number, action: "redeploy" | "restart"): Promise<AppActionResult> {
  try {
    await requireAuth();
    if (!Number.isInteger(n) || (action !== "redeploy" && action !== "restart")) throw new Error("Invalid request");
    const backend = getProject(n)?.backend;
    const token = getHostingerToken();
    if (!backend || !token) throw new Error("This project has no Hostinger backend configured");
    const host = new URL(backend.url).host;
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };

    // Fresh (uncached) lookup of the website that serves the backend.
    type Site = { domain: string; website_type: string; username: string };
    const sites: Site[] = [];
    for (let page = 1; page <= 10; page++) {
      const r = await getJson<{ data: Site[]; meta?: { per_page: number; total: number } }>(
        `https://developers.hostinger.com/api/hosting/v1/websites?per_page=100&page=${page}`,
        { headers },
      );
      sites.push(...r.data);
      if (!r.meta || page * r.meta.per_page >= r.meta.total || r.data.length === 0) break;
    }
    const site = sites.find((w) => w.domain === host && w.website_type === "nodejs");
    if (!site) throw new Error(`${host} isn't a Node.js app in this Hostinger account`);
    const base = appBase(site.username, site.domain);

    if (action === "restart") {
      await getJson(`${base}/nodejs/server/restart`, { method: "POST", headers });
      updateTag(CACHE_TAG);
      return { ok: true, message: "Restart requested" };
    }

    const { data: builds } = await getJson<{ data: RawBuild[] }>(`${base}/nodejs/builds?per_page=5`, { headers });
    if (builds.some((b) => b.state === "pending" || b.state === "running")) throw new Error("A build is already running");
    const last = builds.find((b) => b.options?.source_type === "git" && b.options.source_options?.installation_uuid);
    const o = last?.options;
    const so = o?.source_options;
    if (!o || !so) throw new Error("No previous Git build to copy settings from; deploy once from hPanel first");

    const started = await getJson<{ uuid: string; state: string }>(`${base}/nodejs/builds`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        node_version: o.node_version,
        app_type: o.app_type,
        root_directory: o.root_directory,
        output_directory: o.output_directory,
        build_script: o.build_script,
        entry_file: o.entry_file ?? null,
        package_manager: o.package_manager ?? null,
        source_type: "git",
        source_options: { owner: so.owner, repository: so.repository, branch: so.branch, installation_uuid: so.installation_uuid },
      }),
    });
    updateTag(CACHE_TAG);
    return { ok: true, message: `Build ${started.state} from ${so.owner}/${so.repository} (${so.branch})` };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

/** "Refresh now": expire every cached provider response so the re-render fetches fresh data. */
export async function refreshAll() {
  await requireAuth();
  updateTag(CACHE_TAG);
}

export type RedeployResult = { ok: true; inspectorUrl: string | null; url: string } | { ok: false; error: string };

/**
 * Redeploys an existing Vercel deployment (same commit, same settings), like the dashboard's
 * "Redeploy" button. The token is read here on the server; the browser only sends the slot
 * number and the deployment id it is looking at, and we check that id belongs to the
 * configured project before doing anything.
 */
export async function redeploy(n: number, deploymentId: string): Promise<RedeployResult> {
  try {
    await requireAuth();
    if (!Number.isInteger(n) || !/^dpl_[A-Za-z0-9]+$/.test(deploymentId)) throw new Error("Invalid request");
    const cfg = getProject(n)?.vercel;
    if (!cfg) throw new Error("Vercel is not configured for this project");

    const team = cfg.teamId ? `teamId=${encodeURIComponent(cfg.teamId)}` : "";
    const headers = { Authorization: `Bearer ${cfg.token}` };

    const [project, dep] = await Promise.all([
      getJson<{ id: string; name: string }>(`https://api.vercel.com/v9/projects/${encodeURIComponent(cfg.project)}?${team}`, { headers }),
      getJson<{ id: string; projectId?: string; name: string; target?: string | null }>(
        `https://api.vercel.com/v13/deployments/${encodeURIComponent(deploymentId)}?${team}`,
        { headers },
      ),
    ]);
    if (dep.projectId && dep.projectId !== project.id) throw new Error("That deployment belongs to a different project");

    const created = await getJson<{ id: string; url: string; inspectorUrl?: string | null }>(
      `https://api.vercel.com/v13/deployments?${team}${team ? "&" : ""}forceNew=1`,
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          name: project.name,
          project: project.id,
          deploymentId,
          // Keep production deploys on production; anything else stays a preview.
          ...(dep.target === "production" ? { target: "production" } : {}),
        }),
      },
    );

    // Show the new "Building…" deployment straight away.
    updateTag(CACHE_TAG);
    return { ok: true, inspectorUrl: created.inspectorUrl ?? null, url: `https://${created.url}` };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}
