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

  /* code boxes (exam code, certificate number): what the box should show while someone types.
     Upper case, a dash after every 4 characters (typed dashes and spaces do not matter), at most `len` characters.
     O I L 0 1 are not in any code: they stay visible and come back in `bad` so the page can say so.
     Thai letters (keyboard left in Thai) are dropped and flagged in `thai`. A pasted link is left alone.
     `caret` = where the cursor goes when it was at `at` in the raw text. */
  var CODE_OK = "23456789ABCDEFGHJKMNPQRSTUVWXYZ", CODE_BAD = "OIL01";
  function code(raw, len, at) {
    raw = String(raw == null ? "" : raw); len = len || 8;
    if (at == null) at = raw.length;
    if (/[/=?#:]/.test(raw)) return { value: raw, bad: [], thai: false, link: true, len: 0, caret: at };
    var out = "", bad = [], thai = false, before = 0;
    for (var i = 0; i < raw.length; i++) {
      var ch = raw.charAt(i).toUpperCase();
      if (/[\u0E00-\u0E7F]/.test(ch)) { thai = true; continue; }
      if (CODE_OK.indexOf(ch) < 0 && CODE_BAD.indexOf(ch) < 0) continue;
      if (out.length >= len) break;
      if (CODE_BAD.indexOf(ch) > -1 && bad.indexOf(ch) < 0) bad.push(ch);
      out += ch;
      if (i < at) before++;
    }
    var value = out.replace(/(.{4})(?=.)/g, "$1-");
    return { value: value, bad: bad, thai: thai, link: false, len: out.length, caret: before + Math.floor(Math.max(before - 1, 0) / 4) };
  }

  var Check = { norm: norm, fill: fill, order: order, tiles: tiles, match: match, scramble: scramble, code: code };
  if (typeof module !== "undefined" && module.exports) module.exports = Check;
  else root.Check = Check;
})(typeof window !== "undefined" ? window : this);
