/* placement.js — placement test page (#placement): intro → band by band (no answers shown during the test,
   "ไม่รู้" button to avoid guessing) → self-assessment (speaking/writing) → result: level, where to start,
   strengths / skills to work on, the recommended lesson, and why every answer was right or wrong.
   Saves Store "placement" {level, start, gap, beyond, correct, answered, strong, weak, day, at} and "placementLog". */
(function () {
  "use strict";
  var App = window.App, Store = window.Store, Stats = window.Stats, Levels = window.Levels, UI = window.UI;
  var t = App.t, h = UI.h, en = UI.en, shuffle = UI.shuffle, clear = UI.clear;
  var test = null;   /* loaded test content */
  var run = null;    /* current attempt */

  function root() { return document.getElementById("placement-root"); }
  function levelShow(lv) { return t("levelShow." + lv); }
  function load() {
    if (test) return Promise.resolve(test);
    return Content.list("placement").then(function (list) { test = list[0] || null; return test; });
  }

  /* ---------- attempt ---------- */
  function start() {
    var voice = window.Speech && Speech.supported();
    run = { band: 0, queue: [], i: 0, answers: [], log: [], self: {}, stage: "test", voice: voice };
    loadBand();
  }
  function loadBand() {
    var band = test.bands[run.band];
    run.queue = test.items.filter(function (it) { return it.band === band && (it.skill !== "listening" || run.voice); })
      .map(function (it) {
        var order = shuffle(it.options.map(function (o, k) { return k; }));
        return { it: it, order: order };
      });
    run.i = 0;
  }
  function choose(k) { /* k = option index in the item, or -1 for "ไม่รู้" */
    var cur = run.queue[run.i];
    var ok = k === cur.it.answer;
    run.answers.push({ band: cur.it.band, skill: cur.it.skill, ok: ok });
    run.log.push({ it: cur.it, pick: k, ok: ok });
    run.i++;
    if (run.i >= run.queue.length) {
      var bandName = test.bands[run.band];
      var mine = run.answers.filter(function (a) { return a.band === bandName; });
      var c = mine.filter(function (a) { return a.ok; }).length;
      if (Levels.passed(c, mine.length) && run.band < test.bands.length - 1) { run.band++; loadBand(); }
      else run.stage = "self";
    }
    draw();
  }
  function finish() {
    var r = Levels.result(run.answers, test.self, run.self);
    var rec = { level: r.level, start: r.start, gap: r.gap, beyond: r.beyond, correct: r.correct, answered: r.answered,
      strong: r.strong, weak: r.weak, day: Stats.today(), at: Date.now() };
    Store.set("placement", rec);
    Store.update("placementLog", function (log) { log.push({ level: r.level, day: rec.day }); return log.slice(-10); }, []);
    Stats.markStudied(Store);
    run.result = r; run.stage = "result";
    draw();
  }

  /* ---------- views ---------- */
  function intro(el) {
    var last = Store.get("placement", null);
    if (last && last.level) {
      el.appendChild(h("div", { class: "card last-result" }, [
        h("p", { class: "muted", text: t("placement.last", { date: new Date(last.at || Date.now()).toLocaleDateString("th-TH", { dateStyle: "long" }) }) }),
        h("p", { class: "level-line" }, [h("span", { class: "level-badge", text: last.level === "S" ? t("level.S") : last.level }), " ", levelShow(last.level)]),
        h("p", { text: t("placement.startAt", { level: last.start === "S" ? t("level.S") : last.start }) })
      ]));
    }
    el.appendChild(h("div", { class: "card" }, [
      h("h2", { text: t("placement.howTitle") }),
      h("ul", { class: "how-list" }, ["placement.how1", "placement.how2", "placement.how3", "placement.how4"].map(function (k) {
        return h("li", { text: t(k) });
      })),
      run && run.voice === false || !(window.Speech && Speech.supported()) ? h("p", { class: "hint", text: t("placement.noVoice") }) : null,
      h("button", { type: "button", class: "btn btn-primary btn-lg", id: "placement-start", text: t(last ? "placement.retake" : "placement.begin"),
        onclick: function () {
          if (App.interests && !App.interests.asked()) { run = { stage: "interests" }; draw(); focusTop(); return; }
          start(); draw();
        } })
    ]));
  }
  /* owner 2026-12-03: ask what the learner wants English for before the test (once; Settings changes it later) */
  function interestsView(el) {
    var picker = App.interests.picker(App.interests.chosen());
    el.appendChild(h("div", { class: "card", id: "interest-ask" }, [
      h("h2", { text: t("interest.ask") }),
      h("p", { text: t("interest.askLead") }),
      h("p", { class: "hint", text: t("interest.hint") }),
      picker.el,
      h("button", { type: "button", class: "btn btn-primary btn-lg", id: "interest-next", text: t("interest.next"),
        onclick: function () { App.interests.save(picker.value()); start(); draw(); focusTop(); } })
    ]));
  }
  function focusTop() { var el = root(); if (el && el.scrollIntoView) el.scrollIntoView({ block: "start" }); }
  function testView(el) {
    var cur = run.queue[run.i], it = cur.it;
    var bandName = test.bands[run.band];
    el.appendChild(h("div", { class: "session-top" }, [
      h("span", { text: t("placement.part", { n: run.band + 1, level: bandName === "S" ? t("level.S") : bandName }) }),
      h("span", { text: t("placement.qn", { i: run.i + 1, n: run.queue.length }) })
    ]));
    el.appendChild(h("div", { class: "bar", role: "presentation" }, [h("span", { style: "width:" + Math.round((run.band + run.i / run.queue.length) / test.bands.length * 100) + "%" })]));
    var card = h("div", { class: "card quiz-card" }, [h("p", { class: "q-prompt", text: it.q })]);
    if (it.text) card.appendChild(h("p", { class: "q-sentence" + (it.skill === "reading" ? " q-reading" : "") }, [en(it.text)]));
    if (it.say) {
      card.appendChild(h("button", { type: "button", class: "btn btn-outline play-btn", "data-speak": it.say }, [UI.icon("sound"), h("span", { text: t("quiz.play") })]));
      if (run.played !== it.id) { run.played = it.id; setTimeout(function () { Speech.speak(it.say); }, 250); }
    }
    var list = h("div", { class: "options", role: "group" });
    cur.order.forEach(function (k) {
      var o = it.options[k];
      list.appendChild(h("button", { type: "button", class: "option", lang: /[฀-๿]/.test(o.text) ? null : "en", onclick: function () { choose(k); } }, [o.text]));
    });
    card.appendChild(list);
    card.appendChild(h("button", { type: "button", class: "btn-link dont-know", id: "dont-know", text: t("placement.dontKnow"), onclick: function () { choose(-1); } }));
    el.appendChild(card);
    el.appendChild(h("p", { class: "hint", text: t("placement.noFeedback") }));
  }
  function selfView(el) {
    el.appendChild(h("div", { class: "card" }, [
      h("h2", { text: t("placement.selfTitle") }),
      h("p", { text: t("placement.selfText") }),
      h("ol", { class: "self-list" }, test.self.map(function (s) {
        var name = "self-" + s.id;
        return h("li", { class: "self-item" }, [
          h("p", { class: "self-text" }, [h("span", { class: "chip", text: t("skill." + s.skill) }), " ", s.text]),
          h("div", { class: "seg seg-3", role: "radiogroup", "aria-label": s.text }, [2, 1, 0].map(function (v) {
            var input = h("input", { type: "radio", name: name, value: String(v) });
            if (run.self[s.id] === v) input.checked = true;
            input.addEventListener("change", function () { run.self[s.id] = v; ready(); });
            return h("label", {}, [input, h("span", { text: t("placement.self" + v) })]);
          }))
        ]);
      })),
      h("button", { type: "button", class: "btn btn-primary btn-block", id: "self-done", text: t("placement.seeResult"), onclick: finish,
        disabled: Object.keys(run.self).length < test.self.length })
    ]));
    function ready() { var b = document.getElementById("self-done"); if (b) b.disabled = Object.keys(run.self).length < test.self.length; }
    setTimeout(ready, 0);
  }
  function resultView(el) {
    var r = run.result;
    var lvName = r.level === "S" ? t("level.S") : r.level;
    var startName = r.start === "S" ? t("level.S") : r.start;
    var card = h("div", { class: "card result-card" }, [
      h("p", { class: "muted", text: t("placement.yourLevel") }),
      h("p", { class: "level-line" }, [h("span", { class: "level-badge level-big", text: lvName })]),
      h("p", { class: "level-desc", text: levelShow(r.level) }),
      h("p", { class: "muted", text: t("placement.score", { c: r.correct, n: r.answered }) }),
      h("p", { class: "start-line", text: t("placement.startAt", { level: startName }) }),
      r.gap ? h("p", { class: "notice", text: t("placement.gap") }) : null,
      r.beyond ? h("p", { class: "notice", text: t("placement.beyond") }) : null,
      r.strong.length ? h("p", {}, [h("strong", { text: t("placement.strong") + ": " }), r.strong.map(function (k) { return t("skill." + k); }).join(" · ")]) : null,
      r.weak.length ? h("p", {}, [h("strong", { text: t("placement.weak") + ": " }), r.weak.map(function (k) { return t("skill." + k); }).join(" · ")]) : null,
      h("div", { class: "set-actions", id: "result-actions" }, [
        h("a", { class: "btn btn-primary", id: "go-lesson", href: "#lessons", text: t("placement.goLessons") }),
        h("button", { type: "button", class: "btn-link", text: t("placement.retake"), onclick: function () { start(); draw(); } })
      ])
    ]);
    el.appendChild(card);
    /* the recommended lesson, once lessons are loaded */
    if (window.Lessons && Lessons.next) Lessons.next().then(function (l) {
      var a = document.getElementById("go-lesson");
      if (a && l) { a.href = "#lessons/" + l.id; a.textContent = t("placement.goLesson", { title: l.title }); }
    }, function () {});
    /* why every answer was right or wrong (owner's rule) */
    el.appendChild(h("h3", { class: "sum-h", text: t("placement.reviewTitle") }));
    el.appendChild(h("p", { class: "hint", text: t("placement.reviewHint") }));
    test.bands.forEach(function (b) {
      var rows = run.log.filter(function (x) { return x.it.band === b; });
      if (!rows.length) return;
      var st = r.bands[b];
      el.appendChild(h("h4", { class: "band-h", text: t("placement.bandHead", { level: b === "S" ? t("level.S") : b, c: st.correct, n: st.answered }) +
        " · " + t(st.passed ? "placement.passed" : "placement.notPassed") }));
      el.appendChild(h("ol", { class: "sum-list" }, rows.map(function (x) {
        var it = x.it;
        var right = it.options[it.answer].text;
        var lines = [];
        if (!x.ok && x.pick >= 0 && it.options[x.pick].why) lines.push(it.options[x.pick].why);
        lines.push(it.explain);
        return h("li", { class: "sum-item " + (x.ok ? "is-right" : "is-wrong") }, [
          h("p", { class: "sum-q" }, [h("span", { class: "mark", text: x.ok ? "✓ " + t("quiz.mark.right") : "✗ " + t("quiz.mark.wrong") }), " ", it.q]),
          it.text ? h("p", { class: "sum-text" }, [en(it.text)]) : null,
          it.say ? h("p", { class: "sum-text" }, [t("placement.heard") + " ", en(it.say)]) : null,
          x.ok ? null : h("p", { class: "sum-yours", text: t("quiz.yours", { answer: x.pick < 0 ? t("placement.dontKnow") : it.options[x.pick].text }) }),
          h("p", { class: "sum-answer", text: t("quiz.answerWas", { answer: right }) }),
          h("ul", { class: "why" }, lines.map(function (line) { return h("li", { text: line }); }))
        ]);
      })));
    });
  }

  function draw() {
    var el = root();
    if (!el) return;
    clear(el);
    if (Content.drafts()) el.appendChild(h("p", { class: "notice notice-warn", text: t("vocab.drafts") }));
    if (!test) { el.appendChild(h("div", { class: "card" }, [h("p", { text: t("placement.none") })])); return; }
    if (!run || run.stage === "intro") return intro(el);
    if (run.stage === "interests") return interestsView(el);
    if (run.stage === "test") { testView(el); return; }
    if (run.stage === "self") return selfView(el);
    resultView(el);
  }
  function open() {
    if (run && run.stage === "result") run = null; /* coming back later shows the intro with the last result */
    var el = root();
    load().then(draw, function () {
      clear(el);
      el.appendChild(h("div", { class: "card" }, [h("p", { text: t("placement.loadError") }),
        h("button", { type: "button", class: "btn btn-outline", text: t("vocab.retry"), onclick: open })]));
    });
  }

  window.Placement = { _run: function () { return run; } };
  App.onRoute("placement", open);
})();
