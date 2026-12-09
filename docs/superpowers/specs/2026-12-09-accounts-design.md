# One sign-in for staff and examinees — design

Owner 2026-12-09. Release 2 of 2. Release 1 (the grouped menu) shipped first. This release ships between the pre-test
(11 Dec) and the post-test (15 Dec), so the 11 Dec exam runs on today's invite codes, untouched.

## Intent (owner's words, summarised)
- "ให้ส่งเมลไปหาใครก็ได้ จะได้ไม่ต้องให้เข้าแทนกัน": anyone can get a code by email and sign themselves up. Nobody has to
  sign in on someone else's behalf.
- "หมวดการสอบ ให้มีหน้าต่างการเข้าระบบแบบปกติ (User/Pass) ค่อย Redirect ไปตามหมวดหมู่ของ User ที่ Admin เลือกไว้ให้":
  one ordinary sign-in page. After sign-in the person lands where their category sends them.
- "ได้ทั้งทีมงานและผู้เข้าสอบ จะได้ไม่ต้องใช้โควต้าขอเมล": examinees use it too. Once they have a password, they need no more
  emails.
- "สำหรับผู้ได้โค้ดลงทะเบียนครั้งแรกไปแล้ว ต้องให้เขากรอกข้อมูลและตั้งรหัสผ่านให้เสร็จสิ้นก่อนจะดำเนินการอย่างอื่นต่อไปได้":
  the first time someone comes in with an invite code, they must fill in their details and set a password before anything
  else.

## Goals
1. A sign-in page `#login` (email + password) in the Exams menu group, used by everyone.
2. After sign-in, send each person to the page for their category:

   | Category | Comes from | Lands on |
   |---|---|---|
   | admin | Staff sheet role `admin`, script owner, `ADMIN_EMAILS` | `#staff` (everything) |
   | proctor | Staff sheet role `proctor` | `#staff` (their courses) |
   | examinee | their email is a candidate in at least one course | `#exam` lobby: exams of all their courses |
   | pending | signed up themselves; none of the above | a "waiting for approval" page |

   Someone who is both staff and an examinee lands on `#staff`, with a link to their exams.
3. **First visit with an invite code:**
   - The code works as today.
   - If that email has no password yet, a required step comes before the lobby. It asks for name (prefilled), organisation
     (prefilled), password and the password again.
   - Saving creates the account and signs the person in.
   - The same applies to people who came in through a shared code or the registration link: they gave an email too.
4. **Self sign-up for anyone:**
   - On `#login`, "ยังไม่มีบัญชี / ลืมรหัสผ่าน" opens: email → 6-digit code by email → name, organisation, password.
   - The account starts as **pending**. A pending account sees no course, exam or candidate data.
   - Admin chooses the category on the staff page: make proctor (with courses), make admin, or remove. To make someone an
     examinee, admin adds their email to a course, as today.
5. **Fewer emails:**
   - Only these send email: a self-sign-up code, a forgotten-password code, invites.
   - Sign-up and forgotten-password codes for emails the system does not know have a **daily cap of 30**. Per email, the
     current limits stay: 1 a minute and 5 an hour.
   - Codes to known emails (staff, candidates) do not count toward the cap, so exam days are never blocked.

## Non-goals
- Lesson, vocab and placement learners stay without accounts. Their progress stays in the browser.
- No Google sign-in.
- No phone numbers.

## Anti-goals (fail even if it "works")
- The 15 Dec post-test is blocked for someone who forgot their password. Their invite code must still let them in,
  followed by the required password step.
- An exam in progress is interrupted by the required step. If an attempt is running, the person goes straight back to it,
  and the step comes after they submit.
- A stranger reaches course, exam or candidate data by signing up.
- A message says whether an email exists. Sign-in errors stay one generic message; sign-up always says "code sent".

## Approaches
1. **Extend the staff sign-in we already have (chosen).**
   - `_passwords` and `_sessions` already hold hashed passwords and sessions per email, with lockout
     (5 misses / 15 min → `password_locked`).
   - The category is worked out from the Staff sheet and Candidates at sign-in, not stored twice.
   - A new sheet `Accounts` (email, name, org, createdAt, source `self|code`, approvedAt) holds what self sign-up and the
     first-visit step collect.
   - Smallest change, one set of rules.
2. A separate examinee account system. It would duplicate password, session and lockout code. Rejected.
3. Google sign-in. Not every examinee has a Google account, and it needs OAuth set-up. Rejected.

## How the examinee actions change
- Today `enter`, `start`, `save`, `submit` and `result` take `code` and resolve a candidate (`byCode_`).
- They will accept either `code` (unchanged) or `token` + `candidateId`. The server checks that the candidate's email is the
  session's email.
- `enter` with a token returns every course the email is a candidate in.
- Invite codes keep working everywhere as a fallback.

## Privacy and retention
- Accounts hold email, name, organisation and a password hash. No phone.
- When `purgeDue` clears a course, it also deletes accounts (and their password rows) that are no longer staff, belong to
  no live course and are not pending under 90 days old. The candidate data rules stay as they are today.
- The privacy page text gains one paragraph on exam accounts (Thai + English).

## Owner steps after the code is ready
1. Paste the new Code.gs.
2. Run `setup()` once. It adds the `Accounts` sheet.
3. Deploy a new version.
4. No Script Property changes.

## Left to the builder
- Exact screens and wording (Thai + English strings).
- Where the "waiting for approval" note lives.
- Session length for examinees (default: same 12 h as staff).
- How the staff page lists pending accounts: a tab in "ผู้คุมสอบและผู้ดูแลระบบ" with a count.
- Tests: unit (Code.gs on the mock) and e2e for sign-in redirects, the first-visit step, self sign-up, the cap, pending
  isolation, code fallback and in-progress resume.
