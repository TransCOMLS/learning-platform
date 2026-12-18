/* Test front for apps-script/exam/Code.gs: runs it on the production runtime (server/gas/) with an in-memory store,
   Sheets-like parsing of typed values, a fixed clock (g.now / g.tick), recorded mails (g.mails) and counters the speed
   tests read (g.reads, g.writes, g.lock). load() returns {g, call, signIn}.
   EXAM_PG=1 (round-trip mode): values are kept as written (the server's setting, no Sheets parsing), and after every check each
   world made in it is saved to a throwaway PostgreSQL and loaded back; the two stores must be equal (tests/lib/pg.js). */
"use strict";
const { createRuntime } = require("../../server/gas/runtime");
const PG_MODE = process.env.EXAM_PG === "1";
const worlds = [];
if (PG_MODE) {
  const { afterEach, afterAll } = require("./harness");
  const { startPg, freshDb } = require("./pg");
  const { openStore, saveJournal, snapshot } = require("../../server/store-pg");
  let pg = null;
  afterEach(async () => {
    const list = worlds.splice(0);
    if (!list.length) return;
    if (!pg) { pg = await startPg(); if (!pg) throw new Error("EXAM_PG=1 but no PostgreSQL"); }
    for (const rt of list) {
      const db = await freshDb(pg);
      try {
        await openStore(db.pool);
        await saveJournal(db.pool, rt.journal.take());
        const a = JSON.stringify(snapshot(await openStore(db.pool))), b = JSON.stringify(snapshot(rt.store));
        if (a !== b) {
          let i = 0; while (a[i] === b[i]) i++;
          throw new Error("PostgreSQL round trip differs near: memory …" + b.slice(Math.max(0, i - 80), i + 80) + "… db …" + a.slice(Math.max(0, i - 80), i + 80));
        }
      } finally { await db.drop(); }
    }
  });
  afterAll(async () => { if (pg) await pg.stop(); });
}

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

  /* Tests set Script Properties straight on g.props; in round-trip mode those changes go on the journal too, as setProperty's do. */
  let rtRef = null;
  const props = PG_MODE ? new Proxy({}, {
    set(t, k, v) { t[k] = v; if (rtRef) rtRef.journal.push({ t: "prop", k, v: String(v) }); return true; },
    deleteProperty(t, k) { delete t[k]; if (rtRef) rtRef.journal.push({ t: "prop", k, v: null }); return true; }
  }) : {};
  const store = { sheets: {}, props, drive: { folders: {}, files: [], seq: 0, blockSharing: false } };
  const rt = createRuntime({
    store,
    clock: nowMs, owner: opts.owner || "owner@example.com", parse: !opts.noParse && !PG_MODE, triggers,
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
  rtRef = rt;
  Object.assign(rt.store.props, opts.props || {});
  if (PG_MODE) worlds.push(rt);
  const { ctx } = rt;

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
