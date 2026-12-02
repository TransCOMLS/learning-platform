"use strict";
const { check, assert, eq, run } = require("../lib/harness");
const L = require("../../js/levels.js");
const SELF = [
  { id: "a1s", level: "A1" }, { id: "a1w", level: "A1" },
  { id: "a2s", level: "A2" }, { id: "a2w", level: "A2" },
  { id: "b1s", level: "B1" }, { id: "b1w", level: "B1" }
];
const all = v => ({ a1s: v, a1w: v, a2s: v, a2w: v, b1s: v, b1w: v });
/* n right out of 6 in a band, skill rotates */
function band(b, right, total = 6) {
  const skills = ["grammar", "vocab", "reading", "listening"];
  return Array.from({ length: total }, (_, i) => ({ band: b, skill: skills[i % 4], ok: i < right }));
}

check("a band is passed with about two thirds right", () => {
  assert(L.passed(4, 6)); assert(!L.passed(3, 6));
  assert(L.passed(3, 5)); assert(!L.passed(2, 5));
  assert(!L.passed(0, 0));
});
check("fails the first band → starter level, start with starter lessons", () => {
  const r = L.result(band("S", 2), SELF, all(0));
  eq([r.level, r.start, r.gap, r.beyond], ["S", "S", false, false]);
});
check("passes S only → still starter level, but lessons start at A1", () => {
  const r = L.result(band("S", 6).concat(band("A1", 2)), SELF, all(0));
  eq([r.level, r.start], ["S", "A1"]);
});
check("passes up to A2 and can speak/write at A2 → level A2, start B1", () => {
  const r = L.result(band("S", 6).concat(band("A1", 5), band("A2", 4), band("B1", 1)), SELF, { a1s: 2, a1w: 2, a2s: 2, a2w: 2, b1s: 0, b1w: 0 });
  eq([r.level, r.start, r.gap, r.productive], ["A2", "B1", false, "A2"]);
});
check("understands A2 but cannot speak/write it → gap, start at A2 with speaking/writing first", () => {
  const r = L.result(band("S", 6).concat(band("A1", 6), band("A2", 5), band("B1", 2)), SELF, { a1s: 2, a1w: 1, a2s: 0, a2w: 0, b1s: 0, b1w: 0 });
  eq([r.level, r.start, r.gap, r.productive], ["A2", "A2", true, "S"], "no S statements in this list: S counts as met");
});
check("productive level needs every statement of the lower levels too", () => {
  eq(L.productive(SELF, { a1s: 2, a1w: 2, a2s: 2, a2w: 2, b1s: 2, b1w: 2 }), 3);
  eq(L.productive(SELF, { a1s: 1, a1w: 2, a2s: 2, a2w: 2, b1s: 2, b1w: 2 }), 0);
});
check("starter statements: passed S but cannot say/write the basics → starter lessons first", () => {
  const SELF_S = [{ id: "ss", level: "S" }, { id: "sw", level: "S" }].concat(SELF);
  const ans = band("S", 6).concat(band("A1", 2));
  const weak = L.result(ans, SELF_S, { ss: 1, sw: 0 });
  eq([weak.level, weak.start, weak.gap, weak.productive], ["S", "S", true, null]);
  const ok = L.result(ans, SELF_S, { ss: 2, sw: 2 });
  eq([ok.level, ok.start, ok.gap, ok.productive], ["S", "A1", false, "S"]);
  eq(L.result(band("S", 1), SELF_S, {}).gap, false, "failed S: no gap, starter anyway");
});
check("passes every band → B2, beyond the lessons, start capped at B1", () => {
  const ans = ["S", "A1", "A2", "B1", "B2"].flatMap(b => band(b, 6));
  const r = L.result(ans, SELF, all(2));
  eq([r.level, r.start, r.beyond, r.gap], ["B2", "B1", true, false]);
});
check("a band passed after a failed one does not count", () => {
  const r = L.result(band("S", 6).concat(band("A1", 1), band("A2", 6)), SELF, all(2));
  eq(r.level, "S");
});
check("strengths ≥ 80 % and skills to improve < 60 % (at least 2 answers each)", () => {
  const ans = [
    { band: "S", skill: "grammar", ok: true }, { band: "S", skill: "grammar", ok: true },
    { band: "S", skill: "listening", ok: false }, { band: "S", skill: "listening", ok: false },
    { band: "S", skill: "reading", ok: true }
  ];
  const r = L.result(ans, SELF, all(0));
  eq(r.strong, ["grammar"]); eq(r.weak, ["listening"]);
  eq([r.correct, r.answered], [3, 5]);
});

run("unit/levels").then(f => process.exit(f ? 1 : 0));
