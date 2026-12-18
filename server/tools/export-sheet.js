/* Nightly read-only copy of the exam data to a Google Sheet (owner decision 4: nobody edits data by hand any more; the copy is for
   reading, filtering and backup). Each table → a tab of the target, cleared then written, with a note row first.
   _sessions and _passwords are never in the nightly copy. --all writes every tab in the original layout (no note row, hidden flags
   kept) — only for a rollback to Apps Script: the copy then holds password hashes, so keep that Sheet private and delete it after.

   node tools/export-sheet.js --target <spreadsheet id> [--all]
   env: DATABASE_URL (+ PGSSL=1), GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN (scope spreadsheets) */
"use strict";
const { openStore } = require("../store-pg");

const NOTE = "สำเนาอัตโนมัติ — แก้ที่นี่ไม่มีผล (ข้อมูลจริงอยู่ในฐานข้อมูลของระบบสอบ)";
const NEVER = ["_sessions", "_passwords"];
const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30), BKK = 7 * 3600000;

/* A stored cell → what Sheets should hold: a Date as a date serial in Bangkok time, blanks as "". */
function cellOut(v) {
  if (v instanceof Date) return (v.getTime() + BKK - EPOCH) / DAY;
  if (v === null || v === undefined) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return v;
}

const bangkokNow = () => new Date(Date.now() + BKK).toISOString().replace("T", " ").slice(0, 16) + " (เวลาไทย)";

async function exportSheet({ pool, store, google, target, all, log }) {
  log = log || console;
  if (!target) throw new Error("no target spreadsheet (EXPORT_SHEET_ID)");
  store = store || await openStore(pool);
  const have = new Map((await google.sheetsMeta(target)).map(t => [t.title, t]));
  let tabs = 0, rows = 0;
  for (const [name, sd] of Object.entries(store.sheets)) {
    if (!all && NEVER.includes(name)) continue;
    const values = sd.data.map(r => Array.from(r, cellOut));
    if (!all) values.unshift([NOTE, "ส่งออกเมื่อ " + bangkokNow()]);
    const width = values.reduce((m, r) => Math.max(m, r.length), 1);
    const g = { rows: Math.max(values.length, 1), cols: all ? Math.max(width, sd.maxCols || 26) : width, hidden: all ? !!sd.hidden : false };
    const t = have.get(name);
    if (!t) await google.sheetsAddTab(target, name, g);
    else {
      await google.sheetsClear(target, name);
      await google.sheetsSetTab(target, t.sheetId, {
        rows: all || g.rows > t.rows ? g.rows : undefined, cols: all || g.cols > t.cols ? g.cols : undefined, hidden: g.hidden });
    }
    if (values.length) await google.sheetsPut(target, name, values);
    tabs++; rows += Math.max(0, sd.data.length - 1);
  }
  log.info("export: " + tabs + " tabs, " + rows + " rows" + (all ? " (all tabs, for rollback)" : ""));
  return { tabs, rows };
}

/* The 02:00 job (server/index.js): the tables are copied inside the request queue (job), so the copy is one moment in time;
   the slow Google calls run after, outside the queue. null when not set up. */
async function nightly({ job, env, google, log }) {
  log = log || console;
  if (!env.EXPORT_SHEET_ID || !env.GOOGLE_REFRESH_TOKEN) { log.info("export: EXPORT_SHEET_ID / GOOGLE_* not set — skipped"); return null; }
  const sheets = await job(rt => structuredClone(rt.store.sheets));
  return exportSheet({ store: { sheets }, google: google || require("../google").createGoogle({ env }), target: env.EXPORT_SHEET_ID, log });
}

if (require.main === module) {
  (async () => {
    const v = process.argv.slice(2), a = { all: v.includes("--all") };
    const i = v.indexOf("--target"); if (i >= 0) a.target = v[i + 1];
    if (!a.target || !process.env.DATABASE_URL) throw new Error("usage: DATABASE_URL=… node tools/export-sheet.js --target <id> [--all]");
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: process.env.PGSSL === "1" ? { rejectUnauthorized: false } : undefined });
    const google = require("../google").createGoogle({ env: process.env });
    try { await exportSheet({ pool, google, target: a.target, all: a.all }); } finally { await pool.end(); }
  })().catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { exportSheet, nightly, cellOut, NOTE };
