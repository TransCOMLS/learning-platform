/* speech.js — reads English aloud with the device's own voices (Web Speech API).
   - <html data-speech="yes|no">: CSS shows .speak-btn only when "yes" (hidden while unknown or unsupported).
   - Voice choice: Store "accent" ("US" | "UK"), prefers voices that run on the device (localService).
   - Store "rate": "normal" | "slow". Nothing is sent anywhere by this app. */
(function () {
  "use strict";
  var synth = null;
  try { synth = window.speechSynthesis || null; } catch (e) { synth = null; }
  var Utter = window.SpeechSynthesisUtterance;
  var html = document.documentElement;
  var voices = [];
  var listeners = [];

  function english(v) { return /^en([-_]|$)/i.test(v.lang || ""); }
  function load() {
    try { voices = (synth && synth.getVoices() || []).filter(english); } catch (e) { voices = []; }
    var ok = !!(synth && Utter && voices.length);
    html.setAttribute("data-speech", ok ? "yes" : "no");
    listeners.forEach(function (fn) { try { fn(ok); } catch (e) { /* ignore */ } });
    return ok;
  }
  function accentCode() {
    var a = window.Store ? Store.get("accent", "US") : "US";
    return a === "UK" ? "en-GB" : "en-US";
  }
  function pick() {
    var want = accentCode().toLowerCase();
    function score(v) {
      var lang = (v.lang || "").replace("_", "-").toLowerCase();
      return (lang === want ? 4 : 0) + (v.localService ? 2 : 0) + (v["default"] ? 1 : 0);
    }
    return voices.slice().sort(function (a, b) { return score(b) - score(a); })[0] || null;
  }

  var Speech = {
    supported: function () { return html.getAttribute("data-speech") === "yes"; },
    /* true when the chosen accent has no voice on this device (another English voice is used) */
    accentMissing: function () {
      var want = accentCode().toLowerCase();
      return Speech.supported() && !voices.some(function (v) { return (v.lang || "").replace("_", "-").toLowerCase() === want; });
    },
    speak: function (text, opts) {
      if (!Speech.supported() || !text) return false;
      opts = opts || {};
      try {
        synth.cancel();
        var u = new Utter(text);
        var v = pick();
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = accentCode();
        var slow = opts.slow || (window.Store && Store.get("rate", "normal") === "slow");
        u.rate = slow ? 0.7 : 0.95;
        /* opts.onend: called once when the line has been read (or reading failed / was stopped) */
        if (opts.onend) { var fired = false; u.onend = u.onerror = function () { if (!fired) { fired = true; opts.onend(); } }; }
        synth.speak(u);
        return true;
      } catch (e) { return false; }
    },
    stop: function () { try { if (synth) synth.cancel(); } catch (e) { /* ignore */ } },
    onChange: function (fn) { listeners.push(fn); },
    refresh: load
  };

  /* voices often arrive a moment after page load */
  if (synth) {
    try {
      if (typeof synth.addEventListener === "function") synth.addEventListener("voiceschanged", load);
      else synth.onvoiceschanged = load;
    } catch (e) { /* ignore */ }
  }
  if (!load() && synth) { setTimeout(load, 600); setTimeout(load, 2000); }

  /* any button with data-speak="text" reads that text */
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-speak]");
    if (!b) return;
    e.preventDefault();
    Speech.speak(b.getAttribute("data-speak"), { slow: b.hasAttribute("data-slow") });
  });

  window.Speech = Speech;
})();
