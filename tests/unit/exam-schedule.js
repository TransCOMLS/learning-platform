"use strict";
delete process.env.EXAM_PG;
/* Timed jobs (server/schedule.js): purgeDue at 03:00 and export at 02:00 Bangkok time, once a day, even across restarts. */
const { check, assert, eq, run } = require("../lib/harness");
const { startPg, freshDb } = require("../lib/pg");

let pg = null, db = null, S = null;
const bkk = s => Date.parse(s + "+07:00");
const ranOf = async () => (await db.pool.query("select job, day from exam.job_runs order by job, day")).rows.map(r => r.job + "@" + r.day);

check("setup", async () => {
  pg = await startPg();
  if (!pg) throw new Error("no PostgreSQL");
  db = await freshDb(pg);
  await require("../../server/store-pg").ensureSchema(db.pool);
  S = require("../../server/schedule");
});

check("02:59 runs nothing but the export; 03:00 runs purgeDue once; a restart at 03:10 does not run it again", async () => {
  let t = bkk("2026-12-18T01:30:00");
  const calls = [];
  const runJob = async n => { calls.push(n); };
  let s = S.startSchedule({ pool: db.pool, run: runJob, clock: () => t, auto: false });
  await s.tick();
  eq(calls, []);
  t = bkk("2026-12-18T02:59:00"); await s.tick();
  eq(calls, ["export"]);
  t = bkk("2026-12-18T03:00:00"); await s.tick(); await s.tick();
  eq(calls, ["export", "purgeDue"]);
  s.stop();
  t = bkk("2026-12-18T03:10:00");
  s = S.startSchedule({ pool: db.pool, run: runJob, clock: () => t, auto: false });
  await s.tick();
  eq(calls, ["export", "purgeDue"]);
  eq(await ranOf(), ["export@2026-12-18", "purgeDue@2026-12-18"]);
  s.stop();
});

check("a start at 09:00 with no row for the day runs each job once (missed while down)", async () => {
  const calls = [];
  const s = S.startSchedule({ pool: db.pool, run: async n => { calls.push(n); }, clock: () => bkk("2026-12-19T09:00:00"), auto: false });
  await s.tick(); await s.tick();
  eq(calls.sort(), ["export", "purgeDue"]);
  s.stop();
});

check("a failed run keeps its error and is not retried the same day; the next day runs again", async () => {
  let t = bkk("2026-12-20T03:05:00");
  let n = 0;
  const s = S.startSchedule({ pool: db.pool, jobs: [{ name: "purgeDue", hour: 3 }], run: async () => { n++; throw new Error("sheet broke"); },
    clock: () => t, auto: false, log: { error() {} } });
  await s.tick(); await s.tick();
  eq(n, 1);
  const r = (await db.pool.query("select error, finished_at from exam.job_runs where job = 'purgeDue' and day = '2026-12-20'")).rows[0];
  assert(/sheet broke/.test(r.error) && r.finished_at, "error kept");
  t = bkk("2026-12-21T03:00:00"); await s.tick();
  eq(n, 2);
  s.stop();
});

check("two servers at once: only one runs the job", async () => {
  const t = bkk("2026-12-22T03:00:00");
  let n = 0;
  const mk = () => S.startSchedule({ pool: db.pool, jobs: [{ name: "purgeDue", hour: 3 }], run: async () => { n++; }, clock: () => t, auto: false });
  const a = mk(), b = mk();
  await Promise.all([a.tick(), b.tick()]);
  eq(n, 1);
  a.stop(); b.stop();
});

check("stop", async () => { if (db) await db.drop(); });

run("exam-schedule");
