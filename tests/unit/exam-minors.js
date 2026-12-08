"use strict";
/* Exam backend: the seven small items left after the whole-branch review (owner 2026-12-08: fix them all). */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const MIN = 60000;

function ready(n) {
  const s = world();
  const rows = [];
  for (let i = 0; i < (n || 1); i++) rows.push({ name: "คน " + i, email: "p" + i + "@example.com" });
  s.call("addCandidates", { courseId: s.courseId, rows }, s.admin);
  s.people = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.codes = s.people.map(p => codeIn(s.g.mails.find(m => m.to === p.email)));
  s.examId = s.exam.exam.id;
  s.q = s.exam.questions.map(q => q.id);
  s.call("setExamState", { id: s.examId, state: "open" }, s.admin);
  return s;
}

check("1. text Sheets would turn into a number, TRUE/FALSE or a date is kept as typed", () => {
  const s = world();
  const add = s.call("addCandidates", { courseId: s.courseId, rows: [
    { name: "TRUE", email: "a@example.com", org: "3 Mar" }, { name: "สมชาย", email: "b@example.com", org: "1E5" }] }, s.admin);
  eq(add.ok, true);
  s.g.ctx.table_("Candidates").rows().forEach(r => s.g.ctx.table_("Candidates").update(r.id, { codeLast4: "2E45" }));
  const list = s.call("candidates", { courseId: s.courseId }, s.admin).data;
  const a = list.find(p => p.email === "a@example.com"), b = list.find(p => p.email === "b@example.com");
  eq([a.name, a.org, a.codeLast4], ["TRUE", "3 Mar", "2E45"]);
  eq([b.org, b.codeLast4], ["1E5", "2E45"]);
  eq(s.g.ctx.cell_("false"), "'false");
  eq(s.g.ctx.cell_("Mar 5"), "'Mar 5");
  eq(s.g.ctx.cell_("สมชาย"), "สมชาย", "plain text untouched");
});

check("2. show answers without show score: answers shown, score not", () => {
  const s = ready(1);
  s.call("examSettings", { id: s.examId, showScore: false, showAnswers: true }, s.admin);
  const id = s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt.id;
  s.call("save", { code: s.codes[0], attemptId: id, answers: { [s.q[0]]: "a" } });
  s.call("submit", { code: s.codes[0], attemptId: id });
  const r = s.call("result", { code: s.codes[0], examId: s.examId }).data;
  eq(r.shown, true); eq(r.review.length, 3, "answers shown");
  eq([r.total, r.max, r.result, r.pending], [undefined, undefined, undefined, undefined], "no score");
  eq(s.call("enter", { code: s.codes[0] }).data.exams[0].result, undefined, "no score on the list either");
});

check("3. the purge also clears grant reasons, grader notes and the reasons in the log", () => {
  const s = ready(1);
  s.call("grant", { candidateId: s.people[0].id, examId: s.examId, kind: "extra_time", minutes: 5, reason: "สายตาไม่ดี นายสมชาย" }, s.admin);
  const id = s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt.id;
  s.call("save", { code: s.codes[0], attemptId: id, answers: { [s.q[2]]: "คำตอบ" } });
  s.call("submit", { code: s.codes[0], attemptId: id });
  eq(s.call("grade", { attemptId: id, qid: s.q[2], points: 3, note: "ลายมือของคุณสมชายอ่านยาก" }, s.admin).ok, true);
  s.g.now(Date.UTC(2028, 0, 5));
  s.g.ctx.purgeDue();
  const ctx = s.g.ctx;
  eq(ctx.table_("Grants").rows().map(g => g.reason), [""], "grant reason");
  const manual = JSON.parse(ctx.table_("Attempts").rows()[0].manual);
  eq(manual[s.q[2]].points, 3, "points kept"); eq(manual[s.q[2]].note, "", "note cleared");
  const logged = ctx.table_("Log").rows().filter(l => l.action === "grant").map(l => JSON.parse(l.detail));
  eq(logged.length, 1); eq(logged[0].reason, undefined, "no reason in the log"); eq(logged[0].minutes, 5, "the rest stays");
  const runs = ctx.table_("Log").rows().length;
  ctx.purgeDue();
  eq(ctx.table_("Log").rows().length, runs, "a second run changes nothing");
});

check("4. the shared-code form does not tell whether an email is on the list", () => {
  const s = ready(1);
  const code = s.call("examSettings", { id: s.examId, sharedOn: true }, s.admin).data.sharedCode;
  const r = s.call("enterShared", { code, name: "ใคร ก็ได้", email: "P0@example.com" });
  eq(r.ok, true, "same answer as for a new email");
  assert(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(r.data.code), "a personal code");
  const rows = s.g.ctx.table_("Candidates").rows();
  eq(rows.length, 2); eq(rows[1].source, "shared"); eq(rows[1].confirmed, false, "waits for staff (confirm or merge)");
  eq(s.call("enter", { code: s.codes[0] }).ok, true, "the invited person's own code still works");
});

check("5. moving the close time later (or clearing it) extends running attempts it had cut short; never shortens", () => {
  const s = ready(2);
  const t0 = s.g.ctx.now_();
  s.call("examSettings", { id: s.examId, closeAt: t0 + 10 * MIN }, s.admin);
  const a = s.call("start", { code: s.codes[0], examId: s.examId }).data.attempt;
  eq(a.dueAt, t0 + 10 * MIN, "cut by the close time");
  s.call("grant", { candidateId: s.people[1].id, examId: s.examId, kind: "extra_time", minutes: 5 }, s.admin);
  const b = s.call("start", { code: s.codes[1], examId: s.examId }).data.attempt;
  eq(b.dueAt, t0 + 10 * MIN);
  s.call("examSettings", { id: s.examId, closeAt: t0 + 20 * MIN }, s.admin);
  const due = id => Number(s.g.ctx.table_("Attempts").get(id).dueAt);
  eq(due(a.id), t0 + 20 * MIN, "later close → later end");
  s.call("examSettings", { id: s.examId, closeAt: "" }, s.admin);
  eq(due(a.id), t0 + 30 * MIN, "no close → the full 30 minutes");
  eq(due(b.id), t0 + 35 * MIN, "with the 5 extra minutes");
  s.call("examSettings", { id: s.examId, closeAt: t0 + 5 * MIN }, s.admin);
  eq(due(a.id), t0 + 30 * MIN, "an earlier close does not cut a running attempt");
});

check("7. the delete-after date cannot be set before today (data would go that night)", () => {
  const s = world();
  s.g.now(Date.UTC(2026, 11, 20, 5));
  s.admin = s.signIn("owner@example.com");
  const c = s.call("courses", {}, s.admin).data[0];
  const base = { id: c.id, nameTh: c.nameTh, nameEn: c.nameEn, organiser: c.organiser, startDate: c.startDate, endDate: c.endDate };
  eq(s.call("saveCourse", { course: Object.assign({ deleteAfter: "2026-12-15" }, base) }, s.admin).error, "bad_delete", "end date, already past");
  eq(s.call("saveCourse", { course: Object.assign({ deleteAfter: "2026-12-19" }, base) }, s.admin).error, "bad_delete", "yesterday");
  eq(s.call("saveCourse", { course: Object.assign({ deleteAfter: "2026-12-20" }, base) }, s.admin).data.deleteAfter, "2026-12-20", "today is fine");
  s.g.now(Date.UTC(2026, 11, 22, 5));
  s.admin = s.signIn("owner@example.com");
  eq(s.call("saveCourse", { course: Object.assign({ deleteAfter: "2026-12-20", nameEn: "Renamed" }, base) }, s.admin).ok, true, "an unchanged date may stay");
});

run();
