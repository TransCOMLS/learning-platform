# Exam backend on Railway (Node + PostgreSQL) — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The exam system's backend (`apps-script/exam/Code.gs`) runs on Railway with its data in PostgreSQL. The page only changes
`examApi`. Examinees, staff and existing tokens, passwords and certificate numbers keep working.

**Architecture:** Code.gs is not rewritten. A Node runtime (`server/gas/`) runs **the same Code.gs file** in a `vm` context, with
production stand-ins for the Google services it calls. Today's test stand-in `tests/lib/gas.js` already does this for 187 lines. The
stand-in sheets live in memory, loaded from PostgreSQL at start. Each request runs `doPost` to completion (Code.gs is synchronous). Then
the server writes that request's changes (its journal) to PostgreSQL in one transaction, and only then answers. Requests go through
one at a time (a FIFO queue), which also replaces LockService. Mail goes to an outbox table, and a sender sends it through the Gmail API. Every existing
exam test then checks the production runtime, and a second mode re-checks each test after a save and reload through PostgreSQL.

Why this and not a port to async modules (the 2026-12-15 draft, option ก): it changes no exam behaviour. It keeps one Code.gs for
both backends during the move (rollback = switch `examApi` back). The 31 existing suites prove parity unchanged. A native rewrite stays
possible later, section by section, and is not part of this plan.

**Tech stack:** Node 22 LTS (built-ins: `http`, `vm`, `crypto`, `worker_threads`, `fetch`), one dependency `pg` (in `server/package.json`
only; the site keeps no deps), PostgreSQL 16 (Railway, Singapore), Gmail API + Sheets API + Drive API over HTTPS with one Google OAuth
refresh token.

**Spec:** main site `docs/superpowers/specs/2026-12-18-railway-move-design.md` (owner approved all 8 decisions 2026-12-18), step 1;
earlier LP draft `docs/superpowers/specs/2026-12-15-railway-otp-platform-design.md` §ขั้น 1 (approach ก superseded as above).

## Global Constraints
- Code goes in `server/` of this repo (decision 1). Railway service root dir `server`, start `node index.js`, region Singapore (decision 6).
- API domain `learn-api.prathaitranslation.com` (decision 3); `js/config.js` `examApi` becomes `https://learn-api.prathaitranslation.com/`.
- Same wire format as now: `POST` body `text/plain` JSON `{action, payload, token}` → `{ok, data}` / `{ok:false, error}`; `GET /` = plain text.
- One Code.gs, changed only where Apps Script and Node must differ (`fileUrl_`, `MAINTENANCE`). It stays deployable on Apps Script.
- PostgreSQL holds real tables: schema `exam`, one table per `SHEETS` entry, one `jsonb` column per header plus `pos int primary key`.
  Hidden flag and header order go in `exam._sheets`; Script Properties go in `exam._props`.
- Secrets only in Railway Variables, never in the DB or the repo: `CODE_PEPPER`, `SALT`, `SSO_SECRET_LEARN`, `GOOGLE_CLIENT_SECRET`,
  `GOOGLE_REFRESH_TOKEN`, `DATABASE_URL`. The runtime lays env `EXAM_PROP_<NAME>` over `exam._props` for those property names.
- Mail: Gmail API only (Railway Hobby blocks SMTP). Pace ≥ `MAIL_GAP_MS_` 1500 ms between sends. Daily cap 2000 (Workspace).
- Times and dates: `Asia/Bangkok`. Daily purge at 03:00, nightly export at 02:00 (decision 4).
- Tests never touch live services. `tests/lib/browser.js` blocking stays. PostgreSQL in tests = a throwaway local cluster.
- The repo is public: no personal data, keys, real participant files or certificate templates in commits or fixtures.
- The privacy text (`privacy.e5`) changes only with wording the owner approves (draft in Task 10).

## Review Focus
- **A request fails after `doPost` changed memory** (DB down, constraint error): memory must be reloaded for the touched tables and the
  person gets `{ok:false, error:'server'}`. Never an answer that says saved when the change is not in PostgreSQL. Test in Task 3.
- **Restart during the exam:** a server restart between two `save` calls must lose nothing already answered `ok`. The in-memory cache
  (rate limits, `sess:` speed cache) may reset, and sessions still work from `_sessions`. Test in Task 3 (reload = restart).
- **Large bodies:** a 10 MB certificate template (`CERT_TEMPLATE_MAX_`) arrives as about 13.4 MB of base64 and must be accepted. Above the body
  limit (16 MB) the answer is `{ok:false, error:'too_big'}` JSON with CORS headers, not a dropped connection. Test in Task 4.
- **Gmail refuses or the token expires mid-run:** mail stays in the outbox and is retried. The action that queued it has already
  answered `ok` (as Apps Script did when MailApp succeeded). A permanent refusal (400 `invalid_grant`) is shown in `adminOverview` mail health
  and never loops faster than every 5 min. Test in Task 5.
- **Values Sheets used to change:** on Node a cell keeps the JS value written (the leading `'` from `cell_` is stripped, nothing parsed).
  Rows imported from the live Sheet may hold Sheets-made numbers and booleans. Code.gs already reads both. The import must keep Sheets'
  types (numbers stay numbers) so reads match the Apps Script answers. Parity check in Task 8.

---

### Task 1: Production runtime shared with the tests

**Files:**
- Create: `server/gas/runtime.js`, `server/gas/sheets.js`, `server/gas/services.js`
- Modify: `tests/lib/gas.js` (becomes a thin wrapper), `tests/unit/site.js` or the runner only if they list files
- Test: every existing `tests/unit/exam-*.js` and the 8 exam e2e suites, unchanged

**Interfaces:**
- Produces `createRuntime(opts) → { ctx, doPost(body: string): string, journal: Journal, sheets, props, cache, drive, mails? }` where
  `opts = { code: string, store: MemoryStore, clock: () => ms, owner: string, sheetsParse: boolean, mail: (m) => void,
  fetchSync: (url, o) => {code, text}, fileUrlBase?: string }`.
- Produces `MemoryStore = { sheets: {name → {headers?, rows: any[][], hidden}}, props: {k → string}, files: {id → {name, type, bytes, folder, trashed, shared}}, folders }`
  and `Journal = { ops: Op[], reset(), touched(): Set<string> }`. Ops: `{t:'row', sheet, pos, row}` (row written / added),
  `{t:'del', sheet, pos}`, `{t:'cols', sheet, headers}`, `{t:'hide', sheet}`, `{t:'prop', k, v|null}`, `{t:'file', id, meta, bytes?}`,
  `{t:'mail', m}`. `pos` is the 1-based sheet row.
- `tests/lib/gas.js` `load(opts)` keeps its exact return shape `{g, call, signIn}` and every `g.*` field (`now, tick, mails, lastCode,
  sheet, props, cache, drive, triggers, writes, reads, lock, ctx, fetch`). It builds on `createRuntime` with `sheetsParse: true`.

- [ ] **Step 1:** Move the stand-ins from `tests/lib/gas.js` into `server/gas/` (Sheet and Spreadsheet in `sheets.js`, the rest in `services.js`).
  Each write goes to the store and appends one journal op. `reads`/`writes`/`lock` counters stay as hooks the wrapper fills.
- [ ] **Step 2:** Run `node tests/run.js unit` and `node tests/run.js exam staff login sso-login verify certificate dashboard staff-certs`.
  Expected: the same PASS count as before the move. Record the count in the commit message.
- [ ] **Step 3:** Add `tests/unit/exam-runtime.js`: (a) `setValues` on row 5 of Candidates gives one `row` op with pos 5;
  (b) `deleteRow(3)` gives a `del` op; (c) `sheetsParse:false` keeps `"0812"` as text and strips one leading `'`;
  (d) `sheetsParse:true` turns `"0812"` into 812 (today's behaviour); (e) `MailApp.sendEmail` gives a `mail` op and does not throw.
- [ ] **Step 4:** Run `node tests/run.js exam-runtime`. Expected: all PASS.
- [ ] **Step 5:** Commit `server/gas/*`, `tests/lib/gas.js`, `tests/unit/exam-runtime.js`.

### Task 2: Two small Code.gs changes that both backends need

**Files:**
- Modify: `apps-script/exam/Code.gs`, `js/exam-api.js`, `js/strings.js`, `js/strings-en.js`
- Test: `tests/unit/exam-maintenance.js` (new), `tests/unit/exam-author.js` (upload URL)

**Interfaces:**
- Produces `fileUrl_(id) → string`: Script Property `FILE_URL_BASE` + id when set, else `'https://lh3.googleusercontent.com/d/' + id`.
  `uploadImage` returns `{url: fileUrl_(file.getId())}`.
- Produces Script Property `MAINTENANCE` (`'1'`): `doPost` answers `{ok:false, error:'maintenance'}` for every action except `verifyCert`.
  ExamApi maps the code to string `exam.err.maintenance` ("ระบบกำลังย้ายเซิร์ฟเวอร์ชั่วคราว กรุณาลองใหม่ในอีกสักครู่" / "The exam system is
  moving to a new server. Please try again in a few minutes.").

- [ ] **Step 1:** Tests: with `props.MAINTENANCE='1'`, `call('enter', {code})` → `error === 'maintenance'` and `call('verifyCert', …)` still answers.
  With `FILE_URL_BASE='https://learn-api.prathaitranslation.com/files/'`, `uploadImage` → url starts with that base.
- [ ] **Step 2:** Run them. Expected: FAIL (no maintenance and lh3 url).
- [ ] **Step 3:** Implement. Add the string to both strings files. Unit `strings-en` test must stay green.
- [ ] **Step 4:** Run `node tests/run.js unit`. Expected: all PASS.
- [ ] **Step 5:** Commit. **Send `apps-script/exam/Code.gs` to the owner (SendUserFile): new version, no `setup()` needed.**

### Task 3: PostgreSQL store with load, save and rollback

**Files:**
- Create: `server/package.json` (`"dependencies": {"pg": "^8"}`, `"engines": {"node": ">=22"}`), `server/db/schema.sql`, `server/store-pg.js`,
  `tests/lib/pg.js`
- Modify: `tests/lib/gas.js` (opt-in round trip), `tests/lib/harness.js` (an `afterEach` hook list)
- Test: `tests/unit/exam-pg.js` (new); every exam unit suite with `EXAM_PG=1`

**Interfaces:**
- Produces `openStore(pool) → Promise<MemoryStore>`: reads `exam._sheets`, every sheet table ordered by `pos`, `exam._props`, `exam.files`
  (metadata only; bytes on demand through `readFile(id)`).
- Produces `saveJournal(pool, journal) → Promise<void>`: one transaction. `cols` ops become `CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ADD COLUMN`,
  `row` becomes upsert by pos, `del` becomes delete + `UPDATE … SET pos = pos - 1 WHERE pos > $1`, `prop` becomes upsert/delete, `file` becomes insert/update,
  `mail` becomes insert into `exam.outbox`.
- Produces `reloadTables(pool, store, names: Set<string>) → Promise<void>` (used after a failed save).
- `jsonb` cells: strings, numbers and booleans as JSON; a `Date` as `{"$d": <ms>}` (decoded back to `Date` on load).
- `tests/lib/pg.js`: `startPg() → Promise<{url, stop()}>`. Uses `DATABASE_URL_TEST` when set. Otherwise runs `initdb` + `pg_ctl` from
  `/usr/lib/postgresql/16/bin` in the scratch/tmp dir on a free port. Each test gets a fresh database (`CREATE DATABASE t_<random>`).
  When no PostgreSQL is found, `exam-pg` prints `SKIP exam-pg (no PostgreSQL)` and the runner shows it. The suite must not read as passed.

- [ ] **Step 1:** `tests/unit/exam-pg.js` checks: build a world with `exam-fixtures.world()` (course, exam, 3 candidates, one submitted attempt,
  a certificate). Save the journal, `openStore` into a new runtime, deep-equal every sheet and prop. Then `call('result', …)` on the new runtime
  gives the same JSON as on the old one.
- [ ] **Step 2:** Restart check: `save` an answer, drop the runtime, reload from PostgreSQL, `result` shows the answer.
- [ ] **Step 3:** Failure check: make the saving transaction fail (a pool whose `query` throws on `COMMIT`). The server helper answers
  `{ok:false,error:'server'}` and memory equals the DB again (`reloadTables`).
- [ ] **Step 4:** Round-trip mode: with `EXAM_PG=1`, `tests/lib/gas.js` registers each world. The harness `afterEach` awaits
  `saveJournal` + `openStore` and deep-equals the stores (`sheetsParse:false` in this mode). Suites that check Sheets-only behaviour
  (`exam-minors` `cell_` parse cases, `exam-speed`/`exam-bulk` read counts) mark those checks `gasOnly`.
- [ ] **Step 5:** Run `node tests/run.js exam-pg` and `EXAM_PG=1 node tests/run.js unit`. Expected: all PASS (gasOnly checks print `SKIP … gas only`).
- [ ] **Step 6:** Commit.

### Task 4: HTTP server

**Files:**
- Create: `server/index.js`, `server/app.js`
- Test: `tests/unit/exam-http.js`

**Interfaces:**
- Consumes `createRuntime`, `openStore`, `saveJournal`, `reloadTables`.
- Produces `createApp({pool, env, mail, fetchSync}) → Promise<{server: http.Server, runtime, stop()}>`. Routes:
  `POST /` and `POST /exec` = the queue → `doPost` → `saveJournal` → answer `application/json`. `GET /` = Code.gs `doGet` text.
  `GET /health` = `{ok:true, db:true, queue:n}`. `GET /files/<id>` = only files whose `shared` is true (question images), with `Cache-Control: public, max-age=86400`.
  `OPTIONS` = CORS preflight.
- CORS: `Access-Control-Allow-Origin` echoes only origins in env `ALLOWED_ORIGINS` (default `https://learn.prathaitranslation.com`).
  Body limit env `MAX_BODY` default 16 MB, otherwise `{ok:false,error:'too_big'}` with status 200 (ExamApi reads JSON only).
- Env: `DATABASE_URL`, `PORT`, `OWNER_EMAIL` (for `Session.getEffectiveUser` and bootstrap admin; a Railway Variable, not in the repo),
  `FILE_URL_BASE`, `EXAM_PROP_*`.

- [ ] **Step 1:** Tests over a real listening port with a test DB: POST `requestCode` → `ok`; preflight from the allowed origin → 204 with the header,
  from another origin → no header; 17 MB body → `too_big`; two parallel `save` calls both land (queue); `GET /files/<id>` of a private template → 404.
- [ ] **Step 2:** Run `node tests/run.js exam-http`. Expected: FAIL (no server).
- [ ] **Step 3:** Implement. `index.js` reads env, makes the `pg` pool (`ssl` per Railway's `DATABASE_URL`), runs `schema.sql`, starts app, mailer and scheduler.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 5: Mail through the Gmail API

**Files:**
- Create: `server/mail.js`
- Test: `tests/unit/exam-gmail.js`

**Interfaces:**
- Produces `startMailer({pool, env, http?}) → {stop(), kick()}`: a loop over `exam.outbox` (`id, at, msg jsonb, tries, nextAt, sentAt, error`).
  Token: POST `https://oauth2.googleapis.com/token` (`grant_type=refresh_token`) cached until 60 s before expiry. Send: POST
  `https://gmail.googleapis.com/gmail/v1/users/me/messages/send` `{raw}` (base64url MIME: UTF-8 subject encoded-word, multipart/alternative
  when `htmlBody`, `Reply-To` when `replyTo`, `From: "<name>" <GMAIL_FROM>`). A 401 renews the token once. 429/5xx retry with backoff 1, 5, 15 min, then
  every 60 min. 400 `invalid_grant` sets `error` and waits 5 min. Keeps `MAIL_GAP_MS_` between sends.
- Produces `quotaLeft(pool) → number` = 2000 − sends in the last 24 h. The runtime's `MailApp.getRemainingDailyQuota` reads a cached copy refreshed by the loop.
- Env: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GMAIL_FROM`.

- [ ] **Step 1:** Tests with an `http` stub: two queued mails use one token call, and the raw MIME holds `Bearer` and both subjects.
  A 401 renews the token and sends. `invalid_grant` leaves the mail queued and the error text holds no secret or token. Thai subject round-trips.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS. **Step 5:** Commit.

### Task 6: Blocking fetch for UrlFetchApp (SSO sign-in)

**Files:**
- Create: `server/gas/fetch-sync.js`, `server/gas/fetch-worker.js`
- Test: `tests/unit/exam-fetch-sync.js`

**Interfaces:**
- Produces `fetchSync(url, {method, contentType, payload, headers, timeoutMs = 30000}) → {code: number, text: string}`. A worker thread does
  `fetch`, writes the result into a `SharedArrayBuffer` (4 MB cap), and the caller waits with `Atomics.wait`. Timeout → throws `Error('fetch timeout')`
  (Code.gs already turns a throw into `sso_off`/`server`).

- [ ] **Step 1:** Tests against a local `http` server: a JSON POST round-trips, a 500 gives `code:500`, a hanging server throws after the timeout.
  Through the runtime: `ssoLogin` with `MAIN_API_URL` pointed at the local server gives the same answer as `tests/unit/exam-sso.js` expects.
- [ ] **Step 2:** FAIL → **Step 3:** implement → **Step 4:** PASS → **Step 5:** Commit.

### Task 7: Scheduled jobs

**Files:**
- Create: `server/schedule.js`
- Test: `tests/unit/exam-schedule.js`

**Interfaces:**
- Produces `startSchedule({pool, run: (fnName) => Promise<void>, clock}) → {stop()}`. Jobs: `purgeDue` daily 03:00 Asia/Bangkok, `export` daily 02:00.
  Table `exam.job_runs(job, day, startedAt, finishedAt, error)` with a unique `(job, day)`, so a restart never runs a job twice in a day, and a missed run
  (server down at 03:00) runs at the next start the same day. `run('purgeDue')` goes through the same queue as requests and saves its journal.
  `ScriptApp.newTrigger` in the runtime only records (setup() stays harmless).

- [ ] **Step 1:** Tests with a fake clock: at 02:59 nothing runs, 03:00 runs once, a second start at 03:10 does not run it again, start at 09:00 with
  no row runs it once.
- [ ] **Step 2–5:** FAIL → implement → PASS → Commit.

### Task 8: Import from the live Sheet and parity check

**Files:**
- Create: `server/google.js` (token + small Sheets/Drive helpers shared with Task 9), `server/tools/import-sheet.js`, `server/tools/parity.js`
- Test: `tests/unit/exam-import-sheet.js`

**Interfaces:**
- `google.js`: `accessToken(env)`, `sheetsGet(id, ranges)` (`valueRenderOption=UNFORMATTED_VALUE`, `dateTimeRenderOption=SERIAL_NUMBER`),
  `sheetsPut(id, sheetName, values)`, `driveDownload(fileId)`, `driveList(folderId)`. Base URLs from env so tests point them at a stub.
- `import-sheet.js --sheet <spreadsheetId> [--dry]`: needs an empty `exam` schema (refuses otherwise). Reads every tab named in `SHEETS` +
  `_sessions`, `_passwords`. Row 1 = headers. A serial date in a cell whose header is a known date column becomes `Date`. Everything else stays
  as Sheets typed it. Copies the files Code.gs points at: each `Courses.certTemplate` id and every file in `EXAM_IMAGES_FOLDER_ID`, keeping their Drive ids.
  Image URLs already in questions stay on `lh3.googleusercontent.com` (still public on Drive). Prints counts per table.
- `parity.js --old <url> --new <url> --token <admin token>`: runs read-only actions on both (`me`, `courses`, `exam` for each exam,
  `candidates`, `report`, `certList`, `live`, plus `verifyCert` for 5 random codes) and prints differences. It must print `0 differences` before switching.
  The token is typed in the terminal by the owner, never stored.

- [ ] **Step 1:** Test: a stub Sheets server built from a `exam-fixtures.world()` store (values as Sheets returns them). Import into a fresh DB.
  `openStore` → a runtime whose `report`/`candidates`/`result`/`verifyCert` answers equal the gas world's. `--dry` writes nothing. A second import is refused.
- [ ] **Step 2–5:** FAIL → implement → PASS → Commit.

### Task 9: Nightly read-only export to a Google Sheet

**Files:**
- Create: `server/tools/export-sheet.js` (CLI + function used by the schedule)
- Test: `tests/unit/exam-export-sheet.js`

**Interfaces:**
- `exportSheet({pool, env, target}) → Promise<{tabs, rows}>`: each table → a tab of `target` (env `EXPORT_SHEET_ID`, a new sheet "TransCOM – ระบบสอบ
  (สำเนาอ่านอย่างเดียว)"), cleared then written. `_sessions` and `_passwords` are never exported. A first row notes "สำเนาอัตโนมัติ — แก้ที่นี่ไม่มีผล".
  `--target <id> --all` writes every tab including `_sessions`/`_passwords` in the original layout, for rollback to Apps Script only.

- [ ] **Step 1:** Test with the stub: `_passwords` never appears in the nightly export. Values round-trip (a number stays a number, a `Date` becomes a date serial).
- [ ] **Step 2–5:** FAIL → implement → PASS → Commit.

### Task 10: Deployment files, end-to-end check, owner guide

**Files:**
- Create: `server/README-RAILWAY-TH.md`, `server/railway.json` (`build.builder` Railpack, `deploy.startCommand` `node index.js`, healthcheck `/health`),
  `tests/e2e/exam-server.js`
- Modify: `tests/lib/exam-backend.js` (option `{server:true}` = start `createApp` on a test DB seeded from the world, point `examApi` at it), `CLAUDE.md`, `README.md`

**Interfaces:**
- Consumes everything above.

- [ ] **Step 1:** `tests/e2e/exam-server.js`: seed a world (course, exam, invite code), start the real server, then in Chromium enter the code, answer,
  submit, see the result. Then restart the server from the same DB and the result page still shows. No request reaches `script.google.com`.
- [ ] **Step 2:** Run `node tests/run.js exam-server` → PASS. Run the whole suite `node tests/run.js` and `EXAM_PG=1 node tests/run.js unit` → all PASS.
- [ ] **Step 3:** Owner guide (Thai): the Railway service (root dir `server`, Singapore), Postgres plugin, Variables list (names only, with where
  each value comes from), custom domain `learn-api.prathaitranslation.com` + the Cloudflare CNAME (DNS only), the Google OAuth client (CALMS's
  client may be reused; scopes `gmail.send`, `spreadsheets`, `drive.readonly`), and the switch-over day:
  1. pick a time with no exam open (decision 7); 2. set `MAINTENANCE=1` on Apps Script; 3. `import-sheet.js`; 4. `parity.js` → 0 differences;
  5. merge the PR that sets `examApi` (+ `node tools/bump-version.js`); 6. sign in, open a course, verify a certificate; 7. keep Apps Script with
  `MAINTENANCE=1` for 30 days as the rollback.
  Rollback within those days = `export-sheet.js --target <old sheet> --all`, clear `MAINTENANCE`, switch `examApi` back.
- [ ] **Step 4:** Privacy draft for the owner (not committed until approved): `privacy.e5` "ข้อมูลเก็บในฐานข้อมูลของ TransCOM บนบริการ Railway
  (ศูนย์ข้อมูลสิงคโปร์) สำเนาสำรองใน Google Sheets/Google Drive ของ TransCOM และส่งอีเมลผ่าน Gmail ของ TransCOM …" (rest unchanged) + English twin.
- [ ] **Step 5:** CLAUDE.md: a bullet for `server/` (runtime idea, store, journal, mail, schedule, tools, env names, test modes). Commit, push.
  **Stop for the owner.** The `examApi` switch is a separate PR on switch-over day.

---

**Not in this plan:** the main site's backend (step 2 of the spec; it will reuse `server/gas/` by copying it), R2 file storage (the exam system's files
are few and fit in PostgreSQL `bytea`), SMS OTP (decision 8: later), a native async rewrite of Code.gs.
