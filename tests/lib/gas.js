/* Test front for apps-script/exam/Code.gs: runs it on the production runtime (server/gas/) with an in-memory store,
   Sheets-like parsing of typed values, a fixed clock (g.now / g.tick), recorded mails (g.mails) and counters the speed
   tests read (g.reads, g.writes, g.lock). load() returns {g, call, signIn}. */
"use strict";
const { createRuntime } = require("../../server/gas/runtime");

function load(opts) {
  opts = opts || {};
  const triggers = [];
  const writes = []; // every setValues: {sheet, r, c, nr, nc}
  const reads = []; // every getValues: {sheet}
  const lock = { held: false, taken: 0, nested: 0 }; // script lock: taken = acquisitions, nested = waitLock while already held
  let clock = null;
  const nowMs = () => (clock === null ? Date.now() : clock);
  const mails = [];
  const g = {};

  const rt = createRuntime({
    clock: nowMs, owner: opts.owner || "owner@example.com", parse: !opts.noParse, triggers,
    mail: m => mails.push(m), quota: () => 1500 - mails.length,
    fetchSync: (url, o) => {
      if (!g.fetch) throw new Error("no network in tests");
      const r = g.fetch(url, o);
      return { code: 200, text: typeof r === "string" ? r : JSON.stringify(r) };
    },
    hooks: { read: sheet => reads.push({ sheet }), write: w => writes.push(w) },
    lock: {
      waitLock() { if (lock.held) lock.nested++; lock.held = true; lock.taken++; },
      tryLock() { this.waitLock(); return true; },
      hasLock: () => lock.held,
      releaseLock() { lock.held = false; }
    }
  });
  Object.assign(rt.store.props, opts.props || {});
  const { ctx, store } = rt;

  Object.assign(g, {
    ctx, rt, mails, props: store.props, cache: rt.cache, drive: store.drive, triggers, writes, reads, lock,
    sheets: store.sheets,
    now(ms) { clock = ms; },
    tick(ms) { clock = nowMs() + ms; },
    sheet: n => rt.ss.getSheetByName(n),
    lastCode() { const m = mails[mails.length - 1]; const x = m && /(\d{6})/.exec(m.subject + " " + (m.body || "")); return x && x[1]; }
  });
  const call = (action, payload, token) => JSON.parse(rt.doPost(JSON.stringify({ action, payload, token })));
  /* Signs an email in (it must be staff or an admin) and moves the clock past the 60 s code pause. */
  function signIn(email) {
    const r = call("requestCode", { email });
    if (!r.ok) throw new Error("requestCode: " + r.error);
    const v = call("verifyCode", { email, code: g.lastCode() });
    if (!v.ok) throw new Error("verifyCode: " + v.error);
    g.tick(61000);
    return v.data.token;
  }
  return { g, call, signIn };
}
module.exports = { load };
