"use strict";
/* Exam backend speed (owner 2026-12-10, part 2): a signed-in call remembers the session (10 min) and the staff role (5 min)
   instead of reading _sessions / Staff every time; everything that ends a session or changes Staff forgets them at once. */
const { check, eq, assert, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const readsOf = (s, sheet, f) => { s.g.reads.length = 0; const r = f(); return { r, n: s.g.reads.filter(x => x.sheet === sheet).length }; };

check("a second staff call reads neither _sessions nor Staff", () => {
  const s = world();
  s.call("courses", {}, s.admin);
  const a = readsOf(s, "_sessions", () => s.call("courses", {}, s.admin));
  eq(a.r.ok, true); eq(a.n, 0, "_sessions reads");
  const b = readsOf(s, "Staff", () => s.call("courses", {}, s.admin));
  eq(b.n, 0, "Staff reads");
});

check("a signed-in examinee call (user:true) also skips _sessions the second time", () => {
  const s = world();
  s.call("whoami", {}, s.admin);
  eq(readsOf(s, "_sessions", () => s.call("whoami", {}, s.admin)).n, 0);
});

check("logout ends the session at once, though it was remembered", () => {
  const s = world();
  eq(s.call("courses", {}, s.admin).ok, true);
  eq(s.call("logout", {}, s.admin).ok, true);
  eq(s.call("courses", {}, s.admin).error, "signin");
});

check("setting a password ends the other sessions at once", () => {
  const s = world();
  const other = s.signIn("owner@example.com");
  eq(s.call("courses", {}, other).ok, true);
  eq(s.call("setPassword", { password: "a-long-password" }, s.admin).ok, true);
  eq(s.call("courses", {}, other).error, "signin", "other session gone");
  eq(s.call("courses", {}, s.admin).ok, true, "own session kept");
});

check("an expired session is refused even while remembered", () => {
  const s = world();
  eq(s.call("courses", {}, s.admin).ok, true);
  s.g.tick(31 * 86400000);
  eq(s.call("courses", {}, s.admin).error, "signin");
});

check("a role change by an admin takes effect at once (proctor → none, proctor → another course)", () => {
  const s = world();
  eq(s.call("saveStaff", { email: "p@example.com", role: "proctor", courses: [s.courseId] }, s.admin).ok, true);
  const p = s.signIn("p@example.com");
  eq(s.call("candidates", { courseId: s.courseId }, p).ok, true);
  eq(s.call("saveStaff", { email: "p@example.com", role: "proctor", courses: [] }, s.admin).ok, true);
  eq(s.call("candidates", { courseId: s.courseId }, p).error, "forbidden", "course taken away at once");
  eq(s.call("saveStaff", { email: "p@example.com", role: "none" }, s.admin).ok, true);
  eq(s.call("courses", {}, p).error, "signin", "removed staff signed out");
});

check("a course manager's new course and a course-team change apply at once", () => {
  const s = world();
  eq(s.call("saveStaff", { email: "m@example.com", role: "manager", courses: [s.courseId] }, s.admin).ok, true);
  const m = s.signIn("m@example.com");
  eq(s.call("courses", {}, m).data.length, 1);
  const made = s.call("saveCourse", { course: { nameTh: "หลักสูตรใหม่", startDate: "2026-12-20", endDate: "2026-12-21" } }, m);
  eq(made.ok, true);
  eq(s.call("courses", {}, m).data.length, 2, "own new course listed");
  eq(s.call("candidates", { courseId: made.data.id }, m).ok, true);
  eq(s.call("saveCourseMember", { courseId: s.courseId, email: "q@example.com", role: "proctor" }, m).ok, true);
  const q = s.signIn("q@example.com");
  eq(s.call("candidates", { courseId: s.courseId }, q).ok, true);
  eq(s.call("saveCourseMember", { courseId: s.courseId, email: "q@example.com", role: "none" }, m).ok, true);
  eq(s.call("courses", {}, q).error, "signin", "proctor with no course left is signed out");
});

check("signing in does not clean old sessions; the daily purge does, in one go", () => {
  const s = world();
  for (let i = 0; i < 3; i++) s.signIn("owner@example.com");
  s.g.tick(31 * 86400000);
  const { n } = readsOf(s, "_sessions", () => s.signIn("owner@example.com"));
  assert(n <= 1, "sign-in reads _sessions " + n + " times");
  eq(s.g.ctx.table_("_sessions").rows().length, 5, "old rows still there");
  s.g.ctx.purgeDue();
  eq(s.g.ctx.table_("_sessions").rows().length, 1, "only the live session left");
});

run("exam-speed");
