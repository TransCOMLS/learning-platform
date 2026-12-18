/* UrlFetchApp.fetch is synchronous in Apps Script; Code.gs calls it in the middle of a request (ssoLogin). Here one worker
   thread does the fetch and this thread waits on a SharedArrayBuffer with Atomics.wait, so Code.gs runs unchanged.
   The whole server waits while it runs, as Apps Script's lock did — keep it to short server-to-server calls. */
"use strict";
const path = require("path");
const { Worker } = require("worker_threads");

const MAX_BYTES = 4 * 1024 * 1024;
let worker = null;

function getWorker() {
  if (!worker) {
    worker = new Worker(path.join(__dirname, "fetch-worker.js"));
    worker.unref();
    worker.on("error", () => { worker = null; });
    worker.on("exit", () => { worker = null; });
  }
  return worker;
}

/* opts as UrlFetchApp: {method, contentType, payload, headers, timeoutMs = 30000} → {code, text}. Throws on network error or timeout. */
function fetchSync(url, opts) {
  const o = opts || {};
  const timeoutMs = o.timeoutMs || 30000;
  const headers = Object.assign({}, o.headers || {});
  if (o.contentType) headers["Content-Type"] = o.contentType;
  const method = String(o.method || "get").toUpperCase();
  const init = { method, headers };
  if (o.payload != null && method !== "GET") init.body = typeof o.payload === "string" ? o.payload : JSON.stringify(o.payload);
  const sab = new SharedArrayBuffer(16 + MAX_BYTES); // a fresh buffer per call: a late answer to a timed-out call writes nowhere that matters
  const ctrl = new Int32Array(sab, 0, 4);
  getWorker().postMessage({ url: String(url), init, sab, timeoutMs });
  const w = Atomics.wait(ctrl, 0, 0, timeoutMs + 2000);
  if (w === "timed-out") throw new Error("fetch timeout");
  const text = Buffer.from(new Uint8Array(sab, 16, Atomics.load(ctrl, 2))).toString("utf8");
  if (Atomics.load(ctrl, 0) === 2) throw new Error(/TimeoutError|AbortError/.test(text) ? "fetch timeout" : "fetch failed: " + text);
  return { code: Atomics.load(ctrl, 1), text };
}

module.exports = { fetchSync, MAX_BYTES };
