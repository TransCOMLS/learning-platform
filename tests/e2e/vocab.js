/* Browser tests of the vocabulary page: drafts gate, word lists with voice, spaced-repetition review,
   quiz with right/wrong explanations and summary, settings that affect it, and layout at every size/theme. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");

const SHOTS = path.join(__dirname, "../screenshots");
let srv, browser;

/* a stand-in for the device voices, so tests do not depend on the machine */
function fakeSpeech() {
  window.__spoken = [];
  const voices = [{ lang: "en-US", name: "Test US", localService: true }, { lang: "en-GB", name: "Test UK", localService: true }];
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  Object.defineProperty(window, "speechSynthesis", { value: {
    getVoices: () => voices, cancel() {}, addEventListener() {},
    speak(u) { window.__spoken.push({ text: u.text, lang: u.lang, rate: u.rate }); }
  } });
}
function noSpeech() {
  Object.defineProperty(window, "speechSynthesis", { value: undefined });
}

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 860 }, colorScheme: opts.scheme || "light",
    serviceWorkers: "block", reducedMotion: "reduce" });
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
  await page.waitForFunction(() => document.querySelector("#vocab-root") && document.querySelector("#vocab-root").children.length > 0);
}
async function layoutOk(page, label) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(over <= 0, label + ": horizontal overflow " + over);
  const small = await page.evaluate(() => [...document.querySelectorAll("#vocab-root a, #vocab-root button")].filter(el => {
    const b = el.getBoundingClientRect(); if (!b.width && !b.height) return false;
    return b.height < 44 || b.width < 44;
  }).map(el => el.textContent.trim().slice(0, 20)));
  eq(small, [], label + ": small tap targets");
}
/* answers the current quiz question; right = true picks the answer, false a wrong option */
async function answer(page, right) {
  const idx = await page.evaluate(r => {
    const q = Vocab._quiz(), cur = q.qs[q.i];
    return cur.options.findIndex(o => (o === cur.w) === r);
  }, right);
  await page.locator(".options .option").nth(idx).click();
  await page.waitForSelector("#quiz-feedback");
}

const VOCAB_SETS = JSON.parse(fs.readFileSync(path.join(__dirname, "../../content/index.json"), "utf8")).files.filter(f => f.type === "vocab").length;

check("start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

check("learners see only reviewed sets; ?drafts=1 shows every set with a banner", async () => {
  const { ctx, page } = await newPage();
  const reviewed = JSON.parse(fs.readFileSync(path.join(__dirname, "../../content/index.json"), "utf8")).files
    .filter(f => f.type === "vocab")
    .filter(f => JSON.parse(fs.readFileSync(path.join(__dirname, "../../content", f.path), "utf8")).review.status !== "draft").length;
  await open(page, "vocab", false);
  if (reviewed) eq(await page.locator(".set-card").count(), reviewed);
  else assert((await page.textContent("#vocab-root")).includes("ยังไม่มีชุดคำศัพท์ที่ผ่านการตรวจ"));
  eq(await page.locator("#vocab-root .notice-warn").count(), 0, "no draft banner for learners");
  await page.reload();
  await open(page, "vocab", true);
  assert(await page.isVisible("#vocab-root .notice-warn"));
  eq(await page.locator(".set-card").count(), VOCAB_SETS);
  assert((await page.textContent("#vocab-root .today-count")).includes("คำใหม่ 10 คำ"));
  eq(page.errors, []);
  await ctx.close();
});

check("set cards start folded; tapping one opens it and folds the one open before", async () => {
  const { ctx, page } = await newPage();
  await open(page, "vocab");
  eq(await page.locator(".set-body:visible").count(), 0, "all folded");
  const heads = page.locator(".set-head");
  assert((await heads.first().textContent()).includes("30 คำ"), "folded row shows the word count");
  await heads.nth(0).click();
  eq(await page.locator(".set-body:visible").count(), 1);
  eq(await heads.nth(0).getAttribute("aria-expanded"), "true");
  assert(await page.locator(".set-card").nth(0).locator('a[href^="#vocab/quiz/"]').isVisible());
  await heads.nth(2).click();
  eq(await page.locator(".set-body:visible").count(), 1, "only one open");
  eq(await heads.nth(0).getAttribute("aria-expanded"), "false");
  eq(await heads.nth(2).getAttribute("aria-expanded"), "true");
  await heads.nth(2).click();
  eq(await page.locator(".set-body:visible").count(), 0, "tapping the open one folds it");
  eq(page.errors, []);
  await ctx.close();
});

check("sets matching the learner's tracks come first", async () => {
  const { ctx, page } = await newPage({ init: () => localStorage.setItem("tl.tracks", '["office"]') });
  await open(page, "vocab");
  const titles = await page.locator(".set-title-en").allTextContents();
  eq(titles[0], "Everyday work words", "the office set leads");
  await ctx.close();
  /* the init script sets tracks on every load, so each choice gets its own page */
  for (const [tracks, first] of [['["daily"]', "Time, dates and appointments"], ['["shop"]', "Everyday work words"]]) {
    const p2 = await newPage({ init: new Function("localStorage.setItem('tl.tracks', '" + tracks + "')") });
    await open(p2.page, "vocab");
    const t2 = await p2.page.locator(".set-title-en").allTextContents();
    eq(t2[0], first, tracks + " → first set");
    eq(t2.length, VOCAB_SETS, tracks + ": every set is still listed");
    await p2.ctx.close();
  }
});

check("word list: Thai meaning, example, US/UK note, tip, and voice buttons that read aloud", async () => {
  const { ctx, page } = await newPage();
  await open(page, "vocab/set/pool-venue");
  eq(await page.locator(".word").count(), require("../../content/vocab/pool-venue.json").words.length);
  assert(await page.isVisible('.word:has-text("changing room") .word-note'));
  assert((await page.textContent('.word:has-text("changing room")')).includes("locker room"));
  await page.locator('.word:has-text("lane rope") .word-head .speak-btn').first().click();
  await page.locator('.word:has-text("lane rope") .word-head .speak-slow').click();
  const spoken = await page.evaluate(() => window.__spoken);
  eq(spoken[0].text, "lane rope"); assert(spoken[1].rate < spoken[0].rate, "slow button is slower");
  await layoutOk(page, "word list");
  await ctx.close();
});

check("no voices on the device: sound buttons hidden, settings explain why, no listening questions", async () => {
  const { ctx, page } = await newPage({ speech: false });
  await open(page, "vocab/set/work-basics");
  eq(await page.locator(".speak-btn:visible").count(), 0);
  await page.goto(srv.url + "?drafts=1#settings");
  assert(await page.isVisible("#voice-none"));
  assert(await page.isHidden("#voice-opts"));
  await open(page, "vocab/quiz/work-basics");
  const types = await page.evaluate(() => Vocab._quiz().qs.map(q => q.type));
  assert(!types.includes("listen"));
  eq(page.errors, []);
  await ctx.close();
});

/* index (1-based key) of the right option in the current review question */
const rightKey = page => page.evaluate(() => { const q = Vocab._session().q; return String(q.options.indexOf(q.w) + 1); });

check("review: new word card, pick the answer, why shown, wrong comes back, grade set by the answer, done, data saved", async () => {
  const { ctx, page } = await newPage();
  await open(page, "vocab");
  await page.click('#vocab-root a[href="#vocab/review"]');
  await page.waitForSelector("#review-try");                /* a new word is shown in full first */
  assert((await page.textContent(".session-top")).includes("คำที่ 1 จาก 10"));
  const th = await page.evaluate(async () => { const s = Vocab._session(), all = await Vocab.sets(); return all.flatMap(x => x.words).find(w => w.gid === s.queue[0]).th; });
  assert((await page.textContent(".review-learn")).includes(th), "the learn card shows the meaning");
  eq(await page.locator(".grade, #flash-show").count(), 0, "no self-grading");
  await page.click("#review-try");
  await page.waitForSelector(".review-card .option");
  eq(await page.locator(".review-card .option").count(), 4);
  eq(await page.evaluate(() => Vocab._session().q.type), "meaning", "a new word is first asked for its meaning");
  const firstGid = await page.evaluate(() => Vocab._session().queue[0]);
  /* pick a wrong option → red, right one shown green, why, comes back later in this session */
  const wrongKey = await page.evaluate(() => { const q = Vocab._session().q; return q.options.findIndex(o => o !== q.w) + 1; });
  await page.click(`.review-card .option[data-key="${wrongKey}"]`);
  await page.waitForSelector("#review-feedback.is-wrong");
  eq(await page.locator(".option.is-wrong").count(), 1);
  eq(await page.locator(".option.is-right").count(), 1);
  assert(await page.locator("#review-feedback .why li").count() >= 2, "why right + why the choice is wrong");
  assert((await page.textContent("#review-feedback")).includes("คำตอบที่ถูก"));
  assert((await page.textContent("#review-feedback")).includes("ถามคำนี้อีกครั้ง"));
  assert((await page.textContent(".session-top")).includes("จาก 11"));
  eq(await page.evaluate(gid => Store.get("srs")[gid].interval, firstGid), 0, "wrong = again");
  await page.click("#review-next");
  /* the rest by keyboard: Enter on a new word's card, number key for the answer, Enter for next */
  let streakSeen = false, gotBack = false;
  for (let i = 1; i < 11; i++) {
    await page.waitForSelector("#review-try, .review-card .option:not([disabled])");
    if (await page.locator("#review-try").count()) {
      await page.keyboard.press("Enter");
      await page.waitForSelector(".review-card .option:not([disabled])");
    }
    if (await page.evaluate(() => { const s = Vocab._session(); return s.queue[s.i]; }) === firstGid) gotBack = true;
    await page.keyboard.press(await rightKey(page));
    await page.waitForSelector("#review-feedback.is-right");
    assert((await page.textContent("#review-feedback")).includes("ทวนอีกครั้งใน"));
    if (await page.locator("#review-feedback .streak").count()) streakSeen = true;
    await page.keyboard.press("Enter");
  }
  assert(gotBack, "the missed word came back in the same session");
  assert(streakSeen, "streak badge after 2 right in a row");
  await page.waitForSelector(".done-card");
  const done = await page.textContent(".done-card");
  assert(done.includes("10 คำ"), done);
  assert(done.includes("ตอบถูก 10 ครั้ง") && done.includes("ตอบผิด 1 ครั้ง"), done);
  assert(done.includes("ถูกติดกันมากที่สุด"), done);
  const data = await page.evaluate(() => ({ srs: Store.get("srs"), log: Store.get("srsNew"), days: Store.get("days") }));
  eq(Object.keys(data.srs).length, 10);
  eq(data.log.count, 10);
  eq(data.days.length, 1);
  assert(Object.entries(data.srs).every(([g, s]) => g === firstGid || (s.interval === 1 && s.reps === 1)), "right = good");
  eq([data.srs[firstGid].lapses, data.srs[firstGid].interval], [1, 1], "missed then right = hard, back tomorrow");
  await open(page, "vocab");
  assert((await page.textContent("#vocab-root .today-count")).includes("ทวนครบแล้ว"));
  await page.goto(srv.url + "?drafts=1#home");
  await page.waitForSelector("#home-today:not([hidden])");
  assert((await page.textContent("#today-list")).includes("ทวนคำศัพท์วันนี้ครบแล้ว"), "home says today's review is done");
  eq(page.errors, []);
  await ctx.close();
});

check("home: plain for new visitors; a 'today' card once the learner has started", async () => {
  const { ctx, page } = await newPage();
  await page.goto(srv.url + "?drafts=1#home");
  await page.waitForTimeout(400);
  assert(await page.isHidden("#home-today"), "new visitor: no today card");
  eq(await page.getAttribute("#hero-cta", "href"), "#placement");
  await page.evaluate(() => Store.set("days", [Stats.today()]));
  await page.goto(srv.url + "?drafts=1#vocab"); await page.goto(srv.url + "?drafts=1#home");
  await page.waitForSelector("#home-today:not([hidden])");
  const text = await page.textContent("#today-list");
  assert(text.includes("เรียนต่อเนื่อง 1 วัน") && text.includes("วันนี้เรียนแล้ว"), text);
  assert(text.includes("คำใหม่ 10 คำ") && text.includes("บทต่อไป") && text.includes("ยังไม่ได้วัดระดับ"), text);
  await ctx.close();
});

check("new words per day setting changes today's count", async () => {
  const { ctx, page } = await newPage();
  await page.goto(srv.url + "?drafts=1#settings");
  await page.click('#newday-seg label:has(input[value="5"])');
  eq(await page.evaluate(() => Store.get("newPerDay")), 5);
  await open(page, "vocab");
  assert((await page.textContent("#vocab-root .today-count")).includes("คำใหม่ 5 คำ"));
  await ctx.close();
});

check("quiz: every answer explains why it is right or wrong, then a summary with all explanations", async () => {
  const { ctx, page } = await newPage();
  await open(page, "vocab/quiz/work-basics");
  const n = await page.evaluate(() => Vocab._quiz().qs.length);
  eq(n, 10);
  const types = await page.evaluate(() => Vocab._quiz().qs.map(q => q.type));
  ["meaning", "word", "blank", "listen"].forEach(tp => assert(types.includes(tp), "has " + tp));
  /* first answer wrong */
  await answer(page, false);
  const fb = await page.textContent("#quiz-feedback");
  assert(fb.includes("ยังไม่ถูก") && fb.includes("คำตอบที่ถูก") && fb.includes("ส่วน"), "wrong answer explained: " + fb);
  eq(await page.locator(".option:disabled").count(), 4, "options locked after answering");
  await layoutOk(page, "quiz feedback");
  await page.screenshot({ path: path.join(SHOTS, "vocab-quiz-feedback.png"), fullPage: true });
  await page.click("#quiz-next");
  for (let i = 1; i < n; i++) {
    await answer(page, true);
    const ok = await page.textContent("#quiz-feedback");
    assert(ok.includes("ถูกต้อง") && !ok.includes("ส่วน “"), "right answer explained: " + ok);
    await page.click("#quiz-next");
  }
  await page.waitForSelector(".summary-card");
  assert((await page.textContent(".score")).includes("ได้ 9 จาก 10"));
  eq(await page.locator(".sum-item").count(), 10);
  eq(await page.locator(".sum-item.is-wrong").count(), 1);
  assert(await page.locator(".sum-item .why li").count() >= 10, "every question has an explanation");
  assert((await page.textContent(".sum-item.is-wrong")).includes("คำตอบของคุณ"));
  eq(await page.evaluate(() => Store.get("quiz")["work-basics"].best), 9);
  await layoutOk(page, "summary");
  await page.screenshot({ path: path.join(SHOTS, "vocab-quiz-summary.png"), fullPage: true });
  /* wrong word goes to review */
  const wrongGid = await page.evaluate(() => Vocab._quiz().qs.find(q => q.chosen !== q.w).w.gid);
  await page.click("#quiz-to-review");
  await page.waitForSelector(".review-card .option");      /* already seen in the quiz → asked straight away */
  eq(await page.evaluate(() => Vocab._session().queue[0]), wrongGid);
  /* again */
  await open(page, "vocab/quiz/work-basics");
  eq(page.errors, []);
  await ctx.close();
});

check("blank questions have exactly one option that fits (other parts of speech)", async () => {
  const { ctx, page } = await newPage();
  for (let k = 0; k < 5; k++) {
    await open(page, "vocab/quiz/people-roles");
    const bad = await page.evaluate(() => Vocab._quiz().qs.filter(q => q.type === "blank")
      .filter(q => q.options.some(o => o !== q.w && o.pos === q.w.pos)).length);
    eq(bad, 0);
    await page.evaluate(() => Vocab.reload());
  }
  await ctx.close();
});

check("listening question plays the word by itself", async () => {
  const { ctx, page } = await newPage();
  await open(page, "vocab/quiz/pool-venue");
  for (let i = 0; i < 10; i++) {
    const type = await page.evaluate(() => { const q = Vocab._quiz(); return q.qs[q.i].type; });
    if (type === "listen") {
      await page.waitForFunction(() => window.__spoken.length > 0);
      const w = await page.evaluate(() => { const q = Vocab._quiz(); return q.qs[q.i].w.en; });
      eq(await page.evaluate(() => window.__spoken[window.__spoken.length - 1].text), w);
      break;
    }
    await answer(page, true); await page.click("#quiz-next");
  }
  await ctx.close();
});

check("settings: accent picks the UK voice", async () => {
  const { ctx, page } = await newPage();
  await page.goto(srv.url + "#settings");
  assert(await page.isVisible("#voice-opts"));
  await page.click('#accent-seg label:has(input[value="UK"])');
  await page.click("#voice-test");
  eq(await page.evaluate(() => window.__spoken[0].lang), "en-GB");
  await ctx.close();
});

check("wide screens: word counts beside today's card; the open set shows its words with remembered ones ticked", async () => {
  const seedSrs = () => { const now = Date.now(); localStorage.setItem("tl.srs", JSON.stringify({
    "work-basics.meeting": { reps: 5, interval: 30, ease: 2.5, lapses: 0, due: now + 9e8, last: now },
    "work-basics.deadline": { reps: 1, interval: 1, ease: 2.5, lapses: 0, due: now + 8e7, last: now } })); };
  const { ctx, page } = await newPage({ width: 1366, init: seedSrs });
  await open(page, "vocab");
  assert(await page.isVisible("#vocab-stats"), "counts shown on PC");
  eq(await page.textContent("#vocab-stats .is-known b"), "1", "one word remembered");
  eq(await page.textContent("#vocab-stats .is-learning b"), "1", "one word learning");
  const card = page.locator('.set-card[data-set="work-basics"]');
  if (!(await card.evaluate(c => c.classList.contains("is-open")))) await card.locator(".set-head").click();
  assert(await card.locator(".set-words").isVisible(), "the open set lists its words");
  eq(await card.locator(".set-word.is-known").count(), 1, "remembered word ticked");
  const full = await card.evaluate(c => c.getBoundingClientRect().width / c.parentElement.getBoundingClientRect().width);
  assert(full > 0.95, "the open set spans the row");
  await layoutOk(page, "1366 vocab");
  eq(page.errors, []);
  await ctx.close();
});

check("phone: no counts card and no word list in a set", async () => {
  const { ctx, page } = await newPage({ width: 390 });
  await open(page, "vocab");
  assert(!(await page.isVisible("#vocab-stats")), "counts hidden on phones");
  const open1 = page.locator(".set-card.is-open .set-words");
  if (await open1.count()) assert(!(await open1.isVisible()), "word list hidden on phones");
  eq(page.errors, []);
  await ctx.close();
});

for (const width of [390, 320, 768, 1366]) {
  for (const scheme of ["light", "dark"]) {
    check(`${width}px ${scheme}: vocab pages fit and look right`, async () => {
      const { ctx, page } = await newPage({ width, scheme });
      const pages = [["vocab", "overview"], ["vocab/set/people-roles", "set"], ["vocab/review", "review"]];
      for (const [hash, name] of pages) {
        await open(page, hash);
        if (name === "review") {
          await page.click("#review-try");
          await page.click(`.review-card .option[data-key="${await rightKey(page)}"]`);
          await page.waitForSelector("#review-feedback");
        }
        await layoutOk(page, `${width} ${scheme} ${name}`);
        await page.screenshot({ path: path.join(SHOTS, `vocab-${width}-${scheme}-${name}.png`), fullPage: true });
      }
      await open(page, "vocab/quiz/pool-venue");
      await answer(page, false);
      await layoutOk(page, `${width} ${scheme} quiz`);
      await page.screenshot({ path: path.join(SHOTS, `vocab-${width}-${scheme}-quiz.png`), fullPage: true });
      eq(page.errors, []);
      await ctx.close();
    });
  }
}

check("close", async () => { await browser.close(); await srv.close(); });
run("e2e/vocab").then(f => process.exit(f ? 1 : 0));
