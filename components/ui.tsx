import type { ReactNode } from "react";
import type { Result } from "@/lib/http";
import { TimeAgo } from "./client";

export type Tone = "ok" | "warn" | "bad" | "neutral" | "busy";

const dot: Record<Tone, string> = {
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  bad: "bg-red-500",
  neutral: "bg-zinc-400 dark:bg-zinc-500",
  busy: "bg-sky-500 animate-pulse",
};

const pill: Record<Tone, string> = {
  ok: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-400/20",
  warn: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-400/20",
  bad: "bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-400/20",
  neutral: "bg-zinc-100 text-zinc-600 ring-zinc-500/15 dark:bg-zinc-500/10 dark:text-zinc-400 dark:ring-zinc-400/20",
  busy: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-500/10 dark:text-sky-400 dark:ring-sky-400/20",
};

export function Dot({ tone }: { tone: Tone }) {
  return <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${dot[tone]}`} aria-hidden />;
}

export function Pill({ tone, children, title }: { tone: Tone; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset ${pill[tone]}`}>
      <Dot tone={tone} />
      {children}
    </span>
  );
}

// ---------- provider logos ----------
export type Provider = "github" | "supabase" | "vercel" | "backend" | "hostinger" | "r2";

/**
 * Brand marks. GitHub and Vercel are monochrome by design, so they follow the text colour
 * (black in light mode, white in dark mode); Supabase keeps its green.
 */
export function ProviderIcon({ provider, className = "h-4 w-4" }: { provider: Provider; className?: string }) {
  if (provider === "github")
    return (
      <svg viewBox="0 0 16 16" className={`${className} text-zinc-900 dark:text-white`} fill="currentColor" role="img" aria-label="GitHub">
        <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
      </svg>
    );
  if (provider === "supabase")
    return (
      // Official two-tone mark; the darker lower half is drawn as a solid colour so no
      // gradient ids are needed (they would clash with several logos on one page).
      <svg viewBox="0 0 109 113" className={className} fill="none" role="img" aria-label="Supabase">
        <path d="M63.71 110.28c-2.86 3.6-8.66 1.63-8.73-2.97l-1-67.25h45.22c8.19 0 12.76 9.46 7.67 15.87l-43.16 54.35Z" fill="#249361" />
        <path d="M45.32 2.07c2.86-3.6 8.66-1.63 8.72 2.97l.44 67.25H9.83c-8.19 0-12.76-9.46-7.67-15.87L45.32 2.07Z" fill="#3ECF8E" />
      </svg>
    );
  if (provider === "backend")
    return (
      <svg viewBox="0 0 24 24" className={`${className} text-zinc-700 dark:text-zinc-300`} fill="none" stroke="currentColor" strokeWidth={2} role="img" aria-label="Backend">
        <rect x="3" y="4" width="18" height="7" rx="2" />
        <rect x="3" y="13" width="18" height="7" rx="2" />
        <path d="M7 7.5h.01M7 16.5h.01" strokeLinecap="round" strokeWidth={3} />
      </svg>
    );
  if (provider === "r2")
    return (
      // Cloudflare-orange cloud.
      <svg viewBox="0 0 24 24" className={className} role="img" aria-label="Cloudflare R2">
        <path d="M17.5 19H7a5 5 0 0 1-.6-9.96A6.5 6.5 0 0 1 18.9 9.6 4.75 4.75 0 0 1 17.5 19Z" fill="#F38020" />
      </svg>
    );
  if (provider === "hostinger")
    return (
      // Hostinger's purple; a simple "H" mark rather than a copy of their logo.
      <svg viewBox="0 0 24 24" className={className} role="img" aria-label="Hostinger">
        <rect width="24" height="24" rx="6" fill="#673DE6" />
        <path d="M7.5 6v12M16.5 6v12M7.5 12h9" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" />
      </svg>
    );
  return (
    <svg viewBox="0 0 24 24" className={`${className} text-zinc-900 dark:text-white`} fill="currentColor" role="img" aria-label="Vercel">
      <path d="M24 22.525H0l12-21.05 12 21.05Z" />
    </svg>
  );
}

export const providerLabel: Record<Provider, string> = { github: "GitHub", supabase: "Supabase", vercel: "Vercel", backend: "Backend", hostinger: "Hostinger", r2: "Cloudflare R2" };

function SectionTitle({ provider, label }: { provider: Provider; label?: string }) {
  return (
    <h3 className="flex items-center gap-2 text-[13px] font-semibold text-zinc-800 dark:text-zinc-100">
      <ProviderIcon provider={provider} className="h-4 w-4 shrink-0" />
      {label ?? providerLabel[provider]}
    </h3>
  );
}

/** Section frame used by GitHub / Supabase / Vercel blocks. */
export function Section({ provider, label, right, meta, children }: { provider: Provider; label?: string; right?: ReactNode; meta?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-zinc-100 px-4 py-3.5 dark:border-zinc-800/80">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <SectionTitle provider={provider} label={label} />
        <div className="flex min-w-0 items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
          {meta}
          {right}
        </div>
      </div>
      {children}
    </section>
  );
}

/** One-line section for a provider that has no config yet. */
export function SectionEmpty({ provider, hint }: { provider: Provider; hint: string }) {
  return (
    <section className="flex items-center justify-between gap-2 border-t border-zinc-100 px-4 py-2.5 dark:border-zinc-800/80" title={hint}>
      <SectionTitle provider={provider} />
      <span className="text-xs text-zinc-400 dark:text-zinc-500">Not configured</span>
    </section>
  );
}

/** Small "fetched 20s ago · 340 ms" line for a section. */
export function FetchMeta({ result }: { result: Result<unknown> }) {
  if (result.status === "not_configured") return null;
  return (
    <span className="truncate tabular-nums text-zinc-400 dark:text-zinc-500" title="When this data was fetched from the provider, and how long the fetch took">
      <TimeAgo ts={result.fetchedAt} /> · {result.ms} ms
    </span>
  );
}

export function NotConfigured({ hint }: { hint?: string }) {
  return (
    <p className="text-xs text-zinc-400 dark:text-zinc-500">
      Not configured{hint ? <span className="block">{hint}</span> : null}
    </p>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <p className="break-words rounded-lg bg-red-50 px-2.5 py-2 text-xs text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-400/20" role="alert">
      {message}
    </p>
  );
}

export function Bar({ label, pct, detail }: { label: string; pct: number | null; detail?: ReactNode }) {
  const color = pct == null ? "bg-zinc-300" : pct >= 90 ? "bg-red-500" : pct >= 75 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-zinc-700 dark:text-zinc-300">{label}</span>
        <span className="truncate tabular-nums text-zinc-500 dark:text-zinc-400">
          {detail ? <span className="mr-1.5">{detail}</span> : null}
          <span className="font-semibold text-zinc-800 dark:text-zinc-200">{pct == null ? "–" : `${pct.toFixed(pct < 10 ? 1 : 0)}%`}</span>
        </span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct == null ? undefined : Math.round(pct)}
      >
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(pct ?? 0, pct ? 1.5 : 0)}%` }} />
      </div>
    </div>
  );
}

export function ExtLink({ href, children, className = "", title }: { href: string; children: ReactNode; className?: string; title?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" title={title} className={`hover:underline ${className}`}>
      {children}
    </a>
  );
}

function Line({ w }: { w: string }) {
  return <div className={`h-3 rounded bg-zinc-100 dark:bg-zinc-800 ${w}`} />;
}

export function SectionSkeleton({ provider, rows = 3 }: { provider: Provider; rows?: number }) {
  return (
    <Section provider={provider} meta={<span className="h-3 w-16 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />}>
      <div className="animate-pulse space-y-2" aria-busy aria-label={`Loading ${providerLabel[provider]}`}>
        <Line w="w-3/4" />
        {rows > 1 && <Line w="w-1/2" />}
        {rows > 2 && <Line w="w-2/3" />}
        {rows > 3 && <Line w="w-5/12" />}
      </div>
    </Section>
  );
}
