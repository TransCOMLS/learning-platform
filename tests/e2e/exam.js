/* Browser tests of the examinee page #exam against the mocked backend (tests/lib/exam-backend.js):
   code link, wrong code, every answer type saved, offline + resume, timer, no keys sent early,
   language toggle, result variants, retake, and the layout at 320 / 390 / 768 / 1366 px in both themes. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach, URL: API } = require("../lib/exam-backend");
const { examData, IMG } = require("../lib/exam-sample");

const SHOTS = path.join(__dirname, "../screenshots");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
let srv, browser;

/* A fresh backend with one open exam and `people` candidates; returns their codes. */
function seed(s, o = {}) {
  s.g.ctx.setup();
  const admin = s.signIn("owner@example.com");
  const course = s.call("saveCourse", { course: { nameTh: "หลักสูตรผู้ตัดสินว่ายน้ำลีลา", nameEn: "Artistic Swimming Judges", organiser: "สมาคมสมมุติ",
    startDate: "2026-12-11", endDate: "2026-12-15" } }, admin).data;
  const ex = s.call("saveExam", examData(course.id, o), admin);
  if (!ex.ok) throw new Error("saveExam " + ex.error + JSON.stringify(ex.detail || ""));
  const people = Array.from({ length: o.people || 1 }, (_, i) => ({ name: i ? "ผู้สอบ " + (i + 1) : "สมชาย ใจดี", email: "p" + i + "@example.com" }));
  s.call("addCandidates", { courseId: course.id, rows: people }, admin);
  const list = s.call("candidates", { courseId: course.id }, admin).data;
  s.call("sendCodes", { courseId: course.id, ids: list.map(p => p.id) }, admin);
  const codes = people.map(p => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(s.g.mails.find(m => m.to === p.email).body)[1]);
  if (!o.noAccount) people.forEach((p, i) => { const r = s.call("setupAccount", { code: codes[i], name: p.name, password: "account pass " + i });
    if (!r.ok) throw new Error("setupAccount " + r.error); });
  if (!o.draft) s.call("setExamState", { id: ex.data.exam.id, state: "open" }, admin);
  const q = {}; ex.data.questions.forEach((x, i) => { q["q" + (i + 1)] = x.id; });
  return { admin, codes, code: codes[0], examId: ex.data.exam.id, courseId: course.id, q, candidates: list };
}

async function newPage(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.width || 390, height: o.height || 800 }, colorScheme: o.scheme || "light",
    serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  await ctx.route(/^https:\/\/lh3\.googleusercontent\.com\//, r => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await ctx.route(/^https:\/\/www\.youtube-nocookie\.com\//, r => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>clip</title>" }));
  const s = await attach(ctx);
  const d = seed(s, o);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") page.errors.push(m.text()); });
  if (o.clock) await page.clock.install({ time: Date.now() });
  return Object.assign({ ctx, page, s }, d);
}
const state = page => page.evaluate(() => window.Exam && window.Exam._state());
async function view(page, v) {
  if (v === "list") {
    await page.waitForFunction(() => window.Exam && /^(list|account)$/.test(window.Exam._state().view));
    if ((await state(page)).view === "account") await fillAccount(page);
  }
  await page.waitForFunction(v => window.Exam && window.Exam._state().view === v, v);
}
async function fillAccount(page, pw = "test pass 123") {
  await page.fill("#acct-pw", pw);
  await page.fill("#acct-pw2", pw);
  await page.click("#acct-save");
}
async function enter(page, code) {
  await page.goto(srv.url + "?code=" + encodeURIComponent(code) + "#exam");
  await view(page, "list");
}
async function begin(page) {
  await page.click(".exam-card [data-start]");
  if ((await state(page)).view === "notice") await page.click("#exam-begin");
  await view(page, "take");
}
const serverAnswers = (s, i) => JSON.parse(s.g.ctx.table_("Attempts").rows()[i || 0].answers);
async function waitSaved(page) { await page.waitForFunction(() => window.Exam._state().saving === "saved", null, { timeout: 8000 }); }

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

check("code link prefills and enters", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "?code=ZZZZ-ZZZZ#exam");
  await t.page.waitForSelector(".exam-error");
  eq(await t.page.inputValue("#exam-code"), "ZZZZ-ZZZZ", "a wrong link leaves the code in the field");
  await enter(t.page, t.code);
  const text = await t.page.textContent("#exam-root");
  assert(text.includes("สมชาย ใจดี") && text.includes("หลักสูตรผู้ตัดสินว่ายน้ำลีลา") && text.includes("ทดสอบก่อนอบรม"), text.slice(0, 200));
  eq(await t.page.locator(".exam-card").count(), 1);
  eq(t.page.errors.filter(e => !/status of 200|Failed to load/.test(e)), []);
  await t.ctx.close();
});

check("code box adds the dashes, flags O I L 0 1 and a Thai keyboard, and enters with a code typed without dashes", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#exam");
  await t.page.waitForSelector("#exam-code");
  await t.page.type("#exam-code", "ab2o");
  eq(await t.page.inputValue("#exam-code"), "AB2O");
  assert(/O/.test(await t.page.textContent("#exam-code-warn")), "names the letter no code uses");
  await t.page.click("#exam-enter");
  eq((await state(t.page)).view, "code", "not sent while the code has a letter no code uses");
  await t.page.fill("#exam-code", "");
  await t.page.type("#exam-code", "ฟิ");
  assert(/ภาษาอังกฤษ/.test(await t.page.textContent("#exam-code-warn")), "asks to switch the keyboard");
  eq(await t.page.inputValue("#exam-code"), "");
  await t.page.fill("#exam-code", "");
  await t.page.type("#exam-code", t.code.replace("-", "").toLowerCase());
  eq(await t.page.inputValue("#exam-code"), t.code, "dash added, upper case");
  eq(await t.page.textContent("#exam-code-warn"), "", "no warning for a good code");
  await t.page.click("#exam-enter");
  await t.page.waitForSelector(".exam-card");
  eq(t.page.errors.filter(e => !/status of 200|Failed to load/.test(e)), []);
  await t.ctx.close();
});

check("bad code shows message", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#exam");
  await t.page.waitForSelector("#exam-code");
  await t.page.fill("#exam-code", "AAAA-BBBB");
  await t.page.click("#exam-enter");
  await t.page.waitForSelector(".exam-error:not([hidden])");
  assert(/ไม่ถูกต้อง/.test(await t.page.textContent(".exam-error")), "message");
  eq((await state(t.page)).view, "code");
  await t.ctx.close();
});

check("start shows the notice with rules and the privacy link first", async () => {
  const t = await newPage();
  await enter(t.page, t.code);
  await t.page.click(".exam-card [data-start]");
  await view(t.page, "notice");
  assert(await t.page.isVisible('#exam-root a[href="#privacy/exam"]'), "privacy link");
  assert((await t.page.textContent("#exam-root")).includes("30"), "minutes shown");
  await t.ctx.close();
});

check("answers each type and the server attempt has them after 2 s", async () => {
  const t = await newPage();
  const { page, q } = t;
  await enter(page, t.code);
  await begin(page);
  const img = page.locator(".exam-q img").first();
  eq(await img.getAttribute("loading"), "lazy");
  eq(await img.getAttribute("alt"), "รูปประกอบข้อ 1 / Picture for question 1");
  eq(await page.locator("iframe").count(), 0, "no clip before its section");
  await page.check(`input[name="q-${q.q1}"][value="a"]`);
  await page.check(`input[name="q-${q.q2}"][value="t"]`);
  await page.check(`input[name="q-${q.q3}"][value="a"]`);
  await page.check(`input[name="q-${q.q3}"][value="c"]`);
  await page.click("#exam-next");
  const frame = page.locator("iframe");
  await frame.waitFor();
  assert((await frame.getAttribute("src")).startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"));
  assert(await frame.getAttribute("title"), "iframe title");
  eq(await page.getAttribute(`#q-${q.q4}`, "inputmode"), "decimal");
  eq(await page.getAttribute(`#q-${q.q5}`, "maxlength"), "200");
  eq(await page.getAttribute(`#q-${q.q6}`, "maxlength"), "3000");
  await page.fill(`#q-${q.q4}`, "10");
  await page.fill(`#q-${q.q5}`, "barracuda");
  await page.fill(`#q-${q.q6}`, "สามประเด็น");
  assert((await page.textContent(`#q-${q.q6}-count`)).includes("10"), "counter");
  await page.waitForTimeout(2300);
  await waitSaved(page);
  eq(serverAnswers(t.s), { [q.q1]: "a", [q.q2]: "t", [q.q3]: ["a", "c"], [q.q4]: "10", [q.q5]: "barracuda", [q.q6]: "สามประเด็น" });
  const nav = await page.locator("#exam-nav .is-answered").count();
  eq(nav, 6, "navigator marks");
  eq(page.errors, []);
  await t.ctx.close();
});

check("offline shows offline; back online saves; reload resumes with answers", async () => {
  const t = await newPage();
  const { page, q, ctx } = t;
  await enter(page, t.code);
  await begin(page);
  const cut = r => r.abort();
  await ctx.route(API, cut);
  await page.check(`input[name="q-${q.q1}"][value="b"]`);
  await page.waitForFunction(() => window.Exam._state().saving === "offline", null, { timeout: 8000 });
  assert(/ออฟไลน์|offline/i.test(await page.textContent("#exam-save")), "offline shown");
  await ctx.unroute(API, cut);
  await waitSaved(page);
  eq(serverAnswers(t.s)[q.q1], "b");
  await ctx.route(API, cut);
  await page.check(`input[name="q-${q.q2}"][value="f"]`);
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("tl.examDraft")));
  eq(draft.pending, { [q.q2]: "f" }, "the draft holds only what the server has not got");
  eq(serverAnswers(t.s)[q.q2], undefined);
  await ctx.unroute(API, cut);
  await page.reload();
  await view(page, "list");
  await page.click(".exam-card [data-start]");
  await view(page, "take");
  eq((await state(page)).answers, { [q.q1]: "b", [q.q2]: "f" });
  assert(await page.isChecked(`input[name="q-${q.q2}"][value="f"]`), "shown checked");
  await waitSaved(page);
  eq(serverAnswers(t.s)[q.q2], "f", "draft sent after resume");
  await t.ctx.close();
});

check("an answer saved from another device wins over this device's old (already saved) draft", async () => {
  const t = await newPage();
  const { page, q } = t;
  await enter(page, t.code);
  await begin(page);
  await page.check(`input[name="q-${q.q1}"][value="b"]`);
  await waitSaved(page);
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("tl.examDraft")));
  assert(!draft || !Object.keys(draft.pending || {}).length, "nothing waiting: " + JSON.stringify(draft));
  const row = t.s.g.ctx.table_("Attempts").rows()[0];
  t.s.g.ctx.table_("Attempts").update(row.id, { answers: JSON.stringify({ [q.q1]: "c" }) });
  await page.reload();
  await view(page, "list");
  await page.click(".exam-card [data-start]");
  await view(page, "take");
  eq((await state(page)).answers, { [q.q1]: "c" }, "server answer shown");
  assert(await page.isChecked(`input[name="q-${q.q1}"][value="c"]`));
  await t.ctx.close();
});

check("code changed mid-exam: saving stops (no endless retry), the draft stays, the code page explains", async () => {
  const t = await newPage();
  const { page, q } = t;
  await enter(page, t.code);
  await begin(page);
  t.s.g.ctx.table_("Candidates").update(t.candidates[0].id, { codeHash: "changed" });
  let saves = 0;
  page.on("request", r => { if (r.url().startsWith(API) && /"save"/.test(r.postData() || "")) saves++; });
  await page.check(`input[name="q-${q.q1}"][value="b"]`);
  await view(page, "code");
  assert(/เปลี่ยน/.test(await page.textContent(".exam-error")), "explains the code changed");
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem("tl.examDraft")));
  eq(draft.pending[q.q1], "b", "answer kept on the device");
  await page.waitForTimeout(6000);
  assert(saves <= 1, "no retries: " + saves);
  await t.ctx.close();
});

check("leaving the page counts and is sent with the next save", async () => {
  const t = await newPage();
  await enter(t.page, t.code);
  await begin(t.page);
  await t.page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await t.page.waitForTimeout(2300);
  await waitSaved(t.page);
  eq(Number(t.s.g.ctx.table_("Attempts").rows()[0].leaves), 1);
  await t.ctx.close();
});

check("timer reaches 0 → result view", async () => {
  const t = await newPage({ minutes: 1, clock: true });
  await enter(t.page, t.code);
  await begin(t.page);
  await t.page.check(`input[name="q-${t.q.q1}"][value="a"]`);
  assert(/0?:?5\d|1:00/.test(await t.page.textContent("#exam-timer")), "about a minute left");
  await t.page.clock.runFor(62000);
  await view(t.page, "result");
  eq(t.s.g.ctx.table_("Attempts").rows()[0].state, "submitted");
  eq(serverAnswers(t.s)[t.q.q1], "a", "answer saved before the auto submit");
  eq(await t.page.evaluate(() => localStorage.getItem("tl.examDraft")), null, "draft removed");
  await t.ctx.close();
});

check("no key in any network response before submit", async () => {
  const t = await newPage();
  const bodies = [];
  t.page.on("response", async r => { if (r.url().startsWith(API)) bodies.push(await r.text().catch(() => "")); });
  await enter(t.page, t.code);
  await begin(t.page);
  await t.page.check(`input[name="q-${t.q.q1}"][value="a"]`);
  await t.page.waitForTimeout(2300);
  await waitSaved(t.page);
  assert(bodies.length >= 3, "enter, start, save seen: " + bodies.length);
  bodies.forEach(b => assert(!/"key"|"guide"|"explain|GUIDE-SECRET|Barracuda/.test(b), "leak: " + b.slice(0, 300)));
  await t.ctx.close();
});

check("language toggle hides English / Thai", async () => {
  const t = await newPage();
  await enter(t.page, t.code);
  await begin(t.page);
  const th = t.page.locator(".exam-q .l-th").first(), en = t.page.locator(".exam-q .l-en").first();
  assert(await th.isVisible() && await en.isVisible(), "both by default");
  await t.page.click('#exam-lang [data-lang="th"]');
  assert(await th.isVisible() && !(await en.isVisible()), "Thai only");
  await t.page.click('#exam-lang [data-lang="en"]');
  assert(!(await th.isVisible()) && await en.isVisible(), "English only");
  eq(await t.page.getAttribute('#exam-lang [data-lang="en"]', "aria-pressed"), "true");
  await t.ctx.close();
});

/* Starts, answers q1 = b (wrong) + q2 = t (right) through the backend, submits. */
function doneByBackend(t, code) {
  const st = t.s.call("start", { code, examId: t.examId }).data;
  t.s.call("save", { code, attemptId: st.attempt.id, answers: { [t.q.q1]: "b", [t.q.q2]: "t", [t.q.q6]: "x" } });
  t.s.call("submit", { code, attemptId: st.attempt.id });
  return st.attempt.id;
}

check("result hidden: received message only", async () => {
  const t = await newPage({ showScore: false });
  doneByBackend(t, t.code);
  await enter(t.page, t.code);
  await t.page.click(".exam-card [data-result]");
  await view(t.page, "result");
  eq(await t.page.locator("#exam-score").count(), 0);
  assert((await t.page.textContent(".exam-result")).includes("ได้รับคำตอบ"), "received");
  await t.ctx.close();
});

check("answers shown but score hidden: review list, no score anywhere", async () => {
  const t = await newPage({ showScore: false, showAnswers: true });
  doneByBackend(t, t.code);
  await enter(t.page, t.code);
  assert(!/\/ 12/.test(await t.page.textContent(".exam-card")), "no score on the card");
  await t.page.click(".exam-card [data-result]");
  await view(t.page, "result");
  await t.page.waitForSelector(".exam-review li"); // the result arrives after the view switches
  eq(await t.page.locator("#exam-score").count(), 0, "no score line");
  assert(!/undefined/.test(await t.page.textContent("#exam-root")), "no 'undefined'");
  assert(await t.page.locator(".exam-review li").count() > 0, "answers listed");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("result with score: total / max and pending", async () => {
  const t = await newPage();
  doneByBackend(t, t.code);
  await enter(t.page, t.code);
  assert((await t.page.textContent(".exam-card")).includes("1 / 12"), "score on the card");
  await t.page.click(".exam-card [data-result]");
  await view(t.page, "result");
  assert((await t.page.textContent("#exam-score")).includes("1 / 12"));
  assert((await t.page.textContent(".exam-result")).includes("รอตรวจ"), "pending written");
  eq(await t.page.locator(".exam-review li").count(), 0);
  await t.ctx.close();
});

check("pass mark per part: each part listed with its result, the exam fails when one part fails", async () => {
  const t = await newPage();
  const ids = t.s.g.ctx.table_("Sections").rows().filter(r => r.examId === t.examId).sort((a, b) => a.order - b.order).map(r => r.id);
  eq(t.s.call("examSettings", { id: t.examId, passRule: { type: "none", sections: { [ids[0]]: { type: "count", value: 1 }, [ids[1]]: { type: "score", value: 3 } } } }, t.admin).ok, true);
  const att = doneByBackend(t, t.code); // q1 wrong, q2 right (part 1: 1 full mark); q6 written waits (part 2)
  await enter(t.page, t.code);
  await t.page.click(".exam-card [data-result]");
  await view(t.page, "result");
  await t.page.waitForSelector("#exam-parts");
  const parts = await t.page.locator(".exam-part").allTextContents();
  eq(parts.length, 2);
  assert(/ส่วนที่ 1 กติกา/.test(parts[0]) && /ถูก 1 จาก 3 ข้อ · เกณฑ์ 1 ข้อ/.test(parts[0]) && /ผ่าน/.test(parts[0]), "part 1: " + parts[0]);
  assert(/รอตรวจ/.test(parts[1]), "part 2 waits: " + parts[1]);
  t.s.call("grade", { attemptId: att, qid: t.q.q6, points: 2 }, t.admin);
  await t.page.reload();
  await enter(t.page, t.code);
  await t.page.click(".exam-card [data-result]");
  await view(t.page, "result");
  await t.page.waitForSelector("#exam-parts");
  assert(/ไม่ผ่าน/.test(await t.page.textContent(".exam-result > p .exam-chip")), "the exam fails");
  const p2 = await t.page.locator(".exam-part").nth(1).textContent();
  assert(/2 \/ 7 คะแนน · เกณฑ์ 3 คะแนน/.test(p2) && /ไม่ผ่าน/.test(p2), "part 2: " + p2);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("a question or option in one language only is shown in that language whatever the examinee picks", async () => {
  const t = await newPage({ oneLang: true, showAnswers: true });
  const { page, q } = t;
  await enter(page, t.code);
  await begin(page);
  const seen = () => page.evaluate(() => document.querySelector("#exam-root").innerText);
  for (const lang of ["th", "en", "both"]) {
    await page.click(`#exam-lang [data-lang="${lang}"]`);
    const txt = await seen();
    assert(txt.includes("สระมาตรฐานลึกเท่าไร"), lang + ": Thai-only question shown");
    assert(txt.includes("There are 5 judges"), lang + ": English-only question shown");
    assert(txt.includes("3 เมตร") && txt.includes("10 metres"), lang + ": one-language options shown");
    assert(!/ \/ \n| \/ $|undefined/m.test(txt), lang + ": no empty half or 'undefined'");
  }
  // a multi answer whose options are partly Thai-only: English mode shows English where it exists
  await page.check(`input[name="q-${q.q3}"][value="a"]`);
  await page.check(`input[name="q-${q.q3}"][value="c"]`);
  await page.check(`input[name="q-${q.q1}"][value="a"]`);
  await page.check(`input[name="q-${q.q2}"][value="t"]`);
  await waitSaved(page);
  t.s.call("submit", { code: t.code, attemptId: (await state(page)).attemptId });
  await page.reload();
  await enter(page, t.code);
  await page.click(".exam-card [data-result]");
  await view(page, "result");
  await page.waitForSelector(".exam-review li");
  await page.click('#exam-lang [data-lang="en"]');
  const res = await seen();
  assert(res.includes("ท่าแบ็กเลย์เอาต์, Ballet leg"), "mixed multi answer: " + res.split("\n").filter(l => /Ballet/.test(l)).join(" | "));
  eq(page.errors, []);
  await t.ctx.close();
});

check("a written answer marked later: result and list update by themselves (every minute and on return to the tab)", async () => {
  const t = await newPage({ clock: true });
  const attemptId = doneByBackend(t, t.code);
  await enter(t.page, t.code);
  await t.page.click(".exam-card [data-result]");
  await view(t.page, "result");
  await t.page.waitForSelector("#exam-score");
  const before = await t.page.textContent("#exam-score");
  const r = t.s.call("grade", { attemptId, qid: t.q.q6, points: 2 }, t.admin);
  eq(r.data.pending, 0, "every written answer marked");
  await t.page.clock.runFor(61000);
  await t.page.waitForSelector("#exam-marked");
  assert((await t.page.textContent("#exam-score")) !== before, "score changed");
  assert(!(await t.page.textContent(".exam-result")).includes("รอตรวจ"), "pending note gone");
  // the list too: back to the list, a second attempt's mark shows on the card when the tab comes back
  const t2 = await newPage({ clock: true });
  const a2 = doneByBackend(t2, t2.code);
  await enter(t2.page, t2.code);
  t2.s.call("grade", { attemptId: a2, qid: t2.q.q6, points: 1 }, t2.admin);
  await t2.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await t2.page.waitForFunction(() => !document.querySelector(".exam-card").textContent.includes("รอตรวจ"));
  eq(t.page.errors, []); eq(t2.page.errors, []);
  await t.ctx.close(); await t2.ctx.close();
});

check("submit through the page: confirm lists unanswered, then answers are shown", async () => {
  const t = await newPage({ showAnswers: true });
  const { page, q } = t;
  await enter(page, t.code);
  await begin(page);
  await page.check(`input[name="q-${q.q1}"][value="a"]`);
  await page.check(`input[name="q-${q.q2}"][value="f"]`);
  await page.click("#exam-next");
  await page.click("#exam-submit");
  await page.waitForSelector("#confirm-dialog[open]");
  const text = await page.textContent("#confirm-text");
  assert(/3, 4, 5, 6/.test(text), text);
  await page.click("#confirm-ok");
  await view(page, "result");
  await page.waitForSelector(".exam-review li");
  const items = page.locator(".exam-review li");
  eq(await items.count(), 6);
  assert((await items.nth(0).getAttribute("class")).includes("is-right"));
  assert((await items.nth(1).getAttribute("class")).includes("is-wrong"));
  assert((await items.nth(0).textContent()).includes("ตามกติกาข้อสมมุติ"), "explanation");
  assert((await items.nth(1).textContent()).includes("ถูก"), "correct answer shown");
  // printed result: my statistics, then only the wrong answers
  await page.evaluate(() => { window.print = () => { window.__printed = 1; }; });
  await page.click("#exam-print");
  await page.waitForFunction(() => window.__printed === 1);
  const wrongOnPage = await page.locator("#page-exam .exam-review li.is-wrong").count();
  eq(await page.locator("#print-sheet .exam-review li").count(), wrongOnPage, "only wrong answers printed");
  eq(await page.locator("#print-sheet .exam-review li.is-right").count(), 0);
  const sheet = await page.textContent("#print-sheet");
  assert(/คะแนนรวม/.test(sheet) && /ตอบถูกตามประเภทข้อ/.test(sheet), "stats in the sheet");
  assert(/ยังน้อยเกินไป/.test(sheet), "no group comparison with one paper");
  eq(await page.evaluate(() => localStorage.getItem("tl.examDraft")), null, "draft removed");
  eq(page.errors, []);
  await t.ctx.close();
});

check("retake after grant", async () => {
  const t = await newPage();
  const first = doneByBackend(t, t.code);
  await enter(t.page, t.code);
  eq(await t.page.locator(".exam-card [data-start]").count(), 0, "no start after submit");
  t.s.call("grant", { candidateId: t.candidates[0].id, examId: t.examId, kind: "retake", reason: "เน็ตหลุด" }, t.admin);
  await t.page.reload();
  await view(t.page, "list");
  await begin(t.page);
  const st = await state(t.page);
  assert(st.attemptId && st.attemptId !== first, "new attempt");
  eq(st.answers, {});
  await t.ctx.close();
});

check("shared code: name + email → personal code shown, then the exam starts; same email → already registered", async () => {
  const t = await newPage({ width: 320 });
  const shared = t.s.call("examSettings", { id: t.examId, sharedOn: true }, t.admin).data.sharedCode;
  await t.page.goto(srv.url + "#exam");
  await t.page.waitForSelector("#exam-code");
  await t.page.fill("#exam-code", shared);
  await t.page.click("#exam-enter");
  await view(t.page, "shared");
  await t.page.click("#shared-go");
  await t.page.waitForSelector(".exam-error");
  assert(/ชื่อ/.test(await t.page.textContent(".exam-error")), "name required");
  await t.page.fill("#shared-name", "ผู้สอบ หน้างาน");
  await t.page.fill("#shared-email", "walkin@example.com");
  await t.page.click("#shared-go");
  await view(t.page, "list");
  const mine = await t.page.textContent("#exam-mycode .exam-mycode-code");
  assert(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(mine) && mine !== shared, "personal code " + mine);
  assert((await t.page.textContent("#exam-mycode")).includes("จดรหัสนี้ไว้เพื่อกลับเข้ามา"));
  assert((await t.page.textContent("#exam-root")).includes("ผู้สอบ หน้างาน"));
  await layout(t.page, "shared list");
  await begin(t.page);
  const row = t.s.g.ctx.table_("Candidates").rows().find(r => r.email === "walkin@example.com");
  eq(row.source, "shared"); eq(row.confirmed, true);
  eq(t.s.g.ctx.table_("Attempts").rows()[0].candidateId, row.id);
  // someone tries the same email again
  await t.page.goto(srv.url + "?code=" + shared + "#exam");
  await view(t.page, "shared");
  await layout(t.page, "shared form");
  await t.page.screenshot({ path: path.join(SHOTS, "exam-320-light-shared.png"), fullPage: true });
  await t.page.fill("#shared-name", "ผู้สอบ หน้างาน");
  await t.page.fill("#shared-email", "WalkIn@example.com");
  await t.page.click("#shared-go");
  await view(t.page, "exists");
  assert((await t.page.textContent("#exam-root")).includes("อีเมลนี้ลงทะเบียนแล้ว"), "already registered (owner 2026-12-08, option ก)");
  eq(t.s.g.ctx.table_("Candidates").rows().filter(r => r.email.toLowerCase() === "walkin@example.com").length, 1, "no second row");
  eq(t.page.errors.filter(e => !/status of 200|Failed to load/.test(e)), []);
  await t.ctx.close();
});

/* ---------- registration ahead of the day, waiting page, pop-ups (owner 2026-12-08) ---------- */
const CODE_RE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
function regLink(t) { return t.s.call("regSettings", { courseId: t.courseId, on: true }, t.admin).data.reg.code; }
async function register(t, name, email) {
  await t.page.goto(srv.url + "?reg=" + regLink(t) + "#exam");
  await view(t.page, "reg");
  await t.page.fill("#reg-name", name);
  await t.page.fill("#reg-email", email);
  await t.page.fill("#reg-org", "สโมสรสมมุติ");
  await t.page.click("#reg-submit");
}

check("register ahead: code shown, waiting page says registered and the exam waits", async () => {
  const t = await newPage({ draft: true, width: 320 });
  await t.page.goto(srv.url + "?reg=" + regLink(t) + "#exam");
  await view(t.page, "reg");
  assert((await t.page.textContent("#exam-root")).includes("หลักสูตรผู้ตัดสินว่ายน้ำลีลา"), "course name");
  await layout(t.page, "reg form");
  await t.page.click("#reg-submit");
  await t.page.waitForSelector(".exam-error");
  await t.page.fill("#reg-name", "ผู้สอบ ล่วงหน้า");
  await t.page.fill("#reg-email", "early@example.com");
  await t.page.click("#reg-submit");
  await view(t.page, "list");
  const code = (await t.page.textContent("#reg-code")).trim();
  assert(CODE_RE.test(code), "code on screen " + code);
  const text = await t.page.textContent("#exam-root");
  assert(text.includes("ลงทะเบียนเสร็จสิ้น") && text.includes("ผู้สอบ ล่วงหน้า"), "registered heading");
  assert(text.includes("รอเปิดระบบสอบ"), "the exam waits");
  eq(await t.page.locator(".exam-card [data-start]").count(), 0, "cannot start");
  const row = t.s.g.ctx.table_("Candidates").rows().find(r => r.email === "early@example.com");
  eq([row.source, row.confirmed], ["reg", false]);
  await layout(t.page, "waiting page");
  await t.page.screenshot({ path: path.join(SHOTS, "exam-320-light-waiting.png"), fullPage: true });
  eq(t.page.errors.filter(e => !/status of 200|Failed to load/.test(e)), []);
  await t.ctx.close();
});

check("pressing a waiting exam says the system is not open yet", async () => {
  const t = await newPage({ draft: true });
  await enter(t.page, t.code);
  await t.page.click(".exam-card [data-wait]");
  await t.page.waitForSelector(".exam-wait-note");
  assert((await t.page.textContent(".exam-wait-note")).includes("ระบบสอบยังไม่เปิด"));
  await t.ctx.close();
});

check("the waiting page notices the exam opening (every minute, and on 'check again')", async () => {
  const t = await newPage({ draft: true, clock: true });
  await enter(t.page, t.code);
  t.s.call("setExamState", { id: t.examId, state: "open" }, t.admin);
  await t.page.click("#exam-recheck");
  await t.page.waitForSelector(".exam-card [data-start]");
  const t2 = await newPage({ draft: true, clock: true });
  await enter(t2.page, t2.code);
  t2.s.call("setExamState", { id: t2.examId, state: "open" }, t2.admin);
  await t2.page.clock.runFor(61000);
  await t2.page.waitForSelector(".exam-card [data-start]");
  await t.ctx.close(); await t2.ctx.close();
});

check("registering again with the same email asks for the code; resend mails a new one", async () => {
  const t = await newPage({ draft: true });
  await register(t, "สมชาย ใจดี", "P0@example.com");
  await view(t.page, "exists");
  assert((await t.page.textContent("#exam-root")).includes("อีเมลนี้ลงทะเบียนแล้ว"));
  eq(await t.page.inputValue("#forgot-email"), "P0@example.com", "email carried over");
  const before = t.s.g.mails.length;
  await t.page.click("#resend-code");
  await t.page.waitForSelector(".exam-sent");
  eq(t.s.g.mails.length, before + 1, "mailed");
  const fresh = /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(t.s.g.mails[t.s.g.mails.length - 1].body)[1];
  await t.page.fill("#exam-code", t.code);
  await t.page.click("#exam-enter");
  await t.page.waitForSelector(".exam-error");
  await t.page.fill("#exam-code", fresh);
  await t.page.click("#exam-enter");
  await view(t.page, "list");
  eq(t.s.g.ctx.table_("Candidates").rows().length, 1, "still one person");
  await t.ctx.close();
});

check("forgot code from a registration link; registration closed shows a message", async () => {
  const t = await newPage({ draft: true });
  const reg = regLink(t);
  await t.page.goto(srv.url + "?reg=" + reg + "#exam");
  await view(t.page, "reg");
  await t.page.click("#reg-have-code");
  await view(t.page, "code");
  await t.page.click("#forgot-code");
  await t.page.fill("#forgot-email", "p0@example.com");
  await t.page.click("#resend-code");
  await t.page.waitForSelector(".exam-sent");
  t.s.call("regSettings", { courseId: t.courseId, on: false }, t.admin);
  await t.page.goto("about:blank"); // a fresh open of the link, not a same-page hash change
  await t.page.goto(srv.url + "?reg=" + reg + "#exam");
  await t.page.waitForSelector(".exam-reg-closed");
  assert((await t.page.textContent(".exam-reg-closed")).includes("ปิดรับลงทะเบียน"));
  eq(await t.page.locator("#reg-name").count(), 0, "no form");
  await t.page.goto(srv.url + "#exam");
  await t.page.waitForSelector("#exam-code");
  eq(await t.page.locator("#forgot-code").count(), 0, "no 'forgot' without a course link");
  await t.ctx.close();
});

async function slowSubmit(ctx, how) {
  await ctx.route(API, async r => {
    const body = r.request().postData() || "";
    if (!/"action":"submit"/.test(body)) return r.fallback();
    if (how === "offline") return r.abort();
    await new Promise(x => setTimeout(x, 1200));
    return r.fallback();
  });
}
check("submit shows the do-not-close pop-up, then the tick, then the result", async () => {
  const t = await newPage();
  await enter(t.page, t.code);
  await begin(t.page);
  await t.page.check(`input[name="q-${t.q.q1}"][value="a"]`);
  await waitSaved(t.page);
  await slowSubmit(t.ctx);
  await t.page.click("#exam-next");
  await t.page.click("#exam-submit");
  await t.page.click("#confirm-ok");
  await t.page.waitForSelector("#busy-dialog[open]");
  assert((await t.page.textContent("#busy-title")).trim().startsWith("กำลังอัปโหลดคำตอบ…"), "title: กำลังอัปโหลดคำตอบ…");
  assert((await t.page.textContent("#busy-text")).includes("อย่าปิดหน้าต่างนี้จนกว่าระบบจะแจ้งว่าอัปโหลดคำตอบสำเร็จ"));
  await t.page.waitForSelector("#busy-dialog.is-done");
  assert((await t.page.textContent("#busy-title")).trim().startsWith("อัปโหลดคำตอบสำเร็จ"), "title: อัปโหลดคำตอบสำเร็จ");
  await view(t.page, "result");
  await t.page.waitForFunction(() => !document.querySelector("#busy-dialog").open, null, { timeout: 4000 });
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("submit offline shows the cross and keeps the paper", async () => {
  const t = await newPage();
  await enter(t.page, t.code);
  await begin(t.page);
  await t.page.check(`input[name="q-${t.q.q1}"][value="a"]`);
  await waitSaved(t.page);
  await slowSubmit(t.ctx, "offline");
  await t.page.click("#exam-next");
  await t.page.click("#exam-submit");
  await t.page.click("#confirm-ok");
  await t.page.waitForSelector("#busy-dialog.is-failed");
  assert((await t.page.textContent("#busy-title")).trim().startsWith("ยังส่งไม่สำเร็จ"), "title: ยังส่งไม่สำเร็จ");
  assert((await t.page.textContent("#busy-text")).includes("คำตอบยังอยู่ในเครื่องนี้"));
  await t.page.click("#busy-ok");
  await t.page.waitForFunction(() => !document.querySelector("#busy-dialog").open);
  eq((await state(t.page)).view, "take", "paper still open");
  eq(await t.page.isDisabled("#exam-submit"), false, "can send again");
  eq(t.s.g.ctx.table_("Attempts").rows()[0].state, "in_progress");
  await t.ctx.close();
});

/* Owner 2026-12-13: when everyone is sent at time-up, the last in the queue waited past 25 s and saw ✗, then pressed again and
   again. Sending now waits longer and tries again by itself; a cross only when the line is really down or every try failed. */
async function submitOnce(t, firstAnswer) {
  await enter(t.page, t.code);
  await begin(t.page);
  await t.page.check(`input[name="q-${t.q.q1}"][value="a"]`);
  await waitSaved(t.page);
  await t.page.evaluate(() => window.Exam._tune({ submitWait: 1500, retry: 200 }));
  let n = 0;
  await t.ctx.route(API, async r => {
    if (!/"action":"submit"/.test(r.request().postData() || "")) return r.fallback();
    n++;
    return firstAnswer(r, n);
  });
  await t.page.click("#exam-next");
  await t.page.click("#exam-submit");
  await t.page.click("#confirm-ok");
  return () => n;
}
check("submit: a slow server is waited for and tried again, no cross", async () => {
  const t = await newPage();
  const calls = await submitOnce(t, async (r, n) => {
    if (n === 1) { await new Promise(x => setTimeout(x, 2500)); return r.abort().catch(() => {}); }
    return r.fallback();
  });
  await t.page.waitForFunction(() => window.Exam._state().view === "result", null, { timeout: 15000 }).catch(async () => {
    throw new Error("stuck: " + JSON.stringify(await state(t.page)) + " calls " + calls() + " failed " + !!(await t.page.$("#busy-dialog.is-failed")) + " errors " + t.page.errors.join(" | "));
  });
  eq(await t.page.$("#busy-dialog.is-failed"), null, "no cross");
  eq(calls(), 2, "tried twice");
  eq(t.s.g.ctx.table_("Attempts").rows()[0].state, "submitted");
  eq(t.page.errors, []);
  await t.ctx.close();
});
check("submit: a passing server error is tried again by itself", async () => {
  const t = await newPage();
  const calls = await submitOnce(t, (r, n) => n === 1
    ? r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify({ ok: false, error: "server", ref: "E-1" }) })
    : r.fallback());
  await view(t.page, "result");
  eq(calls(), 2, "tried twice");
  eq(t.s.g.ctx.table_("Attempts").rows()[0].state, "submitted");
  await t.ctx.close();
});
check("submit: after three failed tries the cross shows and the paper stays", async () => {
  const t = await newPage();
  const calls = await submitOnce(t, r =>
    r.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify({ ok: false, error: "server", ref: "E-1" }) }));
  await t.page.waitForSelector("#busy-dialog.is-failed");
  eq(calls(), 3, "three tries");
  await t.page.click("#busy-ok");
  eq((await state(t.page)).view, "take", "paper still open");
  eq(t.s.g.ctx.table_("Attempts").rows()[0].state, "in_progress");
  await t.ctx.close();
});

/* exam page uses the screen (owner 2026-12-17, approved mockup): PC side panel; phone top bar + number sheet; mark a question */
check("PC: side panel holds timer, saved state, progress, numbers by part and send; marks survive a reload", async () => {
  const t = await newPage({ width: 1366, height: 900 });
  const { page, q } = t;
  await enter(page, t.code);
  await begin(page);
  assert(await page.isVisible("#exam-side"), "side panel");
  eq(await page.evaluate(() => getComputedStyle(document.getElementById("exam-side")).position), "sticky");
  for (const sel of ["#exam-timer", "#exam-save", "#exam-progress", "#exam-nav", "#exam-send"]) {
    eq(await page.evaluate(s => !!document.querySelector("#exam-side " + s), sel), true, sel + " inside the side panel");
  }
  assert(!(await page.isVisible("#exam-sheet-btn")), "no sheet button on PC");
  eq(await page.locator("#exam-nav .exam-nav-part").count(), 2, "numbers grouped by part");
  eq(await page.locator("#exam-nav .exam-nav-part").nth(1).locator(".exam-nav-btn").count(), 3);
  assert((await page.textContent("#exam-progress")).includes("0 / 6"), "nothing answered");
  await page.check(`input[name="q-${q.q1}"][value="a"]`);
  assert((await page.textContent("#exam-progress")).includes("1 / 6"), "one answered");
  const w = await page.evaluate(() => document.querySelector("#exam-progress .exam-prog-fill").style.width);
  assert(/^16\.6/.test(w), "bar width " + w);
  const flag = page.locator(`#qbox-${q.q2} .exam-flag-btn`);
  eq(await flag.getAttribute("aria-pressed"), "false");
  await flag.click();
  eq(await flag.getAttribute("aria-pressed"), "true");
  assert(await page.locator(`#exam-nav [data-q="${q.q2}"]`).evaluate(b => b.classList.contains("is-flag")), "number marked");
  assert(/ทำเครื่องหมาย/.test(await page.locator(`#exam-nav [data-q="${q.q2}"]`).getAttribute("aria-label")), "label says marked");
  await page.locator(`#exam-nav [data-q="${q.q5}"]`).click();
  eq(await page.evaluate(() => window.Exam._state().section), 1, "number goes to its part");
  assert(await page.locator(`#exam-nav [data-q="${q.q5}"]`).evaluate(b => b.classList.contains("is-here")), "current number");
  assert(await page.locator(`#qbox-${q.q5}`).evaluate(b => b.classList.contains("is-cur")), "current card");
  await waitSaved(page);
  await page.reload();
  await view(page, "list");
  await page.click(".exam-card [data-start]");
  await view(page, "take");
  assert(await page.locator(`#exam-nav [data-q="${q.q2}"]`).evaluate(b => b.classList.contains("is-flag")), "mark kept after reload");
  await page.click("#exam-send");
  await page.waitForSelector("#confirm-dialog[open]");
  const text = await page.textContent("#confirm-dialog");
  assert(/ทำเครื่องหมายไว้.*2/.test(text), "confirm lists the marked question: " + text);
  await page.click("#confirm-cancel");
  eq(page.errors, []);
  await t.ctx.close();
});

check("phone: top bar with timer and count, the number sheet, fixed part buttons, no tab bar while taking", async () => {
  const t = await newPage({ width: 390, height: 800 });
  const { page, q } = t;
  await enter(page, t.code);
  await begin(page);
  assert(await page.isVisible("#exam-timer"), "timer");
  assert(await page.isVisible("#exam-sheet-btn"), "number button");
  assert(!(await page.isVisible("#exam-nav")), "numbers folded away");
  assert(!(await page.isVisible(".bottom-nav")), "tab bar hidden");
  eq(await page.evaluate(() => getComputedStyle(document.querySelector(".exam-steps")).position), "fixed");
  assert(/1\b/.test(await page.textContent("#exam-sheet-btn")), "shows question 1");
  await page.check(`input[name="q-${q.q1}"][value="a"]`);
  assert((await page.textContent(".exam-status")).includes("1/6") || (await page.textContent(".exam-status")).includes("1 / 6"), "count");
  await page.click("#exam-sheet-btn");
  eq(await page.getAttribute("#exam-sheet-btn", "aria-expanded"), "true");
  assert(await page.isVisible("#exam-nav"), "sheet open");
  await page.keyboard.press("Escape");
  eq(await page.getAttribute("#exam-sheet-btn", "aria-expanded"), "false");
  assert(!(await page.isVisible("#exam-nav")), "Escape closes");
  await page.click("#exam-sheet-btn");
  await page.locator(`#exam-nav [data-q="${q.q5}"]`).click();
  assert(!(await page.isVisible("#exam-nav")), "choosing closes the sheet");
  eq(await page.evaluate(() => window.Exam._state().section), 1);
  assert(/5\b/.test(await page.textContent("#exam-sheet-btn")), "shows question 5");
  await page.goto(srv.url + "#home");
  await page.waitForFunction(() => !document.body.classList.contains("exam-taking"));
  assert(await page.isVisible(".bottom-nav"), "tab bar back on other pages");
  eq(page.errors, []);
  await t.ctx.close();
});

async function layout(page, label) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(over <= 0, `${label}: horizontal overflow ${over}px`);
  const small = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll("#page-exam a, #page-exam button, #page-exam .choice, #page-exam input:not([type=radio]):not([type=checkbox]), #page-exam textarea").forEach(el => {
      if (el.closest("[hidden]")) return;
      const b = el.getBoundingClientRect();
      if (b.width === 0 && b.height === 0) return;
      if (b.height < 44 || b.width < 44) bad.push((el.textContent || el.getAttribute("aria-label") || el.id || el.className).trim().slice(0, 30) + " " + Math.round(b.width) + "x" + Math.round(b.height));
    });
    return bad;
  });
  eq(small, [], `${label}: small tap targets`);
}

for (const width of [1366, 390, 768, 320]) {
  for (const scheme of ["light", "dark"]) {
    check(`${width}px ${scheme}: code, list, notice, exam, result fit; taps ≥ 44; no errors`, async () => {
      const t = await newPage({ width, scheme, showAnswers: true });
      const { page, q } = t;
      const shot = name => page.screenshot({ path: path.join(SHOTS, `exam-${width}-${scheme}-${name}.png`), fullPage: true });
      await page.goto(srv.url + "#exam");
      await page.waitForSelector("#exam-code");
      await layout(page, "code"); await shot("code");
      await page.fill("#exam-code", t.code);
      await page.click("#exam-enter");
      await view(page, "list");
      await layout(page, "list"); await shot("list");
      await page.click(".exam-card [data-start]");
      await view(page, "notice");
      await layout(page, "notice"); await shot("notice");
      await page.click("#exam-begin");
      await view(page, "take");
      await page.check(`input[name="q-${q.q1}"][value="a"]`);
      await layout(page, "take 1"); await shot("take1");
      await page.click("#exam-next");
      await page.fill(`#q-${q.q6}`, "ตัวอย่างคำตอบ");
      await layout(page, "take 2"); await shot("take2");
      await page.click("#exam-submit");
      await page.waitForSelector("#confirm-dialog[open]");
      await page.click("#confirm-ok");
      await view(page, "result");
      await layout(page, "result"); await shot("result");
      eq(page.errors, [], "console/page errors");
      await t.ctx.close();
    });
  }
}

check("first visit by code: the account step is required, then the list; later the session lobby works with no code", async () => {
  const t = await newPage({ noAccount: true });
  const { page } = t;
  await page.goto(srv.url + "?code=" + encodeURIComponent(t.code) + "#exam");
  await page.waitForFunction(() => window.Exam && window.Exam._state().view === "account");
  eq(await page.inputValue("#acct-name"), "สมชาย ใจดี", "name from the list");
  eq(await page.locator("#acct-skip").count(), 0, "no skip");
  await page.fill("#acct-pw", "short");
  await page.fill("#acct-pw2", "short");
  await page.click("#acct-save");
  await page.waitForSelector("#exam-root .exam-error");
  await fillAccount(page, "exam pass 123");
  await page.waitForFunction(() => window.Exam._state().view === "list");
  assert(await page.evaluate(() => !!localStorage.getItem("tl.staffToken")), "signed in");
  assert(t.s.call("login", { email: "p0@example.com", password: "exam pass 123" }).ok, "password works");
  // a later visit without the code: the examinee dashboard (owner 2026-12-17), the open exam on top
  await page.goto(srv.url + "#exam");
  await page.reload();
  await view(page, "dash");
  assert((await page.textContent("#xd-now")).includes("หลักสูตรผู้ตัดสินว่ายน้ำลีลา"), "course shown");
  await page.click("#xd-start");
  if ((await state(page)).view === "notice") await page.click("#exam-begin");
  await view(page, "take");
  eq(page.errors, []);
  await t.ctx.close();
});

check("an attempt in progress resumes first; the account step comes after submitting", async () => {
  const t = await newPage({ noAccount: true });
  const { page } = t;
  assert(t.s.call("start", { code: t.code, examId: t.examId }).ok, "started on another device");
  await page.goto(srv.url + "?code=" + encodeURIComponent(t.code) + "#exam");
  await page.waitForFunction(() => window.Exam && window.Exam._state().view === "list");
  await begin(page);
  await page.click("#exam-next");
  await page.click("#exam-submit");
  await page.waitForSelector("#confirm-dialog[open]");
  await page.click("#confirm-ok");
  await page.waitForFunction(() => window.Exam._state().view === "result");
  await page.click("#exam-back");
  await page.waitForFunction(() => window.Exam._state().view === "account");
  await fillAccount(page);
  await page.waitForFunction(() => window.Exam._state().view === "list");
  eq(page.errors, []);
  await t.ctx.close();
});

check("session lobby: two courses, each with its exams under its name; starting one uses the session", async () => {
  const t = await newPage();
  const { page, s } = t;
  const c2 = s.call("saveCourse", { course: { nameTh: "หลักสูตรที่สอง", nameEn: "Second course", organiser: "สมาคมสมมุติ",
    startDate: "2026-12-11", endDate: "2026-12-15" } }, t.admin).data;
  const ex2 = s.call("saveExam", examData(c2.id, {}), t.admin).data;
  s.call("setExamState", { id: ex2.exam.id, state: "open" }, t.admin);
  s.call("addCandidates", { courseId: c2.id, rows: [{ name: "สมชาย ใจดี", email: "p0@example.com" }] }, t.admin);
  const tok = s.call("login", { email: "p0@example.com", password: "account pass 0" }).data.token;
  await page.addInitScript(tok => localStorage.setItem("tl.staffToken", JSON.stringify(tok)), tok);
  await page.goto(srv.url + "#exam/exams");
  await view(page, "dash");
  eq((await state(page)).tab, "exams");
  eq(await page.locator(".exam-group").count(), 2, "two courses");
  eq(await page.locator(".exam-card").count(), 2, "one exam each");
  assert((await page.locator(".exam-group").nth(1).textContent()).includes("หลักสูตรที่สอง"));
  await page.locator(".exam-group").nth(1).locator("[data-start]").click();
  if ((await state(page)).view === "notice") await page.click("#exam-begin");
  await view(page, "take");
  const att = s.g.ctx.table_("Attempts").rows();
  eq(att.length, 1);
  eq(att[0].examId, ex2.exam.id, "the second course's exam");
  eq(page.errors, []);
  await t.ctx.close();
});

check("the code page links to #login when nobody is signed in", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#exam");
  await t.page.waitForSelector("#exam-to-login");
  eq(await t.page.getAttribute("#exam-to-login", "href"), "#login");
  await t.ctx.close();
});

check("close browser + server", async () => { await browser.close(); await srv.close(); });

run("e2e/exam").then(f => process.exit(f ? 1 : 0));
