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

  var UI = window.UI, h = UI.h, speakBtn = UI.speakBtn, icon = UI.icon, en = UI.en, shuffle = UI.shuffle, clear = UI.clear;
  function root() { return document.getElementById("vocab-root"); }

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
    var mine = App.interests.chosen();
    /* the learner's own areas first, then other sets that suit them, then the rest (e.g. children's sets for adults) */
    function score(s) {
      var tr = s.tracks || [];
      if (tr.some(function (x) { return x !== "core" && mine.indexOf(x) !== -1; })) return 0;
      return App.interests.fits(tr) ? 1 : 2;
    }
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
    /* PC (≥1024, owner 2026-12-17, roadmap item 12): today card and word counts side by side (.vocab-top); the counts
       (#vocab-stats) show only there. Sets are 2 columns (3 from 1440); the open set spans the row and lists its words. */
    var total = 0, known = 0, learning = 0;
    allWords().forEach(function (w) { total++; var st = srs[w.gid]; if (SRS.remembered(st)) known++; else if (st) learning++; });
    el.appendChild(h("div", { class: "vocab-top" }, [
      h("div", { class: "card today-card" }, [
        h("div", { class: "today-info" }, [
          h("h2", { text: t("vocab.today") }),
          h("p", { class: "today-count", text: n ? t("vocab.todayDue", { due: q.due.length, fresh: q.fresh.length }) : t("vocab.todayDone") }),
          h("p", { class: "hint", text: t("vocab.todayHint") })]),
        n ? h("a", { class: "btn btn-primary", href: "#vocab/review", text: t("vocab.start", { n: n }) }) : null
      ]),
      h("div", { class: "card vocab-stats", id: "vocab-stats", role: "group", "aria-label": t("vocab.statsLabel") }, [
        stat(known, "vocab.statKnown", "is-known"), stat(learning, "vocab.statLearning", "is-learning"), stat(total - known - learning, "vocab.statNew", "is-new")])
    ]));
    el.appendChild(h("h2", { class: "section-title", text: t("vocab.sets") }));
    /* owner 2026-12-03: sets start folded so the page stays short; tapping one opens it and folds the one open before */
    var grid = h("div", { class: "set-grid" });
    sets.forEach(function (s) {
      var rem = s.words.filter(function (w) { return SRS.remembered(srs[w.gid]); }).length;
      var pct = Math.round(rem / s.words.length * 100);
      var isOpen = openSet === s.id;
      var bodyId = "set-body-" + s.id;
      var card = h("div", { class: "card set-card" + (isOpen ? " is-open" : ""), "data-set": s.id });
      var body = h("div", { class: "set-body", id: bodyId }, [
        h("div", { class: "chips" }, UI.topicChips(s)),
        en(s.titleEn, "set-title-en"),
        h("p", { class: "set-meta", text: t("vocab.setRemembered", { a: rem, b: s.words.length }) }),
        h("div", { class: "bar", role: "presentation" }, [h("span", { style: "width:" + pct + "%" })]),
        h("ul", { class: "set-words", lang: "en" }, s.words.map(function (w) {
          var ok = SRS.remembered(srs[w.gid]);
          return h("li", { class: "set-word" + (ok ? " is-known" : "") }, [h("span", { class: "set-word-en", text: (ok ? "✓ " : "") + w.en }),
            h("span", { class: "set-word-th", lang: "th", text: w.th })]);
        })),
        h("div", { class: "set-actions" }, [
          h("a", { class: "btn btn-outline btn-sm", href: "#vocab/set/" + s.id, text: t("vocab.browse") }),
          h("a", { class: "btn btn-outline btn-sm", href: "#vocab/quiz/" + s.id, text: t("vocab.quiz") })
        ])
      ]);
      body.hidden = !isOpen;
      var head = h("button", { type: "button", class: "set-head", "aria-expanded": isOpen ? "true" : "false", "aria-controls": bodyId,
        onclick: function () { toggleSet(grid, s.id); } }, [
        h("span", { class: "chip chip-level", text: s.level }),
        h("span", { class: "set-head-text" }, [
          h("span", { class: "set-title", text: s.title }),
          h("span", { class: "set-head-meta", text: t("vocab.setWords", { n: s.words.length }) + (rem ? " · " + t("vocab.setRemembered", { a: rem, b: s.words.length }) : "") })
        ]),
        h("span", { class: "set-chev", "aria-hidden": "true" }),
        h("span", { class: "set-head-bar", "aria-hidden": "true" }, [h("span", { style: "width:" + pct + "%" })])
      ]);
      card.appendChild(head);
      card.appendChild(body);
      grid.appendChild(card);
    });
    el.appendChild(grid);
  }
  function stat(n, key, cls) {
    return h("p", { class: "vstat " + cls }, [h("b", { text: String(n) }), h("span", { text: t(key) })]);
  }
  var openSet = null;   /* the set card shown in full on the overview (only one at a time) */
  function toggleSet(grid, id) {
    openSet = openSet === id ? null : id;
    Array.prototype.forEach.call(grid.querySelectorAll(".set-card"), function (c) {
      var on = c.getAttribute("data-set") === openSet;
      c.classList.toggle("is-open", on);
      c.querySelector(".set-head").setAttribute("aria-expanded", on ? "true" : "false");
      c.querySelector(".set-body").hidden = !on;
    });
  }

  function backLink() { return h("a", { class: "text-link back-link", href: "#vocab", text: "‹ " + t("vocab.back") }); }

  function wordCard(w) {
    return h("li", { class: "word" }, [
      h("div", { class: "word-head" }, [
        en(w.en, "word-en"), speakBtn(w.en), speakBtn(w.en, true),
        h("span", { class: "word-pos", text: t("pos." + w.pos) }), UI.sportTag(w)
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

  /* lessons that use this set (their "vocab" field), so learners can switch between words and lessons */
  function lessonsBox(s) {
    var box = h("div", { class: "set-lessons", id: "set-lessons" });
    if (!window.Lessons) return box;
    Lessons.all().then(function (list) {
      var uses = list.filter(function (l) { return (l.vocab || []).indexOf(s.id) !== -1; });
      if (!uses.length) return;
      box.appendChild(h("p", { class: "set-lessons-h", text: t("vocab.lessonsHead") }));
      box.appendChild(h("ul", { class: "set-lessons-list" }, uses.map(function (l) {
        return h("li", {}, [h("a", { class: "text-link", href: "#lessons/" + l.id, text: l.title })]);
      })));
    }, function () {});
    return box;
  }
  function browse(el, s) {
    el.appendChild(backLink());
    el.appendChild(h("h2", { class: "set-h", text: s.title }));
    el.appendChild(en(s.titleEn, "set-title-en"));
    el.appendChild(h("div", { class: "set-actions" }, [h("a", { class: "btn btn-primary", href: "#vocab/quiz/" + s.id, text: t("vocab.quiz") })]));
    el.appendChild(lessonsBox(s));
    var ul = h("ul", { class: "word-list" });
    s.words.forEach(function (w) { ul.appendChild(wordCard(w)); });
    el.appendChild(ul);
  }

  /* ---------- review session (owner 2026-12-07: answer, don't self-grade) ----------
     Each word is a question: see the word → pick the meaning, see the meaning → pick the word, or hear it → pick the
     meaning (only with voices). A new word is shown once in full first ("learn"), then asked. Right/wrong is shown at
     once with why; the spaced-repetition grade comes from the answer: wrong = again (back in this session, 4 words
     later), right after a miss = hard, right = good. Streak badge for 2+ right in a row. */
  function startReview() {
    var q = today();
    session = { queue: q.due.concat(q.fresh), fresh: {}, i: 0, phase: null, q: null, right: 0, wrong: 0, done: 0,
      missed: {}, learned: {}, streak: 0, bestStreak: 0, k: 0 };
    q.fresh.forEach(function (id) { session.fresh[id] = true; });
  }
  function reviewQuestion(w, isNew) {
    var types = ["meaning", "word"];
    if (window.Speech && Speech.supported()) types.push("listen");
    var type = isNew ? "meaning" : types[session.k++ % types.length];
    var opts = pickDistractors(w, w.set.words, 3, true);
    if (opts.length < 3) opts = opts.concat(pickDistractors(w, allWords().filter(function (x) { return opts.indexOf(x) === -1; }), 3 - opts.length, true));
    return { type: type, w: w, options: shuffle([w].concat(opts)), chosen: null };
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
    var isNew = session.fresh[gid] && !srs[gid];
    if (!session.phase) session.phase = isNew && !session.learned[gid] ? "learn" : "ask";
    if (session.phase === "ask" && (!session.q || session.q.w !== w)) session.q = reviewQuestion(w, isNew);
    el.appendChild(backLink());
    el.appendChild(h("div", { class: "session-top" }, [
      h("span", { text: t("review.count", { i: session.i + 1, n: session.queue.length }) }),
      session.streak >= 2 ? UI.streak(t("lessons.streak", { n: session.streak })) : null,
      isNew ? h("span", { class: "chip chip-new", text: t("review.new") }) : null
    ]));
    el.appendChild(h("div", { class: "bar", role: "presentation" }, [h("span", { style: "width:" + Math.round(session.i / session.queue.length * 100) + "%" })]));

    if (session.phase === "learn") {
      /* a new word: everything about it once, then the question */
      el.appendChild(h("div", { class: "card flash is-shown review-learn" }, [
        h("p", { class: "hint", text: t("review.learnHint") }),
        h("div", { class: "flash-front" }, [en(w.en, "flash-word"), h("div", { class: "flash-speak" }, [speakBtn(w.en), speakBtn(w.en, true)]),
          h("span", { class: "word-pos", text: t("pos." + w.pos) }), UI.sportTag(w)]),
        wordBack(w),
        h("button", { type: "button", class: "btn btn-primary btn-block", id: "review-try", text: t("review.try"),
          onclick: function () { session.learned[gid] = true; session.phase = "ask"; draw(); } })
      ]));
      return;
    }

    var q = session.q, answered = session.phase === "answered";
    var card = h("div", { class: "card quiz-card review-card" }, [prompt(q)]);
    var list = h("div", { class: "options", role: "group", "aria-label": t("review.pick") });
    q.options.forEach(function (o, k) {
      var state = !answered ? "" : o === q.w ? " is-right" : o === q.chosen ? " is-wrong" : " is-dim";
      list.appendChild(h("button", { type: "button", class: "option" + state, disabled: answered, "data-key": String(k + 1),
        lang: q.type === "meaning" || q.type === "listen" ? null : "en", onclick: function () { reviewAnswer(gid, o); } },
        [h("span", { class: "opt-key", "aria-hidden": "true", text: String(k + 1) }), optionText(reviewOpt(q), o)]));
    });
    card.appendChild(list);
    if (answered) {
      var ok = q.chosen === q.w;
      var when = q.next.minutes ? t("review.min", { n: q.next.minutes }) : t("review.day", { n: q.next.days });
      card.appendChild(h("div", { class: "feedback " + (ok ? "is-right" : "is-wrong") + (q.fresh ? " is-fresh" : ""), role: "status", tabindex: "-1", id: "review-feedback" }, [
        h("p", { class: "feedback-title" }, [UI.markIcon(ok), t(ok ? "quiz.right" : "quiz.wrong"),
          ok && session.streak >= 2 ? UI.streak(t("lessons.streak", { n: session.streak })) : null]),
        ok ? null : h("p", { class: "feedback-answer", text: t("quiz.answerWas", { answer: optionText(reviewOpt(q), q.w) }) }),
        h("ul", { class: "why" }, explain(reviewOpt(q), q.chosen).map(function (line) { return h("li", { text: line }); })),
        h("div", { class: "review-word" }, [h("p", {}, [en(w.ex), " ", speakBtn(w.ex)]), h("p", { class: "muted", text: w.exTh })]),
        h("p", { class: "review-next-in", text: ok ? t("review.nextIn", { when: when }) : t("review.again") })
      ]));
      q.fresh = false;
      card.appendChild(h("button", { type: "button", class: "btn btn-primary btn-block", id: "review-next", text: t("quiz.next"),
        onclick: nextWord }));
    }
    el.appendChild(card);
    if (q.type === "listen" && !answered && !q.played) { q.played = true; setTimeout(function () { Speech.speak(q.w.en); }, 250); }
  }
  /* the listening question asks for the meaning, so its options show Thai */
  function reviewOpt(q) { return q.type === "listen" ? { type: "meaning", w: q.w } : q; }
  function wordBack(w) {
    return h("div", { class: "flash-back" }, [
      h("p", { class: "flash-th", text: w.th }),
      h("p", {}, [en(w.ex), " ", speakBtn(w.ex)]),
      h("p", { class: "muted", text: w.exTh }),
      w.usuk ? h("p", { class: "word-note" }, [h("strong", { text: t("vocab.usuk") + ": " }), w.usuk]) : null,
      w.tip ? h("p", { class: "word-note word-tip" }, [h("strong", { text: t("vocab.tip") + ": " }), w.tip]) : null
    ]);
  }
  function reviewAnswer(gid, o) {
    var q = session.q;
    if (session.phase !== "ask") return;
    var ok = o === q.w;
    var g = !ok ? 0 : session.missed[gid] ? 1 : 2;
    var now = Date.now();
    var isNew = !(Store.get("srs", {}) || {})[gid];
    q.next = SRS.preview((Store.get("srs", {}) || {})[gid], now)[g];
    Store.update("srs", function (m) { m[gid] = SRS.grade(m[gid], g, now); return m; }, {});
    if (isNew) Store.update("srsNew", function (log) {
      var day = Stats.today();
      return { day: day, count: (log && log.day === day ? log.count : 0) + 1 };
    }, null);
    Stats.markStudied(Store);
    q.chosen = o; q.fresh = true; q.grade = g;
    if (ok) { session.right++; session.streak++; session.bestStreak = Math.max(session.bestStreak, session.streak); }
    else {
      session.wrong++; session.streak = 0; session.missed[gid] = true;
      session.queue.splice(Math.min(session.i + 5, session.queue.length), 0, gid); /* see it again soon */
    }
    session.done++;
    session.phase = "answered";
    draw();
    var fb = document.getElementById("review-feedback");
    if (fb) fb.focus({ preventScroll: false });
  }
  function nextWord() { session.i++; session.phase = null; session.q = null; draw(); }
  function reviewDone(el) {
    var words = session.queue.filter(function (g, i, a) { return a.indexOf(g) === i; }).length;
    var n = session.right + session.wrong;
    var k = !n ? 1 : session.right / n >= 0.8 ? 3 : session.right / n >= 0.5 ? 2 : 1;
    el.appendChild(h("div", { class: "card done-card summary-card stars-" + k }, [
      h("h2", { text: t("review.doneTitle") }),
      h("span", { class: "stars stars-lg", role: "img", "aria-label": t("lessons.stars", { n: k }) },
        [1, 2, 3].map(function (i) { return h("span", { class: "star" + (i <= k ? " is-on" : ""), "aria-hidden": "true", text: "★" }); })),
      k === 3 ? h("span", { class: "burst", "aria-hidden": "true" }, [1, 2, 3, 4, 5, 6, 7, 8].map(function () { return h("i"); })) : null,
      h("p", { text: t("review.doneText", { n: words }) }),
      h("p", { class: "muted", text: t("review.doneScore", { right: session.right, wrong: session.wrong }) }),
      session.bestStreak >= 2 ? h("p", { class: "sum-streak", text: t("lessons.bestStreak", { n: session.bestStreak }) }) : null,
      session.wrong ? h("p", { class: "hint", text: t("review.doneWrong") }) : null,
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
        h("p", { class: "feedback-title" }, [UI.markIcon(ok), t(ok ? "quiz.right" : "quiz.wrong")]),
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

  /* keyboard on PC: 1–4 pick an option; Space/Enter goes on (learn card → question, feedback → next word) */
  document.addEventListener("keydown", function (e) {
    if (!session || param !== "review" || e.target.closest("input, textarea, select")) return;
    if (session.phase === "ask" && /^[1-4]$/.test(e.key)) {
      var b = document.querySelector('.review-card .option[data-key="' + e.key + '"]'); if (b) { e.preventDefault(); b.click(); }
    } else if ((e.key === " " || e.key === "Enter") && !e.target.closest("button, a")) {
      var go = document.getElementById(session.phase === "learn" ? "review-try" : "review-next");
      if (go) { e.preventDefault(); go.click(); }
    }
  });
  document.addEventListener("datachange", function () { sets = sets ? order(sets) : null; session = null; quiz = null; });

  window.Vocab = { _quiz: function () { return quiz; }, _session: function () { return session; }, reload: function () { sets = null; },
    /* for the home page and progress: today's queue and the loaded sets (null when there are none) */
    today: function () { return load().then(function () { return sets.length ? today() : null; }); },
    sets: function () { return load(); } };
  App.onRoute("vocab", open);
})();
