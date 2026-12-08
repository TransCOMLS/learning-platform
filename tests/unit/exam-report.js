"use strict";
/* Exam backend: the report action (counts, stats, sections, items, people; latest attempt per person). */
const { check, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];

/* 6 candidates; the first 5 submit the given answers ([n1, n2, n3]); the 6th never starts. */
function setup(answers) {
  const s = world();
  const rows = [];
  for (let i = 0; i < 6; i++) rows.push({ name: "คนที่ " + i, email: "p" + i + "@example.com", org: "หน่วย " + i });
  s.call("addCandidates", { courseId: s.courseId, rows }, s.admin);
  s.people = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.examId = s.exam.exam.id;
  const [n1, n2, n3] = s.exam.questions.map(q => q.id);
  s.Q = { n1, n2, n3 };
  s.call("setExamState", { id: s.examId, state: "open" }, s.admin);
  s.code = i => codeIn(s.g.mails.find(m => m.to === "p" + i + "@example.com"));
  s.take = (i, ans) => {
    const code = s.code(i);
    const a = s.call("start", { code, examId: s.examId }).data.attempt;
    const map = {};
    [n1, n2, n3].forEach((q, k) => { if (ans[k] !== undefined) map[q] = ans[k]; });
    s.call("save", { code, attemptId: a.id, answers: map });
    s.call("submit", { code, attemptId: a.id });
    return a.id;
  };
  s.atts = answers.map((ans, i) => s.take(i, ans));
  return s;
}
const FIVE = [["a", "Barracuda"], ["b", "Barracuda"], ["b", "x"], ["a", "x", "ข้อความ"], ["a", "Barracuda", "ยังไม่ตรวจ"]];

check("stats on a fixed set of 5 attempts (exact mean/median/passRate)", () => {
  const s = setup(FIVE);
  s.call("grade", { attemptId: s.atts[3], qid: s.Q.n3, points: 5 }, s.admin);
  const r = s.call("report", { examId: s.examId }, s.admin);
  eq(r.ok, true, JSON.stringify(r));
  const d = r.data;
  eq(d.counts, { invited: 6, started: 5, submitted: 5, pending: 1 });
  eq(d.stats, { mean: 2.75, median: 2, max: 7, min: 0, passRate: 25 });
  eq(d.sections.map(x => [x.titleTh, x.mean, x.max]), [["ส่วนที่ 1", 2.75, 8]]);
  eq(d.people.length, 6);
  const p3 = d.people.find(p => p.name === "คนที่ 3");
  eq([p3.total, p3.max, p3.percent, p3.result, p3.attempts], [7, 8, 87.5, "pass", 1]);
  eq(d.people.find(p => p.name === "คนที่ 4").result, "pending");
  const p5 = d.people.find(p => p.name === "คนที่ 5");
  eq([p5.total, p5.result, p5.attempts], ["", "", 0]);
});

check("retake uses the latest attempt", () => {
  const s = setup([["b", "x"]]);
  s.call("grant", { candidateId: s.people[0].id, examId: s.examId, kind: "retake", reason: "เน็ตหลุด" }, s.admin);
  s.take(0, ["a", "Barracuda"]);
  const p = s.call("report", { examId: s.examId }, s.admin).data.people.find(x => x.name === "คนที่ 0");
  eq([p.total, p.attempts, p.answers[s.Q.n1]], [3, 2, "a"]);
});

check("items correctRate and topWrong", () => {
  const s = setup(FIVE);
  s.call("grade", { attemptId: s.atts[3], qid: s.Q.n3, points: 5 }, s.admin);
  const items = s.call("report", { examId: s.examId }, s.admin).data.items;
  const by = id => items.find(x => x.qid === id);
  eq([by(s.Q.n1).order, by(s.Q.n1).correctRate, by(s.Q.n1).topWrong], [1, 60, { optId: "b", count: 2 }]);
  eq([by(s.Q.n2).correctRate, by(s.Q.n2).topWrong], [60, undefined]);
  eq(by(s.Q.n3).correctRate, 25, "pending answer left out");
});

check("report needs the course: proctor of another course → forbidden; unknown exam → not_found", () => {
  const s = setup([]);
  s.call("saveStaff", { email: "pro@example.com", role: "proctor", courses: [] }, s.admin);
  eq(s.call("report", { examId: s.examId }, s.signIn("pro@example.com")).error, "forbidden");
  eq(s.call("report", { examId: "nope" }, s.admin).error, "not_found");
  eq(s.call("report", { examId: s.examId }).error, "signin");
});

run("exam-report").then(f => process.exit(f ? 1 : 0));
