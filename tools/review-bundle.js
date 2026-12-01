/* Puts every content file into one Markdown file for an AI or human reviewer.
   Usage: node tools/review-bundle.js [id …]   → review/content-bundle.md (git-ignored)
   Each file is copied exactly (JSON), so findings can point to file + item id. Use with docs/review-prompt.md. */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const only = process.argv.slice(2);
const idx = JSON.parse(fs.readFileSync(path.join(ROOT, "content/index.json"), "utf8"));
const files = idx.files.filter(f => !only.length || only.includes(f.id));

const parts = [
  "# TransCOM Learning Platform — content for review",
  "",
  `Files: ${files.length} · made ${new Date().toISOString().slice(0, 10)}`,
  "",
  "Each section is one file, copied exactly. Practice items are numbered from 1 in the order they appear",
  "(\"a1-04 practice #3\"). In choice/listen items, `answer` is the 0-based index of the correct option.",
  ""
];
for (const f of files) {
  const raw = fs.readFileSync(path.join(ROOT, "content", f.path), "utf8").trim();
  parts.push(`## ${f.id} (${f.type}, level ${f.level}) — content/${f.path}`, "", "```json", raw, "```", "");
}
fs.mkdirSync(path.join(ROOT, "review"), { recursive: true });
const out = path.join(ROOT, "review/content-bundle.md");
fs.writeFileSync(out, parts.join("\n"));
console.log(`${path.relative(ROOT, out)} — ${files.length} files, ${Math.round(fs.statSync(out).size / 1024)} KB`);
