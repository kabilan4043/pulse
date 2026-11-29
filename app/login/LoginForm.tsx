"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { login, type LoginState } from "./actions";

export function LoginForm({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, undefined);
  const [show, setShow] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const nextField = useRef<HTMLInputElement>(null);

  // Where to go after logging in (set by proxy.ts as ?next=/path). Validated again on the server.
  useEffect(() => {
    const n = new URLSearchParams(window.location.search).get("next");
    if (n && nextField.current) nextField.current.value = n;
  }, []);

  // Clear and refocus the field after a wrong password.
  useEffect(() => {
    if (state?.error && input.current) {
      input.current.value = "";
      input.current.focus();
    }
  }, [state]);

  return (
    <form action={action} className="space-y-4">
      <input ref={nextField} type="hidden" name="next" defaultValue="/" />
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-zinc-700 dark:text-zinc-300">Password</span>
        <span className="relative block">
          <input
            ref={input}
            name="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            autoFocus
            required
            maxLength={256}
            disabled={!configured || pending}
            className="h-11 w-full rounded-lg border border-zinc-200 bg-white px-3 pr-16 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            {show ? "Hide" : "Show"}
          </button>
        </span>
      </label>

      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-inset ring-red-600/10 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-400/20">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={!configured || pending}
        className="h-11 w-full rounded-lg bg-zinc-900 text-sm font-semibold text-white shadow-sm transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
      >
        {pending ? "Checking…" : "Unlock"}
      </button>
    </form>
  );
}
