/* exam.js — examinee page #exam: code → my exams → notice → taking the exam (timer, autosave, resume) → result.
   Talks to the exam Web App through ExamApi (enter, start, save, submit, result). Texts are bilingual:
   each key has a Thai string "exam.x" and an English "exam.x.en"; #exam-lang picks Thai, English or both.
   window.Exam._state() is for tests. */
(function () {
  "use strict";
  var App = window.App, UI = window.UI, Store = window.Store, STR = window.STR, Api = window.ExamApi;
  var h = UI.h;
  /* A key with an ".en" twin is the Thai side of a pair (bi / plain show both), so it stays Thai whatever the site
     language; a key without one follows the site language (App.t). */
  function t(k, v) { return App.t(k, v, Object.prototype.hasOwnProperty.call(STR, k + ".en") ? "th" : null); }
  var SAVE_QUIET = 2000, RETRY = 5000;
  /* Sending (owner 2026-12-13): at time-up everyone is sent at once and the server takes them one by one, so the last ones
     waited past the usual 25 s and saw a cross. Sending waits up to SUBMIT_WAIT and tries again by itself up to SUBMIT_TRIES
     times (a second submit of a sent paper answers "done", which counts as sent). */
  var SUBMIT_WAIT = 120000, SUBMIT_TRIES = 3;

  var S = {
    view: "code", code: "", info: null, exam: null, error: null,
    attempt: null, paper: null, flat: [], answers: {}, pending: {}, flags: {}, cur: null, leaves: 0, leavesDirty: false,
    dash: false, tab: "overview", section: 0, offset: 0, saving: "saved", lang: App.lang && App.lang() === "en" ? "en" : "both", langPicked: false, submitting: false, result: null
  };
  var root = null, saveTimer = null, inflight = false, tick = null, videoObs = null, imgDialog = null, waitTimer = null;
  var WAIT_CHECK = 60000;

  /* ---------- texts ---------- */
  function has(k) { return Object.prototype.hasOwnProperty.call(STR, k); }
  function bi(key, vars, tag, cls) {
    var en = has(key + ".en") ? t(key + ".en", vars) : "";
    return pair(t(key, vars), en, tag, cls);
  }
  /* Thai + English for content and texts; a side that is empty is not hidden by the toggle */
  function pair(th, en, tag, cls) {
    th = th || ""; en = en || "";
    var kids = [];
    if (th && en) kids = [h("span", { class: "l-th", text: th }), h("span", { class: "l-en", lang: "en", text: en })];
    else kids = [h("span", { text: th || en, lang: th ? null : "en" })];
    return h(tag || "span", { class: "bi" + (cls ? " " + cls : "") }, kids);
  }
  /* one plain string in the chosen language(s), for dialogs and labels */
  function plain(key, vars) {
    var th = t(key, vars), en = has(key + ".en") ? t(key + ".en", vars) : "";
    if (!en || S.lang === "th") return th;
    if (S.lang === "en") return en;
    return th + " / " + en;
  }
  function errKey(e) {
    var code = e && e.code || "server";
    if (code === "not_setup") return "exam.notSetup";
    return has("exam.err." + code) ? "exam.err." + code : "exam.err.server";
  }
  function errorBox(e) {
    var box = h("div", { class: "exam-error notice notice-warn", role: "alert" }, [bi(errKey(e), null, "p", "bi-block")]);
    if (e && e.ref) box.appendChild(h("p", { class: "hint", text: t("exam.ref", { ref: e.ref }) }));
    return box;
  }
  function fmtDate(ms) {
    var d = new Date(Number(ms));
    try {
      return { th: d.toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }), en: d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) };
    } catch (e) { return { th: d.toString(), en: d.toString() }; }
  }
  function btn(key, attrs, cls) {
    return h("button", Object.assign({ type: "button", class: "btn " + (cls || "btn-primary") }, attrs || {}), [bi(key)]);
  }

  /* ---------- layout ---------- */
  function setLang(l) {
    S.lang = l;
    if (root) root.setAttribute("data-lang", l);
    document.querySelectorAll("#exam-lang [data-lang]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-lang") === l)); });
  }
  function langToggle() {
    var g = h("div", { id: "exam-lang", class: "exam-lang", role: "group", "aria-label": t("exam.langLabel") });
    [["th", "exam.langTh"], ["en", "exam.langEn"], ["both", "exam.langBoth"]].forEach(function (x) {
      g.appendChild(h("button", { type: "button", "data-lang": x[0], "aria-pressed": String(S.lang === x[0]), text: t(x[1]),
        onclick: function () { S.langPicked = true; setLang(x[0]); } }));
    });
    return g;
  }
  function headerTop() {
    var hd = document.querySelector(".site-header");
    if (root) root.style.setProperty("--exam-top", (hd ? hd.offsetHeight : 0) + "px");
  }
  function paint(kids, bar) {
    clearInterval(waitTimer); waitTimer = null;
    root.textContent = "";
    root.setAttribute("data-view", S.view);
    var panel = document.getElementById("page-exam");
    if (panel) panel.classList.toggle("xd-wide", S.view === "dash" || S.view === "take");
    document.body.classList.toggle("exam-taking", S.view === "take");
    root.appendChild(bar || h("div", { class: "exam-bar" }, [langToggle()]));
    kids.forEach(function (k) { if (k) root.appendChild(k); });
    headerTop();
  }

  /* ---------- code ---------- */
  function codeView(exists) {
    S.view = exists ? "exists" : "code"; stopTimer();
    var input = h("input", { id: "exam-code", class: "exam-input exam-code-input", type: "text", autocomplete: "off", autocapitalize: "characters",
      spellcheck: "false", maxlength: "200", "aria-describedby": "exam-code-warn exam-code-hint", value: S.code || null });
    var exists = S.view === "exists";
    var warn = h("p", { id: "exam-code-warn", class: "exam-code-warn", role: "status" });
    var form = h("form", { class: "card exam-code-form", novalidate: true }, [
      exists ? h("div", { class: "notice notice-warn exam-exists", role: "status" }, [bi("exam.reg.exists", null, "p", "bi-block")]) : null,
      h("label", { for: "exam-code", class: "field-label" }, [bi("exam.codeLabel")]),
      input,
      warn,
      h("p", { id: "exam-code-hint", class: "hint" }, [bi("exam.codeHint")]),
      S.error ? errorBox(S.error) : null,
      h("button", { type: "submit", id: "exam-enter", class: "btn btn-primary" }, [bi("exam.enter")])
    ]);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var v = input.value.trim();
      if (!v || codeCheck().bad.length) { input.focus(); return; }
      enter(v);
    });
    /* the box adds the dashes and upper case; O I L 0 1 and a Thai keyboard are told at once (owner 2026-12-17) */
    function codeCheck() {
      var r = Check.code(input.value, 8, input.selectionStart);
      if (!r.link && input.value !== r.value) { input.value = r.value; try { input.setSelectionRange(r.caret, r.caret); } catch (e) { /* ignore */ } }
      warn.textContent = "";
      if (r.bad.length) warn.appendChild(bi("exam.code.bad", { chars: r.bad.join(" ") }));
      else if (r.thai) warn.appendChild(bi("exam.code.thai"));
      return r;
    }
    input.addEventListener("input", codeCheck);
    var toLogin = Api.staffToken() ? null : h("p", { class: "exam-to-login" }, [bi("exam.toLoginText", null, "span", "hint"), " ",
      h("a", { id: "exam-to-login", href: "#login", class: "btn btn-link" }, [bi("exam.toLogin")])]);
    paint([bi("exam.codeTitle", null, "h2", "bi-block"), form, S.link ? forgotBox(exists) : null, toLogin]);
    if (exists) input.focus();
  }

  /* "forgot your code": only when the page came from a registration or shared-code link (the course is known) */
  function forgotBox(open) {
    var box = h("div", { class: "card exam-forgot" });
    function draw(isOpen) {
      box.textContent = "";
      if (!isOpen) {
        box.appendChild(h("button", { type: "button", id: "forgot-code", class: "btn-link", onclick: function () { draw(true); var f = document.getElementById("forgot-email"); if (f) f.focus(); } }, [bi("exam.forgot")]));
        return;
      }
      var em = h("input", { id: "forgot-email", class: "exam-input", type: "email", autocomplete: "email", inputmode: "email", maxlength: "200", value: S.existsEmail || null });
      var note = h("div", { class: "exam-forgot-note" });
      var go = h("button", { type: "button", id: "resend-code", class: "btn btn-outline" }, [bi("exam.resend")]);
      go.addEventListener("click", function () {
        note.textContent = "";
        var email = em.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { note.appendChild(errorBox({ code: "bad_email" })); em.focus(); return; }
        busy(go, true);
        load(Api.call("resendCode", Object.assign({ email: email }, S.link))).then(function () {
          busy(go, false);
          note.appendChild(h("p", { class: "notice exam-sent", role: "status" }, [bi("exam.sentNew", null, "span", "bi-block")]));
          var c = document.getElementById("exam-code"); if (c) { c.value = ""; c.focus(); }
        }, function (e) { busy(go, false); if (shown(e)) note.appendChild(errorBox(e)); });
      });
      box.appendChild(h("label", { for: "forgot-email", class: "field-label" }, [bi("exam.forgotEmail")]));
      box.appendChild(em);
      box.appendChild(go);
      box.appendChild(note);
    }
    draw(!!open);
    return box;
  }
  function busyNote() { return h("p", { class: "hint exam-loading", role: "status" }, [bi("exam.loading")]); }
  /* slow loads get the App.busy pop-up; connection and server errors are told there (✗), the rest next to the form */
  function popped(e) { var c = e && e.code; return !c || c === "offline" || c === "server" || c === "not_setup"; }
  function load(p) {
    return App.busy.wrap(p, { title: plain("busy.loading"), failTitle: plain("busy.failed"),
      failText: function (e) { return plain(errKey(e)); }, inline: function (e) { return !popped(e); } });
  }
  function shown(e) { return popped(e) ? null : e; }
  /* a pressed button shows a spinner and cannot be pressed again until the call answers */
  function busy(b, on) { if (!b) return; b.disabled = !!on; if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy"); }
  /* examinee calls: by code, or (signed in, no code) by the candidate row the session lobby gave for that course */
  function auth(e) { return S.code ? { code: S.code } : { candidateId: e && e._cand }; }
  function enterArgs() { return S.code ? { code: S.code } : {}; }
  /* the first-visit account step comes before the list, unless an attempt is in progress (that resumes first) */
  function groups(info) { return info.courses || [{ course: info.course, exams: info.exams, candidateId: info.candidateId }]; }
  function inProgress(info) {
    return groups(info).some(function (g) { return (g.exams || []).some(function (e) { return e.attempt && e.attempt.state === "in_progress"; }); });
  }
  function showList(r) {
    S.info = r;
    if (r.needsAccount && !inProgress(r)) return accountView();
    listView();
  }
  /* signed in, no code: every course of the session's email */
  function sessionEnter(tab) {
    S.code = ""; S.error = null; S.dash = true; S.tab = tab || S.tab || "overview";
    paint([busyNote()]);
    return load(fetchInfo()).then(function (r) {
      if ((!r.courses || !r.courses.length) && !(r.certs && r.certs.length)) { S.info = null; S.dash = false; return codeView(); }
      showList(r);
    }, function (e) {
      S.info = null;
      if (e && e.code === "signin") Api.setStaffToken(null); else S.error = shown(e);
      codeView();
    });
  }

  function enter(code) {
    S.code = code; S.error = null; S.dash = false;
    paint([busyNote()]);
    return load(Api.call("enter", { code: code })).then(function (r) {
      try {
        var u = new URL(location.href);
        if (u.searchParams.get("code") !== code) { u.searchParams.set("code", code); history.replaceState(history.state, "", u.pathname + u.search + u.hash); }
      } catch (e) { /* ignore */ }
      showList(r);
    }, function (e) {
      S.info = null;
      if (e && e.code === "shared") { S.error = null; S.shared = code; S.link = { shared: code }; return sharedView(); }
      if (e && e.code === "reg") { S.error = null; S.reg = code; S.regInfo = null; return regView(); }
      S.error = shown(e); codeView(S.view === "exists"); var f = document.getElementById("exam-code"); if (f) f.focus();
    });
  }

  /* ---------- shared code (plan ก.): name + email → a personal code for coming back ---------- */
  function sharedView() {
    S.view = "shared"; stopTimer();
    var field = function (id, key, attrs, hint) {
      var inp = h("input", Object.assign({ id: id, class: "exam-input", type: "text" }, attrs));
      return { input: inp, el: h("div", { class: "exam-field" }, [h("label", { for: id, class: "field-label" }, [bi(key)]), inp,
        hint ? h("p", { class: "hint", id: id + "-hint" }, [bi(hint)]) : null]) };
    };
    var nm = field("shared-name", "exam.shared.name", { autocomplete: "name", maxlength: "100", required: true });
    var em = field("shared-email", "exam.shared.email", { type: "email", autocomplete: "email", inputmode: "email", maxlength: "200", required: true });
    var org = field("shared-org", "exam.shared.org", { autocomplete: "organization", maxlength: "150" }, "exam.shared.orgHint");
    var go = h("button", { type: "submit", id: "shared-go", class: "btn btn-primary" }, [bi("exam.shared.go")]);
    var form = h("form", { class: "card exam-code-form", novalidate: true }, [
      h("p", {}, [bi("exam.shared.intro")]),
      nm.el, em.el, org.el,
      h("p", { class: "hint" }, [bi("exam.shared.privacy")]),
      S.error ? errorBox(S.error) : null,
      go
    ]);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (!nm.input.value.trim()) { S.error = { code: "bad_name" }; return sharedView(); }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em.input.value.trim())) { S.error = { code: "bad_email" }; S.draft = { name: nm.input.value, org: org.input.value, email: em.input.value }; return sharedView(); }
      busy(go, true);
      load(Api.call("enterShared", { code: S.shared, name: nm.input.value, email: em.input.value, org: org.input.value })).then(function (r) {
        if (r.exists) { S.existsEmail = em.input.value.trim(); S.link = { shared: S.shared }; S.shared = null; S.draft = null; S.error = null; return codeView(true); }
        S.myCode = r.code; S.shared = null; S.draft = null;
        enter(r.code);
      }, function (e) {
        S.error = shown(e); S.draft = { name: nm.input.value, org: org.input.value, email: em.input.value };
        if (e && (e.code === "bad_code" || e.code === "busy")) { S.shared = null; return codeView(); }
        sharedView();
      });
    });
    var d = S.draft || {};
    nm.input.value = d.name || ""; em.input.value = d.email || ""; org.input.value = d.org || "";
    paint([bi("exam.shared.title", null, "h2", "bi-block"), form,
      h("p", {}, [h("button", { type: "button", class: "btn-link", onclick: function () { S.shared = null; S.error = null; S.draft = null; codeView(); } }, [bi("exam.otherCode")])])]);
    var f = S.error && S.error.code === "bad_email" ? em.input : nm.input;
    if (S.error || !d.name) f.focus();
  }

  /* ---------- registration ahead of the day (owner 2026-12-08): ?reg=CODE#exam ---------- */
  function regView() {
    S.view = "reg"; stopTimer();
    S.link = { reg: S.reg };
    if (!S.regInfo) {
      paint([busyNote()]);
      return load(Api.call("regInfo", { reg: S.reg })).then(function (r) { S.regInfo = r; regView(); }, function (e) {
        S.error = shown(e); S.reg = null; S.link = null; codeView();
      });
    }
    var info = S.regInfo, c = info.course;
    var head = [bi("exam.reg.title", null, "h2", "bi-block"), pair(c.nameTh, c.nameEn, "p", "exam-course")];
    var other = h("p", {}, [h("button", { type: "button", id: "reg-have-code", class: "btn-link", onclick: function () { S.error = null; codeView(); } }, [bi("exam.reg.haveCode")])]);
    if (!info.open) return paint(head.concat([h("div", { class: "notice notice-warn exam-reg-closed", role: "status" }, [bi("exam.reg.closed", null, "p", "bi-block")]), other]));
    var field = function (id, key, attrs, hint) {
      var inp = h("input", Object.assign({ id: id, class: "exam-input", type: "text" }, attrs));
      return { input: inp, el: h("div", { class: "exam-field" }, [h("label", { for: id, class: "field-label" }, [bi(key)]), inp,
        hint ? h("p", { class: "hint", id: id + "-hint" }, [bi(hint)]) : null]) };
    };
    var nm = field("reg-name", "exam.shared.name", { autocomplete: "name", maxlength: "100", required: true });
    var em = field("reg-email", "exam.shared.email", { type: "email", autocomplete: "email", inputmode: "email", maxlength: "200", required: true });
    var org = field("reg-org", "exam.shared.org", { autocomplete: "organization", maxlength: "150" }, "exam.shared.orgHint");
    var go = h("button", { type: "submit", id: "reg-submit", class: "btn btn-primary" }, [bi("exam.reg.go")]);
    var privacy = h("p", { class: "hint exam-privacy" }, [bi("exam.shared.privacy", null, "span", "bi-block"),
      h("a", { href: "#privacy/exam", target: "_blank", rel: "noopener", class: "text-link" }, [bi("exam.privacyLink"), h("span", { class: "sr-only", text: " " + t("a11y.newTab") })])]);
    var form = h("form", { class: "card exam-code-form", novalidate: true }, [
      h("p", {}, [bi("exam.reg.intro")]), nm.el, em.el, org.el, privacy, S.error ? errorBox(S.error) : null, go]);
    var keep = function () { S.draft = { name: nm.input.value, org: org.input.value, email: em.input.value }; };
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      keep();
      if (!nm.input.value.trim()) { S.error = { code: "bad_name" }; return regView(); }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em.input.value.trim())) { S.error = { code: "bad_email" }; return regView(); }
      busy(go, true);
      load(Api.call("register", { reg: S.reg, name: nm.input.value, email: em.input.value, org: org.input.value })).then(function (r) {
        S.error = null; S.draft = null;
        if (r.exists) { S.existsEmail = em.input.value.trim(); return codeView(true); }
        S.regCode = r.code;
        enter(r.code);
      }, function (e) {
        busy(go, false);
        if (e && e.code === "reg_closed") { S.regInfo.open = false; S.error = null; return regView(); }
        S.error = shown(e);
        if (S.error) regView();
      });
    });
    var d = S.draft || {};
    nm.input.value = d.name || ""; em.input.value = d.email || ""; org.input.value = d.org || "";
    paint(head.concat([form, other]));
    var f = S.error && S.error.code === "bad_email" ? em.input : nm.input;
    if (S.error) f.focus();
  }

  /* ---------- my exams ---------- */
  function resultLine(res) {
    if (!res || !res.shown) return null;
    var kids = [bi("exam.cardScore", { total: res.total, max: res.max })];
    if (res.result) kids.push(h("span", { class: "exam-chip exam-res-" + res.result }, [bi("exam.res." + res.result)]));
    return h("p", { class: "exam-card-result" }, kids);
  }
  function listView() {
    if (S.dash) return dashView(S.tab);
    S.view = "list"; stopTimer();
    paint(listKids());
    listTimer();
  }
  function listKids() {
    var info = S.info, kids = [];
    if (!S.dash) kids.push(h("p", { class: "exam-registered" }, [h("span", { class: "exam-registered-mark", "aria-hidden": "true", text: "✓" }), bi("exam.registered")]));
    if (!S.dash) kids.push(bi("exam.hello", { name: info.candidate.name }, "h2", "bi-block"));
    if (S.myCode && S.myCode === S.code) kids.push(h("div", { id: "exam-mycode", class: "notice exam-mycode", role: "status" }, [
      bi("exam.shared.keep", null, "p", "bi-block"), h("p", { class: "exam-mycode-code", text: S.myCode }), bi("exam.shared.keepHint", null, "p", "hint bi-block")]));
    if (S.regCode && S.regCode === S.code) {
      var copyBtn = h("button", { type: "button", id: "reg-copy", class: "btn btn-outline btn-sm", onclick: function () { UI.copy(S.regCode, document.getElementById("reg-code")); App.toast(plain("exam.copied")); } }, [bi("exam.copy")]);
      kids.push(h("div", { id: "exam-mycode", class: "notice exam-mycode", role: "status" }, [
        bi("exam.reg.codeTitle", null, "p", "bi-block"), h("p", { id: "reg-code", class: "exam-mycode-code", text: S.regCode }),
        bi("exam.reg.emailed", null, "p", "hint bi-block"), copyBtn]));
    }
    if (S.error) kids.push(errorBox(S.error));
    var gs = groups(info), all = [];
    gs.forEach(function (g) {
      var box = h("section", { class: "exam-group" }, [pair(g.course.nameTh, g.course.nameEn, "p", "exam-course"),
        S.dash && (g.course.startDate || g.course.endDate) ? h("p", { class: "hint xd-dates", text: dayRange(g.course.startDate, g.course.endDate) }) : null]);
      kids.push(box);
      if (!g.exams.length) box.appendChild(h("p", { class: "notice" }, [bi("exam.noExams")]));
      g.exams.forEach(function (e) {
        e._cand = g.candidateId; all.push(e);
        var a = e.attempt, status;
        if (a && a.state === "in_progress") status = "inProgress";
        else if (a && a.state === "submitted") status = "submitted";
        else status = e.state === "open" ? "open" : e.state === "waiting" ? "waiting" : "closed";
        var meta = [h("span", { class: "exam-chip" }, [bi("exam.kind." + (e.kind === "post" ? "post" : "pre"))]),
          h("span", { class: "exam-chip exam-st-" + status }, [bi("exam.st." + status)])];
        if (status !== "waiting") meta.push(h("span", { class: "exam-meta" }, [e.minutes ? bi("exam.minutes", { n: e.minutes }) : bi("exam.noLimit")]));
        if (e.closeAt) { var d = fmtDate(e.closeAt); meta.push(h("span", { class: "exam-meta" }, [pair(t("exam.closeAt", { date: d.th }), t("exam.closeAt.en", { date: d.en }))])); }
        var actions = [], waitNote = null;
        if (status === "waiting") {
          waitNote = h("div", { class: "exam-wait-slot", "aria-live": "polite" });
          actions.push(btn("exam.waitingBtn", { "data-wait": e.id, onclick: function () {
            waitNote.textContent = "";
            waitNote.appendChild(h("p", { class: "notice exam-wait-note" }, [bi("exam.waitingText", null, "span", "bi-block")]));
          } }, "btn-outline"));
        } else if (e.canStart) {
          var k = a && a.state === "in_progress" ? "exam.resume" : a ? "exam.retake" : "exam.start";
          actions.push(btn(k, { "data-start": e.id, onclick: function () { S.error = null; if (a && a.state === "in_progress") startExam(e); else noticeView(e); } }));
        } else if (a && a.state === "submitted") {
          actions.push(btn("exam.viewResult", { "data-result": e.id, onclick: function () { S.exam = e; resultView(); } }, "btn-outline"));
        }
        box.appendChild(h("article", { class: "card exam-card" }, [
          pair(e.titleTh, e.titleEn, "h3", "exam-card-title"),
          h("p", { class: "exam-card-meta" }, meta),
          resultLine(e.result),
          actions.length ? h("div", { class: "exam-actions" }, actions) : null,
          waitNote
        ]));
      });
    });
    var waiting = all.some(function (e) { return e.state === "waiting"; });
    if (waiting) kids.push(h("div", { class: "exam-actions" }, [btn("exam.recheck", { id: "exam-recheck", onclick: function () { recheck(true); } }, "btn-outline")]));
    if (!S.dash) {
      kids.push(h("p", {}, [h("button", { type: "button", class: "btn-link", onclick: function () { S.info = null; S.error = null; codeView(); } }, [bi("exam.otherCode")])]));
      if (Api.staffToken()) kids.push(h("p", {}, [h("a", { id: "exam-profile", class: "btn-link", href: "#login/profile" }, [bi("exam.profile")])]));
    }
    if (!gs.length) kids.push(h("p", { class: "notice", text: App.t("xd.noExams") }));
    return kids;
  }
  /* an exam not open yet, or a written answer not marked yet: ask again every minute (and when the tab comes back) */
  function listTimer() {
    var all = [];
    groups(S.info).forEach(function (g) { all = all.concat(g.exams || []); });
    var waiting = all.some(function (e) { return e.state === "waiting"; }), marking = all.some(function (e) { return e.result && e.result.pending > 0; });
    if (waiting || marking) waitTimer = setInterval(function () { if (!document.hidden) recheck(false); }, WAIT_CHECK);
  }
  /* the waiting page asks again (every minute, or on "check again"); a quiet failure keeps the page as it is;
     an unchanged answer keeps the page too (no repaint, no jump) */
  function recheck(byHand) {
    var p = fetchInfo();
    return (byHand ? load(p) : p).then(function (r) {
      if ((S.view === "list" || S.view === "dash") && (byHand || JSON.stringify(Object.assign({}, r, { serverNow: 0 })) !== JSON.stringify(Object.assign({}, S.info, { serverNow: 0 })))) { S.info = r; listView(); }
    }, function () { /* keep the page */ });
  }

  /* ---------- first visit: set a password (required; no skip) ---------- */
  function accountView() {
    S.view = "account"; stopTimer();
    var field = function (id, key, attrs, hint) {
      var inp = h("input", Object.assign({ id: id, class: "exam-input", type: "text" }, attrs));
      return { input: inp, el: h("div", { class: "exam-field" }, [h("label", { for: id, class: "field-label" }, [bi(key)]), inp,
        hint ? h("p", { class: "hint", id: id + "-hint" }, [bi(hint)]) : null]) };
    };
    var cand = (S.info && S.info.candidate) || {};
    var nm = field("acct-name", "exam.acct.name", { autocomplete: "name", maxlength: "100", required: true, value: cand.name || null });
    var org = field("acct-org", "exam.acct.org", { autocomplete: "organization", maxlength: "150", value: cand.org || null });
    var pw = field("acct-pw", "exam.acct.pw", { type: "password", autocomplete: "new-password", maxlength: "200", required: true, "aria-describedby": "acct-pw-hint" }, "exam.acct.pwRule");
    var pw2 = field("acct-pw2", "exam.acct.pw2", { type: "password", autocomplete: "new-password", maxlength: "200", required: true });
    var note = h("div", { class: "exam-acct-note", "aria-live": "polite" });
    var go = h("button", { type: "submit", id: "acct-save", class: "btn btn-primary" }, [bi("exam.acct.save")]);
    var form = h("form", { class: "card exam-code-form", novalidate: true }, [bi("exam.acct.hint", null, "p", "bi-block"), nm.el, org.el, pw.el, pw2.el, note, go]);
    var bad = function (code, inp) {
      note.textContent = ""; note.appendChild(errorBox({ code: code }));
      if (code === "has_account") note.appendChild(h("p", {}, [h("a", { href: "#login", class: "btn btn-link" }, [bi("exam.toLogin")])]));
      if (inp) inp.focus();
    };
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (!nm.input.value.trim()) return bad("bad_name", nm.input);
      if (pw.input.value.length < 8) return bad("weak_password", pw.input);
      if (pw.input.value !== pw2.input.value) return bad("password_mismatch", pw2.input);
      busy(go, true);
      var args = { name: nm.input.value.trim(), org: org.input.value.trim(), password: pw.input.value };
      if (S.code) args.code = S.code;
      load(Api.call("setupAccount", args)).then(function (r) {
        if (r && r.token) Api.setStaffToken(r.token);
        S.info.needsAccount = false;
        S.info.candidate = { name: args.name, org: args.org };
        App.toast(plain("exam.acct.saved"));
        listView();
      }, function (e) {
        busy(go, false);
        if (shown(e)) bad(e.code);
      });
    });
    paint([bi("exam.acct.title", null, "h2", "bi-block"), form]);
    (cand.name ? pw.input : nm.input).focus();
  }

  /* ---------- notice ---------- */
  function noticeView(e) {
    S.view = "notice"; S.exam = e;
    var rules = h("ul", { class: "exam-rules" }, [
      h("li", {}, [e.minutes ? bi("exam.rule.time", { n: e.minutes }, "span", "bi-block") : bi("exam.rule.timeNone", null, "span", "bi-block")]),
      h("li", {}, [bi("exam.rule.once", null, "span", "bi-block")]),
      h("li", {}, [bi("exam.rule.save", null, "span", "bi-block")]),
      h("li", {}, [bi("exam.rule.end", null, "span", "bi-block")]),
      h("li", {}, [bi("exam.rule.leave", null, "span", "bi-block")])
    ]);
    var intro = (e.introTh || e.introEn) ? pair(e.introTh, e.introEn, "p", "bi-block exam-intro") : null;
    var privacy = h("p", { class: "hint exam-privacy" }, [bi("exam.privacy", null, "span", "bi-block"),
      h("a", { href: "#privacy/exam", target: "_blank", rel: "noopener", class: "text-link" }, [bi("exam.privacyLink"), h("span", { class: "sr-only", text: " " + t("a11y.newTab") })])]);
    paint([bi("exam.noticeTitle", null, "h2", "bi-block"), pair(e.titleTh, e.titleEn, "p", "exam-course"),
      h("div", { class: "card" }, [intro, rules, privacy]),
      h("div", { class: "exam-actions" }, [btn("exam.begin", { id: "exam-begin", onclick: function () { startExam(e); } }),
        btn("exam.back", { onclick: listView }, "btn-outline")])]);
    var first = document.getElementById("exam-begin"); if (first) first.focus();
  }

  /* ---------- taking the exam ---------- */
  function startExam(e) {
    S.exam = e; S.error = null;
    paint([busyNote()]);
    load(Api.call("start", Object.assign(auth(e), { examId: e.id }))).then(function (r) {
      S.attempt = r.attempt; S.paper = r.paper; S.offset = r.serverNow - Date.now();
      S.answers = Object.assign({}, r.attempt.answers || {}); S.pending = {}; S.leaves = 0; S.leavesDirty = false;
      S.section = 0; S.cur = null; S.submitting = false; S.saving = "saved";
      loadFlags();
      var draft = Store.get("examDraft", null);
      /* the draft holds only answers the server had not got (null = cleared), so anything saved since, from any device, wins */
      if (draft && draft.attemptId === r.attempt.id && draft.pending) {
        Object.keys(draft.pending).forEach(function (k) {
          var v = draft.pending[k];
          if (v === null) delete S.answers[k]; else S.answers[k] = v;
          S.pending[k] = v;
        });
      }
      S.flat = [];
      S.paper.sections.forEach(function (s, si) { s.questions.forEach(function (q) { S.flat.push({ q: q, s: si, n: S.flat.length + 1 }); }); });
      takeView();
      if (Object.keys(S.pending).length) schedule(0);
    }, function (err) {
      S.error = shown(err);
      if (err.code === "bad_code" || err.code === "busy") { S.info = null; return codeView(); }
      if (err.code === "signin") { Api.setStaffToken(null); S.info = null; return codeView(); }
      if (S.info) refreshList(); else codeView();
    });
  }
  function refreshList() {
    return fetchInfo().then(showList, function () { listView(); });
  }
  /* what the list / dashboard shows: by code the lobby (enter); signed in the dashboard (myDash — enter while the owner's
     deployment is older than the dashboard) */
  function fetchInfo() {
    if (S.code || !S.dash) return Api.call("enter", enterArgs());
    return Api.call("myDash", {}).catch(function (e) {
      if (e && e.code === "unknown_action") return Api.call("enter", {});
      throw e;
    });
  }

  function writeDraft() {
    if (!S.attempt) return;
    if (!Object.keys(S.pending).length) { var d = Store.get("examDraft", null); if (d && d.attemptId === S.attempt.id) Store.remove("examDraft"); return; }
    Store.set("examDraft", { attemptId: S.attempt.id, pending: S.pending, at: Date.now() });
  }
  function isAnswered(v) { return v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length); }
  function setAnswer(qid, v) {
    if (S.view !== "take") return; /* a staff preview: nothing is kept */
    if (!isAnswered(v)) { delete S.answers[qid]; S.pending[qid] = null; }
    else { S.answers[qid] = v; S.pending[qid] = v; }
    writeDraft();
    markNav();
    schedule(SAVE_QUIET);
  }
  function setSaving(s) {
    S.saving = s;
    var el = document.getElementById("exam-save");
    if (!el) return;
    el.setAttribute("data-state", s);
    el.textContent = "";
    el.appendChild(bi(s === "offline" ? "exam.saveOffline" : s === "saving" ? "exam.saving" : "exam.saved"));
  }
  function schedule(ms) {
    clearTimeout(saveTimer);
    if (S.saving !== "offline") setSaving("saving");
    saveTimer = setTimeout(flush, ms);
  }
  /* sends what changed; resolves true once the server has everything */
  function flush(wait) {
    clearTimeout(saveTimer);
    if (!S.attempt) return Promise.resolve(false);
    if (inflight) { saveTimer = setTimeout(flush, 300); return Promise.resolve(false); }
    var snap = {}, keys = Object.keys(S.pending);
    if (!keys.length && !S.leavesDirty) { setSaving("saved"); return Promise.resolve(true); }
    keys.forEach(function (k) { snap[k] = S.pending[k]; });
    inflight = true;
    var id = S.attempt.id;
    return Api.call("save", Object.assign(auth(S.exam), { attemptId: id, answers: snap, leaves: S.leaves }),
      typeof wait === "number" ? { timeout: wait } : undefined).then(function (r) {
      inflight = false;
      if (!S.attempt || S.attempt.id !== id) return false;
      S.offset = r.serverNow - Date.now();
      keys.forEach(function (k) { if (JSON.stringify(S.pending[k]) === JSON.stringify(snap[k])) delete S.pending[k]; });
      writeDraft();
      S.leavesDirty = false;
      if (r.submitted) { finished(); return false; }
      if (Object.keys(S.pending).length) { schedule(SAVE_QUIET); return false; }
      setSaving("saved");
      return true;
    }, function (e) {
      inflight = false;
      if (e.code === "done") { finished(); return false; }
      if (codeGone(e)) return false;
      if (e.code === "too_long") {
        if (e.detail && e.detail.qid) { delete S.pending[e.detail.qid]; writeDraft(); }
        App.toast(plain("exam.err.too_long"));
        if (!(e.detail && e.detail.qid)) { setSaving("offline"); return false; } // all answers together too long: wait for the next change
      }
      setSaving("offline");
      saveTimer = setTimeout(flush, RETRY);
      return false;
    });
  }

  function remaining() { return S.attempt ? S.attempt.dueAt - (Date.now() + S.offset) : 0; }
  function clockText(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000)), hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60;
    var two = function (n) { return (n < 10 ? "0" : "") + n; };
    return hh ? hh + ":" + two(mm) + ":" + two(ss) : mm + ":" + two(ss);
  }
  function renderTimer() {
    var el = document.getElementById("exam-timer-val");
    if (!el) return;
    var ms = remaining();
    el.textContent = clockText(ms);
    var box = document.getElementById("exam-timer");
    box.classList.toggle("is-low", ms <= 5 * 60000);
    if (ms <= 0 && !S.submitting) submit(true);
  }
  function stopTimer() { clearInterval(tick); tick = null; }

  /* Taking the exam (owner 2026-12-17, approved mockup): PC = the paper + a sticky side panel (time, saved, progress, numbers by
     part, legend, send); phone = the same panel as a slim top bar whose number button opens it as a bottom sheet, part buttons fixed
     at the bottom. A question can be marked to come back to (kept on this device only). */
  function takeView() {
    S.view = "take";
    stopTimer();
    var sec = S.paper.sections[S.section], n0 = 0;
    for (var i = 0; i < S.section; i++) n0 += S.paper.sections[i].questions.length;
    var qs = sec.questions.map(function (q, i) { return question(q, n0 + i + 1); });
    if (!S.cur || !sec.questions.some(function (q) { return q.id === S.cur; })) S.cur = sec.questions.length ? sec.questions[0].id : null;
    var last = S.section === S.paper.sections.length - 1;
    var steps = h("div", { class: "exam-actions exam-steps" }, [
      S.section > 0 ? btn("exam.prev", { id: "exam-prev", onclick: function () { go(S.section - 1); } }, "btn-outline") : null,
      last ? btn("exam.submit", { id: "exam-submit", onclick: function () { submit(false); } }) : btn("exam.next", { id: "exam-next", onclick: function () { go(S.section + 1); } })
    ]);
    var main = h("div", { class: "exam-main" }, [
      h("section", { class: "exam-section", "aria-labelledby": "exam-sec-title" }, [
        h("p", { class: "exam-sec-count" }, [bi("exam.section", { n: S.section + 1, m: S.paper.sections.length })]),
        pair(sec.titleTh, sec.titleEn, "h3", "bi-block", null),
        (sec.introTh || sec.introEn) ? pair(sec.introTh, sec.introEn, "p", "bi-block exam-intro") : null
      ].concat(qs)),
      steps
    ]);
    main.addEventListener("focusin", function (ev) { var b = ev.target.closest && ev.target.closest(".exam-q"); if (b) setCur(b.id.slice(5)); });
    document.body.classList.remove("exam-sheet-open");
    paint([h("div", { class: "exam-take" }, [
      h("div", { class: "exam-take-head" }, [pair(S.exam.titleTh, S.exam.titleEn, "h2", "bi-block exam-title")]),
      sidePanel(),
      main
    ])]);
    var h3 = root.querySelector(".exam-section h3"); if (h3) h3.id = "exam-sec-title";
    setSaving(S.saving);
    setCur(S.cur);
    watchVideos();
    renderTimer();
    tick = setInterval(renderTimer, 1000);
  }
  function sidePanel() {
    var sheetBtn = h("button", { type: "button", id: "exam-sheet-btn", class: "exam-sheet-btn", "aria-expanded": "false", "aria-controls": "exam-sheet",
      onclick: function () { sheet(this.getAttribute("aria-expanded") !== "true"); } });
    var legend = h("ul", { class: "exam-legend" }, [["is-answered", "exam.legendDone"], ["", "exam.legendTodo"], ["is-here", "exam.legendHere"], ["is-flag", "exam.legendFlag"]]
      .map(function (x) { return h("li", null, [h("i", { class: "exam-legend-mark " + x[0], "aria-hidden": "true" }), bi(x[1])]); }));
    return h("aside", { id: "exam-side", class: "exam-side", "aria-label": t("exam.sideLabel") }, [
      h("div", { class: "exam-status" }, [
        h("div", { id: "exam-timer", class: "exam-timer", role: "timer" }, [h("span", { class: "exam-timer-label" }, [bi("exam.timeLeft")]),
          h("strong", { id: "exam-timer-val", class: "exam-timer-val" })]),
        h("p", { id: "exam-save", class: "exam-save", "aria-live": "polite", "data-state": S.saving }),
        h("div", { id: "exam-progress", class: "exam-prog" }, [h("p", { id: "exam-prog-text", class: "exam-prog-text" }),
          h("div", { class: "exam-prog-track", "aria-hidden": "true" }, [h("span", { class: "exam-prog-fill" })])]),
        sheetBtn
      ]),
      h("div", { class: "exam-sheet-bg", "aria-hidden": "true", onclick: function () { sheet(false); } }),
      h("div", { id: "exam-sheet", class: "exam-sheet" }, [
        h("div", { class: "exam-sheet-head" }, [bi("exam.sheetTitle", null, "h2"),
          h("button", { type: "button", id: "exam-sheet-close", class: "exam-sheet-close", "aria-label": t("a11y.close"), text: "×", onclick: function () { sheet(false); } })]),
        navBox(),
        legend,
        btn("exam.submit", { id: "exam-send", onclick: function () { sheet(false); submit(false); } })
      ])
    ]);
  }
  function sheet(open) {
    var side = document.getElementById("exam-side"), b = document.getElementById("exam-sheet-btn");
    if (!side || !b) return;
    var was = side.classList.contains("is-open");
    side.classList.toggle("is-open", open);
    b.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("exam-sheet-open", open);
    if (open && !was) { var here = document.querySelector("#exam-nav .is-here"); if (here) here.focus(); }
    if (!open && was && side.contains(document.activeElement)) b.focus();
  }
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && document.body.classList.contains("exam-sheet-open")) sheet(false); });
  function go(i, qid) {
    S.section = i;
    S.cur = qid || null;
    takeView();
    curLock = Date.now() + 600;
    var target = qid ? document.getElementById("qbox-" + qid) : root.querySelector(".exam-section");
    if (target) {
      if (target.scrollIntoView) target.scrollIntoView({ block: "start" });
      var f = target.querySelector("input, textarea"); if (f && qid) f.focus({ preventScroll: true });
    }
  }
  /* the question being worked on: focus inside a card, a number pressed, or the first card under the top of the screen */
  var curLock = 0, curFrame = 0;
  function setCur(qid) {
    if (!qid || !root) return;
    S.cur = qid;
    root.querySelectorAll(".exam-q.is-cur").forEach(function (x) { if (x.id !== "qbox-" + qid) x.classList.remove("is-cur"); });
    var box = document.getElementById("qbox-" + qid); if (box) box.classList.add("is-cur");
    markNav();
  }
  function curFromScroll() {
    curFrame = 0;
    if (S.view !== "take" || !root || Date.now() < curLock) return;
    var bar = root.querySelector(".exam-status"), top = (parseFloat(getComputedStyle(root).getPropertyValue("--exam-top")) || 0) + 60;
    if (bar && getComputedStyle(document.getElementById("exam-side")).display !== "none") top = Math.max(top, bar.getBoundingClientRect().bottom + 24);
    var boxes = root.querySelectorAll(".exam-q");
    for (var i = 0; i < boxes.length; i++) { if (boxes[i].getBoundingClientRect().bottom > top) return setCur(boxes[i].id.slice(5)); }
  }
  window.addEventListener("scroll", function () { if (S.view === "take" && !curFrame) curFrame = requestAnimationFrame(curFromScroll); }, { passive: true });

  /* marks to come back to: this device only, per attempt */
  function loadFlags() {
    var f = Store.get("examFlags", null);
    S.flags = {};
    if (f && S.attempt && f.attemptId === S.attempt.id) (f.ids || []).forEach(function (id) { S.flags[id] = true; });
  }
  function toggleFlag(qid) {
    if (S.flags[qid]) delete S.flags[qid]; else S.flags[qid] = true;
    var ids = Object.keys(S.flags);
    if (ids.length) Store.set("examFlags", { attemptId: S.attempt.id, ids: ids }); else Store.remove("examFlags");
    var box = document.getElementById("qbox-" + qid), b = box && box.querySelector(".exam-flag-btn");
    if (b) b.setAttribute("aria-pressed", String(!!S.flags[qid]));
    markNav();
  }
  function navBox() {
    var nav = h("nav", { id: "exam-nav", class: "exam-nav", "aria-label": t("exam.navLabel") });
    S.paper.sections.forEach(function (sec, si) {
      var grid = h("div", { class: "exam-nav-grid" });
      S.flat.forEach(function (x) {
        if (x.s !== si) return;
        grid.appendChild(h("button", { type: "button", class: "exam-nav-btn", "data-q": x.q.id, text: String(x.n),
          onclick: function () { sheet(false); go(x.s, x.q.id); } }));
      });
      nav.appendChild(h("div", { class: "exam-nav-part" }, [pair(sec.titleTh, sec.titleEn, "p", "exam-nav-part-title"), grid]));
    });
    return nav;
  }
  function markNav() {
    var done = 0, curN = 1;
    S.flat.forEach(function (x) {
      var ok = isAnswered(S.answers[x.q.id]), flag = !!(S.flags && S.flags[x.q.id]);
      if (ok) done++;
      if (x.q.id === S.cur) curN = x.n;
      var b = document.querySelector('#exam-nav [data-q="' + x.q.id + '"]');
      if (!b) return;
      b.classList.toggle("is-answered", ok);
      b.classList.toggle("is-flag", flag);
      b.classList.toggle("is-here", x.q.id === S.cur);
      if (x.q.id === S.cur) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
      b.setAttribute("aria-label", t(ok ? "exam.navDone" : "exam.navTodo", { n: x.n }) + (flag ? ", " + t("exam.navFlagged") : ""));
    });
    var txt = document.getElementById("exam-prog-text");
    if (txt) { txt.textContent = ""; txt.appendChild(bi("exam.answered", { n: done, m: S.flat.length })); }
    var fill = root && root.querySelector(".exam-prog-fill");
    if (fill) fill.style.width = (S.flat.length ? done / S.flat.length * 100 : 0) + "%";
    var sb = document.getElementById("exam-sheet-btn");
    if (sb) {
      sb.textContent = "";
      sb.appendChild(bi("exam.q", { n: curN }));
      sb.appendChild(h("span", { class: "exam-sheet-caret", "aria-hidden": "true", text: "▾" }));
      sb.setAttribute("aria-label", t("exam.sheetOpen", { n: curN }));
    }
  }

  function media(q, n) {
    var m = q.media || {}, out = [];
    if (m.image) {
      var alt = t("exam.imgAlt", { n: n }) + " / " + t("exam.imgAlt.en", { n: n });
      out.push(h("button", { type: "button", class: "exam-img-btn", "aria-label": t("exam.enlarge", { n: n }), onclick: function () { enlarge(m.image, alt); } },
        [h("img", { src: m.image, alt: alt, loading: "lazy", decoding: "async" })]));
    }
    if (m.video) out.push(h("div", { class: "exam-video", "data-video": m.video, "data-title": t("exam.video", { n: n }) + " / " + t("exam.video.en", { n: n }) }));
    return out;
  }
  function watchVideos(box) {
    if (videoObs) videoObs.disconnect();
    var boxes = (box || root).querySelectorAll(".exam-video[data-video]");
    var load = function (box) {
      if (box.firstChild) return;
      box.appendChild(h("iframe", { src: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(box.getAttribute("data-video")) + "?rel=0",
        title: box.getAttribute("data-title"), allow: "fullscreen", allowfullscreen: true, loading: "lazy", referrerpolicy: "strict-origin-when-cross-origin" }));
    };
    if (!("IntersectionObserver" in window)) { boxes.forEach(load); return; }
    videoObs = new IntersectionObserver(function (list) {
      list.forEach(function (en) { if (en.isIntersecting) { load(en.target); videoObs.unobserve(en.target); } });
    }, { rootMargin: "200px" });
    boxes.forEach(function (b) { videoObs.observe(b); });
  }
  function enlarge(src, alt) {
    if (!imgDialog) {
      imgDialog = h("dialog", { class: "exam-img-dialog", "aria-label": t("exam.enlargeTitle") }, [
        h("img", { alt: "" }),
        h("button", { type: "button", class: "btn btn-outline", onclick: function () { imgDialog.close(); } }, [bi("exam.close")])
      ]);
      imgDialog.addEventListener("click", function (ev) { if (ev.target === imgDialog) imgDialog.close(); });
      document.body.appendChild(imgDialog);
    }
    var img = imgDialog.querySelector("img");
    img.src = src; img.alt = alt;
    if (typeof imgDialog.showModal === "function") imgDialog.showModal(); else window.open(src, "_blank", "noopener");
  }

  function question(q, n) {
    var id = "q-" + q.id, legendId = id + "-text", v = S.answers[q.id];
    var kids = [h("legend", { id: legendId, class: "exam-q-legend" }, [
      h("span", { class: "exam-q-head" }, [h("span", { class: "exam-q-num" }, [bi("exam.q", { n: n })]),
        h("span", { class: "exam-q-pts" }, [bi("exam.points", { n: q.points })])]),
      pair(q.textTh, q.textEn, "span", "bi-block exam-q-text")
    ])].concat(media(q, n));
    if (q.type === "choice" || q.type === "truefalse" || q.type === "multi") {
      var multi = q.type === "multi", list = h("div", { class: "exam-options" });
      if (multi) kids.push(h("p", { class: "hint" }, [bi("exam.multiHint")]));
      q.options.forEach(function (o, i) {
        var checked = multi ? Array.isArray(v) && v.indexOf(o.id) > -1 : v === o.id;
        var input = h("input", { type: multi ? "checkbox" : "radio", name: id, value: o.id, checked: checked, onchange: function () {
          if (!multi) return setAnswer(q.id, o.id);
          var vals = [].map.call(list.querySelectorAll("input:checked"), function (x) { return x.value; });
          setAnswer(q.id, vals.length ? vals : null);
        } });
        var label = [pair(o.th, o.en, "span", "exam-opt-text")];
        if (o.image) label.push(h("img", { src: o.image, alt: t("exam.optAlt", { n: n, o: i + 1 }), loading: "lazy", class: "exam-opt-img" }));
        list.appendChild(h("label", { class: "choice exam-option" }, [input, h("span", { class: "exam-opt-body" }, label)]));
      });
      kids.push(list);
    } else if (q.type === "written") {
      var count = h("p", { id: id + "-count", class: "hint exam-count", "aria-live": "polite" });
      var showCount = function (len) { count.textContent = ""; count.appendChild(bi("exam.chars", { n: len, max: 3000 })); };
      var ta = h("textarea", { id: id, class: "exam-input exam-textarea", rows: "7", maxlength: "3000", "aria-labelledby": legendId, "aria-describedby": id + "-count",
        oninput: function () { showCount(ta.value.length); setAnswer(q.id, ta.value ? ta.value : null); } });
      ta.value = typeof v === "string" ? v : "";
      showCount(ta.value.length);
      kids.push(ta, count);
    } else {
      var num = q.type === "number";
      var inp = h("input", { id: id, class: "exam-input", type: "text", autocomplete: "off", spellcheck: "false", maxlength: num ? "40" : "200",
        inputmode: num ? "decimal" : null, "aria-labelledby": legendId, "aria-describedby": num ? id + "-hint" : null,
        oninput: function () { setAnswer(q.id, inp.value ? inp.value : null); } });
      inp.value = v === undefined || v === null ? "" : String(v);
      kids.push(inp);
      if (num) kids.push(h("p", { id: id + "-hint", class: "hint" }, [bi("exam.numberHint")]));
    }
    if (S.view === "take") kids.push(h("button", { type: "button", class: "exam-flag-btn", "aria-pressed": String(!!(S.flags && S.flags[q.id])),
      onclick: function () { toggleFlag(q.id); } }, [h("span", { class: "exam-flag-ic", "aria-hidden": "true", text: "⚑" }), bi("exam.flag")]));
    return h("fieldset", { class: "card exam-q", id: "qbox-" + q.id }, kids);
  }

  /* ---------- submit ---------- */
  function submit(auto) {
    if (S.submitting) return;
    if (auto) return send(true);
    var miss = S.flat.filter(function (x) { return !isAnswered(S.answers[x.q.id]); }).map(function (x) { return x.n; });
    var marked = S.flat.filter(function (x) { return S.flags && S.flags[x.q.id]; }).map(function (x) { return x.n; });
    var text = plain("exam.confirmText") + (miss.length ? "\n" + plain("exam.unanswered", { list: miss.join(", ") }) : "") +
      (marked.length ? "\n" + plain("exam.flaggedList", { list: marked.join(", ") }) : "");
    App.confirm({ title: plain("exam.confirmTitle"), text: text, ok: plain("exam.submit") }).then(function (ok) { if (ok) send(false); });
  }
  function send(auto) {
    S.submitting = true;
    if (auto) App.toast(plain("exam.timeUp"));
    if (!App.busy.isOpen()) App.busy.open({ title: plain("busy.uploading"), text: plain("busy.dontClose"), guard: true, delay: 0 });
    var sb = document.getElementById("exam-submit"), sb2 = document.getElementById("exam-send"); busy(sb, true); busy(sb2, true);
    var id = S.attempt.id, tries = 0;
    var here = function () { return S.view === "take" && S.attempt && S.attempt.id === id; };
    function once() {
      tries++;
      return flush(SUBMIT_WAIT).then(function (ok) {
        if (!here()) return;
        if (!ok && Object.keys(S.pending).length) throw { code: S.saving === "offline" ? "offline" : "unsaved" };
        return Api.call("submit", Object.assign(auth(S.exam), { attemptId: id }), { timeout: SUBMIT_WAIT }).then(finished);
      }).catch(function (e) {
        if (e && e.code === "done") return finished();
        // slow, a passing server error (e.g. the queue was full) or a save still under way: wait a moment and send again
        var again = e && (e.code === "slow" || e.code === "server" || e.code === "unsaved");
        if (again && here() && tries < SUBMIT_TRIES) return new Promise(function (r) { setTimeout(r, RETRY); }).then(once);
        throw e;
      });
    }
    once().catch(function (e) {
      if (e && e.code === "done") return finished();
      if (codeGone(e)) return;
      setSaving("offline");
      if (auto || remaining() <= 0) { setTimeout(function () { S.submitting = false; if (S.view === "take") send(true); }, RETRY); return; }
      S.submitting = false;
      busy(sb, false); busy(sb2, false);
      App.busy.fail({ title: plain("busy.uploadFailed"), text: plain(e && e.code && e.code !== "offline" && e.code !== "unsaved" ? errKey(e) : "busy.uploadFailedText") });
    });
  }
  /* The code no longer works (staff sent a new one): stop saving — retrying a wrong code would pause everyone's codes —
     keep the device copy and go back to the code page; entering the new code resumes the attempt with these answers. */
  function codeGone(e) {
    if (!e || (e.code !== "bad_code" && e.code !== "busy" && e.code !== "signin")) return false;
    if (e.code === "signin") Api.setStaffToken(null);
    clearTimeout(saveTimer); stopTimer();
    if (S.submitting) App.busy.close();
    S.submitting = false; S.attempt = null; S.info = null;
    S.error = { code: e.code === "signin" ? "signin" : "code_changed" };
    codeView();
    return true;
  }
  function finished() {
    if (S.view !== "take") return;
    clearTimeout(saveTimer); stopTimer();
    var d = Store.get("examDraft", null);
    if (d && S.attempt && d.attemptId === S.attempt.id) Store.remove("examDraft");
    var fl = Store.get("examFlags", null);
    if (fl && S.attempt && fl.attemptId === S.attempt.id) Store.remove("examFlags");
    S.pending = {}; S.submitting = false;
    S.view = "uploaded";
    App.busy.done({ title: plain("busy.uploaded") }).then(resultView);
  }

  /* ---------- result ---------- */
  function shownAnswer(r, v) {
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return null;
    var opt = function (id) { var o = (r.options || []).filter(function (x) { return x.id === id; })[0]; return o ? [o.th, o.en] : [id, ""]; };
    if (r.type === "choice" || r.type === "truefalse") { var o = opt(v); return pair(o[0], o[1]); }
    if (r.type === "multi") {
      var list = (Array.isArray(v) ? v : [v]).map(opt);
      // an option in one language only stands in for the missing side, so English mode still lists every answer
      var th = list.map(function (x) { return x[0] || x[1]; }).join(", "), en = list.map(function (x) { return x[1] || x[0]; }).join(", ");
      return pair(list.some(function (x) { return x[0]; }) ? th : "", list.some(function (x) { return x[1]; }) ? en : "");
    }
    if (r.type === "number" && v && typeof v === "object") return h("span", { text: String(v.value) + (v.tol ? " ± " + v.tol : "") });
    if (Array.isArray(v)) return h("span", { text: v.join(" / ") });
    return h("span", { class: "exam-written", text: String(v) });
  }
  function reviewItem(r) {
    var cls = r.correct === true ? "is-right" : r.correct === false ? "is-wrong" : "is-pending";
    var mark = r.correct === true ? "✓" : r.correct === false ? "✗" : "…";
    var mine = shownAnswer(r, r.answer), key = shownAnswer(r, r.key);
    return h("li", { class: "card exam-review-item " + cls }, [
      h("p", { class: "exam-q-head" }, [h("span", { class: "exam-mark", "aria-hidden": "true", text: mark }),
        h("span", { class: "exam-q-num" }, [bi("exam.q", { n: r.n })]),
        h("span", { class: "sr-only", text: t(r.correct === true ? "exam.isRight" : r.correct === false ? "exam.isWrong" : "exam.waitMark") })]),
      pair(r.textTh, r.textEn, "p", "bi-block exam-q-text"),
      h("p", { class: "exam-line" }, [h("span", { class: "exam-line-label" }, [bi("exam.yourAnswer")]), mine || bi("exam.noAnswer")]),
      key ? h("p", { class: "exam-line" }, [h("span", { class: "exam-line-label" }, [bi("exam.correctAnswer")]), key]) :
        r.correct === null || r.correct === undefined ? h("p", { class: "exam-line" }, [bi("exam.waitMark")]) : null,
      (r.explainTh || r.explainEn) ? pair(r.explainTh, r.explainEn, "p", "bi-block exam-explain") : null
    ]);
  }
  function resultView() {
    S.view = "result"; stopTimer();
    var e = S.exam;
    paint([busyNote()]);
    var back = h("div", { class: "exam-actions" }, [btn("exam.backList", { id: "exam-back", onclick: function () { S.attempt = null; refreshList(); } }, "btn-outline")]);
    load(Api.call("result", Object.assign(auth(e), { examId: e.id }))).then(function (r) { drawResult(e, r, false); },
      function (err) { paint([bi("exam.resultTitle", null, "h2", "bi-block"), shown(err) ? errorBox(err) : null, back]); });
  }
  /* written answers still to be marked: ask again every minute (and when the tab comes back); repaint only when the score changed */
  function recheckResult() {
    var e = S.exam, before = S.result;
    Api.call("result", Object.assign(auth(e), { examId: e.id })).then(function (r) {
      if (S.view !== "result" || S.exam !== e || JSON.stringify(r) === JSON.stringify(before)) return;
      drawResult(e, r, !!(before && before.pending) && !r.pending);
    }, function () { /* keep the page */ });
  }
  /* per-part results when the exam has a pass mark per part (owner 2026-12-12): every part listed must pass */
  function partsList(parts) {
    return h("div", { id: "exam-parts", class: "exam-parts" }, [bi("exam.parts", null, "h3", "bi-block"),
      h("ul", { class: "exam-parts-list" }, parts.map(function (x, i) {
        var rule = x.rule || {}, pct = x.max > 0 ? Math.round(x.total * 1000 / x.max) / 10 : 0;
        var vars = { total: x.total, max: x.max, full: x.full, n: x.n, pct: pct, value: rule.value };
        var res = x.ok === null || x.ok === undefined ? "pending" : x.ok ? "pass" : "fail";
        return h("li", { class: "exam-part" }, [
          (x.titleTh || x.titleEn) ? pair(x.titleTh, x.titleEn, "p", "exam-part-name") : bi("exam.partN", { n: i + 1 }, "p", "exam-part-name"),
          bi("exam.partRule." + (rule.type || "score"), vars, "p", "bi-block hint"),
          h("p", {}, [h("span", { class: "exam-chip exam-res-" + res }, [bi("exam.res." + res)])])]);
      }))]);
  }
  /* printed result (owner 2026-12-18): my statistics, then only the questions I got wrong (with the key only when the exam shows answers) */
  function printResult(e, r) {
    var st = r.stats, wrong = (r.review || []).filter(function (x) { return x.correct === false; });
    var root = document.getElementById("exam-root");
    var sheet = h("div", { id: "print-sheet", class: "print-sheet", "data-lang": root && root.getAttribute("data-lang") || "th" }, [
      window.Charts.sheetHead({ title: pair(e.titleTh, e.titleEn, "h1") }),
      window.Charts.person({ total: r.total, max: r.max, percent: st.percent, result: r.result ? t("exam.res." + r.result) : "", resultKind: r.result,
        cohort: st.cohort, cohortNote: st.cohort ? "" : t("stats.noCohort"),
        parts: (st.sections || []).map(function (x, i) { return { name: x.titleTh || x.titleEn || t("exam.partN", { n: i + 1 }), pct: x.pct, meanPct: x.meanPct }; }),
        passPct: e.passRule && e.passRule.type === "percent" ? Number(e.passRule.value) : undefined,
        types: st.types || [] })
    ]);
    if (r.review) {
      sheet.appendChild(h("h3", { text: t("exam.printWrong", { n: wrong.length }) }));
      if (wrong.length) sheet.appendChild(h("ol", { class: "exam-review print-wrong" }, wrong.map(reviewItem)));
      else sheet.appendChild(h("p", { text: t("exam.printAllRight") }));
    }
    var old = document.getElementById("print-sheet");
    if (old) old.remove();
    document.body.appendChild(sheet);
    document.body.classList.add("has-print-sheet");
    window.addEventListener("afterprint", function done() {
      window.removeEventListener("afterprint", done);
      sheet.remove(); document.body.classList.remove("has-print-sheet");
    });
    window.print();
  }
  function drawResult(e, r, marked) {
    var back = h("div", { class: "exam-actions" }, [btn("exam.backList", { id: "exam-back", onclick: function () { S.attempt = null; refreshList(); } }, "btn-outline")]);
    S.result = r;
    var box = h("div", { class: "card exam-result" });
    box.appendChild(pair(e.titleTh, e.titleEn, "p", "exam-course"));
    if (marked) box.appendChild(h("p", { id: "exam-marked", class: "notice", role: "status" }, [bi("exam.markedNow", null, "span", "bi-block")]));
    if (!r.shown) box.appendChild(bi("exam.received", null, "p", "bi-block"));
    else if (r.total !== undefined) {
      box.appendChild(h("p", { class: "exam-score-line" }, [h("span", { class: "exam-line-label" }, [bi("exam.score")]),
        h("strong", { id: "exam-score", class: "exam-score", text: r.total + " / " + r.max })]));
      if (r.result) box.appendChild(h("p", {}, [h("span", { class: "exam-chip exam-res-" + r.result }, [bi("exam.res." + r.result)])]));
      if (r.pending) box.appendChild(bi("exam.pendingNote", { n: r.pending }, "p", "bi-block hint"));
      if (r.sections && r.sections.length) box.appendChild(partsList(r.sections));
    }
    var kids = [bi("exam.resultTitle", null, "h2", "bi-block"), box];
    if (r.review && r.review.length) {
      kids.push(bi("exam.review", null, "h3", "bi-block"));
      kids.push(h("ol", { class: "exam-review" }, r.review.map(reviewItem)));
    }
    if (r.shown && r.stats && r.total !== undefined && window.Charts) back.insertBefore(btn("exam.print", { id: "exam-print", onclick: function () { printResult(e, r); } }, "btn-outline"), back.firstChild);
    kids.push(back);
    paint(kids);
    if (r.shown && r.pending) waitTimer = setInterval(function () { if (!document.hidden) recheckResult(); }, WAIT_CHECK);
  }

  /* ---------- examinee dashboard (owner 2026-12-17, plan §9ก; signed in, no code) ----------
     The same frame as the staff dashboard: a sidebar (folds behind "Menu" on phones) and four pages — overview (the exam open now,
     counts, latest results, certificates), my exams (the lobby above), results (official or preliminary, by part), my certificates
     (download while valid, copy the check link). Taking an exam, its notice and a result stay full width as before.
     Chrome follows the site language (xd.* strings); course and exam names follow the exam language toggle (pair). */
  var TABS = ["overview", "exams", "results", "certs"];
  function xt(k, v) { return App.t(k, v); }
  function heading() {
    var h1 = document.querySelector("#page-exam > h1");
    if (h1) h1.textContent = App.t(S.dash && S.info ? "xd.title" : "exam.title");
  }
  function day(v) {
    if (!v) return "";
    var d = typeof v === "number" ? new Date(v) : new Date(String(v) + "T12:00:00");
    return isNaN(d.getTime()) ? String(v) : d.toLocaleDateString(App.locale(), { day: "numeric", month: "short", year: "numeric" });
  }
  function dayRange(a, b) { a = day(a); b = day(b); return a && b && a !== b ? a + " – " + b : a || b; }
  function allExams() {
    var out = [];
    groups(S.info).forEach(function (g) { (g.exams || []).forEach(function (e) { e._cand = g.candidateId; e._course = g.course; out.push(e); }); });
    return out;
  }
  function startOrResume(e) {
    var a = e.attempt;
    S.error = null;
    if (a && a.state === "in_progress") startExam(e); else noticeView(e);
  }
  function chip(text, cls) { return h("span", { class: "xd-chip" + (cls ? " " + cls : ""), text: text }); }
  /* one submitted exam's result, as the results page and the overview show it */
  function resOf(e) {
    var r = e.result, a = e.attempt;
    if (!a || a.state !== "submitted") return null;
    var o = { exam: e, at: a.submittedAt, official: !!e.official, score: "–", text: xt("xd.res.hidden"), cls: "xd-mute", parts: null };
    if (r && r.shown) {
      if (r.max > 0) o.score = Math.round(r.total * 100 / r.max) + "%";
      if (r.pending > 0) { o.text = xt("xd.res.pending"); o.cls = "xd-warn"; }
      else if (r.sections && r.sections.length) {
        var n = r.sections.filter(function (x) { return x.ok; }).length;
        o.text = r.result === "pass" ? xt("xd.res.pass") : xt("xd.res.parts", { n: n, m: r.sections.length });
        o.cls = n ? "xd-ok" : "xd-mute";
        o.parts = r.sections;
      } else if (r.result === "pass") { o.text = xt("xd.res.pass"); o.cls = "xd-ok"; }
      else if (r.result === "fail") { o.text = xt("xd.res.fail"); o.cls = "xd-mute"; }
      else { o.text = xt("xd.res.none"); o.cls = "xd-mute"; }
    }
    return o;
  }
  function results() {
    return allExams().map(resOf).filter(Boolean).sort(function (a, b) { return Number(b.at) - Number(a.at); });
  }
  function partChips(parts) {
    return h("span", { class: "xd-parts" }, parts.map(function (x, i) {
      var name = (S.lang === "th" ? x.titleTh || x.titleEn : x.titleEn || x.titleTh) || t("exam.partN", { n: i + 1 });
      return chip(name + (x.ok ? " ✓" : x.ok === false ? " ✗" : ""), x.ok ? "xd-ok" : "xd-mute");
    }));
  }
  function seeResult(e) { S.exam = e; resultView(); }

  function dashSide() {
    var c = S.info.candidate || {}, name = String(c.name || "").trim() || c.email || "";
    var link = function (href, text, id, icon) {
      return h("li", null, [h("a", { class: "dash-link", href: href, id: id || null }, [UI.navIcon(icon, "dash-ic"), h("span", { class: "dash-link-text", text: text })])]);
    };
    var tabs = h("div", { class: "dash-group dash-group-solo" }, [h("ul", null, [
      link("#exam", xt("xd.overview"), "xd-overview", "overview"), link("#exam/exams", xt("xd.exams"), "xd-exams", "exam"),
      link("#exam/results", xt("xd.results"), "xd-results", "progress"), link("#exam/certs", xt("xd.certs"), "xd-certs", "verify")])]);
    var acct = [link("#login/profile", xt("xd.profile"), "exam-profile", "profile")];
    if (S.info.staff) acct.push(link("#staff", xt("xd.toStaff"), "xd-to-staff", "staff"));
    acct.push(h("li", null, [h("button", { type: "button", class: "dash-link dash-logout", id: "xd-logout", onclick: logout },
      [UI.navIcon("logout", "dash-ic"), h("span", { class: "dash-link-text", text: xt("xd.logout") })])]));
    var account = h("div", { class: "dash-group", role: "group", "aria-labelledby": "xd-g-account" }, [
      h("p", { class: "dash-group-title", id: "xd-g-account", text: xt("xd.g.account") }), h("ul", null, acct)]);
    var btn = h("button", { type: "button", class: "dash-menu-btn", id: "xd-menu-btn", "aria-expanded": "false", "aria-controls": "xd-nav", onclick: function () {
      var open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(open)); aside.classList.toggle("is-open", open);
    } }, [UI.navIcon("menu", "dash-ic"), h("span", { class: "dash-menu-text" }, [h("span", { class: "dash-menu-label", text: App.t("dash.menu") }),
      h("span", { class: "dash-menu-current", id: "xd-menu-current", text: xt("xd." + S.tab) })]), h("span", { class: "dash-menu-caret", "aria-hidden": "true" })]);
    var aside = h("aside", { class: "dash-side" }, [
      h("div", { class: "dash-me" }, [h("span", { class: "dash-avatar", "aria-hidden": "true", text: name.charAt(0).toUpperCase() }),
        h("div", { class: "dash-me-text" }, [h("p", { class: "dash-name", text: name }),
          c.email && c.email !== name ? h("p", { class: "dash-email", title: c.email, text: c.email }) : null,
          h("p", { class: "dash-role", text: xt("xd.role") })])]),
      btn, h("nav", { class: "dash-nav", id: "xd-nav", "aria-label": xt("xd.label") }, [tabs, account])]);
    var href = S.tab === "overview" ? "#exam" : "#exam/" + S.tab;
    Array.prototype.forEach.call(aside.querySelectorAll("a.dash-link"), function (a) { if (a.getAttribute("href") === href) a.setAttribute("aria-current", "page"); });
    return aside;
  }
  document.addEventListener("keydown", function (ev) {
    var b = document.getElementById("xd-menu-btn");
    if (ev.key === "Escape" && b && b.getAttribute("aria-expanded") === "true") { b.click(); b.focus(); }
  });
  function logout() {
    Api.call("logout").catch(function () { /* the token is dropped here anyway */ });
    Api.setStaffToken(null);
    S.dash = false; S.info = null; S.error = null;
    heading();
    codeView();
  }

  function dashView(tab) {
    S.dash = true; S.view = "dash"; S.tab = TABS.indexOf(tab) > -1 ? tab : "overview"; stopTimer();
    heading();
    var c = S.info.candidate || {};
    var head = h("div", { class: "xd-head" }, [h("p", { class: "xd-hello", text: xt("xd.hello", { name: c.name || c.email || "" }) + (c.org ? " · " + c.org : "") })]);
    var body = h("div", { class: "staff-body dash-main xd-main", id: "xd-main" }, [head].concat(
      S.tab === "exams" ? listKids() : S.tab === "results" ? resultsTab() : S.tab === "certs" ? certsTab() : overviewTab()));
    paint([h("div", { class: "dash xd" }, [dashSide(), body])]);
    listTimer();
  }

  function overviewTab() {
    var exams = allExams(), kids = [];
    var open = exams.filter(function (e) { return e.canStart; }).sort(function (a, b) {
      var ap = a.attempt && a.attempt.state === "in_progress" ? 0 : 1, bp = b.attempt && b.attempt.state === "in_progress" ? 0 : 1;
      return ap - bp || (Number(a.closeAt) || Infinity) - (Number(b.closeAt) || Infinity);
    });
    if (open.length) {
      var e = open[0], a = e.attempt, meta = [pick(e._course.nameTh, e._course.nameEn), e.minutes ? xt("xd.questionsMin", { n: e.minutes }) : xt("xd.noLimit")];
      if (e.closeAt) meta.push(xt("xd.closes", { date: fmtDate(e.closeAt)[App.lang() === "en" ? "en" : "th"] }));
      kids.push(h("section", { class: "xd-now", id: "xd-now" }, [
        h("div", null, [h("p", { class: "xd-now-label", text: xt("xd.now") }), pair(e.titleTh, e.titleEn, "h2", "xd-now-title"), h("p", { class: "xd-now-meta", text: meta.join(" · ") })]),
        h("div", { class: "xd-now-act" }, [btn(a && a.state === "in_progress" ? "exam.resume" : a ? "exam.retake" : "exam.start", { id: "xd-start", "data-start": e.id, onclick: function () { startOrResume(e); } })])]));
    }
    var res = results(), certs = S.info.certs || [];
    var sent = res.length, waitingOfficial = res.filter(function (r) { return !r.official; }).length;
    var stat = function (n, key, id) { return h("div", { class: "dash-stat", id: id }, [h("span", { class: "dash-stat-n", text: String(n) }), h("span", { class: "dash-stat-label", text: xt(key) })]); };
    kids.push(h("div", { class: "dash-stats xd-stats" }, [stat(groups(S.info).length, "xd.n.courses", "xd-n-courses"), stat(sent, "xd.n.sent", "xd-n-sent"),
      stat(waitingOfficial, "xd.n.waiting", "xd-n-waiting"), stat(certs.filter(function (x) { return x.state === "valid"; }).length, "xd.n.certs", "xd-n-certs")]));
    var latest = h("section", { class: "card xd-panel" }, [panelHead("xd.latest", "#exam/results")].concat(res.length ? res.slice(0, 3).map(resLine) : [h("p", { class: "hint", text: xt("xd.noResults") })]));
    var mine = h("section", { class: "card xd-panel" }, [panelHead("xd.certs", "#exam/certs")].concat(certs.length ? certs.slice(0, 3).map(certLine) : [h("p", { class: "hint", text: xt("xd.noCerts") })]));
    kids.push(h("div", { class: "xd-two" }, [latest, mine]));
    return kids;
  }
  function pick(th, en) { return S.lang === "th" ? th || en || "" : S.lang === "en" ? en || th || "" : App.lang() === "en" ? en || th || "" : th || en || ""; }
  function panelHead(key, href) { return h("h2", { class: "xd-panel-head" }, [h("span", { text: xt(key) }), h("a", { href: href, text: xt("xd.all") })]); }
  function resLine(r) {
    var e = r.exam;
    return h("div", { class: "xd-line" }, [
      h("div", { class: "xd-line-main" }, [pair(e.titleTh, e.titleEn, "b", "xd-line-title"),
        h("small", { text: [pick(e._course.nameTh, e._course.nameEn), day(r.at), xt(r.official ? "xd.official" : "xd.preliminary")].filter(Boolean).join(" · ") })]),
      h("span", { class: "xd-line-end" }, [r.score !== "–" ? h("span", { class: "xd-score", text: r.score }) : null, chip(r.text, r.cls)])]);
  }
  function certTitle(x) { return [pick(x.courseTh, x.courseEn), pick(x.examTh, x.examEn)].filter(Boolean).join(" — "); }
  function certDates(x) { return x.expiresAt ? xt("xd.issuedUntil", { issued: day(x.issuedAt), until: day(x.expiresAt) }) : xt("xd.issuedOnly", { issued: day(x.issuedAt) }); }
  function certLine(x) {
    return h("div", { class: "xd-line" }, [
      h("div", { class: "xd-line-main" }, [h("b", { class: "xd-line-title", text: certTitle(x) }), h("small", { text: certDates(x) })]),
      h("span", { class: "xd-line-end" }, [x.download ? h("button", { type: "button", class: "btn btn-outline btn-sm", "data-download": x.code, text: xt("xd.downloadShort"),
        onclick: function (ev) { downloadCert(x, ev.currentTarget); } }) : chip(xt("xd.st." + x.state), "xd-mute")])]);
  }

  function resultsTab() {
    var res = results();
    if (!res.length) return [h("section", { class: "card" }, [h("h2", { text: xt("xd.results") }), h("p", { class: "hint", text: xt("xd.noResults") })])];
    var detail = function (r) {
      return r.exam.result && r.exam.result.shown ? h("button", { type: "button", class: "btn btn-link", "data-result": r.exam.id, text: xt("xd.details"), onclick: function () { seeResult(r.exam); } }) : null;
    };
    var table = h("div", { class: "xd-table-wrap" }, [h("table", { class: "xd-table", id: "xd-results-table" }, [
      h("thead", null, [h("tr", null, ["xd.c.exam", "xd.c.course", "xd.c.date", "xd.c.score", "xd.c.result", "xd.c.status", ""].map(function (k) { return h("th", { scope: "col", text: k ? xt(k) : "" }); }))]),
      h("tbody", null, res.map(function (r) {
        return h("tr", { "data-exam": r.exam.id }, [
          h("td", null, [pair(r.exam.titleTh, r.exam.titleEn, "b"), r.parts ? partChips(r.parts) : null]),
          h("td", { class: "xd-cut", text: pick(r.exam._course.nameTh, r.exam._course.nameEn) }),
          h("td", { class: "xd-nowrap", text: day(r.at) }),
          h("td", { class: "xd-score", text: r.score }),
          h("td", null, [chip(r.text, r.cls)]),
          h("td", { class: "xd-nowrap hint", text: xt(r.official ? "xd.official" : "xd.preliminary") }),
          h("td", null, [detail(r)])]);
      }))])]);
    var cards = h("div", { class: "xd-cards" }, res.map(function (r) {
      return h("article", { class: "xd-card" }, [
        h("div", { class: "xd-card-main" }, [pair(r.exam.titleTh, r.exam.titleEn, "b", "xd-line-title"),
          h("small", { text: pick(r.exam._course.nameTh, r.exam._course.nameEn) }),
          h("small", { text: day(r.at) + " · " + xt(r.official ? "xd.official" : "xd.preliminary") })]),
        h("div", { class: "xd-card-end" }, [h("span", { class: "xd-score", text: r.score }), chip(r.text, r.cls)]),
        r.parts ? partChips(r.parts) : null,
        detail(r)]);
    }));
    return [h("section", { class: "card xd-results" }, [h("h2", { text: xt("xd.results") }), table, cards])];
  }

  function certsTab() {
    var certs = S.info.certs || [];
    if (!certs.length) return [h("section", { class: "card" }, [h("h2", { text: xt("xd.certs") }), h("p", { class: "hint", text: xt("xd.noCerts") })])];
    return [h("p", { class: "hint xd-certs-note", text: xt("xd.certsNote") }), h("div", { class: "xd-certs" }, certs.map(function (x) {
      var acts = [];
      if (x.download) acts.push(h("button", { type: "button", class: "btn btn-primary btn-sm", "data-download": x.code, text: xt("xd.download"), onclick: function (ev) { downloadCert(x, ev.currentTarget); } }));
      else acts.push(chip(xt("xd.st." + x.state), "xd-mute"));
      if (x.state !== "revoked") acts.push(h("button", { type: "button", class: "btn btn-outline btn-sm", "data-copy": x.code, text: xt("xd.copyLink"), onclick: function (ev) {
        UI.copy(checkLink(x.code), ev.currentTarget); App.toast(xt("xd.copied"));
      } }));
      return h("article", { class: "card xd-cert" + (x.download ? "" : " is-off"), "data-cert": x.code }, [
        h("div", { class: "xd-cert-mark", "aria-hidden": "true" }, [UI.icon("verify")]),
        h("div", { class: "xd-cert-body" }, [h("b", { class: "xd-line-title", text: certTitle(x) }),
          h("small", { class: "xd-cert-no", text: xt("xd.certNo", { code: x.code }) }), h("small", { text: certDates(x) }),
          h("div", { class: "xd-cert-acts" }, acts)])]);
    }))];
  }
  function checkLink(code) { return location.origin + location.pathname + "?verify=" + String(code).replace(/-/g, "") + "#verify"; }
  function downloadCert(x, b) {
    busy(b, true);
    App.busy.open({ title: xt("xd.making"), text: xt("xd.makingText"), guard: false, delay: 0 });
    App.loadScript("js/certificate.js").then(function () { return window.Certificate.download(x.code); }).then(function () {
      busy(b, false);
      App.busy.done({ title: xt("xd.made") });
    }, function (e) {
      busy(b, false);
      var k = e && e.code && STR["xd.err." + e.code] ? "xd.err." + e.code : null;
      App.busy.fail({ title: xt("xd.makeFailed"), text: k ? xt(k) : plain(errKey(e)) });
    });
  }

  /* ---------- page ---------- */
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible" && waitTimer) { if (S.view === "list" || S.view === "dash") recheck(false); else if (S.view === "result") recheckResult(); }
    if (S.view !== "take" || S.submitting) return;
    if (document.visibilityState === "hidden") { S.leaves++; S.leavesDirty = true; schedule(SAVE_QUIET); }
    else if (Object.keys(S.pending).length || S.leavesDirty) schedule(0);
  });
  window.addEventListener("online", function () { if (S.view === "take" && S.saving === "offline") schedule(0); });
  window.addEventListener("resize", headerTop);

  function urlCode() {
    try { return new URLSearchParams(location.search).get("code") || ""; } catch (e) { return ""; }
  }
  function urlReg() {
    try { return new URLSearchParams(location.search).get("reg") || ""; } catch (e) { return ""; }
  }

  /* the site language switch moves the exam language too, until the examinee picks one here */
  document.addEventListener("langchange", function (ev) { if (!S.langPicked) setLang(ev.detail.lang === "en" ? "en" : "both"); });

  document.addEventListener("routechange", function (ev) {
    if (ev.detail && ev.detail.name !== "exam") { document.body.classList.remove("exam-taking", "exam-sheet-open"); }
  });
  App.onRoute("exam", function (param) {
    root = document.getElementById("exam-root");
    heading();
    root.setAttribute("data-lang", S.lang);
    if (!Api.ready()) { root.textContent = ""; root.appendChild(h("div", { class: "notice" }, [bi("exam.notSetup", null, "p", "bi-block")])); return; }
    document.body.classList.toggle("exam-taking", S.view === "take");
    if (S.view === "take" || S.view === "result" || S.view === "notice" || S.view === "uploaded" || S.view === "account") return headerTop();
    var c = urlCode(), rg = urlReg();
    if (rg && !c && !(S.view === "list" && S.info)) { if (rg !== S.reg) { S.reg = rg; S.regInfo = null; S.error = null; } return regView(); }
    var tab = TABS.indexOf(param) > -1 ? param : "overview";
    if (S.dash && S.info && !c) return dashView(tab);
    if (S.view === "list" && S.info && (!c || c === S.code)) return listView();
    if (c) { S.code = c; return enter(c); }
    if (Api.staffToken()) return sessionEnter(tab);
    codeView();
  });

  /* The paper as examinees see it, for the staff preview: no timer, nothing saved. */
  function renderPaper(paper, box) {
    box.textContent = "";
    box.classList.add("exam-paper");
    box.setAttribute("data-lang", "both");
    var n = paper.start ? paper.start - 1 : 0, keep = S.answers; /* start: number of the first question (staff live preview of one question) */
    S.answers = {};
    (paper.sections || []).forEach(function (sec) {
      var part = h("section", { class: "exam-section" }, [pair(sec.titleTh, sec.titleEn, "h3", "bi-block"),
        (sec.introTh || sec.introEn) ? pair(sec.introTh, sec.introEn, "p", "bi-block exam-intro") : null]);
      (sec.questions || []).forEach(function (q) { n++; part.appendChild(question(q, n)); });
      box.appendChild(part);
    });
    S.answers = keep;
    watchVideos(box);
  }

  window.Exam = { renderPaper: renderPaper, _tune: function (o) { /* tests only: shorter waits */
    if (o.submitWait) SUBMIT_WAIT = o.submitWait; if (o.retry) RETRY = o.retry; }, _state: function () {
    return { view: S.view, tab: S.dash ? S.tab : null, attemptId: S.attempt ? S.attempt.id : null, answers: JSON.parse(JSON.stringify(S.answers)), saving: S.saving, section: S.section, cur: S.cur, flags: Object.keys(S.flags || {}), dueAt: S.attempt ? S.attempt.dueAt : null };
  } };
})();
