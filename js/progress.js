/* progress.js — the detailed part of the progress page (#progress-detail): study calendar (5 weeks),
   vocabulary by set (remembered / learning / not started + best quiz), finished lessons with scores,
   and placement results. The summary numbers at the top are drawn by app.js. */
(function () {
  "use strict";
  var App = window.App, Store = window.Store, Stats = window.Stats, SRS = window.SRS, UI = window.UI;
  var t = App.t, h = UI.h, en = UI.en, clear = UI.clear;

  function thaiDate(d, opts) { return d.toLocaleDateString(App.locale(), opts || { day: "numeric", month: "short" }); }
  function levelName(lv) { return lv === "S" ? t("level.S") : lv; }

  function calendar() {
    var days = {};
    (Store.get("days", []) || []).forEach(function (d) { days[d] = 1; });
    var today = new Date(); today.setHours(12, 0, 0, 0);
    var monday = new Date(today); monday.setDate(today.getDate() - ((today.getDay() + 6) % 7) - 28);
    var grid = h("div", { class: "cal-grid", role: "list" });
    t("progress.week").split(",").forEach(function (d) { grid.appendChild(h("span", { class: "cal-head", "aria-hidden": "true", text: d })); });
    for (var i = 0; i < 35; i++) {
      var d = new Date(monday); d.setDate(monday.getDate() + i);
      var key = Stats.dayKey(d);
      var on = !!days[key], isToday = key === Stats.today(), future = d > today;
      grid.appendChild(h("span", { class: "cal-day" + (on ? " is-on" : "") + (isToday ? " is-today" : "") + (future ? " is-future" : ""),
        role: "listitem", "aria-label": future ? null : t(on ? "progress.calStudied" : "progress.calNot", { date: thaiDate(d, { day: "numeric", month: "long" }) }) + (isToday ? " (" + t("progress.calToday") + ")" : ""),
        "aria-hidden": future ? "true" : null, text: String(d.getDate()) }));
    }
    return h("section", { class: "card cal" }, [h("h2", { text: t("progress.calendar") }), grid]);
  }

  function vocab(sets) {
    var srs = Store.get("srs", {}) || {};
    var quiz = Store.get("quiz", {}) || {};
    var rem = 0, learn = 0, total = 0;
    var items = sets.map(function (s) {
      var r = 0, l = 0;
      s.words.forEach(function (w) { var st = srs[w.gid]; if (SRS.remembered(st)) r++; else if (st) l++; });
      rem += r; learn += l; total += s.words.length;
      var q = quiz[s.id];
      return h("li", { class: "prog-item" }, [
        h("p", { class: "prog-name", text: s.title }),
        h("p", { class: "prog-meta", text: t("progress.setLine", { rem: r, n: s.words.length, learn: l }) + (q ? " · " + t("progress.quizBest", { best: q.best, n: q.n }) : "") }),
        h("div", { class: "bar", role: "presentation" }, [h("span", { style: "width:" + Math.round(r / s.words.length * 100) + "%" })])
      ]);
    });
    return h("section", { class: "card" }, [
      h("h2", { text: t("progress.vocabTitle") }),
      h("p", { class: "today-count", text: t("progress.vocabSum", { rem: rem, learn: learn, left: total - rem - learn }) }),
      h("p", { class: "hint", text: t("progress.vocabRem") }),
      h("ul", { class: "prog-list" }, items)
    ]);
  }

  function lessons(list) {
    var p = Store.get("lessons", {}) || {};
    var done = list.filter(function (l) { return p[l.id] && p[l.id].done; });
    return h("section", { class: "card" }, [
      h("h2", { text: t("progress.lessonsTitle") }),
      h("p", { class: "today-count", text: t("progress.lessonsSum", { done: done.length, total: list.length }) }),
      done.length ? h("ul", { class: "prog-list" }, done.map(function (l) {
        var st = p[l.id];
        return h("li", { class: "prog-item" }, [
          h("p", { class: "prog-name" }, [h("a", { href: "#lessons/" + l.id, text: l.title })]),
          h("p", { class: "prog-meta", text: levelName(l.level) + " · " + t("progress.lessonScore", { best: st.best, n: st.n }) })
        ]);
      })) : h("p", { class: "muted", text: t("progress.lessonsNone") }),
      h("a", { class: "btn btn-outline", href: "#lessons", text: t("progress.goLessons") })
    ]);
  }

  function placement() {
    var p = Store.get("placement", null);
    var log = Store.get("placementLog", []) || [];
    if (!p) return h("section", { class: "card" }, [h("h2", { text: t("progress.placementTitle") }),
      h("p", { class: "muted", text: t("progress.placementNone") }),
      h("a", { class: "btn btn-outline", href: "#placement", text: t("progress.placementGo") })]);
    return h("section", { class: "card" }, [
      h("h2", { text: t("progress.placementTitle") }),
      h("p", { class: "level-line" }, [h("span", { class: "level-badge", text: levelName(p.level) }), " ", t("progress.placementStart", { level: levelName(p.start) })]),
      log.length > 1 ? h("ul", { class: "prog-list" }, log.slice().reverse().map(function (x) {
        var parts = x.day.split("-");
        return h("li", { class: "prog-meta", text: t("progress.placementLine", { date: thaiDate(new Date(+parts[0], +parts[1] - 1, +parts[2]), { day: "numeric", month: "short", year: "numeric" }), level: levelName(x.level) }) });
      })) : null
    ]);
  }

  function render() {
    var box = document.getElementById("progress-detail");
    if (!box) return;
    var vs = window.Vocab ? Vocab.sets().catch(function () { return []; }) : Promise.resolve([]);
    var ls = window.Lessons ? Lessons.all().catch(function () { return []; }) : Promise.resolve([]);
    Promise.all([vs, ls]).then(function (r) {
      clear(box);
      box.appendChild(calendar());
      if (r[0].length) box.appendChild(vocab(r[0]));
      if (r[1].length) box.appendChild(lessons(r[1]));
      box.appendChild(placement());
    });
  }

  App.onRoute("progress", render);
  document.addEventListener("datachange", function () { var r = App.route(); if (r && r.name === "progress") render(); });
})();
