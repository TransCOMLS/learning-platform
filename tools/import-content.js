#!/usr/bin/env node
/* Import content written by another AI (owner 2026-12-11): the reply to review/gpt-brief.md, saved as a text file.
   Takes only new vocab / lesson files under content/, always as drafts (hidden from learners), adds them to
   content/index.json, then runs the content checks.
     node tools/import-content.js <reply.md> [--dry] [--force]
   --dry   show what would happen, write nothing
   --force replace files that already exist (still as drafts) */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const FILE_RE = /^=== FILE: (\S+) ===\s*$/;
const PATH_RE = /^content\/(vocab|lessons)\/([a-z0-9-]+)\.json$/;
const TYPE = { vocab: "vocab", lessons: "lesson" };
const NOTE = "Drafted by another AI assistant (owner's handoff); not yet checked.";

/* every "=== FILE: path ===" line followed by a ```json … ``` block */
function parseReply(text) {
  const lines = String(text).split(/\r?\n/), out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = FILE_RE.exec(lines[i].trim());
    if (!m) continue;
    let j = i + 1;
    while (j < lines.length && !/^```/.test(lines[j].trim())) j++;
    const body = [];
    for (j++; j < lines.length && !/^```\s*$/.test(lines[j].trim()); j++) body.push(lines[j]);
    out.push({ path: m[1], text: body.join("\n") });
    i = j;
  }
  return out;
}

/* checks each file and builds the new index; nothing is written here */
function prepare(files, opts) {
  const index = { schema: opts.index.schema, files: opts.index.files.slice() };
  const writes = [], errors = [];
  files.forEach(f => {
    const m = PATH_RE.exec(f.path);
    if (!m) return errors.push(f.path + ": only content/vocab/<id>.json or content/lessons/<id>.json");
    let data;
    try { data = JSON.parse(f.text); } catch (e) { return errors.push(f.path + ": not valid JSON (" + e.message + ")"); }
    const rel = m[1] + "/" + m[2] + ".json", type = TYPE[m[1]];
    if (data.id !== m[2]) return errors.push(f.path + ": id \"" + data.id + "\" must match the file name");
    if (data.type !== type) return errors.push(f.path + ": type must be \"" + type + "\"");
    const listed = index.files.find(x => x.id === data.id || x.path === rel);
    if (!opts.force && (opts.exists(rel) || listed)) return errors.push(f.path + ": already exists (use --force to replace)");
    if (listed && listed.path !== rel) return errors.push(f.path + ": id " + data.id + " is already used by " + listed.path);
    data.review = { status: "draft", reviewer: "", date: "", notes: NOTE };
    writes.push({ path: rel, data });
    const entry = { path: rel, type, id: data.id, level: data.level };
    const at = index.files.findIndex(x => x.path === rel);
    if (at > -1) index.files[at] = entry; else index.files.push(entry);
  });
  return { writes, errors, index };
}

function main(argv) {
  const file = argv.find(a => !a.startsWith("--"));
  if (!file) { console.error("usage: node tools/import-content.js <reply.md> [--dry] [--force]"); return 2; }
  const dry = argv.includes("--dry"), force = argv.includes("--force");
  const idxPath = path.join(ROOT, "content/index.json");
  const files = parseReply(fs.readFileSync(file, "utf8"));
  if (!files.length) { console.error("No \"=== FILE: content/... ===\" blocks found."); return 1; }
  const r = prepare(files, { index: JSON.parse(fs.readFileSync(idxPath, "utf8")), force,
    exists: rel => fs.existsSync(path.join(ROOT, "content", rel)) });
  r.errors.forEach(e => console.log("SKIP " + e));
  r.writes.forEach(w => console.log((dry ? "WOULD WRITE " : "WRITE ") + "content/" + w.path));
  if (dry || !r.writes.length) return r.errors.length ? 1 : 0;
  r.writes.forEach(w => fs.writeFileSync(path.join(ROOT, "content", w.path), JSON.stringify(w.data, null, 2) + "\n"));
  fs.writeFileSync(idxPath, JSON.stringify(r.index, null, 2) + "\n");
  console.log("\nContent checks (tests/unit/content.js):");
  const res = require("child_process").spawnSync(process.execPath, [path.join(ROOT, "tests/unit/content.js")], { encoding: "utf8" });
  const out = (res.stdout || "") + (res.stderr || "");
  out.split("\n").filter(l => /^FAIL|^\s{5}|passed$/.test(l)).forEach(l => console.log(l));
  return res.status || (r.errors.length ? 1 : 0);
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { parseReply, prepare };
