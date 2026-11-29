// Local-first storage with optional Google Drive sync.
//
// - Data lives in IndexedDB on each device (works fully offline, signed out).
// - When signed in, one JSON file in the Google Drive "appDataFolder" (a hidden
//   per-app folder the app can only see its own file in) keeps devices in sync.
// - Sync is last-write-wins by a `modified` timestamp: pull on sign-in/focus,
//   debounced push on change.

const DB_NAME = "project-tracker";
const STORE = "kv";
const KEY = "data";
const FILENAME = "tracker.json";
const SCOPE = "openid email https://www.googleapis.com/auth/drive.appdata";
const GIS = "https://accounts.google.com/gsi/client";

export const DEFAULT_DATA = () => ({
  version: 1,
  settings: { currency: "MYR", interval: 15, syncChoice: null },
  projects: [], todos: [], statements: [],
  modified: new Date().toISOString(),
});

// ---------- IndexedDB (local) ----------
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function loadLocal() {
  try {
    const db = await idb();
    return await new Promise((res, rej) => {
      const t = db.transaction(STORE, "readonly").objectStore(STORE).get(KEY);
      t.onsuccess = () => res(t.result || null); t.onerror = () => rej(t.error);
    });
  } catch { return null; }
}
export async function saveLocal(data) {
  try {
    const db = await idb();
    await new Promise((res, rej) => {
      const t = db.transaction(STORE, "readwrite").objectStore(STORE).put(data, KEY);
      t.onsuccess = res; t.onerror = () => rej(t.error);
    });
  } catch { /* private mode / blocked storage: keep running in memory */ }
}

// ---------- Google Drive ----------
let tokenClient = null, accessToken = null, fileId = null, gisReady = null, userEmail = null;

function loadGis() {
  if (!gisReady) gisReady = new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = document.createElement("script");
    s.src = GIS; s.async = true; s.defer = true;
    s.onload = res; s.onerror = () => rej(new Error("Could not reach Google sign-in. Check your connection."));
    document.head.appendChild(s);
  });
  return gisReady;
}

export function driveConfigured() {
  return !!(window.PT_CONFIG && window.PT_CONFIG.googleClientId);
}

// Interactive sign-in (call from a click). Resolves the access token.
export async function signIn() {
  if (!driveConfigured()) throw new Error("Google Drive is not set up. Add your client ID in config.js (see README).");
  await loadGis();
  const clientId = window.PT_CONFIG.googleClientId;
  return new Promise((res, rej) => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId, scope: SCOPE,
      callback: async (resp) => {
        if (resp.error) return rej(new Error(resp.error_description || "Google sign-in was cancelled."));
        accessToken = resp.access_token;
        try { localStorage.setItem("pt-signed-in", "1"); } catch {}
        try { userEmail = await fetchEmail(); } catch { userEmail = null; }
        res({ token: accessToken, email: userEmail });
      },
    });
    tokenClient.requestAccessToken({ prompt: "" });
  });
}

export function wasSignedIn() { try { return localStorage.getItem("pt-signed-in") === "1"; } catch { return false; } }
export function signedIn() { return !!accessToken; }
export function email() { return userEmail; }
export function signOut() {
  accessToken = null; fileId = null; userEmail = null;
  try { localStorage.removeItem("pt-signed-in"); } catch {}
  try { if (window.google?.accounts?.oauth2) {/* token revoke is best-effort */} } catch {}
}

// Fetch the owner's published-to-web Google Sheet (CSV) and return a Set of
// lower-case approved emails. Looks for an "email" column and an optional
// "allowed/access/approve" column (Yes/true/1/✓ = approved). With no such
// column, every listed email counts as approved. Throws on network failure so
// the caller can fail closed.
export async function fetchAllowlist(url) {
  const bust = url + (url.includes("?") ? "&" : "?") + "_=" + Date.now();
  const r = await fetch(bust, { cache: "no-store" });
  if (!r.ok) throw new Error("Could not read the approved-users sheet (" + r.status + ").");
  return parseAllowlistCsv(await r.text());
}
function parseAllowlistCsv(text) {
  const rows = csvRows(text).filter(r => r.some(c => String(c).trim() !== ""));
  const out = new Set();
  if (!rows.length) return out;
  const head = rows[0].map(c => String(c).trim().toLowerCase());
  const hasHeader = head.some(h => /e-?mail/.test(h));
  let emailCol = head.findIndex(h => /e-?mail/.test(h));
  let allowCol = head.findIndex(h => /allow|access|approve|enable|active/.test(h));
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const yes = v => { const s = String(v).trim().toLowerCase(); return s === "" || ["y", "yes", "true", "1", "approved", "allow", "allowed", "active", "✓", "x"].includes(s); };
  const body = hasHeader ? rows.slice(1) : rows;
  for (const row of body) {
    let email = emailCol >= 0 ? row[emailCol] : row.find(c => EMAIL.test(String(c).trim()));
    email = String(email || "").trim().toLowerCase();
    if (!EMAIL.test(email)) continue;
    if (allowCol >= 0 && !yes(row[allowCol])) continue;
    out.add(email);
  }
  return out;
}
function csvRows(text) {
  text = text.replace(/^﻿/, "");
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function fetchEmail() {
  const r = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!r.ok) return null;
  const j = await r.json();
  return (j.email || "").toLowerCase() || null;
}

async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${accessToken}`, ...(opts.headers || {}) } });
  if (r.status === 401) { accessToken = null; throw { code: "auth", message: "Google sign-in expired. Sign in again to sync." }; }
  if (!r.ok) throw { code: "http", message: `Google Drive error (${r.status}).` };
  return r;
}

async function findFile() {
  if (fileId) return fileId;
  const r = await api(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${encodeURIComponent("name='" + FILENAME + "'")}&fields=files(id,modifiedTime)`);
  const j = await r.json();
  fileId = j.files && j.files.length ? j.files[0].id : null;
  return fileId;
}

export async function pull() {
  if (!accessToken) return null;
  const id = await findFile();
  if (!id) return null;
  const r = await api(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`);
  try { return await r.json(); } catch { return null; }
}

export async function push(data) {
  if (!accessToken) return;
  const id = await findFile();
  const meta = id ? {} : { name: FILENAME, parents: ["appDataFolder"] };
  const boundary = "pt" + Math.random().toString(36).slice(2);
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`;
  const url = id
    ? `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=multipart`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";
  const r = await api(url, { method: id ? "PATCH" : "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body });
  const j = await r.json(); fileId = j.id || fileId;
}
