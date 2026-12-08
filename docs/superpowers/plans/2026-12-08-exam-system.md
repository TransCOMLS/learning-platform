# Exam System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an exam system to the TransCOM Learning Platform. Staff (Admin and proctors) sign in. Examinees enter with an emailed invite code, sit timed bilingual exams of 6 question types with pictures and YouTube clips, and are graded. Staff get results, statistics and CSV. The first live use is the artistic-swimming judges' course, with the pre-test on 11 Dec 2026 and the post-test on 15 Dec 2026.

**Architecture:**
- **Backend:** a separate Google Apps Script Web App with its own Sheet and Drive folder (`apps-script/exam/Code.gs`, one file so the owner pastes one file). It is called with `POST` and `Content-Type: text/plain`.
- **Frontend:** two lazy-loaded scripts. `js/exam.js` (route `#exam`) is for examinees and `js/staff.js` (route `#staff`) is for staff. Both go through the small API client `js/exam-api.js`.
- **Scoring:** done only on the server. The answer key never reaches the examinee's browser before submit.
- **Learning:** unchanged and still offline/local.

**Tech Stack:** plain HTML/CSS/vanilla JS (no build, no npm), Google Apps Script (SpreadsheetApp, MailApp, DriveApp, CacheService, LockService, PropertiesService, Utilities), Node test harness + pre-installed Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-exam-system-design.md` (Thai). Read it with this plan; section numbers below (§5.4 …) refer to it.

## Global Constraints
- **Code and tests:**
  - No frameworks, no build step, no npm deps in the site.
  - Every on-screen text is in `js/strings.js`, bound with `data-t*` or `App.t()`. No literal UI text in HTML/JS (`tests/unit/site.js` checks).
  - `localStorage` only through `Store` (`js/store.js`).
  - Every new CSS/JS file goes into `sw.js` `VERSIONED`.
  - Every release runs `node tools/bump-version.js` and `node tests/run.js`.
- **Layout and theme:**
  - Must work from 320 px wide with no sideways scroll, in both themes.
  - Tap targets ≥ 44 px. One primary button per section.
  - Colours only as tokens, with text contrast ≥ 4.5:1 (`tests/unit/contrast.js`; add any new pair).
- **Repo and privacy:**
  - The repo is public. No real emails, keys, Sheet IDs or Web App URLs in code.
  - `APP_CONFIG.examApi` ships as `""`, which means "not set up yet".
  - The learning part stays data-free. The exam draft copy and the staff token live in Store but are never in backup files.
- **Rules from the spec:**
  - Invite codes are `XXXX-XXXX` from the alphabet `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (no 0/O/1/I/L). Only an HMAC hash and the last 4 characters are stored (§5.4).
  - Staff sign-in uses a 6-digit email code: CacheService 10 min, 5 tries, 1 per minute, 5 per hour; codes and tokens stored only as salted SHA-256 (§5.1).
  - Text from users written to Sheets is prefixed with `'` when it starts with `= + - @` (formula escaping).
- **Sending email:**
  - `MailApp`, owner's Google Workspace account (~1,500 recipients/day).
  - Bilingual Thai + English. Sender name "TransCOM Learning Platform".
  - TransCOM is named as data controller; data is kept 1 year after the course ends (§5.8).
- **Exam options:**
  - Question types: `choice`, `truefalse`, `multi` (all-or-nothing), `number` (tolerance, default 0), `short` (accepted list; case/space/final-punctuation insensitive; staff may override), `written` (staff grade).
  - Pictures: ≤ 5 MB JPG/PNG/WebP. Clips: YouTube links only, shown via `https://www.youtube-nocookie.com/embed/<id>`.
  - Pass rule `{type: "none"|"score"|"count"|"percent", value}`. "count" counts questions with full points; with ungraded `written` items the result is `pending`.
  - A `pre` exam's `showAnswers` cannot be turned on while any `post` exam in the same course is not `closed` (error `answers_locked`).
  - Gain is reported in percent of full marks. Reports use each person's latest attempt.
- **Copy and dates:** Thai copy is formal but concise. Years are in พ.ศ. Sport name is "ว่ายน้ำลีลา".

## Review Focus
1. **Examinee's device clock is wrong, or the phone slept past the deadline.**
   - The server deadline governs. Saves are accepted until deadline + 30 s grace.
   - After that, a `save` or `submit` keeps what was saved in time and finishes the attempt as submitted. It never wipes saved answers.
   - Test: Task 5 `timing`.
2. **The same code is open on two devices or tabs, or the examinee reopens after a dropped connection.**
   - `enter` resumes the open attempt with all saved answers. Saves merge per question, so the later save of a question wins and other questions are untouched.
   - Test: Task 5 `resume and merge`.
3. **Staff change the key or points after people have submitted.**
   - Every submitted attempt of that exam is rescored and its pass/fail recomputed. The change is logged.
   - Test: Task 3 `rescore on key change`.
4. **Huge or hostile text in answers.**
   - Answers starting with `=`, `+`, `-`, `@` are stored as text.
   - A `written` answer is capped at 3,000 characters and `short` at 200.
   - The answers JSON of one attempt must stay under 45,000 characters (a Sheets cell holds 50,000). Otherwise `save` returns `too_long`, and the client shows the message without losing the local copy.
   - Test: Task 5 `limits`.
5. **Code typed loosely.**
   - Lower case, spaces, no dash, or a pasted full link are accepted. Normalise to uppercase and strip everything outside the alphabet before hashing. `O` typed for `0` or `I` for `1` is not mapped; those still fail.
   - Wrong codes: ≥ 300 failures per hour overall → `busy` for the rest of the hour.
   - Test: Task 4 `code normalising` and Task 5 `guess limit`.

---

## File Structure

| File | Responsibility |
|---|---|
| `apps-script/exam/Code.gs` (create) | The whole backend, in sections: `core` (doPost router, errors, sheets, escaping, ErrorLog, setup) · `auth` (staff) · `author` (courses/exams/questions/media) · `score` (pure scoring) · `people` (candidates, codes, mail, grants) · `take` (examinee actions) · `grade` · `report` · `later` (import, shared code, live, purge). |
| `apps-script/exam/README.md` (create) | Thai owner guide: create Sheet, paste Code.gs, Script Properties, run `setup()`, deploy Web App, put URL into `js/config.js`, day-of-exam sheet for proctors. |
| `apps-script/exam/questions-template.csv` (create, Task 14) | Paste/import template. |
| `tests/lib/gas.js` (create) | In-memory Apps Script stand-in (adapted from the main site's `tests/lib/mock.js`): Sheets, CacheService, PropertiesService, MailApp (records mails), DriveApp, LockService, Utilities (computeDigest, computeHmacSha256Signature, base64, uuid, formatDate), Session, ContentService, a controllable clock `g.now(ms)`. `load()` runs Code.gs in a `vm` context and returns `{ g, call(action, payload) }`. |
| `tests/lib/exam-backend.js` (create) | Playwright bridge: `attach(context, g)` routes `https://script.google.com/macros/s/TEST/exec` POSTs to `g.call` and sets `APP_CONFIG.examApi` to that URL via an init script. |
| `js/exam-api.js` (create) | `window.ExamApi`: `call(action, payload) → Promise<data>` (rejects with `Error` whose `.code` is the server's error code, `"offline"` or `"not_setup"`), `staffToken()/setStaffToken(t)`. |
| `js/exam.js` (create) | Examinee page `#exam`. |
| `js/staff.js` (create) | Staff page `#staff`: sign in, courses, exam editor, candidates. |
| `js/staff-results.js` (create) | Staff grading, reports, CSV, (later) live view and charts. Loaded by staff.js on demand. |
| `js/app.js` (modify) | `App.loadScript(src) → Promise`, lazy load on routes `exam`/`staff`. |
| `js/store.js` (modify) | `PRIVATE_KEYS = ["examDraft", "staffToken"]` left out of `exportData` and kept by `importData`/`clear` of learning data. |
| `js/config.js`, `js/strings.js`, `index.html`, `css/style.css`, `sw.js` (modify) | config key, texts, two panels + menu/footer links, styles, VERSIONED. |
| `tests/unit/exam-*.js`, `tests/e2e/exam.js`, `tests/e2e/staff.js` (create) | Tests per task below. |

**Sheet layout** (one header row each; JSON columns hold JSON text; times are ms numbers):
- `Courses`: id, nameTh, nameEn, organiser, startDate, endDate, deleteAfter (yyyy-MM-dd, default endDate + 1 year), state (active|archived), createdBy, createdAt
- `Exams`: id, courseId, kind (pre|post|other), titleTh, titleEn, introTh, introEn, minutes, closeAt, passRule (JSON), showScore, showAnswers, shuffleQuestions, shuffleOptions, state (draft|open|closed), openedAt, copiedFrom, sharedCode (hash), sharedOn, updatedAt
- `Sections`: id, examId, order, titleTh, titleEn, introTh, introEn
- `Questions`: id, examId, sectionId, order, type, textTh, textEn, media (JSON `{image?, video?}`), options (JSON `[{id, th, en, image?}]`), key (JSON), points, guide, explainTh, explainEn
- `Candidates`: id, courseId, name, email, org, codeHash, codeLast4, sentAt, source (list|shared), confirmed, createdAt
- `Attempts`: id, candidateId, examId, n, startedAt, dueAt, submittedAt, answers (JSON `{qid: value}`), order (JSON `{questions:[qid], options:{qid:[optId]}}`), auto (JSON `{qid: points}`), manual (JSON `{qid: {points, by, note, at}}`), total, max, result (pass|fail|pending|none), state (in_progress|submitted), leaves, retake
- `Grants`: id, candidateId, examId, kind (retake|extra_time), minutes, by, at, reason, used
- `Staff`: email, role (admin|proctor), courses (JSON ids), name, addedBy, addedAt
- `Log`: at, email, action, target, detail · `ErrorLog`: at, ref, action, message, stack · hidden `_sessions`: tokenHash, email, expiresAt

---

## Milestone A — by 9 Dec (core; owner installs and tries it)

### Task 1: Backend core + Apps Script test double

**Files:**
- Create: `apps-script/exam/Code.gs` (section `core`), `tests/lib/gas.js`, `tests/unit/exam-core.js`

**Interfaces:**
- Produces:
  - `doPost(e)`: body `{action, payload, token?}`; answers `{ok:true, data}` or `{ok:false, error, ref?}` via `ContentService` JSON.
  - `doGet()`: a small "TransCOM exam API" text.
  - `ACTIONS` map: `name → {staff: bool, roles?: ["admin"]|["admin","proctor"], fn(payload, ctx)}`. Every later task registers its actions here.
  - `ctx = {email, role, courses}` for staff actions.
  - `fail_(code)`: throws an error with `.code`.
  - Errors without a code become `{error:"server", ref:"E-yyMMdd-XXXX"}` plus an ErrorLog row (never the request body).
  - Sheet helpers: `table_(name) → {rows(): object[], find(fn), insert(obj), update(id, patch), remove(id)}` by header, `esc_(v)` (formula escaping), `now_()` (`Date.now()`, overridable in tests), `id_(prefix)`, `setup()` (creates every sheet with headers, idempotent; adds missing columns).
  - `tests/lib/gas.js`: `load({owner:"owner@example.com"}) → {g, call(action, payload, token)}`, `g.now(ms)`, `g.mails`, `g.sheet(name).data`, `g.props`.

- [ ] **Step 1:** Write `tests/unit/exam-core.js` checks:
  - `setup creates every sheet with headers and is idempotent`: run twice; 12 sheets; header rows equal the layout above.
  - `unknown action → {ok:false, error:"unknown_action"}`.
  - `staff action without token → error "signin"`.
  - `thrown plain Error → error "server", ref matches /^E-\d{6}-[A-Z0-9]{4}$/, ErrorLog row has the ref and no payload text`.
  - `esc_ escapes "=SUM(A1)", "+1", "-x", "@a" to a leading apostrophe; leaves "ปกติ" alone`.
- [ ] **Step 2:** Run `node tests/unit/exam-core.js`. Expect FAIL: Code.gs is missing.
- [ ] **Step 3:** Implement `tests/lib/gas.js` by adapting `/home/user/TransCOM-Landing-page/tests/lib/mock.js` (read-only reference; copy the Sheet/Drive/Cache parts, add LockService `getScriptLock() → {waitLock(), releaseLock()}`, Utilities digest/HMAC via Node `crypto`). Then implement the `core` section in Code.gs.
- [ ] **Step 4:** Run `node tests/unit/exam-core.js`. Expect all PASS.
- [ ] **Step 5:** Commit: `git add apps-script tests && git commit -m "Exam backend core and Apps Script test double"`.

### Task 2: Staff sign-in and staff list

**Files:**
- Modify: `apps-script/exam/Code.gs` (section `auth`)
- Test: `tests/unit/exam-auth.js`

**Interfaces:**
- Consumes: Task 1 `ACTIONS`, `table_`, `fail_`.
- Produces:
  - Actions:
    - `requestCode {email}` → `{sent:true}` (always the same answer, even for unknown emails; a mail goes only to known staff).
    - `verifyCode {email, code}` → `{token, me}`.
    - `logout` → `{}`.
    - `me` → `{email, role, courses, name}`.
    - `staffList` (admin) → `[{email, role, courses, name}]`.
    - `saveStaff {email, role, courses, name}` (admin; `role:"none"` removes).
  - Admins: the script owner (`Session.getEffectiveUser().getEmail()`) plus Script Property `ADMIN_EMAILS` (comma list) plus Staff rows with role admin.
  - Sessions last 12 h, stored hashed in `_sessions`.
  - `need_(ctx, courseId)`: admin passes; a proctor passes only for a course in `ctx.courses`, else `forbidden`.

- [ ] **Step 1:** Tests:
  - `unknown email gets {sent:true} and no mail`.
  - `owner gets a 6-digit code mail; verifyCode returns token; me.role === "admin"`.
  - `wrong code 5 times → "code_locked"`.
  - `second requestCode within 60 s → "wait"`; `6th in an hour → "too_many"`.
  - `code expires after 10 min (g.now + 601000) → "code_expired"`.
  - `token works for me; after logout → "signin"`; `token older than 12 h → "signin"`.
  - `proctor of course C1 calling need_ for C2 → "forbidden"`.
  - `saveStaff by a proctor → "forbidden"`.
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement. Mail text: Thai and English, code and 10-minute validity.
- [ ] **Step 4:** Run. Expect PASS.
- [ ] **Step 5:** Commit: `"Exam backend: staff sign-in and roles"`.

### Task 3: Scoring and exam authoring

**Files:**
- Modify: `apps-script/exam/Code.gs` (sections `score`, `author`)
- Test: `tests/unit/exam-score.js`, `tests/unit/exam-author.js`

**Interfaces:**
- Produces (pure functions):
  - `scoreQuestion_(q, answer) → {points: number|null, max: number}`. `null` means waiting for a person, which happens only for `written`. `short` is auto-scored; a staff override lives in `manual` and wins.
  - `scoreAttempt_(questions, attempt) → {auto, total, max, pendingCount}`. A `manual[qid]` entry overrides auto for that question.
  - `passOf_(rule, sc, questions, attempt) → "pass"|"fail"|"pending"|"none"`.
  - `normShort_(s)`: lower case, trim, collapse spaces, strip final `.!?。`, NFC.
- Key formats:
  - choice/truefalse: `optId`. truefalse options are fixed `[{id:"t"},{id:"f"}]`.
  - multi: `[optId…]`.
  - number: `{value, tol}`.
  - short: `[accepted…]`.
  - written: `null`.
- Answer formats are the same shapes. A number answer is a JS number; a short or written answer is a string.
- Actions (staff; `need_` on the exam's course):
  - `courses` → courses the staff member may see, each with `{exams:[{id, kind, titleTh, state, counts}]}`.
  - `saveCourse {course}` (admin creates; proctor edits own).
  - `exam {id}` → exam + sections + questions with keys.
  - `saveExam {exam, sections, questions}`: whole-exam save. Validates 2–6 options for choice/multi, a key for every auto type, points > 0, YouTube URL → video id, image ≤ 5 MB checked at upload. Refused with `not_draft` once open, except the `keyOnly` path below.
  - `saveKeys {examId, questions:[{id, key, points}]}`: allowed in any state; rescores every submitted attempt; logs.
  - `copyExam {id, kind}` → new draft with `copiedFrom`.
  - `setExamState {id, state}`: draft→open→closed, and closed→open allowed.
  - `examSettings {id, minutes, closeAt, passRule, showScore, showAnswers, shuffleQuestions, shuffleOptions}`: any state. Recomputes results. Enforces `answers_locked`.
  - `uploadImage {name, type, base64}` → `{url}`. Stored in Drive folder `Script Property EXAM_IMAGES_FOLDER_ID` (created by `setup()`), shared anyone-with-link, url `https://lh3.googleusercontent.com/d/<fileId>`. `sharing_blocked` if the domain forbids it.

- [ ] **Step 1:** `exam-score.js` tests (one per type, plus):
  - `multi needs exact set`: key [a,c]; answer [a,c] → full; [a] → 0; [a,b,c] → 0.
  - `number tol 0.5`: key 7.5; answers 7.0 and 8.0 → full; 6.9 → 0.
  - `short normalises`: key ["Barracuda"]; answer " barracuda. " → full.
  - `written → points null, pendingCount 1`.
  - `manual override beats auto`.
  - `passOf_ count with ungraded written → pending`; `percent 60 of 10 max with 6 → pass`; `none → none`.
- [ ] **Step 2:** `exam-author.js` tests:
  - `proctor cannot save another course's exam`.
  - `saveExam rejects choice with 1 option ("bad_question") and missing key`.
  - `youtube links (watch?v=, youtu.be/, shorts/) become ids; other video hosts → "bad_video"`.
  - `saveExam on open exam → "not_draft"`.
  - **rescore on key change**: an exam with 2 submitted attempts; saveKeys changes the key of q1; both attempts' total and result change; a Log row exists.
  - `copyExam copies sections/questions with new ids and state draft`.
  - **answers_locked**: course with pre (submitted attempts) and post (open); examSettings pre showAnswers true → "answers_locked"; after post closed → ok.
  - `uploadImage over 5 MB → "too_big"`; PNG ok → url starts `https://lh3.googleusercontent.com/d/`.
- [ ] **Step 3:** Run both. Expect FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run both. Expect PASS.
- [ ] **Step 6:** Commit: `"Exam backend: scoring, authoring, rescoring"`.

### Task 4: Candidates, invite codes, email, grants

**Files:**
- Modify: `apps-script/exam/Code.gs` (section `people`)
- Test: `tests/unit/exam-people.js`

**Interfaces:**
- Produces:
  - Actions (staff):
    - `candidates {courseId}` → `[{id, name, email, org, codeLast4, sentAt, source, confirmed, exams:{examId:{state, total, max, result, leaves, attempts}}}]`.
    - `addCandidates {courseId, rows:[{name, email, org}]}` → `{added, skipped:[{row, reason:"bad_email"|"duplicate"}]}`.
    - `sendCodes {courseId, ids, resend}` → `{sent, failed}`. A new code is made for each id and the old one stops working. The mail goes out in two languages with the link `https://learn.prathaitranslation.com/?code=<CODE>#exam`, the course name, the controller notice, and a link to the privacy page.
    - `removeCandidate {id}` (only without attempts).
    - `grant {candidateId, examId, kind, minutes?, reason}`. Retake allows a new attempt; extra_time adds minutes to the current or next attempt's `dueAt`.
  - Helpers: `codeHash_(code)` = HMAC-SHA256 with Script Property `CODE_PEPPER` (made by `setup()` if missing). `normCode_(s)`: uppercase, keep alphabet chars only, take the last 8 if a URL was pasted.

- [ ] **Step 1:** Tests:
  - `addCandidates skips bad email and duplicate email in course`.
  - `sendCodes mails each person once, code matches /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/, sheet has hash + last4 and never the code`.
  - `resend makes the old code fail ("bad_code") and the new work`.
  - **code normalising**: `normCode_("ab2c 3d4e") === normCode_("AB2C-3D4E")`; `normCode_("https://learn.prathaitranslation.com/?code=AB2C-3D4E#exam") === "AB2C3D4E"`.
  - `mail quota remaining is in me/courses answer for admins (MailApp.getRemainingDailyQuota)`.
  - `grant retake recorded with by = staff email`.
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expect PASS.
- [ ] **Step 5:** Commit: `"Exam backend: candidates, invite codes, grants"`.

### Task 5: Examinee actions

**Files:**
- Modify: `apps-script/exam/Code.gs` (section `take`)
- Test: `tests/unit/exam-take.js`

**Interfaces:**
- Consumes: `scoreAttempt_`, `passOf_`, `normCode_`, `codeHash_`.
- Produces (no staff token; every call carries `code`):
  - `enter {code}` → `{candidate:{name}, course:{nameTh, nameEn}, exams:[{id, kind, titleTh, titleEn, introTh, introEn, minutes, closeAt, state, attempt:{id, state, dueAt, submittedAt}|null, canStart, result?}], serverNow}`.
  - `start {code, examId}` → `{attempt:{id, dueAt, answers}, paper, serverNow}`. `paper` = `{sections:[{titleTh, titleEn, introTh, introEn, questions:[{id, type, textTh, textEn, media, options:[{id, th, en, image}], points}]}]}` in the attempt's stored order. It never contains key, guide or explanations. If an in_progress attempt exists, the same attempt is returned (resume).
    - `dueAt = min(startedAt + minutes·60000 + extra, closeAt || ∞)`.
    - Refused with `not_open`, `closed`, `done` (submitted and no unused retake grant).
  - `save {code, attemptId, answers:{qid:value}, leaves}` → `{savedAt, serverNow}`. Merges per qid, so `null` clears an answer. Caps per Review Focus 4 (`too_long`). After `dueAt + 30000` it auto-submits and returns `{submitted:true}`.
  - `submit {code, attemptId}` → `{result}`. Scores and sets state submitted; LockService prevents a double submit.
  - `result {code, examId}` → by `showScore`/`showAnswers`: `{shown:false}` | `{total, max, result, pending}` | plus `review:[{qid, answer, key, correct, explainTh, explainEn}]`.
  - An open attempt past `dueAt + 30000` is submitted lazily on any call that touches it.
  - Wrong codes: count failures in Cache `bad:<hour>`; ≥ 300 → `busy`. Each failure sleeps 300 ms.

- [ ] **Step 1:** Tests:
  - `enter with bad code → "bad_code"`; **guess limit**: 300 failures → next valid code call also gets "busy" for the rest of the hour.
  - `start returns paper without key/guide/explain fields (deep scan of JSON for "key", "guide", "explain")`.
  - `shuffle on: two candidates get different stored orders (seeded check over 5 candidates); answers use option ids so scoring is right`.
  - **timing**: minutes 30, closeAt in 10 min → dueAt = closeAt; save at dueAt + 20 s ok; save at dueAt + 40 s → {submitted:true} and earlier answers kept and scored.
  - **resume and merge**: save {q1:"a"} from device 1, then {q2:"b"} from device 2, then enter/start → answers {q1:"a", q2:"b"}; later save {q1:"c"} → q1 "c", q2 kept.
  - `submit twice → second "done"`; `start after submit → "done"`; `after grant retake → new attempt n=2, grant used`.
  - `extra_time 10 → dueAt +10 min`.
  - **limits**: written 3,001 chars → "too_long"; answer "=1+1" stored as text and returned as "=1+1".
  - `result hidden/score/answers variants`; `result with ungraded written → result "pending"`.
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expect PASS.
- [ ] **Step 5:** Commit: `"Exam backend: examinee actions"`.

### Task 6: Frontend plumbing (routes, lazy load, API client, privacy)

**Files:**
- Create: `js/exam-api.js`, `tests/lib/exam-backend.js`
- Modify:
  - `js/app.js`: `App.loadScript`; route hooks for `exam`/`staff` that load `js/exam-api.js?v=` + the page script once.
  - `js/store.js`: `PRIVATE_KEYS`.
  - `js/config.js`: `examApi: ""`.
  - `index.html`:
    - panels `page-exam` (`data-route="exam"`, `data-title="nav.exam"`, `#exam-root`) and `page-staff` (`#staff-root`);
    - "เข้าสอบ" in the more menu and the PC top nav;
    - small footer link "สำหรับผู้คุมสอบ" → `#staff`;
    - `?code=` handling: app.js keeps the query while on `#exam`.
  - `js/strings.js`: `nav.exam`, `nav.staff`, `exam.notSetup`, `exam.offline`, and the privacy section `privacy.h8`/`privacy.p8*` (exams: data collected, purpose, who sees it, controller TransCOM, kept 1 year after the course, how to ask for deletion; contact email from config). Update `privacy.updated` and the "no personal data" lines in `privacy.summary` and `home.privacy.text` so they say "learning" keeps no personal data.
  - `sw.js`: VERSIONED adds the 4 new JS files.
  - `tests/unit/site.js`: allowed hosts add `script.google.com`, `www.youtube-nocookie.com`, `lh3.googleusercontent.com`.
- Test: `tests/unit/store.js` (private keys), `tests/e2e/shell.js` (menu link, lazy load, not-set-up message)

**Interfaces:**
- Produces:
  - `App.loadScript(src) → Promise` (resolves once per src).
  - `ExamApi.call(action, payload) → Promise<data>`. It rejects with `.code`: server error codes, `"offline"` (fetch failed or navigator offline), `"not_setup"` (empty `examApi`). Timeout 25 s → `"offline"`.
  - `ExamApi.staffToken()`, `ExamApi.setStaffToken(t|null)` (Store key `staffToken`).
  - `tests/lib/exam-backend.js` `attach(ctx) → {g, call}`: a fresh `gas.load()`; routes the TEST URL; sets `examApi` with an init script that runs before `config.js`.

- [ ] **Step 1:** Tests:
  - `exportData() has no examDraft or staffToken; importData keeps existing examDraft`.
  - e2e: `#exam with examApi "" shows the not-set-up text and no console error`.
  - e2e: `more menu has the exam link`.
  - e2e: `the exam scripts are not loaded on #home`.
- [ ] **Step 2:** Run `node tests/run.js store` and `node tests/run.js shell`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `node tests/run.js`. Expect all PASS, including the site checks.
- [ ] **Step 5:** Commit: `"Exam pages: routes, lazy loading, API client, privacy text"`.

### Task 7: Examinee page

**Files:**
- Create: `js/exam.js`
- Modify: `js/strings.js` (`exam.*`), `css/style.css` (`.exam-*`)
- Test: `tests/e2e/exam.js`

**Interfaces:**
- Consumes: Task 5 actions, `ExamApi`, `UI.h`, `App.confirm`, `App.toast`.
- Produces: `window.Exam._state()` for tests → `{view, attemptId, answers, saving, dueAt}`.
- System texts on this page are bilingual. Each key has `exam.<x>` (Thai) and `exam.<x>.en`; the page shows both, following the language toggle.

**Screens:**
1. **Code entry** (`#exam-code` input, prefilled from `?code=`).
2. **My exams:** name, course, exam cards with state and result. "Start" opens the notice: rules, timer, one attempt, the privacy line and link.
3. **Taking the exam:**
   - **Layout and timer:** sticky header with the countdown (server-offset corrected: `offset = serverNow − Date.now()`), save status (saved / saving / offline), and the language toggle `#exam-lang` (th / en / both, default both).
   - **Navigation:** one section per view; question navigator `#exam-nav` (answered marks); previous/next section.
   - **Answer controls by type:**
     - choice/truefalse: radio group.
     - multi: checkboxes.
     - number: `inputmode="decimal"` field.
     - short: text input with maxlength 200.
     - written: textarea with maxlength 3000 and a counter.
   - **Media:**
     - Images are lazy, with alt "รูปประกอบข้อ N / Picture for question N", and tap to enlarge in a `<dialog>`.
     - Video is a `youtube-nocookie` iframe (`title` set, `allow="fullscreen"`, `loading="lazy"`). An iframe is created only when its question is on screen.
   - **Autosave and resume:**
     - Every change is written to Store `examDraft = {attemptId, answers, at}` at once.
     - A `save` is sent after 2 s of quiet. A failure retries every 5 s and shows "offline".
     - On load with a draft for the same attempt, it merges draft over server answers and saves.
   - **Leaving the page:** `visibilitychange` hidden → `leaves++` (sent with the next save).
   - **Submit:** confirm box listing unanswered numbers.
   - **Time out:** at 0 s it auto-submits; on `{submitted:true}` it goes to the result.
4. **Result:** by the server answer.
   - Review list with ✓/✗, correct answer and explanation when shown.
   - `examDraft` is removed after a successful submit.

- [ ] **Step 1:** e2e tests (mock backend; seed an exam with all 6 types, a picture and a clip, 2 sections):
  - `code link prefills and enters`.
  - `bad code shows message`.
  - `answers each type and the server attempt has them after 2 s`.
  - `offline (route abort) shows offline; back online saves; reload resumes with answers`.
  - `timer reaches 0 → result view` (minutes 1, clock via `g.now` + page clock `page.clock`).
  - `no key in any network response before submit`.
  - `language toggle hides English / Thai`.
  - `result hidden vs score vs answers`.
  - `retake after grant`.
  - Layout at 320/390/768/1366 × light/dark: no overflow, taps ≥ 44, no console errors, screenshots.
- [ ] **Step 2:** Run `node tests/run.js e2e/exam`. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expect PASS. Look at the screenshots.
- [ ] **Step 5:** Commit: `"Examinee page"`.

### Task 8: Staff page — sign in, courses, exam editor

**Files:**
- Create: `js/staff.js`
- Modify: `js/strings.js` (`staff.*`, Thai only), `css/style.css` (`.staff-*`)
- Test: `tests/e2e/staff.js`

**Interfaces:**
- Consumes: Tasks 2–3 actions.
- Produces:
  - `window.Staff` with `open(view, param)`.
  - `Staff.h`: shared small builders reused by staff-results.js — `table(cols, rows)`, `field(label, input)`, `tabs`.
  - Routes `#staff`, `#staff/course/<id>`, `#staff/exam/<id>`, `#staff/exam/<id>/<tab>` with tab ∈ edit, settings, people, grade, report.

**Screens:**
1. **Sign in:** email → 6-digit code → token stored.
2. **Courses:** list plus "new course" (admin).
3. **Course:** exams with state chips; new exam; copy exam (pick kind pre/post).
4. **Exam editor (draft only):**
   - Sections can be added, reordered and removed.
   - Each question has paired TH/EN fields, a type select that switches the key editor, options with add/remove (2–6) and an optional picture per option, points, guide (written), explanations, a picture upload or link, and a YouTube link with a live preview.
   - "Save" sends the whole exam. Unsaved changes show a warning on leaving.
   - "Preview" renders the paper with exam.js's renderer, reached through `Exam.renderPaper(paper, root)` (add this export to exam.js).
5. **Open exam:** the editor turns read-only, except keys and points, which save through `saveKeys` with a confirm that says scores will be recalculated.
6. **Settings tab:** minutes, close time, pass rule (type + value), show score, show answers (the `answers_locked` error is shown plainly), shuffles. Open/close buttons with confirm.
7. **Staff tab (admin):** list plus add/remove proctor and their courses.

- [ ] **Step 1:** e2e:
  - `owner signs in with the mailed code (read from g.mails)`.
  - `creates course → exam → 2 sections → 6 question types with picture upload and YouTube link → save → reload shows all`.
  - `open exam blocks structure edits and allows key change with recalculation notice`.
  - `answers_locked message`.
  - `proctor sees only own course`.
  - `copy exam to post`.
  - Layout 1366/390/320 × light/dark.
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expect PASS.
- [ ] **Step 5:** Commit: `"Staff page: sign-in, courses, exam editor"`.

### Task 9: Staff page — candidates tab

**Files:**
- Modify: `js/staff.js`, `js/strings.js`
- Test: `tests/e2e/staff.js`

**Interfaces:** Consumes Task 4 actions.

**What it does:**
- Paste from Excel (tab-separated `name⇥email⇥org`, one per line) with a preview of the rows and reasons rows are skipped.
- A table: name, email, code `••••-1A2B`, sent time, and per exam the state/score.
- Select rows → "send codes" / "send again" (confirm says old codes stop working).
- Per-row actions: grant retake / extra time, with a reason.
- The mail quota left is shown.

- [ ] **Step 1:** e2e:
  - `paste 3 rows (1 bad email) → 2 added, 1 skipped shown`.
  - `send codes → 2 mails; code from mail enters on #exam in a second page`.
  - `resend invalidates old`.
  - `grant extra time shows on the examinee timer after reload`.
- [ ] **Step 2:** Run. Expect FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expect PASS.
- [ ] **Step 5:** Commit: `"Staff page: candidates and invite codes"`.

### Task 10: Owner guide and release A

**Files:**
- Create: `apps-script/exam/README.md`
- Modify: `README.md` (one link), `CLAUDE.md` (Files: exam files; Status: exam system phase), version bump

**The guide (Thai):**
1. Create a Sheet "TransCOM – ระบบสอบ" in the owner's Workspace Drive.
2. Extensions → Apps Script, paste `Code.gs`.
3. Script Properties: `ADMIN_EMAILS` (optional).
4. Run `setup()` and authorise.
5. Deploy → Web App, execute as me, access "Anyone".
6. Copy the URL into `js/config.js` `examApi` and commit, or send it to Claude.
7. Sign in at `/#staff`.
8. A one-page proctor day sheet (before/during/after the exam, what to do if someone is offline: stay on the page; it resumes with the same code).

- [ ] **Step 1:** Run `node tools/bump-version.js` and `node tests/run.js`. Expect all suites pass.
- [ ] **Step 2:** Commit `"Exam system: owner guide, release A"` and push to `claude/sharp-pasteur-aioopb`. Tell the owner, in Thai, the setup steps and ask for the Web App URL and the questions.

## Milestone B — by 10 Dec (ready for the 11 Dec pre-test)

### Task 11: Grading

**Files:**
- Modify: `apps-script/exam/Code.gs` (section `grade`)
- Create: `js/staff-results.js` (grade tab)
- Test: `tests/unit/exam-grade.js`, `tests/e2e/staff.js`

**Interfaces:**
- Actions:
  - `gradeList {examId, qid?}` → `{questions:[{id, type, textTh, points, guide, keyShort}], items:[{attemptId, label, answer, auto, manual}]}`. `label` is "ผู้สอบ 1…n" (blind) unless `{showNames:true}`.
  - `grade {attemptId, qid, points, note}`: 0 ≤ points ≤ max. Recomputes total/result. Allowed for `written`, and for `short` as an override.
- UI: one question at a time, all answers listed, points input and note, "show names" switch (off by default), progress "ตรวจแล้ว x/y".

- [ ] **Step 1:** Tests:
  - `blind labels hide names`.
  - `grade out of range → "bad_points"`.
  - `grading the last written item turns pending into pass/fail`.
  - `short override recorded and shown`.
  - e2e: `grade a written answer and see the result in candidates tab`.
- [ ] **Step 2–4:** Run (expect FAIL) → implement → run (expect PASS).
- [ ] **Step 5:** Commit `"Grading"`.

### Task 12: Reports and CSV (basic)

**Files:**
- Modify: `apps-script/exam/Code.gs` (section `report`), `js/staff-results.js`
- Test: `tests/unit/exam-report.js`, `tests/e2e/staff.js`

**Interfaces:**
- Action `report {examId}` → `{counts:{invited, started, submitted}, stats:{mean, median, max, min, passRate}, sections:[{id, titleTh, mean, max}], items:[{qid, order, type, correctRate, topWrong?:{optId, count}, meanAnswer?}], people:[{candidateId, name, org, total, max, percent, result, startedAt, submittedAt, leaves, attempts}]}`.
  - Latest attempt per person.
  - `pending` attempts are counted in `submitted` but left out of `passRate` (shown as "รอตรวจ n").
- UI:
  - Summary numbers, section table, items sorted by correct rate (lowest first), and people table.
  - A per-person printable result (`@media print`, A4, TH Sarabun New) with answers per question.
  - "ดาวน์โหลด CSV" for people and for items, built in the browser: UTF-8 with BOM, `\r\n` line ends, cells quoted, Thai-safe, file name `<exam title>-<yyyy-mm-dd>.csv`.
- Plan decision: CSV is made in the browser from `report` (no `exportCsv` action), so nothing extra is sent to Apps Script.

- [ ] **Step 1:** Tests:
  - `stats on a fixed set of 5 attempts (exact mean/median/passRate)`.
  - `retake uses the latest attempt`.
  - `items correctRate and topWrong`.
  - e2e: `CSV download starts with BOM and has the header + one row per person`.
  - e2e: `print view hides the app chrome`.
- [ ] **Step 2–4:** Run (expect FAIL) → implement → run (expect PASS).
- [ ] **Step 5:** Bump version, run every suite, commit `"Reports and CSV, release B"`, push, and tell the owner.

## Milestone C — by 15 Dec (post-test day)

### Task 13: Pre/post comparison

**Files:** Code.gs `report` (action `courseReport {courseId}`), `js/staff-results.js` (course page section) · Test: `tests/unit/exam-report.js`

**Interfaces:** `courseReport` → `{pre:{examId}, post:{examId}, people:[{name, prePct, postPct, gainPct, postResult}], meanGainPct, both:n}`. Gain is counted only for people with both exams. With only a post exam, `pre` is null and gains are omitted.

- [ ] **Steps:**
  - Write the test: `gain in percent with different max scores`; `only post`.
  - Run it and expect FAIL.
  - Implement.
  - Run it and expect PASS.
  - Commit `"Pre/post comparison"`.

### Task 14: Import questions from Excel paste

**Files:** Code.gs `later` (reuses `saveExam` validation), `js/staff.js`, `apps-script/exam/questions-template.csv` · Test: `tests/unit/exam-author.js`, `tests/e2e/staff.js`

**Template columns:** `section, type, question_th, question_en, A_th, A_en … F_th, F_en, answer, points, guide, image_url, video_url`.
- `answer`: letters (`A`, or `A,C` for multi), `true`/`false`, `7.5±0.5` for number, `a|b|c` for short; blank for written.

**Behaviour:** paste (tab-separated) → client parses into the `saveExam` shape → preview with errors per row → append to the draft exam.

- [ ] **Steps:**
  - Write the tests: `every type parses`, `row errors listed with row numbers`, `import into open exam refused`.
  - Run them and expect FAIL.
  - Implement.
  - Run them and expect PASS.
  - Commit `"Import questions from Excel"`.

### Task 15: Shared code (backup plan ก.)

**Files:** Code.gs `later`, `js/exam.js`, `js/staff.js` · Test: `tests/unit/exam-take.js`, `tests/e2e/exam.js`

**Interfaces:**
- `examSettings` gains `sharedOn`; turning it on returns the shared code once.
- `enterShared {code, name, email}` → creates a candidate (`source:"shared"`, `confirmed:false`) and returns their own personal code. The examinee page shows it: "จดรหัสนี้ไว้เพื่อกลับเข้ามา".
- A second `enterShared` with the same email for the same course returns `exists` and does not start a new attempt.
- `confirmCandidate {id, mergeInto?}`.

- [ ] **Steps:**
  - Write the tests: `self-register and start`, `same email refused`, `merge moves attempts`.
  - Run them and expect FAIL.
  - Implement.
  - Run them and expect PASS.
  - Commit.

### Task 16: Live view and full statistics

**Files:** Code.gs (`live {examId}` → `[{candidateId, name, state, answered, total, remainingMs, leaves}]`), `js/staff-results.js` · Test: e2e

**UI:**
- Live tab refreshes every 15 s while visible, with a pause when the tab is hidden.
- Score histogram in 10 % bins, drawn as plain CSS bars with text labels so it reads without colour.
- Item chart.

- [ ] **Steps:**
  - Write the tests: `live shows in-progress with answered count`, `histogram bins exact`.
  - Run them and expect FAIL.
  - Implement.
  - Run them and expect PASS.
  - Commit.

### Task 17: Retention purge

**Files:** Code.gs `later` (`purgeDue()` daily trigger made by `setup()`) · Test: `tests/unit/exam-core.js`

**Behaviour:**
- For courses past `deleteAfter`: blank name, email and org in Candidates; blank written/short answers in Attempts; keep scores.
- Set the course state to `archived` and log it.
- The course settings show `deleteAfter` (editable).

- [ ] **Steps:**
  - Write the test: `purge after date clears personal fields and keeps stats; before date nothing changes`.
  - Run it and expect FAIL.
  - Implement.
  - Run it and expect PASS.
  - Bump version and run all suites.
  - Commit `"Exam system release C"`, push, and report to the owner.
