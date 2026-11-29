# Pulse

Pulse is a small local dashboard that monitors up to 50 projects across **GitHub**, **Supabase** and **Vercel**.
Next.js (App Router) + TypeScript + Tailwind. No database: everything is fetched live from the provider APIs on the server, and tokens never reach the browser.

> **Login:** run `npm run set-password` before deploying. Without a password, a deployed Pulse stays locked; locally it stays open on `127.0.0.1` only.

## Setup

1. Copy the env template and fill in your values:

   ```bash
   cp .env.example .env.local      # Windows PowerShell: Copy-Item .env.example .env.local
   ```

2. Install and run:

   ```bash
   npm install
   npm run dev
   ```

3. Open <http://localhost:3000>.

`.env.local` is gitignored. Restart `npm run dev` if a change to it doesn't show up.

## Configuration

Each project uses a numbered slot, `PROJECT1_*` to `PROJECT5_*`. A slot with no `NAME` is skipped. If a provider's variables are blank, that section shows **Not configured**.

| Variable | What it is |
| --- | --- |
| `PROJECTn_NAME` | Display name (required to show the card) |
| `PROJECTn_GROUP` | Optional folder, e.g. `Clients`. Each folder becomes a tab; projects without one go under "Other" |
| `PROJECTn_GITHUB_TOKEN` | GitHub token (see below) |
| `PROJECTn_GITHUB_REPO` | `owner/repo`, or several comma-separated (`owner/a,owner/b`). Each repo gets its own block in the card |
| `PROJECTn_SUPABASE_TOKEN` | Supabase personal access token `sbp_...` ([create one](https://supabase.com/dashboard/account/tokens)). Used for health and sizes |
| `PROJECTn_SUPABASE_REF` | Project ref, the id in `supabase.com/dashboard/project/<ref>` |
| `PROJECTn_SUPABASE_SERVICE_KEY` | Secret key `sb_secret_...` or the legacy `service_role` key. Used for CPU/RAM/disk |
| `PROJECTn_VERCEL_TOKEN` | Vercel access token ([create one](https://vercel.com/account/settings/tokens)) |
| `PROJECTn_VERCEL_TEAM_ID` | `team_...`. Leave blank for a personal (Hobby) account |
| `PROJECTn_VERCEL_PROJECT` | Project name or id (`prj_...`). The id is slightly faster |
| `PROJECTn_BACKEND_URL` | Optional backend to health-check (GET `<url>/health`), e.g. a Medusa server. `_BACKEND_LABEL` names it, `_BACKEND_HEALTH_PATH` changes the path |
| `PROJECTn_R2_*` | Optional Cloudflare R2 bucket: `_ENDPOINT`, `_BUCKET`, `_ACCESS_KEY_ID`, `_SECRET_ACCESS_KEY`, `_PUBLIC_URL`. Shows file count, size, last upload and whether files load publicly. Use a read-only R2 token |
| `HOSTINGER_API_TOKEN` | Optional, account-wide. Adds the **Domains & hosting** tab: plans and next bill, every domain with expiry and renewal price, websites |

### GitHub token permissions

Use a **fine-grained personal access token**:

- **Repository access:** *Only select repositories*, then pick the repo. A token that can't see the repo gets a 404, and the card says so.
- **Permissions (read-only):** Contents, Pull requests, Metadata.

## Finding your way around

- **Search** (press `/` or Ctrl+K): matches project names, folders, repo names, Supabase refs and Vercel projects. `Esc` clears it.
- **Folder tabs:** All, one tab per `PROJECTn_GROUP`, **Needs attention** (projects with issues or warnings) and, with a Hostinger token, **Domains & hosting** (expired or soon-expiring domains are flagged). On the All tab each folder can be collapsed.
- **Cards / List:** Cards shows everything (masonry, so short cards leave no gaps). List shows one row per project with a GitHub / Supabase / Vercel summary; click a row to expand it. A search that matches a single project opens it.
- The browser tab title shows the number of projects with issues, e.g. `(1) Pulse`, so a pinned tab tells you when something breaks.
- The chosen tab, view and collapsed folders are remembered in this browser.

## What it shows

- **GitHub:** latest commit on the default branch, branches ahead of the default branch (the first 30 branches are compared), and open PRs with links.
- **Supabase:**
  - Service health (db, auth, rest, storage) from `GET /v1/projects/{ref}/health?services=...`.
  - CPU, RAM and disk from the Prometheus endpoint `https://{ref}.supabase.co/customer/v1/privileged/metrics` (basic auth `service_role` / key).
  - Database and storage-bucket size from the Management API SQL endpoint (`POST /v1/projects/{ref}/database/query`, read-only), using `pg_database_size` and `storage.objects`.
- **Vercel:** the latest deployment's status, branch, commit message, age and live link. A strip shows the last 5 deployments. Failed deployments are highlighted in red, with a link to the build logs.

### Notes on the Supabase endpoints (checked November 2026)

- The health endpoint now **requires** the `services` query param. The `healthy` boolean is deprecated, so the dashboard uses `status` (`ACTIVE_HEALTHY` / `COMING_UP` / `UNHEALTHY`).
- The metrics endpoint and the SQL query endpoint are both marked **beta**, so metric names may change.
- **CPU:** the metrics endpoint exposes cumulative CPU counters and only updates them periodically. CPU % is the change between two successive fetches.
  - On the first load after the server starts, CPU shows the **average since boot**, labelled "since boot".
  - After the next fetch (at least 60s later), it shows the recent average.
- **RAM** is `(MemTotal - MemAvailable) / MemTotal`. **Disk** is the `/data` volume where Postgres lives, falling back to `/`.

## Performance and caching

- Every provider call for every project starts at once.
- Each card section streams in behind its own Suspense boundary, so a slow API never blocks the rest of the page.
- Responses are cached in memory for **60 seconds** (`'use cache'` + `cacheLife`). **Refresh now** expires the cache and re-fetches everything.
- Each section shows when its data was fetched and how long the fetch took. Each card footer shows its last-updated time.
- The page footer shows page load time, time to first byte, and how long the last refresh took.

To measure without dev-mode overhead:

```bash
npm run build && npm start
```

## Local repo checker

Lists every git repo under a folder that has uncommitted changes or unpushed commits:

```bash
node scripts/check-local.js ~/projects
node scripts/check-local.js ~/projects --all       # include clean repos
node scripts/check-local.js ~/projects --depth 6   # search deeper (default 4)
```

The script reports:

- Uncommitted changes: staged, modified, untracked and conflicted files.
- Branches with commits not pushed to their upstream.
- Local branches with no upstream that have commits not on any remote.
- Branches whose upstream was deleted.

It uses local refs only. Run `git fetch` first for up-to-date ahead/behind counts. `node_modules` and similar folders are skipped.

## Login

```bash
npm run set-password              # type a password (hidden), at least 12 characters
npm run set-password -- --generate   # or create a strong random one, shown once
```

This writes `PULSE_PASSWORD_HASH` and `PULSE_SESSION_SECRET` to `.env.local` and prints both lines. Add them to your host's environment variables as **Secret**, then redeploy.

- The password is stored only as an **scrypt hash** (slow, salted, one-way). The plain password is never saved.
- Signing in sets a session cookie: signed (HMAC-SHA256), `HttpOnly`, `Secure` and `__Host-` when deployed, `SameSite=Lax`, valid 12 hours. The **Lock** button ends it.
- Changing the password (or the session secret) logs out every session.
- 5 wrong passwords from one address lock it for 15 minutes; 20 across all addresses lock logins for 15 minutes; each wrong try is slowed down. These counters live in server memory, so a strong password is still the main protection.
- Checked in layers: `proxy.ts` redirects signed-out visitors, and the page, every server action (Refresh, Redeploy, Restart) and the download route verify the session again themselves (`lib/auth.ts`).
- **Fails closed:** deployed without a password, every page shows the lock screen and every API call is refused.

## Repo downloads

Each repo has a **Download** button (and each branch ahead of the default branch a download icon). Pulse fetches the ZIP from GitHub with that project's token and streams it to you, so you don't need to be signed in to that GitHub account. The token never reaches the browser.

To protect client source code, the download route (`app/api/github/download/route.ts`):

- only serves repos listed in `.env.local` for that project, and validates the branch name;
- locally without a password, only answers requests to `localhost` / `127.0.0.1` (so other devices and DNS-rebinding tricks can't use it);
- refuses requests started by another website (`Sec-Fetch-Site` must be same-origin or a typed URL);
- requires a signed-in session whenever a password is set (always when deployed).

## Security

- **Tokens stay on the server.** They're read only inside server code (`import "server-only"`); the page HTML and browser bundle contain none of them.
- **Local only.** `npm run dev` binds to `127.0.0.1`, so Pulse isn't reachable from other devices on your Wi-Fi.
- **Security headers** (`next.config.ts`): no framing by other sites (protects the Redeploy/Restart buttons from click-jacking), no referrer leaks, `nosniff`, a restrictive permissions policy.
- **Actions are checked server-side.** Redeploy/Restart/download only send a project number; the server looks up what that project is allowed to touch. Server Actions also reject cross-site requests by default.
- **Least privilege.** Prefer read-only, repo-scoped tokens; the only write actions are the Redeploy/Restart buttons.
- **Login** (see above): hashed password, signed `HttpOnly` session cookie, brute-force lockout, checked in every action. API tokens can't be hashed (Pulse needs to send them), so keep them in the host's encrypted environment variables, never in the repo.

## Project layout

```
app/page.tsx              Header, folders of project cards, footer timing
app/actions.ts            "Refresh now" and "Redeploy" server actions
components/ProjectCard.tsx  Starts all 3 fetches; Suspense per section; card status
components/pulse.tsx      Client: search, folder tabs, cards/list view, tab-title alerts
components/summary.tsx    One-line GitHub / Supabase / Vercel / backend / R2 summaries for the list view
components/domains.tsx    Client: Hostinger plans, domains and websites panel
components/sections.tsx   GitHub / Supabase / Vercel detail sections
components/client.tsx     Client bits: time-ago, theme, refresh/redeploy buttons, load timer
lib/config.ts             Reads PROJECTn_* env vars (server-only)
lib/github.ts, supabase.ts, vercel.ts, backend.ts, r2.ts, hostinger.ts   Cached server-side fetchers
lib/prometheus.ts         Tiny Prometheus text-format parser
scripts/check-local.js    Local git repo checker
```
