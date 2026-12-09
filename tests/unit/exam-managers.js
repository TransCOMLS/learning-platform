"use strict";
/* Course managers (owner 2026-12-09): an organisation looks after its own courses without an admin —
   creates courses, edits or cancels them, and adds / removes the managers and proctors of each one. */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const M = "manager@club.example", P = "proctor@club.example";
function setup() {
  const s = world();
  s.call("saveStaff", { email: M, role: "manager", courses: [s.courseId] }, s.admin);
  s.mgr = s.signIn(M);
  s.other = s.call("saveCourse", { course: { nameTh: "หลักสูตรอื่น", organiser: "หน่วยงานอื่น", startDate: "2026-12-20", endDate: "2026-12-21" } }, s.admin).data.id;
  return s;
}
const ok = r => { if (!r.ok) throw new Error(r.error); return r.data; };

check("admin makes a manager: role saved with the courses they manage; listed as manager", () => {
  const s = setup();
  const row = s.g.ctx.table_("Staff").get(M);
  eq(row.role, "manager");
  eq(JSON.parse(row.manages), [s.courseId]);
  const p = ok(s.call("staffList", {}, s.admin)).find(x => x.email === M);
  eq([p.role, p.manages], ["manager", [s.courseId]]);
  eq(ok(s.call("whoami", {}, s.mgr)).category, "manager");
});

check("a manager sees only their courses, not other organisations'", () => {
  const s = setup();
  eq(ok(s.call("courses", {}, s.mgr)).map(c => c.id), [s.courseId]);
  eq(s.call("exam", { id: s.exam.exam.id }, s.mgr).ok, true);
  eq(s.call("candidates", { courseId: s.other }, s.mgr).error, "forbidden");
  eq(s.call("staffList", {}, s.mgr).error, "forbidden", "the whole staff list stays with admins");
});

check("a manager creates a course and manages it straight away; a proctor cannot create one", () => {
  const s = setup();
  const c = ok(s.call("saveCourse", { course: { nameTh: "รุ่นที่ 2", organiser: "สมาคมสมมุติ", startDate: "2027-01-10", endDate: "2027-01-12" } }, s.mgr));
  eq(JSON.parse(s.g.ctx.table_("Staff").get(M).manages), [s.courseId, c.id]);
  eq(ok(s.call("courses", {}, s.mgr)).map(x => x.id), [s.courseId, c.id]);
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: P, role: "proctor" }, s.mgr));
  const pr = s.signIn(P);
  eq(s.call("saveCourse", { course: { nameTh: "x", startDate: "2027-01-10", endDate: "2027-01-12" } }, pr).error, "forbidden");
});

check("course team: a manager adds a proctor and a co-manager, with invite mails; both see only this course", () => {
  const s = setup();
  const r = ok(s.call("saveCourseMember", { courseId: s.courseId, email: " Proctor@Club.example ", name: "ผู้คุมหนึ่ง", role: "proctor", invite: true }, s.mgr));
  eq(r.invited, true);
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: "co@club.example", role: "manager" }, s.mgr));
  const team = ok(s.call("courseTeam", { courseId: s.courseId }, s.mgr));
  eq(team.map(x => [x.email, x.role]).sort(), [["co@club.example", "manager"], [M, "manager"], [P, "proctor"]].sort());
  eq(ok(s.call("courses", {}, s.signIn(P))).map(c => c.id), [s.courseId]);
  const mail = s.g.mails.find(m => m.to === P);
  assert(mail && /ผู้คุมสอบ/.test(mail.body) && /หลักสูตรผู้ตัดสินว่ายน้ำลีลา/.test(mail.body), "proctor invite names role and course");
});

check("course team: the manager invite says what a manager can do", () => {
  const s = setup();
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: "co@club.example", role: "manager", invite: true }, s.mgr));
  const m = s.g.mails.find(x => x.to === "co@club.example");
  assert(/หน่วยงานควบคุมหลักสูตร/.test(m.body) && /Course manager/.test(m.body), "role named in Thai and English");
  assert(/สร้างหลักสูตรใหม่/.test(m.body), "says they can create courses");
});

check("course team: a manager cannot touch another course, an admin, or remove themselves", () => {
  const s = setup();
  eq(s.call("saveCourseMember", { courseId: s.other, email: P, role: "proctor" }, s.mgr).error, "forbidden");
  eq(s.call("courseTeam", { courseId: s.other }, s.mgr).error, "forbidden");
  eq(s.call("saveCourseMember", { courseId: s.courseId, email: "owner@example.com", role: "none" }, s.mgr).error, "is_admin");
  eq(s.call("saveCourseMember", { courseId: s.courseId, email: M, role: "none" }, s.mgr).error, "self");
  eq(s.call("saveCourseMember", { courseId: s.courseId, email: "bad", role: "proctor" }, s.mgr).error, "bad_email");
  eq(s.call("saveCourseMember", { courseId: s.courseId, email: P, role: "admin" }, s.mgr).error, "bad_role");
  const pr = (ok(s.call("saveCourseMember", { courseId: s.courseId, email: P, role: "proctor" }, s.mgr)), s.signIn(P));
  eq(s.call("courseTeam", { courseId: s.courseId }, pr).error, "forbidden", "proctors do not manage the team");
});

check("course team: removing keeps a person's other courses; someone left with nothing is removed", () => {
  const s = setup();
  s.call("saveStaff", { email: P, role: "proctor", courses: [s.courseId, s.other] }, s.admin);
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: P, role: "none" }, s.mgr));
  eq(JSON.parse(s.g.ctx.table_("Staff").get(P).courses), [s.other], "the other organisation's course stays");
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: "solo@club.example", role: "proctor" }, s.mgr));
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: "solo@club.example", role: "none" }, s.mgr));
  eq(s.g.ctx.table_("Staff").get("solo@club.example"), null);
});

check("course team: making an existing proctor a manager of this course moves them, other courses untouched", () => {
  const s = setup();
  s.call("saveStaff", { email: P, role: "proctor", courses: [s.courseId, s.other] }, s.admin);
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: P, role: "manager" }, s.mgr));
  const row = s.g.ctx.table_("Staff").get(P);
  eq([row.role, JSON.parse(row.courses), JSON.parse(row.manages)], ["manager", [s.other], [s.courseId]]);
});

check("cancel a course: managers and admins only; a cancelled course can be reopened before its delete-after date", () => {
  const s = setup();
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: P, role: "proctor" }, s.mgr));
  const c = ok(s.call("courses", {}, s.mgr))[0];
  const body = st => ({ course: Object.assign({}, c, { state: st }) });
  eq(s.call("saveCourse", body("archived"), s.signIn(P)).error, "forbidden", "a proctor cannot cancel");
  eq(ok(s.call("saveCourse", body("archived"), s.mgr)).state, "archived");
  eq(ok(s.call("saveCourse", body("active"), s.mgr)).state, "active");
  s.g.ctx.table_("Courses").update(s.courseId, { state: "archived", deleteAfter: "2025-12-01" });
  eq(s.call("saveCourse", Object.assign(body("active"), { course: Object.assign({}, c, { state: "active", deleteAfter: undefined }) }), s.mgr).error, "bad_state",
    "data already deleted: no reopening");
});

check("proctors may still fix the details of their course (no state in the call)", () => {
  const s = setup();
  ok(s.call("saveCourseMember", { courseId: s.courseId, email: P, role: "proctor" }, s.mgr));
  const c = ok(s.call("courses", {}, s.mgr))[0];
  eq(ok(s.call("saveCourse", { course: Object.assign({}, c, { organiser: "แก้แล้ว" }) }, s.signIn(P))).organiser, "แก้แล้ว");
});

run();
