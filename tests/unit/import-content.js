/* tools/import-content.js: content files written by another AI come back as one pasted reply;
   only new vocab/lesson files under content/ are taken, always as drafts, and listed in the index. */
"use strict";
const { check, assert, eq, run } = require("../lib/harness");
const { parseReply, prepare } = require("../../tools/import-content.js");

const vocab = { schema: 1, type: "vocab", id: "family", title: "ครอบครัว", titleEn: "Family", level: "S", tracks: ["daily"],
  review: { status: "checked", reviewer: "GPT", date: "2026-12-11", notes: "" }, words: [] };
const lesson = { schema: 1, type: "lesson", id: "s-08", title: "ครอบครัวของฉัน", titleEn: "My family", level: "S", tracks: ["daily"],
  review: { status: "reviewed", reviewer: "x", date: "2026-12-11" }, vocab: ["family"], sections: [] };
const reply = [
  "Here are the files.",
  "=== FILE: content/vocab/family.json ===",
  "```json", JSON.stringify(vocab, null, 2), "```",
  "Some talk in between.",
  "=== FILE: content/lessons/s-08.json ===",
  "```json", JSON.stringify(lesson), "```"
].join("\n");
const index = { schema: 1, files: [{ path: "vocab/everyday-things.json", type: "vocab", id: "everyday-things", level: "S" }] };

check("parseReply finds every FILE block with its JSON", () => {
  const files = parseReply(reply);
  eq(files.map(f => f.path), ["content/vocab/family.json", "content/lessons/s-08.json"]);
  eq(files[1].text.trim(), JSON.stringify(lesson));
});

check("prepare: new files become drafts and are added to the index", () => {
  const r = prepare(parseReply(reply), { index, exists: () => false });
  eq(r.errors, []);
  eq(r.writes.map(w => w.path), ["vocab/family.json", "lessons/s-08.json"]);
  r.writes.forEach(w => eq(w.data.review.status, "draft", w.path));
  assert(/another AI/.test(r.writes[0].data.review.notes), "says where it came from");
  eq(r.index.files.slice(1), [
    { path: "vocab/family.json", type: "vocab", id: "family", level: "S" },
    { path: "lessons/s-08.json", type: "lesson", id: "s-08", level: "S" }]);
  eq(index.files.length, 1, "the old index object is left alone");
});

check("prepare refuses other paths, bad JSON, wrong id/type, existing files and ids already in the index", () => {
  const bad = [
    { path: "js/app.js", text: "{}" },
    { path: "content/lessons/s-09.json", text: "{ nope" },
    { path: "content/lessons/s-10.json", text: JSON.stringify(Object.assign({}, lesson, { id: "s-99" })) },
    { path: "content/vocab/s-11.json", text: JSON.stringify(Object.assign({}, lesson, { id: "s-11" })) },
    { path: "content/lessons/s-08.json", text: JSON.stringify(lesson) },
    { path: "content/vocab/everyday-things.json", text: JSON.stringify(Object.assign({}, vocab, { id: "everyday-things" })) }
  ];
  const r = prepare(bad, { index, exists: p => p === "lessons/s-08.json" });
  eq(r.writes, []);
  eq(r.errors.length, 6, JSON.stringify(r.errors));
  eq(r.index.files.length, 1);
});

check("prepare with force replaces an existing file (still a draft) without listing it twice", () => {
  const ix = { schema: 1, files: index.files.concat([{ path: "lessons/s-08.json", type: "lesson", id: "s-08", level: "S" }]) };
  const r = prepare([{ path: "content/lessons/s-08.json", text: JSON.stringify(lesson) }], { index: ix, exists: () => true, force: true });
  eq(r.errors, []);
  eq(r.writes.length, 1);
  eq(r.index.files.length, 2);
});

check("gpt-brief: the brief carries the rules, the automatic checks, existing ids, examples and the reply format", () => {
  const { brief } = require("../../tools/gpt-brief.js");
  const b = brief({ task: "Write lesson s-08." });
  ["Write lesson s-08.", "Content format", "Content rules", "20–30 words per set", "everyday-things", "=== FILE: content/",
    "\"type\": \"lesson\""].forEach(s => assert(b.includes(s), "brief has " + s));
  assert(!/@prathaitranslation|contact@/.test(b), "no contact addresses in the brief");
});

run("import-content").then(f => process.exit(f ? 1 : 0));
