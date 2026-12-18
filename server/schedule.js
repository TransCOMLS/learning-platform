/* Timed jobs in place of Apps Script triggers: export (nightly Sheet copy) at 02:00 and purgeDue at 03:00, Asia/Bangkok.
   exam.job_runs holds one row per job and day; the insert is the claim, so a restart (or a second server) never runs a job
   twice in a day, and a run missed while the server was down happens at the next start the same day. A failed run keeps its
   error and waits for the next day (purgeDue is safe to skip a day; the owner sees the error in the log and the table). */
"use strict";

const JOBS = [{ name: "export", hour: 2 }, { name: "purgeDue", hour: 3 }];
const BKK_MS = 7 * 3600000; // Thailand has no daylight saving

/* o: {pool, run: name => Promise, clock?, jobs?, auto = true, everyMs = 60000, log?} */
function startSchedule(o) {
  const clock = o.clock || Date.now;
  const jobs = o.jobs || JOBS;
  const log = o.log || console;
  let stopped = false, timer = null, busy = null;

  async function runOne(job, day) {
    const claim = await o.pool.query("insert into exam.job_runs (job, day) values ($1, $2) on conflict do nothing returning job", [job.name, day]);
    if (!claim.rowCount) return;
    let error = null;
    try { await o.run(job.name); } catch (e) { error = String(e && e.message || e).slice(0, 500); log.error("job " + job.name + " failed:", error); }
    await o.pool.query("update exam.job_runs set finished_at = now(), error = $3 where job = $1 and day = $2", [job.name, day, error]);
  }

  async function pass() {
    const local = new Date(clock() + BKK_MS);
    const day = local.toISOString().slice(0, 10);
    const hour = local.getUTCHours();
    for (const job of jobs) {
      if (stopped) return;
      if (hour >= job.hour) await runOne(job, day);
    }
  }

  const tick = () => {
    if (busy) return busy;
    busy = pass().catch(e => log.error("schedule:", e && e.message)).finally(() => { busy = null; });
    return busy;
  };
  if (o.auto !== false) {
    const loop = () => { if (stopped) return; tick().then(() => { if (!stopped) { timer = setTimeout(loop, o.everyMs || 60000); if (timer.unref) timer.unref(); } }); };
    loop();
  }
  return { tick, stop() { stopped = true; if (timer) clearTimeout(timer); } };
}

module.exports = { startSchedule, JOBS };
