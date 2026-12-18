"use strict";
/* Exam backend: personal statistics on the result (owner 2026-12-18) — the group comparison appears only with 5+ fully marked papers. */
const { check, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const opt = [{ id: "a", th: "ก", en: "A" }, { id: "b", th: "ข", en: "B" }];
const ch = (id, sectionId, type) => ({ id, sectionId, type: type || "choice", textTh: "ข้อ " + id, textEn: "Q " + id, points: 1,
  options: type === "truefalse" ? undefined : opt, key: type === "truefalse" ? "true" : "a" });
const KEYS = ["a1", "a2", "b1", "b2"];

function setup(people) {
  const s = world();
  const qs = [ch("a1", "p1"), ch("a2", "p1"), ch("b1", "p2"), ch("b2", "p2")];
  const saved = s.call("saveExam", { exam: { courseId: s.courseId, kind: "post", titleTh: "สอบ", titleEn: "Test", minutes: 30, passRule: { type: "none" }, showScore: true },
    sections: [{ id: "p1", titleTh: "ส่วน 1" }, { id: "p2", titleTh: "ส่วน 2" }], questions: qs }, s.admin);
  s.ex = saved.data; s.qid = {}; s.ex.questions.forEach((q, i) => { s.qid[qs[i].id] = q.id; });
  s.call("addCandidates", { courseId: s.courseId, rows: people.map((n, i) => ({ name: "คนที่ " + i, email: "p" + i + "@example.com" })) }, s.admin);
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.call("setExamState", { id: s.ex.exam.id, state: "open" }, s.admin);
  s.codes = people.map((n, i) => codeIn(s.g.mails.find(m => m.to === "p" + i + "@example.com")));
  people.forEach((right, i) => {
    const id = s.call("start", { code: s.codes[i], examId: s.ex.exam.id }).data.attempt.id;
    const answers = {}; KEYS.forEach((k, j) => { answers[s.qid[k]] = j < right ? "a" : "b"; });
    s.call("save", { code: s.codes[i], attemptId: id, answers });
    s.call("submit", { code: s.codes[i], attemptId: id });
  });
  return s;
}
const stats = (s, i) => s.call("result", { code: s.codes[i], examId: s.ex.exam.id }).data.stats;

check("under 5 papers: own numbers, no group", () => {
  const s = setup([4, 2, 1, 3]);
  const st = stats(s, 1);
  eq(st.percent, 50); eq(st.cohort, null);
  eq(st.sections.map(x => x.pct), [100, 0]);
  eq(st.sections[0].meanPct, undefined);
  eq(st.types, [{ type: "choice", right: 2, n: 4 }]);
});

check("5 papers: mean, median, percentile and part means", () => {
  const s = setup([4, 2, 1, 3, 0]);
  const st = stats(s, 1);
  eq(st.cohort, { n: 5, meanPct: 50, medianPct: 50, percentile: 50 });
  eq(st.sections.map(x => x.meanPct), [70, 30]);
  eq(stats(s, 0).cohort.percentile, 100);
  eq(stats(s, 4).cohort.percentile, 0);
});

check("showScore off: no statistics", () => {
  const s = setup([4, 2, 1, 3, 0]);
  s.call("examSettings", { id: s.ex.exam.id, showScore: false }, s.admin);
  eq(s.call("result", { code: s.codes[0], examId: s.ex.exam.id }).data.stats, undefined);
});

run("exam-person-stats");
