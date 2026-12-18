"use strict";
delete process.env.EXAM_PG;
/* Fixes from the whole-branch review of the Railway exam server: a second server process (deploy overlap) cannot overwrite
   newer data, text PostgreSQL refuses never breaks a save, file links cannot be guessed, dates moved in from the Sheet or the
   database are real Dates to Code.gs, an empty database stays empty until the import, a refused Gmail token shows, and sent
   mail does not keep codes in the outbox. */
const { check, assert, eq, run, afterAll } = require("../lib/harness");
const { startPg, freshDb } = require("../lib/pg");
const { createRuntime } = require("../../server/gas/runtime");
const SP = require("../../server/store-pg");

const silent = { error() {}, info() {}, log() {} };
const SECRETS = { EXAM_PROP_SALT: "salt-0123456789abcdef0123456789", EXAM_PROP_CODE_PEPPER: "pepper-0123456789abcdef01234567" };
let pg = null;
const apps = [], dbs = [];
async function newDb() { const d = await freshDb(pg); dbs.push(d); return d; }
async function newApp(db, extra) {
  const { createApp } = require("../../server/app");
  const a = await createApp(Object.assign({ pool: db.pool, env: Object.assign({ OWNER_EMAIL: "owner@example.com" }, SECRETS), log: silent }, extra || {}));
  apps.push(a);
  return a;
}
const n = async (db, sql) => (await db.pool.query(sql)).rows[0].n;

check("start PostgreSQL", async () => {
  pg = await startPg();
  if (!pg) throw new Error("no PostgreSQL");
});

check("#1 a second process on the same database fences the first: its saves are refused, nothing overwritten, it restarts", async () => {
  const db = await newDb();
  const A = await newApp(db);
  await A.job(rt => rt.ctx.setup());
  const B = await newApp(db); // the new deploy starts while A still serves
  const before = await n(db, "select count(*)::int n from exam.outbox");
  const out = JSON.parse(await A.queue.run(() => require("../../server/request").handle(A.runtime, db.pool,
    JSON.stringify({ action: "requestCode", payload: { email: "owner@example.com" } }), silent)));
  eq(out, { ok: false, error: "server" }, "the old process answers server");
  eq(A.runtime.broken, true, "the old process marks itself broken (index.js exits)");
  eq(await n(db, "select count(*)::int n from exam.outbox"), before, "its mail was not saved");
  const out2 = JSON.parse(await B.queue.run(() => require("../../server/request").handle(B.runtime, db.pool,
    JSON.stringify({ action: "requestCode", payload: { email: "owner@example.com" } }), silent)));
  eq(out2.ok, true, "the new process saves");
});

check("#2 NUL and lone surrogates in a cell, a property and a mail are saved (cleaned), not refused", async () => {
  const db = await newDb();
  await SP.ensureSchema(db.pool);
  await SP.saveJournal(db.pool, [
    { t: "sheet", sheet: "T" },
    { t: "row", sheet: "T", pos: 1, row: ["a", "b"] },
    { t: "row", sheet: "T", pos: 2, row: ["x\u0000y", "p\uD800q"] },
    { t: "prop", k: "K", v: "v\u0000w" },
    { t: "mail", m: { to: "a@example.com", subject: "s\uDC00", body: "b\u0000" } }
  ]);
  const s = await SP.openStore(db.pool);
  eq(s.sheets.T.data[1], ["xy", "p\uFFFDq"]);
  eq(s.props.K, "vw");
  const msg = (await db.pool.query("select msg from exam.outbox")).rows[0].msg;
  eq([msg.to, msg.subject, msg.body], ["a@example.com", "s\uFFFD", "b"]);
});

check("#2 a failed save forgets cached sessions and roles but keeps codes and lockouts", async () => {
  const db = await newDb();
  const A = await newApp(db);
  const C = A.runtime.cache, far = Date.now() + 3600000;
  for (const k of ["sess:abc", "role:def", "fresh:ghi", "code:owner", "pwmiss:x"]) C.set(k, { v: "1", exp: far });
  A.runtime.journal.push({ t: "bogus" });
  const ok = await require("../../server/request").commit(A.runtime, db.pool, silent);
  eq(ok, false);
  eq([...C.keys()].sort(), ["code:owner", "pwmiss:x"]);
});

check("#3 new Drive files get ids that cannot be guessed from another one", () => {
  const rt = createRuntime({});
  const f = rt.ctx.DriveApp.createFolder("pics");
  const ids = [1, 2, 3].map(i => f.createFile(rt.ctx.Utilities.newBlob([1, 2, i], "image/png", "p" + i + ".png")).getId());
  for (const id of ids) assert(/^X[A-Za-z0-9_-]{22}$/.test(id), "random id " + id);
  eq(new Set(ids).size, 3);
});

check("#4 a Date made outside Code.gs (database / import) is a Date to Code.gs", () => {
  const rt = createRuntime({});
  eq(rt.ctx.day_(new Date(Date.UTC(2026, 11, 14, 3))), "2026-12-14");
});

check("#5 timed jobs on an empty database do nothing (no tables, no properties)", async () => {
  const db = await newDb();
  const A = await newApp(db);
  eq(await A.timed(rt => rt.ctx.purgeDue()), "skipped");
  eq(await n(db, "select count(*)::int n from exam._sheets"), 0);
  eq(await n(db, "select count(*)::int n from exam._props"), 0);
});

check("#5 SALT / CODE_PEPPER made by Code.gs are never written to the database, nor trusted from it", async () => {
  const rt = createRuntime({});
  rt.ctx.setup();
  rt.ctx.PropertiesService.getScriptProperties().setProperty("CODE_PEPPER", "x");
  rt.ctx.PropertiesService.getScriptProperties().setProperty("SSO_SECRET_LEARN", "y");
  const keys = rt.journal.take().filter(o => o.t === "prop").map(o => o.k);
  assert(!keys.includes("SALT") && !keys.includes("CODE_PEPPER") && !keys.includes("SSO_SECRET_LEARN"), "no secret prop op: " + keys);
  const db = await newDb();
  await SP.ensureSchema(db.pool);
  await SP.saveJournal(db.pool, [{ t: "sheet", sheet: "Candidates" }, { t: "row", sheet: "Candidates", pos: 1, row: ["id"] },
    { t: "row", sheet: "Candidates", pos: 2, row: ["c1"] }, { t: "prop", k: "SALT", v: "s" }, { t: "prop", k: "CODE_PEPPER", v: "p" }]);
  const { createApp } = require("../../server/app");
  let err = null;
  try { await createApp({ pool: db.pool, env: {}, log: silent }); } catch (e) { err = e; }
  assert(err && /SALT and CODE_PEPPER not set/.test(err.message), "refused: " + (err && err.message));
});

check("#5 the import accepts a database holding only empty tables (and clears them); data still refuses", async () => {
  const { importSheet } = require("../../server/tools/import-sheet");
  const google = { sheetsMeta: async () => [], sheetsGet: async () => ({}), driveList: async () => [], driveFile: async () => ({}), driveDownload: async () => Buffer.alloc(0) };
  const db = await newDb();
  await SP.ensureSchema(db.pool);
  await SP.saveJournal(db.pool, [{ t: "sheet", sheet: "Log" }, { t: "row", sheet: "Log", pos: 1, row: ["at"] },
    { t: "prop", k: "EXAM_IMAGES_FOLDER_ID", v: "F1" }, { t: "folder", folder: { id: "F1", name: "x", parent: "root" } }]);
  await importSheet({ pool: db.pool, google, sheetId: "S", log: silent });
  eq(await n(db, "select count(*)::int n from exam._sheets"), 0, "leftover table gone");
  eq(await n(db, "select count(*)::int n from exam._props"), 0, "leftover property gone");
  await SP.saveJournal(db.pool, [{ t: "sheet", sheet: "Log" }, { t: "row", sheet: "Log", pos: 1, row: ["at"] }, { t: "row", sheet: "Log", pos: 2, row: ["now"] }]);
  let err = null;
  try { await importSheet({ pool: db.pool, google, sheetId: "S", log: silent }); } catch (e) { err = e; }
  assert(err && /not empty/.test(err.message), "data refuses");
});

check("#6 a refused Gmail token shows: quota 0, status says so, logged once, /health mail not ok", async () => {
  const db = await newDb();
  await SP.ensureSchema(db.pool);
  await db.pool.query("insert into exam.outbox (msg) values ($1::jsonb)", [JSON.stringify({ to: "a@example.com", subject: "s", body: "b" })]);
  const errors = [];
  let tokenOk = false;
  const http = async url => (/oauth2|token/.test(url)
    ? (tokenOk ? { status: 200, text: JSON.stringify({ access_token: "t", expires_in: 3600 }) } : { status: 400, text: JSON.stringify({ error: "invalid_grant" }) })
    : { status: 200, text: "{}" });
  let t = Date.now();
  const m = require("../../server/mail").startMailer({ pool: db.pool, env: { GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s", GOOGLE_REFRESH_TOKEN: "r", GMAIL_FROM: "e@example.com" },
    http, clock: () => t, gapMs: 0, auto: false, log: { error: (...a) => errors.push(a.join(" ")), info() {} } });
  await m.tick();
  t += 10 * 60000; await m.tick();
  eq(m.quota(), 0, "quota 0 while mail cannot leave");
  eq(m.status().grantError, true);
  eq(errors.filter(e => /refresh/i.test(e)).length, 1, "logged once: " + errors.join(" | "));
  const A = await newApp(db, { mailStatus: () => m.status() });
  await new Promise(r => A.server.listen(0, "127.0.0.1", r));
  const h = await (await fetch("http://127.0.0.1:" + A.server.address().port + "/health")).json();
  eq([h.ok, h.mail && h.mail.ok], [false, false]);
  tokenOk = true; t += 10 * 60000; await m.tick();
  eq(m.status().grantError, false);
  assert(m.quota() > 0, "quota back");
  m.stop();
});

check("#7 a sent mail keeps no text in the outbox; sent / failed rows over 30 days old are deleted", async () => {
  const db = await newDb();
  await SP.ensureSchema(db.pool);
  await db.pool.query("insert into exam.outbox (msg) values ($1::jsonb)", [JSON.stringify({ to: "a@example.com", subject: "รหัส 123456", body: "123456" })]);
  await db.pool.query("insert into exam.outbox (msg, state, sent_at, created_at) values ('{\"to\":\"old@example.com\"}', 'sent', now() - interval '40 days', now() - interval '40 days')");
  await db.pool.query("insert into exam.outbox (msg, state, created_at) values ('{\"to\":\"old2@example.com\"}', 'failed', now() - interval '40 days')");
  const http = async url => (/token/.test(url) ? { status: 200, text: JSON.stringify({ access_token: "t", expires_in: 3600 }) } : { status: 200, text: "{}" });
  const m = require("../../server/mail").startMailer({ pool: db.pool, env: { GOOGLE_CLIENT_ID: "c", GOOGLE_CLIENT_SECRET: "s", GOOGLE_REFRESH_TOKEN: "r", GMAIL_FROM: "e@example.com" },
    http, gapMs: 0, auto: false, log: silent });
  await m.tick();
  const rows = (await db.pool.query("select msg, state from exam.outbox order by id")).rows;
  eq(rows, [{ msg: {}, state: "sent" }]);
  m.stop();
});

afterAll(async () => {
  for (const a of apps) { try { await a.stop(); } catch (e) { /* not listening */ } }
  for (const d of dbs) await d.drop();
  if (pg) await pg.stop();
});

run("exam-review-fixes");
