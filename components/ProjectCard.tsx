import { Suspense } from "react";
import { configVersion, getProject } from "@/lib/config";
import { getGithubRepo, type GithubData } from "@/lib/github";
import type { Result } from "@/lib/http";
import { getSupabase, type SupabaseData } from "@/lib/supabase";
import { getVercel, type VercelData } from "@/lib/vercel";
import { TimeAgo } from "./client";
import { ProjectShell, ReportStatus } from "./pulse";
import { GithubSummary, SummarySkeleton, SupabaseSummary, VercelSummary } from "./summary";
import { GithubSection, SupabaseSection, VercelSection, deployTone, healthTone, type RepoPromise } from "./sections";
import { Pill, SectionSkeleton, type Tone } from "./ui";

/**
 * Kicks off every provider request immediately (no await here), so all projects' calls run in
 * parallel. Each part streams in behind its own Suspense boundary; ProjectShell (client) arranges
 * them as a card or as a list row depending on the chosen view.
 */
export function ProjectCard({ n, name, group }: { n: number; name: string; group: string | null }) {
  const v = configVersion(n);
  // Only repo names are read here; the token stays inside the cached fetcher.
  const github: RepoPromise[] | null = getProject(n)?.github?.repos.map((repo) => ({ name: repo, data: getGithubRepo(n, repo, v) })) ?? null;
  const supabase = getSupabase(n, v);
  const vercel = getVercel(n, v);
  const all = { github: (github ?? []).map((r) => r.data), supabase, vercel };

  return (
    <ProjectShell
      n={n}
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
        </>
      }
      footer={
        <>
          <Suspense fallback={<span>Loading…</span>}>
            <LastUpdated results={[...all.github, supabase, vercel]} />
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
}: {
  n: number;
  github: Promise<Result<GithubData>>[];
  supabase: Promise<Result<SupabaseData>>;
  vercel: Promise<Result<VercelData>>;
}) {
  const [gh, sb, vc] = await Promise.all([Promise.all(github), supabase, vercel]);
  const issues: string[] = [];
  const warnings: string[] = [];
  let configured = 0;
  let deploying = false;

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
