/* Sets a new release version everywhere it must match: index.html (?v=), js/app.js and sw.js (VERSION).
   Usage: node tools/bump-version.js            → today's date + next letter (e.g. 20261201b)
          node tools/bump-version.js 20261205a  → that exact version */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const files = { html: path.join(ROOT, "index.html"), app: path.join(ROOT, "js/app.js"), sw: path.join(ROOT, "sw.js") };

function current() { return /var VERSION = "(\d{8}[a-z])"/.exec(fs.readFileSync(files.sw, "utf8"))[1]; }
function next(cur, today) {
  if (cur.slice(0, 8) === today) {
    const letter = cur[8];
    if (letter === "z") throw new Error("already at z today — pass a version by hand");
    return today + String.fromCharCode(letter.charCodeAt(0) + 1);
  }
  return today + "a";
}
function apply(v) {
  if (!/^\d{8}[a-z]$/.test(v)) throw new Error("version must look like 20261201a");
  let html = fs.readFileSync(files.html, "utf8").replace(/\?v=\d{8}[a-z]/g, "?v=" + v);
  fs.writeFileSync(files.html, html);
  for (const f of [files.app, files.sw]) {
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/var VERSION = "\d{8}[a-z]"/, 'var VERSION = "' + v + '"'));
  }
  return v;
}
if (require.main === module) {
  const d = new Date();
  const today = d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
  const v = apply(process.argv[2] || next(current(), today));
  console.log("version → " + v);
}
module.exports = { next, current };
