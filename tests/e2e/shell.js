/* Browser tests of the app shell at 390 / 320 / 768 / 1366 px, light and dark:
   no sideways scroll, tap targets ≥ 44 px, theme before first paint, routes, menu,
   backup/restore, blocked storage, offline after first visit, and service-worker updates. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");

const SHOTS = path.join(__dirname, "../screenshots");
const WIDTHS = [390, 320, 768, 1366];
const THEMES = ["light", "dark"];
const ROUTES = ["home", "lessons", "vocab", "placement", "progress", "settings", "about", "privacy", "exam", "staff"];
let srv, browser;

async function newPage(opts = {}) {
  const ctx = await browser.newContext({
    viewport: { width: opts.width || 390, height: opts.height || 800 },
    colorScheme: opts.scheme || "light",
    serviceWorkers: opts.sw ? "allow" : "block",
    acceptDownloads: true,
    reducedMotion: "reduce"
  });
  /* never reach outside the local server */
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") page.errors.push(m.text()); });
  if (opts.init) await ctx.addInitScript(opts.init);
  return { ctx, page };
}
async function go(page, route) {
  await page.goto(srv.url + "#" + route);
  await page.waitForFunction(r => {
    const p = document.querySelector('[data-route="' + r + '"]');
    return p && !p.hidden && document.querySelector("h1") && window.App;
  }, route);
}

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    check(`${width}px ${theme}: every page fits, no sideways scroll, taps ≥ 44 px, no errors`, async () => {
      const { ctx, page } = await newPage({ width, scheme: theme });
      for (const r of ROUTES) {
        await go(page, r);
        eq(await page.getAttribute("html", "data-theme"), theme, "auto theme follows device");
        const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert(over <= 0, `${r}: horizontal overflow ${over}px`);
        const small = await page.evaluate(() => {
          const bad = [];
          document.querySelectorAll("a, button, .seg label, .choice").forEach(el => {
            if (el.closest("[hidden]") || el.classList.contains("skip-link")) return;
            const b = el.getBoundingClientRect();
            if (b.width === 0 && b.height === 0) return;
            if (getComputedStyle(el).visibility === "hidden") return;
            if (b.height < 44 || b.width < 44) bad.push((el.textContent || el.getAttribute("aria-label") || el.className).trim().slice(0, 30) + " " + Math.round(b.width) + "x" + Math.round(b.height));
          });
          return bad;
        });
        eq(small, [], `${r}: small tap targets`);
        const empty = await page.evaluate(() => [...document.querySelectorAll("[data-t]")].filter(e => !e.textContent.trim()).length);
        eq(empty, 0, "all texts filled");
        await page.screenshot({ path: path.join(SHOTS, `${width}-${theme}-${r}.png`), fullPage: true });
      }
      eq(page.errors, [], "console/page errors");
      await ctx.close();
    });
  }
}

check("theme is set by the <head> script before app.js runs (no flash)", async () => {
  const { ctx, page } = await newPage({ init: () => localStorage.setItem("tl.theme", '"dark"') });
  await ctx.route("**/js/app.js*", r => r.abort());
  await page.goto(srv.url);
  eq(await page.getAttribute("html", "data-theme"), "dark");
  await ctx.close();
});

check("theme button cycles auto → light → dark → auto and is remembered", async () => {
  const { ctx, page } = await newPage({ scheme: "dark" });
  await go(page, "home");
  eq(await page.getAttribute("html", "data-theme"), "dark");
  await page.click("#theme-btn");
  eq(await page.getAttribute("html", "data-theme"), "light");
  await page.click("#theme-btn");
  eq(await page.getAttribute("html", "data-theme"), "dark");
  eq(await page.getAttribute("html", "data-theme-pref"), "dark");
  await page.reload(); await go(page, "settings");
  eq(await page.getAttribute("html", "data-theme-pref"), "dark");
  assert(await page.isChecked('#theme-seg input[value="dark"]'));
  await page.click("#theme-btn");
  eq(await page.evaluate(() => localStorage.getItem("tl.theme")), null, "auto removes the key");
  await ctx.close();
});

check("bottom tabs (phone) and header links (PC) switch pages and mark the current one", async () => {
  let { ctx, page } = await newPage({ width: 390 });
  await go(page, "home");
  await page.click('.bottom-nav a[href="#progress"]');
  await page.waitForSelector('[data-route="progress"]:not([hidden])');
  eq(await page.getAttribute('.bottom-nav a[href="#progress"]', "aria-current"), "page");
  assert((await page.title()).startsWith("ความก้าวหน้า"));
  assert(await page.isHidden('[data-route="home"]'));
  await ctx.close();
  ({ ctx, page } = await newPage({ width: 1366 }));
  await go(page, "home");
  assert(await page.isHidden(".bottom-nav"));
  await page.click('.top-nav a[href="#lessons"]');
  await page.waitForSelector('[data-route="lessons"]:not([hidden])');
  eq(await page.getAttribute('.top-nav a[href="#lessons"]', "aria-current"), "page");
  await ctx.close();
});

check("unknown #hash falls back to home; skip link focuses main", async () => {
  const { ctx, page } = await newPage();
  await page.goto(srv.url + "#nope");
  await page.waitForSelector('[data-route="home"]:not([hidden])');
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  eq(await page.evaluate(() => document.activeElement.id), "main");
  await page.waitForSelector('[data-route="home"]:not([hidden])');
  await ctx.close();
});

check("more menu opens, closes with Escape and outside click, links work", async () => {
  const { ctx, page } = await newPage();
  await go(page, "home");
  await page.click("#more-btn");
  assert(await page.isVisible("#more-menu"));
  eq(await page.getAttribute("#more-btn", "aria-expanded"), "true");
  await page.keyboard.press("Escape");
  assert(await page.isHidden("#more-menu"));
  await page.click("#more-btn");
  await page.mouse.click(200, 600);
  assert(await page.isHidden("#more-menu"));
  await page.click("#more-btn");
  await page.click('#more-menu a[href="#about"]');
  await page.waitForSelector('[data-route="about"]:not([hidden])');
  assert(await page.isHidden("#more-menu"));
  eq(await page.getAttribute("#more-menu a[data-main-site]", "href"), "https://www.prathaitranslation.com/");
  eq(await page.getAttribute("#more-menu a[data-main-site]", "target"), "_blank");
  await ctx.close();
});

check("settings: shows the chosen interests; 'choose again' edits them (max 2), cancel keeps them", async () => {
  const { ctx, page } = await newPage();
  await go(page, "settings");
  eq((await page.textContent("#interest-now")).trim(), "ทุกด้าน (ยังไม่ได้เลือก)");
  eq(await page.locator("#interest-card .choice").count(), 0, "no checkboxes until asked");
  await page.click("#interest-change");
  eq(await page.locator("#interest-card .choice").count(), 3);
  await page.click('#interest-card .choice:has(input[value="aquatics"])');
  await page.click('#interest-card .choice:has(input[value="office"])');
  assert(await page.isDisabled('#interest-card input[value="daily"]'), "third choice disabled");
  eq(await page.evaluate(() => Store.get("tracks", null)), null, "nothing saved before Save");
  await page.click("#interest-save");
  eq(await page.evaluate(() => Store.get("tracks")), ["aquatics", "office"]);
  eq((await page.textContent("#interest-now")).trim(), "ธุรการกีฬาทางน้ำ · ออฟฟิศและเอกสาร");
  await page.reload(); await go(page, "settings");
  await page.click("#interest-change");
  assert(await page.isChecked('#interest-card input[value="office"]'));
  await page.click('#interest-card .choice:has(input[value="office"])');
  await page.click("#interest-cancel");
  eq(await page.evaluate(() => Store.get("tracks")), ["aquatics", "office"], "cancel keeps the old choice");
  assert(await page.isVisible("#interest-change"));
  eq(page.errors, []);
  await ctx.close();
});

check("progress shows streak, remembered words, lessons and level from stored data", async () => {
  const { ctx, page } = await newPage();
  await go(page, "home");
  await page.evaluate(() => {
    const d = new Date(); const y = new Date(d); y.setDate(d.getDate() - 1);
    Store.set("days", [Stats.dayKey(y), Stats.dayKey(d)]);
    Store.set("srs", { a: { interval: 30 }, b: { interval: 2 }, c: { interval: 21 } });
    Store.set("lessons", { "a1-01": { done: true }, "a1-02": { done: false } });
    Store.set("placement", { level: "A2" });
  });
  await go(page, "progress");
  eq(await page.textContent("#stat-streak"), "2");
  eq(await page.textContent("#stat-words"), "2");
  eq(await page.textContent("#stat-lessons"), "1");
  eq(await page.textContent("#stat-level"), "A2");
  await ctx.close();
});

check("backup file → reset → restore brings everything back", async () => {
  const { ctx, page } = await newPage();
  await go(page, "progress");
  await page.evaluate(() => { Store.set("tracks", ["office"]); Store.set("placement", { level: "B1" }); Store.set("theme", "dark"); });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#backup-save")]);
  assert(/^transcom-learn-backup-\d{4}-\d{2}-\d{2}\.json$/.test(dl.suggestedFilename()), dl.suggestedFilename());
  const file = path.join(SHOTS, "backup-test.json");
  await dl.saveAs(file);
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  eq(saved.app, "transcom-learn"); eq(saved.data.tracks, ["office"]);
  /* reset */
  await page.click("#reset-btn");
  assert(await page.isVisible("#confirm-dialog"));
  await page.click("#confirm-ok");
  eq(await page.evaluate(() => Store.keys()), []);
  eq(await page.textContent("#stat-level"), "ยังไม่ได้วัด");
  eq(await page.getAttribute("html", "data-theme"), "light");
  /* restore, but cancel first */
  await page.setInputFiles("#backup-file", file);
  await page.click("#confirm-cancel");
  eq(await page.evaluate(() => Store.keys()), []);
  await page.click("#backup-restore").catch(() => {});
  await page.setInputFiles("#backup-file", file);
  await page.click("#confirm-ok");
  eq(await page.evaluate(() => Store.get("tracks")), ["office"]);
  eq(await page.textContent("#stat-level"), "B1");
  eq(await page.getAttribute("html", "data-theme"), "dark");
  assert((await page.textContent("#backup-msg")).includes("เรียบร้อย"));
  eq(page.errors, []);
  await ctx.close();
});

check("restore refuses a file that is not a backup", async () => {
  const { ctx, page } = await newPage();
  await go(page, "progress");
  await page.evaluate(() => Store.set("tracks", ["daily"]));
  await page.setInputFiles("#backup-file", { name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"hello":1}') });
  await page.waitForFunction(() => document.querySelector("#backup-msg").textContent.length > 0);
  assert(await page.evaluate(() => document.querySelector("#backup-msg").classList.contains("is-error")));
  await page.setInputFiles("#backup-file", { name: "y.json", mimeType: "application/json", buffer: Buffer.from("not json") });
  assert(await page.isHidden("#confirm-dialog"));
  eq(await page.evaluate(() => Store.get("tracks")), ["daily"]);
  await ctx.close();
});

check("storage blocked: warning shown, app still works for the visit", async () => {
  const { ctx, page } = await newPage({ init: () => {
    Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } });
  } });
  await go(page, "home");
  assert(await page.isVisible("#storage-warn"));
  await page.click("#theme-btn");
  eq(await page.getAttribute("html", "data-theme-pref"), "light");
  await go(page, "settings");
  await page.click("#interest-change");
  await page.click('#interest-card .choice:has(input[value="daily"])');
  await page.click("#interest-save");
  eq(await page.evaluate(() => Store.get("tracks")), ["daily"]);
  eq(page.errors, []);
  await ctx.close();
});

check("works offline after the first visit (service worker)", async () => {
  const { ctx, page } = await newPage({ sw: true });
  await go(page, "home");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 });
  await page.waitForSelector("#toast.show");
  await ctx.setOffline(true);
  await page.goto(srv.url + "#about");
  await page.waitForSelector('[data-route="about"]:not([hidden])');
  assert((await page.textContent("h1:visible")).includes("TransCOM"));
  const font = await page.evaluate(() => document.fonts.load('16px "TH Sarabun New"', "ก").then(() => document.fonts.check('16px "TH Sarabun New"', "ก")));
  assert(font, "TH Sarabun New loaded offline");
  await ctx.setOffline(false);
  await ctx.close();
});

check("new release: old version is replaced and the learner is told to reload", async () => {
  const { ctx, page } = await newPage({ sw: true });
  await go(page, "home");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 15000 });
  srv.override("/sw.js", s => s.replace(/var VERSION = "\w+"/, 'var VERSION = "29991231z"'));
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  await page.waitForSelector("#update-bar:not([hidden])", { timeout: 15000 });
  await page.waitForFunction(() => caches.keys().then(k => k.join() === "tl-29991231z"), null, { timeout: 10000 });
  await page.click("#update-btn");
  await page.waitForSelector('[data-route="home"]:not([hidden])');
  srv.clear();
  await ctx.close();
});


check("exam: the menus link to it; exam scripts are not loaded on #home", async () => {
  const { ctx, page } = await newPage({ width: 390 });
  await go(page, "home");
  const scripts = await page.evaluate(() => [...document.scripts].map(s => s.src).filter(s => /exam|staff/.test(s)));
  eq(scripts, []);
  await page.click("#more-btn");
  assert(await page.isVisible('#more-menu a[href="#exam"]'), "more menu link");
  assert(await page.locator('.footer-legal a[href="#staff"]').count() === 1, "footer staff link");
  await ctx.close();
  const pc = await newPage({ width: 1366 });
  await go(pc.page, "home");
  assert(await pc.page.isVisible('.top-nav a[href="#exam"]'), "PC top nav link");
  await pc.ctx.close();
});

check("exam with no examApi set: the not-set-up text, no errors; scripts load once", async () => {
  const { ctx, page } = await newPage({ width: 390 });
  await go(page, "exam");
  await page.waitForSelector("#exam-root .notice");
  const txt = await page.textContent("#exam-root");
  const want = await page.evaluate(() => App.t("exam.notSetup"));
  assert(txt.includes(want), txt);
  await go(page, "staff");
  await page.waitForSelector("#staff-root .notice");
  await go(page, "exam");
  const n = await page.evaluate(() => [...document.scripts].filter(s => /exam-api\.js/.test(s.src)).length);
  eq(n, 1, "exam-api.js once");
  eq(page.errors, []);
  await ctx.close();
});

check("?code= stays in the address while on #exam", async () => {
  const { ctx, page } = await newPage({ width: 390 });
  await page.goto(srv.url + "?code=AB2C-3D4E#exam");
  await page.waitForSelector("#exam-root .notice");
  assert(page.url().includes("code=AB2C-3D4E"), page.url());
  await ctx.close();
});

check("close", async () => { await browser.close(); await srv.close(); });

run("e2e/shell").then(f => process.exit(f ? 1 : 0));
