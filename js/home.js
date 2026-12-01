/* home.js — for learners who have started: a "today" card (streak, words to review, next lesson, placement if not
   done yet) and the hero button becomes "next lesson" once the placement test is done. New visitors see the
   plain home page (hero → placement test). */
(function () {
  "use strict";
  var App = window.App, Store = window.Store, Stats = window.Stats, UI = window.UI;
  var t = App.t, h = UI.h, clear = UI.clear;

  function item(text, href, label, cls) {
    return h("li", { class: "today-item" + (cls ? " " + cls : "") }, [
      h("p", { text: text }),
      href ? h("a", { class: "btn btn-outline btn-sm", href: href, text: label }) : null
    ]);
  }
  function levelName(lv) { return lv === "S" ? t("level.S") : lv; }

  function render() {
    var card = document.getElementById("home-today");
    var list = document.getElementById("today-list");
    var cta = document.getElementById("hero-cta");
    var note = document.getElementById("hero-note");
    if (!card) return;
    var days = Store.get("days", []) || [];
    var placement = Store.get("placement", null);
    var started = days.length > 0 || !!placement;
    var vocab = window.Vocab ? Vocab.today().catch(function () { return null; }) : Promise.resolve(null);
    var lesson = window.Lessons ? Lessons.next().catch(function () { return null; }) : Promise.resolve(null);

    Promise.all([vocab, lesson]).then(function (r) {
      var q = r[0], next = r[1];
      /* hero: placement first; afterwards straight to the next lesson */
      if (placement && placement.level) {
        cta.textContent = t("home.ctaNext");
        cta.setAttribute("href", next ? "#lessons/" + next.id : "#lessons");
        note.textContent = next ? t("home.ctaNextNote", { level: levelName(placement.level), title: next.title })
          : t("home.ctaLevelNote", { level: levelName(placement.level) });
      } else {
        cta.textContent = t("home.cta");
        cta.setAttribute("href", "#placement");
        note.textContent = t("home.ctaNote");
      }
      clear(list);
      if (!started) { card.hidden = true; return; }
      var streak = Stats.streak(days, Stats.today());
      var todayDone = days.indexOf(Stats.today()) !== -1;
      list.appendChild(item((streak ? t("home.today.streak", { n: streak }) : t("home.today.streakNone")) +
        (todayDone ? " · " + t("home.today.studied") : ""), null, null, "today-streak"));
      if (q) {
        var n = q.due.length + q.fresh.length;
        list.appendChild(n ? item(t("home.today.vocab", { due: q.due.length, fresh: q.fresh.length }), "#vocab/review", t("home.today.vocabGo"))
          : item(t("home.today.vocabDone")));
      }
      if (next) list.appendChild(item(t("home.today.lesson", { title: next.title }), "#lessons/" + next.id, t("home.today.lessonGo")));
      if (!placement) list.appendChild(item(t("home.today.placement"), "#placement", t("home.today.placementGo")));
      card.hidden = false;
    });
  }

  App.onRoute("home", render);
  document.addEventListener("datachange", function () { var r = App.route(); if (r && r.name === "home") render(); });
  window.Home = { render: render };
})();
