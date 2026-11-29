import type { Metadata } from "next";
import { authConfigured } from "@/lib/session";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Log in · Pulse", robots: { index: false, follow: false } };

export default function LoginPage() {
  const configured = authConfigured();
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <svg viewBox="0 0 32 32" className="mb-3 h-11 w-11" aria-hidden>
            <rect width="32" height="32" rx="8" fill="#10b981" />
            <path d="M5 17h5l3-7 5 13 3-6h6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">Pulse is locked</h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Enter your password to continue.</p>
        </div>

        <div className="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/70">
          {configured ? (
            <LoginForm configured />
          ) : (
            <div className="space-y-3 text-sm text-zinc-600 dark:text-zinc-300">
              <p className="font-medium text-zinc-900 dark:text-zinc-100">No password is set up yet.</p>
              <p>
                In the Pulse folder run <code className="rounded bg-zinc-100 px-1 font-mono text-xs dark:bg-zinc-800">npm run set-password</code>, then add the
                two lines it prints (<code className="font-mono text-xs">PULSE_PASSWORD_HASH</code> and{" "}
                <code className="font-mono text-xs">PULSE_SESSION_SECRET</code>) to your hosting&apos;s environment variables and redeploy.
              </p>
            </div>
          )}
        </div>

        <p className="mt-4 text-center text-xs text-zinc-400 dark:text-zinc-500">Signed-in sessions last 12 hours. Repeated wrong passwords are blocked.</p>
      </div>
    </main>
  );
}
