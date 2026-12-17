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
    reducedMotion: opts.motion ? "no-preference" : "reduce"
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
  await page.click('#nav-btn-learn');
  await page.click('.top-nav a[href="#lessons"]');
  await page.waitForSelector('[data-route="lessons"]:not([hidden])');
  eq(await page.getAttribute('.top-nav a[href="#lessons"]', "aria-current"), "page");
  await ctx.close();
});

check("privacy policy: learning and exam parts; #privacy/exam opens at the exam part", async () => {
  const { ctx, page } = await newPage({ width: 1366 });
  await go(page, "home");
  await page.evaluate(() => { location.hash = "#privacy/exam"; });
  await page.waitForFunction(() => !document.querySelector('[data-route="privacy"]').hidden);
  await page.waitForTimeout(300);
  const top = await page.evaluate(() => document.getElementById("privacy-exam").getBoundingClientRect().top);
  assert(top >= 0 && top < 200, "exam part at the top, got " + top);
  assert(await page.isVisible(".privacy-card-learn") && await page.isVisible(".privacy-card-exam"), "two summary cards");
  assert((await page.textContent("#privacy-learn")).includes("การเรียน"), "learning part heading");
  for (const k of ["e2d", "e6a", "e7"]) assert((await page.textContent('[data-t="privacy.' + k + '"]')).length > 40, k);
  eq(page.errors, []);
  await ctx.close();
});

check("PC menu: groups open one at a time, close with Escape / outside click / a link; group marks the current page", async () => {
  const { ctx, page } = await newPage({ width: 1366 });
  await go(page, "home");
  assert(await page.isHidden("#more-btn"), "no ☰ on PC");
  for (const id of ["learn", "exam", "help"]) {
    assert(await page.isHidden("#nav-drop-" + id), id + " starts closed");
    eq(await page.getAttribute("#nav-btn-" + id, "aria-expanded"), "false");
  }
  await page.click("#nav-btn-learn");
  assert(await page.isVisible("#nav-drop-learn"));
  eq(await page.getAttribute("#nav-btn-learn", "aria-expanded"), "true");
  for (const r of ["lessons", "vocab", "placement", "progress"]) assert(await page.isVisible('#nav-drop-learn a[href="#' + r + '"]'), r);
  { const items = await page.$$eval(".nav-drop .drop-link", (as) => as.map((a) => ({ svg: !!a.querySelector(".nav-ic svg"), desc: (a.querySelector(".nav-desc") || {}).textContent || "" })));
    eq(items.length, 13, "thirteen items in the drop-downs (incl. certificate check)");
    assert(items.every((x) => x.svg && x.desc.trim().length > 5), "every drop-down item has an icon and a description");
    eq(await page.locator(".nav-group-btn .nav-ic-sm svg").count(), 3, "each group button has an icon");
    eq((await page.textContent('#nav-drop-learn a[href="#lessons"] .nav-desc')).trim(), "สถานการณ์จริง บทสนทนา และแบบฝึก"); }
  await page.click("#nav-btn-exam");
  assert(await page.isHidden("#nav-drop-learn"), "one open at a time");
  assert(await page.isVisible('#nav-drop-exam a[href="#exam"]'));
  assert(await page.isVisible('#nav-drop-exam a[href="#staff"]'));
  const man = page.locator('#nav-drop-exam a[href="docs/manual/exam-manual.pdf"]');
  assert(await man.isVisible(), "exam manual link in the exam menu");
  eq(await man.getAttribute("target"), "_blank");
  assert((await man.textContent()).includes("คู่มือ"), "manual link has its name");
  assert(await page.locator('#more-menu a[href="docs/manual/exam-manual.pdf"]').count() === 1, "manual link in the more menu");
  await page.evaluate(() => App.setLang("en"));
  eq(await page.locator('#nav-drop-exam a[data-t-href="nav.manualHref"]').getAttribute("href"), "docs/manual/exam-manual-en.pdf", "English manual in English");
  eq(await page.locator('#more-menu a[data-t-href="nav.manualHref"]').getAttribute("href"), "docs/manual/exam-manual-en.pdf");
  await page.evaluate(() => App.setLang("th"));
  eq(await man.count(), 1, "Thai manual back in Thai");
  await page.keyboard.press("Escape");
  assert(await page.isHidden("#nav-drop-exam"));
  eq(await page.evaluate(() => document.activeElement.id), "nav-btn-exam", "focus back on the button");
  await page.click("#nav-btn-help");
  for (const r of ["settings", "about", "privacy"]) assert(await page.isVisible('#nav-drop-help a[href="#' + r + '"]'), r);
  eq(await page.getAttribute("#nav-drop-help a[data-main-site]", "target"), "_blank");
  await page.mouse.click(600, 600);
  assert(await page.isHidden("#nav-drop-help"), "outside click closes");
  await page.click("#nav-btn-help");
  await page.click('#nav-drop-help a[href="#settings"]');
  await page.waitForSelector('[data-route="settings"]:not([hidden])');
  assert(await page.isHidden("#nav-drop-help"), "a link closes it");
  assert(await page.evaluate(() => document.getElementById("nav-btn-help").classList.contains("is-current")), "help marked");
  assert(!(await page.evaluate(() => document.getElementById("nav-btn-learn").classList.contains("is-current"))));
  await go(page, "vocab");
  assert(await page.evaluate(() => document.getElementById("nav-btn-learn").classList.contains("is-current")), "learn marked");
  eq((await page.textContent("#nav-btn-learn")).trim(), "เรียน");
  await page.click("#lang-btn");
  eq((await page.textContent("#nav-btn-learn")).trim(), "Learn");
  eq((await page.textContent('#nav-drop-learn a[href="#lessons"] .nav-desc')).trim(), "Real situations, dialogues and practice", "descriptions follow the language");
  eq(page.errors.join("\n"), "");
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
  for (const g of ["learn", "exam", "help"]) {
    assert(await page.isVisible('#more-menu .more-head [data-t="nav.group.' + g + '"]'), "heading " + g);
    eq(await page.locator('#more-menu .more-head:has([data-t="nav.group.' + g + '"]) svg').count(), 1, "icon on heading " + g);
  }
  { const items = await page.$$eval("#more-menu .more-link", (as) => as.map((a) => ({ svg: !!a.querySelector(".nav-ic svg"), desc: (a.querySelector(".nav-desc") || {}).textContent || "" })));
    eq(items.length, 10, "ten items in the more menu (incl. certificate check)");
    assert(items.every((x) => x.svg && x.desc.trim().length > 5), "every more-menu item has an icon and a description"); }
  assert(await page.isVisible('#more-menu a[href="#staff"]'), "staff link in the exam group");
  await page.keyboard.press("Escape");
  assert(await page.isHidden("#more-menu"));
  await page.click("#more-btn");
  { const box = await page.locator("#more-menu").boundingBox();   // a point below the menu, above the tab bar
    await page.mouse.click(200, Math.min(box.y + box.height + 20, 780)); }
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
  await pc.page.click("#nav-btn-exam");
  assert(await pc.page.isVisible('.top-nav a[href="#exam"]'), "PC top nav link");
  await pc.ctx.close();
});

/* the live config has the Web App address; these checks need the "not set up" state */
async function noExamApi(page) {
  await page.route(/\/js\/config\.js/, async r => {
    const res = await r.fetch();
    r.fulfill({ response: res, body: (await res.text()).replace(/examApi:\s*"[^"]*"/, 'examApi: ""') });
  });
}
check("exam with no examApi set: the not-set-up text, no errors; scripts load once", async () => {
  const { ctx, page } = await newPage({ width: 390 });
  await noExamApi(page);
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
  await noExamApi(page);
  await page.goto(srv.url + "?code=AB2C-3D4E#exam");
  await page.waitForSelector("#exam-root .notice");
  assert(page.url().includes("code=AB2C-3D4E"), page.url());
  await ctx.close();
});

/* ---------- loading pop-up (App.busy) and dialog fades (owner 2026-12-08: like the main site) ---------- */
const later = (ms, fail) => "new Promise((ok, no) => setTimeout(() => " + (fail ? "no(Object.assign(new Error('x'), { code: 'offline' }))" : "ok(1)") + ", " + ms + "))";

check("busy: a fast load never shows the pop-up", async () => {
  const { ctx, page } = await newPage({ motion: true });
  await go(page, "home");
  await page.evaluate("window.seen = false; new MutationObserver(() => { if (document.querySelector('#busy-dialog').open) window.seen = true; })" +
    ".observe(document.querySelector('#busy-dialog'), { attributes: true })");
  eq(await page.evaluate("App.busy.wrap(" + later(200) + ").then(v => v)"), 1, "value passed through");
  await page.waitForTimeout(800);
  eq(await page.evaluate("window.seen"), false, "never opened");
  assert(!page.errors.length, page.errors.join("\n"));
  await ctx.close();
});

check("busy: a slow load shows the spinner; done shows the tick, then closes by itself", async () => {
  const { ctx, page } = await newPage({ motion: true });
  await go(page, "home");
  await page.evaluate("window.p = App.busy.wrap(" + later(1500) + "); 0");
  await page.waitForTimeout(900);
  eq(await page.evaluate("document.querySelector('#busy-dialog').open"), true, "open after 0.7 s");
  assert(await page.isVisible(".busy-spinner"), "spinner");
  eq((await page.textContent("#busy-title")).trim(), "กำลังโหลด…");
  await page.evaluate("window.p");
  await page.waitForFunction(() => !document.querySelector("#busy-dialog").open, null, { timeout: 2000 });
  await page.evaluate("App.busy.open({ title: 'x', delay: 0 }); window.d = App.busy.done({ title: 'เสร็จ' }); 0");
  await page.waitForTimeout(200);
  eq(await page.evaluate("document.querySelector('#busy-dialog').classList.contains('is-done')"), true, "tick state");
  assert(await page.isVisible(".busy-check"), "tick drawn");
  eq((await page.textContent("#busy-title")).trim(), "เสร็จ");
  await page.evaluate("window.d");
  eq(await page.evaluate("document.querySelector('#busy-dialog').open"), false, "closed by itself");
  await ctx.close();
});

check("busy: a failure shows the cross, the reason and an OK button", async () => {
  const { ctx, page } = await newPage({ motion: true });
  await go(page, "home");
  await page.evaluate("window.r = App.busy.wrap(" + later(100, true) + ", { failTitle: 'โหลดไม่สำเร็จ' }).catch(e => e.code); 0");
  await page.waitForSelector("#busy-dialog.is-failed");
  assert(await page.isVisible(".busy-cross"), "cross");
  eq((await page.textContent("#busy-title")).trim(), "โหลดไม่สำเร็จ");
  assert((await page.textContent("#busy-text")).length > 5, "a reason");
  eq(await page.evaluate("window.r"), "offline", "the caller still gets the error");
  await page.click("#busy-ok");
  await page.waitForFunction(() => !document.querySelector("#busy-dialog").open);
  // errors the page shows next to a field get no pop-up
  await page.evaluate("window.q = App.busy.wrap(Promise.reject(Object.assign(new Error('x'), { code: 'bad_code' })), { inline: ['bad_code'] }).catch(e => e.code); 0");
  eq(await page.evaluate("window.q"), "bad_code");
  eq(await page.evaluate("document.querySelector('#busy-dialog').open"), false, "inline error: no pop-up");
  await ctx.close();
});

check("busy guard: Escape does nothing and leaving the page asks first", async () => {
  const { ctx, page } = await newPage({ motion: true });
  await go(page, "home");
  await page.evaluate("App.busy.open({ title: 'กำลังอัปโหลด', text: 'อย่าปิด', guard: true, delay: 0 })");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  eq(await page.evaluate("document.querySelector('#busy-dialog').open"), true, "Escape ignored");
  let asked = false;
  page.once("dialog", d => { asked = d.type() === "beforeunload"; d.dismiss(); });
  await page.evaluate("document.body.click()");
  await page.close({ runBeforeUnload: true });
  await new Promise(r => setTimeout(r, 300));
  eq(asked, true, "leaving asks first");
  await ctx.close();
});

check("busy guard is dropped once done; the confirm dialog fades out; reduced motion closes at once", async () => {
  const { ctx, page } = await newPage({ motion: true });
  await go(page, "home");
  await page.evaluate("App.busy.open({ guard: true, delay: 0 }); App.busy.close()");
  let asked = false;
  page.on("dialog", d => { asked = true; d.dismiss(); });
  await page.evaluate("window.c = App.confirm({ title: 'ลบ?', text: 'แน่ใจไหม' }); 0");
  await page.waitForSelector("#confirm-dialog[open]");
  await page.click("#confirm-cancel");
  eq(await page.evaluate("document.querySelector('#confirm-dialog').classList.contains('is-closing')"), true, "fading out");
  eq(await page.evaluate("window.c"), false);
  await page.waitForFunction(() => !document.querySelector("#confirm-dialog").open, null, { timeout: 1000 });
  await page.close({ runBeforeUnload: true });
  await new Promise(r => setTimeout(r, 300));
  eq(asked, false, "no leave question after close");
  await ctx.close();
  const b = await newPage();
  await go(b.page, "home");
  await b.page.evaluate("window.c = App.confirm({ title: 'ลบ?', text: 'แน่ใจไหม' }); 0");
  await b.page.click("#confirm-ok");
  eq(await b.page.evaluate("document.querySelector('#confirm-dialog').open"), false, "reduced motion: closed at once");
  eq(await b.page.evaluate("window.c"), true);
  await b.ctx.close();
});

check("language: EN button switches the whole interface, stays after reload, Settings and ?lang= agree", async () => {
  const { ctx, page } = await newPage({ width: 1366 });
  await go(page, "home");
  eq(await page.getAttribute("html", "lang"), "th");
  eq((await page.textContent("#lang-btn")).trim(), "EN");
  eq((await page.textContent('#nav-btn-learn')).trim(), "เรียน");
  await page.click("#lang-btn");
  eq(await page.getAttribute("html", "lang"), "en");
  eq((await page.textContent('#nav-btn-learn')).trim(), "Learn");
  eq((await page.textContent("#lang-btn")).trim(), "ไทย");
  assert((await page.textContent("#footer-rights")).includes(String(new Date().getFullYear())), "footer year in CE");
  assert(!/[฀-๿]/.test(await page.textContent("#page-home h1")), "home heading in English");
  await page.reload();
  await page.waitForFunction(() => window.App && document.documentElement.lang === "en");
  eq((await page.textContent('#nav-btn-learn')).trim(), "Learn");
  await go(page, "settings");
  assert(await page.isChecked('#lang-seg input[value="en"]'), "settings shows English");
  assert((await page.title()).startsWith("Settings"), "page title in English: " + await page.title());
  await go(page, "login");
  await page.waitForSelector("#login-root input");
  assert(!/[฀-๿]/.test(await page.textContent("#page-login")), "sign-in page has no Thai");
  await go(page, "exam");
  await page.waitForSelector("#exam-root[data-lang]");
  eq(await page.getAttribute("#exam-root", "data-lang"), "en", "exam follows the site language");
  await go(page, "settings");
  await page.click('#lang-seg label:has(input[value="th"])');
  eq(await page.getAttribute("html", "lang"), "th");
  eq((await page.textContent('#nav-btn-learn')).trim(), "เรียน");
  await page.goto(srv.url + "?lang=en#home");
  await page.waitForFunction(() => window.App && document.documentElement.lang === "en");
  eq((await page.textContent('#nav-btn-learn')).trim(), "Learn");
  eq(page.errors.join("\n"), "");
  await ctx.close();
});
for (const width of [320, 390]) {
  check(`language: English pages fit at ${width}px, no sideways scroll`, async () => {
    const { ctx, page } = await newPage({ width, init: () => { try { localStorage.setItem("tl.lang", '"en"'); } catch (e) { /* */ } } });
    for (const r of ROUTES) {
      await go(page, r);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert(over <= 0, `${r}: horizontal overflow ${over}px`);
      if (width === 390) await page.screenshot({ path: path.join(SHOTS, `en-${r}-${width}.png`), fullPage: true });
    }
    eq(page.errors.join("\n"), "");
    await ctx.close();
  });
}

check("close", async () => { await browser.close(); await srv.close(); });

run("e2e/shell").then(f => process.exit(f ? 1 : 0));
