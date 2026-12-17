/* Browser tests of the examinee dashboard (#exam signed in, owner 2026-12-17, plan §9ก) against the mocked backend:
   overview (open exam, counts, latest results, certificates), my exams, results (official / preliminary), my certificates
   (download a PDF drawn on a stand-in template, copy the check link), phone menu, both themes, and code entry unchanged.
   Made-up people only. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach } = require("../lib/exam-backend");

const SHOTS = path.join(__dirname, "..", "screenshots");
let srv, browser;

function oneQuestion(courseId, kind, titleTh, titleEn) {
  return { exam: { courseId, kind, titleTh, titleEn, minutes: 20, passRule: { type: "score", value: 1 }, showScore: true, showAnswers: false,
    shuffleQuestions: false, shuffleOptions: false },
    sections: [{ id: "s1", order: 1, titleTh: "ส่วนเดียว", titleEn: "Only part" }],
    questions: [{ id: "q1", sectionId: "s1", order: 1, type: "choice", textTh: "หนึ่ง", textEn: "One", points: 1,
      options: [{ id: "a", th: "ก", en: "A" }, { id: "b", th: "ข", en: "B" }], key: "a" }] };
}

/* a course with a post-test (sat, passed, official, certificate) and a pre-test that is open and not started */
async function newPage(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.width || 1366, height: 900 }, colorScheme: o.scheme || "light",
    serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: true });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  const s = await attach(ctx);
  s.g.ctx.setup();
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  await page.goto(srv.url + "#about");
  const template = await page.evaluate(async () => {
    await window.App.loadScript("js/vendor/pdf-lib.min.js");
    const L = window.PDFLib, d = await L.PDFDocument.create();
    d.addPage([842.25, 595.5]).drawText("Stand-in certificate", { x: 300, y: 480, size: 24 });
    const b = await d.save();
    let x = ""; for (let i = 0; i < b.length; i += 8192) x += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    return btoa(x);
  });
  const admin = s.signIn("owner@example.com");
  const course = s.call("saveCourse", { course: { nameTh: "หลักสูตรผู้ตัดสินสมมุติ", nameEn: "Made-up Officials Course", organiser: "สมาคมสมมุติ",
    startDate: "2026-12-11", endDate: "2026-12-15", certYears: 2 } }, admin).data;
  eq(s.call("certTemplate", { courseId: course.id, base64: template }, admin).ok, true);
  const post = s.call("saveExam", oneQuestion(course.id, "post", "ทดสอบหลังอบรม", "Post-test"), admin).data;
  const pre = s.call("saveExam", oneQuestion(course.id, "pre", "ทดสอบก่อนอบรม", "Pre-test"), admin).data;
  s.call("examSettings", { id: post.exam.id, certMode: "whole" }, admin);
  s.call("addCandidates", { courseId: course.id, rows: [{ name: "นางสาว กนกพร สมมุติ", email: "kanok@example.com", org: "สโมสรสมมุติ" }] }, admin);
  const cand = s.call("candidates", { courseId: course.id }, admin).data[0];
  s.call("sendCodes", { courseId: course.id, ids: [cand.id] }, admin);
  const code = /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(s.g.mails.find(m => m.to === "kanok@example.com").body)[1];
  s.call("setupAccount", { code, name: "นางสาว กนกพร สมมุติ", org: "สโมสรสมมุติ", password: "dash pass 123" });
  s.call("setExamState", { id: post.exam.id, state: "open" }, admin);
  const a = s.call("start", { code, examId: post.exam.id }).data.attempt;
  s.call("save", { code, attemptId: a.id, answers: { [post.questions[0].id]: "a" } });
  eq(s.call("submit", { code, attemptId: a.id }).ok, true);
  if (!o.notOfficial) eq(s.call("announce", { examId: post.exam.id, go: true }, admin).data.issued, 1);
  s.call("setExamState", { id: pre.exam.id, state: "open" }, admin);
  const tok = s.call("login", { email: "kanok@example.com", password: "dash pass 123" }).data.token;
  if (!o.noSession) await page.evaluate(tok => localStorage.setItem("tl.staffToken", JSON.stringify(tok)), tok);
  return { ctx, s, page, admin, code, post, pre };
}
const state = page => page.evaluate(() => window.Exam && window.Exam._state());
const dash = (page, tab) => page.waitForFunction(tab => window.Exam && window.Exam._state().view === "dash" && window.Exam._state().tab === tab, tab);
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

check("overview: heading, the open exam on top, counts, latest result (official), my certificate", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#exam");
  await dash(t.page, "overview");
  eq(await t.page.textContent("#page-exam > h1"), "แดชบอร์ดผู้เข้าสอบ");
  assert((await t.page.textContent(".xd-hello")).includes("สโมสรสมมุติ"));
  assert((await t.page.textContent("#xd-now")).includes("ทดสอบก่อนอบรม"), "the pre-test is open now");
  eq(await t.page.$$eval(".xd-stats .dash-stat-n", l => l.map(x => x.textContent)), ["1", "1", "0", "1"]);
  const latest = await t.page.textContent(".xd-two > :first-child");
  assert(/ทดสอบหลังอบรม/.test(latest) && /ผลอย่างเป็นทางการ/.test(latest) && /100%/.test(latest) && /ผ่าน/.test(latest), latest);
  eq(await t.page.locator(".xd-two [data-download]").count(), 1);
  eq(await t.page.getAttribute("#xd-overview", "aria-current"), "page");
  assert(await noOverflow(t.page));
  await t.page.screenshot({ path: path.join(SHOTS, "dash-examinee-1366-light.png"), fullPage: true });
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("results: preliminary before the announcement, official after; details open the result page and come back", async () => {
  const t = await newPage({ notOfficial: true });
  await t.page.goto(srv.url + "#exam/results");
  await dash(t.page, "results");
  const row = t.page.locator(`#xd-results-table tr[data-exam="${t.post.exam.id}"]`);
  assert(/ผลเบื้องต้น/.test(await row.textContent()), "preliminary");
  eq(await t.page.locator("#xd-n-waiting").count(), 0, "counts are on the overview only");
  t.s.call("announce", { examId: t.post.exam.id, go: true }, t.admin);
  await t.page.reload();
  await dash(t.page, "results");
  assert(/ผลอย่างเป็นทางการ/.test(await row.textContent()), "official");
  await row.locator("[data-result]").click();
  await t.page.waitForFunction(() => window.Exam._state().view === "result");
  await t.page.click("#exam-back");
  await dash(t.page, "results");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("my certificates: download a PDF drawn on the course's template; copy the check link", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#exam/certs");
  await dash(t.page, "certs");
  const card = t.page.locator(".xd-cert").first();
  const code = await card.getAttribute("data-cert");
  assert(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(code), code);
  assert((await card.textContent()).includes("หลักสูตรผู้ตัดสินสมมุติ — ทดสอบหลังอบรม"));
  const [dl] = await Promise.all([t.page.waitForEvent("download", { timeout: 30000 }), card.locator("[data-download]").click()]);
  eq(dl.suggestedFilename(), "certificate-" + code + ".pdf");
  const bytes = fs.readFileSync(await dl.path());
  eq(bytes.slice(0, 5).toString(), "%PDF-");
  await t.page.waitForSelector("#busy-dialog:not([open])", { state: "attached", timeout: 10000 });
  await t.ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  await card.locator("[data-copy]").click();
  const copied = await t.page.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  if (copied) eq(copied, srv.url.replace(/\/?$/, "/") + "?verify=" + code.replace(/-/g, "") + "#verify");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("a revoked certificate cannot be downloaded; its card says so", async () => {
  const t = await newPage();
  const code = t.s.g.ctx.table_("Certificates").rows()[0].code;
  t.s.call("revokeCert", { code, reason: "ทดสอบ" }, t.admin);
  await t.page.goto(srv.url + "#exam/certs");
  await dash(t.page, "certs");
  eq(await t.page.locator(".xd-cert [data-download]").count(), 0);
  assert((await t.page.textContent(".xd-cert")).includes("ถูกยกเลิก"));
  await t.ctx.close();
});

check("phone 390 and 320, light and dark: the menu folds behind one button; no sideways scroll on any page", async () => {
  for (const [width, scheme] of [[390, "light"], [320, "dark"]]) {
    const t = await newPage({ width, scheme });
    await t.page.goto(srv.url + "#exam");
    await dash(t.page, "overview");
    assert(!(await t.page.isVisible("#xd-nav")), "folded");
    await t.page.click("#xd-menu-btn");
    assert(await t.page.isVisible("#xd-results"));
    await t.page.click("#xd-results");
    await dash(t.page, "results");
    assert(!(await t.page.isVisible("#xd-results-table")), "cards on phones");
    for (const tab of ["overview", "exams", "results", "certs"]) {
      await t.page.goto(srv.url + "#exam" + (tab === "overview" ? "" : "/" + tab));
      await dash(t.page, tab);
      assert(await noOverflow(t.page), tab + " at " + width);
      await t.page.screenshot({ path: path.join(SHOTS, `dash-examinee-${tab}-${width}-${scheme}.png`), fullPage: true });
    }
    eq(t.page.errors, []);
    await t.ctx.close();
  }
});

check("English site: the dashboard speaks English", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "?lang=en#exam/certs");
  await dash(t.page, "certs");
  eq(await t.page.textContent("#page-exam > h1"), "Examinee Dashboard");
  assert((await t.page.textContent(".xd-cert [data-download]")).includes("Download PDF"));
  await t.ctx.close();
});

check("entering by code still shows the plain exam list (no dashboard)", async () => {
  const t = await newPage({ noSession: true });
  await t.page.goto(srv.url + "?code=" + encodeURIComponent(t.code) + "#exam");
  await t.page.waitForFunction(() => window.Exam && window.Exam._state().view === "list");
  eq(await t.page.locator(".dash").count(), 0);
  eq(await t.page.textContent("#page-exam > h1"), "เข้าสอบ");
  await t.ctx.close();
});

check("an older backend without myDash: the dashboard still opens from enter (no certificates)", async () => {
  const t = await newPage();
  delete t.s.g.ctx.ACTIONS.myDash;
  await t.page.goto(srv.url + "#exam/exams");
  await dash(t.page, "exams");
  eq(await t.page.locator(".exam-card").count(), 2);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("sign out from the dashboard returns to the code page", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#exam");
  await dash(t.page, "overview");
  await t.page.click("#xd-logout");
  await t.page.waitForSelector("#exam-code");
  eq(await t.page.evaluate(() => localStorage.getItem("tl.staffToken")), null);
  await t.ctx.close();
});

check("close browser + server", async () => { await browser.close(); await srv.close(); });

run("e2e/dashboard").then(f => process.exit(f ? 1 : 0));
