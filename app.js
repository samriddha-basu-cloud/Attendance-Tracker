import { BATCHES, POLICY } from "./data.js";

/* =========================================================
   Constants
   ========================================================= */

const LS_KEY = "siom-attendance-v2"; // saved sessions (localStorage)
const SS_KEY = "siom-attendance-temp"; // unsaved sessions, cleared when the tab closes (sessionStorage)
const $ = (id) => document.getElementById(id);
const $$ = (sel) => document.querySelectorAll(sel);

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
const THEMES = { light: "Retro Light", dark: "Retro Dark", glass: "Glass", neon: "Neon" };
const STATUS_LABEL = { idle: "No data", safe: "Safe", warn: "Caution", critical: "No more leaves", lost: "Short" };

/* =========================================================
   Storage. Password is never stored anywhere.
   ========================================================= */

function readJSON(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) || "{}");
  } catch {
    return {};
  }
}
function loadStore() {
  const ls = readJSON(localStorage, LS_KEY);
  const ss = readJSON(sessionStorage, SS_KEY);
  const profiles = {};
  for (const [k, v] of Object.entries(ls.profiles || {})) profiles[k] = { ...v, saved: true };
  for (const [k, v] of Object.entries(ss.profiles || {})) if (!profiles[k]) profiles[k] = { ...v, saved: v.saved !== false };
  return { theme: ls.theme || "light", tab: ss.tab || "dash", current: ss.current ?? ls.current ?? null, profiles };
}
let store = loadStore();

function save() {
  const saved = {},
    temp = {};
  for (const [k, v] of Object.entries(store.profiles)) (v.saved === true ? saved : temp)[k] = v;
  const cur = store.current;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ theme: store.theme, current: cur && saved[cur] ? cur : null, profiles: saved }));
  } catch {
    /* storage unavailable */
  }
  try {
    sessionStorage.setItem(SS_KEY, JSON.stringify({ tab: store.tab, current: cur, profiles: temp }));
  } catch {
    /* storage unavailable */
  }
}

const newProfile = (batch, sem) => ({ batch, sem, electives: {}, records: {}, exemptions: [], lastSync: null, session: null, vault: null, importPrefs: null, studentName: "", faculty: {}, saved: true });
const REFRESH_MS = 10 * 60 * 1000; // automatic LMS refresh while the site is open
const STALE_ON_OPEN_MS = 5 * 60 * 1000; // refresh on opening if older than this
const prof = () => store.profiles[store.current];

/* =========================================================
   Helpers
   ========================================================= */

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
const classes = (n) => `${n} class${n === 1 ? "" : "es"}`;
const batchOf = (p = prof()) => BATCHES[p.batch];
const semData = (p = prof(), sem = p.sem) => batchOf(p).semesters[sem];
const recKey = (code, p = prof()) => `${p.sem}:${code}`;
const fmtDate = (iso) => {
  const d = new Date(iso + "T00:00:00");
  return isNaN(d) ? iso : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
const fmtShort = (iso) => {
  const d = new Date(iso + "T00:00:00");
  return isNaN(d) ? iso : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
};
const shortSession = (s) => s.replace(/ to /, "–").replace(/ (am|pm)/g, "$1");
const shortName = (n, max = 30) => (n.length > max ? n.slice(0, max - 1).trimEnd() + "…" : n);
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

function guessSemester(batchId, now = new Date()) {
  const start = BATCHES[batchId].startYear; // Sem 1 & 3 ≈ Jun–Oct, Sem 2 & 4 ≈ Nov–May
  const months = (now.getFullYear() - start) * 12 + (now.getMonth() - 5);
  if (months < 0) return 1;
  return Math.min(4, Math.max(1, Math.floor(months / 12) * 2 + (months % 12 < 5 ? 1 : 2)));
}
const batchFromPrn = (prn) => (/^26/.test(prn) ? "2026-2028" : /^25/.test(prn) ? "2025-2027" : null);

function activeCourses(p = prof(), sem = p.sem) {
  const sd = semData(p, sem);
  const picked = new Set(p.electives[sem] || []);
  return [...sd.core, ...sd.electives.filter((e) => picked.has(e.code)).map((e) => ({ ...e, elective: true }))];
}
const trackable = (p = prof(), sem = p.sem) => activeCourses(p, sem).filter((c) => c.track && c.credits > 0);
function courseName(sem, code, p = prof()) {
  const sd = semData(p, sem);
  return [...sd.core, ...sd.electives].find((c) => c.code === code)?.name || code;
}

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
const exemptCount = (code, p = prof()) => p.exemptions.filter((e) => e.sem === p.sem && e.code === code).length;

/* =========================================================
   Dialogs
   ========================================================= */

function confirmBox(title, html, okLabel = "OK") {
  return new Promise((resolve) => {
    const d = $("confirmDialog");
    $("cfTitle").textContent = title;
    $("cfMsg").innerHTML = html;
    $("cfOk").textContent = okLabel;
    const done = (v) => {
      d.close();
      resolve(v);
    };
    $("cfOk").onclick = () => done(true);
    $("cfCancel").onclick = () => done(false);
    d.oncancel = (e) => {
      e.preventDefault();
      done(false);
    };
    d.showModal();
    $("cfCancel").focus();
  });
}
document.addEventListener("click", (e) => {
  const c = e.target.closest("[data-dlg-close]");
  if (c) $(c.dataset.dlgClose).close();
});

/* =========================================================
   Theme + messages
   ========================================================= */

function applyTheme() {
  if (!THEMES[store.theme]) store.theme = "light";
  document.documentElement.dataset.theme = store.theme;
  $$(".theme-select").forEach((s) => (s.value = store.theme));
  $("sbTheme").textContent = THEMES[store.theme];
}
$$(".theme-select").forEach((s) =>
  s.addEventListener("change", (e) => {
    store.theme = e.target.value;
    save();
    applyTheme();
  })
);

let msgTimer = null;
function toast(html, kind = "info", sticky = false) {
  const el = $("appMsg");
  clearTimeout(msgTimer);
  if (!html) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.className = `msg ${kind}`;
  el.innerHTML = `<span>${html}</span><button class="msg-x" type="button" aria-label="Dismiss">&times;</button>`;
  el.querySelector(".msg-x").onclick = () => (el.hidden = true);
  if (!sticky && kind === "ok") msgTimer = setTimeout(() => (el.hidden = true), 5000);
}
function loginMsg(html, kind = "info") {
  const el = $("loginMsg");
  el.hidden = !html;
  el.className = `msg ${kind}`;
  el.innerHTML = html;
}

/* =========================================================
   Login view
   ========================================================= */

const fillSem = (sel, v, short = false) =>
  (sel.innerHTML = [1, 2, 3, 4].map((n) => `<option value="${n}" ${n === v ? "selected" : ""}>${short ? n : `Semester ${n}`}</option>`).join(""));

function renderLogin() {
  $("loginView").hidden = false;
  $("appView").hidden = true;
  const b = $("lBatch");
  if (!b.options.length) {
    b.innerHTML = Object.entries(BATCHES)
      .map(([id, v]) => `<option value="${id}">${v.label.replace("MBA (OM) ", "")}</option>`)
      .join("");
    fillSem($("lSem"), guessSemester(b.value));
  }
  const saved = Object.entries(store.profiles).filter(([, p]) => p.saved === true);
  $("savedBox").hidden = !saved.length;
  $("savedList").innerHTML = saved
    .map(
      ([prn, p]) => `<div class="saved-row">
        <span><b>${esc(prn)}</b> <span class="muted small">${esc(p.batch)} &middot; Sem ${p.sem}</span></span>
        <span class="row"><button class="btn sm primary" type="button" data-resume="${esc(prn)}">Continue</button>
        <button class="btn sm" type="button" data-forget="${esc(prn)}">Forget</button></span>
      </div>`
    )
    .join("");
}

$("lPrn").addEventListener("input", (e) => {
  const prn = e.target.value.trim();
  const existing = store.profiles[prn];
  const batch = existing?.batch || batchFromPrn(prn);
  if (batch) {
    $("lBatch").value = batch;
    fillSem($("lSem"), existing?.sem || guessSemester(batch));
  }
});
$("lBatch").addEventListener("change", (e) => fillSem($("lSem"), guessSemester(e.target.value)));

$("savedList").addEventListener("click", async (e) => {
  const r = e.target.closest("[data-resume]");
  const f = e.target.closest("[data-forget]");
  if (r) {
    store.current = r.dataset.resume;
    save();
    startApp();
  } else if (f && (await confirmBox("Forget session", `Remove all data saved on this device for <b>${esc(f.dataset.forget)}</b>?<br><span class="small muted">Online exemptions stay safe on the server.</span>`, "Forget"))) {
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
  Object.assign(store.profiles[prn], { batch, sem });
  store.current = prn;
  save();
  return prn;
}

$("offlineBtn").addEventListener("click", () => {
  if (!signIn()) return;
  $("lPass").value = "";
  startApp();
});

function rememberNote(cb, note) {
  const set = () =>
    (note.innerHTML = cb.checked
      ? "&#128274; Your password is <b>never stored on our server</b>. With this ticked, an <b>encrypted</b> copy is kept in this browser so attendance refreshes on its own; only this site's server can unlock it, and only to sign in to lms.siom.in. Log out to delete it."
      : "&#128274; Your password is <b>not saved anywhere</b> &mdash; not in this browser, not on our server. You'll type it each time you fetch.");
  cb.addEventListener("change", set);
  set();
}
rememberNote($("lRemember"), $("pwNote"));

$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pass = $("lPass").value;
  if (!pass) return loginMsg("Type your LMS password to fetch attendance, or choose <b>Continue without fetching</b>.", "warn");
  const prn = signIn();
  if (!prn) return;
  const btn = $("loginBtn");
  btn.disabled = true;
  btn.textContent = "Connecting to LMS…";
  loginMsg("Signing in to lms.siom.in…");
  const result = await fetchLms({ username: prn, password: pass, remember: $("lRemember").checked });
  $("lPass").value = "";
  btn.disabled = false;
  btn.innerHTML = "Log in &amp; fetch attendance";
  loginMsg("");
  if (!$("lRemember").checked) store.profiles[prn].vault = null;
  startApp({ skipAuto: true });
  handleFetchResult(result, "login");
});

/* =========================================================
   App shell
   ========================================================= */

let bannerHidden = false;
const openNums = new Set(); // subject cards with the number editor open

function startApp({ skipAuto = false } = {}) {
  if (!prof()) return renderLogin();
  pendingImport = null;
  editingId = null;
  cloudState = "local";
  cloudNote = "";
  bannerHidden = sessionStorage.getItem(`banner-${store.current}`) === "1";
  $("loginView").hidden = true;
  $("appView").hidden = false;
  setTab(store.tab || "dash", false);
  render();
  window.scrollTo(0, 0);
  const p = prof();
  if (!skipAuto && p.vault && Date.now() - Date.parse(p.lastSync || 0) > STALE_ON_OPEN_MS) autoRefresh();
  else if (p.session) cloudPull();
}

function setTab(tab, scroll = true) {
  if (!["dash", "ex", "setup"].includes(tab)) tab = "dash";
  store.tab = tab;
  save();
  $$(".tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
  $$(".tabpanel").forEach((p) => (p.hidden = p.id !== `tab-${tab}`));
  if (scroll) document.querySelector(".tabs").scrollIntoView({ block: "nearest" });
}
$$(".tab").forEach((t) => t.addEventListener("click", () => setTab(t.dataset.tab)));
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-goto]");
  if (g) {
    e.preventDefault();
    setTab(g.dataset.goto);
  }
});

function render() {
  const p = prof();
  $("tbPrn").textContent = `PRN ${store.current}`;
  $("tbBatch").textContent = batchOf(p).label;
  fillSem($("semSel"), p.sem, true);
  renderSyncStatus();
  $("showProjects").checked = !!p.showProjects;
  renderBanner();
  renderNumbers();
  renderExemptions();
  renderElectives();
  renderSessionInfo();
  renderDetails();
  renderImport();
}
function renderNumbers() {
  renderTiles();
  renderCharts();
  renderSubjects();
}

$("semSel").addEventListener("change", (e) => {
  prof().sem = Number(e.target.value);
  save();
  render();
});
$("showProjects").addEventListener("change", (e) => {
  prof().showProjects = e.target.checked;
  save();
  renderSubjects();
});
$("logoutBtn").addEventListener("click", () => {
  const p = prof();
  if (p) {
    p.session = null; // the next login needs the LMS password to reach online data
    p.vault = null; // logging out deletes the encrypted sign-in from this device
    if (p.saved !== true) delete store.profiles[store.current]; // unsaved sessions don't outlive the login
  }
  store.current = null;
  save();
  $("lPrn").value = "";
  renderLogin();
});

/* ---------- banner ---------- */

function renderBanner() {
  const el = $("banner");
  const n = prof().exemptions.length;
  if (!n || bannerHidden) return void (el.hidden = true);
  el.hidden = false;
  el.innerHTML = `<span class="banner-ico" aria-hidden="true">!</span>
    <span>${n} exemption${n === 1 ? "" : "s"} logged. Check the LMS to see if the academic department has updated ${n === 1 ? "it" : "them"} &mdash;
    remove any that now show as Present. <button class="linkbtn" type="button" data-goto="ex">Review</button></span>
    <button class="tb-btn" type="button" id="bannerClose" aria-label="Close banner">&times;</button>`;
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

/* ---------- tiles ---------- */

function semRows(p = prof()) {
  return trackable(p).map((c) => {
    const rec = p.records[recKey(c.code)];
    return { c, r: calc(c, rec), x: calc(c, rec, exemptCount(c.code)) };
  });
}

function renderTiles() {
  const p = prof();
  const rows = semRows(p);
  let a = 0,
    h = 0,
    ea = 0;
  const cnt = { lms: { safe: 0, close: 0, lost: 0 }, ex: { safe: 0, close: 0, lost: 0 } };
  const bucket = (s) => (s === "safe" ? "safe" : s === "lost" ? "lost" : s === "idle" ? null : "close");
  for (const { r, x } of rows) {
    a += r.attended;
    h += r.held;
    ea += x.attended;
    if (bucket(r.status)) cnt.lms[bucket(r.status)]++;
    if (bucket(x.status)) cnt.ex[bucket(x.status)]++;
  }
  const pct = (v) => (h ? `${((v / h) * 100).toFixed(1)}%` : "—");
  const tile = (k, v, sub, cls = "") => `<div class="tile"><span class="k">${k}</span><b class="v ${cls}">${v}</b><span class="s">${sub}</span></div>`;
  const pair = (k) => `${cnt.ex[k]} with exemptions`;
  const sd = semData(p);
  const picked = (p.electives[p.sem] || []).map((code) => sd.electives.find((e) => e.code === code)?.credits || 0).reduce((s, v) => s + v, 0);
  const semEx = p.exemptions.filter((e) => e.sem === p.sem).length;
  $("tiles").innerHTML =
    tile("Overall", pct(a), ea > a ? `&rarr; <b>${pct(ea)}</b> with exemptions &middot; ${a}/${h}` : `${a}/${h} classes`, "") +
    tile("Safe", cnt.lms.safe, pair("safe"), "st-safe") +
    tile("Close", cnt.lms.close, pair("close"), "st-warn") +
    tile("Short", cnt.lms.lost, pair("lost"), "st-lost") +
    tile("Exemptions", semEx, `this semester &middot; <button class="linkbtn" type="button" data-goto="ex">view</button>`) +
    (sd.electiveCredits && picked < sd.electiveCredits
      ? `<p class="tiles-note">Pick your electives: ${picked}/${sd.electiveCredits} credits chosen. <button class="linkbtn" type="button" data-goto="setup">Choose electives</button></p>`
      : "");
}

/* ---------- charts ---------- */

function renderCharts() {
  const rows = semRows();
  const host = $("charts");
  const held = rows.reduce((s, d) => s + d.r.held, 0);
  if (!rows.length || !held) {
    host.innerHTML = `<p class="muted small">Charts appear once you have attendance numbers &mdash; fetch from the LMS or type them into a subject.</p>`;
    return;
  }
  const att = rows.reduce((s, d) => s + d.r.attended, 0);
  const exUsed = rows.reduce((s, d) => s + d.x.used, 0);
  const absent = held - att - exUsed;
  const pc = (n) => (n / held) * 100;

  const overall = `<div class="chart">
      <h3 class="chart-h">Classes held this semester</h3>
      <div class="stack" role="img" aria-label="${att} attended, ${exUsed} absent but exempted, ${absent} absent, of ${held}">
        <span class="seg fill-safe" style="width:${pc(att)}%" title="Attended: ${att}"></span>
        ${exUsed ? `<span class="seg fill-ex" style="width:${pc(exUsed)}%" title="Absent, exempted: ${exUsed}"></span>` : ""}
        ${absent ? `<span class="seg fill-lost" style="width:${pc(absent)}%" title="Absent: ${absent}"></span>` : ""}
      </div>
      <div class="legend"><span><i class="key fill-safe"></i>Attended <b>${att}</b></span><span><i class="key fill-ex"></i>Exempted <b>${exUsed}</b></span><span><i class="key fill-lost"></i>Absent <b>${absent}</b></span><span class="muted">of ${held}</span></div>
    </div>`;

  const pctRows = rows
    .filter((d) => d.r.held)
    .sort((a, b) => a.r.pct - b.r.pct)
    .map(({ c, r, x }) => {
      const extra = Math.max(0, x.pct - r.pct);
      return `<div class="crow" title="${esc(c.name)}: ${r.attended}/${r.held} (${r.pct.toFixed(1)}%)${extra ? `, ${x.pct.toFixed(1)}% with exemptions` : ""}">
        <span class="clabel">${esc(shortName(c.name, 26))}</span>
        <span class="track"><span class="seg fill-${r.status}" style="width:${r.pct}%"></span>${extra ? `<span class="seg fill-ex" style="width:${extra}%"></span>` : ""}<span class="line75"></span></span>
        <span class="cval">${Math.round(r.pct)}%${extra ? `&rarr;${Math.round(x.pct)}%` : ""}</span>
      </div>`;
    })
    .join("");
  const pctChart = `<div class="chart">
      <h3 class="chart-h">Attendance by subject</h3>
      <div class="crows">${pctRows}</div>
      <div class="legend"><span><i class="key fill-safe"></i>LMS (colour = status)</span><span><i class="key fill-ex"></i>Exemptions</span><span><i class="key key-line"></i>75%</span></div>
    </div>`;

  const leaveRows = rows
    .map(({ c, r, x }) => {
      const cells = [];
      for (let i = 0; i < Math.max(r.maxMiss, x.missed + x.used); i++) {
        let cls = "cell-free";
        if (i < x.missed) cls = i < r.maxMiss ? "cell-used" : "cell-over";
        else if (i < x.missed + x.used) cls = "cell-ex";
        cells.push(`<i class="cell ${cls}"></i>`);
      }
      return `<div class="crow" title="${esc(c.name)}: ${r.maxMiss} absences allowed, ${x.missed} counted, ${x.used} exempted">
        <span class="clabel">${esc(shortName(c.name, 26))}</span><span class="cells">${cells.join("")}</span>
        <span class="cval">${x.canMiss < 0 ? `<b class="st-lost">over ${-x.canMiss}</b>` : `<b>${x.canMiss}</b> left`}</span>
      </div>`;
    })
    .join("");
  const leaveChart = `<div class="chart">
      <h3 class="chart-h">Leaves left <span class="muted">(1 square = 1 class you may miss)</span></h3>
      <div class="crows">${leaveRows}</div>
      <div class="legend"><span><i class="key cell cell-used"></i>Counted</span><span><i class="key cell cell-ex"></i>Exempted</span><span><i class="key cell cell-free"></i>Free</span><span><i class="key cell cell-over"></i>Over</span></div>
    </div>`;
  host.innerHTML = overall + pctChart + leaveChart;
}

/* ---------- subject cards ---------- */

function verdict(r) {
  if (r.status === "idle") return `Needs ${r.required} of ${r.planned}. Fetch from LMS or tap ✎ to enter numbers.`;
  if (r.status === "lost") return `Missed ${r.missed}, limit ${r.maxMiss}. Can't reach ${r.required}/${r.planned} even attending every class left.`;
  if (r.status === "critical") return `Don't miss any more — attend all ${classes(r.remaining)} left.`;
  return `Can miss ${classes(r.canMiss)} more · attend ${r.needMore} of ${r.remaining} left.`;
}
function bar(r) {
  const P = Math.max(r.planned, r.held) || 1;
  const a = (r.attended / P) * 100,
    m = (r.missed / P) * 100;
  return `<div class="pbar" title="Attended ${r.attended} · missed ${r.missed} · need ${r.required}">
    <span class="seg fill-safe" style="width:${a}%"></span><span class="seg" style="width:${Math.max(0, 100 - a - m)}%"></span><span class="seg fill-lost" style="width:${m}%"></span>
    <span class="mark" style="left:${(r.required / P) * 100}%"></span></div>`;
}

function renderSubjects() {
  const p = prof();
  const list = activeCourses(p).filter((c) => p.showProjects || (c.track && c.credits > 0));
  const host = $("subjects");
  if (!list.length) return void (host.innerHTML = `<p class="muted">No subjects for this semester.</p>`);
  host.innerHTML = list
    .map((c) => {
      const cr = `${c.credits} cr`;
      if (!c.track || !c.credits)
        return `<article class="subj noclass"><div class="subj-head"><div><h3>${esc(c.name)}</h3><p class="meta">${c.code} · ${cr}${c.elective ? " · elective" : ""}</p></div><span class="tag">No lectures</span></div></article>`;
      const rec = p.records[recKey(c.code)] || {};
      const ex = exemptCount(c.code);
      const r = calc(c, rec);
      const x = calc(c, rec, ex);
      const pct = (v) => (v == null ? "—" : `${v.toFixed(1)}%`);
      const miss = (v) => (v.status === "idle" ? v.maxMiss : v.canMiss < 0 ? `<b class="st-lost">over ${-v.canMiss}</b>` : v.canMiss);
      const open = openNums.has(c.code);
      return `<article class="subj s-${r.status}" data-code="${c.code}">
        <div class="subj-head">
          <div class="subj-t"><h3>${esc(c.name)}</h3><p class="meta">${c.code} · ${cr} · need ${r.required}/${r.planned}${c.elective ? " · elective" : ""}</p></div>
          <div class="subj-p"><b class="big st-${r.status}" title="${STATUS_LABEL[r.status]}">${r.pct == null ? "—" : Math.round(r.pct) + "%"}</b></div>
        </div>
        ${bar(r)}
        <table class="mini">
          <tr><th></th><th>LMS</th><th>+ Exempt (${ex})</th></tr>
          <tr><td>Attended</td><td>${r.attended}/${r.held} <span class="muted">${pct(r.pct)}</span></td><td>${x.attended}/${x.held} <span class="muted">${pct(x.pct)}</span></td></tr>
          <tr><td>Can miss</td><td>${miss(r)}</td><td>${miss(x)}</td></tr>
          <tr><td>Must attend</td><td>${r.needMore}/${r.remaining}</td><td>${x.needMore}/${x.remaining}</td></tr>
          <tr><td>Status</td><td><span class="tag st-${r.status}">${STATUS_LABEL[r.status]}</span></td><td><span class="tag st-${x.status}">${STATUS_LABEL[x.status]}</span></td></tr>
        </table>
        <p class="verdict st-${r.status}">${verdict(r)}</p>
        ${r.held && r.pct < 75 && r.status !== "lost" ? `<p class="small st-warn">Under 75% of classes held — attend the next ${classes(r.catchUp)} in a row to recover.</p>` : ""}
        ${ex && x.used < ex ? `<p class="small st-warn">${ex} exemption(s) logged but only ${r.missed} absence(s) recorded, so ${x.used} counted.</p>` : ""}
        <div class="acts">
          <button class="btn sm" data-act="present" type="button" title="Log a class you attended">+ Present</button>
          <button class="btn sm" data-act="absent" type="button" title="Log a class you missed">+ Absent</button>
          <button class="btn sm icon" data-act="undo" type="button" title="Undo the last class logged" aria-label="Undo">&#8630;</button>
          <button class="btn sm" data-act="exempt" type="button" title="Log an exemption for this subject">+ Exempt</button>
          <button class="btn sm icon" data-act="nums" type="button" title="Edit numbers" aria-label="Edit numbers" aria-expanded="${open}">&#9998;</button>
        </div>
        <div class="nums" ${open ? "" : "hidden"}>
          <label>Attended<input type="number" min="0" inputmode="numeric" data-field="attended" value="${rec.attended ?? ""}" placeholder="0" /></label>
          <label>Held<input type="number" min="0" inputmode="numeric" data-field="held" value="${rec.held ?? ""}" placeholder="0" /></label>
          <label>Planned<input type="number" min="1" inputmode="numeric" data-field="planned" value="${rec.planned ?? ""}" placeholder="${c.credits * POLICY.sessionsPerCredit}" /></label>
        </div>
      </article>`;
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
  updateRecord(input.closest(".subj").dataset.code, { [input.dataset.field]: input.value === "" ? "" : Math.max(0, parseInt(input.value, 10)) });
  renderNumbers();
});

$("subjects").addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;
  const code = btn.closest(".subj").dataset.code;
  const act = btn.dataset.act;
  if (act === "exempt") return openExDialog(null, code);
  if (act === "nums") {
    openNums.has(code) ? openNums.delete(code) : openNums.add(code);
    return renderSubjects();
  }
  const rec = prof().records[recKey(code)] || {};
  const a = Number(rec.attended) || 0;
  const h = Math.max(a, Number(rec.held) || 0);
  const log = [...(rec.log || [])];
  if (act === "present") updateRecord(code, { attended: a + 1, held: h + 1, log: [...log, "P"].slice(-50) });
  else if (act === "absent") updateRecord(code, { attended: a, held: h + 1, log: [...log, "A"].slice(-50) });
  else if (act === "undo") {
    const last = log.pop();
    if (!last) return toast("Nothing to undo for this subject.", "info");
    updateRecord(code, { attended: last === "P" ? Math.max(0, a - 1) : a, held: Math.max(0, h - 1), log });
  }
  renderNumbers();
});

/* =========================================================
   Exemptions: online storage per PRN
   ========================================================= */

const slotKey = (x) => `${x.sem}|${x.code}|${x.date}|${x.session}`;
const slotOrder = (x) => `${x.date}|${String(SESSIONS.indexOf(x.session)).padStart(2, "0")}`; // chronological within a day
const toPayload = (x) => ({ sem: x.sem, code: x.code, date: x.date, session: x.session, purpose: x.purpose, details: x.details || "" });
let editingId = null;
let cloudState = "local"; // local | syncing | online | error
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
    p.session = null;
    save();
    cloudState = "local";
    cloudNote = data.error || "";
  }
  if (!data.ok) throw new Error(data.error || "Request failed");
  return data;
}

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
    const up = p.exemptions.filter((x) => !x.remote && !online.has(slotKey(x)));
    for (const x of up) items.push((await cloudApi("POST", toPayload(x))).item);
    p.exemptions = items.map((x) => ({ ...x, remote: true }));
    cloudState = "online";
    cloudNote = up.length ? `Uploaded ${up.length} exemption(s) saved on this device.` : "";
    save();
  } catch (err) {
    if (cloudState !== "local") cloudState = "error";
    cloudNote = err.message;
  }
  render();
}

function cloudBadge() {
  const p = prof();
  if (cloudState === "syncing") return `<p class="cloud">&#8987; Syncing with PRN ${esc(store.current)}…</p>`;
  if (p.session && cloudState === "online")
    return `<p class="cloud on">&#9729; Saved online to your PRN &middot; available on any device after a password login <button class="linkbtn" type="button" data-cloud-refresh>Refresh</button>${
      cloudNote ? `<br><span class="small">${esc(cloudNote)}</span>` : ""
    }</p>`;
  if (p.session && cloudState === "error") return `<p class="cloud err">&#9888; Online storage unreachable: ${esc(cloudNote)} <button class="linkbtn" type="button" data-cloud-refresh>Retry</button></p>`;
  return `<p class="cloud off">&#128190; On this device only${cloudNote ? ` (${esc(cloudNote)})` : ""}. Log in with your LMS password to keep exemptions online for your PRN.</p>`;
}

const sortedEx = (p = prof()) => [...p.exemptions].sort((a, b) => slotOrder(b).localeCompare(slotOrder(a)));

function renderExemptions() {
  const p = prof();
  const all = sortedEx(p);
  const n = all.length;
  $("tabExCount").textContent = n ? n : "";
  $("sideExCount").textContent = n ? `(${n})` : "";
  $$(".cloud-slot").forEach((el) => (el.innerHTML = cloudBadge()));
  const busy = cloudState === "syncing" ? "disabled" : "";
  const empty = `<p class="muted small empty">No exemptions yet. Add one whenever you miss a class for an approved activity.</p>`;
  const semTag = (e) => (e.sem === p.sem ? "" : ` <span class="muted">(Sem ${e.sem})</span>`);

  // compact list on the dashboard
  $("exMini").innerHTML = n
    ? `<ul class="ex-mini">${all
        .map(
          (e) => `<li class="${e.sem === p.sem ? "" : "dim"} ${e.id === editingId ? "editing" : ""}">
          <div class="ex-txt"><b>${esc(shortName(courseName(e.sem, e.code), 34))}</b>${semTag(e)}<span class="muted small">${fmtShort(e.date)} · ${esc(shortSession(e.session))} · ${esc(e.purpose)}</span></div>
          <div class="ex-btns"><button class="btn sm icon" type="button" data-ex-edit="${e.id}" title="Edit" aria-label="Edit" ${busy}>&#9998;</button>
          <button class="btn sm icon" type="button" data-ex-remove="${e.id}" title="Remove" aria-label="Remove" ${busy}>&times;</button></div>
        </li>`
        )
        .join("")}</ul>`
    : empty;

  // full table in the Exemptions tab
  $("exFull").innerHTML = n
    ? `<div class="tbl-wrap"><table class="grid ex-table">
        <thead><tr><th>#</th><th>Date</th><th>Session</th><th>Subject</th><th>Reason</th><th>Details</th><th></th></tr></thead>
        <tbody>${all
          .map(
            (e, i) => `<tr class="${e.sem === p.sem ? "" : "dim"} ${e.id === editingId ? "editing" : ""}">
            <td data-l="#">${i + 1}</td><td data-l="Date" class="nowrap">${fmtDate(e.date)}</td><td data-l="Session" class="nowrap">${esc(e.session)}</td>
            <td data-l="Subject">${esc(courseName(e.sem, e.code))}${semTag(e)}</td><td data-l="Reason">${esc(e.purpose)}</td><td data-l="Details">${esc(e.details || "")}</td>
            <td class="nowrap acts-cell"><button class="btn sm" type="button" data-ex-edit="${e.id}" ${busy}>Edit</button>
              <button class="btn sm" type="button" data-ex-remove="${e.id}" ${busy}>Remove</button></td>
          </tr>`
          )
          .join("")}</tbody></table></div>`
    : empty;
}

/* ---------- add / edit dialog ---------- */

let dlgSem = null;
function openExDialog(id = null, presetCode = null) {
  const p = prof();
  const x = id ? p.exemptions.find((e) => e.id === id) : null;
  if (x?.remote && !p.session)
    return toast("This exemption is stored online for your PRN. Log out and log in with your LMS password to change it.", "warn", true);
  editingId = x ? x.id : null;
  dlgSem = x ? x.sem : p.sem;
  const subjects = trackable(p, dlgSem);
  if (x && !subjects.some((c) => c.code === x.code)) subjects.push({ code: x.code, name: courseName(x.sem, x.code) });
  $("exSubject").innerHTML = `<option value="">Choose subject</option>` + subjects.map((c) => `<option value="${c.code}">${esc(c.name)}</option>`).join("");
  if (!$("exSession").options.length) {
    $("exSession").innerHTML = `<option value="">Choose session</option>` + SESSIONS.map((s) => `<option>${s}</option>`).join("");
    $("reasonList").innerHTML = PURPOSES.map((s) => `<option value="${esc(s)}"></option>`).join("");
  }
  $("exSubject").value = x?.code || presetCode || "";
  $("exDate").value = x?.date || today();
  $("exSession").value = x?.session || "";
  $("exPurpose").value = x?.purpose || "";
  $("exDetails").value = x?.details || "";
  $("exDlgTitle").textContent = x ? "Edit exemption" : "Add exemption";
  $("exDlgSem").textContent = `Semester ${dlgSem} · ${p.session ? "saves online to your PRN" : "saves on this device"}`;
  $("exDlgMsg").hidden = true;
  $("exDialog").showModal();
  renderExemptions();
}
$("exDialog").addEventListener("close", () => {
  editingId = null;
  renderExemptions();
});

$("exForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const p = prof();
  const entry = { sem: dlgSem, code: $("exSubject").value, date: $("exDate").value, session: $("exSession").value, purpose: $("exPurpose").value, details: $("exDetails").value.trim() };
  const fail = (m) => {
    $("exDlgMsg").hidden = false;
    $("exDlgMsg").className = "msg err";
    $("exDlgMsg").textContent = m;
  };
  if (!entry.code || !entry.date || !entry.session || !entry.purpose) return fail("Fill in subject, date, session and reason.");
  if (p.exemptions.some((x) => x.id !== editingId && slotKey(x) === slotKey(entry))) return fail("You already have an exemption for that subject, date and session.");
  const btn = $("exSave");
  btn.disabled = true;
  btn.textContent = "Saving…";
  try {
    if (editingId) {
      const prev = p.exemptions.find((x) => x.id === editingId);
      let updated = { ...prev, ...entry, updated: new Date().toISOString() };
      if (p.session && prev?.remote) updated = { ...(await cloudApi("PUT", toPayload(entry), editingId)).item, remote: true };
      p.exemptions = p.exemptions.map((x) => (x.id === editingId ? updated : x));
      toast(`Exemption updated${p.session ? " online" : ""}.`, "ok");
    } else {
      let item = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...entry, added: new Date().toISOString() };
      if (p.session) item = { ...(await cloudApi("POST", toPayload(entry))).item, remote: true };
      p.exemptions.push(item);
      showBannerAgain();
      toast(`Exemption saved for ${esc(courseName(entry.sem, entry.code))} on ${fmtDate(entry.date)}${p.session ? " (online)" : ""}.`, "ok");
    }
    save();
    $("exDialog").close();
    render();
  } catch (err) {
    fail(`Couldn't save: ${err.message}. Nothing was changed.`);
  } finally {
    btn.disabled = false;
    btn.textContent = "Save";
  }
});

/* ---------- list actions (dashboard + tab) ---------- */

document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-ex-add]")) return openExDialog();
  const ed = e.target.closest("[data-ex-edit]");
  if (ed) return openExDialog(ed.dataset.exEdit);
  if (e.target.closest("[data-cloud-refresh]")) return cloudPull();
  const rm = e.target.closest("[data-ex-remove]");
  if (!rm) return;
  const p = prof();
  const x = p.exemptions.find((v) => v.id === rm.dataset.exRemove);
  if (!x) return;
  if (x.remote && !p.session) return toast("This exemption is stored online for your PRN. Log out and log in with your LMS password to remove it.", "warn", true);
  const ok = await confirmBox(
    "Remove exemption",
    `Remove <b>${esc(courseName(x.sem, x.code))}</b> on ${fmtDate(x.date)} (${esc(x.session)})?<br><span class="small muted">Do this once the academic department has updated it on the LMS.</span>`,
    "Remove"
  );
  if (!ok) return;
  try {
    if (p.session && x.remote) await cloudApi("DELETE", null, x.id);
    p.exemptions = p.exemptions.filter((v) => v.id !== x.id);
    save();
    render();
    toast("Exemption removed.", "ok");
  } catch (err) {
    toast(`Couldn't remove: ${esc(err.message)}.`, "err", true);
  }
});

/* ---------- copy in the exemption-sheet format ---------- */

const SHEET_HEADER = ["Sr. No", "PRN", "Students Name", "Date ", "Time", "Course Name", "Reason"];
const ddmmyyyy = (iso) => iso.split("-").reverse().join("/");
const sheetTime = (slot) => slot.replace(/\b0(\d):/g, "$1:").replace(/\b(am|pm)\b/g, (m) => m.toUpperCase());
const courseLabel = (x, p = prof()) => {
  const name = courseName(x.sem, x.code, p);
  const fac = (p.faculty || {})[x.code];
  return fac ? `${name} - ${fac}` : name;
};
const reasonText = (x) => (x.details ? `${x.purpose} (${x.details})` : x.purpose);

function copyText() {
  const p = prof();
  const start = Math.max(1, parseInt($("cpStart").value, 10) || 1);
  const name = $("cpName").value.trim();
  const list = [...p.exemptions]
    .filter((x) => $("cpRange").value === "all" || x.sem === p.sem)
    .sort((a, b) => slotOrder(a).localeCompare(slotOrder(b)));
  const rows = list.map((x, i) => [start + i, store.current, name, ddmmyyyy(x.date), sheetTime(x.session), courseLabel(x), reasonText(x)]);
  if ($("cpHeader").checked) rows.unshift(SHEET_HEADER);
  return { text: rows.map((r) => r.join("\t")).join("\n"), list };
}
function refreshCopy() {
  const p = prof();
  const { text, list } = copyText();
  $("cpPreview").value = text;
  const lines = text.split("\n").map((l) => l.split("\t"));
  const head = $("cpHeader").checked ? lines.shift() : null;
  $("cpTable").innerHTML = `<table class="grid">${head ? `<thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>` : ""}<tbody>${lines
    .map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
  const missing = [...new Set(list.filter((x) => !(p.faculty || {})[x.code]).map((x) => courseName(x.sem, x.code)))];
  $("cpNote").innerHTML =
    `${list.length} exemption(s). Tab-separated, so it pastes straight into Excel or Google Sheets columns.` +
    (missing.length ? ` <b>No faculty name yet for:</b> ${missing.map(esc).join(", ")} &mdash; add them in <button class="linkbtn" type="button" data-goto="setup" data-dlg-close="copyDialog">Electives &amp; Info</button>.` : "") +
    ($("cpName").value.trim() ? "" : " <b>Add your name</b> for the Students Name column.");
}
$("exCopy").addEventListener("click", () => {
  const p = prof();
  if (!p.exemptions.length) return toast("No exemptions to copy yet.", "info");
  $("cpName").value = p.studentName || "";
  $("cpPreview").hidden = true;
  refreshCopy();
  $("copyDialog").showModal();
});
["cpName", "cpStart", "cpRange", "cpHeader"].forEach((id) => $(id).addEventListener("input", refreshCopy));
$("cpRange").addEventListener("change", refreshCopy);
$("cpName").addEventListener("change", () => {
  prof().studentName = $("cpName").value.trim();
  save();
  renderDetails();
});
$("cpCopy").addEventListener("click", async () => {
  const text = copyText().text;
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch {
    const ta = $("cpPreview");
    ta.focus();
    ta.select();
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
  }
  if (ok) {
    $("copyDialog").close();
    toast("Copied — paste it into your exemption sheet.", "ok");
  } else {
    $("cpPreview").hidden = false;
    $("cpPreview").focus();
    $("cpPreview").select();
    $("cpNote").innerHTML = "<b>Couldn't copy automatically.</b> The text is selected in the box above &mdash; press Ctrl+C (or long-press &rarr; Copy).";
  }
});

/* ---------- paste rows from the exemption sheet ---------- */

function parseSheetDate(v) {
  v = String(v || "").trim();
  let m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(v);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    const iso = `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    return isNaN(Date.parse(iso)) ? null : iso;
  }
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m && !isNaN(Date.parse(v)) ? v : null;
}
// Match on the start time, so "11:15 AM to 12:45 AM" (a common typo) still finds 11:15 am to 12:45 pm.
function parseSheetTime(v) {
  const m = /(\d{1,2})[:.](\d{2})\s*([ap])\.?\s*m/i.exec(String(v || ""));
  if (!m) return null;
  const startKey = `${m[1].padStart(2, "0")}:${m[2]} ${m[3].toLowerCase()}m`;
  return SESSIONS.find((s) => s.startsWith(startKey)) || null;
}
// "Legal Aspects of Business - Dr. X" -> course + faculty. Tries each " - " split, keeps the best match.
function parseSheetCourse(v) {
  const parts = String(v || "").split(/\s+[-–—]\s+/);
  const courses = allBatchCourses(prof().batch);
  let best = null;
  for (let k = parts.length; k >= 1; k--) {
    const label = parts.slice(0, k).join(" - ");
    for (const c of courses) {
      const sc = similarity(label, c.name) + (c.sem === prof().sem ? 0.02 : 0) + (norm(label) === norm(c.name) ? 1 : 0);
      if (!best || sc > best.sc) best = { c, sc, faculty: parts.slice(k).join(" - ").trim() };
    }
  }
  return best && best.sc >= 0.6 ? best : null;
}

let pasteRows = [];
function parseSheetRows(text) {
  const p = prof();
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const split = (l) => (l.includes("\t") ? l.split("\t") : l.split(/\s{2,}|\s*\|\s*/)).map((x) => x.trim());
  let idx = { sr: 0, prn: 1, name: 2, date: 3, time: 4, course: 5, reason: 6 };
  const out = [];
  const seen = new Set(p.exemptions.map(slotKey));
  lines.forEach((line) => {
    let cells = split(line);
    if (cells.some((c) => /^prn$/i.test(c)) || cells.some((c) => /course\s*name/i.test(c))) {
      const find = (re) => cells.findIndex((c) => re.test(c));
      idx = { sr: find(/^sr/i), prn: find(/^prn$/i), name: cells.findIndex((c) => /name/i.test(c) && !/course/i.test(c)), date: find(/^date/i), time: find(/^time|session/i), course: find(/course/i), reason: find(/reason|purpose/i) };
      return; // header row
    }
    if (cells.length === 6 && idx.sr === 0) cells = ["", ...cells]; // no Sr. No column
    const get = (k) => (idx[k] >= 0 ? cells[idx[k]] || "" : "");
    const row = { raw: line, name: get("name"), prn: get("prn").replace(/\D/g, ""), reason: get("reason") };
    row.date = parseSheetDate(get("date"));
    row.session = parseSheetTime(get("time"));
    row.match = parseSheetCourse(get("course"));
    row.courseText = get("course");
    if (row.prn && row.prn !== store.current) row.status = `different PRN (${row.prn})`;
    else if (!row.date) row.status = "date not understood";
    else if (!row.session) row.status = "time not understood";
    else if (!row.match) row.status = "course not recognised";
    else if (!row.reason) row.status = "no reason";
    else {
      row.entry = { sem: row.match.c.sem, code: row.match.c.code, date: row.date, session: row.session, purpose: row.reason.slice(0, 60), details: row.reason.slice(60).trim() };
      if (seen.has(slotKey(row.entry))) row.status = "already in your list";
      else {
        seen.add(slotKey(row.entry));
        row.status = "new";
      }
    }
    out.push(row);
  });
  return out;
}
function renderPastePreview() {
  pasteRows = parseSheetRows($("peText").value);
  const n = pasteRows.filter((r) => r.status === "new").length;
  $("peImport").disabled = !n;
  $("peImport").textContent = n ? `Add ${n} exemption(s)` : "Add exemptions";
  if (!pasteRows.length) return void ($("pePreview").innerHTML = "");
  $("pePreview").innerHTML = `<div class="tbl-wrap"><table class="grid pe-table"><thead><tr><th>Date</th><th>Time</th><th>Course</th><th>Reason</th><th>Status</th></tr></thead><tbody>${pasteRows
    .map(
      (r) => `<tr><td class="nowrap">${r.date ? fmtDate(r.date) : "?"}</td><td class="nowrap">${r.session ? esc(sheetTime(r.session)) : "?"}</td>
      <td>${r.match ? `${esc(r.match.c.name)} <span class="muted">(Sem ${r.match.c.sem})</span>` : esc(r.courseText)}</td><td>${esc(r.reason)}</td>
      <td class="${r.status === "new" ? "pe-ok" : r.status === "already in your list" ? "pe-skip" : "pe-bad"}">${esc(r.status)}</td></tr>`
    )
    .join("")}</tbody></table></div>`;
}
$("exPasteOpen").addEventListener("click", () => {
  $("peText").value = "";
  renderPastePreview();
  $("pasteExDialog").showModal();
  $("peText").focus();
});
$("peText").addEventListener("input", renderPastePreview);
$("peImport").addEventListener("click", async () => {
  const p = prof();
  const rows = pasteRows.filter((r) => r.status === "new");
  const btn = $("peImport");
  btn.disabled = true;
  btn.textContent = "Adding…";
  let added = 0;
  try {
    for (const r of rows) {
      let item = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...r.entry, added: new Date().toISOString() };
      if (p.session) item = { ...(await cloudApi("POST", toPayload(r.entry))).item, remote: true };
      p.exemptions.push(item);
      added++;
      // learn details from the sheet
      if (r.match.faculty) p.faculty = { ...(p.faculty || {}), [r.match.c.code]: (p.faculty || {})[r.match.c.code] || r.match.faculty };
      if (r.name && !p.studentName) p.studentName = r.name;
      if (r.match.c.elective) {
        const set = new Set(p.electives[r.match.c.sem] || []);
        set.add(r.match.c.code);
        p.electives[r.match.c.sem] = [...set];
      }
    }
    $("pasteExDialog").close();
    toast(`Added ${added} exemption(s)${p.session ? " and saved them online" : ""}.`, "ok");
  } catch (err) {
    toast(`Added ${added} of ${rows.length}; then failed: ${esc(err.message)}`, "err", true);
  } finally {
    showBannerAgain();
    save();
    render();
    btn.disabled = false;
  }
});

/* ---------- name + faculty (Electives & Info) ---------- */

function renderDetails() {
  const p = prof();
  if (document.activeElement !== $("studentName")) $("studentName").value = p.studentName || "";
  const list = trackable(p);
  $("facultyList").innerHTML = list.length
    ? `<p class="small" style="font-weight:600">Faculty (Semester ${p.sem})</p>` +
      list
        .map((c) => `<label><span>${esc(c.name)}</span><input data-faculty="${c.code}" maxlength="60" placeholder="e.g. Dr. Name Surname" value="${esc((p.faculty || {})[c.code] || "")}" /></label>`)
        .join("")
    : "";
}
$("studentName").addEventListener("change", (e) => {
  prof().studentName = e.target.value.trim();
  save();
});
$("facultyList").addEventListener("change", (e) => {
  const inp = e.target.closest("[data-faculty]");
  if (!inp) return;
  const p = prof();
  p.faculty = { ...(p.faculty || {}) };
  const v = inp.value.trim();
  if (v) p.faculty[inp.dataset.faculty] = v;
  else delete p.faculty[inp.dataset.faculty];
  save();
});

/* =========================================================
   Electives + device session
   ========================================================= */

function renderElectives() {
  const p = prof();
  const sd = semData(p);
  if (!sd.electives.length) return void ($("electives").innerHTML = `<p class="muted small">Semester ${p.sem} has no electives.</p>`);
  const picked = new Set(p.electives[p.sem] || []);
  const cr = [...picked].map((code) => sd.electives.find((e) => e.code === code)?.credits || 0).reduce((s, v) => s + v, 0);
  $("electives").innerHTML = `<p class="muted small">Tick the electives you're taking &middot; <b>${cr}/${sd.electiveCredits}</b> credits chosen</p>
    <div class="elec-list">${sd.electives
      .map((e) => `<label class="chk"><input type="checkbox" data-elective="${e.code}" ${picked.has(e.code) ? "checked" : ""} /> ${esc(e.name)} <span class="muted small">${e.credits} cr</span></label>`)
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

function renderSessionInfo() {
  const p = prof();
  if (!p) return;
  const saved = p.saved !== false;
  $("sessionInfo").innerHTML = `
    <p class="small"><b>Automatic refresh:</b> ${
      p.vault
        ? "on &mdash; attendance is fetched from the LMS when you open the site and every 10 minutes while it's open. Your password is kept here only in encrypted form."
        : "off &mdash; tick <i>Keep me signed in</i> when you log in or fetch, to turn it on."
    }</p>
    ${p.vault ? `<button class="btn sm" type="button" id="autoOff">Turn off &amp; delete saved sign-in</button>` : ""}
    <p class="small"><b>Session:</b> ${saved ? "saved on this device &mdash; reopening the link takes you straight in." : "not saved &mdash; cleared when you close this tab."}</p>
    <p class="small">${p.session ? "&#9729; Exemptions sync online for this PRN." : "&#128190; Exemptions are on this device only (log in with your password to sync)."}</p>
    <button class="btn sm" type="button" id="toggleSave">${saved ? "Don't keep this session on this device" : "Keep this session on this device"}</button>`;
  const off = $("autoOff");
  if (off)
    off.onclick = async () => {
      if (!(await confirmBox("Turn off automatic refresh", "Delete the encrypted sign-in from this device? You'll need your password to fetch from the LMS again.", "Turn off"))) return;
      p.vault = null;
      save();
      renderSessionInfo();
      renderSyncStatus();
      toast("Automatic refresh turned off and saved sign-in deleted.", "ok");
    };
  $("toggleSave").onclick = async () => {
    if (saved && !(await confirmBox("Don't keep session", "Stop keeping this session on this device? It will be cleared when you close the tab.", "Don't keep"))) return;
    p.saved = !saved;
    save();
    renderSessionInfo();
  };
}

/* =========================================================
   LMS fetch + import
   ========================================================= */

let pendingImport = null;

async function fetchLms(body) {
  try {
    const res = await fetch("/api/attendance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await res.json().catch(() => ({ ok: false, error: `Server error (${res.status})` }));
  } catch (err) {
    return { ok: false, error: `Could not reach the server: ${err.message}` };
  }
}

/* ---------- automatic refresh ---------- */

let refreshing = false;
let lastAttempt = 0;
let lastImport = null; // most recent LMS tables, for "Review matches"
let refreshNote = "";

const ago = (iso) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
};
function renderSyncStatus() {
  const p = prof();
  if (!p) return;
  const when = refreshing ? "Refreshing from LMS…" : p.lastSync ? `LMS updated ${ago(p.lastSync)}` : "Not fetched from LMS yet";
  const auto = p.vault ? " · auto-refresh every 10 min" : "";
  $("sbSync").textContent = when + auto + (refreshNote ? ` · ${refreshNote}` : "");
  $("syncOpen").title = p.vault ? "Refresh from the LMS now" : "Fetch attendance from the LMS";
}

async function autoRefresh(mode = "auto") {
  const p = prof();
  if (!p?.vault || refreshing) return;
  refreshing = true;
  lastAttempt = Date.now();
  renderSyncStatus();
  const data = await fetchLms({ vault: p.vault });
  refreshing = false;
  if (prof() !== p) return; // logged out meanwhile
  handleFetchResult(data, mode);
}

// Check every 30 s; refresh when the last update is 10 min old. Phones pause timers in
// the background, so also check whenever the page becomes visible again.
function tick() {
  const p = prof();
  if (!p || $("appView").hidden) return;
  renderSyncStatus();
  if (!p.vault || refreshing || document.hidden) return;
  const last = Math.max(Date.parse(p.lastSync || 0) || 0, lastAttempt);
  if (Date.now() - last >= REFRESH_MS) autoRefresh();
}
setInterval(tick, 30000);
document.addEventListener("visibilitychange", () => !document.hidden && tick());

function handleFetchResult(data, mode = "manual") {
  const p = prof();
  const quiet = mode === "auto";
  if (data.vault) p.vault = data.vault;
  if (data.session) {
    p.session = data.session;
    cloudPull();
  } else if (data.ok) {
    cloudState = "local";
    cloudNote = "online storage isn't switched on for this site yet";
  }
  if (!data.ok) {
    if (data.code === "VAULT_INVALID" || (data.code === "LOGIN_FAILED" && mode !== "login" && p.vault)) {
      p.vault = null;
      refreshNote = "";
      save();
      renderSyncStatus();
      return toast(`Automatic refresh stopped: ${esc(String(data.error || "sign-in failed").replace(/\.?\s*$/, "."))} Tap <b>LMS</b> and enter your password to fetch again.`, "warn", true);
    }
    save();
    refreshNote = quiet ? `last try failed ${new Date().toLocaleTimeString("en-IN", { timeStyle: "short" })}` : "";
    renderSyncStatus();
    if (!quiet) toast(`Couldn't fetch from the LMS: ${esc(data.error || "unknown error")}. You can enter numbers with ✎ or use <b>Paste table</b>.`, "err", true);
    return;
  }
  refreshNote = "";
  const imp = buildImport(data.tables || [], "the LMS attendance report");
  if (!imp) {
    save();
    renderSyncStatus();
    if (!quiet) toast(`Signed in, but no attendance table was found. Try <b>Paste table</b>.<details><summary>Page text</summary><pre>${esc(data.text || "")}</pre></details>`, "warn", true);
    return;
  }
  lastImport = imp;
  const n = autoApply(imp, { switchSem: mode !== "auto" });
  if (!n) {
    // Couldn't match automatically: let the student map it once.
    pendingImport = imp;
    save();
    render();
    if (!quiet) {
      setTab("dash", false);
      $("importPanel").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return;
  }
  if (!quiet) toast(`Updated ${n} subject(s) from the LMS. <button class="linkbtn" type="button" data-review>Review matches</button>`, "ok");
}

document.addEventListener("click", (e) => {
  if (!e.target.closest("[data-review]") || !lastImport) return;
  pendingImport = withPrefs(lastImport);
  renderImport();
  setTab("dash", false);
  $("importPanel").scrollIntoView({ behavior: "smooth", block: "start" });
});

// Apply the student's saved column choices and subject matches (from "Review matches").
function withPrefs(imp) {
  const prefs = prof().importPrefs;
  const out = { ...imp, cols: { ...imp.cols }, overrides: { ...imp.overrides } };
  if (!prefs) return out;
  for (const [k, name] of Object.entries(prefs.cols || {})) {
    const i = name == null ? -1 : out.header.indexOf(name);
    if (name == null || i >= 0) out.cols[k] = i;
  }
  importRows({ ...out, overrides: {} }).forEach((r) => {
    const o = prefs.overrides?.[norm(r.label)];
    if (o !== undefined) out.overrides[r.idx] = o;
  });
  return out;
}

function autoApply(imp, { switchSem }) {
  const ready = withPrefs(imp);
  const rows = importRows(ready).filter((r) => r.course && r.attended != null && r.held != null);
  if (!rows.length) return 0;
  saveRows(rows, { switchSem });
  return rows.length;
}

function saveRows(rows, { switchSem }) {
  const p = prof();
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
  if (switchSem) p.sem = topSem;
  p.lastSync = new Date().toISOString();
  pendingImport = null;
  showBannerAgain();
  save();
  render();
  return topSem;
}

$$("[data-close]").forEach((b) => b.addEventListener("click", () => ($(b.dataset.close).hidden = true)));
$("syncOpen").addEventListener("click", () => {
  $("pasteBox").hidden = true;
  if (prof().vault) {
    toast("Refreshing from the LMS…");
    return autoRefresh("manual");
  }
  $("syncBox").hidden = !$("syncBox").hidden;
  if (!$("syncBox").hidden) $("sPass").focus();
});
$("pasteOpen").addEventListener("click", () => {
  $("syncBox").hidden = true;
  $("pasteBox").hidden = !$("pasteBox").hidden;
  if (!$("pasteBox").hidden) $("pasteText").focus();
});
$("syncBox").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("syncBtn");
  btn.disabled = true;
  btn.textContent = "Fetching…";
  toast("Signing in to lms.siom.in…");
  const remember = $("sRemember").checked;
  const data = await fetchLms({ username: store.current, password: $("sPass").value, remember });
  $("sPass").value = "";
  btn.disabled = false;
  btn.textContent = "Fetch";
  if (data.ok) $("syncBox").hidden = true;
  if (!remember) prof().vault = null;
  handleFetchResult(data, "manual");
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
      const course = o === "" ? null : o ? allBatchCourses(p.batch).find((c) => `${c.sem}:${c.code}` === o) : matchCourse(r.join(" "), p.batch, p.sem);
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
  const opts = (sel) => `<option value="-1">—</option>` + imp.header.map((h, i) => `<option value="${i}" ${i === sel ? "selected" : ""}>${esc(h)}</option>`).join("");
  const rows = importRows(imp);
  const courses = allBatchCourses(prof().batch);
  const courseOpts = (row) =>
    `<option value="">Ignore this row</option>` +
    courses
      .map((c) => {
        const v = `${c.sem}:${c.code}`;
        return `<option value="${v}" ${row.course && `${row.course.sem}:${row.course.code}` === v ? "selected" : ""}>Sem ${c.sem} · ${esc(c.name)}</option>`;
      })
      .join("");
  const ok = rows.filter((r) => r.course && r.attended != null && r.held != null).length;
  panel.innerHTML = `<div class="panel-head"><h2 class="panel-h">Review LMS data before saving</h2></div>
    <p class="muted small">From ${esc(imp.source)}. Check the columns and fix any subject matched wrongly.</p>
    ${
      imp.tables.length > 1
        ? `<label class="field">Table <select id="impTable">${imp.tables
            .map((t, i) => `<option value="${i}" ${i === imp.tableIndex ? "selected" : ""}>Table ${i + 1} (${t.length} rows): ${esc(t[0].slice(0, 3).join(" / "))}</option>`)
            .join("")}</select></label>`
        : ""
    }
    <div class="colmap">
      <label class="field">Subject<select data-col="subject">${opts(imp.cols.subject)}</select></label>
      <label class="field">Attended<select data-col="attended">${opts(imp.cols.attended)}</select></label>
      <label class="field">Held / total<select data-col="held">${opts(imp.cols.held)}</select></label>
      <label class="field">Absent<select data-col="absent">${opts(imp.cols.absent)}</select></label>
      <label class="field">Percent<select data-col="percent">${opts(imp.cols.percent)}</select></label>
    </div>
    <div class="tbl-wrap"><table class="grid"><thead><tr><th>From LMS</th><th>Att/Held</th><th>Matched subject</th></tr></thead><tbody>
      ${rows
        .map(
          (r) => `<tr class="${r.course ? "" : "dim"}"><td>${esc(r.label)}</td><td class="nowrap">${r.attended ?? "?"}/${r.held ?? "?"}</td>
          <td><select data-row="${r.idx}">${courseOpts(r)}</select></td></tr>`
        )
        .join("")}
    </tbody></table></div>
    <div class="row end"><button class="btn" id="impCancel" type="button">Cancel</button><button class="btn primary" id="impApply" type="button" ${ok ? "" : "disabled"}>Save ${ok} subject(s)</button></div>`;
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
  const imp = pendingImport;
  const rows = importRows(imp).filter((r) => r.course && r.attended != null && r.held != null);
  if (!rows.length) return;
  // Remember the choices so automatic refreshes use them.
  const cols = {};
  for (const [k, i] of Object.entries(imp.cols)) cols[k] = i >= 0 ? imp.header[i] : null;
  const overrides = { ...(p.importPrefs?.overrides || {}) };
  importRows(imp).forEach((r) => {
    if (imp.overrides[r.idx] !== undefined) overrides[norm(r.label)] = imp.overrides[r.idx];
  });
  p.importPrefs = { cols, overrides };
  const topSem = saveRows(rows, { switchSem: true });
  toast(`Saved LMS attendance for ${rows.length} subject(s), semester ${topSem}. Automatic refreshes will use these matches.`, "ok");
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
  if (!text.trim()) return toast("Paste the table first.", "warn");
  const imp = buildImport(parsePasted(text), "your pasted table");
  if (!imp) return toast("Couldn't find rows in that text.", "warn");
  $("pasteBox").hidden = true;
  pendingImport = imp;
  toast("");
  renderImport();
  setTab("dash", false);
  $("importPanel").scrollIntoView({ behavior: "smooth", block: "start" });
});

/* =========================================================
   Start
   ========================================================= */

applyTheme();
if (store.current && !store.profiles[store.current]) store.current = null;
store.current ? startApp() : renderLogin();
