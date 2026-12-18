"use strict";
/* Exam backend: examinee actions (enter, start, save, submit, result). */
const { check, assert, eq, run } = require("../lib/harness");
const { world, T0 } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];

/* world + n candidates with codes; opens the exam unless open === false. */
function ready(n, opts) {
  opts = opts || {};
  const s = world();
  const rows = [];
  for (let i = 0; i < (n || 1); i++) rows.push({ name: "คน " + i, email: "p" + i + "@example.com" });
  s.call("addCandidates", { courseId: s.courseId, rows }, s.admin);
  const people = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.codes = people.map(p => codeIn(s.g.mails.find(m => m.to === p.email)));
  s.people = people;
  s.examId = s.exam.exam.id;
  s.q = s.exam.questions.map(q => q.id);
  if (opts.settings) s.call("examSettings", Object.assign({ id: s.examId }, opts.settings), s.admin);
  if (opts.closeAt) s.g.ctx.table_("Exams").update(s.examId, { closeAt: opts.closeAt });
  if (opts.open !== false) s.call("setExamState", { id: s.examId, state: "open" }, s.admin);
  return s;
}
const att = (s, id) => s.g.ctx.table_("Attempts").get(id);

check("enter: bad code → bad_code; good code lists the open exam", () => {
  const s = ready(1);
  eq(s.call("enter", { code: "ZZZZ-ZZZZ" }).error, "bad_code");
  eq(s.call("enter", {}).error, "bad_code");
  const r = s.call("enter", { code: s.codes[0].toLowerCase().replace("-", " ") });
  eq(r.ok, true);
  eq(r.data.candidate.name, "คน 0");
  eq(r.data.course.nameEn, "Artistic Swimming Judges");
  eq(r.data.exams.length, 1);
  eq(r.data.exams[0].canStart, true); eq(r.data.exams[0].attempt, null);
  assert(typeof r.data.serverNow === "number");
  assert(!JSON.stringify(r.data).includes("email"), "no email back");
});

check("enter shows a draft exam as waiting (title only) and it cannot start", () => {
  const s = ready(1, { open: false });
  eq(s.call("enter", { code: s.codes[0] }).data.exams.map(e => [e.state, e.canStart]), [["waiting", false]]);
  eq(s.call("start", { code: s.codes[0], examId: s.examId }).error, "not_open");
});

check("guess limit: 300 failures in the hour → wrong codes get busy (valid ones still work)", () => {
  const s = ready(1);
  for (let i = 0; i < 300; i++) s.call("enter", { code: "ZZZZ-ZZZ" + "ABCDEFGH"[i % 8] });
  eq(s.call("enter", { code: "ZZZZ-ZZZZ" }).error, "busy");
  eq(s.call("enter", { code: s.codes[0] }).ok, true, "valid code");
  s.g.tick(3600 * 1000);
  eq(s.call("enter", { code: "ZZZZ-ZZZZ" }).error, "bad_code", "next hour");
});

check("start returns the paper without key, guide or explanations", () => {
  const s = ready(1);
  s.call("saveKeys", { examId: s.examId, questions: [] }, s.admin);
  s.g.ctx.table_("Questions").rows().forEach(q => s.g.ctx.table_("Questions").update(q.id, { explainTh: "เพราะ", explainEn: "because" }));
  const r = s.call("start", { code: s.codes[0], examId: s.examId });
  eq(r.ok, true, JSON.stringify(r));
  const txt = JSON.stringify(r.data);
  for (const bad of ["\"key\"", "\"guide\"", "explain", "Barracuda", "3 ประเด็น"]) assert(!txt.includes(bad), bad);
  eq(r.data.paper.sections.length, 1);
  eq(r.data.paper.sections[0].questions.map(q => q.id), s.q);
  eq(r.data.paper.sections[0].questions[0].options.map(o => o.id), ["a", "b", "c"]);
  eq(r.data.attempt.dueAt - r.data.serverNow, 30 * 60000);
  eq(r.data.attempt.answers, {});
});

check("shuffle: stored orders differ between candidates; scoring uses option ids", () => {
  const s = ready(5, { settings: { shuffleQuestions: true, shuffleOptions: true } });
  const orders = new Set();
  s.codes.forEach(c => {
    const r = s.call("start", { code: c, examId: s.examId }).data;
    const qs = r.paper.sections[0].questions;
    orders.add(JSON.stringify(qs.map(q => [q.id, q.options.map(o => o.id)])));
    eq(qs.map(q => q.id).sort(), s.q.slice().sort());
    s.call("save", { code: c, attemptId: r.attempt.id, answers: { [s.q[0]]: "a" } });
    s.call("submit", { code: c, attemptId: r.attempt.id });
    eq(att(s, r.attempt.id).total, 2, "choice a right whatever the order");
  });
  assert(orders.size > 1, "different orders");
});

check("timing: closeAt before the time limit; grace 30 s; late save submits and keeps answers", () => {
  const s = ready(1, { closeAt: T0 + 10 * 60000 + 200000 });
  const c = s.codes[0];
  const r = s.call("start", { code: c, examId: s.examId }).data;
  eq(r.attempt.dueAt, T0 + 10 * 60000 + 200000, "dueAt = closeAt");
  const id = r.attempt.id;
  eq(s.call("save", { code: c, attemptId: id, answers: { [s.q[0]]: "a" } }).ok, true);
  s.g.now(r.attempt.dueAt + 20000);
  eq(s.call("save", { code: c, attemptId: id, answers: { [s.q[1]]: "barracuda" } }).ok, true, "inside grace");
  s.g.now(r.attempt.dueAt + 40000);
  const late = s.call("save", { code: c, attemptId: id, answers: { [s.q[0]]: "b" } });
  eq(late.data.submitted, true);
  const a = att(s, id);
  eq(a.state, "submitted");
  eq(JSON.parse(a.answers)[s.q[0]], "a", "late change not taken");
  eq(a.total, 3);
  eq(s.call("start", { code: c, examId: s.examId }).error, "closed");
});

check("lazy submit: enter after the deadline shows the attempt submitted", () => {
  const s = ready(1);
  const c = s.codes[0];
  const r = s.call("start", { code: c, examId: s.examId }).data;
  s.call("save", { code: c, attemptId: r.attempt.id, answers: { [s.q[0]]: "a" } });
  s.g.now(r.attempt.dueAt + 31000);
  const e = s.call("enter", { code: c }).data.exams[0];
  eq(e.attempt.state, "submitted"); eq(e.canStart, false);
  eq(e.result.total, 2);
});

check("resume and merge across devices", () => {
  const s = ready(1);
  const c = s.codes[0];
  const id = s.call("start", { code: c, examId: s.examId }).data.attempt.id;
  s.call("save", { code: c, attemptId: id, answers: { [s.q[0]]: "a" } });
  s.call("save", { code: c, attemptId: id, answers: { [s.q[1]]: "b" } });
  const again = s.call("start", { code: c, examId: s.examId }).data;
  eq(again.attempt.id, id);
  eq(again.attempt.answers, { [s.q[0]]: "a", [s.q[1]]: "b" });
  s.call("save", { code: c, attemptId: id, answers: { [s.q[0]]: "c" }, leaves: 2 });
  eq(JSON.parse(att(s, id).answers), { [s.q[0]]: "c", [s.q[1]]: "b" });
  eq(Number(att(s, id).leaves), 2);
  s.call("save", { code: c, attemptId: id, answers: { [s.q[0]]: null }, leaves: 1 });
  eq(JSON.parse(att(s, id).answers), { [s.q[1]]: "b" }, "null clears");
  eq(Number(att(s, id).leaves), 2, "leaves never go down");
  eq(s.call("enter", { code: c }).data.exams[0].attempt.state, "in_progress");
});

check("someone else's attempt is refused", () => {
  const s = ready(2);
  const id = s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt.id;
  eq(s.call("save", { code: s.codes[1], attemptId: id, answers: {} }).error, "not_found");
  eq(s.call("submit", { code: s.codes[1], attemptId: id }).error, "not_found");
});

check("submit twice → done; start after submit → done; retake grant → attempt 2", () => {
  const s = ready(1);
  const c = s.codes[0];
  const id = s.call("start", { code: c, examId: s.examId }).data.attempt.id;
  s.call("save", { code: c, attemptId: id, answers: { [s.q[2]]: "คำอธิบาย" } });
  const r = s.call("submit", { code: c, attemptId: id });
  eq(r.ok, true); eq(r.data.result, "pending", "written not graded yet");
  eq(s.call("submit", { code: c, attemptId: id }).error, "done");
  eq(s.call("start", { code: c, examId: s.examId }).error, "done");
  s.call("grant", { candidateId: s.people[0].id, examId: s.examId, kind: "retake", reason: "เน็ตหลุด" }, s.admin);
  eq(s.call("enter", { code: c }).data.exams[0].canStart, true);
  const two = s.call("start", { code: c, examId: s.examId }).data.attempt;
  assert(two.id !== id);
  eq(Number(att(s, two.id).n), 2);
  eq(s.g.ctx.table_("Grants").rows()[0].used, true);
});

check("extra_time 10 → dueAt +10 min", () => {
  const s = ready(1);
  s.call("grant", { candidateId: s.people[0].id, examId: s.examId, kind: "extra_time", minutes: 10 }, s.admin);
  const r = s.call("start", { code: s.codes[0], examId: s.examId }).data;
  eq(r.attempt.dueAt - r.serverNow, 40 * 60000);
});

check("limits: long written → too_long; '=1+1' kept as text", () => {
  const s = ready(1);
  const c = s.codes[0];
  const id = s.call("start", { code: c, examId: s.examId }).data.attempt.id;
  eq(s.call("save", { code: c, attemptId: id, answers: { [s.q[2]]: "ก".repeat(3001) } }).error, "too_long");
  eq(s.call("save", { code: c, attemptId: id, answers: { [s.q[1]]: "x".repeat(201) } }).error, "too_long");
  eq(s.call("save", { code: c, attemptId: id, answers: { [s.q[2]]: "ก".repeat(3000) } }).ok, true);
  eq(s.call("save", { code: c, attemptId: id, answers: { [s.q[1]]: "=1+1" } }).ok, true);
  eq(s.call("start", { code: c, examId: s.examId }).data.attempt.answers[s.q[1]], "=1+1");
  eq(s.call("save", { code: c, attemptId: id, answers: { nope: "x" } }).ok, true, "unknown question ignored");
  assert(!("nope" in s.call("start", { code: c, examId: s.examId }).data.attempt.answers));
});

check("result: hidden / score / answers; pending while written ungraded", () => {
  const s = ready(1, { settings: { showScore: false } });
  const c = s.codes[0];
  eq(s.call("result", { code: c, examId: s.examId }).data.shown, false, "nothing submitted");
  const id = s.call("start", { code: c, examId: s.examId }).data.attempt.id;
  s.call("save", { code: c, attemptId: id, answers: { [s.q[0]]: "b", [s.q[1]]: "Barracuda", [s.q[2]]: "สามข้อ" } });
  s.call("submit", { code: c, attemptId: id });
  eq(s.call("result", { code: c, examId: s.examId }).data, { shown: false });
  s.call("examSettings", { id: s.examId, showScore: true }, s.admin);
  const { stats, ...shown } = s.call("result", { code: c, examId: s.examId }).data;
  eq(shown, { shown: true, total: 1, max: 8, result: "pending", pending: 1 });
  eq(stats.percent, 12.5); eq(stats.cohort, null, "own paper still waits: no group");
  s.call("examSettings", { id: s.examId, showAnswers: true }, s.admin);
  const r = s.call("result", { code: c, examId: s.examId }).data;
  eq(r.review.length, 3);
  const { options, ...first } = r.review[0];
  eq(first, { qid: s.q[0], n: 1, type: "choice", textTh: "ข้อหนึ่ง", textEn: "One", answer: "b", key: "a", correct: false, explainTh: "", explainEn: "" });
  eq(options.map(o => o.id), ["a", "b", "c"], "option names for showing the answers");
  eq(r.review[1].correct, true);
  eq(r.review[2].key, null); eq(r.review[2].correct, null, "written waits");
});

/* Shared code (plan ก.): staff turn it on, the code comes back once. */
function shared(s) {
  const r = s.call("examSettings", { id: s.examId, sharedOn: true }, s.admin);
  assert(r.ok, JSON.stringify(r));
  return r.data.sharedCode;
}

check("self-register and start", () => {
  const s = ready(1);
  const code = shared(s);
  assert(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(code), "pretty code " + code);
  eq(s.call("examSettings", { id: s.examId, minutes: 30 }, s.admin).data.sharedCode, undefined, "shown once");
  eq(s.call("examSettings", { id: s.examId, sharedOn: true }, s.admin).data.sharedCode, undefined, "already on: not shown again");
  eq(s.call("enterShared", { code: "ZZZZ-ZZZZ", name: "ก ข", email: "new@example.com" }).error, "bad_code");
  eq(s.call("enterShared", { code, name: "", email: "new@example.com" }).error, "bad_name");
  eq(s.call("enterShared", { code, name: "ผู้สอบ ใหม่", email: "nope" }).error, "bad_email");
  const r = s.call("enterShared", { code, name: "  ผู้สอบ   ใหม่ ", email: "New@Example.com", org: "สโมสร" });
  assert(r.ok, JSON.stringify(r));
  assert(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(r.data.code), "personal code");
  assert(r.data.code !== code);
  const me = s.call("candidates", { courseId: s.courseId }, s.admin).data.find(p => p.email === "new@example.com");
  eq(me.name, "ผู้สอบ ใหม่"); eq(me.source, "shared"); eq(me.confirmed, true, "shared code = examinee at once (owner 2026-12-13)"); eq(me.org, "สโมสร");
  const e = s.call("enter", { code: r.data.code }).data;
  eq(e.candidate.name, "ผู้สอบ ใหม่");
  assert(s.call("start", { code: r.data.code, examId: s.examId }).ok, "starts at once");
  s.call("examSettings", { id: s.examId, sharedOn: false }, s.admin);
  eq(s.call("enterShared", { code, name: "อีก คน", email: "x@example.com" }).error, "bad_code", "off → refused");
  const again = s.call("examSettings", { id: s.examId, sharedOn: true }, s.admin).data.sharedCode;
  assert(again && again !== code, "turning on again gives a new code");
  eq(s.call("enterShared", { code, name: "อีก คน", email: "x@example.com" }).error, "bad_code", "old code dead");
  eq(s.call("enter", { code }).error, "bad_code", "a dead shared code is just wrong");
  eq(s.call("enter", { code: again }).error, "shared", "enter with a live shared code asks for name and email");
});

check("same email: says it is registered, no second row (owner 2026-12-08, option ก)", () => {
  const s = ready(1);
  const code = shared(s);
  eq(s.call("enterShared", { code, name: "ซ้ำ รายชื่อ", email: "P0@example.com" }).data, { exists: true }, "listed email");
  const r = s.call("enterShared", { code, name: "คน ใหม่", email: "n@example.com" });
  s.call("start", { code: r.data.code, examId: s.examId });
  eq(s.call("enterShared", { code, name: "คน ใหม่", email: "n@example.com" }).data, { exists: true }, "own earlier sign-up");
  eq(s.g.ctx.table_("Candidates").rows().length, 2);
  eq(s.g.ctx.table_("Attempts").rows().length, 1, "no new attempt");
  s.call("setExamState", { id: s.examId, state: "closed" }, s.admin);
  eq(s.call("enterShared", { code, name: "ปิด แล้ว", email: "c@example.com" }).error, "bad_code", "closed exam");
});
check("merge moves attempts", () => {
  const s = ready(2);
  const code = shared(s);
  const r = s.call("enterShared", { code, name: "คน 0 (มือถือ)", email: "other@example.com" });
  const newId = s.call("candidates", { courseId: s.courseId }, s.admin).data.find(p => p.source === "shared").id;
  const aid = s.call("start", { code: r.data.code, examId: s.examId }).data.attempt.id;
  eq(s.call("confirmCandidate", { id: newId, mergeInto: s.people[0].id }, s.admin).error, "in_progress", "not while sitting");
  s.call("submit", { code: r.data.code, attemptId: aid });
  eq(s.call("confirmCandidate", { id: newId }, s.admin).ok, true);
  eq(s.g.ctx.table_("Candidates").get(newId).confirmed, true, "confirmed in place");
  eq(s.call("confirmCandidate", { id: newId, mergeInto: newId }, s.admin).error, "bad_merge");
  // person 1 already sat the exam → cannot take a second attempt for the same exam
  const a1 = s.call("start", { code: s.codes[1], examId: s.examId }).data.attempt.id;
  s.call("submit", { code: s.codes[1], attemptId: a1 });
  eq(s.call("confirmCandidate", { id: newId, mergeInto: s.people[1].id }, s.admin).error, "conflict");
  const m = s.call("confirmCandidate", { id: newId, mergeInto: s.people[0].id }, s.admin);
  assert(m.ok, JSON.stringify(m));
  eq(s.g.ctx.table_("Candidates").get(newId), null, "shared row removed");
  eq(s.g.ctx.table_("Attempts").get(aid).candidateId, s.people[0].id, "attempt moved");
  eq(s.call("enter", { code: s.codes[0] }).data.exams[0].attempt.state, "submitted", "listed person sees it");
  eq(s.call("enter", { code: r.data.code }).error, "bad_code", "shared person's code gone");
});

run("exam-take").then(f => process.exit(f ? 1 : 0));
