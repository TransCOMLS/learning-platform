"use strict";
/* Exam backend core (apps-script/exam/Code.gs): router, errors, sheets, formula escaping. */
const { check, assert, eq, run } = require("../lib/harness");
const { load } = require("../lib/gas");

const LAYOUT = {
  Courses: ["id", "nameTh", "nameEn", "organiser", "startDate", "endDate", "deleteAfter", "state", "createdBy", "createdAt", "regCode", "regOn", "regUntil", "certYears", "certTemplate", "certLayout"],
  Exams: ["id", "courseId", "kind", "titleTh", "titleEn", "introTh", "introEn", "minutes", "closeAt", "passRule", "showScore", "showAnswers",
    "shuffleQuestions", "shuffleOptions", "state", "openedAt", "copiedFrom", "sharedCode", "sharedOn", "updatedAt", "certMode", "officialAt"],
  Sections: ["id", "examId", "order", "titleTh", "titleEn", "introTh", "introEn"],
  Questions: ["id", "examId", "sectionId", "order", "type", "textTh", "textEn", "media", "options", "key", "points", "guide", "explainTh", "explainEn"],
  Candidates: ["id", "courseId", "name", "email", "org", "codeHash", "codeLast4", "sentAt", "source", "confirmed", "createdAt"],
  Attempts: ["id", "candidateId", "examId", "n", "startedAt", "dueAt", "submittedAt", "answers", "order", "auto", "manual", "total", "max", "result",
    "state", "leaves", "retake"],
  Grants: ["id", "candidateId", "examId", "kind", "minutes", "by", "at", "reason", "used"],
  Staff: ["email", "role", "courses", "name", "addedBy", "addedAt", "invitedAt", "manages"],
  Log: ["at", "email", "action", "target", "detail"],
  ErrorLog: ["at", "ref", "action", "message", "stack"],
  _sessions: ["tokenHash", "email", "expiresAt"],
  _passwords: ["email", "hash", "setAt"],
  Accounts: ["email", "name", "org", "createdAt", "source", "approvedAt", "mainSub"],
  Certificates: ["code", "courseId", "examId", "candidateId", "email", "name", "courseTh", "courseEn", "organiser", "startDate", "endDate",
    "examTh", "examEn", "parts", "issuedAt", "expiresAt", "state", "revokedAt", "reason", "nameRemoved"]
};

check("setup creates every sheet with headers and is idempotent", () => {
  const { g } = load();
  g.ctx.setup();
  g.ctx.setup();
  eq(Object.keys(g.sheets).sort(), Object.keys(LAYOUT).sort(), "sheet names");
  for (const [name, head] of Object.entries(LAYOUT)) {
    eq(g.sheet(name).data.length, 1, name + " has only the header row");
    eq(g.sheet(name).data[0], head, name + " header");
  }
  assert(g.sheet("_sessions").hidden, "_sessions is hidden");
  assert(g.sheet("_passwords").hidden, "_passwords is hidden");
});

check("setup adds columns that are missing from an older sheet", () => {
  const { g } = load();
  g.ctx.setup();
  g.sheet("Staff").data[0] = ["email", "role"];
  g.ctx.setup();
  eq(g.sheet("Staff").data[0], LAYOUT.Staff);
});

check("unknown action → unknown_action", () => {
  const { call } = load();
  eq(call("nope", {}), { ok: false, error: "unknown_action" });
});

check("staff action without token → signin", () => {
  const { g, call } = load();
  g.ctx.ACTIONS.testStaff = { staff: true, fn: () => "secret" };
  eq(call("testStaff", {}), { ok: false, error: "signin" });
  eq(call("testStaff", {}, "made-up-token"), { ok: false, error: "signin" });
});

check("public action answers {ok:true, data}", () => {
  const { g, call } = load();
  g.ctx.ACTIONS.testEcho = { staff: false, fn: p => ({ got: p.x }) };
  eq(call("testEcho", { x: 3 }), { ok: true, data: { got: 3 } });
});

check("fail_(code) gives that error code", () => {
  const { g, call } = load();
  g.ctx.ACTIONS.testFail = { staff: false, fn: () => g.ctx.fail_("too_long") };
  eq(call("testFail", {}), { ok: false, error: "too_long" });
});

check("thrown plain Error → server + ref, ErrorLog row without the request", () => {
  const { g, call } = load();
  g.ctx.ACTIONS.testBoom = { staff: false, fn: () => { throw new Error("boom inside"); } };
  const r = call("testBoom", { secret: "PAYLOAD-TEXT-9876" });
  eq(r.ok, false); eq(r.error, "server");
  assert(/^E-\d{6}-[A-Z0-9]{4}$/.test(r.ref), "ref " + r.ref);
  const rows = g.sheet("ErrorLog").data;
  eq(rows.length, 2, "one ErrorLog row");
  const row = rows[1];
  eq(row[1], r.ref); eq(row[2], "testBoom"); eq(row[3], "boom inside");
  assert(!JSON.stringify(row).includes("PAYLOAD-TEXT-9876"), "no request text in ErrorLog");
});

check("broken request body → bad_request", () => {
  const { g } = load();
  const out = JSON.parse(g.ctx.doPost({ postData: { contents: "{not json" } }).getContent());
  eq(out, { ok: false, error: "bad_request" });
});

check("doGet answers a short text", () => {
  const { g } = load();
  assert(/TransCOM exam API/.test(g.ctx.doGet().getContent()));
});

check("esc_ guards formulas and leaves other text alone", () => {
  const { g } = load();
  const esc = g.ctx.esc_;
  eq(esc("=SUM(A1)"), "'=SUM(A1)"); eq(esc("+1"), "'+1"); eq(esc("-x"), "'-x"); eq(esc("@a"), "'@a");
  eq(esc("ปกติ"), "ปกติ"); eq(esc(5), 5); eq(esc(""), "");
});

check("table_ inserts, finds, updates and removes by header", () => {
  const { g } = load();
  g.ctx.setup();
  const t = g.ctx.table_("Courses");
  t.insert({ id: "C1", nameTh: "=bad", state: "active" });
  t.insert({ id: "C2", nameTh: "สอง", state: "active" });
  eq(g.sheet("Courses").data[1][2 - 1], "=bad", "stored as text (mock strips the apostrophe)");
  eq(t.find(r => r.id === "C2").nameTh, "สอง");
  t.update("C2", { state: "archived" });
  eq(t.find(r => r.id === "C2").state, "archived");
  t.remove("C1");
  eq(t.rows().map(r => r.id), ["C2"]);
});

check("id_ makes prefixed unique ids; now_ follows the test clock", () => {
  const { g } = load();
  const a = g.ctx.id_("Q"), b = g.ctx.id_("Q");
  assert(/^Q[A-Za-z0-9]{8,}$/.test(a), a); assert(a !== b);
  g.now(1765000000000);
  eq(g.ctx.now_(), 1765000000000);
});

check("setup makes one daily purgeDue trigger (idempotent)", () => {
  const s = load();
  s.g.ctx.setup(); s.g.ctx.setup();
  eq(s.g.triggers.map(t => [t.fn, t.days]), [["purgeDue", 1]]);
});

check("purge after date clears personal fields and keeps stats; before date nothing changes", () => {
  const { world } = require("../lib/exam-fixtures");
  const s = world();
  s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "สมหญิง ตั้งใจ", email: "a@example.com", org: "สมาคมสมมุติ" }] }, s.admin);
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  const code = /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(s.g.mails.find(m => m.to === "a@example.com").body)[1];
  const eid = s.exam.exam.id, [n1, n2, n3] = s.exam.questions.map(q => q.id);
  s.call("setExamState", { id: eid, state: "open" }, s.admin);
  const a = s.call("start", { code, examId: eid }).data.attempt;
  s.call("save", { code, attemptId: a.id, answers: { [n1]: "a", [n2]: "Barracuda", [n3]: "คำตอบส่วนตัว" } });
  s.call("submit", { code, attemptId: a.id });
  s.call("grade", { attemptId: a.id, qid: n3, points: 4 }, s.admin);
  const statsBefore = s.call("report", { examId: eid }, s.admin).data.stats;
  const snap = () => JSON.stringify([s.g.ctx.table_("Candidates").rows(), s.g.ctx.table_("Attempts").rows(), s.g.ctx.table_("Courses").rows()]);
  const course = s.g.ctx.table_("Courses").get(s.courseId);
  eq(course.deleteAfter instanceof Date ? "date" : String(course.deleteAfter).slice(0, 10), "2027-12-15");
  const before = snap();
  s.g.now(Date.parse("2027-12-15T12:00:00+07:00"));
  s.g.ctx.purgeDue();
  eq(snap(), before, "on the delete-after day itself nothing changes");
  s.g.now(Date.parse("2027-12-16T03:00:00+07:00"));
  s.g.ctx.purgeDue();
  const c = s.g.ctx.table_("Candidates").rows().find(x => x.courseId === s.courseId);
  eq([c.name, c.email, c.org, c.codeHash], ["", "", "", ""]);
  const at = s.g.ctx.table_("Attempts").get(a.id), ans = JSON.parse(at.answers);
  eq(ans, { [n1]: "a", [n2]: "", [n3]: "" }, "short and written answers blanked, choice kept");
  eq([Number(at.total), at.result], [7, "pass"]);
  eq(s.g.ctx.table_("Courses").get(s.courseId).state, "archived");
  const rep = s.call("report", { examId: eid }, s.signIn("owner@example.com")); eq(rep.ok, true, JSON.stringify(rep)); const st = rep.data;
  eq(st.stats, statsBefore, "stats kept");
  assert(s.g.ctx.table_("Log").rows().some(r => r.action === "purge" && r.target === s.courseId), "logged");
  const once = snap(), logs = s.g.ctx.table_("Log").rows().length;
  s.g.ctx.purgeDue();
  eq([snap(), s.g.ctx.table_("Log").rows().length], [once, logs], "second run changes nothing");
  eq(s.call("enter", { code }).error, "bad_code", "old code no longer opens anything");
});

run("exam-core").then(f => process.exit(f ? 1 : 0));
