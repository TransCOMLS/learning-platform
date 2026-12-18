"use strict";
delete process.env.EXAM_PG;
/* The exam server over HTTP (server/app.js): wire format, CORS, body limit, one request at a time, file links. */
const { check, assert, eq, run } = require("../lib/harness");
const { startPg, freshDb } = require("../lib/pg");

const ORIGIN = "https://learn.prathaitranslation.com";
let pg = null, db = null, app = null, base = "";
const post = (body, headers) => fetch(base + "/", { method: "POST", headers: Object.assign({ "Content-Type": "text/plain;charset=utf-8", Origin: ORIGIN }, headers || {}), body });
const call = async (action, payload, token) => (await post(JSON.stringify({ action, payload, token }))).json();
const mails = [];

check("start PostgreSQL and the app on a free port", async () => {
  pg = await startPg();
  if (!pg) { console.log("SKIP exam-http (no PostgreSQL)"); throw new Error("no PostgreSQL"); }
  db = await freshDb(pg);
  const { createApp } = require("../../server/app");
  app = await createApp({ pool: db.pool, env: { OWNER_EMAIL: "owner@example.com", ALLOWED_ORIGINS: ORIGIN, FILE_URL_BASE: "http://x/files/" },
    mail: m => mails.push(m), log: { error() {}, info() {} } });
  await new Promise(r => app.server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + app.server.address().port;
});

check("POST / answers JSON with CORS for the site; /exec works too; GET / is the doGet text; /health", async () => {
  const r = await post(JSON.stringify({ action: "requestCode", payload: { email: "owner@example.com" } }));
  eq(r.status, 200);
  assert(/application\/json/.test(r.headers.get("content-type")));
  eq(r.headers.get("access-control-allow-origin"), ORIGIN);
  eq((await r.json()).ok, true);
  const x = await fetch(base + "/exec", { method: "POST", body: JSON.stringify({ action: "nope" }) });
  eq(await x.json(), { ok: false, error: "unknown_action" });
  assert(/exam API/.test(await (await fetch(base + "/")).text()));
  const h = await (await fetch(base + "/health")).json();
  eq([h.ok, h.db], [true, true]);
  eq(mails.length, 1, "the code mail went to the mailer");
});

check("preflight: the allowed origin gets 204 and the header; another origin gets no header", async () => {
  const ok = await fetch(base + "/", { method: "OPTIONS", headers: { Origin: ORIGIN, "Access-Control-Request-Method": "POST" } });
  eq(ok.status, 204);
  eq(ok.headers.get("access-control-allow-origin"), ORIGIN);
  const bad = await fetch(base + "/", { method: "OPTIONS", headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" } });
  eq(bad.headers.get("access-control-allow-origin"), null);
  const p = await post(JSON.stringify({ action: "nope" }), { Origin: "https://evil.example" });
  eq(p.headers.get("access-control-allow-origin"), null);
});

check("a 14 MB body is read; a 17 MB body answers too_big as JSON with CORS", async () => {
  const mid = await post(JSON.stringify({ action: "nope", payload: { x: "a".repeat(14 * 1024 * 1024) } }));
  eq(await mid.json(), { ok: false, error: "unknown_action" });
  const big = await post("x".repeat(17 * 1024 * 1024));
  eq(big.status, 200);
  eq(big.headers.get("access-control-allow-origin"), ORIGIN);
  eq(await big.json(), { ok: false, error: "too_big" });
});

check("requests run one at a time: two parallel saves both land and are in PostgreSQL", async () => {
  app.runtime.ctx.setup();
  // the code mailed by the first check is still good (a second request within a minute answers "wait")
  assert(mails.length, "a code mail from the first check");
  const code = /(\d{6})/.exec(mails[mails.length - 1].subject + " " + mails[mails.length - 1].body)[1];
  const admin = (await call("verifyCode", { email: "owner@example.com", code })).data.token;
  assert(admin, "signed in");
  const course = (await call("saveCourse", { course: { nameTh: "ก", nameEn: "A", organiser: "B", startDate: "2026-12-11", endDate: "2026-12-15" } }, admin)).data;
  const [a, b] = await Promise.all([
    call("addCandidates", { courseId: course.id, rows: [{ name: "หนึ่ง", email: "a@example.com" }] }, admin),
    call("addCandidates", { courseId: course.id, rows: [{ name: "สอง", email: "b@example.com" }] }, admin)
  ]);
  eq([a.ok, b.ok], [true, true]);
  const rows = (await db.pool.query(`select count(*)::int n from exam."Candidates" where pos > 1`)).rows[0].n;
  eq(rows, 2);
});

check("a timed job (purgeDue) runs through the queue and its changes are saved", async () => {
  await app.job(rt => { rt.ctx.purgeDue(); rt.ctx.PropertiesService.getScriptProperties().setProperty("JOB_MARK", "1"); });
  const r = (await db.pool.query(`select v from exam._props where k = 'JOB_MARK'`)).rows[0];
  eq(r && r.v, "1");
  eq(app.runtime.journal.ops.length, 0);
});

check("GET /files/<id>: a shared question picture is served with a day's cache; a private file is 404", async () => {
  const rt = app.runtime;
  const folder = rt.ctx.DriveApp.createFolder("t");
  const pub = folder.createFile(rt.ctx.Utilities.newBlob([-119, 80, 78, 71], "image/png", "a.png"));
  pub.setSharing("anyone", "view");
  const priv = folder.createFile(rt.ctx.Utilities.newBlob([37, 80, 68, 70], "application/pdf", "template.pdf"));
  const r = await fetch(base + "/files/" + pub.getId());
  eq(r.status, 200);
  eq(r.headers.get("content-type"), "image/png");
  assert(/max-age=86400/.test(r.headers.get("cache-control")));
  eq(Array.from(new Uint8Array(await r.arrayBuffer())), [137, 80, 78, 71]);
  eq((await fetch(base + "/files/" + priv.getId())).status, 404);
  eq((await fetch(base + "/files/nothing")).status, 404);
});

check("stop", async () => { if (app) await app.stop(); if (db) await db.drop(); if (pg) await pg.stop(); });

run("exam-http");
