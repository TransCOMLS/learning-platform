"use strict";
delete process.env.EXAM_PG;
/* Nightly read-only copy to a Google Sheet (server/tools/export-sheet.js), against a stub Sheets API that keeps a spreadsheet in memory
   and refuses writes outside a tab's grid, as Sheets does. The --all copy must import back to the same data (rollback path). */
const http = require("http");
const { check, assert, eq, run } = require("../lib/harness");
const { startPg, freshDb } = require("../lib/pg");
const { world } = require("../lib/exam-fixtures");
const { openStore, saveJournal, snapshot } = require("../../server/store-pg");
const { createGoogle } = require("../../server/google");

const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30), BKK = 7 * 3600000;
const silent = { error() {}, info() {}, log() {} };
let pg = null, db = null, db2 = null, s = null, srv = null, google = null, E = null;
const books = {}; // id → {tabs: [{sheetId, title, hidden, rows, cols, values}]}

function stub() {
  return http.createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    let body = ""; req.on("data", c => body += c); req.on("end", () => {
      const send = (o, code) => { res.writeHead(code || 200, { "Content-Type": "application/json" }); res.end(JSON.stringify(o)); };
      if (u.pathname === "/token") return send({ access_token: "a1", expires_in: 3600 });
      if (req.headers.authorization !== "Bearer a1") return send({}, 401);
      const m = /^\/v4\/spreadsheets\/([^/:]+)(.*)$/.exec(u.pathname);
      if (!m) return send({}, 404);
      const book = books[m[1]] || (books[m[1]] = { tabs: [] }), rest = decodeURIComponent(m[2]);
      const tab = t => book.tabs.find(x => x.title === t.replace(/^'|'(!A1)?$/g, "").replace(/''/g, "'"));
      if (rest === "") return send({ sheets: book.tabs.map(t => ({ properties: { sheetId: t.sheetId, title: t.title, hidden: t.hidden, gridProperties: { rowCount: t.rows, columnCount: t.cols } } })) });
      if (rest === ":batchUpdate") {
        const replies = JSON.parse(body).requests.map(r => {
          if (r.addSheet) {
            const p = r.addSheet.properties, g = p.gridProperties || {};
            const t = { sheetId: book.tabs.length + 100, title: p.title, hidden: !!p.hidden, rows: g.rowCount || 1000, cols: g.columnCount || 26, values: [] };
            book.tabs.push(t);
            return { addSheet: { properties: { sheetId: t.sheetId, title: t.title } } };
          }
          if (r.updateSheetProperties) {
            const p = r.updateSheetProperties.properties, t = book.tabs.find(x => x.sheetId === p.sheetId);
            if (p.gridProperties) { if (p.gridProperties.rowCount) t.rows = p.gridProperties.rowCount; if (p.gridProperties.columnCount) t.cols = p.gridProperties.columnCount; }
            if ("hidden" in p) t.hidden = p.hidden;
            return {};
          }
          throw new Error("unknown request");
        });
        return send({ replies });
      }
      if (rest === "/values:batchGet") {
        return send({ valueRanges: u.searchParams.getAll("ranges").map(r => {
          const vals = tab(r).values.map(row => { const a = row.slice(); while (a.length && (a[a.length - 1] === "" || a[a.length - 1] == null)) a.pop(); return a; });
          while (vals.length && !vals[vals.length - 1].length) vals.pop();
          return { range: r, values: vals };
        }) });
      }
      let v = /^\/values\/(.+):clear$/.exec(rest);
      if (v) { tab(v[1]).values = []; return send({}); }
      v = /^\/values\/(.+)$/.exec(rest);
      if (v && req.method === "PUT") {
        assert(u.searchParams.get("valueInputOption") === "RAW", "RAW");
        const t = tab(v[1]), values = JSON.parse(body).values;
        if (values.length > t.rows || values.some(r => r.length > t.cols)) return send({ error: { message: "exceeds grid limits" } }, 400);
        t.values = values;
        return send({});
      }
      if (/^\/drive\/v3\/files/.test(u.pathname)) return send({ files: [] });
      return send({}, 404);
    });
  });
}

/* the ops that put a whole in-memory store into PostgreSQL */
function opsOf(store) {
  const ops = [];
  for (const [n, sd] of Object.entries(store.sheets)) {
    ops.push({ t: "sheet", sheet: n });
    if (sd.hidden) ops.push({ t: "hide", sheet: n });
    ops.push({ t: "maxcols", sheet: n, n: sd.maxCols });
    sd.data.forEach((row, i) => ops.push({ t: "row", sheet: n, pos: i + 1, row: Array.from(row) }));
  }
  return ops;
}

check("setup: a world with a password, a session and a date saved to PostgreSQL", async () => {
  pg = await startPg();
  if (!pg) throw new Error("no PostgreSQL");
  db = await freshDb(pg); db2 = await freshDb(pg);
  s = world();
  eq(s.call("setPassword", { password: "Long-enough-1" }, s.admin).ok, true);
  const C = s.g.rt.store.sheets.Courses;
  C.data[1][C.data[0].indexOf("endDate")] = new Date(Date.UTC(2026, 11, 15) - BKK);
  await openStore(db.pool);
  await saveJournal(db.pool, opsOf(s.g.rt.store));
  srv = stub();
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port;
  google = createGoogle({ env: { GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "x", GOOGLE_REFRESH_TOKEN: "r",
    GOOGLE_TOKEN_URL: base + "/token", GOOGLE_SHEETS_BASE: base, GOOGLE_DRIVE_BASE: base } });
  E = require("../../server/tools/export-sheet");
});

check("nightly copy: every table but _sessions / _passwords, a note row first, numbers stay numbers, dates become serials", async () => {
  const r = await E.exportSheet({ pool: db.pool, google, target: "COPY", log: silent });
  const titles = books.COPY.tabs.map(t => t.title);
  assert(!titles.includes("_passwords") && !titles.includes("_sessions"), "no secrets tabs: " + titles);
  assert(titles.includes("Courses") && titles.includes("Questions"), titles.join());
  eq(r.tabs, titles.length);
  const C = books.COPY.tabs.find(t => t.title === "Courses").values;
  assert(/แก้ที่นี่ไม่มีผล/.test(C[0][0]), "note row: " + C[0][0]);
  eq(C[1][0], "id");
  const end = C[2][C[1].indexOf("endDate")], created = C[2][C[1].indexOf("createdAt")];
  eq(end, (Date.UTC(2026, 11, 15) - BKK + BKK - EPOCH) / DAY);
  eq(typeof created, "number");
});

check("a second night clears the old rows first (a deleted row does not stay behind)", async () => {
  const before = books.COPY.tabs.find(t => t.title === "Courses").values.length;
  books.COPY.tabs.find(t => t.title === "Courses").values.push(["stale"], ["stale"]);
  await E.exportSheet({ pool: db.pool, google, target: "COPY", log: silent });
  eq(books.COPY.tabs.find(t => t.title === "Courses").values.length, before);
});

check("--all (rollback): every tab in the original layout, hidden flags kept; importing it back gives the same data", async () => {
  await E.exportSheet({ pool: db.pool, google, target: "BACK", all: true, log: silent });
  const tabs = books.BACK.tabs;
  const P = tabs.find(t => t.title === "_passwords");
  assert(P && P.hidden, "_passwords exported, hidden");
  eq(tabs.find(t => t.title === "Courses").values[0][0], "id");
  const { importSheet } = require("../../server/tools/import-sheet");
  await importSheet({ pool: db2.pool, google, sheetId: "BACK", props: {}, log: silent });
  const a = snapshot(await openStore(db.pool)).sheets, b = snapshot(await openStore(db2.pool)).sheets;
  for (const n of Object.keys(a)) eq(JSON.stringify(b[n]), JSON.stringify(a[n]), n);
});

check("the 02:00 job: skipped without EXPORT_SHEET_ID; otherwise copies memory inside the queue and writes the nightly copy", async () => {
  let jobs = 0;
  const job = async fn => { jobs++; return fn({ store: await openStore(db.pool) }); };
  eq(await E.nightly({ job, env: {}, google, log: silent }), null);
  eq(jobs, 0);
  delete books.NIGHT;
  const r = await E.nightly({ job, env: { EXPORT_SHEET_ID: "NIGHT", GOOGLE_REFRESH_TOKEN: "r" }, google, log: silent });
  eq(jobs, 1);
  assert(r.tabs > 5 && !books.NIGHT.tabs.some(t => t.title === "_passwords"), JSON.stringify(r));
});

check("stop", async () => { if (srv) srv.close(); if (db) await db.drop(); if (db2) await db2.drop(); });

run("exam-export-sheet");
