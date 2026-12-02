/* check.js — answer checking for lesson exercises. Pure functions (window.Check, Node module).
   Typed answers are compared loosely: case, extra spaces, curly quotes and a final . ! ? do not matter,
   so learners are marked on English, not on typing. */
(function (root) {
  "use strict";

  function norm(s) {
    return String(s == null ? "" : s)
      .replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"')
      .replace(/\s+/g, " ").trim()
      .replace(/[.!?]+$/, "").trim()
      .toLowerCase();
  }
  /* fill: any of the accepted answers */
  function fill(input, answers) {
    var n = norm(input);
    return n !== "" && (answers || []).some(function (a) { return norm(a) === n; });
  }
  /* order: the words the learner put in order against the sentence or any accepted alternative ("also").
     Only the words count: tiles carry no punctuation, so commas and the final mark are ignored. */
  function words(s) { return norm(s).replace(/[.,;:!?"]/g, " ").replace(/\s+/g, " ").trim(); }
  function tiles(answer) { return words(answer) ? String(answer).replace(/[.,;:!?"“”]/g, " ").replace(/\s+/g, " ").trim().split(" ") : []; }
  function order(tokens, answer, also) {
    var got = words((tokens || []).join(" "));
    return [answer].concat(also || []).some(function (a) { return words(a) === got; });
  }
  /* match: picks = {leftIndex: rightIndex}; correct when every left item is matched with its own pair */
  function match(picks, count) {
    for (var i = 0; i < count; i++) if (picks[i] !== i) return false;
    return true;
  }
  /* the words of an order exercise, shuffled but never already in the right order */
  function scramble(words, rand) {
    rand = rand || Math.random;
    if (words.length < 2) return words.slice();
    for (var tries = 0; tries < 20; tries++) {
      var a = words.slice();
      for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; }
      if (a.join(" ") !== words.join(" ")) return a;
    }
    return words.slice(1).concat(words[0]);
  }

  var Check = { norm: norm, fill: fill, order: order, tiles: tiles, match: match, scramble: scramble };
  if (typeof module !== "undefined" && module.exports) module.exports = Check;
  else root.Check = Check;
})(typeof window !== "undefined" ? window : this);
