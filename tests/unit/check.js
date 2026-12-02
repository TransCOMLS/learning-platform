"use strict";
const { check, assert, eq, run } = require("../lib/harness");
const C = require("../../js/check.js");

check("fill ignores case, spaces, curly quotes and a final full stop", () => {
  assert(C.fill(" Don't ", ["don't", "do not"]));
  assert(C.fill("DON’T", ["don't"]));
  assert(C.fill("do  not.", ["don't", "do not"]));
  assert(!C.fill("dont", ["don't"]));
  assert(!C.fill("", ["a"]));
  assert(!C.fill("   ", [""]));
});
check("order compares the built sentence, ignoring commas and final punctuation spacing", () => {
  assert(C.order(["Could", "you", "speak", "more", "slowly,", "please?"], "Could you speak more slowly, please?"));
  assert(!C.order(["you", "Could", "speak", "more", "slowly,", "please?"], "Could you speak more slowly, please?"));
});
check("order: tiles carry no punctuation; alternatives in 'also' are accepted", () => {
  eq(C.tiles("Could you speak more slowly, please?"), ["Could", "you", "speak", "more", "slowly", "please"]);
  const ans = "Could you speak more slowly, please?", also = ["Could you please speak more slowly?"];
  assert(C.order(["Could", "you", "please", "speak", "more", "slowly"], ans, also));
  assert(C.order(["could", "you", "speak", "more", "slowly", "please"], ans, also));
  assert(!C.order(["Could", "you", "more", "speak", "slowly", "please"], ans, also));
});
check("match is right only when every item is paired with its own", () => {
  assert(C.match({ 0: 0, 1: 1, 2: 2 }, 3));
  assert(!C.match({ 0: 1, 1: 0, 2: 2 }, 3));
  assert(!C.match({ 0: 0, 1: 1 }, 3));
});
check("scramble never returns the answer order and keeps every word", () => {
  const w = ["Nice", "to", "meet", "you", "too."];
  for (let i = 0; i < 200; i++) {
    const s = C.scramble(w);
    assert(s.join(" ") !== w.join(" "));
    eq(s.slice().sort(), w.slice().sort());
  }
  eq(C.scramble(["one"]), ["one"]);
});

run("unit/check").then(f => process.exit(f ? 1 : 0));
