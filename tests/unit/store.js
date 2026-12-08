"use strict";
const { check, assert, eq, run } = require("../lib/harness");
const { createStore, APP_ID } = require("../../js/store.js");

function fakeStorage(opts = {}) {
  const m = new Map();
  let writes = 0;
  return {
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] ?? null; },
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { if (opts.block) throw new Error("blocked"); if (opts.failAfter && ++writes > opts.failAfter) throw new Error("QuotaExceeded"); m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    _map: m
  };
}

check("get/set/update/remove with JSON values and the tl. prefix", () => {
  const ls = fakeStorage(); const s = createStore(ls, () => 1000);
  eq(s.persistent, true);
  eq(s.get("x", 5), 5);
  s.set("srs", { a: { interval: 3 } });
  eq(ls.getItem("tl.srs"), '{"a":{"interval":3}}');
  s.update("srs", v => { v.b = { interval: 30 }; return v; }, {});
  eq(Object.keys(s.get("srs")), ["a", "b"]);
  eq(s.keys(), ["srs"]);
  eq(s.changedAt("srs"), 1000);
  s.remove("srs");
  eq(s.get("srs", null), null);
  eq(s.keys(), []);
});
check("returned values are copies (no accidental shared state)", () => {
  const s = createStore(fakeStorage());
  s.set("lessons", { a: 1 });
  const v = s.get("lessons"); v.a = 2;
  eq(s.get("lessons").a, 1);
});
check("rejects bad key names", () => {
  const s = createStore(fakeStorage());
  let threw = false; try { s.set("__proto__", 1); } catch (e) { threw = true; }
  assert(threw);
});
check("blocked storage: works in memory, persistent = false", () => {
  const s = createStore(fakeStorage({ block: true }));
  eq(s.persistent, false);
  s.set("theme", "dark");
  eq(s.get("theme"), "dark");
});
check("no storage at all (null backend)", () => {
  const s = createStore(null);
  eq(s.persistent, false);
  s.set("a", 1); eq(s.get("a"), 1);
});
check("storage full mid-visit: keeps data in memory and reports it", () => {
  const ls = fakeStorage({ failAfter: 4 });
  const s = createStore(ls);
  const events = []; s.onChange(e => events.push(e.type));
  s.set("a", 1);                 /* 2 writes (value + meta) after the 1 probe write */
  s.set("b", 2);                 /* fails here */
  s.set("c", 3);
  eq(s.persistent, false);
  eq([s.get("a"), s.get("b"), s.get("c")], [1, 2, 3]);
  assert(events.includes("storage-failed"));
});
check("export → import round trip (other device)", () => {
  const a = createStore(fakeStorage(), () => 42);
  a.set("days", ["2026-11-30", "2026-12-01"]); a.set("track", "shop");
  const file = JSON.parse(JSON.stringify(a.exportData()));
  eq(file.app, APP_ID); eq(file.schema, 1); eq(Object.keys(file.data).sort(), ["days", "track"]);
  const b = createStore(fakeStorage(), () => 99);
  b.set("old", true);
  eq(b.importData(file), { ok: true });
  eq(b.keys(), ["days", "track"]);
  eq(b.get("track"), "shop");
  eq(b.changedAt("days"), 42, "keeps original change times for later sync");
});
check("validate refuses other files and changes nothing", () => {
  const s = createStore(fakeStorage()); s.set("track", "office");
  for (const bad of [null, "x", {}, { app: "other", schema: 1, data: {} }, { app: APP_ID, data: {} },
    { app: APP_ID, schema: 1, data: [] }, { app: APP_ID, schema: 1, data: { "bad key": 1 } }]) {
    eq(s.importData(bad).ok, false);
  }
  eq(s.importData({ app: APP_ID, schema: 99, data: {} }).error, "newer");
  eq(s.get("track"), "office");
});
check("clear removes everything incl. meta", () => {
  const ls = fakeStorage(); const s = createStore(ls);
  s.set("a", 1); s.set("b", 2); s.clear();
  eq(s.keys(), []); eq(ls._map.size, 0);
});


check("exam keys stay out of backups and survive restore and reset", () => {
  const ls = fakeStorage(); const s = createStore(ls, () => 1000);
  s.set("srs", { a: 1 });
  s.set("examDraft", { A1: { q1: "a" } });
  s.set("staffToken", "tok");
  const out = s.exportData();
  eq(Object.keys(out.data), ["srs"]);
  assert(!("examDraft" in out.meta) && !("staffToken" in out.meta), "no meta for private keys");
  eq(s.importData({ app: APP_ID, schema: 1, data: { days: ["2026-12-01"], examDraft: { X: 1 } } }).ok, true);
  eq(s.get("examDraft"), { A1: { q1: "a" } }, "existing draft kept, backup's ignored");
  eq(s.get("staffToken"), "tok");
  eq(s.get("days"), ["2026-12-01"]);
  s.clear();
  eq(s.get("examDraft"), { A1: { q1: "a" } }, "reset of learning data keeps the exam draft");
  eq(s.keys().sort(), ["examDraft", "staffToken"]);
});

run("unit/store").then(f => process.exit(f ? 1 : 0));
