"use strict";
delete process.env.EXAM_PG;
/* Blocking fetch for UrlFetchApp (server/gas/fetch-sync.js). The test server runs in its own thread: the caller's thread
   is blocked while it waits, exactly as Code.gs is during ssoLogin. */
const { Worker } = require("worker_threads");
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const SERVER = `
const http = require("http"); const { parentPort } = require("worker_threads");
const srv = http.createServer((req, res) => {
  let b = ""; req.on("data", c => b += c); req.on("end", () => {
    if (req.url === "/fail") { res.writeHead(500); return res.end("boom"); }
    if (req.url === "/hang") return; // never answers
    const j = JSON.parse(b || "{}");
    if (j.action === "ssoRedeem") {
      const ok = j.secret === "${"s".repeat(40)}" && j.code === "0123456789abcdef0123456789abcdef";
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify(ok ? { ok: true, v: 1, user: { sub: "4821937", email: "nida@example.com", name: "นิดา ทดสอบ", emailVerified: true }, issuedAt: 1 }
        : { ok: false, v: 1, error: "sso_code_invalid" }));
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ echo: j, ct: req.headers["content-type"], method: req.method, h: req.headers["x-test"] || null }));
  });
});
srv.listen(0, "127.0.0.1", () => parentPort.postMessage(srv.address().port));`;

let srv = null, base = "", F = null;

check("start a test server in another thread", async () => {
  srv = new Worker(SERVER, { eval: true });
  const port = await new Promise(r => srv.once("message", r));
  base = "http://127.0.0.1:" + port;
  F = require("../../server/gas/fetch-sync");
});

check("a JSON POST round-trips (Thai text too)", () => {
  const r = F.fetchSync(base + "/x", { method: "post", contentType: "application/json", payload: JSON.stringify({ a: "ไทย" }), headers: { "X-Test": "1" } });
  eq(r.code, 200);
  const j = JSON.parse(r.text);
  eq([j.echo.a, j.method, j.ct, j.h], ["ไทย", "POST", "application/json", "1"]);
});

check("a 500 answers code 500 with its text", () => {
  const r = F.fetchSync(base + "/fail", { method: "get" });
  eq([r.code, r.text], [500, "boom"]);
});

check("a server that never answers throws after the timeout", () => {
  const t0 = Date.now();
  let err = null;
  try { F.fetchSync(base + "/hang", { method: "post", payload: "{}", timeoutMs: 400 }); } catch (e) { err = e; }
  assert(err && /fetch timeout/.test(err.message), "throws fetch timeout");
  assert(Date.now() - t0 < 3000, "within a few seconds");
});

check("an unreachable host throws (Code.gs turns it into sso_unreachable)", () => {
  let err = null;
  try { F.fetchSync("http://127.0.0.1:1/", { method: "get", timeoutMs: 3000 }); } catch (e) { err = e; }
  assert(err && !/timeout/.test(err.message), "network error, not a timeout");
});

check("through Code.gs: ssoLogin redeems the code over the blocking fetch", () => {
  const s = world();
  s.g.props.MAIN_API_URL = "https://main.test/exec";
  s.g.props.SSO_SECRET_LEARN = "s".repeat(40);
  s.g.fetch = (url, o) => JSON.parse(F.fetchSync(url.replace("https://main.test", base), o).text);
  const r = s.call("ssoLogin", { code: "0123456789abcdef0123456789abcdef" });
  assert(r.ok, JSON.stringify(r));
  eq(s.g.ctx.table_("Accounts").get("nida@example.com").source, "main");
  eq(s.call("ssoLogin", { code: "f".repeat(32) }).error, "sso_code_invalid");
});

check("stop", async () => { if (srv) await srv.terminate(); });

run("exam-fetch-sync");
