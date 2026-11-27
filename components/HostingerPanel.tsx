import { hostingerVersion } from "@/lib/config";
import { getHostinger } from "@/lib/hostinger";
import { DomainsPanel } from "./domains";
import { ErrorBox, ProviderIcon } from "./ui";

/** Account-wide Hostinger panel: plans, domains (expiry + renewal price) and websites. */
export async function HostingerPanel() {
  const r = await getHostinger(hostingerVersion());
  if (r.status === "not_configured") return null;
  if (r.status === "error")
    return (
      <section className="rounded-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
        <h2 className="mb-2 flex items-center gap-2 text-[15px] font-semibold text-zinc-900 dark:text-zinc-50">
          <ProviderIcon provider="hostinger" className="h-5 w-5" /> Domains &amp; hosting
        </h2>
        <ErrorBox message={r.error} />
      </section>
    );
  return <DomainsPanel data={r.data} fetchedAt={r.fetchedAt} ms={r.ms} />;
}

export function HostingerSkeleton() {
  return (
    <section className="animate-pulse rounded-2xl border border-zinc-200/80 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/70" aria-busy aria-label="Loading domains">
      <div className="mb-4 flex items-center gap-2.5">
        <ProviderIcon provider="hostinger" className="h-8 w-8 opacity-50" />
        <div className="h-4 w-40 rounded bg-zinc-100 dark:bg-zinc-800" />
      </div>
      <div className="space-y-2">
        <div className="h-3 w-3/4 rounded bg-zinc-100 dark:bg-zinc-800" />
        <div className="h-3 w-1/2 rounded bg-zinc-100 dark:bg-zinc-800" />
        <div className="h-3 w-2/3 rounded bg-zinc-100 dark:bg-zinc-800" />
      </div>
    </section>
  );
}
