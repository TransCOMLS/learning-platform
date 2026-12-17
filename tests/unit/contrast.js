/* Contrast of every text/background colour pair used by the site, computed from the tokens in css/style.css,
   in the light and the dark theme. WCAG AA: 4.5:1 for text. */
"use strict";
const fs = require("fs");
const path = require("path");
const { check, assert, run } = require("../lib/harness");
const css = fs.readFileSync(path.join(__dirname, "../../css/style.css"), "utf8");

function block(sel) {
  const i = css.indexOf(sel + " {");
  assert(i >= 0, "no block " + sel);
  const body = css.slice(i, css.indexOf("\n}", i));
  const out = {};
  for (const m of body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\b/g)) out[m[1]] = m[2];
  return out;
}
const light = block(":root");
const dark = Object.assign({}, light, block(':root[data-theme="dark"]'));

function lum(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }

/* [text token, background token] as used in components */
const PAIRS = [
  ["text", "bg"], ["text", "surface"], ["text", "bg-soft"], ["text-soft", "surface"], ["text-soft", "bg-soft"],
  ["muted", "surface"], ["muted", "bg"], ["muted", "bg-soft"], ["muted", "accent-soft"], ["gold-text", "surface"], ["accent", "gold-soft"],
  ["accent", "surface"], ["accent", "bg"], ["accent", "accent-soft"], ["accent", "bg-soft"], ["on-accent", "accent"],
  ["gold-text", "surface"], ["gold-text", "gold-soft"], ["text", "gold-soft"], ["text-soft", "gold-soft"],
  ["error", "surface"], ["error", "error-soft"], ["success", "surface"], ["success", "bg"], ["success", "success-soft"],
  ["warn-text", "warn-bg"], ["on-danger", "error"], ["text", "error-soft"],
  /* certificate check banners (#verify) */
  ["muted", "success-soft"], ["muted", "warn-bg"], ["muted", "error-soft"], ["muted", "bg-soft"], ["text", "bg-soft"],
  ["on-accent", "success"], ["on-accent", "warn-text"], ["on-accent", "error"], ["on-accent", "muted"],
  ["on-footer", "footer-bg"], ["on-footer-soft", "footer-bg"], ["on-footer-strong", "footer-bg"],
  ["toast-text", "toast-bg"], ["hero-btn-text", "hero-btn-bg"], ["on-hero", "update-bg"], ["footer-gold", "footer-bg"]
];
for (const [name, theme] of [["light", light], ["dark", dark]]) {
  check(`${name} theme: every text colour pair reaches 4.5:1`, () => {
    const bad = [];
    for (const [fg, bg] of PAIRS) {
      assert(theme[fg] && theme[bg], `missing token ${fg} or ${bg}`);
      const r = ratio(theme[fg], theme[bg]);
      if (r < 4.5) bad.push(`${fg} on ${bg} = ${r.toFixed(2)}`);
    }
    assert(!bad.length, bad.join("; "));
  });
}
run("unit/contrast").then(f => process.exit(f ? 1 : 0));
