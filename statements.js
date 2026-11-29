// Read bank statements in the browser: CSV, Excel (SheetJS) and PDF (pdf.js).
import { setupTable, creditsFromTable, creditsFromPdf } from "./logic.js";

const SHEETJS = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDFWORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const loaded = {};
function loadScript(src) {
  if (!loaded[src]) loaded[src] = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = () => { delete loaded[src]; rej(new Error("Could not load a required library. Check your internet connection and try again.")); };
    document.head.appendChild(s);
  });
  return loaded[src];
}

function parseCSV(text) {
  text = text.replace(/^﻿/, "");
  const first = text.split(/\r?\n/).slice(0, 5).join("\n");
  const delim = [",", ";", "\t"].map(d => [d, (first.match(new RegExp(d === "\t" ? "\\t" : d, "g")) || []).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ""));
}

// Returns {kind:'table', header, data, map, order, credits} or {kind:'pdf', credits}
export async function readStatement(file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (ext === "csv") {
    const t = setupTable(parseCSV(await file.text()));
    return { kind: "table", order: "dmy", ...t, credits: creditsFromTable(t.data, t.map, "dmy") };
  }
  if (ext === "xlsx" || ext === "xls" || ext === "xlsm") {
    await loadScript(SHEETJS);
    const wb = window.XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellDates: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }).filter(r => r.some(c => String(c).trim() !== ""));
    const t = setupTable(rows);
    return { kind: "table", order: "dmy", ...t, credits: creditsFromTable(t.data, t.map, "dmy") };
  }
  if (ext === "pdf") {
    await loadScript(PDFJS);
    const lib = window.pdfjsLib;
    lib.GlobalWorkerOptions.workerSrc = PDFWORKER;
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    const lines = [];
    for (let i = 1; i <= Math.min(doc.numPages, 40); i++) {
      const pg = await doc.getPage(i), tc = await pg.getTextContent(), byY = {};
      for (const it of tc.items) { if (!it.str || !it.str.trim()) continue; const y = Math.round(it.transform[5] / 3) * 3; (byY[y] = byY[y] || []).push({ x: it.transform[4], s: it.str }); }
      Object.keys(byY).map(Number).sort((a, b) => b - a).forEach(y => lines.push(byY[y].sort((a, b) => a.x - b.x).map(o => o.s).join("  ")));
    }
    if (!lines.join("").trim()) throw new Error("This PDF has no readable text (it may be a scanned image). Download a CSV or Excel statement from your bank instead.");
    return { kind: "pdf", credits: creditsFromPdf(lines) };
  }
  throw new Error("Choose a CSV, Excel or PDF statement.");
}
