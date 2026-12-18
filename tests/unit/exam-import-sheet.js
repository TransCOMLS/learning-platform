"use strict";
delete process.env.EXAM_PG;
/* One-time import from the live Sheet (server/tools/import-sheet.js): a stub Google server serves a test world the way the
   Sheets and Drive APIs would; after the import, the Node runtime answers the same as the Apps Script world. */
const http = require("http");
const { check, assert, eq, run } = require("../lib/harness");
const { startPg, freshDb } = require("../lib/pg");
const { world, T0 } = require("../lib/exam-fixtures");
const { createRuntime } = require("../../server/gas/runtime");
const { openStore } = require("../../server/store-pg");
const { handle } = require("../../server/request");
const { createGoogle } = require("../../server/google");

const SHEET_ID = "SHEET1";
const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30), BKK = 7 * 3600000;
let pg = null, db = null, s = null, srv = null, base = "", google = null, I = null;
const silent = { error() {}, info() {}, log() {} };

/* Sheets returns a Date cell as a serial day number in the spreadsheet's zone, and drops trailing blanks. */
const toSheets = v => (v instanceof Date ? (v.getTime() + BKK - EPOCH) / DAY : v);
function valuesOf(sd) {
  const rows = sd.data.map(r => { const a = Array.from(r, toSheets); while (a.length && (a[a.length - 1] === "" || a[a.length - 1] == null)) a.pop(); return a; });
  while (rows.length && !rows[rows.length - 1].length) rows.pop();
  return rows;
}

function stubServer(store) {
  return http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const send = (o, type) => { res.writeHead(200, { "Content-Type": type || "application/json" }); res.end(Buffer.isBuffer(o) ? o : JSON.stringify(o)); };
    let body = ""; req.on("data", c => body += c); req.on("end", () => {
      if (u.pathname === "/token") return send({ access_token: "a1", expires_in: 3600 });
      if (req.headers.authorization !== "Bearer a1") { res.writeHead(401); return res.end("{}"); }
      if (u.pathname === "/v4/spreadsheets/" + SHEET_ID) return send({ sheets: Object.keys(store.sheets).map((t, i) => ({ properties: { sheetId: i, title: t,
        hidden: !!store.sheets[t].hidden, gridProperties: { rowCount: 1000, columnCount: store.sheets[t].maxCols || 26 } } })) });
      if (u.pathname === "/v4/spreadsheets/" + SHEET_ID + "/values:batchGet") {
        return send({ valueRanges: u.searchParams.getAll("ranges").map(r => {
          const t = r.replace(/^'|'$/g, "").replace(/''/g, "'");
          return { range: r, values: valuesOf(store.sheets[t]) };
        }) });
      }
      const fm = /^\/drive\/v3\/files(?:\/([^/]+))?$/.exec(u.pathname);
      if (fm) {
        const meta = f => ({ id: f.id, name: f.name, mimeType: f.type, size: String(f.size || 0), permissionIds: f.sharing === "anyone" ? ["anyoneWithLink", "p1"] : ["p1"] });
        if (!fm[1]) {
          const folder = /'([^']+)' in parents/.exec(u.searchParams.get("q"))[1];
          return send({ files: store.drive.files.filter(f => f.folder === folder && !f.trashed).map(meta) });
        }
        const f = store.drive.files.find(x => x.id === decodeURIComponent(fm[1]));
        if (!f) { res.writeHead(404); return res.end("{}"); }
        if (u.searchParams.get("alt") === "media") return send(Buffer.from(Array.from(f.bytes, x => x & 255)), f.type);
        return send(meta(f));
      }
      res.writeHead(404); res.end("{}");
    });
  });
}

const PDF = Buffer.from("%PDF-1.7\n% made-up template\n").toString("base64");

check("setup: a world with a course, exam, people, a template and a question picture; a typed date in a course", async () => {
  pg = await startPg();
  if (!pg) throw new Error("no PostgreSQL");
  db = await freshDb(pg);
  s = world();
  eq(s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "สมชาย ทดสอบ", email: "somchai@example.com", org: "ชมรมสมมุติ" }] }, s.admin).ok, true);
  eq(s.call("certTemplate", { courseId: s.courseId, base64: PDF }, s.admin).ok, true);
  eq(s.call("uploadImage", { name: "pose.png", type: "image/png", base64: Buffer.from("png-bytes").toString("base64") }, s.admin).ok, true);
  // someone typed a date straight into the sheet: Sheets holds it as a date
  const C = s.g.ctx.SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Courses");
  const hdr = C.getRange(1, 1, 1, C.getLastColumn()).getValues()[0];
  const store = s.g.rt.store.sheets.Courses;
  store.data[1][hdr.indexOf("endDate")] = new Date(Date.UTC(2026, 11, 15) - BKK);
  srv = stubServer(s.g.rt.store);
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + srv.address().port;
  google = createGoogle({ env: { GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "x", GOOGLE_REFRESH_TOKEN: "r",
    GOOGLE_TOKEN_URL: base + "/token", GOOGLE_SHEETS_BASE: base, GOOGLE_DRIVE_BASE: base } });
  I = require("../../server/tools/import-sheet");
});

const props = () => ({ CERT_FOLDER_ID: s.g.rt.store.props.CERT_FOLDER_ID, EXAM_IMAGES_FOLDER_ID: s.g.rt.store.props.EXAM_IMAGES_FOLDER_ID, ADMIN_EMAILS: "" });

check("--dry reads everything and writes nothing", async () => {
  const r = await I.importSheet({ pool: db.pool, google, sheetId: SHEET_ID, props: props(), dry: true, log: silent });
  assert(r.tables.Courses === 1 && r.tables.Candidates === 1, JSON.stringify(r.tables));
  eq(r.files, 2);
  const n = (await db.pool.query("select count(*)::int n from exam._sheets")).rows[0].n;
  eq(n, 0);
});

check("secrets are refused in the props file (they belong in Railway variables)", async () => {
  let err = null;
  try { await I.importSheet({ pool: db.pool, google, sheetId: SHEET_ID, props: Object.assign(props(), { SALT: "x" }), dry: true, log: silent }); } catch (e) { err = e; }
  assert(err && /SALT/.test(err.message), "refused");
});

let rt2 = null;
check("import, then the Node runtime answers as the Apps Script world does", async () => {
  await I.importSheet({ pool: db.pool, google, sheetId: SHEET_ID, props: props(), log: silent });
  const store = await openStore(db.pool);
  const P = s.g.rt.store.props;
  const NOW = T0 + 3600000; s.g.now(NOW);
  rt2 = createRuntime({ store, owner: "owner@example.com", parse: false, clock: () => NOW,
    secretProps: { SALT: P.SALT, CODE_PEPPER: P.CODE_PEPPER } });
  const end = store.sheets.Courses.data[1][store.sheets.Courses.data[0].indexOf("endDate")];
  assert(end instanceof Date && end.getTime() === Date.UTC(2026, 11, 15) - BKK, "typed date comes back as a Date: " + end);
  eq(store.sheets._sessions.hidden, s.g.rt.store.sheets._sessions.hidden);
  const ask = async (action, payload) => JSON.parse(await handle(rt2, db.pool, JSON.stringify({ action, payload, token: s.admin }), silent));
  for (const [action, payload] of [["whoami", {}], ["courses", {}], ["course", { id: s.courseId }], ["candidates", { courseId: s.courseId }],
    ["report", { examId: s.exam.exam ? s.exam.exam.id : s.exam.id }], ["exam", { id: s.exam.exam ? s.exam.exam.id : s.exam.id }],
    ["certList", { courseId: s.courseId }], ["verifyCert", { code: "ABCD-EFGH-JKMN" }]]) {
    const a = s.call(action, payload, s.admin), b = await ask(action, payload);
    eq(JSON.stringify(b), JSON.stringify(a), action);
  }
});

check("files keep their Drive ids, bytes and sharing; the template is private, the picture public", async () => {
  const r = await db.pool.query("select id, name, sharing, bytes from exam.files order by name");
  const old = s.g.rt.store.drive.files;
  eq(r.rows.length, 2);
  for (const f of r.rows) {
    const o = old.find(x => x.id === f.id);
    assert(o, "same id " + f.id);
    eq(f.bytes.toString("base64"), Buffer.from(Array.from(o.bytes, x => x & 255)).toString("base64"));
    eq(f.sharing === "anyone", o.sharing === "anyone");
  }
});

check("a second import is refused", async () => {
  let err = null;
  try { await I.importSheet({ pool: db.pool, google, sheetId: SHEET_ID, props: props(), log: silent }); } catch (e) { err = e; }
  assert(err && /not empty/.test(err.message), "refused: " + (err && err.message));
});

check("the server refuses to start on imported data without SALT / CODE_PEPPER (Code.gs would make new ones and break every sign-in)", async () => {
  const { createApp } = require("../../server/app");
  const env = { OWNER_EMAIL: "owner@example.com" };
  let err = null;
  try { const a = await createApp({ pool: db.pool, env }); await a.stop(); } catch (e) { err = e; }
  assert(err && /SALT/.test(err.message) && /CODE_PEPPER/.test(err.message), "refused: " + (err && err.message));
  const P = s.g.rt.store.props;
  const a = await createApp({ pool: db.pool, env: Object.assign({ EXAM_PROP_SALT: P.SALT, EXAM_PROP_CODE_PEPPER: P.CODE_PEPPER }, env) });
  await a.stop();
});

check("parity: the diff finds a changed value, a missing key and nothing in equal answers", async () => {
  const { diff } = require("../../server/tools/parity");
  eq(diff({ a: 1, b: [1, { c: "x" }] }, { a: 1, b: [1, { c: "x" }] }).length, 0);
  const d = diff({ a: 1, b: [1, { c: "x" }], gone: 1 }, { a: 2, b: [1, { c: "y" }] });
  eq(JSON.stringify(d.map(x => x.path)), JSON.stringify(["a", "b.1.c", "gone"]));
});

check("stop", async () => { if (srv) srv.close(); if (db) await db.drop(); });

run("exam-import-sheet");
