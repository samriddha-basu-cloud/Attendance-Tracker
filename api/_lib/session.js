// Signed session tokens. A token is issued only after the LMS has accepted the
// PRN's password, and proves "this browser signed in as this PRN" without the
// password ever being stored.

import { createHmac, timingSafeEqual } from "node:crypto";

const TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

// SESSION_SECRET is preferred; the Redis token is a usable fallback because it
// is already a private secret in the project's environment.
const secret = () =>
  process.env.SESSION_SECRET || process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

export const sessionsEnabled = () => secret().length >= 16;

const b64 = (buf) => Buffer.from(buf).toString("base64url");
const mac = (data) => createHmac("sha256", secret()).update(data).digest();

export function signSession(prn) {
  if (!sessionsEnabled()) return null;
  const body = b64(JSON.stringify({ p: String(prn), e: Date.now() + TTL_MS }));
  return `${body}.${b64(mac(body))}`;
}

export function verifySession(token) {
  if (!sessionsEnabled() || typeof token !== "string") return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = mac(body);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const { p, e } = JSON.parse(Buffer.from(body, "base64url").toString());
    if (!p || !e || Date.now() > e) return null;
    return { prn: String(p), expires: e };
  } catch {
    return null;
  }
}

export function sessionFromRequest(req) {
  const h = req.headers?.authorization || req.headers?.Authorization || "";
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? verifySession(m[1].trim()) : null;
}
