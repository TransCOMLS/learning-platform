/* Thread for server/gas/fetch-sync.js: does the fetch and writes the answer into the caller's SharedArrayBuffer.
   ctrl (Int32Array over the first 16 bytes): [0] state 0 waiting · 1 done · 2 error, [1] HTTP status, [2] byte length. Data from byte 16. */
"use strict";
const { parentPort } = require("worker_threads");

parentPort.on("message", async ({ url, init, sab, timeoutMs }) => {
  const ctrl = new Int32Array(sab, 0, 4);
  const data = new Uint8Array(sab, 16);
  let state = 1, status = 0, bytes = new Uint8Array(0);
  try {
    const r = await fetch(url, Object.assign({}, init, { signal: AbortSignal.timeout(timeoutMs) }));
    status = r.status;
    bytes = new Uint8Array(await r.arrayBuffer());
    if (bytes.length > data.length) { state = 2; bytes = new TextEncoder().encode("answer too big"); }
  } catch (e) {
    state = 2;
    bytes = new TextEncoder().encode(String(e && (e.cause && e.cause.code || e.name) || "error").slice(0, 200));
  }
  data.set(bytes.subarray(0, data.length));
  Atomics.store(ctrl, 1, status);
  Atomics.store(ctrl, 2, Math.min(bytes.length, data.length));
  Atomics.store(ctrl, 0, state);
  Atomics.notify(ctrl, 0);
});
