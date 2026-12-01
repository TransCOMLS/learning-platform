# TransCOM Learning Platform — free English for Thai adults

Free, ad-free, tracker-free web app (PWA) for Thai working adults (shop staff, document/office workers, sales) to use
English at work and in daily life — CEFR **A1–B1**, not exam prep. Self-study only: placement test, flashcards with
spaced repetition, situation lessons with instantly checked exercises, progress page. No login, no backend, no
personal data: progress lives in the learner's browser, with backup/restore to a file.
Owner: TransCOM (document translation shop; main site https://www.prathaitranslation.com, repo TransCOMLS/TransCOM-Landing-page —
read-only reference for look and fonts, never edit it).
Design: `docs/superpowers/specs/2026-12-01-learning-platform-design.md`. Syllabus: `docs/syllabus.md`.

## Tech stack (strict)
- Plain HTML + CSS + vanilla JS. No frameworks, no build step, no npm deps in the site (tests use Node + the
  pre-installed Playwright only).
- GitHub Pages (`main`, root) at https://learn.prathaitranslation.com (`CNAME`; Cloudflare DNS only). `.nojekyll`.
- Font: Sarabun, self-hosted (`css/fonts/`, 400/600/700 × thai/latin/latin-ext + `OFL.txt`, same files and
  unicode ranges as the main site). No Google Fonts, no third-party hosts at all (a unit test checks).
- Voice: Web Speech API of the device (Phase 2); hide sound buttons when unsupported; prefer `localService` voices.

## Files
- `index.html` — single page. CSS/JS carry `?v=<yyyymmdd><letter>`: **every release runs
  `node tools/bump-version.js`** (changes index.html `?v=`, `js/app.js` and `sw.js` `VERSION` together; a test checks).
  Panels `<section class="panel" data-route="…" data-title="<str key>">`, ids `page-<route>` (not the route name, so
  the browser never jumps). Routes = `#name` or `#name/param`; unknown → home. Routes: home, lessons, vocab,
  placement, progress, settings, about, privacy. Navigation = plain `<a href="#route">` with `data-route-link`
  (gets `aria-current="page"`). Phone/tablet: fixed bottom tab bar (home, lessons, vocab, progress) + header
  theme button + ☰ "more" menu (placement, settings, about, privacy, main site). PC ≥1024px: `.top-nav` in the header,
  no bottom bar. `<head>` title/description/OG are the only literal texts (test: equal to strings.js); `<noscript>` too.
- `js/strings.js` — `window.STR`, every on-screen text (Thai, formal but concise; years in พ.ศ.). Bind with
  `data-t`, `data-t-aria`, `data-t-title`; in JS `App.t(key, vars)`. Tokens `{appName}` `{appShort}` `{version}` + vars.
  No literal UI text in HTML/JS (test).
- `js/config.js` — `window.APP_CONFIG`: main site / contact URLs, levels, `tracks` (core shop office sales daily),
  `trackChoices` (all + the four careers), backup size limit.
- `js/store.js` — **the only place that touches storage** (`window.Store`; Node: `createStore(backend, now)`).
  Keys saved as `tl.<key>` JSON; `get/set/update/remove/keys/clear/onChange/changedAt`; meta `tl._meta` = per-key change
  time (for a future sync adapter: merge by newest). Blocked/full storage → memory for the visit, `Store.persistent =
  false`, event `storage-failed`, banner `#storage-warn`. Backup: `exportData()` → `{app:"transcom-learn", schema:1,
  exportedAt, data, meta}`; `validate()` / `importData()` (`invalid` | `newer`; nothing changes unless ok).
- `js/stats.js` — `Stats.dayKey/prevDay/streak/addDay/today/markStudied(store)` (local dates; streak survives until the
  day ends). Call `Stats.markStudied(Store)` whenever a learner finishes something.
- `js/app.js` — shell, `window.App` = { version, config, store, t, applyStrings, go, route, onRoute(name, fn(param,
  panel)), toast, confirm({title,text,ok,danger}) → Promise, counts(), refresh() }. Fires `routechange` and
  `datachange` (after restore/reset) on `document`. Theme Auto/Light/Dark (`tl.theme`, removed for Auto), `<head>`
  script sets `data-theme` before paint; `data-theme-pref` picks the header icon. Install card (beforeinstallprompt
  button, else iOS/Android steps; hidden when standalone). SW registration with `updateViaCache:'none'`,
  `reg.update()` on return after 30 min; `controllerchange` → update bar (or "ready offline" toast on first install).
- `sw.js` — cache `tl-<VERSION>`; pre-caches `PRECACHE` (static + versioned CSS/JS) and every file in
  `content/index.json`. Pages + `.json`/manifest: network first (4 s), cache fallback (pages → `index.html`);
  everything else cache first. `skipWaiting` + delete old `tl-*` caches + `clients.claim`. **New CSS/JS files must be
  added to `VERSIONED` (test checks index.html refs).**
- `content/index.json` — `{schema:1, files:[{path, type, level, …}]}`; content JSON under `content/` (Phase 2+).
  Every content file has `review: {status: "draft"|"reviewed", reviewer, date, notes}`; the app shows only
  `reviewed` (`?drafts=1` shows drafts while developing).
- Colours (owner 2026-12-01, to match the Learning Platform crest logo): navy `--accent` #01417b is the main colour;
  crest gold is the accent — `--gold` #c9a040 for decoration only (lines, borders, active markers: 2.4:1 on white),
  `--gold-text` #7a5710 when gold text is needed, `--gold-soft`/`--gold-line` for tinted cards. Hero = navy with a
  gold bottom line and a gold button with navy text (6.8:1). Check contrast (≥ 4.5:1 text) for any new pair.
- Logo (owner 2026-12-01): the owner's crest (shield, lion, griffin, "TRANSCOM" ribbon), source "TransCOM Learning
  Platform.png" in the owner's Google Drive (1024², transparent). Made from it (Pillow, palette PNG): `img/crest-160.png`
  (header, 48 px / 54 px on PC, next to text "TransCOM" + "Learning Platform" from strings), `img/crest-480.png`
  (About page), `icon-192/512`, `apple-touch-icon` (crest on white), `icon-maskable-512` (68 % for the safe zone),
  `favicon-32` (shield + helmet only — the full crest is unreadable at 32 px). Dark theme puts a soft light disc
  (`--crest-plate`) behind the crest so its navy outline stays visible. The main site's TransCOM logo is no longer used.
- `css/style.css` — mobile-first; every colour a token on `:root` / `:root[data-theme="dark"]` (+ no-JS
  `prefers-color-scheme` fallback). The hero and update bar are always dark (white button tokens). Breakpoints 640
  (tablet), 1024 (PC). Tap targets ≥ 44 px (test). One primary button per section. `.panel-enter` animation off under
  reduced motion.
- `manifest.webmanifest`, `robots.txt`, `sitemap.xml`, `CNAME`, `.nojekyll`.
- `tools/bump-version.js` — release version.

## Data shapes (learner data in Store)
`theme` "light"|"dark" · `track` one of trackChoices · `days` ["YYYY-MM-DD"] · `srs` {wordId: {interval (days), due,
ease, reps, …}} — "remembered" = interval ≥ 21 · `lessons` {lessonId: {done, score, …}} · `placement` {level, date, …}.
Change a shape → bump `SCHEMA` in store.js and add a migration.

## Content rules
All content written new (never copied from books/apps/sites); CEFR A1–B1; natural English; mark US/UK differences;
focus on Thai learners' mistakes (final sounds, tense, a/an/the, literal translation from Thai). No invented reviews,
statistics or claims. A1–A2 explained in Thai; B1 uses more English. Lesson template, exercise types and SRS rules:
design doc §5. Every set needs review before release (review sheet tool comes in Phase 2).

## Conventions
- External links `target="_blank" rel="noopener"` + sr-only "(เปิดในแท็บใหม่)".
- Must work from 320 px, no sideways scroll; design for phone first, then PC, then tablet.
- No personal data, passwords or keys in the repo (public).

## Testing
`node tests/run.js` (or `node tests/run.js unit|e2e|<name>`). `tests/unit/` = Node (store, stats, site checks:
versions, pre-cache list, string keys, no trackers, manifest, content index). `tests/e2e/` = Playwright Chromium on
port 8766 (`tests/lib/server.js`, outside hosts blocked): 390/320/768/1366 × light/dark on every page (no overflow,
taps ≥ 44, no console errors, screenshots in `tests/screenshots/`, git-ignored), theme before paint, menus, settings,
progress, backup/restore, blocked storage, offline, SW update. Add tests with every feature; look at the screenshots.

## Status / phases (owner reviews after each phase)
- [x] Phase 1 — shell: theme, fonts, strings, Store + backup/restore, PWA/offline + sure updates, about/privacy,
      settings (theme, track), progress summary, tests, CLAUDE.md, README (2026-12-01).
- [ ] Phase 2 — flashcards + spaced repetition + voice + first vocabulary sets + review-sheet tool.
- [ ] Phase 3 — lessons + exercises (first set from `docs/syllabus.md` ★).
- [ ] Phase 4 — placement test (~30 items, A1–B2, ~10 min) + recommendations by track.
- [ ] Phase 5 — full progress page + whole-site check on every size and theme.
