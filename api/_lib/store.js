// Minimal Redis client over Upstash's REST API (no dependencies).
// Works with the env vars added by Vercel's Upstash Redis integration
// (KV_REST_API_URL / KV_REST_API_TOKEN) or by Upstash directly
// (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN).

const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

export const storeEnabled = () => Boolean(url() && token());

export async function redis(...command) {
  const res = await fetch(url(), {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error || `Storage error (${res.status})`);
  return data.result;
}
