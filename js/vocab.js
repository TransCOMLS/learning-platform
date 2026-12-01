/* vocab.js — vocabulary page: overview (#vocab), word list (#vocab/set/<id>), spaced-repetition review
   (#vocab/review) and quiz with explanations (#vocab/quiz/<id>). Also fills the "today" card on the home page.
   Learner data: Store "srs" {setId.wordId: card state}, "srsNew" {day, count}, "quiz" {setId: {last, best, n, day}}. */
(function () {
  "use strict";
  var App = window.App, Store = window.Store, SRS = window.SRS, Stats = window.Stats;
  var t = App.t;
  var CFG = App.config;
  var sets = null;      /* loaded sets, ordered by the learner's tracks */
  var session = null;   /* current review */
  var quiz = null;      /* current quiz */

  /* ---------- small DOM helper (text only, never HTML from content) ---------- */
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "text") el.textContent = v;
      else if (k === "class") el.className = v;
      else if (k.indexOf("on") === 0) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function speakBtn(text, slow) {
    return h("button", { type: "button", class: "speak-btn" + (slow ? " speak-slow" : ""), "data-speak": text, "data-slow": slow || null,
      "aria-label": t(slow ? "vocab.listenSlow" : "vocab.listen", { text: text }) },
      [icon(slow ? "slow" : "sound"), slow ? h("span", { class: "speak-label", "aria-hidden": "true", text: t("vocab.slow") }) : null]);
  }
  function icon(name) {
    var paths = {
      sound: "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
      slow: "M4 9v6h4l5 4V5L8 9zM16.5 9.5a3.5 3.5 0 0 1 0 5"
    };
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
    var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", paths[name]); p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "2"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
    svg.appendChild(p);
    return svg;
  }
  function en(text, cls) { return h("span", { lang: "en", class: cls || null, text: text }); }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
  function root() { return document.getElementById("vocab-root"); }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

  /* ---------- data ---------- */
  function load() {
    if (sets) return Promise.resolve(sets);
    return Content.list("vocab").then(function (list) {
      list.forEach(function (s) { s.words.forEach(function (w) { w.gid = s.id + "." + w.id; w.set = s; }); });
      sets = order(list);
      return sets;
    });
  }
  function order(list) {
    var mine = Store.get("tracks", []) || [];
    if (!mine.length) return list;
    function score(s) { return (s.tracks || []).some(function (x) { return mine.indexOf(x) !== -1; }) ? 0 : 1; }
    return list.map(function (s, i) { return { s: s, i: i }; })
      .sort(function (a, b) { return score(a.s) - score(b.s) || a.i - b.i; }).map(function (x) { return x.s; });
  }
  function allWords() { return [].concat.apply([], sets.map(function (s) { return s.words; })); }
  function byGid() { var m = {}; allWords().forEach(function (w) { m[w.gid] = w; }); return m; }
  function perDay() { return Store.get("newPerDay", CFG.newPerDay || 10); }
  function today() {
    var srs = Store.get("srs", {}) || {};
    var q = SRS.buildQueue(allWords().map(function (w) { return w.gid; }), srs, Date.now(),
      SRS.newLeft(Store.get("srsNew", null), Stats.today(), perDay()));
    return q;
  }

  /* ---------- pages ---------- */
  function draftsNote() { return Content.drafts() ? h("p", { class: "notice notice-warn", text: t("vocab.drafts") }) : null; }
  function errorBox(retry) {
    return h("div", { class: "card" }, [h("p", { text: t("vocab.loadError") }),
      h("button", { type: "button", class: "btn btn-outline", text: t("vocab.retry"), onclick: retry })]);
  }

  function overview(el) {
    var q = today();
    var n = q.due.length + q.fresh.length;
    var srs = Store.get("srs", {}) || {};
    el.appendChild(h("div", { class: "card today-card" }, [
      h("h2", { text: t("vocab.today") }),
      h("p", { class: "today-count", text: n ? t("vocab.todayDue", { due: q.due.length, fresh: q.fresh.length }) : t("vocab.todayDone") }),
      n ? h("a", { class: "btn btn-primary", href: "#vocab/review", text: t("vocab.start", { n: n }) }) : null,
      h("p", { class: "hint", text: t("vocab.todayHint") })
    ]));
    el.appendChild(h("h2", { class: "section-title", text: t("vocab.sets") }));
    var grid = h("div", { class: "set-grid" });
    sets.forEach(function (s) {
      var rem = s.words.filter(function (w) { return SRS.remembered(srs[w.gid]); }).length;
      var pct = Math.round(rem / s.words.length * 100);
      grid.appendChild(h("div", { class: "card set-card" }, [
        h("div", { class: "chips" }, [h("span", { class: "chip chip-level", text: s.level })].concat((s.tracks || []).filter(function (x) { return x !== "core"; })
          .map(function (x) { return h("span", { class: "chip", text: t("track." + x) }); }))),
        h("h3", { class: "set-title", text: s.title }),
        en(s.titleEn, "set-title-en"),
        h("p", { class: "set-meta", text: t("vocab.setWords", { n: s.words.length }) + " · " + t("vocab.setRemembered", { a: rem, b: s.words.length }) }),
        h("div", { class: "bar", role: "presentation" }, [h("span", { style: "width:" + pct + "%" })]),
        h("div", { class: "set-actions" }, [
          h("a", { class: "btn btn-outline btn-sm", href: "#vocab/set/" + s.id, text: t("vocab.browse") }),
          h("a", { class: "btn btn-outline btn-sm", href: "#vocab/quiz/" + s.id, text: t("vocab.quiz") })
        ])
      ]));
    });
    el.appendChild(grid);
  }

  function backLink() { return h("a", { class: "text-link back-link", href: "#vocab", text: "‹ " + t("vocab.back") }); }

  function wordCard(w) {
    return h("li", { class: "word" }, [
      h("div", { class: "word-head" }, [
        en(w.en, "word-en"), speakBtn(w.en), speakBtn(w.en, true),
        h("span", { class: "word-pos", text: t("pos." + w.pos) })
      ]),
      h("p", { class: "word-th", text: w.th }),
      h("div", { class: "word-ex" }, [
        h("p", {}, [en(w.ex), " ", speakBtn(w.ex)]),
        h("p", { class: "muted", text: w.exTh })
      ]),
      w.usuk ? h("p", { class: "word-note" }, [h("strong", { text: t("vocab.usuk") + ": " }), w.usuk]) : null,
      w.tip ? h("p", { class: "word-note word-tip" }, [h("strong", { text: t("vocab.tip") + ": " }), w.tip]) : null
    ]);
  }

  function browse(el, s) {
    el.appendChild(backLink());
    el.appendChild(h("h2", { class: "set-h", text: s.title }));
    el.appendChild(en(s.titleEn, "set-title-en"));
    el.appendChild(h("div", { class: "set-actions" }, [h("a", { class: "btn btn-primary", href: "#vocab/quiz/" + s.id, text: t("vocab.quiz") })]));
    var ul = h("ul", { class: "word-list" });
    s.words.forEach(function (w) { ul.appendChild(wordCard(w)); });
    el.appendChild(ul);
  }

  /* ---------- review session ---------- */
  function startReview() {
    var q = today();
    session = { queue: q.due.concat(q.fresh), fresh: {}, i: 0, shown: false, counts: [0, 0, 0], done: 0 };
    q.fresh.forEach(function (id) { session.fresh[id] = true; });
  }
  function reviewView(el) {
    if (!session || session.i >= session.queue.length && session.done === 0) startReview();
    if (!session.queue.length) {
      el.appendChild(backLink());
      el.appendChild(h("div", { class: "card" }, [h("p", { text: t("review.empty") })]));
      return;
    }
    if (session.i >= session.queue.length) return reviewDone(el);
    var map = byGid();
    var gid = session.queue[session.i];
    var w = map[gid];
    if (!w) { session.i++; return reviewView(el); }
    var srs = Store.get("srs", {}) || {};
    el.appendChild(backLink());
    el.appendChild(h("div", { class: "session-top" }, [
      h("span", { text: t("review.count", { i: session.i + 1, n: session.queue.length }) }),
      session.fresh[gid] && !srs[gid] ? h("span", { class: "chip chip-new", text: t("review.new") }) : null
    ]));
    el.appendChild(h("div", { class: "bar", role: "presentation" }, [h("span", { style: "width:" + Math.round(session.i / session.queue.length * 100) + "%" })]));
    var card = h("div", { class: "card flash" + (session.shown ? " is-shown" : "") }, [
      h("div", { class: "flash-front" }, [en(w.en, "flash-word"), h("div", { class: "flash-speak" }, [speakBtn(w.en), speakBtn(w.en, true)]),
        h("span", { class: "word-pos", text: t("pos." + w.pos) })])
    ]);
    if (!session.shown) {
      card.appendChild(h("button", { type: "button", class: "btn btn-primary btn-block", id: "flash-show", text: t("review.show"),
        onclick: function () { session.shown = true; draw(); } }));
      el.appendChild(card);
      return;
    }
    card.appendChild(h("div", { class: "flash-back" }, [
      h("p", { class: "flash-th", text: w.th }),
      h("p", {}, [en(w.ex), " ", speakBtn(w.ex)]),
      h("p", { class: "muted", text: w.exTh }),
      w.usuk ? h("p", { class: "word-note" }, [h("strong", { text: t("vocab.usuk") + ": " }), w.usuk]) : null,
      w.tip ? h("p", { class: "word-note word-tip" }, [h("strong", { text: t("vocab.tip") + ": " }), w.tip]) : null
    ]));
    el.appendChild(card);
    var pv = SRS.preview(srs[gid], Date.now());
    var bar = h("div", { class: "grade-bar" }, [h("p", { class: "grade-ask", text: t("review.ask") })]);
    var row = h("div", { class: "grade-row" });
    [0, 1, 2].forEach(function (g) {
      var when = pv[g].minutes ? t("review.min", { n: pv[g].minutes }) : t("review.day", { n: pv[g].days });
      row.appendChild(h("button", { type: "button", class: "btn grade grade-" + g, "data-grade": g,
        "aria-label": t("review.g" + g) + " — " + t("review.nextIn", { when: when }), onclick: function () { gradeCard(gid, g); } },
        [h("span", { class: "grade-label", text: t("review.g" + g) }), h("span", { class: "grade-when", text: when })]));
    });
    bar.appendChild(row);
    el.appendChild(bar);
  }
  function gradeCard(gid, g) {
    var now = Date.now();
    var isNew = !(Store.get("srs", {}) || {})[gid];
    Store.update("srs", function (m) { m[gid] = SRS.grade(m[gid], g, now); return m; }, {});
    if (isNew) Store.update("srsNew", function (log) {
      var day = Stats.today();
      return { day: day, count: (log && log.day === day ? log.count : 0) + 1 };
    }, null);
    Stats.markStudied(Store);
    session.counts[g]++; session.done++;
    if (g === 0) session.queue.splice(Math.min(session.i + 4, session.queue.length), 0, gid); /* see it again soon */
    session.i++; session.shown = false;
    draw();
  }
  function reviewDone(el) {
    el.appendChild(h("div", { class: "card done-card" }, [
      h("h2", { text: t("review.doneTitle") }),
      h("p", { text: t("review.doneText", { n: session.done }) }),
      h("p", { class: "muted", text: t("review.doneG", { g0: session.counts[0], g1: session.counts[1], g2: session.counts[2] }) }),
      h("a", { class: "btn btn-primary", href: "#vocab", text: t("vocab.back"), onclick: function () { session = null; } })
    ]));
  }

  /* ---------- quiz with explanations ---------- */
  function blankOf(w) {
    var token = w.blank || w.en;
    var i = w.ex.toLowerCase().indexOf(token.toLowerCase());
    return i === -1 ? null : w.ex.slice(0, i) + "_____" + w.ex.slice(i + token.length);
  }
  function pickDistractors(w, pool, n, samePos) {
    var others = shuffle(pool.filter(function (x) { return x.gid !== w.gid && x.th !== w.th && x.en !== w.en; }));
    var good = others.filter(function (x) { return samePos ? x.pos === w.pos : x.pos !== w.pos; });
    var rest = others.filter(function (x) { return good.indexOf(x) === -1; });
    return good.concat(samePos ? rest : []).slice(0, n);
  }
  function buildQuiz(s) {
    var n = Math.min(CFG.quizLength || 10, s.words.length);
    var types = ["meaning", "word", "blank"];
    if (window.Speech && Speech.supported()) types.push("listen");
    var all = allWords();
    var qs = shuffle(s.words).slice(0, n).map(function (w, i) {
      var type = types[i % types.length];
      var opts;
      if (type === "blank") {
        /* other parts of speech, so only one option fits the sentence */
        opts = pickDistractors(w, all, 3, false);
        if (opts.length < 3 || !blankOf(w)) type = "meaning";
      }
      if (type !== "blank") opts = pickDistractors(w, s.words, 3, true);
      return { type: type, w: w, options: shuffle([w].concat(opts)), chosen: null };
    });
    quiz = { set: s, qs: shuffle(qs), i: 0, answered: false };
  }
  function optionText(q, o) { return q.type === "meaning" ? o.th : o.en; }
  function explain(q, chosen) {
    var w = q.w, lines = [];
    if (q.type === "blank") lines.push(t("quiz.why.blank", { exTh: w.exTh, word: w.en, th: w.th }));
    else if (q.type === "listen") lines.push(t("quiz.why.listen", { word: w.en, th: w.th }));
    else lines.push(t("quiz.why.meaning", { word: w.en, th: w.th }));
    if (chosen && chosen !== w) lines.push(t(q.type === "meaning" ? "quiz.why.chosenTh" : "quiz.why.chosen", { chosen: chosen.en, chosenTh: chosen.th }));
    if (w.tip) lines.push(t("quiz.why.tip", { tip: w.tip }));
    return lines;
  }
  function prompt(q) {
    var w = q.w;
    if (q.type === "meaning") return h("p", { class: "q-prompt" }, [t("quiz.q.meaning", { word: w.en }), " ", speakBtn(w.en)]);
    if (q.type === "word") return h("p", { class: "q-prompt", text: t("quiz.q.word", { th: w.th }) });
    if (q.type === "listen") return h("div", { class: "q-prompt" }, [h("p", { text: t("quiz.q.listen") }),
      h("button", { type: "button", class: "btn btn-outline play-btn", "data-speak": w.en, "aria-label": t("quiz.play") }, [icon("sound"), h("span", { text: t("quiz.play") })])]);
    return h("div", { class: "q-prompt" }, [h("p", { text: t("quiz.q.blank") }), h("p", { class: "q-sentence" }, [en(blankOf(w))])]);
  }
  function quizView(el) {
    var q = quiz.qs[quiz.i];
    el.appendChild(backLink());
    el.appendChild(h("h2", { class: "set-h", text: t("quiz.title", { set: quiz.set.title }) }));
    el.appendChild(h("div", { class: "session-top" }, [h("span", { text: t("quiz.count", { i: quiz.i + 1, n: quiz.qs.length }) })]));
    el.appendChild(h("div", { class: "bar", role: "presentation" }, [h("span", { style: "width:" + Math.round(quiz.i / quiz.qs.length * 100) + "%" })]));
    var card = h("div", { class: "card quiz-card" }, [prompt(q)]);
    var list = h("div", { class: "options", role: "group" });
    q.options.forEach(function (o) {
      var state = !quiz.answered ? "" : o === q.w ? " is-right" : o === q.chosen ? " is-wrong" : " is-dim";
      list.appendChild(h("button", { type: "button", class: "option" + state, disabled: quiz.answered,
        lang: q.type === "meaning" ? null : "en", onclick: function () { answer(o); } }, [optionText(q, o)]));
    });
    card.appendChild(list);
    if (quiz.answered) {
      var ok = q.chosen === q.w;
      card.appendChild(h("div", { class: "feedback " + (ok ? "is-right" : "is-wrong"), role: "status", tabindex: "-1", id: "quiz-feedback" }, [
        h("p", { class: "feedback-title", text: (ok ? "✓ " : "✗ ") + t(ok ? "quiz.right" : "quiz.wrong") }),
        ok ? null : h("p", { class: "feedback-answer", text: t("quiz.answerWas", { answer: optionText(q, q.w) }) }),
        h("ul", { class: "why" }, explain(q, q.chosen).map(function (line) { return h("li", { text: line }); }))
      ]));
      var last = quiz.i === quiz.qs.length - 1;
      card.appendChild(h("button", { type: "button", class: "btn btn-primary btn-block", id: "quiz-next", text: t(last ? "quiz.finish" : "quiz.next"),
        onclick: function () { quiz.i++; quiz.answered = false; if (quiz.i >= quiz.qs.length) finishQuiz(); draw(); } }));
    }
    el.appendChild(card);
    if (q.type === "listen" && !quiz.answered && !q.played) { q.played = true; setTimeout(function () { Speech.speak(q.w.en); }, 250); }
  }
  function answer(o) {
    var q = quiz.qs[quiz.i];
    if (quiz.answered) return;
    q.chosen = o; quiz.answered = true;
    draw();
    var fb = document.getElementById("quiz-feedback");
    if (fb) fb.focus({ preventScroll: false });
  }
  function finishQuiz() {
    var score = quiz.qs.filter(function (q) { return q.chosen === q.w; }).length;
    quiz.done = true; quiz.score = score;
    Store.update("quiz", function (m) {
      var prev = m[quiz.set.id] || {};
      m[quiz.set.id] = { last: score, best: Math.max(score, prev.best || 0), n: quiz.qs.length, day: Stats.today() };
      return m;
    }, {});
    Stats.markStudied(Store);
  }
  function summaryView(el) {
    var n = quiz.qs.length, score = quiz.score;
    var band = score / n >= 0.8 ? "high" : score / n >= 0.5 ? "mid" : "low";
    var wrong = quiz.qs.filter(function (q) { return q.chosen !== q.w; });
    el.appendChild(backLink());
    el.appendChild(h("div", { class: "card summary-card" }, [
      h("h2", { text: t("quiz.sumTitle") }),
      h("p", { class: "score", text: t("quiz.score", { score: score, n: n }) }),
      h("p", { text: t("quiz.band." + band) }),
      h("div", { class: "set-actions" }, [
        h("button", { type: "button", class: "btn btn-primary", id: "quiz-again", text: t("quiz.again"), onclick: function () { buildQuiz(quiz.set); draw(); } }),
        wrong.length ? h("button", { type: "button", class: "btn btn-outline", id: "quiz-to-review", text: t("quiz.reviewWrong"), onclick: function () {
          var now = Date.now();
          Store.update("srs", function (m) {
            wrong.forEach(function (q) { var s = m[q.w.gid] || SRS.grade(null, 0, now); s.due = now; m[q.w.gid] = s; });
            return m;
          }, {});
          App.toast(t("quiz.reviewAdded", { n: wrong.length }));
          session = null;
          App.go("vocab/review");
        } }) : null
      ])
    ]));
    el.appendChild(h("h3", { class: "sum-h", text: t("quiz.sumHint") }));
    var ol = h("ol", { class: "sum-list" });
    quiz.qs.forEach(function (q) {
      var ok = q.chosen === q.w;
      var promptText = q.type === "meaning" ? t("quiz.q.meaning", { word: q.w.en }) : q.type === "word" ? t("quiz.q.word", { th: q.w.th })
        : q.type === "listen" ? t("quiz.q.listen") : blankOf(q.w);
      ol.appendChild(h("li", { class: "sum-item " + (ok ? "is-right" : "is-wrong") }, [
        h("p", { class: "sum-q" }, [h("span", { class: "mark", text: ok ? "✓ " + t("quiz.mark.right") : "✗ " + t("quiz.mark.wrong") }), " ",
          q.type === "blank" ? en(promptText) : promptText]),
        ok ? null : h("p", { class: "sum-yours", text: t("quiz.yours", { answer: optionText(q, q.chosen) }) }),
        h("p", { class: "sum-answer", text: t("quiz.answerWas", { answer: optionText(q, q.w) }) }),
        h("ul", { class: "why" }, explain(q, q.chosen).map(function (line) { return h("li", { text: line }); }))
      ]));
    });
    el.appendChild(ol);
  }

  /* keep the card in view on phones: the page title and notices sit above it */
  function focusTop(el) {
    var top = el.querySelector(".back-link");
    if (top && window.scrollY < top.getBoundingClientRect().top + window.scrollY - 80) top.scrollIntoView({ block: "start" });
  }

  /* ---------- router ---------- */
  var param = "";
  function draw() {
    var el = root();
    if (!el) return;
    clear(el);
    var dn = draftsNote(); if (dn) el.appendChild(dn);
    if (!sets.length) { el.appendChild(h("div", { class: "card" }, [h("p", { text: t("vocab.none") })])); return; }
    var parts = param.split("/");
    var s = parts[1] ? sets.filter(function (x) { return x.id === parts[1]; })[0] : null;
    if (parts[0] === "review") { reviewView(el); return focusTop(el); }
    if ((parts[0] === "set" || parts[0] === "quiz") && !s) { el.appendChild(backLink()); el.appendChild(h("p", { text: t("vocab.notFound") })); return; }
    if (parts[0] === "set") return browse(el, s);
    if (parts[0] === "quiz") {
      if (!quiz || quiz.set !== s) buildQuiz(s);
      if (quiz.done) return summaryView(el);
      quizView(el);
      if (!quiz.answered) focusTop(el);
      return;
    }
    overview(el);
  }
  function open(p) {
    var prev = param;
    param = p || "";
    if (param !== prev) { if (param !== "review") session = null; if (param.indexOf("quiz/") !== 0) quiz = null; }
    var el = root();
    load().then(draw, function () { clear(el); el.appendChild(errorBox(function () { open(param); })); });
  }

  /* home page "today" card */
  function home() {
    var card = document.getElementById("home-today");
    if (!card) return;
    load().then(function () {
      if (!sets.length) { card.hidden = true; return; }
      var q = today();
      var n = q.due.length + q.fresh.length;
      card.hidden = n === 0;
      document.getElementById("home-today-text").textContent = t("vocab.todayDue", { due: q.due.length, fresh: q.fresh.length });
    }, function () { card.hidden = true; });
  }

  /* keyboard on PC: Space/Enter shows the answer, 1–3 grade */
  document.addEventListener("keydown", function (e) {
    if (!session || param !== "review" || e.target.closest("input, textarea, select")) return;
    if (!session.shown && (e.key === " ") && document.getElementById("flash-show")) { e.preventDefault(); session.shown = true; draw(); }
    else if (session.shown && /^[123]$/.test(e.key)) { var b = document.querySelector('[data-grade="' + (+e.key - 1) + '"]'); if (b) b.click(); }
  });
  document.addEventListener("datachange", function () { sets = sets ? order(sets) : null; session = null; quiz = null; });

  window.Vocab = { _quiz: function () { return quiz; }, _session: function () { return session; }, reload: function () { sets = null; } };
  App.onRoute("vocab", open);
  App.onRoute("home", home);
})();
