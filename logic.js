// Pure calculations — ported from the desktop app's tracker_logic.py.
// No DOM, no storage; safe to unit-test.

export const STATUSES = [
  ["shooting", "Shooting"],
  ["editing", "Editing"],
  ["draft", "Draft"],
  ["draft_amend", "Draft amendment"],
  ["posting", "Posting"],
  ["insight", "Insight"],
  ["completed", "Project completed"],
  ["payment", "Payment"],
];
export const STATUS_LABEL = Object.fromEntries(STATUSES);
export const STATUS_KEYS = STATUSES.map(([k]) => k);
// Map the previous pipeline's keys onto the new one (for existing saved data).
export const STATUS_MIGRATE = { sample_received: "shooting", editing_done: "draft", draft_submitted: "draft", posted: "posting" };
export function normStatus(s) { return STATUS_KEYS.includes(s) ? s : (STATUS_MIGRATE[s] || "shooting"); }
export const POSTED_IDX = STATUS_KEYS.indexOf("posting");
export function isPublished(status) { return STATUS_KEYS.indexOf(normStatus(status)) >= POSTED_IDX; }
export const PLATFORMS = ["TikTok", "Instagram", "YouTube", "Facebook", "RED (Xiaohongshu)", "LinkedIn", "X (Twitter)", "Other"];
export const CURRENCIES = ["MYR", "SGD", "USD", "IDR", "THB", "PHP", "VND", "HKD", "CNY", "TWD", "EUR", "GBP", "AUD"];
const PAY_LABEL = { paid: "Paid", partial: "Part paid", due_soon: "Due soon", overdue: "Overdue", pending: "Pending", nodate: "No start date", nofee: "Fee not set" };
const STOP = new Set(["sdn", "bhd", "pte", "ltd", "the", "and", "for", "with", "video", "reel", "reels", "project",
  "campaign", "content", "shoot", "post", "posts", "payment", "launch", "tiktok", "instagram", "youtube", "ugc",
  "inc", "llc", "malaysia", "singapore"]);
const DAY = 86400000;

// ---- dates as integer day-numbers (UTC midnight) ----
export function toDays(iso) {
  if (iso == null || iso === "") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!m) return null;
  return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
}
export function fromDays(d) { return new Date(d * DAY).toISOString().slice(0, 10); }
export function todayISO() { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`; }
export function todayDays() { return toDays(todayISO()); }
function pad(n) { return String(n).padStart(2, "0"); }

export function fmtDate(iso) { const d = toDays(iso); return d == null ? "—" : new Date(d * DAY).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); }
export function fmtShort(iso) { const d = toDays(iso); return d == null ? "—" : new Date(d * DAY).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" }); }
export function r2(v) { const n = +v; return isFinite(n) ? Math.round(n * 100) / 100 : 0; }
export function plural(n, w) { return `${n} ${w}${n === 1 ? "" : "s"}`; }
export function relDays(n) {
  if (n == null) return "";
  if (n === 0) return "today"; if (n === 1) return "tomorrow"; if (n === -1) return "yesterday";
  return n > 0 ? `in ${plural(n, "day")}` : `${plural(-n, "day")} ago`;
}
export function money(n, currency, dec = 2) {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency, minimumFractionDigits: dec, maximumFractionDigits: dec }).format(+n || 0); }
  catch { return `${currency} ${(+n || 0).toFixed(dec)}`; }
}
export function compact(n) { try { return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n); } catch { return String(Math.round(n)); } }
export function clampInterval(v) { const i = Math.round(+v); return isFinite(i) ? Math.min(90, Math.max(1, i)) : 15; }
export function ym(iso) { return String(iso).slice(0, 7); }
export function addMonths(d, n) { const m = d.getMonth() + n; return new Date(d.getFullYear(), m, 1); }
export function monthKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }

// ---- per-project derived numbers ----
export function derive(p, interval, nowDays = todayDays()) {
  const fee = r2(p.fee);
  const received = r2((p.payments || []).reduce((a, x) => a + (+x.amount || 0), 0));
  const expenses = r2((p.expenses || []).reduce((a, x) => a + (+x.amount || 0), 0));
  const balance = Math.max(0, r2(fee - received));
  const sd = toDays(p.startDate), term = Math.max(0, Math.round(+p.termDays || 0));
  const payDueD = sd != null ? sd + term : null;
  const daysLeft = payDueD != null ? payDueD - nowDays : null;
  let pay;
  if (fee > 0 && balance <= 0.004) pay = "paid";
  else if (fee <= 0) pay = "nofee";
  else if (payDueD == null) pay = "nodate";
  else if (daysLeft < 0) pay = "overdue";
  else if (received > 0) pay = "partial";
  else if (daysLeft <= interval) pay = "due_soon";
  else pay = "pending";
  const since = sd != null ? nowDays - sd : null;
  let mark = null, nextCheck = null;
  if (since != null && since >= 0) { mark = sd + Math.floor(since / interval) * interval; nextCheck = mark + interval; }
  else if (sd != null) nextCheck = sd + interval;
  const dd = toDays(p.dueDate);
  const status = normStatus(p.status);
  // Insight nudge: only when the user set a day count; measured from the posting date.
  const insDays = Math.max(0, Math.round(+p.insightDays || 0));
  const posted = toDays(p.postedOn);
  const insightDueD = insDays > 0 && posted != null ? posted + insDays : null;
  return {
    fee, received, expenses, balance, profit: r2(received - expenses),
    payDue: payDueD != null ? fromDays(payDueD) : null, daysLeft, pay, since,
    mark, nextCheck: nextCheck != null ? fromDays(nextCheck) : null,
    dueIn: dd != null ? dd - nowDays : null,
    stIdx: STATUS_KEYS.indexOf(status),
    insightDue: insightDueD != null ? fromDays(insightDueD) : null,
    insightIn: insightDueD != null ? insightDueD - nowDays : null,
  };
}
export function unpaid(d) { return d.pay !== "paid" && d.pay !== "nofee" && d.pay !== "nodate"; }
export function payText(d) {
  if (d.pay === "due_soon") return d.daysLeft === 0 ? "Due today" : `Due in ${d.daysLeft}d`;
  if (d.pay === "overdue") return `Overdue ${d.daysLeft != null ? -d.daysLeft : 0}d`;
  if (d.pay === "pending") return `Due ${fmtShort(d.payDue)}`;
  return PAY_LABEL[d.pay];
}

export function reminders(projects, interval, currency) {
  const out = [];
  for (const p of projects) {
    const d = derive(p, interval);
    const who = p.client ? ` from ${p.client}` : "";
    if (unpaid(d) && d.since != null && d.since >= 0) {
      const ack = toDays(p.reminderAck);
      const snoozed = ack != null && d.mark != null && ack >= d.mark;
      let r = null;
      if (d.pay === "overdue") r = { sev: "crit", title: `Payment overdue by ${plural(-d.daysLeft, "day")}`, text: `${money(d.balance, currency)}${who} was due on ${fmtDate(d.payDue)}. Check your bank statement or follow up with the client.` };
      else if (d.daysLeft <= interval) r = { sev: "warn", title: d.daysLeft === 0 ? "Payment due today" : `Payment due in ${plural(d.daysLeft, "day")}`, text: `Expect ${money(d.balance, currency)}${who} by ${fmtDate(d.payDue)}.` };
      else if (d.since >= interval) r = { sev: "info", title: `Day ${d.since} payment check-in`, text: `Has any payment arrived? ${money(d.balance, currency)} outstanding, due ${fmtDate(d.payDue)}.` };
      if (r && !snoozed) out.push(Object.assign(r, { kind: "pay", project: p, d, order: d.daysLeft }));
    }
    if (!isPublished(p.status) && d.dueIn != null) {
      const stage = STATUS_LABEL[normStatus(p.status)];
      if (d.dueIn < 0) out.push({ sev: "crit", kind: "work", title: `Deliverable ${plural(-d.dueIn, "day")} late`, text: `Due ${fmtDate(p.dueDate)}. Current stage: ${stage}.`, project: p, d, order: d.dueIn });
      else if (d.dueIn <= 3) out.push({ sev: "warn", kind: "work", title: d.dueIn === 0 ? "Deliverable due today" : `Deliverable due in ${plural(d.dueIn, "day")}`, text: `Current stage: ${stage}.`, project: p, d, order: d.dueIn });
    }
    // Insight: remind to send insights to the client, only when a day count is set.
    if (d.insightDue && normStatus(p.status) !== "completed" && normStatus(p.status) !== "payment") {
      const ack = toDays(p.insightAck);
      const snoozed = ack != null && ack >= toDays(d.insightDue);
      if (d.insightIn <= 0 && !snoozed) {
        const late = -d.insightIn;
        out.push({ sev: late > 7 ? "crit" : "warn", kind: "insight", title: late === 0 ? "Send insights to the client" : `Insights due ${plural(late, "day")} ago`, text: `${p.insightDays} days since posting${who}. Send the post insights to the client.`, project: p, d, order: d.insightIn });
      }
    }
  }
  const rank = { crit: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.sev] - rank[b.sev] || ((a.order ?? 9999) - (b.order ?? 9999)));
}

// date -> [{t, project|todo, d?, label}]  (t: start|work|pay|check|todo)
export function dayItems(projects, todos, interval) {
  const ev = {};
  const add = (iso, item) => { if (iso) (ev[iso] = ev[iso] || []).push(item); };
  for (const p of projects) {
    const d = derive(p, interval);
    add(p.startDate, { t: "start", project: p, d, label: `Start: ${p.name}` });
    if (p.dueDate) add(p.dueDate, { t: "work", project: p, d, label: `Due: ${p.name}` });
    if (d.insightDue && normStatus(p.status) !== "completed" && normStatus(p.status) !== "payment") add(d.insightDue, { t: "insight", project: p, d, label: `Insights: ${p.name}` });
    if (unpaid(d)) {
      if (d.payDue) add(d.payDue, { t: "pay", project: p, d, label: `Payment: ${p.name}` });
      if (d.nextCheck && d.payDue && d.nextCheck < d.payDue) add(d.nextCheck, { t: "check", project: p, d, label: `Check-in: ${p.name}` });
    }
  }
  for (const t of todos) add(t.date, { t: "todo", todo: t, label: t.title || "" });
  const rank = { start: 1, work: 2, insight: 3, pay: 4, check: 5, todo: 6 };
  for (const k of Object.keys(ev)) ev[k].sort((a, b) => rank[a.t] - rank[b.t]);
  return ev;
}

// upcoming dates for an .ics export
export function syncItems(projects, todos, interval, currency) {
  const t = todayISO(), items = [];
  for (const p of projects) {
    const d = derive(p, interval);
    const client = p.client ? ` (${p.client})` : "";
    if (p.dueDate && p.dueDate >= t && !isPublished(p.status)) items.push({ key: `work-${p.id}`, date: p.dueDate, subject: `Deliverable due: ${p.name}${client}`, body: `Stage: ${STATUS_LABEL[normStatus(p.status)]}` });
    if (d.insightDue && d.insightDue >= t && normStatus(p.status) !== "completed" && normStatus(p.status) !== "payment") items.push({ key: `insight-${p.id}`, date: d.insightDue, subject: `Send insights to client: ${p.name}${client}`, body: `${p.insightDays} days after posting.` });
    if (unpaid(d) && d.payDue && d.payDue >= t) items.push({ key: `pay-${p.id}`, date: d.payDue, subject: `Payment due: ${p.name}${client} ${money(d.balance, currency)}`, body: `Payment term ${p.termDays || 0} days from ${fmtDate(p.startDate)}.` });
    if (unpaid(d) && d.nextCheck && d.nextCheck >= t && d.payDue && d.nextCheck < d.payDue) items.push({ key: `check-${p.id}`, date: d.nextCheck, subject: `Payment check-in: ${p.name}${client}`, body: `Check whether payment has arrived. ${money(d.balance, currency)} outstanding.` });
  }
  for (const td of todos) if (td.date && td.date >= t && !td.done) items.push({ key: `todo-${td.id}`, date: td.date, subject: `To-do: ${td.title || ""}`, body: td.note || "" });
  return items;
}

export function monthSummary(projects, mKey) {
  let rev = 0, exp = 0; const rows = [];
  for (const p of projects) {
    const pr = r2((p.payments || []).filter(x => ym(x.date) === mKey).reduce((a, x) => a + (+x.amount || 0), 0));
    const pe = r2((p.expenses || []).filter(x => ym(x.date) === mKey).reduce((a, x) => a + (+x.amount || 0), 0));
    if (pr || pe) { rows.push({ project: p, revenue: pr, expenses: pe, profit: r2(pr - pe) }); rev += pr; exp += pe; }
  }
  rows.sort((a, b) => b.profit - a.profit);
  return { revenue: r2(rev), expenses: r2(exp), profit: r2(rev - exp), rows };
}

// ---- bank-statement parsing ----
const MON = { jan: 1, feb: 2, mar: 3, mac: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, ogo: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dis: 12 };
function mk(y, m, d) { return (y > 1990 && y < 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) ? `${y}-${pad(m)}-${pad(d)}` : null; }
export function parseDate(v, order = "dmy") {
  if (v == null || v === "") return null;
  if (typeof v === "number") return (v > 20000 && v < 80000) ? fromDays(Math.floor(v) - 25569) : null;
  const s = String(v).trim(), yNow = new Date().getFullYear(); let m;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) return mk(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(s))) { let a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000; let d = a, mo = b; if (order === "mdy") { d = b; mo = a; } if (mo > 12 && d <= 12) { const t = d; d = mo; mo = t; } return mk(y, mo, d); }
  if ((m = /^(\d{1,2})[\s\-/]*([A-Za-z]{3,9})[\s\-/,]*(\d{2,4})?/.exec(s))) { const mo = MON[m[2].slice(0, 3).toLowerCase()]; if (!mo) return null; let y = m[3] ? +m[3] : yNow; if (y < 100) y += 2000; return mk(y, mo, +m[1]); }
  if ((m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s*(\d{4})?/.exec(s))) { const mo = MON[m[1].slice(0, 3).toLowerCase()]; return mo ? mk(m[3] ? +m[3] : yNow, mo, +m[2]) : null; }
  if ((m = /^(\d{1,2})[/\-](\d{1,2})$/.exec(s))) { let d = +m[1], mo = +m[2]; if (order === "mdy") { d = +m[2]; mo = +m[1]; } return mk(yNow, mo, d); }
  return null;
}
export function parseAmount(v) {
  if (typeof v === "number") return isFinite(v) ? v : null;
  let s = String(v == null ? "" : v).trim(); if (!s) return null;
  let neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bdr\b/i.test(s);
  if (/\bcr\b/i.test(s) || /\+$/.test(s)) neg = false;
  s = s.replace(/[^0-9.,]/g, ""); if (!/\d/.test(s)) return null;
  if (/,\d{1,2}$/.test(s) && (!s.includes(".") || s.lastIndexOf(".") < s.lastIndexOf(","))) s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = parseFloat(s); return isFinite(n) ? (neg ? -n : n) : null;
}
function colName(i) { let s = "", n = i; do { s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26) - 1; } while (n >= 0); return "Column " + s; }
const RX = { date: /date|tarikh|posting|txn dt|value dt/i, desc: /desc|particular|detail|narrat|transaction|remark|reference|keterangan|payee|memo|beneficiary/i, credit: /credit|deposit|money in|paid in|kredit|\bcr\b/i, amount: /amount|amt|jumlah/i };

export function setupTable(rows) {
  let header = -1, best = 0;
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = rows[i].map(c => String(c == null ? "" : c));
    const score = (r.some(c => RX.date.test(c)) ? 1 : 0) + (r.some(c => RX.credit.test(c) || RX.amount.test(c)) ? 1 : 0) + (r.some(c => RX.desc.test(c) && !RX.date.test(c)) ? 1 : 0);
    if (score > best) { best = score; header = i; }
  }
  if (best < 2) header = -1;
  const width = Math.max(...rows.map(r => r.length), 0);
  const head = [];
  for (let i = 0; i < width; i++) { const v = header >= 0 ? String(rows[header][i] == null ? "" : rows[header][i]).trim() : ""; head.push(v || colName(i)); }
  const data = rows.slice(header + 1);
  const find = (rx, skip = []) => head.findIndex((h, i) => rx.test(h) && !skip.includes(i));
  const date = Math.max(0, find(RX.date));
  const credit = find(RX.credit, [date]);
  const amount = credit >= 0 ? -1 : find(RX.amount, [date]);
  let desc = find(RX.desc, [date, credit, amount]);
  if (desc < 0) { let bl = 0; head.forEach((_, i) => { if ([date, credit, amount].includes(i)) return; const L = data.slice(0, 20).reduce((a, r) => a + String(r[i] == null ? "" : r[i]).length, 0); if (L > bl) { bl = L; desc = i; } }); }
  return { header: head, data, map: { date, desc, credit, amount } };
}
export function creditsFromTable(data, col, order) {
  const out = [];
  for (const r of data) {
    const cell = i => (i >= 0 && i < r.length ? r[i] : "");
    const d = parseDate(cell(col.date), order); if (!d) continue;
    const src = col.credit >= 0 ? col.credit : col.amount;
    const v = src >= 0 ? parseAmount(cell(src)) : null;
    if (!v || v <= 0) continue;
    const desc = col.desc >= 0 ? String(cell(col.desc)).replace(/\s+/g, " ").trim() : "";
    out.push({ date: d, amount: r2(v), desc, sure: true });
  }
  return out;
}

// pdf.js text lines -> credits, using the balance column
const PDF_DATE = /^\s*(\d{4}-\d{2}-\d{2}|\d{1,2}[/\-.]\d{1,2}(?:[/\-.]\d{2,4})?|\d{1,2}\s?[A-Za-z]{3,9}(?:\s?\d{2,4})?)\b/;
const PDF_AMT = /(?<![\w.,])\(?-?\d{1,3}(?:,\d{3})*\.\d{2}\)?(?:\s?(?:CR|DR)\b|[+\-](?!\d))?/ig;
const CREDIT_WORDS = /\b(deposit|credit|cr|inward|received|duitnow cr|ibg cr|giro cr|transfer from|tt in|remittance in)\b/i;
export function creditsFromPdf(lines, order = "dmy") {
  const out = []; let prevBal = null, last = null;
  for (const raw of lines) {
    const line = raw.trim(); if (!line) continue;
    const amts = [...line.matchAll(PDF_AMT)].map(m => [m[0], parseAmount(m[0])]).filter(([, v]) => v != null);
    if (/balance|baki/i.test(line) && amts.length && !PDF_DATE.test(line)) { prevBal = Math.abs(amts[amts.length - 1][1]); continue; }
    const m = PDF_DATE.exec(line);
    const d = m ? parseDate(m[1], order) : null;
    if (!d) { if (last && !amts.length && last.desc.length < 160) last.desc = (last.desc + " " + line).trim(); continue; }
    if (!amts.length) { last = null; continue; }
    let desc = line.slice(m.index + m[0].length).replace(PDF_AMT, "").replace(/\s+/g, " ").trim();
    let credit = null, sure = false;
    const tagged = amts.filter(([t]) => /cr\b|\+$/i.test(t)).map(([, v]) => v);
    if (tagged.length) { credit = Math.abs(tagged[0]); sure = true; }
    else if (amts.length >= 2) {
      const amt = Math.abs(amts[amts.length - 2][1]), bal = Math.abs(amts[amts.length - 1][1]);
      if (prevBal != null) {
        if (Math.abs(prevBal + amt - bal) < 0.011) { credit = amt; sure = true; }
        else if (Math.abs(prevBal - amt - bal) < 0.011) credit = null;
        else credit = CREDIT_WORDS.test(desc) ? amt : null;
      } else if (CREDIT_WORDS.test(desc)) credit = amt;
      prevBal = bal;
    } else if (CREDIT_WORDS.test(desc)) credit = Math.abs(amts[0][1]);
    last = null;
    if (credit && credit > 0) { last = { date: d, amount: r2(credit), desc, sure }; out.push(last); }
  }
  return out;
}

export function finishCredits(credits, projects, interval) {
  const seen = {};
  for (const p of projects) for (const x of (p.payments || [])) if (x.txnKey) seen[x.txnKey] = p.id;
  for (const c of credits) {
    c.key = `${c.date}|${c.amount.toFixed(2)}|${c.desc.slice(0, 60).toLowerCase()}`;
    if (seen[c.key]) { c.already = true; c.match = seen[c.key]; c.pick = false; c.why = ""; continue; }
    const s = suggest(c, projects, interval);
    c.already = false; c.sugg = s ? s.id : ""; c.why = s ? s.why.join(", ") : ""; c.match = s ? s.id : ""; c.pick = !!s && (c.sure !== false);
  }
  return credits;
}
function suggest(c, projects, interval) {
  let best = null, bs = 0; const desc = c.desc.toLowerCase(), cd = toDays(c.date);
  for (const p of projects) {
    const d = derive(p, interval); if (d.pay === "paid") continue;
    let s = 0; const why = [];
    if (d.balance > 0 && Math.abs(c.amount - d.balance) < 0.01) { s += 3; why.push("amount equals balance"); }
    else if (d.fee > 0 && Math.abs(c.amount - d.fee) < 0.01) { s += 2; why.push("amount equals fee"); }
    const words = `${p.client || ""} ${p.name || ""}`.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOP.has(w));
    if (words.some(w => desc.includes(w))) { s += 2; why.push("name found in description"); }
    const sd = toDays(p.startDate);
    if (sd != null && cd != null) { if (cd >= sd) s += 1; else if (cd < sd - 30) s -= 2; }
    if (s > bs) { bs = s; best = { id: p.id, why }; }
  }
  return bs >= 3 ? best : null;
}

// ---- .ics ----
function icsText(s) { return String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n"); }
export function exportIcs(items) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Project Payment Tracker//EN", "CALSCALE:GREGORIAN"];
  for (const it of items) {
    const d = it.date.replace(/-/g, ""), end = fromDays(toDays(it.date) + 1).replace(/-/g, "");
    lines.push("BEGIN:VEVENT", `UID:${it.key}@project-payment-tracker`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${end}`, `SUMMARY:${icsText(it.subject)}`,
      `DESCRIPTION:${icsText(it.body || "")}`, "CATEGORIES:Project Tracker", "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(it.subject)}`, "TRIGGER:-PT15H", "END:VALARM", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
