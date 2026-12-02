/* levels.js — placement test scoring. Pure functions (window.Levels, Node module).
   The test runs band by band (S → A1 → A2 → B1 → B2); a band is passed with about two thirds right.
   level = highest band passed in a row (S when none above it); start = the lesson level to begin with.
   Self-assessment (2 = ทำได้, 1 = ได้บ้าง, 0 = ยังทำไม่ได้) finds learners who understand more than
   they can say or write: they start at their own level, with speaking/writing practice first. */
(function (root) {
  "use strict";
  var BANDS = ["S", "A1", "A2", "B1", "B2"];
  var LESSON_TOP = "B1"; /* highest level the lessons cover */

  function passed(correct, answered) { return answered > 0 && correct >= Math.round(answered * 2 / 3); }

  /* answers: [{band, skill, ok}] → per-band and per-skill counts */
  function tally(answers) {
    var bands = {}, skills = {};
    answers.forEach(function (a) {
      var b = bands[a.band] = bands[a.band] || { correct: 0, answered: 0 };
      var s = skills[a.skill] = skills[a.skill] || { correct: 0, answered: 0 };
      b.answered++; s.answered++;
      if (a.ok) { b.correct++; s.correct++; }
    });
    Object.keys(bands).forEach(function (k) { bands[k].passed = passed(bands[k].correct, bands[k].answered); });
    return { bands: bands, skills: skills };
  }

  /* highest level where every statement of that level (and below) is answered 2.
     -1 = not even the starter statements (owner 2026-12-02 added S statements; without any, S counts as met) */
  function productive(selfItems, selfAnswers) {
    var best = -1;
    ["S", "A1", "A2", "B1"].forEach(function (lv) {
      var mine = selfItems.filter(function (s) { return s.level === lv; });
      var ok = mine.length ? mine.every(function (s) { return selfAnswers[s.id] === 2; }) : lv === "S";
      if (ok && best === BANDS.indexOf(lv) - 1) best = BANDS.indexOf(lv);
    });
    return best; /* -1 none, 0 = S, 1 = A1, 2 = A2, 3 = B1 */
  }

  function result(answers, selfItems, selfAnswers) {
    var tl = tally(answers);
    var top = -1;
    for (var i = 0; i < BANDS.length; i++) { var b = tl.bands[BANDS[i]]; if (b && b.passed) top = i; else break; }
    var levelIdx = Math.max(0, top);
    var cap = BANDS.indexOf(LESSON_TOP);
    var startIdx = Math.min(cap, top + 1);
    var prod = productive(selfItems || [], selfAnswers || {});
    /* self-assessment stops at B1, so a B2 result is compared with B1 */
    /* passed S but cannot yet say/write the starter things → starter lessons first; same idea at every level */
    var gap = top >= 0 && prod < Math.min(top, BANDS.indexOf("B1"));
    if (gap) startIdx = Math.min(cap, top);
    var strong = [], weak = [];
    Object.keys(tl.skills).forEach(function (k) {
      var s = tl.skills[k];
      if (s.answered < 2) return;
      var r = s.correct / s.answered;
      if (r >= 0.8) strong.push(k); else if (r < 0.6) weak.push(k);
    });
    return {
      level: BANDS[levelIdx], start: BANDS[startIdx], gap: gap, beyond: top === BANDS.length - 1,
      productive: prod >= 0 ? BANDS[prod] : null, bands: tl.bands, skills: tl.skills, strong: strong, weak: weak,
      correct: answers.filter(function (a) { return a.ok; }).length, answered: answers.length
    };
  }

  var Levels = { BANDS: BANDS, passed: passed, tally: tally, productive: productive, result: result };
  if (typeof module !== "undefined" && module.exports) module.exports = Levels;
  else root.Levels = Levels;
})(typeof window !== "undefined" ? window : this);
