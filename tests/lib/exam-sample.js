/* A sample exam used by the browser suites: 2 sections and one question of each of the 6 types
   (q1 has a picture, q4 a YouTube clip). examData(courseId, {minutes, showScore, showAnswers, kind}). */
"use strict";
const IMG = "https://lh3.googleusercontent.com/d/IMG1";

function examData(courseId, o) {
  return {
    exam: { courseId, kind: o.kind || "pre", titleTh: "ทดสอบก่อนอบรม", titleEn: "Pre-test", introTh: "อ่านคำสั่งให้ดี", introEn: "Read the instructions", minutes: o.minutes || 30,
      passRule: { type: "percent", value: 60 }, showScore: o.showScore !== false, showAnswers: !!o.showAnswers, shuffleQuestions: false, shuffleOptions: false },
    sections: [{ id: "s1", order: 1, titleTh: "ส่วนที่ 1 กติกา", titleEn: "Part 1 Rules" }, { id: "s2", order: 2, titleTh: "ส่วนที่ 2 ท่า", titleEn: "Part 2 Figures" }],
    questions: [
      { id: "q1", sectionId: "s1", order: 1, type: "choice", textTh: "สระมาตรฐานลึกเท่าไร", textEn: "How deep is a standard pool?", points: 2, media: { image: IMG },
        options: [{ id: "a", th: "3 เมตร", en: "3 metres" }, { id: "b", th: "1 เมตร", en: "1 metre" }, { id: "c", th: "10 เมตร", en: "10 metres" }], key: "a", explainTh: "ตามกติกาข้อสมมุติ", explainEn: "By the sample rule" },
      { id: "q2", sectionId: "s1", order: 2, type: "truefalse", textTh: "ผู้ตัดสินมี 5 คน", textEn: "There are 5 judges", points: 1, key: "t" },
      { id: "q3", sectionId: "s1", order: 3, type: "multi", textTh: "ข้อใดเป็นท่าพื้นฐาน", textEn: "Which are basic positions?", points: 2,
        options: [{ id: "a", th: "ท่าแบ็กเลย์เอาต์", en: "Back layout" }, { id: "b", th: "ท่าวิ่ง", en: "Running" }, { id: "c", th: "ท่าบัลเลต์เลก", en: "Ballet leg" }], key: ["a", "c"] },
      { id: "q4", sectionId: "s2", order: 1, type: "number", textTh: "คะแนนเต็มกี่คะแนน", textEn: "What is the top score?", points: 1, media: { video: "https://youtu.be/dQw4w9WgXcQ" }, key: { value: 10 } },
      { id: "q5", sectionId: "s2", order: 2, type: "short", textTh: "ชื่อท่าในคลิป", textEn: "Name the figure in the clip", points: 1, key: ["Barracuda"] },
      { id: "q6", sectionId: "s2", order: 3, type: "written", textTh: "อธิบายการให้คะแนน", textEn: "Explain the scoring", points: 5, key: null, guide: "GUIDE-SECRET" }
    ]
  };
}

/* oneLang: q1 Thai only (option c English only), q2 English only, q3 option a Thai only — the page shows the language that exists */
function oneLang(d) {
  const q = d.questions;
  q[0].textEn = ""; q[0].options = [{ id: "a", th: "3 เมตร", en: "" }, { id: "b", th: "1 เมตร", en: "" }, { id: "c", th: "", en: "10 metres" }];
  q[1].textTh = "";
  q[2].options[0].en = "";
  return d;
}
function examDataFor(courseId, o) { const d = examData(courseId, o); return o.oneLang ? oneLang(d) : d; }

module.exports = { examData: examDataFor, IMG };
