"use strict";
/* Certificates of Achievement (owner 2026-12-17; spec 2026-12-15-railway-otp-platform-design.md §9). All names are made up. */
const { check, eq, assert, run } = require("../lib/harness");
const { world, sampleExam } = require("../lib/exam-fixtures");

const PDF = Buffer.from("%PDF-1.7\n% made-up template\n").toString("base64");

/* An exam of two parts, each with a part pass mark (50 %), plus an overall rule of 50 %. */
function twoParts(s, extra) {
  const ex = sampleExam("post");
  ex.exam.courseId = s.courseId;
  ex.exam.titleEn = "Post-test"; ex.exam.titleTh = "ทดสอบหลังอบรม";
  ex.sections = [{ id: "s1", order: 1, titleTh: "ส่วนที่ 1", titleEn: "Rules" }, { id: "s2", order: 2, titleTh: "ส่วนที่ 2", titleEn: "" }];
  ex.questions = [
    { id: "q1", sectionId: "s1", order: 1, type: "choice", textTh: "หนึ่ง", textEn: "One", points: 1,
      options: [{ id: "a", th: "ก", en: "A" }, { id: "b", th: "ข", en: "B" }], key: "a" },
    { id: "q2", sectionId: "s2", order: 2, type: "choice", textTh: "สอง", textEn: "Two", points: 1,
      options: [{ id: "a", th: "ก", en: "A" }, { id: "b", th: "ข", en: "B" }], key: "a" }
  ];
  ex.exam.passRule = { type: "none", sections: { s1: { type: "percent", value: 50 }, s2: { type: "percent", value: 50 } } };
  Object.assign(ex.exam, extra || {});
  const r = s.call("saveExam", ex, s.admin);
  if (!r.ok) throw new Error("saveExam " + r.error);
  return r.data;
}

/* ---------- task 1: settings + template ---------- */
check("certMode: none by default; whole / parts saved; anything else refused", () => {
  const s = world();
  const id = s.exam.exam.id;
  eq(s.call("exam", { id }, s.admin).data.exam.certMode, "none");
  eq(s.call("examSettings", { id, certMode: "whole" }, s.admin).data.exam.certMode, "whole");
  eq(s.call("examSettings", { id, certMode: "every" }, s.admin).error, "bad_cert_mode");
});

check("certMode parts needs 2+ parts, each with a part pass mark", () => {
  const s = world();
  eq(s.call("examSettings", { id: s.exam.exam.id, certMode: "parts" }, s.admin).error, "bad_cert_mode", "one part");
  const two = twoParts(s);
  eq(s.call("examSettings", { id: two.exam.id, certMode: "parts" }, s.admin).data.exam.certMode, "parts");
  const first = two.sections[0].id;
  const r = s.call("examSettings", { id: two.exam.id, passRule: { type: "percent", value: 50, sections: { [first]: { type: "percent", value: 50 } } } }, s.admin);
  eq(r.error, "bad_cert_mode", "dropping a part rule while parts mode is on");
});

check("course certYears: 0–10 saved and returned; others refused; default empty", () => {
  const s = world();
  const c = s.call("courses", {}, s.admin).data.find(x => x.id === s.courseId);
  eq(c.certYears, "");
  const save = y => s.call("saveCourse", { course: Object.assign({}, c, { certYears: y }) }, s.admin);
  eq(save(2).data.certYears, 2);
  eq(save(0).data.certYears, 0);
  eq(save(11).error, "bad_cert_years");
  eq(save("x").error, "bad_cert_years");
});

check("template: admin uploads a PDF to a private folder; replace trashes the old one; remove", () => {
  const s = world();
  eq(s.call("certTemplate", { courseId: s.courseId, base64: Buffer.from("not a pdf").toString("base64") }, s.admin).error, "bad_type");
  const r = s.call("certTemplate", { courseId: s.courseId, base64: PDF }, s.admin);
  assert(r.ok, JSON.stringify(r));
  eq(r.data.course.hasTemplate, true);
  const f1 = s.g.drive.files.find(f => !f.trashed && /template/i.test(f.name));
  assert(f1, "file stored");
  eq(f1.sharing, undefined, "never shared");
  s.call("certTemplate", { courseId: s.courseId, base64: PDF }, s.admin);
  eq(f1.trashed, true, "old one trashed");
  eq(s.call("certTemplate", { courseId: s.courseId, remove: true }, s.admin).data.course.hasTemplate, false);
});

check("template: a proctor may not upload; the course's manager may", () => {
  const s = world();
  s.call("saveStaff", { email: "p@example.com", role: "proctor", courses: [s.courseId] }, s.admin);
  s.call("saveStaff", { email: "m@example.com", role: "manager", courses: [s.courseId] }, s.admin);
  eq(s.call("certTemplate", { courseId: s.courseId, base64: PDF }, s.signIn("p@example.com")).error, "forbidden");
  eq(s.call("certTemplate", { courseId: s.courseId, base64: PDF }, s.signIn("m@example.com")).ok, true);
});

check("template: over 10 MB refused", () => {
  const s = world();
  const big = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(10 * 1024 * 1024)]).toString("base64");
  eq(s.call("certTemplate", { courseId: s.courseId, base64: big }, s.admin).error, "too_big");
});

run("exam-certs");
