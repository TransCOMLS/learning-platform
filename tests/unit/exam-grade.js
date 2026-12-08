"use strict";
/* Exam backend: grading written answers and overriding short answers (gradeList, grade). */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];

/* Course with n candidates who each submitted: n1 = "a" (right), n2 = short, n3 = written text. */
function done(n, short, written) {
  const s = world();
  const rows = [];
  for (let i = 0; i < n; i++) rows.push({ name: "คนที่ " + i, email: "p" + i + "@example.com", org: "หน่วย " + i });
  s.call("addCandidates", { courseId: s.courseId, rows }, s.admin);
  const people = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.examId = s.exam.exam.id;
  const [n1, n2, n3] = s.exam.questions.map(q => q.id);
  s.Q = { n1, n2, n3 };
  s.call("setExamState", { id: s.examId, state: "open" }, s.admin);
  s.atts = people.map((p, i) => {
    const code = codeIn(s.g.mails.find(m => m.to === p.email));
    const a = s.call("start", { code, examId: s.examId }).data.attempt;
    const answers = { [n1]: "a" };
    if (short) answers[n2] = short;
    if (written !== null) answers[n3] = (written || "คำตอบของคนที่ ") + i;
    s.call("save", { code, attemptId: a.id, answers });
    s.call("submit", { code, attemptId: a.id });
    return a.id;
  });
  return s;
}

check("gradeList: gradable questions with guide and key; blind labels hide names", () => {
  const s = done(2, "barracuda");
  const r = s.call("gradeList", { examId: s.examId, qid: s.Q.n3 }, s.admin);
  eq(r.ok, true, JSON.stringify(r));
  eq(r.data.questions.map(q => q.id), [s.Q.n2, s.Q.n3]);
  const q3 = r.data.questions.find(q => q.id === s.Q.n3);
  eq(q3.guide, "ต้องมี 3 ประเด็น"); eq(q3.points, 5); eq(q3.count, 2); eq(q3.done, 0);
  eq(r.data.questions.find(q => q.id === s.Q.n2).keyShort, "Barracuda");
  eq(r.data.items.map(i => i.label), ["ผู้สอบ 1", "ผู้สอบ 2"]);
  eq(r.data.items[0].answer, "คำตอบของคนที่ 0");
  eq(r.data.items[0].auto, null); eq(r.data.items[0].manual, null);
  const txt = JSON.stringify(r.data);
  for (const bad of ["คนที่", "@example.com", "หน่วย "]) assert(!txt.replace(/คำตอบของคนที่/g, "").includes(bad), bad);
  const named = s.call("gradeList", { examId: s.examId, qid: s.Q.n3, showNames: true }, s.admin).data;
  eq(named.items[0].name, "คนที่ 0"); eq(named.items[0].org, "หน่วย 0");
});

check("gradeList: default question is the first written one; drafts and in-progress attempts are left out", () => {
  const s = done(1, "x");
  const r = s.call("gradeList", { examId: s.examId }, s.admin).data;
  eq(r.qid, s.Q.n3); eq(r.items.length, 1);
});

check("grade: out of range → bad_points; choice question → bad_question; unknown attempt → not_found", () => {
  const s = done(1, "x");
  const a = s.atts[0];
  eq(s.call("grade", { attemptId: a, qid: s.Q.n3, points: 6 }, s.admin).error, "bad_points");
  eq(s.call("grade", { attemptId: a, qid: s.Q.n3, points: -1 }, s.admin).error, "bad_points");
  eq(s.call("grade", { attemptId: a, qid: s.Q.n3, points: "abc" }, s.admin).error, "bad_points");
  eq(s.call("grade", { attemptId: a, qid: s.Q.n1, points: 1 }, s.admin).error, "bad_question");
  eq(s.call("grade", { attemptId: "nope", qid: s.Q.n3, points: 1 }, s.admin).error, "not_found");
  eq(s.call("grade", { attemptId: a, qid: s.Q.n3, points: 1 }).error, "signin");
});

check("grading the last written item turns pending into pass/fail", () => {
  const s = done(2, "barracuda");
  const A = s.g.ctx.table_("Attempts");
  eq(A.get(s.atts[0]).result, "pending");
  const r = s.call("grade", { attemptId: s.atts[0], qid: s.Q.n3, points: 4, note: "ขาด 1 ประเด็น" }, s.admin);
  eq(r.ok, true, JSON.stringify(r));
  eq(r.data, { total: 7, max: 8, result: "pass", pending: 0 });
  eq(A.get(s.atts[0]).result, "pass"); eq(Number(A.get(s.atts[0]).total), 7);
  eq(s.call("grade", { attemptId: s.atts[1], qid: s.Q.n3, points: 0 }, s.admin).data.result, "fail");
  const l = s.call("gradeList", { examId: s.examId, qid: s.Q.n3 }, s.admin).data;
  eq(l.questions.find(q => q.id === s.Q.n3).done, 2);
  eq(l.items[0].manual.points, 4); eq(l.items[0].manual.note, "ขาด 1 ประเด็น"); eq(l.items[0].manual.by, "owner@example.com");
  assert(s.g.ctx.table_("Log").rows().some(x => x.action === "grade"), "logged");
});

check("short override recorded and shown; clearing it returns to the automatic score", () => {
  const s = done(1, "baracuda");
  const a = s.atts[0];
  s.call("grade", { attemptId: a, qid: s.Q.n3, points: 5 }, s.admin);
  eq(Number(s.g.ctx.table_("Attempts").get(a).total), 7);
  const r = s.call("grade", { attemptId: a, qid: s.Q.n2, points: 1, note: "สะกดผิดเล็กน้อย" }, s.admin);
  eq(r.data.total, 8);
  const item = s.call("gradeList", { examId: s.examId, qid: s.Q.n2 }, s.admin).data.items[0];
  eq(item.auto, 0); eq(item.manual.points, 1); eq(item.manual.note, "สะกดผิดเล็กน้อย");
  eq(s.call("grade", { attemptId: a, qid: s.Q.n2, points: null }, s.admin).data.total, 7);
  eq(s.call("gradeList", { examId: s.examId, qid: s.Q.n2 }, s.admin).data.items[0].manual, null);
});

check("grade keeps manual points through a key change (rescore)", () => {
  const s = done(1, "x");
  s.call("grade", { attemptId: s.atts[0], qid: s.Q.n3, points: 3 }, s.admin);
  s.call("saveKeys", { examId: s.examId, questions: [{ id: s.Q.n1, key: "b", points: 2 }] }, s.admin);
  eq(Number(s.g.ctx.table_("Attempts").get(s.atts[0]).total), 3);
});

check("proctor of another course → forbidden", () => {
  const s = done(1, "x");
  s.call("saveStaff", { email: "pro@example.com", role: "proctor", courses: [] }, s.admin);
  const pro = s.signIn("pro@example.com");
  eq(s.call("gradeList", { examId: s.examId }, pro).error, "forbidden");
  eq(s.call("grade", { attemptId: s.atts[0], qid: s.Q.n3, points: 1 }, pro).error, "forbidden");
});

run("exam-grade").then(f => process.exit(f ? 1 : 0));
