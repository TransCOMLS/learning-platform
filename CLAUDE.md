# TransCOM Learning Platform — free English for Thai adults

Free, ad-free, tracker-free web app (PWA) for Thai working adults (first learners: aquatic-sports administration staff;
later shop, office, sales …) to use
English at work and in daily life — CEFR **A1–B1**, not exam prep. Self-study only: placement test, flashcards with
spaced repetition, situation lessons with instantly checked exercises, progress page. No login, no backend, no
personal data: progress lives in the learner's browser, with backup/restore to a file.
Owner: TransCOM (document translation shop; main site https://www.prathaitranslation.com, repo TransCOMLS/TransCOM-Landing-page —
reference for look and fonts; owner 2026-12-18: may be edited only for the site-merge work — shared accounts (token contract), shared look/menu, data-migration and Railway prep).
Design: `docs/superpowers/specs/2026-12-01-learning-platform-design.md`. Syllabus: `docs/syllabus.md`.

## Tech stack (strict)
- Plain HTML + CSS + vanilla JS. No frameworks, no build step, no npm deps in the site (tests use Node + the
  pre-installed Playwright only).
- GitHub Pages (`main`, root) at https://learn.prathaitranslation.com (`CNAME`; Cloudflare DNS only). `.nojekyll`.
- Main font (owner 2026-12-07, "easier for learners to read"): **TH Sarabun New** (the owner's file; GPL v2+ with font
  exception, credits + licence in `css/fonts/THSarabunNew-LICENSE.txt`). `th-sarabun-new-400/700.woff2`, made losslessly with
  fontTools (glyph order + cmap checked equal; never subset). Its x-height is small (0.34 em), so `@font-face` has
  `size-adjust: 147%` + `ascent-override 72.7% / descent-override 15.8% / line-gap-override 0%` (measured in Chromium: same width
  and line height as Sarabun, so layouts did not move). Regular = 400–500, Bold = 600–900. Regular is preloaded; `--font` starts with it.
- Display font (`--font-display`, only `.brand-top`, `.brand-sub`, hero h1, `.footer-app(-sub)`): **Ekkamai Vibe Free 1.001** (SIL OFL 1.1, Reserved Font Name "Ekkamai Vibe",
  `css/fonts/EkkamaiVibe-OFL.txt`; source https://stratophic.gumroad.com/l/ekkamai). The woff2 files are made
  losslessly from the TTFs with fontTools (only the DSIG signature table drops; glyphs, cmap, names unchanged) — **never
  subset or edit them** (that is a Modified Version under the OFL and would have to drop the name). Its U+0080–00FF slots
  hold old Thai-encoding shapes, so the `@font-face` unicode-range covers only Basic Latin, Thai and general punctuation;
  other characters fall back to **Sarabun** (self-hosted, OFL `Sarabun-OFL.txt`, same files/ranges as the main site).
  The design is light: CSS 400 = Regular, 500–600 = the Bold file (labels, nav, chips), 700–900 = the Heavy file (headings,
  buttons — about as dark as Sarabun Bold). `ekkamai-vibe-400/700/900.woff2` (it was the main font 2026-12-01 → 12-07). (Ekkamai New, the owner's first choice, was not used: its
  3-weight version is sold/granted individually, not licensed for public web hosting.) No Google Fonts, no third-party hosts.
- Voice: Web Speech API of the device (Phase 2); hide sound buttons when unsupported; prefer `localService` voices.

## Files
- `index.html` — single page. CSS/JS carry `?v=<yyyymmdd><letter>`: **every release runs
  `node tools/bump-version.js`** (changes index.html `?v=`, `js/app.js` and `sw.js` `VERSION` together; a test checks).
  Panels `<section class="panel" data-route="…" data-title="<str key>">`, ids `page-<route>` (not the route name, so
  the browser never jumps). Routes = `#name` or `#name/param`; unknown → home. Routes: home, lessons, vocab,
  placement, progress, settings, about, privacy. Navigation = plain `<a href="#route">` with `data-route-link`
  (gets `aria-current="page"`). Menu groups (owner 2026-12-09; `docs/superpowers/specs/2026-12-09-menu-groups-design.md`):
  หน้าแรก · เรียน ▾ (lessons, vocab, placement, progress) · การสอบ ▾ (login, exam, staff) · ช่วยเหลือ ▾ (settings, about, privacy,
  main site); strings `nav.group.*`. Phone/tablet: fixed bottom tab bar (home, lessons, vocab, progress) + header theme button
  + ☰ "more" menu with the same group headings (`.more-head`). PC ≥1024px: `.top-nav` with disclosure buttons
  `#nav-btn-<group>` → `#nav-drop-<group>` (one open at a time; Escape / outside click / a link closes; `.is-current` when the
  page is inside), no ☰, no bottom bar. `<head>` title/description/OG are the only literal texts (test: equal to strings.js); `<noscript>` too.
- `js/strings.js` — `window.STR`, every on-screen text (Thai, formal but concise; years in พ.ศ.). Bind with
  `data-t`, `data-t-aria`, `data-t-title`; in JS `App.t(key, vars)`. Tokens `{appName}` `{appShort}` `{version}` + vars.
  No literal UI text in HTML/JS (test).
- `js/strings-en.js` — `window.STR_EN` (owner 2026-12-08: trainers and users are sometimes foreign → the whole interface
  switches Thai ↔ English): English for every STR key that has no `.en` twin (exam keys keep their twins); unit test: no key
  missing / unknown, same `{tokens}`, no Thai except language names. **Every new string goes in both files.** `App.t(key, vars,
  forceLang)` in English: STR_EN → STR `key.en` → Thai. `App.lang()` "th"|"en" (Store `lang`, removed for Thai), `App.locale()`
  ("th-TH"|"en-GB" — use it for every date), `App.setLang(l)` (applyStrings, footer (CE year in English, `contact.hoursEn`),
  settings, fires `langchange`, re-runs the open page's route hooks). Header `#lang-btn` ("EN" / "ไทย"), Settings `#lang-seg`,
  `?lang=en|th` in the address; the `<head>` script sets `<html lang>` early. Lesson/vocab/placement content stays Thai.
  exam.js: keys with an `.en` twin stay Thai (they are the Thai side of a pair); its `#exam-lang` starts at "en" when the site is
  English and follows `langchange` until the examinee picks one.
- `js/config.js` — `window.APP_CONFIG`: main site / contact URLs, `levels` (S = ปูพื้น, A1–B2), `tracks` (every tag
  content may use), `trackChoices` (what Settings offers — only tracks with content: aquatics, office, daily, kids), `workTracks` (tags of work
  content, for the kids rule), `maxTracks` 2,
  `newPerDay` 10 + `newPerDayChoices`, `quizLength` 10, backup size limit.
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
- `App.busy` (app.js + `<dialog id="busy-dialog">`, owner 2026-12-08, like the main site): `open({title,text,guard,delay=700})`, `step`,
  `done()` (✓, closes itself after 1.8 s; nothing if never shown), `fail()` (✗ + OK), `close()`, `wrap(promise, {title, failTitle,
  failText, inline})` (`inline` errors stay on the page, no pop-up). `guard` = Escape ignored + `beforeunload` asks. `App.openDialog` /
  `App.closeDialog(dlg, after)` fade every dialog (`.is-closing` 0.2 s; instant under reduced motion).
- `js/srs.js` — spaced repetition, pure (`window.SRS`, Node module): `grade(state, 0|1|2, now)`, `preview`, `buildQueue(ids,
  srs, now, newLimit)`, `newLeft(log, day, perDay)`, `remembered` (interval ≥ 21). Good: 1·3·7·16·37 days; again: 1 min.
- `js/speech.js` — `window.Speech` {supported, speak(text,{slow, onend}), stop(), accentMissing, onChange} (`onend` fires once, on end or error); sets `<html data-speech="yes|no">`
  (CSS shows `.speak-btn` / `.play-btn` only on yes). Any element with `data-speak="text"` (+ `data-slow`) reads aloud.
  Voice: Store `accent` US|UK, prefers `localService`; `rate` normal|slow.
- `js/content.js` — `window.Content.list(type)` loads files from `content/index.json`; hides sets not `reviewed`
  (vocab and lessons also show when `checked`; the placement test only when `reviewed`) unless the address has `?drafts=1` (owner/reviewers; pages show a banner).
- `js/vocab.js` — vocab page (`#vocab-root`): overview (today card + set cards, folded: `.set-head` button opens one `.set-body` at a time — owner 2026-12-03), on ≥1024px (item 12) `.vocab-top` = today card + `#vocab-stats` (`.vstat.is-known|is-learning|is-new`: remembered / learning / not started over every word), sets 2 a row (3 at 1440), the open set spans the row and lists its words `.set-words` (`.set-word.is-known` ✓), closed sets show `.set-head-bar`; `#vocab/set/<id>` word list,
  `#vocab/review` session = multiple choice (owner 2026-12-07; no self-grading): a new word is shown in full once (`.review-learn`,
  `#review-try`), then asked (first time: meaning; later rotating meaning / word / listen — listen only with voices), 4 options
  (`.option[data-key]`, keys 1–4 on PC, Enter/Space goes on), why right/wrong at once (`#review-feedback`) + example; the SRS grade
  comes from the answer: wrong = again (back 4 words later), right after a miss = hard, right = good; streak badge, done card with
  right/wrong, best streak and stars. `Vocab._session().q` = current question,
  `#vocab/quiz/<id>` 10 questions (types meaning / word / blank / listen — listen only with voices; blank distractors
  are other parts of speech so only one fits) with **why right / why wrong after every answer and a full summary**
  (owner 2026-12-01: every test explains its answers — design doc §5.3.1), wrong words → review. Home `#home-today` card.
  `window.Vocab._quiz()/_session()` for tests.
- `js/ui.js` — `window.UI` {h (element builder, text only), speakBtn, icon, en, shuffle, clear, copy} shared by vocab/lesson.
  Animated icons (owner 2026-12-17, idea from a Lucide "icons in motion" page; our own paths, nothing copied): `UI.markIcon(ok)` = `.mark-ic.is-ok|is-no`
  (✓ / ✗ path with `pathLength=1`, CSS `ic-draw` draws it) in every feedback title and on "task done"; `UI.streak(text)` = `.streak` badge with a
  `.streak-ic` flame (`ic-flicker` once). Both still under reduced motion. Test: e2e/lessons "animated icons".
- `js/check.js` — answer checking, pure (`window.Check`, Node): `fill` (case/space/quote/final-punctuation tolerant),
  `order`, `match`, `scramble` (never the answer order).
- `js/lesson.js` — lessons page (`#lessons-root`): list by level + "next lesson" card (lowest level first, then the learner's
  tracks/core; skips levels below `placement.level`), `#lessons/<id>`: goals, intro, phrases, grammar (✗ Thai way / ✓ English),
  pron, dialogue, practice (one item at a time: choice, fill, order, match, listen — choice/listen options shuffled on screen;
  listen skipped without voices; every
  answer shows why right + why the chosen option is wrong; summary lists all), task (textarea not saved, model answer in
  `<details>`, self-check list), AI prompt (copy button + privacy warning). `window.Lessons._run()` for tests.
  Wide screens (owner 2026-12-17, roadmap item 12, mockup `review/mockups/learner-wide.html`; phones/tablets unchanged): list = `.next-card`
  banner (`.next-info` + `.next-side` button) and level heading count `.level-count` (all widths); ≥1024px lesson cards 2 a row, ≥1440px 3 and
  the lessons/vocab pages grow to 1440 px. Lesson page = `.lesson-layout` [`nav#lesson-toc` (≥1024px: sticky; `a.toc-link` per `.lesson-part`
  (ids `lsec-<i>`, practice keeps `#practice`), a click opens that part, `aria-current="location"` = the part on screen, parts before the furthest
  reached get `.is-seen` ✓ (all when the lesson is done), `.toc-bar`, `.toc-count`) · `.lesson-main` · `aside#lesson-aside` (≥1440px: goals +
  `#lesson-vocab` are moved there, moved back below)].
  One part at a time (owner 2026-12-18, spec `docs/superpowers/specs/2026-12-17-lesson-steps-design.md`; not locked — learners may skip ahead):
  step header `#lesson-step` ("ส่วนที่ a จาก b" + name, `.step-bar`; below 1024px `#lesson-step-btn` "ทุกส่วน ▾" opens `ol#step-list` of
  `button.step-pick[data-i]`, Escape closes) · only the current `.lesson-part` shown · `nav.lesson-nav` `#part-prev` / `#part-next`, last part
  `a#part-finish` "จบบทเรียน" (→ `#lessons`). Goals and the word-set card show with part 1 only (always in the ≥1440px aside). Changing part stops
  playback, scrolls to and focuses the step header. Store `lessonPart` remembers the part per lesson; a done lesson opens at part 1.
  `curView.go(i)` / `mark()` (the summary's "words" link opens part 1). Tests: e2e/lessons ("one part at a time", "finish goes back").
  Interactive parts (owner 2026-12-07: "more interactive and fun"): phrases "guess first" switch (`.guess-toggle` hides every Thai
  meaning, `.reveal-btn` per phrase); grammar = spot the mistake (right sentence hidden until `.fix-btn`); dialogue = chat bubbles
  (first speaker left, others right, email lines full width), "ฟังทั้งบท" `.play-all` (`.needs-speech`, reads lines in turn via
  `Speech.speak` `onend` + a fallback timer; stops on leaving the page) and role-play `.role-btn` (the chosen speaker's English is
  hidden behind "ถึงตาคุณพูด" + Thai cue; play-all pauses ~1.5 s + 0.6 s a word for the learner to speak, then shows and reads it);
  match = tap-to-pair (`#match-l-<i>` then `#match-r-<j>`, number badges, tap a pair to undo; answer shape unchanged); streak badge
  from 2 right in a row; stars (1 per finished practice, 2 at ≥ 50 %, 3 at ≥ 80 %; computed from `best/n`, not stored) on the
  summary (+ a small confetti burst at 3) and on done lesson cards; task checklist all ticked → "ภารกิจสำเร็จ". Animations are off
  under reduced motion.
- `js/levels.js` — placement scoring, pure (`window.Levels`, Node): bands S → A1 → A2 → B1 → B2, a band passes with
  ≈ ⅔ right (`passed`), the test stops at the first failed band; `result(answers, self, selfAnswers)` → level (highest band
  passed in a row, S if none), start (next band, capped at B1), gap (understands more than they can say/write → start at
  own level, speaking/writing first; self-assessment stops at B1; passed S but not the S statements → starter lessons),
  beyond (B2), strong/weak skills (≥ 80 % / < 60 %).
- Interests (owner 2026-12-03, replaces the Settings checkbox list): `App.interests` {picker, chosen, asked, label, save} in app.js.
  Chosen only in Settings (owner 2026-12-04: the placement test no longer asks first — learners pick it themselves); absent or
  none ticked (`[]`) = all areas; Settings shows the current choice + "เลือกความสนใจใหม่" (`#interest-change` → picker, Save/Cancel). Topic
  words in `.choice-text` are `.nowrap` spans so Thai loanwords never break mid-word.
  Children (owner 2026-12-17, spec `docs/superpowers/specs/2026-12-09-wider-beginner-plan.md`): interest `kids` — `App.interests.fits(tracks)`
  (a chosen non-core track matches; with kids chosen, kids content and content without a `workTracks` tag fit; kids-only content fits only
  when kids is chosen) orders the next lesson and the vocab sets; `App.interests.kids()` hides every lesson's `ai` part. Kids-only
  lessons carry no `ai` section at all. Test: e2e/lessons "children".
- `js/placement.js` — `#placement-root`: intro (+ last result) → test (options shuffled, "ไม่รู้" button, **no answers shown
  during the test**) → 6 self-assessment statements (ทำได้ / ได้บ้าง / ยังทำไม่ได้) → result (level, description, where to start,
  gap/beyond notes, strengths, recommended lesson via `Lessons.next()`, then **why every item was right or wrong**, by band).
  Listening items skipped without voices. `window.Placement._run()` for tests.
- `js/home.js` — home for returning learners (anyone with study days or a placement result): `#home-today` card (streak,
  words due via `Vocab.today()`, next lesson via `Lessons.next()`, placement if not done) and the hero button turns into
  "เรียนบทต่อไป" once a placement result exists. New visitors see the plain page (hero → placement test).
- `js/progress.js` — `#progress-detail` on the progress page: 5-week study calendar, words by set (remembered / learning /
  not started + best quiz), finished lessons with scores, placement result + history. Top numbers come from app.js.
- Backup reminder (owner 2026-12-01: option ก — backup file + reminder now; a sync code via Apps Script only if many people
  use the app): home `#backup-remind` after 2 study days with no backup or 7 since the last; "later" = 3 more study days.
  Progress shows `#backup-last` and how to move to a new device.
- Exam system (owner 2026-12-08; spec `docs/superpowers/specs/2026-12-08-exam-system-design.md`, plan
  `docs/superpowers/plans/2026-12-08-exam-system.md`; first use: artistic-swimming judges' course, pre-test 11 Dec, post-test 15 Dec):
  `apps-script/exam/Code.gs` = Apps Script Web App bound to the owner's Sheet "TransCOM – ระบบสอบ" (sheets in `SHEETS`; actions in
  `ACTIONS`, `staff:true` ones need a staff token, `roles` limits to admin; errors `{ok:false,error}`, unknown errors get an ErrorLog
  ref). Owner guide + proctor day sheet: `apps-script/exam/README.md` (Thai). `js/config.js` `examApi` = the Web App `/exec` URL
  ("" = not set up). `js/exam-api.js` (`ExamApi.call`, error codes `offline` / `not_setup`), `js/exam.js` (examinee page `#exam`: invite
  code → exams → timer, autosave, resume with the same code → result; Thai/English/both; `Exam.renderPaper` for previews — the staff
  preview `.exam-paper[data-lang=both]` shares the `#exam-root` bilingual CSS; question `<legend>` floats so it stays inside the card),
  `js/exam-import.js` (pure parser of an Excel paste → saveExam questions; templates `templates/questions-template.xlsx` (made by
  `tools/make-questions-template.py` from the example rows of `apps-script/exam/questions-template.csv`; bilingual (owner 2026-12-09): headings
  "code · ไทย / English" (columns read by position; the header is known by its first cell starting with "section"), Thai + English help in
  header comments and the "วิธีกรอก How to" sheet, type dropdown) and the CSV; the editor's `#import-file` reads .xlsx/.csv with XlsxRead,
  pads rows to the header width and turns them into paste text with `XlsxRead.tsv` (rows keep `.row`, so error row numbers match the file);
  the editor appends the rows and Save stores them), `js/staff.js` (`#staff`: sign-in with email + password (owner 2026-12-08, saves the mail quota: action `login`, generic `login_invalid`, 5 misses/15 min → `password_locked`; hidden sheet `_passwords` v1$rounds$salt$hex iterated HMAC with CODE_PEPPER) or an emailed 6-digit code (first time / forgot → `#staff/password`; a code session is fresh 15 min so `setPassword` needs no current password; setting ends other sessions), courses, exam editor, settings + open/close, people tab = candidates, invite codes,
  grants; `Staff.addTab` for later tabs). Shared code (plan ก.): settings `sharedOn` shows a code once (hash only in Exams `sharedCode`);
  `enter` with it → `shared` → name/email form → `enterShared` (candidate `source:"shared"`, `confirmed:false`, personal code shown on the list; a listed email gets a new row too — never
  says the email exists; staff see the chip `staff.cand.sameEmail` and merge preselects that person);
  staff `confirmCandidate {id, mergeInto?}` (merge moves attempts + grants, refused while in progress or when both sat the same exam). Live tab (`live {examId}` → counts + people {state, answered, total, remainingMs, leaves}; refresh every `StaffResults.liveMs` 15 s, paused while
  `document.hidden`), report histogram (`StaffResults.bins`: 10 % bins, 100 in the last; pending left out) + item bars. Retention: daily trigger
  `purgeDue` (made by `setup()`, 3 am) — courses past `deleteAfter` lose names, emails, orgs, codes and short/written answers (their points are
  frozen in `manual` by "purge" so scores and stats stay), grant reasons, grader notes and the reasons in Log `grant` rows; course → archived,
  Log `purge`; course page `#course-deleteAfter` edits the date (server: not before today unless unchanged → `bad_delete`; page: min = later of
  end date and today, confirm when within 7 days). Small fixes (owner 2026-12-08): `cell_` keeps text Sheets would turn into a number, TRUE/FALSE or
  a date (`'` prefix; the mock `tests/lib/gas.js` `sheetsParse` copies Sheets); `result` with showScore off returns only `shown` + `review`;
  `examSettings` moving closeAt later / clearing it extends running attempts (`extendToClose_`, never shortens); the examinee draft
  (`tl.examDraft` {attemptId, pending, at}) keeps only answers the server has not got, so newer server answers win. Tests: `tests/unit/exam-minors.js`.
  Registration ahead (owner 2026-12-08, option ก; spec `docs/superpowers/specs/2026-12-08-registration-and-loading-design.md`): Courses
  `regCode`/`regOn`/`regUntil`; staff `regSettings` (course page `#reg-card`: `#reg-on`, `#reg-link` = `?reg=XXXX-XXXX#exam`, `#reg-until`,
  `#reg-renew`); public `regInfo`, `register` (row `source:"reg"`, unconfirmed, code on screen + mail; people tab chip `staff.cand.fromReg`),
  `resendCode {reg|shared, email}` (always `{sent:true}`, mails only a listed email, `in_exam`, 3/email/h → `busy`). An email already in the
  course gets `{exists:true}` from `register` and `enterShared` (fix #4 reversed) → exam.js "อีเมลนี้ลงทะเบียนแล้ว" + `#resend-code`.
  `enter` lists draft exams as `state:"waiting"` → lobby "ลงทะเบียนเสร็จสิ้น", chip "รอเปิดระบบสอบ", re-checks every 60 s (`#exam-recheck`).
  Written answers not marked yet (owner 2026-12-11, no e-mail — everyone has an account): the result page and the list ask again every
  `WAIT_CHECK` (1 min, tab visible) and when the tab comes back, repaint only on change; marked → `#exam-marked` "ตรวจข้อเขียนเสร็จแล้ว".
  One language only (owner 2026-12-11): a question / option / intro with only Thai or only English is shown in that language in every
  mode (`pair()`; multi answers fall back per option); server and import accept either. Test fixture `examData(…, {oneLang:true})`.
  Pass mark per part (owner 2026-12-12, option ข.): Exams `passRule` may carry `sections: {sectionId: {type: count|score|percent, value}}`
  (overall `type` may be none); `passOf_` = overall rule (if set) AND every part rule; `sectionResults_` → {total, max, full, n, ok (null while
  a written answer there waits)}; saveExam maps the page's section ids (a removed part drops its rule, an unknown id → `bad_rule`), copyExam
  moves them to the new ids, examSettings refuses unknown ids. Shown in `result`/lobby (`sections` list), report `people[].sections`, CSV
  part columns, printable result; staff settings `#set-sec-rules` (`#set-secType-<i>`, `#set-secValue-<i>`, only with 2+ parts); exam.js
  `#exam-parts`. Tests: unit/exam-sections-pass.js, e2e exam + staff "pass mark per part".
  Big exams (owner 2026-12-13: a 100-question save timed out as "ระบบขัดข้อง"): Code.gs `table_.saveMany(objs, removeIds)` writes all rows of a
  table in one read + batched `setValues` (call under the lock) — used by saveExam and copyExam (100 new questions: 320 sheet reads → 20).
  `ExamApi.call(action, payload, {timeout})`: past a custom timeout it rejects with code `slow` ("still working, don't press again, reopen in
  1–2 min", `staff.err.slow`), not `offline`; staff.js `BIG` = 180 s for saveExam / copyExam / saveKeys, busy text `staff.savingMany` above 30 questions.
  Tests: unit/exam-bulk.js (read counts via `tests/lib/gas.js` `reads`), unit/exam-api-slow.js.
  Sending (owner 2026-12-13: at time-up the last in the server's queue waited past 25 s, saw ✗ and pressed again and again): exam.js `send()`
  waits `SUBMIT_WAIT` 120 s for the last save and the submit, and on `slow` / `server` / a save still under way (`unsaved`) tries again by
  itself after `RETRY`, up to `SUBMIT_TRIES` 3 (a sent paper answers `done` = sent); ✗ only when offline or every try failed. Client only.
  `ExamApi.call` rejects with the timeout before aborting (an aborted fetch's error used to win → `offline`). `Exam._tune` = shorter waits for tests.
  Code box (owner 2026-12-17): `Check.code(raw, len, caret)` (pure, js/check.js) upper-cases, adds a dash every 4, keeps O I L 0 1 visible and
  reports them (`bad`; `#exam-code-warn`, not sent), drops Thai letters and asks to switch the keyboard (`thai`; no Thai→Latin mapping, owner's
  choice), leaves a pasted link alone. Use it for the future certificate-number box too (len 12).
  Taking layout (owner 2026-12-17, roadmap item 7, mockup approved): `takeView()` = `.exam-take` (head, `aside#exam-side`, `.exam-main`).
  PC ≥1024px: sticky side card (timer, `#exam-save`, `#exam-progress` bar "ตอบแล้ว n / m", `#exam-nav` numbers grouped by part
  `.exam-nav-part`, legend, `#exam-send`); main 860 px. Phone/tablet: sticky `.exam-status` bar (timer, count, `#exam-sheet-btn` "ข้อ n ▾")
  opens the bottom sheet `#exam-sheet` (numbers + legend + send; Escape / backdrop / a number closes it), part buttons `.exam-steps`
  fixed at the bottom, bottom tab bar hidden (`body.exam-taking`). Current question `.is-cur` / nav `.is-here` follows focus and scroll
  (`curLock` 600 ms after a jump). "Mark to come back" `.exam-flag-btn` (aria-pressed) → nav `.is-flag`; saved per attempt in Store
  `examFlags` {attemptId, ids}, listed in the submit confirm, cleared when finished. Kept ids: `#exam-timer`, `#exam-nav`, `#exam-next`,
  `#exam-prev`, `#exam-submit`, `qbox-*` (manual-shots).
  Exam submit uses the guarded `App.busy` pop-up ("อย่าปิดหน้าต่างนี้…" → ✓ → result; ✗ keeps the paper).
  Bulk invite (owner 2026-12-08): people tab reads an .xlsx/.csv (`js/xlsx-read.js`, `window.XlsxRead` {rows, csv, tsv, people}: own zip reader +
  `DecompressionStream("deflate-raw")`, columns found by Thai/English headings; a name may be one column or prefix + first + last — owner's
  participant form No. · Prefix · First Name · Last Name · E-mail · Phone Number reads as-is; No. and phone are ignored, phones never stored; Thai prefixes
  join the name: นายสมชาย) into the paste box; template `templates/people-template.xlsx`
  (ลำดับ / คำนำหน้า / ชื่อ / นามสกุล / อีเมล / หน่วยงาน, bilingual headings; made by `tools/make-people-template.py`, openpyxl; test fixtures
  `tests/fixtures/people.xlsx`, `inline.xlsx`, `participants.xlsx` (made-up people)); `#cand-send-now` (ticked) sends
  codes right after `addCandidates` (returns `ids`) in chunks of 40 under a guarded `App.busy`. Mails (`requestCode`, invites) are HTML in the main
  site's email layout (`mailLayout_`, `inviteMail_`, plain `body` kept; owner 2026-12-11, Gmail bounced the invites as likely spam: no hidden
  preheader, header/footer without links (contacts as text), invite link `#exam` without the code, invite subject without the course name — Gmail then rejected every mail with that subject, `sendCodes` sleeps `MAIL_GAP_MS_` 1.5 s between mails); footer `CONTACT_` in Code.gs must match `js/config.js` `contact`
  (test `tests/unit/exam-mail.js`).
  Show code on screen (owner 2026-12-11: when the invite mail never arrives): staff action `showCode {id}` (`need_` = admin, the course's
  managers and proctors) makes a new code, returns it once (only hash + last 4 stored, `sentAt` unchanged, Log `showCode` without the code),
  refused `in_exam`; people tab row button `[data-act=show]` → confirm → `#cand-shown` (`#cand-shown-code`, copy, hide). Tests: unit/exam-people.js, e2e/staff.js.
  Code status (owner 2026-12-11, no needless resends): `candidates` returns `account` (email has a password); people tab column สถานะ
  (`.staff-cand-status`: ยังไม่ได้รับโค้ด / ส่งอีเมลแล้ว + time / แสดงโค้ดบนจอแล้ว, + สร้างบัญชีแล้ว), `#cand-summary` counts, `#cand-pick-new` ticks people without a code.
  Scripts load on demand on those routes. Tests: `tests/unit/exam-*.js` (Code.gs on a mock),
  `tests/e2e/exam.js`, `tests/e2e/staff.js`.
- One sign-in (owner 2026-12-09; spec `docs/superpowers/specs/2026-12-09-accounts-design.md`, plan `…/plans/2026-12-09-accounts.md`;
  live for the 15 Dec post-test): `js/login.js` = route `#login` (lazy with exam-api.js) for staff AND examinees — email + password,
  or an emailed 6-digit code (sign-up / forgot) → `setupAccount` (name, org, password) → lands by `whoami` category: staff → `#staff`
  (or `App.loginNext`), examinee → `#exam`, pending (self sign-up, no role) → "waiting for approval" view. One token for everyone:
  Store `staffToken`. staff.js has no sign-in form any more (`toLogin()`). Code.gs: sheet `Accounts` (email, name, org,
  createdAt, source, approvedAt), `meOf_` categories admin|proctor|examinee|pending, actions `whoami`, `setupAccount` (with `{code}` only
  while the email has no password — a code never resets one: `has_account`), `accounts` / `removeAccount` (admin), `me.examinee`;
  codes to unknown emails capped at 30/day (`CODES_DAY_CAP_`); pending accounts purged after 90 days (`PENDING_DAYS_`), examinee
  accounts with their last course; removing a staff role keeps an examinee's / sign-up's password. exam.js: `enter {}` with a session
  = lobby of every live course (`.exam-group`, course name above its exams; calls send `{candidateId}`, checked against the session
  email); after a code, `needsAccount` → required view "account" (`#acct-*`, no skip) unless an attempt is in progress (then after
  submitting); code page links to `#login` (`#exam-to-login`). Staff page `#staff/staff`: `.staff-pending` "รออนุมัติ (n)" (make
  proctor / admin fills the form; remove); courses page `#staff-to-exam` for staff who are also examinees.
  Tests: `tests/unit/exam-accounts.js`, `tests/e2e/login.js`, exam/staff e2e.
- Menu icons (owner 2026-12-09: "icons that show what is what"): line icons in `js/ui.js` `ICONS` (24 × 24, stroke = currentColor;
  `UI.icon(name)`, `UI.navIcon(name, cls)`, `UI.fillIcons(root)` fills every empty `[data-icon]` — ui.js runs it on load for index.html).
  PC drop-downs and the ☰ menu: `a.nav-item` = `.nav-ic` tile (navy on `--gold-soft`, navy filled when current) + `.nav-name` + `.nav-desc`
  (strings `nav.desc.<key>`); group buttons and `.more-head` carry `.nav-ic-sm` (`g-learn`, `g-exam`, `g-help`). The help drop-down opens
  leftwards. Staff sidebar links: `.dash-ic` + `.dash-link-text` (tiles at every width).
- My details (owner 2026-12-09: an admin's name showed the association, typed at sign-up): action `updateProfile {name, org}` (`user:true`,
  any signed-in person; Accounts row updated or made with source `profile`; a staff member's Staff `name` follows; returns `meOf_`); `me` now
  returns the Accounts name/org first. Pages: staff sidebar `#staff-profile-link` → `#staff/profile` (`#prof-name`, `#prof-org`, `#prof-save`);
  `#login` signed-in card `#login-profile` and route `#login/profile` (`#prof-back`); exam lobby `#exam-profile` (signed-in only). Strings `prof.*`.
  Tests: unit/exam-accounts.js, e2e/staff.js, e2e/login.js.
- Course details (owner 2026-12-09): course page `#course-edit-btn` → `#course-edit` form (`ce-nameTh`, `ce-nameEn`, `ce-organiser`,
  `ce-start`, `ce-end`) for anyone who can open the course (admins, its proctors; `saveCourse` + `need_` check); sends the saved
  `deleteAfter` unchanged (left out, the server resets it to end + 1 year); hidden for archived courses.
- Staff invites (owner 2026-12-09, before the 11 Dec pre-test): `saveStaff {invite:true}` mails `staffInviteMail_` (role, courses with
  organiser + dates or "every course" for admins, sign-in steps — no code; "existing password" wording when set), stamps Staff `invitedAt`,
  returns `{invited, mailFailed?}` (a failed mail never undoes the save). Staff page: `#st-invite` (ticked), list "เชิญแล้ว …" + `[data-act=invite]`.
- Course managers (owner 2026-12-09, option ข.; "หน่วยงานควบคุมหลักสูตร"): role `manager` (Code.gs `STAFF_ROLES_`), Staff column `manages`
  (course ids; `staffOf_` → `courses` = proctor courses ∪ managed). `needManage_(ctx, courseId)` = admin or a manager of that course. Managers
  create courses (added to their own `manages`), edit them, cancel / reopen them (`saveCourse` `state`; reopening refused with `bad_state`
  after `deleteAfter`), and run each course's team: `courseTeam {courseId}`, `saveCourseMember {courseId, email, name?, role:
  manager|proctor|none, invite?}` (only that course changes; errors `self`, `is_admin`, `bad_role`; a proctor left with nothing is removed).
  They never see other courses, the staff page or accounts. staff.js: new-course form `#course-managers` / `#course-proctors` (one email a
  line, checked on the page) + `#course-invite`; course page `#course-team` (`[data-member]`, `#team-email`/`#team-name`/`#team-role`/
  `#team-invite`/`#team-save`) and `#course-cancel` / `#course-reopen` only for admins and the course's managers; admin `#st-role` offers
  manager (ticked courses = `manages`). login.js sends category `manager` to `#staff`. Tests: `tests/unit/exam-managers.js`, e2e/staff.js.
- Staff dashboard (owner 2026-12-09, like the main site's): staff.js `frame()` = `.dash` with `side()` (`.dash-me` name / email / role,
  `nav#dash-nav` groups ภาพรวม `#dash-overview` · หลักสูตร (course links, `#dash-new-course` → `#staff/new`) · จัดการระบบ (admins: `#staff-people-link`,
  `#dash-pending` → `#staff/staff/pending`) · บัญชีของฉัน (`#staff-pw-link`, `#staff-to-exam`) · `#staff-logout`); `markNav()` sets `aria-current`.
  ≥1024px a sticky 260 px sidebar and the staff panel is full width (no 820 px cap), below that the same grouped list folds behind `#dash-menu-btn` (owner 2026-12-11: the chip row was hard to use on phones; shows "เมนู" + the current page `#dash-menu-current`, `aria-expanded`, `.dash-side.is-open`; Escape or choosing a page folds it).
  Overview link has no group title. Course / exam names follow the page language: staff.js `nm(o, base)` / `nmOther` (the other
  language shown small under it), staff-results.js `loc()`. Person cards list email / role / status on their own lines (`personLines`,
  `.staff-person-lines`); course card meta parts are `.nowrap` (English singular keys `staff.examCountOne` / `staff.candCountOne`). Overview `.dash-stats` (`#dash-n-courses/open/examinees`). Wide screens (owner 2026-12-17, roadmap item 8, mockup `review/mockups/dashboard-layout.html`): ≥1024px the staff page grows to 1640 px;
  `#dash-fold` folds the sidebar to a 72 px icon column (Store `staffMini`, names stay as `title`). Course page = `.course-head` (title, dates,
  organiser, open-count chip; `#course-edit-btn`, `#course-new-exam-btn`) + `#course-stats` tiles (`#course-n-exams/examinees/submitted/doing`) +
  `.course-grid` (≥1280px: `.course-main` exams in 2 columns with a submitted bar `.staff-sub-bar` and tab links `.exam-card-go`, new-exam form, parts;
  `.course-side` 380 px: team, registration, retention, cancel). People tab: `#cand-search`, `#cand-filter` chips (all / nocode / notsent /
  pending), `#cand-picked`, `#cand-nomatch`, `#cand-add-card` jump link; select all acts on shown rows only; below 768px each row is a card
  (`td[data-label]`). The PC/phone table rules sit after the base `.staff-cand-list` rules (order matters). Code.gs `me.pending`
  (admins) and `courses[].candidates` are optional — tiles/counts hide until the owner redeploys. Forms and permissions unchanged.
  Exam editor (roadmap item 9): `editor(outer, ed)` = `.ed-grid` [`nav#ed-list` (≥1280px; per part `.ed-list-sec` + `button.ed-list-q[data-q=uid]`,
  aria-current on the question being edited, a click scrolls to its card) · `.ed-main` (the cards, all stacked as before; `.staff-q.is-cur`) ·
  `aside#ed-live` (≥1440px only: that one question through `Exam.renderPaper({start, sections})`, redrawn 300 ms after typing)]. `renderPaper`
  numbers from `paper.start`. Below 1280px the editor is unchanged; `#ed-preview` still opens the whole paper.
  Live view (roadmap item 10, client only): staff-results.js `liveTab` = `.live-upd` (dot, `#live-when`, `#live-refresh`) + tiles
  `.live-stats` (`#live-n-watch/doing/done/none`; watch = in progress with ≥ 2 leaves, `WATCH_LEAVES`) + the `#live-counts` line + `#live-search`
  (name / organisation) + `#live-filter` chips (all / watch / doing / none / done; kept across the 15 s refresh) + `#live-nomatch`; cards
  `li.live-row.is-<kind>[data-cand]` sorted watch → doing → not started → submitted, each with a 48 px ring `.live-ring` (`--p` = answered %),
  name / organisation / "answered n/m · x min left" on one line each (ellipsis), chips for leaves and time almost up (`LOW_MS` 5 min).
  Last-answer time and "disconnected" (10ก/10ข) need server changes — not done.
- Exam manual (owner 2026-12-09, printed booklet): `docs/manual/exam-manual.html` (A4, Thai, TH Sarabun New; roles, sign-in, examinee,
  course manager, proctor, admin, FAQ + exam-day sheet) → `docs/manual/exam-manual.pdf`. Pictures `docs/manual/img/*.png` are real screens
  with red numbered markers, made by `node tools/manual-shots.js [scene…]` (mock backend, fictional people); PDF by `node tools/make-manual.js`. English edition (owner 2026-12-09): `docs/manual/exam-manual-en.html` (Sarabun, smaller size) → `exam-manual-en.pdf`, pictures `docs/manual/img-en/` from `node tools/manual-shots.js --en` (English UI, English made-up names), PDF `node tools/make-manual.js --en`. Linked from the การสอบ menu (PC drop-down and ☰ more menu, string `nav.manual`, opens the PDF in a new tab; `data-t-href="nav.manualHref"` (app.js `applyStrings`) points the link at the edition of the page language).
  When the exam screens change, re-run both and keep the step numbers in the HTML in step with the markers.
- Exam API on Railway (owner 2026-12-18; spec main site `docs/superpowers/specs/2026-12-18-railway-move-design.md` step 1, plan
  `docs/superpowers/plans/2026-12-18-exam-backend-node.md`; **not live** — `examApi` still points at Apps Script until switch-over day):
  `server/` runs `apps-script/exam/Code.gs` **unchanged** in a Node `vm` (`server/gas/runtime.js`, stand-ins for SpreadsheetApp, DriveApp,
  CacheService, PropertiesService, LockService = a FIFO queue, MailApp, UrlFetchApp via `gas/fetch-sync.js`, Utilities, Session). Data =
  a MemoryStore loaded from PostgreSQL at start (`store-pg.js` `openStore`; schema `exam`); every change goes on a journal and
  `request.js` saves it in one transaction before answering (save fails → tables read back, `{ok:false,error:'server'}`). Mail →
  `exam.outbox` → `mail.js` (Gmail API, retries). `schedule.js`: nightly export 02:00, `purgeDue` 03:00 Bangkok. `app.js`: POST `/` `/exec`,
  GET `/health`, `/files/<id>` (Code.gs `fileUrl_` + `FILE_URL_BASE`), CORS `ALLOWED_ORIGINS`; refuses to start when data exists but
  `SALT`/`CODE_PEPPER` are missing. Tools: `tools/import-sheet.js` (Sheet + Drive → empty DB; secrets refused), `tools/parity.js` (old vs
  new answers), `tools/export-sheet.js` (nightly read-only copy without `_sessions`/`_passwords`; `--all` = original layout for rollback).
  Code.gs Script Property `MAINTENANCE=1` stops changes during the move. Env: `DATABASE_URL`, `PGSSL`, `OWNER_EMAIL`, `ALLOWED_ORIGINS`,
  `PUBLIC_URL`, `FILE_URL_BASE`, `MAX_BODY`, `EXAM_PROP_<NAME>` (secrets), `GOOGLE_CLIENT_ID/SECRET/REFRESH_TOKEN`, `GMAIL_FROM`,
  `EXPORT_SHEET_ID`. Deploy: `server/Dockerfile` built from the repo root (`RAILWAY_DOCKERFILE_PATH`; no root directory — Code.gs sits
  outside `server/`; root `.dockerignore` sends only `server/` + Code.gs; `railway.json` not used, Railway deprecated it). Safety (final review 2026-12-18): each start takes a generation number (`exam._meta` 'gen'); a save from an older process is
  refused (`rt.broken`, `/health` ok false), so a redeploy never lets two processes write; `app.timed` skips the nightly jobs on an empty
  DB; SALT / CODE_PEPPER / SSO_SECRET_* only from env, never journaled or read from `_props`; Drive file ids random; text cleaned of
  NUL / lone surrogates before PostgreSQL; a failed save forgets only `sess:/role:/fresh:` cache keys; outbox keeps no text after sending,
  rows over 30 days deleted; a refused Google grant → `quota()` 0 and `/health` `mail.grantError`. Owner guide
  `server/README-RAILWAY-TH.md`. Tests: `tests/unit/exam-*` also run under `EXAM_PG=1` (every check round-trips through PostgreSQL,
  `tests/lib/pg.js`), unit `exam-runtime`, `exam-pg`, `exam-http`, `exam-gmail`, `exam-fetch-sync`, `exam-schedule`, `exam-maintenance`,
  `exam-import-sheet`, `exam-export-sheet`, `exam-deploy`, `exam-review-fixes`; e2e `exam-server` (real server + Chromium + restart; `exam-backend.js` `attachServer`).
- `sw.js` — cache `tl-<VERSION>`; pre-caches `PRECACHE` (static + versioned CSS/JS) and every file in
  `content/index.json`. Pages + `.json`/manifest: network first (4 s), cache fallback (pages → `index.html`);
  everything else cache first. `skipWaiting` + delete old `tl-*` caches + `clients.claim`. **New CSS/JS files must be
  added to `VERSIONED` (test checks index.html refs).**
- `content/index.json` — `{schema:1, files:[{path, type, level, …}]}`; content JSON under `content/` (Phase 2+).
  Every content file has `review: {status: "draft"|"checked"|"reviewed", reviewer, date, notes}`; the app shows
  `reviewed`, and vocab and lessons also `checked` (`?drafts=1` shows drafts while developing). **Owner 2026-12-03: vocab may go live
  without a human review** (dictionaries back it): `checked` = meanings/pos checked against dictionaries + unit tests + AI review
  (`docs/review-prompt.md`) with every finding fixed; reviewer "TransCOM (ระบบ)"; a person may later upgrade it to `reviewed`.
  **Owner 2026-12-07: lessons too may go live as `checked`** (unit tests + AI review of correctness, naturalness and every
  explanation, all findings fixed; reviewer "TransCOM (ระบบ)"). The placement test still needs `reviewed`.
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
- Page background (owner 2026-12-01: "too plain"): `--page-grad` washes (navy, blue, crest gold) + faint logo-like wave
  lines `--waves` (blue, top right) and `--waves-gold` (lower left), as on the main site. Body is a flex column so the
  footer sits at the bottom of short pages.
- Footer (owner 2026-12-01: like the main site, with this platform's crest and name, **no DBD badge**): brand (crest on a
  light disc + "TransCOM / Learning Platform" + tagline), menu, "ติดต่อ TransCOM" (LINE, phone, email, hours, main site —
  `APP_CONFIG.contact`, the shop's public business contacts, same as the main site; `showLine:false` hides LINE), bottom row
  "© <BE year> TransCOM Learning Platform" + privacy/about. Filled by app.js `initFooter()`.
- Privacy page (owner 2026-12-09: clearer, learning vs exams/training): two summary cards (`.privacy-card-learn` / `-exam`), then parts
  `#privacy-learn`, `#privacy-exam`, `#privacy-general` (strings `privacy.l*`, `privacy.e*`, `privacy.g*`); `#privacy/exam` scrolls to a part
  (app.js `onRoute("privacy")`); exam.js links there. Retention / purge wording must match Code.gs (`purgeDue`, `PENDING_DAYS_`).
- `manifest.webmanifest`, `robots.txt`, `sitemap.xml`, `CNAME`, `.nojekyll`.
- `tools/bump-version.js` — release version.

## Data shapes (learner data in Store)
`theme` "light"|"dark" · `lang` "en" (absent = Thai) · `tracks` [≤ 2 of trackChoices] · `accent` "US"|"UK" · `rate` "normal"|"slow" · `newPerDay` n ·
`days` ["YYYY-MM-DD"] · `srs` {"<setId>.<wordId>": {reps, interval (days), ease, lapses, due (ms), last}} — "remembered" =
interval ≥ 21 · `srsNew` {day, count} · `quiz` {setId: {last, best, n, day}} · `lessons` {lessonId: {done, score, …}} ·
`placement` {level, start, gap, beyond, correct, answered, strong[], weak[], day, at} · `placementLog` [{level, day}] (≤ 10) ·
`lessonPart` {lessonId: {at, max}} (part open / furthest reached) · `lastBackup` ms · `remindSnooze` (study-day count when "later" was pressed).

## Content format
`content/vocab/<id>.json`: `{schema:1, type:"vocab", id, title (th), titleEn, level, tracks[], review:{status, reviewer,
date, notes}, words:[{id, en, pos (noun|verb|adjective|adverb|phrase), th, ex, exTh, tip?, usuk?, blank?, sport?}]}` (+ `sports[]` on aquatics sets/lessons) — `ex` must
contain `en` (or `blank`, the part blanked in quizzes); Thai meanings distinct within a set; **20–30 words** (owner 2026-12-03: a wider topic is split into sub-sets, e.g. shopping / travel / restaurant; the end-of-set quiz stays 10 questions). Listed in
`content/index.json` `{path, type, id, level}`. `tests/unit/content.js` enforces all of this.
`content/lessons/<id>.json`: `{schema:1, type:"lesson", id (syllabus code, e.g. a1-04), title, titleEn, level, tracks[],
minutes, review, goals[th], vocab:[1–4 vocab set ids the lesson uses — owner 2026-12-03: lessons and words link both ways so learners switch between them; lesson page card `#lesson-vocab`, "words first" link on the next-lesson card, word list `#set-lessons`], sections:[{kind:"intro",text} | {kind:"phrases",title,items:[{en,th,note?}]} |
{kind:"grammar",title,text,compare:[{wrong,right,why}]} | {kind:"pron",title,text,items:[{en, note? (Thai; tone arrows ↗ ↘ go here, never in en — the voice reads en)}]} |
{kind:"dialogue",title,lines:[{who ("" for email lines),en,th}],note?:{text (Thai), en?}} (note = explanation under the dialogue, not a spoken line) | {kind:"practice",items:[…]} | {kind:"task",title,prompt,model[],checklist[]} |
{kind:"ai",title,prompt (English)}]}`. Practice items: `{type:"choice"|"listen", q, options:[{text, why (required on every
wrong option)}], answer, explain, say (listen)}` · `{type:"fill", q, sentence (one ___), answers[], explain}` ·
`{type:"order", q, answer, also?:[other accepted orders, same words], explain}` (tiles carry no punctuation; only the
words are compared) · `{type:"match", q, pairs:[[en,th]] (3–6), explain}`. ≥ 5 items using choice, fill,
order and match; every item has a Thai `explain` (owner: every answer explained). Names/organisations are fictional.
`content/placement/test.json`: `{type:"placement", id, bands:[S,A1,A2,B1,B2], review, items:[{id, band, skill (grammar|
vocab|reading|listening|pragmatics), q (th), text? (English), say? (listening only), options:[3 × {text, why on wrong}], answer, explain}],
self:[{id, level S|A1|A2|B1, skill speaking|writing, text}]}` (8: two per level) — 5–8 items per band, ≤ 1 listening per band.
`node tools/review-bundle.js [id …]` → `review/content-bundle.md` (every content file as exact JSON) for an AI reviewer with
the prompt in `docs/review-prompt.md` (findings table by file/location/severity; AI review never sets `reviewed`).
Handoff to another AI (owner 2026-12-11): `node tools/gpt-brief.js [--task task.txt]` → `review/gpt-brief.md` (task, the Content
format/rules sections, the vocab+lesson checks of `tests/unit/content.js`, existing ids, one set + one lesson as examples, reply format
`=== FILE: content/<folder>/<id>.json ===` + a json block); `node tools/import-content.js <reply> [--dry] [--force]` takes only new
`content/vocab|lessons/*.json`, forces `review.status` draft, adds them to `content/index.json`, runs the content checks (test
`tests/unit/import-content.js`). Imported drafts still go through the AI review and fixes before `checked`.
UI/UX handoff (owner 2026-12-11, second AI = UI/UX reviewer; it proposes, the owner approves, Claude implements on a branch):
`node tools/ui-brief.js` → `review/ui-brief.zip` (brief.md: deliverable format, hard rules, CLAUDE.md design bullets, both themes'
tokens, ids/classes used by tests + manual (do not rename); `screens/` 10 learner pages × phone light/dark + PC light, a learner two
weeks in from `tests/lib/learner.js`, shared with e2e/site.js). Test `tests/unit/ui-brief.js`.
`node tools/review-sheet.js [id]` → `review/<id>.html` (git-ignored; A4, TH Sarabun New; vocab, lessons and the placement
test, every answer and explanation listed) for the reviewers.
Change a shape → bump `SCHEMA` in store.js and add a migration.

## Content rules
**Main goal (owner 2026-12-03): learners can use it for real, as much as possible.** Every lesson, word and exercise must
answer "when will the learner use this at work or in daily life?"; frequent situations first, ready-to-use sentences, only the
grammar the situation needs, tasks that are real work (reply to an email, take a call, welcome a team).
**Aquatics is only one part (owner 2026-12-03):** it is the first learner group, not the focus of the platform. The app is for
Thai working adults in every line of work and daily life, so core, daily and the other tracks grow alongside aquatics. Expansion plan (future,
not started): `docs/syllabus.md` "แผนขยายในอนาคต".
Also planned (owner 2026-12-03, future): split each lesson into skill parts (vocab / listening / speaking / reading /
writing, one at a time), more general (not track-specific) content in each part, and content per level ≈ 50–60 % of
Cambridge's cumulative guided hours (many small quizzes).
**Aquatics terms (owner 2026-12-08):** English terms follow `docs/aquatics-terms.md`, the term list taken from the World Aquatics
*Competition Regulations Glossary* V1 (August 2024; UK spelling; the owner supplied the PDF — never commit it, the repo is public,
and never copy its definitions). Thai renderings there are drafts for an aquatics reviewer; Open Water Swimming = ว่ายน้ำโอเพ่นวอเตอร์,
Artistic Swimming = ว่ายน้ำลีลา (owner's terms). `tests/unit/content.js` checks the list's sports names.
**Shared vs per-sport (owner 2026-12-08):** aquatics sets/lessons for one or some sports carry `sports: [ids]` (config `sports`:
swimming, openwater, diving, highdiving, waterpolo, artistic, masters; names `sport.<id>`); no `sports` = every sport (chip
"ทุกชนิดกีฬา"). A word in a shared set may carry `sport` (shown beside its part of speech). `UI.topicChips` / `UI.sportTag` draw them.
Plan per lesson: `docs/syllabus.md` "บทเรียนกีฬาทางน้ำ: ใช้รวม และแยกตามชนิดกีฬา".
All content written new (never copied from books/apps/sites); CEFR A1–B1; natural English; mark US/UK differences;
focus on Thai learners' mistakes (final sounds, tense, a/an/the, literal translation from Thai). No invented reviews,
statistics or claims. A1–A2 explained in Thai; B1 uses more English. Lesson template, exercise types and SRS rules:
design doc §5. Every set needs review before release (review sheet tool comes in Phase 2).

## Conventions
- External links `target="_blank" rel="noopener"` + sr-only "(เปิดในแท็บใหม่)".
- Must work from 320 px, no sideways scroll; design for phone first, then PC, then tablet.
- No personal data, passwords or keys in the repo (public).

## Testing
`node tests/run.js` (or `node tests/run.js unit|e2e|<name>`). Also: `unit/contrast.js` computes every text/background
token pair in both themes (≥ 4.5:1) — add new pairs there; `e2e/site.js` seeds a learner two weeks in and audits every page
at 4 widths × 2 themes (no sideways scroll, taps ≥ 44, names on buttons/links, labels on fields, alt on images, one h1,
no errors) + offline lessons/words/placement after the first visit. `tests/unit/` = Node (store, stats, site checks:
versions, pre-cache list, string keys, no trackers, manifest, content index). `tests/e2e/` = Playwright Chromium on
port 8766 (`tests/lib/server.js`, outside hosts blocked): 390/320/768/1366 × light/dark on every page (no overflow,
taps ≥ 44, no console errors, screenshots in `tests/screenshots/`, git-ignored), theme before paint, menus, settings,
progress, backup/restore, blocked storage, offline, SW update. Add tests with every feature; look at the screenshots.

## Status / phases (owner reviews after each phase)
- [x] Phase 1 — shell: theme, fonts, strings, Store + backup/restore, PWA/offline + sure updates, about/privacy,
      settings (theme, track), progress summary, tests, CLAUDE.md, README (2026-12-01).
- [x] Phase 2 — flashcards + spaced repetition + voice + quiz with explanations + 3 vocab sets (work-basics,
      pool-venue, people-roles — drafts) + review-sheet tool + settings (2 tracks, voice, new/day) (2026-12-01).
      Syllabus draft 2 approved (owner 2026-12-01): first learners = aquatics administration staff.
- [x] Phase 3 — lesson engine (all sections, 5 exercise types with explanations, summary, next-lesson logic) + 4 sample
      lessons (s-03, a1-01, a1-04, a2-01 — drafts) + backup reminder (2026-12-01). Owner: finish the system first, add
      content later — the other ★ lessons in `docs/syllabus.md` are content work.
- [x] Phase 4 — placement test: 30 items (S–B2, band by band, ~10 min) + self-assessment, result with start level,
      gap advice, strengths, recommended lesson and every item explained; lessons start from `placement.start` (2026-12-01).
- [x] Phase 5 — progress page (calendar, words by set, lessons, placement history), home "today" card + hero for
      returning learners, whole-site audit with learner data, contrast test (fixed: dark-mode red button text) (2026-12-01).
      AI content review (Sonnet, owner 2026-12-01, `review-result.md`) applied 2026-12-02: 3 must-fix + 31 should/minor fixes;
      [EXPERT] items recorded in each file's `review.notes`; owner's answers applied 2026-12-02 (PV-3/PV-5/PR-5 as tips; S3-1 accepts
      can't/cannot; no weekday next to a date — dates would only fit one year; a2-01 gains chat vs email (LINE, Messenger,
      WhatsApp); placement b2-1/b2-4 use B2 structures; S self-assessment). PR-2 (judge) and S3-6 (intonation ↗ ↘ in s-03) also confirmed by the owner 2026-12-02. All still `draft`.
      Human review 2026-12-03 (owner, review spreadsheet): the 3 vocab sets are `reviewed` (reviewer "TransCOM").
      Human review 2026-12-03 (second round): placement test and the 4 lessons `reviewed` after the owner's fixes (s-03: repeat that,
      Could you tell me when the deadline is?, OK Mr Brown, spell your name for me, Please wait a moment.; a1-01: organizing committee office,
      What is your role? as a note). **All current content is live for learners.**
      2026-12-03: 5 general vocab sets (time-dates, phone-chat, visitors-directions, daily-life, email-documents; 89 words) live as
      `checked` (WordNet 3.0 + tests + AI; words missing from WordNet listed in each `review.notes`).
      2026-12-03 (owner: sets of 20–30 words): daily-life split into shopping / travel / restaurant; the other 7 sets grown to 30;
      10 sets, 279 words. Then 4 more general sets (owner: general first, sport-specific later): personal-info, small-talk,
      health, office-equipment → 14 sets, 396 words, all `checked`. work-basics, pool-venue and people-roles went back to `checked` (original words human-reviewed, new
      ones system-checked — see their notes; set `reviewed` again after a person checks the new words).
      2026-12-07 (owner: "more lessons, more variety, graded by level" + "more interactive and fun" + "TH Sarabun New as the main
      font"): 12 new lessons live as `checked` — S: s-01, s-02, s-04, s-05 · A1: a1-02, a1-06, a1-07, a1-08, a1-09 (shopping),
      a1-10 (restaurant) · A2: a2-07 (travel), a2-09 (IT problems) → 16 lessons; interactive lesson parts (see `js/lesson.js`);
      TH Sarabun New main font.
      2026-12-08 (owner: "more variety — 4 lessons, 120 words: S 2 + 60, A1 1 + 30, A2 1 + 30"): vocab everyday-things,
      everyday-actions (S), aquatic-sports (A1, shared, words tagged `sport`), lost-found (A2) + lessons s-06, s-07, a1-03 (shared
      aquatics), a2-10 (lost property), all `checked` → 20 lessons, 18 sets, 516 words. Aquatics lessons a1-05, a2-02… still to write.
      **The system is complete; what remains is content** (the other lessons and vocab sets in `docs/syllabus.md`) and review.
- [x] Vocab review as multiple choice (noted by the owner 2026-12-03, built 2026-12-07): see `js/vocab.js`; grade set from the answer.
- [x] Exam system (owner 2026-12-08): release A (tasks 1–10: backend, examinee page, staff editor, candidates + codes, owner
      guide) done; grading (11: `js/staff-results.js` grade tab, blind labels, short overrides; marked answers fold into `#grade-done` "ตรวจแล้ว (n)" as one-line `<details class="grade-item-done">` (owner 2026-12-11: open ones piled up and confused graders), unmarked stay open in `#grade-todo`; queued via `window.StaffTabs`) and reports (12: action `report`, report tab, browser-made CSV with BOM, printable result per person) done = release B; release C (13–17: shared code + walk-ins, live tab, histogram, retention purge) done; whole-branch review fixes done (2026-12-08). Owner deployed Code.gs 2026-12-08;
      `examApi` filled in (live once merged to `main`).
- [x] One sign-in for staff and examinees (owner 2026-12-09, release 2 after the grouped menu): see "One sign-in" above.
      The owner deploys the new Code.gs (paste → `setup()` → new version) before the 15 Dec post-test; the 11 Dec pre-test runs on
      invite codes as before.
- [x] Wider Starter + A1 content (owner 2026-12-09, starts next week; younger relatives will learn too): family, home, food,
      body, feelings, free time, school … — `docs/superpowers/specs/2026-12-09-wider-beginner-plan.md` (owner answered 2026-12-10: primary-school children, some school English,
      usual children's interests, hide the AI part for them → `kids` interest choice first, then the lessons).
      2026-12-17: batch 0 (`kids` interest, AI part hidden) + batch 1 live as `checked`: lessons s-08 family, s-09 animals (kids),
      s-10 food and drinks, s-11 body and feelings + vocab family, animals (kids), food-drink, body-feelings (100 words) → 24 lessons,
      22 sets, 616 words. Batches 2–4 live as `checked` the same day: s-12 classroom (kids + daily, with AI), s-13 toys (kids), s-14 home,
      a1-11 likes/dislikes, a1-12 hobbies (can), a1-13 school day (kids), a1-14 weather/clothes, a1-15 sports day + swimming lessons (kids),
      a1-05 events and times (aquatics, swimming) + vocab classroom, toys-games, home-rooms, hobbies, school-subjects, clothes-weather,
      sports-play (188 words) → 33 lessons, 29 sets, 804 words.
- [x] Speed + button feedback (owner 2026-12-10). Part 1 (2026-12-10): every `.btn` has a press effect and `[aria-busy=true]` shows a
      spinner ring (CSS); server buttons use `busy(b, on)` (disabled + aria-busy) in staff.js, login.js, exam.js; test e2e/login.js.
      Part 2 (2026-12-17, needs the Code.gs redeploy): `sessionOf_(token)` remembers a checked session in CacheService (`sess:<tokenHash>`
      → {email, exp}, 10 min, never past expiry) and `staffOf_` a staff role (`role:<hash(email)>`, 5 min; null cached too). Every session
      removal goes through `endSession_(S, hash)` (forgets the cache); every Staff write calls `forgetRole_(email)` (saveStaff,
      saveCourseMember, a manager's new course, updateProfile) — a role typed straight into the sheet takes up to 5 min. Expired sessions
      are cleared by `purgeSessions_` in the daily purge (one `saveMany`), not on every sign-in. `login` / `verifyCode` / `setupAccount`
      already return `me` (no second call). Not done (no measurements from the live deployment): lock-free reads, showing cached
      lists on the page. Test: unit/exam-speed.js (sheet reads via `tests/lib/gas.js` `reads`).
- [x] Staff page title by role (owner 2026-12-13, done 2026-12-17): staff.js `heading()` (called by `frame()`) sets the `#staff` h1 and the tab
      title from `me.role` — `staff.dash.admin|manager|proctor` ("แดชบอร์ดผู้ดูแลระบบ" / "Administrator Dashboard" …); `staff.title` while
      signed out; the menu link `nav.staff` is unchanged. Manual pictures still show the old heading (reshoot with roadmap item 11).
- [x] Shared code = examinee at once (owner 2026-12-13, done 2026-12-17, needs the Code.gs redeploy): `enterShared` saves the row with
      `confirmed: true` (no "To confirm" chip, no confirm button); people tab marks it `.staff-from-shared` ("ลงทะเบียนเอง") and keeps
      the merge button for shared rows (someone who used another email than their invite). An email already in the course still gets
      `{exists:true}`. `confirmCandidate` stays for old unconfirmed rows and for registration ahead (`source:"reg"`, unchanged).
- Update roadmap (owner 2026-12-17): `docs/superpowers/plans/2026-12-17-update-roadmap.md` — every open item with difficulty, time, deploy need, order.
- [x] Certificates of Achievement + examinee dashboard (owner 2026-12-17, plan `docs/superpowers/plans/2026-12-17-certificates.md`,
      needs the Code.gs redeploy + `setup()`): Courses `certYears` (0/'' = no end) + `certTemplate` (Drive id, private folder
      `CERT_FOLDER_ID`; the template PDF has real signatures — never in the repo), Exams `certMode` none|whole|parts + `officialAt`, sheet
      `Certificates` (never purged; code 12 chars `XXXX-XXXX-XXXX`). Actions `certTemplate`, `announce {examId, go?}` (summary, then issue /
      revoke / replace so the sheet matches the results; `not_graded`, `no_template`; plain-text mail to everyone the first time, later only new
      certs), `certList`, `revokeCert`, `removeCertName` (admin), public `verifyCert` (300 misses/h → `busy`; never email, org or score),
      `myCerts`, `certData` (owner only, valid, not expired; + template base64), `myDash`. `report` gives `certSync`. Pages: `js/verify.js`
      (`#verify`, `?verify=CODE` from the QR), `js/certificate.js` (PDF in the browser: `js/vendor/pdf-lib.min.js` (MIT, from the main site),
      `js/qr.js` (main site's encoder, copied unchanged), text drawn on a canvas in Carlito (`css/fonts/carlito-*.woff2`, OFL, lossless) / Sarabun
      and placed as PNG; none of these pre-cached), exam.js dashboard for signed-in examinees (`#exam`, `#exam/exams|results|certs`, ids
      `#xd-*`; code-only entry unchanged), `js/staff-certs.js` (course card `#course-certs`, report card `#cert-announce`; settings `#set-certMode`).
      Text layout editor (owner 2026-12-17, spec `docs/superpowers/specs/2026-12-17-cert-layout-design.md`, needs the redeploy + `setup()`): Courses
      `certLayout` JSON {name, exam, foot: {x, y, size, color, align}, qr: {x, y, size, color}} (pt from bottom-left; `cleanCertLayout_` drops a bad
      item; '' = defaults = the old fixed layout, `Certificate.defaults(W)`); actions `certLayout {courseId, layout|null}` and `certTemplateFile` (both
      `needManage_`), `certData.layout`. `js/cert-layout.js` (`CertLayout.open(course, onDone)`, loaded by `#cert-layout-btn`, only with a template, not
      for proctors): full-screen `#cl-dialog`, page 1 drawn by pdf.js (`js/vendor/pdf.min.js` + worker, pdfjs-dist 3.11.174, Apache-2.0, loaded only
      here, not pre-cached), boxes `#cl-box-<item>` (drag, arrows 1/10 pt, centre snap), panel `#cl-size(-n)`, `#cl-align-*`, `#cl-color-<i>` / `#cl-color`,
      `#cl-x`/`#cl-y`, `#cl-undo`, `#cl-long`, `#cl-preview` (downloads certificate-preview.pdf), `#cl-save`, `#cl-reset`. Tokens `--paper`, `--cl-box`, `--cl-sel`.
      Purge: accounts with a live cert stay; a course's template is trashed (and its certs' emails cleared) only once the course is past
      `deleteAfter` and no cert is live. Owner guide `apps-script/exam/README.md` 1.12. Tests: unit/exam-certs.js, e2e verify, certificate,
      dashboard, staff-certs.
- [x] Shared accounts, LP side (owner 2026-12-18; spec in the main site `docs/superpowers/specs/2026-12-18-shared-accounts-design.md`, vectors
      `docs/contracts/account-v1.vectors.json` copied unchanged). **Off by default** (owner: must not touch current users during the certificate round):
      `js/config.js` `mainLogin: false` hides `#login-main`; server action `ssoLogin {code}` answers `sso_off` until Script Properties `MAIN_API_URL`
      + `SSO_SECRET_LEARN` (≥ 32) are set. Flow: `#login-main` → main site `?sso=learn&state=<48 hex, Store ssoState, 10 min>&return=<mainLoginReturn>` →
      back at `?code=&state=#login/sso` (app.js keeps `?code=` on that route only) → login.js `ssoBack` (state check, query removed) → `ssoLogin`
      POSTs `{action:'ssoRedeem', v:1, client:'learn', secret, code}` with UrlFetchApp → match Accounts `mainSub` first, then email; new row source
      `main`; email changed on the main site → Accounts / _passwords / Staff move, old sessions end (`sso_email_taken` if the new email is in use
      here). Roles never cross. 300 calls/h → `busy`. Mock `tests/lib/gas.js` `UrlFetchApp` → `g.fetch`. Tests: unit/exam-sso.js, e2e/sso-login.js.
- [x] Edit an examinee (owner 2026-12-18, needs the Code.gs redeploy, no `setup()`): action `editCandidate {id, name, email, org, certName?}`
      (`need_` like showCode; Log `editCandidate`). New email, no password: codeHash/codeLast4/sentAt cleared (old code stops; page offers
      `sendCodes`); with a password: Accounts, _passwords, Staff, the person's other Candidates rows and Certificates move, old sessions end.
      Refused `email_in_course`, `email_taken` (account / password / staff), `in_exam` (email only). `certName` renames live certificates
      (same code). staff.js people tab `[data-act=edit]` → `#edit-form` (`#edit-name/-email/-org/-cert/-save`), strings `staff.edit.*`.
      Tests: unit/exam-candidate-edit.js, e2e/staff "edit an examinee".
- [x] Charts + personal statistics (owner 2026-12-18, "ECharts as the base, but our own"; needs the Code.gs redeploy, no `setup()`): `js/charts.js`
      (`window.Charts` {histogram, donut, compare, strip, person, median, percentile}; own SVG, ECharts-like look, token colours, fixed colours in print;
      loaded with exam/staff routes). Report tab: `#report-hist` chart (mean / median / pass marks) + numbers in `details.chart-data` (`.hist-row`),
      `#report-donut`, `#report-parts-chart`, `#report-strip`; items and people folded in `#report-items-fold` / `#report-people-fold` (`#report-items-hard`,
      `#report-people-search`). Staff print = statistics only (`StaffResults.personData`, group from the report, needs 2+). Code.gs `personStats_` →
      `result.stats` {percent, cohort (≥ `COHORT_MIN_` 5 fully marked papers, else null), types, sections}; exam.js `#exam-print` = stats + wrong answers only.
      Look (owner 2026-12-18, "more graphic"): bars and the gauge use a navy→blue gradient (`grad()`, stops `.chart-g1/.chart-g2`), round
      bar ends; `Charts.gauge` (score ring + pass tick) beside the tiles (`.pstats-hero`); printed sheets open with `Charts.sheetHead` (navy band,
      gold line, `stats.sheetKind` + print date); report tiles and chart cards carry a gold top line. Print sheets follow the exam page language
      (`.print-sheet[data-lang]`). Strings `stats.*`. Tests: unit/exam-person-stats.js, e2e staff "print view", exam "submit through the page".
- [ ] Recorded voice (owner 2026-12-09, plan only): Kokoro (open source) audio files made ahead, device voice as fallback —
      `docs/superpowers/specs/2026-12-09-recorded-voice-plan.md`. Start with the licence check + a 10–20 item trial when the owner says so.
- [ ] Later, only if many learners: sync code (random code, Apps Script + Sheet, merge by `_meta` times; privacy page update).
