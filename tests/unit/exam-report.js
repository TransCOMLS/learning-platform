"use strict";
/* Exam backend: the report action (counts, stats, sections, items, people; latest attempt per person). */
const { check, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];

/* 6 candidates; the first 5 submit the given answers ([n1, n2, n3]); the 6th never starts. */
function setup(answers, kind) {
  const s = world();
  if (kind) { // re-save the sample exam with another kind while it is still a draft
    const r = s.call("saveExam", { exam: Object.assign({}, s.exam.exam, { kind }), sections: s.exam.sections, questions: s.exam.questions }, s.admin);
    if (!r.ok) throw new Error("re-save: " + r.error);
    s.exam = r.data;
  }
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

/* Course with the pre exam (max 8) and a post exam (max 10: n1 worth 4). */
function prePost(withPre) {
  const s = setup([], withPre ? "" : "other");
  const { sampleExam } = require("../lib/exam-fixtures");
  const ex = sampleExam("post");
  ex.exam.courseId = s.courseId; ex.exam.titleTh = "ทดสอบหลังอบรม"; ex.exam.titleEn = "Post-test";
  ex.questions[0].points = 4;
  const post = s.call("saveExam", ex, s.admin);
  eq(post.ok, true, JSON.stringify(post));
  s.postId = post.data.exam.id;
  s.call("setExamState", { id: s.postId, state: "open" }, s.admin);
  const pq = post.data.questions.map(q => q.id);
  s.takeOn = (examId, ids, i, ans) => {
    const code = s.code(i);
    const st = s.call("start", { code, examId });
    if (!st.ok) throw new Error("start: " + st.error);
    const map = {};
    ids.forEach((q, k) => { if (ans[k] !== undefined) map[q] = ans[k]; });
    s.call("save", { code, attemptId: st.data.attempt.id, answers: map });
    s.call("submit", { code, attemptId: st.data.attempt.id });
  };
  const preIds = [s.Q.n1, s.Q.n2, s.Q.n3];
  if (withPre) {
    s.takeOn(s.examId, preIds, 0, ["a", "Barracuda"]); // 3/8 = 37.5
    s.takeOn(s.examId, preIds, 1, ["b", "Barracuda"]); // 1/8 = 12.5
    s.takeOn(s.examId, preIds, 2, ["a", "x"]);         // 2/8 = 25, no post
  }
  s.takeOn(s.postId, pq, 0, ["a", "Barracuda"]); // 5/10 = 50
  s.takeOn(s.postId, pq, 1, ["a", "x"]);         // 4/10 = 40
  s.takeOn(s.postId, pq, 3, ["b", "Barracuda"]); // 1/10 = 10, no pre
  return s;
}

check("courseReport: gain in percent with different max scores", () => {
  const s = prePost(true);
  const r = s.call("courseReport", { courseId: s.courseId }, s.admin);
  eq(r.ok, true, JSON.stringify(r));
  const d = r.data;
  eq([d.pre.examId, d.post.examId], [s.examId, s.postId]);
  const by = n => d.people.find(p => p.name === "คนที่ " + n);
  eq([by(0).prePct, by(0).postPct, by(0).gainPct, by(0).postResult], [37.5, 50, 12.5, "fail"]);
  eq([by(1).prePct, by(1).postPct, by(1).gainPct], [12.5, 40, 27.5]);
  eq([by(2).prePct, by(2).postPct, by(2).gainPct], [25, null, null]);
  eq([by(3).prePct, by(3).postPct, by(3).gainPct], [null, 10, null]);
  eq([d.both, d.meanGainPct], [2, 20]);
  s.call("saveStaff", { email: "pro@example.com", role: "proctor", courses: [] }, s.admin);
  eq(s.call("courseReport", { courseId: s.courseId }, s.signIn("pro@example.com")).error, "forbidden");
});

check("courseReport: only post → pre null, no gains", () => {
  const s = prePost(false);
  const d = s.call("courseReport", { courseId: s.courseId }, s.admin).data;
  eq(d.pre, null);
  eq(d.post.examId, s.postId);
  eq([d.both, d.meanGainPct], [0, null]);
  eq(d.people.find(p => p.name === "คนที่ 0").postPct, 50);
  eq(d.people.every(p => p.gainPct === null && p.prePct === null), true);
});

check("live shows in-progress with answered count", () => {
  const s = setup([["a", "Barracuda"]]);           // คนที่ 0 submitted
  const code1 = s.code(1);
  const a = s.call("start", { code: code1, examId: s.examId }).data.attempt;
  s.call("save", { code: code1, attemptId: a.id, answers: { [s.Q.n1]: "b", [s.Q.n2]: " " }, leaves: 2 });
  const r = s.call("live", { examId: s.examId }, s.admin);
  eq(r.ok, true, JSON.stringify(r));
  const by = n => r.data.people.find(p => p.name === n);
  eq(r.data.total, 3);
  eq([by("คนที่ 1").state, by("คนที่ 1").answered, by("คนที่ 1").total, by("คนที่ 1").leaves], ["in_progress", 1, 3, 2]);
  s.g.tick(60000);
  const r2 = s.call("live", { examId: s.examId }, s.admin).data;
  eq(r2.people.find(p => p.name === "คนที่ 1").remainingMs, Number(s.g.ctx.table_("Attempts").get(a.id).dueAt) - s.g.ctx.now_());
  eq([by("คนที่ 0").state, by("คนที่ 0").answered, by("คนที่ 0").remainingMs], ["submitted", 2, null]);
  eq([by("คนที่ 2").state, by("คนที่ 2").answered], ["", 0]);
  eq(r.data.counts, { invited: 6, inProgress: 1, submitted: 1, notStarted: 4 });
  s.call("saveStaff", { email: "pro@example.com", role: "proctor", courses: [] }, s.admin);
  eq(s.call("live", { examId: s.examId }, s.signIn("pro@example.com")).error, "forbidden");
});

run("exam-report").then(f => process.exit(f ? 1 : 0));
