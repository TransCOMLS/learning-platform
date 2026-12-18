/* Browser tests of "sign in with the TransCOM account" (shared accounts, owner 2026-12-18): hidden while APP_CONFIG.mainLogin is
   false; on, the button goes to the main site with state + return; back with ?code=&state=#login/sso → ssoLogin → signed in. */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { check, assert, eq, run } = require("../lib/harness");
const server = require("../lib/server");
const { attach } = require("../lib/exam-backend");

const SECRET = "s".repeat(40);
const CODE = "0123456789abcdef0123456789abcdef";
const CFG = fs.readFileSync(path.join(__dirname, "../../js/config.js"), "utf8");
let srv, browser;

async function newPage(on) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: "block", reducedMotion: "reduce" });
  const t = { ctx, went: [] };
  await ctx.route(/^https?:\/\/(?!localhost:8766)/, r => {
    const u = new URL(r.request().url());
    if (u.hostname === "www.prathaitranslation.com" && u.searchParams.get("sso")) {
      t.went.push(u);
      const back = "http://localhost:8766/?code=" + (t.code || CODE) + "&state=" + u.searchParams.get("state") + "#login/sso";
      return r.fulfill({ status: 302, headers: { location: back } });
    }
    return r.abort();
  });
  if (on) await ctx.route(/localhost:8766\/js\/config\.js/, r => r.fulfill({ contentType: "application/javascript",
    body: CFG + "\nwindow.APP_CONFIG.mainLogin = true; window.APP_CONFIG.mainLoginReturn = \"http://localhost:8766/#login/sso\";" }));
  const s = await attach(ctx);
  s.g.ctx.setup();
  s.g.props.MAIN_API_URL = "https://script.google.com/macros/s/MAIN/exec";
  s.g.props.SSO_SECRET_LEARN = SECRET;
  s.g.fetch = (url, o) => {
    const b = JSON.parse(o.payload);
    if (b.code !== CODE) return { ok: false, v: 1, error: "sso_code_invalid" };
    return { ok: true, v: 1, user: { sub: "4821937", email: "nida@example.com", name: "นิดา ทดสอบ", emailVerified: true } };
  };
  t.s = s;
  t.page = await ctx.newPage();
  t.page.errors = [];
  t.page.on("pageerror", e => t.page.errors.push(e.message));
  t.page.on("console", m => { if (m.type() === "error") t.page.errors.push(m.text()); });
  return t;
}

check("static server + chromium start", async () => {
  srv = await server.start(8766);
  browser = await chromium.launch();
});

check("off by default: no TransCOM button, sign-in page unchanged", async () => {
  const t = await newPage(false);
  await t.page.goto("http://localhost:8766/#login");
  await t.page.waitForSelector("#login-email");
  eq(await t.page.locator("#login-main").count(), 0);
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("on: button → main site with state + return → back → signed in, code gone from the address", async () => {
  const t = await newPage(true);
  await t.page.goto("http://localhost:8766/#login");
  await t.page.click("#login-main");
  await t.page.waitForSelector("#login-logout", { timeout: 10000 }).catch(async e => { console.log(t.went.length, t.page.url(), await t.page.textContent("#login-root"), t.page.errors); throw e; });
  const u = t.went[0];
  eq([u.searchParams.get("sso"), u.searchParams.get("return")], ["learn", "http://localhost:8766/#login/sso"]);
  assert(/^[0-9a-f]{48}$/.test(u.searchParams.get("state")), "random state");
  const url = t.page.url();
  assert(!/code=/.test(url), "code removed: " + url);
  eq(t.s.g.ctx.table_("Accounts").get("nida@example.com").source, "main");
  eq(t.page.errors, []);
  await t.ctx.close();
});

check("a wrong state is refused without calling the server", async () => {
  const t = await newPage(true);
  await t.page.goto("http://localhost:8766/?code=" + CODE + "&state=forged0000000000#login/sso");
  await t.page.waitForSelector(".login-error");
  assert(/ใช้ไม่ได้|not valid/.test(await t.page.textContent(".login-error")), "state message");
  eq(t.s.g.ctx.table_("Accounts").get("nida@example.com"), null);
  await t.ctx.close();
});

check("close browser", async () => { await browser.close(); await srv.close(); });

run("e2e/sso-login");
