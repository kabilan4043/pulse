import type { NextRequest } from "next/server";
import { authConfigured, authRequired, isAuthenticated } from "@/lib/auth";
import { getProject, MAX_PROJECTS } from "@/lib/config";

/**
 * GET /api/github/download?n=<slot>&repo=<owner/name>&ref=<branch>
 *
 * Streams a ZIP of a configured repo, fetched server-side with that project's token, so you can
 * grab code without signing in to each GitHub account. The token never reaches the browser.
 *
 * Guards (source code is sensitive):
 * - With a password set, and always when deployed: requires a signed-in session (checked here,
 *   not just in proxy.ts). Deployed without a password, Pulse stays locked.
 * - Locally without a password: only answers requests addressed to localhost/127.0.0.1 (blocks
 *   DNS-rebinding tricks and other devices on the network).
 * - Only same-origin or typed-in requests (Sec-Fetch-Site), so another website can't trigger it.
 * - Only repos listed in .env.local for that project; the ref is validated.
 */

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
// Branch/tag names: no "..", no leading "/", no control or special characters.
const REF = /^(?!\/)(?!.*\.\.)[A-Za-z0-9._/-]{1,200}$/;

function deny(status: number, message: string) {
  return new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function GET(request: NextRequest) {
  if (authRequired()) {
    // Password set (or deployed): only a signed-in session may download.
    if (!authConfigured()) return deny(503, "Pulse is locked: no password configured.");
    if (!(await isAuthenticated())) return deny(401, "Not signed in. Log in to Pulse first.");
  } else {
    // Local without a password: only requests addressed to this computer.
    const host = (request.headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
    if (!LOCAL_HOSTS.has(host)) return deny(403, "Repo downloads only work when Pulse is opened on this computer (http://localhost).");
  }

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return deny(403, "Blocked: downloads must be started from Pulse itself.");
  }

  const params = request.nextUrl.searchParams;
  const n = Number(params.get("n"));
  const repo = params.get("repo") ?? "";
  const ref = params.get("ref") ?? "";
  if (!Number.isInteger(n) || n < 1 || n > MAX_PROJECTS) return deny(400, "Invalid project");
  if (ref && !REF.test(ref)) return deny(400, "Invalid branch name");

  const gh = getProject(n)?.github;
  if (!gh || !gh.repos.includes(repo)) return deny(404, "That repo isn't configured for this project");

  const refPath = ref ? "/" + ref.split("/").map(encodeURIComponent).join("/") : "";
  let res: Response;
  try {
    // GitHub answers with a redirect to a short-lived codeload URL; fetch follows it server-side.
    res = await fetch(`https://api.github.com/repos/${repo}/zipball${refPath}`, {
      headers: {
        Authorization: `Bearer ${gh.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "pulse-dashboard",
      },
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(5 * 60_000),
    });
  } catch {
    return deny(502, "Couldn't reach GitHub");
  }
  if (!res.ok || !res.body) {
    return deny(res.status === 404 ? 404 : 502, res.status === 404 ? "Repo or branch not found (or the token can't read it)" : `GitHub returned ${res.status}`);
  }

  const file = `${repo.split("/")[1]}-${(ref || "default").replace(/[^\w.-]+/g, "-")}.zip`;
  const headers: Record<string, string> = {
    "Content-Type": "application/zip",
    "Content-Disposition": `attachment; filename="${file}"`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  const length = res.headers.get("content-length");
  if (length) headers["Content-Length"] = length;
  return new Response(res.body, { headers });
}
