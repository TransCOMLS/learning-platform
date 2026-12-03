/* Browser tests of lessons: list + recommended next lesson, every section, practice with all five exercise
   types and the why-right/why-wrong explanations, summary, progress saved, AI prompt copy, the backup
   reminder, and layout at every size and theme. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");

const SHOTS = path.join(__dirname, "../screenshots");
let srv, browser;

function fakeSpeech() {
  window.__spoken = [];
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  Object.defineProperty(window, "speechSynthesis", { value: {
    getVoices: () => [{ lang: "en-US", name: "Test", localService: true }], cancel() {}, addEventListener() {},
    speak(u) { window.__spoken.push(u.text); } } });
}
function noSpeech() { Object.defineProperty(window, "speechSynthesis", { value: undefined }); }

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 860 }, colorScheme: opts.scheme || "light",
    serviceWorkers: "block", reducedMotion: "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  await ctx.addInitScript(opts.speech === false ? noSpeech : fakeSpeech);
  if (opts.init) await ctx.addInitScript(opts.init);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") page.errors.push(m.text()); });
  return { ctx, page };
}
async function open(page, hash, drafts = true) {
  await page.goto(srv.url + (drafts ? "?drafts=1" : "") + "#" + hash);
  await page.waitForFunction(() => { const r = document.querySelector("#lessons-root"); return r && r.children.length > 0; });
}
async function layoutOk(page, label) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(over <= 0, label + ": horizontal overflow " + over);
  const small = await page.evaluate(() => [...document.querySelectorAll("#lessons-root a, #lessons-root button, #lessons-root select, #lessons-root summary, #lessons-root .check")]
    .filter(el => { const b = el.getBoundingClientRect(); if (!b.width && !b.height) return false; return b.height < 44 || b.width < 44; })
    .map(el => el.textContent.trim().slice(0, 24)));
  eq(small, [], label + ": small tap targets");
}
/* answers the current exercise; right = false gives a wrong answer */
function esc(x) { return x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
async function answer(page, right, opts = {}) {
  const it = await page.evaluate(() => { const r = Lessons._run(); return r.items[r.i]; });
  if (it.type === "choice" || it.type === "listen") {
    const idx = right ? it.answer : it.options.findIndex((o, k) => k !== it.answer);
    /* options are shuffled on screen: pick by text */
    await page.locator("#practice .option").filter({ hasText: new RegExp("^" + esc(it.options[idx].text) + "$") }).click();
  } else if (it.type === "fill") {
    await page.fill("#fill-input", right ? it.answers[0] : "zzz");
    await page.click("#ex-check");
  } else if (it.type === "order") {
    const words = await page.evaluate(a => Check.tiles(a), opts.alt || it.answer);
    const seq = right ? words : words.slice().reverse();
    for (const w of seq) await page.locator("#practice .order-bank .token").filter({ hasText: new RegExp("^" + esc(w) + "$") }).first().click();
    await page.click("#ex-check");
  } else if (it.type === "match") {
    for (let i = 0; i < it.pairs.length; i++) {
      const v = right ? i : (i + 1) % it.pairs.length;
      await page.selectOption("#match-" + i, String(v));
    }
    await page.click("#ex-check");
  }
  await page.waitForSelector("#ex-feedback");
  return it;
}

check("start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

check("learners see only reviewed lessons; ?drafts=1 lists lessons by level with the next one first", async () => {
  const { ctx, page } = await newPage();
  const reviewed = JSON.parse(fs.readFileSync(path.join(__dirname, "../../content/index.json"), "utf8")).files
    .filter(f => f.type === "lesson")
    .filter(f => JSON.parse(fs.readFileSync(path.join(__dirname, "../../content", f.path), "utf8")).review.status === "reviewed").length;
  await open(page, "lessons", false);
  if (reviewed) eq(await page.locator(".lesson-card").count(), reviewed);
  else assert((await page.textContent("#lessons-root")).includes("ยังไม่มีบทเรียนที่ผ่านการตรวจ"));
  await page.reload();
  await open(page, "lessons");
  eq(await page.locator(".lesson-card").count(), 4);
  const heads = await page.locator("#lessons-root .section-title").allTextContents();
  eq(heads, ["ระดับ ปูพื้น", "ระดับ A1", "ระดับ A2"]);
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/s-03");
  eq(page.errors, []);
  await ctx.close();
});

check("next lesson: lower levels first, the learner's tracks next, placement level respected", async () => {
  const { ctx, page } = await newPage({ init: () => {
    localStorage.setItem("tl.lessons", JSON.stringify({ "s-03": { done: true, best: 7, n: 7 }, "a1-01": { done: true, best: 7, n: 7 } }));
  } });
  await open(page, "lessons");
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/a1-04");
  assert(await page.isVisible(".lesson-card.is-done"));
  await page.evaluate(() => Store.set("placement", { level: "A2" }));
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#lessons-root .today-card"));
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/a2-01");
  await ctx.close();
});

check("lesson page shows goals, phrases with voice, Thai-way vs English, pronunciation, dialogue, task and AI", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/a1-04");
  assert(await page.isVisible(".goals"));
  assert(await page.locator(".phrase").count() >= 8);
  eq(await page.locator(".compare").count(), 3);
  assert(await page.locator(".cmp-wrong .cmp-text").first().evaluate(e => getComputedStyle(e).textDecorationLine.includes("line-through")));
  assert(await page.locator(".dialogue .line").count() >= 6);
  await page.locator(".phrase .speak-btn").first().click();
  eq(await page.evaluate(() => window.__spoken[0]), "Welcome to the championships.");
  await page.click(".model summary");
  assert(await page.isVisible(".model-body"));
  await page.click(".ai-card [data-copy]");
  await page.waitForSelector("#toast.show");
  eq(await page.textContent("#toast"), "คัดลอกแล้ว");
  assert((await page.evaluate(() => navigator.clipboard.readText())).startsWith("Role-play"));
  eq(page.errors, []);
  await ctx.close();
});

check("lessons and their vocabulary sets link both ways (learners switch between them)", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/a1-04");
  await page.waitForSelector("#lesson-vocab .vocab-link");
  const want = require("../../content/lessons/a1-04.json").vocab;
  eq(await page.locator("#lesson-vocab .vocab-link").count(), want.length);
  assert((await page.textContent("#lesson-vocab")).includes("ต้อนรับแขกและบอกทาง"), "first set listed by its Thai title");
  await page.click(`#lesson-vocab a[href="#vocab/set/${want[0]}"]`);
  await page.waitForSelector("#set-lessons a");
  assert(await page.isVisible('#set-lessons a[href="#lessons/a1-04"]'), "word list links back to the lesson");
  await page.click('#set-lessons a[href="#lessons/a1-04"]');
  await page.waitForSelector("#lesson-vocab");
  await open(page, "lessons");
  await page.waitForSelector(".today-card .prep-link a");
  assert((await page.getAttribute(".today-card .prep-link a", "href")).startsWith("#vocab/set/"), "next-lesson card offers its words first");
  await open(page, "vocab/set/shopping");
  eq(await page.locator("#set-lessons a").count(), 0);
  eq(page.errors, []);
  await ctx.close();
});

check("practice: all five types, explanations after each answer, summary with every explanation, lesson marked done", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/a1-01");
  await page.click("#practice-start");
  const n = await page.evaluate(() => Lessons._run().items.length);
  eq(n, 7);
  const types = await page.evaluate(() => Lessons._run().items.map(i => i.type));
  ["choice", "fill", "order", "match", "listen"].forEach(tp => assert(types.includes(tp), "has " + tp));
  const seen = [];
  for (let i = 0; i < n; i++) {
    const wrong = i < 4; /* first four wrong: choice, fill, fill, order */
    const it = await answer(page, !wrong);
    const fb = await page.textContent("#ex-feedback");
    if (wrong) {
      assert(fb.includes("ยังไม่ถูก") && fb.includes("คำตอบที่ถูก"), "wrong explained: " + fb);
      if (it.type === "choice") assert(fb.includes(it.options.find((o, k) => k !== it.answer).why), "why the chosen option is wrong");
    } else assert(fb.includes("ถูกต้อง"), "right: " + fb);
    assert(fb.includes(it.explain), "explains why the answer is right");
    if (!seen.includes(it.type)) {
      seen.push(it.type);
      await layoutOk(page, "practice " + it.type);
      await page.screenshot({ path: path.join(SHOTS, `lesson-practice-${it.type}.png`), fullPage: false });
    }
    await page.click("#ex-next");
  }
  await page.waitForSelector("#practice .summary-card");
  assert((await page.textContent("#practice .score")).includes("ได้ 3 จาก 7"));
  eq(await page.locator("#practice .sum-item").count(), 7);
  eq(await page.locator("#practice .sum-item.is-wrong").count(), 4);
  assert((await page.textContent("#practice .sum-item.is-wrong")).includes("คำตอบของคุณ"));
  const saved = await page.evaluate(() => ({ l: Store.get("lessons")["a1-01"], days: Store.get("days") }));
  eq([saved.l.done, saved.l.score, saved.l.n], [true, 3, 7]);
  eq(saved.days.length, 1);
  await page.screenshot({ path: path.join(SHOTS, "lesson-summary.png"), fullPage: true });
  await page.click("#practice-again");
  await page.waitForSelector("#practice .q-prompt");
  await open(page, "lessons");
  assert((await page.textContent('.lesson-card[href="#lessons/a1-01"]')).includes("เรียนจบแล้ว"));
  eq(page.errors, []);
  await ctx.close();
});

check("order exercise: tokens move back when tapped again; check waits until all words are used", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/s-03");
  await page.click("#practice-start");
  for (let i = 0; i < 2; i++) { await answer(page, true); await page.click("#ex-next"); }
  const it = await page.evaluate(() => { const r = Lessons._run(); return r.items[r.i]; });
  eq(it.type, "order");
  assert(await page.isDisabled("#ex-check"));
  await page.locator("#practice .order-bank .token").first().click();
  eq(await page.locator("#practice .order-line .token").count(), 1);
  await page.locator("#practice .order-line .token").first().click();
  eq(await page.locator("#practice .order-line .token").count(), 0);
  await answer(page, true);
  assert((await page.textContent("#ex-feedback")).includes("ถูกต้อง"));
  await ctx.close();
});

check("choice options are shuffled on screen (the answer is not always first)", async () => {
  const { ctx, page } = await newPage();
  const firsts = new Set();
  for (let k = 0; k < 8; k++) {
    await page.goto(srv.url + "?drafts=1#lessons/a1-04");
    await page.reload();
    await page.waitForSelector("#practice-start");
    await page.click("#practice-start");
    firsts.add(await page.locator("#practice .option").first().textContent());
  }
  assert(firsts.size > 1, "first option changes between runs");
  await ctx.close();
});

check("order exercise accepts the alternative word order in 'also' (s-03: Could you please speak more slowly?)", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/s-03");
  await page.click("#practice-start");
  for (let i = 0; i < 2; i++) { await answer(page, true); await page.click("#ex-next"); }
  const it = await page.evaluate(() => { const r = Lessons._run(); return r.items[r.i]; });
  eq(it.type, "order");
  assert(!(await page.locator("#practice .order-bank .token").allTextContents()).some(w => /[,?.]/.test(w)), "tiles have no punctuation");
  await answer(page, true, { alt: it.also[0] });
  assert((await page.textContent("#ex-feedback")).includes("ถูกต้อง"));
  await ctx.close();
});

check("a dialogue note shows under the chat example; only its English example has a voice button", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/a2-01");
  const note = page.locator(".dialogue-note");
  eq(await note.count(), 1);
  assert((await note.textContent()).includes("ในอีเมล คำขอเดียวกัน"));
  eq(await note.locator(".speak-btn").count(), 1);
  eq(await note.locator(".speak-btn").getAttribute("data-speak"), "Could you please send me your entry list by 1 June?");
  assert(!(await page.textContent(".dialogue:not(:has(+ .dialogue-note))")).includes("In an email"), "no longer a dialogue line");
  await ctx.close();
});

check("no voices: listening exercises are skipped and the learner is told", async () => {
  const { ctx, page } = await newPage({ speech: false });
  await open(page, "lessons/a2-01");
  assert((await page.textContent("#practice")).includes("ข้ามข้อฟังเสียง 1 ข้อ"));
  await page.click("#practice-start");
  eq(await page.evaluate(() => Lessons._run().items.some(i => i.type === "listen")), false);
  eq(await page.locator(".speak-btn:visible").count(), 0);
  await ctx.close();
});

check("backup reminder: after 2 study days without a backup; 'later' waits; saving clears it", async () => {
  const { ctx, page } = await newPage({ init: () => localStorage.setItem("tl.days", '["2026-11-28","2026-11-29"]') });
  await page.goto(srv.url + "#home");
  await page.waitForSelector("#backup-remind:not([hidden])");
  await page.click("#remind-later");
  assert(await page.isHidden("#backup-remind"));
  await page.evaluate(() => { Store.set("days", ["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]); Store.remove("remindSnooze"); });
  await page.goto(srv.url + "#progress"); await page.goto(srv.url + "#home");
  await page.waitForSelector("#backup-remind:not([hidden])");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#remind-save")]);
  assert(dl.suggestedFilename().startsWith("transcom-learn-backup-"));
  assert(await page.isHidden("#backup-remind"));
  assert(await page.evaluate(() => Store.get("lastBackup") > 0));
  await page.goto(srv.url + "#progress");
  assert((await page.textContent("#backup-last")).startsWith("สำรองล่าสุด:"));
  eq(page.errors, []);
  await ctx.close();
});

for (const width of [390, 320, 768, 1366]) {
  for (const scheme of ["light", "dark"]) {
    check(`${width}px ${scheme}: lesson pages fit and look right`, async () => {
      const { ctx, page } = await newPage({ width, scheme });
      await open(page, "lessons");
      await layoutOk(page, `${width} ${scheme} list`);
      await page.screenshot({ path: path.join(SHOTS, `lessons-${width}-${scheme}-list.png`), fullPage: true });
      await open(page, "lessons/a2-01");
      await layoutOk(page, `${width} ${scheme} lesson`);
      await page.screenshot({ path: path.join(SHOTS, `lessons-${width}-${scheme}-lesson.png`), fullPage: true });
      await page.click("#practice-start");
      for (let i = 0; i < 5; i++) {
        await answer(page, i % 2 === 0);
        await layoutOk(page, `${width} ${scheme} practice ${i}`);
        await page.click("#ex-next");
      }
      eq(page.errors, []);
      await ctx.close();
    });
  }
}

check("close", async () => { await browser.close(); await srv.close(); });
run("e2e/lessons").then(f => process.exit(f ? 1 : 0));
