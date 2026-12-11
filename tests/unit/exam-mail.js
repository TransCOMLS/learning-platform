"use strict";
/* Exam backend: branded HTML mails (same layout as the main site's emails), plain text kept as the fallback. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const cfg = (() => {
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "../../js/config.js"), "utf8"), box);
  return box.window.APP_CONFIG;
})();

function invited(name) {
  const s = world();
  const r = s.call("addCandidates", { courseId: s.courseId, rows: [{ name: name || "สมชาย ใจดี", email: "somchai@example.com", org: "สโมสร ก" }] }, s.admin);
  if (!r.ok) throw new Error(r.error);
  s.added = r.data;
  s.call("sendCodes", { courseId: s.courseId, ids: r.data.ids }, s.admin);
  s.mail = s.g.mails.find(m => m.to === "somchai@example.com");
  return s;
}

check("addCandidates returns the ids it added (for sending at once)", () => {
  const s = world();
  const r = s.call("addCandidates", { courseId: s.courseId, rows: [
    { name: "ก", email: "a@example.com" }, { name: "ข", email: "bad" }, { name: "ค", email: "c@example.com" }] }, s.admin).data;
  eq(r.added, 2);
  const list = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  eq(r.ids, list.map(p => p.id));
});

check("invite mail: HTML in the main site's layout, with the code, the button link and the course", () => {
  const s = invited();
  const m = s.mail, html = m.htmlBody, code = codeIn(m);
  assert(typeof html === "string" && /^<!doctype html>/i.test(html), "htmlBody is a whole page");
  assert(typeof m.body === "string" && m.body.includes(code), "plain-text fallback kept");
  assert(html.includes("https://learn.prathaitranslation.com/img/crest-160.png"), "crest in the header");
  assert(html.includes("TransCOM Learning Platform"), "platform name");
  assert(html.includes(">" + code + "<"), "code shown on its own");
  assert(html.includes('href="https://learn.prathaitranslation.com/#exam"'), "button link");
  assert(html.includes("หลักสูตรผู้ตัดสินว่ายน้ำลีลา") && html.includes("Artistic Swimming Judges"), "course names");
  assert(html.includes("เรียน สมชาย ใจดี") && html.includes("Dear สมชาย ใจดี"), "greeting in both languages");
  assert(/ผู้ควบคุมข้อมูลส่วนบุคคล/.test(html) && /data controller/.test(html), "controller notice");
  assert(html.includes("https://learn.prathaitranslation.com/#privacy"), "privacy link");
  assert(/max-width:600px/.test(html) && /role="presentation"/.test(html), "600px table layout");
  assert(!/<script|<style/i.test(html), "inline styles only");
});

check("invite mail dates: Thai in the Buddhist era, English in the Common era", () => {
  const html = invited().mail.htmlBody;
  assert(html.includes("11–15 ธ.ค. 2569"), "Thai course dates");
  assert(html.includes("11–15 Dec 2026"), "English course dates");
  assert(!/2026-12-1[15]/.test(html), "no ISO dates in the HTML");
});

check("invite mail footer carries the shop's contacts from js/config.js, as plain text", () => {
  const html = invited().mail.htmlBody, c = cfg.contact;
  assert(html.includes(c.phoneDisplay), "phone");
  assert(html.includes(c.email), "email");
  assert(html.includes(c.lineId), "LINE");
  assert(html.includes(c.hours), "hours");
  assert(html.includes(cfg.mainSiteUrl.replace(/^https:\/\/|\/$/g, "")), "main site");
  assert(!/href="(tel:|mailto:|https:\/\/line\.me)/.test(html), "no tel / mailto / LINE links");
});

/* Gmail bounced the 11 Dec invites as likely spam (owner 2026-12-11): a code inside a link, hidden text and many links
   look like phishing. The code is only shown as text; the mail carries few links and no hidden preheader. */
check("invite mail looks less like phishing: no code in any link, no hidden text, at most 3 links", () => {
  const m = invited().mail, html = m.htmlBody, code = codeIn(m);
  assert(!html.includes("?code=") && !m.body.includes("?code="), "no code in links (HTML or text)");
  const hrefs = html.match(/href="[^"]*"/g) || [];
  assert(!hrefs.some(h => h.includes(code)), "code never in an href");
  assert(hrefs.length <= 3, "links: " + hrefs.join(" "));
  assert(!/display:\s*none|opacity:\s*0|color:\s*transparent/.test(html), "no hidden preheader");
  assert(m.body.includes("https://learn.prathaitranslation.com/#exam"), "plain text tells where to go");
});

check("invite subject never carries the course name (Gmail bounced every mail once one subject was flagged)", () => {
  const m = invited().mail;
  eq(m.subject, "โค้ดเข้าสอบของคุณ · Your exam code");
  assert(m.body.includes("“"), "course name still in the text");
});

check("sendCodes pauses between mails so a batch does not leave in one burst", () => {
  const s = world();
  const pauses = [];
  s.g.ctx.Utilities.sleep = ms => pauses.push(ms);
  const r = s.call("addCandidates", { courseId: s.courseId, rows: [
    { name: "ก", email: "a@example.com" }, { name: "ข", email: "b@example.com" }, { name: "ค", email: "c@example.com" }] }, s.admin).data;
  eq(s.call("sendCodes", { courseId: s.courseId, ids: r.ids }, s.admin).data.sent, 3);
  eq(pauses.length, 2, "a pause between mails, none before the first");
  assert(pauses.every(ms => ms >= 1000), "at least a second: " + pauses);
});

check("invite mail escapes the person's name", () => {
  const html = invited('<b>"แอบ"</b> & co').mail.htmlBody;
  assert(!html.includes("<b>\"แอบ\"</b>"), "raw tags");
  assert(html.includes("&lt;b&gt;&quot;แอบ&quot;&lt;/b&gt; &amp; co"), "escaped");
});

check("staff sign-in code mail uses the same layout", () => {
  const s = world();
  const m = s.g.mails[0];
  const code = /(\d{6})/.exec(m.subject)[1];
  assert(m.htmlBody && /^<!doctype html>/i.test(m.htmlBody), "html");
  assert(m.htmlBody.includes(">" + code + "<"), "code shown");
  assert(/10 นาที/.test(m.htmlBody) && /10 minutes/.test(m.htmlBody), "validity in both languages");
  assert(/10 นาที/.test(m.body), "plain text kept");
});

/* ---------- staff invites (owner 2026-12-09: "the system emails the proctor invite") ---------- */
check("saveStaff with invite: one mail to the proctor with role, course, organiser, dates and the sign-in link", () => {
  const s = world();
  const before = s.g.mails.length;
  const r = s.call("saveStaff", { email: "Proc@Example.com", name: "คุมสอบ ทดสอบ", role: "proctor", courses: [s.courseId], invite: true }, s.admin);
  eq(r.ok, true);
  eq(r.data.invited, true);
  eq(s.g.mails.length, before + 1);
  const m = s.g.mails[s.g.mails.length - 1];
  eq(m.to, "proc@example.com");
  assert(/เชิญ/.test(m.subject) && /invit/i.test(m.subject), "Thai + English subject: " + m.subject);
  for (const want of ["ผู้คุมสอบ", "Proctor", "หลักสูตรผู้ตัดสินว่ายน้ำลีลา", "Artistic Swimming Judges", "สมาคมสมมุติ",
    "https://learn.prathaitranslation.com/#login", "คุมสอบ ทดสอบ"]) {
    assert(m.htmlBody.includes(want), "html has " + want);
    assert(m.body.includes(want), "plain text has " + want);
  }
  assert(/รับรหัสทางอีเมล/.test(m.body), "first-time steps: get a code by email");
  assert(!/\b\d{6}\b/.test(m.body.replace(/https?:\S+/g, "")), "no sign-in code in the invite");
  const row = s.call("staffList", {}, s.admin).data.find(p => p.email === "proc@example.com");
  assert(row.invitedAt > 0, "invitedAt kept for the list");
});

check("saveStaff without invite sends nothing; removing never mails; an admin invite says all courses", () => {
  const s = world();
  const before = s.g.mails.length;
  eq(s.call("saveStaff", { email: "a@example.com", role: "proctor", courses: [s.courseId] }, s.admin).data.invited, false);
  eq(s.call("saveStaff", { email: "a@example.com", role: "none", invite: true }, s.admin).ok, true);
  eq(s.g.mails.length, before, "no mail");
  s.call("saveStaff", { email: "b@example.com", role: "admin", courses: [], invite: true }, s.admin);
  const m = s.g.mails[s.g.mails.length - 1];
  eq(m.to, "b@example.com");
  assert(m.body.includes("ผู้ดูแลระบบ") && m.body.includes("ทุกหลักสูตร") && m.body.includes("every course"), "admin wording");
});

check("saveStaff invite: someone with a password is told to sign in with it; a failed mail is reported, the save stands", () => {
  const s = world();
  s.call("saveStaff", { email: "proc@example.com", role: "proctor", courses: [s.courseId] }, s.admin);
  s.call("requestCode", { email: "proc@example.com" });
  const v = s.call("verifyCode", { email: "proc@example.com", code: s.g.lastCode() }).data;
  eq(s.call("setPassword", { password: "correct horse 1" }, v.token).ok, true);
  s.call("saveStaff", { email: "proc@example.com", role: "proctor", courses: [s.courseId], invite: true }, s.admin);
  const m = s.g.mails[s.g.mails.length - 1];
  assert(/รหัสผ่านเดิม/.test(m.body) && /existing password/.test(m.body), "uses the existing password");
  s.g.ctx.MailApp.sendEmail = () => { throw new Error("quota"); };
  const r = s.call("saveStaff", { email: "c@example.com", role: "proctor", courses: [s.courseId], invite: true }, s.admin);
  eq(r.ok, true);
  eq(r.data.invited, false);
  eq(r.data.mailFailed, true);
  assert(s.call("staffList", {}, s.admin).data.some(p => p.email === "c@example.com"), "saved anyway");
});

run("unit/exam-mail");
