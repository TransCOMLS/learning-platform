"use strict";
/* Exam backend: pure scoring (scoreQuestion_, scoreAttempt_, passOf_, normShort_). */
const { check, eq } = require("../lib/harness");
const { run } = require("../lib/harness");
const { load } = require("../lib/gas");

const { g } = load();
const c = g.ctx;
const q = (type, key, points, extra) => Object.assign({ id: "q", type, key, points: points || 1 }, extra || {});
const pts = (qq, a) => c.scoreQuestion_(qq, a).points;

check("choice and truefalse", () => {
  eq(pts(q("choice", "b", 2), "b"), 2);
  eq(pts(q("choice", "b", 2), "a"), 0);
  eq(pts(q("choice", "b", 2), undefined), 0);
  eq(pts(q("truefalse", "f"), "f"), 1);
  eq(pts(q("truefalse", "f"), "t"), 0);
  eq(c.scoreQuestion_(q("choice", "b", 2), "b").max, 2);
});

check("multi needs the exact set", () => {
  const m = q("multi", ["a", "c"], 3);
  eq(pts(m, ["c", "a"]), 3);
  eq(pts(m, ["a"]), 0);
  eq(pts(m, ["a", "b", "c"]), 0);
  eq(pts(m, "a"), 0);
});

check("number with tolerance 0.5", () => {
  const n = q("number", { value: 7.5, tol: 0.5 }, 1);
  eq(pts(n, 7.0), 1); eq(pts(n, 8.0), 1); eq(pts(n, 6.9), 0); eq(pts(n, "abc"), 0);
  eq(pts(q("number", { value: 7.5 }), 7.5), 1, "tol defaults to 0");
  eq(pts(q("number", { value: 7.5 }), 7.6), 0);
});

check("short normalises case, spaces and final punctuation", () => {
  const s = q("short", ["Barracuda", "flamingo  position"], 1);
  eq(pts(s, " barracuda. "), 1);
  eq(pts(s, "Flamingo Position!"), 1);
  eq(pts(s, "barracudas"), 0);
  eq(c.normShort_("  A  B?  "), "a b");
});

check("written waits for a person (null), blank written scores 0", () => {
  const w = q("written", null, 5);
  eq(c.scoreQuestion_(w, "คำตอบยาว"), { points: null, max: 5 });
  eq(pts(w, ""), 0);
});

check("scoreAttempt_ adds up, counts pending, manual beats auto", () => {
  const qs = [q("choice", "a", 2, { id: "q1" }), q("short", ["yes"], 1, { id: "q2" }), q("written", null, 5, { id: "q3" })];
  const at = { answers: JSON.stringify({ q1: "a", q2: "no", q3: "essay" }), manual: "" };
  const sc = c.scoreAttempt_(qs, at);
  eq(sc.total, 2); eq(sc.max, 8); eq(sc.pendingCount, 1);
  eq(sc.auto, { q1: 2, q2: 0, q3: null });
  at.manual = JSON.stringify({ q2: { points: 1, by: "p@example.com" }, q3: { points: 4 } });
  const sc2 = c.scoreAttempt_(qs, at);
  eq(sc2.total, 7); eq(sc2.pendingCount, 0); eq(sc2.per, { q1: 2, q2: 1, q3: 4 });
});

check("passOf_ rules", () => {
  const qs = [q("choice", "a", 2, { id: "q1" }), q("written", null, 5, { id: "q2" })];
  const pending = c.scoreAttempt_(qs, { answers: JSON.stringify({ q1: "a", q2: "x" }) });
  eq(c.passOf_({ type: "count", value: 1 }, pending, qs), "pending");
  eq(c.passOf_({ type: "none" }, pending, qs), "none");
  eq(c.passOf_(null, pending, qs), "none");
  eq(c.passOf_({ type: "percent", value: 60 }, { total: 6, max: 10, pendingCount: 0, per: {} }, qs), "pass");
  eq(c.passOf_({ type: "percent", value: 60 }, { total: 5.9, max: 10, pendingCount: 0, per: {} }, qs), "fail");
  eq(c.passOf_({ type: "score", value: 6 }, { total: 6, max: 10, pendingCount: 0, per: {} }, qs), "pass");
  eq(c.passOf_({ type: "count", value: 2 }, { total: 4, max: 7, pendingCount: 0, per: { q1: 2, q2: 2 } }, qs), "fail", "q2 not full");
  eq(c.passOf_({ type: "count", value: 2 }, { total: 7, max: 7, pendingCount: 0, per: { q1: 2, q2: 5 } }, qs), "pass");
});

run("exam-score").then(f => process.exit(f ? 1 : 0));
