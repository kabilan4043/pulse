import { Suspense } from "react";
import { LoadTimer, RefreshButton, ThemeToggle } from "@/components/client";
import { HostingerPanel, HostingerSkeleton } from "@/components/HostingerPanel";
import { ProjectCard } from "@/components/ProjectCard";
import { DomainsArea, FolderBlock, NoMatches, OTHER_GROUP, PulseProvider, Toolbar } from "@/components/pulse";
import { getHostingerToken, listProjects } from "@/lib/config";

export default function Home() {
  // Only names, folders and search terms leave the server; tokens are read inside the cached
  // server-side fetchers in lib/*.ts.
  const projects = listProjects();
  const hasHostinger = !!getHostingerToken();

  // Folders in the order they first appear in .env.local; projects without one go last.
  const folders = new Map<string, typeof projects>();
  for (const p of projects) {
    const g = p.group ?? OTHER_GROUP;
    folders.set(g, [...(folders.get(g) ?? []), p]);
  }
  const ordered = [...folders].sort(([a], [b]) => Number(a === OTHER_GROUP) - Number(b === OTHER_GROUP));

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden>
              <rect width="32" height="32" rx="8" fill="#10b981" />
              <path d="M5 17h5l3-7 5 13 3-6h6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Pulse
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {projects.length} project{projects.length === 1 ? "" : "s"} · GitHub, Supabase, Vercel{hasHostinger ? " & Hostinger" : ""} · refreshes every 60s
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <RefreshButton />
        </div>
      </header>

      {projects.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 p-10 text-center text-sm text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
          No projects configured. Copy <code className="font-mono">.env.example</code> to{" "}
          <code className="font-mono">.env.local</code> and set <code className="font-mono">PROJECT1_NAME</code>.
        </div>
      ) : (
        <PulseProvider projects={projects} domains={hasHostinger}>
          <Toolbar />
          <main>
            {ordered.map(([group, members]) => (
              <FolderBlock key={group} group={group} members={members.map((p) => p.n)} showHeading={ordered.length > 1}>
                {members.map((p) => (
                  <ProjectCard key={p.n} n={p.n} name={p.name} group={p.group} />
                ))}
              </FolderBlock>
            ))}
            <NoMatches />
            {hasHostinger && (
              <DomainsArea>
                <Suspense fallback={<HostingerSkeleton />}>
                  <HostingerPanel />
                </Suspense>
              </DomainsArea>
            )}
          </main>
        </PulseProvider>
      )}

      <footer className="mt-auto pt-10 text-center text-xs text-zinc-400 dark:text-zinc-500">
        <LoadTimer />
      </footer>
    </div>
  );
}
