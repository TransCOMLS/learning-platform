"use strict";
const { check, eq, run } = require("../lib/harness");
const S = require("../../js/stats.js");

check("dayKey and prevDay across month/year ends", () => {
  eq(S.dayKey(new Date(2026, 0, 5)), "2026-01-05");
  eq(S.prevDay("2026-12-01"), "2026-11-30");
  eq(S.prevDay("2027-01-01"), "2026-12-31");
  eq(S.prevDay("2028-03-01"), "2028-02-29");
});
check("streak counts back from today", () => {
  eq(S.streak(["2026-11-29", "2026-11-30", "2026-12-01"], "2026-12-01"), 3);
});
check("streak survives until the day is over (studied yesterday, not yet today)", () => {
  eq(S.streak(["2026-11-29", "2026-11-30"], "2026-12-01"), 2);
});
check("a gap breaks the streak", () => {
  eq(S.streak(["2026-11-27", "2026-11-29"], "2026-12-01"), 0);
  eq(S.streak(["2026-11-27", "2026-12-01"], "2026-12-01"), 1);
  eq(S.streak([], "2026-12-01"), 0);
  eq(S.streak(undefined, "2026-12-01"), 0);
});
check("addDay keeps a sorted unique list", () => {
  eq(S.addDay(["2026-12-01"], "2026-11-30"), ["2026-11-30", "2026-12-01"]);
  eq(S.addDay(["2026-12-01"], "2026-12-01"), ["2026-12-01"]);
});

run("unit/stats").then(f => process.exit(f ? 1 : 0));
