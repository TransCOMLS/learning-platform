"use strict";
/* Exam backend: courses, exam authoring, keys, rescoring, copy, state, settings, images. */
const { check, assert, eq, run } = require("../lib/harness");
const { world, sampleExam } = require("../lib/exam-fixtures");

/* Puts a submitted attempt straight into the sheet (examinee actions come in a later task). */
function submitted(s, examId, answers) {
  const id = s.g.ctx.id_("A");
  s.g.ctx.table_("Attempts").insert({ id, candidateId: s.g.ctx.id_("P"), examId, n: 1, startedAt: s.g.ctx.now_(), dueAt: s.g.ctx.now_() + 1e6,
    submittedAt: s.g.ctx.now_(), answers: JSON.stringify(answers), order: "{}", auto: "{}", manual: "{}", total: 0, max: 0, result: "", state: "submitted", leaves: 0, retake: false });
  return id;
}
const attempt = (s, id) => s.g.ctx.table_("Attempts").get(id);

check("courses lists the course with its exam; exam returns keys", () => {
  const s = world();
  const cs = s.call("courses", {}, s.admin).data;
  eq(cs.length, 1);
  eq(cs[0].nameTh, "หลักสูตรผู้ตัดสินว่ายน้ำลีลา");
  eq(cs[0].deleteAfter, "2027-12-15", "default: one year after the course ends");
  eq(cs[0].exams.length, 1); eq(cs[0].exams[0].kind, "pre"); eq(cs[0].exams[0].state, "draft");
  const ex = s.call("exam", { id: s.exam.exam.id }, s.admin).data;
  eq(ex.questions.length, 3);
  eq(ex.questions[0].key, "a"); eq(ex.questions[1].key, ["Barracuda"]); eq(ex.questions[2].guide, "ต้องมี 3 ประเด็น");
  eq(ex.questions[0].sectionId, ex.sections[0].id, "section ids mapped");
  eq(ex.exam.passRule, { type: "percent", value: 60 });
});

check("proctor sees and edits only their own course", () => {
  const s = world();
  s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: ["OTHER"] }, s.admin);
  const pt = s.signIn("p1@example.com");
  eq(s.call("courses", {}, pt).data.length, 0);
  const ex = sampleExam(); ex.exam.courseId = s.courseId;
  eq(s.call("saveExam", ex, pt).error, "forbidden");
  eq(s.call("exam", { id: s.exam.exam.id }, pt).error, "forbidden");
  eq(s.call("saveCourse", { course: { nameTh: "ใหม่", startDate: "2026-12-11", endDate: "2026-12-15" } }, pt).error, "forbidden", "only admin creates");
});

check("saveExam refuses a choice with 1 option and a missing key", () => {
  const s = world();
  const ex = sampleExam(); ex.exam.courseId = s.courseId;
  ex.questions[0].options = [{ id: "a", th: "ก" }];
  const r = s.call("saveExam", ex, s.admin);
  eq(r.error, "bad_question"); eq(r.detail.n, 1);
  const ex2 = sampleExam(); ex2.exam.courseId = s.courseId; ex2.questions[1].key = [];
  eq(s.call("saveExam", ex2, s.admin).error, "bad_question");
  const ex3 = sampleExam(); ex3.exam.courseId = s.courseId; ex3.questions[0].points = 0;
  eq(s.call("saveExam", ex3, s.admin).error, "bad_question");
});

check("YouTube links become ids; other video hosts → bad_video", () => {
  const s = world();
  const links = ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "https://youtu.be/dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ"];
  for (const link of links) {
    const ex = sampleExam(); ex.exam.courseId = s.courseId; ex.questions[0].media = { video: link };
    const r = s.call("saveExam", ex, s.admin);
    eq(r.data.questions[0].media.video, "dQw4w9WgXcQ", link);
  }
  const ex = sampleExam(); ex.exam.courseId = s.courseId; ex.questions[0].media = { video: "https://vimeo.com/123" };
  eq(s.call("saveExam", ex, s.admin).error, "bad_video");
  const ex4 = sampleExam(); ex4.exam.courseId = s.courseId; ex4.questions[0].media = { image: "javascript:alert(1)" };
  eq(s.call("saveExam", ex4, s.admin).error, "bad_image");
});

check("saveExam on an open exam → not_draft; edits of a draft keep question ids", () => {
  const s = world();
  const id = s.exam.exam.id;
  const again = { exam: s.exam.exam, sections: s.exam.sections, questions: s.exam.questions.map(q => Object.assign({}, q, { textTh: q.textTh + " (แก้)" })) };
  const r = s.call("saveExam", again, s.admin);
  eq(r.data.questions.map(q => q.id), s.exam.questions.map(q => q.id));
  eq(s.call("setExamState", { id, state: "open" }, s.admin).ok, true);
  eq(s.call("saveExam", again, s.admin).error, "not_draft");
});

check("rescore on key change: submitted attempts change total and result; logged", () => {
  const s = world();
  const ex = s.exam, id = ex.exam.id, [q1, q2, q3] = ex.questions;
  s.call("setExamState", { id, state: "open" }, s.admin);
  const a1 = submitted(s, id, { [q1.id]: "a", [q2.id]: "barracuda", [q3.id]: "" });
  const a2 = submitted(s, id, { [q1.id]: "b", [q2.id]: "barracuda", [q3.id]: "" });
  eq(s.call("examSettings", { id, passRule: { type: "score", value: 3 } }, s.admin).ok, true);
  eq([attempt(s, a1).total, attempt(s, a1).result], [3, "pass"]);
  eq([attempt(s, a2).total, attempt(s, a2).result], [1, "fail"]);
  const logs = s.g.sheet("Log").data.length;
  eq(s.call("saveKeys", { examId: id, questions: [{ id: q1.id, key: "b", points: 2 }] }, s.admin).ok, true);
  eq([attempt(s, a1).total, attempt(s, a1).result], [1, "fail"]);
  eq([attempt(s, a2).total, attempt(s, a2).result], [3, "pass"]);
  eq(attempt(s, a2).max, 8);
  assert(s.g.sheet("Log").data.length > logs, "Log row");
  eq(s.call("saveKeys", { examId: id, questions: [{ id: q1.id, key: "zz", points: 2 }] }, s.admin).error, "bad_question");
  eq(s.call("saveKeys", { examId: id, questions: [{ id: q2.id, key: ["Barracuda", "Barracuda bent knee"], points: 4 }] }, s.admin).ok, true);
  eq(attempt(s, a2).total, 6, "points change too");
});

check("copyExam copies sections and questions with new ids, as a draft", () => {
  const s = world();
  const id = s.exam.exam.id;
  s.call("setExamState", { id, state: "open" }, s.admin);
  const r = s.call("copyExam", { id, kind: "post" }, s.admin);
  eq(r.ok, true);
  const c = r.data;
  eq(c.exam.kind, "post"); eq(c.exam.state, "draft"); eq(c.exam.copiedFrom, id);
  eq(c.questions.length, 3); eq(c.sections.length, 1);
  assert(c.questions.every((q, i) => q.id !== s.exam.questions[i].id), "new question ids");
  eq(c.questions[0].sectionId, c.sections[0].id);
  eq(c.questions.map(q => q.key), s.exam.questions.map(q => q.key));
});

check("setExamState: draft → open → closed → open; others refused", () => {
  const s = world();
  const id = s.exam.exam.id;
  eq(s.call("setExamState", { id, state: "closed" }, s.admin).error, "bad_state");
  eq(s.call("setExamState", { id, state: "open" }, s.admin).ok, true);
  eq(s.call("setExamState", { id, state: "draft" }, s.admin).error, "bad_state");
  eq(s.call("setExamState", { id, state: "closed" }, s.admin).ok, true);
  eq(s.call("setExamState", { id, state: "open" }, s.admin).ok, true);
  assert(s.call("exam", { id }, s.admin).data.exam.openedAt > 0);
});

check("answers_locked: pre answers stay hidden until the post exam is closed", () => {
  const s = world();
  const pre = s.exam.exam.id;
  s.call("setExamState", { id: pre, state: "open" }, s.admin);
  submitted(s, pre, {});
  s.call("setExamState", { id: pre, state: "closed" }, s.admin);
  eq(s.call("examSettings", { id: pre, showAnswers: true }, s.admin).ok, true, "no post exam yet");
  eq(s.call("examSettings", { id: pre, showAnswers: false }, s.admin).ok, true);
  const post = s.call("copyExam", { id: pre, kind: "post" }, s.admin).data.exam.id;
  s.call("setExamState", { id: post, state: "open" }, s.admin);
  eq(s.call("examSettings", { id: pre, showAnswers: true }, s.admin).error, "answers_locked");
  s.call("setExamState", { id: post, state: "closed" }, s.admin);
  eq(s.call("examSettings", { id: pre, showAnswers: true }, s.admin).ok, true);
  eq(s.call("exam", { id: pre }, s.admin).data.exam.showAnswers, true);
});

check("uploadImage: over 5 MB → too_big; PNG → lh3 link, shared with link", () => {
  const s = world();
  const big = Buffer.alloc(5 * 1024 * 1024 + 10).toString("base64");
  eq(s.call("uploadImage", { name: "big.png", type: "image/png", base64: big }, s.admin).error, "too_big");
  eq(s.call("uploadImage", { name: "x.gif", type: "image/gif", base64: "R0lG" }, s.admin).error, "bad_type");
  const r = s.call("uploadImage", { name: "pose.png", type: "image/png", base64: Buffer.from("png-bytes").toString("base64") }, s.admin);
  assert(r.ok && r.data.url.startsWith("https://lh3.googleusercontent.com/d/X"), JSON.stringify(r));
  const f = s.g.drive.files[s.g.drive.files.length - 1];
  eq(f.sharing, "anyone");
  eq(f.folder, s.g.props.EXAM_IMAGES_FOLDER_ID);
  s.g.drive.blockSharing = true;
  eq(s.call("uploadImage", { name: "b.png", type: "image/png", base64: "QUJD" }, s.admin).error, "sharing_blocked");
});

/* Imported questions (js/exam-import.js) appended to an exam the way the editor does it. */
function withImport(s, examId) {
  const X = require("../../js/exam-import.js");
  const csv = require("fs").readFileSync(require("path").join(__dirname, "../../apps-script/exam/questions-template.csv"), "utf8").replace(/^\uFEFF/, "");
  const tsv = csv.trim().split(/\r?\n/).map(l => l.replace(/"A,B"/, "A;B").split(",").join("\t")).join("\n");
  const r = X.parse(tsv);
  eq(r.errors, []);
  const full = s.call("exam", { id: examId }, s.admin).data;
  const secs = full.sections.concat([{ id: "imp1", titleTh: "ส่วนที่ 1 กติกา" }, { id: "imp2", titleTh: "ส่วนที่ 2 ท่า" }]);
  const qs = full.questions.concat(r.items.map(i => Object.assign({ sectionId: i.section === "ส่วนที่ 2 ท่า" ? "imp2" : "imp1" }, i.q)));
  return s.call("saveExam", { exam: full.exam, sections: secs, questions: qs }, s.admin);
}

check("import: every parsed type is accepted by saveExam and appended after the existing questions", () => {
  const s = world();
  const r = withImport(s, s.exam.exam.id);
  eq(r.ok, true, JSON.stringify(r));
  eq(r.data.questions.length, 9);
  eq(r.data.questions.slice(3).map(q => q.type), ["choice", "truefalse", "multi", "number", "short", "written"]);
  eq(r.data.questions.slice(3).map(q => q.key), ["b", "t", ["a", "b"], { value: 3, tol: 0.1 }, ["Barracuda", "บาราคูดา"], null]);
  eq(r.data.sections.map(x => x.titleTh), ["ส่วนที่ 1", "ส่วนที่ 1 กติกา", "ส่วนที่ 2 ท่า"]);
});

check("import into an open exam is refused (not_draft) and changes nothing", () => {
  const s = world();
  s.call("setExamState", { id: s.exam.exam.id, state: "open" }, s.admin);
  eq(withImport(s, s.exam.exam.id).error, "not_draft");
  eq(s.call("exam", { id: s.exam.exam.id }, s.admin).data.questions.length, 3);
});

run("exam-author").then(f => process.exit(f ? 1 : 0));
