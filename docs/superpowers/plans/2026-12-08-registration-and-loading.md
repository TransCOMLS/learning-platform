# Pre-registration, waiting page and loading pop-ups — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (owner's chosen method: inline). Steps use checkbox (`- [ ]`) syntax.

**Goal:** Examinees register once per course (ahead or on the day), land on a waiting page, reuse their personal code;
every slow load shows a spinner / ✓ / ✗ pop-up, and submitting an exam is guarded until the answers are uploaded.

**Architecture:** New Code.gs actions (`regSettings`, `regInfo`, `register`, `resendCode`) on new Courses columns; the
existing `enter` lobby becomes the waiting page (draft exams listed as `waiting`). `App.busy` + `openDialog`/`closeDialog`
in app.js with one `<dialog id="busy-dialog">` in index.html, used by exam.js and staff.js.

**Tech Stack:** Apps Script (tested with `tests/lib/gas.js` mock), vanilla JS/CSS, Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-08-registration-and-loading-design.md`

## Global Constraints
- Plain HTML/CSS/JS; every on-screen text in `js/strings.js` (tests forbid literal UI text).
- Colours only as tokens in both themes; new text/background pairs go in `tests/unit/contrast.js`.
- Tap targets ≥ 44 px; 320 px with no sideways scroll; both themes.
- `prefers-reduced-motion: reduce` → no animation (instant).
- No personal data or keys in the repo. Thai copy formal but concise.
- Release: `node tools/bump-version.js`; full `node tests/run.js` green before push.

## Review Focus
1. Registering twice at the same moment with the same email (two tabs) → one row only (insert under the lock, re-check inside it).
2. `resendCode` for an email not in the course → same "sent" answer as for a listed one, nothing mailed (no new leak beyond `register`'s).
3. Pop-up delay: work that ends before 0.7 s never shows the dialog, and `done()`/`fail()` after a never-shown open still shows ✗ for failures.
4. Submit fails (offline) → ✗ with retry text, paper still open, `beforeunload` guard removed after the pop-up closes.
5. Registration closed (`regOn` false or past `regUntil`) → form not shown, clear message; an old link after "new link" → `bad_code`.

---

### Task 1: Backend — registration, resend, waiting exams
**Files:** Modify `apps-script/exam/Code.gs` (SHEETS.Courses, `courseObj_`/courses output, new section after `enterShared`, `enter`,
purge). Create `tests/unit/exam-register.js`. Modify `tests/unit/exam-minors.js` check 4, `tests/unit/exam-take.js` same-email check.

**Interfaces — Produces:**
- Courses columns `regCode` (8-char code as text), `regOn`, `regUntil` (ms or ""). `courses`/`saveCourse` output adds `reg: {on, until, code}` (code pretty `XXXX-XXXX` or "").
- `regSettings {courseId, on?, until? (ms|null), renew?}` staff (need_ course) → `{reg}`; first `on:true` with no code makes one; `renew` makes a new one. Log `regSettings`.
- `regInfo {reg}` public → `{course:{nameTh,nameEn,startDate,endDate}, open:bool}`; unknown → `bad_code` (via the wrong-code throttle).
- `register {reg, name, email, org}` → `{code, exists:false}` new row `source:"reg"`, `confirmed:false`, invite mail sent (mail failure ignored); same email in course → `{exists:true}`; closed → `reg_closed`; bad name/email as enterShared.
- `resendCode {reg | shared, email}` → `{sent:true}` always for a valid link; mails a new code only if the email is in that course and not mid-exam (`in_exam` error then); 3/email/hour → `busy`; 60/hour overall → `busy`.
- `enterShared` same email → `{exists:true}` (no row).
- `enter` lists draft exams as `{id, kind, titleTh, titleEn, state:"waiting", canStart:false}`.
- Purge (course archived) clears `regCode`, sets `regOn` false.

- [ ] Step 1: write `tests/unit/exam-register.js` checks: "staff turn registration on and get a link; renew stops the old one",
  "register makes an unconfirmed person and emails the code", "the same email again says exists and adds no row",
  "a listed (invited) email also says exists", "closed or past regUntil → reg_closed", "resend mails a new code and the old one stops",
  "resend for an unknown email answers sent and mails nothing", "resend refused mid-exam (in_exam) and after 3 an hour (busy)",
  "enter lists a draft exam as waiting; start still not_open", "purge clears the registration code", "two registrations of one email → one row".
  Update minors check 4 → expects `{exists:true}` and 1 row; exam-take same-email check likewise.
- [ ] Step 2: `node tests/run.js exam-register` → FAIL (unknown_action).
- [ ] Step 3: implement.
- [ ] Step 4: `node tests/run.js unit` → all PASS.
- [ ] Step 5: commit `feat(exam): course registration link, resend code, waiting exams`.

### Task 2: `App.busy` pop-up and smoother motion
**Files:** Modify `index.html` (busy dialog markup like the main site, inside `<body>` after `#confirm-dialog`), `js/app.js`,
`css/style.css`, `js/strings.js`. Test: `tests/e2e/shell.js`.

**Interfaces — Produces:** `App.busy = {open({title, text, guard, delay}), step(text), done({title, text}) → Promise (resolves after the auto close ~1.8 s, or at once if never shown), fail({title, text}) → Promise (resolves on OK), close(), isOpen()}`;
`App.openDialog(dlg)`, `App.closeDialog(dlg, after)` (`.is-closing` 0.2 s; reduced motion instant). `App.busy.wrap(promise, {title, delay})` → same promise; shows the pop-up after `delay` (default 700 ms), closes on resolve, `fail`s with `App.busy.errText(err)` on reject.
Strings: `busy.loading`, `busy.done`, `busy.failed`, `busy.ok`, `busy.dontClose`, `busy.uploading`, `busy.uploaded`, `busy.uploadFailed`, `busy.uploadFailedText`.
CSS: `.busy-*` from the main site (spinner 0.9 s, pop .35 s, draw .45 s), dialog `modal-in`/`modal-out` + backdrop fades, `.panel-enter` 0.32 s `cubic-bezier(.2,.7,.2,1)`, colour transitions 0.15 s on `.btn, .chip, .card`.

- [ ] Step 1: e2e checks: "busy: a fast load never shows the pop-up", "busy: slow load shows spinner, done shows the tick then closes",
  "busy: fail shows the cross and an OK button", "busy guard: Escape does nothing and leaving asks first", "dialogs fade out (is-closing) and reduced motion closes at once".
- [ ] Step 2: run `ONLY="busy|dialogs fade" node tests/run.js shell` → FAIL.
- [ ] Step 3: implement; confirm dialog uses openDialog/closeDialog.
- [ ] Step 4: `node tests/run.js shell` and `node tests/run.js unit` → PASS.
- [ ] Step 5: commit `feat: loading pop-up (spinner, tick, cross) and smoother dialogs and pages`.

### Task 3: Examinee page — register, waiting page, pop-ups, guarded submit
**Files:** Modify `js/exam.js`, `js/strings.js`, `css/style.css`. Test `tests/e2e/exam.js`.
**Consumes:** Task 1 actions, Task 2 `App.busy`.
- `?reg=CODE#exam` → `regView()`: `regInfo` then form (`#reg-name`, `#reg-email`, `#reg-org`, privacy link, `#reg-submit`); closed → `exam.reg.closed`.
  Success → `codeShown` card (`#reg-code`, copy button, "also emailed") + lobby below; `exists` → `existsView` (code box + `#resend-code`).
- Lobby heading `exam.registered` ("ลงทะเบียนเสร็จสิ้น") + name; waiting exam → chip `exam.waitingChip` ("รอเปิดระบบสอบ") and button `exam.waitingBtn`
  that shows `exam.waitingText` in a notice; while any waiting: refresh `enter` every 60 s (not while `document.hidden`) + `#exam-recheck`.
- Code page: `#forgot-code` only when opened from `?reg=` or a shared code; asks email → `resendCode`.
- Loads (`enter`, `start`, `result`, `regInfo`, `register`) via `App.busy.wrap`; submit: `App.busy.open({title: busy.uploading, text: busy.dontClose, guard:true, delay:0})` → `done({title: busy.uploaded})` → result; failure → `fail({title: busy.uploadFailed, text: busy.uploadFailedText})`, paper kept. Auto-submit the same.
- [ ] Step 1: e2e checks: "register ahead: code shown, waiting page says registered and the exam waits", "pressing a waiting exam says the system is not open yet",
  "the waiting page notices the exam opening", "registering again with the same email asks for the code; resend sends a new one",
  "registration closed shows a message", "submit shows the do-not-close pop-up, then the tick", "submit offline shows the cross and keeps the paper".
- [ ] Step 2: run them → FAIL. Step 3: implement. Step 4: `node tests/run.js exam` → PASS (existing checks updated where the inline loading note became the pop-up).
- [ ] Step 5: commit `feat(exam): registration page, waiting page, upload pop-up`.

### Task 4: Staff page — registration card, pop-ups
**Files:** Modify `js/staff.js`, `js/strings.js`. Test `tests/e2e/staff.js`.
- Course page card `#reg-card`: switch `#reg-on`, closing date-time `#reg-until`, link (`SITE?reg=CODE#exam`) + copy `#reg-copy`, `#reg-renew` (App.confirm danger).
- People tab chip `staff.cand.fromReg` for `source:"reg"`.
- `load()` of views and long saves (sendCodes, saveExam, report) via `App.busy.wrap`.
- [ ] Step 1: e2e: "course page: registration on gives a link; new link asks first", "people tab marks self-registered people".
- [ ] Step 2 FAIL → Step 3 implement → Step 4 `node tests/run.js staff` PASS → Step 5 commit `feat(staff): registration card`.

### Task 5: Docs, version, full run
- README (Thai owner guide): registration link, waiting page, resend; CLAUDE.md exam bullet. `node tools/bump-version.js`. Full `node tests/run.js` → all PASS. Commit + push.
