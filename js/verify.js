/* verify.js — #verify: anyone checks a Certificate of Achievement by its number (owner 2026-12-17, option ก.: the association can
   check too). Action verifyCert (no sign-in) → state valid | expired | revoked, name (unless the holder had it removed), course,
   organiser, dates, exam, parts passed, number. Never email, organisation or score. The QR on a certificate opens
   ?verify=CODE#verify (app.js also sends ?verify=CODE without the hash here); #verify/CODE works too.
   The box adds dashes and upper case as you type (Check.code, 12 characters). */
(function () {
  "use strict";
  var App = window.App, UI = window.UI, Api = window.ExamApi, Check = window.Check;
  var h = UI.h, t = App.t;
  var LEN = 12;
  var root = null, busyNow = false;

  function clear(el) { el.textContent = ""; return el; }
  function day(v) {
    if (!v) return "";
    var d = typeof v === "number" ? new Date(v) : new Date(String(v) + "T12:00:00");
    if (isNaN(d.getTime())) return String(v);
    return d.toLocaleDateString(App.locale(), { day: "numeric", month: "long", year: "numeric" });
  }
  function range(a, b) { a = day(a); b = day(b); return a && b && a !== b ? a + " – " + b : a || b; }
  function pick(th, en) { return App.lang() === "en" ? (en || th || "") : (th || en || ""); }
  function fromQuery() {
    try { return new URLSearchParams(location.search).get("verify") || ""; } catch (e) { return ""; }
  }

  function result(d) {
    var state = d.state, cls = state === "valid" ? "is-ok" : state === "expired" ? "is-expired" : "is-revoked";
    var icon = state === "valid" ? "✓" : state === "expired" ? "!" : "✕";
    var title = t(state === "valid" ? "verify.ok" : state === "expired" ? "verify.expired" : "verify.revoked");
    var sub = state === "revoked" ? t("verify.revokedSub", { date: day(d.revokedAt) }) : state === "expired" ? t("verify.expiredSub")
      : d.nameRemoved ? t("verify.removedSub") : t("verify.okSub");
    var rows = [];
    function row(k, v, cls2) { if (v) rows.push(h("dt", { text: t(k) }), h("dd", { class: cls2 || null }, Array.isArray(v) ? v : [v])); }
    if (!d.nameRemoved) row("verify.k.name", d.name, "verify-name");
    row("verify.k.kind", t("verify.kind"));
    row("verify.k.course", [pick(d.courseTh, d.courseEn), range(d.startDate, d.endDate) ? h("small", { text: range(d.startDate, d.endDate) }) : null]);
    row("verify.k.organiser", d.organiser);
    row("verify.k.exam", pick(d.examTh, d.examEn));
    if (d.parts && d.parts.length) {
      row("verify.k.parts", h("ul", { class: "verify-parts" }, d.parts.map(function (p) { return h("li", { text: pick(p.th, p.en) }); })));
    }
    row("verify.k.issued", day(d.issuedAt));
    if (state !== "revoked") row("verify.k.until", d.expiresAt ? (state === "expired" ? t("verify.expiredTag", { date: day(d.expiresAt) }) : day(d.expiresAt)) : t("verify.noExpiry"));
    row("verify.k.number", d.code, "verify-code");
    return h("section", { class: "card verify-result " + cls, id: "verify-result" }, [
      h("div", { class: "verify-banner" }, [h("span", { class: "verify-icon", "aria-hidden": "true", text: icon }),
        h("div", null, [h("strong", { id: "verify-state", text: title }), h("span", { text: sub })])]),
      h("dl", { class: "verify-kv" }, rows),
      h("p", { class: "verify-note", text: t("verify.note") })
    ]);
  }
  function notFound(code) {
    return h("section", { class: "card verify-result is-none", id: "verify-result" }, [
      h("div", { class: "verify-banner" }, [h("span", { class: "verify-icon", "aria-hidden": "true", text: "?" }),
        h("div", null, [h("strong", { id: "verify-state", text: t(code === "busy" ? "verify.busy" : "verify.notFound") }),
          code === "busy" ? null : h("span", { text: t("verify.notFoundSub") })])])
    ]);
  }
  function failed(e) {
    var code = e && e.code;
    var text = code === "not_setup" ? t("exam.notSetup") : code === "offline" ? t("exam.offline") : t("staff.err.server");
    return h("div", { class: "notice notice-warn", id: "verify-result", role: "alert" }, [h("p", { text: text }),
      e && e.ref ? h("p", { class: "hint", text: t("exam.ref", { ref: e.ref }) }) : null]);
  }

  function draw(code) {
    var out = h("div", { class: "verify-out", "aria-live": "polite" });
    var input = h("input", { id: "verify-code", class: "exam-input verify-input", type: "text", autocomplete: "off", autocapitalize: "characters",
      spellcheck: "false", maxlength: "200", "aria-describedby": "verify-warn verify-hint" });
    var warn = h("p", { id: "verify-warn", class: "exam-code-warn", role: "status" });
    var go = h("button", { type: "submit", id: "verify-go", class: "btn btn-primary", text: t("verify.go") });
    function tidy() {
      var r = Check.code(input.value, LEN, input.selectionStart);
      if (r.link) {
        /* a pasted check link: keep only its number */
        var m = /[?&]verify=([^&#]+)/.exec(input.value);
        if (m) { input.value = decodeURIComponent(m[1]); return tidy(); }
      } else if (input.value !== r.value) {
        input.value = r.value; try { input.setSelectionRange(r.caret, r.caret); } catch (e) { /* ignore */ }
      }
      warn.textContent = r.bad.length ? t("verify.bad", { chars: r.bad.join(" ") }) : r.thai ? t("exam.code.thai") : "";
      return r;
    }
    input.addEventListener("input", tidy);
    var form = h("form", { class: "card verify-form", novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      var r = tidy();
      if (r.bad.length || r.thai && !r.len) { input.focus(); return; }
      if (r.len !== LEN) { warn.textContent = t("verify.short"); input.focus(); return; }
      check(r.value, out, go);
    } }, [
      h("label", { for: "verify-code", class: "field-label", text: t("verify.label") }),
      h("div", { class: "verify-row" }, [input, go]),
      warn,
      h("p", { id: "verify-hint", class: "hint", text: t("verify.hint") })
    ]);
    clear(root).appendChild(form);
    root.appendChild(out);
    root.appendChild(h("p", { class: "hint verify-help", text: t("verify.help") }));
    if (code) {
      input.value = code; var r = tidy();
      if (r.len === LEN && !r.bad.length) check(r.value, out, go);
    }
  }
  function check(code, out, go) {
    if (busyNow) return;
    busyNow = true; go.disabled = true; go.setAttribute("aria-busy", "true");
    var plain = code.replace(/-/g, "");
    try {
      var u = new URL(location.href);
      if (u.searchParams.get("verify") !== plain) { u.searchParams.set("verify", plain); history.replaceState(history.state, "", u.pathname + u.search + u.hash); }
    } catch (e) { /* old browser */ }
    Api.call("verifyCert", { code: code }).then(function (d) { clear(out).appendChild(result(d)); }, function (e) {
      clear(out).appendChild(e && (e.code === "not_found" || e.code === "busy") ? notFound(e.code) : failed(e));
    }).then(function () { busyNow = false; go.disabled = false; go.removeAttribute("aria-busy"); });
  }

  App.onRoute("verify", function (param) {
    root = document.getElementById("verify-root");
    if (!Api.ready()) { clear(root).appendChild(h("p", { class: "notice", text: t("exam.notSetup") })); return; }
    draw(param || fromQuery());
  });
  window.Verify = { _len: LEN };
})();
