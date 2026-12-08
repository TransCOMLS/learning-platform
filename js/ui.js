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
  window.UI = { topicChips: topicChips, sportTag: sportTag, h: h, speakBtn: speakBtn, icon: icon, en: en, shuffle: shuffle, clear: clear, copy: copy };
})();
