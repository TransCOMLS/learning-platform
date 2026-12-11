"use strict";
/* Exam backend: candidates, invite codes and their mail, grants. */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const CODE_RE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];

function withPeople() {
  const s = world();
  const r = s.call("addCandidates", { courseId: s.courseId, rows: [
    { name: "สมชาย ใจดี", email: "Somchai@example.com", org: "สโมสร ก" },
    { name: "Jane Doe", email: "jane@example.com" }
  ] }, s.admin);
  if (!r.ok) throw new Error(r.error);
  s.people = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  return s;
}

check("addCandidates skips a bad email and a duplicate email in the course", () => {
  const s = withPeople();
  const r = s.call("addCandidates", { courseId: s.courseId, rows: [
    { name: "ซ้ำ", email: "somchai@EXAMPLE.com" }, { name: "ไม่มีอีเมล", email: "no-at-sign" },
    { name: "ใหม่", email: "new@example.com" }, { name: "ใหม่อีก", email: "new@example.com" }, { name: "", email: "x@example.com" }
  ] }, s.admin).data;
  eq(r.added, 1);
  eq(r.skipped, [{ row: 1, reason: "duplicate" }, { row: 2, reason: "bad_email" }, { row: 4, reason: "duplicate" }, { row: 5, reason: "bad_name" }]);
  const list = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  eq(list.length, 3);
  eq(list[0].email, "somchai@example.com"); eq(list[0].org, "สโมสร ก"); eq(list[0].source, "list");
});

check("sendCodes mails each person once; the sheet keeps only hash + last 4", () => {
  const s = withPeople();
  const r = s.call("sendCodes", { courseId: s.courseId, ids: s.people.map(p => p.id) }, s.admin).data;
  eq(r, { sent: 2, failed: 0, skipped: 0, inExam: 0 });
  eq(s.g.mails.length - 1, 2, "one mail each (plus the sign-in mail)");
  const m = s.g.mails.find(x => x.to === "somchai@example.com");
  const code = codeIn(m);
  assert(CODE_RE.test(code), code);
  eq(m.name, "TransCOM Learning Platform");
  assert(m.body.includes("https://learn.prathaitranslation.com/#exam") && !m.body.includes("?code="), "link without the code");
  assert(m.body.includes("หลักสูตรผู้ตัดสินว่ายน้ำลีลา") && m.body.includes("Artistic Swimming Judges"), "course name");
  assert(/TransCOM/.test(m.body) && /ผู้ควบคุมข้อมูลส่วนบุคคล/.test(m.body) && /data controller/.test(m.body), "controller notice");
  assert(m.body.includes("https://learn.prathaitranslation.com/#privacy"), "privacy link");
  const sheet = JSON.stringify(s.g.sheet("Candidates").data);
  assert(!sheet.includes(code) && !sheet.includes(code.replace("-", "")), "no code in the sheet");
  const p = s.call("candidates", { courseId: s.courseId }, s.admin).data.find(x => x.email === "somchai@example.com");
  eq(p.codeLast4, code.slice(-4)); assert(p.sentAt > 0);
  eq(s.g.ctx.findByCode_(code).id, p.id);
  eq(s.call("sendCodes", { courseId: s.courseId, ids: [p.id] }, s.admin).data, { sent: 0, failed: 0, skipped: 1, inExam: 0 }, "already sent → needs resend");
});

check("resend makes the old code stop working and the new one work", () => {
  const s = withPeople();
  const id = s.people[0].id;
  s.call("sendCodes", { courseId: s.courseId, ids: [id] }, s.admin);
  const old = codeIn(s.g.mails[s.g.mails.length - 1]);
  eq(s.call("sendCodes", { courseId: s.courseId, ids: [id], resend: true }, s.admin).data.sent, 1);
  const fresh = codeIn(s.g.mails[s.g.mails.length - 1]);
  assert(old !== fresh);
  eq(s.g.ctx.findByCode_(old), null);
  eq(s.g.ctx.findByCode_(fresh).id, id);
});

check("code normalising", () => {
  const { g } = world();
  const n = g.ctx.normCode_;
  eq(n("ab2c 3d4e"), n("AB2C-3D4E"));
  eq(n("AB2C-3D4E"), "AB2C3D4E");
  eq(n("https://learn.prathaitranslation.com/?code=AB2C-3D4E#exam"), "AB2C3D4E");
  eq(n("  ab2c-3d4e  "), "AB2C3D4E");
  eq(n("AB2C-3D4O"), "AB2C3D4", "O is not mapped to 0");
});

check("admins see the mail quota in me", () => {
  const s = world();
  eq(typeof s.call("me", {}, s.admin).data.mailQuota, "number");
});

check("grant retake / extra_time recorded with the staff email; bad input refused", () => {
  const s = withPeople();
  const cid = s.people[0].id, ex = s.exam.exam.id;
  eq(s.call("grant", { candidateId: cid, examId: ex, kind: "retake", reason: "เน็ตหลุด" }, s.admin).ok, true);
  eq(s.call("grant", { candidateId: cid, examId: ex, kind: "extra_time", minutes: 10, reason: "สายตา" }, s.admin).ok, true);
  const rows = s.g.ctx.table_("Grants").rows();
  eq(rows.length, 2);
  eq(rows[0].by, "owner@example.com"); eq(rows[0].kind, "retake"); eq(rows[0].reason, "เน็ตหลุด");
  eq(rows[1].minutes, 10);
  eq(s.call("grant", { candidateId: cid, examId: ex, kind: "extra_time", minutes: 0 }, s.admin).error, "bad_minutes");
  eq(s.call("grant", { candidateId: cid, examId: ex, kind: "forever" }, s.admin).error, "bad_kind");
  eq(s.call("candidates", { courseId: s.courseId }, s.admin).data[0].grants.length, 2);
});

check("removeCandidate removes someone without attempts; proctor of another course refused", () => {
  const s = withPeople();
  eq(s.call("removeCandidate", { id: s.people[1].id }, s.admin).ok, true);
  eq(s.call("candidates", { courseId: s.courseId }, s.admin).data.length, 1);
  s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: ["OTHER"] }, s.admin);
  const pt = s.signIn("p1@example.com");
  eq(s.call("candidates", { courseId: s.courseId }, pt).error, "forbidden");
  eq(s.call("removeCandidate", { id: s.people[0].id }, pt).error, "forbidden");
});

check("showCode: staff of the course get a new code on screen; old code stops, no mail, logged", () => {
  const s = withPeople();
  const id = s.people[0].id;
  s.call("sendCodes", { courseId: s.courseId, ids: [id] }, s.admin);
  const old = codeIn(s.g.mails[s.g.mails.length - 1]);
  const mails = s.g.mails.length;
  const r = s.call("showCode", { id }, s.admin);
  eq(r.ok, true);
  assert(CODE_RE.test(r.data.code), r.data.code);
  assert(r.data.code !== old);
  eq(s.g.mails.length, mails, "no mail sent");
  eq(s.g.ctx.findByCode_(old), null);
  eq(s.g.ctx.findByCode_(r.data.code).id, id);
  const p = s.call("candidates", { courseId: s.courseId }, s.admin).data.find(x => x.id === id);
  eq(p.codeLast4, r.data.code.slice(-4));
  const sheet = JSON.stringify(s.g.sheet("Candidates").data);
  assert(!sheet.includes(r.data.code.replace("-", "")), "no code in the sheet");
  const log = s.g.ctx.table_("Log").rows().filter(x => x.action === "showCode");
  eq(log.length, 1); eq(log[0].target, id); eq(log[0].email, "owner@example.com");
  assert(!log[0].detail.includes(r.data.code.slice(0, 4)), "code not logged");
});

check("showCode: the course's proctor and manager may; another course's proctor may not", () => {
  const s = withPeople();
  const id = s.people[1].id;
  s.call("saveStaff", { email: "pr@example.com", role: "proctor", courses: [s.courseId] }, s.admin);
  s.call("saveStaff", { email: "mg@example.com", role: "manager", courses: [s.courseId] }, s.admin);
  s.call("saveStaff", { email: "other@example.com", role: "proctor", courses: ["OTHER"] }, s.admin);
  eq(s.call("showCode", { id }, s.signIn("pr@example.com")).ok, true);
  eq(s.call("showCode", { id }, s.signIn("mg@example.com")).ok, true);
  eq(s.call("showCode", { id }, s.signIn("other@example.com")).error, "forbidden");
  eq(s.call("showCode", { id: "nope" }, s.admin).error, "not_found");
});

check("showCode refused while the person is in the middle of an exam", () => {
  const s = withPeople();
  const id = s.people[0].id;
  const code = s.call("showCode", { id }, s.admin).data.code;
  s.call("setExamState", { id: s.exam.exam.id, state: "open" }, s.admin);
  eq(s.call("start", { code, examId: s.exam.exam.id }).ok, true);
  eq(s.call("showCode", { id }, s.admin).error, "in_exam");
  eq(s.g.ctx.findByCode_(code).id, id, "the code in use still works");
});

check("candidates says who has an account (made after the code arrived), so staff need not send again", () => {
  const s = withPeople();
  eq(s.people.map(p => p.account), [false, false]);
  s.call("sendCodes", { courseId: s.courseId, ids: [s.people[0].id] }, s.admin);
  const code = codeIn(s.g.mails[s.g.mails.length - 1]);
  const r = s.call("setupAccount", { code, name: "สมชาย ใจดี", org: "", password: "a long pass phrase 1" });
  assert(r.ok, JSON.stringify(r));
  const list = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  eq(list.map(p => p.account), [true, false]);
});

run("exam-people").then(f => process.exit(f ? 1 : 0));
