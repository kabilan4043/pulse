import { Suspense } from "react";
import type { GithubData } from "@/lib/github";
import type { Result } from "@/lib/http";
import type { SupabaseData } from "@/lib/supabase";
import type { Deployment, VercelData } from "@/lib/vercel";
import type { BackendData } from "@/lib/backend";
import type { HostingerData, NodeApp } from "@/lib/hostinger";
import type { R2Data } from "@/lib/r2";
import { formatBytes, formatDuration } from "@/lib/format";
import { AppActionButtons, RedeployButton, TimeAgo } from "./client";
import { Bar, Dot, ErrorBox, ExtLink, FetchMeta, NotConfigured, Pill, ProviderIcon, Section, SectionEmpty, SectionSkeleton, type Tone } from "./ui";

// ======================= GitHub =======================

export type RepoPromise = { n: number; name: string; data: Promise<Result<GithubData>> };

/**
 * One repo: full details. Several repos: a compact list, one expandable row per repo, so a
 * project with many repos doesn't make its card much taller than the others.
 */
export function GithubSection({ repos }: { repos: RepoPromise[] | null }) {
  if (!repos || repos.length === 0) return <SectionEmpty provider="github" hint="Set GITHUB_TOKEN and GITHUB_REPO in .env.local" />;

  if (repos.length === 1)
    return (
      <Suspense fallback={<SectionSkeleton provider="github" rows={4} />}>
        <GithubSingle n={repos[0].n} data={repos[0].data} />
      </Suspense>
    );

  return (
    <Section provider="github" right={<span className="text-zinc-400 dark:text-zinc-500">{repos.length} repos</span>}>
      <ul className="-mx-2 space-y-0.5">
        {repos.map((r) => (
          <li key={r.name}>
            <Suspense fallback={<RepoRowSkeleton name={r.name} />}>
              <GithubRepoRow n={r.n} name={r.name} data={r.data} />
            </Suspense>
          </li>
        ))}
      </ul>
    </Section>
  );
}

async function GithubSingle({ n, data }: { n: number; data: Promise<Result<GithubData>> }) {
  const r = await data;
  if (r.status === "not_configured") return <SectionEmpty provider="github" hint="Set GITHUB_TOKEN and GITHUB_REPO in .env.local" />;
  if (r.status === "error")
    return (
      <Section provider="github" meta={<FetchMeta result={r} />}>
        <ErrorBox message={r.error} />
      </Section>
    );
  return (
    <Section provider="github" meta={<FetchMeta result={r} />}>
      <RepoLine g={r.data} n={n} />
      <RepoBody g={r.data} n={n} />
    </Section>
  );
}

const repoShort = (full: string) => full.split("/").pop() ?? full;

function Chevron() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0 text-zinc-400 transition-transform group-open:rotate-90" fill="currentColor" aria-hidden>
      <path d="M6 4l4 4-4 4V4z" />
    </svg>
  );
}

const summaryCls =
  "flex cursor-pointer list-none flex-col gap-0.5 rounded-lg px-2 py-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 [&::-webkit-details-marker]:hidden";
const detailsCls = "group rounded-lg open:bg-zinc-50/70 open:ring-1 open:ring-inset open:ring-zinc-200/70 dark:open:bg-zinc-800/30 dark:open:ring-zinc-800";

function RepoRowSkeleton({ name }: { name: string }) {
  return (
    <div className="flex flex-col gap-1 px-2 py-1.5" aria-busy aria-label={`Loading ${name}`}>
      <div className="flex items-center gap-2 text-xs">
        <Chevron />
        <span className="font-mono font-medium text-zinc-700 dark:text-zinc-300">{repoShort(name)}</span>
        <span className="ml-auto h-3 w-12 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
      </div>
      <div className="ml-5 h-3 w-2/3 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
    </div>
  );
}

async function GithubRepoRow({ n, name, data }: { n: number; name: string; data: Promise<Result<GithubData>> }) {
  const r = await data;
  if (r.status !== "ok")
    return (
      <details className={detailsCls}>
        <summary className={summaryCls}>
          <span className="flex items-center gap-2 text-xs">
            <Chevron />
            <span className="truncate font-mono font-medium text-zinc-800 dark:text-zinc-200">{repoShort(name)}</span>
            <span className="ml-auto">
              <Pill tone={r.status === "error" ? "bad" : "neutral"}>{r.status === "error" ? "Error" : "Not configured"}</Pill>
            </span>
          </span>
        </summary>
        <div className="px-2 pb-2.5 pt-1">{r.status === "error" ? <ErrorBox message={r.error} /> : <NotConfigured />}</div>
      </details>
    );

  const g = r.data;
  const c = g.latestCommit;
  return (
    <details className={detailsCls}>
      <summary className={summaryCls}>
        <span className="flex min-w-0 items-center gap-2 text-xs">
          <Chevron />
          <span className="truncate font-mono font-medium text-zinc-800 dark:text-zinc-200" title={g.repo}>
            {repoShort(g.repo)}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-2 text-zinc-400 dark:text-zinc-500">
            {g.aheadBranches.length > 0 && (
              <span className="tabular-nums" title={`${g.aheadBranches.length} branch(es) ahead of ${g.defaultBranch}`}>
                ↑{g.aheadBranches.length}
              </span>
            )}
            {g.openPulls.length > 0 && (
              <span className="tabular-nums" title={`${g.openPulls.length} open pull request(s)`}>
                PR {g.openPulls.length}
              </span>
            )}
            {c && <TimeAgo ts={c.date} />}
            <DownloadZip n={n} repo={g.repo} branch={g.defaultBranch} />
          </span>
        </span>
        <span className="ml-5 truncate text-xs text-zinc-500 dark:text-zinc-400">{c ? c.message : "No commits yet"}</span>
      </summary>
      <div className="px-2 pb-2.5 pt-1.5">
        <div className="mb-2.5 flex items-center justify-between gap-2 text-xs">
          <RepoLink g={g} n={n} download={false} />
          <FetchMeta result={r} />
        </div>
        <RepoBody g={g} n={n} />
      </div>
    </details>
  );
}

const downloadHref = (n: number, repo: string, ref: string) =>
  `/api/github/download?n=${n}&repo=${encodeURIComponent(repo)}&ref=${encodeURIComponent(ref)}`;

function DownloadIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
      <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** ZIP of a branch, streamed through Pulse with the project's token (see app/api/github/download). */
function DownloadZip({ n, repo, branch }: { n: number; repo: string; branch: string }) {
  return (
    <a
      href={downloadHref(n, repo, branch)}
      download
      title={`Download the latest ${repo} (${branch}) as a ZIP. Uses the token saved for this project, so no GitHub sign-in is needed.`}
      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 ring-1 ring-inset ring-zinc-200 transition hover:bg-emerald-50 hover:text-emerald-700 hover:ring-emerald-600/30 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700 dark:hover:bg-emerald-500/10 dark:hover:text-emerald-400"
    >
      <DownloadIcon />
      Download
    </a>
  );
}

function RepoLink({ g, n, download = true }: { g: GithubData; n: number; download?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-xs">
      <ExtLink href={g.repoUrl} className="truncate font-mono text-zinc-600 dark:text-zinc-400">
        {g.repo}
      </ExtLink>
      <span className="shrink-0 rounded bg-zinc-100 px-1 font-mono text-[11px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">{g.defaultBranch}</span>
      {download && <DownloadZip n={n} repo={g.repo} branch={g.defaultBranch} />}
    </span>
  );
}

function RepoLine({ g, n }: { g: GithubData; n: number }) {
  return (
    <div className="mb-2.5">
      <RepoLink g={g} n={n} />
    </div>
  );
}

function RepoBody({ g, n }: { g: GithubData; n: number }) {
  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-xs">
        <dt className="pt-px text-zinc-500 dark:text-zinc-400">Last push</dt>
        <dd className="min-w-0 text-zinc-500 dark:text-zinc-400">
          {g.lastPush ? (
            <>
              <TimeAgo ts={g.lastPush.at} className="font-medium text-zinc-900 dark:text-zinc-100" />
              {g.lastPush.by && <> · {g.lastPush.by}</>}
              {g.lastPush.branch && (
                <>
                  {" → "}
                  <span className="font-mono">{g.lastPush.branch}</span>
                </>
              )}
              {g.lastPush.commits != null && g.lastPush.commits > 0 && (
                <span className="text-zinc-400">
                  {" "}
                  ({g.lastPush.commits} commit{g.lastPush.commits === 1 ? "" : "s"})
                </span>
              )}
            </>
          ) : (
            "Never"
          )}
        </dd>

        <dt className="pt-px text-zinc-500 dark:text-zinc-400">Last commit</dt>
        <dd className="min-w-0">
          {g.latestCommit ? (
            <>
              <ExtLink href={g.latestCommit.url} className="line-clamp-2 text-[13px] font-medium leading-snug text-zinc-900 dark:text-zinc-100">
                {g.latestCommit.message}
              </ExtLink>
              <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-zinc-500 dark:text-zinc-400">
                <span className="font-mono">{g.latestCommit.sha.slice(0, 7)}</span>
                <span aria-hidden>·</span>
                <span>{g.latestCommit.author}</span>
                <span aria-hidden>·</span>
                <TimeAgo ts={g.latestCommit.date} />
                <DeviceTag device={g.latestCommit.device} />
              </p>
            </>
          ) : (
            <span className="text-zinc-500">No commits yet</span>
          )}
        </dd>
      </dl>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <div className="min-w-0">
          <p className="mb-1 text-zinc-500 dark:text-zinc-400">
            Ahead of {g.defaultBranch}{" "}
            <span className="text-zinc-400 dark:text-zinc-500">
              ({g.aheadBranches.length}/{Math.max(0, g.branchCount - 1)}
              {g.branchesTruncated ? "+" : ""})
            </span>
          </p>
          {g.aheadBranches.length === 0 ? (
            <p className="text-zinc-400 dark:text-zinc-500">None</p>
          ) : (
            <ul className="space-y-0.5">
              {g.aheadBranches.slice(0, 4).map((b) => (
                <li key={b.name} className="flex items-center justify-between gap-2">
                  <ExtLink href={b.url} className="truncate font-mono text-zinc-700 dark:text-zinc-300" title={b.name}>
                    {b.name}
                  </ExtLink>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span className="tabular-nums text-zinc-500" title={`${b.aheadBy} ahead, ${b.behindBy} behind`}>
                      +{b.aheadBy}
                    </span>
                    <a
                      href={downloadHref(n, g.repo, b.name)}
                      download
                      title={`Download ${b.name} as a ZIP`}
                      aria-label={`Download ${b.name} as a ZIP`}
                      className="grid h-5 w-5 place-items-center rounded text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      <DownloadIcon />
                    </a>
                  </span>
                </li>
              ))}
              {g.aheadBranches.length > 4 && <li className="text-zinc-400">+{g.aheadBranches.length - 4} more</li>}
            </ul>
          )}
        </div>

        <div className="min-w-0">
          <p className="mb-1 text-zinc-500 dark:text-zinc-400">
            Open PRs{" "}
            <ExtLink href={`${g.repoUrl}/pulls`} className="text-zinc-400 dark:text-zinc-500">
              ({g.openPulls.length}
              {g.openPullsCapped ? "+" : ""})
            </ExtLink>
          </p>
          {g.openPulls.length === 0 ? (
            <p className="text-zinc-400 dark:text-zinc-500">None</p>
          ) : (
            <ul className="space-y-0.5">
              {g.openPulls.slice(0, 4).map((p) => (
                <li key={p.number} className="flex min-w-0 gap-1">
                  <span className="shrink-0 tabular-nums text-zinc-400">#{p.number}</span>
                  <ExtLink href={p.url} className="truncate text-zinc-700 dark:text-zinc-300" title={p.title}>
                    {p.draft && <span className="text-zinc-400">[draft] </span>}
                    {p.title}
                  </ExtLink>
                </li>
              ))}
              {g.openPulls.length > 4 && (
                <li>
                  <ExtLink href={`${g.repoUrl}/pulls`} className="text-zinc-400">
                    View all {g.openPulls.length} →
                  </ExtLink>
                </li>
              )}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function DeviceTag({ device }: { device: string | null }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-1 py-px text-[11px] ring-1 ring-inset ${
        device
          ? "bg-zinc-50 text-zinc-700 ring-zinc-200 dark:bg-zinc-800/60 dark:text-zinc-300 dark:ring-zinc-700"
          : "text-zinc-400 ring-zinc-200 dark:text-zinc-500 dark:ring-zinc-800"
      }`}
      title={device ? "From the commit's Device: trailer or the (name) in the git author name" : 'Add a "Device: <name>" trailer to commits, or set your git user.name to "Name (Device)"'}
    >
      <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <rect x="3" y="4" width="18" height="12" rx="1.5" />
        <path d="M2 20h20" strokeLinecap="round" />
      </svg>
      {device ?? "Unknown device"}
    </span>
  );
}

// ======================= Supabase =======================

export const healthTone = (status: string): Tone =>
  status === "ACTIVE_HEALTHY" ? "ok" : status === "COMING_UP" ? "busy" : status === "UNKNOWN" ? "neutral" : "bad";

export const healthWord = (status: string) =>
  status === "COMING_UP" ? "starting" : status === "UNHEALTHY" ? "unhealthy" : status === "UNKNOWN" ? "unknown" : status.toLowerCase().replace(/_/g, " ");

export async function SupabaseSection({ data }: { data: Promise<Result<SupabaseData>> }) {
  const r = await data;
  if (r.status === "not_configured") return <SectionEmpty provider="supabase" hint="Set SUPABASE_REF plus SUPABASE_TOKEN and/or SUPABASE_SERVICE_KEY" />;
  if (r.status === "error")
    return (
      <Section provider="supabase" meta={<FetchMeta result={r} />}>
        <ErrorBox message={r.error} />
      </Section>
    );

  const { health, metrics, sizes, dashboardUrl, ref, plan } = r.data;
  return (
    <Section provider="supabase" meta={<FetchMeta result={r} />}>
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ExtLink href={dashboardUrl} className="truncate font-mono text-xs text-zinc-600 dark:text-zinc-400">
            {ref}
          </ExtLink>
          {health.status === "ok" && (
            <div className="flex flex-wrap gap-1">
              {health.data.map((s) => (
                <Pill key={s.name} tone={healthTone(s.status)} title={s.error ?? s.status}>
                  {s.name}
                  {healthTone(s.status) !== "ok" && <span className="font-normal opacity-80">· {healthWord(s.status)}</span>}
                </Pill>
              ))}
            </div>
          )}
        </div>
        {health.status === "error" && <ErrorBox message={`Health: ${health.error}`} />}
        {health.status === "not_configured" && <NotConfigured hint="Health needs SUPABASE_TOKEN" />}

        {metrics.status === "ok" ? (
          <div className="space-y-2">
            <Bar
              label="CPU"
              pct={metrics.data.cpuPct}
              detail={
                <span title={metrics.data.cpuWindowSec ? `Average over the last ${metrics.data.cpuWindowSec}s` : "Average since the instance booted. Becomes a live figure after the next refresh (≥1 min)."}>
                  {metrics.data.cpuCores ? `${metrics.data.cpuCores} cores` : ""}
                  {metrics.data.cpuWindowSec ? "" : " · since boot"}
                </span>
              }
            />
            <Bar label="RAM" pct={metrics.data.memPct} detail={`${formatBytes(metrics.data.memUsedBytes)} / ${formatBytes(metrics.data.memTotalBytes)}`} />
            <Bar
              label={`Disk${metrics.data.diskMount ? ` (${metrics.data.diskMount})` : ""}`}
              pct={metrics.data.diskPct}
              detail={`${formatBytes(metrics.data.diskUsedBytes)} / ${formatBytes(metrics.data.diskTotalBytes)}`}
            />
          </div>
        ) : metrics.status === "error" ? (
          <ErrorBox message={`Metrics: ${metrics.error}`} />
        ) : (
          <NotConfigured hint="CPU/RAM/disk need SUPABASE_SERVICE_KEY" />
        )}

        {sizes.status === "ok" && plan ? (
          <div className="space-y-2 rounded-lg bg-zinc-50 px-2.5 py-2 dark:bg-zinc-800/40">
            <p className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
              <span
                className="font-medium"
                title={
                  plan.source === "api"
                    ? "Plan read from your Supabase organization"
                    : plan.source === "env"
                      ? "Plan set with SUPABASE_PLAN in .env.local"
                      : "Detected from the 0.5 GB compute size, which only the Free plan uses. Set SUPABASE_PLAN to override."
                }
              >
                {plan.name} plan usage
              </span>
              <span>per project</span>
            </p>
            <Bar label="Database" pct={(sizes.data.dbBytes / plan.dbBytes) * 100} detail={`${formatBytes(sizes.data.dbBytes)} / ${formatBytes(plan.dbBytes)}`} />
            <Bar
              label="File storage"
              pct={(sizes.data.storageBytes / plan.storageBytes) * 100}
              detail={`${formatBytes(sizes.data.storageBytes)} · ${sizes.data.objectCount.toLocaleString("en-US")} files / ${formatBytes(plan.storageBytes)}`}
            />
            <Bar
              label="Monthly active users"
              pct={(sizes.data.monthlyActiveUsers / plan.mau) * 100}
              detail={`${sizes.data.monthlyActiveUsers.toLocaleString("en-US")} / ${plan.mau.toLocaleString("en-US")} · ${sizes.data.users.toLocaleString("en-US")} total`}
            />
          </div>
        ) : sizes.status === "ok" ? (
          <dl className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-zinc-50 px-2.5 py-1.5 dark:bg-zinc-800/50">
              <dt className="text-zinc-500 dark:text-zinc-400">Database</dt>
              <dd className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">{formatBytes(sizes.data.dbBytes)}</dd>
            </div>
            <div className="rounded-lg bg-zinc-50 px-2.5 py-1.5 dark:bg-zinc-800/50">
              <dt className="text-zinc-500 dark:text-zinc-400">Storage</dt>
              <dd className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatBytes(sizes.data.storageBytes)}
                <span className="ml-1 font-normal text-zinc-400">· {sizes.data.objectCount.toLocaleString("en-US")} files</span>
              </dd>
            </div>
          </dl>
        ) : sizes.status === "error" ? (
          <ErrorBox message={`Sizes: ${sizes.error}`} />
        ) : (
          <NotConfigured hint="Sizes need SUPABASE_TOKEN" />
        )}
      </div>
    </Section>
  );
}

// ======================= Vercel =======================

export function deployTone(state: string): Tone {
  if (state === "READY") return "ok";
  if (state === "ERROR") return "bad";
  if (state === "BUILDING" || state === "INITIALIZING" || state === "QUEUED") return "busy";
  return "neutral";
}

export function deployLabel(state: string): string {
  if (state === "READY") return "Ready";
  if (state === "ERROR") return "Error";
  if (state === "BUILDING" || state === "INITIALIZING") return "Building";
  if (state === "QUEUED") return "Queued";
  if (state === "CANCELED") return "Canceled";
  return state.charAt(0) + state.slice(1).toLowerCase();
}

export async function VercelSection({ n, data }: { n: number; data: Promise<Result<VercelData>> }) {
  const r = await data;
  if (r.status === "not_configured") return <SectionEmpty provider="vercel" hint="Set VERCEL_TOKEN, VERCEL_TEAM_ID and VERCEL_PROJECT in .env.local" />;
  if (r.status === "error")
    return (
      <Section provider="vercel" meta={<FetchMeta result={r} />}>
        <ErrorBox message={r.error} />
      </Section>
    );

  const v = r.data;
  const d = v.latest;
  return (
    <Section provider="vercel" meta={<FetchMeta result={r} />}>
      {!d ? (
        <p className="text-sm text-zinc-500">No deployments yet</p>
      ) : (
        <div
          className={`space-y-2.5 text-sm ${d.state === "ERROR" ? "-mx-2 rounded-lg bg-red-50 px-2 py-2 ring-1 ring-red-200 dark:bg-red-500/10 dark:ring-red-500/30" : ""}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              <Pill tone={deployTone(d.state)}>{deployLabel(d.state)}</Pill>
              <TriggerTag trigger={d.trigger} />
              <span>{d.target ?? "preview"}</span>
            </span>
            <RecentStrip recent={v.recent} />
          </div>
          {d.commitMessage && (
            <p className={`line-clamp-2 text-[13px] font-medium leading-snug ${d.state === "ERROR" ? "text-red-800 dark:text-red-300" : "text-zinc-900 dark:text-zinc-100"}`}>
              {d.commitMessage}
              {d.trigger.by && <span className="font-normal text-zinc-500 dark:text-zinc-400"> · {d.trigger.by}</span>}
            </p>
          )}

          {d.readyAt == null && deployTone(d.state) === "busy" ? (
            <p className="text-xs text-sky-700 dark:text-sky-400">
              {d.state === "QUEUED" ? "Queued…" : "Building…"} started <TimeAgo ts={d.buildingAt ?? d.createdAt} />
            </p>
          ) : (
            <dl className="grid grid-cols-3 gap-2 rounded-lg bg-zinc-50 px-2.5 py-1.5 text-xs dark:bg-zinc-800/50">
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">Started</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">
                  <TimeAgo ts={d.createdAt} />
                </dd>
              </div>
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">{d.state === "ERROR" ? "Failed" : d.state === "CANCELED" ? "Canceled" : "Finished"}</dt>
                <dd className="font-medium text-zinc-900 dark:text-zinc-100">{d.readyAt ? <TimeAgo ts={d.readyAt} /> : "–"}</dd>
              </div>
              <div>
                <dt className="text-zinc-500 dark:text-zinc-400">{d.state === "ERROR" ? "Failed after" : "Build time"}</dt>
                <dd
                  className="font-medium tabular-nums text-zinc-900 dark:text-zinc-100"
                  title={d.buildingAt ? "Finished minus build start" : "Finished minus created (no build start recorded)"}
                >
                  {d.buildMs != null ? formatDuration(d.buildMs) : "–"}
                </dd>
              </div>
            </dl>
          )}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
            {d.state === "READY" && (
              <ExtLink href={d.target === "production" && v.productionUrl ? v.productionUrl : d.url} className="font-medium text-sky-600 dark:text-sky-400">
                Visit live ↗
              </ExtLink>
            )}
            {d.inspectorUrl && (
              <ExtLink href={d.inspectorUrl} className={d.state === "ERROR" ? "font-medium text-red-700 dark:text-red-400" : "text-zinc-500 dark:text-zinc-400"}>
                {d.state === "ERROR" ? "View build logs ↗" : "Inspect ↗"}
              </ExtLink>
            )}
            <span className="ml-auto">
              {/* key: reset confirm/result state when a new deployment becomes the latest */}
              <RedeployButton key={d.id} n={n} deploymentId={d.id} target={d.target} busy={d.readyAt == null && deployTone(d.state) === "busy"} />
            </span>
          </div>
        </div>
      )}
    </Section>
  );
}

function TriggerTag({ trigger }: { trigger: Deployment["trigger"] }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-zinc-50 px-1.5 py-0.5 font-medium text-zinc-700 ring-1 ring-inset ring-zinc-200 dark:bg-zinc-800/60 dark:text-zinc-300 dark:ring-zinc-700">
      {trigger.kind === "git" ? (
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="6" cy="18" r="2.5" />
          <circle cx="18" cy="8" r="2.5" />
          <path d="M6 8.5v7M18 10.5c0 4-6 3-11 5.5" strokeLinecap="round" />
        </svg>
      ) : trigger.kind === "cli" ? (
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
          <path d="m5 7 5 5-5 5M12 17h7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
      {trigger.label}
    </span>
  );
}

function RecentStrip({ recent }: { recent: Deployment[] }) {
  if (recent.length < 2) return null;
  return (
    <span className="flex shrink-0 items-center gap-1" title="Last deployments (newest first)">
      {recent.map((d) => (
        <span key={d.id} title={`${deployLabel(d.state)}${d.branch ? ` · ${d.branch}` : ""}`}>
          <Dot tone={deployTone(d.state)} />
        </span>
      ))}
    </span>
  );
}

// ======================= Backend (HTTP health check) =======================

const websiteType = (t: string) => (t === "nodejs" ? "Node.js app" : t === "wordpress" ? "WordPress" : t === "other" ? "Website" : t);

const buildTone = (state: string): Tone => (state === "completed" ? "ok" : state === "failed" ? "bad" : state === "pending" || state === "running" ? "busy" : "neutral");
const buildLabel = (state: string) =>
  state === "completed" ? "Deployed" : state === "failed" ? "Build failed" : state === "running" ? "Building" : state === "pending" ? "Queued" : state;

export async function BackendSection({
  n,
  data,
  hosting,
  app,
}: {
  n: number;
  data: Promise<Result<BackendData>>;
  hosting: Promise<Result<HostingerData>> | null;
  app: Promise<Result<NodeApp>> | null;
}) {
  const [r, h, a] = await Promise.all([data, hosting, app]);
  if (r.status === "not_configured") return null;
  if (r.status === "error")
    return (
      <Section provider="backend" meta={<FetchMeta result={r} />}>
        <ErrorBox message={r.error} />
      </Section>
    );

  const b = r.data;
  const slow = b.state === "slow";
  const waking = b.state === "waking";
  const site = h?.status === "ok" ? h.data.websites.find((w) => w.domain === b.host) : undefined;
  const stateTone: Tone = b.state === "up" ? "ok" : b.state === "down" ? "bad" : "warn";
  const stateLabel = b.state === "up" ? "Up" : b.state === "slow" ? "Slow" : b.state === "waking" ? "Waking up" : "Down";

  return (
    <Section provider="backend" label={b.label} meta={<FetchMeta result={r} />}>
      <div className="space-y-2.5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ExtLink href={b.url} className="truncate font-mono text-xs text-zinc-600 dark:text-zinc-400">
            {b.host}
          </ExtLink>
          <Pill tone={stateTone} title={`${b.healthUrl} → ${b.httpStatus ?? "no response"} ${b.detail}`}>
            {stateLabel}
            {b.httpStatus != null && <span className="font-normal opacity-80">· {b.httpStatus}</span>}
          </Pill>
        </div>
        {waking && (
          <p className="rounded-lg bg-amber-50 px-2.5 py-2 text-xs text-amber-800 ring-1 ring-inset ring-amber-600/15 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/20">
            {b.detail}. The server was probably asleep: {site ? "Hostinger stops" : "some hosts stop"} Node apps after 5 minutes without visitors, and the
            next request has to start them again. Pulse checks again within a minute; it turns red only if that fails too.
          </p>
        )}
        {b.state === "down" && (
          <ErrorBox
            message={`Health check ${new URL(b.healthUrl).pathname} failed${b.failsInRow > 1 ? ` (${b.failsInRow} checks in a row)` : ""}: ${b.httpStatus ? `HTTP ${b.httpStatus}` : ""} ${b.detail}`.trim()}
          />
        )}
        <dl className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-zinc-50 px-2.5 py-1.5 dark:bg-zinc-800/50">
            <dt className="text-zinc-500 dark:text-zinc-400">Response</dt>
            <dd className={`font-semibold tabular-nums ${slow ? "text-amber-600 dark:text-amber-400" : "text-zinc-900 dark:text-zinc-100"}`}>{b.responseMs} ms</dd>
          </div>
          <div className="rounded-lg bg-zinc-50 px-2.5 py-1.5 dark:bg-zinc-800/50">
            <dt className="text-zinc-500 dark:text-zinc-400">Health check</dt>
            <dd className="truncate font-semibold text-zinc-900 dark:text-zinc-100" title={b.healthUrl}>
              {new URL(b.healthUrl).pathname}
              <span className="ml-1 font-normal text-zinc-400">· {b.detail || b.httpStatus || "–"}</span>
            </dd>
          </div>
        </dl>
        {h?.status === "ok" && (
          <p className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
            <ProviderIcon provider="hostinger" className="h-3.5 w-3.5 shrink-0" />
            {site ? (
              <>
                Hostinger · {websiteType(site.type)}
                {site.plan ? ` · ${site.plan}` : ""}
                {!site.enabled && <span className="text-red-600 dark:text-red-400"> · disabled</span>}
              </>
            ) : (
              <>Not found in your Hostinger websites</>
            )}
          </p>
        )}
        {a?.status === "error" && <ErrorBox message={`Hostinger builds: ${a.error}`} />}
        {a?.status === "ok" && <NodeAppBlock n={n} app={a.data} />}
      </div>
    </Section>
  );
}

function NodeAppBlock({ n, app }: { n: number; app: NodeApp }) {
  const latest = app.builds[0];
  const busy = app.builds.some((b) => b.state === "pending" || b.state === "running");
  const branchLabel = app.autoDeploy ? `${app.autoDeploy.repo.split("/").pop()} (${app.autoDeploy.branch})` : latest?.branch ? `${latest.repo?.split("/").pop()} (${latest.branch})` : null;
  return (
    <div className="space-y-2 rounded-lg border border-zinc-100 px-2.5 py-2 dark:border-zinc-800">
      {latest ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Pill tone={buildTone(latest.state)}>{buildLabel(latest.state)}</Pill>
            {latest.repo && (
              <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                {latest.repo.split("/").pop()} · {latest.branch}
              </span>
            )}
            <span className="text-zinc-500 dark:text-zinc-400">
              <TimeAgo ts={latest.createdAt} />
              {latest.durationMs != null && ` · built in ${formatDuration(latest.durationMs)}`}
            </span>
          </div>
          {latest.commit && (
            <p className="line-clamp-2 text-xs font-medium text-zinc-800 dark:text-zinc-200" title={latest.commit.message}>
              {latest.commit.message.split("\n")[0]}
              {latest.commit.hash && <span className="ml-1 font-mono font-normal text-zinc-400">{latest.commit.hash.slice(0, 7)}</span>}
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-zinc-500 dark:text-zinc-400">No builds yet</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
          {app.autoDeploy ? (
            <>
              Auto-deploy {app.autoDeploy.enabled ? "on" : "off"} · {app.autoDeploy.repo}
            </>
          ) : (
            "Auto-deploy not set up"
          )}
        </span>
        <AppActionButtons n={n} busy={busy} branchLabel={branchLabel} />
      </div>
    </div>
  );
}

// ======================= Cloudflare R2 =======================

const R2_FREE_BYTES = 10 * 1024 ** 3;

export async function R2Section({ data }: { data: Promise<Result<R2Data>> }) {
  const r = await data;
  if (r.status === "not_configured") return null;
  if (r.status === "error")
    return (
      <Section provider="r2" meta={<FetchMeta result={r} />}>
        <ErrorBox message={r.error} />
      </Section>
    );
  const d = r.data;
  const pc = d.publicCheck;
  return (
    <Section provider="r2" meta={<FetchMeta result={r} />}>
      <div className="space-y-2.5 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {d.dashboardUrl ? (
            <ExtLink href={d.dashboardUrl} className="truncate font-mono text-xs text-zinc-600 dark:text-zinc-400">
              {d.bucket}
            </ExtLink>
          ) : (
            <span className="truncate font-mono text-xs text-zinc-600 dark:text-zinc-400">{d.bucket}</span>
          )}
          {pc ? (
            <Pill tone={pc.ok ? "ok" : "bad"} title={`${pc.url} → ${pc.status ?? "no response"} in ${pc.ms} ms`}>
              Public {pc.ok ? "OK" : "failing"}
              {pc.status != null && <span className="font-normal opacity-80">· {pc.status}</span>}
            </Pill>
          ) : (
            <Pill tone="ok">Reachable</Pill>
          )}
        </div>
        {pc && !pc.ok && (
          <ErrorBox message={`Files can't be loaded from the public URL (${pc.status ? `HTTP ${pc.status}` : "no response"}). Product images may be broken.`} />
        )}
        <div className="rounded-lg bg-zinc-50 px-2.5 py-2 dark:bg-zinc-800/40">
          <Bar
            label="Storage (free tier)"
            pct={(d.bytes / R2_FREE_BYTES) * 100}
            detail={<span title="R2 includes 10 GB-month of storage free; class A/B operations need a Cloudflare API token to show">{`${formatBytes(d.bytes)} / 10 GB`}</span>}
          />
        </div>
        <dl className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-lg bg-zinc-50 px-2.5 py-1.5 dark:bg-zinc-800/50">
            <dt className="text-zinc-500 dark:text-zinc-400">Files</dt>
            <dd className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
              {d.objects.toLocaleString("en-US")}
              {d.capped ? "+" : ""}
              <span className="ml-1 font-normal text-zinc-400">· {formatBytes(d.bytes)}</span>
            </dd>
          </div>
          <div className="rounded-lg bg-zinc-50 px-2.5 py-1.5 dark:bg-zinc-800/50">
            <dt className="text-zinc-500 dark:text-zinc-400">Last upload</dt>
            <dd className="truncate font-semibold text-zinc-900 dark:text-zinc-100" title={d.newest?.key}>
              {d.newest ? <TimeAgo ts={d.newest.at} /> : "–"}
            </dd>
          </div>
        </dl>
        {d.newest && (
          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400" title={d.newest.key}>
            Newest: {pc ? <ExtLink href={pc.url}>{d.newest.key}</ExtLink> : d.newest.key}
          </p>
        )}
      </div>
    </Section>
  );
}
