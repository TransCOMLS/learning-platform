/* Browser tests of the placement test: drafts gate, band-by-band flow that stops at the first failed band,
   "don't know", no answers shown during the test, self-assessment, result + recommended lesson,
   explanations for every item, saved result used by lessons and progress, no-voice mode, layout. */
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
    serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  await ctx.addInitScript(opts.speech === false ? noSpeech : fakeSpeech);
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") page.errors.push(m.text()); });
  return { ctx, page };
}
async function open(page, drafts = true) {
  await page.goto(srv.url + (drafts ? "?drafts=1" : "") + "#placement");
  await page.waitForFunction(() => { const r = document.querySelector("#placement-root"); return r && r.children.length > 0; });
}
async function layoutOk(page, label) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(over <= 0, label + ": horizontal overflow " + over);
  const small = await page.evaluate(() => [...document.querySelectorAll("#placement-root a, #placement-root button, #placement-root .seg label")]
    .filter(el => { const b = el.getBoundingClientRect(); if (!b.width && !b.height) return false; return b.height < 44 || b.width < 44; })
    .map(el => el.textContent.trim().slice(0, 24)));
  eq(small, [], label + ": small tap targets");
}
/* start button → (first time only) the interests question → the test */
async function startTest(page, pick = []) {
  await page.click("#placement-start");
  if (await page.locator("#interest-next").count()) {
    for (const v of pick) await page.click(`#interest-ask .choice:has(input[value="${v}"])`);
    await page.click("#interest-next");
  }
  await page.waitForSelector("#placement-root .option");
}
/* plan: {S: rightCount, A1: …}; answers right for the first n items of each band, then wrong (or "don't know") */
async function takeTest(page, plan, opts = {}) {
  await startTest(page);
  let guard = 0;
  while (guard++ < 60) {
    const st = await page.evaluate(() => { const r = Placement._run(); return r.stage === "test"
      ? { stage: r.stage, band: r.queue[r.i].it.band, idxInBand: r.i, answer: r.queue[r.i].it.answer, order: r.queue[r.i].order } : { stage: r.stage }; });
    if (st.stage !== "test") return;
    if (opts.checkNoFeedback) { eq(await page.locator("#placement-root .feedback").count(), 0, "no answers shown during the test"); }
    const right = st.idxInBand < (plan[st.band] || 0);
    if (!right && opts.dontKnow) await page.click("#dont-know");
    else {
      const pos = right ? st.order.indexOf(st.answer) : st.order.findIndex(k => k !== st.answer);
      await page.locator("#placement-root .option").nth(pos).click();
    }
  }
}
async function selfAssess(page, value) {
  const n = await page.locator(".self-item").count();
  for (let i = 0; i < n; i++) await page.locator(".self-item").nth(i).locator(`label:has(input[value="${value}"])`).click();
}

check("start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
  fs.mkdirSync(SHOTS, { recursive: true });
});

check("shown to learners only once reviewed; ?drafts=1 shows the intro", async () => {
  const { ctx, page } = await newPage();
  const reviewed = JSON.parse(fs.readFileSync(path.join(__dirname, "../../content/placement/test.json"), "utf8")).review.status === "reviewed";
  await open(page, false);
  if (reviewed) assert(await page.isVisible("#placement-start"), "learners can start the test");
  else assert((await page.textContent("#placement-root")).includes("ระหว่างการตรวจ"));
  await page.reload();
  await open(page);
  assert(await page.isVisible("#placement-start"));
  eq(await page.locator(".how-list li").count(), 4);
  await ctx.close();
});

check("beginner: fails the first band → test ends early, starter level, starter lesson recommended", async () => {
  const { ctx, page } = await newPage();
  await open(page);
  await takeTest(page, { S: 1 }, { dontKnow: true, checkNoFeedback: true });
  eq(await page.evaluate(() => Placement._run().log.length), 6, "only the first band");
  await page.waitForSelector(".self-item");
  assert(await page.isDisabled("#self-done"), "result waits for every statement");
  await selfAssess(page, 0);
  await page.click("#self-done");
  await page.waitForSelector(".result-card");
  eq(await page.textContent(".level-big"), "ปูพื้น");
  await page.waitForFunction(() => document.querySelector("#go-lesson").getAttribute("href") !== "#lessons");
  eq(await page.getAttribute("#go-lesson", "href"), "#lessons/s-03");
  /* explanations for every item, "don't know" shown as the learner's answer */
  eq(await page.locator(".sum-item").count(), 6);
  eq(await page.locator(".sum-item .why").count(), 6);
  assert((await page.textContent(".sum-item.is-wrong")).includes("คำตอบของคุณ: ไม่รู้"));
  const saved = await page.evaluate(() => Store.get("placement"));
  eq([saved.level, saved.start], ["S", "S"]);
  eq(page.errors, []);
  await ctx.close();
});

check("A2 learner who cannot speak/write yet: gap advice, start at A2, A2 lesson recommended", async () => {
  const { ctx, page } = await newPage();
  await open(page);
  await takeTest(page, { S: 6, A1: 5, A2: 4, B1: 2 });
  await page.waitForSelector(".self-item");
  await selfAssess(page, 1);
  await page.screenshot({ path: path.join(SHOTS, "placement-self.png"), fullPage: true });
  await page.click("#self-done");
  await page.waitForSelector(".result-card");
  eq(await page.textContent(".level-big"), "A2");
  assert((await page.textContent(".result-card")).includes("ดีกว่าที่พูดและเขียนได้"), "gap advice");
  assert((await page.textContent(".start-line")).includes("A2"));
  await page.waitForFunction(() => document.querySelector("#go-lesson").getAttribute("href") !== "#lessons");
  eq(await page.getAttribute("#go-lesson", "href"), "#lessons/a2-01");
  eq(await page.locator(".band-h").count(), 4, "explanations grouped by band");
  await layoutOk(page, "result");
  await page.screenshot({ path: path.join(SHOTS, "placement-result.png"), fullPage: true });
  /* progress page and lessons use the result */
  await page.goto(srv.url + "?drafts=1#progress");
  await page.waitForFunction(() => document.querySelector("#stat-level").textContent === "A2");
  await page.goto(srv.url + "?drafts=1#lessons");
  await page.waitForSelector("#lessons-root .today-card");
  eq(await page.getAttribute("#lessons-root .today-card a.btn-primary", "href"), "#lessons/a2-01");
  /* coming back shows the last result and a retake button */
  await open(page);
  assert(await page.isVisible(".last-result"));
  assert((await page.textContent("#placement-start")).includes("อีกครั้ง"));
  eq(page.errors, []);
  await ctx.close();
});

check("strong learner reaches B2: beyond-the-app notice, 30 items explained", async () => {
  const { ctx, page } = await newPage();
  await open(page);
  await takeTest(page, { S: 6, A1: 6, A2: 6, B1: 6, B2: 5 });
  await selfAssess(page, 2);
  await page.click("#self-done");
  await page.waitForSelector(".result-card");
  eq(await page.textContent(".level-big"), "B2");
  assert((await page.textContent(".result-card")).includes("สูงกว่าเนื้อหาปัจจุบัน"));
  eq(await page.locator(".sum-item").count(), 30);
  await ctx.close();
});

check("listening items play the sentence; without voices they are skipped", async () => {
  let { ctx, page } = await newPage();
  await open(page);
  await startTest(page);
  for (let i = 0; i < 6; i++) {
    const it = await page.evaluate(() => { const r = Placement._run(); return r.queue[r.i].it; });
    if (it.skill === "listening") {
      await page.waitForFunction(() => window.__spoken.length > 0);
      eq(await page.evaluate(() => window.__spoken.slice(-1)[0]), it.say);
      break;
    }
    await page.click("#dont-know");
  }
  await ctx.close();
  ({ ctx, page } = await newPage({ speech: false }));
  await open(page);
  assert((await page.textContent("#placement-root")).includes("ข้อฟังเสียงจะถูกข้าม"));
  await startTest(page);
  eq(await page.evaluate(() => Placement._run().queue.length), 5);
  eq(await page.evaluate(() => Placement._run().queue.some(q => q.it.skill === "listening")), false);
  await ctx.close();
});

check("interests are asked once before the test (max 2, none = all) and not again on a retake", async () => {
  const { ctx, page } = await newPage();
  await open(page);
  eq(await page.evaluate(() => Store.get("tracks", null)), null);
  await page.click("#placement-start");
  await page.waitForSelector("#interest-ask");
  eq(await page.locator("#placement-root .option").count(), 0, "test not started yet");
  eq(await page.locator("#interest-ask .choice").count(), 3);
  await page.click('#interest-ask .choice:has(input[value="office"])');
  await page.click('#interest-ask .choice:has(input[value="daily"])');
  assert(await page.isDisabled('#interest-ask input[value="aquatics"]'), "third choice disabled");
  await page.click("#interest-next");
  await page.waitForSelector("#placement-root .option");
  eq(await page.evaluate(() => Store.get("tracks")), ["office", "daily"]);
  await page.evaluate(() => { Store.remove("placement"); });
  await page.reload();
  await open(page);
  await page.click("#placement-start");
  await page.waitForSelector("#placement-root .option");
  eq(await page.locator("#interest-ask").count(), 0, "asked only once");
  eq(page.errors, []);
  await ctx.close();
});

check("choosing nothing means all areas and still starts the test", async () => {
  const { ctx, page } = await newPage();
  await open(page);
  await startTest(page);
  eq(await page.evaluate(() => Store.get("tracks", null)), []);
  await ctx.close();
});

for (const width of [390, 320, 768, 1366]) {
  for (const scheme of ["light", "dark"]) {
    check(`${width}px ${scheme}: placement screens fit`, async () => {
      const { ctx, page } = await newPage({ width, scheme });
      await open(page);
      await layoutOk(page, "intro");
      await page.click("#placement-start");
      await page.waitForSelector("#interest-ask");
      await layoutOk(page, "interests");
      await page.screenshot({ path: path.join(SHOTS, `placement-${width}-${scheme}-interests.png`), fullPage: true });
      await page.click("#interest-next");
      await page.waitForSelector("#placement-root .option");
      await layoutOk(page, "question");
      await page.screenshot({ path: path.join(SHOTS, `placement-${width}-${scheme}-question.png`), fullPage: true });
      for (let i = 0; i < 6; i++) await page.click("#dont-know");
      await page.waitForSelector(".self-item");
      await layoutOk(page, "self");
      await selfAssess(page, 0);
      await page.click("#self-done");
      await page.waitForSelector(".result-card");
      await layoutOk(page, "result");
      await page.screenshot({ path: path.join(SHOTS, `placement-${width}-${scheme}-result.png`), fullPage: true });
      eq(page.errors, []);
      await ctx.close();
    });
  }
}

check("close", async () => { await browser.close(); await srv.close(); });
run("e2e/placement").then(f => process.exit(f ? 1 : 0));
