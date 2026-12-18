/* Playwright bridge to the exam backend: attach(context) loads a fresh Code.gs in the gas.js stand-in,
   answers POSTs to the TEST Web App URL with it, and sets APP_CONFIG.examApi to that URL before config.js runs.
   Returns {g, call, signIn} from gas.load() (opts as for load()). attachServer(context, url) points the page at a real
   exam server instead (tests/e2e/exam-server.js). */
"use strict";
const { load } = require("./gas");
const URL_ = "https://script.google.com/macros/s/TEST/exec";

async function attach(context, opts) {
  const s = load(opts);
  await context.route(URL_, async route => {
    const req = route.request();
    if (req.method() !== "POST") return route.fulfill({ status: 405, body: "" });
    const out = s.g.ctx.doPost({ postData: { contents: req.postData() || "" } }).getContent();
    await route.fulfill({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: out });
  });
  await setApi(context, URL_);
  return s;
}
/* config.js assigns window.APP_CONFIG; a setter adds examApi as soon as it does */
function setApi(context, url) {
  return context.addInitScript(url => {
    let cfg;
    Object.defineProperty(window, "APP_CONFIG", {
      configurable: true,
      get() { return cfg; },
      set(v) { cfg = v; if (cfg && typeof cfg === "object") cfg.examApi = url; }
    });
  }, url);
}
/* {server:true} mode: the page talks to a real exam server (server/app.js) at url; nothing is answered here. */
const attachServer = (context, url) => setApi(context, url);
module.exports = { attach, attachServer, URL: URL_ };
