/* app.js — shell: text binding, theme, hash routes, menu, progress summary, backup/restore,
   install prompt and service-worker updates. Exposes window.App for the feature scripts
   added in later phases (vocab, lessons, placement). */
(function () {
  "use strict";

  var VERSION = "20261218d"; /* keep equal to ?v= in index.html and VERSION in sw.js (tools/bump-version.js) */
  var STR = window.STR || {};
  var STR_EN = window.STR_EN || {};
  var CFG = window.APP_CONFIG || {};
  var Store = window.Store;
  var Stats = window.Stats;
  var doc = document;
  var $ = function (sel, root) { return (root || doc).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || doc).querySelectorAll(sel)); };

  /* ---------- text ---------- */
  /* Language of the interface (owner 2026-12-08: trainers and users are sometimes foreign): "th" | "en", Store key "lang".
     English: STR_EN[key], else the key's ".en" twin in STR (exam texts), else Thai. forceLang "th" = always Thai. */
  var LANGS = ["th", "en"];
  var hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  function lang() {
    var l = Store && Store.get("lang", "th");
    return LANGS.indexOf(l) === -1 ? "th" : l;
  }
  function locale() { return lang() === "en" ? "en-GB" : "th-TH"; }
  function lookup(key, l) {
    if (l === "en") {
      if (hasOwn(STR_EN, key)) return STR_EN[key];
      if (hasOwn(STR, key + ".en")) return STR[key + ".en"];
    }
    return hasOwn(STR, key) ? STR[key] : key;
  }
  function t(key, vars, forceLang) {
    var l = forceLang || lang();
    var s = lookup(key, l);
    var all = { appName: lookup("app.name", l), appShort: lookup("app.short", l), version: VERSION, email: (CFG.contact || {}).email || "" };
    if (vars) Object.keys(vars).forEach(function (k) { all[k] = vars[k]; });
    return String(s).replace(/\{(\w+)\}/g, function (m, name) {
      return Object.prototype.hasOwnProperty.call(all, name) ? all[name] : m;
    });
  }
  function applyStrings(root) {
    $$("[data-t]", root).forEach(function (el) { el.textContent = t(el.getAttribute("data-t")); });
    $$("[data-t-aria]", root).forEach(function (el) { el.setAttribute("aria-label", t(el.getAttribute("data-t-aria"))); });
    $$("[data-t-title]", root).forEach(function (el) { el.setAttribute("title", t(el.getAttribute("data-t-title"))); });
    $$("[data-t-href]", root).forEach(function (el) { el.setAttribute("href", t(el.getAttribute("data-t-href"))); });
  }

  /* ---------- toast + confirm ---------- */
  var toastTimer = null;
  function toast(msg) {
    var el = $("#toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("show"); }, 3200);
  }
  /* ---------- dialogs: short fade in / out (owner 2026-12-08: smoother, like the main site) ---------- */
  function lessMotion() { return !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); }
  function openDialog(dlg) {
    if (dlg._closeT) {                       // reopened while fading out: stop the fade, finish its callback
      clearTimeout(dlg._closeT); dlg._closeT = null;
      dlg.classList.remove("is-closing");
      var cb = dlg._closeAfter; dlg._closeAfter = null;
      if (cb) cb();
    }
    if (!dlg.open) dlg.showModal();
  }
  function closeDialog(dlg, after) {
    if (dlg._closeT) { var prev = dlg._closeAfter; dlg._closeAfter = function () { if (prev) prev(); if (after) after(); }; return; }
    if (!dlg.open) { if (after) after(); return; }
    if (lessMotion()) { dlg.close(); if (after) after(); return; }
    dlg.classList.add("is-closing");
    dlg._closeAfter = after || null;
    dlg._closeT = setTimeout(function () {
      dlg._closeT = null;
      dlg.classList.remove("is-closing");
      if (dlg.open) dlg.close();
      var cb = dlg._closeAfter; dlg._closeAfter = null;
      if (cb) cb();
    }, 200);
  }

  function confirmBox(opts) {
    var dlg = $("#confirm-dialog");
    if (!dlg || typeof dlg.showModal !== "function") return Promise.resolve(window.confirm(opts.text));
    $("#confirm-title").textContent = opts.title;
    $("#confirm-text").textContent = opts.text;
    var ok = $("#confirm-ok");
    ok.textContent = opts.ok || t("dialog.ok");
    ok.classList.toggle("btn-danger-fill", !!opts.danger);
    var back = document.activeElement;
    return new Promise(function (resolve) {
      function done(v) {
        dlg.removeEventListener("cancel", onCancel);
        ok.onclick = null; $("#confirm-cancel").onclick = null;
        closeDialog(dlg, function () { if (back && back.focus && document.contains(back)) back.focus(); });
        resolve(v);
      }
      function onCancel(e) { e.preventDefault(); done(false); }
      ok.onclick = function () { done(true); };
      $("#confirm-cancel").onclick = function () { done(false); };
      dlg.addEventListener("cancel", onCancel);
      openDialog(dlg);
      $("#confirm-cancel").focus();
    });
  }

  /* ---------- loading pop-up (App.busy): spinner, then ✓ (closes itself) or ✗ + OK ----------
     open({title, text, guard, delay}) shows after `delay` ms (default 700) so fast work never flashes;
     guard: Escape ignored and leaving the page asks first. wrap(promise, {title, delay, failTitle, failText, inline})
     runs open → close / fail around a promise and hands back the same value or error. */
  var busy = (function () {
    var st = { id: 0, active: false, shown: false, timer: null, guard: false, failed: false, back: null, onOk: null };
    function dlg() { return $("#busy-dialog"); }
    function onLeave(e) { e.preventDefault(); e.returnValue = ""; return ""; }
    function setGuard(on) {
      if (on === st.guard) return;
      st.guard = on;
      if (on) window.addEventListener("beforeunload", onLeave); else window.removeEventListener("beforeunload", onLeave);
    }
    function fill(o, title) {
      $("#busy-title").textContent = o.title || t(title);
      $("#busy-step").textContent = "";
      $("#busy-text").textContent = o.text || "";
    }
    function state(name) {
      var d = dlg();
      d.classList.toggle("is-done", name === "done");
      d.classList.toggle("is-failed", name === "failed");
      $("#busy-actions").hidden = name !== "failed";
      st.failed = name === "failed";
    }
    function show() {
      st.timer = null;
      var d = dlg();
      if (!d || typeof d.showModal !== "function") return;
      if (!st.shown) st.back = document.activeElement;
      st.shown = true;
      openDialog(d);
      if (!st.failed) d.focus();
    }
    function hide(after) {
      var d = dlg(), back = st.back;
      st.shown = false; st.back = null;
      closeDialog(d, function () {
        state("");
        if (back && back.focus && document.contains(back)) back.focus();
        if (after) after();
      });
    }
    function stop() { clearTimeout(st.timer); st.timer = null; st.active = false; setGuard(false); }

    function open(o) {
      o = o || {};
      clearTimeout(st.timer);
      st.id++; st.active = true;
      state(""); fill(o, "busy.loading");
      setGuard(!!o.guard);
      var delay = o.delay == null ? 700 : o.delay;
      if (st.shown || delay <= 0) show(); else st.timer = setTimeout(show, delay);
      return st.id;
    }
    function step(text) { $("#busy-step").textContent = text || ""; }
    function done(o) {
      o = o || {};
      var wasShown = st.shown;
      stop();
      if (!wasShown) return Promise.resolve();
      state("done"); fill(o, "busy.done");
      var id = st.id;
      return new Promise(function (resolve) {
        setTimeout(function () { if (st.id === id && !st.active) hide(resolve); else resolve(); }, 1800);
      });
    }
    function fail(o) {
      o = o || {};
      stop();
      state("failed"); fill(o, "busy.failed");
      show();
      $("#busy-ok").focus();
      var id = st.id;
      return new Promise(function (resolve) {
        st.onOk = function () { st.onOk = null; if (st.id === id) hide(resolve); else resolve(); };
      });
    }
    function close() { stop(); if (st.shown) hide(); }
    function errText(e) {
      var code = e && e.code;
      var key = "busy.err." + code;
      return Object.prototype.hasOwnProperty.call(STR, key) ? t(key) : t("busy.err.other");
    }
    function wrap(p, o) {
      o = o || {};
      var id = open({ title: o.title, text: o.text, delay: o.delay, guard: o.guard });
      return Promise.resolve(p).then(function (v) {
        if (st.id === id) close();
        return v;
      }, function (e) {
        if (st.id === id) {
          var inl = o.inline || [];
          if (typeof inl === "function" ? inl(e) : inl.indexOf(e && e.code) !== -1) close();
          else fail({ title: o.failTitle, text: typeof o.failText === "function" ? o.failText(e) : (o.failText || errText(e)) });
        }
        throw e;
      });
    }
    function init() {
      var d = dlg();
      if (!d) return;
      d.addEventListener("cancel", function (e) {
        e.preventDefault();                  // Escape: never while working; on a failure it means OK
        if (st.failed && st.onOk) st.onOk();
      });
      $("#busy-ok").addEventListener("click", function () { if (st.onOk) st.onOk(); });
    }
    return { open: open, step: step, done: done, fail: fail, close: close, wrap: wrap, errText: errText,
      isOpen: function () { return st.shown; }, init: init };
  })();

  /* ---------- theme ---------- */
  var THEMES = ["auto", "light", "dark"];
  var media = window.matchMedia ? matchMedia("(prefers-color-scheme: dark)") : null;
  function themePref() {
    var p = Store.get("theme", "auto");
    return THEMES.indexOf(p) === -1 ? "auto" : p;
  }
  function applyTheme() {
    var pref = themePref();
    var dark = pref === "dark" || (pref === "auto" && media && media.matches);
    doc.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    doc.documentElement.setAttribute("data-theme-pref", pref);
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0b1220" : "#01417b");
    var btn = $("#theme-btn");
    if (btn) btn.setAttribute("aria-label", t("theme.btn", { mode: t("theme." + pref) }));
    $$('#theme-seg input').forEach(function (r) { r.checked = r.value === pref; });
  }
  function setTheme(pref) {
    if (pref === "auto") Store.remove("theme"); else Store.set("theme", pref);
    applyTheme();
  }

  /* ---------- language ---------- */
  function saveLang(l) {
    if (l === "th") Store.remove("lang"); else Store.set("lang", l);
  }
  function applyLang() {
    var l = lang();
    doc.documentElement.setAttribute("lang", l);
    var btn = $("#lang-btn");
    if (btn) { btn.textContent = t("lang.btn"); btn.setAttribute("aria-label", t("lang.btnLabel")); btn.setAttribute("lang", l === "en" ? "th" : "en"); }
    $$('#lang-seg input').forEach(function (r) { r.checked = r.value === l; });
  }
  function setLang(l) {
    if (LANGS.indexOf(l) === -1 || l === lang()) return;
    saveLang(l);
    applyLang();
    applyStrings(doc);
    applyTheme();
    initFooter();
    var ver = $("#about-version"); if (ver) ver.textContent = t("about.version");
    renderTracks(); renderVoice(); renderNewPerDay();
    doc.dispatchEvent(new CustomEvent("langchange", { detail: { lang: l } }));
    show(true); /* the open page draws itself again in the new language */
  }

  /* ---------- scripts loaded on demand (exam pages) ---------- */
  var loading = {};
  function loadScript(src) {
    if (!loading[src]) loading[src] = new Promise(function (resolve, reject) {
      var s = doc.createElement("script");
      s.src = src + (src.indexOf("?") === -1 ? "?v=" + VERSION : "");
      s.onload = function () { resolve(); };
      s.onerror = function () { delete loading[src]; s.remove(); reject(new Error("load " + src)); };
      doc.body.appendChild(s);
    });
    return loading[src];
  }
  var LAZY = { verify: ["js/exam-api.js", "js/verify.js"], login: ["js/exam-api.js", "js/login.js"], exam: ["js/exam-api.js", "js/charts.js", "js/exam.js"], staff: ["js/exam-api.js", "js/exam.js", "js/exam-import.js", "js/xlsx-read.js", "js/charts.js", "js/staff-results.js", "js/staff-certs.js", "js/staff.js"] };
  function loadPage(name) {
    var list = LAZY[name];
    list.reduce(function (p, src) { return p.then(function () { return loadScript(src); }); }, Promise.resolve())
      .catch(function () { var root = $("#" + name + "-root"); if (root && !root.firstChild) { root.innerHTML = ""; var p = doc.createElement("p"); p.className = "notice"; p.textContent = t("exam.offline"); root.appendChild(p); } });
  }

  /* ---------- routes ---------- */
  var routeHooks = {};
  var current = null;
  function parseHash() {
    var h = (location.hash || "").replace(/^#/, "");
    var parts = h.split("/");
    return { name: decodeURIComponent(parts[0] || "home"), param: parts.slice(1).map(decodeURIComponent).join("/") };
  }
  function show(first) {
    var r = parseHash();
    var panel = $('[data-route="' + r.name.replace(/[^a-z0-9-]/gi, "") + '"]');
    if (!panel) { r = { name: "home", param: "" }; panel = $('[data-route="home"]'); }
    $$(".panel").forEach(function (p) { p.hidden = p !== panel; });
    $$("[data-route-link]").forEach(function (a) {
      if (a.getAttribute("data-route-link") === r.name) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    $$(".nav-group").forEach(function (g) {
      var btn = $(".nav-group-btn", g);
      if (btn) btn.classList.toggle("is-current", !!$('[aria-current="page"]', g));
    });
    var titleKey = panel.getAttribute("data-title");
    doc.title = titleKey ? t("title.page", { page: t(titleKey) }) : t("title.home");
    closeMenu(); closeGroups();
    current = r;
    if (r.name !== "exam" && !(r.name === "login" && r.param === "sso") && /[?&]code=/.test(location.search) && history.replaceState) {
      history.replaceState(null, "", location.pathname + location.hash); /* the exam code stays only while on #exam */
    }
    if (LAZY[r.name]) loadPage(r.name);
    if (r.name === "progress") renderProgress();
    if (r.name === "home") renderBackupInfo();
    if (routeHooks[r.name]) routeHooks[r.name].forEach(function (fn) { try { fn(r.param, panel); } catch (e) { console.error(e); } });
    doc.dispatchEvent(new CustomEvent("routechange", { detail: r }));
    if (!first) {
      window.scrollTo(0, 0);
      var h1 = $("h1", panel);
      if (h1) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: true }); }
      panel.classList.remove("panel-enter"); void panel.offsetWidth; panel.classList.add("panel-enter");
    }
  }
  function go(name, param) { location.hash = "#" + name + (param ? "/" + encodeURIComponent(param) : ""); }

  /* ---------- "more" menu ---------- */
  function closeMenu() {
    var m = $("#more-menu"); var b = $("#more-btn");
    if (!m || m.hidden) return;
    m.hidden = true; b.setAttribute("aria-expanded", "false");
  }
  /* PC header groups: one drop-down open at a time */
  function closeGroups(except) {
    $$(".nav-group-btn").forEach(function (btn) {
      if (btn === except) return;
      var d = doc.getElementById(btn.getAttribute("aria-controls"));
      if (d && !d.hidden) { d.hidden = true; btn.setAttribute("aria-expanded", "false"); }
    });
  }
  function initGroups() {
    $$(".nav-group-btn").forEach(function (btn) {
      var d = doc.getElementById(btn.getAttribute("aria-controls"));
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        closeGroups(btn);
        var open = d.hidden;
        d.hidden = !open; btn.setAttribute("aria-expanded", open ? "true" : "false");
      });
      d.addEventListener("click", function (e) { if (e.target.closest("a")) closeGroups(); });
    });
    doc.addEventListener("click", function (e) { if (!e.target.closest(".nav-group")) closeGroups(); });
    doc.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      var open = $('.nav-group-btn[aria-expanded="true"]');
      if (open) { closeGroups(); open.focus(); }
    });
  }
  function initMenu() {
    var m = $("#more-menu"); var b = $("#more-btn");
    b.addEventListener("click", function (e) {
      e.stopPropagation();
      var open = m.hidden;
      m.hidden = !open; b.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) { var first = $("a", m); if (first) first.focus(); }
    });
    doc.addEventListener("click", function (e) { if (!m.hidden && !m.contains(e.target)) closeMenu(); });
    doc.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !m.hidden) { closeMenu(); b.focus(); }
    });
  }

  /* ---------- progress summary ---------- */
  function counts() {
    var srs = Store.get("srs", {}) || {};
    var lessons = Store.get("lessons", {}) || {};
    var placement = Store.get("placement", null);
    var days = Store.get("days", []) || [];
    return {
      streak: Stats.streak(days, Stats.today()),
      days: days.length,
      words: Object.keys(srs).filter(function (k) { return srs[k] && srs[k].interval >= 21; }).length,
      lessons: Object.keys(lessons).filter(function (k) { return lessons[k] && lessons[k].done; }).length,
      level: placement && placement.level ? placement.level : ""
    };
  }
  function renderProgress() {
    renderBackupInfo();
    var c = counts();
    $("#stat-streak").textContent = c.streak;
    $("#stat-words").textContent = c.words;
    $("#stat-lessons").textContent = c.lessons;
    $("#stat-level").textContent = c.level ? (c.level === "S" ? t("level.S") : c.level) : t("progress.levelNone");
    $("#stat-level").classList.toggle("stat-empty", !c.level);
    $("#stat-days").textContent = c.days ? t("progress.days", { n: c.days }) : "";
  }

  /* ---------- backup / restore / reset ---------- */
  function setMsg(text, kind) {
    var el = $("#backup-msg");
    el.textContent = text || "";
    el.className = "form-msg" + (kind ? " is-" + kind : "");
  }
  function saveBackup() {
    Store.set("lastBackup", Date.now());
    var data = Store.exportData();
    var name = "transcom-learn-backup-" + Stats.today() + ".json";
    var blob = new Blob([JSON.stringify(data, null, 1)], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var a = doc.createElement("a");
    a.href = url; a.download = name; a.rel = "noopener";
    doc.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    setMsg(t("backup.saved", { file: name }), "ok");
    renderBackupInfo();
    return name;
  }

  /* reminder (owner 2026-12-01: backup file first; a sync code only if many people use the app):
     show after 2 study days with no backup, or 7 study days since the last one; "later" waits 3 more study days */
  function backupDue() {
    var days = Store.get("days", []) || [];
    var last = Store.get("lastBackup", 0);
    var since = last ? days.filter(function (d) { return d > Stats.dayKey(new Date(last)); }).length : days.length;
    var snooze = Store.get("remindSnooze", -1);
    if (snooze >= 0 && days.length < snooze + 3) return false;
    return last ? since >= 7 : days.length >= 2;
  }
  function renderBackupInfo() {
    var last = Store.get("lastBackup", 0);
    var el = $("#backup-last");
    if (el) el.textContent = last ? t("backup.last", { date: new Date(last).toLocaleDateString(locale(), { dateStyle: "long" }) }) : t("backup.never");
    var card = $("#backup-remind");
    if (card) card.hidden = !backupDue();
  }
  function restoreFile(file) {
    if (!file) return;
    if (file.size > (CFG.backupMaxBytes || 5242880)) { setMsg(t("backup.tooBig"), "error"); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var obj;
      try { obj = JSON.parse(reader.result); } catch (e) { setMsg(t("backup.invalid"), "error"); return; }
      var check = Store.validate(obj);
      if (!check.ok) { setMsg(t(check.error === "newer" ? "backup.newer" : "backup.invalid"), "error"); return; }
      var when = new Date(obj.exportedAt);
      var dateText = isNaN(when) ? "-" : when.toLocaleString(locale(), { dateStyle: "long", timeStyle: "short" });
      confirmBox({ title: t("backup.confirmTitle"), text: t("backup.confirm", { date: dateText }), ok: t("backup.confirmBtn") })
        .then(function (yes) {
          if (!yes) return;
          Store.importData(obj);
          refreshAll();
          setMsg(t("backup.restored"), "ok");
        });
    };
    reader.onerror = function () { setMsg(t("backup.invalid"), "error"); };
    reader.readAsText(file);
  }
  function resetAll() {
    confirmBox({ title: t("reset.confirmTitle"), text: t("reset.confirm"), ok: t("reset.confirmBtn"), danger: true })
      .then(function (yes) {
        if (!yes) return;
        Store.clear();
        refreshAll();
        setMsg(t("reset.done"), "ok");
      });
  }
  function initBackup() {
    $("#backup-save").addEventListener("click", saveBackup);
    var input = $("#backup-file");
    $("#backup-restore").addEventListener("click", function () { setMsg(""); input.value = ""; input.click(); });
    input.addEventListener("change", function () { restoreFile(input.files && input.files[0]); });
    $("#reset-btn").addEventListener("click", resetAll);
    $("#remind-save").addEventListener("click", function () { var name = saveBackup(); toast(t("backup.saved", { file: name })); });
    $("#remind-later").addEventListener("click", function () {
      Store.set("remindSnooze", (Store.get("days", []) || []).length);
      renderBackupInfo();
    });
  }

  /* ---------- interests (owner 2026-12-04: chosen only in Settings — never asked before the placement test) ----------
     Store "tracks": [] = all areas (not sure yet), absent = never chosen (also all areas). */
  function chosenTracks() {
    return (Store.get("tracks", []) || []).filter(function (x) { return (CFG.trackChoices || []).indexOf(x) !== -1; });
  }
  /* does content with these tracks suit the learner's interests? (suggested first when true; everything stays open) */
  function interestFits(tracks, chosen) {
    tracks = tracks || []; chosen = chosen || chosenTracks();
    var work = CFG.workTracks || [];
    var kidsOnly = tracks.length && tracks.every(function (x) { return x === "kids"; });
    var kids = chosen.indexOf("kids") !== -1;
    if (tracks.some(function (x) { return x !== "kids" && x !== "core" && chosen.indexOf(x) !== -1; })) return true;
    if (kids) return tracks.indexOf("kids") !== -1 || !tracks.some(function (x) { return work.indexOf(x) !== -1; });
    if (kidsOnly) return false;
    return !chosen.length || tracks.indexOf("core") !== -1;
  }
  function kidsMode() { return chosenTracks().indexOf("kids") !== -1; }
  function interestsAsked() { return Store.get("tracks", null) !== null; }
  function interestLabel() {
    var cur = chosenTracks();
    return cur.length ? cur.map(function (x) { return t("track." + x); }).join(" · ") : t("interest.all");
  }
  /* checkbox list, max CFG.maxTracks; returns {el, value()} — nothing is saved until the caller saves */
  function interestPicker(initial) {
    var max = CFG.maxTracks || 2;
    var box = doc.createElement("div");
    box.className = "choice-list";
    function inputs() { return $$("input", box); }
    function sync() {
      var n = inputs().filter(function (i) { return i.checked; }).length;
      inputs().forEach(function (i) { i.disabled = !i.checked && n >= max; });
    }
    (CFG.trackChoices || []).forEach(function (id) {
      var label = doc.createElement("label");
      label.className = "choice";
      var input = doc.createElement("input");
      input.type = "checkbox"; input.name = "tracks"; input.value = id; input.checked = (initial || []).indexOf(id) !== -1;
      input.addEventListener("change", sync);
      var body = doc.createElement("span"); body.className = "choice-body";
      var title = doc.createElement("span"); title.className = "choice-title"; title.textContent = t("track." + id);
      var text = doc.createElement("span"); text.className = "choice-text";
      /* each topic stays on one line, so Thai loanwords (โอเพ่นวอเตอร์) never break in the middle */
      t("track." + id + ".text").split(" ").forEach(function (w, k) {
        if (k) text.appendChild(doc.createTextNode(" "));
        var span = doc.createElement("span"); span.className = "nowrap"; span.textContent = w; text.appendChild(span);
      });
      body.appendChild(title); body.appendChild(text);
      label.appendChild(input); label.appendChild(body);
      box.appendChild(label);
    });
    sync();
    return { el: box, value: function () { return inputs().filter(function (i) { return i.checked; }).map(function (i) { return i.value; }); } };
  }
  function saveInterests(list) {
    Store.set("tracks", list);
    doc.dispatchEvent(new CustomEvent("datachange"));
  }

  /* ---------- settings ---------- */
  function renderTracks() {
    $("#interest-now").textContent = interestLabel();
    $("#interest-view").hidden = false;
    var edit = $("#interest-edit");
    edit.hidden = true; edit.textContent = "";
  }
  function editInterests() {
    var edit = $("#interest-edit");
    var picker = interestPicker(chosenTracks());
    edit.textContent = "";
    var hint = doc.createElement("p"); hint.className = "hint"; hint.textContent = t("interest.editHint");
    var row = doc.createElement("div"); row.className = "set-actions";
    var save = doc.createElement("button"); save.type = "button"; save.className = "btn btn-primary"; save.id = "interest-save";
    save.textContent = t("interest.save");
    save.addEventListener("click", function () { saveInterests(picker.value()); renderTracks(); toast(t("settings.saved")); $("#interest-change").focus(); });
    var cancel = doc.createElement("button"); cancel.type = "button"; cancel.className = "btn btn-outline"; cancel.id = "interest-cancel";
    cancel.textContent = t("interest.cancel");
    cancel.addEventListener("click", function () { renderTracks(); $("#interest-change").focus(); });
    row.appendChild(save); row.appendChild(cancel);
    edit.appendChild(hint); edit.appendChild(picker.el); edit.appendChild(row);
    $("#interest-view").hidden = true;
    edit.hidden = false;
    var first = $("input", edit); if (first) first.focus();
  }
  function seg(sel, value) { $$(sel + " input").forEach(function (r) { r.checked = String(r.value) === String(value); }); }
  function renderVoice() {
    var S = window.Speech;
    var ok = !!(S && S.supported());
    $("#voice-none").hidden = ok;
    $("#voice-opts").hidden = !ok;
    seg("#accent-seg", Store.get("accent", "US"));
    seg("#rate-seg", Store.get("rate", "normal"));
    $("#accent-missing").hidden = !(ok && S.accentMissing());
  }
  function renderNewPerDay() {
    var box = $("#newday-seg");
    if (!box.firstChild) {
      (CFG.newPerDayChoices || []).forEach(function (n) {
        var label = doc.createElement("label");
        var input = doc.createElement("input");
        input.type = "radio"; input.name = "newday"; input.value = n;
        input.addEventListener("change", function () { if (input.checked) { Store.set("newPerDay", n); toast(t("settings.saved")); } });
        var span = doc.createElement("span"); span.textContent = String(n);
        label.appendChild(input); label.appendChild(span);
        box.appendChild(label);
      });
    }
    seg("#newday-seg", Store.get("newPerDay", CFG.newPerDay || 10));
  }
  function initSettings() {
    $$('#theme-seg input').forEach(function (r) {
      r.addEventListener("change", function () { if (r.checked) setTheme(r.value); });
    });
    $$('#lang-seg input').forEach(function (r) {
      r.addEventListener("change", function () { if (r.checked) setLang(r.value); });
    });
    $$('#accent-seg input').forEach(function (r) {
      r.addEventListener("change", function () { if (r.checked) { Store.set("accent", r.value); renderVoice(); toast(t("settings.saved")); } });
    });
    $$('#rate-seg input').forEach(function (r) {
      r.addEventListener("change", function () { if (r.checked) { Store.set("rate", r.value); toast(t("settings.saved")); } });
    });
    $("#voice-test").addEventListener("click", function () { if (window.Speech) Speech.speak(t("settings.testText")); });
    if (window.Speech) Speech.onChange(renderVoice);
    $("#interest-change").addEventListener("click", editInterests);
    renderTracks();
    renderVoice();
    renderNewPerDay();
  }

  function refreshAll() {
    applyTheme();
    renderTracks();
    renderVoice();
    renderNewPerDay();
    renderProgress();
    doc.dispatchEvent(new CustomEvent("datachange"));
  }

  /* ---------- install (PWA) ---------- */
  function isStandalone() {
    return (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  }
  function initInstall() {
    var card = $("#install-card");
    if (isStandalone()) return;
    card.hidden = false;
    var deferred = null;
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferred = e;
      $("#install-btn").hidden = false;
      $("#install-steps").hidden = true;
    });
    $("#install-btn").addEventListener("click", function () {
      if (!deferred) return;
      deferred.prompt();
      deferred.userChoice.then(function () { deferred = null; });
    });
    window.addEventListener("appinstalled", function () { card.hidden = true; toast(t("install.done")); });
  }

  /* ---------- service worker: offline + sure updates ---------- */
  function initSW() {
    if (!("serviceWorker" in navigator)) return;
    var secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
    if (!secure) return;
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (hadController) $("#update-bar").hidden = false; /* a newer version took over */
      else toast(t("offline.ready"));                       /* first visit: files saved for offline */
      hadController = true;
    });
    $("#update-btn").addEventListener("click", function () { location.reload(); });
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(function (reg) {
      var last = Date.now();
      doc.addEventListener("visibilitychange", function () {
        if (doc.visibilityState === "visible" && Date.now() - last > 30 * 60 * 1000) { last = Date.now(); reg.update().catch(function () {}); }
      });
    }).catch(function () { /* offline use unavailable; the site still works */ });
  }

  /* ---------- footer: contacts from config, © year in the Buddhist era ---------- */
  function initFooter() {
    var c = CFG.contact || {};
    var href = { line: c.lineUrl, phone: c.phoneTel ? "tel:" + c.phoneTel : "", email: c.email ? "mailto:" + c.email : "" };
    var text = { line: c.lineId, phone: c.phoneDisplay, email: c.email, hours: lang() === "en" && c.hoursEn ? c.hoursEn : c.hours };
    $$("[data-contact]").forEach(function (a) {
      var k = a.getAttribute("data-contact");
      if (href[k]) a.href = href[k]; else a.closest("li").hidden = true;
    });
    $$("[data-contact-text]").forEach(function (el) {
      var k = el.getAttribute("data-contact-text");
      if (text[k]) el.textContent = text[k]; else if (el.tagName === "LI") el.hidden = true;
    });
    if (c.showLine === false) $$('[data-contact-item="line"]').forEach(function (li) { li.hidden = true; });
    var rights = $("#footer-rights");
    if (rights) rights.textContent = t("footer.rights", { year: new Date().getFullYear() + (lang() === "en" ? 0 : 543) });
  }

  /* ---------- start ---------- */
  function init() {
    try { var q = new URLSearchParams(location.search).get("lang"); if (LANGS.indexOf(q) !== -1) saveLang(q); } catch (e) { /* old browser */ }
    /* a certificate's QR (?verify=CODE) opens the check page even without the #verify part */
    try { if (new URLSearchParams(location.search).get("verify") && !location.hash) history.replaceState(history.state, "", location.pathname + location.search + "#verify"); } catch (e) { /* old browser */ }
    applyLang();
    applyStrings(doc);
    $$("[data-main-site]").forEach(function (a) { a.href = CFG.mainSiteUrl; });
    $$("[data-contact-link]").forEach(function (a) { a.href = CFG.contactUrl; });
    initFooter();
    busy.init();
    $("#about-version").textContent = t("about.version");
    applyTheme();
    if (media) {
      var onMedia = function () { if (themePref() === "auto") applyTheme(); };
      if (media.addEventListener) media.addEventListener("change", onMedia); else if (media.addListener) media.addListener(onMedia);
    }
    $("#theme-btn").addEventListener("click", function () {
      var next = THEMES[(THEMES.indexOf(themePref()) + 1) % THEMES.length];
      setTheme(next);
      toast(t("theme.label") + ": " + t("theme." + next));
    });
    $("#lang-btn").addEventListener("click", function () { setLang(lang() === "en" ? "th" : "en"); });
    $(".skip-link").addEventListener("click", function (e) { e.preventDefault(); $("#main").focus(); });
    if (!Store.persistent) $("#storage-warn").hidden = false;
    Store.onChange(function (ev) { if (ev.type === "storage-failed") $("#storage-warn").hidden = false; });
    initMenu(); initGroups();
    initSettings();
    initBackup();
    initInstall();
    window.addEventListener("hashchange", function () { show(false); });
    show(true);
    initSW();
  }

  window.App = {
    version: VERSION,
    config: CFG,
    store: Store,
    t: t,
    lang: lang,
    locale: locale,
    setLang: setLang,
    applyStrings: applyStrings,
    go: go,
    route: function () { return current; },
    /* later phases: App.onRoute("vocab", function (param, panel) { … }) runs each time that page opens */
    onRoute: function (name, fn) {
      (routeHooks[name] = routeHooks[name] || []).push(fn);
      if (current && current.name === name) fn(current.param, $('[data-route="' + name + '"]'));
    },
    toast: toast,
    confirm: confirmBox,
    busy: busy,
    openDialog: openDialog,
    closeDialog: closeDialog,
    loadScript: loadScript,
    interests: { picker: interestPicker, chosen: chosenTracks, asked: interestsAsked, fits: interestFits, kids: kidsMode, label: interestLabel, save: saveInterests },
    counts: counts,
    refresh: refreshAll
  };

  /* #privacy/exam and #privacy/learn open the policy at that part (owner 2026-12-09: learning vs exams/training) */
  window.App.onRoute("privacy", function (param) {
    var el = param && doc.getElementById("privacy-" + param);
    if (el) requestAnimationFrame(function () { el.scrollIntoView(); });
  });

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", init); else init();
})();
