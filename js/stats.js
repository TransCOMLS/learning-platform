/* stats.js — study days and streak (pure functions + one helper that writes through Store).
   Days are local dates "YYYY-MM-DD". Store key "days" = sorted unique list. */
(function (root) {
  "use strict";

  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function dayKey(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function prevDay(key) {
    var p = key.split("-");
    var d = new Date(+p[0], +p[1] - 1, +p[2], 12); /* noon: safe across DST */
    d.setDate(d.getDate() - 1);
    return dayKey(d);
  }

  /* consecutive days ending today — or yesterday, so the streak survives until the day is over */
  function streak(days, today) {
    var set = {};
    (days || []).forEach(function (d) { set[d] = 1; });
    var cur = set[today] ? today : prevDay(today);
    var n = 0;
    while (set[cur]) { n++; cur = prevDay(cur); }
    return n;
  }

  function addDay(days, day) {
    var list = (days || []).slice();
    if (list.indexOf(day) === -1) { list.push(day); list.sort(); }
    return list;
  }

  var Stats = {
    dayKey: dayKey,
    prevDay: prevDay,
    streak: streak,
    addDay: addDay,
    today: function () { return dayKey(new Date()); },
    /* call whenever the learner finishes something (a review, an exercise, a lesson) */
    markStudied: function (store) {
      var today = Stats.today();
      var days = store.get("days", []);
      if (days.indexOf(today) === -1) store.set("days", addDay(days, today));
    }
  };

  if (typeof module !== "undefined" && module.exports) module.exports = Stats;
  else root.Stats = Stats;
})(typeof window !== "undefined" ? window : this);
