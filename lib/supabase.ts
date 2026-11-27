import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getProject, type SupabaseConfig } from "./config";
import { CACHE_TAG, errorMessage, getJson, request, settle, type Result } from "./http";
import { parsePrometheus, type Sample } from "./prometheus";

export type ServiceHealth = { name: string; status: string; healthy: boolean; error?: string };

export type Metrics = {
  /** CPU busy %, averaged over `cpuWindowSec`. */
  cpuPct: number | null;
  /** Seconds the CPU figure covers. When null, the figure is the average since boot. */
  cpuWindowSec: number | null;
  cpuCores: number;
  memPct: number | null;
  memUsedBytes: number | null;
  memTotalBytes: number | null;
  diskPct: number | null;
  diskUsedBytes: number | null;
  diskTotalBytes: number | null;
  diskMount: string | null;
};

export type Sizes = { dbBytes: number; storageBytes: number; objectCount: number; users: number; monthlyActiveUsers: number };

/** Plan quotas that matter day to day (per project). Egress isn't exposed by the API, so it's left out. */
export type Plan = {
  name: string;
  /** How we know: the org's plan from the API, PROJECTn_SUPABASE_PLAN, or inferred from the compute size. */
  source: "api" | "env" | "inferred";
  dbBytes: number;
  storageBytes: number;
  mau: number;
};

const GB = 1024 ** 3;
const PLANS: Record<string, Omit<Plan, "source">> = {
  free: { name: "Free", dbBytes: 500 * 1024 ** 2, storageBytes: 1 * GB, mau: 50_000 },
  pro: { name: "Pro", dbBytes: 8 * GB, storageBytes: 100 * GB, mau: 100_000 },
  team: { name: "Team", dbBytes: 8 * GB, storageBytes: 100 * GB, mau: 100_000 },
};

export type SupabaseData = {
  ref: string;
  dashboardUrl: string;
  health: Result<ServiceHealth[]>;
  metrics: Result<Metrics>;
  sizes: Result<Sizes>;
  /** Null when the plan is unknown (e.g. enterprise) — quotas are then not shown. */
  plan: Plan | null;
};

const MGMT = "https://api.supabase.com/v1";
const SERVICES = ["db", "auth", "rest", "storage"];

// `_version` is unused in the body; it only makes config changes part of the cache key.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function getSupabase(n: number, _version: string): Promise<Result<SupabaseData>> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  cacheTag(CACHE_TAG, `project-${n}`);

  const cfg = getProject(n)?.supabase;
  if (!cfg) return { status: "not_configured" };

  return settle(async () => {
    const [health, metrics, sizes, apiPlan] = await Promise.all([
      cfg.token ? settle(() => fetchHealth(cfg)) : notConfigured<ServiceHealth[]>(),
      cfg.serviceKey ? settle(() => fetchMetrics(cfg)) : notConfigured<Metrics>(),
      cfg.token ? settle(() => fetchSizes(cfg)) : notConfigured<Sizes>(),
      cfg.token ? fetchPlan(cfg).catch(() => null) : null,
    ]);
    return {
      ref: cfg.ref,
      dashboardUrl: `https://supabase.com/dashboard/project/${cfg.ref}`,
      health,
      metrics,
      sizes,
      plan: resolvePlan(cfg, apiPlan, metrics),
    };
  });
}

const notConfigured = async <T,>(): Promise<Result<T>> => ({ status: "not_configured" });

// ---------- Plan ----------
// GET /v1/projects/{ref} → organization id, then GET /v1/organizations/{id} → plan. Scoped tokens
// often lack `organizations_read`; then we fall back to PROJECTn_SUPABASE_PLAN or the compute size.
async function fetchPlan(cfg: SupabaseConfig): Promise<string | null> {
  const headers = { Authorization: `Bearer ${cfg.token}` };
  const project = await getJson<{ organization_id?: string }>(`${MGMT}/projects/${cfg.ref}`, { headers });
  if (!project.organization_id) return null;
  const org = await getJson<{ plan?: string }>(`${MGMT}/organizations/${project.organization_id}`, { headers });
  return org.plan ?? null;
}

function resolvePlan(cfg: SupabaseConfig, apiPlan: string | null, metrics: Result<Metrics>): Plan | null {
  const pick = (id: string | null | undefined, source: Plan["source"]) => (id && PLANS[id.toLowerCase()] ? { ...PLANS[id.toLowerCase()], source } : null);
  const fromApi = pick(apiPlan, "api");
  if (fromApi) return fromApi;
  const fromEnv = pick(cfg.plan, "env");
  if (fromEnv) return fromEnv;
  // The 0.5 GB "Nano" instance only exists on the Free plan; paid plans start at 1 GB.
  if (metrics.status === "ok" && metrics.data.memTotalBytes != null && metrics.data.memTotalBytes < 0.75 * GB) return { ...PLANS.free, source: "inferred" };
  return null;
}

// ---------- Health (Management API) ----------
// GET /v1/projects/{ref}/health?services=...  (services is required; `healthy` is deprecated in favour of `status`)
async function fetchHealth(cfg: SupabaseConfig): Promise<ServiceHealth[]> {
  type Raw = { name: string; status: string; healthy?: boolean; error?: string };
  const rows = await getJson<Raw[]>(`${MGMT}/projects/${cfg.ref}/health?services=${SERVICES.join(",")}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
  });
  return SERVICES.map((name) => {
    const r = rows.find((x) => x.name === name);
    if (!r) return { name, status: "UNKNOWN", healthy: false };
    return { name, status: r.status, healthy: r.status === "ACTIVE_HEALTHY", error: r.error };
  });
}

// ---------- Sizes (Management API SQL endpoint, read-only) ----------
async function fetchSizes(cfg: SupabaseConfig): Promise<Sizes> {
  const query = `select
    pg_database_size(current_database())::bigint as db_bytes,
    (select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects)::bigint as storage_bytes,
    (select count(*) from storage.objects)::bigint as object_count,
    (select count(*) from auth.users)::bigint as users,
    (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days')::bigint as mau`;
  const run = (readOnly: boolean) =>
    getJson<Record<string, unknown>[]>(`${MGMT}/projects/${cfg.ref}/database/query`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, read_only: readOnly }),
    });
  let rows: Record<string, unknown>[];
  try {
    rows = await run(true);
  } catch (e) {
    // The read-only role (supabase_read_only_user) can briefly fail to log in, e.g. while the
    // database restarts. This query only reads, so retry once with the normal role.
    if (!/read_only_user|password authentication failed/i.test(errorMessage(e))) throw e;
    rows = await run(false);
  }
  const row = rows?.[0] ?? {};
  return {
    dbBytes: Number(row.db_bytes ?? 0),
    storageBytes: Number(row.storage_bytes ?? 0),
    objectCount: Number(row.object_count ?? 0),
    users: Number(row.users ?? 0),
    monthlyActiveUsers: Number(row.mau ?? 0),
  };
}

// ---------- Metrics (Prometheus endpoint, basic auth) ----------
// The endpoint serves cumulative CPU counters and only updates them periodically, so CPU % is
// computed from the difference between this scrape and the previous one we saw. The previous
// sample lives in process memory (survives across requests, reset on server restart).
type CpuSample = {
  idle: number;
  total: number;
  at: number;
  /** Last live figure, reused when the endpoint serves the same counters again. */
  live?: { pct: number; windowSec: number; at: number };
};
const g = globalThis as unknown as { __sbCpu?: Map<string, CpuSample> };
const cpuHistory = (g.__sbCpu ??= new Map());

async function fetchMetrics(cfg: SupabaseConfig): Promise<Metrics> {
  const res = await request(`https://${cfg.ref}.supabase.co/customer/v1/privileged/metrics`, {
    headers: { Authorization: "Basic " + Buffer.from(`service_role:${cfg.serviceKey}`).toString("base64") },
  });
  const all = parsePrometheus(await res.text(), (name) => name.startsWith("node_cpu_seconds_total") || name.startsWith("node_memory_") || name.startsWith("node_filesystem_"));

  // Only the primary database instance (read replicas carry a different supabase_identifier).
  const primary = all.filter((s) => !s.labels.supabase_identifier || s.labels.supabase_identifier === cfg.ref);
  const samples = primary.length ? primary : all;
  const one = (name: string, match: (s: Sample) => boolean = () => true) => samples.find((s) => s.name === name && match(s))?.value ?? null;

  // CPU
  const cpu = samples.filter((s) => s.name === "node_cpu_seconds_total");
  const cores = new Set(cpu.map((s) => s.labels.cpu)).size;
  const idle = cpu.filter((s) => s.labels.mode === "idle").reduce((a, s) => a + s.value, 0);
  const total = cpu.reduce((a, s) => a + s.value, 0);
  let cpuPct: number | null = null;
  let cpuWindowSec: number | null = null;
  if (total > 0) {
    const prev = cpuHistory.get(cfg.ref);
    const now = Date.now();
    const fresh = (t: number) => now - t < 30 * 60_000;
    let live = prev?.live;
    if (prev && total > prev.total && fresh(prev.at)) {
      // Counters moved since the last scrape: busy share of the elapsed CPU time.
      live = {
        pct: (1 - (idle - prev.idle) / (total - prev.total)) * 100,
        windowSec: Math.round((total - prev.total) / Math.max(cores, 1)),
        at: now,
      };
    }
    if (live && fresh(live.at)) {
      // Also covers "counters unchanged" (the endpoint caches its values): keep the last live figure.
      cpuPct = live.pct;
      cpuWindowSec = live.windowSec;
    } else {
      cpuPct = (1 - idle / total) * 100; // since boot
    }
    // Only advance the baseline when the counters actually moved.
    if (!prev || total > prev.total) cpuHistory.set(cfg.ref, { idle, total, at: now, live });
  }

  // Memory: (total - available) / total, same as the "RAM Used" panel in supabase-grafana.
  const memTotal = one("node_memory_MemTotal_bytes");
  let memAvail = one("node_memory_MemAvailable_bytes");
  if (memAvail == null) {
    const free = one("node_memory_MemFree_bytes"), buf = one("node_memory_Buffers_bytes"), cached = one("node_memory_Cached_bytes");
    if (free != null) memAvail = free + (buf ?? 0) + (cached ?? 0);
  }
  const memUsed = memTotal != null && memAvail != null ? memTotal - memAvail : null;

  // Disk: the /data volume holds Postgres; fall back to root.
  let mount: string | null = null;
  let size: number | null = null;
  let avail: number | null = null;
  for (const mp of ["/data", "/"]) {
    const isMp = (s: Sample) => s.labels.mountpoint === mp && s.labels.fstype !== "rootfs";
    size = one("node_filesystem_size_bytes", isMp);
    avail = one("node_filesystem_avail_bytes", isMp);
    if (size != null && avail != null) {
      mount = mp;
      break;
    }
  }
  const diskUsed = size != null && avail != null ? size - avail : null;

  if (cpu.length === 0 && memTotal == null && size == null) {
    throw new Error("Metrics endpoint responded but contained no node_* metrics");
  }

  const pct = (a: number | null, b: number | null) => (a != null && b ? clamp((a / b) * 100) : null);
  return {
    cpuPct: cpuPct == null ? null : clamp(cpuPct),
    cpuWindowSec,
    cpuCores: cores,
    memPct: pct(memUsed, memTotal),
    memUsedBytes: memUsed,
    memTotalBytes: memTotal,
    diskPct: pct(diskUsed, size),
    diskUsedBytes: diskUsed,
    diskTotalBytes: size,
    diskMount: mount,
  };
}

const clamp = (x: number) => Math.min(100, Math.max(0, x));
