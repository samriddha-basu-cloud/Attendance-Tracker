import { BATCHES, POLICY } from "./data.js";

/* =========================================================
   Storage: one profile per PRN. The password is never stored.
   ========================================================= */

const STORE_KEY = "siom-attendance-v2";
const $ = (id) => document.getElementById(id);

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

const PURPOSES = [
  "Institute event / committee duty",
  "Club activity",
  "Competition / case study",
  "Placement / internship process",
  "Conference / seminar",
  "Sports event",
  "Medical",
  "Other",
];

function loadStore() {
  let s = {};
  try {
    s = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
  } catch {
    s = {};
  }
  return { theme: "light", current: null, profiles: {}, ...s };
}
let store = loadStore();
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable: keep working in memory */
  }
}

const newProfile = (batch, sem) => ({
  batch,
  sem,
  electives: {}, // "sem" -> [codes]
  records: {}, // "sem:code" -> { attended, held, planned, log }
  exemptions: [], // { id, sem, code, date, session, purpose, details, added }
  lastSync: null,
});

const prof = () => store.profiles[store.current];
let pendingImport = null;
let bannerHidden = false;

/* =========================================================
   Helpers
   ========================================================= */

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const classes = (n) => `${n} class${n === 1 ? "" : "es"}`;
const batchOf = (p = prof()) => BATCHES[p.batch];
const semData = (p = prof()) => batchOf(p).semesters[p.sem];
const recKey = (code, p = prof()) => `${p.sem}:${code}`;
const fmtDate = (iso) => {
  const d = new Date(iso + "T00:00:00");
  return isNaN(d) ? iso : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

function guessSemester(batchId, now = new Date()) {
  // Semesters 1 & 3 run roughly Jun–Oct, 2 & 4 roughly Nov–May.
  const start = BATCHES[batchId].startYear;
  const months = (now.getFullYear() - start) * 12 + (now.getMonth() - 5);
  if (months < 0) return 1;
  const sem = Math.floor(months / 12) * 2 + (months % 12 < 5 ? 1 : 2);
  return Math.min(4, Math.max(1, sem));
}
const batchFromPrn = (prn) => (/^26/.test(prn) ? "2026-2028" : /^25/.test(prn) ? "2025-2027" : null);

function activeCourses(p = prof()) {
  const sd = semData(p);
  const picked = new Set(p.electives[p.sem] || []);
  return [...sd.core, ...sd.electives.filter((e) => picked.has(e.code)).map((e) => ({ ...e, elective: true }))];
}
const trackable = (p = prof()) => activeCourses(p).filter((c) => c.track && c.credits > 0);

export function calc(course, rec = {}, exempt = 0) {
  const planned = Number(rec.planned) > 0 ? Number(rec.planned) : course.credits * POLICY.sessionsPerCredit;
  const rawAtt = Math.max(0, Number(rec.attended) || 0);
  const held = Math.max(rawAtt, Number(rec.held) || 0);
  const used = Math.min(exempt, held - rawAtt); // an exemption can only cancel a recorded absence
  const attended = rawAtt + used;
  const required = Math.ceil((POLICY.minPercent / 100) * planned);
  const maxMiss = planned - required;
  const missed = held - attended;
  const canMiss = maxMiss - missed;
  const remaining = Math.max(0, planned - held);
  const needMore = Math.max(0, required - attended);
  const pct = held ? (attended / held) * 100 : null;
  const catchUp = Math.max(0, 3 * held - 4 * attended);
  let status;
  if (!held) status = "idle";
  else if (canMiss < 0 || needMore > remaining) status = "lost";
  else if (canMiss === 0) status = "critical";
  else if (canMiss <= 2) status = "warn";
  else status = "safe";
  return { planned, attended, held, required, maxMiss, missed, canMiss, remaining, needMore, pct, catchUp, status, used };
}

const STATUS_LABEL = { idle: "NO DATA", safe: "SAFE", warn: "CAUTION", critical: "NO MORE LEAVES", lost: "SHORT" };
const exemptCount = (code, p = prof()) => p.exemptions.filter((e) => e.sem === p.sem && e.code === code).length;
const pendingForSem = (p = prof()) => p.exemptions.filter((e) => e.sem === p.sem);

/* =========================================================
   Theme
   ========================================================= */

const THEMES = { light: "Retro Light", dark: "Retro Dark", glass: "Glass", neon: "Neon" };
function applyTheme() {
  if (!THEMES[store.theme]) store.theme = "light";
  document.documentElement.dataset.theme = store.theme;
  const label = `Theme: ${THEMES[store.theme]}`;
  $("themeLabelLogin").textContent = label;
  $("themeLabelApp").textContent = label;
  document.querySelectorAll(".theme-select").forEach((sel) => (sel.value = store.theme));
}
document.querySelectorAll(".theme-select").forEach((sel) =>
  sel.addEventListener("change", (e) => {
    store.theme = e.target.value;
    save();
    applyTheme();
  })
);

/* =========================================================
   Login view
   ========================================================= */

function fillSemOptions(sel, value) {
  sel.innerHTML = [1, 2, 3, 4].map((n) => `<option value="${n}" ${n === value ? "selected" : ""}>Semester ${n}</option>`).join("");
}

function renderLogin() {
  $("loginView").hidden = false;
  $("appView").hidden = true;
  const b = $("lBatch");
  if (!b.options.length) {
    b.innerHTML = Object.entries(BATCHES)
      .map(([id, v]) => `<option value="${id}">${v.label.replace("MBA (OM) ", "")}</option>`)
      .join("");
    fillSemOptions($("lSem"), guessSemester(b.value));
  }
  const saved = Object.entries(store.profiles);
  $("savedBox").hidden = !saved.length;
  $("savedList").innerHTML = saved
    .map(
      ([prn, p]) => `<div class="saved-row">
        <span><b>${esc(prn)}</b> &middot; ${esc(p.batch)} &middot; Sem ${p.sem}${p.lastSync ? ` &middot; synced ${new Date(p.lastSync).toLocaleDateString("en-IN")}` : ""}</span>
        <span class="btn-row tight">
          <button class="btn" type="button" data-resume="${esc(prn)}">Continue</button>
          <button class="btn" type="button" data-forget="${esc(prn)}">Forget</button>
        </span>
      </div>`
    )
    .join("");
  $("lPrn").focus();
}

$("lPrn").addEventListener("input", (e) => {
  const prn = e.target.value.trim();
  const existing = store.profiles[prn];
  const batch = existing?.batch || batchFromPrn(prn);
  if (batch && $("lBatch").value !== batch) {
    $("lBatch").value = batch;
    fillSemOptions($("lSem"), existing?.sem || guessSemester(batch));
  } else if (existing) {
    fillSemOptions($("lSem"), existing.sem);
  }
});
$("lBatch").addEventListener("change", (e) => fillSemOptions($("lSem"), guessSemester(e.target.value)));

$("savedList").addEventListener("click", (e) => {
  const r = e.target.closest("[data-resume]");
  const f = e.target.closest("[data-forget]");
  if (r) {
    store.current = r.dataset.resume;
    save();
    startApp();
  } else if (f) {
    if (!confirm(`Remove all saved data for ${f.dataset.forget} from this device?`)) return;
    delete store.profiles[f.dataset.forget];
    save();
    renderLogin();
  }
});

function signIn() {
  const prn = $("lPrn").value.trim();
  if (!/^\d{6,15}$/.test(prn)) {
    loginMsg("Enter your PRN (numbers only).", "err");
    return null;
  }
  const batch = $("lBatch").value;
  const sem = Number($("lSem").value);
  if (!store.profiles[prn]) store.profiles[prn] = newProfile(batch, sem);
  const p = store.profiles[prn];
  p.batch = batch;
  p.sem = sem;
  store.current = prn;
  save();
  return prn;
}
function loginMsg(text, kind = "info") {
  const el = $("loginMsg");
  el.hidden = !text;
  el.className = `msg ${kind}`;
  el.innerHTML = text;
}

$("offlineBtn").addEventListener("click", () => {
  if (!signIn()) return;
  $("lPass").value = "";
  startApp();
});

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pass = $("lPass").value;
  if (!pass) {
    loginMsg("Type your LMS password to fetch attendance, or choose <b>Continue Without Fetching</b>.", "warn");
    return;
  }
  const prn = signIn();
  if (!prn) return;
  const btn = $("loginBtn");
  btn.disabled = true;
  btn.textContent = "Connecting to LMS...";
  loginMsg("Signing in to lms.siom.in, please wait...");
  const result = await fetchLms(prn, pass);
  $("lPass").value = "";
  btn.disabled = false;
  btn.innerHTML = "Log In &amp; Fetch Attendance";
  loginMsg("");
  startApp();
  handleFetchResult(result);
});

/* =========================================================
   App view
   ========================================================= */

function startApp() {
  if (!prof()) return renderLogin();
  pendingImport = null;
  bannerHidden = sessionStorage.getItem(`banner-${store.current}`) === "1";
  editingId = null;
  cloudState = "local";
  cloudNote = "";
  $("loginView").hidden = true;
  $("appView").hidden = false;
  render();
  window.scrollTo(0, 0);
  if (prof().session) cloudPull();
}

function render() {
  const p = prof();
  $("tbPrn").textContent = `PRN ${store.current}`;
  $("tbBatch").textContent = batchOf(p).label;
  fillSemOptions($("semSel"), p.sem);
  $("sbSync").textContent = p.lastSync ? `Last fetched from LMS: ${new Date(p.lastSync).toLocaleString("en-IN")}` : "Not fetched from LMS yet";
  renderBanner();
  renderSummary();
  renderSubjects();
  renderExemptionForm();
  renderExemptions();
  renderElectives();
  renderImport();
}

function appMsg(text, kind = "info") {
  const el = $("appMsg");
  el.hidden = !text;
  el.className = `msg ${kind}`;
  el.innerHTML = text;
}

function renderBanner() {
  const el = $("banner");
  const n = prof().exemptions.length;
  if (!n || bannerHidden) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.innerHTML = `<span class="banner-icon" aria-hidden="true">&#9888;</span>
    <span>You have <b>${n} exemption${n === 1 ? "" : "s"}</b> logged. Check the LMS to see whether the academic
    department has updated ${n === 1 ? "it" : "them"} &mdash; remove any that now show as Present.
    <a href="#exemptions">Go to exemptions</a></span>
    <button class="tb-btn close" type="button" id="bannerClose" title="Close" aria-label="Close banner">&times;</button>`;
  $("bannerClose").onclick = () => {
    bannerHidden = true;
    sessionStorage.setItem(`banner-${store.current}`, "1");
    renderBanner();
  };
}
function showBannerAgain() {
  bannerHidden = false;
  sessionStorage.removeItem(`banner-${store.current}`);
}

function renderSummary() {
  renderCharts();
  const p = prof();
  const list = trackable(p);
  const tot = { a: 0, h: 0, ea: 0 };
  const cnt = { lms: { safe: 0, close: 0, lost: 0 }, ex: { safe: 0, close: 0, lost: 0 } };
  const bucket = (s) => (s === "safe" ? "safe" : s === "lost" ? "lost" : s === "idle" ? null : "close");
  for (const c of list) {
    const rec = p.records[recKey(c.code)];
    const r = calc(c, rec);
    const x = calc(c, rec, exemptCount(c.code));
    tot.a += r.attended;
    tot.h += r.held;
    tot.ea += x.attended;
    const b1 = bucket(r.status),
      b2 = bucket(x.status);
    if (b1) cnt.lms[b1]++;
    if (b2) cnt.ex[b2]++;
  }
  const pct = (a, h) => (h ? `${((a / h) * 100).toFixed(1)}%` : "&mdash;");
  const sd = semData(p);
  const pickedCr = (p.electives[p.sem] || []).map((code) => sd.electives.find((e) => e.code === code)?.credits || 0).reduce((a, b) => a + b, 0);
  $("summary").innerHTML = `
    <table class="grid summary-table">
      <tr><th></th><th>As per LMS</th><th>With exemptions</th></tr>
      <tr><td>Overall attendance</td><td><b>${pct(tot.a, tot.h)}</b> <span class="small">(${tot.a}/${tot.h})</span></td><td><b>${pct(tot.ea, tot.h)}</b> <span class="small">(${tot.ea}/${tot.h})</span></td></tr>
      <tr><td>Subjects safe</td><td class="st-safe">${cnt.lms.safe}</td><td class="st-safe">${cnt.ex.safe}</td></tr>
      <tr><td>Subjects close to the limit</td><td class="st-warn">${cnt.lms.close}</td><td class="st-warn">${cnt.ex.close}</td></tr>
      <tr><td>Subjects short of 75%</td><td class="st-lost">${cnt.lms.lost}</td><td class="st-lost">${cnt.ex.lost}</td></tr>
    </table>
    <p class="small">Semester ${p.sem} &middot; ${list.length} subjects with classes &middot; ${pendingForSem(p).length} exemption(s) logged this semester${
      sd.electiveCredits && pickedCr < sd.electiveCredits
        ? ` &middot; <b class="st-warn">choose your electives below (${pickedCr}/${sd.electiveCredits} credits picked)</b>`
        : ""
    }</p>`;
}

function verdict(r) {
  if (r.status === "idle") return `Needs ${r.required} of ${r.planned} classes. Enter your numbers below or fetch from the LMS.`;
  if (r.status === "lost") return `Missed ${r.missed}, the limit is ${r.maxMiss}. You can't reach ${r.required}/${r.planned} even by attending every remaining class.`;
  if (r.status === "critical") return `Don't miss any more classes: attend all ${classes(r.remaining)} left.`;
  return `You can miss ${classes(r.canMiss)} more. Attend at least ${r.needMore} of the ${classes(r.remaining)} left.`;
}

function bar(r) {
  const P = Math.max(r.planned, r.held) || 1;
  const a = (r.attended / P) * 100,
    m = (r.missed / P) * 100;
  return `<div class="progress" title="Green: attended · Red: missed · Line: ${r.required} needed">
    <span class="seg att" style="width:${a}%"></span><span class="seg rem" style="width:${Math.max(0, 100 - a - m)}%"></span><span class="seg miss" style="width:${m}%"></span>
    <span class="mark" style="left:${(r.required / P) * 100}%"></span></div>`;
}

function renderSubjects() {
  const p = prof();
  const list = activeCourses(p).filter((c) => $("showProjects").checked || (c.track && c.credits > 0));
  const host = $("subjects");
  if (!list.length) {
    host.innerHTML = `<p>No subjects for this semester.</p>`;
    return;
  }
  host.innerHTML = list
    .map((c) => {
      const cr = `${c.credits} credit${c.credits === 1 ? "" : "s"}`;
      if (!c.track || !c.credits) {
        return `<fieldset class="subj noclass"><legend>${esc(c.name)}</legend><p class="small">${c.code} &middot; ${cr}${c.elective ? " &middot; elective" : ""} &middot; project / internship / non-credit &mdash; no class attendance.</p></fieldset>`;
      }
      const rec = p.records[recKey(c.code)] || {};
      const ex = exemptCount(c.code);
      const r = calc(c, rec);
      const x = calc(c, rec, ex);
      const pct = (v) => (v == null ? "&mdash;" : `${v.toFixed(1)}%`);
      const miss = (v) => (v.status === "idle" ? `${v.maxMiss}` : v.canMiss < 0 ? `<b class="st-lost">over by ${-v.canMiss}</b>` : `${v.canMiss}`);
      const exNote =
        ex && x.used < ex
          ? `<p class="small st-warn">${ex} exemption(s) logged but only ${r.missed} absence(s) recorded, so ${x.used} counted.</p>`
          : "";
      return `<fieldset class="subj s-${r.status}" data-code="${c.code}">
        <legend>${esc(c.name)}</legend>
        <p class="small meta">${c.code} &middot; ${cr} &middot; ${r.planned} classes &middot; need ${r.required}${c.elective ? " &middot; elective" : ""}</p>
        ${bar(r)}
        <table class="grid cmp">
          <tr><th></th><th>As per LMS</th><th>With exemptions (${ex})</th></tr>
          <tr><td>Attended / held</td><td>${r.attended} / ${r.held}</td><td>${x.attended} / ${x.held}</td></tr>
          <tr><td>Attendance</td><td>${pct(r.pct)}</td><td>${pct(x.pct)}</td></tr>
          <tr><td>Can still miss</td><td>${miss(r)}</td><td>${miss(x)}</td></tr>
          <tr><td>Must attend (of ${r.remaining} left)</td><td>${r.needMore}</td><td>${x.needMore}</td></tr>
          <tr><td>Status</td><td><span class="tag st-${r.status}">${STATUS_LABEL[r.status]}</span></td><td><span class="tag st-${x.status}">${STATUS_LABEL[x.status]}</span></td></tr>
        </table>
        <p class="verdict st-${r.status}">${verdict(r)}</p>
        ${r.held && r.pct < 75 && r.status !== "lost" ? `<p class="small st-warn">You're under 75% of classes held so far. Attend the next ${classes(r.catchUp)} in a row to get back above it.</p>` : ""}
        ${exNote}
        <div class="edit-row">
          <label>Attended <input type="number" min="0" inputmode="numeric" data-field="attended" value="${rec.attended ?? ""}" placeholder="0" /></label>
          <label>Held <input type="number" min="0" inputmode="numeric" data-field="held" value="${rec.held ?? ""}" placeholder="0" /></label>
          <label>Planned <input type="number" min="1" inputmode="numeric" data-field="planned" value="${rec.planned ?? ""}" placeholder="${c.credits * POLICY.sessionsPerCredit}" /></label>
        </div>
        <div class="btn-row tight">
          <button class="btn" data-act="present" type="button">+ Present</button>
          <button class="btn" data-act="absent" type="button">+ Absent</button>
          <button class="btn" data-act="undo" type="button">Undo</button>
          <button class="btn" data-act="exempt" type="button">+ Exemption</button>
        </div>
      </fieldset>`;
    })
    .join("");
}

function updateRecord(code, patch) {
  const p = prof();
  const k = recKey(code);
  const rec = { ...(p.records[k] || {}), ...patch };
  for (const f of ["attended", "held", "planned"]) if (rec[f] === "" || rec[f] == null || Number.isNaN(rec[f])) delete rec[f];
  if (rec.held != null && rec.attended != null && rec.attended > rec.held) rec.held = rec.attended;
  p.records[k] = rec;
  save();
}

$("subjects").addEventListener("change", (e) => {
  const input = e.target.closest("input[data-field]");
  if (!input) return;
  const code = input.closest(".subj").dataset.code;
  updateRecord(code, { [input.dataset.field]: input.value === "" ? "" : Math.max(0, parseInt(input.value, 10)) });
  renderSummary();
  renderSubjects();
});

$("subjects").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const code = btn.closest(".subj").dataset.code;
  if (btn.dataset.act === "exempt") {
    $("exSubject").value = code;
    $("exemptions").scrollIntoView({ behavior: "smooth" });
    $("exDate").focus({ preventScroll: true });
    return;
  }
  const rec = prof().records[recKey(code)] || {};
  const a = Number(rec.attended) || 0;
  const h = Math.max(a, Number(rec.held) || 0);
  const log = [...(rec.log || [])];
  if (btn.dataset.act === "present") updateRecord(code, { attended: a + 1, held: h + 1, log: [...log, "P"].slice(-50) });
  else if (btn.dataset.act === "absent") updateRecord(code, { attended: a, held: h + 1, log: [...log, "A"].slice(-50) });
  else if (btn.dataset.act === "undo") {
    const last = log.pop();
    if (!last) return;
    updateRecord(code, { attended: last === "P" ? Math.max(0, a - 1) : a, held: Math.max(0, h - 1), log });
  }
  renderSummary();
  renderSubjects();
});

$("showProjects").addEventListener("change", renderSubjects);

$("semSel").addEventListener("change", (e) => {
  prof().sem = Number(e.target.value);
  save();
  render();
});

$("logoutBtn").addEventListener("click", () => {
  if (prof()) prof().session = null; // next login needs the LMS password to reach online data
  store.current = null;
  save();
  $("lPrn").value = "";
  renderLogin();
});

/* =========================================================
   Charts ("At a glance")
   ========================================================= */

const shortName = (n, max = 30) => (n.length > max ? n.slice(0, max - 1).trimEnd() + "…" : n);

function renderCharts() {
  const p = prof();
  const rows = trackable(p).map((c) => {
    const rec = p.records[recKey(c.code)];
    return { c, r: calc(c, rec), x: calc(c, rec, exemptCount(c.code)) };
  });
  const host = $("charts");
  const held = rows.reduce((s, d) => s + d.r.held, 0);
  if (!rows.length || !held) {
    host.innerHTML = `<p class="small">Charts appear here once you have attendance numbers &mdash; fetch from the LMS or type them into the subject cards.</p>`;
    return;
  }
  const att = rows.reduce((s, d) => s + d.r.attended, 0);
  const exUsed = rows.reduce((s, d) => s + d.x.used, 0);
  const absent = held - att - exUsed;
  const pc = (n) => (n / held) * 100;
  const pctLms = ((att / held) * 100).toFixed(1);
  const pctEx = (((att + exUsed) / held) * 100).toFixed(1);

  // 1. Overall split of classes held
  const overall = `
    <div class="chart">
      <h3 class="chart-title">Classes held this semester</h3>
      <div class="hero">
        <span class="hero-num">${pctLms}%</span>
        ${exUsed ? `<span class="hero-arrow">&rarr;</span><span class="hero-num ex">${pctEx}%</span><span class="small">with exemptions</span>` : `<span class="small">attendance as per LMS</span>`}
      </div>
      <div class="stack" role="img" aria-label="${att} attended, ${exUsed} absent but exempted, ${absent} absent, of ${held} held">
        <span class="stack-seg fill-safe" style="width:${pc(att)}%" title="Attended: ${att}"></span>
        ${exUsed ? `<span class="stack-seg fill-ex" style="width:${pc(exUsed)}%" title="Absent, exemption logged: ${exUsed}"></span>` : ""}
        ${absent ? `<span class="stack-seg fill-lost" style="width:${pc(absent)}%" title="Absent: ${absent}"></span>` : ""}
      </div>
      <div class="legend">
        <span><i class="key fill-safe"></i>Attended <b>${att}</b></span>
        <span><i class="key fill-ex"></i>Absent, exempted <b>${exUsed}</b></span>
        <span><i class="key fill-lost"></i>Absent <b>${absent}</b></span>
        <span class="small">of ${held} held</span>
      </div>
    </div>`;

  // 2. Attendance % by subject vs the 75% line
  const withData = rows.filter((d) => d.r.held);
  const pctRows = withData
    .sort((a, b) => a.r.pct - b.r.pct)
    .map(({ c, r, x }) => {
      const extra = Math.max(0, x.pct - r.pct);
      const val = extra ? `${Math.round(r.pct)}% &rarr; ${Math.round(x.pct)}%` : `${Math.round(r.pct)}%`;
      return `<div class="crow" title="${esc(c.name)}: ${r.attended}/${r.held} (${r.pct.toFixed(1)}%)${extra ? `, ${x.pct.toFixed(1)}% with exemptions` : ""}">
        <span class="clabel">${esc(shortName(c.name))}</span>
        <span class="track">
          <span class="fill fill-${r.status}" style="width:${r.pct}%"></span>
          ${extra ? `<span class="fill fill-ex" style="width:${extra}%"></span>` : ""}
          <span class="line75" style="left:75%"></span>
        </span>
        <span class="cval">${val} <span class="tag st-${x.status}">${STATUS_LABEL[x.status]}</span></span>
      </div>`;
    })
    .join("");
  const pctChart = `
    <div class="chart">
      <h3 class="chart-title">Attendance by subject <span class="small">(lowest first)</span></h3>
      <div class="crows">${pctRows}</div>
      <div class="legend">
        <span><i class="key fill-safe"></i>As per LMS (colour = status)</span>
        <span><i class="key fill-ex"></i>Added by exemptions</span>
        <span><i class="key key-line"></i>75% minimum</span>
      </div>
    </div>`;

  // 3. Leave meter: allowed absences per subject
  const leaveRows = rows
    .map(({ c, r, x }) => {
      const cells = [];
      const missedNow = x.missed; // absences still counted after exemptions
      for (let i = 0; i < Math.max(r.maxMiss, missedNow + x.used); i++) {
        let cls = "cell-free";
        if (i < missedNow) cls = i < r.maxMiss ? "cell-used" : "cell-over";
        else if (i < missedNow + x.used) cls = "cell-ex";
        cells.push(`<i class="cell ${cls}"></i>`);
      }
      const left = x.canMiss < 0 ? `<b class="st-lost">over by ${-x.canMiss}</b>` : `<b>${x.canMiss}</b> left`;
      return `<div class="crow" title="${esc(c.name)}: ${r.maxMiss} absences allowed, ${missedNow} counted, ${x.used} covered by exemptions">
        <span class="clabel">${esc(shortName(c.name))}</span>
        <span class="cells">${cells.join("")}</span>
        <span class="cval">${left}</span>
      </div>`;
    })
    .join("");
  const leaveChart = `
    <div class="chart">
      <h3 class="chart-title">Leaves left <span class="small">(one square = one class you may miss)</span></h3>
      <div class="crows">${leaveRows}</div>
      <div class="legend">
        <span><i class="key cell cell-used"></i>Absence counted</span>
        <span><i class="key cell cell-ex"></i>Covered by exemption</span>
        <span><i class="key cell cell-free"></i>Still allowed</span>
        <span><i class="key cell cell-over"></i>Over the limit</span>
      </div>
    </div>`;

  host.innerHTML = overall + pctChart + leaveChart;
}

/* =========================================================
   Exemptions
   ========================================================= */

function renderExemptionForm() {
  const sel = $("exSubject");
  const prev = sel.value;
  const list = trackable();
  sel.innerHTML = `<option value="">-- choose subject --</option>` + list.map((c) => `<option value="${c.code}">${esc(c.name)}</option>`).join("");
  if (list.some((c) => c.code === prev)) sel.value = prev;
  if (!$("exSession").options.length) {
    $("exSession").innerHTML = `<option value="">-- choose session --</option>` + SESSIONS.map((s) => `<option>${s}</option>`).join("");
    $("exPurpose").innerHTML = `<option value="">-- choose purpose --</option>` + PURPOSES.map((s) => `<option>${s}</option>`).join("");
  }
  if (!$("exDate").value) $("exDate").value = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function courseName(sem, code, p = prof()) {
  const sd = batchOf(p).semesters[sem];
  return [...sd.core, ...sd.electives].find((c) => c.code === code)?.name || code;
}

/* ---------- online storage (per PRN) ---------- */

const slotKey = (x) => `${x.sem}|${x.code}|${x.date}|${x.session}`;
let editingId = null;
let cloudState = "local"; // "local" | "syncing" | "online" | "error"
let cloudNote = "";

async function cloudApi(method, body, id) {
  const p = prof();
  const res = await fetch(`/api/exemptions${id ? `?id=${encodeURIComponent(id)}` : ""}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.session}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({ ok: false, error: `Server error (${res.status})` }));
  if (res.status === 401 || res.status === 503) {
    // Session expired, or storage not configured: fall back to this device.
    p.session = null;
    save();
    cloudState = "local";
    cloudNote = data.error || "";
  }
  if (!data.ok) {
    const err = new Error(data.error || "Request failed");
    err.status = res.status;
    throw err;
  }
  return data;
}

const toPayload = (x) => ({ sem: x.sem, code: x.code, date: x.date, session: x.session, purpose: x.purpose, details: x.details || "" });

// Pull the PRN's exemptions from the server. Anything logged on this device
// while offline is uploaded first, so nothing is lost.
let pulling = null;
function cloudPull() {
  if (!pulling) pulling = doCloudPull().finally(() => (pulling = null));
  return pulling;
}
async function doCloudPull() {
  const p = prof();
  if (!p?.session) return;
  cloudState = "syncing";
  renderExemptions();
  try {
    const { items } = await cloudApi("GET");
    const online = new Set(items.map(slotKey));
    const toUpload = p.exemptions.filter((x) => !x.remote && !online.has(slotKey(x)));
    for (const x of toUpload) {
      const { item } = await cloudApi("POST", toPayload(x));
      items.push(item);
    }
    p.exemptions = items.map((x) => ({ ...x, remote: true }));
    cloudState = "online";
    cloudNote = toUpload.length ? `Uploaded ${toUpload.length} exemption(s) saved on this device.` : "";
    save();
  } catch (err) {
    if (cloudState !== "local") cloudState = "error";
    cloudNote = err.message;
  }
  render();
}

function cloudBadge() {
  const p = prof();
  if (cloudState === "syncing") return `<p class="cloud cloud-sync">&#8987; Syncing with your PRN&hellip;</p>`;
  if (p.session && cloudState === "online")
    return `<p class="cloud cloud-on">&#9729; Saved online to PRN ${esc(store.current)} &mdash; log in with your LMS password on any device to see and edit them.
      <button class="btn small-btn" type="button" id="cloudRefresh">Refresh</button>${cloudNote ? `<br><span class="small">${esc(cloudNote)}</span>` : ""}</p>`;
  if (p.session && cloudState === "error")
    return `<p class="cloud cloud-err">&#9888; Couldn't reach online storage: ${esc(cloudNote)}. <button class="btn small-btn" type="button" id="cloudRefresh">Try again</button></p>`;
  return `<p class="cloud cloud-off">&#128190; Saved on this device only.${
    cloudNote ? ` <span class="small">(${esc(cloudNote)})</span>` : ""
  } Log in with your LMS password to keep them online for your PRN and edit them from any device.</p>`;
}

function renderExemptions() {
  const p = prof();
  const all = [...p.exemptions].sort((a, b) => (a.date + a.session).localeCompare(b.date + b.session));
  $("exCount").textContent = all.length;
  $("exCloud").innerHTML = cloudBadge();
  const busy = cloudState === "syncing" ? "disabled" : "";
  if (!all.length) {
    $("exList").innerHTML = `<p class="small">No exemptions logged yet. Add one above whenever you miss a class for an approved activity.</p>`;
    return;
  }
  $("exList").innerHTML = `<div class="scroll"><table class="grid ex-table">
      <tr><th>#</th><th>Date</th><th>Session</th><th>Subject</th><th>Purpose</th><th></th></tr>
      ${all
        .map(
          (e, i) => `<tr class="${e.sem === p.sem ? "" : "other-sem"} ${e.id === editingId ? "editing" : ""}">
          <td>${i + 1}</td><td class="nowrap">${fmtDate(e.date)}</td><td class="nowrap">${esc(e.session)}</td>
          <td>${esc(courseName(e.sem, e.code))}${e.sem === p.sem ? "" : ` <span class="small">(Sem ${e.sem})</span>`}</td>
          <td>${esc(e.purpose)}${e.details ? `<br><span class="small">${esc(e.details)}</span>` : ""}</td>
          <td class="nowrap"><button class="btn small-btn" type="button" data-edit="${e.id}" ${busy}>Edit</button>
            <button class="btn small-btn" type="button" data-remove="${e.id}" title="Remove after acads update it on the LMS" ${busy}>Remove</button></td>
        </tr>`
        )
        .join("")}
    </table></div>
    <div class="btn-row tight"><button class="btn" type="button" id="exCopy">Copy list (for application)</button></div>`;
}

function setEditing(id) {
  editingId = id;
  const btn = $("exSubmit");
  if (!id) {
    btn.textContent = "Add Exemption";
    $("exCancel").hidden = true;
    $("exFormLegend").textContent = "Add an exemption";
    $("exDetails").value = "";
    $("exSession").value = "";
    renderExemptions();
    return;
  }
  const p = prof();
  const x = p.exemptions.find((e) => e.id === id);
  if (!x) return setEditing(null);
  if (x.sem !== p.sem) {
    p.sem = x.sem; // show that semester's subjects so the exemption's subject is in the list
    save();
    render();
  }
  $("exSubject").value = x.code;
  $("exDate").value = x.date;
  $("exSession").value = x.session;
  $("exPurpose").value = x.purpose;
  $("exDetails").value = x.details || "";
  btn.textContent = "Save Changes";
  $("exCancel").hidden = false;
  $("exFormLegend").textContent = "Edit exemption";
  renderExemptions();
  $("exFormBox").scrollIntoView({ behavior: "smooth", block: "start" });
}

$("exCancel").addEventListener("click", () => setEditing(null));

$("exForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const p = prof();
  const entry = {
    sem: p.sem,
    code: $("exSubject").value,
    date: $("exDate").value,
    session: $("exSession").value,
    purpose: $("exPurpose").value,
    details: $("exDetails").value.trim(),
  };
  if (!entry.code || !entry.date || !entry.session || !entry.purpose) return;
  if (p.exemptions.some((x) => x.id !== editingId && slotKey(x) === slotKey(entry))) {
    appMsg("That exemption (same subject, date and session) is already in your list.", "warn");
    return;
  }
  const btn = $("exSubmit");
  btn.disabled = true;
  try {
    if (editingId) {
      const prev = p.exemptions.find((x) => x.id === editingId);
      let updated = { ...prev, ...entry, updated: new Date().toISOString() };
      if (p.session && prev?.remote) updated = { ...(await cloudApi("PUT", toPayload(entry), editingId)).item, remote: true };
      p.exemptions = p.exemptions.map((x) => (x.id === editingId ? updated : x));
      appMsg(`Exemption updated${p.session ? " online" : ""}.`, "ok");
    } else {
      let item = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...entry, added: new Date().toISOString() };
      if (p.session) item = { ...(await cloudApi("POST", toPayload(entry))).item, remote: true };
      p.exemptions.push(item);
      showBannerAgain();
      appMsg(`Exemption added for ${esc(courseName(entry.sem, entry.code))} on ${fmtDate(entry.date)}${p.session ? " and saved online" : ""}.`, "ok");
    }
    save();
    editingId = null;
    setEditing(null);
    render();
  } catch (err) {
    appMsg(`Couldn't save: ${esc(err.message)}. Nothing was changed.`, "err");
    renderExemptions();
  } finally {
    btn.disabled = false;
  }
});

$("exList").addEventListener("click", async (e) => {
  const p = prof();
  const target = e.target.closest("[data-edit],[data-remove]");
  const tx = target && p.exemptions.find((v) => v.id === (target.dataset.edit || target.dataset.remove));
  if (tx?.remote && !p.session) {
    appMsg("This exemption is stored online for your PRN. Log out and log in with your LMS password to edit or remove it.", "warn");
    return;
  }
  const ed = e.target.closest("[data-edit]");
  if (ed) return setEditing(ed.dataset.edit);
  const rm = e.target.closest("[data-remove]");
  if (rm) {
    const x = p.exemptions.find((v) => v.id === rm.dataset.remove);
    if (!x || !confirm(`Remove the exemption for ${courseName(x.sem, x.code)} on ${fmtDate(x.date)} (${x.session})?`)) return;
    try {
      if (p.session && x.remote) await cloudApi("DELETE", null, x.id);
      p.exemptions = p.exemptions.filter((v) => v.id !== x.id);
      if (editingId === x.id) setEditing(null);
      save();
      render();
    } catch (err) {
      appMsg(`Couldn't remove: ${esc(err.message)}.`, "err");
    }
    return;
  }
  if (e.target.id === "exCopy") {
    const lines = [...p.exemptions]
      .sort((a, b) => (a.date + a.session).localeCompare(b.date + b.session))
      .map((x, i) => `${i + 1}. ${fmtDate(x.date)} | ${x.session} | ${courseName(x.sem, x.code)} | ${x.purpose}${x.details ? ` - ${x.details}` : ""}`);
    const text = `Exemption request - PRN ${store.current}\n${lines.join("\n")}`;
    try {
      await navigator.clipboard.writeText(text);
      appMsg("Exemption list copied. Paste it into your application or email.", "ok");
    } catch {
      appMsg(`Copy this list:<pre>${esc(text)}</pre>`, "info");
    }
  }
});

$("exCloud").addEventListener("click", (e) => {
  if (e.target.id === "cloudRefresh") cloudPull();
});

/* =========================================================
   Electives
   ========================================================= */

function renderElectives() {
  const p = prof();
  const sd = semData(p);
  $("electivesBox").hidden = !sd.electives.length;
  if (!sd.electives.length) return;
  const picked = new Set(p.electives[p.sem] || []);
  $("electives").innerHTML = `<p class="small">Tick the electives you're taking (${sd.electiveCredits} credits required).</p>
    <div class="elec-list">${sd.electives
      .map(
        (e) => `<label class="chk"><input type="checkbox" data-elective="${e.code}" ${picked.has(e.code) ? "checked" : ""} /> ${esc(e.name)} <span class="small">(${e.credits} cr)</span></label>`
      )
      .join("")}</div>`;
}
$("electives").addEventListener("change", (e) => {
  const cb = e.target.closest("input[data-elective]");
  if (!cb) return;
  const p = prof();
  const set = new Set(p.electives[p.sem] || []);
  cb.checked ? set.add(cb.dataset.elective) : set.delete(cb.dataset.elective);
  p.electives[p.sem] = [...set];
  save();
  render();
});

/* =========================================================
   LMS fetch + import
   ========================================================= */

async function fetchLms(username, password) {
  try {
    const res = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({ ok: false, error: `Server error (${res.status})` }));
    return data;
  } catch (err) {
    return { ok: false, error: `Could not reach the server: ${err.message}` };
  }
}

function handleFetchResult(data) {
  if (data.session) {
    prof().session = data.session;
    save();
    cloudPull();
  } else if (data.ok) {
    // LMS accepted the password but the server couldn't open an online session.
    cloudState = "local";
    cloudNote = "online storage isn't switched on for this site yet, so the server couldn't sign you in for it";
    renderExemptions();
  }
  if (!data.ok) {
    appMsg(`Couldn't fetch from the LMS: ${esc(data.error || "unknown error")}. You can still enter numbers by hand or use <b>Paste Table</b>.`, "err");
    return;
  }
  const imp = buildImport(data.tables || [], "the LMS attendance report");
  if (!imp) {
    appMsg(
      `Signed in, but no attendance table was found on the report page. Try <b>Paste Table</b> instead.<details><summary>Page text</summary><pre>${esc(data.text || "")}</pre></details>`,
      "warn"
    );
    return;
  }
  pendingImport = imp;
  appMsg("");
  renderImport();
  $("importPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => ($(b.dataset.close).hidden = true)));
$("syncOpen").addEventListener("click", () => {
  $("pasteBox").hidden = true;
  $("syncBox").hidden = false;
  $("sPass").focus();
});
$("pasteOpen").addEventListener("click", () => {
  $("syncBox").hidden = true;
  $("pasteBox").hidden = false;
  $("pasteText").focus();
});

$("syncForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("syncBtn");
  btn.disabled = true;
  btn.textContent = "Fetching...";
  appMsg("Signing in to lms.siom.in, please wait...");
  const data = await fetchLms(store.current, $("sPass").value);
  $("sPass").value = "";
  btn.disabled = false;
  btn.textContent = "Fetch";
  if (data.ok) $("syncBox").hidden = true;
  handleFetchResult(data);
});

const STOP = new Set(["and", "of", "in", "the", "with", "using", "for", "to", "a", "an", "management"]);
const norm = (s) => String(s || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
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
  const upper = String(label || "").toUpperCase();
  const courses = allBatchCourses(batchId);
  const codeHits = courses.filter((c) => new RegExp(`\\b${c.code}\\b`).test(upper));
  if (codeHits.length) return codeHits.find((c) => c.sem === preferSem) || codeHits[0];
  let best = null;
  for (const c of courses) {
    const s = similarity(label, c.name) + (c.sem === preferSem ? 0.02 : 0);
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
  const hi = rows.findIndex((r) => r.filter((x) => x && !isNumeric(x)).length >= Math.max(2, r.length * 0.6));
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
  return {
    header: H,
    data,
    cols: {
      subject,
      attended: find(/attend|present/i, /%|percent|total/i),
      held: find(/total|conduct|held|deliver|session|lecture|class/i, /attend|present|absent|%|percent/i),
      absent: find(/absent|missed/i, /%|percent/i),
      percent: find(/%|percent/i),
    },
  };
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
  const tableIndex = usable.map((t, i) => ({ i, s: scoreTable(t) })).sort((a, b) => b.s - a.s)[0].i;
  return { source, tables: usable, tableIndex, ...analyseTable(usable[tableIndex]), overrides: {} };
}
function importRows(imp) {
  const p = prof();
  const { data, cols } = imp;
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
      const o = imp.overrides[idx];
      const course =
        o === "" ? null : o ? allBatchCourses(p.batch).find((c) => `${c.sem}:${c.code}` === o) : matchCourse(r.join(" "), p.batch, p.sem);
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
  const opts = (sel) => `<option value="-1">--</option>` + imp.header.map((h, i) => `<option value="${i}" ${i === sel ? "selected" : ""}>${esc(h)}</option>`).join("");
  const rows = importRows(imp);
  const courses = allBatchCourses(prof().batch);
  const courseOpts = (row) =>
    `<option value="">Ignore this row</option>` +
    courses
      .map((c) => {
        const v = `${c.sem}:${c.code}`;
        return `<option value="${v}" ${row.course && `${row.course.sem}:${row.course.code}` === v ? "selected" : ""}>Sem ${c.sem} - ${esc(c.name)}</option>`;
      })
      .join("");
  const ok = rows.filter((r) => r.course && r.attended != null && r.held != null).length;
  panel.innerHTML = `<legend>Review LMS data before saving</legend>
    <p class="small">Found ${imp.tables.length} table(s) in ${esc(imp.source)}. Check the columns and fix any subject matched wrongly.</p>
    ${
      imp.tables.length > 1
        ? `<label class="field">Table <select id="impTable">${imp.tables
            .map((t, i) => `<option value="${i}" ${i === imp.tableIndex ? "selected" : ""}>Table ${i + 1} (${t.length} rows): ${esc(t[0].slice(0, 3).join(" / "))}</option>`)
            .join("")}</select></label>`
        : ""
    }
    <div class="colmap">
      <label class="field">Subject<select data-col="subject">${opts(imp.cols.subject)}</select></label>
      <label class="field">Attended / present<select data-col="attended">${opts(imp.cols.attended)}</select></label>
      <label class="field">Held / total<select data-col="held">${opts(imp.cols.held)}</select></label>
      <label class="field">Absent (optional)<select data-col="absent">${opts(imp.cols.absent)}</select></label>
      <label class="field">Percent (optional)<select data-col="percent">${opts(imp.cols.percent)}</select></label>
    </div>
    <div class="scroll"><table class="grid">
      <tr><th>From LMS</th><th>Att/Held</th><th>Matched subject</th></tr>
      ${rows
        .map(
          (r) => `<tr class="${r.course ? "" : "other-sem"}"><td>${esc(r.label)}</td><td class="nowrap">${r.attended ?? "?"} / ${r.held ?? "?"}</td>
          <td><select data-row="${r.idx}">${courseOpts(r)}</select></td></tr>`
        )
        .join("")}
    </table></div>
    <div class="btn-row">
      <button class="btn default" id="impApply" type="button" ${ok ? "" : "disabled"}>Save ${ok} subject(s)</button>
      <button class="btn" id="impCancel" type="button">Cancel</button>
    </div>`;
}

$("importPanel").addEventListener("change", (e) => {
  const imp = pendingImport;
  if (!imp) return;
  if (e.target.id === "impTable") {
    const i = Number(e.target.value);
    pendingImport = { ...imp, tableIndex: i, ...analyseTable(imp.tables[i]), overrides: {} };
  } else if (e.target.dataset.col) imp.cols[e.target.dataset.col] = Number(e.target.value);
  else if (e.target.dataset.row != null) imp.overrides[e.target.dataset.row] = e.target.value;
  renderImport();
});
$("importPanel").addEventListener("click", (e) => {
  if (e.target.id === "impCancel") {
    pendingImport = null;
    renderImport();
  } else if (e.target.id === "impApply") applyImport();
});

function applyImport() {
  const p = prof();
  const rows = importRows(pendingImport).filter((r) => r.course && r.attended != null && r.held != null);
  if (!rows.length) return;
  const votes = {};
  rows.forEach((r) => (votes[r.course.sem] = (votes[r.course.sem] || 0) + 1));
  const topSem = Number(Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0]);
  for (const r of rows) {
    const key = `${r.course.sem}:${r.course.code}`;
    p.records[key] = { ...(p.records[key] || {}), attended: r.attended, held: Math.max(r.attended, r.held), log: [] };
    if (r.course.elective) {
      const set = new Set(p.electives[r.course.sem] || []);
      set.add(r.course.code);
      p.electives[r.course.sem] = [...set];
    }
  }
  p.sem = topSem;
  p.lastSync = new Date().toISOString();
  pendingImport = null;
  showBannerAgain();
  save();
  render();
  appMsg(`Saved LMS attendance for ${rows.length} subject(s), semester ${topSem}.`, "ok");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function parsePasted(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
  const split = (l) => (l.includes("\t") ? l.split("\t") : l.includes("|") ? l.split("|") : l.split(/\s{2,}/)).map((x) => x.trim());
  let rows = lines.map(split);
  if (rows.every((r) => r.length <= 1)) {
    rows = lines.map((l) => {
      const m = /^(.*?)((?:\s+-?\d+(?:\.\d+)?%?)+)\s*$/.exec(l);
      return m ? [m[1].trim(), ...m[2].trim().split(/\s+/)] : [l.trim()];
    });
  }
  return [rows.filter((r) => r.some((x) => x))];
}
$("pasteBtn").addEventListener("click", () => {
  const text = $("pasteText").value;
  if (!text.trim()) return appMsg("Paste the table first.", "warn");
  const imp = buildImport(parsePasted(text), "your pasted table");
  if (!imp) return appMsg("Couldn't find rows in that text.", "warn");
  $("pasteBox").hidden = true;
  pendingImport = imp;
  appMsg("");
  renderImport();
  $("importPanel").scrollIntoView({ behavior: "smooth", block: "start" });
});

/* =========================================================
   Start
   ========================================================= */

applyTheme();
if (store.current && !store.profiles[store.current]) store.current = null;
store.current ? startApp() : renderLogin();
