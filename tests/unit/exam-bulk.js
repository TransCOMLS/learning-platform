"use strict";
/* Exam backend: saving or copying a large exam reads each sheet once (owner 2026-12-13: 100 imported questions
   ran past the page's wait — every question re-read the whole Questions sheet, and each read flushes the writes). */
const { check, eq, assert, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const opt = [{ id: "a", th: "ก", en: "A" }, { id: "b", th: "ข", en: "B" }];
function hundred(courseId, ids) {
  const qs = [];
  for (let i = 0; i < 100; i++) qs.push({ id: ids ? ids[i] : "c" + i, sectionId: i < 50 ? "p1" : "p2", type: "choice",
    textTh: "ข้อ " + (i + 1), textEn: "Q " + (i + 1), points: 1, options: opt, key: "a" });
  return qs;
}
const readsOf = (s, f) => { s.g.reads.length = 0; const r = f(); return { r, n: s.g.reads.length }; };

check("a new exam of 100 questions: few sheet reads, every question stored in order", () => {
  const s = world();
  const { r, n } = readsOf(s, () => s.call("saveExam", { exam: { courseId: s.courseId, titleTh: "ร้อยข้อ", passRule: { type: "none" } },
    sections: [{ id: "p1", titleTh: "ส่วน 1" }, { id: "p2", titleTh: "ส่วน 2" }], questions: hundred(s.courseId) }, s.admin));
  eq(r.ok, true);
  assert(n <= 40, "sheet reads " + n);
  eq(r.data.questions.length, 100);
  eq(r.data.questions.map(q => q.textTh).slice(48, 52), ["ข้อ 49", "ข้อ 50", "ข้อ 51", "ข้อ 52"]);
});

check("saving it again (edits, one removed, two added) also reads little and keeps the ids", () => {
  const s = world();
  const first = s.call("saveExam", { exam: { courseId: s.courseId, titleTh: "ร้อยข้อ", passRule: { type: "none" } },
    sections: [{ id: "p1", titleTh: "ส่วน 1" }, { id: "p2", titleTh: "ส่วน 2" }], questions: hundred(s.courseId) }, s.admin).data;
  const qs = first.questions.map(q => Object.assign({}, q, { textTh: q.textTh + " (แก้)" }));
  qs.splice(10, 1);
  qs.push(Object.assign({}, qs[0], { id: undefined, textTh: "ใหม่ 1" }), Object.assign({}, qs[0], { id: undefined, textTh: "ใหม่ 2" }));
  const { r, n } = readsOf(s, () => s.call("saveExam", { exam: Object.assign({}, first.exam), sections: first.sections, questions: qs }, s.admin));
  eq(r.ok, true);
  assert(n <= 40, "sheet reads " + n);
  eq(r.data.questions.length, 101);
  eq(r.data.questions[0].id, first.questions[0].id, "ids kept");
  eq(r.data.questions[0].textTh, "ข้อ 1 (แก้)");
  eq(r.data.questions.some(q => q.id === first.questions[10].id), false, "removed");
  eq(s.g.ctx.table_("Questions").rows().filter(q => q.examId === first.exam.id).length, 101, "no rows left behind");
  // the other exam's questions are untouched
  eq(s.g.ctx.table_("Questions").rows().filter(q => q.examId === s.exam.exam.id).length, 3);
});

check("copying a 100-question exam reads little too", () => {
  const s = world();
  const first = s.call("saveExam", { exam: { courseId: s.courseId, titleTh: "ร้อยข้อ", passRule: { type: "none" } },
    sections: [{ id: "p1", titleTh: "ส่วน 1" }, { id: "p2", titleTh: "ส่วน 2" }], questions: hundred(s.courseId) }, s.admin).data;
  const { r, n } = readsOf(s, () => s.call("copyExam", { id: first.exam.id }, s.admin));
  eq(r.ok, true);
  assert(n <= 40, "sheet reads " + n);
  eq(r.data.questions.length, 100);
  eq(r.data.sections.length, 2);
});

run("exam-bulk");
