/* One request: run doPost in memory, save its journal to PostgreSQL, then answer. If the save fails, the tables the request
   touched are read back from PostgreSQL (memory = DB again), the speed cache is emptied and the answer is {ok:false, error:'server'}:
   never "saved" for a change that is not in the database. If even the read-back fails, rt.broken is set (the server restarts). */
"use strict";
const { saveJournal, reloadTables } = require("./store-pg");

const SERVER_ERROR = JSON.stringify({ ok: false, error: "server" });

function touchedNames(ops) {
  const names = new Set();
  for (const o of ops) {
    if (o.sheet) names.add(o.sheet);
    else if (o.t === "prop") names.add("_props");
    else if (o.t === "file" || o.t === "folder") names.add("_drive");
  }
  return names;
}

async function handle(rt, pool, body, log) {
  log = log || console;
  let out;
  try { out = rt.doPost(body); } catch (e) { log.error("doPost threw", e); out = SERVER_ERROR; }
  return (await commit(rt, pool, log)) ? out : SERVER_ERROR;
}

/* Saves what is on the journal (also used after timed jobs). true = saved. */
async function commit(rt, pool, log) {
  log = log || console;
  const ops = rt.journal.take();
  if (!ops.length) return true;
  try { await saveJournal(pool, ops); return true; }
  catch (e) {
    log.error("save failed", e && e.message);
    rt.cache.clear();
    try { await reloadTables(pool, rt.store, touchedNames(ops)); }
    catch (e2) { log.error("reload failed", e2 && e2.message); rt.broken = true; }
    return false;
  }
}

module.exports = { handle, commit, touchedNames, SERVER_ERROR };
