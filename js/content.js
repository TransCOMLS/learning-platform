/* content.js — loads lesson/vocabulary JSON listed in content/index.json.
   Only sets whose review.status is "reviewed" are shown — vocabulary also when "checked" (owner 2026-12-03: words are
   backed by dictionaries, so they go live after the automatic and AI checks, without waiting for a person), and lessons
   too (owner 2026-12-07); the placement test still needs "reviewed" —
   unless the page address has ?drafts=1
   (for the owner and reviewers; a banner says the content is not reviewed yet). */
(function () {
  "use strict";
  var indexPromise = null;
  var files = {};

  function drafts() { return /[?&]drafts=1(&|$)/.test(location.search); }
  function getJSON(path) {
    return fetch(path, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(path + " " + r.status);
      return r.json();
    });
  }
  function index() {
    if (!indexPromise) indexPromise = getJSON("content/index.json").catch(function (e) { indexPromise = null; throw e; });
    return indexPromise;
  }
  function load(path) {
    if (!files[path]) files[path] = getJSON("content/" + path).catch(function (e) { delete files[path]; throw e; });
    return files[path];
  }
  function live(set) {
    var s = set.review && set.review.status;
    return s === "reviewed" || (s === "checked" && (set.type === "vocab" || set.type === "lesson"));
  }
  function visible(set) { return set && (drafts() || live(set)); }

  window.Content = {
    drafts: drafts,
    /* all sets of one type ("vocab", "lesson", …) in index order; failed files are skipped */
    list: function (type) {
      return index().then(function (idx) {
        var entries = (idx.files || []).filter(function (f) { return f.type === type; });
        return Promise.all(entries.map(function (f) {
          return load(f.path).then(function (set) { set._path = f.path; return set; }, function () { return null; });
        }));
      }).then(function (sets) { return sets.filter(visible); });
    }
  };
})();
