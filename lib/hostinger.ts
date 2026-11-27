import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getHostingerToken } from "./config";
import { CACHE_TAG, getJson, settle, type Result } from "./http";

const API = "https://developers.hostinger.com/api";

export type Renewal = {
  /** Price in the currency's major unit (rupees, dollars). */
  price: number;
  currency: string;
  period: number;
  unit: string;
  autoRenew: boolean;
  /** Subscription status: active, non_renewing, cancelled, … */
  status: string;
};

export type HostingerDomain = {
  domain: string;
  /** "domain" (registered) or "free_domain" (included with a hosting plan). */
  type: string;
  status: string;
  createdAt: string;
  expiresAt: string | null;
  renewal: Renewal | null;
};

export type HostingerPlan = {
  orderId: number;
  name: string;
  status: string;
  renewal: Renewal | null;
  nextBillingAt: string | null;
  expiresAt: string | null;
  websites: number;
};

export type HostingerWebsite = { domain: string; type: string; enabled: boolean; plan: string | null; username: string };

export type HostingerData = { plans: HostingerPlan[]; domains: HostingerDomain[]; websites: HostingerWebsite[] };

type RawDomain = { id: number; domain: string; type: string; status: string; created_at: string; expires_at: string | null };
type RawSub = {
  id: string;
  name: string;
  status: string;
  billing_period: number;
  billing_period_unit: string;
  currency_code: string;
  total_price: number;
  renewal_price: number | null;
  is_auto_renewed: boolean;
  expires_at: string | null;
  next_billing_at: string | null;
};
type RawOrder = { id: number; subscription_id: string; status: string; plan: { name: string } };
type RawWebsite = { domain: string; website_type: string; is_enabled: boolean; order_id: number; username: string };
type Page<T> = { data: T[]; meta?: { current_page: number; per_page: number; total: number } };

// `_version` only makes a token change part of the cache key.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function getHostinger(_version: string): Promise<Result<HostingerData>> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  cacheTag(CACHE_TAG, "hostinger");

  const token = getHostingerToken();
  if (!token) return { status: "not_configured" };
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };

  return settle(async () => {
    const [domains, subs, orders, websites] = await Promise.all([
      getJson<RawDomain[]>(`${API}/domains/v1/portfolio`, { headers }),
      getJson<RawSub[]>(`${API}/billing/v1/subscriptions`, { headers }),
      getJson<Page<RawOrder>>(`${API}/hosting/v1/orders?per_page=100`, { headers }).then((p) => p.data),
      getAllWebsites(headers),
    ]);

    const subById = new Map(subs.map((s) => [s.id, s]));
    const planName = new Map<number, string>();

    const plans: HostingerPlan[] = orders.map((o) => {
      const sub = subById.get(o.subscription_id);
      const name = sub?.name ?? humanPlan(o.plan.name);
      planName.set(o.id, name);
      return {
        orderId: o.id,
        name,
        status: sub?.status ?? o.status,
        renewal: sub ? renewal(sub) : null,
        nextBillingAt: sub?.next_billing_at ?? null,
        expiresAt: sub?.expires_at ?? null,
        websites: websites.filter((w) => w.order_id === o.id).length,
      };
    });

    // Domain subscriptions don't name the domain, so match them by TLD + expiry time.
    const domainSubs = subs.filter((s) => /domain/i.test(s.name));
    const matchSub = (d: RawDomain) => {
      if (!d.expires_at) return undefined;
      const tld = d.domain.slice(d.domain.indexOf(".")).toUpperCase(); // ".COM", ".CO.IN"
      const exp = Date.parse(d.expires_at);
      return domainSubs.find((s) => s.expires_at && s.name.toUpperCase().startsWith(tld + " ") && Math.abs(Date.parse(s.expires_at) - exp) < 86_400_000);
    };

    // A registered domain supersedes the free-with-plan entry for the same name.
    const registered = new Set(domains.filter((d) => d.type === "domain").map((d) => d.domain));
    const out: HostingerDomain[] = domains
      .filter((d) => !(d.type === "free_domain" && registered.has(d.domain)))
      .map((d) => {
        const sub = matchSub(d);
        return { domain: d.domain, type: d.type, status: d.status, createdAt: d.created_at, expiresAt: d.expires_at, renewal: sub ? renewal(sub) : null };
      });

    return {
      plans,
      domains: out,
      websites: websites.map((w) => ({ domain: w.domain, type: w.website_type, enabled: w.is_enabled, plan: planName.get(w.order_id) ?? null, username: w.username })),
    };
  });
}

async function getAllWebsites(headers: Record<string, string>): Promise<RawWebsite[]> {
  const all: RawWebsite[] = [];
  for (let page = 1; page <= 10; page++) {
    const p = await getJson<Page<RawWebsite>>(`${API}/hosting/v1/websites?per_page=100&page=${page}`, { headers });
    all.push(...p.data);
    if (!p.meta || page * p.meta.per_page >= p.meta.total || p.data.length === 0) break;
  }
  return all;
}

function renewal(s: RawSub): Renewal {
  return {
    // Hostinger returns prices in the minor unit (paise / cents).
    price: (s.renewal_price ?? s.total_price) / 100,
    currency: s.currency_code,
    period: s.billing_period,
    unit: s.billing_period_unit,
    autoRenew: s.is_auto_renewed,
    status: s.status,
  };
}

// ---------- Node.js apps (builds, auto-deploy) ----------

export type NodeBuild = {
  uuid: string;
  /** pending | running | completed | failed */
  state: string;
  createdAt: string;
  /** updated_at - created_at once the build has finished. */
  durationMs: number | null;
  source: string;
  repo: string | null;
  branch: string | null;
  commit: { hash: string; message: string } | null;
};

export type NodeApp = {
  domain: string;
  username: string;
  builds: NodeBuild[];
  autoDeploy: { enabled: boolean; repo: string; branch: string } | null;
};

export type RawBuild = {
  uuid: string;
  state: string;
  created_at: string;
  updated_at: string;
  options: {
    node_version: number;
    app_type: string | null;
    root_directory: string | null;
    output_directory: string | null;
    build_script: string | null;
    entry_file?: string | null;
    package_manager?: string | null;
    source_type: string;
    source_options: {
      owner?: string;
      repository?: string;
      branch?: string;
      installation_uuid?: string;
      archive_path?: string | null;
      message?: string | null;
      commit?: { hash: string; message: string };
    } | null;
  } | null;
};

export const appBase = (username: string, domain: string) =>
  `${API}/hosting/v1/accounts/${encodeURIComponent(username)}/websites/${encodeURIComponent(domain)}`;

/** Recent builds and auto-deploy settings for the Hostinger Node.js app that serves `host`. */
export async function getNodeApp(host: string, version: string): Promise<Result<NodeApp>> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  cacheTag(CACHE_TAG, "hostinger");

  const token = getHostingerToken();
  if (!token) return { status: "not_configured" };
  const hosting = await getHostinger(version);
  if (hosting.status !== "ok") return hosting.status === "error" ? hosting : { status: "not_configured" };
  const site = hosting.data.websites.find((w) => w.domain === host && w.type === "nodejs");
  if (!site) return { status: "not_configured" };

  const headers = { Authorization: `Bearer ${token}`, Accept: "application/json" };
  return settle(async () => {
    const base = appBase(site.username, site.domain);
    const [builds, auto] = await Promise.all([
      getJson<Page<RawBuild>>(`${base}/nodejs/builds?per_page=5`, { headers }).then((r) => r.data),
      getJson<{ is_enabled?: boolean; owner?: string; repository?: string; branch?: string }>(`${base}/git/auto-deployments/settings`, { headers }).catch(
        () => null,
      ),
    ]);
    return {
      domain: site.domain,
      username: site.username,
      builds: builds.map(toBuild),
      autoDeploy: auto?.repository ? { enabled: !!auto.is_enabled, repo: `${auto.owner}/${auto.repository}`, branch: auto.branch ?? "" } : null,
    };
  });
}

function toBuild(b: RawBuild): NodeBuild {
  const so = b.options?.source_options;
  const done = b.state === "completed" || b.state === "failed";
  return {
    uuid: b.uuid,
    state: b.state,
    createdAt: b.created_at,
    durationMs: done ? Date.parse(b.updated_at) - Date.parse(b.created_at) : null,
    source: b.options?.source_type ?? "unknown",
    repo: so?.owner && so.repository ? `${so.owner}/${so.repository}` : null,
    branch: so?.branch ?? null,
    commit: so?.commit ? { hash: so.commit.hash, message: so.commit.message } : so?.message ? { hash: "", message: so.message } : null,
  };
}

/** "hostinger_premium_v3" → "Premium", "cloud_economy" → "Cloud Economy". */
function humanPlan(id: string): string {
  return id
    .replace(/^hostinger_/, "")
    .replace(/_v\d+$/, "")
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
