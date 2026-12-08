"use strict";
/* Exam backend: registration ahead of the day, resending a code, exams waiting to open (owner 2026-12-08). */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const CODE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const HOUR = 3600000;

function regOn(s, extra) {
  const r = s.call("regSettings", Object.assign({ courseId: s.courseId, on: true }, extra || {}), s.admin);
  if (!r.ok) throw new Error("regSettings: " + r.error);
  return r.data.reg;
}
const rows = s => s.g.ctx.table_("Candidates").rows();

check("staff turn registration on and get a link; a new link stops the old one", () => {
  const s = world();
  const off = s.call("courses", {}, s.admin).data[0].reg;
  eq([off.on, off.code], [false, ""], "off with no code at first");
  const reg = regOn(s);
  eq(reg.on, true); assert(CODE.test(reg.code), "pretty code " + reg.code);
  eq(s.call("courses", {}, s.admin).data[0].reg.code, reg.code, "staff can see it again");
  const info = s.call("regInfo", { reg: reg.code });
  assert(info.ok, JSON.stringify(info));
  eq([info.data.open, info.data.course.nameTh], [true, "หลักสูตรผู้ตัดสินว่ายน้ำลีลา"]);
  const renewed = regOn(s, { renew: true });
  assert(renewed.code !== reg.code, "new code");
  eq(s.call("regInfo", { reg: reg.code }).error, "bad_code", "old link dead");
  eq(s.call("regInfo", { reg: "https://learn.example/?reg=" + renewed.code.replace("-", "") + "#exam" }).ok, true, "a pasted link works");
  s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: ["OTHER"] }, s.admin);
  const staff = s.signIn("p1@example.com");
  eq(s.call("regSettings", { courseId: s.courseId, on: false }, staff).error, "forbidden", "staff of other courses cannot");
  eq(s.g.ctx.table_("Log").rows().filter(l => l.action === "regSettings").length, 2, "logged");
});

check("register makes an unconfirmed person and emails the code", () => {
  const s = world();
  const reg = regOn(s);
  eq(s.call("register", { reg: reg.code, name: "", email: "a@example.com" }).error, "bad_name");
  eq(s.call("register", { reg: reg.code, name: "ก ข", email: "nope" }).error, "bad_email");
  eq(s.call("register", { reg: "ZZZZ-ZZZZ", name: "ก ข", email: "a@example.com" }).error, "bad_code");
  const r = s.call("register", { reg: reg.code, name: "  สมหญิง   ใจดี ", email: "A@Example.com", org: "สโมสรสมมุติ" });
  assert(r.ok, JSON.stringify(r));
  eq(r.data.exists, false); assert(CODE.test(r.data.code), "code on screen");
  const me = rows(s)[0];
  eq([me.name, me.email, me.org, me.source, me.confirmed], ["สมหญิง ใจดี", "a@example.com", "สโมสรสมมุติ", "reg", false]);
  const mail = s.g.mails.find(m => m.to === "a@example.com");
  assert(mail, "emailed"); eq(codeIn(mail), r.data.code, "the same code by email");
  eq(s.call("enter", { code: r.data.code }).data.candidate.name, "สมหญิง ใจดี", "the code works");
});

check("registering still works when the email cannot be sent", () => {
  const s = world();
  const reg = regOn(s);
  s.g.ctx.MailApp.sendEmail = () => { throw new Error("quota"); };
  const r = s.call("register", { reg: reg.code, name: "ก ข", email: "a@example.com" });
  eq(r.ok, true); assert(CODE.test(r.data.code), "code on screen");
});

check("the same email again (any case) says it is registered and adds no row", () => {
  const s = world();
  const reg = regOn(s);
  const first = s.call("register", { reg: reg.code, name: "ก ข", email: "a@example.com" }).data.code;
  const again = s.call("register", { reg: reg.code, name: "ก ข ค", email: " A@EXAMPLE.com " });
  eq(again.ok, true); eq(again.data, { exists: true }, "no code given");
  eq(rows(s).length, 1);
  eq(s.call("enter", { code: first }).ok, true, "the first code still works");
});

check("an invited (listed) email also says it is registered", () => {
  const s = world();
  s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "คน รายชื่อ", email: "p@example.com" }] }, s.admin);
  const reg = regOn(s);
  eq(s.call("register", { reg: reg.code, name: "คน รายชื่อ", email: "p@example.com" }).data, { exists: true });
  eq(rows(s).length, 1);
});

check("registration closed by staff or past its closing time", () => {
  const s = world();
  const reg = regOn(s, { until: s.g.ctx.now_() + HOUR });
  eq(reg.until, s.g.ctx.now_() + HOUR);
  s.g.now(s.g.ctx.now_() + 2 * HOUR);
  eq(s.call("regInfo", { reg: reg.code }).data.open, false, "info says closed");
  eq(s.call("register", { reg: reg.code, name: "ก ข", email: "a@example.com" }).error, "reg_closed");
  regOn(s, { until: null });
  eq(s.call("register", { reg: reg.code, name: "ก ข", email: "a@example.com" }).ok, true, "closing time cleared");
  s.call("regSettings", { courseId: s.courseId, on: false }, s.admin);
  eq(s.call("register", { reg: reg.code, name: "ค ง", email: "b@example.com" }).error, "reg_closed");
  eq(s.call("regSettings", { courseId: s.courseId, until: "tomorrow" }, s.admin).error, "bad_date");
});

check("resend mails a new code and the old one stops", () => {
  const s = world();
  const reg = regOn(s);
  const old = s.call("register", { reg: reg.code, name: "ก ข", email: "a@example.com" }).data.code;
  const before = s.g.mails.length;
  const r = s.call("resendCode", { reg: reg.code, email: "A@example.com" });
  eq(r.ok, true); eq(r.data, { sent: true });
  eq(s.g.mails.length, before + 1);
  const fresh = codeIn(s.g.mails[s.g.mails.length - 1]);
  assert(fresh !== old, "new code");
  eq(s.call("enter", { code: old }).error, "bad_code", "old code stops");
  eq(s.call("enter", { code: fresh }).ok, true);
  eq(rows(s).length, 1, "same person");
});

check("resend for an email not in the course answers the same and mails nothing", () => {
  const s = world();
  const reg = regOn(s);
  const before = s.g.mails.length;
  eq(s.call("resendCode", { reg: reg.code, email: "stranger@example.com" }).data, { sent: true });
  eq(s.g.mails.length, before);
  eq(s.call("resendCode", { reg: reg.code, email: "bad" }).error, "bad_email");
  eq(s.call("resendCode", { reg: "ZZZZ-ZZZZ", email: "a@example.com" }).error, "bad_code");
});

check("resend works from an exam's shared code too", () => {
  const s = world();
  s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "คน รายชื่อ", email: "p@example.com" }] }, s.admin);
  const examId = s.exam.exam.id;
  s.call("setExamState", { id: examId, state: "open" }, s.admin);
  const shared = s.call("examSettings", { id: examId, sharedOn: true }, s.admin).data.sharedCode;
  eq(s.call("resendCode", { shared, email: "p@example.com" }).data, { sent: true });
  eq(s.g.mails[s.g.mails.length - 1].to, "p@example.com");
});

check("resend refused in the middle of an exam and after 3 in an hour", () => {
  const s = world();
  const reg = regOn(s);
  const code = s.call("register", { reg: reg.code, name: "ก ข", email: "a@example.com" }).data.code;
  const examId = s.exam.exam.id;
  s.call("setExamState", { id: examId, state: "open" }, s.admin);
  s.call("start", { code, examId });
  eq(s.call("resendCode", { reg: reg.code, email: "a@example.com" }).error, "in_exam");
  eq(s.call("enter", { code }).ok, true, "the code they are using still works");
  const s2 = world();
  const reg2 = regOn(s2);
  s2.call("register", { reg: reg2.code, name: "ก ข", email: "a@example.com" });
  for (let i = 0; i < 3; i++) eq(s2.call("resendCode", { reg: reg2.code, email: "a@example.com" }).ok, true, "try " + (i + 1));
  eq(s2.call("resendCode", { reg: reg2.code, email: "a@example.com" }).error, "busy");
  s2.g.now(s2.g.ctx.now_() + HOUR + 1000);
  eq(s2.call("resendCode", { reg: reg2.code, email: "a@example.com" }).ok, true, "next hour");
});

check("the shared-code form also says an email is registered", () => {
  const s = world();
  s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "คน รายชื่อ", email: "p@example.com" }] }, s.admin);
  const examId = s.exam.exam.id;
  s.call("setExamState", { id: examId, state: "open" }, s.admin);
  const shared = s.call("examSettings", { id: examId, sharedOn: true }, s.admin).data.sharedCode;
  eq(s.call("enterShared", { code: shared, name: "ใคร", email: "P@example.com" }).data, { exists: true });
  eq(rows(s).length, 1);
});

check("the waiting page lists a draft exam as waiting; it cannot be started", () => {
  const s = world();
  const reg = regOn(s);
  const code = s.call("register", { reg: reg.code, name: "ก ข", email: "a@example.com" }).data.code;
  const e = s.call("enter", { code }).data.exams;
  eq(e.length, 1);
  eq([e[0].state, e[0].canStart, e[0].titleTh], ["waiting", false, "ทดสอบก่อนอบรม"]);
  eq([e[0].introTh, e[0].minutes], [undefined, undefined], "title only");
  eq(s.call("start", { code, examId: e[0].id }).error, "not_open");
  s.call("setExamState", { id: e[0].id, state: "open" }, s.admin);
  const open = s.call("enter", { code }).data.exams[0];
  eq([open.state, open.canStart], ["open", true]);
});

check("typing the registration code in the code box points to registration", () => {
  const s = world();
  const reg = regOn(s);
  eq(s.call("enter", { code: reg.code }).error, "reg");
});

check("the purge clears the registration code", () => {
  const s = world();
  const reg = regOn(s);
  s.g.now(Date.UTC(2028, 0, 5));
  s.g.ctx.purgeDue();
  const c = s.g.ctx.table_("Courses").rows()[0];
  eq([c.regCode, c.regOn], ["", false]);
  eq(s.call("regInfo", { reg: reg.code }).error, "bad_code");
});

check("the registration code stays text in the sheet", () => {
  const s = world();
  regOn(s);
  const raw = s.g.ctx.table_("Courses").rows()[0].regCode;
  assert(/^[2-9A-HJKMNP-Z]{8}$/.test(raw), "stored without the dash: " + raw);
});

run("exam-register").then(f => process.exit(f ? 1 : 0));
