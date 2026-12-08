"use strict";
/* Exam backend: fixes from the whole-branch review (codes that stop working, row writes, locks, the pre-test answer lock, resume). */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];

function ready(n) {
  const s = world();
  const rows = [];
  for (let i = 0; i < (n || 1); i++) rows.push({ name: "คน " + i, email: "p" + i + "@example.com" });
  s.call("addCandidates", { courseId: s.courseId, rows }, s.admin);
  s.people = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.codes = s.people.map(p => codeIn(s.g.mails.find(m => m.to === p.email)));
  s.examId = s.exam.exam.id;
  s.q = s.exam.questions.map(q => q.id);
  s.call("setExamState", { id: s.examId, state: "open" }, s.admin);
  return s;
}

check("a valid code is never refused as busy; wrong codes still are", () => {
  const s = ready(1);
  for (let i = 0; i < 300; i++) s.call("enter", { code: "ZZZZ-ZZZ" + "ABCDEFGH"[i % 8] });
  eq(s.call("enter", { code: s.codes[0] }).ok, true, "valid code still enters");
  const id = s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt.id;
  eq(s.call("save", { code: s.codes[0], attemptId: id, answers: { [s.q[0]]: "a" } }).ok, true, "and saves");
  eq(s.call("enter", { code: "ZZZZ-ZZZZ" }).error, "busy", "wrong codes paused");
});

check("send codes skips walk-ins and anyone who has a code; resend skips people mid-exam", () => {
  const s = ready(2);
  const shared = s.call("examSettings", { id: s.examId, sharedOn: true }, s.admin).data.sharedCode;
  const walk = s.call("enterShared", { code: shared, name: "เดินเข้า", email: "walk@example.com" }).data.code;
  const before = s.g.mails.length;
  const r = s.call("sendCodes", { courseId: s.courseId }, s.admin).data;
  eq(r.sent, 0, "nobody new"); eq(s.g.mails.length, before);
  eq(s.call("enter", { code: walk }).ok, true, "walk-in's code still works");
  s.call("start", { code: s.codes[0], examId: s.examId });
  const r2 = s.call("sendCodes", { courseId: s.courseId, ids: [s.people[0].id, s.people[1].id], resend: true }, s.admin).data;
  eq(r2.sent, 1); eq(r2.inExam, 1);
  eq(s.call("enter", { code: s.codes[0] }).ok, true, "the person in the exam keeps their code");
  eq(s.call("enter", { code: s.codes[1] }).error, "bad_code", "the other got a new one");
});

check("send codes mails outside the script lock", () => {
  const s = world();
  s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "ก", email: "a@example.com" }, { name: "ข", email: "b@example.com" }] }, s.admin);
  const send = s.g.ctx.MailApp.sendEmail, held = [];
  s.g.ctx.MailApp.sendEmail = m => { held.push(s.g.lock.held); return send(m); };
  eq(s.call("sendCodes", { courseId: s.courseId }, s.admin).data.sent, 2);
  eq(held, [false, false]);
});

check("updates write only the changed cells (extra time cannot undo a save)", () => {
  const s = ready(1);
  const id = s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt.id;
  s.g.writes.length = 0;
  s.call("grant", { candidateId: s.people[0].id, examId: s.examId, kind: "extra_time", minutes: 5 }, s.admin);
  const w = s.g.writes.filter(x => x.sheet === "Attempts");
  assert(w.length > 0, "dueAt written");
  assert(w.every(x => x.nr === 1 && x.nc === 1), "single cells: " + JSON.stringify(w));
  s.g.writes.length = 0;
  s.call("save", { code: s.codes[0], attemptId: id, answers: { [s.q[0]]: "a" } });
  const sh = s.g.ctx.sheet_("Attempts"), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const cols = s.g.writes.filter(x => x.sheet === "Attempts").map(x => head[x.c - 1]).sort();
  eq(cols, ["answers", "leaves"]);
});

check("grant, remove, rescore and a late settle take the script lock (once)", () => {
  const s = ready(2);
  const id = s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt.id;
  let n = s.g.lock.taken;
  s.call("grant", { candidateId: s.people[0].id, examId: s.examId, kind: "extra_time", minutes: 5 }, s.admin);
  assert(s.g.lock.taken > n, "grant"); n = s.g.lock.taken;
  s.call("removeCandidate", { id: s.people[1].id }, s.admin);
  assert(s.g.lock.taken > n, "remove"); n = s.g.lock.taken;
  s.call("submit", { code: s.codes[0], attemptId: id });
  n = s.g.lock.taken;
  s.call("saveKeys", { examId: s.examId, questions: [{ id: s.q[0], key: "b" }] }, s.admin);
  assert(s.g.lock.taken > n, "rescore");
  const s2 = ready(1);
  s2.call("start", { code: s2.codes[0], examId: s2.examId });
  s2.g.tick(31 * 60000);
  s2.signIn("owner@example.com");
  n = s2.g.lock.taken;
  eq(s2.call("live", { examId: s2.examId }, s2.admin).data.counts.submitted, 1);
  assert(s2.g.lock.taken > n, "settle");
  eq(s.g.lock.nested + s2.g.lock.nested, 0, "never taken while already held");
});

check("pre-test answers stay hidden while a post-test is not closed", () => {
  const s = ready(1);
  eq(s.call("examSettings", { id: s.examId, showAnswers: true }, s.admin).ok, true, "no post-test yet");
  const post = s.call("copyExam", { id: s.examId, kind: "post" }, s.admin).data;
  const postId = post.exam ? post.exam.id : post.id;
  eq(s.call("setExamState", { id: postId, state: "open" }, s.admin).ok, true);
  const id = s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt.id;
  s.call("save", { code: s.codes[0], attemptId: id, answers: { [s.q[0]]: "b" } });
  s.call("submit", { code: s.codes[0], attemptId: id });
  const r = s.call("result", { code: s.codes[0], examId: s.examId }).data;
  eq(r.shown, true); eq(r.review, undefined, "no answers while the post-test is open");
  s.call("setExamState", { id: postId, state: "closed" }, s.admin);
  eq(s.call("result", { code: s.codes[0], examId: s.examId }).data.review.length, 3, "shown once it is closed");
});

check("a closed exam still offers Resume to someone mid-attempt", () => {
  const s = ready(1);
  s.call("start", { code: s.codes[0], examId: s.examId });
  s.call("setExamState", { id: s.examId, state: "closed" }, s.admin);
  const e = s.call("enter", { code: s.codes[0] }).data.exams[0];
  eq(e.attempt.state, "in_progress"); eq(e.canStart, true);
  eq(s.call("start", { code: s.codes[0], examId: s.examId }).ok, true, "resume works");
});

run();
