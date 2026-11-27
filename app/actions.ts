"use server";

import { updateTag } from "next/cache";
import { getProject } from "@/lib/config";
import { CACHE_TAG, errorMessage, getJson } from "@/lib/http";

/** "Refresh now": expire every cached provider response so the re-render fetches fresh data. */
export async function refreshAll() {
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
