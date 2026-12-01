/* Runs every suite: node tests/run.js  (or: node tests/run.js unit | e2e | <file name part>) */
"use strict";
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const filter = process.argv[2] || "";
const files = ["unit", "e2e"].flatMap(dir => fs.readdirSync(path.join(__dirname, dir)).filter(f => f.endsWith(".js")).map(f => path.join(dir, f)))
  .filter(f => !filter || f.includes(filter));
let failed = 0, passes = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { encoding: "utf8", timeout: 600000 });
  const out = (r.stdout || "") + (r.stderr || "");
  process.stdout.write(out);
  passes += (out.match(/^PASS /gm) || []).length;
  if (r.status !== 0) { failed++; console.log(`!! suite ${f} exited with ${r.status}`); }
}
console.log(`\n${files.length} suites, ${passes} checks passed, ${failed} suite(s) failed`);
process.exit(failed ? 1 : 0);
