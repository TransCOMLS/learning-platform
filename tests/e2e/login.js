/* Browser tests of the shared sign-in page #login (one account for staff and examinees) against the mocked backend:
   staff → #staff, examinee → #exam, a self sign-up → waiting note, a forgotten password, #staff without a token → #login. */
"use strict";
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach } = require("../lib/exam-backend");
const { examData } = require("../lib/exam-sample");

const OWNER = "owner@example.com";
let srv, browser;

async function newPage(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.width || 1366, height: 900 }, colorScheme: o.scheme || "light",
    serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  const s = await attach(ctx);
  s.g.ctx.setup();
  const admin = s.signIn(OWNER);
  const t = { ctx, s, admin };
  if (o.seed) o.seed(t);
  if (o.as) {
    const token = s.signIn(o.as);
    await ctx.addInitScript(tok => { try { localStorage.setItem("tl.staffToken", JSON.stringify(tok)); } catch (e) { /* blocked */ } }, token);
  }
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on("dialog", d => d.accept());
  t.page = page;
  return t;
}
/* a course with one open exam and the given people as candidates */
function seedCourse(t, people) {
  const c = t.s.call("saveCourse", { course: { nameTh: "หลักสูตรทดสอบ", nameEn: "Test course", organiser: "สมาคมสมมุติ",
    startDate: "2026-12-11", endDate: "2026-12-15" } }, t.admin).data;
  const r = t.s.call("saveExam", examData(c.id, {}), t.admin);
  t.s.call("setExamState", { id: r.data.exam.id, state: "open" }, t.admin);
  t.s.call("addCandidates", { courseId: c.id, rows: people }, t.admin);
  return c;
}
async function codeFlow(page, s, email) {
  await page.click("#login-new");
  await page.fill("#login-email", email);
  await page.click("#login-send");
  await page.waitForSelector("#login-code");
  const code = /(\d{6})/.exec(s.g.mails[s.g.mails.length - 1].subject)[1];
  await page.fill("#login-code", code);
  await page.click("#login-verify");
  await page.waitForSelector("#acct-name");
}
const hashIs = (page, h) => page.waitForFunction(h => location.hash === h, h);

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
});

check("#staff without a token opens #login; the owner signs in with email + password and returns to #staff", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#staff");
  await hashIs(t.page, "#login");
  await t.page.waitForSelector("#login-password");
  await codeFlow(t.page, t.s, OWNER);
  await t.page.fill("#acct-name", "เจ้าของ ทดสอบ");
  await t.page.fill("#acct-pw", "correct horse 1");
  await t.page.fill("#acct-pw2", "correct horse 2");
  await t.page.click("#acct-save");
  await t.page.waitForSelector(".login-error");
  await t.page.fill("#acct-pw2", "correct horse 1");
  await t.page.click("#acct-save");
  await hashIs(t.page, "#staff");
  await t.page.waitForFunction(() => window.Staff && window.Staff._state().view === "courses");
  await t.page.click("#staff-logout");
  await hashIs(t.page, "#login");
  eq(await t.page.evaluate(() => localStorage.getItem("tl.staffToken")), null);
  const mails = t.s.g.mails.length;
  await t.page.fill("#login-email", OWNER);
  await t.page.fill("#login-password", "wrong pass 9");
  await t.page.click("#login-go");
  await t.page.waitForSelector(".login-error");
  await t.page.fill("#login-password", "correct horse 1");
  await t.page.click("#login-go");
  await hashIs(t.page, "#staff");
  eq(t.s.g.mails.length, mails, "password sign-in sends no mail");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("an examinee in a course signs up with a code and lands on #exam", async () => {
  const t = await newPage({ seed: t => seedCourse(t, [{ name: "สมใจ ทดสอบ", email: "somjai@example.com" }]) });
  await t.page.goto(srv.url + "#login");
  await codeFlow(t.page, t.s, "somjai@example.com");
  eq(await t.page.inputValue("#acct-name"), "สมใจ ทดสอบ", "name filled from the course list");
  await t.page.fill("#acct-pw", "examinee pass 1");
  await t.page.fill("#acct-pw2", "examinee pass 1");
  await t.page.click("#acct-save");
  await hashIs(t.page, "#exam");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("a stranger signs up and sees the waiting note; signing out clears the token", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#login");
  await codeFlow(t.page, t.s, "stranger@example.com");
  await t.page.fill("#acct-name", "คนใหม่ ทดสอบ");
  await t.page.fill("#acct-org", "บริษัทสมมุติ");
  await t.page.fill("#acct-pw", "stranger pass 1");
  await t.page.fill("#acct-pw2", "stranger pass 1");
  await t.page.click("#acct-save");
  await t.page.waitForSelector("#login-pending");
  eq(await t.page.evaluate(() => location.hash), "#login");
  // #staff sends a pending person back to #login without signing them out
  await t.page.goto(srv.url + "#staff");
  await hashIs(t.page, "#login");
  await t.page.waitForSelector("#login-pending");
  await t.page.click("#login-logout");
  await t.page.waitForSelector("#login-password");
  eq(await t.page.evaluate(() => localStorage.getItem("tl.staffToken")), null);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("forgot password: the code flow sets a new one and the old one stops working", async () => {
  const t = await newPage({ seed: t => seedCourse(t, [{ name: "ลืม รหัส", email: "forgot@example.com" }]) });
  await t.page.goto(srv.url + "#login");
  await codeFlow(t.page, t.s, "forgot@example.com");
  await t.page.fill("#acct-pw", "first pass 11");
  await t.page.fill("#acct-pw2", "first pass 11");
  await t.page.click("#acct-save");
  await hashIs(t.page, "#exam");
  await t.page.evaluate(() => { localStorage.removeItem("tl.staffToken"); location.hash = "#login"; });
  await t.page.reload();
  t.s.g.tick(61000); // one code a minute per email
  await codeFlow(t.page, t.s, "forgot@example.com");
  await t.page.fill("#acct-pw", "second pass 22");
  await t.page.fill("#acct-pw2", "second pass 22");
  await t.page.click("#acct-save");
  await hashIs(t.page, "#exam");
  eq(t.s.call("login", { email: "forgot@example.com", password: "first pass 11" }).error, "login_invalid");
  assert(t.s.call("login", { email: "forgot@example.com", password: "second pass 22" }).ok, "new password works");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("a signed-in visitor on #login sees who they are, at 320 px in the dark theme", async () => {
  const t = await newPage({ as: OWNER, width: 320, scheme: "dark" });
  await t.page.goto(srv.url + "#login");
  await t.page.waitForSelector("#login-who");
  assert((await t.page.textContent("#login-who")).includes(OWNER), "email shown");
  assert(await t.page.isVisible("#login-to-staff"), "staff link");
  const over = await t.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  eq(over, false, "no sideways scroll");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("my details on #login: an examinee edits name and organisation from the exam lobby and from the signed-in card", async () => {
  const t = await newPage({ seed: t => seedCourse(t, [{ name: "ชื่อ เดิม", email: "edit@example.com" }]) });
  await t.page.goto(srv.url + "#login");
  await codeFlow(t.page, t.s, "edit@example.com");
  await t.page.fill("#acct-pw", "edit pass 123");
  await t.page.fill("#acct-pw2", "edit pass 123");
  await t.page.click("#acct-save");
  await hashIs(t.page, "#exam");
  await t.page.waitForSelector("#exam-profile");
  await t.page.click("#exam-profile");
  await hashIs(t.page, "#login/profile");
  await t.page.waitForSelector("#prof-name");
  eq(await t.page.inputValue("#prof-name"), "ชื่อ เดิม");
  await t.page.fill("#prof-name", "ชื่อ ใหม่");
  await t.page.fill("#prof-org", "หน่วยงานสมมุติ");
  await t.page.click("#prof-save");
  await t.page.waitForSelector("#login-who");
  const a = t.s.g.ctx.table_("Accounts").get("edit@example.com");
  eq([a.name, a.org], ["ชื่อ ใหม่", "หน่วยงานสมมุติ"]);
  await t.page.click("#login-profile");
  await t.page.waitForSelector("#prof-back");
  eq(await t.page.inputValue("#prof-org"), "หน่วยงานสมมุติ");
  await t.page.click("#prof-back");
  await t.page.waitForSelector("#login-who");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("a pressed sign-in button shows a spinner and cannot be pressed again until the server answers", async () => {
  const t = await newPage();
  let release, calls = 0;
  const gate = new Promise(r => { release = r; });
  await t.page.route("https://script.google.com/macros/s/TEST/exec", async r => { calls++; await gate; await r.fallback(); });
  await t.page.goto(srv.url + "#login");
  await t.page.click("#login-new");
  await t.page.fill("#login-email", "someone@example.com");
  await t.page.click("#login-send");
  await t.page.waitForSelector("#login-send[aria-busy=true]");
  const st = await t.page.evaluate(() => {
    const b = document.querySelector("#login-send");
    return { disabled: b.disabled, spin: getComputedStyle(b, "::before").borderTopStyle };
  });
  eq(st.disabled, true, "disabled while waiting");
  eq(st.spin, "solid", "spinner ring drawn");
  await t.page.click("#login-send", { force: true }).catch(() => {});
  eq(calls, 1, "a second press sends nothing");
  release();
  await t.page.waitForSelector("#login-code");
  assert(!(await t.page.$("[aria-busy=true]")), "spinner gone once answered");
  eq(t.page.errors, [], "no page errors");
  await t.ctx.close();
});

check("close browser + server", async () => { await browser.close(); await srv.close(); });

run("e2e/login").then(f => process.exit(f ? 1 : 0));
