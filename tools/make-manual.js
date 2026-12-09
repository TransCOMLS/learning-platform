#!/usr/bin/env node
/* Prints docs/manual/exam-manual.html to docs/manual/exam-manual.pdf (A4, with page numbers);
   --en: exam-manual-en.html → exam-manual-en.pdf. Pictures come from `node tools/manual-shots.js [--en]`.
   Usage: node tools/make-manual.js [--en] */
const path = require("path");
const { chromium } = require("playwright");
const server = require("../tests/lib/server");

const NAME = process.argv.includes("--en") ? "exam-manual-en" : "exam-manual";

(async () => {
  const srv = await server.start(8768);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(srv.url + "docs/manual/" + NAME + ".html", { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const missing = await page.evaluate(() => [...document.images].filter(i => !i.complete || !i.naturalWidth).map(i => i.getAttribute("src")));
    if (missing.length) throw new Error("missing pictures: " + missing.join(", "));
    const out = path.join(__dirname, "..", "docs", "manual", NAME + ".pdf");
    await page.pdf({
      path: out, format: "A4", printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: '<div style="width:100%;font-size:9px;color:#556070;padding:0 16mm;display:flex;justify-content:space-between;font-family:sans-serif">' +
        '<span>TransCOM Learning Platform</span><span class="pageNumber"></span></div>'
    });
    console.log("wrote " + path.relative(process.cwd(), out));
  } finally {
    await browser.close();
    srv.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
