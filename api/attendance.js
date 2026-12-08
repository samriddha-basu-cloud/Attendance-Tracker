// Vercel serverless function: signs in to the SIOM LMS (Moodle) with the
// credentials sent in the request body, opens the student attendance report
// and returns every HTML table on that page as plain rows of text.
//
// Credentials are never stored on the server or logged. The body is either
//   { username, password, remember }  - a normal login, or
//   { vault }                          - an automatic refresh using the encrypted
//                                        credentials the browser kept (see _lib/vault.js).
// With remember:true (or a valid vault) the response includes a fresh vault.
// On success it also returns a signed session token for the PRN, which the app
// uses to read and change that PRN's exemptions (see api/exemptions.js).

import { signSession } from "./_lib/session.js";
import { openCredentials, sealCredentials } from "./_lib/vault.js";

const BASE = "https://lms.siom.in";
const LOGIN_URL = `${BASE}/login/index.php`;
const REPORT_URL = `${BASE}/attendance-report/Student-Attendance/index.php`;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

class CookieJar {
  constructor() {
    this.map = new Map();
  }
  absorb(res) {
    const list =
      typeof res.headers.getSetCookie === "function"
        ? res.headers.getSetCookie()
        : (res.headers.get("set-cookie") || "").split(/,(?=\s*[^;,=\s]+=)/);
    for (const raw of list) {
      if (!raw) continue;
      const pair = raw.split(";")[0];
      const i = pair.indexOf("=");
      if (i < 1) continue;
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1).trim();
      if (!v || v === "deleted") this.map.delete(k);
      else this.map.set(k, v);
    }
  }
  toString() {
    return [...this.map].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function request(url, jar, { method = "GET", body, maxHops = 10 } = {}) {
  let current = url;
  let m = method;
  let b = body;
  for (let hop = 0; hop <= maxHops; hop++) {
    const headers = { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" };
    const cookie = jar.toString();
    if (cookie) headers.Cookie = cookie;
    if (b) headers["Content-Type"] = "application/x-www-form-urlencoded";
    const res = await fetch(current, { method: m, headers, body: b, redirect: "manual" });
    jar.absorb(res);
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      current = new URL(loc, current).toString();
      m = "GET";
      b = undefined;
      continue;
    }
    return { res, url: current, html: await res.text() };
  }
  throw new Error("Too many redirects");
}

const decode = (s) =>
  s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));

const cellText = (html) =>
  decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();

function parseTables(html) {
  const tables = [];
  const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
  let t;
  while ((t = tableRe.exec(html))) {
    const rows = [];
    const rowRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
    let r;
    while ((r = rowRe.exec(t[1]))) {
      const cells = [];
      const cellRe = /<t([hd])\b([^>]*)>([\s\S]*?)<\/t\1>/gi;
      let cm;
      while ((cm = cellRe.exec(r[1]))) {
        const span = /colspan\s*=\s*["']?(\d+)/i.exec(cm[2]);
        const text = cellText(cm[3]);
        cells.push(text);
        for (let k = 1; k < (span ? +span[1] : 1); k++) cells.push("");
      }
      if (cells.some((x) => x)) rows.push(cells);
    }
    if (rows.length) tables.push(rows);
  }
  return tables;
}

const isLoginPage = (url, html) =>
  /\/login\/index\.php/i.test(url) || /name=["']logintoken["']/i.test(html);

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Use POST" });
    return;
  }

  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = {};
    }
  }
  let username = String(body?.username || "").trim();
  let password = String(body?.password || "");
  let remember = body?.remember === true;
  if (body?.vault) {
    const creds = openCredentials(body.vault);
    if (!creds) {
      res.status(401).json({ ok: false, code: "VAULT_INVALID", error: "Saved sign-in expired. Please enter your LMS password again." });
      return;
    }
    ({ username, password } = creds);
    remember = true;
  }
  if (!username || !password) {
    res.status(400).json({ ok: false, error: "Username and password are required." });
    return;
  }

  let session = null; // issued as soon as the LMS accepts the password
  try {
    const jar = new CookieJar();

    // 1. Load the login page to get the session cookie and login token.
    const loginPage = await request(LOGIN_URL, jar);
    const token =
      /name=["']logintoken["'][^>]*value=["']([^"']+)["']/i.exec(loginPage.html)?.[1] ||
      /value=["']([^"']+)["'][^>]*name=["']logintoken["']/i.exec(loginPage.html)?.[1] ||
      "";

    // 2. Submit credentials.
    const form = new URLSearchParams({ anchor: "", logintoken: token, username, password });
    const afterLogin = await request(LOGIN_URL, jar, { method: "POST", body: form.toString() });
    if (isLoginPage(afterLogin.url, afterLogin.html)) {
      const msg = /class=["'][^"']*(?:loginerrors|alert-danger)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|a|span|p)>/i.exec(
        afterLogin.html
      );
      res.status(401).json({
        ok: false,
        code: "LOGIN_FAILED",
        error: msg ? cellText(msg[1]) || "Invalid login, please try again." : "Invalid login, please try again.",
      });
      return;
    }

    session = signSession(username);
    // A refresh keeps the original vault, so its 120-day age limit still counts from the real login.
    const vault = body?.vault ? body.vault : remember ? sealCredentials(username, password) : null;

    // 3. Open the attendance report.
    const report = await request(REPORT_URL, jar);
    if (isLoginPage(report.url, report.html)) {
      res.status(502).json({ ok: false, session, vault, error: "Signed in, but the attendance report asked to log in again." });
      return;
    }

    const tables = parseTables(report.html);
    const title = cellText(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(report.html)?.[1] || "");
    const bodyHtml = /<body[^>]*>([\s\S]*)<\/body>/i.exec(report.html)?.[1] || report.html;
    const text = cellText(bodyHtml).slice(0, 4000);

    res.status(200).json({ ok: true, prn: username, fetchedAt: new Date().toISOString(), title, tables, text, session, vault });
  } catch (err) {
    res.status(502).json({ ok: false, session, error: `Could not reach the LMS: ${err.message}` });
  }
}
