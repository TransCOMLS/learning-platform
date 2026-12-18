/* login.js — #login: one sign-in for everyone in the exam system (apps-script/exam/Code.gs; spec
   docs/superpowers/specs/2026-12-09-accounts-design.md). Email + password, or "no account / forgot password" → email →
   6-digit code → account form (name, organisation, password; action setupAccount). After sign-in: admin/manager/proctor → #staff
   (or the #staff page that sent them here, App.loginNext), examinee → #exam, anyone else → a waiting note.
   The token is the same Store "staffToken" ExamApi sends with every call. A signed-in visitor sees who they are. */
(function () {
  "use strict";
  var App = window.App, UI = window.UI, Api = window.ExamApi, STR = window.STR;
  var h = UI.h, t = App.t;
  var S = { step: "password", email: "", me: null };
  var root = null;

  function has(k) { return Object.prototype.hasOwnProperty.call(STR, k); }
  function clear(el) { el.textContent = ""; return el; }
  function errText(e) {
    var code = e && e.code || "server";
    if (code === "not_setup") return t("exam.notSetup");
    if (has("login.err." + code)) return t("login.err." + code);
    return t(has("staff.err." + code) ? "staff.err." + code : "staff.err.server");
  }
  function slot() { return h("div", { class: "login-msg", "aria-live": "polite" }); }
  function showError(box, e) {
    clear(box);
    var kids = [h("p", { text: errText(e) })];
    if (e && e.ref) kids.push(h("p", { class: "hint", text: t("exam.ref", { ref: e.ref }) }));
    box.appendChild(h("div", { class: "login-error notice notice-warn", role: "alert" }, kids));
  }
  function busy(b, on) { b.disabled = !!on; if (on) b.setAttribute("aria-busy", "true"); else b.removeAttribute("aria-busy"); }
  function input(attrs) { return h("input", Object.assign({ type: "text", class: "exam-input" }, attrs)); }
  function field(label, el, hint) {
    return h("label", { class: "staff-field" }, [h("span", { class: "staff-label", text: label }), el, hint ? h("span", { class: "hint", text: hint }) : null]);
  }
  function linkBtn(text, attrs) { return h("button", Object.assign({ type: "button", class: "btn btn-link", text: text }, attrs || {})); }
  function submit(id, text) { return h("button", { type: "submit", id: id, class: "btn btn-primary", text: text }); }
  function form(onsubmit, kids) {
    return h("form", { class: "card staff-signin", novalidate: true, onsubmit: function (ev) { ev.preventDefault(); onsubmit(); } }, kids);
  }
  function draw(node) { clear(root).appendChild(node); }
  function focus(id) { var el = document.getElementById(id); if (el) el.focus(); }

  /* where a signed-in person belongs */
  function isStaff(me) { return me && (me.category === "admin" || me.category === "manager" || me.category === "proctor"); }
  function landed(me) {
    S.me = me;
    var next = App.loginNext || ""; App.loginNext = "";
    if (isStaff(me)) { location.hash = "#" + (/^staff/.test(next) ? next : "staff"); return; }
    if (me && me.examinee) { location.hash = "#exam"; return; }
    whoView(me);
  }

  /* ---------- email + password ---------- */
  function passwordView() {
    S.step = "password";
    var msg = slot();
    var email = input({ id: "login-email", type: "email", autocomplete: "username", inputmode: "email", required: true });
    email.value = S.email;
    var pw = input({ id: "login-password", type: "password", autocomplete: "current-password", required: true });
    var go = submit("login-go", t("login.go"));
    draw(h("div", null, [form(function () {
      S.email = email.value.trim();
      busy(go, true);
      Api.call("login", { email: S.email, password: pw.value }).then(function (r) { Api.setStaffToken(r.token); landed(r.me); },
        function (e) { busy(go, false); showError(msg, e); pw.select(); });
    }, [h("h2", { text: t("login.pwTitle") }), h("p", { class: "hint", text: t("login.pwHint") }),
      field(t("login.email"), email), field(t("login.password"), pw), msg,
      h("div", { class: "exam-actions" }, [go]),
      h("p", { class: "staff-alt" }, [h("span", { class: "hint", text: t("login.newText") + " " }),
        linkBtn(t("login.new"), { id: "login-new", onclick: function () { S.email = email.value.trim(); emailView(); } })])]),
      mainBox(),
      h("p", { class: "staff-alt login-invite" }, [h("span", { class: "hint", text: t("login.inviteText") + " " }),
        h("a", { class: "btn btn-link", href: "#exam", text: t("login.toExam") })])]));
  }

  /* ---------- TransCOM account (shared accounts, owner 2026-12-18; hidden while APP_CONFIG.mainLogin is false) ---------- */
  function mainBox() {
    var c = App.config || window.APP_CONFIG || {};
    if (!c.mainLogin) return null;
    return h("div", { class: "card staff-signin login-main" }, [h("p", { class: "hint", text: t("login.orText") }),
      h("button", { type: "button", id: "login-main", class: "btn btn-outline", text: t("login.main"), onclick: mainGo }),
      h("p", { class: "hint", text: t("login.mainHint") })]);
  }
  function mainGo() {
    var c = App.config || window.APP_CONFIG, b = new Uint8Array(24), state = "";
    crypto.getRandomValues(b);
    for (var i = 0; i < b.length; i++) state += ("0" + b[i].toString(16)).slice(-2);
    Store.set("ssoState", { state: state, at: Date.now() });
    location.assign(c.mainSiteUrl.replace(/\/?$/, "/") + "?sso=learn&state=" + state + "&return=" + encodeURIComponent(c.mainLoginReturn));
  }
  /* back from the main site: ?code=&state=#login/sso — the query is removed at once so the code never stays in history */
  function ssoBack() {
    var q = new URLSearchParams(location.search), code = q.get("code") || "", state = q.get("state") || "";
    history.replaceState(null, "", location.pathname + "#login");
    var saved = Store.get("ssoState");
    Store.remove("ssoState");
    passwordView();
    var msg = root.querySelector(".login-msg");
    if (!saved || saved.state !== state || Date.now() - saved.at > 10 * 60000) return showError(msg, { code: "sso_state" });
    clear(msg).appendChild(h("p", { class: "hint", text: t("login.ssoWorking") }));
    Api.call("ssoLogin", { code: code }).then(function (r) { Api.setStaffToken(r.token); landed(r.me); },
      function (e) { showError(msg, e); });
  }

  /* ---------- email → code ---------- */
  function emailView() {
    S.step = "email";
    var msg = slot();
    var email = input({ id: "login-email", type: "email", autocomplete: "email", inputmode: "email", required: true });
    email.value = S.email;
    var send = submit("login-send", t("login.send"));
    draw(form(function () {
      S.email = email.value.trim();
      busy(send, true);
      Api.call("requestCode", { email: S.email }).then(function () { codeView(); focus("login-code"); },
        function (e) { busy(send, false); showError(msg, e); });
    }, [h("h2", { text: t("login.sendTitle") }), h("p", { class: "hint", text: t("login.sendHint") }),
      field(t("login.email"), email), msg,
      h("div", { class: "exam-actions" }, [send, linkBtn(t("login.usePw"), { id: "login-use-pw", onclick: function () { S.email = email.value.trim(); passwordView(); } })])]));
    focus("login-email");
  }
  function codeView() {
    S.step = "code";
    var msg = slot();
    var code = input({ id: "login-code", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", class: "exam-input exam-code-input" });
    var verify = submit("login-verify", t("login.verify"));
    draw(form(function () {
      busy(verify, true);
      Api.call("verifyCode", { email: S.email, code: code.value }).then(function (r) { Api.setStaffToken(r.token); accountView(r.me); },
        function (e) { busy(verify, false); showError(msg, e); code.select(); });
    }, [h("h2", { text: t("login.codeTitle") }), h("p", { class: "hint", text: t("login.codeHint", { email: S.email }) }),
      field(t("login.code"), code), msg,
      h("div", { class: "exam-actions" }, [verify, linkBtn(t("login.back"), { onclick: emailView })])]));
  }

  /* ---------- name, organisation, password (after a code: new account or a forgotten password) ---------- */
  function accountView(me) {
    S.step = "account"; S.me = me;
    var msg = slot();
    var user = input({ id: "acct-user", type: "email", autocomplete: "username", readonly: true });
    user.value = me.email;
    var name = input({ id: "acct-name", autocomplete: "name", maxlength: "100" });
    name.value = me.name || "";
    var org = input({ id: "acct-org", autocomplete: "organization", maxlength: "150" });
    org.value = me.org || "";
    var pw = input({ id: "acct-pw", type: "password", autocomplete: "new-password", minlength: "8" });
    var pw2 = input({ id: "acct-pw2", type: "password", autocomplete: "new-password", minlength: "8" });
    var save = submit("acct-save", t("acct.save"));
    draw(form(function () {
      if (!name.value.trim()) { showError(msg, { code: "bad_name" }); name.focus(); return; }
      if (pw.value.length < 8) { showError(msg, { code: "weak_password" }); pw.focus(); return; }
      if (pw.value !== pw2.value) { showError(msg, { code: "password_mismatch" }); pw2.select(); return; }
      busy(save, true);
      Api.call("setupAccount", { name: name.value, org: org.value, password: pw.value }).then(function (r) {
        if (r.token) Api.setStaffToken(r.token);
        App.toast(t("acct.saved"));
        landed(r.me);
      }, function (e) {
        busy(save, false);
        if (e && e.code === "signin") { Api.setStaffToken(null); return passwordView(); }
        showError(msg, e);
      });
    }, [h("h2", { text: t("acct.title") }), h("p", { class: "hint", text: t("acct.hint") }),
      field(t("login.email"), user), field(t("acct.name"), name), field(t("acct.org"), org),
      field(t("acct.pw"), pw, t("acct.pwRule")), field(t("acct.pw2"), pw2), msg,
      h("div", { class: "exam-actions" }, [save])]));
    focus(me.name ? "acct-pw" : "acct-name");
  }

  /* ---------- signed in already ---------- */
  function whoView(me) {
    S.step = "who"; S.me = me;
    var kids = [h("h2", { text: t("login.whoTitle") }), h("p", { id: "login-who", text: t("login.whoText", { email: me.email }) })];
    if (!isStaff(me) && !me.examinee) {
      kids.push(h("div", { id: "login-pending", class: "notice", role: "status" }, [
        h("p", { class: "login-pending-title", text: t("login.pendingTitle") }), h("p", { text: t("login.pendingText") })]));
    }
    var acts = [];
    if (isStaff(me)) acts.push(h("a", { id: "login-to-staff", class: "btn btn-primary", href: "#staff", text: t("login.toStaff") }));
    if (me.examinee) acts.push(h("a", { id: "login-to-exam", class: "btn " + (acts.length ? "btn-outline" : "btn-primary"), href: "#exam", text: t("login.toExam") }));
    acts.push(h("button", { type: "button", id: "login-profile", class: "btn btn-outline", text: t("prof.title"), onclick: function () { profileView(S.me); } }));
    acts.push(h("button", { type: "button", id: "login-logout", class: "btn btn-outline", text: t("login.logout"), onclick: logout }));
    kids.push(h("div", { class: "exam-actions" }, acts));
    draw(h("div", { class: "card staff-signin" }, kids));
  }
  /* "my details": the signed-in person's own name and organisation (action updateProfile) */
  function profileView(me) {
    S.step = "profile"; S.me = me;
    var msg = slot();
    var user = input({ id: "prof-user", type: "email", autocomplete: "username", readonly: true });
    user.value = me.email;
    var name = input({ id: "prof-name", autocomplete: "name", maxlength: "100" });
    name.value = me.name || "";
    var org = input({ id: "prof-org", autocomplete: "organization", maxlength: "150" });
    org.value = me.org || "";
    var save = submit("prof-save", t("prof.save"));
    draw(form(function () {
      if (!name.value.trim()) { showError(msg, { code: "bad_name" }); name.focus(); return; }
      busy(save, true);
      Api.call("updateProfile", { name: name.value, org: org.value }).then(function (r) {
        App.toast(t("prof.saved"));
        whoView(r);
      }, function (e) {
        busy(save, false);
        if (e && e.code === "signin") { Api.setStaffToken(null); return passwordView(); }
        showError(msg, e);
      });
    }, [h("h2", { text: t("prof.title") }), h("p", { class: "hint", text: t("prof.hint") }),
      field(t("login.email"), user), field(t("acct.name"), name), field(t("acct.org"), org), msg,
      h("div", { class: "exam-actions" }, [save, linkBtn(t("prof.back"), { id: "prof-back", onclick: function () { whoView(S.me); } })])]));
    focus("prof-name");
  }
  function logout() {
    Api.call("logout").catch(function () { /* the token is dropped here anyway */ });
    Api.setStaffToken(null);
    S.me = null;
    passwordView();
  }

  function start(param) {
    if (param === "sso" && /[?&]code=/.test(location.search)) return ssoBack();
    if (!Api.staffToken()) return passwordView();
    clear(root).appendChild(h("p", { class: "hint", text: t("exam.loading") }));
    Api.call("whoami").then(function (me) { if (param === "profile") profileView(me); else whoView(me); }, function (e) {
      if (e && e.code === "signin") Api.setStaffToken(null);
      passwordView();
      if (e && e.code !== "signin") showError(root.querySelector(".login-msg"), e);
    });
  }

  App.onRoute("login", function (param) {
    root = document.getElementById("login-root");
    if (!Api.ready()) { clear(root).appendChild(h("p", { class: "notice", text: t("exam.notSetup") })); return; }
    start(param);
  });
  window.Login = { _state: function () { return { step: S.step }; } };
})();
