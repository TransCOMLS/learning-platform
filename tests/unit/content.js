/* Every content file: listed in the index, valid JSON, required fields, unique ids, words used in their example,
   known tracks / levels / parts of speech, a review block. The app trusts these files, so this is the gate. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { check, assert, eq, run } = require("../lib/harness");
const ROOT = path.resolve(__dirname, "../..");
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/config.js"), "utf8"), ctx);
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/strings.js"), "utf8"), ctx);
const CFG = ctx.window.APP_CONFIG, STR = ctx.window.STR;
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, "content/index.json"), "utf8"));
const POS = ["noun", "verb", "adjective", "adverb", "phrase"];
const THAI = /[฀-๿]/;

check("every JSON file under content/ is listed in index.json (and the other way round)", () => {
  const onDisk = [];
  (function walk(d) {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p); else if (f.endsWith(".json") && f !== "index.json") onDisk.push(path.relative(path.join(ROOT, "content"), p));
    }
  })(path.join(ROOT, "content"));
  eq(onDisk.sort(), idx.files.map(f => f.path).sort());
});
check("index entries have path, type, id, level and unique ids", () => {
  const ids = new Set();
  idx.files.forEach(f => {
    assert(f.path && f.type && f.id && f.level, JSON.stringify(f));
    assert(!ids.has(f.id), "duplicate id " + f.id); ids.add(f.id);
  });
});

for (const f of idx.files.filter(f => f.type === "vocab")) {
  const set = JSON.parse(fs.readFileSync(path.join(ROOT, "content", f.path), "utf8"));
  check(`${f.id}: set fields match the index`, () => {
    eq(set.schema, 1); eq(set.type, "vocab"); eq(set.id, f.id); eq(set.level, f.level);
    assert(CFG.levels.includes(set.level), "level " + set.level);
    assert(THAI.test(set.title) && set.titleEn, "titles");
    assert(Array.isArray(set.tracks) && set.tracks.length, "tracks");
    set.tracks.forEach(t => assert(CFG.tracks.includes(t) && ("track." + t) in STR, "unknown track " + t));
    assert(set.review && ["draft", "reviewed"].includes(set.review.status), "review.status");
    if (set.review.status === "reviewed") assert(set.review.reviewer && set.review.date, "reviewed sets need reviewer + date");
    assert(set.words.length >= 8, "at least 8 words for a 4-option quiz");
  });
  check(`${f.id}: every word is complete and consistent`, () => {
    const ids = new Set(), ens = new Set();
    set.words.forEach(w => {
      const where = f.id + "." + w.id;
      assert(/^[a-z0-9-]+$/.test(w.id), where + " id");
      assert(!ids.has(w.id), where + " duplicate id"); ids.add(w.id);
      assert(!ens.has(w.en.toLowerCase()), where + " duplicate word"); ens.add(w.en.toLowerCase());
      assert(POS.includes(w.pos) && ("pos." + w.pos) in STR, where + " pos " + w.pos);
      assert(w.en && !THAI.test(w.en), where + " en");
      assert(THAI.test(w.th), where + " th");
      assert(w.ex && !THAI.test(w.ex) && /[.?!"]$/.test(w.ex.trim()), where + " ex must be an English sentence");
      assert(THAI.test(w.exTh), where + " exTh");
      const token = (w.blank || w.en).toLowerCase();
      assert(w.ex.toLowerCase().includes(token), where + ` example must contain "${token}" (or set "blank")`);
      ["tip", "usuk"].forEach(k => { if (w[k] !== undefined) assert(typeof w[k] === "string" && w[k].length > 3, where + " " + k); });
      const allowed = ["id", "en", "pos", "th", "ex", "exTh", "tip", "usuk", "blank"];
      Object.keys(w).forEach(k => assert(allowed.includes(k), where + " unknown field " + k));
    });
  });
  check(`${f.id}: Thai meanings are distinct (quiz options must not look the same)`, () => {
    const th = set.words.map(w => w.th);
    eq(th.length, new Set(th).size);
  });
}
check("review sheet tool builds a sheet for a vocab set", () => {
  const { vocabSheet } = require("../../tools/review-sheet.js");
  const set = JSON.parse(fs.readFileSync(path.join(ROOT, "content", idx.files[0].path), "utf8"));
  const html = vocabSheet(set);
  assert(html.includes("TH Sarabun New") && html.includes(set.words[0].en) && html.includes("ผู้ตรวจ"));
  assert(!/<script/i.test(html));
});

run("unit/content").then(f => process.exit(f ? 1 : 0));
