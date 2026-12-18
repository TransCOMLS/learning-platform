/* staff.js — staff page #staff for proctors and admins of the exam system (apps-script/exam/Code.gs).
   Routes: #staff (courses) · #staff/course/<id> · #staff/exam/<id>[/<tab>] (tabs: edit, settings + those added
   with Staff.addTab) · #staff/staff (admins: who may sign in) · #staff/password (change it). Sign-in is the shared page
   #login (js/login.js): no token, or a lost session → #login, which returns here → token in the Store (ExamApi). The editor keeps unsaved work per exam in memory and warns before the page is left.
   Texts are Thai only (staff.*). window.Staff = { open, addTab, h: {table, field, tabs}, _state }. */
(function () {
  "use strict";
  var App = window.App, UI = window.UI, Api = window.ExamApi, STR = window.STR;
  var h = UI.h, t = App.t;
  var TYPES = ["choice", "truefalse", "multi", "number", "short", "written"];
  var LETTERS = "abcdef";
  var TF = [{ id: "t", th: "ถูก", en: "True" }, { id: "f", th: "ผิด", en: "False" }];

  var S = { view: "signin", param: "", me: null, fresh: false, next: "", edits: {}, seq: 0, preview: false };
  var root = null, extraTabs = [], uid = 0;

  /* ---------- small helpers ---------- */
  function has(k) { return Object.prototype.hasOwnProperty.call(STR, k); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function clear(el) { el.textContent = ""; return el; }
  function nav(path) { location.hash = "#staff" + (path ? "/" + path : ""); }
  function errText(e) {
    var code = e && e.code || "server";
    if (code === "bad_question" && e.detail) {
      var why = "staff.why." + e.detail.why;
      return t("staff.err.bad_question", { n: e.detail.n, why: t(has(why) ? why : "staff.why.shape") });
    }
    if (code === "not_setup") return t("exam.notSetup");
    return t(has("staff.err." + code) ? "staff.err." + code : "staff.err.server");
  }
  /* the loading pop-up for slow calls; errors stay on the page next to where they happened */
  function slow(p, title, text) { return App.busy.wrap(p, { title: title, text: text, inline: function () { return true; } }); }
  /* saves that grow with the number of questions: wait up to 3 minutes (Apps Script allows 6) */
  var BIG = { timeout: 180000 };
  function slot() { return h("div", { class: "staff-msg", "aria-live": "polite" }); }
  function showError(box, e) {
    clear(box);
    var kids = [h("p", { text: errText(e) })];
    if (e && e.ref) kids.push(h("p", { class: "hint", text: t("exam.ref", { ref: e.ref }) }));
    box.appendChild(h("div", { class: "staff-error notice notice-warn", role: "alert" }, kids));
  }
  /* an error while signed in: a lost session goes back to sign-in, the rest are shown in the box */
  function fail(box, e) {
    if (e && (e.code === "signin")) return toLogin(); /* #login drops the token if it is no longer valid */
    showError(box, e);
  }
  function btn(text, attrs, cls) { return h("button", Object.assign({ type: "button", class: "btn " + (cls || "btn-primary"), text: text }, attrs || {})); }
  function busy(b, on) { b.disabled = !!on; if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy"); }
  /* local calendar day n days from today, yyyy-mm-dd */
  function dayKey(n) {
    var d = new Date(); d.setDate(d.getDate() + n);
    var two = function (x) { return (x < 10 ? "0" : "") + x; };
    return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
  }
  function fmtDay(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
    if (!m) return "";
    try { return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(App.locale(), { day: "numeric", month: "short", year: "numeric" }); }
    catch (e) { return s; }
  }
  function roleText(r) { return t(r === "admin" || r === "manager" ? "staff.role." + r : "staff.role.proctor"); }
  /* course managers (owner 2026-12-09): admins and the course's own managers run its team and may cancel it */
  function manages(c) { return S.me.role === "admin" || (S.me.manages || []).indexOf(c.id) > -1; }
  function kindText(k) { return k === "pre" || k === "post" ? t("exam.kind." + k) : t("staff.kind.other"); }
  function stateText(s) { return s === "open" || s === "closed" ? t("exam.st." + s) : t("staff.st.draft"); }
  function chip(text, cls) { return h("span", { class: "exam-chip" + (cls ? " " + cls : ""), text: text }); }
  function ytId(v) {
    v = String(v || "").trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    var m = /^(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([A-Za-z0-9_-]{11})(?:[?&#\/].*)?$/.exec(v);
    return m ? m[1] : "";
  }

  /* ---------- shared builders (also used by the results tabs) ---------- */
  function field(label, input, hint) {
    return h("label", { class: "staff-field" }, [h("span", { class: "staff-label", text: label }), input, hint ? h("span", { class: "hint", text: hint }) : null]);
  }
  function input(attrs) { return h("input", Object.assign({ type: "text", class: "exam-input" }, attrs)); }
  function area(attrs, value) { var a = h("textarea", Object.assign({ class: "exam-input staff-area", rows: "2" }, attrs)); a.value = value || ""; return a; }
  function check(id, label, checked) {
    return h("label", { class: "choice staff-check" }, [h("input", { type: "checkbox", id: id, checked: !!checked }), h("span", { text: label })]);
  }
  function table(cols, rows) {
    var head = h("tr", null, cols.map(function (c) { return h("th", { scope: "col", text: c }); }));
    var body = rows.map(function (r) { return h("tr", null, r.map(function (c) { return h("td", null, [typeof c === "object" && c ? c : String(c === null || c === undefined ? "" : c)]); })); });
    return h("div", { class: "staff-table-wrap", tabindex: "0" }, [h("table", { class: "staff-table" }, [h("thead", null, [head]), h("tbody", null, body)])]);
  }
  function tabs(list, current) {
    return h("nav", { class: "staff-tabs", "aria-label": t("staff.tabsLabel") }, list.map(function (x) {
      return h("a", { class: "staff-tab", href: x.href, "aria-current": x.id === current ? "page" : null, text: x.label });
    }));
  }

  /* ---------- frame: the dashboard (owner 2026-12-09: like the main site's — sidebar with who is signed in and a grouped
     menu; on phones the menu is one scrollable row of chips). Groups: overview · courses · system (admins) · my account. ---------- */
  /* a course / exam / section name in the page language, the other language as the fallback */
  function nm(o, base) {
    if (!o) return "";
    var th = String(o[base + "Th"] || "").trim(), en = String(o[base + "En"] || "").trim();
    return App.lang && App.lang() === "en" ? (en || th) : (th || en);
  }
  /* the other language's name, when it differs from what nm() shows */
  function nmOther(o, base) {
    var th = String(o[base + "Th"] || "").trim(), en = String(o[base + "En"] || "").trim(), shown = nm(o, base);
    var other = shown === th ? en : th;
    return other && other !== shown ? other : "";
  }
  /* a person card's details, one per line (emails never break mid-word between items) */
  function personLines(items) {
    return h("ul", { class: "staff-person-lines" }, items.filter(Boolean).map(function (x) { return h("li", { class: "staff-person-line", text: x }); }));
  }
  /* the page heading (and tab title) names the signed-in person's role: "<role> Dashboard" (owner 2026-12-13) */
  function heading() {
    var h1 = document.querySelector("#page-staff > h1"), key = S.me && STR["staff.dash." + S.me.role] ? "staff.dash." + S.me.role : "staff.title";
    if (h1) h1.textContent = t(key);
    if (S.me && App.route && App.route().name === "staff") document.title = t("title.page", { page: t(key) });
  }
  function frame() {
    clear(root); heading();
    var body = h("div", { class: "staff-body dash-main", id: "dash-main" });
    if (!S.me) { root.appendChild(body); return body; }
    root.appendChild(h("div", { class: "dash" + (mini() ? " is-mini" : "") }, [side(), body]));
    return body;
  }
  function side() {
    var me = S.me, name = String(me.name || "").trim() || me.email;
    var ic = function (name) { return UI.navIcon(name, "dash-ic"); };
    var link = function (href, text, id, icon) {
      return h("li", null, [h("a", { class: "dash-link", href: href, id: id || null, title: text }, [ic(icon), h("span", { class: "dash-link-text", text: text })])]);
    };
    var group = function (id, title, items) {
      if (!title) return h("div", { class: "dash-group dash-group-solo" }, [h("ul", null, items)]);
      return h("div", { class: "dash-group", role: "group", "aria-labelledby": "dash-g-" + id }, [
        h("p", { class: "dash-group-title", id: "dash-g-" + id, text: t(title) }), h("ul", null, items)]);
    };
    var maker = me.role === "admin" || me.role === "manager";
    var courses = (S.courses || []).map(function (c) { return link("#staff/course/" + c.id, nm(c, "name"), null, "course"); });
    if (maker) courses.push(link("#staff/new", t("staff.newCourse"), "dash-new-course", "newCourse"));
    var groups = [group("overview", "", [link("#staff", t("dash.overview"), "dash-overview", "overview")])];
    if (courses.length) groups.push(group("courses", "dash.g.courses", courses));
    if (me.role === "admin") groups.push(group("admin", "dash.g.admin", [link("#staff/staff", t("staff.people"), "staff-people-link", "people"),
      link("#staff/staff/pending", me.pending ? t("staff.pending", { n: me.pending }) : t("dash.pendingNav"), "dash-pending", "pending")]));
    var acct = [link("#staff/profile", t("prof.title"), "staff-profile-link", "profile"),
      link("#staff/password", t(me.hasPassword ? "staff.pw.change" : "staff.pw.set"), "staff-pw-link", "password")];
    if (me.examinee) acct.push(link("#exam", t("staff.toExam"), "staff-to-exam", "exam"));
    acct.push(h("li", null, [h("button", { type: "button", class: "dash-link dash-logout", id: "staff-logout", title: t("staff.logout"), onclick: logout }, [ic("logout"), h("span", { class: "dash-link-text", text: t("staff.logout") })])]));
    groups.push(group("account", "dash.g.account", acct));
    /* PC: fold the sidebar to icons for more room (roadmap item 8); remembered on this device */
    groups.push(h("div", { class: "dash-fold-row" }, [h("button", { type: "button", class: "dash-link dash-fold", id: "dash-fold", "aria-pressed": mini() ? "true" : "false",
      title: t(mini() ? "dash.unfold" : "dash.fold"), onclick: function () { setMini(!mini()); } }, [ic("fold"), h("span", { class: "dash-link-text", text: t("dash.fold") })])]));
    return h("aside", { class: "dash-side" }, [
      h("div", { class: "dash-me" }, [h("span", { class: "dash-avatar", "aria-hidden": "true", text: name.charAt(0).toUpperCase() }),
        h("div", { class: "dash-me-text" }, [h("p", { class: "dash-name", title: name, text: name }),
          name === me.email ? null : h("p", { class: "dash-email", title: me.email, text: me.email }),
          h("p", { class: "dash-role staff-who", text: roleText(me.role) })])]),
      /* phones/tablets: the menu folds behind one button that names the current page (owner 2026-12-11: the chip row was hard to use) */
      h("button", { type: "button", class: "dash-menu-btn", id: "dash-menu-btn", "aria-expanded": "false", "aria-controls": "dash-nav", onclick: function () { toggleNav(); } }, [
        UI.navIcon("menu", "dash-ic"), h("span", { class: "dash-menu-text" }, [h("span", { class: "dash-menu-label", text: t("dash.menu") }),
          h("span", { class: "dash-menu-current", id: "dash-menu-current", text: t("dash.overview") })]), h("span", { class: "dash-menu-caret", "aria-hidden": "true" })]),
      h("nav", { class: "dash-nav", id: "dash-nav", "aria-label": t("dash.label") }, groups)]);
  }
  function mini() { return !!(window.Store && Store.get("staffMini")); }
  function setMini(on) {
    if (window.Store) { if (on) Store.set("staffMini", true); else Store.remove("staffMini"); }
    var dash = root && root.querySelector(".dash"), b = root && root.querySelector("#dash-fold");
    if (dash) dash.classList.toggle("is-mini", on);
    if (b) { b.setAttribute("aria-pressed", on ? "true" : "false"); b.title = t(on ? "dash.unfold" : "dash.fold"); }
  }
  function toggleNav(open) {
    var side = root && root.querySelector(".dash-side"), btn = side && side.querySelector("#dash-menu-btn");
    if (!btn) return;
    if (open === undefined) open = btn.getAttribute("aria-expanded") !== "true";
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    side.classList.toggle("is-open", open);
  }
  document.addEventListener("keydown", function (e) {
    var btn = root && root.querySelector("#dash-menu-btn");
    if (e.key === "Escape" && btn && btn.getAttribute("aria-expanded") === "true") { toggleNav(false); btn.focus(); }
  });
  /* redraw the menu (new courses, pending count) and mark the current page in it */
  function refreshSide() { var old = root && root.querySelector(".dash-side"); if (old && S.me) old.parentNode.replaceChild(side(), old); markNav(); }
  function navHref() {
    if (S.view === "courses") return S.param === "new" ? "#staff/new" : "#staff";
    if (S.view === "course") return "#staff/course/" + S.param;
    if (S.view === "staff") return S.param === "pending" ? "#staff/staff/pending" : "#staff/staff";
    if (S.view === "password") return "#staff/password";
    if (S.view === "profile") return "#staff/profile";
    var back = root && root.querySelector('.staff-back[href^="#staff/course/"]');
    return back ? back.getAttribute("href") : "";
  }
  function markNav() {
    var nav = root && root.querySelector("#dash-nav");
    if (!nav) return;
    var href = navHref(), cur = root.querySelector("#dash-menu-current"), label = "";
    Array.prototype.forEach.call(nav.querySelectorAll("a.dash-link"), function (a) {
      if (a.getAttribute("href") === href) { a.setAttribute("aria-current", "page"); label = a.textContent; } else a.removeAttribute("aria-current");
    });
    if (cur) cur.textContent = label || t("dash.overview");
    toggleNav(false);
  }
  function loading(body) { body.appendChild(h("p", { class: "hint", text: t("exam.loading") })); }
  function done(view, param) { S.view = view; S.param = param || ""; markNav(); }

  /* ---------- sign in: the shared page #login (js/login.js) brings people back here ---------- */
  function toLogin() {
    var p = currentParam();
    App.loginNext = "staff" + (p ? "/" + p : "");
    S.me = null; S.view = "signin";
    location.hash = "#login";
  }

  /* #staff/password: set a first password (after a code sign-in) or change it */
  function passwordView() {
    var body = frame();
    var msg = slot();
    var had = !!S.me.hasPassword, needCurrent = had && !S.fresh;
    var user = input({ id: "pw-user", type: "email", autocomplete: "username", readonly: true });
    user.value = S.me.email;
    var cur = needCurrent ? input({ id: "pw-current", type: "password", autocomplete: "current-password" }) : null;
    var nw = input({ id: "pw-new", type: "password", autocomplete: "new-password", minlength: "8" });
    var again = input({ id: "pw-confirm", type: "password", autocomplete: "new-password", minlength: "8" });
    var save = h("button", { type: "submit", id: "pw-save", class: "btn btn-primary", text: t("staff.pw.save") });
    var leave = function () { var n = S.next; S.next = ""; nav(n); };
    body.appendChild(h("form", { class: "card staff-signin", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      if (nw.value.length < 8) { showError(msg, { code: "weak_password" }); nw.focus(); return; }
      if (nw.value !== again.value) { showError(msg, { code: "password_mismatch" }); again.select(); return; }
      busy(save, true);
      Api.call("setPassword", { password: nw.value, current: cur ? cur.value : "" }).then(function () {
        S.me.hasPassword = true;
        App.toast(t("staff.pw.saved"));
        leave();
      }, function (e) { busy(save, false); fail(msg, e); });
    } }, [h("h2", { text: t(had ? "staff.pw.changeTitle" : "staff.pw.setTitle") }),
      h("p", { class: "hint", text: t(had ? "staff.pw.changeHint" : "staff.pw.setHint") }),
      field(t("staff.email"), user),
      cur ? field(t("staff.pw.current"), cur) : null,
      field(t("staff.pw.new"), nw, t("staff.pw.rule")), field(t("staff.pw.confirm"), again), msg,
      h("div", { class: "exam-actions" }, [save, btn(t(had ? "staff.pw.cancel" : "staff.pw.later"), { id: "pw-skip", onclick: leave }, "btn-link")])]));
    done("password");
  }
  /* #staff/profile: "my details" — the person's own name and organisation (action updateProfile) */
  function profileView() {
    var body = frame();
    var msg = slot();
    var user = input({ id: "prof-user", type: "email", autocomplete: "username", readonly: true });
    user.value = S.me.email;
    var name = input({ id: "prof-name", autocomplete: "name", maxlength: "100" });
    name.value = S.me.name || "";
    var org = input({ id: "prof-org", autocomplete: "organization", maxlength: "150" });
    org.value = S.me.org || "";
    var save = h("button", { type: "submit", id: "prof-save", class: "btn btn-primary", text: t("prof.save") });
    body.appendChild(h("form", { class: "card staff-signin", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      clear(msg);
      if (!name.value.trim()) { showError(msg, { code: "prof_name" }); name.focus(); return; }
      busy(save, true);
      Api.call("updateProfile", { name: name.value, org: org.value }).then(function (me) {
        busy(save, false);
        S.me.name = me.name; S.me.org = me.org;
        name.value = me.name; org.value = me.org || "";
        refreshSide();
        App.toast(t("prof.saved"));
      }, function (e) { busy(save, false); fail(msg, e); });
    } }, [h("h2", { text: t("prof.title") }), h("p", { class: "hint", text: t("prof.hint") }),
      field(t("staff.email"), user), field(t("acct.name"), name), field(t("acct.org"), org), msg,
      h("div", { class: "exam-actions" }, [save])]));
    done("profile");
  }
  function logout() {
    Api.call("logout").catch(function () { /* the token is dropped here anyway */ });
    Api.setStaffToken(null);
    S.me = null; S.edits = {}; S.fresh = false; S.view = "signin";
    location.hash = "#login";
  }
  function currentParam() { var m = /^#staff\/?(.*)$/.exec(location.hash || ""); return m ? m[1].split("/").map(decodeURIComponent).join("/") : ""; }

  /* ---------- routing ---------- */
  function parse(param) {
    var p = String(param || "").split("/");
    if (p[0] === "course" && p[1]) return { view: "course", param: p[1] };
    if (p[0] === "exam" && p[1]) return { view: "exam", param: p[1] + (p[2] ? "/" + p[2] : "") };
    if (p[0] === "staff") return { view: "staff", param: p[1] === "pending" ? "pending" : "" };
    if (p[0] === "new") return { view: "courses", param: "new" };
    if (p[0] === "password") return { view: "password", param: "" };
    if (p[0] === "profile") return { view: "profile", param: "" };
    return { view: "courses", param: "" };
  }
  function route(param) {
    var r = parse(param);
    if (!Api.staffToken()) return toLogin();
    if (!S.me) {
      var body = frame(); loading(body);
      var msg = slot(); body.appendChild(msg);
      return Api.call("me").then(function (me) {
        S.me = me;
        /* the menu lists the courses; a failure here only leaves that group empty */
        return Api.call("courses").then(function (l) { S.courses = l || []; }, function () {}).then(function () { open(r.view, r.param); });
      }, function (e) { clear(body); body.appendChild(msg); fail(msg, e); });
    }
    open(r.view, r.param);
  }
  function open(view, param) {
    S.seq++;
    if (view === "course") return courseView(param);
    if (view === "exam") return examView(param);
    if (view === "staff") return staffView(param);
    if (view === "password") return passwordView();
    if (view === "profile") return profileView();
    return coursesView(param);
  }
  /* runs fn only if no other view was opened meanwhile */
  function fresh(fn) { var n = S.seq; return function (x) { if (n === S.seq) return fn(x); }; }

  /* ---------- courses ---------- */
  /* #staff = overview: numbers, then every course as a card; #staff/new opens the new-course form */
  function coursesView(param) {
    var body = frame(); loading(body);
    var msg = slot();
    S.view = "courses"; S.param = param || ""; markNav();
    slow(Api.call("courses")).then(fresh(function (list) {
      S.courses = list;
      clear(body);
      var admin = S.me.role === "admin";
      body.appendChild(h("div", { class: "staff-head" }, [h("h2", { text: t("dash.overview") })]));
      body.appendChild(msg);
      var maker = admin || S.me.role === "manager";
      var sum = function (f) { return list.reduce(function (n, c) { return n + (f(c) || 0); }, 0); };
      var stat = function (id, n, label) {
        return h("div", { class: "dash-stat", id: id }, [h("span", { class: "dash-stat-n", text: String(n) }), h("span", { class: "dash-stat-label", text: t(label) })]);
      };
      var tiles = [stat("dash-n-courses", list.length, "dash.stat.courses"), stat("dash-n-open", sum(openOf), "dash.stat.open")];
      if (list.some(function (c) { return typeof c.candidates === "number"; })) tiles.push(stat("dash-n-examinees", sum(function (c) { return c.candidates; }), "dash.stat.examinees"));
      if (list.length) body.appendChild(h("div", { class: "dash-stats" }, tiles));
      body.appendChild(h("h3", { class: "dash-sub", text: t("staff.courses") }));
      if (!list.length) body.appendChild(h("p", { class: "notice", text: t(admin ? "staff.noCoursesAdmin" : maker ? "staff.noCoursesManager" : "staff.noCourses") }));
      var grid = h("div", { class: "staff-list" });
      list.forEach(function (c) {
        var nEx = (c.exams || []).length;
        var meta = [t("staff.dates", { from: fmtDay(c.startDate), to: fmtDay(c.endDate) }), t(nEx === 1 ? "staff.examCountOne" : "staff.examCount", { n: nEx })];
        if (typeof c.candidates === "number") meta.push(t(c.candidates === 1 ? "staff.candCountOne" : "staff.candCount", { n: c.candidates }));
        var metaEl = h("span", { class: "exam-meta" });
        meta.forEach(function (m, i) {
          if (i) metaEl.appendChild(document.createTextNode(" · "));
          metaEl.appendChild(h("span", { class: "nowrap", text: m }));
        });
        var open = openOf(c);
        grid.appendChild(h("a", { class: "card staff-course", href: "#staff/course/" + c.id }, [
          h("span", { class: "staff-course-name", text: nm(c, "name") }),
          nmOther(c, "name") ? h("span", { class: "staff-sub", text: nmOther(c, "name") }) : null,
          metaEl,
          open ? h("span", { class: "staff-course-chips" }, [chip(t("staff.openCount", { n: open }), "staff-chip-open")]) : null
        ]));
      });
      body.appendChild(grid);
      if (maker) body.appendChild(newCourseForm(param === "new"));
      done("courses", param);
      refreshSide();
    }), fresh(function (e) { clear(body); body.appendChild(msg); fail(msg, e); }));
  }
  function newCourseForm(opened) {
    var msg = slot();
    var f = {
      nameTh: input({ id: "course-nameTh" }), nameEn: input({ id: "course-nameEn", lang: "en" }), organiser: input({ id: "course-organiser" }),
      start: input({ id: "course-start", type: "date" }), end: input({ id: "course-end", type: "date" })
    };
    /* the team comes with the course (owner 2026-12-09): the organisation's managers and the proctors, one email a line */
    var mgrs = area({ id: "course-managers", inputmode: "email", autocomplete: "off" }), procs = area({ id: "course-proctors", inputmode: "email", autocomplete: "off" });
    var invite = check("course-invite", t("staff.invite"), true);
    var emails = function (a) { return a.value.split(/[\s,;]+/).map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean); };
    var save = h("button", { type: "submit", id: "course-save", class: "btn btn-primary", text: t("staff.createCourse") });
    var form = h("form", { class: "card staff-form", hidden: true, novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      clear(msg);
      var team = emails(mgrs).map(function (e) { return { email: e, role: "manager" }; })
        .concat(emails(procs).map(function (e) { return { email: e, role: "proctor" }; }))
        .filter(function (m) { return m.email !== S.me.email; });
      var bad = team.filter(function (m) { return !EMAIL_RE.test(m.email); }).map(function (m) { return m.email; });
      if (bad.length) { clear(msg); msg.appendChild(h("div", { class: "staff-error notice notice-warn", role: "alert" }, [h("p", { text: t("staff.team.badEmails", { list: bad.join(", ") }) })])); return; }
      var inv = document.getElementById("course-invite").checked;
      busy(save, true);
      Api.call("saveCourse", { course: { nameTh: f.nameTh.value, nameEn: f.nameEn.value, organiser: f.organiser.value, startDate: f.start.value, endDate: f.end.value } })
        .then(function (c) {
          if (S.courses) S.courses.push(c);
          var failed = [];
          return team.reduce(function (p, m) {
            return p.then(function () {
              return Api.call("saveCourseMember", { courseId: c.id, email: m.email, role: m.role, invite: inv })
                .then(function (r) { if (r && r.mailFailed) failed.push(m.email); }, function () { failed.push(m.email); });
            });
          }, Promise.resolve()).then(function () {
            if (failed.length) App.toast(t("staff.team.someFailed", { list: failed.join(", ") }));
            /* a manager who just made a course manages it: refresh who they are before opening it */
            return (S.me.role === "manager" ? Api.call("me").then(function (me) { S.me = me; }, function () {}) : Promise.resolve()).then(function () { nav("course/" + c.id); });
          });
        }, function (e) { busy(save, false); fail(msg, e); });
    } }, [h("h3", { text: t("staff.newCourse") }), field(t("staff.nameTh"), f.nameTh), field(t("staff.nameEn"), f.nameEn), field(t("staff.organiser"), f.organiser),
      h("div", { class: "staff-row" }, [field(t("staff.start"), f.start), field(t("staff.end"), f.end)]),
      h("h4", { text: t("staff.team.title") }),
      field(t("staff.team.managers"), mgrs, t(S.me.role === "manager" ? "staff.team.managersHintSelf" : "staff.team.managersHint")),
      field(t("staff.team.proctors"), procs, t("staff.team.proctorsHint")), invite, msg, save]);
    var toggle = btn(t("staff.newCourse"), { id: "staff-new-course", "aria-expanded": "false", onclick: function () {
      form.hidden = !form.hidden; toggle.setAttribute("aria-expanded", String(!form.hidden));
      if (!form.hidden) f.nameTh.focus();
    } }, "btn-outline");
    if (opened) {
      form.hidden = false; toggle.setAttribute("aria-expanded", "true");
      setTimeout(function () { form.scrollIntoView({ block: "start" }); f.nameTh.focus({ preventScroll: true }); }, 0);
    }
    return h("div", { class: "staff-new", id: "staff-new" }, [toggle, form]);
  }

  /* ---------- one course ---------- */
  function courseView(id) {
    var body = frame(); loading(body);
    var msg = slot();
    slow(Api.call("courses")).then(fresh(function (list) {
      clear(body);
      var c = list.filter(function (x) { return x.id === id; })[0];
      body.appendChild(h("a", { class: "btn-link staff-back", href: "#staff", text: t("staff.backCourses") }));
      if (!c) { body.appendChild(msg); showError(msg, { code: "not_found" }); return done("course", id); }
      /* roadmap item 8 (owner 2026-12-17, approved mockup): head with the actions, number tiles, then two columns on PC —
         exams on the left; team, registration and keeping on the right */
      var title = h("h2", { class: "course-title" }), meta = h("p", { class: "exam-meta course-meta" });
      function head() {
        title.textContent = nm(c, "name");
        clear(meta);
        meta.appendChild(h("span", { class: "nowrap", text: t("staff.dates", { from: fmtDay(c.startDate), to: fmtDay(c.endDate) }) }));
        if (c.organiser) meta.appendChild(h("span", { class: "course-org", text: c.organiser }));
        if (c.state === "archived") meta.appendChild(chip(t("staff.course.archived"), "exam-st-waiting"));
        else if (openOf(c)) meta.appendChild(chip(t("staff.openCount", { n: openOf(c) }), "staff-chip-open"));
      }
      head();
      var edit = c.state !== "archived" ? editCourseCard(c, head) : null;
      var newExam = newExamForm(c.id);
      var newBtn = btn(t("staff.newExamBtn"), { id: "course-new-exam-btn", onclick: function () {
        newExam.scrollIntoView({ block: "start" }); var k = document.getElementById("exam-new-kind"); if (k) k.focus({ preventScroll: true });
      } });
      body.appendChild(h("div", { class: "course-head" }, [h("div", { class: "course-head-text" }, [title, meta]),
        h("div", { class: "course-head-acts" }, [edit ? edit.toggle : null, newBtn])]));
      if (edit) body.appendChild(edit.form);
      var sum = function (k) { return c.exams.reduce(function (n, e) { return n + ((e.counts && e.counts[k]) || 0); }, 0); };
      var tile = function (id, n, label) { return h("div", { class: "dash-stat", id: id }, [h("span", { class: "dash-stat-n", text: String(n) }), h("span", { class: "dash-stat-label", text: label })]); };
      body.appendChild(h("div", { class: "dash-stats", id: "course-stats" }, [
        tile("course-n-exams", c.exams.length, t("staff.stat.exams")),
        typeof c.candidates === "number" ? tile("course-n-examinees", c.candidates, t("staff.stat.examinees")) : null,
        tile("course-n-submitted", sum("submitted"), t("staff.stat.submitted")),
        tile("course-n-doing", Math.max(0, sum("started") - sum("submitted")), t("staff.stat.doing"))]));
      body.appendChild(msg);
      var mainCol = h("div", { class: "course-main" }), sideCol = h("div", { class: "course-side" });
      var listBox = h("div", { class: "staff-list course-exams" });
      if (!c.exams.length) listBox.appendChild(h("p", { class: "notice", text: t("staff.noExams") }));
      c.exams.forEach(function (e) { listBox.appendChild(examCard(e, msg, c)); });
      mainCol.appendChild(h("section", { class: "course-panel" }, [h("h3", { class: "course-panel-title", text: t("staff.examsTitle") }), listBox]));
      mainCol.appendChild(newExam);
      (window.StaffCourseParts || []).forEach(function (fn) { var box = h("section", { class: "staff-course-part" }); mainCol.appendChild(box); fn(box, c); });
      if (manages(c)) sideCol.appendChild(teamCard(c));
      sideCol.appendChild(regCard(c));
      sideCol.appendChild(keepCard(c));
      if (manages(c)) sideCol.appendChild(cancelCard(c));
      body.appendChild(h("div", { class: "course-grid" }, [mainCol, sideCol]));
      done("course", id);
    }), fresh(function (e) { clear(body); body.appendChild(msg); fail(msg, e); }));
  }
  /* Fix a typo in the name, organiser or dates after saving (owner 2026-12-09). Anyone who can open the course (admins, its proctors — the server checks); the delete-after date is sent
     unchanged (left out, the server would reset it to end + 1 year). */
  function editCourseCard(c, onSaved) {
    var msg = slot();
    var f = {
      nameTh: input({ id: "ce-nameTh", value: c.nameTh || "" }), nameEn: input({ id: "ce-nameEn", lang: "en", value: c.nameEn || "" }),
      organiser: input({ id: "ce-organiser", value: c.organiser || "" }),
      start: input({ id: "ce-start", type: "date", value: c.startDate || "" }), end: input({ id: "ce-end", type: "date", value: c.endDate || "" })
    };
    var save = h("button", { type: "submit", id: "ce-save", class: "btn btn-primary", text: t("staff.edit.save") });
    var form = h("form", { id: "course-edit", class: "card staff-form", hidden: true, novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      clear(msg); busy(save, true);
      Api.call("saveCourse", { course: { id: c.id, nameTh: f.nameTh.value, nameEn: f.nameEn.value, organiser: f.organiser.value,
        startDate: f.start.value, endDate: f.end.value, deleteAfter: c.deleteAfter } })
        .then(function (r) {
          busy(save, false);
          ["nameTh", "nameEn", "organiser", "startDate", "endDate", "deleteAfter"].forEach(function (k) { c[k] = r[k]; });
          onSaved(); close(); App.toast(t("staff.edit.saved"));
        }, function (e) { busy(save, false); fail(msg, e); });
    } }, [h("h3", { text: t("staff.edit.title") }), h("p", { class: "hint", text: t("staff.edit.hint") }),
      field(t("staff.nameTh"), f.nameTh), field(t("staff.nameEn"), f.nameEn), field(t("staff.organiser"), f.organiser),
      h("div", { class: "staff-row" }, [field(t("staff.start"), f.start), field(t("staff.end"), f.end)]), msg, save]);
    var toggle = btn(t("staff.edit.open"), { id: "course-edit-btn", "aria-expanded": "false", "aria-controls": "course-edit", onclick: function () {
      if (form.hidden) { form.hidden = false; toggle.setAttribute("aria-expanded", "true"); f.nameTh.focus(); } else close();
    } }, "btn-outline");
    function close() { form.hidden = true; clear(msg); toggle.setAttribute("aria-expanded", "false"); }
    return { toggle: toggle, form: form };
  }
  /* The course's team: its managers (the organisation) and proctors. Admins and the course's managers add, move and remove them. */
  function teamCard(c) {
    var msg = slot(), list = h("div", { class: "staff-list" });
    var box = h("section", { id: "course-team", class: "card staff-form" });
    function member(email, role, invite, name) {
      return Api.call("saveCourseMember", { courseId: c.id, email: email, name: name || "", role: role, invite: !!invite });
    }
    function load() {
      Api.call("courseTeam", { courseId: c.id }).then(function (people) {
        clear(list);
        if (!people.length) list.appendChild(h("p", { class: "hint", text: t("staff.team.empty") }));
        people.forEach(function (p) {
          var acts = [btn(t("staff.inviteBtn"), { "data-act": "invite", onclick: function (ev) {
            var b = ev.currentTarget; busy(b, true);
            member(p.email, p.role, true, p.name).then(function (r) {
              busy(b, false); App.toast(t(r && r.invited ? "staff.inviteSent" : "staff.inviteFailed", { email: p.email })); load();
            }, function (e) { busy(b, false); fail(msg, e); });
          } }, "btn-outline btn-sm")];
          if (p.email !== S.me.email) acts.push(btn(t("staff.remove"), { "data-act": "remove", onclick: function () {
            App.confirm({ title: t("staff.team.removeTitle"), text: t("staff.team.removeText", { email: p.email }), ok: t("staff.remove"), danger: true }).then(function (ok) {
              if (!ok) return;
              member(p.email, "none").then(function () { App.toast(t("staff.personRemoved")); load(); }, function (e) { fail(msg, e); });
            });
          } }, "btn-outline btn-sm btn-danger"));
          list.appendChild(h("div", { class: "card staff-person", "data-member": p.email }, [
            h("p", { class: "staff-person-email", text: p.name || p.email }),
            personLines([p.name ? p.email : "", roleText(p.role), t(p.hasPassword ? "staff.pw.has" : "staff.pw.hasNot"),
              p.invitedAt ? t("staff.invited", { date: fmtTime(p.invitedAt) }) : ""]),
            h("div", { class: "exam-actions" }, acts)]));
        });
      }, function (e) { fail(msg, e); });
    }
    var email = input({ id: "team-email", type: "email", autocomplete: "off", inputmode: "email" });
    var name = input({ id: "team-name" });
    var role = h("select", { id: "team-role", class: "exam-input" }, [h("option", { value: "proctor", text: t("staff.role.proctor") }), h("option", { value: "manager", text: t("staff.role.manager") })]);
    var invite = check("team-invite", t("staff.invite"), true);
    var save = h("button", { type: "submit", id: "team-save", class: "btn btn-outline", text: t("staff.team.add") });
    var form = h("form", { class: "staff-team-add", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault(); clear(msg); busy(save, true);
      member(email.value.trim(), role.value, document.getElementById("team-invite").checked, name.value.trim()).then(function (r) {
        busy(save, false);
        App.toast(t(r && r.mailFailed ? "staff.inviteFailed" : r && r.invited ? "staff.personSavedInvited" : "staff.personSaved"));
        email.value = ""; name.value = ""; load();
      }, function (e) { busy(save, false); fail(msg, e); });
    } }, [h("h4", { text: t("staff.team.addTitle") }), field(t("staff.email"), email), field(t("staff.personName"), name), field(t("staff.role"), role), invite, save]);
    box.appendChild(h("h3", { text: t("staff.team.title") }));
    box.appendChild(h("p", { class: "hint", text: t("staff.team.hint") }));
    box.appendChild(list); box.appendChild(msg); box.appendChild(form);
    load();
    return box;
  }
  /* Cancel a course (closes it for examinees; staff still see it) or reopen it before its delete-after date. */
  function cancelCard(c) {
    var msg = slot(), box = h("div", { class: "staff-cancel" });
    function setState(st) {
      clear(msg);
      return Api.call("saveCourse", { course: { id: c.id, nameTh: c.nameTh, nameEn: c.nameEn, organiser: c.organiser, startDate: c.startDate, endDate: c.endDate,
        deleteAfter: c.deleteAfter, state: st } }).then(function () { App.toast(t(st === "archived" ? "staff.cancel.done" : "staff.cancel.reopened")); courseView(c.id); },
        function (e) { fail(msg, e); });
    }
    if (c.state === "archived") {
      if (!c.deleteAfter || c.deleteAfter >= dayKey(0)) box.appendChild(btn(t("staff.cancel.reopen"), { id: "course-reopen", onclick: function () { setState("active"); } }, "btn-outline"));
    } else {
      box.appendChild(btn(t("staff.cancel.btn"), { id: "course-cancel", onclick: function () {
        App.confirm({ title: t("staff.cancel.title"), text: t("staff.cancel.text"), ok: t("staff.cancel.btn"), danger: true }).then(function (ok) { if (ok) setState("archived"); });
      } }, "btn-outline btn-danger"));
    }
    box.appendChild(msg);
    return box;
  }
  /* Registration ahead (owner 2026-12-08): one public link per course; people register once and keep their own code. */
  function regLink(code) { return location.origin + location.pathname + "?reg=" + encodeURIComponent(code) + "#exam"; }
  function regCard(c) {
    var msg = slot();
    var reg = c.reg || { on: false, until: "", code: "" };
    var box = h("div", { id: "reg-card", class: "card staff-form" });
    if (c.state === "archived") return box;
    function call(payload, okText) {
      clear(msg);
      return App.busy.wrap(Api.call("regSettings", Object.assign({ courseId: c.id }, payload)), { title: t("staff.reg.saving") })
        .then(function (r) { c.reg = reg = r.reg; draw(); if (okText) App.toast(okText); }, function (e) { draw(); fail(msg, e); });
    }
    function draw() {
      clear(box);
      box.appendChild(h("h3", { text: t("staff.reg.title") }));
      box.appendChild(h("p", { class: "hint", text: t("staff.reg.hint") }));
      var onBox = check("reg-on", t("staff.reg.on"), reg.on), on = onBox.querySelector("input");
      on.addEventListener("change", function () { call({ on: on.checked }, on.checked ? t("staff.reg.turnedOn") : t("staff.reg.turnedOff")); });
      box.appendChild(onBox);
      if (reg.on && reg.code) {
        var link = regLink(reg.code);
        var linkBox = h("input", { type: "text", id: "reg-link", class: "exam-input", readonly: true, value: link, "aria-label": t("staff.reg.link") });
        box.appendChild(field(t("staff.reg.link"), linkBox));
        var until = input({ id: "reg-until", type: "datetime-local", value: localDT(reg.until) || null });
        var saveUntil = btn(t("staff.reg.saveUntil"), { id: "reg-until-save" }, "btn-outline");
        saveUntil.addEventListener("click", function () {
          call({ until: until.value ? new Date(until.value).getTime() : null }, t("staff.reg.untilSaved"));
        });
        box.appendChild(h("div", { class: "staff-row staff-row-end" }, [field(t("staff.reg.until"), until, t("staff.reg.untilHint")), saveUntil]));
        box.appendChild(h("div", { class: "staff-row" }, [
          btn(t("staff.reg.copy"), { id: "reg-copy", onclick: function () { UI.copy(link, linkBox); App.toast(t("staff.reg.copied")); } }, "btn-primary"),
          btn(t("staff.reg.renew"), { id: "reg-renew", onclick: function () {
            App.confirm({ title: t("staff.reg.renewTitle"), text: t("staff.reg.renewText"), ok: t("staff.reg.renewOk"), danger: true })
              .then(function (ok) { if (ok) call({ renew: true }, t("staff.reg.renewed")); });
          } }, "btn-outline")]));
      }
      box.appendChild(msg);
    }
    draw();
    return box;
  }
  /* Retention: after this day the daily job removes names, emails, orgs, codes and typed answers (scores stay). */
  function keepCard(c) {
    var msg = slot();
    if (c.state === "archived") return h("div", { id: "course-keep", class: "notice" }, [h("p", { text: t("staff.keep.archived", { date: fmtDay(c.deleteAfter) }) })]);
    var today = dayKey(0), soon = dayKey(7);
    var date = input({ id: "course-deleteAfter", type: "date", value: c.deleteAfter || "", min: c.endDate && c.endDate > today ? c.endDate : today });
    var save = btn(t("staff.keep.save"), { id: "course-deleteAfter-save" }, "btn-outline");
    function go() {
      busy(save, true); clear(msg);
      Api.call("saveCourse", { course: { id: c.id, nameTh: c.nameTh, nameEn: c.nameEn, organiser: c.organiser, startDate: c.startDate, endDate: c.endDate, deleteAfter: date.value } })
        .then(function (r) { busy(save, false); c.deleteAfter = r.deleteAfter; date.value = r.deleteAfter; App.toast(t("staff.keep.saved", { date: fmtDay(r.deleteAfter) })); },
          function (e) { busy(save, false); fail(msg, e); });
    }
    save.addEventListener("click", function () {
      clear(msg);
      var v = date.value;
      /* data goes the night after this day: a date within a week (and not before today — the server refuses that) asks first */
      if (v && v !== c.deleteAfter && v >= today && v <= soon) {
        return App.confirm({ title: t("staff.keep.soonTitle"), text: t("staff.keep.soonText", { date: fmtDay(v) }), ok: t("staff.keep.soonOk"), danger: true })
          .then(function (ok) { if (ok) go(); });
      }
      go();
    });
    return h("div", { id: "course-keep", class: "card staff-form" }, [
      h("h3", { text: t("staff.keep.title") }),
      h("p", { class: "hint", text: t("staff.keep.text") }),
      h("div", { class: "staff-row staff-row-end" }, [field(t("staff.keep.label"), date), save]), msg
    ]);
  }
  function examCard(e, msg, c) {
    var copyBox = h("div", { class: "staff-copy" });
    var copyBtn = btn(t("staff.copy"), { "data-copy": e.id, "aria-expanded": "false", onclick: function () {
      var old = document.getElementById("copy-kind");
      if (old) { var box = old.closest(".staff-copy"); clear(box); }
      if (copyBtn.getAttribute("aria-expanded") === "true") { copyBtn.setAttribute("aria-expanded", "false"); return; }
      document.querySelectorAll("[data-copy]").forEach(function (b) { b.setAttribute("aria-expanded", "false"); });
      copyBtn.setAttribute("aria-expanded", "true");
      var kind = kindSelect("copy-kind", e.kind === "pre" ? "post" : e.kind);
      var go = btn(t("staff.copyGo"), { id: "copy-go", onclick: function () {
        busy(go, true);
        Api.call("copyExam", { id: e.id, kind: kind.value }, BIG).then(function (full) {
          S.edits[full.exam.id] = editOf(full);
          nav("exam/" + full.exam.id);
        }, function (err) { busy(go, false); fail(msg, err); });
      } });
      copyBox.appendChild(h("p", { class: "hint", text: t("staff.copyHint") }));
      copyBox.appendChild(h("div", { class: "staff-row staff-row-end" }, [field(t("staff.copyKind"), kind), go]));
    } }, "btn-outline btn-sm");
    return h("div", { class: "card staff-exam-card" }, [
      h("div", { class: "exam-card-meta" }, [chip(kindText(e.kind)), chip(stateText(e.state), "exam-st exam-st-" + e.state)]),
      h("h3", { class: "exam-card-title", text: nm(e, "title") }),
      h("p", { class: "exam-meta", text: t("staff.examCounts", { q: e.counts.questions, s: e.counts.submitted, n: e.counts.started }) }),
      examBar(e, c),
      h("div", { class: "exam-actions" }, [h("a", { class: "btn btn-primary btn-sm", href: "#staff/exam/" + e.id, text: t(e.state === "draft" ? "staff.openEdit" : "staff.openView") }), copyBtn]),
      h("nav", { class: "exam-card-go", "aria-label": t("staff.goLabel", { name: nm(e, "title") || t("staff.untitled") }) }, ["people"].concat(e.state === "draft" ? [] : ["live", "report"]).map(function (k) {
        return h("a", { class: "btn-link", href: "#staff/exam/" + e.id + "/" + k, text: t("staff.tab." + k) });
      })),
      copyBox
    ]);
  }
  /* how many have sent the paper, out of the course's examinees (or of those who started, when the count is not known) */
  function examBar(e, c) {
    var of = c && typeof c.candidates === "number" ? c.candidates : e.counts.started;
    if (!of || e.state === "draft") return null;
    var pct = Math.min(100, Math.round(100 * e.counts.submitted / of));
    var bar = h("span", { class: "staff-sub-bar-fill" }); bar.style.width = pct + "%";
    return h("div", { class: "staff-sub-bar", role: "img", "aria-label": t("staff.barLabel", { s: e.counts.submitted, n: of }) }, [bar]);
  }
  function openOf(c) { return (c.exams || []).filter(function (e) { return e.state === "open"; }).length; }
  function kindSelect(id, value) {
    var s = h("select", { id: id, class: "exam-input" }, ["pre", "post", "other"].map(function (k) { return h("option", { value: k, text: kindText(k) }); }));
    s.value = value || "pre";
    return s;
  }
  function newExamForm(courseId) {
    var msg = slot();
    var kind = kindSelect("exam-new-kind", "pre");
    var th = input({ id: "exam-new-titleTh" }), en = input({ id: "exam-new-titleEn", lang: "en" });
    var save = h("button", { type: "submit", id: "exam-new-save", class: "btn btn-primary", text: t("staff.createExam") });
    return h("form", { class: "card staff-form", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      busy(save, true);
      Api.call("saveExam", { exam: { courseId: courseId, kind: kind.value, titleTh: th.value, titleEn: en.value, minutes: 30, passRule: { type: "none" }, showScore: true },
        sections: [], questions: [] }).then(function (full) {
        S.edits[full.exam.id] = editOf(full);
        nav("exam/" + full.exam.id);
      }, function (e) { busy(save, false); fail(msg, e); });
    } }, [h("h3", { text: t("staff.newExam") }), field(t("staff.kind"), kind), field(t("staff.titleTh"), th), field(t("staff.titleEn"), en), msg, save]);
  }

  /* ---------- exam: model ---------- */
  function opt(id) { return { id: id, th: "", en: "", image: "" }; }
  function qModel(q) {
    var m = clone(q);
    m.uid = ++uid;
    m.media = m.media || {};
    m.media.image = m.media.image || "";
    m.media.video = m.media.video ? "youtu.be/" + m.media.video : "";
    if (m.type === "truefalse" || !Array.isArray(m.options)) m.options = m.type === "truefalse" ? [] : (m.options || []);
    m.options.forEach(function (o) { o.image = o.image || ""; });
    if (m.type === "number") m.key = { value: m.key && m.key.value !== undefined ? String(m.key.value) : "", tol: m.key && m.key.tol ? String(m.key.tol) : "0" };
    if (m.type === "short" && !Array.isArray(m.key)) m.key = [];
    if (m.type === "multi" && !Array.isArray(m.key)) m.key = [];
    m.points = String(m.points);
    return m;
  }
  function newQ() { return qModel({ type: "choice", textTh: "", textEn: "", media: {}, options: [opt("a"), opt("b")], key: null, points: 1, guide: "", explainTh: "", explainEn: "" }); }
  function editOf(full) {
    var secs = full.sections.length ? full.sections : [{ id: "main", titleTh: "", titleEn: "" }];
    var model = { exam: clone(full.exam), sections: secs.map(function (s) {
      return { id: s.id, titleTh: s.titleTh || "", titleEn: s.titleEn || "", introTh: s.introTh || "", introEn: s.introEn || "",
        qs: full.questions.filter(function (q) { return q.sectionId === s.id; }).map(qModel) };
    }) };
    full.questions.forEach(function (q) { if (!secs.some(function (s) { return s.id === q.sectionId; })) model.sections[0].qs.push(qModel(q)); });
    return { id: full.exam.id, full: full, model: model, dirty: false };
  }
  function flat(m) { var out = []; m.sections.forEach(function (s) { s.qs.forEach(function (q) { out.push({ q: q, s: s }); }); }); return out; }
  function numberOf(m, q) { var n = 0, found = 0; flat(m).forEach(function (x) { n++; if (x.q === q) found = n; }); return found; }
  function keyOut(q) {
    if (q.type === "number") return { value: q.key.value, tol: q.key.tol === "" ? 0 : q.key.tol };
    return q.key;
  }
  function qOut(q, secId) {
    var o = { id: q.id, sectionId: secId, type: q.type, textTh: q.textTh, textEn: q.textEn, media: { image: q.media.image, video: ytId(q.media.video) || q.media.video },
      points: Number(q.points), key: keyOut(q), guide: q.guide || "", explainTh: q.explainTh || "", explainEn: q.explainEn || "" };
    if (q.type === "choice" || q.type === "multi") o.options = q.options.map(function (x) { return { id: x.id, th: x.th, en: x.en, image: x.image }; });
    return o;
  }
  function examOut(m) {
    var e = m.exam;
    return { exam: { id: e.id, courseId: e.courseId, kind: e.kind, titleTh: e.titleTh, titleEn: e.titleEn, introTh: e.introTh, introEn: e.introEn, minutes: e.minutes,
      closeAt: e.closeAt || "", passRule: e.passRule, showScore: e.showScore, showAnswers: e.showAnswers, shuffleQuestions: e.shuffleQuestions, shuffleOptions: e.shuffleOptions },
      sections: m.sections.map(function (s, i) { return { id: s.id, order: i + 1, titleTh: s.titleTh, titleEn: s.titleEn, introTh: s.introTh, introEn: s.introEn }; }),
      questions: flat(m).map(function (x) { return qOut(x.q, x.s.id); }) };
  }
  /* what the server would accept as 0 although nothing was typed */
  function localCheck(m) {
    var bad = null;
    flat(m).forEach(function (x, i) { if (!bad && x.q.type === "number" && String(x.q.key.value).trim() === "") bad = { code: "bad_question", detail: { n: i + 1, why: "key" } }; });
    return bad;
  }
  function setType(q, type) {
    var old = q.type;
    q.type = type;
    if (type === "choice" || type === "multi") {
      if (old === "truefalse" || !q.options || q.options.length < 2) q.options = [opt("a"), opt("b")];
      if (type === "choice") q.key = Array.isArray(q.key) ? (q.key[0] || null) : (old === "choice" ? q.key : null);
      else q.key = Array.isArray(q.key) ? q.key : (old === "choice" && q.key ? [q.key] : []);
    } else {
      q.options = [];
      q.key = type === "number" ? { value: "", tol: "0" } : type === "short" ? [] : null;
    }
  }

  /* ---------- exam view ---------- */
  function examView(param) {
    var parts = String(param).split("/"), id = parts[0], tab = parts[1] || "edit";
    var body = frame();
    var ed = S.edits[id];
    var show = function () { renderExam(body, id, tab); done("exam", param); };
    if (ed && ed.dirty) return show();
    loading(body);
    var msg = slot();
    Api.call("exam", { id: id }).then(fresh(function (full) { S.edits[id] = editOf(full); show(); }),
      fresh(function (e) { clear(body); body.appendChild(h("a", { class: "btn-link staff-back", href: "#staff", text: t("staff.backCourses") })); body.appendChild(msg); fail(msg, e); done("exam", param); }));
  }
  function renderExam(body, id, tab) {
    clear(body);
    var ed = S.edits[id], e = ed.model.exam;
    body.appendChild(h("div", { class: "staff-exam-head" }, [
      h("a", { class: "btn-link staff-back", href: "#staff/course/" + e.courseId, text: t("staff.backCourse") }),
      h("h2", { text: nm(e, "title") || t("staff.untitled") }),
      h("div", { class: "exam-card-meta" }, [chip(kindText(e.kind)), chip(stateText(e.state), "exam-st exam-st-" + e.state)])
    ]));
    var list = [{ id: "edit", label: t("staff.tab.edit") }, { id: "settings", label: t("staff.tab.settings") }].concat(extraTabs.map(function (x) { return { id: x.id, label: t(x.label) }; }));
    list.forEach(function (x) { x.href = "#staff/exam/" + id + (x.id === "edit" ? "" : "/" + x.id); });
    if (!list.some(function (x) { return x.id === tab; })) tab = "edit";
    body.appendChild(tabs(list, tab));
    var box = h("div", { class: "staff-tab-body" });
    body.appendChild(box);
    if (tab === "settings") return settingsTab(box, ed);
    var extra = extraTabs.filter(function (x) { return x.id === tab; })[0];
    if (extra) return extra.render(box, ed.full);
    if (e.state === "draft") editor(box, ed); else keysEditor(box, ed);
  }
  function setDirty(ed, on) {
    ed.dirty = on;
    var n = document.getElementById("staff-dirty");
    if (n) n.hidden = !on;
  }
  function saveBar(ed, buttons, msg) {
    return h("div", { class: "staff-savebar" }, [
      h("p", { id: "staff-dirty", class: "staff-dirty", hidden: !ed.dirty, text: t("staff.unsaved") }), msg,
      h("div", { class: "exam-actions" }, buttons)
    ]);
  }

  /* draft: everything can change */
  /* Paste from Excel / Google Sheets (js/exam-import.js) → preview with errors per row → append to the editor (saved with Save). */
  function keyText(q) {
    if (q.type === "choice") return q.key.toUpperCase();
    if (q.type === "multi") return q.key.map(function (k) { return k.toUpperCase(); }).join(", ");
    if (q.type === "truefalse") return q.key === "t" ? t("staff.imp.true") : t("staff.imp.false");
    if (q.type === "number") return q.key.value + (q.key.tol ? " ± " + q.key.tol : "");
    if (q.type === "short") return q.key.join(" | ");
    return "—";
  }
  function importBox(m, added) {
    var wrap = h("div", { class: "staff-import" });
    var toggle = btn(t("staff.imp.open"), { id: "import-open", "aria-expanded": "false", "aria-controls": "import-box" }, "btn-outline");
    var paste = h("textarea", { id: "import-paste", class: "exam-input staff-area", rows: "6", spellcheck: "false" });
    var result = h("div", { id: "import-result", "aria-live": "polite" });
    var parsed = null;
    var check = btn(t("staff.imp.check"), { id: "import-check" }, "btn-outline");
    var go = btn("", { id: "import-go", hidden: true });
    var file = h("input", { type: "file", id: "import-file", class: "staff-file",
      accept: ".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    var fileNote = h("p", { id: "import-file-note", class: "hint", "aria-live": "polite" });
    var template = h("a", { id: "import-template", class: "btn btn-outline btn-sm", href: "templates/questions-template.xlsx", download: "", text: t("staff.imp.template") });
    var panel = h("div", { id: "import-box", class: "card staff-form", hidden: true }, [
      h("h3", { text: t("staff.imp.title") }),
      h("p", { class: "hint", text: t("staff.imp.how") }),
      field(t("staff.imp.file"), file, t("staff.imp.fileHint")),
      h("div", { class: "staff-row-end" }, [template]),
      fileNote,
      field(t("staff.imp.paste"), paste),
      h("div", { class: "staff-row-end" }, [check]), result, h("div", { class: "staff-row-end" }, [go])]);
    /* or a file: .xlsx (first sheet) or .csv → the paste box as Excel would copy it (row numbers kept) → check */
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      fileNote.textContent = "";
      if (!f) return;
      var isCsv = /\.csv$/i.test(f.name) || /csv/.test(f.type);
      var read = window.XlsxRead ? (isCsv ? f.text().then(XlsxRead.csv) : f.arrayBuffer().then(XlsxRead.rows)) : Promise.reject({ code: "bad_file" });
      read.then(function (table) {
        file.value = "";
        /* Excel leaves out empty cells at the end of a row: pad to the header's width so a short row is not "wrong columns" */
        var w = Math.max(4, table.length ? table[0].length : 0);
        table.forEach(function (r) { while (r.length < w) r.push(""); });
        paste.value = XlsxRead.tsv(table);
        parsed = null; go.hidden = true; clear(result);
        fileNote.textContent = t("staff.imp.fileRead", { file: f.name });
        check.click();
      }, function () {
        file.value = ""; parsed = null; go.hidden = true; clear(result);
        showError(result, { code: "bad_file_q" });
      });
    });
    toggle.addEventListener("click", function () {
      var on = panel.hidden;
      panel.hidden = !on; toggle.setAttribute("aria-expanded", on ? "true" : "false");
      if (on) paste.focus();
    });
    paste.addEventListener("input", function () { parsed = null; go.hidden = true; clear(result); fileNote.textContent = ""; });
    check.addEventListener("click", function () {
      clear(result);
      parsed = window.ExamImport.parse(paste.value);
      var items = parsed.items, errs = parsed.errors;
      if (!items.length && !errs.length) { result.appendChild(h("p", { class: "notice", text: t("staff.imp.empty") })); go.hidden = true; return; }
      if (errs.length) {
        result.appendChild(h("div", { class: "notice notice-warn", role: "alert" }, [h("p", { text: t("staff.imp.hasErrors", { n: errs.length }) }),
          h("ul", { id: "import-errors", class: "staff-import-errors" }, errs.map(function (e) {
            return h("li", { text: t("staff.imp.row", { row: e.row }) + " " + t("staff.imp.why." + e.why) });
          }))]));
      }
      if (items.length) {
        result.appendChild(h("p", { class: "exam-meta", text: t("staff.imp.ready", { n: items.length }) }));
        result.appendChild(h("div", { class: "report-people" }, [table([t("staff.imp.colRow"), t("staff.imp.colSection"), t("staff.rep.type"), t("staff.rep.text"), t("staff.imp.colAnswer"), t("staff.rep.score")],
          items.map(function (it) { return [it.row, it.section || "—", t("staff.type." + it.q.type), it.q.textTh || it.q.textEn, keyText(it.q), it.q.points]; }))]));
      }
      go.hidden = !!errs.length || !items.length;
      go.textContent = t("staff.imp.go", { n: items.length });
    });
    go.addEventListener("click", function () {
      if (!parsed || parsed.errors.length) return;
      var byName = function (name) {
        return m.sections.filter(function (s) { return name && (String(s.titleTh).trim() === name || String(s.titleEn).trim() === name); })[0];
      };
      parsed.items.forEach(function (it) {
        var sec = it.section ? byName(it.section) : m.sections[m.sections.length - 1];
        if (!sec) { sec = { id: "n" + (++uid), titleTh: it.section, titleEn: "", introTh: "", introEn: "", qs: [] }; m.sections.push(sec); }
        var q = qModel(it.q);
        q.media.video = it.q.media.video || "";
        sec.qs.push(q);
      });
      var n = parsed.items.length;
      parsed = null; paste.value = ""; clear(result); go.hidden = true;
      panel.hidden = true; toggle.setAttribute("aria-expanded", "false");
      added(n);
    });
    wrap.appendChild(toggle); wrap.appendChild(panel);
    return wrap;
  }
  function editor(outer, ed) {
    var m = ed.model, e = m.exam;
    /* PC (roadmap item 9): question list | edit cards | live preview of the question being edited (preview ≥1440px; CSS hides both below 1024) */
    var box = h("div", { class: "ed-main" });
    var listBox = h("nav", { id: "ed-list", class: "card ed-list", "aria-label": t("staff.ed.list") });
    var livePaper = h("div", { id: "ed-live-paper" });
    var live = h("aside", { id: "ed-live", class: "card ed-live", "aria-label": t("staff.ed.live") }, [h("h3", { text: t("staff.ed.live") }), h("p", { class: "hint", text: t("staff.ed.liveHint") }), livePaper]);
    outer.appendChild(h("div", { class: "ed-grid" }, [listBox, box, live]));
    var cur = null, timer = null;
    var findQ = function (uid) { return flat(m).filter(function (x) { return x.q.uid === uid; })[0]; };
    var drawList = function () {
      clear(listBox);
      listBox.appendChild(h("h3", { text: t("staff.ed.list") }));
      if (!flat(m).length) { listBox.appendChild(h("p", { class: "hint", text: t("staff.ed.none") })); return; }
      m.sections.forEach(function (s, si) {
        var title = (App.lang() === "en" ? s.titleEn || s.titleTh : s.titleTh || s.titleEn) || "";
        listBox.appendChild(h("p", { class: "ed-list-sec", text: t("staff.section", { n: si + 1 }) + (title ? " · " + title : "") + " (" + s.qs.length + ")" }));
        listBox.appendChild(h("ul", { class: "ed-list-qs" }, s.qs.map(function (q) {
          var text = (App.lang() === "en" ? q.textEn || q.textTh : q.textTh || q.textEn) || t("staff.ed.empty");
          return h("li", null, [h("button", { type: "button", class: "ed-list-q", "data-q": q.uid, "aria-current": q.uid === cur ? "true" : null, onclick: function () { setCur(q.uid, true); } }, [
            h("span", { class: "ed-list-n", text: String(numberOf(m, q)) }), h("span", { class: "ed-list-tx", text: text }),
            h("span", { class: "ed-list-ty", text: t("staff.type." + q.type) })])]);
        })));
      });
    };
    var drawLive = function () {
      if (!live.offsetWidth) return; /* hidden below 1440 px: skip the work (and YouTube frames) */
      clear(livePaper);
      var x = cur && findQ(cur);
      if (!x) { livePaper.appendChild(h("p", { class: "hint", text: t("staff.ed.none") })); return; }
      var p = paperOf(m), id = "p" + cur, one = null;
      p.sections.forEach(function (sec) { sec.questions.forEach(function (q) { if (q.id === id) one = { titleTh: sec.titleTh, titleEn: sec.titleEn, introTh: "", introEn: "", questions: [q] }; }); });
      window.Exam.renderPaper({ start: numberOf(m, x.q), sections: [one] }, livePaper);
    };
    var mark = function () {
      [].forEach.call(box.querySelectorAll(".staff-q"), function (c) { c.classList.toggle("is-cur", c.getAttribute("data-uid") === String(cur)); });
      [].forEach.call(listBox.querySelectorAll("[data-q]"), function (b) { if (b.getAttribute("data-q") === String(cur)) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
    };
    var setCur = function (uid, jump) {
      cur = uid; mark(); drawLive();
      if (jump) { var c = box.querySelector('.staff-q[data-uid="' + uid + '"]'); if (c) c.scrollIntoView({ block: "start", behavior: "smooth" }); }
    };
    var sync = function () {
      if (!cur || !findQ(cur)) cur = flat(m).length ? flat(m)[0].q.uid : null;
      drawList(); mark(); drawLive();
    };
    box.addEventListener("focusin", function (ev) {
      var c = ev.target.closest && ev.target.closest(".staff-q");
      if (c && Number(c.getAttribute("data-uid")) !== cur) setCur(Number(c.getAttribute("data-uid")), false);
    });
    var later = function () { clearTimeout(timer); timer = setTimeout(function () { drawList(); mark(); drawLive(); }, 300); };
    box.addEventListener("input", later); box.addEventListener("change", later);
    if (window.matchMedia) { var mq = window.matchMedia("(min-width: 1440px)"); var onMq = function () { drawLive(); }; if (mq.addEventListener) mq.addEventListener("change", onMq); }
    var dirty = function () { setDirty(ed, true); };
    var bind = function (obj, key, el) { el.value = obj[key] || ""; el.addEventListener("input", function () { obj[key] = el.value; dirty(); }); return el; };
    box.appendChild(h("div", { class: "card staff-form" }, [h("h3", { text: t("staff.examInfo") }),
      field(t("staff.titleTh"), bind(e, "titleTh", input({ id: "ed-titleTh" }))), field(t("staff.titleEn"), bind(e, "titleEn", input({ id: "ed-titleEn", lang: "en" }))),
      field(t("staff.introTh"), bind(e, "introTh", area({ id: "ed-introTh" }))), field(t("staff.introEn"), bind(e, "introEn", area({ id: "ed-introEn", lang: "en" })))]));
    var secBox = h("div", { class: "staff-sections" });
    box.appendChild(secBox);
    var redraw = function () { clear(secBox); m.sections.forEach(function (s, si) { secBox.appendChild(sectionEl(s, si)); }); sync(); };
    var sectionEl = function (s, si) {
      var acts = h("div", { class: "staff-q-acts" }, [
        si > 0 ? btn(t("staff.up"), { "data-act": "upS", "aria-label": t("staff.upSection", { n: si + 1 }), onclick: function () { m.sections.splice(si - 1, 0, m.sections.splice(si, 1)[0]); dirty(); redraw(); } }, "btn-outline btn-sm") : null,
        si < m.sections.length - 1 ? btn(t("staff.down"), { "data-act": "downS", "aria-label": t("staff.downSection", { n: si + 1 }), onclick: function () { m.sections.splice(si + 1, 0, m.sections.splice(si, 1)[0]); dirty(); redraw(); } }, "btn-outline btn-sm") : null,
        m.sections.length > 1 ? btn(t("staff.remove"), { "data-act": "removeS", "aria-label": t("staff.removeSection", { n: si + 1 }), onclick: function () {
          var go = function () { m.sections.splice(si, 1); dirty(); redraw(); };
          if (!s.qs.length) return go();
          App.confirm({ title: t("staff.removeSection", { n: si + 1 }), text: t("staff.removeSectionText", { n: s.qs.length }), ok: t("staff.remove"), danger: true }).then(function (ok) { if (ok) go(); });
        } }, "btn-outline btn-sm btn-danger") : null
      ]);
      var el = h("section", { class: "card staff-section", "aria-label": t("staff.section", { n: si + 1 }) }, [
        h("div", { class: "staff-q-head" }, [h("h3", { class: "staff-q-num", text: t("staff.section", { n: si + 1 }) }), acts]),
        h("div", { class: "staff-pair" }, [field(t("staff.secTitleTh"), bind(s, "titleTh", input({ "data-f": "titleTh" }))), field(t("staff.secTitleEn"), bind(s, "titleEn", input({ "data-f": "titleEn", lang: "en" })))]),
        h("div", { class: "staff-pair" }, [field(t("staff.introTh"), bind(s, "introTh", area({ "data-f": "introTh" }))), field(t("staff.introEn"), bind(s, "introEn", area({ "data-f": "introEn", lang: "en" })))])
      ]);
      s.qs.forEach(function (q, qi) { el.appendChild(qCard(s, q, qi)); });
      el.appendChild(btn(t("staff.addQ"), { "data-act": "addQ", onclick: function () { s.qs.push(newQ()); dirty(); redraw(); var cs = secBox.querySelectorAll(".staff-section")[si].querySelectorAll(".staff-q"); var last = cs[cs.length - 1]; if (last) last.querySelector("[data-f=textTh]").focus(); } }, "btn-outline"));
      return el;
    };
    var qCard = function (s, q, qi) {
      var card = h("div", { class: "staff-q", "data-uid": q.uid });
      fillCard(card, s, q, qi);
      return card;
    };
    var fillCard = function (card, s, q, qi) {
      clear(card);
      var n = numberOf(m, q);
      var redrawCard = function () { fillCard(card, s, q, qi); };
      var type = h("select", { "data-f": "type", class: "exam-input staff-type", "aria-label": t("staff.typeOf", { n: n }) },
        TYPES.map(function (x) { return h("option", { value: x, text: t("staff.type." + x) }); }));
      type.value = q.type;
      type.addEventListener("change", function () { setType(q, type.value); dirty(); redrawCard(); });
      var pts = input({ "data-f": "points", type: "number", min: "0.5", step: "0.5", inputmode: "decimal", class: "exam-input staff-points" });
      pts.value = q.points;
      pts.addEventListener("input", function () { q.points = pts.value; dirty(); });
      card.appendChild(h("div", { class: "staff-q-head" }, [
        h("h4", { class: "staff-q-num", text: t("staff.qn", { n: n }) }),
        h("div", { class: "staff-q-acts" }, [
          qi > 0 ? btn(t("staff.up"), { "data-act": "upQ", "aria-label": t("staff.upQ", { n: n }), onclick: function () { s.qs.splice(qi - 1, 0, s.qs.splice(qi, 1)[0]); dirty(); redraw(); } }, "btn-outline btn-sm") : null,
          qi < s.qs.length - 1 ? btn(t("staff.down"), { "data-act": "downQ", "aria-label": t("staff.downQ", { n: n }), onclick: function () { s.qs.splice(qi + 1, 0, s.qs.splice(qi, 1)[0]); dirty(); redraw(); } }, "btn-outline btn-sm") : null,
          btn(t("staff.remove"), { "data-act": "removeQ", "aria-label": t("staff.removeQ", { n: n }), onclick: function () {
            App.confirm({ title: t("staff.removeQ", { n: n }), text: t("staff.removeQText"), ok: t("staff.remove"), danger: true }).then(function (ok) { if (ok) { s.qs.splice(qi, 1); dirty(); redraw(); } });
          } }, "btn-outline btn-sm btn-danger")
        ])
      ]));
      card.appendChild(h("div", { class: "staff-row" }, [field(t("staff.type"), type), field(t("staff.points"), pts)]));
      card.appendChild(h("div", { class: "staff-pair" }, [field(t("staff.textTh"), bind(q, "textTh", area({ "data-f": "textTh", rows: "3" }))),
        field(t("staff.textEn"), bind(q, "textEn", area({ "data-f": "textEn", rows: "3", lang: "en" })))]));
      card.appendChild(mediaEditor(q, n, dirty, redrawCard));
      card.appendChild(keyEditor(q, n, true, dirty, redrawCard));
      var more = h("details", { class: "staff-more" }, [h("summary", { text: t("staff.explain") }),
        h("div", { class: "staff-pair" }, [field(t("staff.explainTh"), bind(q, "explainTh", area({ "data-f": "explainTh" }))), field(t("staff.explainEn"), bind(q, "explainEn", area({ "data-f": "explainEn", lang: "en" })))])]);
      if (q.explainTh || q.explainEn) more.open = true;
      card.appendChild(more);
    };
    redraw();
    box.appendChild(btn(t("staff.addSection"), { id: "ed-add-section", onclick: function () {
      m.sections.push({ id: "n" + (++uid), titleTh: "", titleEn: "", introTh: "", introEn: "", qs: [] }); dirty(); redraw();
    } }, "btn-outline"));
    box.appendChild(importBox(m, function (n) { dirty(); redraw(); App.toast(t("staff.imp.added", { n: n })); }));
    var msg = slot();
    var save = btn(t("staff.save"), { id: "ed-save" });
    var prev = btn(t("staff.preview"), { id: "ed-preview", "aria-expanded": "false" }, "btn-outline");
    var pbox = h("div", { id: "staff-preview", class: "staff-preview", hidden: true });
    save.addEventListener("click", function () {
      clear(msg);
      var bad = localCheck(m);
      if (bad) return showError(msg, bad);
      busy(save, true);
      slow(Api.call("saveExam", examOut(m), BIG), t("staff.reg.saving"), flat(m).length > 30 ? t("staff.savingMany", { n: flat(m).length }) : null).then(function (full) {
        S.edits[ed.id] = editOf(full);
        App.toast(t("staff.saved"));
        renderExam(outer.parentNode, ed.id, "edit");
      }, function (err) { busy(save, false); fail(msg, err); });
    });
    prev.addEventListener("click", function () {
      if (!pbox.hidden) { pbox.hidden = true; prev.setAttribute("aria-expanded", "false"); prev.textContent = t("staff.preview"); return; }
      window.Exam.renderPaper(paperOf(m), pbox);
      pbox.hidden = false; prev.setAttribute("aria-expanded", "true"); prev.textContent = t("staff.hidePreview");
      pbox.scrollIntoView({ block: "start" });
    });
    box.appendChild(saveBar(ed, [save, prev], msg));
    box.appendChild(pbox);
  }
  function paperOf(m) {
    return { sections: m.sections.map(function (s) {
      return { titleTh: s.titleTh, titleEn: s.titleEn, introTh: s.introTh, introEn: s.introEn, questions: s.qs.map(function (q) {
        return { id: "p" + q.uid, type: q.type, textTh: q.textTh, textEn: q.textEn, points: Number(q.points) || 0,
          media: { image: q.media.image || "", video: ytId(q.media.video) }, options: q.type === "truefalse" ? TF : q.options };
      }) };
    }) };
  }

  function mediaEditor(q, n, dirty, redrawCard) {
    var box = h("div", { class: "staff-media" });
    var status = h("p", { class: "staff-upload hint", "aria-live": "polite" });
    var link = input({ "data-f": "image", type: "url", inputmode: "url", value: q.media.image || null });
    link.addEventListener("change", function () { q.media.image = link.value.trim(); dirty(); redrawCard(); });
    var file = h("input", { type: "file", "data-f": "imageFile", class: "sr-only", accept: "image/jpeg,image/png,image/webp" });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      if (!f) return;
      clear(status);
      if (["image/jpeg", "image/png", "image/webp"].indexOf(f.type) < 0) return showError(status, { code: "bad_type" });
      if (f.size > 5 * 1024 * 1024) return showError(status, { code: "too_big" });
      status.textContent = t("staff.uploading");
      var rd = new FileReader();
      rd.onload = function () {
        var b64 = String(rd.result).split(",")[1] || "";
        Api.call("uploadImage", { type: f.type, name: f.name, base64: b64 }).then(function (r) {
          q.media.image = r.url; dirty(); redrawCard();
        }, function (e) { fail(status, e); });
      };
      rd.onerror = function () { showError(status, { code: "bad_type" }); };
      rd.readAsDataURL(f);
    });
    var pic = [field(t("staff.imageLink"), link, t("staff.imageHint")),
      h("div", { class: "exam-actions staff-media-acts" }, [h("label", { class: "btn btn-outline btn-sm staff-file" }, [h("span", { text: t("staff.upload") }), file]),
        q.media.image ? btn(t("staff.removeImage"), { "data-act": "removeImage", onclick: function () { q.media.image = ""; dirty(); redrawCard(); } }, "btn-outline btn-sm btn-danger") : null]),
      status];
    if (q.media.image) pic.push(h("div", { class: "staff-media-img" }, [h("img", { src: q.media.image, alt: t("exam.imgAlt", { n: n }), loading: "lazy" })]));
    box.appendChild(h("div", { class: "staff-media-part" }, pic));
    var vid = input({ "data-f": "video", type: "url", inputmode: "url", value: q.media.video || null });
    var prev = h("div", { class: "staff-video" });
    var showVid = function () {
      clear(prev);
      var id = ytId(vid.value);
      prev.hidden = !id;
      if (id) prev.appendChild(h("iframe", { src: "https://www.youtube-nocookie.com/embed/" + id + "?rel=0", title: t("exam.video", { n: n }), allow: "fullscreen", allowfullscreen: true, loading: "lazy", referrerpolicy: "strict-origin-when-cross-origin" }));
    };
    var badNote = h("p", { class: "hint staff-vid-bad", hidden: true, text: t("staff.videoBad") });
    vid.addEventListener("input", function () { q.media.video = vid.value.trim(); dirty(); badNote.hidden = !vid.value.trim() || !!ytId(vid.value); showVid(); });
    box.appendChild(h("div", { class: "staff-media-part" }, [field(t("staff.videoLink"), vid, t("staff.videoHint")), badNote, prev]));
    showVid();
    return box;
  }

  /* the right answer for each type; edit = options can be changed (draft) */
  function keyEditor(q, n, edit, dirty, redrawCard) {
    var box = h("div", { class: "staff-key" });
    var name = "key-" + q.uid;
    if (q.type === "choice" || q.type === "multi" || q.type === "truefalse") {
      var multi = q.type === "multi", opts = q.type === "truefalse" ? TF : q.options;
      box.appendChild(h("p", { class: "staff-label", text: t(multi ? "staff.keyMulti" : "staff.keyOne") }));
      var list = h("div", { class: "staff-opts" });
      opts.forEach(function (o, i) {
        var checked = multi ? (q.key || []).indexOf(o.id) > -1 : q.key === o.id;
        var k = h("input", { type: multi ? "checkbox" : "radio", name: name, "data-f": "key", value: o.id, checked: checked,
          "aria-label": t("staff.keyIs", { o: o.id.toUpperCase() }) });
        k.addEventListener("change", function () {
          if (multi) q.key = [].map.call(list.querySelectorAll("[data-f=key]:checked"), function (x) { return x.value; });
          else q.key = k.value;
          dirty();
        });
        var row = [h("label", { class: "staff-keybox" }, [k, h("span", { class: "staff-letter", "aria-hidden": "true", text: o.id === "t" || o.id === "f" ? "" : o.id.toUpperCase() })])];
        if (q.type === "truefalse" || !edit) {
          row.push(h("span", { class: "staff-opt-text", text: [o.th, o.en].filter(Boolean).join(" / ") }));
          if (o.image) row.push(h("img", { class: "staff-opt-img", src: o.image, alt: t("exam.optAlt", { n: n, o: i + 1 }), loading: "lazy" }));
        } else {
          var th = input({ "data-f": "optTh", "aria-label": t("staff.optTh", { o: o.id.toUpperCase() }), value: o.th || null });
          var en = input({ "data-f": "optEn", lang: "en", "aria-label": t("staff.optEn", { o: o.id.toUpperCase() }), value: o.en || null });
          th.addEventListener("input", function () { o.th = th.value; dirty(); });
          en.addEventListener("input", function () { o.en = en.value; dirty(); });
          var img = input({ "data-f": "optImage", type: "url", inputmode: "url", value: o.image || null });
          img.addEventListener("input", function () { o.image = img.value.trim(); dirty(); });
          row.push(h("div", { class: "staff-opt-fields" }, [th, en,
            h("details", { class: "staff-more", open: o.image ? true : null }, [h("summary", { text: t("staff.optImage") }), field(t("staff.imageLink"), img)])]));
          if (q.options.length > 2) row.push(btn(t("staff.remove"), { "data-act": "removeOpt", "aria-label": t("staff.removeOpt", { o: o.id.toUpperCase() }), onclick: function () {
            q.options.splice(i, 1);
            if (multi) q.key = (q.key || []).filter(function (x) { return x !== o.id; }); else if (q.key === o.id) q.key = null;
            dirty(); redrawCard();
          } }, "btn-outline btn-sm btn-danger"));
        }
        list.appendChild(h("div", { class: "staff-opt" }, row));
      });
      box.appendChild(list);
      if (edit && q.type !== "truefalse" && q.options.length < 6) box.appendChild(btn(t("staff.addOpt"), { "data-act": "addOpt", onclick: function () {
        var used = q.options.map(function (x) { return x.id; });
        var id = LETTERS.split("").filter(function (l) { return used.indexOf(l) < 0; })[0];
        q.options.push(opt(id)); dirty(); redrawCard();
      } }, "btn-outline btn-sm"));
    } else if (q.type === "number") {
      var v = input({ "data-f": "keyValue", inputmode: "decimal", value: q.key.value || null });
      var tol = input({ "data-f": "keyTol", inputmode: "decimal", value: q.key.tol || null });
      v.addEventListener("input", function () { q.key.value = v.value.trim(); dirty(); });
      tol.addEventListener("input", function () { q.key.tol = tol.value.trim(); dirty(); });
      box.appendChild(h("div", { class: "staff-row" }, [field(t("staff.keyValue"), v), field(t("staff.keyTol"), tol, t("staff.keyTolHint"))]));
    } else if (q.type === "short") {
      var l = area({ "data-f": "keyList", rows: "3" }, (q.key || []).join("\n"));
      l.addEventListener("input", function () { q.key = l.value.split("\n").map(function (x) { return x.trim(); }).filter(Boolean); dirty(); });
      box.appendChild(field(t("staff.keyList"), l, t("staff.keyListHint")));
    } else {
      box.appendChild(h("p", { class: "hint", text: t("staff.writtenHint") }));
      if (edit) {
        var g = area({ "data-f": "guide", rows: "3" }, q.guide);
        g.addEventListener("input", function () { q.guide = g.value; dirty(); });
        box.appendChild(field(t("staff.guide"), g));
      } else if (q.guide) box.appendChild(h("p", { class: "staff-guide", text: t("staff.guideIs", { text: q.guide }) }));
    }
    return box;
  }

  /* open or closed: only keys and points change, and submitted attempts are scored again */
  function keysEditor(box, ed) {
    var m = ed.model;
    var dirty = function () { setDirty(ed, true); };
    box.appendChild(h("p", { class: "notice staff-locked", text: t("staff.locked") }));
    m.sections.forEach(function (s, si) {
      var sec = h("section", { class: "card staff-section", "aria-label": t("staff.section", { n: si + 1 }) },
        [h("h3", { class: "staff-q-num", text: nm(s, "title") || t("staff.section", { n: si + 1 }) })]);
      s.qs.forEach(function (q) {
        var n = numberOf(m, q), card = h("div", { class: "staff-q" });
        var pts = input({ "data-f": "points", type: "number", min: "0.5", step: "0.5", inputmode: "decimal", class: "exam-input staff-points", value: q.points });
        pts.addEventListener("input", function () { q.points = pts.value; dirty(); });
        card.appendChild(h("div", { class: "staff-q-head" }, [h("h4", { class: "staff-q-num", text: t("staff.qn", { n: n }) }), chip(t("staff.type." + q.type))]));
        if (q.textTh) card.appendChild(h("p", { class: "staff-q-text", text: q.textTh }));
        if (q.textEn) card.appendChild(h("p", { class: "staff-q-text staff-sub", lang: "en", text: q.textEn }));
        if (q.media.image) card.appendChild(h("div", { class: "staff-media-img" }, [h("img", { src: q.media.image, alt: t("exam.imgAlt", { n: n }), loading: "lazy" })]));
        card.appendChild(keyEditor(q, n, false, dirty, function () {}));
        card.appendChild(field(t("staff.points"), pts));
        sec.appendChild(card);
      });
      box.appendChild(sec);
    });
    var msg = slot();
    var save = btn(t("staff.saveKeys"), { id: "keys-save" });
    save.addEventListener("click", function () {
      clear(msg);
      var bad = localCheck(m);
      if (bad) return showError(msg, bad);
      App.confirm({ title: t("staff.saveKeys"), text: t("staff.rescoreText"), ok: t("staff.saveKeysOk") }).then(function (ok) {
        if (!ok) return;
        busy(save, true);
        Api.call("saveKeys", { examId: ed.id, questions: flat(m).map(function (x) { return { id: x.q.id, key: keyOut(x.q), points: Number(x.q.points) }; }) }, BIG)
          .then(function (r) {
            S.edits[ed.id] = editOf(r.exam);
            App.toast(t("staff.keysSaved", { n: r.rescored }));
            renderExam(box.parentNode, ed.id, "edit");
          }, function (e) { busy(save, false); fail(msg, e); });
      });
    });
    box.appendChild(saveBar(ed, [save], msg));
  }

  /* ---------- settings tab ---------- */
  function localDT(ms) {
    if (!ms) return "";
    var d = new Date(Number(ms)), p = function (x) { return (x < 10 ? "0" : "") + x; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  function settingsTab(box, ed) {
    var e = ed.model.exam;
    var msg = slot();
    var minutes = input({ id: "set-minutes", type: "number", min: "1", max: "600", inputmode: "numeric", value: String(e.minutes) });
    var closeAt = input({ id: "set-closeAt", type: "datetime-local", value: localDT(e.closeAt) || null });
    var rule = e.passRule || { type: "none" };
    var pType = h("select", { id: "set-passType", class: "exam-input" }, ["none", "percent", "score", "count"].map(function (x) { return h("option", { value: x, text: t("staff.pass." + x) }); }));
    pType.value = rule.type;
    if ((ed.full.sections || []).length > 1) pType.options[0].textContent = t("staff.pass.noneAll");
    var pValue = input({ id: "set-passValue", type: "number", min: "0", step: "any", inputmode: "decimal", value: rule.value !== undefined ? String(rule.value) : null });
    var valueField = field(t("staff.passValue"), pValue);
    var showValue = function () { valueField.hidden = pType.value === "none"; };
    pType.addEventListener("change", showValue); showValue();
    /* per-part rules (owner 2026-12-12): shown when the exam has two parts or more; every part with a rule must pass */
    var stored = ed.full.sections || [], secRules = (rule.sections && typeof rule.sections === "object") ? rule.sections : {};
    var parts = stored.length > 1 ? stored.map(function (sec, i) {
      var sq = (ed.full.questions || []).filter(function (q) { return q.sectionId === sec.id; });
      var max = sq.reduce(function (x, q) { return x + (Number(q.points) || 0); }, 0);
      var r0 = secRules[sec.id] || { type: "none" };
      var st = h("select", { id: "set-secType-" + i, class: "exam-input" }, ["none", "count", "percent", "score"].map(function (x) {
        return h("option", { value: x, text: t(x === "none" ? "staff.secPass.none" : "staff.pass." + x) }); }));
      st.value = r0.type;
      var sv = input({ id: "set-secValue-" + i, type: "number", min: "0", step: "any", inputmode: "decimal", value: r0.value !== undefined ? String(r0.value) : null });
      var vf = field(t("staff.passValue"), sv);
      var sync = function () { vf.hidden = st.value === "none"; };
      st.addEventListener("change", sync); sync();
      return { id: sec.id, type: st, value: sv, el: h("div", { class: "staff-sec-rule" }, [
        h("p", { class: "staff-sec-name", text: (nm(sec, "title") || t("staff.secN", { n: i + 1 })) + " · " + t("staff.secInfo", { n: sq.length, max: max }) }),
        h("div", { class: "staff-row" }, [field(t("staff.passType"), st), vf])]) };
    }) : [];
    /* certificate for this exam (owner 2026-12-17): none · whole exam · passed parts (needs 2+ parts, each with a pass mark) */
    var certMode = h("select", { id: "set-certMode", class: "exam-input" }, ["none", "whole", "parts"].map(function (x) {
      return h("option", { value: x, text: t("staff.certMode." + x), disabled: x === "parts" && stored.length < 2 ? true : null }); }));
    certMode.value = e.certMode || "none";
    var save = h("button", { type: "submit", id: "set-save", class: "btn btn-primary", text: t("staff.saveSettings") });
    box.appendChild(h("form", { class: "card staff-form", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      clear(msg);
      busy(save, true);
      var ca = closeAt.value ? new Date(closeAt.value).getTime() : "";
      var passRule = { type: pType.value, value: Number(pValue.value) }, secs = {};
      parts.forEach(function (x) { if (x.type.value !== "none") secs[x.id] = { type: x.type.value, value: Number(x.value.value) }; });
      if (Object.keys(secs).length) passRule.sections = secs;
      Api.call("examSettings", { id: ed.id, minutes: Number(minutes.value), closeAt: ca, passRule: passRule,
        showScore: box.querySelector("#set-showScore").checked, showAnswers: box.querySelector("#set-showAnswers").checked,
        shuffleQuestions: box.querySelector("#set-shuffleQuestions").checked, shuffleOptions: box.querySelector("#set-shuffleOptions").checked,
        certMode: certMode.value })
        .then(function (r) {
          busy(save, false);
          ed.full.exam = r.exam;
          ["minutes", "closeAt", "passRule", "showScore", "showAnswers", "shuffleQuestions", "shuffleOptions", "certMode", "updatedAt"].forEach(function (k) { e[k] = r.exam[k]; });
          App.toast(r.rescored ? t("staff.settingsSavedN", { n: r.rescored }) : t("staff.settingsSaved"));
        }, function (err) { busy(save, false); fail(msg, err); });
    } }, [h("h3", { text: t("staff.tab.settings") }),
      h("div", { class: "staff-row" }, [field(t("staff.minutes"), minutes), field(t("staff.closeAt"), closeAt, t("staff.closeAtHint"))]),
      h("div", { class: "staff-row" }, [field(t(parts.length ? "staff.passTypeAll" : "staff.passType"), pType), valueField]),
      parts.length ? h("fieldset", { id: "set-sec-rules", class: "staff-sec-rules" }, [h("legend", { text: t("staff.secPass") }),
        h("p", { class: "hint", text: t("staff.secPassHint") })].concat(parts.map(function (x) { return x.el; }))) : null,
      field(t("staff.certMode"), certMode, t("staff.certModeHint")),
      h("div", { class: "choice-list" }, [check("set-showScore", t("staff.showScore"), e.showScore), check("set-showAnswers", t("staff.showAnswers"), e.showAnswers),
        check("set-shuffleQuestions", t("staff.shuffleQuestions"), e.shuffleQuestions), check("set-shuffleOptions", t("staff.shuffleOptions"), e.shuffleOptions)]),
      e.kind === "pre" ? h("p", { class: "hint", text: t("staff.answersPreHint") }) : null,
      msg, save]));
    var next = e.state === "draft" ? "open" : e.state === "open" ? "closed" : "open";
    var smsg = slot();
    var stateBtn = btn(t("staff.state.to." + next + (e.state === "closed" ? "Again" : "")), { id: "set-state" }, next === "closed" ? "btn-outline btn-danger" : "btn-primary");
    stateBtn.addEventListener("click", function () {
      clear(smsg);
      if (ed.dirty) return showError(smsg, { code: "unsaved" });
      App.confirm({ title: stateBtn.textContent, text: t("staff.state.confirm." + next), ok: stateBtn.textContent, danger: next === "closed" }).then(function (ok) {
        if (!ok) return;
        busy(stateBtn, true);
        Api.call("setExamState", { id: ed.id, state: next }).then(function (ex) {
          ed.full.exam = ex;
          S.edits[ed.id] = editOf(ed.full);
          App.toast(t("staff.stateNow", { state: stateText(ex.state) }));
          renderExam(box.parentNode, ed.id, "settings");
        }, function (err) { busy(stateBtn, false); fail(smsg, err); });
      });
    });
    box.appendChild(h("div", { class: "card staff-form" }, [h("h3", { text: t("staff.stateTitle") }),
      h("p", { text: t("staff.stateIs", { state: stateText(e.state) }) }), h("p", { class: "hint", text: t("staff.state.hint." + e.state) }), smsg, stateBtn]));
    box.appendChild(sharedCard(box, ed));
  }
  /* plan ก.: one shared code for this exam; the code is shown only right after it is made */
  function sharedCard(box, ed) {
    var e = ed.model.exam, on = !!e.sharedOn, msg = slot();
    var card = h("div", { id: "shared-card", class: "card staff-form" }, [h("h3", { text: t("staff.shared.title") }),
      h("p", { class: "hint", text: t("staff.shared.hint") }),
      h("p", { id: "shared-state", text: on ? t("staff.shared.isOn") : t("staff.shared.isOff") })]);
    if (ed.newShared) card.appendChild(h("div", { class: "notice staff-shared-code", role: "status" }, [
      h("p", { text: t("staff.shared.code") }), h("p", { id: "shared-code", class: "exam-mycode-code", text: ed.newShared }),
      h("p", { class: "hint", text: t("staff.shared.once") })]));
    var call = function (b, p, text) {
      clear(msg);
      var go = function () {
        busy(b, true);
        Api.call("examSettings", Object.assign({ id: ed.id }, p)).then(function (r) {
          ed.full.exam = r.exam; e.sharedOn = r.exam.sharedOn; e.hasShared = r.exam.hasShared;
          ed.newShared = r.sharedCode || null;
          var parent = box.parentNode; renderExam(parent, ed.id, "settings");
          var c = document.getElementById("shared-card"); if (c) c.scrollIntoView({ block: "nearest" });
        }, function (err) { busy(b, false); fail(msg, err); });
      };
      if (!text) return go();
      App.confirm({ title: b.textContent, text: text, ok: b.textContent }).then(function (ok) { if (ok) go(); });
    };
    var row = h("div", { class: "staff-row-end" });
    if (!on) {
      var onB = btn(t("staff.shared.turnOn"), { id: "shared-on" }, "btn-outline");
      onB.addEventListener("click", function () { call(onB, { sharedOn: true }, e.hasShared ? t("staff.shared.newText") : ""); });
      row.appendChild(onB);
    } else {
      var newB = btn(t("staff.shared.renew"), { id: "shared-new" }, "btn-outline");
      newB.addEventListener("click", function () { call(newB, { sharedOn: true, newShared: true }, t("staff.shared.newText")); });
      var offB = btn(t("staff.shared.turnOff"), { id: "shared-off" }, "btn-outline btn-danger");
      offB.addEventListener("click", function () { ed.newShared = null; call(offB, { sharedOn: false }, t("staff.shared.offText")); });
      row.appendChild(newB); row.appendChild(offB);
    }
    card.appendChild(msg); card.appendChild(row);
    return card;
  }

  /* ---------- people (admins) ---------- */
  function staffView(param) {
    param = param || "";
    var body = frame(); loading(body);
    S.view = "staff"; S.param = param; markNav();
    var msg = slot();
    slow(Promise.all([Api.call("staffList"), Api.call("courses"), Api.call("accounts")])).then(fresh(function (r) {
      clear(body);
      var people = r[0], courses = r[1], pending = r[2] || [];
      S.courses = courses; S.me.pending = pending.length;
      var cname = {};
      courses.forEach(function (c) { cname[c.id] = nm(c, "name"); });
      body.appendChild(h("a", { class: "btn-link staff-back", href: "#staff", text: t("staff.backCourses") }));
      body.appendChild(h("h2", { text: t("staff.people") }));
      body.appendChild(h("p", { class: "hint", text: t("staff.peopleHint") }));
      body.appendChild(msg);
      /* self sign-ups waiting for a role: make proctor / admin (fills the form below) or remove */
      if (pending.length) {
        var plist = h("div", { class: "staff-list" });
        pending.forEach(function (p) {
          var meta = [p.name ? p.email : "", p.org, p.createdAt ? t("staff.signedUp", { date: fmtTime(p.createdAt) }) : ""];
          plist.appendChild(h("div", { class: "card staff-person", "data-pending": p.email }, [
            h("p", { class: "staff-person-email", text: p.name || p.email }),
            personLines(meta),
            h("div", { class: "exam-actions" }, [
              btn(t("staff.makeProctor"), { "data-act": "make-proctor", onclick: function () { fillForm({ email: p.email, name: p.name, role: "proctor", courses: [] }); } }, "btn-outline btn-sm"),
              btn(t("staff.makeAdmin"), { "data-act": "make-admin", onclick: function () { fillForm({ email: p.email, name: p.name, role: "admin", courses: [] }); } }, "btn-outline btn-sm"),
              btn(t("staff.remove"), { "data-act": "remove-account", onclick: function () {
                App.confirm({ title: t("staff.removeAccount"), text: t("staff.removeAccountText", { email: p.email }), ok: t("staff.remove"), danger: true }).then(function (ok) {
                  if (!ok) return;
                  Api.call("removeAccount", { email: p.email }).then(fresh(function () { App.toast(t("staff.accountRemoved")); staffView(S.param); }), function (e) { fail(msg, e); });
                });
              } }, "btn-outline btn-sm btn-danger")])
          ]));
        });
        body.appendChild(h("section", { class: "staff-pending", id: "staff-pending" }, [h("h3", { text: t("staff.pending", { n: pending.length }) }),
          h("p", { class: "hint", text: t("staff.pendingHint") }), plist]));
      }
      var list = h("div", { class: "staff-list" });
      people.forEach(function (p) {
        var own = p.role === "manager" ? p.manages : p.courses;
        var cs = p.role === "admin" ? t("staff.allCourses") : (own || []).map(function (id) { return cname[id] || id; }).join(", ") || t("staff.noCourse");
        list.appendChild(h("div", { class: "card staff-person", "data-email": p.email }, [
          h("p", { class: "staff-person-email", text: p.email }),
          personLines([roleText(p.role), cs, t(p.hasPassword ? "staff.pw.has" : "staff.pw.hasNot"),
            p.invitedAt ? t("staff.invited", { date: fmtTime(p.invitedAt) }) : ""]),
          p.fixed ? h("p", { class: "hint", text: t("staff.fixed") }) : h("div", { class: "exam-actions" }, [
            btn(t("staff.edit"), { "data-act": "edit", onclick: function () { fillForm(p); } }, "btn-outline btn-sm"),
            btn(t("staff.inviteBtn"), { "data-act": "invite", onclick: function (ev) {
              var b = ev.currentTarget; busy(b, true);
              Api.call("saveStaff", { email: p.email, name: p.name, role: p.role, courses: (p.role === "manager" ? p.manages : p.courses) || [], invite: true }).then(fresh(function (r) {
                if (r && r.invited) { App.toast(t("staff.inviteSent", { email: p.email })); staffView(S.param); }
                else { busy(b, false); App.toast(t("staff.inviteFailed")); }
              }), function (e) { busy(b, false); fail(msg, e); });
            } }, "btn-outline btn-sm"),
            btn(t("staff.remove"), { "data-act": "remove", onclick: function () {
              App.confirm({ title: t("staff.removePerson"), text: t("staff.removePersonText", { email: p.email }), ok: t("staff.remove"), danger: true }).then(function (ok) {
                if (!ok) return;
                Api.call("saveStaff", { email: p.email, role: "none" }).then(fresh(function () { App.toast(t("staff.personRemoved")); staffView(S.param); }), function (e) { fail(msg, e); });
              });
            } }, "btn-outline btn-sm btn-danger")])
        ]));
      });
      body.appendChild(list);
      var fmsg = slot();
      var email = input({ id: "st-email", type: "email", autocomplete: "off", inputmode: "email" });
      var name = input({ id: "st-name" });
      var role = h("select", { id: "st-role", class: "exam-input" }, [h("option", { value: "proctor", text: t("staff.role.proctor") }),
        h("option", { value: "manager", text: t("staff.role.manager") }), h("option", { value: "admin", text: t("staff.role.admin") })]);
      var boxes = h("div", { class: "choice-list" }, courses.map(function (c) { return check("st-course-" + c.id, nm(c, "name")); }));
      var invite = check("st-invite", t("staff.invite"), true);
      var save = h("button", { type: "submit", id: "st-save", class: "btn btn-primary", text: t("staff.savePerson") });
      var fillForm = function (p) {
        email.value = p.email; name.value = p.name || ""; role.value = p.role;
        var own = (p.role === "manager" ? p.manages : p.courses) || [];
        courses.forEach(function (c) { document.getElementById("st-course-" + c.id).checked = own.indexOf(c.id) > -1; });
        email.focus();
      };
      body.appendChild(h("form", { class: "card staff-form", novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        busy(save, true);
        var picked = courses.filter(function (c) { return document.getElementById("st-course-" + c.id).checked; }).map(function (c) { return c.id; });
        var inv = document.getElementById("st-invite").checked;
        Api.call("saveStaff", { email: email.value.trim(), name: name.value.trim(), role: role.value, courses: picked, invite: inv })
          .then(fresh(function (r) {
            App.toast(t(r && r.mailFailed ? "staff.inviteFailed" : r && r.invited ? "staff.personSavedInvited" : "staff.personSaved"));
            staffView(S.param);
          }), function (e) { busy(save, false); fail(fmsg, e); });
      } }, [h("h3", { text: t("staff.addPerson") }), field(t("staff.email"), email), field(t("staff.personName"), name), field(t("staff.role"), role),
        h("fieldset", { class: "field" }, [h("legend", { text: t("staff.personCourses") }), h("p", { class: "hint", text: t("staff.personCoursesHint") }), boxes]),
        invite, fmsg, save]));
      done("staff", param);
      refreshSide();
      if (param === "pending") {
        var sec = document.getElementById("staff-pending");
        if (sec) setTimeout(function () { sec.scrollIntoView({ block: "start" }); }, 0);
        else body.insertBefore(h("p", { class: "notice", id: "staff-no-pending", text: t("dash.noPending") }), msg.nextSibling);
      }
    }), fresh(function (e) { clear(body); body.appendChild(h("a", { class: "btn-link staff-back", href: "#staff", text: t("staff.backCourses") })); body.appendChild(msg); fail(msg, e); done("staff", param); }));
  }

  /* ---------- candidates tab (#staff/exam/<id>/people): course list, invite codes, retake / extra time ---------- */
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function fmtTime(ms) {
    if (!ms) return "";
    try { return new Date(ms).toLocaleString(App.locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return ""; }
  }
  /* Excel paste: one person per line, cells name ⇥ email ⇥ org (commas when there is no tab) */
  function parsePaste(text, have) {
    var seen = Object.assign({}, have);
    return String(text || "").split(/\r?\n/).filter(function (l) { return l.trim(); }).map(function (line, i) {
      var c = (line.indexOf("\t") > -1 ? line.split("\t") : line.split(",")).map(function (x) { return x.trim(); });
      var r = { row: i + 1, name: (c[0] || "").replace(/\s+/g, " "), email: (c[1] || "").toLowerCase(), org: c[2] || "" };
      if (!r.name) r.reason = "bad_name";
      else if (!EMAIL_RE.test(r.email)) r.reason = "bad_email";
      else if (seen[r.email]) r.reason = "duplicate";
      else seen[r.email] = 1;
      return r;
    });
  }
  function attemptText(a) {
    if (!a) return t("staff.cand.notStarted");
    if (a.state === "in_progress") return t("exam.st.inProgress");
    var s = t("exam.st.submitted");
    if (a.max) s += " " + t("staff.cand.score", { total: a.total, max: a.max });
    if (a.result === "pass" || a.result === "fail" || a.result === "pending") s += " · " + t("exam.res." + a.result);
    if (a.attempts > 1) s += " · " + t("staff.cand.attempts", { n: a.attempts });
    return s;
  }
  function statusCell(p) {
    var code = !p.codeLast4 ? chip(t("staff.cand.st.none"), "exam-st-waiting")
      : p.sentAt ? chip(t("staff.cand.st.mailed"), "") : chip(t("staff.cand.st.shown"), "");
    return h("div", { class: "staff-cand-status" }, [code,
      p.codeLast4 && p.sentAt ? h("span", { class: "staff-sub", text: fmtTime(p.sentAt) }) : null,
      p.account ? chip(t("staff.cand.st.account"), "staff-chip-open") : null]);
  }
  function grantText(g) {
    var s = g.kind === "extra_time" ? t("staff.grant.extraIs", { n: g.minutes }) : t("staff.grant.retakeIs");
    if (g.reason) s += " — " + g.reason;
    if (g.kind === "retake" && g.used) s += " " + t("staff.grant.used");
    return s;
  }
  function peopleTab(box, full) {
    var ex = full.exam, courseId = ex.courseId, people = [], exams = [], pick = null;
    var msg = slot();
    var quota = h("p", { id: "cand-quota", class: "hint", hidden: true });
    function showQuota() {
      var q = S.me && S.me.mailQuota;
      quota.hidden = typeof q !== "number";
      if (!quota.hidden) quota.textContent = t("staff.cand.quota", { n: q });
    }
    var all = h("input", { type: "checkbox", id: "cand-all" });
    var sendB = btn(t("staff.cand.send"), { id: "cand-send" });
    var resendB = btn(t("staff.cand.resend"), { id: "cand-resend" }, "btn-outline");
    var pickNewB = btn(t("staff.cand.pickNew"), { id: "cand-pick-new" }, "btn-outline");
    var summary = h("p", { id: "cand-summary", class: "staff-cand-summary", "aria-live": "polite" });
    var listBox = h("div", { id: "cand-list", class: "staff-cand-list" });
    var shown = h("div", { class: "staff-msg", "aria-live": "polite" });
    var count = h("h3", { text: t("staff.cand.title") });
    /* roadmap item 8: search + filter chips + how many are ticked; select all and sending act only on the people shown */
    var search = input({ id: "cand-search", type: "search", autocomplete: "off", placeholder: t("staff.cand.searchHint") });
    var filter = "all", filterBar = h("div", { id: "cand-filter", class: "staff-filter", role: "group", "aria-label": t("staff.cand.filterLabel") });
    var picked = h("p", { id: "cand-picked", class: "staff-picked", "aria-live": "polite" });
    var noMatch = h("p", { id: "cand-nomatch", class: "muted", hidden: true, text: t("staff.cand.nomatch") });
    var FILTERS = {
      all: function () { return true; },
      nocode: function (p) { return !p.codeLast4; },
      notsent: function (p) { var a = p.exams && p.exams[ex.id]; return !a || a.state === "in_progress"; },
      pending: function (p) { var a = p.exams && p.exams[ex.id]; return !!(a && a.result === "pending"); }
    };
    function drawFilters() {
      clear(filterBar);
      Object.keys(FILTERS).forEach(function (k) {
        if (k === "pending" && !people.some(FILTERS.pending) && filter !== "pending") return;
        var n = people.filter(FILTERS[k]).length;
        filterBar.appendChild(h("button", { type: "button", class: "staff-filter-chip", "data-filter": k, "aria-pressed": filter === k ? "true" : "false",
          text: t("staff.cand.f." + k, { n: n }), onclick: function () { filter = k; drawFilters(); applyFilter(); } }));
      });
    }
    function matches(p) {
      var q = search.value.trim().toLowerCase();
      if (!FILTERS[filter](p)) return false;
      return !q || [p.name, p.email, p.org].some(function (v) { return String(v || "").toLowerCase().indexOf(q) >= 0; });
    }
    function applyFilter() {
      var n = 0;
      people.forEach(function (p) {
        var tr = listBox.querySelector('tr[data-cand="' + p.id + '"]');
        if (!tr) return;
        var ok = matches(p); tr.hidden = !ok; if (ok) n++;
      });
      noMatch.hidden = !people.length || n > 0;
      all.checked = false;
      countPicked();
    }
    function countPicked() { var n = chosen().length; picked.textContent = n ? t("staff.cand.picked", { n: n }) : ""; }
    search.addEventListener("input", applyFilter);
    listBox.addEventListener("change", countPicked);

    function chosen() {
      return [].slice.call(listBox.querySelectorAll("tr[data-cand]:not([hidden]) input[type=checkbox]:checked")).map(function (c) { return c.closest("tr").getAttribute("data-cand"); });
    }
    function drawList() {
      clear(listBox);
      count.textContent = t("staff.cand.titleN", { n: people.length });
      all.checked = false;
      /* who already has a code / an account, so nobody gets a needless resend (owner 2026-12-11) */
      var withCode = people.filter(function (p) { return p.codeLast4; }).length;
      var parts = [t("staff.cand.sumCode", { n: withCode }), t("staff.cand.sumNoCode", { n: people.length - withCode })];
      if (people.some(function (p) { return typeof p.account === "boolean"; })) parts.push(t("staff.cand.sumAccount", { n: people.filter(function (p) { return p.account; }).length }));
      summary.textContent = people.length ? parts.join(" · ") : "";
      pickNewB.hidden = !people.length || withCode === people.length;
      drawFilters();
      if (!people.length) { listBox.appendChild(h("p", { class: "muted", text: t("staff.cand.none") })); countPicked(); return; }
      var cols = [t("staff.cand.pick"), t("staff.cand.name"), t("staff.email"), t("staff.cand.code"), t("staff.cand.status")]
        .concat(exams.map(function (e) { return kindText(e.kind) + (e.id === ex.id ? " " + t("staff.cand.thisExam") : ""); }))
        .concat([t("staff.cand.grants"), t("staff.cand.actions")]);
      var rows = people.map(function (p) {
        var cells = [
          h("label", { class: "staff-pick" }, [h("input", { type: "checkbox", "aria-label": t("staff.cand.pickOne", { name: p.name }) })]),
          h("div", null, [h("span", { class: "staff-cand-name", text: p.name }), p.org ? h("span", { class: "staff-sub", text: p.org }) : null,
            p.source === "reg" ? chip(t("staff.cand.fromReg"), "staff-from-reg") : p.source === "shared" ? chip(t("staff.cand.fromReg"), "staff-from-shared") : null,
            p.confirmed ? null : chip(t("staff.cand.pending"), "staff-pending"),
            p.confirmed || !sameEmail(p) ? null : chip(t("staff.cand.sameEmail"), "staff-same-email")]),
          h("span", { class: "staff-cand-email", text: p.email }),
          h("span", { class: "staff-code", text: p.codeLast4 ? "••••-" + p.codeLast4 : t("staff.cand.noCode") }),
          statusCell(p)
        ].concat(exams.map(function (e) { return attemptText(p.exams && p.exams[e.id]); }));
        var gs = (p.grants || []).filter(function (g) { return g.examId === ex.id; });
        cells.push(gs.length ? h("ul", { class: "staff-grants" }, gs.map(function (g) { return h("li", { text: grantText(g) }); })) : "—");
        var acts = h("div", { class: "staff-row-end" }, [
          btn(t("staff.edit.btn"), { "data-act": "edit", "aria-label": t("staff.edit.one", { name: p.name }) }, "btn-outline btn-sm"),
          btn(t("staff.grant.btn"), { "data-act": "grant", "aria-label": t("staff.grant.for", { name: p.name }) }, "btn-outline btn-sm"),
          btn(t("staff.cand.show"), { "data-act": "show", "aria-label": t("staff.cand.showOne", { name: p.name }) }, "btn-outline btn-sm")
        ]);
        // rows from the shared code are confirmed at once (owner 2026-12-13) but can still be merged into a listed person
        if (!p.confirmed) acts.appendChild(btn(t("staff.cand.confirm"), { "data-act": "confirm", "aria-label": t("staff.cand.confirmOne", { name: p.name }) }, "btn-outline btn-sm"));
        if (!p.confirmed || p.source === "shared") {
          if (people.some(function (o) { return o.id !== p.id; })) acts.appendChild(btn(t("staff.cand.merge"), { "data-act": "merge", "aria-label": t("staff.cand.mergeOne", { name: p.name }) }, "btn-outline btn-sm"));
        }
        var hasAtt = p.exams && Object.keys(p.exams).length;
        if (!hasAtt) acts.appendChild(btn(t("staff.remove"), { "data-act": "remove", "aria-label": t("staff.cand.removeOne", { name: p.name }) }, "btn-outline btn-sm btn-danger"));
        acts.addEventListener("click", function (ev) {
          var b = ev.target.closest("button");
          if (!b) return;
          if (b.getAttribute("data-act") === "edit") return openEdit(p);
          if (b.getAttribute("data-act") === "grant") return openGrant(p);
          if (b.getAttribute("data-act") === "merge") return openMerge(p);
          if (b.getAttribute("data-act") === "show") return showCode(p, b);
          if (b.getAttribute("data-act") === "confirm") {
            busy(b, true);
            return Api.call("confirmCandidate", { id: p.id }).then(fresh(function () { App.toast(t("staff.cand.confirmed", { name: p.name })); load(); }),
              function (e) { busy(b, false); fail(msg, e); });
          }
          App.confirm({ title: t("staff.cand.removeOne", { name: p.name }), text: t("staff.cand.removeText"), ok: t("staff.remove"), danger: true }).then(function (ok) {
            if (!ok) return;
            Api.call("removeCandidate", { id: p.id }).then(fresh(function () { App.toast(t("staff.cand.removed")); load(); }), function (e) { fail(msg, e); });
          });
        });
        cells.push(acts);
        return { id: p.id, cells: cells };
      });
      var head = h("tr", null, cols.map(function (c) { return h("th", { scope: "col", text: c }); }));
      /* data-label: the column name shown beside each value when rows become cards on phones */
      var body = rows.map(function (r) { return h("tr", { class: "staff-cand", "data-cand": r.id }, r.cells.map(function (c, i) { return h("td", { "data-label": cols[i] }, [typeof c === "object" ? c : String(c)]); })); });
      listBox.appendChild(h("div", { class: "staff-table-wrap", tabindex: "0", role: "region", "aria-label": t("staff.cand.title") },
        [h("table", { class: "staff-table" }, [h("thead", null, [head]), h("tbody", null, body)])]));
      applyFilter();
    }
    function load() {
      return slow(Promise.all([Api.call("candidates", { courseId: courseId }), Api.call("courses")])).then(fresh(function (r) {
        people = r[0] || [];
        var c = (r[1] || []).filter(function (x) { return x.id === courseId; })[0];
        exams = c ? c.exams.filter(function (e) { return e.state !== "draft" || e.id === ex.id; }) : [ex];
        drawList();
      }), function (e) { fail(msg, e); });
    }
    /* the invite mail never arrived: a new code shown once on this screen for staff to read out (owner 2026-12-11).
       The old code stops at once; refused while the person is in the middle of an exam. */
    function showCode(p, b) {
      App.confirm({ title: t("staff.cand.showOne", { name: p.name }), text: t("staff.cand.showText"), ok: t("staff.cand.showOk") }).then(function (ok) {
        if (!ok) return;
        clear(msg); clear(shown);
        busy(b, true);
        Api.call("showCode", { id: p.id }).then(fresh(function (r) {
          busy(b, false);
          var codeEl = h("p", { id: "cand-shown-code", class: "staff-shown-code", text: r.code });
          shown.appendChild(h("div", { id: "cand-shown", class: "notice staff-shown", role: "status" }, [
            h("p", { text: t("staff.cand.shownFor", { name: p.name, email: p.email }) }), codeEl,
            h("p", { class: "hint", text: t("staff.cand.shownHint") }),
            h("div", { class: "staff-row-end" }, [
              btn(t("staff.cand.shownCopy"), { id: "cand-shown-copy", onclick: function () { UI.copy(r.code, codeEl); App.toast(t("staff.cand.shownCopied")); } }, "btn-outline btn-sm"),
              btn(t("staff.cand.shownClose"), { id: "cand-shown-close", onclick: function () { clear(shown); } }, "btn-outline btn-sm")
            ])
          ]));
          load();
        }), function (e) { busy(b, false); fail(msg, e); });
      });
    }
    function send(resend) {
      var ids = chosen();
      clear(msg);
      if (!ids.length) return showError(msg, { code: "pick_people" });
      var go = function () {
        busy(sendB, true); busy(resendB, true);
        slow(Api.call("sendCodes", { courseId: courseId, ids: ids, resend: resend }), t("staff.busy.sending")).then(fresh(function (r) {
          busy(sendB, false); busy(resendB, false);
          var parts = [t("staff.cand.sentN", { n: r.sent })];
          if (r.skipped) parts.push(t("staff.cand.skippedSent", { n: r.skipped }));
          if (r.inExam) parts.push(t("staff.cand.inExamN", { n: r.inExam }));
          if (r.failed) parts.push(t("staff.cand.failedN", { n: r.failed }));
          clear(msg).appendChild(h("p", { class: "notice" + (r.failed ? " notice-warn" : ""), role: "status", text: parts.join(" · ") }));
          Api.call("me").then(function (me) { S.me = me; showQuota(); }, function () {});
          load();
        }), function (e) { busy(sendB, false); busy(resendB, false); fail(msg, e); });
      };
      if (!resend) return go();
      App.confirm({ title: t("staff.cand.resend"), text: t("staff.cand.resendText", { n: ids.length }), ok: t("staff.cand.resendOk") }).then(function (ok) { if (ok) go(); });
    }
    sendB.addEventListener("click", function () { send(false); });
    resendB.addEventListener("click", function () { send(true); });
    pickNewB.addEventListener("click", function () {
      people.forEach(function (p) {
        var c = listBox.querySelector('tr[data-cand="' + p.id + '"] input[type=checkbox]');
        if (c) c.checked = !p.codeLast4;
      });
      all.checked = false;
      countPicked();
    });
    all.addEventListener("change", function () {
      [].forEach.call(listBox.querySelectorAll("tr[data-cand]:not([hidden]) input[type=checkbox]"), function (c) { c.checked = all.checked; });
      countPicked();
    });

    /* merge: a self-registered person is someone already on the list → their attempts move there */
    /* the person on the list with the same email (confirmed first): the walk-in form never says an email is taken, so staff see it here */
    function sameEmail(p) {
      var em = String(p.email || "").toLowerCase();
      var hits = people.filter(function (o) { return o.id !== p.id && String(o.email || "").toLowerCase() === em; });
      return hits.filter(function (o) { return o.confirmed; })[0] || hits[0] || null;
    }
    var mergeBox = h("section", { id: "merge-form", class: "card staff-form", hidden: true, "aria-live": "polite" });
    function openMerge(p) {
      clear(mergeBox);
      mergeBox.hidden = false;
      var others = people.filter(function (o) { return o.id !== p.id; });
      var into = h("select", { id: "merge-into", class: "exam-input" }, others.map(function (o) { return h("option", { value: o.id, text: o.name + " · " + o.email }); }));
      var same = sameEmail(p);
      if (same) into.value = same.id;
      var mmsg = slot();
      var save = btn(t("staff.cand.mergeGo"), { id: "merge-save" });
      var cancel = btn(t("staff.cancel"), { id: "merge-cancel" }, "btn-outline");
      cancel.addEventListener("click", function () { mergeBox.hidden = true; });
      save.addEventListener("click", function () {
        clear(mmsg);
        var target = others.filter(function (o) { return o.id === into.value; })[0];
        App.confirm({ title: t("staff.cand.mergeOne", { name: p.name }), text: t("staff.cand.mergeText", { name: p.name, into: target ? target.name : "" }), ok: t("staff.cand.mergeGo") }).then(function (ok) {
          if (!ok) return;
          busy(save, true);
          Api.call("confirmCandidate", { id: p.id, mergeInto: into.value }).then(fresh(function () {
            mergeBox.hidden = true; App.toast(t("staff.cand.merged")); load();
          }), function (e) { busy(save, false); fail(mmsg, e); });
        });
      });
      [h("h3", { text: t("staff.cand.mergeOne", { name: p.name }) }), h("p", { class: "hint", text: t("staff.cand.mergeHint", { email: p.email }) }),
        field(t("staff.cand.mergeInto"), into), mmsg, h("div", { class: "staff-row-end" }, [save, cancel])].forEach(function (x) { mergeBox.appendChild(x); });
      into.focus();
      mergeBox.scrollIntoView({ block: "nearest" });
    }


    /* fix a typo in an examinee's name / email / organisation (owner 2026-12-18). A new email before the person has an
       account stops the old code (offer to send a new one); with an account the sign-in moves to the new email. */
    var editBox = h("section", { id: "edit-form", class: "card staff-form", hidden: true, "aria-live": "polite" });
    function openEdit(p) {
      clear(editBox);
      editBox.hidden = false;
      var nameI = input({ id: "edit-name", value: p.name, autocomplete: "off" });
      var emailI = input({ id: "edit-email", type: "email", value: p.email, autocomplete: "off", spellcheck: "false" });
      var orgI = input({ id: "edit-org", value: p.org || "", autocomplete: "off" });
      var certF = check("edit-cert", t("staff.edit.cert"), false), certI = certF.querySelector("input");
      var emsg = slot();
      var save = btn(t("staff.edit.save"), { id: "edit-save" });
      var cancel = btn(t("staff.cancel"), { id: "edit-cancel" }, "btn-outline");
      cancel.addEventListener("click", function () { editBox.hidden = true; });
      save.addEventListener("click", function () {
        clear(emsg);
        var email = emailI.value.trim().toLowerCase(), changed = email !== String(p.email).toLowerCase();
        var go = function () {
          busy(save, true);
          Api.call("editCandidate", { id: p.id, name: nameI.value, email: email, org: orgI.value, certName: certI.checked }).then(fresh(function (r) {
            busy(save, false);
            editBox.hidden = true;
            App.toast(r.certs ? t("staff.edit.savedCerts", { n: r.certs }) : t("staff.edit.saved"));
            load();
            if (!r.newCode) return;
            App.confirm({ title: t("staff.edit.sendTitle"), text: t("staff.edit.sendText", { email: email }), ok: t("staff.edit.sendOk") }).then(function (ok) {
              if (!ok) return;
              Api.call("sendCodes", { courseId: courseId, ids: [p.id] }).then(fresh(function (x) {
                App.toast(x.sent ? t("staff.cand.sentN", { n: x.sent }) : t("staff.edit.sendFailed")); load();
              }), function (e) { fail(msg, e); });
            });
          }), function (e) {
            busy(save, false);
            var k = e && e.code ? "staff.edit.err." + e.code : "";
            if (k && has(k)) { clear(emsg); emsg.appendChild(h("div", { class: "staff-error notice notice-warn", role: "alert" }, [h("p", { text: t(k) })])); }
            else fail(emsg, e);
          });
        };
        if (!changed) return go();
        App.confirm({ title: t("staff.edit.emailTitle"), text: t(p.account ? "staff.edit.emailMove" : "staff.edit.emailCode", { from: p.email, to: email }), ok: t("staff.edit.save") })
          .then(function (ok) { if (ok) go(); });
      });
      [h("h3", { text: t("staff.edit.one", { name: p.name }) }), h("p", { class: "hint", text: t("staff.edit.hint") }),
        field(t("staff.cand.name"), nameI), field(t("staff.email"), emailI, t(p.account ? "staff.edit.emailHintAcct" : "staff.edit.emailHint")),
        field(t("staff.edit.org"), orgI), certF, emsg, h("div", { class: "staff-row-end" }, [save, cancel])].forEach(function (x) { editBox.appendChild(x); });
      nameI.focus();
      editBox.scrollIntoView({ block: "nearest" });
    }

    /* grant: retake or extra time for this exam, with a reason */
    var grantBox = h("section", { id: "grant-form", class: "card staff-form", hidden: true, "aria-live": "polite" });
    function openGrant(p) {
      pick = p;
      clear(grantBox);
      grantBox.hidden = false;
      var kind = h("select", { id: "grant-kind", class: "exam-input" }, [
        h("option", { value: "retake", text: t("staff.grant.retake") }), h("option", { value: "extra_time", text: t("staff.grant.extra") })]);
      var mins = input({ id: "grant-minutes", type: "number", min: "1", max: "600", inputmode: "numeric", value: "10" });
      var minsField = field(t("staff.grant.minutes"), mins);
      var reason = area({ id: "grant-reason" });
      var gmsg = slot();
      var save = btn(t("staff.grant.save"), { id: "grant-save" });
      var cancel = btn(t("staff.cancel"), { id: "grant-cancel" }, "btn-outline");
      var sync = function () { minsField.hidden = kind.value !== "extra_time"; };
      kind.addEventListener("change", sync); sync();
      cancel.addEventListener("click", function () { grantBox.hidden = true; pick = null; });
      save.addEventListener("click", function () {
        clear(gmsg);
        var m = Number(mins.value);
        if (kind.value === "extra_time" && !(m >= 1 && m <= 600)) return showError(gmsg, { code: "bad_minutes" });
        if (!reason.value.trim()) return showError(gmsg, { code: "bad_reason" });
        busy(save, true);
        Api.call("grant", { candidateId: p.id, examId: ex.id, kind: kind.value, minutes: kind.value === "extra_time" ? m : undefined, reason: reason.value.trim() })
          .then(fresh(function (r) {
            grantBox.hidden = true; pick = null;
            App.toast(kind.value === "extra_time" ? (r.used ? t("staff.grant.extraNow", { n: m }) : t("staff.grant.extraLater", { n: m })) : t("staff.grant.retakeOk"));
            load();
          }), function (e) { busy(save, false); fail(gmsg, e); });
      });
      grantBox.appendChild(h("h3", { text: t("staff.grant.title", { name: p.name }) }));
      grantBox.appendChild(h("p", { class: "hint", text: t("staff.grant.hint", { exam: nm(ex, "title") || t("staff.untitled") }) }));
      [field(t("staff.grant.kind"), kind), minsField, field(t("staff.grant.reason"), reason, t("staff.grant.reasonHint")), gmsg,
        h("div", { class: "staff-row-end" }, [save, cancel])].forEach(function (x) { grantBox.appendChild(x); });
      kind.focus();
      grantBox.scrollIntoView({ block: "nearest" });
    }

    /* add people: paste from Excel → check → add */
    var paste = area({ id: "cand-paste", rows: "5", spellcheck: "false" });
    var file = h("input", { type: "file", id: "cand-file", class: "staff-file",
      accept: ".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    var fileNote = h("p", { id: "cand-file-note", class: "hint", "aria-live": "polite" });
    var template = h("a", { id: "cand-template", class: "btn btn-outline btn-sm", href: "templates/people-template.xlsx", download: "", text: t("staff.cand.template") });
    var sendNowBox = check("cand-send-now", t("staff.cand.sendNow"), true), sendNow = sendNowBox.querySelector("input");
    var checkB = btn(t("staff.cand.check"), { id: "cand-check" }, "btn-outline");
    var preview = h("div", { class: "staff-cand-preview-box" });
    var amsg = slot();
    var rows = [];
    function drawPreview() {
      clear(preview);
      if (!rows.length) return;
      var ok = rows.filter(function (r) { return !r.reason; }).length;
      var tbl = table([t("staff.cand.row"), t("staff.cand.name"), t("staff.email"), t("staff.organiser"), t("staff.cand.check.result")], rows.map(function (r) {
        return [r.row, r.name, r.email, r.org, r.reason ? h("span", { class: "staff-bad", text: t("staff.reason." + r.reason) }) : t("staff.cand.okRow")];
      }));
      tbl.classList.add("staff-cand-preview");
      preview.appendChild(tbl);
      var mailNow = sendNow.checked;
      var q = S.me && S.me.mailQuota;
      if (mailNow && typeof q === "number" && ok > q) preview.appendChild(h("p", { class: "notice notice-warn", text: t("staff.cand.overQuota", { n: ok, q: q }) }));
      var add = btn(t(mailNow ? "staff.cand.addSendN" : "staff.cand.addN", { n: ok }), { id: "cand-add", disabled: !ok });
      add.addEventListener("click", function () {
        busy(add, true);
        Api.call("addCandidates", { courseId: courseId, rows: rows.map(function (r) { return { name: r.name, email: r.email, org: r.org }; }) }).then(fresh(function (res) {
          return (mailNow && res.ids && res.ids.length ? sendAll(res.ids) : Promise.resolve(null)).then(function (sent) { return [res, sent]; });
        })).then(function (pair) {
          if (!pair) return;
          var res = pair[0], sent = pair[1];
          var kids = [h("p", { text: t("staff.cand.addedN", { n: res.added }) })];
          if (sent) {
            var parts = [t("staff.cand.sentN", { n: sent.sent })];
            if (sent.inExam) parts.push(t("staff.cand.inExamN", { n: sent.inExam }));
            if (sent.failed) parts.push(t("staff.cand.failedN", { n: sent.failed }));
            if (sent.error) parts.push(t("staff.cand.sendStopped", { n: sent.left }) + " " + errText(sent.error));
            kids.push(h("p", { class: sent.failed || sent.error ? "staff-bad" : null, text: parts.join(" · ") }));
          }
          if (res.skipped && res.skipped.length) {
            kids.push(h("p", { text: t("staff.cand.skippedN", { n: res.skipped.length }) }));
            kids.push(h("ul", null, res.skipped.map(function (s) {
              return h("li", { text: t("staff.cand.skipRow", { row: s.row, why: t(has("staff.reason." + s.reason) ? "staff.reason." + s.reason : "staff.reason.bad_name") }) });
            })));
          }
          clear(amsg).appendChild(h("div", { class: "notice staff-cand-result", role: "status" }, kids));
          paste.value = ""; fileNote.textContent = ""; rows = []; drawPreview();
          if (sent) Api.call("me").then(function (me) { S.me = me; showQuota(); }, function () {});
          load();
        }, function (e) { busy(add, false); fail(amsg, e); });
      });
      preview.appendChild(h("div", { class: "staff-row-end" }, [add]));
    }
    /* send codes to the people just added, 40 per call, with the guarded loading pop-up; stops at the first error */
    function sendAll(ids) {
      var out = { sent: 0, inExam: 0, failed: 0, left: 0, error: null }, i = 0;
      App.busy.open({ title: t("staff.busy.sending"), text: t("staff.cand.sendingText"), guard: true, delay: 0 });
      function next() {
        if (i >= ids.length) return App.busy.done({ title: t("staff.cand.sentN", { n: out.sent }) }).then(function () { return out; });
        App.busy.step(t("staff.cand.sendingStep", { done: i, n: ids.length }));
        var chunk = ids.slice(i, i + 40);
        return Api.call("sendCodes", { courseId: courseId, ids: chunk }).then(function (r) {
          out.sent += r.sent || 0; out.inExam += r.inExam || 0; out.failed += r.failed || 0;
          i += chunk.length;
          return next();
        }, function (e) {
          App.busy.close();
          out.error = e; out.left = ids.length - i;
          return out;
        });
      }
      return next();
    }
    function runCheck() {
      clear(amsg);
      var have = {};
      people.forEach(function (p) { have[p.email.toLowerCase()] = 1; });
      rows = parsePaste(paste.value, have);
      if (!rows.length) { drawPreview(); return showError(amsg, { code: "empty_paste" }); }
      if (rows.length > 500) { rows = []; drawPreview(); return showError(amsg, { code: "too_many_rows" }); }
      drawPreview();
    }
    checkB.addEventListener("click", runCheck);
    paste.addEventListener("input", function () { fileNote.textContent = ""; if (rows.length) { rows = []; drawPreview(); } });
    sendNow.addEventListener("change", function () { if (rows.length) drawPreview(); });

    /* or a file: .xlsx (first sheet) or .csv, columns found by their headings → the paste box → check */
    file.addEventListener("change", function () {
      var f = file.files && file.files[0];
      clear(amsg); fileNote.textContent = "";
      if (!f) return;
      var isCsv = /\.csv$/i.test(f.name) || /csv/.test(f.type);
      var read = window.XlsxRead ? (isCsv ? f.text().then(XlsxRead.csv) : f.arrayBuffer().then(XlsxRead.rows)) : Promise.reject({ code: "bad_file" });
      read.then(function (table) {
        var list = XlsxRead.people(table);
        file.value = "";
        if (!list.length) { rows = []; drawPreview(); return showError(amsg, { code: "empty_file" }); }
        paste.value = list.map(function (p) { return [p.name, p.email, p.org].join("\t"); }).join("\n");
        fileNote.textContent = t("staff.cand.fileRead", { file: f.name, n: list.length });
        runCheck();
      }, function () { file.value = ""; rows = []; drawPreview(); showError(amsg, { code: "bad_file" }); });
    });

    showQuota();
    box.appendChild(h("section", { class: "card staff-form" }, [
      h("div", { class: "staff-head" }, [count, h("a", { class: "btn btn-outline btn-sm", href: "#cand-add-card", text: t("staff.cand.addJump"), onclick: function (ev) {
        ev.preventDefault(); var c = document.getElementById("cand-add-card"); c.scrollIntoView({ block: "start" }); file.focus({ preventScroll: true });
      } })]),
      h("p", { class: "hint", text: t("staff.cand.hint") }),
      quota, summary,
      h("div", { class: "staff-cand-tools" }, [field(t("staff.cand.search"), search), filterBar]),
      h("div", { class: "staff-row-end staff-cand-bar" }, [h("label", { class: "choice staff-check" }, [all, h("span", { text: t("staff.cand.all") })]), picked, pickNewB, sendB, resendB]),
      msg, shown, listBox, noMatch
    ]));
    box.appendChild(grantBox);
    box.appendChild(mergeBox);
    box.appendChild(editBox);
    box.appendChild(h("section", { class: "card staff-form", id: "cand-add-card" }, [
      h("h3", { text: t("staff.cand.addTitle") }),
      field(t("staff.cand.file"), file, t("staff.cand.fileHint")),
      h("div", { class: "staff-row-end" }, [template]),
      fileNote,
      field(t("staff.cand.paste"), paste, t("staff.cand.pasteHint")),
      sendNowBox,
      h("div", { class: "staff-row-end" }, [checkB]), amsg, preview
    ]));
    listBox.appendChild(h("p", { class: "muted", text: t("exam.loading") }));
    load();
  }
  extraTabs.push({ id: "people", label: "staff.tab.people", render: peopleTab });
  /* tabs from staff-results.js, which loads first and queues them in window.StaffTabs */
  (window.StaffTabs || []).forEach(function (x) { extraTabs.push(x); });

  /* ---------- start ---------- */
  window.addEventListener("beforeunload", function (ev) {
    var dirty = Object.keys(S.edits).some(function (k) { return S.edits[k].dirty; });
    if (dirty) { ev.preventDefault(); ev.returnValue = ""; }
  });

  App.onRoute("staff", function (param) {
    root = document.getElementById("staff-root");
    if (!Api.ready()) { clear(root); root.appendChild(h("p", { class: "notice", text: t("exam.notSetup") })); return; }
    route(param);
  });

  window.Staff = {
    open: function (view, param) { nav(view === "courses" ? "" : view + (param ? "/" + param : "")); },
    addTab: function (id, label, render) { extraTabs.push({ id: id, label: label, render: render }); },
    h: { table: table, field: field, tabs: tabs, btn: btn, busy: busy, slot: slot, fail: fail, errText: errText, clear: clear,
      canManage: function (courseId) { return !!S.me && manages({ id: courseId }); }, isAdmin: function () { return !!S.me && S.me.role === "admin"; } },
    _state: function () { return { view: S.view, param: S.param }; }
  };
})();
