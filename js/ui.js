/* ui.js — small shared helpers for pages built in JS (vocab, lessons). Text only: content is never inserted as HTML. */
(function () {
  "use strict";
  var t = function (k, v) { return window.App ? App.t(k, v) : k; };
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
  /* line icons, 24 × 24, drawn with currentColor (owner 2026-12-09: menu items and group headings carry an icon) */
  var CIRCLE = "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0";
  var ICONS = {
    sound: "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
    slow: "M4 9v6h4l5 4V5L8 9zM16.5 9.5a3.5 3.5 0 0 1 0 5",
    /* menu groups */
    "g-learn": "M2.5 9L12 4.5 21.5 9 12 13.5zM6.5 11v4.5c0 1.6 2.5 3 5.5 3s5.5-1.4 5.5-3V11M21.5 9v5.5",
    "g-exam": "M9 3.5h6v3H9zM9 5H6.5a1.5 1.5 0 0 0-1.5 1.5v13A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 17.5 5H15M8.5 13.5l2.5 2.5 4.5-4.5",
    "g-help": CIRCLE + "M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.7.3-1.2 1-1.2 1.8v.5M12 17.2v.1",
    fold: "M11 6l-6 6 6 6M18 6l-6 6 6 6",
    /* learning */
    lessons: "M3 5.5c2.8-1 6-1 9 1 3-2 6.2-2 9-1V19c-2.8-1-6-1-9 1-3-2-6.2-2-9-1zM12 6.5V20",
    vocab: "M8 3.5h10.5A1.5 1.5 0 0 1 20 5v12M4 8.5A1.5 1.5 0 0 1 5.5 7h9A1.5 1.5 0 0 1 16 8.5v11a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 19.5zM7.3 17.5l2.7-7 2.7 7M8.3 15h3.4",
    placement: CIRCLE + "M7 12a5 5 0 1 0 10 0a5 5 0 1 0-10 0M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M12 12l6-6M15.5 4.5V6h1.5",
    progress: "M4 4v16h16M7.5 15l3.5-4.5 3 2.5 5-6.5M15.5 6.5H19V10",
    /* exams */
    login: "M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l4-4-4-4M14 12H3.5",
    exam: "M6 3.5h8l5 5v11A1.5 1.5 0 0 1 17.5 21h-11A1.5 1.5 0 0 1 5 19.5v-14.5A1.5 1.5 0 0 1 6 3.5zM14 3.5v5h5M8.5 13.5l2 2 4-4M8.5 18h6",
    staff: "M12 3l7.5 3v5.5c0 4.5-3.2 7.9-7.5 9.5-4.3-1.6-7.5-5-7.5-9.5V6zM8.8 12l2.2 2.2 4.2-4.4",
    verify: "M12 3l2.3 1.7 2.9-.1.9 2.7 2.3 1.7-.9 2.7.9 2.7-2.3 1.7-.9 2.7-2.9-.1L12 21l-2.3-1.7-2.9.1-.9-2.7L3.6 15l.9-2.7-.9-2.7 2.3-1.7.9-2.7 2.9.1zM8.8 12l2.2 2.2 4.2-4.4",
    manual: "M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 20.5A2.5 2.5 0 0 0 7.5 21H19v-3M9 7h6M9 10.5h4",
    /* help */
    settings: "M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h11M19 17.5h1M15 4.5v4M9 10v4M17 15.5v4",
    about: CIRCLE + "M12 11v6M12 7.6v.1",
    privacy: "M6.5 10.5h11a1.5 1.5 0 0 1 1.5 1.5v7.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5V12a1.5 1.5 0 0 1 1.5-1.5zM8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2.5",
    mainSite: CIRCLE + "M3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9c-2.4-2.5-3.6-5.5-3.6-9S9.6 5.5 12 3z",
    /* staff dashboard */
    menu: "M4 6.5h16M4 12h16M4 17.5h16",
    overview: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
    course: "M5 5.5A2.5 2.5 0 0 1 7.5 3H19v15H7.5A2.5 2.5 0 0 0 5 20.5zM5 20.5A2.5 2.5 0 0 0 7.5 21H19v-3M10 7.5h5",
    newCourse: CIRCLE + "M12 8v8M8 12h8",
    people: "M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M15.5 4.3a3.5 3.5 0 0 1 0 6.4M18 14.4c2.1.8 3.5 2.8 3.5 5.6",
    pending: CIRCLE + "M12 7v5l3.5 2",
    profile: "M4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11A1.5 1.5 0 0 1 4.5 5zM9 12.5a2 2 0 1 0 0-4a2 2 0 1 0 0 4zM5.8 16c.5-1.4 1.7-2.2 3.2-2.2s2.7.8 3.2 2.2M15 10h3M15 13.5h3",
    password: "M8 15.5a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7zM11.5 12H21M18 12v3M21 12v2",
    logout: "M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 16l4-4-4-4M19 12H9",
    /* feedback marks (owner 2026-12-17: small animated icons; the line draws itself, see .mark-ic in style.css) */
    ok: "M5 12.5l4.5 4.5L19 7.5",
    no: "M7 7l10 10M17 7L7 17",
    flame: "M12 21c-3.6 0-6-2.4-6-5.6 0-2.8 1.8-4.6 3.2-6.2.3 1.6 1.1 2.6 2.2 3 0-3 1.2-5.6 3.6-8.2.4 2.6 1.4 4.2 2.6 5.8 1 1.4 1.4 2.8 1.4 4.6 0 3.6-2.6 6.6-7 6.6z"
  };
  function icon(name) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
    var p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", ICONS[name] || ICONS.about); p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "2"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
    svg.appendChild(p);
    return svg;
  }
  /* ✓ / ✗ in front of feedback; the path has pathLength 1 so CSS can draw it (off under reduced motion) */
  function markIcon(ok) {
    var s = icon(ok ? "ok" : "no"); s.firstChild.setAttribute("pathLength", "1");
    return h("span", { class: "mark-ic " + (ok ? "is-ok" : "is-no"), "aria-hidden": "true" }, [s]);
  }
  /* "right n in a row" badge with a small flame */
  function streak(text) { return h("span", { class: "streak" }, [h("span", { class: "streak-ic", "aria-hidden": "true" }, [icon("flame")]), h("span", { text: text })]); }
  /* an icon tile for a menu item (<span class="nav-ic">) */
  function navIcon(name, cls) { return h("span", { class: cls || "nav-ic", "aria-hidden": "true" }, [icon(name)]); }
  /* fill every <span data-icon="name"> that is still empty (the menus in index.html) */
  function fillIcons(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll("[data-icon]"), function (el) {
      if (!el.firstChild) { el.setAttribute("aria-hidden", "true"); el.appendChild(icon(el.getAttribute("data-icon"))); }
    });
  }
  function en(text, cls) { return h("span", { lang: "en", class: cls || null, text: text }); }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
  /* copy text; falls back to selecting it when the clipboard is not available */
  function copy(text, fallbackEl) {
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return select(); });
    return Promise.resolve(select());
    function select() {
      if (!fallbackEl) return false;
      var r = document.createRange(); r.selectNodeContents(fallbackEl);
      var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      try { return document.execCommand("copy"); } catch (e) { return false; }
    }
  }
  /* chips for a set or lesson: its tracks (not core) and, for aquatics, which sport — or "every sport" */
  function topicChips(x) {
    var t = window.App.t, out = (x.tracks || []).filter(function (k) { return k !== "core"; })
      .map(function (k) { return h("span", { class: "chip", text: t("track." + k) }); });
    if ((x.tracks || []).indexOf("aquatics") !== -1) {
      out = out.concat((x.sports && x.sports.length ? x.sports.map(function (k) { return t("sport." + k); }) : [t("sport.all")])
        .map(function (s) { return h("span", { class: "chip chip-sport", text: s }); }));
    }
    return out;
  }
  /* the sport a word in a shared aquatics set belongs to */
  function sportTag(w) { return w.sport ? h("span", { class: "word-sport", text: window.App.t("sport." + w.sport) }) : null; }
  window.UI = { topicChips: topicChips, sportTag: sportTag, h: h, speakBtn: speakBtn, icon: icon, icons: ICONS, markIcon: markIcon, streak: streak, navIcon: navIcon, fillIcons: fillIcons, en: en, shuffle: shuffle, clear: clear, copy: copy };
  fillIcons(document);   // app.js starts before this file loads, so the menus in index.html get their icons here
})();
