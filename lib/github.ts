import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getProject } from "./config";
import { CACHE_TAG, HttpError, getJson, settle, type Result } from "./http";

export type GithubData = {
  repo: string;
  repoUrl: string;
  defaultBranch: string;
  /**
   * Last push to any branch. `at` comes from the repo's pushed_at. `by`/`branch` come from the
   * matching PushEvent when the events API still has it (GitHub drops events after ~90 days).
   */
  lastPush: { at: string; by: string | null; branch: string | null; commits: number | null } | null;
  latestCommit: {
    sha: string;
    message: string;
    author: string;
    date: string;
    url: string;
    /** From a "Device: <name>" trailer, else "(name)" in the git author name, else null. */
    device: string | null;
  } | null;
  aheadBranches: { name: string; aheadBy: number; behindBy: number; url: string }[];
  branchCount: number;
  /** True when we stopped comparing because the repo has many branches. */
  branchesTruncated: boolean;
  openPulls: { number: number; title: string; url: string; author: string; draft: boolean }[];
  openPullsCapped: boolean;
};

const MAX_COMPARE = 30;

type GhRepo = { default_branch: string; html_url: string; full_name: string; pushed_at: string | null };
type GhEvent = {
  type: string;
  created_at: string;
  actor: { login: string } | null;
  payload: { ref?: string; size?: number; distinct_size?: number };
};

/** How far apart pushed_at and a PushEvent's created_at can be and still be the same push. */
const PUSH_MATCH_MS = 10 * 60_000;

/**
 * Device detection, in priority order:
 *   1. a "Device: <name>" trailer line in the commit message (last one wins)
 *   2. text in parentheses in the git author name, e.g. "Kabilan (Laptop)" -> "Laptop"
 */
export function detectDevice(message: string, authorName: string | null | undefined): string | null {
  const trailers = [...message.matchAll(/^[ \t]*Device:(.*)$/gim)].map((m) => m[1].trim()).filter(Boolean);
  const fromTrailer = trailers.at(-1);
  if (fromTrailer) return fromTrailer;
  const paren = authorName ? /\(([^()]+)\)/.exec(authorName)?.[1]?.trim() : undefined;
  return paren || null;
}
type GhCommit = {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } | null; committer: { date: string } | null };
  author: { login: string } | null;
};
type GhBranch = { name: string };
type GhCompare = { ahead_by: number; behind_by: number; html_url: string };
type GhPull = { number: number; title: string; html_url: string; draft?: boolean; user: { login: string } | null };

// Keep "/" readable in branch names (feature/foo) but escape everything else.
const enc = (s: string) => encodeURIComponent(s).replace(/%2F/g, "/");

/**
 * One repo of project slot `n`. Each repo is cached and streamed separately.
 * `_version` is unused in the body; it only makes config changes part of the cache key.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function getGithubRepo(n: number, repoName: string, _version: string): Promise<Result<GithubData>> {
  "use cache";
  // expire < 5 min keeps this out of the prerendered shell: it always runs at request time,
  // then is reused for 60s. "Refresh now" expires the tag immediately.
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  cacheTag(CACHE_TAG, `project-${n}`);

  const cfg = getProject(n)?.github;
  // Only repos listed in .env.local can be fetched with this token.
  if (!cfg || !cfg.repos.includes(repoName)) return { status: "not_configured" };

  return settle(async () => {
    const api = `https://api.github.com/repos/${repoName}`;
    const headers = {
      Authorization: `Bearer ${cfg.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "pulse-dashboard",
    };
    const gh = <T,>(path: string) => getJson<T>(`${api}${path}`, { headers });

    let repo: GhRepo;
    try {
      repo = await gh<GhRepo>("");
    } catch (e) {
      if (e instanceof HttpError && e.status === 404) {
        throw new Error(
          `Repo "${repoName}" not found or the token can't see it. For a fine-grained token, add this repo under "Repository access" and grant Contents, Pull requests and Metadata (read-only).`,
        );
      }
      throw e;
    }
    const def = repo.default_branch;

    // These are independent: run them together.
    const [commit, branches, pulls, events] = await Promise.all([
      gh<GhCommit>(`/commits/${enc(def)}`).catch((e) => {
        // Empty repos return 409 here.
        if (e instanceof HttpError && e.status === 409) return null;
        throw e;
      }),
      gh<GhBranch[]>(`/branches?per_page=100`),
      gh<GhPull[]>(`/pulls?state=open&per_page=100`),
      // Optional extra detail (who/which branch); never fail the section over it.
      gh<GhEvent[]>(`/events?per_page=30`).catch(() => [] as GhEvent[]),
    ]);

    const pushEvent = events.find((e) => e.type === "PushEvent");
    let lastPush: GithubData["lastPush"] = null;
    if (repo.pushed_at) {
      const sameAsEvent = pushEvent && Math.abs(Date.parse(pushEvent.created_at) - Date.parse(repo.pushed_at)) <= PUSH_MATCH_MS;
      lastPush = {
        at: repo.pushed_at,
        by: sameAsEvent ? (pushEvent.actor?.login ?? null) : null,
        branch: sameAsEvent ? (pushEvent.payload.ref?.replace(/^refs\/heads\//, "") ?? null) : null,
        commits: sameAsEvent ? (pushEvent.payload.distinct_size ?? pushEvent.payload.size ?? null) : null,
      };
    } else if (pushEvent) {
      lastPush = {
        at: pushEvent.created_at,
        by: pushEvent.actor?.login ?? null,
        branch: pushEvent.payload.ref?.replace(/^refs\/heads\//, "") ?? null,
        commits: pushEvent.payload.distinct_size ?? pushEvent.payload.size ?? null,
      };
    }

    const others = branches.filter((b) => b.name !== def);
    const toCompare = others.slice(0, MAX_COMPARE);
    const compares = await Promise.all(
      toCompare.map((b) =>
        gh<GhCompare>(`/compare/${enc(def)}...${enc(b.name)}?per_page=1`)
          .then((c) => ({ name: b.name, aheadBy: c.ahead_by, behindBy: c.behind_by, url: `${repo.html_url}/compare/${enc(def)}...${enc(b.name)}` }))
          .catch(() => null),
      ),
    );

    return {
      repo: repo.full_name,
      repoUrl: repo.html_url,
      defaultBranch: def,
      lastPush,
      latestCommit: commit
        ? {
            sha: commit.sha,
            message: commit.commit.message.split("\n")[0],
            author: commit.author?.login ?? commit.commit.author?.name?.replace(/\s*\([^()]*\)\s*/g, " ").trim() ?? "unknown",
            date: commit.commit.author?.date ?? commit.commit.committer?.date ?? "",
            url: commit.html_url,
            device: detectDevice(commit.commit.message, commit.commit.author?.name),
          }
        : null,
      aheadBranches: compares
        .filter((c): c is NonNullable<typeof c> => !!c && c.aheadBy > 0)
        .sort((a, b) => b.aheadBy - a.aheadBy),
      branchCount: branches.length,
      branchesTruncated: others.length > MAX_COMPARE,
      openPulls: pulls.map((p) => ({ number: p.number, title: p.title, url: p.html_url, author: p.user?.login ?? "", draft: !!p.draft })),
      openPullsCapped: pulls.length >= 100,
    };
  });
}
