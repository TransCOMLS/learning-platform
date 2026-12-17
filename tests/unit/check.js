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
check("code: upper case, a dash every 4 characters, capped at the code length", () => {
  eq(C.code("ab2c3d4e").value, "AB2C-3D4E");
  eq(C.code("ab2c").value, "AB2C");
  eq(C.code("ab2c-").value, "AB2C");
  eq(C.code("AB2C 3D").value, "AB2C-3D");
  eq(C.code("ab-2c-3d-4e").value, "AB2C-3D4E");
  eq(C.code("ab2c3d4e99").value, "AB2C-3D4E");
  eq(C.code("k7f3qd9m2xht", 12).value, "K7F3-QD9M-2XHT");
  eq(C.code("ab2c3d4e").len, 8);
});
check("code: characters no code uses (O I L 0 1) stay visible and are reported; others are dropped", () => {
  const r = C.code("abo1cil0");
  eq(r.value, "ABO1-CIL0");
  eq(r.bad, ["O", "1", "I", "L", "0"]);
  eq(C.code("ab2c3d4e").bad, []);
  eq(C.code("ab*2c.3d").value, "AB2C-3D");
});
check("code: Thai letters (keyboard left in Thai) are dropped and reported", () => {
  const r = C.code("ฟิ2c");
  eq(r.value, "2C");
  assert(r.thai);
  assert(!C.code("ab2c").thai);
});
check("code: a pasted link is left as it is", () => {
  const u = "https://learn.prathaitranslation.com/?code=AB2C-3D4E#exam";
  eq(C.code(u).value, u);
  assert(C.code(u).link);
  eq(C.code("?reg=ab2c3d4e").value, "?reg=ab2c3d4e");
});
check("code: the caret stays after the same character when a dash is added", () => {
  eq(C.code("ab2c3", 8, 5).caret, 6);
  eq(C.code("ab2c3d4e", 8, 2).caret, 2);
  eq(C.code("ab2c", 8, 4).caret, 4);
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
