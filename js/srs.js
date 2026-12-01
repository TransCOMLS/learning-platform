/* srs.js — spaced repetition (simplified SM-2). Pure functions; works in the browser (window.SRS) and Node.
   Card state: { reps, interval (days), ease, lapses, due (ms), last (ms) }.
   Grades: 0 = ยังไม่จำ (again: back in 1 minute), 1 = พอจำได้ (hard), 2 = จำได้ (good).
   Good answers grow 1 → 3 → 7 → 16 → 37 days (ease 2.3). "Remembered" = interval ≥ 21 days. */
(function (root) {
  "use strict";

  var EASE0 = 2.3, EASE_MIN = 1.3, AGAIN_MS = 60 * 1000, REMEMBERED = 21;

  function startOfDay(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function addDays(ms, n) { var d = new Date(startOfDay(ms)); d.setDate(d.getDate() + n); return d.getTime(); }
  function fresh() { return { reps: 0, interval: 0, ease: EASE0, lapses: 0, due: 0, last: 0 }; }

  function grade(state, g, now) {
    var s = state ? JSON.parse(JSON.stringify(state)) : fresh();
    if (g === 0) {
      s.reps = 0; s.lapses += 1; s.interval = 0;
      s.ease = Math.max(EASE_MIN, +(s.ease - 0.2).toFixed(2));
      s.due = now + AGAIN_MS;
    } else if (g === 1) {
      s.interval = s.reps === 0 ? 1 : Math.max(s.interval + 1, Math.round(s.interval * 1.2));
      s.ease = Math.max(EASE_MIN, +(s.ease - 0.15).toFixed(2));
      s.reps += 1;
      s.due = addDays(now, s.interval);
    } else {
      s.interval = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.max(s.interval + 1, Math.round(s.interval * s.ease));
      s.reps += 1;
      s.due = addDays(now, s.interval);
    }
    s.last = now;
    return s;
  }

  /* what each grade would do: [{minutes} | {days}] for the button labels */
  function preview(state, now) {
    return [0, 1, 2].map(function (g) {
      var s = grade(state, g, now);
      return g === 0 ? { minutes: 1 } : { days: s.interval };
    });
  }

  function isDue(state, now) { return !!state && state.due <= now; }
  function remembered(state) { return !!state && state.interval >= REMEMBERED; }

  /* ids: word ids in study order; srs: {id: state}; newLimit: how many unseen words may start today */
  function buildQueue(ids, srs, now, newLimit) {
    var due = [], fresh = [];
    ids.forEach(function (id) {
      var s = srs[id];
      if (!s) { if (fresh.length < newLimit) fresh.push(id); }
      else if (s.due <= now) due.push(id);
    });
    due.sort(function (a, b) { return srs[a].due - srs[b].due; });
    return { due: due, fresh: fresh };
  }

  /* how many new words are still allowed today. day = "YYYY-MM-DD"; log = {day, count} */
  function newLeft(log, day, perDay) {
    var used = log && log.day === day ? log.count : 0;
    return Math.max(0, perDay - used);
  }

  var SRS = { grade: grade, preview: preview, isDue: isDue, remembered: remembered, buildQueue: buildQueue,
    newLeft: newLeft, startOfDay: startOfDay, addDays: addDays, REMEMBERED: REMEMBERED, EASE0: EASE0 };
  if (typeof module !== "undefined" && module.exports) module.exports = SRS;
  else root.SRS = SRS;
})(typeof window !== "undefined" ? window : this);
