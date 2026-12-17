/* certificate.js — draws a Certificate of Achievement in the browser (owner 2026-12-17): the course's template PDF (from certData)
   + the holder's name, the exam line, the number / dates footer and a QR to the check page. Nothing leaves the page.
   Text is drawn on a canvas and placed as a picture, so Thai names keep their vowels and tone marks in the right place without
   a font-shaping library: Carlito (OFL, css/fonts/carlito-*.woff2) for Latin, the site's Sarabun Bold for Thai.
   Layout (template 842.25 × 595.5 pt, owner's file): name 60 pt bold centred, ≤ 700 pt wide, baseline 290; exam line 14.5 pt at
   235.5; QR 64 pt at x = W − 94, y = 42; footer 8 pt at 28. Colour of the template's text rgb(35, 86, 157).
   Certificate.pdf(data) → Promise<Uint8Array>; Certificate.download(code) asks certData and saves the file. */
(function () {
  "use strict";
  var App = window.App;
  var BLUE = [35, 86, 157], MUTE = [90, 120, 165], SCALE = 4; /* canvas pixels per point */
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
      var L = window.PDFLib, rgb = L.rgb, col = function (c) { return rgb(c[0] / 255, c[1] / 255, c[2] / 255); };
      var foot = "Certificate No. " + d.code + "   \u00b7   Issued " + longDate(d.issuedAt) + (d.expiresAt ? "   \u00b7   Valid until " + longDate(d.expiresAt) : "");
      return Promise.all([
        L.PDFDocument.load(typeof d.template === "string" ? bytesOf(d.template) : d.template),
        textPng(d.name || "", 60, 700, BLUE, 700),
        textPng(examLine(d), 14.5, 400, BLUE, 700),
        textPng(foot, 8, 400, MUTE, 560),
        textPng("Scan to verify", 7, 400, MUTE, 0)
      ]).then(function (r) {
        var doc = r[0], page = doc.getPage(0), W = page.getWidth();
        function put(t, x, baseline) {
          return doc.embedPng(t.png).then(function (img) { page.drawImage(img, { x: x, y: baseline - t.down, width: t.w, height: t.h }); });
        }
        var q = 64, x0 = W - 94, y0 = 42, m = window.QR.matrix(checkUrl(d.code)), cell = q / (m.size + 2);
        page.drawRectangle({ x: x0, y: y0, width: q, height: q, color: rgb(1, 1, 1) });
        for (var y = 0; y < m.size; y++) for (var x = 0; x < m.size; x++) {
          if (m.dark(x, y)) page.drawRectangle({ x: x0 + (x + 1) * cell, y: y0 + q - (y + 2) * cell, width: cell + 0.05, height: cell + 0.05, color: col(BLUE) });
        }
        return Promise.all([
          put(r[1], (W - r[1].w) / 2, 290),
          put(r[2], (W - r[2].w) / 2, 235.5),
          put(r[3], (W - r[3].w) / 2, 28),
          put(r[4], x0 + (q - r[4].w) / 2, y0 - 9)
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

  window.Certificate = { pdf: pdf, download: download, _checkUrl: checkUrl, _examLine: examLine };
})();
