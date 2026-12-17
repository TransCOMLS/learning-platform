/* Browser tests of the public certificate check #verify (owner 2026-12-17) against the mocked backend. Made-up people only. */
"use strict";
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach } = require("../lib/exam-backend");

let srv, browser;
const DAY = 86400000;
const VALID = "K7F3QD9M2XHT", OLD = "M4N5P6Q7R8S9", GONE = "W2X3Y4Z5A6B7", HIDDEN = "C8D9E2F3G4H5";

async function newPage(o = {}) {
  const ctx = await browser.newContext({ viewport: { width: o.width || 1366, height: 900 }, colorScheme: o.scheme || "light",
    serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => r.abort());
  const s = await attach(ctx);
  s.g.ctx.setup();
  const T = Date.now();
  const base = { courseId: "C1", examId: "E1", candidateId: "P1", email: "made-up@example.com", courseTh: "หลักสูตรผู้ตัดสินสมมุติ",
    courseEn: "Made-up Officials Course", organiser: "สมาคมสมมุติ", startDate: "2026-12-11", endDate: "2026-12-15", examTh: "ทดสอบหลังอบรม",
    examEn: "Post-test", issuedAt: T - 10 * DAY, revokedAt: "", reason: "", nameRemoved: false };
  const C = s.g.ctx.table_("Certificates");
  C.insert(Object.assign({}, base, { code: VALID, name: "Ms. Kanda Somsmut", state: "valid", expiresAt: T + 700 * DAY,
    parts: JSON.stringify([{ th: "ส่วนที่ 1", en: "Rules" }, { th: "ส่วนที่ 3", en: "" }]) }));
  C.insert(Object.assign({}, base, { code: OLD, name: "Mr. Old Example", state: "valid", expiresAt: T - DAY, parts: "" }));
  C.insert(Object.assign({}, base, { code: GONE, name: "Mr. Gone Example", state: "revoked", revokedAt: T - DAY, reason: "ออกผิดคน", expiresAt: "", parts: "" }));
  C.insert(Object.assign({}, base, { code: HIDDEN, name: "", nameRemoved: true, state: "valid", expiresAt: "", parts: "" }));
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", e => page.errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  return { ctx, s, page };
}
const text = (page, sel) => page.$eval(sel, el => el.textContent.trim());

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
});

check("typing adds dashes and upper case; a valid certificate shows name, course, parts, dates — no email", async () => {
  const t = await newPage();
  await t.page.goto("http://localhost:8766/#verify");
  await t.page.waitForSelector("#verify-code");
  await t.page.type("#verify-code", "k7f3qd9m2xht");
  eq(await t.page.inputValue("#verify-code"), "K7F3-QD9M-2XHT");
  await t.page.click("#verify-go");
  await t.page.waitForSelector("#verify-result.is-ok");
  eq(await text(t.page, "#verify-state"), "ใบประกาศนี้ใช้ได้");
  eq(await text(t.page, ".verify-name"), "Ms. Kanda Somsmut");
  eq(await t.page.$$eval(".verify-parts li", l => l.map(x => x.textContent)), ["ส่วนที่ 1", "ส่วนที่ 3"]);
  const all = await text(t.page, "#verify-result");
  assert(/หลักสูตรผู้ตัดสินสมมุติ/.test(all) && /สมาคมสมมุติ/.test(all) && /2569/.test(all), all);
  assert(!/@/.test(all), "no email");
  assert(/verify=K7F3QD9M2XHT/.test(t.page.url()), "the address keeps the number: " + t.page.url());
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("a QR link (?verify=CODE without #verify) opens the page and checks at once; English follows the site language", async () => {
  const t = await newPage();
  await t.page.goto("http://localhost:8766/?verify=" + VALID + "&lang=en");
  await t.page.waitForSelector("#verify-result.is-ok");
  eq(await t.page.evaluate(() => location.hash), "#verify");
  eq(await text(t.page, "#verify-state"), "Valid certificate");
  eq(await t.page.$$eval(".verify-parts li", l => l.map(x => x.textContent)), ["Rules", "ส่วนที่ 3"], "English name, else Thai");
  assert(/Made-up Officials Course/.test(await text(t.page, "#verify-result")));
  await t.ctx.close();
});

check("expired, cancelled, name removed, not found, and O/I/L warned before sending", async () => {
  const t = await newPage();
  let calls = 0;
  t.page.on("request", r => { if (/verifyCert/.test(r.postData() || "")) calls++; });
  await t.page.goto("http://localhost:8766/#verify/" + OLD);
  await t.page.waitForSelector("#verify-result.is-expired");
  assert(/หมดอายุแล้ว/.test(await text(t.page, ".verify-kv")));
  for (const [code, cls, re] of [[GONE, "is-revoked", /ถูกยกเลิก/], [HIDDEN, "is-ok", /ไม่มีวันหมดอายุ/], ["2222-2222-2222", "is-none", /ไม่พบ/]]) {
    await t.page.fill("#verify-code", code);
    await t.page.click("#verify-go");
    await t.page.waitForSelector("#verify-result." + cls);
    assert(re.test(await text(t.page, "#verify-result")), code);
  }
  assert(!(await t.page.$(".verify-name")), "no name when the holder removed it");
  const before = calls;
  await t.page.fill("#verify-code", "");
  await t.page.type("#verify-code", "K7F3QD9M2XHO");
  assert(/O/.test(await text(t.page, "#verify-warn")), "warned about O");
  await t.page.click("#verify-go");
  await t.page.fill("#verify-code", "K7F3");
  await t.page.click("#verify-go");
  assert(/12/.test(await text(t.page, "#verify-warn")), "too short");
  eq(calls, before, "nothing sent for a bad or short number");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("phone 320 px, dark: no sideways scroll; menu link marks the page", async () => {
  const t = await newPage({ width: 320, scheme: "dark" });
  await t.page.goto("http://localhost:8766/#verify/" + VALID);
  await t.page.waitForSelector("#verify-result.is-ok");
  eq(await t.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), false);
  await t.page.screenshot({ path: "tests/screenshots/verify-320-dark.png", fullPage: true });
  eq(await t.page.$eval('.more-link[data-route-link="verify"]', a => a.getAttribute("aria-current")), "page");
  await t.ctx.close();
});

check("close browser + server", async () => { await browser.close(); await srv.close(); });

run("e2e/verify").then(f => process.exit(f ? 1 : 0));
