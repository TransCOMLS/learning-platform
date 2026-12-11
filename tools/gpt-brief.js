#!/usr/bin/env node
/* Brief for another AI (e.g. ChatGPT) that writes new vocab sets and lessons (owner 2026-12-11).
   Paste review/gpt-brief.md into it, save its whole reply as a text file, then import it with
   node tools/import-content.js <reply> (files come in as drafts, hidden from learners).
     node tools/gpt-brief.js [--task task.txt]   → review/gpt-brief.md
   Everything comes from the repo as it stands: the rules in CLAUDE.md, the automatic checks in
   tests/unit/content.js, the ids already used, and one real vocab set + lesson as examples. */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(ROOT, p), "utf8");

const DEFAULT_TASK = `Write batch 1 of the wider beginner plan (shared topics that suit adults and primary-school children):
- vocab set "family" (level S, tracks ["daily"]): family members and words for talking about them
- vocab set "food-drink" (level S, tracks ["daily"]): common food, drinks, likes and dislikes
- vocab set "body-feelings" (level S, tracks ["daily"]): parts of the body, how you feel, simple health words
- lesson "s-08" My family (level S, tracks ["daily"], vocab ["family"])
- lesson "s-10" Food and drinks I like (level S, tracks ["daily"], vocab ["food-drink"])
- lesson "s-11" My body and how I feel (level S, tracks ["daily"], vocab ["body-feelings"])
(s-09 is kept free for a children-only lesson later.) Examples should fit both an adult at home or work and a child at
home or school: short sentences, nothing scary, fictional names only.`;

/* a "## Heading" section of CLAUDE.md, up to the next "## " */
function section(md, title) {
  const i = md.indexOf("## " + title);
  if (i < 0) throw new Error("CLAUDE.md has no section " + title);
  const j = md.indexOf("\n## ", i + 3);
  return md.slice(i, j < 0 ? undefined : j).trim();
}
/* the vocab + lesson checks of tests/unit/content.js, as they are */
function checks() {
  const src = read("tests/unit/content.js");
  const a = src.indexOf("const KINDS"), from = src.indexOf("for (const f of idx.files.filter(f => f.type === \"vocab\"))");
  const to = src.indexOf("for (const f of idx.files.filter(f => f.type === \"placement\"))");
  return src.slice(from, a) + src.slice(a, to);
}

function brief(opts) {
  const md = read("CLAUDE.md");
  const cfg = read("js/config.js");
  const pick = re => (re.exec(cfg) || [, ""])[1];
  const idx = JSON.parse(read("content/index.json"));
  const list = idx.files.filter(f => f.type === "vocab" || f.type === "lesson").map(f => {
    const d = JSON.parse(read("content/" + f.path));
    return "- " + f.type + " `" + f.id + "` (" + f.level + ") " + d.title + " / " + d.titleEn + (d.words ? " — " + d.words.length + " words" : "");
  });
  const exV = read("content/vocab/everyday-things.json").trim(), exL = read("content/lessons/s-06.json").trim();
  return `# Brief: write new English-learning content for the TransCOM Learning Platform

You are writing content files for a free web app that teaches English (CEFR Starter–B1) to Thai adults, and soon also to
primary-school children. The app shows each file as a word set (flashcards + quiz) or a lesson (phrases, grammar,
dialogue, exercises). Your files are read by code and checked automatically, so the exact format matters as much as the
English. The app's own explanations are in Thai, so every Thai field must be natural, polite, concise Thai.

## Your task
${opts.task}

## How to reply (important)
- Reply with the files only. For each file write one line \`=== FILE: content/<folder>/<id>.json ===\`, then the whole
  file in one \`\`\`json block. Folders: \`content/vocab/\` for word sets, \`content/lessons/\` for lessons.
- Use only ids that are not in the list of existing content below. A lesson's \`vocab\` may name existing sets or sets in
  your reply.
- Set every file's \`review\` to \`{"status": "draft", "reviewer": "", "date": "", "notes": ""}\`.
- Plain JSON: double quotes, no comments, no trailing commas. Write everything new — never copy from books, apps or sites.
- Before replying, go through the automatic checks below for every file and fix anything that would fail.

## Allowed values
- levels: ${pick(/levels:\s*(\[[^\]]*\])/)}
- tracks: ${pick(/tracks:\s*(\[[^\]]*\])/)} (use "daily" or "core" unless the task says otherwise)
- parts of speech: ["noun", "verb", "adjective", "adverb", "phrase"]

${section(md, "Content format")}

${section(md, "Content rules")}

## Automatic checks every file must pass (JavaScript, from the app's test suite)
\`\`\`js
${checks().trim()}
\`\`\`

## Existing content (do not reuse these ids)
${list.join("\n")}

## Example: a word set already in the app
=== FILE: content/vocab/everyday-things.json ===
\`\`\`json
${exV}
\`\`\`

## Example: a lesson already in the app
=== FILE: content/lessons/s-06.json ===
\`\`\`json
${exL}
\`\`\`
`;
}

function main(argv) {
  const at = argv.indexOf("--task");
  const task = at > -1 ? fs.readFileSync(argv[at + 1], "utf8").trim() : DEFAULT_TASK;
  const out = path.join(ROOT, "review/gpt-brief.md");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, brief({ task }));
  console.log("Wrote review/gpt-brief.md (" + Math.round(fs.statSync(out).size / 1024) + " KB)");
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { brief };
