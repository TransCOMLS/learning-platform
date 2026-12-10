# Faster sign-in and clear button feedback — plan for next week

Owner 2026-12-10: sign-in (and other parts) feel a little slow, and pressing Sign in and many other buttons gives no
feedback, so people cannot tell whether the press worked. Do this next week, after the weekly usage quota resets, together
with the children's content (`2026-12-09-wider-beginner-plan.md`). Nothing is built yet.

## What the code does now (read 2026-12-10)
- Buttons: login.js `busy()` only sets `disabled` + `aria-busy`; css/style.css has no `[aria-busy]` style, so the button
  looks the same while waiting. staff.js / exam.js buttons vary. `App.busy` (pop-up) shows only after 700 ms and only where used.
- Server (apps-script/exam/Code.gs): every signed-in call reads the whole `_sessions` sheet to check the token (no cache);
  `newSession_` also scans every row to drop old ones; a password check runs 1000 HMAC rounds (`PW_ROUNDS_`); writes take the
  script lock (`LockService`, waits up to 30 s). Apps Script itself adds roughly 0.5–2 s per call (not measured on the owner's
  deployment).
- After sign-in the page calls `whoami` again before landing — one extra round trip.

## Part 1 — feedback on every button (no server change)
- One shared helper (app.js, e.g. `App.pressBusy(btn, promise)`): on press, at once — the button shows a small spinner and
  its label changes to a "working" word (strings `busy.*`, both languages), stays its own width, `disabled` + `aria-busy`;
  restored on success/failure; a second press is ignored. Screen readers hear the change (`aria-live` polite status).
- Short press effect on all buttons (`:active` scale/colour, off under reduced motion) so a tap always shows.
- Use the helper on every button that calls the server: login.js (sign in, send code, verify, set up account, profile),
  staff.js (save course / exam / settings, invite, add people, grade, export …), exam.js (enter code, start, submit is
  already guarded), exam lobby re-check.
- Errors keep the current messages; a call over ~8 s shows "still working, please wait" under the button.
- Tests: e2e — every server button shows the busy state while a mocked call is pending, cannot be pressed twice, comes
  back after success and after an error; contrast of the spinner in both themes.

## Part 2 — faster sign-in and calls (needs a Code.gs redeploy by the owner)
Measure first: add a timing line per action (server: `ms` in each response when a debug flag is on, or a `Timing` sheet for
calls over 2 s) and a small page-side timer in tests, then change only what the numbers show. Candidates:
1. Cache checked sessions in `CacheService` (`sess:<hash>` → email, 10 min; dropped by logout / `dropSessions_`) — as the main
   site does — so most calls skip reading `_sessions`.
2. Cache staff roles (`role:<email>`, 5 min; cleared when an admin changes roles).
3. `login` returns what `whoami` returns, so the page lands without a second call.
4. Clean old sessions in the daily `purgeDue` trigger instead of on every sign-in.
5. Look at `PW_ROUNDS_`: keep it safe; only lower it if measurements show it is a large part of the time (old hashes keep
   working because the round count is stored in each hash).
6. Read-only calls avoid the script lock.
7. Page: show the last known account / course list at once and refresh in the background (like the main site's
   `tr_account`), where that does not risk showing stale exam data.
- Tests: unit (cache hit/miss, logout clears it, role change clears it, login → me payload), existing exam/login suites green.
- Owner deploys: paste Code.gs → `setup()` → new version (as before). Page changes work with the old Code.gs too.

## Order
Part 1 first (visible at once, no deploy), then Part 2 measured, then the children's work. Not before an exam day without
the owner's go-ahead.
