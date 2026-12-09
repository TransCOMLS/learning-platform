"use strict";
/* Exam backend: one sign-in for staff and examinees (owner 2026-12-09) — accounts, categories, sign-up cap, first-visit
   password step, examinee actions with a session, pending isolation, retention. */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const PW = "correct horse 1";

/* world + candidates p0..p(n-1) with codes; the exam is open. */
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
/* email → code → verifyCode; returns the verify reply's data. */
function byCode(s, email) {
  const before = s.g.mails.length;
  eq(s.call("requestCode", { email }), { ok: true, data: { sent: true } });
  assert(s.g.mails.length === before + 1, "a code mail to " + email);
  const v = s.call("verifyCode", { email, code: s.g.lastCode() });
  assert(v.ok, "verify " + JSON.stringify(v));
  s.g.tick(61000);
  return v.data;
}
function selfSignUp(s, email, name) {
  const v = byCode(s, email);
  eq(v.me.category, "pending");
  eq(v.me.hasPassword, false);
  const r = s.call("setupAccount", { name: name || "คนใหม่", org: "ที่ทำงาน", password: PW }, v.token);
  assert(r.ok, "setupAccount " + JSON.stringify(r));
  return r.data;
}

check("requestCode: anyone gets a code now (sign-up); the answer is the same for every email", () => {
  const s = world();
  const before = s.g.mails.length;
  eq(s.call("requestCode", { email: "stranger@example.com" }), { ok: true, data: { sent: true } });
  eq(s.g.mails.length, before + 1);
  eq(s.g.mails[s.g.mails.length - 1].to, "stranger@example.com");
});

check("daily cap: 30 codes a day to unknown emails; candidates and staff still get theirs", () => {
  const s = ready(1);
  for (let i = 0; i < 30; i++) { s.call("requestCode", { email: "u" + i + "@example.com" }); }
  const n = s.g.mails.length;
  eq(s.call("requestCode", { email: "u30@example.com" }), { ok: true, data: { sent: true } }, "same answer over the cap");
  eq(s.g.mails.length, n, "no mail over the cap");
  s.call("requestCode", { email: "p0@example.com" });
  eq(s.g.mails.length, n + 1, "a candidate is not capped");
  s.g.tick(61000);
  s.call("requestCode", { email: "owner@example.com" });
  eq(s.g.mails.length, n + 2, "staff are not capped");
  s.g.tick(24 * 3600000);
  s.call("requestCode", { email: "u31@example.com" });
  eq(s.g.mails.length, n + 3, "a new day resets the cap");
});

check("self sign-up: code → name/org/password → pending; sees no course data; can sign in with the password", () => {
  const s = ready(1);
  const d = selfSignUp(s, "New.Person@Example.com", "นางสาวทดลอง ใจดี");
  eq(d.me.category, "pending"); eq(d.me.hasPassword, true); eq(d.me.name, "นางสาวทดลอง ใจดี");
  const acc = s.g.ctx.table_("Accounts").get("new.person@example.com");
  eq([acc.name, acc.org, acc.source], ["นางสาวทดลอง ใจดี", "ที่ทำงาน", "self"]);
  // pending isolation
  ["courses", "candidates", "exam", "staffList", "accounts", "me"].forEach(a =>
    eq(s.call(a, { courseId: s.courseId, id: s.examId }, d.token).error, "signin", a));
  const e = s.call("enter", {}, d.token);
  eq(e.ok, true); eq(e.data.courses, [], "no courses");
  eq(s.call("start", { candidateId: s.people[0].id, examId: s.examId }, d.token).error, "not_found");
  // password sign-in
  const l = s.call("login", { email: "new.person@example.com", password: PW });
  eq(l.ok, true); eq(l.data.me.category, "pending");
  eq(s.call("whoami", {}, l.data.token).data.category, "pending");
});

check("login: one generic error; a stranger with no account cannot sign in", () => {
  const s = ready(1);
  eq(s.call("login", { email: "nobody@example.com", password: PW }).error, "login_invalid");
  selfSignUp(s, "x@example.com");
  eq(s.call("login", { email: "x@example.com", password: "wrong wrong" }).error, "login_invalid");
});

check("categories: admin and proctor → staff; candidate → examinee; staff who is also a candidate keeps staff + examinee", () => {
  const s = ready(1);
  s.call("saveStaff", { email: "proc@example.com", role: "proctor", courses: [s.courseId] }, s.admin);
  const p = byCode(s, "proc@example.com");
  eq([p.me.category, p.me.role], ["proctor", "proctor"]);
  const c = byCode(s, "p0@example.com");
  eq(c.me.category, "examinee"); eq(c.me.name, "คน 0"); eq(c.me.org, "ชมรม 0");
  s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "เจ้าของ", email: "owner@example.com" }] }, s.admin);
  const o = byCode(s, "owner@example.com");
  eq([o.me.category, o.me.examinee], ["admin", true]);
});

check("first visit by code: enter says needsAccount; setupAccount by code makes the account and signs in", () => {
  const s = ready(1);
  const r = s.call("enter", { code: s.codes[0] });
  eq(r.data.needsAccount, true);
  eq(r.data.candidate.org, "ชมรม 0");
  eq(r.data.candidateId, s.people[0].id);
  eq(r.data.courses.length, 1); eq(r.data.courses[0].candidateId, s.people[0].id);
  eq(r.data.course.nameEn, "Artistic Swimming Judges", "old fields stay for the old page");
  eq(r.data.exams.length, 1);
  eq(s.call("setupAccount", { code: s.codes[0], name: "คน 0", org: "", password: "short" }).error, "weak_password");
  eq(s.call("setupAccount", { code: "ZZZZ-ZZZZ", name: "x", password: PW }).error, "bad_code");
  const d = s.call("setupAccount", { code: s.codes[0], name: "  คน   ศูนย์ ", org: "ชมรมใหม่", password: PW });
  assert(d.ok, JSON.stringify(d));
  eq(d.data.me.category, "examinee"); eq(d.data.me.name, "คน ศูนย์");
  eq(s.g.ctx.table_("Accounts").get("p0@example.com").source, "code");
  eq(s.call("enter", { code: s.codes[0] }).data.needsAccount, false);
  eq(s.call("setupAccount", { code: s.codes[0], name: "y", password: "another pass 2" }).error, "has_account", "a code cannot reset a password");
  eq(s.call("login", { email: "p0@example.com", password: PW }).ok, true);
});

check("examinee with a session: enter lists every live course; start/save/submit/result by candidateId", () => {
  const s = ready(1);
  // a second course with the same person
  const c2 = s.call("saveCourse", { course: { nameTh: "หลักสูตรสอง", nameEn: "Course two", startDate: "2026-12-11", endDate: "2026-12-15" } }, s.admin).data.id;
  s.call("addCandidates", { courseId: c2, rows: [{ name: "คน 0", email: "P0@example.com" }] }, s.admin);
  const tok = s.call("setupAccount", { code: s.codes[0], name: "คน 0", password: PW }).data.token;
  const e = s.call("enter", {}, tok);
  eq(e.ok, true);
  eq(e.data.courses.map(c => c.course.nameEn).sort(), ["Artistic Swimming Judges", "Course two"]);
  eq(e.data.needsAccount, false);
  const cid = s.people[0].id;
  const st = s.call("start", { candidateId: cid, examId: s.examId }, tok);
  assert(st.ok, JSON.stringify(st));
  const aid = st.data.attempt.id;
  eq(s.call("save", { candidateId: cid, attemptId: aid, answers: { [s.exam.questions[0].id]: "a" } }, tok).ok, true);
  eq(s.call("submit", { candidateId: cid, attemptId: aid }, tok).ok, true);
  eq(s.call("result", { candidateId: cid, examId: s.examId }, tok).data.shown, true);
  eq(s.call("start", { candidateId: cid, examId: s.examId }).error, "signin", "no session, no code");
});

check("a session cannot use someone else's candidateId", () => {
  const s = ready(2);
  const tok = s.call("setupAccount", { code: s.codes[0], name: "คน 0", password: PW }).data.token;
  eq(s.call("start", { candidateId: s.people[1].id, examId: s.examId }, tok).error, "not_found");
  eq(s.call("result", { candidateId: s.people[1].id, examId: s.examId }, tok).error, "not_found");
});

check("in-progress attempt: the code still resumes it; needsAccount stays true until the step is done", () => {
  const s = ready(1);
  const st = s.call("start", { code: s.codes[0], examId: s.examId });
  const e = s.call("enter", { code: s.codes[0] });
  eq(e.data.exams[0].attempt.state, "in_progress");
  eq(e.data.needsAccount, true);
  eq(s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt.id, st.data.attempt.id);
});

check("forgotten password: code → fresh session may set a new password; an old session may not", () => {
  const s = ready(1);
  const tok = s.call("setupAccount", { code: s.codes[0], name: "คน 0", password: PW }).data.token;
  s.g.tick(16 * 60000);
  eq(s.call("setupAccount", { name: "คน 0", password: "new password 9" }, tok).error, "has_account");
  const v = byCode(s, "p0@example.com");
  eq(v.me.hasPassword, true);
  const r = s.call("setupAccount", { name: "คน 0", org: "", password: "new password 9" }, v.token);
  assert(r.ok, JSON.stringify(r));
  eq(s.call("login", { email: "p0@example.com", password: "new password 9" }).ok, true);
  eq(s.call("whoami", {}, tok).error, "signin", "other sessions end");
});

check("admin: accounts lists pending sign-ups; saveStaff approves; removeAccount deletes", () => {
  const s = ready(1);
  selfSignUp(s, "a@example.com", "เอ");
  selfSignUp(s, "b@example.com", "บี");
  s.call("setupAccount", { code: s.codes[0], name: "คน 0", password: PW });
  const l = s.call("accounts", {}, s.admin);
  eq(l.data.map(x => x.email).sort(), ["a@example.com", "b@example.com"], "examinees are not pending");
  eq(l.data[0].name.length > 0, true);
  eq(s.call("saveStaff", { email: "a@example.com", role: "proctor", courses: [s.courseId] }, s.admin).ok, true);
  assert(s.g.ctx.table_("Accounts").get("a@example.com").approvedAt, "approvedAt stamped");
  eq(s.call("login", { email: "a@example.com", password: PW }).data.me.category, "proctor");
  eq(s.call("accounts", {}, s.admin).data.map(x => x.email), ["b@example.com"]);
  eq(s.call("removeAccount", { email: "a@example.com" }, s.admin).error, "is_staff");
  eq(s.call("removeAccount", { email: "b@example.com" }, s.admin).ok, true);
  eq(s.g.ctx.table_("Accounts").get("b@example.com"), null);
  eq(s.call("login", { email: "b@example.com", password: PW }).error, "login_invalid");
  const proc = s.call("login", { email: "a@example.com", password: PW }).data.token;
  eq(s.call("accounts", {}, proc).error, "forbidden");
});

check("staff who are also examinees: me says so; removing the staff role keeps their account and password", () => {
  const s = ready(1);
  s.call("setupAccount", { code: s.codes[0], name: "คน 0", password: PW });
  eq(s.call("saveStaff", { email: "p0@example.com", role: "proctor", courses: [s.courseId] }, s.admin).ok, true);
  const tok = s.call("login", { email: "p0@example.com", password: PW }).data.token;
  eq(s.call("me", {}, tok).data.examinee, true, "me.examinee");
  eq(s.call("me", {}, s.admin).data.examinee, false);
  eq(s.call("saveStaff", { email: "p0@example.com", role: "none" }, s.admin).ok, true);
  eq(s.call("login", { email: "p0@example.com", password: PW }).data.me.category, "examinee", "still signs in as an examinee");
  selfSignUp(s, "a@example.com", "เอ");
  s.call("saveStaff", { email: "a@example.com", role: "proctor", courses: [s.courseId] }, s.admin);
  s.call("saveStaff", { email: "a@example.com", role: "none" }, s.admin);
  eq(s.call("login", { email: "a@example.com", password: PW }).data.me.category, "pending", "a sign-up goes back to pending");
  s.call("saveStaff", { email: "x@example.com", role: "proctor", courses: [] }, s.admin);
  s.g.ctx.table_("_passwords").insert({ email: "x@example.com", hash: "v1$1$a$b" });
  s.call("saveStaff", { email: "x@example.com", role: "none" }, s.admin);
  eq(s.g.ctx.table_("_passwords").get("x@example.com"), null, "staff-only person: password goes with the role");
});

check("purge: examinee accounts go once their courses are archived; staff and young pending accounts stay", () => {
  const s = ready(1);
  s.call("setupAccount", { code: s.codes[0], name: "คน 0", password: PW });
  selfSignUp(s, "pend@example.com");
  s.call("saveStaff", { email: "proc@example.com", role: "proctor", courses: [] }, s.admin);
  byCode(s, "proc@example.com");
  s.g.ctx.table_("Courses").update(s.courseId, { deleteAfter: "2026-01-01" });
  s.g.now(Date.UTC(2026, 0, 3));
  s.g.ctx.purgeDue();
  const A = s.g.ctx.table_("Accounts");
  eq(A.get("p0@example.com"), null, "examinee account gone");
  eq(s.g.ctx.table_("_passwords").get("p0@example.com"), null, "password row gone");
  assert(A.get("pend@example.com"), "pending under 90 days stays");
  s.g.now(Date.UTC(2026, 3, 10));
  s.g.ctx.purgeDue();
  eq(A.get("pend@example.com"), null, "pending over 90 days goes");
});

check("my details: anyone signed in sets their own name and organisation; the staff label and me follow", () => {
  const s = ready(1);
  eq(s.call("updateProfile", { name: "X" }).error, "signin", "needs a session");
  eq(s.call("updateProfile", { name: "  " }, s.admin).error, "bad_name", "a name is required");
  s.g.ctx.table_("Staff").insert({ email: "owner@example.com", role: "admin", name: "สมาคมสมมุติ" });
  const r = s.call("updateProfile", { name: "  สมชาย   ใจดี ", org: "TransCOM" }, s.admin);
  assert(r.ok, JSON.stringify(r));
  eq([r.data.name, r.data.org], ["สมชาย ใจดี", "TransCOM"], "spaces tidied");
  eq(s.call("me", {}, s.admin).data.name, "สมชาย ใจดี", "staff me shows the new name");
  eq(s.call("me", {}, s.admin).data.org, "TransCOM");
  eq(s.g.ctx.table_("Staff").get("owner@example.com").name, "สมชาย ใจดี", "staff label follows");
  eq(s.g.ctx.table_("Accounts").get("owner@example.com").source, "profile");
  const v = s.call("setupAccount", { code: s.codes[0], name: "คน 0", password: PW });
  const e = s.call("updateProfile", { name: "คนศูนย์", org: "" }, v.data.token);
  eq([e.data.name, e.data.category], ["คนศูนย์", "examinee"], "an examinee can too");
  eq(s.g.ctx.table_("Accounts").get("p0@example.com").org, "", "organisation may be cleared");
});

run();
