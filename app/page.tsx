import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LoadTimer, RefreshButton, ThemeToggle } from "@/components/client";
import { HostingerPanel, HostingerSkeleton } from "@/components/HostingerPanel";
import { ProjectCard } from "@/components/ProjectCard";
import { DomainsArea, FolderBlock, NoMatches, OTHER_GROUP, PulseProvider, Toolbar } from "@/components/pulse";
import { authConfigured, isAuthenticated } from "@/lib/auth";
import { getHostingerToken, listProjects } from "@/lib/config";
import { logout } from "./login/actions";

export default function Home() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      <Suspense fallback={<HomeSkeleton />}>
        <AuthedHome />
      </Suspense>
      <footer className="mt-auto pt-10 text-center text-xs text-zinc-400 dark:text-zinc-500">
        <LoadTimer />
      </footer>
    </div>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#10b981" />
      <path d="M5 17h5l3-7 5 13 3-6h6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function HomeSkeleton() {
  return (
    <header className="mb-4 flex items-center gap-2.5" aria-busy>
      <Logo />
      <span className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Pulse</span>
    </header>
  );
}

/**
 * Everything with project data sits behind this check. proxy.ts already redirects signed-out
 * visitors; this second check means project names and data are never rendered without a session.
 */
async function AuthedHome() {
  if (!(await isAuthenticated())) redirect("/login");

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
    <>
      <header className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            <Logo />
            Pulse
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {projects.length} project{projects.length === 1 ? "" : "s"} · GitHub, Supabase, Vercel{hasHostinger ? " & Hostinger" : ""} · refreshes every 60s
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <RefreshButton />
          {authConfigured() && (
            <form action={logout}>
              <button
                type="submit"
                title="Log out of Pulse"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 shadow-sm transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" strokeLinecap="round" />
                </svg>
                Lock
              </button>
            </form>
          )}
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
    </>
  );
}
