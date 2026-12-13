/* exam-api.js — talks to the exam Web App (apps-script/exam/Code.gs). Loaded only on #exam and #staff.
   ExamApi.call(action, payload) → Promise<data>; it rejects with an Error whose .code is the server's error
   code, "offline" (no connection, or no answer in 25 s) or "not_setup" (APP_CONFIG.examApi is empty).
   ExamApi.call(action, payload, {timeout: ms}) waits longer (big saves) and rejects with "slow" when even that runs out:
   the server may still be working, so the page says so instead of "cannot connect" (owner 2026-12-13). */
(function () {
  "use strict";
  var CFG = window.APP_CONFIG || {};
  var Store = window.Store;
  var TIMEOUT = 25000;

  function fail(code, extra) {
    var e = new Error(code);
    e.code = code;
    if (extra) Object.keys(extra).forEach(function (k) { e[k] = extra[k]; });
    return e;
  }
  function staffToken() { return Store.get("staffToken", null); }
  function setStaffToken(t) { if (t) Store.set("staffToken", t); else Store.remove("staffToken"); }

  function call(action, payload, opts) {
    opts = opts || {};
    var url = CFG.examApi;
    if (!url) return Promise.reject(fail("not_setup"));
    if (navigator.onLine === false) return Promise.reject(fail("offline"));
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = null;
    var body = JSON.stringify({ action: action, payload: payload || {}, token: staffToken() || undefined });
    /* text/plain keeps it a "simple" request, so the browser sends no CORS pre-flight Apps Script cannot answer */
    var req = fetch(url, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: body,
      signal: ctrl ? ctrl.signal : undefined, redirect: "follow", credentials: "omit" });
    var timeout = new Promise(function (_, reject) {
      // reject first: an aborted fetch rejects at once too, and its error must not win the race
      timer = setTimeout(function () { reject(fail(opts.timeout ? "slow" : "offline")); if (ctrl) ctrl.abort(); }, opts.timeout || TIMEOUT);
    });
    return Promise.race([req, timeout])
      .then(function (r) { return r.json(); }, function (e) { throw e && e.code ? e : fail("offline"); })
      .then(function (j) {
        clearTimeout(timer);
        if (!j || typeof j !== "object") throw fail("server");
        if (!j.ok) throw fail(String(j.error || "server"), { detail: j.detail || null, ref: j.ref || null });
        return j.data;
      }, function (e) { clearTimeout(timer); throw e && e.code ? e : fail("server"); });
  }

  window.ExamApi = { call: call, staffToken: staffToken, setStaffToken: setStaffToken, ready: function () { return !!CFG.examApi; } };
})();
