import * as L from "./logic.js";
import { readStatement } from "./statements.js";
import * as D from "./drive.js";

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "").slice(0, 16) : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
const VIEWS = { overview: "Overview", calendar: "Calendar", projects: "Projects", payments: "Payment terms", revenue: "Revenue & profit", statements: "Bank statements" };
const ICON = {
  crit: "!", warn: "•", info: "i",
  folder: '<svg viewBox="0 0 24 24"><rect x="3" y="7" width="13" height="11" rx="2"/><path d="M16 11l5-3v9l-5-3z"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
  alert: '<svg viewBox="0 0 24 24"><path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/></svg>',
  inflow: '<svg viewBox="0 0 24 24"><path d="M12 4v12M7 11l5 5 5-5"/><path d="M5 20h14"/></svg>',
  pig: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
};

const S = {
  data: D.DEFAULT_DATA(), loaded: false,
  view: "overview", q: "", statusFilter: "all",
  miniMonth: null, miniSel: null, bcMonth: null, bcSel: null, revMonth: null,
  editId: null, editTodo: null, money: null, openHist: {}, assignCb: null,
  stmt: null, sync: "local", syncMsg: "", pushTimer: null,
};

/* ---------- storage ---------- */
function get() { return S.data; }
function touch() { S.data.modified = new Date().toISOString(); }
async function mutate(fn, msg) {
  fn(S.data);
  touch();
  await D.saveLocal(S.data);
  schedulePush();
  render();
  if (msg) toast(msg);
}
function schedulePush() {
  if (!D.signedIn()) return;
  clearTimeout(S.pushTimer);
  setSync("syncing");
  S.pushTimer = setTimeout(async () => {
    try { await D.push(S.data); setSync("ok"); }
    catch (e) { setSync(e.code === "auth" ? "auth" : "err", e.message); }
  }, 1500);
}
function setSync(state, msg) {
  S.sync = state;
  S.syncMsg = { ok: "Synced to Google Drive", syncing: "Saving…", err: msg || "Could not sync", auth: "Sign in again to sync", local: "Saved on this device only", off: "Saved on this device only" }[state] || "";
  if (S.view === "calendar") renderSyncBar();
}

/* ---------- derived ---------- */
const projects = () => S.data.projects;
const todos = () => S.data.todos;
const interval = () => L.clampInterval(S.data.settings.interval);
const cur = () => S.data.settings.currency || "MYR";
const money = (n, dec) => L.money(n, cur(), dec);
const derive = p => L.derive(p, interval());
// Record the posting date the first time a project reaches the Posting stage,
// so the insight reminder has a date to count from.
function stampPosted(p) { if (L.isPublished(p.status) && !p.postedOn) p.postedOn = L.todayISO(); }

/* ---------- toast + banner ---------- */
let toastT;
function toast(msg, tone) { const el = $("toast"); el.textContent = msg; el.className = "toast show" + (tone ? " " + tone : ""); clearTimeout(toastT); toastT = setTimeout(() => el.className = "toast", 3400); }
function banner(html) { const b = $("banner"); if (html) { b.innerHTML = html; b.hidden = false; } else b.hidden = true; }

/* ---------- render ---------- */
function render() {
  for (const k of Object.keys(VIEWS)) $("view-" + k).hidden = k !== S.view;
  document.querySelectorAll("[data-nav]").forEach(a => a.setAttribute("aria-current", a.dataset.nav === S.view ? "page" : "false"));
  $("viewTitle").textContent = VIEWS[S.view];
  $("viewSub").textContent = sub(S.view);
  $("btnRmEx").hidden = !projects().some(p => p.example);
  ({ overview: renderOverview, calendar: renderCalendar, projects: renderProjects, payments: renderPayments, revenue: renderRevenue, statements: renderStatements }[S.view])();
}
function sub(v) {
  if (v === "overview") return new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  if (v === "calendar") return "Tap a day to add or edit your own to-dos. Project dates come from each project.";
  if (v === "projects") return "Track each project from shooting through to payment.";
  if (v === "payments") return "Payment due date = project start date + payment term.";
  if (v === "revenue") return "Revenue is money received in the month. Profit is that revenue minus expenses dated the same month.";
  return "Match money received to the projects it pays for.";
}
const loading = () => !S.loaded;

/* ===== OVERVIEW ===== */
function kpi(label, val, subt, tone, icon) {
  return `<div class="kpi panel ${tone || ""}"><div class="kpi-top"><span class="kpi-label">${esc(label)}</span><span class="kpi-ic">${icon}</span></div><div class="kpi-val">${esc(val)}</div><div class="kpi-sub">${esc(subt)}</div></div>`;
}
function renderOverview() {
  const el = $("kpis");
  if (loading()) { el.innerHTML = ["Active projects", "Awaiting payment", "Overdue", "Received, 30 days"].map(l => kpi(l, "—", "Loading…", "", ICON.folder)).join(""); }
  else {
    const t = L.todayDays(); let active = 0, dueWeek = 0, aw = 0, awN = 0, od = 0, odN = 0, rec = 0, recN = 0;
    for (const p of projects()) {
      const d = derive(p);
      if (p.status !== "posted") { active++; if (d.dueIn != null && d.dueIn >= 0 && d.dueIn <= 7) dueWeek++; }
      if (L.unpaid(d) || d.pay === "nodate") { aw += d.balance; awN++; if (d.pay === "overdue") { od += d.balance; odN++; } }
      for (const x of (p.payments || [])) { const pd = L.toDays(x.date); if (pd != null && pd >= t - 30 && pd <= t) { rec += +x.amount || 0; recN++; } }
    }
    el.innerHTML =
      kpi("Active projects", String(active), dueWeek ? L.plural(dueWeek, "deliverable") + " due this week" : "Nothing due this week", "", ICON.folder) +
      kpi("Awaiting payment", money(aw, 0), L.plural(awN, "project") + " not fully paid", "t-yellow", ICON.clock) +
      kpi("Overdue", money(od, 0), odN ? L.plural(odN, "project") + " past term" : "No late payments", "t-crit" + (odN ? " hot" : ""), ICON.alert) +
      kpi("Received, 30 days", money(rec, 0), L.plural(recN, "payment") + " recorded", "t-indigo", ICON.inflow);
  }
  renderReminders(); renderMini(); renderPipeline(); renderDonut(); renderCash();
}
function renderReminders() {
  const ul = $("reminders");
  if (loading()) { ul.innerHTML = '<li class="empty">Loading…</li>'; $("remCount").textContent = "Loading"; return; }
  if (!projects().length) {
    $("remCount").textContent = "No projects";
    ul.innerHTML = `<li class="empty"><strong>Add your first project.</strong> Enter its start date and payment term, and reminders appear here every ${interval()} days until it is paid. <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn primary sm" data-action="new-project">+ New project</button><button type="button" class="btn ghost sm" data-action="examples">Load example projects</button></div></li>`;
    return;
  }
  const list = L.reminders(projects(), interval(), cur());
  $("remCount").textContent = list.length ? list.length + " open" : "All clear";
  if (!list.length) {
    let next = null;
    for (const p of projects()) { const d = derive(p); if (L.unpaid(d) && d.nextCheck && (!next || d.nextCheck < next.date)) next = { date: d.nextCheck, p }; }
    ul.innerHTML = `<li class="empty"><strong>Nothing needs you right now.</strong> ${next ? "Next payment check-in: " + esc(L.fmtDate(next.date)) + " for " + esc(next.p.name) + "." : "Every project with a fee is paid."}</li>`;
    return;
  }
  ul.innerHTML = list.map(r => {
    const p = r.project, id = esc(p.id);
    let a = "";
    if (r.kind === "pay") a = `<button type="button" class="btn yellow sm" data-action="pay" data-id="${id}">Record payment</button><button type="button" class="btn ghost sm" data-action="ack" data-id="${id}">Remind me on ${esc(L.fmtShort(r.d.nextCheck))}</button><button type="button" class="btn ghost sm" data-action="goto-statements">Match a statement</button>`;
    else if (r.kind === "insight") a = `<button type="button" class="btn yellow sm" data-action="insight-done" data-id="${id}">Mark insights sent</button><button type="button" class="btn ghost sm" data-action="edit" data-id="${id}">Open project</button>`;
    else a = `<button type="button" class="btn ghost sm" data-action="edit" data-id="${id}">Update status</button>`;
    return `<li class="rem ${r.sev}"><span class="sev">${ICON[r.sev]}</span><div class="rem-title">${esc(r.title)}<span class="proj">${esc(p.name)}${p.client ? " · " + esc(p.client) : ""}</span></div><div class="rem-text">${esc(r.text)}</div><div class="rem-actions">${a}</div></li>`;
  }).join("");
}
function miniEvents() {
  const ev = {};
  for (const p of projects()) { const d = derive(p); if (p.dueDate) (ev[p.dueDate] = ev[p.dueDate] || []).push({ t: "work", p, d }); if (d.payDue && L.unpaid(d)) (ev[d.payDue] = ev[d.payDue] || []).push({ t: "pay", p, d }); }
  for (const td of todos()) if (td.date && !td.done) (ev[td.date] = ev[td.date] || []).push({ t: "todo", td });
  return ev;
}
function renderMini() {
  if (!S.miniMonth) { const n = new Date(); S.miniMonth = { y: n.getFullYear(), m: n.getMonth() }; }
  const { y, m } = S.miniMonth, t = L.todayISO(), ev = miniEvents();
  const first = Date.UTC(y, m, 1) / 86400000, lead = (new Date(first * 86400000).getUTCDay() + 6) % 7;
  const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  let cells = "";
  for (let i = 0; i < lead; i++) cells += '<span class="cd empty"></span>';
  for (let d = 1; d <= dim; d++) {
    const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`, e = ev[iso] || [];
    const w = e.some(x => x.t === "work"), pp = e.some(x => x.t === "pay"), td = e.some(x => x.t === "todo");
    cells += `<button type="button" class="cd${iso === t ? " today" : ""}${iso === S.miniSel ? " sel" : ""}" data-action="mini-day" data-iso="${iso}"><span>${d}</span><i class="dots">${w ? '<b class="dw"></b>' : ""}${pp ? '<b class="dp"></b>' : ""}${td ? '<b class="dt"></b>' : ""}</i></button>`;
  }
  $("miniTitle").textContent = new Date(Date.UTC(y, m, 1)).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
  $("mini").innerHTML = '<div class="cal-head">' + ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(x => `<span>${x}</span>`).join("") + '</div><div class="cal-grid">' + cells + "</div>";
  const line = (iso, x) => `<li><span class="when">${esc(L.fmtShort(iso))}</span><span>${x.t === "todo" ? "<strong>To-do</strong> · " + esc(x.td.title) : x.t === "work" ? "<strong>Deliverable</strong> · " + esc(x.p.name) : "<strong>Payment</strong> · " + esc(x.p.name) + ' <span class="muted">' + esc(money(x.d.balance)) + "</span>"}</span></li>`;
  let html;
  if (S.miniSel) { const e = ev[S.miniSel] || []; html = e.length ? e.map(x => line(S.miniSel, x)).join("") : `<li><span class="when">${esc(L.fmtShort(S.miniSel))}</span><span class="muted">Nothing due.</span></li>`; }
  else { const keys = Object.keys(ev).filter(k => k >= t).sort().slice(0, 6); const items = []; for (const k of keys) for (const x of ev[k]) if (items.length < 5) items.push(line(k, x)); html = items.length ? items.join("") : '<li><span class="when"></span><span class="muted">No upcoming deadlines.</span></li>'; }
  $("miniDay").innerHTML = html;
}
function renderPipeline() {
  const counts = L.STATUSES.map(([k]) => projects().filter(p => (p.status || "sample_received") === k).length);
  $("pipeTotal").textContent = loading() ? "" : L.plural(projects().length, "project");
  $("pipeline").innerHTML = L.STATUSES.map(([k, l], i) => `<li class="stage${counts[i] ? " has" : ""}"><button type="button" data-action="stage" data-status="${k}"><span class="stage-name">${esc(l)}</span><span class="node"></span><span class="stage-count">${loading() ? "–" : counts[i]}</span></button></li>`).join("");
}
function renderDonut() {
  let billed = 0, got = 0;
  for (const p of projects()) { const d = derive(p); if (d.fee > 0) { billed += d.fee; got += Math.min(d.fee, d.received); } }
  const pct = billed > 0 ? got / billed : 0, r = 56, C = 2 * Math.PI * r;
  $("donut").innerHTML = `<svg class="donut" viewBox="0 0 150 150" role="img" aria-label="${Math.round(pct * 100)}% collected"><circle cx="75" cy="75" r="${r}" fill="none" stroke="var(--teal-soft)" stroke-width="14"/><circle cx="75" cy="75" r="${r}" fill="none" stroke="var(--teal)" stroke-width="14" stroke-linecap="round" stroke-dasharray="${(C * pct).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 75 75)"${pct <= 0 ? ' stroke-opacity="0"' : ""}/><text x="75" y="82" text-anchor="middle" font-size="26" font-weight="600" fill="var(--ink)">${loading() ? "–" : Math.round(pct * 100) + "%"}</text></svg><div class="donut-meta">${billed > 0 ? "<strong>" + esc(money(got, 0)) + "</strong> of " + esc(money(billed, 0)) + " in fees received" : "Add a fee to a project to see collection."}</div>`;
}
function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function renderCash() {
  const now = new Date(), months = [];
  for (let k = -3; k <= 2; k++) { const dt = new Date(now.getFullYear(), now.getMonth() + k, 1); months.push({ key: L.monthKey(dt), label: dt.toLocaleDateString(undefined, { month: "short" }), cur: k === 0, exp: 0, rec: 0 }); }
  const idx = Object.fromEntries(months.map((m, i) => [m.key, i]));
  for (const p of projects()) { const d = derive(p); if (d.payDue && d.fee > 0 && idx[L.ym(d.payDue)] != null) months[idx[L.ym(d.payDue)]].exp += d.fee; for (const x of (p.payments || [])) { const i = idx[L.ym(x.date)]; if (i != null) months[i].rec += +x.amount || 0; } }
  const maxV = niceMax(Math.max(0, ...months.map(m => Math.max(m.exp, m.rec))));
  const W = 720, H = 230, pl = 54, pr = 10, pt = 12, pb = 30, iw = W - pl - pr, ih = H - pt - pb, gw = iw / months.length, bw = Math.min(26, gw * .26);
  const y = v => pt + ih - (v / maxV) * ih;
  let g = "";
  for (let i = 0; i <= 4; i++) { const v = maxV * i / 4, yy = y(v).toFixed(1); g += `<line x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}" stroke="var(--line)"${i ? ' stroke-dasharray="3 4"' : ""}/><text x="${pl - 8}" y="${+yy + 4}" text-anchor="end">${esc(L.compact(v))}</text>`; }
  months.forEach((m, i) => { const cx = pl + gw * i + gw / 2; const bar = (x, v, col, lab) => { const h = Math.max(v > 0 ? 2 : 0, (v / maxV) * ih); return `<rect x="${x.toFixed(1)}" y="${(pt + ih - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="5" fill="${col}"><title>${esc(m.label + " · " + lab + ": " + money(v))}</title></rect>`; }; g += bar(cx - bw - 2, m.exp, "var(--indigo)", "falling due") + bar(cx + 2, m.rec, "var(--teal)", "received") + `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle"${m.cur ? ' class="cur"' : ""}>${esc(m.label)}</text>`; });
  const empty = months.every(m => !m.exp && !m.rec);
  $("cashChart").innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Payments falling due and received by month">${g}</svg>` + (empty && !loading() ? '<p class="chart-empty">Bars appear once projects have fees and payments in these months.</p>' : "");
}

/* ===== shared ===== */
function payPill(d) { const map = { paid: "Paid", partial: "Part paid", due_soon: d.daysLeft === 0 ? "Due today" : "Due in " + d.daysLeft + "d", overdue: "Overdue " + (d.daysLeft != null ? -d.daysLeft : 0) + "d", pending: "Due " + L.fmtShort(d.payDue), nodate: "No start date", nofee: "Fee not set" }; return `<span class="pill p-${d.pay}">${esc(map[d.pay])}</span>`; }

/* ===== PROJECTS ===== */
function renderProjects() {
  const counts = { all: projects().length }; L.STATUSES.forEach(([k]) => counts[k] = projects().filter(p => (p.status || "sample_received") === k).length);
  $("statusChips").innerHTML = [["all", "All"], ...L.STATUSES].map(([k, l]) => `<button type="button" class="chip" data-action="chip" data-status="${k}" aria-pressed="${S.statusFilter === k}">${esc(l)}<span class="c">${counts[k]}</span></button>`).join("");
  const q = S.q.trim().toLowerCase();
  const rows = projects().filter(p => (S.statusFilter === "all" || (p.status || "sample_received") === S.statusFilter) && (!q || [p.name, p.client, p.notes].join(" ").toLowerCase().includes(q)))
    .sort((a, b) => ((a.status === "posted") - (b.status === "posted")) || String(a.dueDate || "9999").localeCompare(String(b.dueDate || "9999")));
  const head = "<thead><tr><th>#</th><th>Project</th><th>Date</th><th>Deliverable due</th><th>Status</th><th>PIC</th><th class='r'>Amount</th><th>Payment</th><th><span class='vh'>Actions</span></th></tr></thead>";
  const COLS = 9;
  let body;
  if (loading()) body = `<tr><td colspan='${COLS}' class='muted'>Loading…</td></tr>`;
  else if (!projects().length) body = `<tr><td colspan='${COLS}'><div class='empty'><strong>No projects yet.</strong> Use “+ New project”.</div></td></tr>`;
  else if (!rows.length) body = `<tr><td colspan='${COLS}' class='muted'>No projects match.</td></tr>`;
  else body = rows.map(p => {
    const d = derive(p), id = esc(p.id), pub = L.isPublished(p.status);
    let due = "—";
    if (p.dueDate) { const cls = pub ? "" : d.dueIn < 0 ? " late" : d.dueIn <= 3 ? " soon" : ""; due = esc(L.fmtDate(p.dueDate)) + `<div class="small${cls}">${pub ? "Published" : esc(L.relDays(d.dueIn))}</div>`; }
    const st = `<select class="st-sel" data-action="set-status" data-id="${id}">${L.STATUSES.map(([k, l]) => `<option value="${k}"${L.normStatus(p.status) === k ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const plats = (p.platforms || []).length ? `<div class="small">${esc((p.platforms || []).join(" · "))}</div>` : "";
    return `<tr><td class="num">${p.number || "—"}</td><td><div class="pname">${esc(p.name)}${p.example ? '<span class="ex">Example</span>' : ""}</div><div class="pclient">${esc(p.client || "")}</div>${plats}</td><td>${esc(L.fmtShort(p.startDate))}</td><td>${due}</td><td>${st}</td><td>${esc(p.pic || "—")}</td><td class="r">${d.fee > 0 ? esc(money(d.fee)) : "—"}</td><td>${payPill(d)}</td><td class="r"><button type="button" class="btn ghost sm" data-action="edit" data-id="${id}">Edit</button></td></tr>`;
  }).join("");
  $("projTable").innerHTML = head + "<tbody>" + body + "</tbody>";
}

/* ===== PAYMENTS ===== */
function renderPayments() {
  const iv = $("setInterval"), c = $("setCurrency");
  if (document.activeElement !== iv) iv.value = interval();
  if (document.activeElement !== c) c.value = cur();
  $("setNotify").checked = !!S.data.settings.notify;
  const head = "<thead><tr><th>Project</th><th class='r'>Fee</th><th class='r'>Term</th><th>Start → payment due</th><th>Time left</th><th class='r'>Received</th><th class='r'>Balance</th><th>Next check-in</th><th>Status</th><th><span class='vh'>Actions</span></th></tr></thead>";
  let body;
  if (loading()) body = "<tr><td colspan='10' class='muted'>Loading…</td></tr>";
  else if (!projects().length) body = "<tr><td colspan='10'><div class='empty'><strong>No projects yet.</strong> Add a project with a fee and payment term.</div></td></tr>";
  else {
    const order = { overdue: 0, due_soon: 1, partial: 2, pending: 3, nodate: 4, nofee: 5, paid: 6 };
    const rows = projects().map(p => ({ p, d: derive(p) })).sort((a, b) => order[a.d.pay] - order[b.d.pay] || ((a.d.daysLeft ?? 9999) - (b.d.daysLeft ?? 9999)));
    body = rows.map(({ p, d }) => {
      const id = esc(p.id), pays = p.payments || [];
      let left = "—";
      if (d.pay === "paid") left = '<span class="small">Settled</span>';
      else if (d.daysLeft != null) left = `<span class="small${d.daysLeft < 0 ? " late" : d.daysLeft <= interval() ? " soon" : ""}">${d.daysLeft < 0 ? L.plural(-d.daysLeft, "day") + " late" : d.daysLeft === 0 ? "Due today" : L.plural(d.daysLeft, "day")}</span>`;
      const next = L.unpaid(d) && d.nextCheck ? esc(L.fmtShort(d.nextCheck)) : "—";
      const histBtn = pays.length ? `<div><button type="button" class="lnk" data-action="hist" data-id="${id}">${L.plural(pays.length, "payment")}</button></div>` : "";
      let row = `<tr><td><div class="pname">${esc(p.name)}${p.example ? '<span class="ex">Example</span>' : ""}</div><div class="pclient">${esc(p.client || "")}</div></td><td class="r">${d.fee > 0 ? esc(money(d.fee)) : "—"}</td><td class="r">${esc((+p.termDays || 0) + "d")}</td><td>${esc(L.fmtShort(p.startDate))} → <strong>${esc(L.fmtDate(d.payDue))}</strong></td><td>${left}</td><td class="r">${esc(money(d.received))}${histBtn}</td><td class="r">${d.fee > 0 ? esc(money(d.balance)) : "—"}</td><td>${next}</td><td>${payPill(d)}</td><td class="r">${d.pay === "paid" ? "" : `<button type="button" class="btn yellow sm" data-action="pay" data-id="${id}">Record</button>`}</td></tr>`;
      if (S.openHist[p.id] && pays.length) {
        row += `<tr class="sub"><td colspan="10"><ul class="hist">${pays.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(x => `<li><span>${esc(L.fmtDate(x.date))}</span><strong class="num">${esc(money(x.amount))}</strong><span class="note">${esc(x.note || "")} <span class="src">${x.source === "statement" ? "From statement" : "Manual"}</span></span><button type="button" class="btn ghost sm" data-action="rm-pay" data-id="${id}" data-pay="${esc(x.id)}">Remove</button></li>`).join("")}</ul></td></tr>`;
      }
      return row;
    }).join("");
  }
  $("payTable").innerHTML = head + "<tbody>" + body + "</tbody>";
}

/* ===== REVENUE ===== */
function renderRevenue() {
  if (!S.revMonth) S.revMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const mk = L.monthKey(S.revMonth);
  $("revTitle").textContent = S.revMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const m = L.monthSummary(projects(), mk), prev = L.monthSummary(projects(), L.monthKey(L.addMonths(S.revMonth, -1)));
  const diff = m.revenue - prev.revenue, margin = m.revenue ? Math.round(m.profit / m.revenue * 100) + "%" : "—";
  $("revKpis").innerHTML =
    kpi("Revenue received", money(m.revenue, 0), (diff >= 0 ? "+" : "−") + money(Math.abs(diff), 0) + " vs last month", "t-ok", ICON.inflow) +
    kpi("Expenses", money(m.expenses, 0), m.rows.filter(r => r.expenses).length + " projects with costs", "t-yellow", ICON.clock) +
    kpi("Profit", money(m.profit, 0), "Revenue minus expenses", m.profit < 0 ? "neg" : m.profit > 0 ? "pos" : "", ICON.pig) +
    kpi("Margin", margin, "Profit share of revenue", "t-indigo", ICON.folder);
  $("revMonthHead").textContent = S.revMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" }) + " by project";
  const mh = "<thead><tr><th>Project</th><th class='r'>Revenue</th><th class='r'>Expenses</th><th class='r'>Profit</th></tr></thead>";
  let mb;
  if (!m.rows.length) mb = "<tr><td colspan='4' class='muted'>No payments or expenses this month.</td></tr>";
  else mb = m.rows.map(r => `<tr><td>${esc(r.project.name)}</td><td class="r">${esc(money(r.revenue))}</td><td class="r">${esc(money(r.expenses))}</td><td class="r ${r.profit < 0 ? "neg" : ""}">${esc(money(r.profit))}</td></tr>`).join("") + `<tfoot><tr><td>Total</td><td class="r">${esc(money(m.revenue))}</td><td class="r">${esc(money(m.expenses))}</td><td class="r ${m.profit < 0 ? "neg" : ""}">${esc(money(m.profit))}</td></tr></tfoot>`;
  $("revMonthTable").innerHTML = mh + "<tbody>" + (m.rows.length ? mb.split("<tfoot>")[0] : mb) + "</tbody>" + (m.rows.length ? "<tfoot>" + mb.split("<tfoot>")[1] : "");
  const ah = "<thead><tr><th>Project</th><th class='r'>Received</th><th class='r'>Expenses</th><th class='r'>Profit</th><th class='r'>Margin</th><th><span class='vh'>Actions</span></th></tr></thead>";
  const ab = projects().length ? projects().slice().sort((a, b) => String(b.startDate || "").localeCompare(String(a.startDate || ""))).map(p => { const d = derive(p); const mar = d.received ? Math.round(d.profit / d.received * 100) + "%" : "—"; return `<tr><td>${esc(p.name)}</td><td class="r">${esc(money(d.received))}</td><td class="r">${esc(money(d.expenses))}${(p.expenses || []).length ? ` <button type="button" class="lnk" data-action="exp-hist" data-id="${esc(p.id)}">(${(p.expenses || []).length})</button>` : ""}</td><td class="r ${d.profit < 0 ? "neg" : ""}">${esc(money(d.profit))}</td><td class="r">${mar}</td><td class="r"><button type="button" class="btn ghost sm" data-action="expense" data-id="${esc(p.id)}">Add expense</button></td></tr>`; }).join("") : "<tr><td colspan='6' class='muted'>No projects yet.</td></tr>";
  $("revAllTable").innerHTML = ah + "<tbody>" + ab + "</tbody>";
  renderRevChart();
}
function renderRevChart() {
  const months = []; for (let k = -11; k <= 0; k++) months.push(L.addMonths(S.revMonth, k));
  const sums = months.map(mm => L.monthSummary(projects(), L.monthKey(mm)));
  const vals = sums.flatMap(s => [s.revenue, s.expenses, s.profit]);
  const top = niceMax(Math.max(0, ...vals)), low = Math.min(0, ...vals), lo = low < 0 ? -niceMax(-low) : 0, span = (top - lo) || 1;
  const W = 760, H = 240, pl = 56, pr = 12, pt = 14, pb = 28, iw = W - pl - pr, ih = H - pt - pb, gw = iw / 12, bw = Math.min(16, gw * 0.3);
  const y = v => pt + (top - v) / span * ih;
  let g = "";
  for (let i = 0; i <= 4; i++) { const v = lo + span * i / 4, yy = y(v).toFixed(1); g += `<line x1="${pl}" x2="${W - pr}" y1="${yy}" y2="${yy}" stroke="var(--line)"${Math.abs(v) < 1e-9 ? "" : ' stroke-dasharray="3 4"'}/><text x="${pl - 8}" y="${+yy + 4}" text-anchor="end">${esc(L.compact(v))}</text>`; }
  const cxs = [];
  months.forEach((mm, i) => { const cx = pl + gw * i + gw / 2; cxs.push(cx); const s = sums[i]; const bar = (x, v, col) => { const y0 = y(Math.max(v, 0)), y1 = y(Math.min(v, 0)); return `<rect x="${x.toFixed(1)}" y="${y0.toFixed(1)}" width="${bw}" height="${Math.max(2, y1 - y0).toFixed(1)}" rx="3" fill="${col}"><title>${esc(mm.toLocaleDateString(undefined, { month: "short" }) + " rev " + money(s.revenue) + ", exp " + money(s.expenses))}</title></rect>`; }; g += bar(cx - bw - 1, s.revenue, "var(--teal)") + bar(cx + 1, s.expenses, "var(--yellow)") + `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle"${i === 11 ? ' class="cur"' : ""}>${esc(mm.toLocaleDateString(undefined, { month: "short" }))}</text>`; });
  const pts = sums.map((s, i) => [cxs[i], y(s.profit)]);
  g += `<polyline fill="none" stroke="var(--indigo)" stroke-width="2.5" points="${pts.map(p => p.join(",")).join(" ")}"/>` + pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="var(--panel)" stroke="var(--indigo)" stroke-width="2"/>`).join("");
  const empty = vals.every(v => !v);
  $("revChart").innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Revenue, expenses and profit by month">${g}</svg>` + (empty ? '<p class="chart-empty">Record payments and expenses to see revenue and profit.</p>' : "");
}

/* ===== CALENDAR ===== */
function renderSyncBar() {
  const dot = $("syncDot"); dot.className = "dot " + (S.sync === "ok" ? "on" : S.sync === "err" || S.sync === "auth" ? "err" : "off");
  $("syncState").textContent = S.syncMsg + (S.data.settings.syncLast ? " · " + L.fmtDate(S.data.settings.syncLast) : "");
  const acts = $("syncActions"); acts.innerHTML = "";
  const addBtn = (label, action, kind = "ghost") => { const b = document.createElement("button"); b.type = "button"; b.className = "btn " + kind + " sm"; b.textContent = label; b.dataset.action = action; acts.appendChild(b); };
  if (D.signedIn()) addBtn("Sync now", "drive-now", "primary");
  else if (D.driveConfigured()) addBtn("Sign in to sync", "drive-signin", "primary");
  addBtn("Add dates to calendar (.ics)", "export-ics");
}
function dayItems() { return L.dayItems(projects(), todos(), interval()); }
function renderCalendar() {
  renderSyncBar();
  if (!S.bcMonth) S.bcMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  if (!S.bcSel) S.bcSel = L.todayISO();
  const y = S.bcMonth.getFullYear(), m = S.bcMonth.getMonth(), t = L.todayISO(), ev = dayItems();
  $("bcTitle").textContent = S.bcMonth.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const first = Date.UTC(y, m, 1) / 86400000, lead = (new Date(first * 86400000).getUTCDay() + 6) % 7;
  const start = first - lead;
  const cls = { start: "c-start", work: "c-work", insight: "c-insight", pay: "c-pay", check: "c-check", todo: "c-todo" };
  let cells = "";
  for (let i = 0; i < 42; i++) {
    const iso = L.fromDays(start + i), dt = new Date((start + i) * 86400000), inMonth = dt.getUTCMonth() === m;
    const e = inMonth ? (ev[iso] || []) : [];
    const chips = e.slice(0, 3).map(it => `<span class="ev ${cls[it.t]}${it.t === "todo" && it.todo.done ? " done" : ""}">${it.t === "todo" && it.todo.done ? "✓ " : ""}${esc(it.label)}</span>`).join("");
    const dots = e.slice(0, 6).map(it => `<b class="${it.t === "pay" ? "dp" : it.t === "work" ? "dw" : "dt"}"></b>`).join("");
    const more = e.length > 3 ? `<span class="ev-more">+${e.length - 3} more</span>` : "";
    cells += `<button type="button" class="bc-day${inMonth ? "" : " out"}${iso === t ? " today" : ""}${iso === S.bcSel ? " sel" : ""}" data-action="bc-day" data-iso="${iso}"><span class="bc-n">${dt.getUTCDate()}</span>${chips}${more}<span class="bc-dots">${dots}</span></button>`;
  }
  $("bigCal").innerHTML = '<div class="bc-head">' + ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(x => `<span>${x}</span>`).join("") + '</div><div class="bc-grid">' + cells + "</div>";
  renderDayPanel(ev);
}
function renderDayPanel(ev) {
  const d = S.bcSel, items = ev[d] || [];
  const kindLabel = { start: "Project start", work: "Deliverable due", insight: "Send insights to client", pay: "Payment due", check: "Payment check-in", todo: "To-do" };
  let html = `<h2>${esc(new Date(L.toDays(d) * 86400000).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }))}</h2><button type="button" class="btn primary sm" data-action="add-todo" data-iso="${esc(d)}" style="margin-bottom:12px">+ Add to-do</button>`;
  if (!items.length) html += '<p class="muted">Nothing on this day. Add a to-do, or set project dates when you create or edit a project.</p>';
  for (const it of items) {
    if (it.t === "todo") html += `<div class="di ${it.todo.done ? "done" : ""}"><input type="checkbox" data-action="toggle-todo" data-id="${esc(it.todo.id)}"${it.todo.done ? " checked" : ""}><div><span class="k">To-do</span><span class="t">${esc(it.todo.title)}</span></div><button type="button" class="btn ghost sm" data-action="edit-todo" data-id="${esc(it.todo.id)}">Edit</button></div>`;
    else html += `<div class="di"><span></span><div><span class="k">${esc(kindLabel[it.t])}</span><span class="t">${esc(it.project.name)}</span>${it.t === "pay" || it.t === "check" ? `<span class="muted" style="font-size:12px"> · ${esc(money(it.d.balance))} outstanding</span>` : ""}</div><button type="button" class="btn ghost sm" data-action="edit" data-id="${esc(it.project.id)}">Edit</button></div>`;
  }
  $("dayPanel").innerHTML = html;
}

/* ===== STATEMENTS ===== */
function renderStatements() {
  const st = S.stmt, ps = $("parseStatus");
  if (!st) ps.innerHTML = "";
  else if (st.phase === "reading") ps.innerHTML = `<p class="status-line">Reading ${esc(st.name)}…</p>`;
  else if (st.phase === "error") ps.innerHTML = `<p class="status-line err">${esc(st.error)} <button type="button" class="btn ghost sm" data-action="discard">Dismiss</button></p>`;
  else ps.innerHTML = `<p class="status-line"><strong>${esc(st.name)}</strong> · ${L.plural(st.credits.length, "money-in transaction")} found <button type="button" class="btn ghost sm" data-action="discard">Discard</button></p>`;

  const mp = $("mapPanel");
  if (st && st.phase === "ready" && st.kind === "table") {
    mp.hidden = false;
    const opt = (sel, none) => (none ? `<option value="-1"${sel < 0 ? " selected" : ""}>— none —</option>` : "") + st.header.map((h, i) => `<option value="${i}"${i === sel ? " selected" : ""}>${esc(h)}</option>`).join("");
    mp.innerHTML = `<div class="panel-head"><h2>Check the columns</h2></div><p class="muted" style="margin:0">Picked automatically. Change any that look wrong; matches update straight away.</p><div class="map-grid"><label class="f">Date<select data-map="date">${opt(st.map.date, false)}</select></label><label class="f">Description<select data-map="desc">${opt(st.map.desc, true)}</select></label><label class="f">Money in (credit)<select data-map="credit">${opt(st.map.credit, true)}</select></label><label class="f">Amount (in &amp; out one column)<select data-map="amount">${opt(st.map.amount, true)}</select></label><label class="f">Date order<select data-map="order"><option value="dmy"${st.order === "dmy" ? " selected" : ""}>Day first (31/12)</option><option value="mdy"${st.order === "mdy" ? " selected" : ""}>Month first (12/31)</option></select></label></div><div class="table-wrap"><table class="preview"><thead><tr>${st.header.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${st.data.slice(0, 3).map(r => `<tr>${st.header.map((_, i) => `<td>${esc(r[i] == null ? "" : r[i])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  } else mp.hidden = true;

  const mt = $("matchPanel");
  if (st && st.phase === "ready") {
    mt.hidden = false;
    const open = projects().map(p => ({ p, d: derive(p) })).filter(x => x.d.pay !== "paid");
    const nPick = st.credits.filter(c => c.pick && c.match && !c.already).length;
    let rows;
    if (!st.credits.length) rows = "<tr><td colspan='5' class='muted'>No money-in transactions found. Check the column choices above.</td></tr>";
    else rows = st.credits.map((c, i) => {
      if (c.already) { const p = S.data.projects.find(x => x.id === c.match); return `<tr><td></td><td>${esc(L.fmtDate(c.date))}</td><td class="desc-cell">${esc(c.desc)}</td><td class="r">${esc(money(c.amount))}</td><td><span class="done-tag">Already recorded</span> <span class="muted">${esc(p ? p.name : "")}</span></td></tr>`; }
      const list = open.slice(); if (c.match && !list.some(x => x.p.id === c.match)) { const p = S.data.projects.find(x => x.id === c.match); if (p) list.push({ p, d: derive(p) }); }
      return `<tr><td><input type="checkbox" data-action="pick" data-i="${i}"${c.pick ? " checked" : ""}${c.match ? "" : " disabled"}></td><td>${esc(L.fmtDate(c.date))}</td><td class="desc-cell">${esc(c.desc || "—")}</td><td class="r"><strong>${esc(money(c.amount))}</strong></td><td><select class="match-sel" data-action="match" data-i="${i}"><option value="">Not a project payment</option>${list.map(x => `<option value="${esc(x.p.id)}"${c.match === x.p.id ? " selected" : ""}>${esc(x.p.name + (x.p.client ? " · " + x.p.client : "") + (x.d.fee > 0 ? " — " + money(x.d.balance) + " due" : ""))}</option>`).join("")}</select>${c.why && c.match === c.sugg ? `<div class="why">Suggested: ${esc(c.why)}</div>` : c.sure === false ? '<div class="unsure">Check: balance did not confirm money in</div>' : ""}</td></tr>`;
    }).join("");
    mt.innerHTML = `<div class="panel-head"><h2>Match payments to projects</h2><span class="tag">${st.credits.filter(c => c.sugg && !c.already).length} suggested</span></div><div class="table-wrap"><table class="tbl" style="min-width:720px"><thead><tr><th><span class="vh">Record</span></th><th>Date</th><th>Description</th><th class="r">Amount</th><th>Project</th></tr></thead><tbody>${rows}</tbody></table></div><div class="save-row"><span class="muted">Only the matched payments are saved; the file itself is not stored.</span><button type="button" class="btn primary" data-action="save-matches"${nPick ? "" : " disabled"}>Record ${L.plural(nPick, "payment")}</button></div>`;
  } else mt.hidden = true;

  const list = (S.data.statements || []).slice().sort((a, b) => String(b.imported).localeCompare(String(a.imported)));
  $("stmtList").innerHTML = list.length ? list.map(s => `<li><span><strong>${esc(s.name)}</strong> <span class="muted">· ${esc(L.fmtDate(s.imported))}</span></span><span class="muted">${L.plural(+s.credits || 0, "money-in row")} · ${+s.matched || 0} recorded</span></li>`).join("") : '<li class="muted">No statements imported yet.</li>';
}

/* ---------- dialogs ---------- */
function termHint() {
  const s = $("fStart").value, t = Math.max(0, Math.round(+$("fTerm").value || 0));
  $("fTermHint").textContent = s ? `Payment expected by ${L.fmtDate(L.fromDays(L.toDays(s) + t))}. Reminders every ${interval()} days from the start date until paid.` : "Set a start date to see when payment is expected.";
  document.querySelectorAll("#termChips .chip").forEach(c => c.setAttribute("aria-pressed", String(+c.dataset.days === t)));
}
function nextNumber() { return (S.data.projects.reduce((m, p) => Math.max(m, +p.number || 0), 0) || 0) + 1; }
function openProject(id) {
  const p = id ? S.data.projects.find(x => x.id === id) : null;
  S.editId = p ? p.id : null;
  $("dlgProjectTitle").textContent = p ? "Edit project" : "New project";
  $("fName").value = p ? p.name || "" : ""; $("fClient").value = p ? p.client || "" : "";
  $("fPic").value = p ? p.pic || "" : "";
  $("fStart").value = p ? p.startDate || "" : L.todayISO(); $("fDue").value = p ? p.dueDate || "" : "";
  $("fStatus").value = p ? L.normStatus(p.status) : "shooting";
  $("fNumber").value = p ? "#" + (p.number || "—") : "#" + nextNumber() + " (auto)";
  $("fFee").value = p && +p.fee > 0 ? p.fee : ""; $("fTerm").value = p ? (+p.termDays || 0) : 30;
  $("fInsight").value = p && +p.insightDays > 0 ? p.insightDays : "";
  $("fNotes").value = p ? p.notes || "" : "";
  setPlatforms(p ? p.platforms : []);
  $("fErr").hidden = true; $("btnDelete").hidden = !p;
  termHint(); $("dlgProject").showModal(); $("fName").focus();
}
function openMoney(id, mode) {
  const p = S.data.projects.find(x => x.id === id); if (!p) return;
  const d = derive(p); S.money = { id, mode };
  $("dlgMoneyTitle").textContent = mode === "expense" ? "Add expense" : "Record payment";
  $("moneyProj").textContent = p.name + (p.client ? " · " + p.client : "");
  $("moneyBal").textContent = mode === "expense" ? `Expenses so far ${money(d.expenses)}. Profit counts expenses in the month they are dated.` : (d.fee > 0 ? `Outstanding ${money(d.balance)} of ${money(d.fee)} · due ${L.fmtDate(d.payDue)}` : "No fee set for this project.");
  $("mAmountLbl").textContent = mode === "expense" ? "Amount spent" : "Amount received";
  $("mDateLbl").textContent = mode === "expense" ? "Date spent" : "Date received";
  $("mNoteLbl").textContent = mode === "expense" ? "What for" : "Reference";
  $("mAmount").value = mode === "payment" && d.balance > 0 ? d.balance.toFixed(2) : "";
  $("mDate").value = L.todayISO(); $("mNote").value = ""; $("mErr").hidden = true;
  $("btnSaveMoney").textContent = mode === "expense" ? "Add expense" : "Record payment";
  $("btnSaveMoney").className = "btn " + (mode === "expense" ? "primary" : "yellow");
  $("dlgMoney").showModal(); $("mAmount").focus();
}
function openTodo(id, iso) {
  const t = id ? S.data.todos.find(x => x.id === id) : null;
  S.editTodo = t ? t.id : null;
  $("dlgTodoTitle").textContent = t ? "Edit to-do" : "Add to-do";
  $("tTitle").value = t ? t.title || "" : ""; $("tDate").value = t ? t.date || "" : (iso || L.todayISO());
  $("tProject").innerHTML = '<option value="">No project</option>' + S.data.projects.map(p => `<option value="${esc(p.id)}"${t && t.projectId === p.id ? " selected" : ""}>${esc(p.name)}</option>`).join("");
  $("tNote").value = t ? t.note || "" : ""; $("tDone").checked = !!(t && t.done); $("tErr").hidden = true;
  $("btnDeleteTodo").hidden = !t;
  $("dlgTodo").showModal(); $("tTitle").focus();
}

/* ---------- statement helpers ---------- */
async function handleFile(file) {
  if (!file) return;
  S.stmt = { name: file.name, phase: "reading", credits: [] }; renderStatements();
  try {
    const res = await readStatement(file);
    S.stmt = { name: file.name, phase: "ready", ...res };
    L.finishCredits(S.stmt.credits, projects(), interval());
    if (res.kind === "pdf") { const unsure = S.stmt.credits.filter(c => c.sure === false).length; if (unsure) toast(`${unsure} PDF rows could not be confirmed as money in; left unticked.`); }
  } catch (e) { S.stmt = { name: file.name, phase: "error", error: e.message || "Could not read this file.", credits: [] }; }
  renderStatements();
}
async function saveMatches() {
  const st = S.stmt; if (!st) return;
  const picks = st.credits.filter(c => c.pick && c.match && !c.already);
  if (!picks.length) { toast("Pick at least one payment to record."); return; }
  const sid = uid();
  await mutate(data => {
    for (const c of picks) { const p = data.projects.find(x => x.id === c.match); if (p) (p.payments = p.payments || []).push({ id: uid(), date: c.date, amount: c.amount, note: c.desc.slice(0, 160), source: "statement", statementId: sid, txnKey: c.key }); }
    (data.statements = data.statements || []).push({ id: sid, name: st.name, imported: L.todayISO(), credits: st.credits.length, matched: picks.length });
  }, `Recorded ${L.plural(picks.length, "payment")} from the statement.`);
  S.stmt = null; renderStatements();
}

/* ---------- calendar sync ---------- */
function exportIcs() {
  const items = L.syncItems(projects(), todos(), interval(), cur());
  if (!items.length) { toast("No upcoming dates to add yet."); return; }
  const text = L.exportIcs(items), blob = new Blob([text], { type: "text/calendar" }), file = new File([blob], "project-dates.ics", { type: "text/calendar" });
  mutate(data => { data.settings.syncLast = L.todayISO(); });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: "Project dates" }).catch(() => {}); return; }
  const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = "project-dates.ics"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast("Calendar file saved. Open it to add the dates to your phone or Outlook calendar.");
}
async function doSignIn() {
  try {
    const { email } = await D.signIn();
    if (gateOn()) {
      const ok = await isApproved(email);
      if (!ok) { D.signOut(); showLock("denied", email); return; }
      unlock();
    }
    setSync("syncing"); await syncPull(true); await D.push(S.data); setSync("ok");
    mutate(data => { data.settings.syncChoice = "google"; });
    toast("Signed in. Your data syncs with Google Drive.");
  }
  catch (e) { toast(e.message || "Sign-in failed.", "crit"); setSync("err", e.message); if (gateOn()) showLock("prompt"); }
}

/* ---------- access gate ---------- */
const C = () => window.PT_CONFIG || {};
function gateOn() { return !!(C().allowlistSheetUrl || (C().allowedUsers || []).length || (C().allowedHashes || []).length); }
function passwordGateOn() { return !!C().passwordHash; }
// Remember an unlock on this device (stores the HASH, never the password).
// Changing the password (new hash) re-locks everyone automatically.
function unlocked() { try { return localStorage.getItem("pt_unlock") === String(C().passwordHash); } catch { return false; } }
function baked() { return (C().allowedUsers || []).map(s => String(s).toLowerCase()); }
async function sha256(str) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}
// Approved = baked emails ∪ baked SHA-256 hashes ∪ the published sheet.
// Fails CLOSED: if the sheet can't be read, only the baked-in people get in.
async function isApproved(email) {
  if (!email) return false;
  email = email.toLowerCase();
  if (baked().includes(email)) return true;
  const hashes = (C().allowedHashes || []).map(s => String(s).toLowerCase());
  if (hashes.length) { try { if (hashes.includes(await sha256(email))) return true; } catch {} }
  const url = C().allowlistSheetUrl;
  if (!url) return false;
  try { showLock("checking"); const set = await D.fetchAllowlist(url); return set.has(email); }
  catch { return false; }
}
function unlock() { $("lock").hidden = true; }
function showLock(state, email) {
  const lock = $("lock"), acts = $("lockActions"), foot = $("lockFoot"), msg = $("lockMsg");
  lock.hidden = false; lock.className = "lock" + (state === "denied" ? " denied" : "");
  acts.innerHTML = ""; foot.textContent = "";
  const btn = (label, fn, kind = "primary") => { const b = document.createElement("button"); b.type = "button"; b.className = "btn " + kind; b.textContent = label; b.onclick = fn; acts.appendChild(b); };
  if (passwordGateOn()) {
    $("lock").querySelector("h1").textContent = "Project Payment Tracker";
    msg.textContent = state === "bad" ? "That password didn't match. Try again." : "Enter the password to open this tool.";
    const input = document.createElement("input");
    input.type = "password"; input.className = "lock-input"; input.placeholder = "Password"; input.autocomplete = "current-password";
    acts.appendChild(input);
    const submit = async () => {
      const v = input.value.trim(); if (!v) return;
      if (await sha256(v) === String(C().passwordHash).toLowerCase()) {
        try { localStorage.setItem("pt_unlock", String(C().passwordHash)); } catch {}
        unlock();
      } else { showLock("bad"); }
    };
    input.addEventListener("keydown", e => { if (e.key === "Enter") submit(); });
    btn("Unlock", submit);
    foot.textContent = "Ask the owner for the password.";
    setTimeout(() => input.focus(), 50);
    return;
  }
  if (!D.driveConfigured()) {
    msg.textContent = "This tool is limited to approved accounts, but Google sign-in has not been set up for this copy yet, so access can't be checked. See the README to add the Google client ID.";
    return;
  }
  if (state === "checking") {
    $("lock").querySelector("h1").textContent = "Checking access…";
    msg.textContent = "Confirming your account is approved.";
    foot.textContent = "";
    return;
  }
  if (state === "denied") {
    $("lock").querySelector("h1").textContent = "Access not allowed";
    msg.textContent = `The account ${email || "you used"} is not on the approved list for this tool. Sign in with an approved account, or ask the owner to add you.`;
    btn("Try another account", () => { showLock("prompt"); doSignIn(); });
  } else {
    $("lock").querySelector("h1").textContent = "Project Payment Tracker";
    msg.textContent = "This tool is for approved accounts only. Sign in with Google to continue.";
    btn("Sign in with Google", doSignIn);
  }
  foot.textContent = "Approved users only · your projects stay private in your own Google Drive.";
}
async function syncPull(silent) {
  try {
    const remote = await D.pull();
    if (remote && remote.modified && (!S.data.modified || remote.modified > S.data.modified)) { S.data = remote; await D.saveLocal(S.data); render(); }
    setSync("ok");
  } catch (e) { if (!silent) toast(e.message || "Could not reach Google Drive.", "crit"); setSync(e.code === "auth" ? "auth" : "err", e.message); }
}

/* ---------- events ---------- */
document.addEventListener("click", async e => {
  const el = e.target.closest("[data-action]"); if (!el) return;
  const a = el.dataset.action, id = el.dataset.id;
  switch (a) {
    case "new-project": openProject(null); break;
    case "edit": openProject(id); break;
    case "pay": openMoney(id, "payment"); break;
    case "expense": openMoney(id, "expense"); break;
    case "close-dlg": el.closest("dialog").close(); break;
    case "examples": await mutate(addExamples, "Example projects added."); break;
    case "goto-calendar": go("calendar"); break;
    case "goto-statements": go("statements"); break;
    case "stage": S.statusFilter = el.dataset.status; go("projects"); break;
    case "chip": S.statusFilter = el.dataset.status; renderProjects(); break;
    case "hist": S.openHist[id] = !S.openHist[id]; renderPayments(); break;
    case "exp-hist": toast("Expense list: open the project row’s Add expense to review; full history view is on the roadmap."); break;
    case "ack": { const p = S.data.projects.find(x => x.id === id); if (p) await mutate(d => { d.projects.find(x => x.id === id).reminderAck = L.todayISO(); }, `Snoozed until ${L.fmtDate(derive(p).nextCheck)}.`); break; }
    case "insight-done": await mutate(d => { d.projects.find(x => x.id === id).insightAck = L.todayISO(); }, "Insights marked as sent to the client."); break;
    case "rm-pay": { const pid = id, payId = el.dataset.pay; await mutate(d => { const p = d.projects.find(x => x.id === pid); if (p) p.payments = (p.payments || []).filter(x => x.id !== payId); }, "Payment removed."); break; }
    case "mini-prev": case "mini-next": { let mm = S.miniMonth.m + (a === "mini-next" ? 1 : -1), yy = S.miniMonth.y; if (mm < 0) { mm = 11; yy--; } if (mm > 11) { mm = 0; yy++; } S.miniMonth = { y: yy, m: mm }; S.miniSel = null; renderMini(); break; }
    case "mini-day": S.miniSel = S.miniSel === el.dataset.iso ? null : el.dataset.iso; renderMini(); break;
    case "bc-prev": S.bcMonth = L.addMonths(S.bcMonth, -1); renderCalendar(); break;
    case "bc-next": S.bcMonth = L.addMonths(S.bcMonth, 1); renderCalendar(); break;
    case "bc-today": S.bcMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1); S.bcSel = L.todayISO(); renderCalendar(); break;
    case "bc-day": S.bcSel = el.dataset.iso; renderCalendar(); break;
    case "add-todo": openTodo(null, el.dataset.iso); break;
    case "edit-todo": openTodo(id); break;
    case "toggle-todo": break; // handled on change
    case "rev-prev": S.revMonth = L.addMonths(S.revMonth, -1); renderRevenue(); break;
    case "rev-next": S.revMonth = L.addMonths(S.revMonth, 1); renderRevenue(); break;
    case "rev-today": S.revMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1); renderRevenue(); break;
    case "discard": S.stmt = null; $("fileInput").value = ""; renderStatements(); break;
    case "save-matches": saveMatches(); break;
    case "drive-signin": doSignIn(); break;
    case "drive-now": setSync("syncing"); await syncPull(false); try { await D.push(S.data); setSync("ok"); toast("Synced."); } catch (err) { setSync("err", err.message); } break;
    case "export-ics": exportIcs(); break;
    case "sync-choose": chooseSync(el.dataset.choice); break;
    case "sync-later": $("dlgSync").close(); mutate(d => { d.settings.syncChoice = d.settings.syncChoice || "later"; }); break;
    case "rm-examples": await mutate(d => { d.projects = d.projects.filter(p => !p.example); }, "Example projects removed."); break;
    case "assign-confirm": break;
  }
});
$("btnRmEx").dataset.action = "rm-examples";

document.addEventListener("change", async e => {
  const el = e.target;
  if (el.dataset.action === "set-status") await mutate(d => { const p = d.projects.find(x => x.id === el.dataset.id); p.status = el.value; stampPosted(p); }, `Status set to ${L.STATUS_LABEL[el.value]}.`);
  else if (el.dataset.action === "toggle-todo") await mutate(d => { const t = d.todos.find(x => x.id === el.dataset.id); if (t) t.done = el.checked; });
  else if (el.dataset.action === "pick") { const c = S.stmt && S.stmt.credits[+el.dataset.i]; if (c) { c.pick = el.checked; renderStatements(); } }
  else if (el.dataset.action === "match") { const c = S.stmt && S.stmt.credits[+el.dataset.i]; if (c) { c.match = el.value; c.pick = !!el.value; renderStatements(); } }
  else if (el.dataset.map) { const st = S.stmt; if (!st) return; if (el.dataset.map === "order") st.order = el.value; else st.map[el.dataset.map] = +el.value; if (el.dataset.map === "credit" && +el.value >= 0) st.map.amount = -1; if (el.dataset.map === "amount" && +el.value >= 0) st.map.credit = -1; st.credits = L.finishCredits(L.creditsFromTable(st.data, st.map, st.order), projects(), interval()); renderStatements(); }
  else if (el.id === "setInterval") { const v = L.clampInterval(el.value); el.value = v; if (v !== interval()) await mutate(d => { d.settings.interval = v; }, `Reminders every ${L.plural(v, "day")}.`); }
  else if (el.id === "setCurrency") await mutate(d => { d.settings.currency = el.value; });
  else if (el.id === "setNotify") { if (el.checked && "Notification" in window && Notification.permission === "default") { try { await Notification.requestPermission(); } catch {} } await mutate(d => { d.settings.notify = el.checked; }, el.checked ? "Reminder notifications on." : "Reminder notifications off."); maybeNotify(); }
  else if (el.id === "fileInput") handleFile(el.files && el.files[0]);
});
$("q").addEventListener("input", e => { S.q = e.target.value; renderProjects(); });
["fStart", "fTerm"].forEach(i => $(i).addEventListener("input", termHint));
$("termChips").innerHTML = [7, 14, 30, 45, 60, 90].map(d => `<button type="button" class="chip" data-days="${d}" aria-pressed="false">${d} days</button>`).join("");
$("termChips").addEventListener("click", e => { const c = e.target.closest("[data-days]"); if (!c) return; $("fTerm").value = c.dataset.days; termHint(); });
$("fStatus").innerHTML = L.STATUSES.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join("");
$("setCurrency").innerHTML = L.CURRENCIES.map(c => `<option value="${c}">${c}</option>`).join("");
$("fPlatforms").innerHTML = L.PLATFORMS.map(p => `<button type="button" class="chip" data-plat="${esc(p)}" aria-pressed="false">${esc(p)}</button>`).join("");
$("fPlatforms").addEventListener("click", e => { const c = e.target.closest("[data-plat]"); if (!c) return; c.setAttribute("aria-pressed", c.getAttribute("aria-pressed") === "true" ? "false" : "true"); });
function selectedPlatforms() { return [...document.querySelectorAll('#fPlatforms [aria-pressed="true"]')].map(c => c.dataset.plat); }
function setPlatforms(list) { const set = new Set(list || []); document.querySelectorAll("#fPlatforms [data-plat]").forEach(c => c.setAttribute("aria-pressed", String(set.has(c.dataset.plat)))); }

$("btnDelete").addEventListener("click", async () => { const id = S.editId; if (!id) return; const p = S.data.projects.find(x => x.id === id); if (!confirm(`Delete "${p.name}" and its payment and expense records? This cannot be undone.`)) return; await mutate(d => { d.projects = d.projects.filter(x => x.id !== id); }, "Project deleted."); $("dlgProject").close(); });
$("btnDeleteTodo").addEventListener("click", async () => { const id = S.editTodo; if (!id) return; await mutate(d => { d.todos = d.todos.filter(x => x.id !== id); }, "To-do deleted."); $("dlgTodo").close(); });

$("formProject").addEventListener("submit", async e => {
  e.preventDefault();
  const err = $("fErr"), name = $("fName").value.trim(), start = $("fStart").value;
  if (!name) return showErr(err, "Give the project a name.", "fName");
  if (!start) return showErr(err, "Add the project start date so payment reminders can be worked out.", "fStart");
  const status = $("fStatus").value;
  const data = { name, client: $("fClient").value.trim(), pic: $("fPic").value.trim(), startDate: start, dueDate: $("fDue").value || null, status, platforms: selectedPlatforms(), fee: Math.max(0, L.r2(+$("fFee").value || 0)), termDays: Math.min(365, Math.max(0, Math.round(+$("fTerm").value || 0))), insightDays: Math.min(365, Math.max(0, Math.round(+$("fInsight").value || 0))), notes: $("fNotes").value.trim() };
  await mutate(d => {
    if (S.editId) { const p = d.projects.find(x => x.id === S.editId); Object.assign(p, data); stampPosted(p); }
    else { const p = Object.assign({ id: uid(), number: nextNumber(), payments: [], expenses: [], reminderAck: null, insightAck: null, postedOn: null }, data); stampPosted(p); d.projects.push(p); }
  }, "Project saved.");
  $("dlgProject").close();
});
$("formMoney").addEventListener("submit", async e => {
  e.preventDefault();
  const amt = L.r2(+$("mAmount").value || 0), date = $("mDate").value, m = S.money;
  if (!(amt > 0)) return showErr($("mErr"), "Enter an amount greater than zero.", "mAmount");
  if (!date) return showErr($("mErr"), "Enter the date.", "mDate");
  await mutate(d => { const p = d.projects.find(x => x.id === m.id); if (!p) return; const entry = { id: uid(), date, amount: amt, note: $("mNote").value.trim() }; if (m.mode === "expense") (p.expenses = p.expenses || []).push(entry); else { entry.source = "manual"; (p.payments = p.payments || []).push(entry); } }, `${m.mode === "expense" ? "Expense" : "Payment"} of ${money(amt)} recorded.`);
  $("dlgMoney").close();
});
$("formTodo").addEventListener("submit", async e => {
  e.preventDefault();
  const title = $("tTitle").value.trim(), date = $("tDate").value;
  if (!title) return showErr($("tErr"), "Write what needs doing.", "tTitle");
  if (!date) return showErr($("tErr"), "Enter the date.", "tDate");
  const data = { title, date, projectId: $("tProject").value || null, note: $("tNote").value.trim(), done: $("tDone").checked };
  await mutate(d => { if (S.editTodo) Object.assign(d.todos.find(x => x.id === S.editTodo), data); else d.todos.push(Object.assign({ id: uid() }, data)); }, "To-do saved.");
  $("dlgTodo").close();
});
function showErr(el, msg, focus) { el.textContent = msg; el.hidden = false; if (focus) $(focus).focus(); }

const drop = $("drop");
["dragenter", "dragover"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", e => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) handleFile(f); });

document.querySelectorAll("[data-nav]").forEach(a => a.addEventListener("click", () => go(a.dataset.nav)));
function go(v) { S.view = VIEWS[v] ? v : "overview"; location.hash = v; render(); window.scrollTo(0, 0); }
window.addEventListener("hashchange", () => { const h = location.hash.replace("#", ""); if (VIEWS[h] && h !== S.view) { S.view = h; render(); } });

/* ---------- sync prompt ---------- */
function chooseSync(choice) {
  $("dlgSync").close();
  mutate(d => { d.settings.syncChoice = choice; });
  if (choice === "google") doSignIn();
  else setSync("local");
}
function maybePrompt() {
  if (S.data.settings.syncChoice) return;
  if (!D.driveConfigured()) $("syncUnavailable").hidden = false;
  $("dlgSync").showModal();
}
function addExamples(d) {
  const t = L.todayDays(), iso = n => L.fromDays(t + n);
  let n = d.projects.reduce((m, p) => Math.max(m, +p.number || 0), 0);
  const base = { example: true, payments: [], expenses: [], reminderAck: null, insightAck: null, postedOn: null };
  d.projects.push(
    Object.assign({ id: uid(), number: ++n, name: "Serum launch reel", client: "Glowlab", pic: "You", startDate: iso(-40), dueDate: iso(-18), status: "insight", platforms: ["Instagram", "TikTok"], fee: 2500, termDays: 30, insightDays: 7, postedOn: iso(-14), notes: "Example — insight reminder is due", payments: [], expenses: [{ id: uid(), date: iso(-30), amount: 180, note: "Props and lighting" }], reminderAck: null, insightAck: null }, {}),
    Object.assign({}, base, { id: uid(), number: ++n, name: "Cafe opening TikTok", client: "Kopi Lane", pic: "You", startDate: iso(-18), dueDate: iso(2), status: "editing", platforms: ["TikTok"], fee: 1200, termDays: 30, insightDays: 0, notes: "Example project", payments: [{ id: uid(), date: iso(-5), amount: 600, note: "50% deposit", source: "manual" }], expenses: [{ id: uid(), date: iso(-10), amount: 90, note: "Travel" }] }),
    Object.assign({}, base, { id: uid(), number: ++n, name: "Headphones unboxing", client: "Sonix", pic: "You", startDate: iso(-3), dueDate: iso(14), status: "shooting", platforms: ["YouTube", "Instagram"], fee: 1800, termDays: 45, insightDays: 0, notes: "Example project" }),
  );
}

// Optional, opt-in nudge: once a day, if the viewer ticked notifications and
// the browser allows them, show one system notification summarising today's
// reminders. Reminders always appear on the Overview page regardless.
function maybeNotify() {
  try {
    if (!S.data.settings.notify || !("Notification" in window) || Notification.permission !== "granted") return;
    const today = L.todayISO();
    if (S.data.settings.notifyLast === today) return;
    const rem = L.reminders(projects(), interval(), cur());
    if (!rem.length) return;
    S.data.settings.notifyLast = today; D.saveLocal(S.data); schedulePush();
    const body = rem.slice(0, 4).map(r => "• " + r.title + " — " + r.project.name).join("\n") + (rem.length > 4 ? `\n…and ${rem.length - 4} more` : "");
    new Notification(`${L.plural(rem.length, "reminder")} today`, { body, icon: "icons/icon-192.png" });
  } catch {}
}

/* ---------- boot ---------- */
async function boot() {
  const h = location.hash.replace("#", ""); if (VIEWS[h]) S.view = h;
  const local = await D.loadLocal();
  if (local) S.data = local;
  S.loaded = true;
  setSync(D.driveConfigured() ? "off" : "local");
  render();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("service-worker.js").catch(() => {});
  document.addEventListener("visibilitychange", () => { if (!document.hidden && D.signedIn()) syncPull(true); });

  if (passwordGateOn() && !unlocked()) {
    // Password build: stay locked until the shared password is entered.
    showLock("prompt");
    return;
  }

  if (gateOn()) {
    // Approved-accounts-only build: stay locked until an allowed Google sign-in.
    showLock("prompt");
    if (D.driveConfigured() && D.wasSignedIn()) {
      try { const { email } = await D.signIn(); if (await isApproved(email)) { unlock(); await syncPull(true); maybeNotify(); } else { D.signOut(); showLock("denied", email); } }
      catch { showLock("prompt"); }
    }
    return;
  }

  // Open build: optional Drive sync, no access restriction.
  if (D.driveConfigured() && D.wasSignedIn()) {
    setSync("syncing");
    try { await D.signIn(); await syncPull(true); } catch { setSync("auth"); }
    renderSyncBar();
  }
  if (!local || !S.data.settings.syncChoice) maybePrompt();
  maybeNotify();
}
boot();
