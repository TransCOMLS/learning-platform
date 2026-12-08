/* Static checks of the site files: versions in step, offline list complete, every text key exists,
   no trackers, manifest and content index valid. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { check, assert, eq, run } = require("../lib/harness");
const ROOT = path.resolve(__dirname, "../..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const html = read("index.html");
const sw = read("sw.js");
const app = read("js/app.js");
const ctx = { window: {} }; vm.runInNewContext(read("js/strings.js"), ctx);
const STR = ctx.window.STR;
const swCtx = { self: { addEventListener() {} } }; vm.runInNewContext(sw, swCtx);

check("one version everywhere: index.html ?v=, js/app.js, sw.js", () => {
  const vs = new Set(html.match(/\?v=(\d{8}[a-z])/g).map(s => s.slice(3)));
  eq(vs.size, 1, "index.html uses one ?v=");
  const v = [...vs][0];
  eq(/var VERSION = "(\w+)"/.exec(app)[1], v, "app.js");
  eq(swCtx.VERSION, v, "sw.js");
});
check("every CSS/JS in index.html is pre-cached by sw.js with the same ?v=", () => {
  const refs = [...html.matchAll(/(?:href|src)="((?:css|js)\/[^"?]+)\?v=(\w+)"/g)].map(m => m[1] + "?v=" + m[2]);
  assert(refs.length >= 6);
  refs.forEach(r => assert(swCtx.PRECACHE.includes(r), "missing in sw.js: " + r));
});
check("every pre-cached file exists", () => {
  swCtx.PRECACHE.forEach(u => {
    const p = u.split("?")[0];
    if (p === "./") return;
    assert(fs.existsSync(path.join(ROOT, p)), "missing file " + p);
  });
});
check("every font in style.css is pre-cached", () => {
  const fonts = [...read("css/style.css").matchAll(/url\((fonts\/[^)]+)\)/g)].map(m => "css/" + m[1]);
  assert(fonts.length === 14, "14 font files (TH Sarabun New 2 + Ekkamai Vibe 3 + Sarabun fallback 9)");
  fonts.forEach(f => assert(swCtx.PRECACHE.includes(f), "font not cached: " + f));
});
check("every data-t / data-t-aria key in index.html exists in strings.js", () => {
  const keys = [...html.matchAll(/data-t(?:-aria|-title)?="([^"]+)"/g)].map(m => m[1]);
  assert(keys.length > 50);
  keys.forEach(k => assert(k in STR, "missing string " + k));
});
check('every t("…") key used in js/ exists in strings.js', () => {
  for (const f of fs.readdirSync(path.join(ROOT, "js")).filter(f => f.endsWith(".js"))) {
    for (const m of read("js/" + f).matchAll(/\bt\("([a-zA-Z0-9.]+)"\s*[,)]/g)) assert(m[1] in STR, f + ": missing " + m[1]);
  }
});
check("track and theme strings exist for every choice in config", () => {
  const c = { window: {} }; vm.runInNewContext(read("js/config.js"), c);
  c.window.APP_CONFIG.trackChoices.forEach(id => { assert(("track." + id) in STR); assert(("track." + id + ".text") in STR); });
  c.window.APP_CONFIG.tracks.forEach(id => assert(("track." + id) in STR));
});
check("no Thai text hard-coded in <body> outside <noscript>", () => {
  const body = html.split("<body>")[1].replace(/<noscript>[\s\S]*?<\/noscript>/g, "").replace(/<!--[\s\S]*?-->/g, "");
  const text = body.replace(/<[^>]+>/g, " ");
  assert(!/[฀-๿]/.test(text), "Thai text found in HTML body");
  assert(!/>\s*[A-Za-z][A-Za-z ]{3,}\s*</.test(body.replace(/<svg[\s\S]*?<\/svg>/g, "")), "English text found in HTML body");
});
check("<title>, description and manifest match strings.js", () => {
  const title = /<title>([^<]+)<\/title>/.exec(html)[1];
  eq(title, STR["title.home"].replace("{appName}", STR["app.name"]));
  eq(/name="description" content="([^"]+)"/.exec(html)[1], STR["app.description"]);
  const man = JSON.parse(read("manifest.webmanifest"));
  eq(man.name, STR["app.name"]); eq(man.short_name, STR["app.short"]); eq(man.description, STR["app.description"]);
  man.icons.forEach(i => assert(fs.existsSync(path.join(ROOT, i.src)), i.src));
  assert(man.icons.some(i => i.purpose === "maskable"));
});
check("no trackers, ads or third-party hosts in site files", () => {
  const files = ["index.html", "sw.js", "css/style.css", ...fs.readdirSync(path.join(ROOT, "js")).filter(f => f.endsWith(".js")).map(f => "js/" + f)];
  for (const f of files) {
    const s = read(f);
    assert(!/googletagmanager|google-analytics|gtag\(|fbq\(|doubleclick|fonts\.googleapis|fonts\.gstatic|hotjar|clarity\.ms/.test(s), "tracker/3rd party in " + f);
    const hosts = [...s.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)].map(m => m[1].toLowerCase())
      .filter(h => !/(^|\.)prathaitranslation\.com$/.test(h) && h !== "www.w3.org" && h !== "www.sitemaps.org" && h !== "line.me" &&
        !["script.google.com", "www.youtube-nocookie.com", "lh3.googleusercontent.com"].includes(h));
    eq(hosts, [], "external hosts in " + f);
  }
});
check("CNAME is the learning subdomain", () => eq(read("CNAME").trim(), "learn.prathaitranslation.com"));
check("content/index.json is valid and its files exist", () => {
  const idx = JSON.parse(read("content/index.json"));
  eq(idx.schema, 1);
  assert(Array.isArray(idx.files));
  idx.files.forEach(f => assert(fs.existsSync(path.join(ROOT, "content", f.path)), f.path));
});
check("bump-version picks the next letter or a new day", () => {
  const { next } = require("../../tools/bump-version.js");
  eq(next("20261201a", "20261201"), "20261201b");
  eq(next("20261201c", "20261205"), "20261205a");
});

/* English interface (owner 2026-12-08): js/strings-en.js covers every Thai key that has no ".en" twin, nothing more */
const enCtx = { window: {} }; vm.runInNewContext(read("js/strings-en.js"), enCtx);
const EN = enCtx.window.STR_EN;
const toks = s => [...new Set([...String(s).matchAll(/\{(\w+)\}/g)].map(m => m[1]))].sort().join(",");
check("strings-en.js has English for every Thai key without an .en twin", () => {
  const missing = Object.keys(STR).filter(k => !/\.en$/.test(k) && !((k + ".en") in STR) && !(k in EN));
  eq(missing.join(" "), "", "missing in strings-en.js");
});
check("strings-en.js has no unknown keys and the same {tokens}", () => {
  Object.keys(EN).forEach(k => {
    assert(k in STR, "unknown key " + k);
    assert(!((k + ".en") in STR), k + " already has an .en twin in strings.js");
    eq(toks(EN[k]), toks(STR[k]), "tokens in " + k);
  });
});
check("English texts contain no Thai, except the language names", () => {
  const thaiOk = ["lang.btn", "lang.th", "lang.btnLabel", "lang.label", "exam.langTh", "exam.langBoth"];
  Object.keys(EN).forEach(k => { if (!thaiOk.includes(k)) assert(!/[฀-๿]/.test(EN[k]), "Thai text in " + k); });
});

run("unit/site").then(f => process.exit(f ? 1 : 0));
