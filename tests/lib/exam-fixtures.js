/* Shared test data for the exam backend suites. */
"use strict";
const { load } = require("./gas");

const T0 = 1765170000000; // 2025-12-08 05:00 UTC — any fixed time works

/* A course with one exam: a section, a choice question (2 points), a short one and a written one. */
function sampleExam(kind) {
  return {
    exam: { kind: kind || "pre", titleTh: "ทดสอบก่อนอบรม", titleEn: "Pre-test", introTh: "อ่านให้ดี", introEn: "Read well", minutes: 30,
      passRule: { type: "percent", value: 60 }, showScore: true, showAnswers: false, shuffleQuestions: false, shuffleOptions: false },
    sections: [{ id: "s1", order: 1, titleTh: "ส่วนที่ 1", titleEn: "Part 1" }],
    questions: [
      { id: "n1", sectionId: "s1", order: 1, type: "choice", textTh: "ข้อหนึ่ง", textEn: "One", points: 2,
        options: [{ id: "a", th: "ก", en: "A" }, { id: "b", th: "ข", en: "B" }, { id: "c", th: "ค", en: "C" }], key: "a" },
      { id: "n2", sectionId: "s1", order: 2, type: "short", textTh: "ชื่อท่า", textEn: "Name the figure", points: 1, key: ["Barracuda"] },
      { id: "n3", sectionId: "s1", order: 3, type: "written", textTh: "อธิบาย", textEn: "Explain", points: 5, key: null, guide: "ต้องมี 3 ประเด็น" }
    ]
  };
}

/* Loads the backend with an admin signed in and one course (C) holding one saved exam. */
function world(opts) {
  const s = load(opts);
  s.g.now(T0);
  s.g.ctx.setup();
  const admin = s.signIn("owner@example.com");
  const course = s.call("saveCourse", { course: { nameTh: "หลักสูตรผู้ตัดสินว่ายน้ำลีลา", nameEn: "Artistic Swimming Judges", organiser: "สมาคมสมมุติ",
    startDate: "2026-12-11", endDate: "2026-12-15" } }, admin);
  if (!course.ok) throw new Error("saveCourse: " + course.error);
  const ex = Object.assign(sampleExam(), {});
  ex.exam.courseId = course.data.id;
  const saved = s.call("saveExam", ex, admin);
  if (!saved.ok) throw new Error("saveExam: " + saved.error + " " + JSON.stringify(saved.detail || ""));
  return Object.assign(s, { admin, courseId: course.data.id, exam: saved.data });
}

module.exports = { T0, sampleExam, world };
