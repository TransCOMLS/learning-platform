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
  assert(html.includes('href="https://learn.prathaitranslation.com/?code=' + code + '#exam"'), "button link");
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

check("invite mail footer carries the shop's contacts from js/config.js", () => {
  const html = invited().mail.htmlBody, c = cfg.contact;
  assert(html.includes(c.phoneDisplay) && html.includes('href="tel:' + c.phoneTel + '"'), "phone");
  assert(html.includes(c.email) && html.includes("mailto:" + c.email), "email");
  assert(html.includes(c.lineId) && html.includes(c.lineUrl), "LINE");
  assert(html.includes(c.hours), "hours");
  assert(html.includes(cfg.mainSiteUrl), "main site");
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

run("unit/exam-mail");
