/* The examinee page against the REAL exam server (server/app.js on a throwaway PostgreSQL), not the in-page stand-in:
   seed a course over HTTP, enter the code in Chromium, answer, submit, see the result; restart the server from the same
   database and the result is still there. No request may reach script.google.com. */
"use strict";
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { startPg, freshDb } = require("../lib/pg");
const { attachServer } = require("../lib/exam-backend");
const { examData } = require("../lib/exam-sample");
const { createApp } = require("../../server/app");
const { openStore } = require("../../server/store-pg");

const ORIGIN = "http://localhost:8766";
const silent = { error() {}, info() {}, log() {} };
let srv, browser, pg, db, app, port = 0, api = "", seedData = null, ctx = null, page = null;
const google = [];

async function startApp() {
  app = await createApp({ pool: db.pool, env: { OWNER_EMAIL: "owner@example.com", ALLOWED_ORIGINS: ORIGIN,
    EXAM_PROP_SALT: "test-salt-not-real-0123456789abcdef", EXAM_PROP_CODE_PEPPER: "test-pepper-not-real-0123456789abcdef" }, log: silent });
  await new Promise(r => app.server.listen(port, "127.0.0.1", r));
  port = app.server.address().port;
  api = "http://127.0.0.1:" + port + "/";
}
async function call(action, payload, token) {
  const r = await fetch(api, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, payload, token }) });
  const j = await r.json();
  if (!j.ok) throw new Error(action + ": " + j.error + " " + JSON.stringify(j.detail || ""));
  return j.data;
}
/* the newest mail to `to` waiting in the outbox (the Gmail sender is not running here) */
async function lastMail(to) {
  const r = await db.pool.query("select msg from exam.outbox where msg->>'to' = $1 order by id desc limit 1", [to]);
  return r.rows[0].msg;
}
const state = () => page.evaluate(() => window.Exam && window.Exam._state());
async function view(v) {
  if (v === "list") {
    await page.waitForFunction(() => window.Exam && /^(list|account)$/.test(window.Exam._state().view));
    if ((await state()).view === "account") throw new Error("account form shown: the seed made the account");
  }
  await page.waitForFunction(v => window.Exam && window.Exam._state().view === v, v, { timeout: 15000 });
}
async function enter(code) {
  await page.goto("about:blank"); // a same-URL goto would only change the hash, not reload
  await page.goto(srv.url + "?code=" + encodeURIComponent(code) + "#exam");
  await view("list");
}

check("PostgreSQL, the exam server, the static site and Chromium start", async () => {
  pg = await startPg();
  if (!pg) throw new Error("no PostgreSQL");
  db = await freshDb(pg);
  await startApp();
  srv = await server.start(8766);
  browser = await chromium.launch();
});

check("seed over HTTP: owner signs in with an emailed code, makes a course and an open exam, invites one examinee", async () => {
  await app.job(rt => rt.ctx.setup());
  await call("requestCode", { email: "owner@example.com" });
  const code = /(\d{6})/.exec((await lastMail("owner@example.com")).subject + " " + (await lastMail("owner@example.com")).body)[1];
  const admin = (await call("verifyCode", { email: "owner@example.com", code })).token;
  const course = await call("saveCourse", { course: { nameTh: "หลักสูตรผู้ตัดสินว่ายน้ำลีลา", nameEn: "Artistic Swimming Judges",
    organiser: "สมาคมสมมุติ", startDate: "2026-12-11", endDate: "2026-12-15" } }, admin);
  const ex = await call("saveExam", examData(course.id, {}), admin);
  await call("addCandidates", { courseId: course.id, rows: [{ name: "สมชาย ใจดี", email: "p0@example.com" }] }, admin);
  const list = await call("candidates", { courseId: course.id }, admin);
  await call("sendCodes", { courseId: course.id, ids: list.map(p => p.id) }, admin);
  const invite = /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec((await lastMail("p0@example.com")).body)[1];
  await call("setupAccount", { code: invite, name: "สมชาย ใจดี", password: "account pass 0" });
  await call("setExamState", { id: ex.exam.id, state: "open" }, admin);
  const q = {}; ex.questions.forEach((x, i) => { q["q" + (i + 1)] = x.id; });
  seedData = { admin, invite, q, examId: ex.exam.id };
});

check("in Chromium: enter the code, answer, submit, see the result — all through the real server", async () => {
  ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(/^https?:\/\/(?!localhost:8766|127\.0\.0\.1:\d+)/, r => { if (/script\.google/.test(r.request().url())) google.push(r.request().url()); return r.abort(); });
  await attachServer(ctx, api);
  page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  await enter(seedData.invite);
  assert((await page.textContent("#exam-root")).includes("สมชาย ใจดี"), "name from the server");
  await page.click(".exam-card [data-start]");
  if ((await state()).view === "notice") await page.click("#exam-begin");
  await view("take");
  await page.check(`input[name="q-${seedData.q.q1}"][value="a"]`);
  await page.check(`input[name="q-${seedData.q.q2}"][value="f"]`);
  await page.click("#exam-next");
  await page.click("#exam-submit");
  await page.waitForSelector("#confirm-dialog[open]");
  await page.click("#confirm-ok");
  await view("result");
  const back = await openStore(db.pool); // read straight from PostgreSQL, not the running server's memory
  const att = back.sheets.Attempts.data;
  const col = att[0].indexOf("state");
  eq(att.slice(1).filter(r => r[col] === "submitted").length, 1, "the submitted paper is in PostgreSQL");
});

check("restart the server from the same database: the result is still there", async () => {
  await app.stop();
  await startApp();
  await enter(seedData.invite);
  await page.click(".exam-card [data-result]");
  await view("result");
  eq(page.errors, []);
});

check("no request reached script.google.com", async () => { eq(google, []); });

check("stop", async () => {
  if (ctx) await ctx.close();
  if (browser) await browser.close();
  if (srv) await srv.close();
  if (app) await app.stop();
  if (db) await db.drop();
  if (pg) await pg.stop();
});

run("exam-server");
