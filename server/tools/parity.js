/* After the import: asks the old Apps Script Web App and the new Railway server the same read-only questions and prints every
   difference. Expect "0 differences" before switching js/config.js examApi over.
   The staff token is typed when asked (or given as --token) and never written anywhere.

   node tools/parity.js --old <Apps Script /exec URL> --new <https://learn-api…> [--token <staff token>] [--course <id>] [--exam <id>] */
"use strict";

/* Pure: every place two JSON values differ → [{path, a, b}]. */
function diff(a, b, path, out) {
  out = out || [];
  path = path || "";
  const at = k => (path ? path + "." + k : String(k));
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    const keys = Array.isArray(a) ? Array.from({ length: Math.max(a.length, b.length) }, (_, i) => i)
      : Array.from(new Set(Object.keys(a).concat(Object.keys(b))));
    for (const k of keys) {
      if (!(k in a) || !(k in b)) out.push({ path: at(k), a: a[k], b: b[k] });
      else diff(a[k], b[k], at(k), out);
    }
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path, a, b });
  return out;
}

async function ask(url, action, payload, token) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, payload, token }), redirect: "follow", signal: AbortSignal.timeout(60000) });
  return JSON.parse(await r.text());
}

async function main(a) {
  const qs = [["whoami", {}], ["courses", {}]];
  const courses = (await ask(a.old, "courses", {}, a.token)).data || [];
  const list = Array.isArray(courses) ? courses : courses.courses || [];
  for (const c of a.course ? [{ id: a.course }] : list) {
    qs.push(["course", { id: c.id }], ["candidates", { courseId: c.id }], ["certList", { courseId: c.id }]);
  }
  if (a.exam) qs.push(["exam", { id: a.exam }], ["report", { examId: a.exam }]);
  let total = 0;
  for (const [action, payload] of qs) {
    const [x, y] = await Promise.all([ask(a.old, action, payload, a.token), ask(a.new, action, payload, a.token)]);
    const d = diff(x, y);
    total += d.length;
    console.log((d.length ? "DIFF " : "same ") + action + " " + JSON.stringify(payload) + (d.length ? " — " + d.length : ""));
    for (const e of d.slice(0, 10)) console.log("     " + e.path + ": " + JSON.stringify(e.a) + " → " + JSON.stringify(e.b));
  }
  console.log(total + " differences");
  return total;
}

if (require.main === module) {
  (async () => {
    const a = {};
    const v = process.argv.slice(2);
    for (let i = 0; i < v.length; i += 2) a[v[i].replace(/^--/, "")] = v[i + 1];
    if (!a.old || !a.new) throw new Error("usage: node tools/parity.js --old <url> --new <url> [--token <staff token>] [--course <id>] [--exam <id>]");
    if (!a.token) {
      const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });
      a.token = await new Promise(r => rl.question("staff token (from the browser's tl.staffToken): ", t => { rl.close(); r(t.trim()); }));
    }
    process.exit((await main(a)) ? 2 : 0);
  })().catch(e => { console.error(e.message); process.exit(1); });
}

module.exports = { diff };
