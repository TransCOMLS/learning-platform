/* One-time move of the exam system from the live Google Sheet + Drive into PostgreSQL (owner runs it once, with MAINTENANCE on).
   Reads every Code.gs SHEETS tab the spreadsheet has (values as Sheets typed them), the files in the certificate and question-picture
   folders plus every course's certificate template, and writes it all in ONE transaction. Refuses a database that already holds data.
   Secrets (SALT, CODE_PEPPER, SSO_SECRET_LEARN) never go in the props file: copy them into Railway variables EXAM_PROP_<NAME>.

   node tools/import-sheet.js --sheet <spreadsheet id> [--props props.json] [--dry]
   env: DATABASE_URL (+ PGSSL=1), GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN (scopes spreadsheets + drive.readonly) */
"use strict";
const { ensureSchema, saveJournal } = require("../store-pg");
const { createRuntime } = require("../gas/runtime");

const ALLOWED_PROPS = ["ADMIN_EMAILS", "CERT_FOLDER_ID", "EXAM_IMAGES_FOLDER_ID", "MAIN_API_URL", "CODES_DAY"];
const SECRET_PROPS = ["SALT", "CODE_PEPPER", "SSO_SECRET_LEARN"];
const FOLDER_PROPS = ["CERT_FOLDER_ID", "EXAM_IMAGES_FOLDER_ID"];
/* Columns Code.gs writes as text, where a person typing in the Sheet makes a real date. */
const DATE_COLS = ["startDate", "endDate", "deleteAfter", "regUntil"];
const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30), BKK = 7 * 3600000;

const serialToDate = n => new Date(Math.round(EPOCH + n * DAY - BKK));

/* Sheets values → the rows the runtime holds: padded to the sheet's width, typed dates back to Date. */
function rowsOf(values) {
  const width = values.reduce((m, r) => Math.max(m, r.length), 0);
  const header = values[0] || [];
  const dateAt = new Set(header.map((h, j) => (DATE_COLS.includes(h) ? j : -1)).filter(j => j >= 0));
  return values.map((r, i) => {
    const row = Array.from({ length: width }, (_, j) => (j < r.length && r[j] != null ? r[j] : ""));
    if (i > 0) for (const j of dateAt) if (typeof row[j] === "number" && row[j] > 0 && row[j] < 1e6) row[j] = serialToDate(row[j]);
    return row;
  });
}

function checkProps(props) {
  for (const k of Object.keys(props || {})) {
    if (SECRET_PROPS.includes(k)) throw new Error(k + " is a secret: set it as the Railway variable EXAM_PROP_" + k + ", not in the props file");
    if (!ALLOWED_PROPS.includes(k)) throw new Error("unknown property " + k + " (allowed: " + ALLOWED_PROPS.join(", ") + ")");
  }
}

const qi = s => '"' + String(s).replace(/"/g, '""') + '"';

/* Tables with only a header row (and the properties and folders Code.gs made with them), e.g. after someone opened the new
   server before the import: removed in one transaction so the import starts from a clean database. */
async function clearLeftovers(pool, names, log) {
  const db = await pool.connect();
  try {
    await db.query("begin");
    for (const t of names) await db.query(`drop table if exists exam.${qi(t)}`);
    await db.query("delete from exam._sheets");
    await db.query("delete from exam._props");
    await db.query("delete from exam.folders");
    await db.query("commit");
    log.info("removed " + names.length + " empty tables left from before the import");
  } catch (e) { try { await db.query("rollback"); } catch (e2) { /* gone */ } throw e; } finally { db.release(); }
}

async function importSheet({ pool, google, sheetId, props, dry, log }) {
  log = log || console;
  props = props || {};
  checkProps(props);
  await ensureSchema(pool);
  const left = (await pool.query("select name from exam._sheets")).rows.map(r => r.name);
  let used = (await pool.query("select count(*)::int n from exam.files")).rows[0].n;
  for (const t of left) used += (await pool.query(`select count(*)::int n from exam.${qi(t)} where pos > 1`)).rows[0].n;
  if (used) throw new Error("the database is not empty — the import runs once, into a fresh database");
  if (left.length && !dry) await clearLeftovers(pool, left, log);

  const names = Object.keys(createRuntime({}).ctx.SHEETS);
  const meta = (await google.sheetsMeta(sheetId)).filter(m => names.includes(m.title));
  const values = await google.sheetsGet(sheetId, meta.map(m => m.title));
  const ops = [], tables = {};
  for (const m of meta) {
    const rows = rowsOf(values[m.title] || []);
    ops.push({ t: "sheet", sheet: m.title });
    if (m.hidden) ops.push({ t: "hide", sheet: m.title });
    if (m.cols) ops.push({ t: "maxcols", sheet: m.title, n: m.cols });
    rows.forEach((row, i) => ops.push({ t: "row", sheet: m.title, pos: i + 1, row }));
    tables[m.title] = Math.max(0, rows.length - 1);
    log.info("sheet " + m.title + ": " + tables[m.title] + " rows");
  }

  for (const k of Object.keys(props)) if (props[k] !== "" && props[k] != null) ops.push({ t: "prop", k, v: String(props[k]) });

  const files = new Map();
  for (const k of FOLDER_PROPS) {
    const id = props[k];
    if (!id) continue;
    ops.push({ t: "folder", folder: { id, name: k, parent: null, trashed: false } });
    for (const f of await google.driveList(id)) files.set(f.id, Object.assign({ folder: id }, f));
  }
  const C = values.Courses ? rowsOf(values.Courses) : [];
  const tcol = C.length ? C[0].indexOf("certTemplate") : -1;
  for (const row of C.slice(1)) {
    const id = tcol >= 0 && row[tcol];
    if (!id || files.has(id)) continue;
    files.set(id, Object.assign({ folder: props.CERT_FOLDER_ID || null }, await google.driveFile(id)));
  }
  for (const f of files.values()) {
    const bytes = await google.driveDownload(f.id);
    ops.push({ t: "file", file: { id: f.id, folder: f.folder, name: f.name, type: f.mimeType, size: bytes.length, trashed: false,
      sharing: f.shared ? "anyone" : null, bytes }, bytes: true });
    log.info("file " + f.name + " (" + bytes.length + " bytes" + (f.shared ? ", public" : "") + ")");
  }

  if (!dry) await saveJournal(pool, ops);
  log.info((dry ? "dry run — nothing written. " : "imported. ") + Object.keys(tables).length + " sheets, " + files.size + " files");
  return { tables, files: files.size };
}

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--dry") o.dry = true;
    else if (argv[i] === "--sheet") o.sheet = argv[++i];
    else if (argv[i] === "--props") o.props = argv[++i];
    else throw new Error("unknown argument " + argv[i]);
  }
  return o;
}

if (require.main === module) {
  (async () => {
    const a = args(process.argv.slice(2));
    if (!a.sheet || !process.env.DATABASE_URL) throw new Error("usage: DATABASE_URL=… node tools/import-sheet.js --sheet <id> [--props props.json] [--dry]");
    const { Pool } = require("pg");
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2, ssl: process.env.PGSSL === "1" ? { rejectUnauthorized: false } : undefined });
    const props = a.props ? JSON.parse(require("fs").readFileSync(a.props, "utf8")) : {};
    const google = require("../google").createGoogle({ env: process.env });
    try { await importSheet({ pool, google, sheetId: a.sheet, props, dry: a.dry }); } finally { await pool.end(); }
  })().catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { importSheet, rowsOf, ALLOWED_PROPS, SECRET_PROPS };
