import { BATCHES, POLICY } from "./data.js";

/* ---------------- state ---------------- */

const STORE_KEY = "siom-attendance-v1";
const $ = (id) => document.getElementById(id);

const defaultState = () => ({
  batch: "2025-2027",
  sem: null,
  electives: {}, // "batch:sem" -> [codes]
  records: {}, // "batch:sem:code" -> { attended, held, planned? }
  username: "",
  lastSync: null,
  showProjects: false,
});

let state = load();
let pendingImport = null;

function load() {
  try {
    return { ...defaultState(), ...JSON.parse(localStorage.getItem(STORE_KEY) || "{}") };
  } catch {
    return defaultState();
  }
}
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable: keep working in memory */
  }
}

/* ---------------- helpers ---------------- */

const semKey = () => `${state.batch}:${state.sem}`;
const recKey = (code) => `${semKey()}:${code}`;
const batch = () => BATCHES[state.batch];
const semData = () => batch().semesters[state.sem];

function guessSemester(batchId, now = new Date()) {
  // Semesters 1 & 3 run roughly Jun–Oct, semesters 2 & 4 roughly Nov–May.
  const start = BATCHES[batchId].startYear;
  const months = (now.getFullYear() - start) * 12 + (now.getMonth() - 5); // months since June of start year
  if (months < 0) return 1;
  const year = Math.floor(months / 12); // 0 = first year
  const inYear = months % 12; // 0 = June
  const sem = year * 2 + (inYear < 5 ? 1 : 2);
  return Math.min(4, Math.max(1, sem));
}

function activeCourses() {
  const sd = semData();
  const picked = new Set(state.electives[semKey()] || []);
  const electives = sd.electives.filter((e) => picked.has(e.code)).map((e) => ({ ...e, elective: true }));
  return [...sd.core, ...electives];
}

export function calc(course, rec = {}) {
  const planned = Number(rec.planned) > 0 ? Number(rec.planned) : course.credits * POLICY.sessionsPerCredit;
  const attended = Math.max(0, Number(rec.attended) || 0);
  const held = Math.max(attended, Number(rec.held) || 0);
  const required = Math.ceil((POLICY.minPercent / 100) * planned);
  const maxMiss = planned - required;
  const missed = held - attended;
  const canMiss = maxMiss - missed; // further absences allowed for the whole course
  const remaining = Math.max(0, planned - held);
  const needMore = Math.max(0, required - attended); // of the remaining classes
  const pct = held ? (attended / held) * 100 : null;
  // Relative to classes held so far:
  const catchUp = Math.max(0, 3 * held - 4 * attended); // consecutive presents to get back to 75%
  const buffer = Math.max(0, Math.floor((4 * attended - 3 * held) / 3)); // absences now while staying >= 75%
  let status;
  if (!held) status = "idle";
  else if (canMiss < 0 || needMore > remaining) status = "lost";
  else if (canMiss === 0) status = "critical";
  else if (canMiss <= 2) status = "warn";
  else status = "safe";
  return { planned, attended, held, required, maxMiss, missed, canMiss, remaining, needMore, pct, catchUp, buffer, status };
}

const classes = (n) => `${n} class${n === 1 ? "" : "es"}`;
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

/* ---------------- rendering ---------------- */

function renderPickers() {
  const b = $("batch");
  b.innerHTML = Object.entries(BATCHES)
    .map(([id, v]) => `<option value="${id}" ${id === state.batch ? "selected" : ""}>${v.label}</option>`)
    .join("");
  const s = $("sem");
  s.innerHTML = [1, 2, 3, 4]
    .map((n) => `<option value="${n}" ${n === state.sem ? "selected" : ""}>Semester ${n}</option>`)
    .join("");
}

function verdict(r) {
  if (r.status === "idle") return { text: `Needs ${r.required} of ${r.planned} classes. Enter your numbers below.`, cls: "idle" };
  if (r.status === "lost")
    return {
      text: `Below the limit: you've missed ${r.missed}, the maximum is ${r.maxMiss}. Even attending every remaining class you can't reach ${r.required}/${r.planned}. Speak to the programme office.`,
      cls: "lost",
    };
  if (r.status === "critical") return { text: `Don't miss any more classes. You must attend all ${classes(r.remaining)} left.`, cls: "critical" };
  return {
    text: `You can miss ${classes(r.canMiss)} more. Attend at least ${r.needMore} of the ${classes(r.remaining)} left.`,
    cls: r.status,
  };
}

function bar(r) {
  const P = Math.max(r.planned, r.held) || 1;
  const a = (r.attended / P) * 100;
  const m = (r.missed / P) * 100;
  const req = (r.required / P) * 100;
  return `<div class="bar" role="img" aria-label="${r.attended} attended, ${r.missed} missed, ${r.remaining} remaining of ${r.planned}">
    <span class="seg att" style="width:${a}%"></span>
    <span class="seg rem" style="width:${Math.max(0, 100 - a - m)}%"></span>
    <span class="seg miss" style="width:${m}%"></span>
    <span class="mark" style="left:${req}%"><i>${r.required}</i></span>
  </div>`;
}

function renderSubjects() {
  const list = activeCourses().filter((c) => state.showProjects || (c.track && c.credits > 0));
  const host = $("subjects");
  if (!list.length) {
    host.innerHTML = `<p class="muted">No subjects for this semester yet.</p>`;
    return;
  }
  host.innerHTML = list
    .map((c) => {
      const rec = state.records[recKey(c.code)] || {};
      if (!c.track) {
        return `<article class="subj noclass"><div class="subj-head"><div><h3>${esc(c.name)}</h3>
          <p class="meta">${c.code} · ${c.credits} credit${c.credits === 1 ? "" : "s"}${c.elective ? " · elective" : ""}</p></div>
          <span class="pill">No lectures</span></div>
          <p class="muted small">Project / internship / non-credit component — attendance isn't counted in classes.</p></article>`;
      }
      const r = calc(c, rec);
      const v = verdict(r);
      return `<article class="subj s-${r.status}" data-code="${c.code}">
        <div class="subj-head">
          <div>
            <h3>${esc(c.name)}</h3>
            <p class="meta">${c.code} · ${c.credits} credit${c.credits === 1 ? "" : "s"} · ${r.planned} classes${c.elective ? " · elective" : ""}</p>
          </div>
          <div class="pct ${r.status}">${r.pct == null ? "—" : `${Math.round(r.pct)}%`}</div>
        </div>
        ${bar(r)}
        <p class="verdict ${v.cls}">${v.text}</p>
        ${
          r.held && r.pct < POLICY.minPercent && r.status !== "lost"
            ? `<p class="hint small">Right now you're under 75% of classes held. Attend the next ${classes(r.catchUp)} in a row to get back above it.</p>`
            : ""
        }
        <div class="nums">
          <label>Attended<input type="number" min="0" inputmode="numeric" data-field="attended" value="${rec.attended ?? ""}" placeholder="0" /></label>
          <label>Held so far<input type="number" min="0" inputmode="numeric" data-field="held" value="${rec.held ?? ""}" placeholder="0" /></label>
          <label>Planned<input type="number" min="1" inputmode="numeric" data-field="planned" value="${rec.planned ?? ""}" placeholder="${c.credits * POLICY.sessionsPerCredit}" /></label>
        </div>
        <div class="quick">
          <button class="btn sm ok" data-act="present" type="button">+ Present</button>
          <button class="btn sm bad" data-act="absent" type="button">+ Absent</button>
          <button class="btn sm ghost" data-act="undo" type="button" title="Remove the last class logged">Undo</button>
        </div>
        <p class="tally small muted">Missed ${r.missed} of ${r.maxMiss} allowed · ${r.remaining} left</p>
      </article>`;
    })
    .join("");
}

function renderSummary() {
  const list = activeCourses().filter((c) => c.track && c.credits > 0);
  let att = 0,
    held = 0;
  const counts = { safe: 0, warn: 0, critical: 0, lost: 0, idle: 0 };
  let tightest = null;
  for (const c of list) {
    const r = calc(c, state.records[recKey(c.code)]);
    att += r.attended;
    held += r.held;
    counts[r.status]++;
    if (r.held && (tightest == null || r.canMiss < tightest.r.canMiss)) tightest = { c, r };
  }
  const credits = activeCourses().reduce((s, c) => s + c.credits, 0);
  const sd = semData();
  const pickedElectiveCredits = (state.electives[semKey()] || [])
    .map((code) => sd.electives.find((e) => e.code === code)?.credits || 0)
    .reduce((a, b) => a + b, 0);
  const elecNote =
    sd.electiveCredits && pickedElectiveCredits < sd.electiveCredits
      ? `<p class="note small">Pick your electives below (${pickedElectiveCredits}/${sd.electiveCredits} credits chosen).</p>`
      : "";
  const overall = held ? Math.round((att / held) * 100) : null;
  $("summary").innerHTML = `
    <div class="stat big ${overall == null ? "" : overall >= 75 ? "safe" : "lost"}">
      <span class="k">Overall</span><span class="v">${overall == null ? "—" : overall + "%"}</span>
      <span class="s">${att}/${held} classes · Sem ${state.sem} · ${credits} credits</span>
    </div>
    <div class="stat"><span class="k">Safe</span><span class="v safe">${counts.safe}</span></div>
    <div class="stat"><span class="k">Close</span><span class="v warn">${counts.warn + counts.critical}</span></div>
    <div class="stat"><span class="k">Short</span><span class="v lost">${counts.lost}</span></div>
    ${
      tightest
        ? `<p class="tight small">Tightest: <b>${esc(tightest.c.name)}</b> — ${
            tightest.r.canMiss < 0 ? "already over the absence limit" : tightest.r.canMiss === 0 ? "can't miss any more classes" : `can miss ${classes(tightest.r.canMiss)} more`
          }.</p>`
        : ""
    }
    ${elecNote}`;
}

function renderElectives() {
  const sd = semData();
  const card = $("electivesCard");
  if (!sd.electives.length) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  const picked = new Set(state.electives[semKey()] || []);
  card.innerHTML = `<h2>Electives</h2>
    <p class="muted small">Choose the electives you're taking this semester (${sd.electiveCredits} credits required).</p>
    <div class="chips">${sd.electives
      .map(
        (e) => `<label class="chip ${picked.has(e.code) ? "on" : ""}"><input type="checkbox" data-elective="${e.code}" ${
          picked.has(e.code) ? "checked" : ""
        } /> ${esc(e.name)} <small>${e.credits}cr</small></label>`
      )
      .join("")}</div>`;
}

function renderSyncMeta() {
  $("username").value = state.username || "";
  $("lastSync").textContent = state.lastSync ? `Last synced ${new Date(state.lastSync).toLocaleString()}` : "";
  $("showProjects").checked = !!state.showProjects;
}

function render() {
  renderPickers();
  renderSummary();
  renderSubjects();
  renderElectives();
  renderSyncMeta();
  renderImport();
}

function showMsg(text, kind = "info") {
  const el = $("syncMsg");
  el.hidden = !text;
  el.className = `msg ${kind}`;
  el.innerHTML = text;
}

/* ---------------- editing ---------------- */

function updateRecord(code, patch) {
  const k = recKey(code);
  const rec = { ...(state.records[k] || {}) };
  Object.assign(rec, patch);
  for (const f of ["attended", "held", "planned"]) if (rec[f] === "" || rec[f] == null || Number.isNaN(rec[f])) delete rec[f];
  if (rec.held != null && rec.attended != null && rec.attended > rec.held) rec.held = rec.attended;
  state.records[k] = rec;
  save();
}

$("subjects").addEventListener("change", (e) => {
  const input = e.target.closest("input[data-field]");
  if (!input) return;
  const code = input.closest(".subj").dataset.code;
  const val = input.value === "" ? "" : Math.max(0, parseInt(input.value, 10));
  updateRecord(code, { [input.dataset.field]: val });
  renderSummary();
  renderSubjects();
});

$("subjects").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const code = btn.closest(".subj").dataset.code;
  const rec = state.records[recKey(code)] || {};
  const a = Number(rec.attended) || 0;
  const h = Math.max(a, Number(rec.held) || 0);
  const log = [...(rec.log || [])];
  if (btn.dataset.act === "present") {
    updateRecord(code, { attended: a + 1, held: h + 1, log: [...log, "P"].slice(-50) });
  } else if (btn.dataset.act === "absent") {
    updateRecord(code, { attended: a, held: h + 1, log: [...log, "A"].slice(-50) });
  } else if (btn.dataset.act === "undo") {
    const last = log.pop();
    if (!last) return;
    updateRecord(code, { attended: last === "P" ? Math.max(0, a - 1) : a, held: Math.max(0, h - 1), log });
  }
  renderSummary();
  renderSubjects();
});

$("electivesCard").addEventListener("change", (e) => {
  const cb = e.target.closest("input[data-elective]");
  if (!cb) return;
  const set = new Set(state.electives[semKey()] || []);
  cb.checked ? set.add(cb.dataset.elective) : set.delete(cb.dataset.elective);
  state.electives[semKey()] = [...set];
  save();
  render();
});

$("batch").addEventListener("change", (e) => {
  state.batch = e.target.value;
  state.sem = guessSemester(state.batch);
  save();
  render();
});
$("sem").addEventListener("change", (e) => {
  state.sem = Number(e.target.value);
  save();
  render();
});
$("showProjects").addEventListener("change", (e) => {
  state.showProjects = e.target.checked;
  save();
  renderSubjects();
});

/* ---------------- importing from the LMS ---------------- */

const STOP = new Set(["and", "of", "in", "the", "with", "using", "for", "to", "a", "an", "management"]);
const norm = (s) =>
  String(s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const tokens = (s) => {
  const all = norm(s).split(" ").filter(Boolean);
  const kept = all.filter((t) => !STOP.has(t));
  return new Set(kept.length ? kept : all);
};
function similarity(a, b) {
  const A = tokens(a),
    B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  let score = (2 * inter) / (A.size + B.size);
  const na = norm(a).replace(/ /g, ""),
    nb = norm(b).replace(/ /g, "");
  if (na && nb && (na.includes(nb) || nb.includes(na))) score = Math.max(score, 0.9);
  return score;
}

function allBatchCourses(batchId) {
  const out = [];
  for (const [sem, sd] of Object.entries(BATCHES[batchId].semesters)) {
    for (const c of sd.core) out.push({ ...c, sem: +sem, elective: false });
    for (const c of sd.electives) out.push({ ...c, sem: +sem, elective: true });
  }
  return out.filter((c) => c.track && c.credits > 0);
}

function matchCourse(label, batchId, preferSem) {
  const text = String(label || "");
  const upper = text.toUpperCase();
  const courses = allBatchCourses(batchId);
  // Exact course-code hit first (e.g. "T2186" or "TM2158")
  const codeHits = courses.filter((c) => new RegExp(`\\b${c.code}\\b`).test(upper));
  if (codeHits.length) return codeHits.find((c) => c.sem === preferSem) || codeHits[0];
  let best = null;
  for (const c of courses) {
    let s = similarity(text, c.name);
    if (c.sem === preferSem) s += 0.02;
    if (!best || s > best.s) best = { c, s };
  }
  return best && best.s >= 0.5 ? best.c : null;
}

const toNum = (s) => {
  const m = /-?\d+(\.\d+)?/.exec(String(s ?? "").replace(/,/g, ""));
  return m ? Number(m[0]) : null;
};
const isNumeric = (s) => /^\s*-?\d+(\.\d+)?\s*%?\s*$/.test(String(s ?? ""));

function analyseTable(rows) {
  // Header = first row that is mostly non-numeric text.
  let hi = rows.findIndex((r) => r.filter((x) => x && !isNumeric(x)).length >= Math.max(2, r.length * 0.6));
  if (hi < 0) hi = -1;
  const header = hi >= 0 ? rows[hi] : rows[0].map((_, i) => `Column ${i + 1}`);
  const data = rows.slice(hi + 1).filter((r) => r.some((x) => x));
  const width = Math.max(header.length, ...data.map((r) => r.length));
  const H = Array.from({ length: width }, (_, i) => (header[i] || `Column ${i + 1}`).trim());
  const find = (re, not) => H.findIndex((h) => re.test(h) && !(not && not.test(h)));

  const numericShare = (i) => data.filter((r) => isNumeric(r[i])).length / (data.length || 1);
  let subject = find(/subject|course|paper|module/i, /code|id|no\.?$/i);
  if (subject < 0) {
    let bestLen = 0;
    H.forEach((_, i) => {
      const avg = data.reduce((s, r) => s + String(r[i] || "").length, 0) / (data.length || 1);
      if (numericShare(i) < 0.5 && avg > bestLen) {
        bestLen = avg;
        subject = i;
      }
    });
  }
  const attended = find(/attend|present/i, /%|percent|total/i);
  const absent = find(/absent|missed/i, /%|percent/i);
  const held = find(/total|conduct|held|deliver|session|lecture|class/i, /attend|present|absent|%|percent/i);
  const percent = find(/%|percent/i);
  return { header: H, data, cols: { subject, attended, held, absent, percent } };
}

function scoreTable(rows) {
  const { header, data, cols } = analyseTable(rows);
  let s = data.length;
  if (cols.attended >= 0) s += 20;
  if (cols.held >= 0 || cols.absent >= 0 || cols.percent >= 0) s += 10;
  if (/subject|course/i.test(header.join(" "))) s += 10;
  return s;
}

function buildImport(tables, source) {
  const usable = tables.filter((t) => t.length >= 2);
  if (!usable.length) return null;
  const ranked = usable.map((t, i) => ({ i, s: scoreTable(t) })).sort((a, b) => b.s - a.s);
  const tableIndex = ranked[0].i;
  const a = analyseTable(usable[tableIndex]);
  return { source, tables: usable, tableIndex, ...a, overrides: {} };
}

function importRows(imp) {
  const { data, cols } = imp;
  const preferSem = state.sem;
  return data
    .map((r, idx) => {
      const label = cols.subject >= 0 ? r[cols.subject] : r.join(" ");
      if (!label || /^total$/i.test(String(label).trim())) return null;
      let attended = cols.attended >= 0 ? toNum(r[cols.attended]) : null;
      let held = cols.held >= 0 ? toNum(r[cols.held]) : null;
      const absent = cols.absent >= 0 ? toNum(r[cols.absent]) : null;
      const pct = cols.percent >= 0 ? toNum(r[cols.percent]) : null;
      if (held == null && attended != null && absent != null) held = attended + absent;
      if (attended == null && held != null && absent != null) attended = held - absent;
      if (held == null && attended != null && pct) held = Math.round((attended * 100) / pct);
      const override = imp.overrides[idx];
      const course = override === "" ? null : override ? allBatchCourses(state.batch).find((c) => `${c.sem}:${c.code}` === override) : matchCourse(r.join(" "), state.batch, preferSem);
      return { idx, label, attended, held, course };
    })
    .filter(Boolean);
}

function renderImport() {
  const panel = $("importPanel");
  const imp = pendingImport;
  if (!imp) {
    panel.hidden = true;
    panel.innerHTML = "";
    return;
  }
  panel.hidden = false;
  const opts = (sel) =>
    `<option value="-1">—</option>` +
    imp.header.map((h, i) => `<option value="${i}" ${i === sel ? "selected" : ""}>${esc(h)}</option>`).join("");
  const rows = importRows(imp);
  const courses = allBatchCourses(state.batch);
  const courseOpts = (row) =>
    `<option value="">Ignore this row</option>` +
    courses
      .map((c) => {
        const v = `${c.sem}:${c.code}`;
        const sel = row.course && `${row.course.sem}:${row.course.code}` === v;
        return `<option value="${v}" ${sel ? "selected" : ""}>S${c.sem} · ${esc(c.name)}</option>`;
      })
      .join("");
  const matched = rows.filter((r) => r.course && r.attended != null && r.held != null).length;
  panel.innerHTML = `
    <div class="sync-head"><h2>Review import</h2><button class="btn sm ghost" id="impCancel" type="button">Cancel</button></div>
    <p class="muted small">Found ${imp.tables.length} table${imp.tables.length === 1 ? "" : "s"} from ${esc(imp.source)}. Check which columns hold what, and fix any subject that was matched wrongly.</p>
    ${
      imp.tables.length > 1
        ? `<label class="field">Table <select id="impTable">${imp.tables
            .map((t, i) => `<option value="${i}" ${i === imp.tableIndex ? "selected" : ""}>Table ${i + 1} (${t.length} rows) — ${esc(t[0].slice(0, 3).join(" · "))}</option>`)
            .join("")}</select></label>`
        : ""
    }
    <div class="colmap">
      <label class="field">Subject column<select data-col="subject">${opts(imp.cols.subject)}</select></label>
      <label class="field">Attended / present<select data-col="attended">${opts(imp.cols.attended)}</select></label>
      <label class="field">Classes held / total<select data-col="held">${opts(imp.cols.held)}</select></label>
      <label class="field">Absent (optional)<select data-col="absent">${opts(imp.cols.absent)}</select></label>
      <label class="field">Percent (optional)<select data-col="percent">${opts(imp.cols.percent)}</select></label>
    </div>
    <div class="imp-rows">${rows
      .map(
        (r) => `<div class="imp-row ${r.course ? "" : "unmatched"}">
          <div class="imp-label">${esc(r.label)}<span class="small muted"> ${r.attended ?? "?"}/${r.held ?? "?"}</span></div>
          <select data-row="${r.idx}">${courseOpts(r)}</select>
        </div>`
      )
      .join("")}</div>
    <button class="btn primary" id="impApply" type="button" ${matched ? "" : "disabled"}>Apply ${matched} subject${matched === 1 ? "" : "s"}</button>`;
}

$("importPanel").addEventListener("change", (e) => {
  const imp = pendingImport;
  if (!imp) return;
  if (e.target.id === "impTable") {
    const i = Number(e.target.value);
    pendingImport = { ...imp, tableIndex: i, ...analyseTable(imp.tables[i]), overrides: {} };
  } else if (e.target.dataset.col) {
    imp.cols[e.target.dataset.col] = Number(e.target.value);
  } else if (e.target.dataset.row) {
    imp.overrides[e.target.dataset.row] = e.target.value;
  }
  renderImport();
});

$("importPanel").addEventListener("click", (e) => {
  if (e.target.id === "impCancel") {
    pendingImport = null;
    renderImport();
  } else if (e.target.id === "impApply") {
    applyImport();
  }
});

function applyImport() {
  const rows = importRows(pendingImport).filter((r) => r.course && r.attended != null && r.held != null);
  if (!rows.length) return;
  // Switch to the semester most of the imported subjects belong to.
  const votes = {};
  rows.forEach((r) => (votes[r.course.sem] = (votes[r.course.sem] || 0) + 1));
  const topSem = Number(Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0]);
  for (const r of rows) {
    const key = `${state.batch}:${r.course.sem}:${r.course.code}`;
    const prev = state.records[key] || {};
    state.records[key] = { ...prev, attended: r.attended, held: Math.max(r.attended, r.held), log: [] };
    if (r.course.elective) {
      const ek = `${state.batch}:${r.course.sem}`;
      const set = new Set(state.electives[ek] || []);
      set.add(r.course.code);
      state.electives[ek] = [...set];
    }
  }
  state.sem = topSem;
  state.lastSync = new Date().toISOString();
  pendingImport = null;
  save();
  render();
  showMsg(`Updated ${rows.length} subject${rows.length === 1 ? "" : "s"} for semester ${topSem}.`, "ok");
}

$("syncForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("username").value.trim();
  const password = $("password").value;
  state.username = username;
  save();
  const btn = $("syncBtn");
  btn.disabled = true;
  btn.textContent = "Fetching…";
  showMsg("Signing in to the LMS…");
  try {
    const res = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({ ok: false, error: `Server error (${res.status})` }));
    if (!data.ok) throw new Error(data.error || "Something went wrong.");
    $("password").value = "";
    const imp = buildImport(data.tables || [], "the LMS attendance report");
    if (!imp) {
      showMsg(
        `Signed in, but no attendance table was found on the report page. Try the paste option instead.<details><summary>Page text</summary><pre>${esc(
          data.text || ""
        )}</pre></details>`,
        "warn"
      );
      return;
    }
    pendingImport = imp;
    showMsg("");
    renderImport();
    $("importPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    showMsg(esc(err.message), "err");
  } finally {
    btn.disabled = false;
    btn.textContent = "Fetch attendance";
  }
});

function parsePasted(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
  const split = (l) => (l.includes("\t") ? l.split("\t") : l.includes("|") ? l.split("|") : l.split(/\s{2,}/)).map((x) => x.trim());
  let rows = lines.map(split);
  // Lines with a single cell (e.g. copied with spaces): split off trailing numbers.
  if (rows.every((r) => r.length <= 1)) {
    rows = lines.map((l) => {
      const m = /^(.*?)((?:\s+-?\d+(?:\.\d+)?%?)+)\s*$/.exec(l);
      return m ? [m[1].trim(), ...m[2].trim().split(/\s+/)] : [l.trim()];
    });
  }
  return [rows.filter((r) => r.some((x) => x))];
}

$("pasteBtn").addEventListener("click", () => {
  const text = $("pasteBox").value;
  if (!text.trim()) return showMsg("Paste the table first.", "warn");
  const imp = buildImport(parsePasted(text), "your pasted table");
  if (!imp) return showMsg("Couldn't find rows in that text.", "warn");
  pendingImport = imp;
  showMsg("");
  renderImport();
  $("importPanel").scrollIntoView({ behavior: "smooth", block: "start" });
});

/* ---------------- start ---------------- */

if (!BATCHES[state.batch]) state.batch = "2025-2027";
if (!state.sem) state.sem = guessSemester(state.batch);
save();
render();
