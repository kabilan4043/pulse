import type { ReactNode } from "react";
import type { GithubData } from "@/lib/github";
import type { Result } from "@/lib/http";
import type { SupabaseData } from "@/lib/supabase";
import type { VercelData } from "@/lib/vercel";
import type { BackendData } from "@/lib/backend";
import type { R2Data } from "@/lib/r2";
import { formatBytes } from "@/lib/format";
import { TimeAgo } from "./client";
import { deployLabel, deployTone, healthTone, healthWord, type RepoPromise } from "./sections";
import { Dot, ProviderIcon, type Provider, type Tone } from "./ui";

/** One cell of a list row: logo, a status line and a muted detail line. */
function Cell({ provider, tone, main, detail, title }: { provider: Provider; tone: Tone | null; main: ReactNode; detail?: ReactNode; title?: string }) {
  return (
    <span className={`flex min-w-0 items-center gap-2.5 ${tone ? "" : "opacity-50"}`} title={title}>
      <ProviderIcon provider={provider} className="h-4 w-4 shrink-0" />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200">
          {tone && <Dot tone={tone} />}
          <span className="truncate">{main}</span>
        </span>
        {detail && <span className="block truncate text-[11px] text-zinc-500 dark:text-zinc-400">{detail}</span>}
      </span>
    </span>
  );
}

export function SummarySkeleton({ provider }: { provider: Provider }) {
  return (
    <span className="flex items-center gap-2.5">
      <ProviderIcon provider={provider} className="h-4 w-4 shrink-0 opacity-40" />
      <span className="h-3 w-24 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />
    </span>
  );
}

const notSet = (provider: Provider) => <Cell provider={provider} tone={null} main="Not configured" />;
const errCell = (provider: Provider, error: string) => <Cell provider={provider} tone="bad" main="Error" detail={error} title={error} />;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export async function GithubSummary({ repos }: { repos: RepoPromise[] | null }) {
  if (!repos || repos.length === 0) return notSet("github");
  const results = await Promise.all(repos.map((r) => r.data));
  const failed = results.filter((r): r is Extract<Result<GithubData>, { status: "error" }> => r.status === "error");
  const ok = results.flatMap((r) => (r.status === "ok" ? [r.data] : []));
  if (ok.length === 0) return failed.length ? errCell("github", failed[0].error) : notSet("github");

  // Newest commit across the project's repos.
  const latest = ok
    .flatMap((g) => (g.latestCommit ? [{ g, c: g.latestCommit }] : []))
    .sort((a, b) => Date.parse(b.c.date) - Date.parse(a.c.date))[0];
  const prs = ok.reduce((a, g) => a + g.openPulls.length, 0);
  const ahead = ok.reduce((a, g) => a + g.aheadBranches.length, 0);
  const extras = [
    repos.length > 1 ? plural(repos.length, "repo") : (latest?.g.repo.split("/").pop() ?? null),
    prs ? plural(prs, "open PR") : null,
    ahead ? `${ahead} ahead` : null,
    failed.length ? `${failed.length} failed` : null,
  ].filter(Boolean);

  return (
    <Cell
      provider="github"
      tone={failed.length ? "warn" : "ok"}
      main={latest ? <>Commit <TimeAgo ts={latest.c.date} /></> : "No commits"}
      detail={extras.join(" · ")}
      title={latest ? `${latest.g.repo}: ${latest.c.message.split("\n")[0]}` : undefined}
    />
  );
}

export async function SupabaseSummary({ data }: { data: Promise<Result<SupabaseData>> }) {
  const r = await data;
  if (r.status === "not_configured") return notSet("supabase");
  if (r.status === "error") return errCell("supabase", r.error);
  const { health, metrics } = r.data;

  let tone: Tone = "neutral";
  let main = "Connected";
  if (health.status === "error") [tone, main] = ["bad", "Health check failed"];
  else if (health.status === "ok") {
    const bad = health.data.filter((s) => healthTone(s.status) === "bad");
    const busy = health.data.filter((s) => healthTone(s.status) === "busy");
    if (bad.length) [tone, main] = ["bad", `${bad.map((s) => s.name).join(", ")} ${healthWord(bad[0].status)}`];
    else if (busy.length) [tone, main] = ["busy", `${busy.map((s) => s.name).join(", ")} starting`];
    else [tone, main] = ["ok", "Healthy"];
  }

  let detail: string | undefined;
  if (metrics.status === "ok") {
    const m = metrics.data;
    const p = (x: number | null) => (x == null ? "–" : `${Math.round(x)}%`);
    detail = `CPU ${p(m.cpuPct)} · RAM ${p(m.memPct)} · Disk ${p(m.diskPct)}`;
    if (tone === "ok" && ((m.diskPct ?? 0) >= 75 || (m.memPct ?? 0) >= 90)) tone = "warn";
  }
  return <Cell provider="supabase" tone={tone} main={main} detail={detail} />;
}

export async function VercelSummary({ data }: { data: Promise<Result<VercelData>> }) {
  const r = await data;
  if (r.status === "not_configured") return notSet("vercel");
  if (r.status === "error") return errCell("vercel", r.error);
  const d = r.data.latest;
  if (!d) return <Cell provider="vercel" tone="neutral" main="No deployments" detail={r.data.projectName} />;
  return (
    <Cell
      provider="vercel"
      tone={deployTone(d.state)}
      main={
        <>
          {deployLabel(d.state)} · <TimeAgo ts={d.createdAt} />
        </>
      }
      detail={[d.branch, d.target].filter(Boolean).join(" · ") || r.data.projectName}
      title={d.commitMessage ?? undefined}
    />
  );
}

export async function BackendSummary({ data }: { data: Promise<Result<BackendData>> }) {
  const r = await data;
  if (r.status === "not_configured") return null;
  if (r.status === "error") return errCell("backend", r.error);
  const b = r.data;
  return (
    <Cell
      provider="backend"
      tone={b.state === "up" ? "ok" : b.state === "down" ? "bad" : "warn"}
      main={`${b.label} ${b.state === "waking" ? "waking up" : b.state}`}
      detail={`${b.responseMs} ms · ${b.host}`}
      title={`${b.healthUrl} → ${b.httpStatus ?? "no response"} ${b.detail}`}
    />
  );
}

export async function R2Summary({ data }: { data: Promise<Result<R2Data>> }) {
  const r = await data;
  if (r.status === "not_configured") return null;
  if (r.status === "error") return errCell("r2", r.error);
  const d = r.data;
  const pubBad = d.publicCheck && !d.publicCheck.ok;
  return (
    <Cell
      provider="r2"
      tone={pubBad ? "bad" : "ok"}
      main={pubBad ? "Public URL failing" : `${d.objects.toLocaleString("en-US")}${d.capped ? "+" : ""} files`}
      detail={`${formatBytes(d.bytes)} · ${d.bucket}`}
      title={d.newest ? `Newest: ${d.newest.key}` : undefined}
    />
  );
}
