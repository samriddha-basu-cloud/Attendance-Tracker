// "Keep me signed in" vault.
//
// When a student opts in, the server encrypts their PRN + LMS password with
// AES-256-GCM and hands the ciphertext back to their browser. The browser keeps
// it and sends it back for automatic refreshes. Only this server (which holds the
// key) can decrypt it; nothing is stored server-side.

import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const MAX_AGE_MS = 120 * 24 * 60 * 60 * 1000; // re-enter the password at least every 120 days

const secret = () =>
  process.env.SESSION_SECRET || process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

export const vaultEnabled = () => secret().length >= 16;

const key = () => Buffer.from(hkdfSync("sha256", secret(), "siom-attendance", "lms-vault-v1", 32));

export function sealCredentials(username, password) {
  if (!vaultEnabled()) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const plain = Buffer.from(JSON.stringify({ u: String(username), p: String(password), t: Date.now() }));
  const ct = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), ct.toString("base64url"), tag.toString("base64url")].join(".");
}

// Returns { username, password } or null if the vault is invalid, tampered with or too old.
export function openCredentials(vault) {
  if (!vaultEnabled() || typeof vault !== "string") return null;
  const [v, iv, ct, tag] = vault.split(".");
  if (v !== "v1" || !iv || !ct || !tag) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const plain = Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]);
    const { u, p, t } = JSON.parse(plain.toString());
    if (!u || !p || !t || Date.now() - t > MAX_AGE_MS) return null;
    return { username: u, password: p };
  } catch {
    return null;
  }
}
