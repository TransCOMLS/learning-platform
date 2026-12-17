/* Browser tests of the certificate screens for staff (owner 2026-12-17, plan task 7) against the mocked backend: exam settings
   (certificate type), course page card (validity, template upload / remove, list, search, cancel, remove name), report tab
   (announce official results: summary → confirm → done; re-sync banner after a change), a proctor sees no manager controls.
   Made-up people only. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach } = require("../lib/exam-backend");

const SHOTS = path.join(__dirname, "..", "screenshots");
const OWNER = "owner@example.com";
const FAKE_PDF = Buffer.from("%PDF-1.4\n% stand-in template for tests\n%%EOF\n");
let srv, browser;

function exam(courseId) {
  return { exam: { courseId, kind: "post", titleTh: "ทดสอบหลังอบรม", titleEn: "Post-test", minutes: 20, passRule: { type: "score", value: 1 },
    showScore: true, showAnswers: false, shuffleQuestions: false, shuffleOptions: false },
    sections: [{ id: "s1", order: 1, titleTh: "ส่วนเดียว", titleEn: "Only part" }],
    questions: [{ id: "q1", sectionId: "s1", order: 1, type: "choice", textTh: "หนึ่ง", textEn: "One", points: 1,
      options: [{ id: "a", th: "ก", en: "A" }, { id: "b", th: "ข", en: "B" }], key: "a" }] };
}

/* a course, a post-test (certificate: whole exam) and two made-up examinees who both sat it (one right, one wrong) */
async function newPage(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.width || 1366, height: 900 }, colorScheme: o.scheme || "light",
    serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  const s = await attach(ctx);
  s.g.ctx.setup();
  const admin = s.signIn(OWNER);
  const course = s.call("saveCourse", { course: { nameTh: "หลักสูตรผู้ตัดสินสมมุติ", nameEn: "Made-up Officials Course", organiser: "สมาคมสมมุติ",
    startDate: "2026-12-11", endDate: "2026-12-15" } }, admin).data;
  const post = s.call("saveExam", exam(course.id), admin).data;
  s.call("examSettings", { id: post.exam.id, certMode: "whole" }, admin);
  s.call("addCandidates", { courseId: course.id, rows: [
    { name: "นางสาว กนกพร สมมุติ", email: "kanok@example.com", org: "สโมสรสมมุติ" },
    { name: "นาย ธนา ตัวอย่าง", email: "thana@example.com", org: "สโมสรสมมุติ" }] }, admin);
  const cands = s.call("candidates", { courseId: course.id }, admin).data;
  s.call("sendCodes", { courseId: course.id, ids: cands.map(c => c.id) }, admin);
  s.call("setExamState", { id: post.exam.id, state: "open" }, admin);
  ["kanok@example.com", "thana@example.com"].forEach((email, i) => {
    const code = /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(s.g.mails.filter(m => m.to === email).pop().body)[1];
    const a = s.call("start", { code, examId: post.exam.id }).data.attempt;
    s.call("save", { code, attemptId: a.id, answers: { [post.questions[0].id]: i ? "b" : "a" } });
    s.call("submit", { code, attemptId: a.id });
  });
  if (o.proctor) s.call("saveCourseMember", { courseId: course.id, email: o.proctor, name: "ผู้คุมสอบสมมุติ", role: "proctor" }, admin);
  const token = o.proctor ? s.signIn(o.proctor) : admin;
  await ctx.addInitScript(tok => { try { localStorage.setItem("tl.staffToken", JSON.stringify(tok)); } catch (e) { /* blocked */ } }, token);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  return { ctx, s, page, admin, course, post };
}
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
async function confirmOk(page) { await page.waitForSelector("#confirm-dialog[open]"); await page.click("#confirm-ok"); }

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

check("exam settings: certificate type saved; 'by part' needs two parts", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#staff/exam/" + t.post.exam.id + "/settings");
  await t.page.waitForSelector("#set-certMode");
  eq(await t.page.inputValue("#set-certMode"), "whole");
  eq(await t.page.$eval('#set-certMode option[value="parts"]', o => o.disabled), true, "one part only");
  await t.page.selectOption("#set-certMode", "none");
  await t.page.click("#set-save");
  await t.page.waitForFunction(() => !document.querySelector("#set-save[aria-busy]"));
  await t.page.waitForTimeout(100);
  eq(t.s.call("exam", { id: t.post.exam.id }, t.admin).data.exam.certMode, "none");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("course page: validity saved, template uploaded, announce blocked without it, then issued from the report tab", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#staff/course/" + t.course.id);
  await t.page.waitForSelector("#course-certs #cert-years");
  assert(/ยังไม่มีแบบ/.test(await t.page.textContent("#cert-tpl-status")));
  await t.page.selectOption("#cert-years", "2");
  await t.page.click("#cert-years-save");
  await t.page.waitForFunction(() => !document.querySelector("#cert-years-save[aria-busy]"));
  await t.page.waitForTimeout(100);
  eq(t.s.call("courses", {}, t.admin).data[0].certYears, 2);
  // the report tab refuses to announce without a template
  await t.page.goto(srv.url + "#staff/exam/" + t.post.exam.id + "/report");
  await t.page.click("#ann-check");
  await t.page.waitForSelector("#ann-summary");
  assert(/ออกใหม่ 1/.test(await t.page.textContent("#ann-summary")), await t.page.textContent("#ann-summary"));
  assert(/แบบใบประกาศ/.test(await t.page.textContent("#ann-blocked")));
  eq(await t.page.locator("#ann-go").count(), 0);
  // upload a template on the course page
  await t.page.goto(srv.url + "#staff/course/" + t.course.id);
  await t.page.waitForSelector("#cert-tpl-file");
  await t.page.setInputFiles("#cert-tpl-file", { name: "template.pdf", mimeType: "application/pdf", buffer: FAKE_PDF });
  await t.page.click("#cert-tpl-upload");
  await t.page.waitForFunction(() => /มีแบบใบประกาศแล้ว/.test((document.querySelector("#cert-tpl-status") || {}).textContent || ""));
  assert(await t.page.isVisible("#cert-tpl-remove"));
  assert(/ยังไม่มีใบประกาศ/.test(await t.page.textContent("#cert-none")));
  // announce: summary → confirm → done; mails to both examinees, one certificate
  await t.page.goto(srv.url + "#staff/exam/" + t.post.exam.id + "/report");
  await t.page.click("#ann-check");
  await t.page.waitForSelector("#ann-go");
  assert(/ผ่าน 1 · ไม่ผ่าน 1/.test(await t.page.textContent("#ann-summary")));
  const before = t.s.g.mails.length;
  await t.page.click("#ann-go");
  await confirmOk(t.page);
  await t.page.waitForSelector("#ann-result");
  assert(/ออกใบประกาศ 1/.test(await t.page.textContent("#ann-result")), await t.page.textContent("#ann-result"));
  eq(t.s.g.mails.length - before, 2, "one mail to each examinee");
  await t.page.reload();
  await t.page.waitForSelector("#ann-done");
  eq(await t.page.locator("#cert-resync").count(), 0);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("list: search, cancel with a reason, remove a name; removing a template in use is refused", async () => {
  const t = await newPage();
  t.s.call("certTemplate", { courseId: t.course.id, base64: FAKE_PDF.toString("base64") }, t.admin);
  t.s.call("announce", { examId: t.post.exam.id, go: true }, t.admin);
  await t.page.goto(srv.url + "#staff/course/" + t.course.id);
  await t.page.waitForSelector("#cert-search");
  assert(/\(1\)/.test(await t.page.textContent(".staff-cert-list h4")));
  await t.page.fill("#cert-search", "nobody");
  await t.page.waitForSelector(".staff-cert-rows .staff-empty");
  await t.page.fill("#cert-search", "kanok");
  await t.page.waitForSelector(".staff-cert-rows [data-revoke]");
  // a template a valid certificate still needs cannot be removed
  await t.page.click("#cert-tpl-remove");
  await confirmOk(t.page);
  await t.page.waitForSelector("#course-certs .staff-error");
  assert(/ยังมีใบประกาศ/.test(await t.page.textContent("#course-certs .staff-error")));
  // remove the name (admin)
  await t.page.click("[data-remove-name]");
  await confirmOk(t.page);
  await t.page.waitForFunction(() => /ลบชื่อแล้ว/.test(document.querySelector(".staff-cert-rows").textContent));
  // cancel with a reason (the reason is required)
  await t.page.click("[data-revoke]");
  await t.page.click("#cert-revoke-go");
  await t.page.waitForSelector("#course-certs .staff-error");
  await t.page.fill("#cert-reason", "ข้อมูลผิด");
  await t.page.click("#cert-revoke-go");
  await t.page.waitForFunction(() => /ยกเลิกแล้ว/.test(document.querySelector(".staff-cert-rows").textContent));
  const c = t.s.call("certList", { courseId: t.course.id }, t.admin).data[0];
  eq([c.state, c.reason, c.nameRemoved], ["revoked", "ข้อมูลผิด", true]);
  // now nothing can be downloaded: the template may go
  await t.page.click("#cert-tpl-remove");
  await confirmOk(t.page);
  await t.page.waitForFunction(() => /ยังไม่มีแบบ/.test(document.querySelector("#cert-tpl-status").textContent));
  assert(await noOverflow(t.page));
  await t.page.screenshot({ path: path.join(SHOTS, "staff-certs-1366-light.png"), fullPage: true });
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("report tab: re-sync banner after a change, then certificates brought in line", async () => {
  const t = await newPage();
  t.s.call("certTemplate", { courseId: t.course.id, base64: FAKE_PDF.toString("base64") }, t.admin);
  t.s.call("announce", { examId: t.post.exam.id, go: true }, t.admin);
  t.s.call("examSettings", { id: t.post.exam.id, passRule: { type: "none" } }, t.admin); // no pass mark: nobody "passes" any more
  await t.page.goto(srv.url + "#staff/exam/" + t.post.exam.id + "/report");
  await t.page.waitForSelector("#cert-resync");
  assert(/1 ใบ/.test(await t.page.textContent("#cert-resync")));
  await t.page.click("#ann-check");
  await t.page.waitForSelector("#ann-go");
  assert(/ยกเลิก 1/.test(await t.page.textContent("#ann-summary")));
  await t.page.click("#ann-go");
  await confirmOk(t.page);
  await t.page.waitForSelector("#ann-result");
  eq(t.s.call("certList", { courseId: t.course.id }, t.admin).data[0].state, "revoked");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("a proctor sees the list but no validity, template, cancel or announce controls", async () => {
  const t = await newPage({ proctor: "proctor@example.com" });
  t.s.call("certTemplate", { courseId: t.course.id, base64: FAKE_PDF.toString("base64") }, t.admin);
  t.s.call("announce", { examId: t.post.exam.id, go: true }, t.admin);
  await t.page.goto(srv.url + "#staff/course/" + t.course.id);
  await t.page.waitForSelector("#cert-search");
  eq(await t.page.locator("#cert-years, #cert-tpl-file, [data-revoke], [data-remove-name]").count(), 0);
  assert(/มีแบบใบประกาศแล้ว/.test(await t.page.textContent(".staff-cert-settings")));
  await t.page.goto(srv.url + "#staff/exam/" + t.post.exam.id + "/report");
  await t.page.waitForSelector("#report-summary");
  eq(await t.page.locator("#cert-announce").count(), 0);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("phone 390 and 320 dark: course card and report card fit the screen", async () => {
  for (const w of [390, 320]) {
    const t = await newPage({ width: w, scheme: "dark" });
    t.s.call("certTemplate", { courseId: t.course.id, base64: FAKE_PDF.toString("base64") }, t.admin);
    t.s.call("announce", { examId: t.post.exam.id, go: true }, t.admin);
    await t.page.goto(srv.url + "#staff/course/" + t.course.id);
    await t.page.waitForSelector("#cert-search");
    assert(await noOverflow(t.page), "course page " + w);
    await t.page.screenshot({ path: path.join(SHOTS, `staff-certs-${w}-dark.png`), fullPage: true });
    await t.page.goto(srv.url + "#staff/exam/" + t.post.exam.id + "/report");
    await t.page.waitForSelector("#ann-done");
    assert(await noOverflow(t.page), "report " + w);
    eq(t.page.errors, []);
    await t.ctx.close();
  }
});

/* a real one-page A4-landscape PDF (pdf.js has to draw it) */
async function realPdf() {
  const P = require("../../js/vendor/pdf-lib.min.js");
  const d = await P.PDFDocument.create();
  const p = d.addPage([842.25, 595.5]);
  p.drawRectangle({ x: 20, y: 20, width: 802, height: 555, borderColor: P.rgb(0.1, 0.3, 0.6), borderWidth: 4 });
  return Buffer.from(await d.save()).toString("base64");
}

check("layout editor (owner 2026-12-17): open, drag, arrow keys, size / colour / align, save, reset → defaults, close asks first", async () => {
  const t = await newPage();
  t.s.call("certTemplate", { courseId: t.course.id, base64: await realPdf() }, t.admin);
  await t.page.goto(srv.url + "#staff/course/" + t.course.id);
  await t.page.waitForSelector("#cert-layout-btn");
  assert(/ค่าเริ่มต้น/.test(await t.page.textContent(".staff-cert-tpl")), "default layout status");
  await t.page.click("#cert-layout-btn");
  await t.page.waitForSelector("#cl-dialog[open] .cl-tpl");
  await t.page.waitForSelector("#cl-box-name");
  eq(await t.page.locator("#cl-box-name, #cl-box-exam, #cl-box-qr, #cl-box-foot").count(), 4);
  eq(await t.page.getAttribute("#cl-item-name", "aria-pressed"), "true");
  eq(await t.page.inputValue("#cl-y"), "290");
  // drag the name 60 px down and 200 px right: centred text snaps only near the middle, so it moves
  const b = await t.page.locator("#cl-box-name").boundingBox();
  await t.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await t.page.mouse.down();
  await t.page.mouse.move(b.x + b.width / 2 + 200, b.y + b.height / 2 + 60, { steps: 5 });
  await t.page.mouse.up();
  const y1 = Number(await t.page.inputValue("#cl-y")), x1 = Number(await t.page.inputValue("#cl-x"));
  assert(y1 < 290, "dragged down: " + y1);
  assert(x1 > 421.125 + 20, "dragged right: " + x1);
  // small drag back near the middle snaps to the centre line
  await t.page.fill("#cl-x", "425"); await t.page.press("#cl-x", "Tab");
  eq(Number(await t.page.inputValue("#cl-x")), 425);
  await t.page.focus("#cl-box-name");
  await t.page.keyboard.press("ArrowUp");
  await t.page.keyboard.press("Shift+ArrowLeft");
  eq(Number(await t.page.inputValue("#cl-y")), y1 + 1);
  eq(Number(await t.page.inputValue("#cl-x")), 415);
  assert(await t.page.isVisible("#cl-dirty"), "unsaved note");
  // QR: size + colour
  await t.page.click("#cl-item-qr");
  await t.page.fill("#cl-size-n", "80"); await t.page.press("#cl-size-n", "Tab");
  await t.page.click("#cl-color-1");
  eq(await t.page.getAttribute("#cl-color-1", "aria-pressed"), "true");
  eq(await t.page.locator("#cl-align-left").count(), 0, "no align for the QR");
  // footer: align left
  await t.page.click("#cl-item-foot");
  await t.page.click("#cl-align-left");
  eq(await t.page.getAttribute("#cl-align-left", "aria-pressed"), "true");
  // undo the align change
  await t.page.click("#cl-undo");
  eq(await t.page.getAttribute("#cl-align-center", "aria-pressed"), "true");
  await t.page.click("#cl-align-left");
  await t.page.click("#cl-save");
  await t.page.waitForFunction(() => /บันทึก/.test(document.getElementById("cl-msg").textContent));
  const saved = t.s.call("courses", {}, t.admin).data.find(c => c.id === t.course.id).certLayout;
  eq(saved.name.x, 415); eq(saved.name.y, y1 + 1);
  eq(saved.qr.size, 80); eq(saved.qr.color, "#01417b");
  eq(saved.foot.align, "left");
  assert(!(await t.page.isVisible("#cl-dirty")), "saved → no unsaved note");
  await t.page.screenshot({ path: path.join(SHOTS, "staff-certs-layout-1366.png") });
  // reset → save sends null
  await t.page.click("#cl-reset");
  await t.page.click("#cl-save");
  await t.page.waitForFunction(() => !document.querySelector("#cl-save[aria-busy]") && document.getElementById("cl-dirty").hidden);
  await t.page.waitForTimeout(100);
  eq(t.s.call("courses", {}, t.admin).data.find(c => c.id === t.course.id).certLayout, null);
  // a change, then close → asks; cancel keeps it open, OK closes
  await t.page.focus("#cl-box-exam");
  await t.page.keyboard.press("ArrowDown");
  await t.page.click("#cl-close");
  await t.page.waitForSelector("#confirm-dialog[open]");
  await t.page.click("#confirm-cancel");
  await t.page.waitForTimeout(300);
  assert(await t.page.isVisible("#cl-dialog"), "still open");
  await t.page.click("#cl-close");
  await confirmOk(t.page);
  await t.page.waitForSelector("#cl-dialog", { state: "detached" });
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("layout editor: preview downloads a PDF; a proctor sees no button; phone 390 / 320 dark fits", async () => {
  const t = await newPage();
  t.s.call("certTemplate", { courseId: t.course.id, base64: await realPdf() }, t.admin);
  await t.page.goto(srv.url + "#staff/course/" + t.course.id);
  await t.page.click("#cert-layout-btn");
  await t.page.waitForSelector("#cl-box-qr");
  const [dl] = await Promise.all([t.page.waitForEvent("download"), t.page.click("#cl-preview")]);
  eq(dl.suggestedFilename(), "certificate-preview.pdf");
  const pdf = fs.readFileSync(await dl.path());
  eq(pdf.slice(0, 5).toString(), "%PDF-");
  eq(t.page.errors, []);
  await t.ctx.close();

  const p = await newPage({ proctor: "proctor@example.com" });
  p.s.call("certTemplate", { courseId: p.course.id, base64: await realPdf() }, p.admin);
  p.s.call("announce", { examId: p.post.exam.id, go: true }, p.admin);
  await p.page.goto(srv.url + "#staff/course/" + p.course.id);
  await p.page.waitForSelector("#cert-search");
  eq(await p.page.locator("#cert-layout-btn").count(), 0);
  eq(p.s.call("certTemplateFile", { courseId: p.course.id }, p.s.signIn("proctor@example.com")).error, "forbidden");
  await p.ctx.close();

  for (const w of [390, 320]) {
    const m = await newPage({ width: w, scheme: "dark" });
    m.s.call("certTemplate", { courseId: m.course.id, base64: await realPdf() }, m.admin);
    await m.page.goto(srv.url + "#staff/course/" + m.course.id);
    await m.page.click("#cert-layout-btn");
    await m.page.waitForSelector("#cl-box-foot");
    assert(await m.page.evaluate(() => { const d = document.getElementById("cl-dialog"); return d.scrollWidth <= d.clientWidth + 1; }), "dialog fits " + w);
    assert(await noOverflow(m.page), "page " + w);
    const small = await m.page.$$eval("#cl-dialog button, #cl-dialog input[type=number]", els => els.filter(e => {
      const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44); }).map(e => e.id || e.textContent));
    eq(small, [], "taps ≥ 44 at " + w);
    await m.page.screenshot({ path: path.join(SHOTS, `staff-certs-layout-${w}-dark.png`), fullPage: true });
    eq(m.page.errors, []);
    await m.ctx.close();
  }
});

check("close browser + server", async () => { await browser.close(); await srv.close(); });

run("e2e/staff-certs").then(f => process.exit(f ? 1 : 0));
