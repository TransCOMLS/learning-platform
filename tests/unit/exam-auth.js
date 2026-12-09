"use strict";
/* Exam backend: staff sign-in with an emailed 6-digit code, sessions, roles. */
const { check, assert, eq, run } = require("../lib/harness");
const { load } = require("../lib/gas");

const T0 = 1765170000000; // fixed test clock
function boot(opts) {
  const s = load(opts);
  s.g.now(T0);
  s.g.ctx.setup();
  return s;
}
function signIn(s, email) {
  const r = s.call("requestCode", { email });
  eq(r, { ok: true, data: { sent: true } });
  const v = s.call("verifyCode", { email, code: s.g.lastCode() });
  assert(v.ok, "verify " + JSON.stringify(v));
  s.g.tick(61000);
  return v.data.token;
}

check("unknown email gets {sent:true} and a sign-up code (owner 2026-12-09); it signs in as pending, not staff", () => {
  const s = boot();
  eq(s.call("requestCode", { email: "nobody@example.com" }), { ok: true, data: { sent: true } });
  eq(s.g.mails.length, 1);
  const v = s.call("verifyCode", { email: "nobody@example.com", code: s.g.lastCode() });
  eq(v.data.me.category, "pending");
  eq(s.call("me", {}, v.data.token).error, "signin");
});

check("owner gets a 6-digit code mail; verifyCode gives a token; me is admin", () => {
  const s = boot();
  s.call("requestCode", { email: "Owner@Example.com " });
  eq(s.g.mails.length, 1);
  const m = s.g.mails[0];
  eq(m.to, "owner@example.com"); eq(m.name, "TransCOM Learning Platform");
  assert(/\d{6}/.test(m.subject), "code in subject");
  assert(/10 นาที/.test(m.body) && /10 minutes/.test(m.body), "Thai + English validity");
  const v = s.call("verifyCode", { email: "owner@example.com", code: s.g.lastCode() });
  assert(v.ok && typeof v.data.token === "string" && v.data.token.length >= 32, JSON.stringify(v));
  eq(v.data.me.role, "admin");
  const me = s.call("me", {}, v.data.token);
  eq(me.data.email, "owner@example.com"); eq(me.data.role, "admin");
  const stored = JSON.stringify(s.g.sheet("_sessions").data);
  assert(!stored.includes(v.data.token), "token stored only hashed");
});

check("ADMIN_EMAILS property makes admins", () => {
  const s = boot({ props: { ADMIN_EMAILS: "a1@example.com, A2@example.com" } });
  const t = signIn(s, "a2@example.com");
  eq(s.call("me", {}, t).data.role, "admin");
});

check("wrong code 5 times → code_locked (even the right code after)", () => {
  const s = boot();
  s.call("requestCode", { email: "owner@example.com" });
  const right = s.g.lastCode();
  const wrong = right === "000000" ? "111111" : "000000";
  for (let i = 0; i < 4; i++) eq(s.call("verifyCode", { email: "owner@example.com", code: wrong }).error, "code_wrong");
  eq(s.call("verifyCode", { email: "owner@example.com", code: wrong }).error, "code_locked");
  eq(s.call("verifyCode", { email: "owner@example.com", code: right }).error, "code_locked");
});

check("second requestCode within 60 s → wait; 6th in an hour → too_many", () => {
  const s = boot();
  eq(s.call("requestCode", { email: "owner@example.com" }).ok, true);
  eq(s.call("requestCode", { email: "owner@example.com" }).error, "wait");
  for (let i = 0; i < 4; i++) { s.g.tick(61000); eq(s.call("requestCode", { email: "owner@example.com" }).ok, true); }
  s.g.tick(61000);
  eq(s.call("requestCode", { email: "owner@example.com" }).error, "too_many");
  eq(s.g.mails.length, 5);
});

check("code expires after 10 minutes → code_expired", () => {
  const s = boot();
  s.call("requestCode", { email: "owner@example.com" });
  s.g.tick(601000);
  eq(s.call("verifyCode", { email: "owner@example.com", code: s.g.lastCode() }).error, "code_expired");
});

check("token works for me; after logout → signin; older than 12 h → signin", () => {
  const s = boot();
  const t = signIn(s, "owner@example.com");
  eq(s.call("me", {}, t).ok, true);
  eq(s.call("logout", {}, t).ok, true);
  eq(s.call("me", {}, t).error, "signin");
  const t2 = signIn(s, "owner@example.com");
  s.g.tick(12 * 3600 * 1000 + 1000);
  eq(s.call("me", {}, t2).error, "signin");
});

check("admin adds a proctor; proctor signs in; need_ guards courses", () => {
  const s = boot();
  const admin = signIn(s, "owner@example.com");
  eq(s.call("saveStaff", { email: "P1@example.com", role: "proctor", courses: ["C1"], name: "ผู้คุม หนึ่ง" }, admin).ok, true);
  const list = s.call("staffList", {}, admin).data;
  const p = list.find(x => x.email === "p1@example.com");
  eq(p.role, "proctor"); eq(p.courses, ["C1"]); eq(p.name, "ผู้คุม หนึ่ง");
  const pt = signIn(s, "p1@example.com");
  const ctx = s.g.ctx.staffCtx_(pt);
  eq(ctx.role, "proctor");
  s.g.ctx.need_(ctx, "C1");
  let err = null;
  try { s.g.ctx.need_(ctx, "C2"); } catch (e) { err = e.code; }
  eq(err, "forbidden");
  s.g.ctx.need_(s.g.ctx.staffCtx_(admin), "C2"); // admin passes
  eq(s.call("saveStaff", { email: "x@example.com", role: "admin" }, pt).error, "forbidden");
  eq(s.call("staffList", {}, pt).error, "forbidden");
  assert(s.g.sheet("Log").data.length >= 2, "change logged");
});

check("saveStaff role none removes; bad input refused", () => {
  const s = boot();
  const admin = signIn(s, "owner@example.com");
  s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: [] }, admin);
  const pt = signIn(s, "p1@example.com");
  eq(s.call("saveStaff", { email: "p1@example.com", role: "none" }, admin).ok, true);
  eq(s.call("me", {}, pt).error, "signin");
  eq(s.call("saveStaff", { email: "not-an-email", role: "proctor" }, admin).error, "bad_email");
  eq(s.call("saveStaff", { email: "q@example.com", role: "boss" }, admin).error, "bad_role");
});

/* ---------- passwords (owner 2026-12-08: save the mail quota — code once, then email + password) ---------- */
check("me says hasPassword false at first; setPassword after a code sign-in needs no current password", () => {
  const s = boot();
  const t = signIn(s, "owner@example.com");
  eq(s.call("me", {}, t).data.hasPassword, false);
  eq(s.call("setPassword", { password: "short" }, t).error, "weak_password");
  eq(s.call("setPassword", { password: "correct horse 1" }, t).ok, true);
  eq(s.call("me", {}, t).data.hasPassword, true);
  const stored = JSON.stringify(s.g.sheet("_passwords").data);
  assert(!stored.includes("correct horse 1"), "password stored only hashed");
  assert(/v1\$\d+\$/.test(stored), "versioned hash");
});

check("login with email + password sends no mail; wrong password / unknown email → one generic login_invalid", () => {
  const s = boot();
  const t = signIn(s, "owner@example.com");
  s.call("setPassword", { password: "correct horse 1" }, t);
  const before = s.g.mails.length;
  const r = s.call("login", { email: " Owner@Example.com", password: "correct horse 1" });
  assert(r.ok && r.data.token.length >= 32, JSON.stringify(r));
  eq(r.data.me.role, "admin"); eq(r.data.me.hasPassword, true);
  eq(s.call("me", {}, r.data.token).data.email, "owner@example.com");
  eq(s.g.mails.length, before, "no mail");
  eq(s.call("login", { email: "owner@example.com", password: "wrong one 123" }).error, "login_invalid");
  eq(s.call("login", { email: "nobody@example.com", password: "correct horse 1" }).error, "login_invalid");
  eq(s.call("login", { email: "", password: "" }).error, "login_invalid");
});

check("5 wrong passwords in 15 min → password_locked (even the right one); unlocks after 15 min", () => {
  const s = boot();
  const t = signIn(s, "owner@example.com");
  s.call("setPassword", { password: "correct horse 1" }, t);
  for (let i = 0; i < 4; i++) eq(s.call("login", { email: "owner@example.com", password: "nope nope " + i }).error, "login_invalid");
  eq(s.call("login", { email: "owner@example.com", password: "nope nope 5" }).error, "password_locked");
  eq(s.call("login", { email: "owner@example.com", password: "correct horse 1" }).error, "password_locked");
  s.g.tick(15 * 60 * 1000 + 1000);
  eq(s.call("login", { email: "owner@example.com", password: "correct horse 1" }).ok, true);
});

check("changing a password later needs the current one, unless signed in with a code in the last 15 min (forgot password)", () => {
  const s = boot();
  const t = signIn(s, "owner@example.com");
  s.call("setPassword", { password: "correct horse 1" }, t);
  const p = s.call("login", { email: "owner@example.com", password: "correct horse 1" }).data.token;
  eq(s.call("setPassword", { password: "battery staple 2" }, p).error, "current_wrong");
  eq(s.call("setPassword", { password: "battery staple 2", current: "bad guess 99" }, p).error, "current_wrong");
  eq(s.call("setPassword", { password: "battery staple 2", current: "correct horse 1" }, p).ok, true);
  eq(s.call("login", { email: "owner@example.com", password: "battery staple 2" }).ok, true);
  // forgot: sign in with an emailed code, then set a new one without the old
  const c = signIn(s, "owner@example.com");
  eq(s.call("setPassword", { password: "new start 333" }, c).ok, true);
  eq(s.call("login", { email: "owner@example.com", password: "new start 333" }).ok, true);
  // the code session is "fresh" for 15 minutes only
  const c2 = signIn(s, "owner@example.com");
  s.g.tick(15 * 60 * 1000 + 1000);
  eq(s.call("setPassword", { password: "too late 4444" }, c2).error, "current_wrong");
});

check("setting a password ends the person's other sessions", () => {
  const s = boot();
  const a = signIn(s, "owner@example.com");
  const b = signIn(s, "owner@example.com");
  eq(s.call("setPassword", { password: "correct horse 1" }, b).ok, true);
  eq(s.call("me", {}, a).error, "signin");
  eq(s.call("me", {}, b).ok, true);
});

check("removed staff cannot log in with their password; staffList shows who has one", () => {
  const s = boot();
  const admin = signIn(s, "owner@example.com");
  s.call("saveStaff", { email: "p1@example.com", role: "proctor", courses: [] }, admin);
  const pt = signIn(s, "p1@example.com");
  eq(s.call("setPassword", { password: "proctor pass 1" }, pt).ok, true);
  const list = s.call("staffList", {}, admin).data;
  eq(list.find(x => x.email === "p1@example.com").hasPassword, true);
  eq(list.find(x => x.email === "owner@example.com").hasPassword, false);
  eq(s.call("saveStaff", { email: "p1@example.com", role: "none" }, admin).ok, true);
  eq(s.call("login", { email: "p1@example.com", password: "proctor pass 1" }).error, "login_invalid");
  eq(s.g.sheet("_passwords").data.length, 1, "only the header row left");
});

run("exam-auth").then(f => process.exit(f ? 1 : 0));
