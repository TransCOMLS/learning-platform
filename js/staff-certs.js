/* staff-certs.js — certificates on the staff pages (owner 2026-12-17; loaded after staff-results.js, before staff.js).
   Course page part (window.StaffCourseParts): how long a certificate stays valid, the course's template PDF (upload / replace /
   remove; admins and the course's managers) and the list of certificates with search, cancel (managers) and "remove name"
   (admins, at the holder's request). Report tab: window.StaffCerts.announce(box, report) = "announce official results"
   (summary first → confirm → go) and, once announced, the re-sync banner when results changed (report.certSync). */
(function () {
  "use strict";
  var App = window.App, UI = window.UI;
  var MAX = 10 * 1024 * 1024;

  function day(ms) {
    if (!ms) return "";
    try { return new Date(Number(ms)).toLocaleDateString(App.locale(), { day: "numeric", month: "short", year: "numeric" }); } catch (e) { return ""; }
  }
  function fail(S, msg, e) {
    var k = e && e.code ? "staff.cert.err." + e.code : "";
    if (k && window.STR[k]) { S.clear(msg); msg.appendChild(UI.h("p", { class: "staff-error notice notice-warn", role: "alert", text: App.t(k) })); return; }
    S.fail(msg, e);
  }
  function stateText(c) { return App.t("staff.cert.st." + (c.state === "valid" && c.expiresAt && c.expiresAt < Date.now() ? "expired" : c.state)); }
  function readB64(file) {
    return new Promise(function (ok, no) {
      var r = new FileReader();
      r.onload = function () { ok(String(r.result).split(",")[1] || ""); };
      r.onerror = function () { no({ code: "bad_file" }); };
      r.readAsDataURL(file);
    });
  }

  /* ---------- course page ---------- */
  function certPart(box, c) {
    var Api = window.ExamApi, S = window.Staff.h, h = UI.h, t = App.t;
    var mine = S.canManage(c.id), msg = S.slot();
    box.id = "course-certs";
    box.classList.add("card", "staff-form");
    box.appendChild(h("h3", { text: t("staff.cert.title") }));
    box.appendChild(h("p", { class: "hint", text: t("staff.cert.hint") }));
    var settings = h("div", { class: "staff-cert-settings" });
    box.appendChild(settings);
    box.appendChild(msg);
    var listBox = h("div", { class: "staff-cert-list" });
    box.appendChild(listBox);

    function drawSettings() {
      S.clear(settings);
      var y = Number(c.certYears) || 0;
      if (!mine) {
        settings.appendChild(h("p", { class: "exam-meta", text: (y ? t("staff.cert.yearsN", { n: y }) : t("staff.cert.years0")) + " · " +
          t(c.hasTemplate ? "staff.cert.tplYes" : "staff.cert.tplNo") }));
        return;
      }
      if (c.state === "archived") return;
      var years = h("select", { id: "cert-years", class: "exam-input" }, [0, 1, 2, 3, 4, 5, 10].map(function (n) {
        return h("option", { value: String(n), text: n ? t("staff.cert.yearsN", { n: n }) : t("staff.cert.years0") });
      }));
      years.value = String([0, 1, 2, 3, 4, 5, 10].indexOf(y) > -1 ? y : 0);
      if (years.value !== String(y)) years.appendChild(h("option", { value: String(y), text: t("staff.cert.yearsN", { n: y }) }));
      years.value = String(y);
      var saveY = S.btn(t("staff.cert.yearsSave"), { id: "cert-years-save" }, "btn-outline");
      saveY.addEventListener("click", function () {
        S.clear(msg); S.busy(saveY, true);
        Api.call("saveCourse", { course: { id: c.id, nameTh: c.nameTh, nameEn: c.nameEn, organiser: c.organiser, startDate: c.startDate,
          endDate: c.endDate, deleteAfter: c.deleteAfter, certYears: Number(years.value) } })
          .then(function (r) { S.busy(saveY, false); c.certYears = r.certYears; App.toast(t("staff.cert.yearsSaved")); },
            function (e) { S.busy(saveY, false); fail(S, msg, e); });
      });
      settings.appendChild(h("div", { class: "staff-row staff-row-end" }, [S.field(t("staff.cert.years"), years, t("staff.cert.yearsHint")), saveY]));

      var file = h("input", { type: "file", id: "cert-tpl-file", accept: "application/pdf,.pdf", class: "exam-input" });
      var up = S.btn(t(c.hasTemplate ? "staff.cert.tplReplace" : "staff.cert.tplUpload"), { id: "cert-tpl-upload" }, c.hasTemplate ? "btn-outline" : "btn-primary");
      up.addEventListener("click", function () {
        S.clear(msg);
        var f = file.files && file.files[0];
        if (!f) return fail(S, msg, { code: "no_file" });
        if (f.size > MAX) return fail(S, msg, { code: "too_big" });
        S.busy(up, true);
        readB64(f).then(function (b64) {
          return App.busy.wrap(Api.call("certTemplate", { courseId: c.id, base64: b64 }, { timeout: 120000 }), { title: t("staff.cert.tplSaving"), inline: function () { return true; } });
        }).then(function (r) {
          S.busy(up, false); c.hasTemplate = r.course.hasTemplate; drawSettings(); App.toast(t("staff.cert.tplSaved"));
        }, function (e) { S.busy(up, false); fail(S, msg, e); });
      });
      var status = h("p", { id: "cert-tpl-status", class: "exam-meta", text: t(c.hasTemplate ? "staff.cert.tplYes" : "staff.cert.tplNo") });
      var row = [up];
      if (c.hasTemplate) {
        var rm = S.btn(t("staff.cert.tplRemove"), { id: "cert-tpl-remove" }, "btn-outline btn-danger");
        rm.addEventListener("click", function () {
          S.clear(msg);
          App.confirm({ title: t("staff.cert.tplRemove"), text: t("staff.cert.tplRemoveText"), ok: t("staff.cert.tplRemove"), danger: true }).then(function (ok) {
            if (!ok) return;
            S.busy(rm, true);
            Api.call("certTemplate", { courseId: c.id, remove: true }).then(function (r) {
              c.hasTemplate = r.course.hasTemplate; drawSettings(); App.toast(t("staff.cert.tplRemoved"));
            }, function (e) { S.busy(rm, false); fail(S, msg, e); });
          });
        });
        row.push(rm);
        /* layout editor (owner 2026-12-17): js/cert-layout.js + pdf.js, loaded on the first click */
        var lay = S.btn(t("staff.cert.layout"), { id: "cert-layout-btn" }, "btn-outline");
        lay.addEventListener("click", function () {
          S.clear(msg); S.busy(lay, true);
          App.loadScript("js/cert-layout.js").then(function () {
            S.busy(lay, false);
            window.CertLayout.open(c, function () { drawSettings(); });
          }, function (e) { S.busy(lay, false); fail(S, msg, e); });
        });
        row.unshift(lay);
      }
      var parts = [h("h4", { text: t("staff.cert.tpl") }), status];
      if (c.hasTemplate) parts.push(h("p", { id: "cert-layout-status", class: "exam-meta", text: t(c.certLayout ? "staff.cert.layoutOwn" : "staff.cert.layoutDefault") }));
      settings.appendChild(h("div", { class: "staff-cert-tpl" }, parts.concat([
        S.field(t("staff.cert.tplFile"), file, t("staff.cert.tplHint")), h("div", { class: "staff-row" }, row)])));
    }

    var certs = [], query = "";
    function load() {
      S.clear(listBox);
      listBox.appendChild(h("p", { class: "muted", text: t("exam.loading") }));
      Api.call("certList", { courseId: c.id }).then(function (list) { certs = list; drawList(); }, function (e) { S.clear(listBox); fail(S, listBox, e); });
    }
    function examName(x) { return App.lang() === "en" ? (x.examEn || x.examTh) : (x.examTh || x.examEn); }
    function drawList() {
      S.clear(listBox);
      listBox.appendChild(h("h4", { text: t("staff.cert.list", { n: certs.length }) }));
      if (!certs.length) { listBox.appendChild(h("p", { id: "cert-none", class: "staff-empty", text: t("staff.cert.none") })); return; }
      var search = h("input", { type: "search", id: "cert-search", class: "exam-input", value: query, autocomplete: "off" });
      var rows = h("div", { class: "staff-cert-rows" });
      search.addEventListener("input", function () { query = search.value; rowsDraw(); });
      listBox.appendChild(S.field(t("staff.cert.search"), search));
      listBox.appendChild(rows);
      function rowsDraw() {
        S.clear(rows);
        var q = query.trim().toLowerCase().replace(/[\s-]/g, "");
        var shown = certs.filter(function (x) {
          if (!q) return true;
          return [x.name, x.email, x.code].some(function (v) { return String(v || "").toLowerCase().replace(/[\s-]/g, "").indexOf(q) > -1; });
        });
        if (!shown.length) { rows.appendChild(h("p", { class: "staff-empty", text: t("staff.cert.noMatch") })); return; }
        rows.appendChild(S.table([t("staff.cert.col.code"), t("staff.cert.col.name"), t("staff.cert.col.exam"), t("staff.cert.col.dates"), t("staff.cert.col.state"), ""],
          shown.map(function (x) { return row(x); })));
      }
      rowsDraw();
    }
    function row(x) {
      var h = UI.h, t = App.t, S = window.Staff.h;
      var acts = h("div", { class: "staff-cert-acts" });
      var name = x.nameRemoved ? h("span", { class: "muted", text: t("staff.cert.nameRemoved") }) : h("span", null, [h("strong", { text: x.name }), x.email ? h("span", { class: "staff-sub", text: " " + x.email }) : null]);
      var dates = day(x.issuedAt) + (x.expiresAt ? " – " + day(x.expiresAt) : "");
      var st = h("span", { class: "exam-chip" + (stateText(x) === App.t("staff.cert.st.valid") ? "" : " cert-chip-off"), text: stateText(x) });
      if (x.state === "revoked" && x.reason) st = h("span", null, [st, h("span", { class: "staff-sub", text: " " + (x.reason === "regrade" ? t("staff.cert.reasonRegrade") : x.reason) })]);
      if (mine && x.state === "valid") {
        var rv = S.btn(t("staff.cert.revoke"), { "data-revoke": x.code, "aria-label": t("staff.cert.revokeFor", { code: x.code }) }, "btn-outline btn-sm btn-danger");
        rv.addEventListener("click", function () { revokeForm(x, acts); });
        acts.appendChild(rv);
      }
      if (S.isAdmin() && !x.nameRemoved) {
        var rn = S.btn(t("staff.cert.removeName"), { "data-remove-name": x.code, "aria-label": t("staff.cert.removeNameFor", { code: x.code }) }, "btn-outline btn-sm");
        rn.addEventListener("click", function () {
          App.confirm({ title: t("staff.cert.removeName"), text: t("staff.cert.removeNameText"), ok: t("staff.cert.removeName"), danger: true }).then(function (ok) {
            if (!ok) return;
            S.busy(rn, true);
            Api.call("removeCertName", { code: x.code }).then(function (r) { replace(r); App.toast(t("staff.cert.nameRemovedToast")); },
              function (e) { S.busy(rn, false); fail(S, msg, e); });
          });
        });
        acts.appendChild(rn);
      }
      return [h("code", { class: "staff-cert-code", text: x.code }), name, examName(x), dates, st, acts];
    }
    function replace(r) { certs = certs.map(function (x) { return x.code === r.code ? r : x; }); drawList(); }
    function revokeForm(x, acts) {
      var h = UI.h, t = App.t, S = window.Staff.h;
      S.clear(acts);
      var reason = h("input", { type: "text", id: "cert-reason", class: "exam-input", maxlength: "200" });
      var go = S.btn(t("staff.cert.revokeGo"), { id: "cert-revoke-go" }, "btn-primary btn-sm btn-danger");
      var back = S.btn(t("staff.cert.revokeCancel"), { id: "cert-revoke-back", onclick: function () { drawList(); } }, "btn-outline btn-sm");
      go.addEventListener("click", function () {
        if (!reason.value.trim()) { reason.focus(); return fail(S, msg, { code: "bad_reason" }); }
        S.clear(msg); S.busy(go, true);
        Api.call("revokeCert", { code: x.code, reason: reason.value.trim() }).then(function (r) { replace(r); App.toast(t("staff.cert.revoked")); },
          function (e) { S.busy(go, false); fail(S, msg, e); });
      });
      acts.appendChild(S.field(t("staff.cert.reason"), reason));
      acts.appendChild(h("div", { class: "staff-row" }, [go, back]));
      reason.focus();
    }
    drawSettings();
    load();
  }

  /* ---------- report tab: official results ---------- */
  function announce(box, r, examId, courseId) {
    var Api = window.ExamApi, S = window.Staff.h, h = UI.h, t = App.t;
    if (!S.canManage(courseId)) return;
    var e = r.exam || {}, card = h("section", { id: "cert-announce", class: "card staff-form" }), msg = S.slot(), sum = h("div", { class: "cert-summary" });
    box.appendChild(card);
    card.appendChild(h("h3", { text: t("staff.ann.title") }));
    if (e.officialAt) {
      card.appendChild(h("p", { id: "ann-done", class: "exam-meta", text: t("staff.ann.done", { date: day(e.officialAt) }) }));
      if (!r.certSync) { card.appendChild(h("p", { class: "hint", text: t("staff.ann.inStep") })); return; }
      card.appendChild(h("p", { id: "cert-resync", class: "notice", text: t("staff.ann.resync", { n: r.certSync }) }));
    } else {
      card.appendChild(h("p", { class: "hint", text: t(e.certMode && e.certMode !== "none" ? "staff.ann.hintCert" : "staff.ann.hint") }));
    }
    var check = S.btn(t(e.officialAt ? "staff.ann.checkAgain" : "staff.ann.check"), { id: "ann-check" }, e.officialAt ? "btn-outline" : "btn-primary");
    card.appendChild(h("div", { class: "staff-row" }, [check]));
    card.appendChild(msg);
    card.appendChild(sum);
    check.addEventListener("click", function () {
      S.clear(msg); S.clear(sum); S.busy(check, true);
      Api.call("announce", { examId: examId }).then(function (p) { S.busy(check, false); summary(p); }, function (err) { S.busy(check, false); fail(S, msg, err); });
    });
    function summary(p) {
      var lines = [t("staff.ann.counts", { pass: p.pass, fail: p.fail, none: p.none })];
      if (p.certMode !== "none" || p.issue || p.revoke || p.replace) lines.push(t("staff.ann.certs", { issue: p.issue, revoke: p.revoke, replace: p.replace }));
      sum.appendChild(h("ul", { id: "ann-summary", class: "staff-lines" }, lines.map(function (x) { return h("li", { text: x }); })));
      var block = "";
      if (p.waiting) block = t("staff.cert.err.not_graded") + " (" + t("staff.ann.waiting", { n: p.waiting }) + ")";
      else if ((p.issue || p.replace) && !p.hasTemplate) block = t("staff.cert.err.no_template");
      if (block) { sum.appendChild(h("p", { id: "ann-blocked", class: "staff-error notice notice-warn", role: "alert", text: block })); return; }
      if (p.official && !p.issue && !p.revoke && !p.replace) { sum.appendChild(h("p", { class: "hint", text: t("staff.ann.inStep") })); return; }
      sum.appendChild(h("p", { class: "hint", text: t(p.official ? "staff.ann.mailLater" : "staff.ann.mailFirst") }));
      var go = S.btn(t(p.official ? "staff.ann.goSync" : "staff.ann.go"), { id: "ann-go" }, "btn-primary");
      sum.appendChild(h("div", { class: "staff-row" }, [go]));
      go.addEventListener("click", function () {
        App.confirm({ title: go.textContent, text: t(p.official ? "staff.ann.confirmSync" : "staff.ann.confirm"), ok: go.textContent }).then(function (ok) {
          if (!ok) return;
          S.busy(go, true);
          App.busy.wrap(Api.call("announce", { examId: examId, go: true }, { timeout: 300000 }), { title: t("staff.ann.sending"), guard: true, inline: function () { return true; } })
            .then(function (out) {
              S.clear(card);
              card.appendChild(h("h3", { text: t("staff.ann.title") }));
              card.appendChild(h("p", { id: "ann-result", class: "notice", text: t("staff.ann.result", { issued: out.issued, revoked: out.revoked, mailed: out.mailed }) +
                (out.mailFailed ? " " + t("staff.ann.mailFailed", { n: out.mailFailed }) : "") }));
              App.toast(t("staff.ann.toast"));
            }, function (err) { S.busy(go, false); fail(S, msg, err); });
        });
      });
    }
  }

  (window.StaffCourseParts = window.StaffCourseParts || []).push(certPart);
  window.StaffCerts = { announce: announce };
})();
