#!/usr/bin/env node
/* UI/UX brief for a second AI that reviews the look and proposes design changes (owner 2026-12-11).
     node tools/ui-brief.js        → review/ui-brief/brief.md + screens/*.png + review/ui-brief.zip
   The owner uploads the zip; the other AI proposes, the owner approves, Claude implements (or fits its code in).
   Everything comes from the repo as it stands: the design rules in CLAUDE.md, the colour tokens in css/style.css,
   the ids/classes the tests and manual rely on, and screenshots of the learner pages (a learner two weeks in). */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const read = p => fs.readFileSync(path.join(ROOT, p), "utf8");

/* learner pages only: the exam and staff screens stay as they are until after the 15 Dec post-test */
const SCREENS = [
  { name: "home", hash: "", what: "Home for a returning learner: hero + today card (streak, words due, next lesson)" },
  { name: "lessons", hash: "#lessons", what: "Lesson list by level + next-lesson card" },
  { name: "lesson", hash: "#lessons/a1-04", what: "One lesson: goals, phrases, grammar, dialogue, practice, task, AI prompt", full: true },
  { name: "vocab", hash: "#vocab", what: "Word sets: today card + folded set cards" },
  { name: "review", hash: "#vocab/review", what: "Word review session (multiple choice)" },
  { name: "quiz", hash: "#vocab/quiz/work-basics", what: "End-of-set quiz (10 questions)" },
  { name: "progress", hash: "#progress", what: "Progress: numbers, study calendar, words by set, lessons, placement history", full: true },
  { name: "placement", hash: "#placement", what: "Placement test intro + last result" },
  { name: "settings", hash: "#settings", what: "Settings: language, theme, interests, voice, words per day, backup" },
  { name: "menu", hash: "", what: "Phone/tablet: the ☰ more menu open (PC: the 'เรียน' drop-down open)", menu: true }
];
const VIEWS = [
  { key: "phone-light", width: 390, scheme: "light" },
  { key: "phone-dark", width: 390, scheme: "dark" },
  { key: "pc-light", width: 1366, scheme: "light" }
];

function section(md, title) {
  const i = md.indexOf("## " + title);
  if (i < 0) throw new Error("CLAUDE.md has no section " + title);
  const j = md.indexOf("\n## ", i + 3);
  return md.slice(i, j < 0 ? undefined : j).trim();
}
/* "- <prefix>…" bullets of CLAUDE.md, each with its indented continuation lines */
function bullets(md, prefixes) {
  const lines = md.split("\n"), out = [];
  lines.forEach((l, i) => {
    if (!prefixes.some(p => l.startsWith("- " + p))) return;
    const b = [l];
    for (let j = i + 1; j < lines.length && /^\s{2,}\S/.test(lines[j]); j++) b.push(lines[j]);
    out.push(b.join("\n"));
  });
  return out.join("\n");
}
/* a CSS block that starts with `head {` up to its matching "}" */
function block(css, head) {
  const i = css.indexOf(head + " {");
  if (i < 0) throw new Error("style.css has no " + head);
  let d = 0;
  for (let j = css.indexOf("{", i); j < css.length; j++) {
    if (css[j] === "{") d++;
    if (css[j] === "}" && !--d) return css.slice(i, j + 1);
  }
  return css.slice(i);
}
/* ids and classes the tests, the manual screenshots and the page code look for: renaming one breaks them */
function hooks() {
  const src = fs.readdirSync(path.join(ROOT, "tests/e2e")).map(f => read("tests/e2e/" + f)).join("\n") + read("tools/manual-shots.js");
  const page = read("index.html") + fs.readdirSync(path.join(ROOT, "js")).filter(f => f.endsWith(".js")).map(f => read("js/" + f)).join("\n");
  const css = read("css/style.css");
  const ids = [...new Set((src.match(/#[a-z][a-z0-9]*(?:-[a-z0-9]+)+/g) || []).map(s => s.slice(1)))]
    .filter(id => page.includes('"' + id + '"') || page.includes("id=\"" + id) || page.includes("#" + id)).sort();
  const classes = [...new Set((src.match(/\.[a-z][a-z0-9]*(?:-[a-z0-9]+)+/g) || []).map(s => s.slice(1)))]
    .filter(c => new RegExp("\\." + c + "\\b").test(css)).sort();
  return { ids, classes };
}

function uiBrief() {
  const md = read("CLAUDE.md"), css = read("css/style.css"), h = hooks();
  return `# Brief: UI/UX review of the TransCOM Learning Platform

You are the UI/UX reviewer for a free, ad-free web app (PWA) that teaches English (CEFR Starter–B1) to Thai working adults,
and soon also to primary-school children. The owner wants it to feel professional, modern, cohesive and easy to use,
**without changing how it works**. Another assistant (Claude) maintains the code, the content and the tests; it will
implement the designs the owner approves, or fit your code into the system.

## How we work
1. You look at the screenshots in \`screens/\` and the rules below, then **propose**. Do not rewrite the app.
2. The owner approves or rejects each proposal.
3. Approved proposals are implemented on a separate branch and checked with the full test suite at 390 / 320 / 768 /
   1366 px, light and dark, before anything goes live.

## What to deliver
A numbered list of proposals, most valuable first. For each:
- **Screen(s)** (screenshot file name) and **the problem** for a learner, in one or two sentences.
- **The proposal**: what changes and why it is better. A mockup is welcome (an image, or a small HTML+CSS snippet that uses
  only the tokens below).
- **Size**: small (CSS only) / medium (CSS + markup on one page) / large (several pages or new behaviour).
- **Code (optional)**: CSS as a unified diff against \`css/style.css\`, markup described by the element's id/class.
  Any new on-screen text as key + Thai + English (it goes into \`js/strings.js\` and \`js/strings-en.js\`).
- **Risks**: anything that touches the hooks listed at the end, or behaviour.

## Hard rules (the tests enforce most of them)
- Plain HTML + CSS + vanilla JS. No frameworks, CSS libraries, icon fonts, external hosts, build steps or trackers.
- No text written into HTML or JS: every on-screen word is a key in \`js/strings.js\` (Thai) and \`js/strings-en.js\` (English).
- Every colour is a token on \`:root\` with a dark-theme twin (below). No raw colours in components. Text on its background
  must be ≥ 4.5:1 in both themes (a test computes every pair). Gold is decoration only on light backgrounds.
- Works from 320 px wide with no sideways scroll; tap targets ≥ 44 px; one primary button per section; visible focus;
  animations off under prefers-reduced-motion. Design for phone first, then PC, then tablet.
- Fonts are the owner's choice: TH Sarabun New (text) and Ekkamai Vibe (only the brand line, hero heading, footer name).
- Keep every feature. Do not remove or merge screens to reach a look. Lesson / word / test content is not part of this review.
- Do not rename the ids and classes listed at the end; add new ones instead.

## Design rules from the project file (CLAUDE.md)
${section(md, "Tech stack (strict)")}

${bullets(md, ["Colours", "Logo", "`css/style.css`", "Page background", "Footer", "Menu icons", "`index.html`"])}

${section(md, "Conventions")}

## Colour tokens (css/style.css)
\`\`\`css
${block(css, ":root")}

${block(css, ':root[data-theme="dark"]')}
\`\`\`

## Screens (in screens/, a learner two weeks into the course; Thai interface)
Each screen at phone 390 px light (\`*-phone-light.png\`), phone dark (\`*-phone-dark.png\`) and PC 1366 px light (\`*-pc-light.png\`).
${SCREENS.map(s => "- `" + s.name + "` — " + s.what).join("\n")}

Not included on purpose: the exam and staff pages (in use for a course until 15 December).

## Hooks: ids and classes the tests, the printed manual and the page code rely on (do not rename)
ids: ${h.ids.map(x => "`" + x + "`").join(", ")}

classes: ${h.classes.map(x => "`" + x + "`").join(", ")}
`;
}

async function shoot(outDir) {
  const { chromium } = require("playwright");
  const server = require("../tests/lib/server");
  const { fakeSpeech, seed } = require("../tests/lib/learner");
  const srv = await server.start(8767), browser = await chromium.launch();
  try {
    for (const v of VIEWS) {
      for (const s of SCREENS) {
        const ctx = await browser.newContext({ viewport: { width: v.width, height: 860 }, colorScheme: v.scheme,
          serviceWorkers: "block", reducedMotion: "reduce", deviceScaleFactor: 1 });
        await ctx.route(/^https?:\/\/(?!localhost:8767)/, r => r.abort());
        await ctx.addInitScript(fakeSpeech);
        await ctx.addInitScript(seed);
        const page = await ctx.newPage();
        await page.goto(srv.url + s.hash);
        await page.waitForFunction(() => !document.querySelector('.panel:not([hidden]) [id$="-root"]:empty'));
        if (s.menu) {
          if (v.width < 1024) await page.click("#more-btn"); else await page.click("#nav-btn-learn");
        }
        await page.waitForTimeout(400);
        const file = path.join(outDir, s.name + "-" + v.key + ".png");
        if (s.full) {
          const hgt = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), 6000);
          await page.screenshot({ path: file, fullPage: true, clip: { x: 0, y: 0, width: v.width, height: hgt } });
        } else await page.screenshot({ path: file });
        await ctx.close();
      }
    }
  } finally { await browser.close(); await srv.close(); }
}

async function main() {
  const dir = path.join(ROOT, "review/ui-brief"), shots = path.join(dir, "screens");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(shots, { recursive: true });
  fs.writeFileSync(path.join(dir, "brief.md"), uiBrief());
  await shoot(shots);
  const zip = path.join(ROOT, "review/ui-brief.zip");
  fs.rmSync(zip, { force: true });
  require("child_process").execFileSync("zip", ["-qr", zip, "brief.md", "screens"], { cwd: dir });
  console.log("Wrote review/ui-brief.zip (" + Math.round(fs.statSync(zip).size / 1024) + " KB): brief.md + " +
    fs.readdirSync(shots).length + " screenshots");
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { uiBrief, SCREENS };
