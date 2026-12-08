/* Browser tests of the staff page #staff against the mocked backend: sign-in with the mailed code, courses,
   the exam editor (6 question types, picture upload, YouTube link, save + reload, preview), the open-exam key
   editor, settings (answers_locked), a proctor's view, copying an exam, and the layout in both themes. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach } = require("../lib/exam-backend");
const { examData } = require("../lib/exam-sample");

const SHOTS = path.join(__dirname, "../screenshots");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const OWNER = "owner@example.com";
let srv, browser;

/* A page with its own backend. o.as = email signed in already (token put in the Store before load). */
async function newPage(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.width || 1366, height: o.height || 900 }, colorScheme: o.scheme || "light",
    serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  await ctx.route(/^https:\/\/lh3\.googleusercontent\.com\//, r => r.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await ctx.route(/^https:\/\/www\.youtube-nocookie\.com\//, r => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>clip</title>" }));
  const s = await attach(ctx);
  s.g.ctx.setup();
  const admin = s.signIn(OWNER);
  const t = { ctx, s, admin };
  if (o.seed) o.seed(t);
  if (o.as) {
    const token = o.as === OWNER ? admin : s.signIn(o.as);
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
function course(t, name) {
  return t.s.call("saveCourse", { course: { nameTh: name || "หลักสูตรผู้ตัดสินว่ายน้ำลีลา", nameEn: "Artistic Swimming Judges", organiser: "สมาคมสมมุติ",
    startDate: "2026-12-11", endDate: "2026-12-15" } }, t.admin).data;
}
function exam(t, courseId, o = {}) {
  const r = t.s.call("saveExam", examData(courseId, o), t.admin);
  if (!r.ok) throw new Error("saveExam " + r.error);
  if (o.open) t.s.call("setExamState", { id: r.data.exam.id, state: "open" }, t.admin);
  return r.data;
}
const viewIs = (page, v) => page.waitForFunction(v => window.Staff && window.Staff._state().view === v, v);
const card = (page, i) => page.locator(".staff-q").nth(i);

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

check("owner signs in with the mailed code", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#staff");
  await t.page.waitForSelector("#staff-email");
  await t.page.fill("#staff-email", OWNER);
  await t.page.click("#staff-send");
  await t.page.waitForSelector("#staff-code");
  const mail = t.s.g.mails[t.s.g.mails.length - 1];
  eq(mail.to, OWNER);
  const code = /(\d{6})/.exec(mail.subject)[1];
  await t.page.fill("#staff-code", "000000");
  await t.page.click("#staff-verify");
  await t.page.waitForSelector(".staff-error");
  await t.page.fill("#staff-code", code);
  await t.page.click("#staff-verify");
  await viewIs(t.page, "courses");
  assert(await t.page.isVisible("#staff-new-course"), "admin can add a course");
  const tok = await t.page.evaluate(() => JSON.parse(localStorage.getItem("tl.staffToken")));
  assert(typeof tok === "string" && tok.length > 20, "token kept");
  await t.page.reload();
  await viewIs(t.page, "courses");
  await t.page.click("#staff-logout");
  await viewIs(t.page, "signin");
  eq(await t.page.evaluate(() => localStorage.getItem("tl.staffToken")), null);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("creates course → exam → 2 sections → 6 question types with picture upload and YouTube link → save → reload shows all", async () => {
  const t = await newPage({ as: OWNER });
  const { page } = t;
  await page.goto(srv.url + "#staff");
  await viewIs(page, "courses");
  await page.click("#staff-new-course");
  await page.fill("#course-nameTh", "หลักสูตรทดลอง");
  await page.fill("#course-nameEn", "Trial course");
  await page.fill("#course-start", "2026-12-11");
  await page.fill("#course-end", "2026-12-15");
  await page.click("#course-save");
  await viewIs(page, "course");
  await page.selectOption("#exam-new-kind", "pre");
  await page.fill("#exam-new-titleTh", "ทดสอบก่อนอบรม");
  await page.click("#exam-new-save");
  await viewIs(page, "exam");
  eq(await page.locator(".staff-section").count(), 1, "a new exam has one section");
  await page.click("#ed-add-section");
  eq(await page.locator(".staff-section").count(), 2);
  await page.locator(".staff-section").nth(0).locator("[data-f=titleTh]").fill("ส่วนที่ 1 กติกา");
  await page.locator(".staff-section").nth(1).locator("[data-f=titleTh]").fill("ส่วนที่ 2 ท่า");
  const add = async (si, type) => {
    await page.locator(".staff-section").nth(si).locator("[data-act=addQ]").click();
    const c = page.locator(".staff-section").nth(si).locator(".staff-q").last();
    await c.locator("[data-f=type]").selectOption(type);
    return page.locator(".staff-section").nth(si).locator(".staff-q").last();
  };
  let c = await add(0, "choice");
  await c.locator("[data-f=textTh]").fill("สระมาตรฐานลึกเท่าไร");
  await c.locator("[data-f=textEn]").fill("How deep is a standard pool?");
  await c.locator("[data-f=optTh]").nth(0).fill("3 เมตร");
  await c.locator("[data-f=optTh]").nth(1).fill("1 เมตร");
  await c.locator("[data-f=key][value=a]").check();
  await c.locator("[data-f=imageFile]").setInputFiles({ name: "pool.png", mimeType: "image/png", buffer: PNG });
  await c.locator("[data-f=image]").and(page.locator('[value^="https://lh3"]')).waitFor();
  assert(await c.locator(".staff-media-img img").count() === 1, "picture preview");
  c = await add(0, "truefalse");
  await c.locator("[data-f=textTh]").fill("ผู้ตัดสินมี 5 คน");
  await c.locator("[data-f=key][value=t]").check();
  c = await add(0, "multi");
  await c.locator("[data-f=textTh]").fill("ข้อใดเป็นท่าพื้นฐาน");
  await c.locator("[data-act=addOpt]").click();
  await c.locator("[data-f=optTh]").nth(0).fill("ท่าแบ็กเลย์เอาต์");
  await c.locator("[data-f=optTh]").nth(1).fill("ท่าวิ่ง");
  await c.locator("[data-f=optTh]").nth(2).fill("ท่าบัลเลต์เลก");
  await c.locator("[data-f=key][value=a]").check();
  await c.locator("[data-f=key][value=c]").check();
  await c.locator("[data-f=points]").fill("2");
  c = await add(1, "number");
  await c.locator("[data-f=textTh]").fill("คะแนนเต็มกี่คะแนน");
  await c.locator("[data-f=keyValue]").fill("10");
  await c.locator("[data-f=video]").fill("https://youtu.be/dQw4w9WgXcQ");
  await c.locator(".staff-video iframe").waitFor();
  assert((await c.locator(".staff-video iframe").getAttribute("src")).startsWith("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"), "clip preview");
  c = await add(1, "short");
  await c.locator("[data-f=textTh]").fill("ชื่อท่าในคลิป");
  await c.locator("[data-f=keyList]").fill("Barracuda\nบาราคูดา");
  c = await add(1, "written");
  await c.locator("[data-f=textTh]").fill("อธิบายการให้คะแนน");
  await c.locator("[data-f=guide]").fill("ต้องมี 3 ประเด็น");
  await c.locator("[data-f=points]").fill("5");
  assert(await page.isVisible("#staff-dirty"), "unsaved note");
  await page.click("#ed-save");
  await page.waitForSelector("#staff-dirty", { state: "hidden" });
  const examId = (await page.evaluate(() => window.Staff._state().param)).split("/")[0];
  const full = t.s.call("exam", { id: examId }, t.admin).data;
  eq(full.sections.map(x => x.titleTh), ["ส่วนที่ 1 กติกา", "ส่วนที่ 2 ท่า"]);
  eq(full.questions.map(q => q.type), ["choice", "truefalse", "multi", "number", "short", "written"]);
  assert(/^https:\/\/lh3\.googleusercontent\.com\/d\//.test(full.questions[0].media.image), "picture saved");
  eq(full.questions[0].key, "a");
  eq(full.questions[2].key, ["a", "c"]);
  eq(full.questions[3].key, { value: 10, tol: 0 });
  eq(full.questions[3].media.video, "dQw4w9WgXcQ");
  eq(full.questions[4].key, ["Barracuda", "บาราคูดา"]);
  eq(full.questions[5].guide, "ต้องมี 3 ประเด็น");
  await page.reload();
  await viewIs(page, "exam");
  eq(await page.locator(".staff-q").count(), 6);
  eq(await card(page, 0).locator("[data-f=textTh]").inputValue(), "สระมาตรฐานลึกเท่าไร");
  eq(await card(page, 4).locator("[data-f=keyList]").inputValue(), "Barracuda\nบาราคูดา");
  assert(await card(page, 2).locator("[data-f=key][value=c]").isChecked(), "multi key back");
  await page.click("#ed-preview");
  await page.waitForSelector("#staff-preview .exam-q");
  eq(await page.locator("#staff-preview .exam-q").count(), 6);
  eq(page.errors, []);
  await t.ctx.close();
});

check("a question with no right answer picked is refused with its number", async () => {
  let ex;
  const t = await newPage({ as: OWNER, seed: t => { ex = exam(t, course(t).id); } });
  await t.page.goto(srv.url + "#staff/exam/" + ex.exam.id);
  await viewIs(t.page, "exam");
  await t.page.locator(".staff-section").nth(0).locator("[data-act=addQ]").click();
  await card(t.page, 3).locator("[data-f=textTh]").fill("ไม่มีเฉลย");
  await t.page.click("#ed-save");
  await t.page.waitForSelector(".staff-error");
  assert(/ข้อ 4/.test(await t.page.textContent(".staff-error")), await t.page.textContent(".staff-error"));
  assert(await t.page.isVisible("#staff-dirty"), "still unsaved");
  await t.ctx.close();
});

check("open exam blocks structure edits and allows key change with recalculation notice", async () => {
  let ex;
  const t = await newPage({ as: OWNER, seed: t => { ex = exam(t, course(t).id, { open: true }); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/exam/" + ex.exam.id);
  await viewIs(page, "exam");
  eq(await page.locator("#ed-add-section, [data-act=addQ], [data-act=removeQ], [data-f=textTh]").count(), 0, "no structure edits");
  assert(await page.isVisible(".staff-locked"), "locked note");
  await card(page, 0).locator("[data-f=key][value=b]").check();
  await card(page, 0).locator("[data-f=points]").fill("3");
  await page.click("#keys-save");
  await page.waitForSelector("#confirm-dialog[open]");
  assert(/คำนวณคะแนนใหม่/.test(await page.textContent("#confirm-text")), "recalculation notice");
  await page.click("#confirm-ok");
  await page.waitForFunction(() => !document.querySelector("#keys-save[disabled]"));
  await page.waitForFunction(id => true, ex.exam.id);
  await page.waitForTimeout(300);
  const q1 = t.s.call("exam", { id: ex.exam.id }, t.admin).data.questions[0];
  eq(q1.key, "b"); eq(q1.points, 3);
  eq(page.errors, []);
  await t.ctx.close();
});

check("answers_locked message", async () => {
  let pre;
  const t = await newPage({ as: OWNER, seed: t => { const c = course(t); pre = exam(t, c.id, { open: true }); exam(t, c.id, { kind: "post" }); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/exam/" + pre.exam.id + "/settings");
  await viewIs(page, "exam");
  await page.waitForSelector("#set-minutes");
  eq(await page.inputValue("#set-minutes"), "30");
  await page.check("#set-showAnswers");
  await page.click("#set-save");
  await page.waitForSelector(".staff-error");
  assert(/หลังอบรม/.test(await page.textContent(".staff-error")), await page.textContent(".staff-error"));
  await page.uncheck("#set-showAnswers");
  await page.fill("#set-minutes", "45");
  await page.selectOption("#set-passType", "score");
  await page.fill("#set-passValue", "8");
  await page.click("#set-save");
  await page.waitForFunction(() => !document.querySelector(".staff-error"));
  await page.waitForTimeout(300);
  const e = t.s.call("exam", { id: pre.exam.id }, t.admin).data.exam;
  eq(e.minutes, 45); eq(e.passRule, { type: "score", value: 8 });
  await page.click("#set-state");
  await page.waitForSelector("#confirm-dialog[open]");
  await page.click("#confirm-ok");
  await page.waitForFunction(() => /ปิดแล้ว/.test((document.querySelector(".staff-exam-head .exam-st") || {}).textContent || ""));
  eq(t.s.call("exam", { id: pre.exam.id }, t.admin).data.exam.state, "closed");
  eq(page.errors, []);
  await t.ctx.close();
});

check("proctor sees only own course; the staff list is for admins", async () => {
  let c1;
  const t = await newPage({ as: "p1@example.com", seed: t => {
    c1 = course(t, "หลักสูตรหนึ่ง"); course(t, "หลักสูตรสอง");
    t.s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: [c1.id] }, t.admin);
  } });
  const { page } = t;
  await page.goto(srv.url + "#staff");
  await viewIs(page, "courses");
  eq(await page.locator(".staff-course").count(), 1);
  assert((await page.textContent(".staff-course")).includes("หลักสูตรหนึ่ง"));
  eq(await page.locator("#staff-new-course, #staff-people-link").count(), 0);
  await page.goto(srv.url + "#staff/staff");
  await page.waitForSelector(".staff-error");
  await t.ctx.close();
});

check("admin adds and removes a proctor", async () => {
  let c1;
  const t = await newPage({ as: OWNER, seed: t => { c1 = course(t); } });
  const { page } = t;
  await page.goto(srv.url + "#staff");
  await viewIs(page, "courses");
  await page.click("#staff-people-link");
  await viewIs(page, "staff");
  await page.fill("#st-email", "p2@example.com");
  await page.check(`#st-course-${c1.id}`);
  await page.click("#st-save");
  await page.waitForSelector('[data-email="p2@example.com"]');
  eq(t.s.g.ctx.staffOf_("p2@example.com").courses, [c1.id]);
  await page.click('[data-email="p2@example.com"] [data-act=remove]');
  await page.waitForSelector("#confirm-dialog[open]");
  await page.click("#confirm-ok");
  await page.waitForSelector('[data-email="p2@example.com"]', { state: "detached" });
  eq(t.s.g.ctx.staffOf_("p2@example.com"), null);
  await t.ctx.close();
});

check("copy exam to post", async () => {
  let c, ex;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); ex = exam(t, c.id); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/course/" + c.id);
  await viewIs(page, "course");
  await page.click(`[data-copy="${ex.exam.id}"]`);
  await page.selectOption("#copy-kind", "post");
  await page.click("#copy-go");
  await page.waitForFunction(id => window.Staff._state().view === "exam" && window.Staff._state().param.indexOf(id) < 0, ex.exam.id);
  const all = t.s.g.ctx.table_("Exams").rows();
  eq(all.length, 2);
  const copy = all.find(e => e.id !== ex.exam.id);
  eq(copy.kind, "post"); eq(copy.copiedFrom, ex.exam.id);
  eq(await page.locator(".staff-q").count(), 6);
  await t.ctx.close();
});

async function layout(page, label) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(over <= 0, `${label}: horizontal overflow ${over}px`);
  const small = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll("#page-staff a, #page-staff button, #page-staff select, #page-staff .choice, #page-staff input:not([type=radio]):not([type=checkbox]):not([type=file]), #page-staff textarea").forEach(el => {
      if (el.closest("[hidden]")) return;
      const b = el.getBoundingClientRect();
      if (b.width === 0 && b.height === 0) return;
      if (b.height < 44 || b.width < 44) bad.push((el.textContent || el.getAttribute("aria-label") || el.id || el.className).trim().slice(0, 30) + " " + Math.round(b.width) + "x" + Math.round(b.height));
    });
    return bad;
  });
  eq(small, [], `${label}: small tap targets`);
}

for (const width of [1366, 390, 320]) {
  for (const scheme of ["light", "dark"]) {
    check(`${width}px ${scheme}: sign-in, courses, course, editor, keys, settings, staff fit; taps ≥ 44; no errors`, async () => {
      let c, draft, open;
      const t = await newPage({ width, scheme, seed: t => { c = course(t); draft = exam(t, c.id); open = exam(t, c.id, { open: true, kind: "post" }); } });
      const { page } = t;
      const shot = name => page.screenshot({ path: path.join(SHOTS, `staff-${width}-${scheme}-${name}.png`), fullPage: true });
      await page.goto(srv.url + "#staff");
      await page.waitForSelector("#staff-email");
      await layout(page, "signin"); await shot("signin");
      await page.evaluate(tok => localStorage.setItem("tl.staffToken", JSON.stringify(tok)), t.admin);
      await page.reload();
      await viewIs(page, "courses");
      await layout(page, "courses"); await shot("courses");
      await page.goto(srv.url + "#staff/course/" + c.id);
      await viewIs(page, "course");
      await layout(page, "course"); await shot("course");
      await page.goto(srv.url + "#staff/exam/" + draft.exam.id);
      await viewIs(page, "exam");
      await page.waitForSelector(".staff-q");
      await layout(page, "editor"); await shot("editor");
      await page.goto(srv.url + "#staff/exam/" + open.exam.id);
      await viewIs(page, "exam");
      await page.waitForSelector("#keys-save");
      await layout(page, "keys"); await shot("keys");
      await page.goto(srv.url + "#staff/exam/" + draft.exam.id + "/settings");
      await page.waitForSelector("#set-minutes");
      await layout(page, "settings"); await shot("settings");
      await page.goto(srv.url + "#staff/staff");
      await viewIs(page, "staff");
      await layout(page, "staff"); await shot("staff");
      eq(page.errors, [], "console/page errors");
      await t.ctx.close();
    });
  }
}

check("close browser + server", async () => { await browser.close(); await srv.close(); });

run("e2e/staff").then(f => process.exit(f ? 1 : 0));
