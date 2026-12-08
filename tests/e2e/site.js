/* Whole-site check with a learner who has data: every page at 390 / 320 / 768 / 1366 px, light and dark —
   no sideways scroll, taps ≥ 44 px, no errors, one visible h1, images have alt, buttons/links/fields have names.
   Also: home "today" + hero for returning learners, the progress page in full, and lessons/words offline. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");

const SHOTS = path.join(__dirname, "../screenshots");
let srv, browser;

function fakeSpeech() {
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  Object.defineProperty(window, "speechSynthesis", { value: {
    getVoices: () => [{ lang: "en-US", name: "Test", localService: true }], cancel() {}, addEventListener() {}, speak() {} } });
}
/* a learner two weeks in */
function seed() {
  if (localStorage.getItem("tl.seeded")) return;
  const key = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const days = [];
  for (let i = 13; i >= 0; i--) if (i !== 5 && i !== 9) { const d = new Date(); d.setDate(d.getDate() - i); days.push(key(d)); }
  const now = Date.now(), day = 86400000;
  const srs = {};
  ["meeting", "deadline", "form", "schedule", "email", "attachment"].forEach((w, i) =>
    srs["work-basics." + w] = { reps: 5, interval: i < 3 ? 37 : 7, ease: 2.3, lapses: 0, due: now + (i < 3 ? 30 : -1) * day, last: now - day });
  ["pool", "lane", "lane-rope"].forEach(w => srs["pool-venue." + w] = { reps: 1, interval: 1, ease: 2.3, lapses: 0, due: now - 1000, last: now - day });
  const set = (k, v) => localStorage.setItem("tl." + k, JSON.stringify(v));
  set("days", days); set("srs", srs); set("srsNew", { day: key(new Date()), count: 3 });
  set("lessons", { "s-03": { done: true, score: 6, n: 7, best: 7, day: days[2] }, "a1-01": { done: true, score: 5, n: 7, best: 5, day: days[6] } });
  set("quiz", { "work-basics": { last: 8, best: 9, n: 10, day: days[8] } });
  set("placement", { level: "A1", start: "A2", gap: false, beyond: false, correct: 14, answered: 18, strong: ["reading"], weak: ["listening"], day: days[0], at: now - 13 * day });
  set("placementLog", [{ level: "S", day: days[0] }, { level: "A1", day: days[7] }]);
  set("tracks", ["aquatics"]); set("lastBackup", now - 3 * day);
  localStorage.setItem("tl.seeded", "1");
}

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 860 }, colorScheme: opts.scheme || "light",
    serviceWorkers: opts.sw ? "allow" : "block", reducedMotion: "reduce" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  await ctx.addInitScript(fakeSpeech);
  if (opts.seed !== false) await ctx.addInitScript(seed);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") page.errors.push(m.text()); });
  return { ctx, page };
}
async function settle(page) {
  await page.waitForFunction(() => !document.querySelector('.panel:not([hidden]) [id$="-root"]:empty'));
  await page.waitForTimeout(150);
}
async function audit(page, label) {
  const r = await page.evaluate(() => {
    const vis = el => { const b = el.getBoundingClientRect(); return (b.width || b.height) && !el.closest("[hidden]") && getComputedStyle(el).visibility !== "hidden"; };
    const name = el => (el.getAttribute("aria-label") || el.textContent || el.getAttribute("title") || "").trim();
    const out = { over: document.documentElement.scrollWidth - window.innerWidth, small: [], noName: [], noAlt: [], noLabel: [], h1: 0 };
    document.querySelectorAll("a, button, select, summary, .seg label, .choice, .check").forEach(el => {
      if (!vis(el) || el.classList.contains("skip-link")) return;
      const b = el.getBoundingClientRect();
      if (b.height < 44 || b.width < 44) out.small.push(name(el).slice(0, 24) + " " + Math.round(b.width) + "x" + Math.round(b.height));
      if ((el.tagName === "A" || el.tagName === "BUTTON") && !name(el)) out.noName.push(el.outerHTML.slice(0, 60));
    });
    document.querySelectorAll("img").forEach(img => { if (!img.hasAttribute("alt")) out.noAlt.push(img.src); });
    document.querySelectorAll("input:not([type=hidden]):not([type=file]), select, textarea").forEach(el => {
      if (!vis(el) && el.type !== "radio" && el.type !== "checkbox") return;
      const labelled = el.getAttribute("aria-label") || (el.id && document.querySelector('label[for="' + el.id + '"]')) || el.closest("label");
      if (!labelled) out.noLabel.push(el.outerHTML.slice(0, 60));
    });
    out.h1 = [...document.querySelectorAll("h1")].filter(vis).length;
    out.lang = document.documentElement.lang;
    return out;
  });
  assert(r.over <= 0, label + ": sideways scroll " + r.over);
  eq(r.small, [], label + ": small tap targets");
  eq(r.noName, [], label + ": buttons/links without a name");
  eq(r.noAlt, [], label + ": images without alt");
  eq(r.noLabel, [], label + ": fields without a label");
  eq(r.h1, 1, label + ": one visible h1");
  eq(r.lang, "th");
}

const ROUTES = ["home", "lessons", "lessons/a1-04", "vocab", "vocab/set/pool-venue", "placement", "progress", "settings", "about", "privacy"];

check("start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

for (const width of [390, 320, 768, 1366]) {
  for (const scheme of ["light", "dark"]) {
    check(`${width}px ${scheme}: every page with learner data passes the layout and accessibility checks`, async () => {
      const { ctx, page } = await newPage({ width, scheme });
      for (const r of ROUTES) {
        await page.goto(srv.url + "?drafts=1#" + r);
        await settle(page);
        await audit(page, `${width} ${scheme} #${r}`);
        if (["home", "progress", "lessons/a1-04"].includes(r)) {
          await page.screenshot({ path: path.join(SHOTS, `site-${width}-${scheme}-${r.replace("/", "_")}.png`), fullPage: true });
        }
      }
      eq(page.errors, [], "no console or page errors");
      await ctx.close();
    });
  }
}

check("returning learner: hero goes to the next lesson; today card lists streak, words and lesson", async () => {
  const { ctx, page } = await newPage();
  await page.goto(srv.url + "?drafts=1#home");
  await page.waitForSelector("#home-today:not([hidden])");
  eq(await page.textContent("#hero-cta"), "เรียนบทต่อไป");
  eq(await page.getAttribute("#hero-cta", "href"), "#lessons/a2-01", "placement says start at A2, so lower lessons are skipped");
  assert((await page.textContent("#hero-note")).includes("ระดับของท่าน: A1"));
  const text = await page.textContent("#today-list");
  assert(text.includes("เรียนต่อเนื่อง 5 วัน"), text);
  assert(text.includes("ถึงรอบ 6 คำ"), "3 work words + 3 pool words due: " + text);
  assert(text.includes("บทต่อไป: อีเมลและข้อความสั้นในงาน"), text);
  assert(!text.includes("ยังไม่ได้วัดระดับ"));
  await ctx.close();
});

check("progress page: calendar, words by set, finished lessons, placement history", async () => {
  const { ctx, page } = await newPage();
  await page.goto(srv.url + "?drafts=1#progress");
  await page.waitForSelector(".cal-grid");
  eq(await page.textContent("#stat-streak"), "5");
  eq(await page.textContent("#stat-words"), "3");
  eq(await page.textContent("#stat-lessons"), "2");
  eq(await page.textContent("#stat-level"), "A1");
  eq(await page.locator(".cal-day.is-on").count(), 12);
  eq(await page.locator(".cal-day.is-today").count(), 1);
  assert((await page.textContent("#progress-detail")).includes("จำได้แล้ว 3 · กำลังจำ 6"));
  assert((await page.textContent("#progress-detail")).includes("แบบทดสอบดีที่สุด 9/10"));
  assert((await page.textContent("#progress-detail")).includes("เรียนจบ 2 จาก 20 บท"));
  eq(await page.locator("#progress-detail .level-badge").textContent(), "A1");
  assert((await page.textContent("#backup-last")).startsWith("สำรองล่าสุด:"));
  eq(page.errors, []);
  await ctx.close();
});

check("after 'delete all progress' the home page is the plain new-visitor page again", async () => {
  const { ctx, page } = await newPage();
  await page.goto(srv.url + "?drafts=1#progress");
  await page.waitForSelector(".cal-grid");
  await page.click("#reset-btn");
  await page.click("#confirm-ok");
  await page.evaluate(() => localStorage.setItem("tl.seeded", "1")); /* keep the seed from coming back */
  await page.goto(srv.url + "?drafts=1#home");
  await page.waitForTimeout(400);
  assert(await page.isHidden("#home-today"));
  eq(await page.getAttribute("#hero-cta", "href"), "#placement");
  await ctx.close();
});

check("offline after the first visit: lessons, word lists and the placement test still open", async () => {
  const { ctx, page } = await newPage({ sw: true, seed: false });
  await page.goto(srv.url + "?drafts=1#home");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 });
  await page.waitForFunction(async () => {
    const keys = await caches.keys(); if (!keys.length) return false;
    const c = await caches.open(keys[0]);
    return !!(await c.match("content/lessons/a1-04.json")) && !!(await c.match("content/placement/test.json"));
  }, null, { timeout: 15000 });
  await ctx.setOffline(true);
  for (const [hash, sel] of [["lessons/a1-04", ".lesson-h"], ["vocab/set/pool-venue", ".word"], ["placement", "#placement-start"]]) {
    await page.goto(srv.url + "?drafts=1#" + hash);
    await page.waitForSelector(sel, { timeout: 10000 });
  }
  await ctx.setOffline(false);
  await ctx.close();
});

check("main font is TH Sarabun New (owner 2026-12-07); Ekkamai Vibe only for display text; Sarabun covers the rest", async () => {
  const { ctx, page } = await newPage({ seed: false });
  await page.goto(srv.url + "#home");
  await page.waitForFunction(() => document.fonts.status === "loaded");
  const r = await page.evaluate(async () => {
    await document.fonts.load('400 16px "TH Sarabun New"', "ภาษาอังกฤษ English");
    await document.fonts.load('700 16px "TH Sarabun New"', "ภาษา");
    const fam = f => f.family.replace(/"/g, "");
    return {
      family: getComputedStyle(document.body).fontFamily,
      button: getComputedStyle(document.querySelector(".btn")).fontFamily,
      brand: getComputedStyle(document.querySelector(".brand-top")).fontFamily,
      thai: document.fonts.check('16px "TH Sarabun New"', "ภาษาไทย"),
      bold: [...document.fonts].some(f => fam(f) === "TH Sarabun New" && f.weight === "600 900" && f.status === "loaded"),
      sized: [...document.fonts].filter(f => fam(f) === "TH Sarabun New").every(f => f.sizeAdjust === "147%"),
      dotCovered: [...document.fonts].filter(f => fam(f) === "Ekkamai Vibe").every(f => !/00B7|0080-00FF/i.test(f.unicodeRange))
    };
  });
  assert(r.family.startsWith('"TH Sarabun New"'), r.family);
  assert(r.button.startsWith('"TH Sarabun New"'), "buttons: " + r.button);
  assert(r.brand.startsWith('"Ekkamai Vibe"'), "brand: " + r.brand);
  assert(r.thai && r.bold && r.sized, JSON.stringify(r));
  assert(r.dotCovered, "U+00B7 must not be in Ekkamai Vibe's range");
  await ctx.close();
});

check("close", async () => { await browser.close(); await srv.close(); });
run("e2e/site").then(f => process.exit(f ? 1 : 0));
