/* lesson.js — lessons page: list by level with a recommended next lesson (#lessons) and one lesson
   (#lessons/<id>): goals, phrases, grammar (Thai way ✗ / English ✓), pronunciation, dialogue, practice,
   task with a model answer and self-check, and an AI practice prompt to copy.
   Practice runs one item at a time; every answer is explained (why right / why wrong), then a summary.
   Learner data: Store "lessons" {id: {done, score, n, best, day}}. */
(function () {
  "use strict";
  var App = window.App, Store = window.Store, Stats = window.Stats, Check = window.Check, UI = window.UI;
  var t = App.t, h = UI.h, en = UI.en, speakBtn = UI.speakBtn, shuffle = UI.shuffle, clear = UI.clear;
  var LEVELS = (App.config.levels || ["S", "A1", "A2", "B1"]);
  var lessons = null;
  var param = "";
  var run = null; /* practice state of the open lesson */

  function root() { return document.getElementById("lessons-root"); }
  function levelName(l) { return l === "S" ? t("level.S") : l; }
  function load() {
    if (lessons) return Promise.resolve(lessons);
    return Content.list("lesson").then(function (list) {
      lessons = list.sort(function (a, b) { return LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level); });
      return lessons;
    });
  }
  function progress() { return Store.get("lessons", {}) || {}; }
  function mine(l) {
    var tr = Store.get("tracks", []) || [];
    return !tr.length || (l.tracks || []).indexOf("core") !== -1 || (l.tracks || []).some(function (x) { return tr.indexOf(x) !== -1; });
  }
  /* next lesson: lowest level first; within a level, the learner's tracks first; skip finished ones */
  function nextLesson() {
    var p = progress();
    var open = lessons.filter(function (l) { return !(p[l.id] && p[l.id].done); });
    var placed = Store.get("placement", null);
    var from = placed ? Math.max(0, LEVELS.indexOf(placed.start || (placed.level === "B2" ? "B1" : placed.level))) : 0;
    var ranked = open.map(function (l, i) {
      var lv = LEVELS.indexOf(l.level);
      return { l: l, k: (lv < from ? 100 : 0) + lv * 10 + (mine(l) ? 0 : 5), i: i };
    }).sort(function (a, b) { return a.k - b.k || a.i - b.i; });
    return ranked.length ? ranked[0].l : null;
  }
  function chips(l) {
    return h("div", { class: "chips" }, [h("span", { class: "chip chip-level", text: levelName(l.level) })]
      .concat((l.tracks || []).filter(function (x) { return x !== "core"; }).map(function (x) { return h("span", { class: "chip", text: t("track." + x) }); })));
  }
  function backLink() { return h("a", { class: "text-link back-link", href: "#lessons", text: "‹ " + t("lessons.back") }); }
  function draftsNote() { return Content.drafts() ? h("p", { class: "notice notice-warn", text: t("vocab.drafts") }) : null; }

  /* ---------- list ---------- */
  function prepLink(l) {
    var p = h("p", { class: "prep-link" });
    linkedSets(l).then(function (list) {
      if (list[0]) p.appendChild(h("a", { class: "text-link", href: "#vocab/set/" + list[0].id, text: t("lessons.vocabPrep", { title: list[0].title }) }));
    });
    return p;
  }
  function list(el) {
    var p = progress();
    var next = nextLesson();
    el.appendChild(h("div", { class: "card today-card" }, next ? [
      h("h2", { text: t("lessons.next") }),
      chips(next),
      h("p", { class: "today-count", text: next.title }),
      en(next.titleEn, "set-title-en"),
      h("a", { class: "btn btn-primary", href: "#lessons/" + next.id, text: t("lessons.start") }),
      prepLink(next),
      h("p", { class: "hint", text: t("lessons.nextHint") })
    ] : [h("p", { text: t("lessons.allDone") })]));
    LEVELS.forEach(function (lv) {
      var group = lessons.filter(function (l) { return l.level === lv; });
      if (!group.length) return;
      el.appendChild(h("h2", { class: "section-title", text: t("lessons.levelHead", { level: levelName(lv) }) }));
      var ul = h("ul", { class: "lesson-list" });
      group.forEach(function (l) {
        var st = p[l.id];
        ul.appendChild(h("li", {}, [h("a", { class: "card lesson-card" + (st && st.done ? " is-done" : ""), href: "#lessons/" + l.id }, [
          chips(l),
          h("span", { class: "lesson-title", text: l.title }),
          en(l.titleEn, "set-title-en"),
          h("span", { class: "lesson-meta", text: t("lessons.minutes", { n: l.minutes || 15 }) +
            (st && st.done ? " · ✓ " + t("lessons.done") + " · " + t("lessons.best", { score: st.best, n: st.n }) : "") })
        ])]));
      });
      el.appendChild(ul);
    });
  }

  /* ---------- one lesson ---------- */
  var render = {
    intro: function (s) { return h("p", { class: "lead lesson-intro", text: s.text }); },
    phrases: function (s) {
      return h("section", { class: "card" }, [h("h3", { text: s.title }), h("ul", { class: "phrase-list" }, s.items.map(function (it) {
        return h("li", { class: "phrase" }, [
          h("div", { class: "phrase-en" }, [en(it.en), h("span", { class: "speak-group" }, [speakBtn(it.en), speakBtn(it.en, true)])]),
          h("p", { class: "phrase-th", text: it.th }),
          it.note ? h("p", { class: "word-note", text: it.note }) : null
        ]);
      }))]);
    },
    grammar: function (s) {
      return h("section", { class: "card" }, [h("h3", { text: s.title }), h("p", { text: s.text }),
        h("ul", { class: "compare-list" }, s.compare.map(function (c) {
          return h("li", { class: "compare" }, [
            h("p", { class: "cmp-wrong" }, [h("span", { class: "cmp-label", text: "✗ " + t("lessons.wrong") }), en(c.wrong, "cmp-text")]),
            h("p", { class: "cmp-right" }, [h("span", { class: "cmp-label", text: "✓ " + t("lessons.right") }), en(c.right, "cmp-text"), speakBtn(c.right)]),
            h("p", { class: "cmp-why", text: c.why })
          ]);
        }))]);
    },
    pron: function (s) {
      return h("section", { class: "card" }, [h("h3", { text: s.title }), h("p", { text: s.text }),
        h("p", { class: "hint", text: t("lessons.repeat") }),
        h("ul", { class: "phrase-list" }, s.items.map(function (it) {
          return h("li", { class: "phrase" }, [h("div", { class: "phrase-en" }, [en(it.en), h("span", { class: "speak-group" }, [speakBtn(it.en), speakBtn(it.en, true)])]),
            it.note ? h("p", { class: "phrase-th pron-note", text: it.note }) : null]);
        }))]);
    },
    dialogue: function (s) {
      return h("section", { class: "card" }, [h("h3", { text: s.title }), h("ol", { class: "dialogue" }, s.lines.map(function (ln) {
        return h("li", { class: "line" }, [
          ln.who ? h("span", { class: "who", text: ln.who }) : null,
          h("div", { class: "line-body" }, [
            h("p", { class: "line-en" }, [en(ln.en), speakBtn(ln.en.replace(/\n/g, " "))]),
            h("p", { class: "muted line-th", text: ln.th })
          ])
        ]);
      })),
      /* explanation under the dialogue (not a line anyone says): Thai text, optional English example with voice */
      s.note ? h("div", { class: "dialogue-note" }, [
        h("p", { text: s.note.text }),
        s.note.en ? h("p", { class: "line-en" }, [en(s.note.en), speakBtn(s.note.en)]) : null
      ]) : null]);
    },
    practice: function (s, lesson) {
      var box = h("section", { class: "card practice", id: "practice" });
      drawPractice(box, s, lesson);
      return box;
    },
    task: function (s) {
      return h("section", { class: "card" }, [
        h("h3", { text: s.title || t("lessons.task") }),
        h("p", { text: s.prompt }),
        h("label", { class: "field-label", for: "task-text", text: t("lessons.taskWrite") }),
        h("textarea", { id: "task-text", class: "task-text", rows: "5", lang: "en", spellcheck: "true" }),
        h("details", { class: "model" }, [h("summary", { text: t("lessons.model") }),
          h("div", { class: "model-body" }, s.model.map(function (line) { return h("p", {}, [en(line)]); }))]),
        h("p", { class: "field-label", text: t("lessons.checklist") }),
        h("ul", { class: "checklist" }, s.checklist.map(function (c, i) {
          return h("li", {}, [h("label", { class: "check" }, [h("input", { type: "checkbox" }), h("span", { text: c })])]);
        }))
      ]);
    },
    ai: function (s) {
      var pre = h("pre", { class: "ai-prompt", lang: "en", text: s.prompt });
      return h("section", { class: "card ai-card" }, [
        h("h3", { text: s.title }),
        h("p", { class: "hint hint-warn", text: t("lessons.aiNote") }),
        pre,
        h("button", { type: "button", class: "btn btn-outline", "data-copy": "", onclick: function (e) {
          UI.copy(s.prompt, pre).then(function (ok) { App.toast(t(ok ? "lessons.copied" : "lessons.copyFail")); });
        }, text: t("lessons.copy") })
      ]);
    }
  };

  function lessonView(el, l) {
    el.appendChild(backLink());
    el.appendChild(chips(l));
    el.appendChild(h("h2", { class: "lesson-h", text: l.title }));
    el.appendChild(en(l.titleEn, "set-title-en"));
    el.appendChild(h("p", { class: "lesson-meta", text: t("lessons.minutes", { n: l.minutes || 15 }) }));
    el.appendChild(h("div", { class: "card goals" }, [h("h3", { text: t("lessons.goals") }),
      h("ul", {}, l.goals.map(function (g) { return h("li", { text: g }); }))]));
    if ((l.vocab || []).length) el.appendChild(vocabCard(l));
    l.sections.forEach(function (s) { if (render[s.kind]) el.appendChild(render[s.kind](s, l)); });
    var next = nextAfter(l);
    if (next) el.appendChild(h("a", { class: "btn btn-outline btn-block next-lesson", href: "#lessons/" + next.id, text: t("lessons.toNext") + ": " + next.title }));
  }
  /* the lesson's vocabulary sets (lesson field "vocab": [set ids]) — learners can switch between the lesson and its words.
     Filled once Vocab has loaded; sets the learner cannot see (drafts) are left out, an empty card is removed. */
  function linkedSets(l) {
    if (!window.Vocab || !(l.vocab || []).length) return Promise.resolve([]);
    return Vocab.sets().then(function (all) {
      return l.vocab.map(function (id) { return all.filter(function (s) { return s.id === id; })[0]; }).filter(Boolean);
    }, function () { return []; });
  }
  function vocabCard(l) {
    var ul = h("ul", { class: "vocab-links" });
    var card = h("section", { class: "card lesson-vocab", id: "lesson-vocab" }, [h("h3", { text: t("lessons.vocabHead") }),
      h("p", { class: "hint", text: t("lessons.vocabHint") }), ul]);
    linkedSets(l).then(function (list) {
      if (!list.length) { if (card.parentNode) card.parentNode.removeChild(card); return; }
      list.forEach(function (s) {
        ul.appendChild(h("li", { class: "vocab-link" }, [
          h("span", { class: "vocab-link-title", text: s.title }),
          h("span", { class: "lesson-meta", text: t("vocab.setWords", { n: s.words.length }) }),
          h("span", { class: "set-actions" }, [
            h("a", { class: "btn btn-outline btn-sm", href: "#vocab/set/" + s.id, text: t("vocab.browse") }),
            h("a", { class: "btn btn-outline btn-sm", href: "#vocab/quiz/" + s.id, text: t("vocab.quiz") })])
        ]));
      });
    });
    return card;
  }
  function nextAfter(l) { var i = lessons.indexOf(l); return lessons[i + 1] || null; }

  /* ---------- practice ---------- */
  function newRun(s, lesson) {
    var voice = window.Speech && Speech.supported();
    var items = s.items.filter(function (it) { return it.type !== "listen" || voice; });
    run = { lesson: lesson, items: items, skipped: s.items.length - items.length, i: -1, answers: [], state: null };
  }
  function drawPractice(box, s, lesson) {
    clear(box);
    if (!run || run.lesson !== lesson) newRun(s, lesson);
    box.appendChild(h("h3", { text: t("lessons.practice") }));
    if (run.i === -1) {
      box.appendChild(h("p", { text: t("lessons.practiceIntro", { n: run.items.length }) }));
      if (run.skipped) box.appendChild(h("p", { class: "hint", text: t("lessons.skipListen", { n: run.skipped }) }));
      box.appendChild(h("button", { type: "button", class: "btn btn-primary", id: "practice-start", text: t("lessons.startPractice"),
        onclick: function () { run.i = 0; run.state = null; redraw(box, s, lesson); } }));
      return;
    }
    if (run.i >= run.items.length) return summary(box, s, lesson);
    var it = run.items[run.i];
    box.appendChild(h("div", { class: "session-top" }, [h("span", { text: t("lessons.count", { i: run.i + 1, n: run.items.length }) })]));
    box.appendChild(h("div", { class: "bar", role: "presentation" }, [h("span", { style: "width:" + Math.round(run.i / run.items.length * 100) + "%" })]));
    box.appendChild(h("p", { class: "q-prompt", text: it.q }));
    var answered = run.answers.length > run.i;
    exercise[it.type](box, it, answered ? run.answers[run.i] : null, function (ans) {
      run.answers[run.i] = ans;
      redraw(box, s, lesson);
      var fb = document.getElementById("ex-feedback"); if (fb) fb.focus();
    });
    if (answered) {
      var a = run.answers[run.i];
      box.appendChild(feedback(it, a, "ex-feedback"));
      var last = run.i === run.items.length - 1;
      box.appendChild(h("button", { type: "button", class: "btn btn-primary btn-block", id: "ex-next", text: t(last ? "quiz.finish" : "quiz.next"),
        onclick: function () {
          run.i++; run.state = null;
          if (run.i >= run.items.length) finish(lesson);
          redraw(box, s, lesson);
          box.scrollIntoView({ block: "start" });
        } }));
    }
  }
  function redraw(box, s, lesson) { drawPractice(box, s, lesson); }

  function correctText(it) {
    if (it.type === "choice" || it.type === "listen") return it.options[it.answer].text;
    if (it.type === "fill") return it.sentence.replace("___", it.answers[0]);
    if (it.type === "order") return it.answer;
    return it.pairs.map(function (p) { return p[0] + " = " + p[1]; }).join(" · ");
  }
  function yourText(it, a) {
    if (!a) return t("lessons.noAnswer");
    if (it.type === "choice" || it.type === "listen") return it.options[a.pick].text;
    if (it.type === "fill") return a.text || t("lessons.noAnswer");
    if (it.type === "order") return a.tokens.join(" ");
    return it.pairs.map(function (p, i) { return p[0] + " = " + (a.picks[i] === undefined ? "?" : it.pairs[a.picks[i]][1]); }).join(" · ");
  }
  /* explanation lines: why the right answer is right, and why the learner's answer was wrong */
  function why(it, a) {
    var lines = [];
    if (!a.ok) {
      if ((it.type === "choice" || it.type === "listen") && it.options[a.pick].why) lines.push(it.options[a.pick].why);
      if (it.type === "match") it.pairs.forEach(function (p, i) { if (a.picks[i] !== i) lines.push(t("lessons.matchWrong", { left: p[0], right: p[1] })); });
    }
    lines.push(it.explain);
    return lines;
  }
  function feedback(it, a, id) {
    return h("div", { class: "feedback " + (a.ok ? "is-right" : "is-wrong"), role: "status", tabindex: "-1", id: id }, [
      h("p", { class: "feedback-title", text: (a.ok ? "✓ " : "✗ ") + t(a.ok ? "quiz.right" : "quiz.wrong") }),
      a.ok ? null : h("p", { class: "feedback-answer" }, [t("quiz.answerWas", { answer: "" }), en(correctText(it))]),
      h("ul", { class: "why" }, why(it, a).map(function (line) { return h("li", { text: line }); }))
    ]);
  }

  var exercise = {
    choice: function (box, it, a, done) {
      var list = h("div", { class: "options", role: "group" });
      if (!run.state || !run.state.optionOrder) run.state = { optionOrder: shuffle(it.options.map(function (o, k) { return k; })) };
      run.state.optionOrder.forEach(function (i) {
        var o = it.options[i];
        var cls = !a ? "" : i === it.answer ? " is-right" : i === a.pick ? " is-wrong" : " is-dim";
        list.appendChild(h("button", { type: "button", class: "option" + cls, disabled: !!a, lang: /[฀-๿]/.test(o.text) ? null : "en",
          onclick: function () { done({ pick: i, ok: i === it.answer }); } }, [o.text]));
      });
      box.appendChild(list);
    },
    listen: function (box, it, a, done) {
      box.appendChild(h("button", { type: "button", class: "btn btn-outline play-btn", "data-speak": it.say, "aria-label": t("quiz.play") },
        [UI.icon("sound"), h("span", { text: t("quiz.play") })]));
      if (!a && run.played !== run.i) { run.played = run.i; setTimeout(function () { Speech.speak(it.say); }, 250); }
      exercise.choice(box, it, a, done);
    },
    fill: function (box, it, a, done) {
      var parts = it.sentence.split("___");
      var input = h("input", { type: "text", class: "fill-input", id: "fill-input", lang: "en", autocomplete: "off", autocapitalize: "off",
        spellcheck: "false", "aria-label": t("lessons.typeHere"), disabled: !!a });
      if (a) input.value = a.text;
      var form = h("form", { class: "fill-form", onsubmit: function (e) {
        e.preventDefault();
        if (a) return;
        done({ text: input.value.trim(), ok: Check.fill(input.value, it.answers) });
      } }, [h("p", { class: "q-sentence fill-sentence", lang: "en" }, [parts[0], input, parts[1] || ""]),
        a ? null : h("button", { type: "submit", class: "btn btn-outline", id: "ex-check", text: t("lessons.check") })]);
      box.appendChild(form);
      if (!a) setTimeout(function () { input.focus({ preventScroll: true }); }, 0);
    },
    order: function (box, it, a, done) {
      var words = Check.tiles(it.answer);
      if (!run.state) run.state = { bank: Check.scramble(words).map(function (w, i) { return { w: w, k: i }; }), line: [] };
      var st = run.state;
      var line = h("div", { class: "order-line" + (st.line.length ? "" : " is-empty"), lang: "en" },
        st.line.length ? st.line.map(function (x, i) {
          return h("button", { type: "button", class: "token token-in", disabled: !!a, onclick: function () {
            st.line.splice(i, 1); st.bank.push(x); drawOrder();
          } }, [x.w]);
        }) : [h("span", { class: "muted", lang: "th", text: t("lessons.orderEmpty") })]);
      var bank = h("div", { class: "order-bank", lang: "en" }, st.bank.map(function (x, i) {
        return h("button", { type: "button", class: "token", disabled: !!a, onclick: function () {
          st.bank.splice(i, 1); st.line.push(x); drawOrder();
        } }, [x.w]);
      }));
      function drawOrder() { redraw(box, sectionOf(run.lesson), run.lesson); }
      box.appendChild(h("p", { class: "hint", text: t("lessons.orderHint") }));
      box.appendChild(line);
      if (!a) {
        box.appendChild(bank);
        box.appendChild(h("div", { class: "set-actions" }, [
          h("button", { type: "button", class: "btn btn-outline", id: "ex-check", disabled: st.bank.length > 0, text: t("lessons.check"), onclick: function () {
            var tokens = st.line.map(function (x) { return x.w; });
            done({ tokens: tokens, ok: Check.order(tokens, it.answer, it.also) });
          } }),
          st.line.length ? h("button", { type: "button", class: "btn-link", text: t("lessons.orderReset"), onclick: function () {
            run.state = null; drawOrder();
          } }) : null
        ]));
      }
    },
    match: function (box, it, a, done) {
      if (!run.state) run.state = { order: shuffle(it.pairs.map(function (p, i) { return i; })), picks: {} };
      var st = run.state;
      var rows = it.pairs.map(function (p, i) {
        var sel = h("select", { class: "match-select", id: "match-" + i, disabled: !!a, "aria-label": p[0] + " — " + t("lessons.matchPick") },
          [h("option", { value: "", text: t("lessons.matchPick") })].concat(st.order.map(function (j) {
            return h("option", { value: String(j), text: it.pairs[j][1] });
          })));
        var cur = a ? a.picks[i] : st.picks[i];
        if (cur !== undefined) sel.value = String(cur);
        sel.addEventListener("change", function () { if (sel.value === "") delete st.picks[i]; else st.picks[i] = +sel.value; checkReady(); });
        var cls = !a ? "" : a.picks[i] === i ? " is-right" : " is-wrong";
        return h("div", { class: "match-row" + cls }, [h("label", { class: "match-left", for: "match-" + i, lang: "en", text: p[0] }), sel]);
      });
      box.appendChild(h("div", { class: "match" }, rows));
      var btn = null;
      function checkReady() { if (btn) btn.disabled = Object.keys(st.picks).length < it.pairs.length; }
      if (!a) {
        btn = h("button", { type: "button", class: "btn btn-outline", id: "ex-check", text: t("lessons.check"), onclick: function () {
          var picks = {}; Object.keys(st.picks).forEach(function (k) { picks[k] = st.picks[k]; });
          done({ picks: picks, ok: Check.match(picks, it.pairs.length) });
        } });
        box.appendChild(btn);
        checkReady();
      }
    }
  };
  function sectionOf(lesson) { return lesson.sections.filter(function (s) { return s.kind === "practice"; })[0]; }

  function finish(lesson) {
    var score = run.answers.filter(function (a) { return a && a.ok; }).length;
    var n = run.items.length;
    Store.update("lessons", function (m) {
      var prev = m[lesson.id] || {};
      m[lesson.id] = { done: true, score: score, n: n, best: Math.max(score, prev.best || 0), day: Stats.today() };
      return m;
    }, {});
    Stats.markStudied(Store);
    App.toast(t("lessons.doneToast"));
  }
  function summary(box, s, lesson) {
    var n = run.items.length;
    var score = run.answers.filter(function (a) { return a && a.ok; }).length;
    var band = score / n >= 0.8 ? "high" : score / n >= 0.5 ? "mid" : "low";
    box.appendChild(h("div", { class: "summary-card" }, [
      h("h4", { class: "sum-title", text: t("lessons.finishTitle") }),
      h("p", { class: "score", text: t("quiz.score", { score: score, n: n }) }),
      h("p", { text: t("lessons.band." + band) }),
      h("button", { type: "button", class: "btn btn-outline", id: "practice-again", text: t("lessons.again"), onclick: function () {
        run = null; newRun(s, lesson); run.i = 0; redraw(box, s, lesson);
      } })
    ]));
    if ((lesson.vocab || []).length) box.appendChild(h("p", { class: "sum-vocab" }, [h("a", { class: "text-link", href: "#lesson-vocab",
      onclick: function (e) { e.preventDefault(); var c = document.getElementById("lesson-vocab"); if (c) c.scrollIntoView({ block: "start" }); },
      text: t("lessons.vocabAfter") })]));
    box.appendChild(h("p", { class: "sum-h", text: t("quiz.sumHint") }));
    box.appendChild(h("ol", { class: "sum-list" }, run.items.map(function (it, i) {
      var a = run.answers[i] || { ok: false };
      return h("li", { class: "sum-item " + (a.ok ? "is-right" : "is-wrong") }, [
        h("p", { class: "sum-q" }, [h("span", { class: "mark", text: a.ok ? "✓ " + t("quiz.mark.right") : "✗ " + t("quiz.mark.wrong") }), " ", it.q]),
        a.ok ? null : h("p", { class: "sum-yours" }, [t("quiz.yours", { answer: "" }), en(yourText(it, run.answers[i]))]),
        h("p", { class: "sum-answer" }, [t("quiz.answerWas", { answer: "" }), en(correctText(it))]),
        h("ul", { class: "why" }, why(it, a).map(function (line) { return h("li", { text: line }); }))
      ]);
    })));
  }

  /* ---------- router ---------- */
  function draw() {
    var el = root();
    if (!el) return;
    clear(el);
    var dn = draftsNote(); if (dn) el.appendChild(dn);
    if (!lessons.length) { el.appendChild(h("div", { class: "card" }, [h("p", { text: t("lessons.none") })])); return; }
    if (!param) return list(el);
    var l = lessons.filter(function (x) { return x.id === param; })[0];
    if (!l) { el.appendChild(backLink()); el.appendChild(h("p", { text: t("lessons.notFound") })); return; }
    lessonView(el, l);
  }
  function open(p) {
    if ((p || "") !== param) run = null;
    param = p || "";
    var el = root();
    load().then(draw, function () {
      clear(el);
      el.appendChild(h("div", { class: "card" }, [h("p", { text: t("lessons.loadError") }),
        h("button", { type: "button", class: "btn btn-outline", text: t("vocab.retry"), onclick: function () { open(param); } })]));
    });
  }

  document.addEventListener("datachange", function () { run = null; });
  window.Lessons = { _run: function () { return run; }, reload: function () { lessons = null; },
    /* the recommended next lesson (used by the placement result) */
    next: function () { return load().then(function () { return lessons.length ? nextLesson() : null; }); },
    all: function () { return load(); } };
  App.onRoute("lessons", open);
})();
