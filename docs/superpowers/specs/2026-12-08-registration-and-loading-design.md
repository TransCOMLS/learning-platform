# Pre-registration, waiting page and loading pop-ups — design

Date: 2026-12-08 (พ.ศ. 2569). Owner's requests the same day. Builds on the exam system
(`docs/superpowers/specs/2026-12-08-exam-system-design.md`).

## Why
- Examinees should fill in name / email / organisation **once**, before the day if they like, so exam day is only
  "type your code, start".
- After registering (ahead or on the day) they land on a **waiting page**: "ลงทะเบียนเสร็จสิ้น", the course's exams,
  and any exam not open yet says "รอเปิดระบบสอบ".
- Each person's code is theirs to reuse (it belongs to their email): re-entering the system or registering again
  must not create a second person.
- Loading must be visible and calm: one pop-up with spinner / ✓ / ✗ like the main site, and submitting an exam must
  say "do not close this window until the system says your answers are uploaded". Animations overall smoother.

## Goals / non-goals / anti-goals
- Goals: course registration link; code shown on screen + emailed; waiting page; re-registration with the same email
  handled by option ก (below); loading pop-up on the exam, staff and registration pages; guarded submit; smoother motion.
- Non-goals: entering with code + email together (the code alone stays the key, as now); SMS; registration for
  learning content (lessons/vocab need no account).
- Anti-goals: a second row for the same email in a course; a pop-up that flashes on fast loads; losing answers when
  the submit fails; motion for people who ask the device for reduced motion.

## Approaches
1. **Course registration link + the existing lobby as the waiting page (chosen).** A course gets a public
   registration code (link `?reg=XXXX-XXXX#exam`); registering makes a normal Candidates row and personal code, then
   shows the same lobby `enter` already returns, now listing draft exams as "รอเปิดระบบสอบ". Reuses every rule that
   already works on the day (codes, merge, purge).
2. Reuse each exam's shared code for registration. Rejected: a shared code only works while that exam is open, and
   registration has to work days before.
3. A separate Google Form feeding the sheet. Rejected: a second place to keep in step, no code on screen, no lobby.

Re-registration (owner chose **ก**, 2026-12-08): an email already in the course gets "อีเมลนี้ลงทะเบียนแล้ว" +
"enter your code", and a button "ส่งโค้ดใหม่ไปที่อีเมลนี้" (new code by email only, the old one stops working;
never while that person is mid-exam; limited per email and per hour). This **reverses fix #4** of the minor fixes
(the shared-code form will also say "already registered" instead of silently adding a second row). Accepted cost:
someone holding the link can learn that an email is on the list.

## Design
### Backend (`apps-script/exam/Code.gs`)
- Courses gain `regCode` (stored as text: the link is meant to be posted, staff can copy it again any time),
  `regOn` (bool), `regUntil` (ms, optional). `setup()` adds the columns to an existing sheet.
- Staff action `regSettings {courseId, on, until, renew}`: turns registration on/off, sets/clears the closing time,
  `renew` makes a new code (old link stops). Logged.
- Public `regInfo {reg}` → course name + dates + whether open (`reg_closed` / `bad_code` otherwise; same throttle
  as codes).
- Public `register {reg, name, email, org}`:
  - new email → Candidates row (`source:"reg"`, `confirmed:false`), new code, invite email sent (failure does not
    stop registration — code is on screen), returns `{code}`;
  - email already in the course → `{exists:true}` (no new row);
  - limits: 300 registrations/hour overall (as enterShared).
- Public `resendCode {reg | code(shared), email}`: only for an email already in that course; new code by email
  (refused `in_exam` if mid-attempt); at most 3 per email per hour and 60 overall (`busy`). Always returns ok after
  sending — never returns the code.
- `enterShared` with an email already in the course → `{exists:true}` like `register` (fix #4 reversed; the
  "same email" chip and merge stay for rows made before this change).
- `enter` also lists **draft** exams of the course, as `{state:"waiting", canStart:false}` with title only
  (no intro, minutes or questions). `start` on one still fails `not_open`.
- Purge already clears personal columns; `regCode` is cleared when a course is archived.

### Examinee page (`js/exam.js`)
- `?reg=` opens the registration form: course name, name, email, organisation (optional), privacy note + link,
  "ลงทะเบียน". On success: the code in big type + "copy" + "we also emailed it", then the lobby.
- `exists` → "อีเมลนี้ลงทะเบียนแล้ว — ใส่โค้ดของคุณเพื่อเข้าระบบ" with the code box and "ส่งโค้ดใหม่ไปที่อีเมลนี้".
- Lobby (waiting page): heading "ลงทะเบียนเสร็จสิ้น" + name; each exam card: open → "เริ่มทำข้อสอบ"; waiting →
  chip "รอเปิดระบบสอบ" and its button says, when pressed, "ระบบสอบยังไม่เปิด จะเปิดเมื่อถึงเวลาสอบ";
  closed / done as now. While any exam is waiting, the lobby checks again every 60 s (paused when the tab is hidden)
  and has "ตรวจสอบอีกครั้ง". The code box on the entry page also gets "ลืมโค้ด? ส่งโค้ดใหม่" (email + course link needed:
  only offered when the page was opened from a `?reg=` or shared-code link).

### Staff page (`js/staff.js`)
- Course page card "ลงทะเบียนล่วงหน้า": on/off switch, closing date-time, the link with copy, "สร้างลิงก์ใหม่"
  (confirm: the old link stops). People tab shows source chip "ลงทะเบียนเอง" and the "รอยืนยัน" state as for walk-ins.

### Loading pop-up (`App.busy`, in `js/app.js` + `<dialog id="busy-dialog">` in `index.html`)
Same shape as the main site:
- `open({title, text, guard, delay})`, `step(text)`, `done({title, text})` (green circle pops, tick draws, closes
  itself after ~1.8 s), `fail({title, text})` (red circle + cross + "ตกลง"), `close()`.
- `delay` (default 0.7 s for loads): the pop-up appears only if the work is still running then, so fast loads never
  flash; `done` on a pop-up that never appeared does nothing visible.
- `guard:true`: Escape ignored and leaving the page asks first (`beforeunload`).
- Used for: exam page loads (enter, start, result), registration, staff page loads (`load()` / view switches) and
  staff saves that take long (send codes, save exam, report).
- **Exam submit**: shown at once (no delay), guarded: "กำลังอัปโหลดคำตอบ… อย่าปิดหน้าต่างนี้จนกว่าระบบจะแจ้งว่า
  อัปโหลดคำตอบสำเร็จ"; success ✓ "อัปโหลดคำตอบสำเร็จ" → result page; failure ✗ "ยังส่งไม่สำเร็จ — คำตอบยังอยู่ใน
  เครื่องนี้ กดส่งอีกครั้งได้" (answers stay in the draft, the paper stays open). Time-up auto-submit uses the same
  pop-up.
- Screen readers: step text in a `role=status` live region; focus returns to where it was.

### Smoother motion
- Every `<dialog>` (confirm, image, busy) fades + rises in (0.2 s) and fades out (`.is-closing`, 0.2 s) — app.js
  `openDialog` / `closeDialog`, as on the main site.
- Page switches keep `.panel-enter` but with a softer curve (`cubic-bezier(.2,.7,.2,1)`, 0.32 s); exam lobby /
  question views get the same enter animation when they repaint.
- Buttons, chips and cards: `transition` on colour, background, border and shadow (0.15 s) — never on size or
  position.
- `prefers-reduced-motion: reduce` → all of the above instant (spinner becomes a still ring with a pulsing dot off).

## Constraints (unchanged project rules)
Plain HTML/CSS/JS; all text in `js/strings.js`; colours as tokens in both themes with new pairs in the contrast
test; new files in `sw.js` `VERSIONED`; tap targets ≥ 44 px; 320 px with no sideways scroll; no personal data in
the repo; bump the version; tests for every feature (unit for Code.gs, e2e for pages).

## Left to the builder
Exact wording of new strings (formal but concise Thai), the email text for registration (based on `inviteMail_`),
card layout details, test names.
