/* The Railway image (server/Dockerfile, built from the repo root): lay out the files exactly as its COPY lines and the root
   .dockerignore say, then load the runtime there — Code.gs must be found where server/gas/runtime.js looks for it. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path");
const { spawnSync } = require("child_process");
const { check, assert, eq, run } = require("../lib/harness");

const ROOT = path.join(__dirname, "../..");
const DOCKERFILE = path.join(ROOT, "server/Dockerfile");
const read = p => fs.readFileSync(path.join(ROOT, p), "utf8");

/* .dockerignore with "*" first, then "!path" lines = only those paths are sent; later plain lines drop parts again */
function sent(rel) {
  let keep = true;
  for (const raw of read(".dockerignore").split("\n")) {
    const line = raw.trim();
    if (!line || line[0] === "#") continue;
    const neg = line[0] === "!", pat = (neg ? line.slice(1) : line).replace(/\/$/, "");
    const hit = pat === "*" || rel === pat || rel.startsWith(pat + "/");
    if (hit) keep = neg;
  }
  return keep;
}

check("Dockerfile: Node 22+, production install, starts node index.js in server/", () => {
  const d = read("server/Dockerfile");
  const from = /^FROM\s+node:(\d+)/m.exec(d);
  assert(from && Number(from[1]) >= 22, "node 22+ base image");
  assert(/npm ci --omit=dev/.test(d), "production install from the lockfile");
  assert(/^WORKDIR\s+\/app\/server\s*$/m.test(d), "runs inside /app/server");
  assert(/^CMD\s+\["node",\s*"index\.js"\]\s*$/m.test(d), "CMD node index.js");
});

check("the image's files load the runtime: Code.gs is where runtime.js looks for it", () => {
  const d = read("server/Dockerfile");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "exam-image-"));
  try {
    const copies = [...d.matchAll(/^COPY\s+(\S+)\s+(\S+)\s*$/gm)].map(m => [m[1], m[2]]);
    assert(copies.length >= 2, "COPY lines");
    for (const [src, dst] of copies) {
      assert(sent(src), src + " is left out by .dockerignore");
      const to = path.join(tmp, dst.replace(/^\/app\//, ""));
      fs.cpSync(path.join(ROOT, src), to.endsWith("/") ? path.join(to, path.basename(src)) : to,
        { recursive: true, filter: f => !/node_modules/.test(path.relative(ROOT, f)) });
    }
    fs.symlinkSync(path.join(ROOT, "server/node_modules"), path.join(tmp, "server/node_modules"));
    const r = spawnSync(process.execPath, ["-e",
      "const rt = require('./gas/runtime').createRuntime({}); process.stdout.write(String(typeof rt.ctx.doPost))"],
      { cwd: path.join(tmp, "server"), encoding: "utf8" });
    eq(r.stdout, "function", "runtime loads Code.gs inside the image layout (" + (r.stderr || "").split("\n")[0] + ")");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

check(".dockerignore sends only the server and the exam Code.gs (not the site, content or tests)", () => {
  assert(sent("server/index.js") && sent("apps-script/exam/Code.gs"), "server + Code.gs sent");
  for (const p of ["index.html", "content/index.json", "tests/run.js", "server/node_modules", "apps-script/exam/README.md", ".git"])
    assert(!sent(p), p + " should not be sent");
});

run("exam-deploy");
