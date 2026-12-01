"use strict";
const { check, assert, eq, run } = require("../lib/harness");
const S = require("../../js/srs.js");
const NOW = new Date(2026, 11, 1, 9, 30).getTime();
const day = n => S.addDays(NOW, n);

check("good answers grow 1 → 3 → 7 → 16 → 37 days", () => {
  let s = null; const got = [];
  for (let i = 0; i < 5; i++) { s = S.grade(s, 2, NOW); got.push(s.interval); }
  eq(got, [1, 3, 7, 16, 37]);
  eq(s.reps, 5);
});
check("due is the start of the day N days later", () => {
  const s = S.grade(null, 2, NOW);
  eq(s.due, day(1));
  eq(new Date(s.due).getHours(), 0);
});
check("'again' comes back in one minute and resets the streak", () => {
  let s = S.grade(S.grade(S.grade(null, 2, NOW), 2, NOW), 2, NOW);
  s = S.grade(s, 0, NOW);
  eq(s.interval, 0); eq(s.reps, 0); eq(s.lapses, 1); eq(s.due, NOW + 60000);
  assert(s.ease < S.EASE0);
  eq(S.grade(s, 2, NOW).interval, 1, "relearn starts at 1 day");
});
check("'hard' grows slower than 'good' and lowers ease (not below 1.3)", () => {
  let s = S.grade(S.grade(null, 2, NOW), 2, NOW); /* 3 days */
  const hard = S.grade(s, 1, NOW), good = S.grade(s, 2, NOW);
  assert(hard.interval < good.interval, "hard < good");
  assert(hard.interval > s.interval, "hard still grows");
  let x = null; for (let i = 0; i < 30; i++) x = S.grade(x, 0, NOW);
  eq(x.ease, 1.3);
});
check("preview gives the button labels", () => {
  eq(S.preview(null, NOW), [{ minutes: 1 }, { days: 1 }, { days: 1 }]);
  const s = S.grade(S.grade(null, 2, NOW), 2, NOW);
  eq(S.preview(s, NOW)[2], { days: 7 });
});
check("remembered = interval ≥ 21 days", () => {
  assert(!S.remembered({ interval: 20 })); assert(S.remembered({ interval: 21 })); assert(!S.remembered(undefined));
});
check("buildQueue: due cards oldest first, new cards up to the limit, future cards skipped", () => {
  const srs = { a: { due: NOW - 10 }, b: { due: NOW + 1000 }, c: { due: NOW - 500 } };
  const q = S.buildQueue(["a", "b", "c", "d", "e", "f"], srs, NOW, 2);
  eq(q.due, ["c", "a"]); eq(q.fresh, ["d", "e"]);
  eq(S.buildQueue(["d"], {}, NOW, 0).fresh, []);
});
check("newLeft counts only today's new words", () => {
  eq(S.newLeft(null, "2026-12-01", 10), 10);
  eq(S.newLeft({ day: "2026-12-01", count: 4 }, "2026-12-01", 10), 6);
  eq(S.newLeft({ day: "2026-11-30", count: 9 }, "2026-12-01", 10), 10);
  eq(S.newLeft({ day: "2026-12-01", count: 15 }, "2026-12-01", 10), 0);
});
check("grade does not change the state passed in", () => {
  const s = S.grade(null, 2, NOW); const copy = JSON.stringify(s);
  S.grade(s, 0, NOW); eq(JSON.stringify(s), copy);
});

run("unit/srs").then(f => process.exit(f ? 1 : 0));
