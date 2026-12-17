/* Browser tests of js/certificate.js (owner 2026-12-17): a Certificate of Achievement drawn on a stand-in template (made here with
   pdf-lib — the owner's real template has signatures and is never in the repo). Made-up names only. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach } = require("../lib/exam-backend");

let srv, browser;
/* outside the repo: a content test refuses any PDF inside it (the owner's papers must never be committed) */
const OUT = path.join(os.tmpdir(), "certificate-sample.pdf");

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
});

check("Certificate.pdf: one page, the template kept, name / exam / footer / QR added; Thai name drawn; QR points at the check page", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  await attach(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("http://localhost:8766/#verify");
  await page.waitForSelector("#verify-code");
  const r = await page.evaluate(async () => {
    await window.App.loadScript("js/vendor/pdf-lib.min.js");
    await window.App.loadScript("js/certificate.js");
    const L = window.PDFLib, tpl = await L.PDFDocument.create();
    const pg = tpl.addPage([842.25, 595.5]);
    pg.drawRectangle({ x: 20, y: 20, width: 802.25, height: 555.5, borderColor: L.rgb(0.14, 0.34, 0.62), borderWidth: 3 });
    pg.drawText("CERTIFICATE OF ACHIEVEMENT (stand-in)", { x: 230, y: 480, size: 22, color: L.rgb(0.14, 0.34, 0.62) });
    const template = await tpl.save();
    const data = { code: "K7F3-QD9M-2XHT", name: "นางสาวกนกพร สมมุติ", examTh: "ทดสอบหลังอบรม", examEn: "Post-test",
      parts: [{ th: "ส่วนที่ 1", en: "Rules" }, { th: "ส่วนที่ 3", en: "" }], issuedAt: Date.UTC(2026, 11, 15, 5), expiresAt: Date.UTC(2028, 11, 15, 5), template };
    const bytes = await window.Certificate.pdf(data);
    const back = await L.PDFDocument.load(bytes);
    let images = 0;
    back.context.enumerateIndirectObjects().forEach(([, o]) => { if (o.dict && String(o.dict.get(L.PDFName.of("Subtype"))) === "/Image") images++; });
    let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return { pages: back.getPageCount(), size: [back.getPage(0).getWidth(), back.getPage(0).getHeight()], images, b64: btoa(s),
      url: window.Certificate._checkUrl("K7F3-QD9M-2XHT"), line: window.Certificate._examLine(data) };
  });
  eq(r.pages, 1);
  eq(r.size, [842.25, 595.5]);
  eq(r.images, 8, "name, exam line, footer, 'scan to verify' — each a PNG + its transparency mask");
  eq(r.url, "http://localhost:8766/?verify=K7F3QD9M2XHT#verify");
  eq(r.line, "Post-test \u2014 Rules \u00b7 ส่วนที่ 3");
  fs.writeFileSync(OUT, Buffer.from(r.b64, "base64"));
  eq(errors, []);
  await ctx.close();
});

check("layout (owner 2026-12-17): defaults = the old fixed layout; a saved layout moves, resizes and recolours; anchors by align", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: "block" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  await attach(ctx);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto("http://localhost:8766/#verify");
  await page.waitForSelector("#verify-code");
  const r = await page.evaluate(async () => {
    await window.App.loadScript("js/certificate.js");
    const C = window.Certificate, W = 842.25;
    const L = await C.load().then(() => window.PDFLib);
    const tpl = await L.PDFDocument.create(); tpl.addPage([W, 595.5]);
    const merged = C.layout({ name: { x: 100, y: 400, size: 30, color: "#112233", align: "left" }, foot: { x: 5 } }, W);
    const bytes = await C.pdf({ code: "K7F3-QD9M-2XHT", name: "Somchai Example", examEn: "Post-test", issuedAt: Date.UTC(2026, 11, 15),
      template: await tpl.save(), layout: { qr: { x: 400, y: 300, size: 100, color: "#000000" } } });
    return { def: C.defaults(W), merged,
      left: C.place({ x: 100, align: "left" }, 50), mid: C.place({ x: 100, align: "center" }, 50), right: C.place({ x: 100, align: "right" }, 50),
      pages: (await L.PDFDocument.load(bytes)).getPageCount() };
  });
  eq(r.def, { name: { x: 421.125, y: 290, size: 60, color: "#23569d", align: "center" }, exam: { x: 421.125, y: 235.5, size: 14.5, color: "#23569d", align: "center" },
    foot: { x: 421.125, y: 28, size: 8, color: "#5a78a5", align: "center" }, qr: { x: 780.25, y: 74, size: 64, color: "#23569d" } });
  eq(r.merged.name, { x: 100, y: 400, size: 30, color: "#112233", align: "left" });
  eq(r.merged.foot, r.def.foot, "a broken item falls back to its default");
  eq(r.merged.exam, r.def.exam);
  eq([r.left, r.mid, r.right], [100, 75, 50]);
  eq(r.pages, 1);
  eq(errors, []);
  await ctx.close();
});

check("close browser + server", async () => { await browser.close(); await srv.close(); });

run("e2e/certificate").then(f => process.exit(f ? 1 : 0));
