import { Suspense } from "react";
import { getBackend, type BackendData } from "@/lib/backend";
import { configVersion, getHostingerToken, getProject, hostingerVersion } from "@/lib/config";
import { getHostinger, getNodeApp, type NodeApp } from "@/lib/hostinger";
import { getR2, type R2Data } from "@/lib/r2";
import { getGithubRepo, type GithubData } from "@/lib/github";
import type { Result } from "@/lib/http";
import { getSupabase, type SupabaseData } from "@/lib/supabase";
import { getVercel, type VercelData } from "@/lib/vercel";
import { TimeAgo } from "./client";
import { ProjectShell, ReportStatus } from "./pulse";
import { BackendSummary, GithubSummary, R2Summary, SummarySkeleton, SupabaseSummary, VercelSummary } from "./summary";
import { BackendSection, GithubSection, R2Section, SupabaseSection, VercelSection, deployTone, healthTone, type RepoPromise } from "./sections";
import { Pill, SectionSkeleton, type Tone } from "./ui";

/**
 * Kicks off every provider request immediately (no await here), so all projects' calls run in
 * parallel. Each part streams in behind its own Suspense boundary; ProjectShell (client) arranges
 * them as a card or as a list row depending on the chosen view.
 */
export function ProjectCard({ n, name, group }: { n: number; name: string; group: string | null }) {
  const v = configVersion(n);
  // Only repo names are read here; the token stays inside the cached fetcher.
  const github: RepoPromise[] | null = getProject(n)?.github?.repos.map((repo) => ({ n, name: repo, data: getGithubRepo(n, repo, v) })) ?? null;
  const supabase = getSupabase(n, v);
  const vercel = getVercel(n, v);
  const hasBackend = !!getProject(n)?.backend;
  const hasR2 = !!getProject(n)?.r2;
  const r2 = getR2(n, v);
  const backend = getBackend(n, v);
  // Which Hostinger app serves the backend, and its recent builds (for Redeploy / Restart).
  const backendCfg = getProject(n)?.backend;
  const withHostinger = !!backendCfg && !!getHostingerToken();
  const hosting = withHostinger ? getHostinger(hostingerVersion()) : null;
  const app = withHostinger && backendCfg ? getNodeApp(new URL(backendCfg.url).host, hostingerVersion()) : null;
  const all = { github: (github ?? []).map((r) => r.data), supabase, vercel, backend, r2, app };

  return (
    <ProjectShell
      n={n}
      sections={3 + Number(hasBackend) + Number(hasR2)}
      head={
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-zinc-900 text-sm font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900"
            aria-hidden
          >
            {initials(name)}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold leading-tight tracking-tight text-zinc-900 dark:text-zinc-50">{name}</h2>
            {group && <p className="truncate text-[11px] leading-tight text-zinc-500 dark:text-zinc-400">{group}</p>}
          </div>
        </div>
      }
      status={
        <Suspense fallback={<Pill tone="neutral">Checking…</Pill>}>
          <CardStatus n={n} {...all} />
        </Suspense>
      }
      summary={
        <>
          <Suspense fallback={<SummarySkeleton provider="github" />}>
            <GithubSummary repos={github} />
          </Suspense>
          <Suspense fallback={<SummarySkeleton provider="supabase" />}>
            <SupabaseSummary data={supabase} />
          </Suspense>
          <Suspense fallback={<SummarySkeleton provider="vercel" />}>
            <VercelSummary data={vercel} />
          </Suspense>
          {hasBackend && (
            <Suspense fallback={<SummarySkeleton provider="backend" />}>
              <BackendSummary data={backend} />
            </Suspense>
          )}
          {hasR2 && (
            <Suspense fallback={<SummarySkeleton provider="r2" />}>
              <R2Summary data={r2} />
            </Suspense>
          )}
        </>
      }
      body={
        <>
          <GithubSection repos={github} />
          <Suspense fallback={<SectionSkeleton provider="supabase" rows={4} />}>
            <SupabaseSection data={supabase} />
          </Suspense>
          <Suspense fallback={<SectionSkeleton provider="vercel" rows={2} />}>
            <VercelSection n={n} data={vercel} />
          </Suspense>
          {hasBackend && (
            <Suspense fallback={<SectionSkeleton provider="backend" rows={2} />}>
              <BackendSection n={n} data={backend} hosting={hosting} app={app} />
            </Suspense>
          )}
          {hasR2 && (
            <Suspense fallback={<SectionSkeleton provider="r2" rows={2} />}>
              <R2Section data={r2} />
            </Suspense>
          )}
        </>
      }
      footer={
        <>
          <Suspense fallback={<span>Loading…</span>}>
            <LastUpdated results={[...all.github, supabase, vercel, backend, r2]} />
          </Suspense>
          <span className="tabular-nums">#{n}</span>
        </>
      }
    />
  );
}

function initials(name: string) {
  const words = name.split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "?";
}

/** Oldest fetch time across the card's sections (i.e. how stale the card could be). */
async function LastUpdated({ results }: { results: Promise<Result<unknown>>[] }) {
  const settled = await Promise.all(results);
  const times = settled.flatMap((r) => (r.status === "not_configured" ? [] : [r.fetchedAt]));
  if (times.length === 0) return <span>Nothing connected yet</span>;
  return (
    <span className="tabular-nums">
      Updated <TimeAgo ts={Math.min(...times)} />
    </span>
  );
}

/** Header badge: "All good", "Deploying", "N issues" or "Not set up", with the issues in the tooltip. */
async function CardStatus({
  n,
  github,
  supabase,
  vercel,
  backend,
  r2,
  app,
}: {
  n: number;
  github: Promise<Result<GithubData>>[];
  supabase: Promise<Result<SupabaseData>>;
  vercel: Promise<Result<VercelData>>;
  backend: Promise<Result<BackendData>>;
  r2: Promise<Result<R2Data>>;
  app: Promise<Result<NodeApp>> | null;
}) {
  const [gh, sb, vc, be, st, ap] = await Promise.all([Promise.all(github), supabase, vercel, backend, r2, app]);
  const issues: string[] = [];
  const warnings: string[] = [];
  let configured = 0;
  let deploying = false;

  // Hostinger backend builds: a failed latest build is an issue; a running one shows "Deploying".
  if (ap?.status === "ok" && ap.data.builds[0]) {
    const state = ap.data.builds[0].state;
    if (state === "failed") issues.push("Latest backend build on Hostinger failed");
    if (state === "pending" || state === "running") deploying = true;
  }

  for (const r of gh) {
    if (r.status === "not_configured") continue;
    configured++;
    if (r.status === "error") issues.push(`GitHub: ${r.error}`);
  }

  if (sb.status !== "not_configured") {
    configured++;
    if (sb.status === "error") issues.push(`Supabase: ${sb.error}`);
    else {
      const { health, metrics, sizes } = sb.data;
      if (health.status === "error") issues.push(`Supabase health: ${health.error}`);
      if (health.status === "ok")
        for (const s of health.data) {
          const t = healthTone(s.status);
          if (t === "bad") issues.push(`Supabase ${s.name} is ${s.status.toLowerCase()}`);
          if (t === "busy") warnings.push(`Supabase ${s.name} is starting`);
        }
      if (metrics.status === "error") warnings.push(`Supabase metrics: ${metrics.error}`);
      if (metrics.status === "ok") {
        const m = metrics.data;
        if (m.diskPct != null && m.diskPct >= 90) issues.push(`Disk ${Math.round(m.diskPct)}% full`);
        else if (m.diskPct != null && m.diskPct >= 75) warnings.push(`Disk ${Math.round(m.diskPct)}% full`);
        if (m.memPct != null && m.memPct >= 90) warnings.push(`RAM ${Math.round(m.memPct)}% used`);
      }
      if (sizes.status === "error") warnings.push(`Supabase sizes: ${sizes.error}`);
      const plan = sb.data.plan;
      if (sizes.status === "ok" && plan) {
        const quota = (label: string, used: number, limit: number) => {
          const pct = (used / limit) * 100;
          if (pct >= 95) issues.push(`Supabase ${label} at ${Math.round(pct)}% of the ${plan.name} plan`);
          else if (pct >= 80) warnings.push(`Supabase ${label} at ${Math.round(pct)}% of the ${plan.name} plan`);
        };
        quota("database", sizes.data.dbBytes, plan.dbBytes);
        quota("file storage", sizes.data.storageBytes, plan.storageBytes);
        quota("monthly active users", sizes.data.monthlyActiveUsers, plan.mau);
      }
    }
  }

  if (vc.status !== "not_configured") {
    configured++;
    if (vc.status === "error") issues.push(`Vercel: ${vc.error}`);
    else if (vc.data.latest) {
      const t = deployTone(vc.data.latest.state);
      if (t === "bad") issues.push("Latest Vercel deployment failed");
      if (t === "busy") deploying = true;
    }
  }

  if (be.status !== "not_configured") {
    configured++;
    if (be.status === "error") issues.push(`Backend: ${be.error}`);
    else if (be.data.state === "down") issues.push(`${be.data.label} is down (${be.data.httpStatus ?? be.data.detail})`);
    else if (be.data.state === "waking") warnings.push(`${be.data.label} is waking up (no answer within a few seconds, likely asleep)`);
    else if (be.data.state === "slow") warnings.push(`${be.data.label} is slow (${be.data.responseMs} ms)`);
  }

  if (st.status !== "not_configured") {
    configured++;
    if (st.status === "error") issues.push(`R2: ${st.error}`);
    else if (st.data.publicCheck && !st.data.publicCheck.ok) issues.push(`R2 public URL failing (${st.data.publicCheck.status ?? "no response"})`);
    else if (st.data.bytes >= 9 * 1024 ** 3) warnings.push("R2 storage is near the 10 GB free tier");
  }

  let tone: Tone;
  let label: string;
  if (configured === 0) [tone, label] = ["neutral", "Not set up"];
  else if (issues.length) [tone, label] = ["bad", `${issues.length} issue${issues.length === 1 ? "" : "s"}`];
  else if (deploying) [tone, label] = ["busy", "Deploying"];
  else if (warnings.length) [tone, label] = ["warn", `${warnings.length} warning${warnings.length === 1 ? "" : "s"}`];
  else [tone, label] = ["ok", "All good"];

  const tip = [...issues, ...warnings].join("\n") || (configured ? "Everything connected looks healthy" : "No providers connected yet");
  return (
    <>
      <Pill tone={tone} title={tip}>
        {label}
      </Pill>
      <ReportStatus n={n} tone={tone} />
    </>
  );
}
