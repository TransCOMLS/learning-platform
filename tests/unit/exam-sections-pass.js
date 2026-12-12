"use strict";
/* Exam backend: pass rules per section (owner 2026-12-12, option ข.: "each part of 50 must get about 35 right"). */
const { check, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const opt = [{ id: "a", th: "ก", en: "A" }, { id: "b", th: "ข", en: "B" }];
const ch = (id, sectionId) => ({ id, sectionId, type: "choice", textTh: "ข้อ " + id, textEn: "Q " + id, points: 1, options: opt, key: "a" });

/* A second exam with two parts of 4 one-point questions each; rule as given (client section ids p1 / p2). */
function twoParts(rule, extraQ) {
  const s = world();
  const qs = [ch("a1", "p1"), ch("a2", "p1"), ch("a3", "p1"), ch("a4", "p1"), ch("b1", "p2"), ch("b2", "p2"), ch("b3", "p2"), ch("b4", "p2")];
  if (extraQ) qs.push(extraQ);
  const saved = s.call("saveExam", {
    exam: { courseId: s.courseId, kind: "post", titleTh: "สอบหลังอบรม", titleEn: "Post-test", minutes: 30, passRule: rule, showScore: true },
    sections: [{ id: "p1", titleTh: "ส่วนที่ 1", titleEn: "Part 1" }, { id: "p2", titleTh: "ส่วนที่ 2", titleEn: "Part 2" }],
    questions: qs }, s.admin);
  if (!saved.ok) throw new Error("saveExam: " + saved.error);
  s.ex = saved.data;
  s.secIds = s.ex.sections.map(x => x.id);
  s.qid = {}; s.ex.questions.forEach((q, i) => { s.qid[qs[i].id] = q.id; });
  return s;
}
function invite(s) {
  s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "สมมุติ ใจดี", email: "p@example.com" }] }, s.admin);
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.code = codeIn(s.g.mails.find(m => m.to === "p@example.com"));
  s.call("setExamState", { id: s.ex.exam.id, state: "open" }, s.admin);
}
/* Sits the exam answering the listed question ids right ("a") and every other one wrong ("b"). */
function sit(s, right, extra) {
  const id = s.call("start", { code: s.code, examId: s.ex.exam.id }).data.attempt.id;
  const answers = Object.assign({}, extra || {});
  ["a1", "a2", "a3", "a4", "b1", "b2", "b3", "b4"].forEach(k => { answers[s.qid[k]] = right.indexOf(k) > -1 ? "a" : "b"; });
  eq(s.call("save", { code: s.code, attemptId: id, answers }).ok, true);
  return s.call("submit", { code: s.code, attemptId: id }).data.result;
}
const both = (s, v) => ({ [s.secIds[0]]: { type: "count", value: v }, [s.secIds[1]]: { type: "count", value: v } });

check("saveExam keeps a section rule, keyed by the stored section ids", () => {
  const s = twoParts({ type: "none", sections: { p1: { type: "count", value: 3 }, p2: { type: "percent", value: 75 } } });
  eq(s.ex.exam.passRule, { type: "none", sections: { [s.secIds[0]]: { type: "count", value: 3 }, [s.secIds[1]]: { type: "percent", value: 75 } } });
  // saving again with the stored ids keeps them
  const again = s.call("saveExam", { exam: Object.assign({}, s.ex.exam), sections: s.ex.sections, questions: s.ex.questions }, s.admin);
  eq(again.ok, true);
  eq(Object.keys(again.data.exam.passRule.sections), s.secIds);
});

check("a rule for a section that is not in the exam, or a bad value, is refused", () => {
  const s = twoParts({ type: "none" });
  eq(s.call("examSettings", { id: s.ex.exam.id, passRule: { type: "none", sections: { S_nope: { type: "count", value: 3 } } } }, s.admin).error, "bad_rule");
  eq(s.call("examSettings", { id: s.ex.exam.id, passRule: { type: "none", sections: { [s.secIds[0]]: { type: "percent", value: 120 } } } }, s.admin).error, "bad_rule");
  eq(s.call("examSettings", { id: s.ex.exam.id, passRule: { type: "none", sections: { [s.secIds[0]]: { type: "none", value: 3 } } } }, s.admin).error, "bad_rule");
  eq(s.call("examSettings", { id: s.ex.exam.id, passRule: { type: "none", sections: { [s.secIds[0]]: { type: "count", value: -1 } } } }, s.admin).error, "bad_rule");
  const w = world();
  eq(w.call("saveExam", { exam: { courseId: w.courseId, titleTh: "x", passRule: { type: "none", sections: { zz: { type: "count", value: 1 } } } },
    sections: [{ id: "p1", titleTh: "ส่วน 1" }], questions: [ch("q1", "p1")] }, w.admin).error, "bad_rule", "saveExam with an unknown part");
});

check("every part must pass: part 1 all right + part 2 half → fail", () => {
  const s = twoParts({ type: "none" });
  eq(s.call("examSettings", { id: s.ex.exam.id, passRule: { type: "none", sections: both(s, 3) } }, s.admin).ok, true);
  invite(s);
  eq(sit(s, ["a1", "a2", "a3", "a4", "b1", "b2"]), "fail");
  const r = s.call("result", { code: s.code, examId: s.ex.exam.id }).data;
  eq(r.result, "fail");
  eq(r.sections.map(x => [x.id, x.full, x.n, x.total, x.max, x.ok]), [[s.secIds[0], 4, 4, 4, 4, true], [s.secIds[1], 2, 4, 2, 4, false]]);
  eq(r.sections[0].rule, { type: "count", value: 3 });
  eq([r.sections[0].titleTh, r.sections[1].titleEn], ["ส่วนที่ 1", "Part 2"]);
});

check("both parts reach their rule → pass; the overall rule must pass too when set", () => {
  const s = twoParts({ type: "none" });
  s.call("examSettings", { id: s.ex.exam.id, passRule: { type: "none", sections: both(s, 3) } }, s.admin);
  invite(s);
  eq(sit(s, ["a1", "a2", "a3", "b1", "b2", "b3"]), "pass");
  // overall 80 % as well: 6/8 = 75 % → the rescore turns it into a fail
  s.call("examSettings", { id: s.ex.exam.id, passRule: { type: "percent", value: 80, sections: both(s, 3) } }, s.admin);
  eq(s.call("result", { code: s.code, examId: s.ex.exam.id }).data.result, "fail");
  s.call("examSettings", { id: s.ex.exam.id, passRule: { type: "percent", value: 70, sections: both(s, 3) } }, s.admin);
  eq(s.call("result", { code: s.code, examId: s.ex.exam.id }).data.result, "pass");
});

check("score and percent rules per part", () => {
  const c = world().g.ctx;
  const qs = [{ id: "x1", sectionId: "A", points: 2 }, { id: "x2", sectionId: "A", points: 2 }, { id: "y1", sectionId: "B", points: 5 }];
  const sc = { per: { x1: 2, x2: 0, y1: 4 }, total: 6, max: 9, pendingCount: 0 };
  eq(c.passOf_({ type: "none", sections: { A: { type: "score", value: 2 }, B: { type: "percent", value: 80 } } }, sc, qs), "pass");
  eq(c.passOf_({ type: "none", sections: { A: { type: "percent", value: 60 } } }, sc, qs), "fail");
  eq(c.passOf_({ type: "none", sections: { B: { type: "count", value: 1 } } }, sc, qs), "fail", "4 of 5 is not full marks");
  eq(c.passOf_({ type: "none", sections: {} }, sc, qs), "none", "empty sections = no rule");
  eq(c.passOf_({ type: "none", sections: { A: { type: "score", value: 2 } } }, Object.assign({}, sc, { pendingCount: 1 }), qs), "pending");
});

check("a written answer not marked yet → pending, with the parts still listed", () => {
  const w = { id: "w1", sectionId: "p2", type: "written", textTh: "อธิบาย", textEn: "Explain", points: 2, key: null };
  const s = twoParts({ type: "none", sections: { p1: { type: "count", value: 3 }, p2: { type: "count", value: 3 } } }, w);
  invite(s);
  const wid = s.ex.questions[8].id;
  eq(sit(s, ["a1", "a2", "a3", "b1", "b2", "b3"], { [wid]: "คำตอบ" }), "pending");
  const r = s.call("result", { code: s.code, examId: s.ex.exam.id }).data;
  eq(r.result, "pending");
  eq(r.sections.map(x => x.ok), [true, null], "the part with the unmarked answer waits");
  const att = s.call("report", { examId: s.ex.exam.id }, s.admin).data.people[0];
  eq(s.call("grade", { attemptId: s.g.ctx.table_("Attempts").rows()[0].id, qid: wid, points: 2 }, s.admin).ok, true);
  eq(att.result, "pending");
  eq(s.call("result", { code: s.code, examId: s.ex.exam.id }).data.result, "pass");
});

check("report: each person's parts, and the exam's rule", () => {
  const s = twoParts({ type: "none", sections: { p1: { type: "count", value: 3 }, p2: { type: "count", value: 3 } } });
  invite(s);
  sit(s, ["a1", "a2", "a3", "a4", "b1"]);
  const rep = s.call("report", { examId: s.ex.exam.id }, s.admin).data;
  eq(rep.exam.passRule.sections[s.secIds[1]], { type: "count", value: 3 });
  const p = rep.people[0];
  eq(p.result, "fail");
  eq(p.sections, { [s.secIds[0]]: { total: 4, max: 4, full: 4, n: 4, ok: true }, [s.secIds[1]]: { total: 1, max: 4, full: 1, n: 4, ok: false } });
});

check("old exams (no section rule) work as before: no parts in the result", () => {
  const s = twoParts({ type: "count", value: 5 });
  invite(s);
  eq(sit(s, ["a1", "a2", "a3", "a4", "b1"]), "pass");
  const r = s.call("result", { code: s.code, examId: s.ex.exam.id }).data;
  eq(r.sections, undefined);
  eq(s.ex.exam.passRule, { type: "count", value: 5 });
  eq(s.call("report", { examId: s.ex.exam.id }, s.admin).data.people[0].sections, undefined);
});

check("score hidden → no parts shown either", () => {
  const s = twoParts({ type: "none", sections: { p1: { type: "count", value: 3 } } });
  s.call("examSettings", { id: s.ex.exam.id, showScore: false, showAnswers: true }, s.admin);
  invite(s);
  sit(s, ["a1"]);
  eq(s.call("result", { code: s.code, examId: s.ex.exam.id }).data.sections, undefined);
});

check("copyExam moves the rule onto the new section ids", () => {
  const s = twoParts({ type: "none", sections: { p1: { type: "count", value: 3 }, p2: { type: "percent", value: 70 } } });
  const copy = s.call("copyExam", { id: s.ex.exam.id, kind: "other" }, s.admin).data;
  const ids = copy.sections.map(x => x.id);
  eq(ids.some(id => s.secIds.indexOf(id) > -1), false, "new ids");
  eq(copy.exam.passRule, { type: "none", sections: { [ids[0]]: { type: "count", value: 3 }, [ids[1]]: { type: "percent", value: 70 } } });
});

check("removing a part drops its rule", () => {
  const s = twoParts({ type: "none", sections: { p1: { type: "count", value: 3 }, p2: { type: "count", value: 3 } } });
  const e = s.ex;
  const saved = s.call("saveExam", { exam: Object.assign({}, e.exam), sections: [e.sections[0]],
    questions: e.questions.map(q => Object.assign({}, q, { sectionId: e.sections[0].id })) }, s.admin);
  eq(saved.ok, true);
  eq(saved.data.exam.passRule, { type: "none", sections: { [s.secIds[0]]: { type: "count", value: 3 } } });
});

run("exam-sections-pass");
