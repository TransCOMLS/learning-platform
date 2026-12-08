/* store.js — the ONE place that reads and writes learner data.
   - Values are JSON; keys are short names ("theme", "srs", "lessons", …) saved as "tl.<key>".
   - Every write records when the key changed (meta), so a sync adapter added later can merge
     two devices by newest change without touching the features.
   - If localStorage is blocked or full, data is kept in memory for this visit (Store.persistent = false).
   - Backup: Store.exportData() → plain object for a .json file; Store.importData(obj) replaces everything.
   Works in the browser (window.Store) and in Node tests (module.exports.createStore). */
(function (root) {
  "use strict";

  var APP_ID = "transcom-learn";
  var SCHEMA = 1;
  var PREFIX = "tl.";
  var META = "_meta";
  var KEY_RE = /^[a-z][a-zA-Z0-9._-]{0,63}$/;
  /* exam data on this device: never in a backup file, kept when learning data is restored or reset */
  var PRIVATE_KEYS = ["examDraft", "staffToken"];
  function isPrivate(k) { return PRIVATE_KEYS.indexOf(k) !== -1; }

  function createStore(backend, now) {
    now = now || function () { return Date.now(); };
    var mem = {};
    var ls = null;
    if (backend) {
      try {
        backend.setItem(PREFIX + "__test", "1");
        backend.removeItem(PREFIX + "__test");
        ls = backend;
      } catch (e) { ls = null; }
    }
    var listeners = [];

    function rawRead(k) {
      if (ls) {
        try {
          var s = ls.getItem(PREFIX + k);
          if (s !== null && s !== undefined) return JSON.parse(s);
          return undefined;
        } catch (e) { /* fall through to memory */ }
      }
      return Object.prototype.hasOwnProperty.call(mem, k) ? clone(mem[k]) : undefined;
    }
    function rawWrite(k, v) {
      mem[k] = clone(v);
      if (ls) {
        try { ls.setItem(PREFIX + k, JSON.stringify(v)); return true; }
        catch (e) { goMemory(); }
      }
      return false;
    }
    function rawRemove(k) {
      delete mem[k];
      if (ls) { try { ls.removeItem(PREFIX + k); } catch (e) { /* ignore */ } }
    }
    /* storage failed mid-visit (quota, private mode): copy what we have into memory and carry on */
    function goMemory() {
      if (!ls) return;
      try { listKeys(ls).forEach(function (k) { if (!(k in mem)) mem[k] = rawRead(k); }); } catch (e) { /* ignore */ }
      ls = null;
      api.persistent = false;
      emit({ type: "storage-failed" });
    }
    function listKeys(src) {
      var out = [];
      for (var i = 0; i < src.length; i++) {
        var name = src.key(i);
        if (name && name.indexOf(PREFIX) === 0 && name !== PREFIX + "__test") out.push(name.slice(PREFIX.length));
      }
      return out;
    }
    function keys() {
      var set = {};
      Object.keys(mem).forEach(function (k) { set[k] = 1; });
      if (ls) { try { listKeys(ls).forEach(function (k) { set[k] = 1; }); } catch (e) { /* ignore */ } }
      return Object.keys(set).filter(function (k) { return k !== META; }).sort();
    }
    function meta() { return rawRead(META) || {}; }
    function touch(k, removed) {
      var m = meta();
      if (removed) delete m[k]; else m[k] = now();
      rawWrite(META, m);
    }
    function emit(ev) { listeners.forEach(function (fn) { try { fn(ev); } catch (e) { /* ignore */ } }); }

    var api = {
      APP_ID: APP_ID,
      SCHEMA: SCHEMA,
      persistent: !!ls,

      get: function (k, fallback) {
        var v = rawRead(k);
        return v === undefined ? fallback : v;
      },
      set: function (k, v) {
        if (!KEY_RE.test(k)) throw new Error("bad key " + k);
        rawWrite(k, v);
        touch(k);
        emit({ type: "set", key: k });
        return v;
      },
      /* read-modify-write: fn gets a copy of the current value (or fallback) and returns the new one */
      update: function (k, fn, fallback) {
        var cur = api.get(k, fallback === undefined ? undefined : clone(fallback));
        return api.set(k, fn(cur));
      },
      remove: function (k) { rawRemove(k); touch(k, true); emit({ type: "remove", key: k }); },
      keys: keys,
      changedAt: function (k) { return meta()[k] || 0; },
      clear: function () {
        keys().forEach(function (k) { if (!isPrivate(k)) rawRemove(k); });
        rawRemove(META);
        emit({ type: "clear" });
      },
      onChange: function (fn) { listeners.push(fn); },

      exportData: function () {
        var data = {}, m = {}, all = meta();
        keys().forEach(function (k) { if (!isPrivate(k)) data[k] = rawRead(k); });
        Object.keys(all).forEach(function (k) { if (!isPrivate(k)) m[k] = all[k]; });
        return { app: APP_ID, schema: SCHEMA, exportedAt: new Date(now()).toISOString(), data: data, meta: m };
      },
      /* returns { ok: true } or { ok: false, error: "invalid" | "newer" } — nothing is changed unless ok */
      validate: function (obj) {
        if (!obj || typeof obj !== "object" || obj.app !== APP_ID) return { ok: false, error: "invalid" };
        if (typeof obj.schema !== "number" || obj.schema < 1) return { ok: false, error: "invalid" };
        if (obj.schema > SCHEMA) return { ok: false, error: "newer" };
        if (!obj.data || typeof obj.data !== "object" || Array.isArray(obj.data)) return { ok: false, error: "invalid" };
        var bad = Object.keys(obj.data).some(function (k) { return !KEY_RE.test(k); });
        if (bad) return { ok: false, error: "invalid" };
        return { ok: true };
      },
      importData: function (obj) {
        var check = api.validate(obj);
        if (!check.ok) return check;
        api.clear();
        var m = {};
        var srcMeta = obj.meta && typeof obj.meta === "object" ? obj.meta : {};
        Object.keys(obj.data).forEach(function (k) {
          if (isPrivate(k)) return;
          rawWrite(k, obj.data[k]);
          m[k] = typeof srcMeta[k] === "number" ? srcMeta[k] : now();
        });
        rawWrite(META, m);
        emit({ type: "import" });
        return { ok: true };
      }
    };
    return api;
  }

  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { createStore: createStore, PRIVATE_KEYS: PRIVATE_KEYS, APP_ID: APP_ID, SCHEMA: SCHEMA, PREFIX: PREFIX };
  } else {
    var backend = null;
    try { backend = root.localStorage; } catch (e) { backend = null; }
    root.Store = createStore(backend);
  }
})(typeof window !== "undefined" ? window : this);
