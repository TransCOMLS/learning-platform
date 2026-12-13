"use strict";
/* exam-api.js: a call given a longer wait rejects with "slow" (the server may still be saving), not "offline". */
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { check, eq, run } = require("../lib/harness");

function api(fetchImpl) {
  const win = { APP_CONFIG: { examApi: "https://example.invalid/exec" }, Store: { get: () => null, set() {}, remove() {} } };
  const ctx = { window: win, navigator: { onLine: true }, fetch: fetchImpl, AbortController, setTimeout, clearTimeout, Promise, JSON, Error };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../js/exam-api.js"), "utf8"), ctx);
  return win.ExamApi;
}
const never = () => new Promise(() => {});

check("no answer within the longer wait → slow", async () => {
  const e = await api(never).call("saveExam", {}, { timeout: 50 }).catch(x => x);
  eq(e.code, "slow");
});
/* a real fetch rejects at once when its request is aborted (that error must not win over "slow") */
const abortable = (url, o) => new Promise((_, reject) => {
  if (o && o.signal) o.signal.addEventListener("abort", () => { const e = new Error("aborted"); e.name = "AbortError"; reject(e); });
});
check("a real (abortable) fetch that runs past the wait → slow, not offline", async () => {
  const e = await api(abortable).call("saveExam", {}, { timeout: 50 }).catch(x => x);
  eq(e.code, "slow");
});
check("an answer inside the longer wait is used", async () => {
  const ok = () => new Promise(r => setTimeout(() => r({ json: () => ({ ok: true, data: { saved: 1 } }) }), 20));
  eq(await api(ok).call("saveExam", {}, { timeout: 500 }), { saved: 1 });
});
check("a dropped connection is still offline", async () => {
  const e = await api(() => Promise.reject(new TypeError("Failed to fetch"))).call("saveExam", {}, { timeout: 500 }).catch(x => x);
  eq(e.code, "offline");
});

run("exam-api-slow");
