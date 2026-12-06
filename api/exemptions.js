// Exemptions stored per PRN.
//
//   GET    /api/exemptions            -> list
//   POST   /api/exemptions            -> create   (JSON body)
//   PUT    /api/exemptions?id=ID      -> update   (JSON body)
//   DELETE /api/exemptions?id=ID      -> delete
//
// Every call needs "Authorization: Bearer <token>", where the token comes from
// a successful LMS sign-in (/api/attendance). A PRN can only see and change its
// own exemptions.

import { randomUUID } from "node:crypto";
import { sessionFromRequest, sessionsEnabled } from "./_lib/session.js";
import { redis, storeEnabled } from "./_lib/store.js";

const SESSIONS = [
  "09:30 am to 11:00 am",
  "11:00 am to 11:15 am",
  "11:15 am to 12:45 pm",
  "12:45 pm to 01:15 pm",
  "01:15 pm to 02:45 pm",
  "03:00 pm to 04:30 pm",
  "04:30 pm to 04:45 pm",
  "04:45 pm to 06:15 pm",
  "06:15 pm to 07:00 pm",
  "07:00 pm to 08:30 pm",
];
const MAX_PER_PRN = 300;
const key = (prn) => `siom:exemptions:${prn}`;

function parseBody(req) {
  let b = req.body;
  if (typeof b === "string") {
    try {
      b = JSON.parse(b);
    } catch {
      b = null;
    }
  }
  return b && typeof b === "object" ? b : {};
}

// Returns [cleanItem, errorMessage]
function validate(input) {
  const sem = Number(input.sem);
  const code = String(input.code || "").trim().toUpperCase();
  const date = String(input.date || "").trim();
  const session = String(input.session || "").trim();
  const purpose = String(input.purpose || "").trim().slice(0, 60);
  const details = String(input.details || "").trim().slice(0, 120);
  if (![1, 2, 3, 4].includes(sem)) return [null, "Semester must be 1 to 4."];
  if (!/^[A-Z]{1,4}\d{3,5}$/.test(code)) return [null, "Unknown subject code."];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) return [null, "Date must be YYYY-MM-DD."];
  if (!SESSIONS.includes(session)) return [null, "Pick one of the listed session timings."];
  if (!purpose) return [null, "Purpose is required."];
  return [{ sem, code, date, session, purpose, details }, null];
}

const sameSlot = (a, b) => a.sem === b.sem && a.code === b.code && a.date === b.date && a.session === b.session;

async function listAll(prn) {
  const flat = (await redis("HGETALL", key(prn))) || [];
  const items = [];
  for (let i = 0; i < flat.length; i += 2) {
    try {
      items.push(JSON.parse(flat[i + 1]));
    } catch {
      /* skip a corrupt entry */
    }
  }
  return items.sort((a, b) => (a.date + a.session).localeCompare(b.date + b.session));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (!storeEnabled() || !sessionsEnabled()) {
    res.status(503).json({ ok: false, code: "NO_STORAGE", error: "Online storage isn't set up on this deployment yet." });
    return;
  }
  const session = sessionFromRequest(req);
  if (!session) {
    res.status(401).json({ ok: false, code: "NO_SESSION", error: "Please log in with your LMS password again." });
    return;
  }
  const { prn } = session;
  const id = typeof req.query?.id === "string" ? req.query.id : new URL(req.url, "http://x").searchParams.get("id");

  try {
    if (req.method === "GET") {
      res.status(200).json({ ok: true, prn, items: await listAll(prn) });
      return;
    }

    if (req.method === "POST") {
      const [item, err] = validate(parseBody(req));
      if (err) return void res.status(400).json({ ok: false, error: err });
      const all = await listAll(prn);
      if (all.length >= MAX_PER_PRN) return void res.status(400).json({ ok: false, error: `Limit of ${MAX_PER_PRN} exemptions reached.` });
      const dupe = all.find((x) => sameSlot(x, item));
      if (dupe) return void res.status(200).json({ ok: true, item: dupe, duplicate: true });
      const now = new Date().toISOString();
      const full = { id: randomUUID().replace(/-/g, "").slice(0, 16), ...item, added: now, updated: now };
      await redis("HSET", key(prn), full.id, JSON.stringify(full));
      res.status(201).json({ ok: true, item: full });
      return;
    }

    if (req.method === "PUT") {
      if (!id) return void res.status(400).json({ ok: false, error: "Missing id." });
      const raw = await redis("HGET", key(prn), id);
      if (!raw) return void res.status(404).json({ ok: false, error: "That exemption no longer exists." });
      const [item, err] = validate(parseBody(req));
      if (err) return void res.status(400).json({ ok: false, error: err });
      const all = await listAll(prn);
      if (all.some((x) => x.id !== id && sameSlot(x, item)))
        return void res.status(409).json({ ok: false, error: "Another exemption already uses that subject, date and session." });
      const prev = JSON.parse(raw);
      const full = { ...prev, ...item, id, updated: new Date().toISOString() };
      await redis("HSET", key(prn), id, JSON.stringify(full));
      res.status(200).json({ ok: true, item: full });
      return;
    }

    if (req.method === "DELETE") {
      if (!id) return void res.status(400).json({ ok: false, error: "Missing id." });
      await redis("HDEL", key(prn), id);
      res.status(200).json({ ok: true, id });
      return;
    }

    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    res.status(405).json({ ok: false, error: "Method not allowed." });
  } catch (e) {
    res.status(502).json({ ok: false, error: `Storage problem: ${e.message}` });
  }
}
