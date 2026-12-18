/* The exam API over HTTP. One runtime (server/gas/runtime.js) over the store read from PostgreSQL; requests go through a FIFO
   queue one at a time (this also replaces LockService), each one saved before it is answered (server/request.js).
   Routes: POST / and /exec = Code.gs doPost · GET / = doGet text · GET /health · GET /files/<id> = shared question pictures · OPTIONS = CORS. */
"use strict";
const http = require("http");
const { createRuntime } = require("./gas/runtime");
const { openStore, takeGeneration } = require("./store-pg");
const { handle, commit } = require("./request");

const DEFAULT_ORIGINS = "https://learn.prathaitranslation.com";

/* Script Properties that come from Railway Variables instead of the database: EXAM_PROP_<NAME> → <NAME>; FILE_URL_BASE too. */
function secretPropsOf(env) {
  const out = {};
  for (const k of Object.keys(env)) if (k.startsWith("EXAM_PROP_") && env[k] !== "") out[k.slice(10)] = env[k];
  if (env.FILE_URL_BASE) out.FILE_URL_BASE = env.FILE_URL_BASE;
  return out;
}

/* Code.gs makes a new SALT / CODE_PEPPER when one is missing. On data moved from the Sheet that would silently break every
   session, invite code and password, so the server will not start until both come from Railway (EXAM_PROP_*). */
function refuseWithoutSecrets(store, secret) {
  const rows = n => (store.sheets[n] ? Math.max(0, store.sheets[n].data.length - 1) : 0);
  if (!rows("_sessions") && !rows("_passwords") && !rows("Candidates")) return;
  const missing = ["SALT", "CODE_PEPPER"].filter(k => !secret[k]); // never from the database (services.js isSecretProp)
  if (missing.length) throw new Error(missing.join(" and ") + " not set: copy them from the live Script Properties into the Railway variables "
    + missing.map(k => "EXAM_PROP_" + k).join(", ") + " (new values would break every sign-in, code and password)");
}

/* /health mail part: no secrets, only whether mail can leave. */
const mailHealth = s => ({ ok: !!s.configured && !s.grantError, configured: !!s.configured, grantError: !!s.grantError, lastError: s.lastError || "" });

function createQueue() {
  let tail = Promise.resolve(), waiting = 0;
  return {
    run(fn) {
      waiting++;
      const p = tail.then(fn).finally(() => { waiting--; });
      tail = p.catch(() => {});
      return p;
    },
    get length() { return waiting; },
    idle: () => tail
  };
}

/* o: {pool, env, mail?(m), quota?(), fetchSync?, log?, clock?, onBroken?(), onSaved?()} */
async function createApp(o) {
  const env = o.env || {};
  const log = o.log || console;
  const maxBody = Number(env.MAX_BODY) || 16 * 1024 * 1024;
  const origins = new Set(String(env.ALLOWED_ORIGINS || DEFAULT_ORIGINS).split(",").map(s => s.trim()).filter(Boolean));
  const gen = await takeGeneration(o.pool); // before loading: from here on an older process's saves are refused
  const store = await openStore(o.pool);
  Object.defineProperty(store, "gen", { value: gen });
  refuseWithoutSecrets(store, secretPropsOf(env));
  const runtime = createRuntime({
    store, owner: env.OWNER_EMAIL || "owner@example.com", parse: false, clock: o.clock,
    mail: o.mail || (() => {}), quota: o.quota || (() => 2000), fetchSync: o.fetchSync,
    secretProps: secretPropsOf(env), serviceUrl: env.PUBLIC_URL
  });
  const queue = createQueue();

  /* Runs fn(runtime) in the queue and saves what it changed (timed jobs use this). */
  const job = fn => queue.run(async () => {
    let r, err = null;
    try { r = fn(runtime); } catch (e) { err = e; }
    const saved = await commit(runtime, o.pool, log);
    if (runtime.broken && o.onBroken) o.onBroken();
    if (err) throw err;
    if (!saved) throw new Error("save failed");
    return r;
  });

  /* Timed jobs (schedule.js): nothing to do on a database that has no tables yet (before the import) — running Code.gs there
     would make tables and properties and the import would then refuse the database. */
  const timed = fn => (Object.keys(runtime.store.sheets).length ? job(fn) : Promise.resolve("skipped"));

  function cors(req, res) {
    const origin = req.headers.origin;
    if (origin && origins.has(origin)) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  }
  const sendJson = (res, s) => { res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" }); res.end(s); };

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const parts = []; let size = 0, over = false;
      req.on("data", c => { size += c.length; if (size > maxBody) { over = true; parts.length = 0; } else parts.push(c); }); // keep reading, so the answer arrives
      req.on("end", () => resolve(over ? null : Buffer.concat(parts).toString("utf8")));
      req.on("error", reject);
    });
  }

  const server = http.createServer(async (req, res) => {
    try {
      cors(req, res);
      const url = new URL(req.url, "http://x");
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" });
        return res.end();
      }
      if (req.method === "POST" && (url.pathname === "/" || url.pathname === "/exec")) {
        const body = await readBody(req);
        if (body === null) return sendJson(res, JSON.stringify({ ok: false, error: "too_big" }));
        const out = await queue.run(() => handle(runtime, o.pool, body, log));
        if (runtime.broken && o.onBroken) o.onBroken();
        if (o.onSaved) o.onSaved(); // e.g. wake the mailer: a code mail should leave at once
        return sendJson(res, out);
      }
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/exec")) {
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end(runtime.doGet());
      }
      if (req.method === "GET" && url.pathname === "/health") {
        let db = true;
        try { await o.pool.query("select 1"); } catch (e) { db = false; }
        const mail = o.mailStatus ? mailHealth(o.mailStatus()) : undefined;
        // Railway's healthcheck reads only the status code (always 200); ok is for people and monitors
        return sendJson(res, JSON.stringify({ ok: db && !runtime.broken && !(mail && mail.grantError), db, queue: queue.length, mail }));
      }
      const m = /^\/files\/([A-Za-z0-9_-]{1,64})$/.exec(url.pathname);
      if (req.method === "GET" && m) {
        const f = runtime.store.drive.files.find(x => x.id === m[1]);
        if (!f || f.trashed || f.sharing !== "anyone" || f.bytes == null) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("not found"); }
        const buf = Buffer.from(Array.from(f.bytes, x => x & 255));
        res.writeHead(200, { "Content-Type": f.type || "application/octet-stream", "Content-Length": buf.length,
          "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" });
        return res.end(buf);
      }
      res.writeHead(404, { "Content-Type": "text/plain" }); res.end("not found");
    } catch (e) {
      log.error("request failed", e && e.message);
      if (!res.headersSent) sendJson(res, JSON.stringify({ ok: false, error: "server" })); else res.end();
    }
  });
  server.requestTimeout = 300000; // big uploads on slow phones

  return {
    server, runtime, queue, job, timed,
    async stop() { await new Promise(r => server.close(() => r())); await queue.idle(); }
  };
}

module.exports = { createApp, secretPropsOf, createQueue };
