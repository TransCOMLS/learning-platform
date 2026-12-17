/* certificate.js — draws a Certificate of Achievement in the browser (owner 2026-12-17): the course's template PDF (from certData)
   + the holder's name, the exam line, the number / dates footer and a QR to the check page. Nothing leaves the page.
   Text is drawn on a canvas and placed as a picture, so Thai names keep their vowels and tone marks in the right place without
   a font-shaping library: Carlito (OFL, css/fonts/carlito-*.woff2) for Latin, the site's Sarabun Bold for Thai.
   Layout: the course's saved one (data.layout, from the layout editor js/cert-layout.js) item by item over the defaults, which are
   the first fixed layout (template 842.25 × 595.5 pt): name 60 pt bold centred, ≤ 700 pt wide, baseline 290; exam line 14.5 pt at
   235.5; QR 64 pt centred at (W − 62, 74); footer 8 pt at 28. Points from the bottom-left; text x = anchor by align, y = baseline.
   Certificate.pdf(data) → Promise<Uint8Array>; Certificate.download(code) asks certData and saves the file;
   defaults(W) / layout(saved, W) / place(item, width) are shared with the editor. */
(function () {
  "use strict";
  var App = window.App;
  var SCALE = 4; /* canvas pixels per point */
  var MAXW = { name: 700, exam: 700, foot: 560 };

  function defaults(W) {
    var c = W / 2;
    return { name: { x: c, y: 290, size: 60, color: "#23569d", align: "center" }, exam: { x: c, y: 235.5, size: 14.5, color: "#23569d", align: "center" },
      foot: { x: c, y: 28, size: 8, color: "#5a78a5", align: "center" }, qr: { x: W - 62, y: 74, size: 64, color: "#23569d" } };
  }
  function okNum(v, lo, hi) { return typeof v === "number" && isFinite(v) && v >= lo && v <= hi; }
  /* the saved layout item by item over the defaults; an item with any bad value keeps its default (same rule as Code.gs) */
  function layout(saved, W) {
    var out = defaults(W);
    Object.keys(out).forEach(function (k) {
      var it = saved && saved[k], qr = k === "qr";
      if (!it || !okNum(it.x, 0, 2000) || !okNum(it.y, 0, 2000) || !okNum(it.size, qr ? 20 : 4, qr ? 200 : 120)) return;
      if (!/^#[0-9a-fA-F]{6}$/.test(String(it.color))) return;
      if (!qr && ["left", "center", "right"].indexOf(it.align) < 0) return;
      out[k] = qr ? { x: it.x, y: it.y, size: it.size, color: it.color.toLowerCase() }
        : { x: it.x, y: it.y, size: it.size, color: it.color.toLowerCase(), align: it.align };
    });
    return out;
  }
  /* left edge of a text of width w anchored at item.x */
  function place(item, w) { return item.align === "left" ? item.x : item.align === "right" ? item.x - w : item.x - w / 2; }
  function rgbOf(hex) { var n = parseInt(String(hex).slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  var ready = null;

  function load() {
    if (ready) return ready;
    var fonts = [["CertCarlito", "css/fonts/carlito-400.woff2", "400"], ["CertCarlito", "css/fonts/carlito-700.woff2", "700"]];
    ready = Promise.all([App.loadScript("js/vendor/pdf-lib.min.js"), App.loadScript("js/qr.js")].concat(fonts.map(function (f) {
      var face = new FontFace(f[0], "url(" + f[1] + ")", { weight: f[2] });
      return face.load().then(function (x) { document.fonts.add(x); });
    })).concat([document.fonts.load("700 20px Sarabun", "ก่ำ"), document.fonts.load("400 20px Sarabun", "ก่ำ")]))
      .catch(function (e) { ready = null; throw e; });
    return ready;
  }

  /* one line of text → a transparent PNG and its size in points; shrinks until it fits maxW */
  function textPng(text, size, weight, color, maxW) {
    var c = document.createElement("canvas"), g = c.getContext("2d");
    function font(s) { return weight + " " + (s * SCALE) + "px CertCarlito, Sarabun, sans-serif"; }
    g.font = font(size);
    while (maxW && g.measureText(text).width / SCALE > maxW && size > 6) { size -= 0.5; g.font = font(size); }
    var m = g.measureText(text);
    /* room for Thai marks above and below the line: the font's own box, or a generous guess */
    var up = Math.ceil(Math.max(m.fontBoundingBoxAscent || 0, m.actualBoundingBoxAscent || 0, size * SCALE * 1.05));
    var down = Math.ceil(Math.max(m.fontBoundingBoxDescent || 0, m.actualBoundingBoxDescent || 0, size * SCALE * 0.4));
    c.width = Math.ceil(m.width) + 4; c.height = up + down;
    g = c.getContext("2d");
    g.font = font(size);
    g.fillStyle = "rgb(" + color.join(",") + ")";
    g.textBaseline = "alphabetic";
    g.fillText(text, 2, up);
    return new Promise(function (resolve) { c.toBlob(resolve, "image/png"); }).then(function (b) { return b.arrayBuffer(); }).then(function (buf) {
      return { png: new Uint8Array(buf), w: c.width / SCALE, h: c.height / SCALE, down: down / SCALE, size: size };
    });
  }

  function longDate(v) {
    return new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  }
  function examLine(d) {
    var ex = d.examEn || d.examTh || "";
    if (d.parts && d.parts.length) ex += " \u2014 " + d.parts.map(function (p) { return p.en || p.th; }).join(" \u00b7 ");
    return ex;
  }
  function footLine(d) {
    return "Certificate No. " + d.code + "   \u00b7   Issued " + longDate(d.issuedAt) + (d.expiresAt ? "   \u00b7   Valid until " + longDate(d.expiresAt) : "");
  }
  function checkUrl(code) {
    return location.origin + location.pathname + "?verify=" + String(code).replace(/-/g, "") + "#verify";
  }
  function bytesOf(b64) {
    var s = atob(b64), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  function pdf(d) {
    return load().then(function () {
      return window.PDFLib.PDFDocument.load(typeof d.template === "string" ? bytesOf(d.template) : d.template);
    }).then(function (doc) {
      var L = window.PDFLib, rgb = L.rgb, page = doc.getPage(0), W = page.getWidth(), lay = layout(d.layout, W);
      var foot = footLine(d);
      return Promise.all([
        textPng(d.name || "", lay.name.size, 700, rgbOf(lay.name.color), MAXW.name),
        textPng(examLine(d), lay.exam.size, 400, rgbOf(lay.exam.color), MAXW.exam),
        textPng(foot, lay.foot.size, 400, rgbOf(lay.foot.color), MAXW.foot),
        textPng("Scan to verify", Math.max(4, lay.qr.size * 7 / 64), 400, rgbOf(lay.foot.color), 0)
      ]).then(function (r) {
        function put(t, x, baseline) {
          return doc.embedPng(t.png).then(function (img) { page.drawImage(img, { x: x, y: baseline - t.down, width: t.w, height: t.h }); });
        }
        var Q = lay.qr, q = Q.size, x0 = Q.x - q / 2, y0 = Q.y - q / 2, m = window.QR.matrix(checkUrl(d.code)), cell = q / (m.size + 2);
        var qc = rgbOf(Q.color), dark = rgb(qc[0] / 255, qc[1] / 255, qc[2] / 255);
        page.drawRectangle({ x: x0, y: y0, width: q, height: q, color: rgb(1, 1, 1) });
        for (var y = 0; y < m.size; y++) for (var x = 0; x < m.size; x++) {
          if (m.dark(x, y)) page.drawRectangle({ x: x0 + (x + 1) * cell, y: y0 + q - (y + 2) * cell, width: cell + 0.05, height: cell + 0.05, color: dark });
        }
        return Promise.all([
          put(r[0], place(lay.name, r[0].w), lay.name.y),
          put(r[1], place(lay.exam, r[1].w), lay.exam.y),
          put(r[2], place(lay.foot, r[2].w), lay.foot.y),
          put(r[3], Q.x - r[3].w / 2, y0 - 9 * q / 64)
        ]).then(function () {
          doc.setTitle("Certificate of Achievement " + d.code);
          doc.setProducer("TransCOM Learning Platform");
          return doc.save();
        });
      });
    });
  }

  function save(bytes, name) {
    var url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
    var a = document.createElement("a");
    a.href = url; a.download = name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  /* the holder's download button: certData → draw → save as certificate-XXXX-XXXX-XXXX.pdf */
  function download(code) {
    return window.ExamApi.call("certData", { code: code }, { timeout: 120000 }).then(pdf).then(function (bytes) {
      save(bytes, "certificate-" + code + ".pdf");
      return bytes;
    });
  }

  window.Certificate = { pdf: pdf, download: download, load: load, defaults: defaults, layout: layout, place: place, rgb: rgbOf, maxW: MAXW, footLine: footLine, examLine: examLine, checkUrl: checkUrl,
    _checkUrl: checkUrl, _examLine: examLine };
})();
