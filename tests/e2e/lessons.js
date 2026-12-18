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
    speak(u) { window.__spoken.push(u.text); setTimeout(() => u.onend && u.onend(), 0); } } });
}
function noSpeech() { Object.defineProperty(window, "speechSynthesis", { value: undefined }); }

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 860 }, colorScheme: opts.scheme || "light",
    serviceWorkers: "block", reducedMotion: opts.reduced === false ? "no-preference" : "reduce", permissions: ["clipboard-read", "clipboard-write"] });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  await ctx.addInitScript(opts.speech === false ? noSpeech : fakeSpeech);
  if (opts.init) await ctx.addInitScript(opts.init, opts.initArg);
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
  const small = await page.evaluate(() => [...document.querySelectorAll("#lessons-root a, #lessons-root button, #lessons-root summary, #lessons-root .check")]
    .filter(el => { const b = el.getBoundingClientRect(); if (!b.width && !b.height) return false; return b.height < 44 || b.width < 44; })
    .map(el => el.textContent.trim().slice(0, 24)));
  eq(small, [], label + ": small tap targets");
}
/* the lesson shows one part at a time: press "next" until the part is on screen */
async function toPart(page, sel) {
  for (let i = 0; i < 14 && !(await page.isVisible(sel)); i++) await page.click("#part-next");
  assert(await page.isVisible(sel), sel + " reached with next");
}
async function startPractice(page) { await toPart(page, "#practice-start"); await page.click("#practice-start"); }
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
    /* tap an English word, then its meaning */
    for (let i = 0; i < it.pairs.length; i++) {
      const v = right ? i : (i + 1) % it.pairs.length;
      await page.click("#match-l-" + i);
      await page.click("#match-r-" + v);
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

check("learners see reviewed and checked lessons (not drafts); lessons listed by level with the next one first", async () => {
  const { ctx, page } = await newPage();
  const all = JSON.parse(fs.readFileSync(path.join(__dirname, "../../content/index.json"), "utf8")).files.filter(f => f.type === "lesson");
  const reviewed = all
    .filter(f => ["reviewed", "checked"].includes(JSON.parse(fs.readFileSync(path.join(__dirname, "../../content", f.path), "utf8")).review.status)).length;
  await open(page, "lessons", false);
  if (reviewed) eq(await page.locator(".lesson-card").count(), reviewed);
  else assert((await page.textContent("#lessons-root")).includes("ยังไม่มีบทเรียนที่ผ่านการตรวจ"));
  await page.reload();
  await open(page, "lessons");
  eq(await page.locator(".lesson-card").count(), all.length);
  assert(all.length >= 16, "16 or more lessons");
  const heads = await page.locator("#lessons-root .section-title").evaluateAll(els => els.map(e => e.firstChild.textContent));
  eq(heads, ["ระดับ ปูพื้น", "ระดับ A1", "ระดับ A2"]);
  eq(await page.textContent("#lessons-root .level-count"), " · เรียนจบแล้ว 0 จาก 14 บท");
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/s-01");
  eq(page.errors, []);
  await ctx.close();
});

check("next lesson: lower levels first, the learner's tracks next, placement level respected; done lessons show stars", async () => {
  const { ctx, page } = await newPage({ init: () => {
    const done = {};
    ["s-01", "s-02", "s-03", "s-04", "s-05", "s-06", "s-07", "s-08", "s-09", "s-10", "s-11", "s-12", "s-13", "s-14", "a1-01", "a1-02", "a1-06", "a1-07", "a1-08"].forEach(id => { done[id] = { done: true, best: 7, n: 7 }; });
    done["s-02"].best = 4; /* 4/7 = 57 % → 2 stars */
    localStorage.setItem("tl.lessons", JSON.stringify(done));
    localStorage.setItem("tl.tracks", JSON.stringify(["daily"]));
  } });
  await open(page, "lessons");
  /* left in A1: a1-03, a1-04, a1-05 (aquatics), a1-09, a1-10 (daily), a1-11…a1-15 (core / kids) → the learner's track first */
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/a1-09");
  assert(await page.isVisible(".lesson-card.is-done"));
  eq(await page.locator('.lesson-card[href="#lessons/s-01"] .star.is-on').count(), 3);
  eq(await page.locator('.lesson-card[href="#lessons/s-02"] .star.is-on').count(), 2);
  eq(await page.getAttribute('.lesson-card[href="#lessons/s-02"] .stars', "aria-label"), "ได้ 2 จาก 3 ดาว");
  await page.evaluate(() => Store.set("placement", { level: "A2" }));
  await page.reload();
  await page.waitForFunction(() => document.querySelector("#lessons-root .today-card"));
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/a2-07");
  await ctx.close();
});

check("children (interest kids): no AI part, work lessons not suggested first; others never get kids-only lessons first", async () => {
  const done = ids => { const o = {}; ids.forEach(id => { o[id] = { done: true, best: 5, n: 5 }; }); return JSON.stringify(o); };
  /* kids: s-04 (core + office) is skipped for s-05 */
  let { ctx, page } = await newPage({ init: d => { localStorage.setItem("tl.tracks", '["kids"]'); localStorage.setItem("tl.lessons", d); },
    initArg: done(["s-01", "s-02", "s-03"]) });
  await open(page, "lessons");
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/s-05");
  assert(await page.isVisible('.lesson-card[href="#lessons/s-04"]'), "work lessons stay in the list");
  await open(page, "lessons/a1-04");
  await page.waitForSelector(".dialogue", { state: "attached" });
  eq(await page.locator(".ai-card").count(), 0);
  eq(page.errors, []);
  await ctx.close();
  /* the same learner without kids: s-04 next, the AI part is there */
  ({ ctx, page } = await newPage({ init: d => localStorage.setItem("tl.lessons", d), initArg: done(["s-01", "s-02", "s-03"]) }));
  await open(page, "lessons");
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/s-04");
  await open(page, "lessons/a1-04");
  await page.waitForSelector(".ai-card", { state: "attached" });
  await ctx.close();
  /* children's lesson s-09 (kids only): adults go on to s-10, children get s-09 */
  const upTo8 = done(["s-01", "s-02", "s-03", "s-04", "s-05", "s-06", "s-07", "s-08"]);
  ({ ctx, page } = await newPage({ init: d => localStorage.setItem("tl.lessons", d), initArg: upTo8 }));
  await open(page, "lessons");
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/s-10");
  await ctx.close();
  ({ ctx, page } = await newPage({ init: d => { localStorage.setItem("tl.tracks", '["kids"]'); localStorage.setItem("tl.lessons", d); }, initArg: upTo8 }));
  await open(page, "lessons");
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/s-09");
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
  await toPart(page, ".phrase-list");
  await page.locator(".phrase .speak-btn").first().click();
  eq(await page.evaluate(() => window.__spoken[0]), "Welcome to the championships.");
  await toPart(page, ".model summary");
  await page.click(".model summary");
  assert(await page.isVisible(".model-body"));
  await toPart(page, ".ai-card");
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
  await page.waitForSelector("#set-lessons a");
  assert(await page.isVisible('#set-lessons a[href="#lessons/a1-09"]'), "shopping words link to the shopping lesson");
  eq(page.errors, []);
  await ctx.close();
});

check("interactive parts: guess-the-Thai mode, spot the mistake, chat dialogue with play-all and role-play, task done", async () => {
  const { ctx, page } = await newPage({ reduced: false });
  await open(page, "lessons/a1-04");
  const L = require("../../content/lessons/a1-04.json");
  /* phrases: guess mode hides every Thai meaning; one button shows one */
  await toPart(page, ".phrase-list");
  const first = page.locator(".phrase-list .phrase").first();
  assert(await first.locator(".phrase-th").isVisible());
  await page.click(".guess-toggle");
  eq(await page.getAttribute(".guess-toggle", "aria-pressed"), "true");
  assert(await first.locator(".phrase-th").isHidden(), "Thai hidden in guess mode");
  await first.locator(".reveal-btn").click();
  assert(await first.locator(".phrase-th").isVisible(), "one meaning shown");
  eq(await first.locator(".reveal-btn").getAttribute("aria-expanded"), "true");
  assert(await page.locator(".phrase-list .phrase").nth(1).locator(".phrase-th").isHidden(), "others stay hidden");
  /* grammar: the right sentence waits until the learner taps */
  await toPart(page, ".compare");
  const cmp = page.locator(".compare").first();
  assert(await cmp.locator(".cmp-answer").isHidden());
  await cmp.locator(".fix-btn").click();
  assert(await cmp.locator(".cmp-answer").isVisible());
  const g = L.sections.find(x => x.kind === "grammar").compare[0];
  assert((await cmp.locator(".cmp-right").textContent()).includes(g.right));
  /* dialogue: chat bubbles on two sides */
  const d = L.sections.find(x => x.kind === "dialogue");
  const who = [...new Set(d.lines.map(l => l.who).filter(Boolean))];
  await toPart(page, ".dialogue");
  eq(await page.locator(".dialogue .line.side-a").count(), d.lines.filter(l => l.who === who[0]).length);
  assert(await page.locator(".dialogue .line.side-b").count() > 0);
  /* play all reads every line in order */
  await page.evaluate(() => { window.__spoken = []; });
  await page.click(".play-all");
  await page.waitForFunction(n => window.__spoken.length >= n, d.lines.length, { timeout: 20000 });
  eq(await page.evaluate(() => window.__spoken), d.lines.map(l => l.en.replace(/\n/g, " ")));
  await page.waitForFunction(() => document.querySelector(".play-all").getAttribute("aria-pressed") === "false");
  /* role-play: the learner's lines are hidden until shown */
  await page.click(`.role-btn[data-role="${who[1]}"]`);
  assert(await page.isVisible(".role-hint"));
  const mine = page.locator(".dialogue .line.is-mine").first();
  assert(await mine.locator(".line-en").isHidden(), "own line hidden");
  assert(await mine.locator(".line-th").isVisible(), "Thai cue shown");
  assert(await page.locator(".dialogue .line:not(.is-mine) .line-en").first().isVisible(), "the other speaker's lines shown");
  await mine.locator(".line-reveal").click();
  assert(await mine.locator(".line-en").isVisible());
  await page.click(`.role-btn[data-role="${who[1]}"]`);
  eq(await page.locator(".dialogue .line.is-mine").count(), 0);
  /* task: ticking every checklist item says the task is done */
  await toPart(page, ".checklist");
  const boxes = page.locator(".checklist input");
  const nBox = await boxes.count();
  for (let i = 0; i < nBox; i++) await boxes.nth(i).check();
  assert((await page.textContent(".task-done")).includes("ภารกิจสำเร็จ"));
  await boxes.first().uncheck();
  eq((await page.textContent(".task-done")).trim(), "");
  await layoutOk(page, "interactive parts");
  eq(page.errors, []);
  await ctx.close();
});

check("no voices: the play-all button is hidden; role-play still works", async () => {
  const { ctx, page } = await newPage({ speech: false });
  await open(page, "lessons/a1-04");
  await toPart(page, ".dialogue");
  assert(await page.isHidden(".play-all"));
  assert(await page.locator(".role-btn").first().isVisible());
  await ctx.close();
});

check("match: tap a word then its meaning; numbers show the pairs; tapping a pair takes it apart", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/a1-01");
  await startPractice(page);
  for (;;) {
    const tp = await page.evaluate(() => { const r = Lessons._run(); return r.items[r.i].type; });
    if (tp === "match") break;
    await answer(page, true); await page.click("#ex-next");
  }
  const it = await page.evaluate(() => { const r = Lessons._run(); return r.items[r.i]; });
  assert(await page.isDisabled("#ex-check"));
  await page.click("#match-l-0");
  eq(await page.getAttribute("#match-l-0", "aria-pressed"), "true");
  await page.click("#match-r-0");
  assert((await page.getAttribute("#match-l-0", "class")).includes("is-paired"));
  eq((await page.textContent("#match-r-0 .pair-num")).trim(), "1");
  await page.click("#match-r-0");
  assert(!(await page.getAttribute("#match-l-0", "class")).includes("is-paired"), "tapping the meaning undoes the pair");
  for (let i = 0; i < it.pairs.length; i++) { await page.click("#match-l-" + i); await page.click("#match-r-" + i); }
  assert(!(await page.isDisabled("#ex-check")));
  await page.click("#ex-check");
  assert((await page.textContent("#ex-feedback")).includes("ถูกต้อง"));
  eq(await page.locator(".pair.is-right").count(), it.pairs.length);
  await ctx.close();
});

check("streak badge after two right answers in a row; summary shows stars and the best streak", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/a1-01");
  await startPractice(page);
  const n = await page.evaluate(() => Lessons._run().items.length);
  for (let i = 0; i < n; i++) {
    await answer(page, true);
    const fb = await page.textContent("#ex-feedback");
    if (i === 0) assert(!fb.includes("ถูกติดกัน"), "no badge after one");
    if (i >= 1) assert(fb.includes("ถูกติดกัน " + (i + 1) + " ข้อ"), "streak " + (i + 1));
    await page.click("#ex-next");
  }
  await page.waitForSelector("#practice .summary-card");
  eq(await page.locator("#practice .stars-lg .star.is-on").count(), 3);
  assert(await page.locator("#practice .burst").count() === 1);
  eq(await page.locator("#practice .burst").evaluate(e => getComputedStyle(e).display), "none", "confetti off under reduced motion");
  assert((await page.textContent("#practice .sum-streak")).includes("ถูกติดกันมากที่สุด " + n + " ข้อ"));
  await ctx.close();
});

check("practice: all five types, explanations after each answer, summary with every explanation, lesson marked done", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/a1-01");
  await startPractice(page);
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
  await startPractice(page);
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
    await page.waitForSelector("#lesson-step");
    await startPractice(page);
    firsts.add(await page.locator("#practice .option").first().textContent());
  }
  assert(firsts.size > 1, "first option changes between runs");
  await ctx.close();
});

check("order exercise accepts the alternative word order in 'also' (s-03: Could you please speak more slowly?)", async () => {
  const { ctx, page } = await newPage();
  await open(page, "lessons/s-03");
  await startPractice(page);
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
  await startPractice(page);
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

check("animated icons: a right answer's ✓ draws itself, a wrong one gets ✗; no motion under reduced motion", async () => {
  for (const reduced of [false, true]) {
    const { ctx, page } = await newPage({ width: 390, reduced: reduced ? undefined : false });
    await open(page, "lessons/a1-04");
    await startPractice(page);
    await answer(page, true);
    const ok = await page.evaluate(() => { const p = document.querySelector("#ex-feedback .mark-ic.is-ok path");
      return p && { len: p.getAttribute("pathLength"), anim: getComputedStyle(p).animationName }; });
    assert(ok, "✓ icon in the feedback");
    eq(ok.len, "1");
    eq(ok.anim, reduced ? "none" : "ic-draw", reduced ? "still under reduced motion" : "draws itself");
    await page.click("#ex-next");
    await answer(page, false);
    assert(await page.locator("#ex-feedback .mark-ic.is-no").count(), "✗ icon after a wrong answer");
    assert(!(await page.textContent("#ex-feedback .feedback-title")).includes("✗"), "the icon replaces the ✗ character");
    eq(page.errors, []);
    await ctx.close();
  }
});

check("one part at a time: next / back, part count, finish on the last part, resumes where the learner left", async () => {
  const { ctx, page } = await newPage({ width: 390 });
  await open(page, "lessons/a1-04");
  const n = await page.locator(".lesson-part").count();
  assert(n >= 6, "lesson has its parts");
  const visible = () => page.evaluate(() => [...document.querySelectorAll(".lesson-part")].filter(p => !p.hidden).length);
  eq(await visible(), 1, "only one part on screen");
  assert((await page.textContent("#lesson-step")).includes("ส่วนที่ 1 จาก " + n), "step header counts the parts");
  assert(await page.isHidden("#part-prev"), "no back button on the first part");
  assert(await page.isVisible(".lesson-main .goals"), "goals shown with the first part");
  await page.click("#part-next");
  assert((await page.textContent("#lesson-step")).includes("ส่วนที่ 2 จาก " + n));
  eq(await visible(), 1);
  assert(await page.isHidden(".lesson-main .goals"), "goals only with the first part");
  assert(await page.isVisible("#part-prev"));
  await page.click("#part-prev");
  assert((await page.textContent("#lesson-step")).includes("ส่วนที่ 1 จาก " + n));
  /* not locked: the learner can jump to the last part without the practice */
  for (let i = 1; i < n; i++) await page.click("#part-next");
  assert((await page.textContent("#lesson-step")).includes("ส่วนที่ " + n + " จาก " + n));
  assert(await page.isHidden("#part-next"), "no next on the last part");
  eq((await page.textContent("#part-finish")).trim(), "จบบทเรียน");
  assert(await page.isVisible(".next-lesson"), "next lesson offered at the end");
  /* phone: the parts list opens from the step header */
  await page.click("#lesson-step-btn");
  eq(await page.getAttribute("#lesson-step-btn", "aria-expanded"), "true");
  await page.locator("#step-list .step-pick").nth(2).click();
  assert((await page.textContent("#lesson-step")).includes("ส่วนที่ 3 จาก " + n));
  assert(await page.isHidden("#step-list"), "list folds after a pick");
  /* resumes at the saved part */
  await open(page, "lessons/a1-04");
  assert((await page.textContent("#lesson-step")).includes("ส่วนที่ 3 จาก " + n), "opens where the learner left");
  await page.click("#part-finish").catch(() => {});
  await layoutOk(page, "steps");
  eq(page.errors, []);
  await ctx.close();
});

check("finish goes back to the list; a finished lesson opens at part 1", async () => {
  const { ctx, page } = await newPage({ width: 390 });
  await open(page, "lessons/s-03");
  await toPart(page, "#part-finish");
  await page.click("#part-finish");
  await page.waitForFunction(() => location.hash === "#lessons");
  await page.evaluate(() => Store.update("lessons", m => { m["s-03"] = { done: true, score: 5, n: 5, best: 5 }; return m; }, {}));
  await open(page, "lessons/s-03");
  assert((await page.textContent("#lesson-step")).includes("ส่วนที่ 1 จาก"), "finished lesson starts again from part 1");
  eq(page.errors, []);
  await ctx.close();
});

check("wide screens: contents list beside the lesson ticks the parts passed; goals and words move to the right at 1440px", async () => {
  const { ctx, page } = await newPage({ width: 1366 });
  await open(page, "lessons");
  assert(await page.isVisible(".level-count"), "level shows how many are done");
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector(".lesson-list")).gridTemplateColumns.split(" ").length);
  eq(cols, 2, "two lesson cards a row at 1366");
  await open(page, "lessons/a1-04");
  assert(await page.isVisible("#lesson-toc"), "contents list shown on PC");
  const n = await page.locator("#lesson-toc .toc-link").count();
  eq(n, await page.locator(".lesson-part").count(), "one link per lesson part");
  assert(!(await page.isVisible("#lesson-aside")), "no right column below 1440");
  await page.locator("#lesson-toc .toc-link").nth(3).click();
  await page.waitForFunction(() => [...document.querySelectorAll("#lesson-toc .toc-link")].indexOf(document.querySelector("#lesson-toc .toc-link[aria-current=location]")) === 3);
  assert((await page.evaluate(() => location.hash)) === "#lessons/a1-04", "a contents link does not change the page address");
  eq(await page.locator("#lesson-toc .toc-link.is-seen").count(), 3, "earlier parts ticked");
  assert((await page.textContent(".toc-count")).includes("3"), "count follows");
  await page.setViewportSize({ width: 1440, height: 860 });
  await page.waitForFunction(() => document.querySelector("#lesson-aside #lesson-vocab"));
  assert(await page.isVisible("#lesson-aside .goals"), "goals in the right column");
  eq(await page.locator("#lesson-vocab").count(), 1, "vocab card moved, not copied");
  await page.setViewportSize({ width: 1200, height: 860 });
  await page.waitForFunction(() => !document.querySelector("#lesson-aside #lesson-vocab"));
  eq(page.errors, []);
  await ctx.close();
});

check("phone: no side contents list; the step header lists the parts", async () => {
  const { ctx, page } = await newPage({ width: 390 });
  await open(page, "lessons/a1-04");
  assert(!(await page.isVisible("#lesson-toc")), "contents list hidden on phones");
  assert(await page.isVisible(".lesson-main .goals"), "goals stay in the lesson");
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
      await startPractice(page);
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
