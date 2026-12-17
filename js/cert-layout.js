/* cert-layout.js — certificate text layout editor (owner 2026-12-17; spec docs/superpowers/specs/2026-12-17-cert-layout-design.md).
   Course page → certificates card → "จัดตำแหน่งข้อความ" (admins + the course's managers, only with a template): a full-screen
   dialog with the template's first page (pdf.js, js/vendor/pdf.min.js, loaded only here) and four boxes — name, exam line, QR,
   footer — dragged with mouse / touch or moved with the arrow keys (1 pt, Shift 10 pt), snapping to the page's centre line.
   Side panel: size, align, colour (swatches + any colour), X / Y in points; undo, reset, "try a long name", preview PDF (the real
   template + sample data, drawn by Certificate.pdf exactly as examinees get it), save (action certLayout; the defaults save as null).
   Coordinates follow certificate.js: points from the bottom-left, text x = anchor by align, y = baseline; QR x, y = centre.
   window.CertLayout.open(course, onDone) — onDone(course) after a save. */
(function () {
  "use strict";
  var App = window.App, UI = window.UI, h = UI.h, t = App.t;
  var ITEMS = ["name", "exam", "qr", "foot"], WEIGHT = { name: 700, exam: 400, foot: 400 };
  var COLORS = ["#23569d", "#01417b", "#1d2433", "#7a5710", "#9b1c31", "#ffffff"];
  var SNAP = 8, RENDER_W = 1800;
  var pdfjsReady = null;

  function loadPdfjs() {
    if (!pdfjsReady) pdfjsReady = App.loadScript("js/vendor/pdf.min.js").then(function () {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = "js/vendor/pdf.worker.min.js";
      return window.pdfjsLib;
    }).catch(function (e) { pdfjsReady = null; throw e; });
    return pdfjsReady;
  }
  function bytesOf(b64) {
    var s = atob(b64), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function r1(v) { return Math.round(v * 10) / 10; }

  /* the template's first page → {canvas, W, H}; a page pdf.js cannot draw → a blank page of the same size (from pdf-lib) */
  function render(bytes) {
    return loadPdfjs().then(function (lib) {
      return lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    }).then(function (doc) { return doc.getPage(1); }).then(function (pg) {
      var v1 = pg.getViewport({ scale: 1 }), scale = RENDER_W / v1.width, v = pg.getViewport({ scale: scale });
      var c = document.createElement("canvas");
      c.width = Math.round(v.width); c.height = Math.round(v.height);
      return pg.render({ canvasContext: c.getContext("2d"), viewport: v }).promise.then(function () { return { canvas: c, W: v1.width, H: v1.height }; });
    }).catch(function () {
      return window.PDFLib.PDFDocument.load(bytes).then(function (d) { var p = d.getPage(0); return { canvas: null, W: p.getWidth(), H: p.getHeight() }; },
        function () { return { canvas: null, W: 842.25, H: 595.5 }; });
    });
  }

  function open(course, onDone) {
    var Api = window.ExamApi, C, W = 842.25, H = 595.5, L, DEF, cur = "name", hist = [], dirty = false, drag = null, sliding = false;
    var bytes = null, els = {}, sample = {};
    var meas = document.createElement("canvas").getContext("2d");

    var title = h("h2", { id: "cl-title", text: t("cl.title") });
    var closeBtn = h("button", { type: "button", id: "cl-close", class: "btn btn-outline btn-sm", text: t("cl.close") });
    var stage = h("div", { id: "cl-stage", class: "cl-stage", role: "group", "aria-label": t("cl.stage") });
    var guide = h("div", { class: "cl-guide", "aria-hidden": "true" });
    var loading = h("p", { id: "cl-loading", class: "cl-loading", text: t("cl.loading") });
    stage.appendChild(loading);
    var longBox = h("input", { type: "checkbox", id: "cl-long" });
    var preview = h("button", { type: "button", id: "cl-preview", class: "btn btn-outline", text: t("cl.preview"), disabled: true });
    var undo = h("button", { type: "button", id: "cl-undo", class: "btn btn-outline", text: t("cl.undo"), disabled: true });
    var note = h("p", { id: "cl-note", class: "hint", hidden: true });
    var items = h("ul", { id: "cl-items", class: "cl-items" });
    var props = h("div", { id: "cl-props" });
    var dirtyP = h("p", { id: "cl-dirty", class: "cl-dirty", hidden: true, text: t("cl.dirty") });
    var save = h("button", { type: "button", id: "cl-save", class: "btn btn-primary", text: t("cl.save"), disabled: true });
    var reset = h("button", { type: "button", id: "cl-reset", class: "btn btn-outline", text: t("cl.reset"), disabled: true });
    var msg = h("p", { id: "cl-msg", class: "cl-msg", role: "status" });

    var dlg = h("dialog", { id: "cl-dialog", class: "dialog cl-dialog", "aria-labelledby": "cl-title" }, [
      h("div", { class: "cl-head" }, [h("div", {}, [title, h("p", { class: "hint", text: t("cl.lead") })]), closeBtn]),
      h("div", { class: "cl-grid" }, [
        h("div", { class: "cl-card" }, [stage, h("div", { class: "cl-tools" }, [preview, undo,
          h("label", { class: "cl-check", for: "cl-long" }, [longBox, t("cl.long")])]), h("p", { class: "hint", text: t("cl.hint") }), note]),
        h("div", { class: "cl-card cl-panel" }, [h("h3", { text: t("cl.items") }), items, props, dirtyP,
          h("div", { class: "cl-acts" }, [save, reset]), msg])
      ])
    ]);
    document.body.appendChild(dlg);
    App.openDialog(dlg);
    closeBtn.focus();

    function say(k) { msg.textContent = k ? t(k) : ""; }
    function setDirty(v) { dirty = v; dirtyP.hidden = !v; undo.disabled = !hist.length; }
    function snap() { hist.push(JSON.stringify(L)); if (hist.length > 50) hist.shift(); setDirty(true); }
    function sc() { return stage.clientWidth / W || 1; }
    function text(k) {
      if (k === "name") return longBox.checked ? t("cl.sampleLong") : t("cl.sampleName");
      return sample[k];
    }

    function mk(k) {
      var b = h("div", { id: "cl-box-" + k, class: "cl-box" + (k === "qr" ? " cl-qr" : ""), tabindex: "0", role: "button",
        "aria-label": t("cl.boxAria", { item: t("cl.item." + k) }) }, [h("span", { class: "cl-tag", "aria-hidden": "true", text: t("cl.item." + k) }),
        h("span", { class: "cl-tx" })]);
      stage.appendChild(b);
      els[k] = b;
      b.addEventListener("pointerdown", function (e) { start(e, k); });
      b.addEventListener("focus", function () { if (cur !== k) pick(k); });
      b.addEventListener("keydown", function (e) { key(e, k); });
    }
    function qrSvg(color) {
      var m = window.QR.matrix(sample.url), n = m.size + 2, r = "";
      for (var y = 0; y < m.size; y++) for (var x = 0; x < m.size; x++) if (m.dark(x, y)) r += "M" + (x + 1) + " " + (y + 1) + "h1.05v1.05h-1.05z";
      return '<svg viewBox="0 0 ' + n + " " + n + '" width="100%" height="100%" aria-hidden="true"><rect width="' + n + '" height="' + n +
        '" fill="#fff"/><path fill="' + color + '" d="' + r + '"/></svg>';
    }
    function draw(k) {
      var o = L[k], b = els[k], s = sc(), tx = b.lastChild;
      b.classList.toggle("is-sel", k === cur);
      if (k === "qr") {
        var q = o.size * s;
        b.style.width = q + "px"; b.style.height = q + "px";
        b.style.left = (o.x - o.size / 2) * s + "px"; b.style.top = (H - o.y - o.size / 2) * s + "px";
        tx.innerHTML = qrSvg(o.color);   // built from numbers and a checked #rrggbb only
        return;
      }
      var size = o.size, str = text(k), max = window.Certificate.maxW[k];
      function font(z) { return WEIGHT[k] + " " + z + "px CertCarlito, Sarabun, sans-serif"; }
      meas.font = font(size);
      while (meas.measureText(str).width > max && size > 6) { size -= 0.5; meas.font = font(size); }
      var w = meas.measureText(str).width, left = window.Certificate.place(o, w);
      tx.textContent = str;
      tx.style.font = font(size * s);
      tx.style.color = o.color;
      b.style.left = (left - 4) * s + "px"; b.style.width = (w + 8) * s + "px";
      b.style.top = (H - o.y - size * 0.85) * s + "px"; b.style.height = size * 1.15 * s + "px";
    }
    function all() { ITEMS.forEach(draw); }

    function start(e, k) {
      if (e.button) return;
      e.preventDefault();
      if (cur !== k) pick(k);
      els[k].focus();
      snap();
      drag = { k: k, px: e.clientX, py: e.clientY, x: L[k].x, y: L[k].y, s: sc() };
      try { els[k].setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
      els[k].classList.add("is-drag");
    }
    stage.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var o = L[drag.k], x = drag.x + (e.clientX - drag.px) / drag.s, y = drag.y - (e.clientY - drag.py) / drag.s;
      var near = Math.abs(x - W / 2) < SNAP && (drag.k === "qr" || o.align === "center");
      if (near) x = W / 2;
      guide.classList.toggle("is-on", near);
      o.x = Math.round(Math.max(0, Math.min(W, x)) * 2) / 2;
      o.y = Math.round(Math.max(0, Math.min(H, y)) * 2) / 2;
      draw(drag.k); nums();
    });
    function end() { if (!drag) return; els[drag.k].classList.remove("is-drag"); drag = null; guide.classList.remove("is-on"); list(); }
    stage.addEventListener("pointerup", end);
    stage.addEventListener("pointercancel", end);
    function key(e, k) {
      var st = e.shiftKey ? 10 : 1, m = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, st], ArrowDown: [0, -st] }[e.key];
      if (!m) return;
      e.preventDefault();
      snap();
      L[k].x = r1(Math.max(0, Math.min(W, L[k].x + m[0])));
      L[k].y = r1(Math.max(0, Math.min(H, L[k].y + m[1])));
      draw(k); nums();
    }
    function pick(k) { cur = k; all(); list(); panel(); }

    function list() {
      UI.clear(items);
      ITEMS.forEach(function (k) {
        var b = h("button", { type: "button", id: "cl-item-" + k, "aria-pressed": String(k === cur) },
          [h("span", { text: t("cl.item." + k) }), h("small", { text: t("cl.pt", { n: L[k].size }) })]);
        b.addEventListener("click", function () { pick(k); els[k].focus(); });
        items.appendChild(h("li", {}, [b]));
      });
    }
    function change(f) { snap(); f(); draw(cur); list(); nums(); }
    function panel() {
      UI.clear(props);
      var o = L[cur], isQ = cur === "qr", lo = isQ ? 20 : 4, hi = isQ ? 200 : 120;
      var range = h("input", { type: "range", id: "cl-size", min: lo, max: hi, step: "0.5", value: o.size, "aria-label": t(isQ ? "cl.sizeQr" : "cl.size") });
      var num = h("input", { type: "number", id: "cl-size-n", class: "exam-input cl-num", min: lo, max: hi, step: "0.5", value: o.size, "aria-label": t("cl.sizeN") });
      range.addEventListener("input", function () {
        if (!sliding) { snap(); sliding = true; }
        L[cur].size = Number(range.value); num.value = range.value; draw(cur);
      });
      range.addEventListener("change", function () { sliding = false; list(); });
      num.addEventListener("change", function () {
        var v = Number(num.value);
        if (!isFinite(v) || v < lo || v > hi) { num.value = L[cur].size; return; }
        change(function () { L[cur].size = v; }); range.value = v;
      });
      props.appendChild(h("div", { class: "cl-field" }, [h("label", { for: "cl-size", text: t(isQ ? "cl.sizeQr" : "cl.size") }),
        h("div", { class: "cl-row" }, [range, num])]));
      if (!isQ) {
        props.appendChild(h("div", { class: "cl-field" }, [h("span", { class: "cl-lab", id: "cl-align-lab", text: t("cl.align") }),
          h("div", { class: "cl-align", role: "group", "aria-labelledby": "cl-align-lab" }, ["left", "center", "right"].map(function (a) {
            var b = h("button", { type: "button", id: "cl-align-" + a, "aria-pressed": String(o.align === a), text: t("cl.align." + a) });
            b.addEventListener("click", function () { change(function () { L[cur].align = a; }); panel(); });
            return b;
          }))]));
      }
      var own = h("input", { type: "color", id: "cl-color", value: o.color });
      own.addEventListener("change", function () { change(function () { L[cur].color = own.value.toLowerCase(); }); panel(); });
      props.appendChild(h("div", { class: "cl-field" }, [h("span", { class: "cl-lab", text: t("cl.color") }),
        h("div", { class: "cl-sw" }, COLORS.map(function (c, i) {
          var b = h("button", { type: "button", id: "cl-color-" + i, "aria-label": t("cl.colorN", { c: c }), "aria-pressed": String(o.color === c), style: "background:" + c });
          b.addEventListener("click", function () { change(function () { L[cur].color = c; }); panel(); });
          return b;
        }).concat([h("label", { for: "cl-color", class: "cl-own" }, [own, t("cl.colorOwn")])]))]));
      function pos(id, axis, max) {
        var inp = h("input", { type: "number", id: id, class: "exam-input cl-num", min: "0", max: String(r1(max)), step: "0.5", value: o[axis] });
        inp.addEventListener("change", function () {
          var v = Number(inp.value);
          if (!isFinite(v) || v < 0 || v > max) { inp.value = L[cur][axis]; return; }
          change(function () { L[cur][axis] = v; });
        });
        return h("label", { for: id, class: "cl-pos-f" }, [h("span", { text: t("cl." + axis) }), inp]);
      }
      props.appendChild(h("div", { class: "cl-field" }, [h("span", { class: "cl-lab", text: t("cl.pos") }),
        h("div", { class: "cl-pos" }, [pos("cl-x", "x", W), pos("cl-y", "y", H)])]));
    }
    function nums() {
      var x = document.getElementById("cl-x"), y = document.getElementById("cl-y");
      if (x) { x.value = L[cur].x; y.value = L[cur].y; }
      var s = document.getElementById("cl-size"), n = document.getElementById("cl-size-n");
      if (s && !sliding) { s.value = L[cur].size; n.value = L[cur].size; }
    }

    undo.addEventListener("click", function () {
      if (!hist.length) return;
      L = JSON.parse(hist.pop()); all(); list(); panel(); setDirty(true); say("cl.undone");
    });
    reset.addEventListener("click", function () { snap(); L = clone(DEF); all(); list(); panel(); say("cl.resetDone"); });
    longBox.addEventListener("change", function () { draw("name"); });
    save.addEventListener("click", function () {
      say(""); window.Staff.h.busy(save, true);
      Api.call("certLayout", { courseId: course.id, layout: same(L, DEF) ? null : L }).then(function (r) {
        window.Staff.h.busy(save, false);
        course.certLayout = r.course.certLayout;
        hist = []; setDirty(false); say("cl.saved"); App.toast(t("cl.saved"));
        if (onDone) onDone(course);
      }, function (e) { window.Staff.h.busy(save, false); msg.textContent = window.Staff.h.errText ? window.Staff.h.errText(e) : t("exam.offline"); });
    });
    preview.addEventListener("click", function () {
      say(""); window.Staff.h.busy(preview, true);
      window.Certificate.pdf({ code: sample.code, name: text("name"), examEn: sample.exam, issuedAt: sample.issued, expiresAt: sample.expires,
        template: bytes, layout: L }).then(function (out) {
        window.Staff.h.busy(preview, false);
        var url = URL.createObjectURL(new Blob([out], { type: "application/pdf" })), a = h("a", { href: url, download: "certificate-preview.pdf" });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        say("cl.previewed");
      }, function () { window.Staff.h.busy(preview, false); say("cl.previewFail"); });
    });

    function close() { App.closeDialog(dlg, function () { window.removeEventListener("resize", all); dlg.remove(); }); }
    function tryClose() {
      if (!dirty) return close();
      App.confirm({ title: t("cl.leave"), text: t("cl.leaveText"), ok: t("cl.leaveOk"), danger: true }).then(function (ok) { if (ok) close(); });
    }
    closeBtn.addEventListener("click", tryClose);
    dlg.addEventListener("cancel", function (e) { e.preventDefault(); if (!drag) tryClose(); });

    App.loadScript("js/certificate.js").then(function () {
      C = window.Certificate;
      return Promise.all([C.load(), Api.call("certTemplateFile", { courseId: course.id }, { timeout: 120000 })]);
    }).then(function (r) {
      bytes = bytesOf(r[1].base64);
      return render(bytes);
    }).then(function (pg) {
      W = pg.W; H = pg.H;
      DEF = C.defaults(W);
      L = C.layout(course.certLayout, W);
      var now = Date.now(), years = Number(course.certYears) || 0;
      sample = { code: "ABCD-EFGH-JKMN", exam: t("cl.sampleExam"), issued: now, url: C.checkUrl("ABCD-EFGH-JKMN") };
      if (years) { var d = new Date(now); d.setFullYear(d.getFullYear() + years); sample.expires = d.getTime(); }
      sample.exam = C.examLine({ examEn: sample.exam });
      sample.foot = C.footLine({ code: sample.code, issuedAt: sample.issued, expiresAt: sample.expires });
      loading.remove();
      stage.style.aspectRatio = W + " / " + H;
      if (pg.canvas) { pg.canvas.className = "cl-tpl"; pg.canvas.setAttribute("aria-hidden", "true"); stage.appendChild(pg.canvas); }
      else { note.hidden = false; note.textContent = t("cl.noRender"); }
      stage.appendChild(guide);
      ITEMS.forEach(mk);
      [preview, save, reset].forEach(function (b) { b.disabled = false; });
      window.addEventListener("resize", all);
      list(); panel(); all();
    }).catch(function (e) {
      loading.textContent = window.Staff.h.errText ? window.Staff.h.errText(e) : t("exam.offline");
      loading.setAttribute("role", "alert");
    });
    return dlg;
  }

  window.CertLayout = { open: open };
})();
