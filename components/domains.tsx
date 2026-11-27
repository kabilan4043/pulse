"use client";

import type { HostingerData, HostingerDomain, Renewal } from "@/lib/hostinger";
import { ReportStatus, useCollapsed, useUi } from "./pulse";
import { TimeAgo } from "./client";
import { Pill, ProviderIcon, type Tone } from "./ui";

const DAY = 86_400_000;

// Fixed locale + UTC so the server and browser render identical text (no hydration mismatch).
const dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtDate = (iso: string) => dateFmt.format(new Date(iso));

function money(r: Pick<Renewal, "price" | "currency">) {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: r.currency, maximumFractionDigits: 0 }).format(r.price);
  } catch {
    return `${r.price.toFixed(0)} ${r.currency}`;
  }
}

const per = (r: Renewal) => (r.period === 1 ? `/ ${r.unit === "month" ? "mo" : "yr"}` : `/ ${r.period} ${r.unit === "month" ? "mo" : "yr"}`);

function inDays(d: number) {
  if (d === 0) return "today";
  const abs = Math.abs(d);
  const txt = abs < 60 ? `${abs} day${abs === 1 ? "" : "s"}` : abs < 730 ? `${Math.round(abs / 30)} months` : `${(abs / 365).toFixed(1)} years`;
  return d > 0 ? `in ${txt}` : `${txt} ago`;
}

type Row = HostingerDomain & { days: number | null; tone: Tone; label: string; rank: number };

function classify(d: HostingerDomain, now: number): Row {
  const days = d.expiresAt ? Math.floor((Date.parse(d.expiresAt) - now) / DAY) : null;
  let tone: Tone = "ok";
  let label = "Active";
  if (d.type === "free_domain" && days == null) [tone, label] = ["neutral", "Included with plan"];
  else if (d.status === "expired" || (days != null && days < 0))
    [tone, label] = d.renewal?.status === "cancelled" ? ["neutral", "Expired · cancelled"] : ["bad", "Expired"];
  else if (days != null && days <= 30) [tone, label] = ["bad", `Expires ${inDays(days)}`];
  else if (days != null && days <= 60) [tone, label] = ["warn", `Expires ${inDays(days)}`];
  const rank = { bad: 0, warn: 1, busy: 2, ok: 3, neutral: 4 }[tone];
  return { ...d, days, tone, label, rank };
}

const siteType = (t: string) => (t === "nodejs" ? "Node.js" : t === "wordpress" ? "WordPress" : "Other");

export function DomainsPanel({ data, fetchedAt, ms }: { data: HostingerData; fetchedAt: number; ms: number }) {
  const { query, tab } = useUi();
  const [collapsed, toggle] = useCollapsed("__domains");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (s: string) => words.every((w) => s.toLowerCase().includes(w));

  // `fetchedAt` is the reference time, so server and browser compute the same "days left".
  const rows = data.domains.map((d) => classify(d, fetchedAt)).sort((a, b) => a.rank - b.rank || (a.days ?? 1e9) - (b.days ?? 1e9));
  const shownRows = rows.filter((r) => hit(r.domain));
  const shownSites = data.websites.filter((w) => hit(`${w.domain} ${siteType(w.type)} ${w.plan ?? ""}`));

  const worst: Tone = rows.some((r) => r.tone === "bad") ? "bad" : rows.some((r) => r.tone === "warn") ? "warn" : "ok";
  const soon = rows.filter((r) => r.renewal && r.days != null && r.days >= 0 && r.days <= 90);
  const soonTotal = soon.reduce((a, r) => a + (r.renewal?.price ?? 0), 0);
  const currency = rows.find((r) => r.renewal)?.renewal?.currency ?? data.plans.find((p) => p.renewal)?.renewal?.currency ?? "INR";

  // Searching from the All tab hides this panel unless something in it matches.
  const hidden = tab === "all" && words.length > 0 && shownRows.length === 0 && shownSites.length === 0;

  const typeCounts = Object.entries(
    data.websites.reduce<Record<string, number>>((a, w) => ((a[siteType(w.type)] = (a[siteType(w.type)] ?? 0) + 1), a), {}),
  ).sort((a, b) => b[1] - a[1]);

  // A search always shows the matches, even when the panel is collapsed.
  const closed = collapsed && words.length === 0;
  const nextDomain = rows.find((r) => r.renewal && r.days != null && r.days >= 0);
  const mainPlan = data.plans.find((p) => p.renewal);
  const mainNext = mainPlan ? (mainPlan.nextBillingAt ?? mainPlan.expiresAt) : null;
  const collapsedSummary = [
    `${rows.length} domains`,
    nextDomain?.expiresAt ? `next renewal ${nextDomain.domain} on ${fmtDate(nextDomain.expiresAt)}` : null,
    mainPlan?.renewal && mainNext ? `${mainPlan.name} ${money(mainPlan.renewal)} on ${fmtDate(mainNext)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section hidden={hidden} className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-sm shadow-zinc-950/[0.03] dark:border-zinc-800 dark:bg-zinc-900/70 dark:shadow-none">
      <ReportStatus n="hostinger" tone={worst} />
      <header
        onClick={toggle}
        className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 transition-colors hover:bg-zinc-50/80 dark:hover:bg-zinc-800/30 ${closed ? "py-3" : "pb-3 pt-4"}`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <ProviderIcon provider="hostinger" className="h-8 w-8 shrink-0" />
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold leading-tight tracking-tight text-zinc-900 dark:text-zinc-50">Domains &amp; hosting</h2>
            <p className="truncate text-[11px] leading-tight text-zinc-500 dark:text-zinc-400">{closed ? collapsedSummary : "Hostinger"}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Pill tone={worst} title={rows.filter((r) => r.tone === "bad" || r.tone === "warn").map((r) => `${r.domain}: ${r.label}`).join("\n") || "No domains need attention"}>
            {worst === "ok" ? "All good" : `${rows.filter((r) => r.tone === worst).length} ${worst === "bad" ? "need action" : "expiring soon"}`}
          </Pill>
          <button
            type="button"
            aria-expanded={!closed}
            aria-label={closed ? "Show domains and hosting" : "Hide domains and hosting"}
            className="grid h-7 w-7 place-items-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <svg viewBox="0 0 24 24" className={`h-4 w-4 transition-transform ${closed ? "" : "rotate-180"}`} fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
              <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      </header>

      <div hidden={closed}>

      {/* Plans */}
      <div className="grid gap-2 border-t border-zinc-100 px-4 py-3.5 sm:grid-cols-2 lg:grid-cols-3 dark:border-zinc-800/80">
        {data.plans.map((p) => {
          const next = p.nextBillingAt ?? p.expiresAt;
          const days = next ? Math.floor((Date.parse(next) - fetchedAt) / DAY) : null;
          return (
            <div key={p.orderId} className="rounded-lg bg-zinc-50 px-3 py-2 text-xs dark:bg-zinc-800/50">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{p.name}</span>
                <span className="text-zinc-500 dark:text-zinc-400">
                  {p.websites} site{p.websites === 1 ? "" : "s"}
                </span>
              </div>
              <div className="mt-0.5 text-zinc-500 dark:text-zinc-400">
                {p.renewal ? (
                  <>
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {money(p.renewal)} {per(p.renewal)}
                    </span>
                    {next && (
                      <>
                        {" · "}
                        {p.renewal.autoRenew ? "renews" : "ends"} {fmtDate(next)}
                        {days != null && <span className="text-zinc-400"> ({inDays(days)})</span>}
                      </>
                    )}
                    {!p.renewal.autoRenew && <span className="text-amber-600 dark:text-amber-400"> · auto-renew off</span>}
                  </>
                ) : (
                  <>Status: {p.status} · billed in another Hostinger account</>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Domains */}
      <div className="border-t border-zinc-100 px-4 py-3.5 dark:border-zinc-800/80">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-zinc-800 dark:text-zinc-100">
            Domains <span className="font-normal text-zinc-400">{rows.length}</span>
          </h3>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            {soon.length ? (
              <>
                Next 90 days:{" "}
                <span className="font-semibold text-zinc-800 dark:text-zinc-200">{money({ price: soonTotal, currency })}</span> for {soon.length} domain
                {soon.length === 1 ? "" : "s"}
              </>
            ) : (
              "No domain renewals due in the next 90 days"
            )}
          </span>
        </div>
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-zinc-400 dark:text-zinc-500">
              <tr>
                <th className="px-4 py-1.5 font-medium">Domain</th>
                <th className="px-2 py-1.5 font-medium">Status</th>
                <th className="px-2 py-1.5 font-medium">Expires</th>
                <th className="px-4 py-1.5 text-right font-medium">Renewal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
              {shownRows.map((r) => (
                <tr key={r.domain + r.type} className={r.tone === "bad" ? "bg-red-50/50 dark:bg-red-500/5" : ""}>
                  <td className="px-4 py-2 font-medium text-zinc-900 dark:text-zinc-100">
                    <a href={`https://${r.domain}`} target="_blank" rel="noreferrer" className="hover:underline">
                      {r.domain}
                    </a>
                  </td>
                  <td className="px-2 py-2">
                    <Pill tone={r.tone}>{r.label}</Pill>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 tabular-nums text-zinc-600 dark:text-zinc-400">
                    {r.expiresAt ? (
                      <>
                        {fmtDate(r.expiresAt)}
                        {r.days != null && r.days >= 0 && <span className="text-zinc-400"> · {inDays(r.days)}</span>}
                      </>
                    ) : (
                      "–"
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums text-zinc-600 dark:text-zinc-400">
                    {r.renewal ? (
                      <>
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">{money(r.renewal)}</span> {per(r.renewal)}
                        {r.renewal.status !== "cancelled" && (
                          <span className={`block text-[11px] ${r.renewal.autoRenew ? "text-zinc-400" : "text-amber-600 dark:text-amber-400"}`}>
                            {r.renewal.autoRenew ? "auto-renew on" : "auto-renew off"}
                          </span>
                        )}
                      </>
                    ) : r.type === "free_domain" ? (
                      <span className="text-zinc-400">free with plan</span>
                    ) : (
                      <span className="text-zinc-400" title="Billed under a plan this token can't see">–</span>
                    )}
                  </td>
                </tr>
              ))}
              {shownRows.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-3 text-zinc-400">
                    No domains match.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Websites */}
      <details className="group border-t border-zinc-100 dark:border-zinc-800/80" open={words.length > 0 && shownSites.length > 0 ? true : undefined}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[13px] font-semibold text-zinc-800 hover:bg-zinc-50/80 dark:text-zinc-100 dark:hover:bg-zinc-800/30 [&::-webkit-details-marker]:hidden">
          <span>
            Websites <span className="font-normal text-zinc-400">{data.websites.length}</span>
            <span className="ml-2 text-xs font-normal text-zinc-500 dark:text-zinc-400">{typeCounts.map(([t, c]) => `${c} ${t}`).join(" · ")}</span>
          </span>
          <svg viewBox="0 0 24 24" className="h-4 w-4 text-zinc-400 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth={2.5} aria-hidden>
            <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <ul className="grid gap-x-6 gap-y-1 px-4 pb-3.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
          {shownSites.map((w) => (
            <li key={w.domain} className="flex min-w-0 items-center justify-between gap-2 py-0.5">
              <a href={`https://${w.domain}`} target="_blank" rel="noreferrer" className="truncate text-zinc-700 hover:underline dark:text-zinc-300">
                {w.domain}
              </a>
              <span className={`shrink-0 ${w.enabled ? "text-zinc-400" : "text-red-600 dark:text-red-400"}`}>
                {w.enabled ? siteType(w.type) : "disabled"}
              </span>
            </li>
          ))}
        </ul>
      </details>

      <footer className="flex items-center justify-between gap-2 border-t border-zinc-100 px-4 py-2.5 text-[11px] text-zinc-400 dark:border-zinc-800/80 dark:text-zinc-500">
        <span className="tabular-nums">
          Updated <TimeAgo ts={fetchedAt} /> · {ms} ms
        </span>
        <a href="https://hpanel.hostinger.com/domains" target="_blank" rel="noreferrer" className="hover:underline">
          Open hPanel ↗
        </a>
      </footer>
      </div>
    </section>
  );
}
