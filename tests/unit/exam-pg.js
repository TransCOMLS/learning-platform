"use strict";
delete process.env.EXAM_PG; // this suite does its own PostgreSQL checks; the round-trip mode would see its journals already taken
/* Exam backend on PostgreSQL (server/store-pg.js, server/request.js): save → load gives the same store and the same answers;
   a restart loses nothing answered ok; a failed save answers 'server' and memory equals the DB again. */
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");
const { startPg, freshDb } = require("../lib/pg");
const { createRuntime } = require("../../server/gas/runtime");
const { openStore, saveJournal, snapshot } = require("../../server/store-pg");
const { handle } = require("../../server/request");

const codeIn = m => /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
const quiet = { error() {} };

/* world + 3 candidates, one has submitted; a picture uploaded (a Drive file with bytes) */
function bigWorld() {
  const s = world();
  s.call("addCandidates", { courseId: s.courseId, rows: [0, 1, 2].map(i => ({ name: "คน " + i, email: "p" + i + "@example.com", org: "0812" })) }, s.admin);
  s.call("sendCodes", { courseId: s.courseId }, s.admin);
  s.codes = s.g.mails.filter(m => /p\d@/.test(m.to)).map(codeIn);
  s.examId = s.exam.exam.id;
  s.call("setExamState", { id: s.examId, state: "open" }, s.admin);
  const st = s.call("start", { code: s.codes[0], examId: s.examId }).data;
  s.attemptId = st.attempt.id;
  s.call("save", { code: s.codes[0], attemptId: s.attemptId, answers: { [s.exam.questions[0].id]: "a" } });
  s.call("submit", { code: s.codes[0], attemptId: s.attemptId });
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").toString("base64");
  const up = s.call("uploadImage", { base64: png, name: "a.png", type: "image/png" }, s.admin);
  assert(up.ok, "uploadImage " + up.error);
  return s;
}
/* A runtime over a store read from PostgreSQL, with the world's clock */
/* Secrets (SALT, CODE_PEPPER, SSO_SECRET_*) are never stored in PostgreSQL: a real server gets them from env, so a reopened
   runtime gets the world's own values here, and snapshots compare everything else. */
const { isSecretProp } = require("../../server/gas/services");
const secretsOf = s => Object.fromEntries(Object.entries(s.g.rt.store.props).filter(([k]) => isSecretProp(k)));
const withoutSecrets = store => Object.assign({}, store, { props: Object.fromEntries(Object.entries(store.props).filter(([k]) => !isSecretProp(k))) });
const reopen = async (s, pool) => createRuntime({ store: await openStore(pool), clock: () => s.g.ctx.now_(), parse: true, secretProps: secretsOf(s) });
const ask = (rt, action, payload, token) => JSON.parse(rt.doPost(JSON.stringify({ action, payload, token })));

let pg = null;
check("start a throwaway PostgreSQL", async () => { pg = await startPg(); if (!pg) console.log("SKIP exam-pg (no PostgreSQL)"); });

check("cell types come back as written: date, null, undefined, numbers, booleans, text with a leading zero", async () => {
  if (!pg) throw new Error("no PostgreSQL");
  const db = await freshDb(pg);
  try {
    await openStore(db.pool);
    const rt = createRuntime({ parse: false });
    const sh = rt.ss.insertSheet("Types");
    sh.appendRow(["a", "b", "c", "d", "e", "f", "g", "h"]);
    sh.appendRow([new Date(1765170000000), null, undefined, 0, 1.5, false, "'0812", { x: [1] }]);
    sh.getRange(5, 2, 1, 1).setValues([["late"]]); // rows 3–4 left blank, as Sheets does
    sh.deleteRow(3);
    await saveJournal(db.pool, rt.journal.take());
    const loaded = (await openStore(db.pool)).sheets.Types, back = loaded.data;
    eq(back.length, 4);
    const r = back[1];
    assert(r[0] instanceof Date && r[0].getTime() === 1765170000000, "date");
    eq([r[1] === null, r[2] === undefined, r[3], r[4], r[5], r[6], r[7]], [true, true, 0, 1.5, false, "0812", { x: [1] }]);
    eq(back[3], ["", "late"]);
    eq(snapshot({ sheets: { Types: loaded }, props: {}, drive: { folders: {}, files: [] } }),
      snapshot({ sheets: { Types: rt.store.sheets.Types }, props: {}, drive: { folders: {}, files: [] } }));
  } finally { await db.drop(); }
});

check("save the journal, load it back: every sheet, prop and file is the same, and result answers the same", async () => {
  if (!pg) throw new Error("no PostgreSQL");
  const s = bigWorld(), db = await freshDb(pg);
  try {
    await openStore(db.pool); // makes the schema
    await saveJournal(db.pool, s.g.rt.journal.take());
    const back = await openStore(db.pool);
    eq(snapshot(back), snapshot(withoutSecrets(s.g.rt.store)));
    assert(!Object.keys(back.props).some(isSecretProp), "no secret in the database");
    assert(Object.keys(back.sheets).length >= 10, "sheets loaded");
    const rt = await reopen(s, db.pool);
    eq(ask(rt, "result", { code: s.codes[0], attemptId: s.attemptId }), s.call("result", { code: s.codes[0], attemptId: s.attemptId }));
    eq(ask(rt, "candidates", { courseId: s.courseId }, s.admin), s.call("candidates", { courseId: s.courseId }, s.admin), "the admin session works after load");
  } finally { await db.drop(); }
});

check("restart between two saves loses nothing answered ok", async () => {
  if (!pg) throw new Error("no PostgreSQL");
  const s = world(), db = await freshDb(pg);
  try {
    await openStore(db.pool);
    await saveJournal(db.pool, s.g.rt.journal.take());
    let rt = await reopen(s, db.pool);
    const body = (action, payload, token) => JSON.stringify({ action, payload, token });
    await handle(rt, db.pool, body("addCandidates", { courseId: s.courseId, rows: [{ name: "คน", email: "p@example.com" }] }, s.admin));
    await handle(rt, db.pool, body("setExamState", { id: s.exam.exam.id, state: "open" }, s.admin));
    const people = JSON.parse(await handle(rt, db.pool, body("candidates", { courseId: s.courseId }, s.admin))).data;
    const shown = JSON.parse(await handle(rt, db.pool, body("showCode", { id: people[0].id }, s.admin))).data.code;
    const st = JSON.parse(await handle(rt, db.pool, body("start", { code: shown, examId: s.exam.exam.id }))).data;
    const q = s.exam.questions;
    eq(JSON.parse(await handle(rt, db.pool, body("save", { code: shown, attemptId: st.attempt.id, answers: { [q[0].id]: "a" } }))).ok, true);
    rt = await reopen(s, db.pool); // restart: memory and the speed cache are gone
    eq(JSON.parse(await handle(rt, db.pool, body("save", { code: shown, attemptId: st.attempt.id, answers: { [q[1].id]: "Barracuda" } }))).ok, true);
    rt = await reopen(s, db.pool);
    const a = rt.ctx.table_("Attempts").get(st.attempt.id);
    const answers = typeof a.answers === "string" ? JSON.parse(a.answers) : a.answers;
    eq([answers[q[0].id], answers[q[1].id]], ["a", "Barracuda"]);
  } finally { await db.drop(); }
});

check("a failed save answers 'server' and memory equals the database again", async () => {
  if (!pg) throw new Error("no PostgreSQL");
  const s = world(), db = await freshDb(pg);
  try {
    await openStore(db.pool);
    await saveJournal(db.pool, s.g.rt.journal.take());
    const rt = await reopen(s, db.pool);
    const before = snapshot(rt.store);
    /* a pool whose COMMIT fails, like a database that went away mid-save */
    const failing = { connect: async () => { const c = await db.pool.connect(); const q = c.query.bind(c);
      c.query = (sql, ...a) => (/^commit$/i.test(String(sql).trim()) ? Promise.reject(new Error("connection lost")) : q(sql, ...a)); return c; } };
    const out = await handle(rt, failing, JSON.stringify({ action: "addCandidates", payload: { courseId: s.courseId,
      rows: [{ name: "คน", email: "p@example.com" }] }, token: s.admin }), quiet);
    eq(JSON.parse(out), { ok: false, error: "server" });
    eq(snapshot(rt.store), before, "memory back to what PostgreSQL has");
    eq(snapshot(await openStore(db.pool)), before, "nothing half-saved");
    assert(!rt.broken);
    eq(ask(rt, "candidates", { courseId: s.courseId }, s.admin).data.length, 0);
  } finally { await db.drop(); }
});

check("stop PostgreSQL", async () => { if (pg) await pg.stop(); });

run("exam-pg");
