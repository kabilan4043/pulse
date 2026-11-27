import "server-only";
import { createHash, createHmac } from "node:crypto";
import { cacheLife, cacheTag } from "next/cache";
import { getProject, type R2Config } from "./config";
import { CACHE_TAG, request, settle, type Result } from "./http";

export type R2Data = {
  bucket: string;
  objects: number;
  bytes: number;
  /** True when the bucket has more objects than we counted (very large buckets). */
  capped: boolean;
  newest: { key: string; at: string } | null;
  /** Public access check: loads the newest file through the public URL. */
  publicCheck: { url: string; ok: boolean; status: number | null; ms: number } | null;
  dashboardUrl: string | null;
};

const MAX_PAGES = 10; // 10 × 1000 objects

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function getR2(n: number, _version: string): Promise<Result<R2Data>> {
  "use cache";
  cacheLife({ stale: 30, revalidate: 60, expire: 120 });
  cacheTag(CACHE_TAG, `project-${n}`);

  const cfg = getProject(n)?.r2;
  if (!cfg) return { status: "not_configured" };

  return settle(async () => {
    let objects = 0;
    let bytes = 0;
    let newest: R2Data["newest"] = null;
    let token: string | undefined;
    let capped = false;

    for (let page = 0; page < MAX_PAGES; page++) {
      const xml = await listObjects(cfg, token);
      for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const key = decodeXml(tag(m[1], "Key") ?? "");
        const at = tag(m[1], "LastModified") ?? "";
        objects++;
        bytes += Number(tag(m[1], "Size") ?? 0);
        if (!newest || at > newest.at) newest = { key, at };
      }
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? tag(xml, "NextContinuationToken") : undefined;
      if (!token) break;
      if (page === MAX_PAGES - 1) capped = true;
    }

    let publicCheck: R2Data["publicCheck"] = null;
    if (cfg.publicUrl && newest) {
      const url = `${cfg.publicUrl}/${newest.key.split("/").map(encodeURIComponent).join("/")}`;
      const start = Date.now();
      try {
        const res = await fetch(url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(6_000) });
        publicCheck = { url, ok: res.ok, status: res.status, ms: Date.now() - start };
      } catch {
        publicCheck = { url, ok: false, status: null, ms: Date.now() - start };
      }
    }

    const account = new URL(cfg.endpoint).host.split(".")[0];
    return {
      bucket: cfg.bucket,
      objects,
      bytes,
      capped,
      newest,
      publicCheck,
      dashboardUrl: /^[0-9a-f]{32}$/.test(account) ? `https://dash.cloudflare.com/${account}/r2/default/buckets/${cfg.bucket}` : null,
    };
  });
}

const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1];
const decodeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

// ---------- S3 ListObjectsV2 with AWS Signature V4 (R2 is S3-compatible; region "auto") ----------
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const hmac = (key: string | Buffer, s: string) => createHmac("sha256", key).update(s).digest();
const rfc3986 = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());

async function listObjects(cfg: R2Config, continuationToken?: string): Promise<string> {
  const origin = new URL(cfg.endpoint);
  const query: Record<string, string> = { "list-type": "2", "max-keys": "1000" };
  if (continuationToken) query["continuation-token"] = continuationToken;
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${rfc3986(k)}=${rfc3986(query[k])}`)
    .join("&");

  const amzDate = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const payloadHash = sha256("");
  const path = `/${rfc3986(cfg.bucket)}`;
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonical = ["GET", path, canonicalQuery, `host:${origin.host}`, `x-amz-content-sha256:${payloadHash}`, `x-amz-date:${amzDate}`, "", signedHeaders, payloadHash].join(
    "\n",
  );
  const scope = `${day}/auto/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const signingKey = hmac(hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, day), "auto"), "s3"), "aws4_request");
  const signature = createHmac("sha256", signingKey).update(stringToSign).digest("hex");

  const res = await request(`${origin.origin}${path}?${canonicalQuery}`, {
    headers: {
      "x-amz-date": amzDate,
      "x-amz-content-sha256": payloadHash,
      Authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  });
  return res.text();
}
