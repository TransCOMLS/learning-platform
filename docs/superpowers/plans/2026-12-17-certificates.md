# Certificates + examinee dashboard — implementation plan

> For agentic workers: executed inline (owner 2026-12-17: "ทำเรื่องใบประกาศกับหน้าจอต่อเลย"). Steps use checkboxes.

**Goal:** Certificates of Achievement issued when official results are announced, downloaded by the examinee as a PDF made in
the browser, checked by number on a public page; plus the examinee dashboard (roadmap items 5, 5ก, 6).

**Spec:** `docs/superpowers/specs/2026-12-15-railway-otp-platform-design.md` §9 and §9ก (owner's decisions 2026-12-17).

## Global constraints
- Plain HTML/CSS/JS, no build. Third-party code only self-hosted: `js/vendor/pdf-lib.min.js` (pdf-lib 1.17.1, MIT, licence beside it,
  copied from the main site's `js/vendor/`) and `js/qr.js` (the main site's own QR encoder, same owner). Loaded on demand only.
- The certificate template PDF never enters the repo (real signatures): uploaded per course, kept in a private Drive folder.
- Text on the certificate is drawn with the browser's canvas and placed as images (Carlito for Latin, Sarabun Bold for Thai),
  so no font-shaping library is needed (pdf-lib cannot shape Thai, and fontkit would be a second library).
  Carlito: SIL OFL, self-hosted woff2 converted losslessly (never subset), licence in `css/fonts/Carlito-OFL.txt`.
- Layout values from the spec: colour rgb(35,86,157); name centred, 60 pt, shrunk to ≤ 700 pt wide, baseline y = 290;
  exam line Carlito Regular 14.5 pt at y = 235.5; QR 64 pt at x = W−94, y = 42 + "Scan to verify" 7 pt; footer line 8 pt at y = 28
  "Certificate No. … · Issued … · Valid until …" (no expiry → no "Valid until").
- Code: 12 characters from `ALPHABET_`, shown `XXXX-XXXX-XXXX`; input box uses `Check.code(raw, 12, caret)`.
- Every new string in `js/strings.js` and `js/strings-en.js`; new JS/CSS in `sw.js` VERSIONED; `node tools/bump-version.js` per release.
- Names in tests and samples are fictional.

## Data (Code.gs `SHEETS`)
- Courses + `certYears` ('' = not set → treated as no expiry; 0 = no expiry; 1–10), `certTemplate` (Drive file id).
- Exams + `certMode` (none | whole | parts), `officialAt` (ms).
- New sheet `Certificates`: code, courseId, examId, candidateId, email, name, courseTh, courseEn, organiser, startDate, endDate,
  examTh, examEn, parts (JSON [{th, en}]), issuedAt, expiresAt ('' = none), state (valid | revoked), revokedAt, reason, nameRemoved.
  Never cleared by the course purge.

## Tasks
1. **Settings + template** (unit `tests/unit/exam-certs.js`): `examSettings {certMode}` (parts only with 2+ sections each having a
   section rule → else `bad_cert_mode`); `saveCourse {certYears}`; `certTemplate {courseId, base64}` (needManage_, PDF magic
   `%PDF`, ≤ 10 MB → `too_big`, private folder `CERT_FOLDER_ID`, old file trashed) and `certTemplate {courseId, remove:true}`;
   courseObj_ gives `certYears`, `hasTemplate`; examObj_ gives `certMode`, `officialAt`.
2. **Announce + issue + sync**: `announce {examId, go}` (needManage_). Refused while any submitted attempt waits for marking
   (`not_graded`) or certMode ≠ none without a template (`no_template`). Without `go`: summary {pass, fail, none, issue, revoke,
   replace}. With `go`: sets `officialAt` (first time), issues / revokes / replaces so the sheet matches the results (one cert per
   person + exam; parts mode lists passed part names; replace = revoke old + new code), plain-text mail to each examinee the first
   time (pass / fail, "sign in to download"), `MAIL_GAP_MS_` between mails. Same action later re-syncs after regrading.
   `exam` / `report` give `officialAt` and `certSync` (pending changes count) so the page can show the re-sync banner.
   `revokeCert {code, reason}` (needManage_), `removeCertName {code}` (admin), `certList {courseId}` (need_).
3. **Public check**: `verifyCert {code}` (no sign-in; 300 misses an hour overall → `busy`) → state valid | expired | revoked,
   name (unless removed), course, organiser, dates, exam, parts, issuedAt, expiresAt, revokedAt. Page `#verify` (js/verify.js,
   approved mockup), `?verify=CODE` opens it filled in; menu item under การสอบ.
4. **Download**: `myCerts` (user) → certs of the session email; `certData {code}` (user, owner, valid, not expired) → cert fields +
   template base64. `js/certificate.js` `Certificate.pdf(data) → Uint8Array` (pdf-lib, qr.js, canvas text) + download button.
5. **Examinee dashboard** (§9ก): `myDash` (user) → {courses with exams + states, results, certs}; exam.js lobby for a signed-in
   examinee becomes the dashboard (overview · my exams · results · my certificates · account links); code-only entry unchanged.
6. **Retention + texts**: purgeAccounts_ keeps an account with a valid unexpired (or no-expiry) certificate; a course's template is
   trashed only after the course is purged and its last certificate expired; privacy page (TH/EN) + README + CLAUDE.md.
7. **Staff screens**: course page certificate card (years, template upload / replace / remove, certificate list with search,
   revoke, remove name); exam settings `certMode`; report tab "announce official results" (summary → confirm → go) and the
   re-sync banner.

## Review focus
- A cert must never be issued for a pending (unmarked) result, nor twice for one person + exam.
- `certData` must refuse another person's code, a revoked one and an expired one.
- verifyCert must not show email, org or score.
- Changing `certYears` later must not move expiry dates of certs already issued.
- Purge must not delete the account or template that a still-valid certificate needs.
