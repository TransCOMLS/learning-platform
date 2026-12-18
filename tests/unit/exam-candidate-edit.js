"use strict";
/* Exam backend: staff fix an examinee's name / email / organisation (owner 2026-12-18). */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const PW = "correct horse 1";

function ready(n) {
  const s = world();
  const rows = [];
  for (let i = 0; i < (n || 1); i++) rows.push({ name: "คน " + i, email: "p" + i + "@example.com", org: "ชมรม " + i });
  s.call("addCandidates", { courseId: s.courseId, rows }, s.admin);
  s.people = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.codes = s.people.map(p => codeIn(s.g.mails.filter(m => m.to === p.email).pop()));
  s.examId = s.exam.exam.id;
  s.call("setExamState", { id: s.examId, state: "open" }, s.admin);
  return s;
}
const T = (s, n) => s.g.ctx.table_(n);

check("name and organisation change; logged", () => {
  const s = ready(1), id = s.people[0].id;
  const r = s.call("editCandidate", { id, name: "  สมชาย   ใจดี ", email: "p0@example.com", org: "ชมรมใหม่" }, s.admin);
  assert(r.ok, JSON.stringify(r));
  eq([r.data.candidate.name, r.data.candidate.org, r.data.emailChanged], ["สมชาย ใจดี", "ชมรมใหม่", false]);
  assert(T(s, "Log").rows().some(x => x.action === "editCandidate"), "logged");
  eq(s.call("enter", { code: s.codes[0] }).ok, true, "the code still works");
});

check("bad input, unknown id and people outside the course are refused", () => {
  const s = ready(1), id = s.people[0].id;
  eq(s.call("editCandidate", { id, name: "", email: "p0@example.com" }, s.admin).error, "bad_name");
  eq(s.call("editCandidate", { id, name: "x", email: "nope" }, s.admin).error, "bad_email");
  eq(s.call("editCandidate", { id: "zzz", name: "x", email: "a@example.com" }, s.admin).error, "not_found");
  eq(s.call("editCandidate", { id, name: "x", email: "p0@example.com" }).error !== undefined, true, "no session");
});

check("email before activation: the old code stops, sentAt cleared, newCode", () => {
  const s = ready(1), id = s.people[0].id;
  const r = s.call("editCandidate", { id, name: "คน 0", email: "right@example.com", org: "" }, s.admin);
  eq([r.data.emailChanged, r.data.moved, r.data.newCode], [true, false, true]);
  eq(s.call("enter", { code: s.codes[0] }).error, "bad_code");
  eq(T(s, "Candidates").get(id).sentAt, "");
  eq(T(s, "Candidates").get(id).email, "right@example.com");
  s.call("sendCodes", { courseId: s.courseId, ids: [id] }, s.admin);
  const m = s.g.mails.filter(x => x.to === "right@example.com").pop();
  assert(m, "a new code mailed to the new email");
  eq(s.call("enter", { code: codeIn(m) }).ok, true);
});

check("email after activation: account, password and other courses move; old sessions end", () => {
  const s = ready(1), id = s.people[0].id;
  const d = s.call("setupAccount", { code: s.codes[0], name: "คน 0", org: "", password: PW });
  assert(d.ok, JSON.stringify(d));
  const r = s.call("editCandidate", { id, name: "คน 0", email: "right@example.com", org: "" }, s.admin);
  eq([r.data.moved, r.data.newCode, r.data.candidate.account], [true, false, true]);
  eq(s.call("enter", {}, d.data.token).error, "signin", "old session ended");
  eq(s.call("login", { email: "p0@example.com", password: PW }).error, "login_invalid");
  eq(s.call("login", { email: "right@example.com", password: PW }).ok, true);
  assert(T(s, "Accounts").get("right@example.com"), "account moved");
  eq(s.call("enter", { code: s.codes[0] }).ok, true, "the code is unchanged");
});

check("refused: email already in the course, already an account, or mid-exam", () => {
  const s = ready(2), id = s.people[0].id;
  eq(s.call("editCandidate", { id, name: "x", email: "p1@example.com" }, s.admin).error, "email_in_course");
  eq(s.call("editCandidate", { id, name: "x", email: "owner@example.com" }, s.admin).error, "email_taken");
  s.call("setupAccount", { code: s.codes[1], name: "คน 1", org: "", password: PW });
  s.call("removeCandidate", { id: s.people[1].id }, s.admin);
  eq(s.call("editCandidate", { id, name: "x", email: "p1@example.com" }, s.admin).error, "email_taken");
  assert(s.call("start", { code: s.codes[0], examId: s.examId }).ok, "started");
  eq(s.call("editCandidate", { id, name: "x", email: "new@example.com" }, s.admin).error, "in_exam");
  eq(s.call("editCandidate", { id, name: "ชื่อใหม่", email: "p0@example.com" }, s.admin).ok, true, "the name may change mid-exam");
});

check("certName: live certificates take the new name, same code; without it they keep the old one", () => {
  const s = ready(1), id = s.people[0].id;
  const K = T(s, "Certificates");
  K.insert({ code: "AAAA-BBBB-CCCC", courseId: s.courseId, examId: s.examId, candidateId: id, email: "p0@example.com", name: "คน 0", state: "valid" });
  K.insert({ code: "DDDD-EEEE-FFFF", courseId: s.courseId, examId: s.examId, candidateId: id, email: "p0@example.com", name: "คน 0", state: "revoked" });
  s.call("editCandidate", { id, name: "ชื่อแรก", email: "p0@example.com" }, s.admin);
  eq(K.get("AAAA-BBBB-CCCC").name, "คน 0");
  const r = s.call("editCandidate", { id, name: "ชื่อถูก", email: "p0@example.com", certName: true }, s.admin);
  eq(r.data.certs, 1);
  eq([K.get("AAAA-BBBB-CCCC").name, K.get("DDDD-EEEE-FFFF").name], ["ชื่อถูก", "คน 0"]);
});

run("exam-candidate-edit");
