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

/* ---------- task 2: announce + issue + re-sync ---------- */
const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const PEOPLE = [["นาย สมมุติ ผ่านหมด", "all@example.com"], ["นางสาว สมมุติ ผ่านส่วนแรก", "one@example.com"], ["นาย สมมุติ ไม่ผ่าน", "none@example.com"]];
/* twoParts exam, open, the three people invited; each sits it: all = both right, one = part 1 only, none = both wrong. */
function sat(mode, opts) {
  const s = world();
  const two = twoParts(s);
  s.two = two;
  const c = s.call("courses", {}, s.admin).data.find(x => x.id === s.courseId);
  s.call("saveCourse", { course: Object.assign({}, c, { certYears: (opts && opts.years) === undefined ? 2 : opts.years }) }, s.admin);
  if (!(opts && opts.noTemplate)) s.call("certTemplate", { courseId: s.courseId, base64: PDF }, s.admin);
  eq(s.call("examSettings", { id: two.exam.id, certMode: mode }, s.admin).ok, true);
  s.call("addCandidates", { courseId: s.courseId, rows: PEOPLE.map(([name, email]) => ({ name, email })) }, s.admin);
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.call("setExamState", { id: two.exam.id, state: "open" }, s.admin);
  const [q1, q2] = two.questions.map(q => q.id);
  const plan = { "all@example.com": ["a", "a"], "one@example.com": ["a", "b"], "none@example.com": ["b", "b"] };
  for (const [email, [x, y]] of Object.entries(plan)) {
    const code = codeIn(s.g.mails.find(m => m.to === email));
    const id = s.call("start", { code, examId: two.exam.id }).data.attempt.id;
    s.call("save", { code, attemptId: id, answers: { [q1]: x, [q2]: y } });
    eq(s.call("submit", { code, attemptId: id }).ok, true);
  }
  s.g.mails.length = 0;
  return s;
}
const certs = s => s.g.ctx.table_("Certificates").rows();

check("announce (whole exam): the summary first, then one certificate for the one who passed, and a plain mail to everyone", () => {
  const s = sat("whole");
  const dry = s.call("announce", { examId: s.two.exam.id }, s.admin);
  assert(dry.ok, JSON.stringify(dry));
  eq([dry.data.pass, dry.data.fail, dry.data.issue, dry.data.revoke, dry.data.official], [1, 2, 1, 0, false]);
  eq(certs(s).length, 0, "nothing issued by the summary");
  eq(s.g.mails.length, 0);
  const go = s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  eq([go.data.issued, go.data.mailed], [1, 3]);
  const l = certs(s);
  eq(l.length, 1);
  const c = l[0];
  assert(/^[2-9A-HJKMNP-Z]{12}$/.test(c.code), c.code);
  eq([c.email, c.name, c.examEn, c.state], ["all@example.com", "นาย สมมุติ ผ่านหมด", "Post-test", "valid"]);
  eq(c.courseTh, "หลักสูตรผู้ตัดสินว่ายน้ำลีลา");
  eq(new Date(Number(c.expiresAt)).getUTCFullYear() - new Date(Number(c.issuedAt)).getUTCFullYear(), 2, "valid 2 years");
  assert(s.call("exam", { id: s.two.exam.id }, s.admin).data.exam.officialAt > 0, "officialAt set");
  const m = s.g.mails.find(x => x.to === "all@example.com");
  assert(/ผลสอบอย่างเป็นทางการ/.test(m.subject), m.subject);
  assert(!/https?:/.test(m.body) && !m.htmlBody && !(m.attachments || []).length, "text only: no link, no attachment");
  assert(/ผ่าน/.test(m.body) && /ดาวน์โหลดใบประกาศ/.test(m.body));
  assert(/ไม่ผ่าน/.test(s.g.mails.find(x => x.to === "none@example.com").body));
});

check("announce (by part): one certificate each, listing only the parts passed (English name, else Thai)", () => {
  const s = sat("parts");
  const go = s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  eq(go.data.issued, 2);
  const by = Object.fromEntries(certs(s).map(c => [c.email, JSON.parse(c.parts)]));
  eq(by["all@example.com"], [{ th: "ส่วนที่ 1", en: "Rules" }, { th: "ส่วนที่ 2", en: "" }]);
  eq(by["one@example.com"], [{ th: "ส่วนที่ 1", en: "Rules" }]);
  eq(by["none@example.com"], undefined);
});

check("announcing again issues nothing twice and mails no one again", () => {
  const s = sat("whole");
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  s.g.mails.length = 0;
  const again = s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  eq([again.data.issued, again.data.revoked, again.data.mailed], [0, 0, 0]);
  eq(certs(s).length, 1);
});

check("refused while a written answer waits for marking, or without a template; mode none needs no template", () => {
  const s = world();
  s.call("addCandidates", { courseId: s.courseId, rows: [{ name: "สมมุติ เขียน", email: "w@example.com" }] }, s.admin);
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.call("setExamState", { id: s.exam.exam.id, state: "open" }, s.admin);
  const code = codeIn(s.g.mails.find(m => m.to === "w@example.com"));
  const id = s.call("start", { code, examId: s.exam.exam.id }).data.attempt.id;
  s.call("save", { code, attemptId: id, answers: { [s.exam.questions[2].id]: "คำตอบยาว" } });
  s.call("submit", { code, attemptId: id });
  eq(s.call("announce", { examId: s.exam.exam.id, go: true }, s.admin).error, "not_graded");
  const t = sat("whole", { noTemplate: true });
  eq(t.call("announce", { examId: t.two.exam.id, go: true }, t.admin).error, "no_template");
  const n = sat("none", { noTemplate: true });
  const r = n.call("announce", { examId: n.two.exam.id, go: true }, n.admin);
  eq([r.ok, r.data.issued, r.data.mailed], [true, 0, 3]);
});

check("no expiry when the course says 0: expiresAt empty", () => {
  const s = sat("whole", { years: 0 });
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  eq(certs(s)[0].expiresAt, "");
});

check("results change after the announcement: the report counts it, re-announcing issues / revokes", () => {
  const s = sat("whole");
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  const [a, b] = s.two.sections.map(x => x.id);
  eq(s.call("report", { examId: s.two.exam.id }, s.admin).data.certSync, 0);
  // part 2 no longer needs anything: "one" now passes too
  s.call("examSettings", { id: s.two.exam.id, passRule: { type: "none", sections: { [a]: { type: "percent", value: 50 }, [b]: { type: "percent", value: 0 } } } }, s.admin);
  eq(s.call("report", { examId: s.two.exam.id }, s.admin).data.certSync, 1);
  const dry = s.call("announce", { examId: s.two.exam.id }, s.admin).data;
  eq([dry.official, dry.issue, dry.revoke], [true, 1, 0]);
  s.g.mails.length = 0;
  eq(s.call("announce", { examId: s.two.exam.id, go: true }, s.admin).data.issued, 1);
  eq(s.g.mails.map(m => m.to), ["one@example.com"], "only the newly certified person is mailed");
  // part 1 now needs 100 % of nothing passable: raise part 1 above reach for "one" — nobody changes; then drop to none passing
  s.call("examSettings", { id: s.two.exam.id, passRule: { type: "score", value: 5, sections: { [a]: { type: "percent", value: 50 }, [b]: { type: "percent", value: 0 } } } }, s.admin);
  const go = s.call("announce", { examId: s.two.exam.id, go: true }, s.admin).data;
  eq(go.revoked, 2);
  eq(certs(s).map(c => c.state), ["revoked", "revoked"]);
  eq(certs(s)[0].reason, "regrade");
});

check("by part: a changed set of passed parts replaces the certificate with a new number", () => {
  const s = sat("parts");
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  const [a, b] = s.two.sections.map(x => x.id);
  const before = certs(s).find(c => c.email === "one@example.com").code;
  s.call("examSettings", { id: s.two.exam.id, passRule: { type: "none", sections: { [a]: { type: "percent", value: 50 }, [b]: { type: "percent", value: 0 } } } }, s.admin);
  eq(s.call("announce", { examId: s.two.exam.id }, s.admin).data.replace, 1);
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  const mine = certs(s).filter(c => c.email === "one@example.com");
  eq(mine.map(c => c.state).sort(), ["revoked", "valid"]);
  assert(mine.find(c => c.state === "valid").code !== before, "new number");
});

check("revoke and remove a name: managers revoke, only admins remove a name; certList for the course", () => {
  const s = sat("parts");
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  s.call("saveStaff", { email: "p@example.com", role: "proctor", courses: [s.courseId] }, s.admin);
  const p = s.signIn("p@example.com");
  const list = s.call("certList", { courseId: s.courseId }, p);
  eq(list.data.length, 2);
  const code = list.data[0].code;
  assert(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/.test(code), code);
  eq(s.call("revokeCert", { code, reason: "ออกผิดคน" }, p).error, "forbidden");
  eq(s.call("revokeCert", { code, reason: "ออกผิดคน" }, s.admin).ok, true);
  eq(s.call("certList", { courseId: s.courseId }, p).data[0].state, "revoked");
  eq(s.call("removeCertName", { code }, p).error, "forbidden");
  eq(s.call("removeCertName", { code }, s.admin).ok, true);
  eq(s.call("certList", { courseId: s.courseId }, s.admin).data[0].nameRemoved, true);
  eq(s.call("revokeCert", { code: "XXXX-XXXX-XXXX" }, s.admin).error, "not_found");
});

check("the template cannot be removed while a certificate drawn on it can still be downloaded; replacing it is fine", () => {
  const s = sat("whole");
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  eq(s.call("certTemplate", { courseId: s.courseId, remove: true }, s.admin).error, "template_in_use");
  eq(s.call("certTemplate", { courseId: s.courseId, base64: PDF }, s.admin).ok, true);
});

/* ---------- task 3: public check ---------- */
check("verifyCert: anyone checks a number (dashes, spaces, case do not matter); no email, org or score", () => {
  const s = sat("parts");
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  const c = certs(s).find(x => x.email === "one@example.com");
  const typed = (c.code.slice(0, 4) + " " + c.code.slice(4, 8) + "-" + c.code.slice(8)).toLowerCase();
  const r = s.call("verifyCert", { code: typed });
  assert(r.ok, JSON.stringify(r));
  const d = r.data;
  eq([d.state, d.name, d.examEn, d.courseTh], ["valid", "นางสาว สมมุติ ผ่านส่วนแรก", "Post-test", "หลักสูตรผู้ตัดสินว่ายน้ำลีลา"]);
  eq(d.code, c.code.slice(0, 4) + "-" + c.code.slice(4, 8) + "-" + c.code.slice(8));
  eq(d.parts.length, 1);
  assert(d.expiresAt > d.issuedAt, "expiry given");
  const text = JSON.stringify(d);
  assert(!/@/.test(text) && !("email" in d) && !("org" in d) && !("score" in d) && !("candidateId" in d), text);
});

check("verifyCert: expired after the end date, revoked with its date, name hidden once removed", () => {
  const s = sat("parts", { years: 1 });
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  const [code, other] = certs(s).map(c => c.code);
  s.call("revokeCert", { code, reason: "ออกผิดคน" }, s.admin);
  s.call("removeCertName", { code }, s.admin);
  const r = s.call("verifyCert", { code }).data;
  eq([r.state, r.name, r.nameRemoved], ["revoked", "", true]);
  assert(r.revokedAt > 0);
  assert(!("reason" in r), "the reason is internal");
  eq(s.call("verifyCert", { code: other }).data.revokedAt, "");
  s.g.tick(400 * 86400000);
  eq(s.call("verifyCert", { code: other }).data.state, "expired");
  eq(s.call("verifyCert", { code }).data.state, "revoked", "revoked stays revoked");
});

check("verifyCert: unknown or malformed → not_found; 300 misses in an hour → busy for everyone", () => {
  const s = sat("whole");
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  eq(s.call("verifyCert", { code: "abc" }).error, "not_found");
  for (let i = 0; i < 298; i++) s.call("verifyCert", { code: "2222-2222-2222" });
  eq(s.call("verifyCert", { code: certs(s)[0].code }).ok, true, "a right number does not count");
  eq(s.call("verifyCert", { code: "3333-3333-3333" }).error, "not_found", "the 300th miss");
  eq(s.call("verifyCert", { code: certs(s)[0].code }).error, "busy");
  s.g.tick(3600000);
  eq(s.call("verifyCert", { code: certs(s)[0].code }).ok, true, "next hour");
});

/* ---------- task 4: download ---------- */
check("myCerts: a signed-in person sees only their own certificates, with whether each can be downloaded", () => {
  const s = sat("parts", { years: 1 });
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  const me = s.signIn("one@example.com");
  const r = s.call("myCerts", {}, me);
  assert(r.ok, JSON.stringify(r));
  eq(r.data.length, 1);
  const c = r.data[0];
  eq([c.state, c.download, c.examEn, c.parts.length], ["valid", true, "Post-test", 1]);
  assert(/^[2-9A-HJKMNP-Z]{4}-/.test(c.code));
  eq(s.call("myCerts", {}, s.signIn("none@example.com")).data, []);
  eq(s.call("myCerts", {}).error, "signin");
});

check("certData: the owner gets the fields + the template; never someone else's, a revoked or an expired one", () => {
  const s = sat("parts", { years: 1 });
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  const mine = certs(s).find(c => c.email === "one@example.com"), other = certs(s).find(c => c.email === "all@example.com");
  const me = s.signIn("one@example.com");
  const r = s.call("certData", { code: mine.code }, me);
  assert(r.ok, JSON.stringify(r));
  eq(Buffer.from(r.data.template, "base64").slice(0, 5).toString(), "%PDF-");
  eq([r.data.name, r.data.examEn, r.data.courseEn], ["นางสาว สมมุติ ผ่านส่วนแรก", "Post-test", "Artistic Swimming Judges"]);
  eq(r.data.parts.length, 1);
  eq(s.call("certData", { code: other.code }, me).error, "not_found", "someone else's");
  eq(s.call("certData", { code: mine.code }).error, "signin");
  s.call("revokeCert", { code: mine.code, reason: "ทดสอบ" }, s.admin);
  eq(s.call("certData", { code: mine.code }, me).error, "revoked");
  const all = s.signIn("all@example.com");
  s.g.tick(400 * 86400000);
  const again = s.signIn("all@example.com");
  eq(s.call("certData", { code: other.code }, again).error, "expired");
  eq(s.call("myCerts", {}, again).data[0].download, false);
  void all;
});

/* ---------- task 5: examinee dashboard ---------- */
check("myDash: one request with my courses (dates), exams (official or not, results as the lobby shows them) and my certificates", () => {
  const s = sat("whole");
  const me = s.signIn("all@example.com");
  let d = s.call("myDash", {}, me);
  assert(d.ok, JSON.stringify(d));
  d = d.data;
  eq(d.candidate.name, "นาย สมมุติ ผ่านหมด");
  eq(d.courses.length, 1);
  eq([d.courses[0].course.startDate, d.courses[0].course.endDate], [s.call("courses", {}, s.admin).data.find(c => c.id === s.courseId).startDate,
    s.call("courses", {}, s.admin).data.find(c => c.id === s.courseId).endDate]);
  const ex = d.courses[0].exams.find(e => e.id === s.two.exam.id);
  eq([ex.official, ex.certMode, ex.attempt.state], [false, "whole", "submitted"]);
  eq(d.certs, []);
  eq(d.staff, false);
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  d = s.call("myDash", {}, me).data;
  eq(d.courses[0].exams.find(e => e.id === s.two.exam.id).official, true);
  eq(d.certs.length, 1);
  eq(d.certs[0].download, true);
  eq(s.call("myDash", {}).error, "signin");
  eq(s.call("myDash", {}, s.admin).data.staff, true, "staff get a link back to their dashboard");
});

/* ---------- task 6: retention ---------- */
check("purge: an account with a certificate that can still be downloaded stays, and so does the template; both go once it expires", () => {
  const s = sat("whole", { years: 1 });
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  for (const e of ["all@example.com", "one@example.com"]) eq(s.call("setupAccount", { name: "ชื่อสมมุติ", password: "cert pass 123" }, s.signIn(e)).ok, true);
  const tpl = s.g.drive.files.find(f => !f.trashed && /template/i.test(f.name));
  const A = s.g.ctx.table_("Accounts"), C = s.g.ctx.table_("Certificates");
  s.g.ctx.table_("Courses").update(s.courseId, { deleteAfter: "2000-01-01" });
  s.g.ctx.purgeDue();
  assert(A.get("all@example.com"), "certificate holder's account stays");
  eq(tpl.trashed, false, "template kept while the certificate is valid");
  eq(C.rows()[0].email, "all@example.com", "the certificate still knows its holder");
  const me = s.call("login", { email: "all@example.com", password: "cert pass 123" }).data.token;
  eq(s.call("certData", { code: C.rows()[0].code }, me).ok, true, "still downloadable after the course is purged");
  s.g.tick(400 * 86400000);
  s.g.ctx.purgeDue();
  eq(A.get("all@example.com"), null, "expired: the account goes");
  eq(A.get("one@example.com"), null, "no certificate: gone too");
  eq(tpl.trashed, true, "expired: the template goes");
  eq(s.g.ctx.table_("Courses").get(s.courseId).certTemplate, "");
  eq([C.rows()[0].email, C.rows()[0].name], ["", "นาย สมมุติ ผ่านหมด"], "the check page keeps the name; the email goes");
  eq(s.call("verifyCert", { code: C.rows()[0].code }).data.state, "expired");
});

check("purge: a certificate with no end date keeps its account and template", () => {
  const s = sat("whole", { years: 0 });
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  s.call("setupAccount", { name: "ชื่อสมมุติ", password: "cert pass 123" }, s.signIn("all@example.com"));
  s.g.ctx.table_("Courses").update(s.courseId, { deleteAfter: "2000-01-01" });
  s.g.tick(3000 * 86400000);
  s.g.ctx.purgeDue();
  assert(s.g.ctx.table_("Accounts").get("all@example.com"));
  eq(s.g.drive.files.find(f => /template/i.test(f.name)).trashed, false);
});

/* ---------- layout editor (owner 2026-12-17): positions, sizes and colours per course ---------- */
const LAYOUT = { name: { x: 400, y: 300, size: 48, color: "#112233", align: "left", junk: 1 },
  qr: { x: 700, y: 80, size: 70, color: "#000000" }, extra: { x: 1 } };

check("certLayout: a manager saves it; bad values dropped; unknown items dropped; null clears", () => {
  const s = world();
  s.call("saveStaff", { email: "m@example.com", role: "manager", courses: [s.courseId] }, s.admin);
  const r = s.call("certLayout", { courseId: s.courseId, layout: LAYOUT }, s.signIn("m@example.com"));
  assert(r.ok, JSON.stringify(r));
  eq(r.data.course.certLayout, { name: { x: 400, y: 300, size: 48, color: "#112233", align: "left" }, qr: { x: 700, y: 80, size: 70, color: "#000000" } });
  const c = s.call("courses", {}, s.admin).data.find(x => x.id === s.courseId);
  eq(c.certLayout.name.size, 48, "courses list carries it");
  const bad = s.call("certLayout", { courseId: s.courseId, layout: { name: { x: -5, y: 3000, size: 500, color: "red", align: "middle" },
    exam: { x: 10, y: 20, size: 12, color: "#ABCDEF", align: "right" } } }, s.admin).data.course.certLayout;
  eq(bad, { exam: { x: 10, y: 20, size: 12, color: "#abcdef", align: "right" } }, "a broken item is dropped whole");
  eq(s.call("certLayout", { courseId: s.courseId, layout: "x" }, s.admin).error, "bad_layout");
  eq(s.call("certLayout", { courseId: s.courseId, layout: null }, s.admin).data.course.certLayout, null);
  eq(s.call("certLayout", { courseId: "nope", layout: null }, s.admin).error, "not_found");
});

check("certLayout + certTemplateFile: a proctor may not; the template file comes back for managers", () => {
  const s = world();
  s.call("saveStaff", { email: "p@example.com", role: "proctor", courses: [s.courseId] }, s.admin);
  const p = s.signIn("p@example.com");
  eq(s.call("certLayout", { courseId: s.courseId, layout: LAYOUT }, p).error, "forbidden");
  eq(s.call("certTemplateFile", { courseId: s.courseId }, s.admin).error, "no_template");
  s.call("certTemplate", { courseId: s.courseId, base64: PDF }, s.admin);
  eq(s.call("certTemplateFile", { courseId: s.courseId }, p).error, "forbidden");
  eq(Buffer.from(s.call("certTemplateFile", { courseId: s.courseId }, s.admin).data.base64, "base64").slice(0, 5).toString(), "%PDF-");
});

check("certData carries the course's layout (null when never saved)", () => {
  const s = sat("parts", { years: 1 });
  s.call("announce", { examId: s.two.exam.id, go: true }, s.admin);
  const mine = certs(s).find(c => c.email === "one@example.com"), me = s.signIn("one@example.com");
  eq(s.call("certData", { code: mine.code }, me).data.layout, null);
  s.call("certLayout", { courseId: s.courseId, layout: LAYOUT }, s.admin);
  eq(s.call("certData", { code: mine.code }, me).data.layout.name.x, 400);
});

run("exam-certs");
