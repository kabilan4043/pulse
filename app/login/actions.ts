"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authConfigured, clientAddress, loginLockedFor, recordLoginFailure, recordLoginSuccess, verifyPassword } from "@/lib/auth";
import { SESSION_TTL_SEC, createSessionToken, safeNextPath, sessionCookieName } from "@/lib/session";

export type LoginState = { error: string } | undefined;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function login(_prev: LoginState, form: FormData): Promise<LoginState> {
  if (!authConfigured()) return { error: "No password is set up yet. Run `npm run set-password` in the Pulse folder." };

  const ip = await clientAddress();
  const wait = loginLockedFor(ip);
  if (wait > 0) return { error: `Too many wrong attempts. Try again in ${Math.ceil(wait / 60_000)} minute(s).` };

  const password = form.get("password");
  const ok = typeof password === "string" && password.length > 0 && password.length <= 256 && (await verifyPassword(password));
  if (!ok) {
    recordLoginFailure(ip);
    await sleep(800 + Math.random() * 400); // slows guessing and hides timing
    const left = loginLockedFor(ip);
    return { error: left > 0 ? "Too many wrong attempts. Locked for 15 minutes." : "Wrong password." };
  }

  recordLoginSuccess(ip);
  (await cookies()).set(sessionCookieName(), createSessionToken(), {
    httpOnly: true, // not readable by page JavaScript
    secure: process.env.NODE_ENV === "production", // HTTPS only when deployed
    sameSite: "lax", // not sent on cross-site form posts
    path: "/",
    maxAge: SESSION_TTL_SEC,
  });
  redirect(safeNextPath(form.get("next")));
}

export async function logout() {
  (await cookies()).set(sessionCookieName(), "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  redirect("/login");
}
