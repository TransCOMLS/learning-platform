/* PostgreSQL side of the exam runtime: loads the MemoryStore at start (openStore), saves one request's journal in one
   transaction (saveJournal) and puts memory back in step after a failed save (reloadTables). Schema: server/db/schema.sql.
   Each sheet is a real table exam."<Sheet>": pos (1 = header row, as in the Sheet), _n (row length) and one jsonb column per
   position, named after the header when that is a plain name (else c<n>); names never change once made. */
"use strict";
const fs = require("fs"), path = require("path");
const { newSheetData } = require("./gas/sheets");

const SCHEMA_SQL = fs.readFileSync(path.join(__dirname, "db/schema.sql"), "utf8");
const qi = s => '"' + String(s).replace(/"/g, '""') + '"';
const tbl = name => "exam." + qi(name);

/* PostgreSQL refuses NUL in text and jsonb and lone UTF-16 surrogates in jsonb; one such character typed by a person would
   make the whole save fail. NUL is dropped, a lone surrogate becomes U+FFFD. */
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const cleanText = s => (typeof s === "string" ? s.replace(/\u0000/g, "").replace(LONE, "\uFFFD") : s);
const cleanJson = o => JSON.stringify(o, (k, v) => cleanText(v));

/* Cell value ↔ jsonb text. Dates, null and undefined get tags so they come back as they went in. */
function enc(v) {
  if (v === undefined) return '{"$u":1}';
  if (v === null) return '{"$null":1}';
  if (Object.prototype.toString.call(v) === "[object Date]") return JSON.stringify({ $d: v.getTime() });
  if (typeof v === "number" && !isFinite(v)) return JSON.stringify(String(v));
  return cleanJson(v);
}
function dec(j) {
  if (j && typeof j === "object" && !Array.isArray(j)) {
    if ("$d" in j) return new Date(j.$d);
    if ("$null" in j) return null;
    if ("$u" in j) return undefined;
  }
  return j;
}
const toBuf = b => (b == null ? null : Buffer.isBuffer(b) ? b : Buffer.from(Array.from(b, x => x & 255)));
const fromBuf = b => (b == null ? b : new Int8Array(b.buffer, b.byteOffset, b.length)); // Code.gs bytes are signed, like Apps Script

const PLAIN = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
function colNames(cols, header, width) {
  const out = cols.slice(), used = new Set(out.map(c => c.toLowerCase()).concat(["pos", "_n"]));
  for (let j = out.length; j < width; j++) {
    const h = header && typeof header[j] === "string" ? header[j] : "";
    const name = PLAIN.test(h) && !used.has(h.toLowerCase()) ? h : "c" + (j + 1);
    out.push(used.has(name.toLowerCase()) ? "c" + (j + 1) + "_" + j : name);
    used.add(out[j].toLowerCase());
  }
  return out;
}

async function ensureSchema(db) { await db.query(SCHEMA_SQL); }

async function loadSheet(db, name, meta) {
  const r = await db.query(`select * from ${tbl(name)} order by pos`);
  const sd = newSheetData(name);
  sd.hidden = meta.hidden; sd.maxCols = meta.max_cols;
  const cols = meta.cols || [];
  for (const row of r.rows) {
    while (sd.data.length < row.pos - 1) sd.data.push([]); // rows Sheets kept blank are never journaled
    const a = new Array(row._n);
    for (let j = 0; j < row._n; j++) a[j] = j < cols.length && row[cols[j]] !== null ? dec(row[cols[j]]) : "";
    sd.data.push(a);
  }
  return sd;
}

async function loadProps(db) {
  const r = await db.query("select k, v from exam._props");
  const props = {};
  for (const x of r.rows) props[x.k] = x.v;
  return props;
}

async function loadDrive(db) {
  const drive = { folders: {}, files: [], seq: 0, blockSharing: false };
  const seqOf = id => Number(String(id).replace(/^\D+/, "")) || 0;
  for (const f of (await db.query("select * from exam.folders order by id")).rows) {
    const o = { id: f.id, name: f.name, parent: f.parent, trashed: f.trashed };
    if (f.sharing != null) o.sharing = f.sharing;
    drive.folders[f.id] = o; drive.seq = Math.max(drive.seq, seqOf(f.id));
  }
  for (const f of (await db.query("select * from exam.files order by id")).rows) {
    const o = { id: f.id, folder: f.folder, name: f.name, type: f.type, bytes: fromBuf(f.bytes), size: f.size, trashed: f.trashed };
    if (f.sharing != null) o.sharing = f.sharing;
    drive.files.push(o); drive.seq = Math.max(drive.seq, seqOf(f.id));
  }
  return drive;
}

/* Reads the whole exam schema into a MemoryStore (runtime.js emptyStore() shape). */
async function openStore(pool) {
  const db = await pool.connect();
  try {
    await ensureSchema(db);
    const store = { sheets: {}, props: await loadProps(db), drive: await loadDrive(db) };
    for (const m of (await db.query("select * from exam._sheets order by ord")).rows) store.sheets[m.name] = await loadSheet(db, m.name, m);
    return store;
  } finally { db.release(); }
}

/* Deploy overlap: Railway keeps the old process serving until the new one is healthy, and each holds its own copy in memory.
   Every server start takes the next generation number before it loads the store; a save that carries an older number is
   refused (err.fenced), so the old process can never write rows by position over data it has not seen. */
async function takeGeneration(pool) {
  await ensureSchema(pool);
  const r = await pool.query(`insert into exam._meta (k, v) values ('gen', 1) on conflict (k) do update set v = exam._meta.v + 1 returning v`);
  return Number(r.rows[0].v);
}

/* Saves the ops of one request in one transaction. Throws (after ROLLBACK) when anything fails. gen (from takeGeneration):
   refused with err.fenced when a newer server has started since. */
async function saveJournal(pool, ops, gen) {
  if (ops && !Array.isArray(ops)) ops = ops.ops;
  if (!ops || !ops.length) return;
  const db = await pool.connect();
  const metas = new Map(); // sheet → {cols, header}
  async function meta(sheet) {
    if (metas.has(sheet)) return metas.get(sheet);
    const r = await db.query("select cols from exam._sheets where name = $1 for update", [sheet]);
    if (!r.rows.length) throw new Error("no table for sheet " + sheet);
    const h = await db.query(`select * from ${tbl(sheet)} where pos = 1`);
    const m = { cols: r.rows[0].cols, header: null };
    if (h.rows.length) m.header = m.cols.map(c => dec(h.rows[0][c]));
    metas.set(sheet, m);
    return m;
  }
  async function widen(sheet, m, width) {
    if (width <= m.cols.length) return;
    const cols = colNames(m.cols, m.header, width);
    for (let j = m.cols.length; j < cols.length; j++) await db.query(`alter table ${tbl(sheet)} add column ${qi(cols[j])} jsonb`);
    m.cols = cols;
    await db.query("update exam._sheets set cols = $2 where name = $1", [sheet, JSON.stringify(cols)]);
  }
  try {
    await db.query("begin");
    if (gen != null) {
      const g = await db.query("select v from exam._meta where k = 'gen' for update");
      if (!g.rows.length || Number(g.rows[0].v) !== gen) { const e = new Error("a newer server process has started"); e.fenced = true; throw e; }
    }
    for (const op of ops) {
      switch (op.t) {
        case "sheet":
          await db.query("insert into exam._sheets (name) values ($1) on conflict (name) do nothing", [op.sheet]);
          await db.query(`create table if not exists ${tbl(op.sheet)} (pos int primary key, _n int not null)`);
          break;
        case "row": {
          const m = await meta(op.sheet);
          if (op.pos === 1) m.header = op.row.slice();
          await widen(op.sheet, m, op.row.length);
          const vals = m.cols.map((c, j) => (j < op.row.length ? enc(op.row[j]) : null));
          const names = m.cols.map(qi);
          const ph = names.map((_, j) => "$" + (j + 3) + "::jsonb");
          await db.query(`insert into ${tbl(op.sheet)} (pos, _n${names.map(n => ", " + n).join("")}) values ($1, $2${ph.map(p => ", " + p).join("")})
            on conflict (pos) do update set _n = excluded._n${names.map(n => ", " + n + " = excluded." + n).join("")}`, [op.pos, op.row.length, ...vals]);
          break;
        }
        case "del": {
          const t = tbl(op.sheet);
          await meta(op.sheet);
          await db.query(`delete from ${t} where pos = $1`, [op.pos]);
          await db.query(`update ${t} set pos = -pos where pos > $1`, [op.pos]); // two steps: the primary key is checked per row
          await db.query(`update ${t} set pos = -pos - 1 where pos < 0`);
          if (op.pos === 1) metas.delete(op.sheet);
          break;
        }
        case "clear": await meta(op.sheet); await db.query(`delete from ${tbl(op.sheet)}`); metas.get(op.sheet).header = null; break;
        case "hide": await db.query("update exam._sheets set hidden = true where name = $1", [op.sheet]); break;
        case "maxcols": await db.query("update exam._sheets set max_cols = $2 where name = $1", [op.sheet, op.n]); break;
        case "prop":
          if (op.v === null) await db.query("delete from exam._props where k = $1", [op.k]);
          else await db.query("insert into exam._props (k, v) values ($1, $2) on conflict (k) do update set v = excluded.v", [op.k, cleanText(op.v)]);
          break;
        case "folder": {
          const f = op.folder;
          await db.query(`insert into exam.folders (id, name, parent, trashed, sharing) values ($1, $2, $3, $4, $5)
            on conflict (id) do update set name = excluded.name, parent = excluded.parent, trashed = excluded.trashed, sharing = excluded.sharing`,
          [f.id, cleanText(f.name), f.parent, !!f.trashed, f.sharing == null ? null : String(f.sharing)]);
          break;
        }
        case "file": {
          const f = op.file;
          const args = [f.id, f.folder, cleanText(f.name), f.type, f.size, !!f.trashed, f.sharing == null ? null : String(f.sharing)];
          if (op.bytes) await db.query(`insert into exam.files (id, folder, name, type, size, trashed, sharing, bytes) values ($1, $2, $3, $4, $5, $6, $7, $8)
            on conflict (id) do update set folder = excluded.folder, name = excluded.name, type = excluded.type, size = excluded.size,
            trashed = excluded.trashed, sharing = excluded.sharing, bytes = excluded.bytes`, [...args, toBuf(f.bytes)]);
          else await db.query(`insert into exam.files (id, folder, name, type, size, trashed, sharing) values ($1, $2, $3, $4, $5, $6, $7)
            on conflict (id) do update set folder = excluded.folder, name = excluded.name, type = excluded.type, size = excluded.size,
            trashed = excluded.trashed, sharing = excluded.sharing`, args);
          break;
        }
        case "mail": await db.query("insert into exam.outbox (msg) values ($1::jsonb)", [cleanJson(op.m)]); break;
        default: throw new Error("unknown journal op " + op.t);
      }
    }
    await db.query("commit");
  } catch (e) {
    try { await db.query("rollback"); } catch (e2) { /* the connection may be gone */ }
    throw e;
  } finally { db.release(); }
}

/* Puts the named sheets back as PostgreSQL has them; '_props' and '_drive' reload those parts. Sheets the DB does not have are dropped. */
async function reloadTables(pool, store, names) {
  const db = await pool.connect();
  try {
    for (const name of names) {
      if (name === "_props") { const p = await loadProps(db); for (const k of Object.keys(store.props)) delete store.props[k]; Object.assign(store.props, p); continue; }
      if (name === "_drive") { const d = await loadDrive(db); Object.assign(store.drive, d); continue; }
      const m = (await db.query("select * from exam._sheets where name = $1", [name])).rows[0];
      if (!m) { delete store.sheets[name]; continue; }
      const fresh = await loadSheet(db, name, m);
      const sd = store.sheets[name];
      if (sd) Object.assign(sd, { data: fresh.data, hidden: fresh.hidden, maxCols: fresh.maxCols }); // same object: the wrapped sheet stays valid
      else store.sheets[name] = fresh;
    }
  } finally { db.release(); }
}

/* A plain-JSON picture of a store, for comparing memory with what PostgreSQL gives back. */
function snapshot(store) {
  const cell = v => (v instanceof Date ? { date: v.getTime() } : v === undefined ? { undef: 1 } : v === null ? { null: 1 }
    : typeof v === "object" ? { json: JSON.stringify(v) } : { [typeof v]: v }); // its own tags, so a bug in enc() cannot hide
  const sheets = {};
  for (const n of Object.keys(store.sheets).sort()) {
    const s = store.sheets[n];
    sheets[n] = { hidden: !!s.hidden, maxCols: s.maxCols, data: s.data.map(r => Array.from(r, cell)) };
  }
  const props = {};
  for (const k of Object.keys(store.props).sort()) props[k] = String(store.props[k]);
  const folders = {};
  for (const k of Object.keys(store.drive.folders).sort()) { const f = store.drive.folders[k]; folders[k] = { name: f.name, parent: f.parent, trashed: !!f.trashed, sharing: f.sharing == null ? null : String(f.sharing) }; }
  const files = store.drive.files.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).map(f => ({ id: f.id, folder: f.folder, name: f.name, type: f.type, size: f.size,
    trashed: !!f.trashed, sharing: f.sharing == null ? null : String(f.sharing), bytes: f.bytes == null ? null : toBuf(f.bytes).toString("base64") }));
  return { sheets, props, folders, files };
}

module.exports = { openStore, saveJournal, reloadTables, ensureSchema, snapshot, enc, dec, takeGeneration, cleanText };
