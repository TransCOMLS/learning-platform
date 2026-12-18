/* lesson.js — lessons page: list by level with a recommended next lesson (#lessons) and one lesson
   (#lessons/<id>): goals, phrases, grammar (Thai way ✗ / English ✓), pronunciation, dialogue, practice,
   task with a model answer and self-check, and an AI practice prompt to copy.
   Practice runs one item at a time; every answer is explained (why right / why wrong), then a summary.
   Interactive parts (owner 2026-12-07: lessons should feel interactive and fun): phrases can hide the Thai to guess
   first; grammar is "spot the mistake" (the right sentence opens on tap); dialogues are chat bubbles with "play all"
   and role-play (the learner's lines are hidden, the app pauses for them to speak, then shows the line); practice
   counts right answers in a row and gives 1–3 stars (from the score; best stars on the lesson list); matching is
   tap-to-pair; the task says when every self-check box is ticked.
   Learner data: Store "lessons" {id: {done, score, n, best, day}} — stars are worked out from best / n, never stored. */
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
  function mine(l) { return App.interests.fits(l.tracks); }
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
      .concat(UI.topicChips(l)));
  }
  /* stars for a practice score: every finished practice earns one; ≥ 50 % two; ≥ 80 % three */
  function starsFor(score, n) { var r = n ? score / n : 0; return r >= 0.8 ? 3 : r >= 0.5 ? 2 : 1; }
  function starRow(k, cls) {
    return h("span", { class: "stars " + (cls || ""), role: "img", "aria-label": t("lessons.stars", { n: k }) },
      [1, 2, 3].map(function (i) { return h("span", { class: "star" + (i <= k ? " is-on" : ""), "aria-hidden": "true", text: "★" }); }));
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
    /* PC (≥1024): the suggested lesson is a wide banner, its button on the right (.next-info / .next-side stack on phones) */
    el.appendChild(h("div", { class: "card today-card next-card" }, next ? [
      h("div", { class: "next-info" }, [
        h("h2", { text: t("lessons.next") }),
        chips(next),
        h("p", { class: "today-count", text: next.title }),
        en(next.titleEn, "set-title-en"),
        h("p", { class: "hint", text: t("lessons.nextHint") })]),
      h("div", { class: "next-side" }, [
        h("a", { class: "btn btn-primary", href: "#lessons/" + next.id, text: t("lessons.start") }),
        prepLink(next)])
    ] : [h("p", { text: t("lessons.allDone") })]));
    LEVELS.forEach(function (lv) {
      var group = lessons.filter(function (l) { return l.level === lv; });
      if (!group.length) return;
      var done = group.filter(function (l) { return p[l.id] && p[l.id].done; }).length;
      el.appendChild(h("h2", { class: "section-title level-head" }, [t("lessons.levelHead", { level: levelName(lv) }),
        h("small", { class: "level-count", text: " · " + t("lessons.levelDone", { a: done, b: group.length }) })]));
      var ul = h("ul", { class: "lesson-list" });
      group.forEach(function (l) {
        var st = p[l.id];
        ul.appendChild(h("li", {}, [h("a", { class: "card lesson-card" + (st && st.done ? " is-done" : ""), href: "#lessons/" + l.id }, [
          chips(l),
          h("span", { class: "lesson-title", text: l.title }),
          en(l.titleEn, "set-title-en"),
          h("span", { class: "lesson-meta" }, [t("lessons.minutes", { n: l.minutes || 15 }) +
            (st && st.done ? " · ✓ " + t("lessons.done") + " · " + t("lessons.best", { score: st.best, n: st.n }) : ""),
            st && st.done && st.n ? starRow(starsFor(st.best || 0, st.n), "stars-sm") : null])
        ])]));
      });
      el.appendChild(ul);
    });
  }

  /* ---------- one lesson ---------- */
  var render = {
    intro: function (s) { return h("p", { class: "lead lesson-intro", text: s.text }); },
    /* "guess first" switch: hides the Thai; each phrase then has its own button to show it */
    phrases: function (s) {
      var card = h("section", { class: "card phrases-card" });
      var toggle = h("button", { type: "button", class: "chip-btn guess-toggle", "aria-pressed": "false", text: t("lessons.guessMode"), onclick: function () {
        var on = toggle.getAttribute("aria-pressed") !== "true";
        toggle.setAttribute("aria-pressed", on ? "true" : "false");
        card.classList.toggle("is-guess", on);
        [].forEach.call(card.querySelectorAll(".phrase"), function (li) { setShown(li, !on); });
      } });
      function setShown(li, shown) {
        li.classList.toggle("is-shown", shown);
        var b = li.querySelector(".reveal-btn");
        b.setAttribute("aria-expanded", shown ? "true" : "false");
        b.textContent = t(shown ? "lessons.hideTh" : "lessons.showTh");
      }
      card.appendChild(h("div", { class: "card-head" }, [h("h3", { text: s.title }), toggle]));
      card.appendChild(h("p", { class: "hint guess-hint", text: t("lessons.guessHint") }));
      card.appendChild(h("ul", { class: "phrase-list" }, s.items.map(function (it, i) {
        var li = h("li", { class: "phrase is-shown" }, [
          h("div", { class: "phrase-en" }, [en(it.en), h("span", { class: "speak-group" }, [speakBtn(it.en), speakBtn(it.en, true)])]),
          h("button", { type: "button", class: "btn-link reveal-btn", "aria-expanded": "true", "aria-controls": "ph-th-" + i, text: t("lessons.hideTh"),
            onclick: function () { setShown(li, !li.classList.contains("is-shown")); } }),
          h("div", { class: "phrase-hidden", id: "ph-th-" + i }, [
            h("p", { class: "phrase-th", text: it.th }),
            it.note ? h("p", { class: "word-note", text: it.note }) : null])
        ]);
        return li;
      })));
      return card;
    },
    grammar: function (s) {
      /* spot the mistake: the learner fixes the Thai-style sentence in their head, then opens the right one */
      return h("section", { class: "card" }, [h("h3", { text: s.title }), h("p", { text: s.text }),
        h("p", { class: "hint fix-hint", text: t("lessons.fixHint") }),
        h("ul", { class: "compare-list" }, s.compare.map(function (c, i) {
          var ans = h("div", { class: "cmp-answer", id: "cmp-" + i, hidden: true }, [
            h("p", { class: "cmp-right" }, [h("span", { class: "cmp-label", text: "✓ " + t("lessons.right") }), en(c.right, "cmp-text"), speakBtn(c.right)]),
            h("p", { class: "cmp-why", text: c.why })]);
          var btn = h("button", { type: "button", class: "btn btn-outline btn-sm fix-btn", "aria-expanded": "false", "aria-controls": "cmp-" + i,
            text: t("lessons.showRight"), onclick: function () {
              ans.hidden = false; btn.hidden = true; li.classList.add("is-open");
              var r = ans.querySelector(".cmp-right"); if (r) { r.setAttribute("tabindex", "-1"); r.focus({ preventScroll: true }); }
            } });
          var li = h("li", { class: "compare" }, [
            h("p", { class: "cmp-wrong" }, [h("span", { class: "cmp-label", text: "✗ " + t("lessons.wrong") }), en(c.wrong, "cmp-text")]),
            btn, ans]);
          return li;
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
    dialogue: function (s) { return dialogueCard(s); },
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
          return h("li", {}, [h("label", { class: "check" }, [h("input", { type: "checkbox", onchange: taskTick }), h("span", { text: c })])]);
        })),
        h("p", { class: "task-done", role: "status" })
      ]);
      function taskTick(e) {
        var card = e.target.closest(".card");
        var boxes = card.querySelectorAll(".checklist input");
        var all = [].every.call(boxes, function (b) { return b.checked; });
        var msg = card.querySelector(".task-done");
        clear(msg);
        if (all) { msg.appendChild(UI.markIcon(true)); msg.appendChild(document.createTextNode(t("lessons.taskDone"))); }
        card.classList.toggle("is-complete", all);
      }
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

  /* ---------- dialogue: chat bubbles, play all, role-play ---------- */
  var playing = null; /* {stop()} of the dialogue being played */
  function stopPlaying() { if (playing) playing.stop(); }
  function dialogueCard(s) {
    var who = [];
    s.lines.forEach(function (ln) { if (ln.who && who.indexOf(ln.who) === -1) who.push(ln.who); });
    var role = ""; /* the speaker the learner plays ("" = none) */
    var card = h("section", { class: "card dialogue-card" });
    var items = s.lines.map(function (ln, i) {
      var side = !ln.who ? "side-none" : who.indexOf(ln.who) === 0 ? "side-a" : "side-b";
      var reveal = h("button", { type: "button", class: "btn-link line-reveal", text: t("lessons.showLine"), onclick: function () { showLine(li); } });
      var li = h("li", { class: "line " + side, "data-who": ln.who || "" }, [
        ln.who ? h("span", { class: "who", "aria-hidden": "true", text: ln.who.charAt(0) }) : null,
        h("div", { class: "bubble" }, [
          ln.who ? h("span", { class: "who-name", text: ln.who }) : null,
          h("p", { class: "turn-label", text: t("lessons.yourTurn") }),
          h("p", { class: "line-en" }, [en(ln.en), speakBtn(ln.en.replace(/\n/g, " "))]),
          h("p", { class: "muted line-th", text: ln.th }),
          reveal
        ])
      ]);
      return li;
    });
    function showLine(li) { li.classList.add("is-revealed"); }
    function setRole(r) {
      stopPlaying();
      role = r;
      card.classList.toggle("is-role", !!r);
      items.forEach(function (li) {
        li.classList.toggle("is-mine", !!r && li.getAttribute("data-who") === r);
        li.classList.remove("is-revealed");
      });
      [].forEach.call(card.querySelectorAll(".role-btn"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-role") === r ? "true" : "false"); });
      roleHint.textContent = r ? t("lessons.roleHint", { who: r }) : "";
      roleHint.hidden = !r;
    }
    var playBtn = h("button", { type: "button", class: "btn btn-outline btn-sm play-all needs-speech", "aria-pressed": "false" },
      [UI.icon("sound"), h("span", { text: t("lessons.playAll") })]);
    playBtn.addEventListener("click", function () { if (playing && playing.btn === playBtn) stopPlaying(); else playAll(); });
    function setPlayLabel(on) {
      playBtn.setAttribute("aria-pressed", on ? "true" : "false");
      playBtn.lastChild.textContent = t(on ? "lessons.stop" : "lessons.playAll");
    }
    /* reads the lines one after another; the learner's own lines get a pause to speak, then are shown */
    function playAll() {
      stopPlaying();
      var i = 0, timer = null, stopped = false;
      var me = { btn: playBtn, stop: function () {
        stopped = true; clearTimeout(timer); if (window.Speech && Speech.stop) Speech.stop();
        items.forEach(function (li) { li.classList.remove("is-playing"); });
        setPlayLabel(false); if (playing === me) playing = null;
      } };
      playing = me; setPlayLabel(true);
      function step() {
        if (stopped) return;
        items.forEach(function (li) { li.classList.remove("is-playing"); });
        if (i >= items.length) { me.stop(); return; }
        var li = items[i], ln = s.lines[i]; i++;
        li.classList.add("is-playing");
        li.scrollIntoView({ block: "nearest", behavior: reduced() ? "auto" : "smooth" });
        var text = ln.en.replace(/\n/g, " ");
        var words = text.split(/\s+/).length;
        if (role && ln.who === role && !li.classList.contains("is-revealed")) {
          /* the learner's turn: time to say it (about 0.6 s a word + 1.5 s), then show the line and read it */
          timer = setTimeout(function () { if (stopped) return; showLine(li); say(); }, 1500 + words * 600);
        } else say();
        function say() {
          var next = function () { clearTimeout(timer); timer = setTimeout(step, 350); };
          /* fallback in case the device never reports the end of a line */
          timer = setTimeout(next, 2500 + words * 500);
          Speech.speak(text, { onend: next });
        }
      }
      step();
    }
    var controls = h("div", { class: "dialogue-controls" }, [playBtn].concat(who.length > 1 ? who.map(function (w) {
      return h("button", { type: "button", class: "chip-btn role-btn", "data-role": w, "aria-pressed": "false", text: t("lessons.roleAs", { who: w }),
        onclick: function () { setRole(role === w ? "" : w); } });
    }) : []));
    var roleHint = h("p", { class: "hint role-hint", role: "status", hidden: true });
    card.appendChild(h("h3", { text: s.title }));
    card.appendChild(controls);
    card.appendChild(roleHint);
    card.appendChild(h("ol", { class: "dialogue" }, items));
    /* explanation under the dialogue (not a line anyone says): Thai text, optional English example with voice */
    if (s.note) card.appendChild(h("div", { class: "dialogue-note" }, [
      h("p", { text: s.note.text }),
      s.note.en ? h("p", { class: "line-en" }, [en(s.note.en), speakBtn(s.note.en)]) : null]));
    return card;
  }
  function reduced() { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } }

  /* One part at a time (owner 2026-12-17: one long page tires learners): a step header "ส่วนที่ 3 จาก 8 · name" with a bar,
     the part, then ‹ back / next › (last part: finish + next lesson). Not locked. The part opened last is kept per lesson in
     Store "lessonPart" {id: {at, max}}; a finished lesson opens at part 1. PC ≥1024 also has the contents list (#lesson-toc,
     ✓ = parts before the furthest reached, all once done); below 1024 the step header button opens #step-list.
     ≥1440 the goals and word sets sit in the right column (#lesson-aside); below that they show with part 1 only. */
  var ASIDE_MQ = "(min-width: 1440px)";
  var tocWatch = null;
  var curView = null;
  function tocLabel(s) {
    if (s.title) return s.title;
    return t(s.kind === "intro" ? "lessons.tocIntro" : s.kind === "practice" ? "lessons.practice" : s.kind === "task" ? "lessons.task" : "lessons.tocPart");
  }
  function lessonView(el, l) {
    var mainCol = h("div", { class: "lesson-main" });
    var aside = h("aside", { class: "lesson-aside", id: "lesson-aside", "aria-label": t("lessons.asideLabel") });
    var tocList = h("ol", { class: "toc-list" });
    var tocBar = h("span", { class: "toc-bar-fill" });
    var tocCount = h("p", { class: "toc-count" });
    var toc = h("nav", { class: "card lesson-toc", id: "lesson-toc", "aria-label": t("lessons.tocLabel") }, [
      h("p", { class: "toc-head", text: t("lessons.tocHead") }), tocList,
      h("div", { class: "toc-bar", role: "presentation" }, [tocBar]), tocCount]);
    mainCol.appendChild(backLink());
    mainCol.appendChild(chips(l));
    mainCol.appendChild(h("h2", { class: "lesson-h", text: l.title }));
    mainCol.appendChild(en(l.titleEn, "set-title-en"));
    mainCol.appendChild(h("p", { class: "lesson-meta", text: t("lessons.minutes", { n: l.minutes || 15 }) }));
    var goals = h("div", { class: "card goals" }, [h("h3", { text: t("lessons.goals") }),
      h("ul", {}, l.goals.map(function (g) { return h("li", { text: g }); }))]);
    mainCol.appendChild(goals);
    var vc = (l.vocab || []).length ? vocabCard(l) : null;
    if (vc) mainCol.appendChild(vc);

    /* step header: where am I + a list of every part (phones/tablets) */
    var stepOf = h("span", { class: "step-of" });
    var stepName = h("span", { class: "step-name" });
    var stepFill = h("span", { class: "step-bar-fill" });
    var stepList = h("ol", { class: "step-list", id: "step-list", hidden: true });
    var stepBtn = h("button", { type: "button", class: "chip-btn step-btn", id: "lesson-step-btn", "aria-expanded": "false",
      "aria-controls": "step-list", text: t("lessons.allParts") + " ▾", onclick: function () { setList(stepList.hidden); } });
    var stepHead = h("div", { class: "card lesson-step", id: "lesson-step", tabindex: "-1" }, [
      h("div", { class: "step-row" }, [h("p", { class: "step-text" }, [stepOf, " · ", stepName]), stepBtn]),
      h("div", { class: "step-bar", role: "presentation" }, [stepFill]), stepList]);
    mainCol.appendChild(stepHead);
    function setList(open) {
      stepList.hidden = !open;
      stepBtn.setAttribute("aria-expanded", open ? "true" : "false");
    }

    var parts = [];
    var kids = App.interests.kids();
    l.sections.forEach(function (s, i) {
      if (!render[s.kind]) return;
      if (s.kind === "ai" && kids) return; /* owner 2026-12-10: no "ask AI" part for children */
      var node = render[s.kind](s, l);
      if (!node.id) node.id = "lsec-" + i;
      node.classList.add("lesson-part");
      mainCol.appendChild(node);
      var k = parts.length;
      parts.push({ node: node, name: tocLabel(s),
        link: h("a", { class: "toc-link", href: "#" + node.id, "data-part": node.id }, [
          h("span", { class: "toc-n", "aria-hidden": "true", text: String(k + 1) }),
          h("span", { class: "toc-name", text: tocLabel(s) })]),
        pick: h("button", { type: "button", class: "step-pick", "data-i": String(k) }, [
          h("span", { class: "toc-n", "aria-hidden": "true", text: String(k + 1) }),
          h("span", { class: "toc-name", text: tocLabel(s) })]) });
    });
    parts.forEach(function (pt, i) {
      pt.link.addEventListener("click", function (e) { e.preventDefault(); go(i, true); });
      pt.pick.addEventListener("click", function () { setList(false); go(i, true); });
      tocList.appendChild(h("li", {}, [pt.link]));
      stepList.appendChild(h("li", {}, [pt.pick]));
    });

    var prevBtn = h("button", { type: "button", class: "btn btn-outline", id: "part-prev", text: "‹ " + t("lessons.prevPart"),
      onclick: function () { go(cur - 1, true); } });
    var nextBtn = h("button", { type: "button", class: "btn btn-primary", id: "part-next", text: t("lessons.nextPart") + " ›",
      onclick: function () { go(cur + 1, true); } });
    var finishBtn = h("a", { class: "btn btn-primary", id: "part-finish", href: "#lessons", text: t("lessons.finishLesson") });
    mainCol.appendChild(h("nav", { class: "lesson-nav", "aria-label": t("lessons.stepNav") }, [prevBtn, nextBtn, finishBtn]));
    var next = nextAfter(l);
    var nextLink = next ? h("a", { class: "btn btn-outline btn-block next-lesson", href: "#lessons/" + next.id, text: t("lessons.toNext") + ": " + next.title }) : null;
    if (nextLink) mainCol.appendChild(nextLink);
    el.appendChild(h("div", { class: "lesson-layout" }, [toc, mainCol, aside]));

    function isWide() { try { return matchMedia(ASIDE_MQ).matches; } catch (e) { return false; } }
    /* goals + word sets: in the right column on wide screens, back in the lesson column otherwise (moved, never copied) */
    function place() {
      var cardNow = vc && vc.parentNode ? vc : null;
      if (isWide()) { aside.appendChild(goals); if (cardNow) aside.appendChild(cardNow); }
      else { var after = mainCol.querySelector(".lesson-meta"); after.parentNode.insertBefore(goals, after.nextSibling);
        if (cardNow) goals.parentNode.insertBefore(cardNow, goals.nextSibling); }
      aside.hidden = !aside.firstChild;
      showIntro();
    }
    function showIntro() {
      var show = cur === 0 || isWide();
      goals.hidden = !show;
      if (vc) vc.hidden = !show;
    }

    var saved = (Store.get("lessonPart", {}) || {})[l.id] || {};
    var cur = -1;
    var reached = Math.max(0, Math.min(parts.length - 1, saved.max || 0));
    function go(i, moved) {
      i = Math.max(0, Math.min(parts.length - 1, i));
      if (i !== cur) stopPlaying();
      cur = i;
      if (i > reached) reached = i;
      parts.forEach(function (pt, k) { pt.node.hidden = k !== i; });
      var last = i === parts.length - 1;
      prevBtn.hidden = i === 0;
      nextBtn.hidden = last;
      finishBtn.hidden = !last;
      if (nextLink) nextLink.hidden = !last;
      stepOf.textContent = t("lessons.stepOf", { a: i + 1, b: parts.length });
      stepName.textContent = parts[i] ? parts[i].name : "";
      stepFill.style.width = Math.round((i + 1) / Math.max(1, parts.length) * 100) + "%";
      showIntro();
      mark();
      Store.update("lessonPart", function (m) { m[l.id] = { at: i, max: reached }; return m; }, {});
      if (moved) {
        if (i === 0) window.scrollTo(0, 0);
        else stepHead.scrollIntoView({ block: "start", behavior: reduced() ? "auto" : "smooth" });
        try { stepHead.focus({ preventScroll: true }); } catch (e) { /* old browser */ }
      }
    }
    function mark() {
      var st = progress()[l.id];
      var all = !!(st && st.done);
      var seen = 0;
      parts.forEach(function (pt, i) {
        var ok = all || i < reached;
        if (ok) seen++;
        [pt.link, pt.pick].forEach(function (a) {
          a.classList.toggle("is-seen", ok);
          a.querySelector(".toc-n").textContent = ok ? "✓" : String(i + 1);
          if (i === cur) a.setAttribute("aria-current", a === pt.link ? "location" : "step"); else a.removeAttribute("aria-current");
        });
      });
      tocBar.style.width = (parts.length ? Math.round(seen / parts.length * 100) : 0) + "%";
      tocCount.textContent = t(all ? "lessons.tocAll" : "lessons.tocSeen", { a: seen, b: parts.length });
    }

    stopToc();
    var mq = null; try { mq = matchMedia(ASIDE_MQ); } catch (e) { /* none */ }
    if (mq && mq.addEventListener) mq.addEventListener("change", place);
    function onKey(e) { if (e.key === "Escape" && !stepList.hidden) { setList(false); stepBtn.focus(); } }
    document.addEventListener("keydown", onKey);
    tocWatch = function () {
      if (mq && mq.removeEventListener) mq.removeEventListener("change", place);
      document.removeEventListener("keydown", onKey);
      curView = null;
    };
    curView = { go: go, mark: mark, cur: function () { return cur; } };
    var st0 = progress()[l.id];
    go(st0 && st0.done ? 0 : (saved.at || 0), false);
    place();
  }
  function stopToc() { if (tocWatch) { tocWatch(); tocWatch = null; } }
  /* called after practice finishes so the contents list ticks every part */
  function refreshToc() { if (curView) curView.mark(); }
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
    run = { lesson: lesson, items: items, skipped: s.items.length - items.length, i: -1, answers: [], state: null, streak: 0, bestStreak: 0 };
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
      run.streak = ans.ok ? run.streak + 1 : 0;
      run.bestStreak = Math.max(run.bestStreak, run.streak);
      ans.streak = run.streak;
      ans.fresh = true;
      redraw(box, s, lesson);
      var fb = document.getElementById("ex-feedback"); if (fb) fb.focus();
    });
    if (answered) {
      var a = run.answers[run.i];
      box.appendChild(feedback(it, a, "ex-feedback"));
      a.fresh = false;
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
    return h("div", { class: "feedback " + (a.ok ? "is-right" : "is-wrong") + (a.fresh ? " is-fresh" : ""), role: "status", tabindex: "-1", id: id }, [
      h("p", { class: "feedback-title" }, [UI.markIcon(a.ok), t(a.ok ? "quiz.right" : "quiz.wrong"),
        a.ok && a.streak >= 2 ? UI.streak(t("lessons.streak", { n: a.streak })) : null]),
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
    /* tap-to-pair: tap an English word, then its meaning; numbers show which pairs go together (no colour needed).
       Tapping a paired item takes the pair apart. Answer shape: picks {leftIndex: index of the chosen meaning}. */
    match: function (box, it, a, done) {
      if (!run.state) run.state = { order: shuffle(it.pairs.map(function (p, i) { return i; })), picks: {}, sel: null };
      var st = run.state;
      var picks = a ? a.picks : st.picks;
      function leftOf(j) { var k = Object.keys(picks).filter(function (x) { return picks[x] === j; })[0]; return k === undefined ? -1 : +k; }
      function draw() { redraw(box, sectionOf(run.lesson), run.lesson); }
      function focusId(id) { setTimeout(function () { var el = document.getElementById(id); if (el) el.focus({ preventScroll: true }); }, 0); }
      var left = it.pairs.map(function (p, i) {
        var paired = picks[i] !== undefined;
        var res = !a ? "" : picks[i] === i ? " is-right" : " is-wrong";
        return h("button", { type: "button", id: "match-l-" + i, class: "pair pair-left" + (paired ? " is-paired" : "") + (st.sel === i && !a ? " is-selected" : "") + res,
          lang: "en", disabled: !!a, "aria-pressed": !a && st.sel === i ? "true" : "false",
          onclick: function () {
            if (paired) { delete st.picks[i]; st.sel = i; } else st.sel = st.sel === i ? null : i;
            draw(); focusId("match-l-" + i);
          } }, [h("span", { class: "pair-num", "aria-hidden": "true", text: String(i + 1) }), h("span", { class: "pair-text", text: p[0] })]);
      });
      var right = st.order.map(function (j) {
        var l = leftOf(j);
        return h("button", { type: "button", id: "match-r-" + j, class: "pair pair-right" + (l !== -1 ? " is-paired" : ""), disabled: !!a,
          "aria-label": it.pairs[j][1] + (l !== -1 ? " — " + t("lessons.matchWith", { left: it.pairs[l][0] }) : ""),
          onclick: function () {
            if (l !== -1) { delete st.picks[l]; draw(); focusId("match-r-" + j); return; }
            if (st.sel === null) { var free = it.pairs.map(function (p, i) { return i; }).filter(function (i) { return st.picks[i] === undefined; })[0];
              if (free === undefined) return; st.sel = free; }
            st.picks[st.sel] = j;
            var nextFree = it.pairs.map(function (p, i) { return i; }).filter(function (i) { return st.picks[i] === undefined; })[0];
            st.sel = null; draw();
            focusId(nextFree !== undefined ? "match-l-" + nextFree : "ex-check");
          } }, [h("span", { class: "pair-num", "aria-hidden": "true", text: l !== -1 ? String(l + 1) : "" }), h("span", { class: "pair-text", text: it.pairs[j][1] })]);
      });
      if (!a) box.appendChild(h("p", { class: "hint", text: t("lessons.matchHint") }));
      box.appendChild(h("div", { class: "match-board" }, [
        h("div", { class: "match-col", role: "group", "aria-label": t("lessons.matchLeft") }, left),
        h("div", { class: "match-col", role: "group", "aria-label": t("lessons.matchRight") }, right)]));
      if (!a) {
        box.appendChild(h("button", { type: "button", class: "btn btn-outline", id: "ex-check", disabled: Object.keys(st.picks).length < it.pairs.length,
          text: t("lessons.check"), onclick: function () {
            var p = {}; Object.keys(st.picks).forEach(function (k) { p[k] = st.picks[k]; });
            done({ picks: p, ok: Check.match(p, it.pairs.length) });
          } }));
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
    refreshToc();
  }
  function summary(box, s, lesson) {
    var n = run.items.length;
    var score = run.answers.filter(function (a) { return a && a.ok; }).length;
    var band = score / n >= 0.8 ? "high" : score / n >= 0.5 ? "mid" : "low";
    var k = starsFor(score, n);
    box.appendChild(h("div", { class: "summary-card stars-" + k }, [
      h("h4", { class: "sum-title", text: t("lessons.finishTitle") }),
      starRow(k, "stars-lg"),
      k === 3 ? h("span", { class: "burst", "aria-hidden": "true" }, [1, 2, 3, 4, 5, 6, 7, 8].map(function () { return h("i"); })) : null,
      h("p", { class: "score", text: t("quiz.score", { score: score, n: n }) }),
      run.bestStreak >= 2 ? h("p", { class: "sum-streak", text: t("lessons.bestStreak", { n: run.bestStreak }) }) : null,
      h("p", { text: t("lessons.band." + band) }),
      h("button", { type: "button", class: "btn btn-outline", id: "practice-again", text: t("lessons.again"), onclick: function () {
        run = null; newRun(s, lesson); run.i = 0; redraw(box, s, lesson);
      } })
    ]));
    if ((lesson.vocab || []).length) box.appendChild(h("p", { class: "sum-vocab" }, [h("a", { class: "text-link", href: "#lesson-vocab",
      onclick: function (e) { e.preventDefault(); var c = document.getElementById("lesson-vocab"); if (!c) return;
        if (c.hidden && curView) curView.go(0, false); c.scrollIntoView({ block: "start" }); },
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
    stopToc();
    clear(el);
    var dn = draftsNote(); if (dn) el.appendChild(dn);
    if (!lessons.length) { el.appendChild(h("div", { class: "card" }, [h("p", { text: t("lessons.none") })])); return; }
    if (!param) return list(el);
    var l = lessons.filter(function (x) { return x.id === param; })[0];
    if (!l) { el.appendChild(backLink()); el.appendChild(h("p", { text: t("lessons.notFound") })); return; }
    lessonView(el, l);
  }
  function open(p) {
    stopPlaying();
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
  document.addEventListener("routechange", function () { if (App.route && App.route().name !== "lessons") { stopPlaying(); stopToc(); } });
  window.Lessons = { _run: function () { return run; }, reload: function () { lessons = null; },
    /* the recommended next lesson (used by the placement result) */
    next: function () { return load().then(function () { return lessons.length ? nextLesson() : null; }); },
    all: function () { return load(); } };
  App.onRoute("lessons", open);
})();
