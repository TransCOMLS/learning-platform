/* Tiny test harness: check(name, fn) — fn may be async. Prints PASS/FAIL lines; exit code 1 on any failure. */
"use strict";
const results = [];
const queue = [];
function check(name, fn) { queue.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg || "assertion failed"); }
function eq(a, b, msg) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error((msg ? msg + ": " : "") + "expected " + B + " got " + A);
}
async function run(suite) {
  for (const t of queue) {
    try { await t.fn(); results.push(true); console.log("PASS " + suite + " › " + t.name); }
    catch (e) { results.push(false); console.log("FAIL " + suite + " › " + t.name + "\n     " + (e && e.stack || e).toString().split("\n").slice(0, 4).join("\n     ")); }
  }
  queue.length = 0;
  const failed = results.filter(r => !r).length;
  console.log(`${suite}: ${results.length - failed}/${results.length} passed`);
  return failed;
}
module.exports = { check, assert, eq, run };
