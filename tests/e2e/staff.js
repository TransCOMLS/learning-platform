/* Browser tests of the staff page #staff against the mocked backend: sign-in with the mailed code, courses,
   the exam editor (6 question types, picture upload, YouTube link, save + reload, preview), the open-exam key
   editor, settings (answers_locked), a proctor's view, copying an exam, candidates (paste, codes, resend, extra time), grading, and the layout in both themes. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach } = require("../lib/exam-backend");
const { examData } = require("../lib/exam-sample");

const SHOTS = path.join(__dirname, "../screenshots");
const FIX = f => path.resolve(__dirname, "..", "fixtures", f);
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
  browser = await chromium.launch({ env: Object.assign({}, process.env, { LANG: "C.UTF-8" }) }); // UTF-8 locale keeps Thai download names
  fs.mkdirSync(SHOTS, { recursive: true });
});

check("owner signs in on #login with the mailed code, sets a password there, returns to #staff, then changes it here", async () => {
  const t = await newPage();
  await t.page.goto(srv.url + "#staff/staff");
  await t.page.waitForFunction(() => location.hash === "#login");
  await t.page.click("#login-new");
  await t.page.fill("#login-email", OWNER);
  await t.page.click("#login-send");
  await t.page.waitForSelector("#login-code");
  const mail = t.s.g.mails[t.s.g.mails.length - 1];
  eq(mail.to, OWNER);
  const code = /(\d{6})/.exec(mail.subject)[1];
  await t.page.fill("#login-code", "000000");
  await t.page.click("#login-verify");
  await t.page.waitForSelector(".login-error");
  await t.page.fill("#login-code", code);
  await t.page.click("#login-verify");
  await t.page.fill("#acct-name", "เจ้าของ ทดสอบ");
  await t.page.fill("#acct-pw", "correct horse 1");
  await t.page.fill("#acct-pw2", "correct horse 1");
  await t.page.click("#acct-save");
  await viewIs(t.page, "staff");
  eq(await t.page.evaluate(() => location.hash), "#staff/staff", "back to the page that sent them");
  eq(await t.page.textContent("#staff-pw-link"), "เปลี่ยนรหัสผ่าน");
  const tok = await t.page.evaluate(() => JSON.parse(localStorage.getItem("tl.staffToken")));
  assert(typeof tok === "string" && tok.length > 20, "token kept");
  await t.page.goto(srv.url + "#staff");
  await viewIs(t.page, "courses");
  await t.page.locator("#staff-new-course").waitFor();
  assert(await t.page.isVisible("#staff-new-course"), "admin can add a course");
  eq(await t.page.textContent("#page-staff > h1"), "แดชบอร์ดผู้ดูแลระบบ", "page title names the role");
  assert(/แดชบอร์ดผู้ดูแลระบบ/.test(await t.page.title()), "tab title too");
  await t.page.click("#lang-btn");
  eq(await t.page.textContent("#page-staff > h1"), "Administrator Dashboard");
  await t.page.click("#lang-btn");
  await t.page.reload();
  await viewIs(t.page, "courses");
  // change it: the current password is asked
  await t.page.click("#staff-pw-link");
  await viewIs(t.page, "password");
  assert(await t.page.isVisible("#pw-current"), "current password asked");
  await t.page.fill("#pw-current", "correct horse 1");
  await t.page.fill("#pw-new", "correct horse 2");
  await t.page.fill("#pw-confirm", "correct horse 3");
  await t.page.click("#pw-save");
  assert(/ไม่ตรงกัน/.test(await t.page.textContent(".staff-error")), "mismatch shown");
  await t.page.fill("#pw-confirm", "correct horse 2");
  await t.page.click("#pw-save");
  await viewIs(t.page, "courses");
  await t.page.click("#staff-logout");
  await t.page.waitForSelector("#login-password");
  eq(await t.page.evaluate(() => localStorage.getItem("tl.staffToken")), null);
  const mails = t.s.g.mails.length;
  await t.page.fill("#login-email", OWNER);
  await t.page.fill("#login-password", "correct horse 2");
  await t.page.click("#login-go");
  await viewIs(t.page, "courses");
  eq(t.s.g.mails.length, mails, "password sign-in sends no mail");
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
  const split = await page.evaluate(() => {
    const blockEn = document.querySelector("#staff-preview .bi-block > .l-en");
    const inlineEn = document.querySelector("#staff-preview .bi:not(.bi-block) > .l-en");
    const fs = document.querySelector("#staff-preview .exam-q"), lg = fs && fs.querySelector(".exam-q-legend");
    const inside = !!(fs && lg) && lg.getBoundingClientRect().top >= fs.getBoundingClientRect().top + 8;
    return { inside, block: blockEn && getComputedStyle(blockEn).display,
      sep: inlineEn ? getComputedStyle(inlineEn, "::before").content : "none" };
  });
  eq(split.block, "block", "preview: English question text on its own line");
  eq(split.sep, '" / "', "preview: short labels show Thai / English");
  eq(split.inside, true, "preview: question title sits inside the card, not on its border");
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
  eq(await page.locator("#ed-add-section, [data-act=addQ], [data-act=removeQ], [data-f=textTh], #import-open").count(), 0, "no structure edits, no import");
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

function signUp(t, email, name) {
  t.s.call("requestCode", { email });
  const v = t.s.call("verifyCode", { email, code: t.s.g.lastCode() }).data;
  t.s.g.tick(61000);
  const r = t.s.call("setupAccount", { name, org: "ที่ทำงานสมมุติ", password: "sign up pass 1" }, v.token);
  if (!r.ok) throw new Error("setupAccount " + r.error);
}
check("pending sign-ups: listed for the admin, made proctor from the list, or removed", async () => {
  let c1;
  const t = await newPage({ as: OWNER, seed: t => { c1 = course(t); signUp(t, "new1@example.com", "คนใหม่ หนึ่ง"); signUp(t, "new2@example.com", "คนใหม่ สอง"); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/staff");
  await viewIs(page, "staff");
  await page.waitForSelector(".staff-pending");
  assert((await page.textContent(".staff-pending h3")).includes("(2)"), "count in the heading");
  eq(await page.locator(".staff-pending [data-pending]").count(), 2);
  await page.click('[data-pending="new1@example.com"] [data-act="make-proctor"]');
  eq(await page.inputValue("#st-email"), "new1@example.com", "form filled");
  eq(await page.inputValue("#st-name"), "คนใหม่ หนึ่ง");
  eq(await page.inputValue("#st-role"), "proctor");
  await page.check(`#st-course-${c1.id}`);
  await page.click("#st-save");
  await page.waitForSelector('[data-email="new1@example.com"]');
  eq(await page.locator(".staff-pending [data-pending]").count(), 1);
  await page.click('[data-pending="new2@example.com"] [data-act="remove-account"]');
  await page.click("#confirm-ok");
  await page.waitForFunction(() => !document.querySelector(".staff-pending"));
  eq(t.s.g.ctx.table_("Accounts").get("new2@example.com"), null, "account removed");
  eq(page.errors, []);
  await t.ctx.close();
});

check("a proctor who is also an examinee gets a link to their exams", async () => {
  let c1, e1;
  const t = await newPage({ seed: t => {
    c1 = course(t); e1 = exam(t, c1.id, { open: true });
    t.s.call("addCandidates", { courseId: c1.id, rows: [{ name: "ผู้คุม สอบด้วย", email: "both@example.com" }] }, t.admin);
    t.s.call("saveStaff", { email: "both@example.com", role: "proctor", courses: [c1.id] }, t.admin);
  } });
  const tok = t.s.signIn("both@example.com");
  await t.ctx.addInitScript(tok => localStorage.setItem("tl.staffToken", JSON.stringify(tok)), tok);
  await t.page.goto(srv.url + "#staff");
  await viewIs(t.page, "courses");
  eq(await t.page.getAttribute("#staff-to-exam", "href"), "#exam");
  await t.page.click("#staff-to-exam");
  // signed in by an emailed code, no password yet: the exam page asks for one first, then lists the course
  await t.page.waitForFunction(() => window.Exam && window.Exam._state().view === "account");
  await t.page.fill("#acct-pw", "both pass 123"); await t.page.fill("#acct-pw2", "both pass 123"); await t.page.click("#acct-save");
  await t.page.waitForFunction(() => window.Exam._state().view === "dash");
  eq(await t.page.getAttribute("#xd-to-staff", "href"), "#staff", "a way back to the staff dashboard");
  await t.page.click("#xd-exams");
  await t.page.waitForFunction(() => window.Exam._state().tab === "exams");
  eq(await t.page.locator(".exam-card").count(), 1);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("adding a proctor emails the invite (ticked by default); untick = no mail; the list shows it and can send again", async () => {
  let c1;
  const t = await newPage({ as: OWNER, seed: t => { c1 = course(t); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/staff");
  await viewIs(page, "staff");
  eq(await page.isChecked("#st-invite"), true, "invite ticked by default");
  await page.fill("#st-email", "inv1@example.com");
  await page.check(`#st-course-${c1.id}`);
  let n = t.s.g.mails.length;
  await page.click("#st-save");
  await page.waitForSelector('[data-email="inv1@example.com"]');
  eq(t.s.g.mails.length, n + 1, "one invite");
  eq(t.s.g.mails[n].to, "inv1@example.com");
  const word = await page.evaluate(() => App.t("staff.invited", { date: "" }).trim());
  assert((await page.textContent('[data-email="inv1@example.com"] .staff-person-lines')).includes(word), "list says invited");
  await page.fill("#st-email", "inv2@example.com");
  await page.uncheck("#st-invite");
  n = t.s.g.mails.length;
  await page.click("#st-save");
  await page.waitForSelector('[data-email="inv2@example.com"]');
  eq(t.s.g.mails.length, n, "no mail when unticked");
  await page.click('[data-email="inv2@example.com"] [data-act="invite"]');
  const sent = await page.evaluate(() => App.t("staff.inviteSent", { email: "inv2@example.com" }));
  await page.waitForFunction(k => document.body.textContent.includes(k), sent);
  eq(t.s.g.mails.length, n + 1, "sent from the list");
  eq(t.s.g.mails[n].to, "inv2@example.com");
  eq(t.s.g.ctx.staffOf_("inv2@example.com").courses, [], "role and courses unchanged by sending");
  eq(page.errors, []);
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

/* ---- candidates tab (#staff/exam/<id>/people) ---- */
const CODE_RE = /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/;
const codeFor = (t, email) => CODE_RE.exec(t.s.g.mails.filter(m => m.to === email).pop().body)[1];
async function peopleTab(t, examId) {
  await t.page.goto(srv.url + "#staff/exam/" + examId + "/people");
  await t.page.waitForSelector("#cand-paste");
}
async function examinee(t, code) {
  const p = await t.ctx.newPage();
  await p.goto(srv.url + "?code=" + encodeURIComponent(code) + "#exam");
  await p.waitForFunction(() => window.Exam && ["list", "code", "account"].includes(window.Exam._state().view));
  if (await p.evaluate(() => window.Exam._state().view === "account")) {
    // a first visit by code asks for a password before the list (release 2026-12-09)
    await p.fill("#acct-pw", "test pass 123"); await p.fill("#acct-pw2", "test pass 123"); await p.click("#acct-save");
    await p.waitForFunction(() => window.Exam._state().view === "list");
  }
  return p;
}

check("paste 3 rows (1 bad email) → 2 added, 1 skipped shown", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); e = exam(t, c.id, { open: true }); } });
  await peopleTab(t, e.exam.id);
  await t.page.fill("#cand-paste", "สมชาย ใจดี\tsomchai@example.com\tสมาคมสมมุติ\nสมหญิง รักน้ำ\tsomying@example.com\t\nคนที่สาม\tnot-an-email\tทีมสมมุติ");
  await t.page.click("#cand-check");
  await t.page.waitForSelector(".staff-cand-preview");
  eq(await t.page.locator(".staff-cand-preview tbody tr").count(), 3, "preview shows every row");
  assert(/อีเมลไม่ถูกต้อง/.test(await t.page.textContent(".staff-cand-preview")), "reason shown before adding");
  await t.page.click("#cand-add");
  await t.page.waitForSelector(".staff-cand-result");
  const res = await t.page.textContent(".staff-cand-result");
  assert(/เพิ่มแล้ว 2 คน/.test(res) && /ข้ามไป 1 แถว/.test(res) && /แถวที่ 3/.test(res), res);
  eq(await t.page.locator(".staff-cand").count(), 2);
  eq(t.s.g.ctx.table_("Candidates").rows().length, 2);
  assert((await t.page.textContent("#cand-list")).includes("สมาคมสมมุติ"), "org shown");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("send codes → 2 mails; code from mail enters on #exam in a second page", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com" }, { name: "สมหญิง รักน้ำ", email: "b@example.com" }] }, t.admin);
  } });
  await peopleTab(t, e.exam.id);
  assert(await t.page.isVisible("#cand-quota"), "mail quota shown to admins");
  const before = t.s.g.mails.length;
  await t.page.check("#cand-all");
  await t.page.click("#cand-send");
  await t.page.waitForFunction(() => /ส่งโค้ดแล้ว 2 คน/.test(document.body.textContent));
  eq(t.s.g.mails.length - before, 2, "two mails");
  const code = codeFor(t, "a@example.com");
  assert((await t.page.textContent("#cand-list")).includes("••••-" + code.slice(-4)), "masked code in the table");
  const p = await examinee(t, code);
  await p.waitForFunction(() => window.Exam._state().view === "list");
  assert((await p.textContent("#exam-root")).includes("สมชาย ใจดี"));
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("people tab shows each person's code status and account; one button picks those without a code", async () => {
  let c, e, ids;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "มีบัญชี แล้ว", email: "a@example.com" }, { name: "ได้อีเมล อย่างเดียว", email: "b@example.com" },
      { name: "แสดง บนจอ", email: "c@example.com" }, { name: "ยัง ไม่ได้", email: "d@example.com" }] }, t.admin);
    ids = t.s.call("candidates", { courseId: c.id }, t.admin).data.map(x => x.id);
    t.s.call("sendCodes", { courseId: c.id, ids: ids.slice(0, 2) }, t.admin);
    const code = /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(t.s.g.mails.find(m => m.to === "a@example.com").body)[1];
    if (!t.s.call("setupAccount", { code, name: "มีบัญชี แล้ว", org: "", password: "a long pass phrase 1" }).ok) throw new Error("setupAccount");
    t.s.call("showCode", { id: ids[2] }, t.admin);
  } });
  await peopleTab(t, e.exam.id);
  const sum = await t.page.textContent("#cand-summary");
  assert(/ได้รับโค้ดแล้ว 3 คน/.test(sum) && /ยังไม่ได้รับโค้ด 1 คน/.test(sum) && /สร้างบัญชีแล้ว 1 คน/.test(sum), sum);
  const row = i => t.page.textContent(`[data-cand="${ids[i]}"] .staff-cand-status`);
  assert(/ส่งอีเมลแล้ว/.test(await row(0)) && /สร้างบัญชีแล้ว/.test(await row(0)), await row(0));
  assert(/ส่งอีเมลแล้ว/.test(await row(1)) && !/สร้างบัญชีแล้ว/.test(await row(1)), await row(1));
  assert(/แสดงโค้ดบนจอแล้ว/.test(await row(2)), await row(2));
  assert(/ยังไม่ได้รับโค้ด/.test(await row(3)), await row(3));
  await t.page.click("#cand-pick-new");
  const ticked = await t.page.$$eval("tr[data-cand] input[type=checkbox]:checked", els => els.map(x => x.closest("tr").getAttribute("data-cand")));
  eq(ticked, [ids[3]], "only the person without a code");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("resend invalidates old", async () => {
  let c, e, ids;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com" }] }, t.admin);
    ids = t.s.call("candidates", { courseId: c.id }, t.admin).data.map(x => x.id);
    t.s.call("sendCodes", { courseId: c.id, ids }, t.admin);
  } });
  const old = codeFor(t, "a@example.com");
  await peopleTab(t, e.exam.id);
  let confirmText = "";
  t.page.removeAllListeners("dialog");
  await t.page.check(`[data-cand="${ids[0]}"] input[type=checkbox]`);
  await t.page.click("#cand-resend");
  await t.page.waitForSelector("#confirm-dialog[open]");
  confirmText = await t.page.textContent("#confirm-text");
  assert(/โค้ดเดิมจะใช้ไม่ได้/.test(confirmText), confirmText);
  await t.page.click("#confirm-ok");
  await t.page.waitForFunction(() => /ส่งโค้ดแล้ว 1 คน/.test(document.body.textContent));
  const fresh = codeFor(t, "a@example.com");
  assert(fresh !== old, "a new code");
  const p = await examinee(t, old);
  await p.waitForSelector(".exam-error:not([hidden])");
  eq((await p.evaluate(() => window.Exam._state().view)), "code", "the old code no longer enters");
  const p2 = await examinee(t, fresh);
  await p2.waitForFunction(() => window.Exam._state().view === "list");
  await t.ctx.close();
});

check("show code on screen: a mail that never arrived → staff read a new code to the person; no mail, old code stops", async () => {
  let c, e, ids;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com" }] }, t.admin);
    ids = t.s.call("candidates", { courseId: c.id }, t.admin).data.map(x => x.id);
    t.s.call("sendCodes", { courseId: c.id, ids }, t.admin);
  } });
  const old = codeFor(t, "a@example.com"), mails = t.s.g.mails.length;
  await peopleTab(t, e.exam.id);
  t.page.removeAllListeners("dialog");
  await t.page.click(`[data-cand="${ids[0]}"] [data-act=show]`);
  await t.page.waitForSelector("#confirm-dialog[open]");
  assert(/โค้ดเดิมจะใช้ไม่ได้/.test(await t.page.textContent("#confirm-text")));
  await t.page.click("#confirm-ok");
  await t.page.waitForSelector("#cand-shown-code");
  const code = (await t.page.textContent("#cand-shown-code")).trim();
  assert(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(code), code);
  assert(code !== old);
  assert((await t.page.textContent("#cand-shown")).includes("สมชาย ใจดี"), "names the person");
  eq(t.s.g.mails.length, mails, "no mail");
  await t.page.waitForFunction(l4 => document.querySelector("#cand-list").textContent.includes("••••-" + l4), code.slice(-4));
  assert(await t.page.isVisible("#cand-shown-copy"));
  const p = await examinee(t, old);
  await p.waitForSelector(".exam-error:not([hidden])");
  const p2 = await examinee(t, code);
  await p2.waitForFunction(() => window.Exam._state().view === "list");
  await t.page.screenshot({ path: path.join(SHOTS, "staff-show-code.png"), fullPage: true });
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("edit an examinee: name fixed, wrong email changed → old code stops, new code sent to the right email", async () => {
  let c, e, ids;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดีย์", email: "wrong@example.com", org: "ชมรม" }] }, t.admin);
    ids = t.s.call("candidates", { courseId: c.id }, t.admin).data.map(x => x.id);
    t.s.call("sendCodes", { courseId: c.id, ids }, t.admin);
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมหญิง", email: "b@example.com" }] }, t.admin);
  } });
  const old = codeFor(t, "wrong@example.com");
  await peopleTab(t, e.exam.id);
  t.page.removeAllListeners("dialog");
  await t.page.click(`[data-cand="${ids[0]}"] [data-act=edit]`);
  await t.page.waitForSelector("#edit-name");
  eq(await t.page.inputValue("#edit-email"), "wrong@example.com");
  await t.page.fill("#edit-name", "สมชาย ใจดี");
  await t.page.fill("#edit-email", "right@example.com");
  await t.page.fill("#edit-org", "ชมรมว่ายน้ำ");
  await t.page.click("#edit-save");
  await t.page.waitForSelector("#confirm-dialog[open]");
  assert(/โค้ดเดิมจะใช้ไม่ได้/.test(await t.page.textContent("#confirm-text")));
  await t.page.click("#confirm-ok");
  await t.page.waitForFunction(() => /ส่งโค้ดเข้าสอบใหม่/.test((document.querySelector("#confirm-dialog[open] #confirm-text") || {}).textContent || ""));
  await t.page.click("#confirm-ok");
  await t.page.waitForFunction(() => document.querySelector("#cand-list").textContent.includes("right@example.com"));
  assert((await t.page.textContent("#cand-list")).includes("สมชาย ใจดี"));
  const fresh = codeFor(t, "right@example.com");
  assert(fresh && fresh !== old, "a new code to the right email");
  // the same email as someone else on the list is refused with a hint to merge
  await t.page.click(`[data-cand="${ids[0]}"] [data-act=edit]`);
  await t.page.fill("#edit-email", "b@example.com");
  await t.page.click("#edit-save");
  await t.page.waitForFunction(() => /b@example\.com/.test((document.querySelector("#confirm-dialog[open]:not(.is-closing) #confirm-text") || {}).textContent || ""));
  await t.page.click("#confirm-ok");
  await t.page.waitForSelector("#edit-form .staff-error");
  assert(/รวมกับรายชื่อ/.test(await t.page.textContent("#edit-form .staff-error")));
  const p = await examinee(t, old);
  await p.waitForSelector(".exam-error:not([hidden])");
  const p2 = await examinee(t, fresh);
  await p2.waitForFunction(() => window.Exam._state().view === "list");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("grant extra time shows on the examinee timer after reload", async () => {
  let c, e, ids;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true, minutes: 30 });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com" }] }, t.admin);
    ids = t.s.call("candidates", { courseId: c.id }, t.admin).data.map(x => x.id);
    t.s.call("sendCodes", { courseId: c.id, ids }, t.admin);
  } });
  const p = await examinee(t, codeFor(t, "a@example.com"));
  await p.click(".exam-card [data-start]");
  if ((await p.evaluate(() => window.Exam._state().view)) === "notice") await p.click("#exam-begin");
  await p.waitForFunction(() => window.Exam._state().view === "take");
  const due1 = await p.evaluate(() => window.Exam._state().dueAt);
  await peopleTab(t, e.exam.id);
  await t.page.waitForSelector(`[data-cand="${ids[0]}"] [data-act=grant]`);
  assert(/กำลังทำ/.test(await t.page.textContent(`[data-cand="${ids[0]}"]`)), "state shown in the row");
  await t.page.click(`[data-cand="${ids[0]}"] [data-act=grant]`);
  await t.page.waitForSelector("#grant-kind");
  await t.page.selectOption("#grant-kind", "extra_time");
  await t.page.fill("#grant-minutes", "10");
  await t.page.click("#grant-save");
  await t.page.waitForSelector("#grant-form .staff-error");
  await t.page.fill("#grant-reason", "ไฟดับระหว่างสอบ");
  await t.page.click("#grant-save");
  await t.page.waitForFunction(() => /ไฟดับระหว่างสอบ/.test(document.getElementById("cand-list").textContent));
  await p.reload();
  await p.waitForFunction(() => window.Exam && ["list", "take"].includes(window.Exam._state().view));
  if ((await p.evaluate(() => window.Exam._state().view)) === "list") {
    await p.click(".exam-card [data-start]");
    await p.waitForFunction(() => window.Exam._state().view === "take");
  }
  const due2 = await p.evaluate(() => window.Exam._state().dueAt);
  eq(due2 - due1, 10 * 60000, "ten more minutes");
  const g = t.s.g.ctx.table_("Grants").rows()[0];
  eq([g.kind, g.reason], ["extra_time", "ไฟดับระหว่างสอบ"]);
  eq(t.page.errors, []);
  await t.ctx.close();
});

/* A candidate who submitted the open exam e: q1 right, q2 right, q6 written. Returns the attempt id. */
function submitted(t, c, e, name, email) {
  t.s.call("addCandidates", { courseId: c.id, rows: [{ name, email, org: "สมาคมสมมุติ" }] }, t.admin);
  const id = t.s.call("candidates", { courseId: c.id }, t.admin).data.find(x => x.email === email).id;
  t.s.call("sendCodes", { courseId: c.id, ids: [id] }, t.admin);
  const code = codeFor(t, email);
  const q = e.questions.map(x => x.id);
  const r = t.s.call("start", { code, examId: e.exam.id });
  if (!r.ok) throw new Error("start " + r.error);
  const a = r.data.attempt;
  t.s.call("save", { code, attemptId: a.id, answers: { [q[0]]: "a", [q[1]]: "t", [q[5]]: "ให้คะแนนตามความยากและการแสดง" } });
  t.s.call("submit", { code, attemptId: a.id });
  return a.id;
}

check("shared code: turn on shows the code once; walk-ins are examinees at once (no confirm step); merge still works", async () => {
  let c, e, listed;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com" }] }, t.admin);
    listed = t.s.call("candidates", { courseId: c.id }, t.admin).data[0].id;
  } });
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/settings");
  await t.page.waitForSelector("#shared-on");
  await t.page.click("#shared-on");
  await t.page.waitForSelector("#shared-code");
  const code = (await t.page.textContent("#shared-code")).trim();
  assert(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(code), code);
  assert(/เปิดใช้โค้ดกลางอยู่/.test(await t.page.textContent("#shared-state")));
  const r1 = t.s.call("enterShared", { code, name: "คนใหม่ หน้างาน", email: "new@example.com" });
  const r2 = t.s.call("enterShared", { code, name: "สมชาย (มือถือ)", email: "somchai.phone@example.com" });
  assert(r1.ok && r2.ok, JSON.stringify([r1, r2]));
  const a = t.s.call("start", { code: r2.data.code, examId: e.exam.id }).data.attempt.id;
  t.s.call("submit", { code: r2.data.code, attemptId: a });
  await t.page.reload();
  await t.page.waitForSelector("#shared-off");
  eq(await t.page.locator("#shared-code").count(), 0, "code not shown again");
  await peopleTab(t, e.exam.id);
  const people = t.s.call("candidates", { courseId: c.id }, t.admin).data;
  const fresh = people.find(p => p.email === "new@example.com").id, dup = people.find(p => p.email === "somchai.phone@example.com").id;
  await t.page.waitForSelector(`[data-cand="${fresh}"] .staff-from-shared`);
  eq(people.filter(p => p.source === "shared").map(p => p.confirmed), [true, true], "confirmed at once (owner 2026-12-13)");
  eq(await t.page.locator(".staff-pending").count(), 0, "no To confirm chip");
  eq(await t.page.locator("[data-act=confirm]").count(), 0, "no confirm button");
  eq(await t.page.locator(".staff-from-shared").count(), 2, "walk-ins marked self-registered");
  eq(await t.page.locator(`[data-cand="${listed}"] [data-act=merge]`).count(), 0, "listed people have no merge button");
  await t.page.click(`[data-cand="${dup}"] [data-act=merge]`);
  await t.page.waitForSelector("#merge-into");
  await t.page.selectOption("#merge-into", listed);
  await t.page.click("#merge-save");
  await t.page.waitForSelector("#confirm-dialog[open]");
  await t.page.click("#confirm-ok");
  await t.page.waitForFunction(id => !document.querySelector(`[data-cand="${id}"]`), dup);
  eq(t.s.g.ctx.table_("Attempts").get(a).candidateId, listed, "attempt moved to the listed person");
  assert(/ส่งแล้ว/.test(await t.page.textContent(`[data-cand="${listed}"]`)), "listed row shows the attempt");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("grade a written answer and see the result in candidates tab", async () => {
  let c, e, att;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    att = submitted(t, c, e, "สมหญิง ตั้งใจ", "b@example.com");
  } });
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/grade");
  await t.page.waitForSelector(`.grade-item[data-attempt="${att}"]`);
  const item = t.page.locator(`.grade-item[data-attempt="${att}"]`);
  assert(/ผู้สอบ 1/.test(await item.textContent()), "blind label");
  assert(!/สมหญิง/.test(await t.page.textContent("#staff-root")), "name hidden by default");
  assert(/ให้คะแนนตามความยากและการแสดง/.test(await item.textContent()), "answer shown");
  assert(/GUIDE-SECRET/.test(await t.page.textContent("#grade-question")), "guide shown");
  eq((await t.page.textContent("#grade-progress")).trim(), "ตรวจแล้ว 0/1");
  await item.locator(".grade-points").fill("9");
  await item.locator(".grade-save").click();
  await item.locator(".staff-error").waitFor();
  await item.locator(".grade-points").fill("5");
  await item.locator(".grade-note").fill("ครบทุกประเด็น");
  await item.locator(".grade-save").click();
  await t.page.waitForFunction(() => /ตรวจแล้ว 1\/1/.test(document.getElementById("grade-progress").textContent));
  assert(/ผ่าน/.test(await item.textContent()), "result shown after saving");
  await t.page.check("#grade-names");
  await t.page.waitForFunction(() => /สมหญิง ตั้งใจ/.test(document.getElementById("staff-root").textContent));
  const a = t.s.g.ctx.table_("Attempts").get(att);
  eq([Number(a.total), a.result], [8, "pass"]);
  await peopleTab(t, e.exam.id);
  await t.page.waitForSelector(".staff-cand");
  assert(/8\/12 · ผ่าน/.test(await t.page.textContent("#cand-list")), "candidates tab shows the new total");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("grade: marked answers fold into a 'marked' list (one line each) and open on demand; unmarked stay open on top", async () => {
  let c, e, a1, a2;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    a1 = submitted(t, c, e, "คนหนึ่ง ทดสอบ", "g1@example.com");
    a2 = submitted(t, c, e, "คนสอง ทดสอบ", "g2@example.com");
  } });
  const { page } = t;
  await page.goto(srv.url + "#staff/exam/" + e.exam.id + "/grade");
  await page.waitForSelector(`.grade-item[data-attempt="${a1}"]`);
  eq(await page.locator("#grade-done").count(), 0, "nothing marked yet: no marked list");
  const first = page.locator(`#grade-todo .grade-item[data-attempt="${a1}"]`);
  await first.locator(".grade-points").fill("4");
  await first.locator(".grade-save").click();
  await page.waitForSelector(`#grade-done .grade-item[data-attempt="${a1}"]`);
  assert(/ตรวจแล้ว \(1\)/.test(await page.textContent("#grade-done")), "marked heading with count");
  const done = page.locator(`#grade-done .grade-item[data-attempt="${a1}"]`);
  eq(await done.evaluate(d => d.open), false, "marked answer folded");
  const line = (await done.locator("summary").textContent()).replace(/\s+/g, " ");
  assert(/ผู้สอบ \d/.test(line) && /4\/5/.test(line), "one line: label + points " + line);
  eq(await done.locator(".grade-points").isVisible(), false, "form hidden while folded");
  eq(await page.locator(`#grade-todo .grade-item[data-attempt="${a2}"] .grade-points`).isVisible(), true, "the other one still open on top");
  assert((await page.locator("#grade-todo").boundingBox()).y < (await page.locator("#grade-done").boundingBox()).y, "unmarked above marked");
  await page.setViewportSize({ width: 390, height: 900 });
  await page.screenshot({ path: path.join(SHOTS, "staff-390-grade-folded.png"), fullPage: true });
  await done.locator("summary").click();
  eq(await done.locator(".grade-points").inputValue(), "4", "opens with the saved score");
  await done.locator(".grade-points").fill("5");
  await done.locator(".grade-save").click();
  await page.waitForFunction(id => /5\/5/.test(document.querySelector(`#grade-done .grade-item[data-attempt="${id}"] summary`).textContent), a1);
  const second = page.locator(`#grade-todo .grade-item[data-attempt="${a2}"]`);
  await second.locator(".grade-points").fill("3");
  await second.locator(".grade-save").click();
  await page.waitForFunction(() => /ตรวจแล้ว \(2\)/.test(document.getElementById("grade-done").textContent));
  assert(/ตรวจครบแล้ว/.test(await page.textContent("#grade-todo")), "all marked message");
  eq(page.errors, []);
  await t.ctx.close();
});

check("short answer override: the automatic score is shown and can be replaced", async () => {
  let c, e, att;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); e = exam(t, c.id, { open: true }); att = submitted(t, c, e, "ก ข", "k@example.com"); } });
  const q5 = e.questions[4].id;
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/grade");
  await t.page.waitForSelector("#grade-q");
  await t.page.selectOption("#grade-q", q5);
  const item = t.page.locator(`.grade-item[data-attempt="${att}"]`);
  await t.page.waitForFunction(() => /Barracuda/.test(document.getElementById("grade-question").textContent));
  assert(/ระบบให้ 0/.test(await item.textContent()), "automatic score shown");
  await item.locator(".grade-points").fill("1");
  await item.locator(".grade-save").click();
  await t.page.waitForFunction(() => /ตรวจแล้ว 1\/1/.test(document.getElementById("grade-progress").textContent));
  await item.locator("summary").click();
  await item.locator(".grade-auto").click();
  await t.page.waitForFunction(() => /ตรวจแล้ว 0\/1/.test(document.getElementById("grade-progress").textContent));
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("report: summary, items, people; CSV download starts with BOM and has the header + one row per person", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    submitted(t, c, e, "สมหญิง ตั้งใจ", "b@example.com");
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย, \"ใจดี\"", email: "c@example.com", org: "หน่วย ก" }] }, t.admin);
  } });
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/report");
  await t.page.waitForSelector("#report-summary");
  const sum = await t.page.textContent("#report-summary");
  assert(/2/.test(sum) && /รอตรวจ 1/.test(sum), "counts + pending: " + sum);
  assert(/ส่วนที่ 2 ท่า/.test(await t.page.textContent("#report-sections")), "section table");
  const rates = (await t.page.locator("#report-items tbody .report-rate").allTextContents()).map(x => x.trim()).filter(x => x !== "—").map(x => parseFloat(x));
  eq(rates.length, 5, "5 scored questions (the written one waits)");
  eq(rates, rates.slice().sort((a, b) => a - b), "lowest correct rate first");
  assert(/สมหญิง ตั้งใจ/.test(await t.page.textContent("#report-people")), "people table");
  const [dl] = await Promise.all([t.page.waitForEvent("download"), t.page.click("#report-csv-people")]);
  assert(/^ทดสอบก่อนอบรม-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()), "file name " + dl.suggestedFilename());
  const buf = fs.readFileSync(await dl.path());
  eq([buf[0], buf[1], buf[2]], [0xef, 0xbb, 0xbf], "BOM");
  const text = buf.slice(3).toString("utf8");
  const lines = text.split("\r\n").filter(Boolean);
  eq(lines.length, 3, "header + 2 people");
  assert(/^"ลำดับ","ชื่อ–สกุล","หน่วยงาน"/.test(lines[0]), "header " + lines[0]);
  assert(lines.some(l => l.includes('"สมชาย, ""ใจดี"""')), "quotes doubled");
  assert(!/\n(?!$)/.test(text.replace(/\r\n/g, "")), "no bare line breaks");
  const [dl2] = await Promise.all([t.page.waitForEvent("download"), t.page.click("#report-csv-items")]);
  const items = fs.readFileSync(await dl2.path()).slice(3).toString("utf8").split("\r\n").filter(Boolean);
  eq(items.length, 7, "header + 6 questions");
  assert(/^"ข้อ","ประเภท","โจทย์","ตอบถูก \(%\)"/.test(items[0]), "items header " + items[0]);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("pass mark per part: set on the settings tab, shown on the report and in the CSV", async () => {
  let c, e, att;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    att = submitted(t, c, e, "สมหญิง ตั้งใจ", "b@example.com"); // part 1: q1 + q2 full marks; part 2: the written one waits
  } });
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/settings");
  await t.page.waitForSelector("#set-sec-rules");
  eq(await t.page.locator(".staff-sec-rule").count(), 2, "one row per part");
  assert(/3 ข้อ คะแนนเต็ม 5/.test(await t.page.textContent(".staff-sec-rule >> nth=0")), "part info");
  assert(await t.page.locator("#set-secValue-0").isHidden(), "value hidden while no rule");
  await t.page.selectOption("#set-secType-0", "count");
  await t.page.fill("#set-secValue-0", "3");
  await t.page.selectOption("#set-secType-1", "score");
  await t.page.fill("#set-secValue-1", "2");
  await t.page.click("#set-save");
  await t.page.waitForFunction(() => !document.querySelector("#set-save").disabled);
  const stored = t.s.g.ctx.examObj_(t.s.g.ctx.table_("Exams").get(e.exam.id)).passRule;
  eq(stored.type, "percent", "the whole-exam mark stays");
  eq(Object.values(stored.sections), [{ type: "count", value: 3 }, { type: "score", value: 2 }]);
  t.s.call("grade", { attemptId: att, qid: e.questions[5].id, points: 4 }, t.admin);
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/report");
  await t.page.waitForSelector("#report-people-fold");
  const sec = await t.page.textContent("#report-sections");
  assert(/ถูกอย่างน้อย 3 ข้อ/.test(sec) && /อย่างน้อย 2 คะแนน/.test(sec), "rules in the part table: " + sec);
  const res = await t.page.textContent("#report-people .report-result");
  assert(/ไม่ผ่าน/.test(res) && /ส่วนที่ 1 กติกา: ไม่ผ่าน/.test(res) && /ส่วนที่ 2 ท่า: ผ่าน/.test(res), "result with parts: " + res);
  const [dl] = await Promise.all([t.page.waitForEvent("download"), t.page.click("#report-csv-people")]);
  const lines = fs.readFileSync(await dl.path()).slice(3).toString("utf8").split("\r\n").filter(Boolean);
  assert(lines[0].includes('"ส่วนที่ 1 กติกา: คะแนน","ส่วนที่ 1 กติกา: ข้อที่ได้เต็ม","ส่วนที่ 1 กติกา: ผล"'), "part columns: " + lines[0]);
  assert(lines[1].endsWith('"3","2","ไม่ผ่าน","4","0","ผ่าน"'), "part values: " + lines[1]);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("live shows in-progress with answered count", async () => {
  let c, e, code, att;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    submitted(t, c, e, "สมหญิง ตั้งใจ", "b@example.com");
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย กำลังสอบ", email: "live@example.com", org: "หน่วย ก" },
      { name: "สมศรี ยังไม่มา", email: "late@example.com", org: "หน่วย ข" }] }, t.admin);
    const id = t.s.call("candidates", { courseId: c.id }, t.admin).data.find(x => x.email === "live@example.com").id;
    t.s.call("sendCodes", { courseId: c.id, ids: [id] }, t.admin);
    code = codeFor(t, "live@example.com");
    att = t.s.call("start", { code, examId: e.exam.id }).data.attempt;
    t.s.call("save", { code, attemptId: att.id, answers: { [e.questions[0].id]: "a" }, leaves: 1 });
  } });
  await t.ctx.addInitScript(() => { window.StaffResults = { liveMs: 400 }; });
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/live");
  await t.page.waitForSelector(".live-row");
  const row = n => t.page.locator(".live-row", { hasText: n });
  assert(/กำลังสอบ/.test(await row("สมชาย").textContent()) && /ตอบแล้ว 1\/6/.test(await row("สมชาย").textContent()), "in progress, 1/6: " + await row("สมชาย").textContent());
  assert(/เหลือ \d+ นาที/.test(await row("สมชาย").textContent()), "time left shown");
  assert(/ออกจากหน้าสอบ 1/.test(await row("สมชาย").textContent()), "leaves shown");
  assert(/ส่งแล้ว/.test(await row("สมหญิง").textContent()), "submitted shown");
  assert(/ยังไม่เริ่ม/.test(await row("สมศรี").textContent()), "not started shown");
  assert(/กำลังสอบ 1/.test(await t.page.textContent("#live-counts")), "counts");
  t.s.call("save", { code, attemptId: att.id, answers: { [e.questions[0].id]: "a", [e.questions[1].id]: "t" } });
  await t.page.waitForFunction(() => /ตอบแล้ว 2\/6/.test(document.getElementById("live-list").textContent));
  await t.page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => true }); document.dispatchEvent(new Event("visibilitychange")); });
  const before = await t.page.evaluate(() => window.StaffResults._liveCalls);
  await t.page.waitForTimeout(1200);
  eq(await t.page.evaluate(() => window.StaffResults._liveCalls), before, "no refresh while the tab is hidden");
  await t.page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, get: () => false }); document.dispatchEvent(new Event("visibilitychange")); });
  await t.page.waitForFunction(b => window.StaffResults._liveCalls > b, before);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("live view: tiles, people to watch first, rings, search and filter chips; fits phone and 24-inch screens", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    submitted(t, c, e, "สมหญิง ส่งแล้ว", "b@example.com");
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ออกบ่อย", email: "w@example.com", org: "หน่วย ก" },
      { name: "สมใจ ตั้งใจสอบ", email: "d@example.com", org: "หน่วย ข" }, { name: "สมศรี ยังไม่มา", email: "n@example.com", org: "หน่วย ค" }] }, t.admin);
    const list = t.s.call("candidates", { courseId: c.id }, t.admin).data;
    const ids = ["w@example.com", "d@example.com"].map(m => list.find(x => x.email === m).id);
    t.s.call("sendCodes", { courseId: c.id, ids }, t.admin);
    [["w@example.com", 3], ["d@example.com", 0]].forEach(([m, leaves]) => {
      const code = codeFor(t, m);
      const att = t.s.call("start", { code, examId: e.exam.id }).data.attempt;
      t.s.call("save", { code, attemptId: att.id, answers: { [e.questions[0].id]: "a", [e.questions[1].id]: "t", [e.questions[2].id]: "a" }, leaves });
    });
  } });
  await t.page.setViewportSize({ width: 1920, height: 1000 });
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/live");
  await t.page.waitForSelector(".live-row");
  const n = id => t.page.textContent("#live-n-" + id).then(s => s.trim());
  eq([await n("watch"), await n("doing"), await n("done"), await n("none")], ["1", "2", "1", "1"], "tiles: watch, doing, done, not started");
  const names = await t.page.locator(".live-row .live-name").allTextContents();
  eq(names[0], "สมชาย ออกบ่อย", "the person to watch comes first: " + names.join(", "));
  eq(names[names.length - 1], "สมหญิง ส่งแล้ว", "submitted last");
  const w = t.page.locator(".live-row", { hasText: "สมชาย ออกบ่อย" });
  assert(await w.evaluate(el => el.classList.contains("is-watch")), "marked to watch");
  assert(/ออกจากหน้าสอบ 3 ครั้ง/.test(await w.textContent()), "leaves chip");
  eq(await w.locator(".live-ring").getAttribute("style"), "--p:50", "ring at 3 of 6 answered");
  eq(await w.locator(".live-ring").evaluate(el => Math.round(el.getBoundingClientRect().width)), 48, "48 px ring");
  await t.page.click('#live-filter [data-filter="none"]');
  eq(await t.page.locator(".live-row:visible").count(), 1, "filter: not started only");
  await t.page.click('#live-filter [data-filter="all"]');
  await t.page.fill("#live-search", "หน่วย ข");
  eq(await t.page.locator(".live-row:visible").count(), 1, "search by organisation");
  await t.page.fill("#live-search", "ไม่มีใครชื่อนี้");
  assert(await t.page.isVisible("#live-nomatch"), "no-match note");
  await t.page.fill("#live-search", "");
  eq(await t.page.locator(".live-row:visible").count(), 4);
  const cols = await t.page.evaluate(() => getComputedStyle(document.querySelector(".live-list")).gridTemplateColumns.split(" ").length);
  assert(cols >= 3, "several cards a row at 1920: " + cols);
  const wraps = await t.page.evaluate(() => [...document.querySelectorAll(".live-name, .live-meta")].filter(el => el.scrollHeight > el.clientHeight + 2 || getComputedStyle(el).whiteSpace !== "nowrap").length);
  eq(wraps, 0, "names and meta lines stay on one line");
  await t.page.screenshot({ path: path.join(SHOTS, "staff-live-1920.png") });
  await t.page.setViewportSize({ width: 320, height: 800 });
  eq(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll at 320");
  await t.page.screenshot({ path: path.join(SHOTS, "staff-live-320.png"), fullPage: true });
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("histogram bins exact", async () => {
  let c, e, att;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    att = submitted(t, c, e, "สมหญิง ตั้งใจ", "b@example.com");
    submitted(t, c, e, "สมพร รอตรวจ", "w@example.com");
    t.s.call("grade", { attemptId: att, qid: e.questions[5].id, points: 5 }, t.admin);
  } });
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/report");
  await t.page.waitForSelector("#report-hist");
  eq(await t.page.evaluate(() => window.StaffResults.bins([0, 9.9, 10, 59.99, 60, 99.9, 100, 100, "", null])), [2, 1, 0, 0, 0, 1, 1, 0, 0, 3]);
  const rows = t.page.locator("#report-hist .hist-row");
  eq(await rows.count(), 10);
  eq((await rows.nth(0).locator(".hist-label").textContent()).trim(), "0–9");
  eq((await rows.nth(9).locator(".hist-label").textContent()).trim(), "90–100");
  const counts = (await rows.locator(".hist-count").allTextContents()).map(x => x.trim());
  eq(counts, ["0 คน", "0 คน", "0 คน", "0 คน", "0 คน", "0 คน", "1 คน", "0 คน", "0 คน", "0 คน"], "8/12 = 66.7 % in 60–69; pending left out");
  assert(/รอตรวจ 1 คน ไม่นับ/.test(await t.page.textContent("#report-hist")), "pending note");
  eq(await t.page.locator("#report-items .report-bar").count(), 6, "one bar per item");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("print view hides the app chrome and shows one person's statistics, not the questions", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); e = exam(t, c.id, { open: true }); submitted(t, c, e, "สมหญิง ตั้งใจ", "b@example.com"); } });
  await t.page.addInitScript(() => { window.print = () => { window.__printed = (window.__printed || 0) + 1; }; });
  await t.page.goto(srv.url + "#staff/exam/" + e.exam.id + "/report");
  await t.page.waitForSelector("#report-people-fold");
  assert(!(await t.page.isVisible(".report-print")), "people list folded at first");
  assert(await t.page.isVisible("#report-hist svg.chart-hist"), "histogram chart drawn");
  await t.page.click("#report-people-fold > summary");
  await t.page.click(".report-print");
  await t.page.waitForFunction(() => window.__printed === 1);
  const sheet = await t.page.textContent("#print-sheet");
  assert(/สมหญิง ตั้งใจ/.test(sheet) && /คะแนนรวม/.test(sheet) && /ร้อยละตามส่วน/.test(sheet) && /ตอบถูกตามประเภทข้อ/.test(sheet), "sheet stats");
  assert(!/สระมาตรฐานลึกเท่าไร/.test(sheet), "no question list");
  assert(await t.page.locator("#print-sheet svg.chart-compare").count() >= 1, "compare chart in the sheet");
  assert(await t.page.locator("#print-sheet .print-head svg, #print-sheet svg.chart-gauge").count() >= 1, "score gauge in the sheet");
  assert(/ผลการสอบรายบุคคล/.test(await t.page.textContent("#print-sheet .print-head")), "sheet header band");
  assert(!(await t.page.isVisible("#print-sheet")), "sheet hidden on screen");
  await t.page.emulateMedia({ media: "print" });
  assert(await t.page.isVisible("#print-sheet"), "sheet shown in print");
  for (const sel of [".site-header", ".site-footer", ".staff-tabs", "#report-summary"]) assert(!(await t.page.isVisible(sel)), sel + " hidden in print");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("re-saving an exam that already has a YouTube clip works (no bad_video)", async () => {
  let c, ex;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); ex = exam(t, c.id); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/exam/" + ex.exam.id);
  await page.waitForSelector(".staff-q");
  await page.fill("#ed-titleTh", "ชื่อใหม่");
  await page.click("#ed-save");
  await page.waitForFunction(() => document.getElementById("staff-dirty").hidden || document.querySelector(".staff-error"), null, { timeout: 5000 });
  eq(await page.locator(".staff-error").count(), 0, await page.locator(".staff-error").allTextContents());
  eq(JSON.parse(t.s.g.ctx.table_("Questions").rows().find(q => q.examId === ex.exam.id && q.type === "number").media).video, "dQw4w9WgXcQ");
  await t.ctx.close();
});

check("course page: delete-after date shown and editable; too early refused", async () => {
  let c;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/course/" + c.id);
  await page.waitForSelector("#course-deleteAfter");
  eq(await page.inputValue("#course-deleteAfter"), "2027-12-15");
  assert(/ชื่อ อีเมล หน่วยงาน/.test(await page.textContent("#course-keep")), "explains what is deleted");
  await page.fill("#course-deleteAfter", "2026-12-01");
  await page.click("#course-deleteAfter-save");
  await page.locator("#course-keep .staff-error").waitFor();
  await page.fill("#course-deleteAfter", "2027-06-30");
  await page.click("#course-deleteAfter-save");
  await page.waitForFunction(() => !document.querySelector("#course-keep .staff-error") && document.getElementById("course-deleteAfter-save").disabled === false);
  for (let i = 0; i < 20 && String(t.s.g.ctx.table_("Courses").get(c.id).deleteAfter).slice(0, 10) !== "2027-06-30"; i++) await page.waitForTimeout(100);
  eq(t.s.call("courses", {}, t.admin).data.find(x => x.id === c.id).deleteAfter, "2027-06-30");
  eq(page.errors, []);
  await t.ctx.close();
});

check("course page: staff edit name, organiser and dates; end before start refused; delete-after kept", async () => {
  let c;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t, "หลักสูตรพิมพ์ผิด"); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/course/" + c.id);
  await page.waitForSelector("#course-edit-btn");
  eq(await page.isVisible("#course-edit"), false, "form starts closed");
  await page.click("#course-edit-btn");
  eq(await page.inputValue("#ce-nameTh"), "หลักสูตรพิมพ์ผิด");
  eq(await page.inputValue("#ce-end"), "2026-12-15");
  await page.fill("#ce-end", "2026-12-01");
  await page.click("#ce-save");
  await page.locator("#course-edit .staff-error").waitFor();
  eq(String(t.s.g.ctx.table_("Courses").get(c.id).endDate).slice(0, 10), "2026-12-15", "unchanged after a refusal");
  await page.fill("#ce-nameTh", "หลักสูตรผู้ตัดสินว่ายน้ำลีลา");
  await page.fill("#ce-organiser", "สมาคมแก้ไขแล้ว");
  await page.fill("#ce-start", "2026-12-12");
  await page.fill("#ce-end", "2026-12-16");
  await page.click("#ce-save");
  await page.waitForFunction(() => [...document.querySelectorAll("#page-staff h2")].some(e => /หลักสูตรผู้ตัดสินว่ายน้ำลีลา/.test(e.textContent)));
  eq(await page.isVisible("#course-edit"), false, "form closes after saving");
  const row = t.s.g.ctx.table_("Courses").get(c.id);
  eq([row.nameTh, row.organiser, String(row.startDate).slice(0, 10), String(row.endDate).slice(0, 10), String(row.deleteAfter).slice(0, 10)],
    ["หลักสูตรผู้ตัดสินว่ายน้ำลีลา", "สมาคมแก้ไขแล้ว", "2026-12-12", "2026-12-16", "2027-12-15"]);
  assert(/สมาคมแก้ไขแล้ว/.test(await page.textContent("#page-staff")), "page shows the new organiser");
  eq(page.errors, []);
  await t.ctx.close();
});

check("course page: a proctor of the course can fix its details too", async () => {
  let c;
  const t = await newPage({ as: "p1@example.com", seed: t => {
    c = course(t); t.s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: [c.id] }, t.admin);
  } });
  const { page } = t;
  await page.goto(srv.url + "#staff/course/" + c.id);
  await page.click("#course-edit-btn");
  await page.fill("#ce-organiser", "หน่วยงานผู้จัด");
  await page.click("#ce-save");
  await page.waitForFunction(() => document.getElementById("course-edit").hidden);
  eq(t.s.g.ctx.table_("Courses").get(c.id).organiser, "หน่วยงานผู้จัด");
  eq(page.errors, []);
  await t.ctx.close();
});

/* Course managers (owner 2026-12-09): an organisation runs its own courses without an admin. */
function manager(t, email, courses) {
  t.s.call("saveStaff", { email, role: "manager", courses: courses || [] }, t.admin);
}
check("manager: creates a course with its team in one go; sees only own courses; the team gets invite mails", async () => {
  let c;
  const t = await newPage({ as: "m@club.example", seed: t => { c = course(t, "หลักสูตรของคนอื่น"); manager(t, "m@club.example"); } });
  const { page } = t;
  await page.goto(srv.url + "#staff");
  await viewIs(page, "courses");
  eq(await page.locator(".staff-course").count(), 0, "another organisation's course is not shown");
  eq(await page.locator("#staff-people-link").count(), 0, "the whole staff list stays with admins");
  assert(/หน่วยงานควบคุมหลักสูตร/.test(await page.textContent(".staff-who")), "role shown");
  eq(await page.textContent("#page-staff > h1"), "แดชบอร์ดหน่วยงานควบคุมหลักสูตร");
  await page.click("#staff-new-course");
  await page.fill("#course-nameTh", "รุ่นที่ 2");
  await page.fill("#course-organiser", "สมาคมสมมุติ");
  await page.fill("#course-start", "2027-01-10");
  await page.fill("#course-end", "2027-01-12");
  await page.fill("#course-proctors", "p1@club.example\nbad-email");
  await page.click("#course-save");
  await page.locator(".staff-new .staff-error").waitFor();
  eq(t.s.g.ctx.table_("Courses").rows().length, 1, "nothing saved while an email is wrong");
  await page.fill("#course-proctors", "p1@club.example");
  await page.fill("#course-managers", "co@club.example");
  await page.click("#course-save");
  await viewIs(page, "course");
  await page.waitForSelector("#course-team [data-member='p1@club.example']");
  const team = await page.textContent("#course-team");
  assert(team.includes("co@club.example") && team.includes("m@club.example"), "both managers listed");
  eq(t.s.g.mails.filter(m => m.to === "p1@club.example" || m.to === "co@club.example").length, 2);
  await page.goto(srv.url + "#staff");
  await viewIs(page, "courses");
  await page.locator(".staff-course").first().waitFor();
  eq(await page.locator(".staff-course").count(), 1);
  eq(page.errors, []);
  await t.ctx.close();
});

check("manager: course team add / remove on the course page; cancel and reopen the course", async () => {
  let c;
  const t = await newPage({ as: "m@club.example", seed: t => { c = course(t); manager(t, "m@club.example", [c.id]); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/course/" + c.id);
  await page.waitForSelector("#course-team");
  await page.fill("#team-email", "p2@club.example");
  await page.selectOption("#team-role", "proctor");
  await page.uncheck("#team-invite");
  await page.click("#team-save");
  await page.waitForSelector("#course-team [data-member='p2@club.example']");
  eq(t.s.g.mails.filter(m => m.to === "p2@club.example").length, 0, "unticked = no mail");
  eq(await page.locator("#course-team [data-member='m@club.example'] [data-act=remove]").count(), 0, "no removing yourself");
  await page.click("#course-team [data-member='p2@club.example'] [data-act=remove]");
  await page.waitForSelector("#confirm-dialog[open]");
  await page.click("#confirm-ok");
  await page.waitForFunction(() => !document.querySelector("#course-team [data-member='p2@club.example']"));
  eq(t.s.g.ctx.table_("Staff").get("p2@club.example"), null);
  await page.click("#course-cancel");
  await page.waitForSelector("#confirm-dialog[open]");
  await page.click("#confirm-ok");
  await page.waitForSelector("#course-reopen");
  eq(t.s.g.ctx.table_("Courses").get(c.id).state, "archived");
  await page.click("#course-reopen");
  await page.waitForSelector("#course-cancel");
  eq(t.s.g.ctx.table_("Courses").get(c.id).state, "active");
  eq(page.errors, []);
  await t.ctx.close();
});

check("proctor: no team card and no cancel button; admin's staff form offers the manager role", async () => {
  let c;
  const t = await newPage({ as: "p1@example.com", seed: t => {
    c = course(t); t.s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: [c.id] }, t.admin);
  } });
  await t.page.goto(srv.url + "#staff/course/" + c.id);
  await t.page.waitForSelector("#course-keep");
  eq(await t.page.locator("#course-team, #course-cancel").count(), 0);
  eq(await t.page.textContent("#page-staff > h1"), "แดชบอร์ดผู้คุมสอบ");
  await t.ctx.close();
  const a = await newPage({ as: OWNER, seed: t => { c = course(t); } });
  await a.page.goto(srv.url + "#staff/staff");
  await a.page.waitForSelector("#st-role");
  await a.page.fill("#st-email", "m@club.example");
  await a.page.selectOption("#st-role", "manager");
  await a.page.check("#st-course-" + c.id);
  await a.page.uncheck("#st-invite");
  await a.page.click("#st-save");
  await a.page.waitForSelector("[data-email='m@club.example']");
  assert(/หน่วยงานควบคุมหลักสูตร/.test(await a.page.textContent("[data-email='m@club.example']")), "listed as manager");
  eq(JSON.parse(a.s.g.ctx.table_("Staff").get("m@club.example").manages), [c.id]);
  await a.page.click("[data-email='m@club.example'] [data-act=edit]");
  eq(await a.page.inputValue("#st-role"), "manager");
  eq(await a.page.isChecked("#st-course-" + c.id), true, "edit ticks the managed course");
  eq(a.page.errors, []);
  await a.ctx.close();
});

check("course page: delete-after cannot go before today; a date within a week asks first", async () => {
  let c;
  const t = await newPage({ as: OWNER, seed: t => {
    c = t.s.call("saveCourse", { course: { nameTh: "หลักสูตรเก่า", nameEn: "Old course", organiser: "สมาคมสมมุติ",
      startDate: "2026-01-05", endDate: "2026-01-09" } }, t.admin).data;
  } });
  const { page } = t;
  await page.goto(srv.url + "#staff/course/" + c.id);
  await page.waitForSelector("#course-deleteAfter");
  const day = n => page.evaluate(n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }, n);
  const today = await day(0);
  eq(await page.getAttribute("#course-deleteAfter", "min"), today, "the picker starts at today, not the past end date");
  const stored = () => String(t.s.g.ctx.table_("Courses").get(c.id).deleteAfter).slice(0, 10);
  await page.fill("#course-deleteAfter", await day(-1));
  await page.click("#course-deleteAfter-save");
  await page.locator("#course-keep .staff-error").waitFor();
  assert(/ก่อนวันนี้/.test(await page.textContent("#course-keep .staff-error")), "explains: not before today");
  eq(stored(), "2027-01-09", "unchanged");
  await page.fill("#course-deleteAfter", await day(2));
  await page.click("#course-deleteAfter-save");
  await page.waitForSelector("#confirm-dialog[open]");
  assert(/ลบ/.test(await page.textContent("#confirm-dialog")), "warns that data goes soon");
  await page.click("#confirm-cancel");
  await page.waitForTimeout(300);
  eq(stored(), "2027-01-09", "cancel keeps the old date");
  await page.click("#course-deleteAfter-save");
  await page.waitForSelector("#confirm-dialog[open]");
  await page.click("#confirm-ok");
  for (let i = 0; i < 50 && stored() !== await day(2); i++) await page.waitForTimeout(100);
  eq(stored(), await day(2));
  // the page writes the saved date back into the box when the answer arrives: wait for that before typing
  await page.waitForFunction(() => !document.getElementById("course-deleteAfter-save").disabled);
  await page.fill("#course-deleteAfter", "2027-06-30");
  await page.click("#course-deleteAfter-save");
  for (let i = 0; i < 50 && stored() !== "2027-06-30"; i++) await page.waitForTimeout(100);
  eq(stored(), "2027-06-30", "a later date saves without asking");
  eq(await page.locator("#confirm-dialog[open]").count(), 0);
  eq(page.errors, []);
  await t.ctx.close();
});

check("shared code: a same-email row made before option ก is flagged and merge picks that person", async () => {
  let c, e, listed;
  const t = await newPage({ as: OWNER, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com" }, { name: "สมหญิง ดีใจ", email: "b@example.com" }] }, t.admin);
    listed = t.s.call("candidates", { courseId: c.id }, t.admin).data.find(p => p.email === "a@example.com").id;
    // since option ก (2026-12-08) the form refuses a second row; rows made before that still exist in sheets
    t.s.g.ctx.table_("Candidates").insert({ id: "P-OLD", courseId: c.id, name: "สมชาย (หน้างาน)", email: "a@example.com", org: "",
      codeHash: "", codeLast4: "", sentAt: "", source: "shared", confirmed: false, createdAt: Date.now() });
  } });
  await peopleTab(t, e.exam.id);
  const dup = t.s.call("candidates", { courseId: c.id }, t.admin).data.find(p => p.email.toLowerCase() === "a@example.com" && p.id !== listed).id;
  await t.page.waitForSelector(`[data-cand="${dup}"] .staff-same-email`);
  eq(await t.page.locator(".staff-same-email").count(), 1, "only the new row is flagged");
  await t.page.click(`[data-cand="${dup}"] [data-act=merge]`);
  await t.page.waitForSelector("#merge-into");
  eq(await t.page.inputValue("#merge-into"), listed, "merge target preselected");
  eq(t.page.errors, []);
  await t.ctx.close();
});

/* ---- import from an Excel paste ---- */
const templateTsv = () => {
  const csv = fs.readFileSync(path.join(__dirname, "../../apps-script/exam/questions-template.csv"), "utf8").replace(/^\uFEFF/, "");
  return csv.trim().split(/\r?\n/).map(l => l.replace('"A,B"', "A;B").split(",").join("\t")).join("\n");
};
check("import: paste the template → preview 6 rows → add → save keeps 9 questions in 3 sections", async () => {
  let c, ex;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); ex = exam(t, c.id); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/exam/" + ex.exam.id);
  await page.waitForSelector(".staff-q");
  const before = await page.locator(".staff-q").count();
  await page.click("#import-open");
  await page.fill("#import-paste", templateTsv());
  await page.click("#import-check");
  await page.waitForSelector("#import-go:not([hidden])");
  eq(await page.locator("#import-result tbody tr").count(), 6);
  eq((await page.textContent("#import-go")).trim(), "เพิ่ม 6 ข้อลงในชุดนี้");
  await page.click("#import-go");
  eq(await page.locator(".staff-q").count(), before + 6);
  assert(await page.isVisible("#staff-dirty"), "unsaved notice");
  await page.click("#ed-save");
  await page.waitForFunction(() => !document.getElementById("staff-dirty") || document.getElementById("staff-dirty").hidden || document.querySelector(".staff-error"), null, { timeout: 5000 });
  eq(await page.locator(".staff-error").count(), 0, await page.locator(".staff-error").allTextContents());
  const qs = t.s.g.ctx.table_("Questions").rows().filter(q => q.examId === ex.exam.id);
  eq(qs.length, before + 6);
  const secs = t.s.g.ctx.table_("Sections").rows().filter(x => x.examId === ex.exam.id).map(x => x.titleTh);
  assert(secs.includes("ส่วนที่ 1 กติกา") && secs.includes("ส่วนที่ 2 ท่า"), "new sections " + secs);
  eq(page.errors, []);
  await t.ctx.close();
});

check("import: row errors listed with row numbers and nothing can be added", async () => {
  let c, ex;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); ex = exam(t, c.id); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/exam/" + ex.exam.id);
  await page.waitForSelector(".staff-q");
  await page.click("#import-open");
  const rows = templateTsv().split("\n");
  rows[2] = rows[2].replace("truefalse", "ใช่หรือไม่");
  rows[4] = rows[4].replace("3±0.1", "ราว ๆ 3");
  await page.fill("#import-paste", rows.join("\n"));
  await page.click("#import-check");
  await page.waitForSelector("#import-errors");
  const errs = (await page.locator("#import-errors li").allTextContents()).map(x => x.trim());
  eq(errs.length, 2);
  assert(/^แถว 3:.*ประเภทข้อ/.test(errs[0]) && /^แถว 5:.*คำตอบ/.test(errs[1]), errs.join(" / "));
  assert(await page.isHidden("#import-go"), "add button hidden while errors remain");
  eq(page.errors, []);
  await t.ctx.close();
});

check("import: the .xlsx template is served; choosing it fills the box and checks it (6 rows ready)", async () => {
  let c, ex;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); ex = exam(t, c.id); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/exam/" + ex.exam.id);
  await page.waitForSelector(".staff-q");
  await page.click("#import-open");
  const tpl = await page.getAttribute("#import-template", "href");
  assert(/templates\/questions-template\.xlsx$/.test(tpl), "template link " + tpl);
  eq((await page.request.get(srv.url + tpl)).status(), 200, "template is served");
  await page.setInputFiles("#import-file", path.join(__dirname, "../../templates/questions-template.xlsx"));
  await page.waitForSelector("#import-go:not([hidden])");
  eq(await page.locator("#import-result tbody tr").count(), 6);
  assert(/questions-template\.xlsx/.test(await page.textContent("#import-file-note")), "file name shown");
  assert((await page.inputValue("#import-paste")).startsWith("section · ส่วน / Part\ttype · ประเภท / Type"), "paste box filled");
  eq(page.errors, []);
  await t.ctx.close();
});

check("import: a CSV file's errors give the sheet's row numbers (blank rows counted); a broken file says so", async () => {
  let c, ex;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); ex = exam(t, c.id); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/exam/" + ex.exam.id);
  await page.waitForSelector(".staff-q");
  await page.click("#import-open");
  await page.setInputFiles("#import-file", { name: "q.csv", mimeType: "text/csv",
    buffer: Buffer.from("\uFEFFsection,type,question_th\r\nส่วน ก,written,อธิบาย\r\n,,\r\nส่วน ก,แบบอื่น,ข้อ\r\n") });
  await page.waitForSelector("#import-errors");
  const errs = (await page.locator("#import-errors li").allTextContents()).map(x => x.trim());
  eq(errs.length, 1);
  assert(/^แถว 4:.*ประเภทข้อ/.test(errs[0]), errs[0]);
  await page.setInputFiles("#import-file", { name: "bad.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("not a zip") });
  await page.waitForSelector("#import-result .staff-error");
  assert(/อ่านไฟล์ไม่ได้/.test(await page.textContent("#import-result .staff-error")), "bad file message");
  assert(await page.isHidden("#import-go"), "nothing to add");
  eq(page.errors, []);
  await t.ctx.close();
});

check("course page: pre/post comparison appears once there is a post-test", async () => {
  let c, pre, post;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); pre = exam(t, c.id, { open: true }); post = exam(t, c.id, { open: true, kind: "post" });
    submitted(t, c, post, "สมหญิง ตั้งใจ", "b@example.com"); } });
  await t.page.goto(srv.url + "#staff/course/" + c.id);
  await t.page.waitForSelector("#prepost-summary");
  eq((await t.page.textContent("#prepost-summary")).trim(), "ยังไม่มีผู้ที่ทำทั้งแบบทดสอบก่อนและหลังอบรม");
  const heads = (await t.page.locator("#prepost th").allTextContents()).map(x => x.trim());
  eq(heads, ["ชื่อ–สกุล", "หน่วยงาน", "ก่อนอบรม", "หลังอบรม", "เปลี่ยนแปลง (จุดร้อยละ)", "ผลหลังอบรม"]);
  assert(/สมหญิง ตั้งใจ/.test(await t.page.textContent("#prepost")), "person listed");
  eq(t.page.errors, []);
  await t.ctx.close();
});

async function layout(page, label) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(over <= 0, `${label}: horizontal overflow ${over}px`);
  const small = await page.evaluate(() => {
    const bad = [];
    document.querySelectorAll(".panel:not([hidden]) a, .panel:not([hidden]) button, .panel:not([hidden]) select, .panel:not([hidden]) .choice, .panel:not([hidden]) input:not([type=radio]):not([type=checkbox]):not([type=file]), .panel:not([hidden]) textarea").forEach(el => {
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
      const t = await newPage({ width, scheme, seed: t => { c = course(t); draft = exam(t, c.id); open = exam(t, c.id, { open: true, kind: "post" });
        submitted(t, c, open, "สมหญิง ตั้งใจเรียนมากมาย", "graded.long.address@example.com");
        t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดีมากมายหลายคำ", email: "somchai.long.address@example.com", org: "สมาคมกีฬาทางน้ำสมมุติแห่งประเทศไทย" }] }, t.admin);
        const sc = t.s.call("examSettings", { id: open.exam.id, sharedOn: true }, t.admin).data.sharedCode;
        t.s.call("enterShared", { code: sc, name: "ผู้สอบลงทะเบียนเองหน้างาน", email: "walk.in.long.address@example.com" }); } });
      const { page } = t;
      const shot = name => page.screenshot({ path: path.join(SHOTS, `staff-${width}-${scheme}-${name}.png`), fullPage: true });
      await page.goto(srv.url + "#staff");
      await page.waitForSelector("#login-email");
      await layout(page, "signin"); await shot("signin");
      await page.evaluate(tok => localStorage.setItem("tl.staffToken", JSON.stringify(tok)), t.admin);
      await page.goto(srv.url + "#staff");
      await page.reload();
      await viewIs(page, "courses");
      await layout(page, "courses"); await shot("courses");
      await page.goto(srv.url + "#staff/course/" + c.id);
      await viewIs(page, "course");
      await page.waitForSelector("#prepost-summary");
      await layout(page, "course"); await shot("course");
      await page.goto(srv.url + "#staff/exam/" + draft.exam.id);
      await viewIs(page, "exam");
      await page.waitForSelector(".staff-q");
      await page.click("#import-open");
      await page.fill("#import-paste", templateTsv().split("\n").slice(0, 3).join("\n") + "\nchoice\tผิด");
      await page.click("#import-check");
      await page.waitForSelector("#import-errors");
      await layout(page, "editor"); await shot("editor");
      await page.goto(srv.url + "#staff/exam/" + open.exam.id);
      await viewIs(page, "exam");
      await page.waitForSelector("#keys-save");
      await layout(page, "keys"); await shot("keys");
      await page.goto(srv.url + "#staff/exam/" + draft.exam.id + "/settings");
      await page.waitForSelector("#shared-on");
      await page.click("#shared-on");
      await page.waitForSelector("#shared-code");
      await layout(page, "settings"); await shot("settings");
      await page.goto(srv.url + "#staff/exam/" + open.exam.id + "/people");
      await page.waitForSelector(".staff-from-shared");
      await layout(page, "people"); await shot("people");
      await page.setInputFiles("#cand-file", FIX("people.xlsx"));
      await page.waitForSelector(".staff-cand-preview");
      await layout(page, "people-file"); await shot("people-file");
      await page.goto(srv.url + "#staff/exam/" + open.exam.id + "/live");
      await page.waitForSelector(".live-row");
      await layout(page, "live"); await shot("live");
      await page.goto(srv.url + "#staff/exam/" + open.exam.id + "/grade");
      await page.waitForSelector(".grade-item");
      await layout(page, "grade"); await shot("grade");
      await page.goto(srv.url + "#staff/exam/" + open.exam.id + "/report");
      await page.waitForSelector("#report-people-fold");
      await page.click("#report-items-fold > summary"); await page.click("#report-people-fold > summary");
      await page.waitForSelector("#report-people");
      await layout(page, "report"); await shot("report");
      await page.goto(srv.url + "#staff/staff");
      await viewIs(page, "staff");
      await layout(page, "staff"); await shot("staff");
      eq(page.errors, [], "console/page errors");
      await t.ctx.close();
    });
  }
}


check("course page: registration on gives a link; a new link asks first and stops the old one", async () => {
  let c;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); } });
  const { page } = t;
  await page.goto(srv.url + "#staff/course/" + c.id);
  await page.waitForSelector("#reg-on");
  eq(await page.locator("#reg-link").count(), 0, "no link while off");
  await page.check("#reg-on");
  await page.waitForSelector("#reg-link");
  const link = await page.inputValue("#reg-link");
  const m = /\?reg=([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})#exam$/.exec(link);
  assert(m, "link " + link);
  eq(t.s.call("regInfo", { reg: m[1] }).data.open, true, "the link works");
  await page.fill("#reg-until", "2026-12-10T17:00");
  await page.click("#reg-until-save");
  for (let i = 0; i < 20 && !t.s.call("courses", {}, t.admin).data[0].reg.until; i++) await page.waitForTimeout(100);
  eq(t.s.call("courses", {}, t.admin).data[0].reg.until, await page.evaluate(() => new Date("2026-12-10T17:00").getTime()), "closing time saved");
  await page.click("#reg-renew");
  await page.waitForSelector("#confirm-dialog[open]");
  assert(/ใช้ไม่ได้/.test(await page.textContent("#confirm-dialog")), "warns the old link stops");
  await page.click("#confirm-ok");
  await page.waitForFunction(old => document.getElementById("reg-link") && document.getElementById("reg-link").value !== old, link);
  eq(t.s.call("regInfo", { reg: m[1] }).error, "bad_code", "old link stopped");
  await page.uncheck("#reg-on");
  await page.waitForFunction(() => !document.getElementById("reg-link"));
  eq(t.s.call("courses", {}, t.admin).data[0].reg.on, false);
  eq(page.errors, []);
  await t.ctx.close();
});

check("people tab marks self-registered people", async () => {
  let e;
  const t = await newPage({ as: OWNER, seed: t => {
    const c = course(t); e = exam(t, c.id);
    const reg = t.s.call("regSettings", { courseId: c.id, on: true }, t.admin).data.reg;
    t.s.call("register", { reg: reg.code, name: "สมหญิง ใจดี", email: "som@example.com", org: "สโมสรสมมุติ" });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "คน รายชื่อ", email: "list@example.com" }] }, t.admin);
  } });
  await peopleTab(t, e.exam.id);
  await t.page.waitForSelector(".staff-cand-name");
  const row = name => t.page.locator("tr", { hasText: name });
  eq(await row("สมหญิง ใจดี").locator(".staff-from-reg").count(), 1, "registered chip");
  assert(/ลงทะเบียนเอง/.test(await row("สมหญิง ใจดี").textContent()), "chip text");
  eq(await row("คน รายชื่อ").locator(".staff-from-reg").count(), 0, "listed person: no chip");
  eq(t.page.errors, []);
  await t.ctx.close();
});

/* ---- people from an Excel file (js/xlsx-read.js) + send codes at once ---- */

check("people from an .xlsx file: columns found by their headings, preview, add and send codes at once", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); e = exam(t, c.id, { open: true }); } });
  await peopleTab(t, e.exam.id);
  const tpl = await t.page.getAttribute("#cand-template", "href");
  assert(/templates\/people-template\.xlsx$/.test(tpl), "template link " + tpl);
  eq((await t.page.request.get(srv.url + tpl)).status(), 200, "template is served");
  assert(await t.page.isChecked("#cand-send-now"), "send at once is ticked by default");
  await t.page.setInputFiles("#cand-file", FIX("people.xlsx"));
  await t.page.waitForSelector(".staff-cand-preview");
  const prev = await t.page.textContent(".staff-cand-preview");
  assert(prev.includes("ann@example.com") && prev.includes("Ann & <Co>") && prev.includes("สโมสร ก"), prev);
  eq(await t.page.locator(".staff-cand-preview tbody tr").count(), 3, "heading row dropped");
  assert(/people\.xlsx/.test(await t.page.textContent("#cand-file-note")), "file name shown");
  assert(/เพิ่ม 3 คนและส่งโค้ด/.test(await t.page.textContent("#cand-add")), await t.page.textContent("#cand-add"));
  const before = t.s.g.mails.length;
  await t.page.click("#cand-add");
  await t.page.waitForSelector(".staff-cand-result");
  const res = await t.page.textContent(".staff-cand-result");
  assert(/เพิ่มแล้ว 3 คน/.test(res) && /ส่งโค้ดแล้ว 3 คน/.test(res), res);
  eq(t.s.g.mails.length - before, 3, "three invite mails");
  assert(t.s.g.mails.slice(before).every(m => /^<!doctype html>/i.test(m.htmlBody)), "HTML mails");
  await t.page.waitForFunction(() => document.querySelectorAll(".staff-cand").length === 3);
  eq(await t.page.locator(".staff-code", { hasText: "••••-" }).count(), 3, "everyone has a code");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("people file: untick send-at-once → added only; a CSV file works; a broken file says so", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); e = exam(t, c.id, { open: true }); } });
  await peopleTab(t, e.exam.id);
  await t.page.uncheck("#cand-send-now");
  await t.page.setInputFiles("#cand-file", { name: "list.csv", mimeType: "text/csv",
    buffer: Buffer.from("﻿ชื่อ,อีเมล,หน่วยงาน\r\n\"Doe, Jane\",jane@example.com,ทีม ก\r\n") });
  await t.page.waitForSelector(".staff-cand-preview");
  assert((await t.page.textContent(".staff-cand-preview")).includes("Doe, Jane"), "quoted comma kept");
  eq((await t.page.textContent("#cand-add")).trim(), "เพิ่ม 1 คน");
  const before = t.s.g.mails.length;
  await t.page.click("#cand-add");
  await t.page.waitForSelector(".staff-cand-result");
  eq(t.s.g.mails.length, before, "no mail");
  await t.page.setInputFiles("#cand-file", { name: "bad.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("not a zip") });
  await t.page.waitForSelector(".staff-error");
  assert(/อ่านไฟล์ไม่ได้/.test(await t.page.textContent(".staff-error")), await t.page.textContent(".staff-error"));
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("send at once in batches: 45 people → codes sent in 2 calls, progress shown", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); e = exam(t, c.id, { open: true }); } });
  await peopleTab(t, e.exam.id);
  const calls = [];
  t.page.on("request", r => { if (r.method() === "POST" && /sendCodes/.test(r.postData() || "")) calls.push(JSON.parse(r.postData()).payload.ids.length); });
  const lines = Array.from({ length: 45 }, (_, i) => "คน " + (i + 1) + "\tp" + (i + 1) + "@example.com");
  await t.page.fill("#cand-paste", lines.join("\n"));
  await t.page.click("#cand-check");
  await t.page.waitForSelector("#cand-add");
  await t.page.click("#cand-add");
  await t.page.waitForSelector(".staff-cand-result", { timeout: 20000 });
  assert(/ส่งโค้ดแล้ว 45 คน/.test(await t.page.textContent(".staff-cand-result")), await t.page.textContent(".staff-cand-result"));
  eq(calls, [40, 5]);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("dashboard: admin sidebar has overview, courses, system (pending count), account; numbers on the overview; current page marked", async () => {
  let c1;
  const t = await newPage({ as: OWNER, seed: t => {
    c1 = course(t, "หลักสูตรหนึ่ง"); exam(t, c1.id, { open: true });
    t.s.call("addCandidates", { courseId: c1.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com" }, { name: "สมหญิง รักน้ำ", email: "b@example.com" }] }, t.admin);
    signUp(t, "new1@example.com", "คนใหม่ หนึ่ง");
  } });
  const { page } = t;
  await page.goto(srv.url + "#staff");
  await viewIs(page, "courses");
  await page.waitForSelector("#dash-n-courses");
  eq(await page.locator(".dash-group-title").allTextContents(), ["หลักสูตร", "จัดการระบบ", "บัญชีของฉัน"], "no title over the single overview link");
  { const links = await page.$$eval("#dash-nav .dash-link", (as) => as.map((a) => !!a.querySelector(".dash-ic svg")));
    assert(links.length >= 7 && links.every(Boolean), "every sidebar link has an icon"); }
  eq(await page.textContent("#dash-n-courses .dash-stat-n"), "1");
  eq(await page.textContent("#dash-n-open .dash-stat-n"), "1");
  eq(await page.textContent("#dash-n-examinees .dash-stat-n"), "2");
  assert((await page.textContent(".staff-course")).includes("ผู้เข้าสอบ 2 คน"), "examinees on the card");
  assert(await page.isVisible(".staff-course .staff-chip-open"), "open chip");
  eq(await page.getAttribute("#dash-overview", "aria-current"), "page");
  eq(await page.textContent("#dash-pending"), "รออนุมัติ (1)");
  await page.click(`#dash-nav a[href="#staff/course/${c1.id}"]`);
  await viewIs(page, "course");
  eq(await page.getAttribute(`#dash-nav a[href="#staff/course/${c1.id}"]`, "aria-current"), "page");
  eq(await page.locator('#dash-nav [aria-current="page"]').count(), 1);
  await page.click("#dash-pending");
  await viewIs(page, "staff");
  await page.waitForSelector("#staff-pending");
  eq(await page.getAttribute("#dash-pending", "aria-current"), "page");
  await page.click("#dash-new-course");
  await page.waitForSelector("#course-nameTh:visible");
  eq(await page.getAttribute("#dash-new-course", "aria-current"), "page");
  eq(page.errors, []);
  await t.ctx.close();
});

check("dashboard: a proctor gets no system group; a phone folds the menu behind one button naming the current page", async () => {
  let c1;
  const t = await newPage({ as: "p1@example.com", width: 320, height: 700, seed: t => {
    c1 = course(t, "หลักสูตรหนึ่ง"); course(t, "หลักสูตรสอง");
    t.s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: [c1.id] }, t.admin);
  } });
  const { page } = t;
  await page.goto(srv.url + "#staff/staff");
  await page.waitForSelector(".staff-error");
  eq(await page.locator("#dash-pending, #staff-people-link, #dash-new-course").count(), 0);
  await page.goto(srv.url + "#staff");
  await viewIs(page, "courses");
  await page.waitForSelector("#dash-n-courses");
  eq(await page.locator('#dash-nav a[href^="#staff/course/"]').count(), 1, "only the proctor's course in the menu");
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll");
  // phone: one menu button naming the current page; the list opens below it, full names, one per line
  eq(await page.isVisible("#dash-nav"), false, "menu list folded on a phone");
  eq(await page.getAttribute("#dash-menu-btn", "aria-expanded"), "false");
  assert((await page.textContent("#dash-menu-btn")).includes("ภาพรวม"), "button names the current page");
  assert((await page.locator("#dash-menu-btn").boundingBox()).height >= 44, "menu button tap size");
  await page.click("#dash-menu-btn");
  eq(await page.getAttribute("#dash-menu-btn", "aria-expanded"), "true");
  eq(await page.isVisible("#dash-nav"), true);
  await page.screenshot({ path: path.join(SHOTS, "staff-320-menu-open.png") });
  const box = await page.locator("#dash-overview").boundingBox();
  assert(box.height >= 44, "menu item tap size " + box.height);
  const c1box = await page.locator(`#dash-nav a[href="#staff/course/${c1.id}"]`).boundingBox();
  assert(c1box.width > box.width * 0.9 && c1box.x + c1box.width <= 320, "items stacked full width " + JSON.stringify(c1box));
  await page.keyboard.press("Escape");
  eq(await page.isVisible("#dash-nav"), false, "Escape folds it");
  await page.click("#dash-menu-btn");
  await page.click(`#dash-nav a[href="#staff/course/${c1.id}"]`);
  await viewIs(page, "course");
  eq(await page.isVisible("#dash-nav"), false, "folded again after choosing a page");
  assert((await page.textContent("#dash-menu-btn")).includes("หลักสูตรหนึ่ง"), "button now names the course");
  eq(page.errors, []);
  await t.ctx.close();
});

check("dashboard: names follow the page language; long email on one line; team details on their own lines; wide page on PC", async () => {
  let c1, e1;
  const mgr = "a.very.long.course.manager.address@thaiaquatics-example.or.th";
  const t = await newPage({ as: mgr, width: 1920, height: 1000, seed: t => {
    c1 = course(t, "หลักสูตรหนึ่ง");
    exam(t, c1.id);
    t.s.call("saveStaff", { email: mgr, name: "สมาคมสมมุติแห่งประเทศไทย", role: "manager", courses: [c1.id] }, t.admin);
    t.s.call("saveCourseMember", { courseId: c1.id, email: "p1@example.com", name: "Pat Proctor", role: "proctor" }, t.admin);
  } });
  const { page } = t;
  await page.goto(srv.url + "?lang=en#staff");
  await viewIs(page, "courses");
  await page.waitForSelector(".staff-course");
  eq(await page.textContent(`#dash-nav a[href="#staff/course/${c1.id}"]`), "Artistic Swimming Judges", "menu in English");
  eq(await page.textContent(".staff-course .staff-course-name"), "Artistic Swimming Judges", "card title in English");
  eq(await page.textContent(".staff-course .staff-sub"), "หลักสูตรหนึ่ง", "the other language below");
  const em = page.locator(".dash-email");
  eq(await em.getAttribute("title"), mgr, "full email on hover");
  const lh = await em.evaluate(el => [el.getBoundingClientRect().height, parseFloat(getComputedStyle(el).lineHeight)]);
  assert(lh[0] <= lh[1] * 1.2, "email on one line " + lh);
  const main = await page.locator("#dash-main").boundingBox();
  assert(main.width >= 760, "content wide enough on PC " + main.width);
  await page.click(`#dash-nav a[href="#staff/course/${c1.id}"]`);
  await viewIs(page, "course");
  await page.waitForSelector(`[data-member="p1@example.com"]`);
  eq(await page.textContent("#staff-root h2"), "Artistic Swimming Judges", "course title in English");
  eq(await page.textContent(".staff-exam-card .exam-card-title"), "Pre-test", "exam title in English");
  const lines = await page.locator(`[data-member="p1@example.com"] .staff-person-line`).allTextContents();
  eq(lines.slice(0, 2), ["p1@example.com", "Proctor"], "email, then role, each on its own line");
  await page.click("#lang-btn");
  await page.waitForFunction(() => document.querySelector("#staff-root h2") && document.querySelector("#staff-root h2").textContent === "หลักสูตรหนึ่ง");
  eq(await page.textContent(`#dash-nav a[href="#staff/course/${c1.id}"]`), "หลักสูตรหนึ่ง", "menu back in Thai");
  eq(page.errors, []);
  await t.ctx.close();
});

check("my details: the sidebar link opens the form; saving renames the person in the menu and on the staff list", async () => {
  const t = await newPage({ as: OWNER, seed: t => { t.s.call("updateProfile", { name: "สมาคมสมมุติ", org: "" }, t.admin); } });
  await t.page.goto(srv.url + "#staff");
  await viewIs(t.page, "courses");
  eq(await t.page.textContent(".dash-name"), "สมาคมสมมุติ");
  await t.page.click("#staff-profile-link");
  await viewIs(t.page, "profile");
  eq(await t.page.inputValue("#prof-user"), OWNER);
  eq(await t.page.getAttribute("#staff-profile-link", "aria-current"), "page");
  await t.page.fill("#prof-name", "");
  await t.page.click("#prof-save");
  await t.page.waitForSelector(".staff-error");
  await t.page.fill("#prof-name", "สมศักดิ์ ผู้ดูแล");
  await t.page.fill("#prof-org", "สมาคมสมมุติ");
  await t.page.click("#prof-save");
  await t.page.waitForFunction(() => document.querySelector(".dash-name").textContent === "สมศักดิ์ ผู้ดูแล");
  eq(t.s.g.ctx.table_("Accounts").get(OWNER).org, "สมาคมสมมุติ");
  eq(await t.page.getAttribute("#staff-profile-link", "aria-current"), "page", "still marked after the menu is redrawn");
  eq(t.page.errors, []);
  await t.ctx.close();
});

/* ---------- roadmap item 8 (owner 2026-12-17, approved mockup): wide dashboard, folding sidebar, course page in two columns,
   people tab with search, filters and a selection count ---------- */
check("wide dashboard: course page has a head with actions, number tiles and two columns on PC; the sidebar folds to icons and stays folded", async () => {
  let c, e;
  const t = await newPage({ as: OWNER, width: 1366, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com" }, { name: "สมหญิง รักน้ำ", email: "b@example.com" }] }, t.admin);
  } });
  const { page } = t;
  await page.goto(srv.url + "#staff/course/" + c.id);
  await viewIs(page, "course");
  await page.waitForSelector("#course-stats");
  assert((await page.locator("main").boundingBox()).width > 1250, "the page uses the wide screen");
  eq(await page.textContent("#course-n-exams .dash-stat-n"), "1");
  eq(await page.textContent("#course-n-examinees .dash-stat-n"), "2");
  assert(await page.isVisible(".course-head #course-edit-btn"), "edit button in the head");
  const main = await page.locator(".course-main").boundingBox(), side = await page.locator(".course-side").boundingBox();
  assert(side.x > main.x + main.width - 1 && Math.abs(side.y - main.y) < 2, "two columns " + JSON.stringify([main, side]));
  eq(await page.locator(".course-side #course-team, .course-side #reg-card").count(), 2, "team and registration on the right");
  assert(await page.isVisible(`.staff-exam-card a[href="#staff/exam/${e.exam.id}/people"]`), "a shortcut to the people tab");
  await page.click("#course-new-exam-btn");
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === "exam-new-kind");
  // fold the sidebar: icons only, names stay for screen readers and as a tooltip; remembered after a reload
  assert(await page.isVisible("#dash-fold"));
  eq(await page.getAttribute("#dash-fold", "aria-pressed"), "false");
  await page.click("#dash-fold");
  await page.waitForSelector(".dash.is-mini");
  eq(await page.getAttribute("#dash-fold", "aria-pressed"), "true");
  assert((await page.locator(".dash-side").boundingBox()).width < 100, "narrow sidebar");
  eq(await page.getAttribute("#dash-overview", "title"), "ภาพรวม");
  assert((await page.locator("#dash-overview .dash-link-text").boundingBox()).width <= 1, "names hidden (kept for screen readers)");
  await page.reload();
  await viewIs(page, "course");
  await page.waitForSelector(".dash.is-mini");
  await page.click("#dash-fold");
  eq(await page.locator(".dash.is-mini").count(), 0);
  await page.screenshot({ path: path.join(SHOTS, "staff-course-wide.png") });
  // phones: one column, no fold button, no sideways scroll
  await page.setViewportSize({ width: 390, height: 800 });
  eq(await page.isVisible("#dash-fold"), false);
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll");
  eq(page.errors, []);
  await t.ctx.close();
});

check("people tab: search and the filter chips narrow the list; select all ticks only the people shown; the count follows; no sideways table on PC", async () => {
  let c, e, ids;
  const t = await newPage({ as: OWNER, width: 1366, seed: t => {
    c = course(t); e = exam(t, c.id, { open: true });
    t.s.call("addCandidates", { courseId: c.id, rows: [{ name: "สมชาย ใจดี", email: "a@example.com", org: "สโมสรหนึ่ง" },
      { name: "สมหญิง รักน้ำ", email: "b@example.com" }, { name: "วิไล ว่ายเก่ง", email: "c@example.com" }] }, t.admin);
    ids = t.s.call("candidates", { courseId: c.id }, t.admin).data.map(x => x.id);
    t.s.call("sendCodes", { courseId: c.id, ids: ids.slice(0, 2) }, t.admin);
  } });
  const { page } = t;
  await peopleTab(t, e.exam.id);
  await page.waitForSelector("tr[data-cand]");
  const shown = () => page.locator("tr[data-cand]:visible").count();
  eq(await shown(), 3);
  await page.fill("#cand-search", "สมหญิง");
  eq(await shown(), 1, "search by name");
  await page.fill("#cand-search", "สโมสร");
  eq(await shown(), 1, "search by organisation");
  await page.fill("#cand-search", "");
  eq(await shown(), 3);
  assert((await page.textContent('#cand-filter [data-filter="nocode"]')).includes("1"), "count on the chip");
  await page.click('#cand-filter [data-filter="nocode"]');
  eq(await page.getAttribute('#cand-filter [data-filter="nocode"]', "aria-pressed"), "true");
  eq(await shown(), 1, "only the person without a code");
  await page.check("#cand-all");
  eq((await page.textContent("#cand-picked")).trim(), "เลือก 1 คน");
  await page.click('#cand-filter [data-filter="all"]');
  eq(await page.locator("tr[data-cand] input[type=checkbox]:checked").count(), 1, "select all ticked only the person shown");
  await page.fill("#cand-search", "ไม่มีใครชื่อนี้");
  assert(await page.isVisible("#cand-nomatch"), "a note when nobody matches");
  await page.fill("#cand-search", "");
  await page.screenshot({ path: path.join(SHOTS, "staff-people-wide.png") });
  eq(await page.$eval("#cand-list .staff-table-wrap", w => [w.scrollWidth, w.clientWidth]).then(([a, b]) => a <= b + 1), true, "table fits on a PC");
  await page.setViewportSize({ width: 390, height: 800 });
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll on a phone");
  eq(await page.$eval("#cand-list .staff-table-wrap", w => w.scrollWidth <= w.clientWidth + 1), true, "rows become cards on a phone");
  await page.screenshot({ path: path.join(SHOTS, "staff-people-390.png"), fullPage: true });
  eq(page.errors, []);
  await t.ctx.close();
});

check("exam editor on a wide screen: question list, the edit cards and a live preview of the question being edited", async () => {
  let c, ex;
  const t = await newPage({ as: OWNER, seed: t => { c = course(t); ex = exam(t, c.id); } });
  const { page } = t;
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto(srv.url + "#staff/exam/" + ex.exam.id);
  await page.waitForSelector(".staff-q");
  const nq = await page.locator(".staff-q").count();
  assert(nq >= 2, "the sample exam has 2+ questions");
  const w = sel => page.$eval(sel, e => e.getBoundingClientRect().width).catch(() => 0);
  assert(await w("#ed-list") > 1 && await w("#ed-live") > 1, "list and preview shown on a 24-inch screen");
  eq(await page.locator("#ed-list [data-q]").count(), nq, "one list entry per question");
  const x = sel => page.$eval(sel, e => e.getBoundingClientRect().left);
  assert(await x("#ed-list") < await x(".ed-main") && await x(".ed-main") < await x("#ed-live"), "list | edit | preview");
  await page.waitForSelector("#ed-live .exam-q");
  eq(await page.locator("#ed-live .exam-q").count(), 1, "the preview shows one question");
  assert((await page.textContent("#ed-live .exam-q-legend")).includes("1"), "question 1 first");
  await page.locator("#ed-list [data-q]").nth(1).click();
  await page.waitForFunction(() => document.querySelectorAll(".staff-q")[1].classList.contains("is-cur"));
  eq(await page.getAttribute("#ed-list [aria-current=true]", "data-q"), await page.locator(".staff-q").nth(1).getAttribute("data-uid"));
  assert((await page.textContent("#ed-live .exam-q-legend")).includes("2"), "preview follows the list");
  await page.locator(".staff-q").nth(1).locator("[data-f=textTh]").fill("คำถามทดลองตัวอย่างสด");
  await page.waitForFunction(() => document.getElementById("ed-live").textContent.includes("คำถามทดลองตัวอย่างสด"));
  await page.waitForFunction(() => document.querySelector("#ed-list [aria-current=true]").textContent.includes("คำถามทดลอง"));
  await page.locator(".staff-q").nth(0).locator("[data-f=textEn]").focus();
  await page.waitForFunction(() => document.querySelectorAll(".staff-q")[0].classList.contains("is-cur"), null, { timeout: 3000 });
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll at 1920");
  await page.screenshot({ path: path.join(SHOTS, "staff-editor-1920.png") });
  await page.setViewportSize({ width: 1366, height: 900 });
  assert(await w("#ed-list") > 1, "list stays at 1366");
  eq(await w("#ed-live"), 0, "no side preview at 1366 (the preview button still works)");
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll at 1366");
  await page.setViewportSize({ width: 1024, height: 768 });
  eq(await w("#ed-list"), 0, "no list at 1024: the edit cards keep the room");
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll at 1024");
  await page.setViewportSize({ width: 390, height: 800 });
  eq(await w("#ed-list"), 0, "no list on a phone");
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scroll at 390");
  eq(page.errors, []);
  await t.ctx.close();
});

check("close browser + server", async () => { await browser.close(); await srv.close(); });

run("e2e/staff").then(f => process.exit(f ? 1 : 0));
