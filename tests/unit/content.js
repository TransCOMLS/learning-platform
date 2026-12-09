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

/* owner 2026-12-08: aquatics content is either for one/some sports (`sports`) or shared by every sport (no tag) */
function checkSports(x) {
  if (x.sports === undefined) return;
  assert(x.tracks.includes("aquatics"), x.id + ": sports only on aquatics content");
  assert(Array.isArray(x.sports) && x.sports.length, x.id + ": sports must list at least one sport (leave it out = every sport)");
  x.sports.forEach(k => assert(CFG.sports.includes(k) && ("sport." + k) in STR, x.id + ": unknown sport " + k));
}
function sharedAquatics(x) { return x.tracks.includes("aquatics") && !x.sports; }

for (const f of idx.files.filter(f => f.type === "vocab")) {
  const set = JSON.parse(fs.readFileSync(path.join(ROOT, "content", f.path), "utf8"));
  check(`${f.id}: set fields match the index`, () => {
    eq(set.schema, 1); eq(set.type, "vocab"); eq(set.id, f.id); eq(set.level, f.level);
    assert(CFG.levels.includes(set.level), "level " + set.level);
    assert(THAI.test(set.title) && set.titleEn, "titles");
    assert(Array.isArray(set.tracks) && set.tracks.length, "tracks");
    set.tracks.forEach(t => assert(CFG.tracks.includes(t) && ("track." + t) in STR, "unknown track " + t));
    checkSports(set);
    assert(set.review && ["draft", "checked", "reviewed"].includes(set.review.status), "review.status");
    if (set.review.status !== "draft") assert(set.review.reviewer && set.review.date, "checked/reviewed sets need reviewer + date");
    assert(set.words.length >= 20 && set.words.length <= 30, "20–30 words per set (owner 2026-12-03; wider topics are split into sub-sets), has " + set.words.length);
  });
  check(`${f.id}: every word is complete and consistent`, () => {
    const ids = new Set(), ens = new Set();
    set.words.forEach(w => {
      const where = f.id + "." + w.id;
      assert(/^[a-z0-9-]+$/.test(w.id), where + " id");
      assert(!ids.has(w.id), where + " duplicate id"); ids.add(w.id);
      assert(!ens.has(w.en.toLowerCase()), where + " duplicate word"); ens.add(w.en.toLowerCase());
      assert(POS.includes(w.pos) && ("pos." + w.pos) in STR, where + " pos " + w.pos);
      if (w.sport) assert(sharedAquatics(set) && CFG.sports.includes(w.sport) && ("sport." + w.sport) in STR, where + " sport " + w.sport + " (only in shared aquatics sets)");
      assert(w.en && !THAI.test(w.en), where + " en");
      assert(THAI.test(w.th), where + " th");
      assert(w.ex && !THAI.test(w.ex) && /[.?!"]$/.test(w.ex.trim()), where + " ex must be an English sentence");
      assert(THAI.test(w.exTh), where + " exTh");
      const token = (w.blank || w.en).toLowerCase();
      assert(w.ex.toLowerCase().includes(token), where + ` example must contain "${token}" (or set "blank")`);
      ["tip", "usuk"].forEach(k => { if (w[k] !== undefined) assert(typeof w[k] === "string" && w[k].length > 3, where + " " + k); });
      const allowed = ["id", "en", "pos", "th", "ex", "exTh", "tip", "usuk", "blank", "sport"];
      Object.keys(w).forEach(k => assert(allowed.includes(k), where + " unknown field " + k));
    });
  });
  check(`${f.id}: Thai meanings are distinct (quiz options must not look the same)`, () => {
    const th = set.words.map(w => w.th);
    eq(th.length, new Set(th).size);
  });
}

const KINDS = ["intro", "phrases", "grammar", "pron", "dialogue", "practice", "task", "ai"];
const EX = ["choice", "fill", "order", "match", "listen"];
for (const f of idx.files.filter(f => f.type === "lesson")) {
  const L = JSON.parse(fs.readFileSync(path.join(ROOT, "content", f.path), "utf8"));
  check(`${f.id}: lesson fields match the index`, () => {
    eq(L.schema, 1); eq(L.type, "lesson"); eq(L.id, f.id); eq(L.level, f.level);
    assert(CFG.levels.includes(L.level));
    assert(THAI.test(L.title) && L.titleEn && !THAI.test(L.titleEn), "titles");
    L.tracks.forEach(t => assert(CFG.tracks.includes(t) && ("track." + t) in STR, "track " + t));
    checkSports(L);
    /* owner 2026-12-07: lessons may go live as "checked" (system tests + AI check) */
    assert(L.review && ["draft", "checked", "reviewed"].includes(L.review.status));
    if (L.review.status !== "draft") assert(L.review.reviewer && L.review.date, "checked/reviewed lessons need reviewer + date");
    assert(Number.isInteger(L.minutes) && L.minutes >= 5 && L.minutes <= 30, "minutes");
    assert(Array.isArray(L.goals) && L.goals.length >= 2 && L.goals.every(g => THAI.test(g)), "goals in Thai");
    L.sections.forEach(s => assert(KINDS.includes(s.kind), "unknown section " + s.kind));
    ["phrases", "grammar", "dialogue", "practice", "task"].forEach(k => assert(L.sections.some(s => s.kind === k), "missing section " + k));
    /* owner 2026-12-03: every lesson lists the vocabulary sets it uses, so learners can switch between them */
    const vocabIds = idx.files.filter(x => x.type === "vocab").map(x => x.id);
    assert(Array.isArray(L.vocab) && L.vocab.length >= 1 && L.vocab.length <= 4, "vocab: 1–4 linked sets");
    eq(new Set(L.vocab).size, L.vocab.length, "vocab ids unique");
    L.vocab.forEach(id => assert(vocabIds.includes(id), "vocab set not in index: " + id));
  });
  check(`${f.id}: phrases, grammar, pronunciation, dialogue and task are complete`, () => {
    for (const s of L.sections) {
      if (s.kind === "intro") assert(THAI.test(s.text));
      if (s.kind === "phrases") s.items.forEach(i => assert(i.en && !THAI.test(i.en) && THAI.test(i.th), "phrase " + i.en));
      if (s.kind === "grammar") { assert(THAI.test(s.text)); assert(s.compare.length >= 2);
        s.compare.forEach(c => assert(c.wrong && c.right && c.wrong !== c.right && THAI.test(c.why), "compare " + c.wrong)); }
      if (s.kind === "pron") s.items.forEach(i => { assert(i.en && !THAI.test(i.en) && !/[↗↘]/.test(i.en), "pron en: English only (arrows go in note)");
        if (i.note !== undefined) assert(THAI.test(i.note), "pron note in Thai"); });
      if (s.kind === "dialogue") {
        s.lines.forEach(l => assert(l.en && !THAI.test(l.en) && THAI.test(l.th), "line " + l.en));
        if (s.note) { assert(THAI.test(s.note.text), "dialogue note text in Thai"); if (s.note.en) assert(!THAI.test(s.note.en), "dialogue note en"); }
      }
      if (s.kind === "task") { assert(THAI.test(s.prompt)); assert(s.model.length >= 2 && s.model.every(m => !THAI.test(m)));
        assert(s.checklist.length >= 2 && s.checklist.every(c => THAI.test(c))); }
      if (s.kind === "ai") assert(s.prompt && !THAI.test(s.prompt) && s.prompt.length > 60, "ai prompt in English");
    }
  });
  check(`${f.id}: every exercise can be checked and explains why (owner's rule)`, () => {
    const items = L.sections.find(s => s.kind === "practice").items;
    assert(items.length >= 5, "at least 5 exercises");
    const types = new Set(items.map(i => i.type));
    items.forEach((it, n) => {
      const where = `${f.id} #${n + 1}`;
      assert(EX.includes(it.type), where + " type " + it.type);
      assert(THAI.test(it.q), where + " question in Thai");
      assert(THAI.test(it.explain) && it.explain.length >= 15, where + " explain (why the answer is right)");
      if (it.type === "choice" || it.type === "listen") {
        assert(it.options.length >= 3, where + " ≥ 3 options");
        assert(Number.isInteger(it.answer) && it.options[it.answer], where + " answer index");
        it.options.forEach((o, k) => { if (k !== it.answer) assert(o.why && THAI.test(o.why), where + ` option ${k + 1} needs why (why it is wrong)`); });
        assert(new Set(it.options.map(o => o.text)).size === it.options.length, where + " options distinct");
        if (it.type === "listen") assert(it.say && !THAI.test(it.say), where + " say");
      }
      if (it.type === "fill") {
        eq(it.sentence.split("___").length, 2, where + " one blank ___");
        assert(it.answers.length >= 1 && it.answers.every(a => a && !THAI.test(a)), where + " answers");
      }
      if (it.type === "order") {
        assert(it.answer.split(" ").length >= 3 && !THAI.test(it.answer), where + " order answer");
        const C = require("../../js/check.js");
        (it.also || []).forEach(alt => {
          eq(C.tiles(alt).map(w => w.toLowerCase()).sort(), C.tiles(it.answer).map(w => w.toLowerCase()).sort(), where + " 'also' must use the same words: " + alt);
        });
      }
      if (it.type === "match") {
        assert(it.pairs.length >= 3 && it.pairs.length <= 6, where + " 3–6 pairs");
        eq(new Set(it.pairs.map(p => p[1])).size, it.pairs.length, where + " right side distinct");
      }
    });
    ["choice", "fill", "order", "match"].forEach(tp => assert(types.has(tp), f.id + " uses " + tp));
  });
}


for (const f of idx.files.filter(f => f.type === "placement")) {
  const P = JSON.parse(fs.readFileSync(path.join(ROOT, "content", f.path), "utf8"));
  check("placement test: bands, items and self-assessment are complete", () => {
    eq(P.type, "placement"); eq(P.id, f.id);
    assert(P.review && ["draft", "reviewed"].includes(P.review.status));
    eq(P.bands, ["S", "A1", "A2", "B1", "B2"]);
    const ids = new Set();
    P.bands.forEach(b => {
      const items = P.items.filter(i => i.band === b);
      assert(items.length >= 5 && items.length <= 8, b + ": 5–8 items");
      assert(items.filter(i => i.skill === "listening").length <= 1, b + ": at most one listening item");
      assert(items.filter(i => i.skill !== "listening").length >= 4, b + ": enough items without voice");
    });
    P.items.forEach(it => {
      const where = "placement " + it.id;
      assert(!ids.has(it.id), where + " duplicate id"); ids.add(it.id);
      assert(P.bands.includes(it.band), where + " band");
      assert(["grammar", "vocab", "reading", "listening", "pragmatics"].includes(it.skill) && ("skill." + it.skill) in STR, where + " skill");
      assert(THAI.test(it.q), where + " question in Thai");
      assert(THAI.test(it.explain) && it.explain.length >= 15, where + " explain (owner: every answer explained)");
      assert(it.options.length === 3 && Number.isInteger(it.answer) && it.options[it.answer], where + " 3 options + answer");
      it.options.forEach((o, k) => { if (k !== it.answer) assert(o.why && THAI.test(o.why), where + ` option ${k + 1} needs why`); });
      eq(new Set(it.options.map(o => o.text)).size, 3, where + " options distinct");
      if (it.skill === "listening") assert(it.say && !THAI.test(it.say), where + " say"); else assert(!it.say, where + " say only for listening");
      if (it.text) assert(!THAI.test(it.text), where + " text is English");
    });
    eq(P.self.length, 8);
    P.self.forEach(s => {
      assert(["S", "A1", "A2", "B1"].includes(s.level) && ["speaking", "writing"].includes(s.skill) && THAI.test(s.text), "self " + s.id);
    });
    ["S", "A1", "A2", "B1", "B2"].forEach(l => assert(("levelShow." + l) in STR, "levelShow." + l));
  });
}

check("review sheet tool builds a sheet for a vocab set", () => {
  const { vocabSheet } = require("../../tools/review-sheet.js");
  const set = JSON.parse(fs.readFileSync(path.join(ROOT, "content", idx.files[0].path), "utf8"));
  const html = vocabSheet(set);
  assert(html.includes("TH Sarabun New") && html.includes(set.words[0].en) && html.includes("ผู้ตรวจ"));
  assert(!/<script/i.test(html));
});

check("gate (js/content.js): reviewed shows; checked shows for vocab and lessons (not placement); draft only with ?drafts=1", async () => {
  const sets = {
    "v1.json": { type: "vocab", id: "v1", review: { status: "checked" } },
    "v2.json": { type: "vocab", id: "v2", review: { status: "draft" } },
    "v3.json": { type: "vocab", id: "v3", review: { status: "reviewed" } },
    "l1.json": { type: "lesson", id: "l1", review: { status: "checked" } },
    "l2.json": { type: "lesson", id: "l2", review: { status: "reviewed" } },
    "l3.json": { type: "lesson", id: "l3", review: { status: "draft" } },
    "p1.json": { type: "placement", id: "p1", review: { status: "checked" } }
  };
  const files = Object.keys(sets).map(p => ({ path: p, type: sets[p].type }));
  async function ids(search, type) {
    const c = { window: {}, location: { search }, Promise };
    c.fetch = async url => ({ ok: true, json: async () => url.endsWith("index.json") ? { files } : JSON.parse(JSON.stringify(sets[url.replace("content/", "")])) });
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, "js/content.js"), "utf8"), c);
    return (await c.window.Content.list(type)).map(x => x.id);
  }
  eq(await ids("", "vocab"), ["v1", "v3"]);
  eq(await ids("", "lesson"), ["l1", "l2"]);
  eq(await ids("", "placement"), []);
  eq(await ids("?drafts=1", "vocab"), ["v1", "v2", "v3"]);
});

check("docs/aquatics-terms.md: owner's sport names, source named, no PDF in the repo", () => {
  const md = fs.readFileSync(path.join(ROOT, "docs/aquatics-terms.md"), "utf8");
  assert(md.includes("Competition Regulations Glossary"), "source named");
  assert(/\| open water swimming \| ว่ายน้ำโอเพ่นวอเตอร์ \|/.test(md), "open water = ว่ายน้ำโอเพ่นวอเตอร์");
  assert(/\| artistic swimming \| ว่ายน้ำลีลา \|/.test(md), "artistic swimming = ว่ายน้ำลีลา");
  const pdfs = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name === ".git" || e.name === "node_modules") continue;
    const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.pdf$/i.test(e.name)) pdfs.push(f);
  } })(ROOT);
  // our own exam manual (built by tools/make-manual.js) is the one PDF allowed
  eq(pdfs.filter(f => path.relative(ROOT, f).split(path.sep).join("/") !== "docs/manual/exam-manual.pdf" && path.relative(ROOT, f).split(path.sep).join("/") !== "docs/manual/exam-manual-en.pdf"), []);
});

run("unit/content").then(f => process.exit(f ? 1 : 0));
