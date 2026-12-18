"use strict";
delete process.env.EXAM_PG;
/* Mail through the Gmail API (server/mail.js): token reuse, 401 renewal, invalid_grant waits, MIME encoding, retry delays, quota. */
const { check, assert, eq, run } = require("../lib/harness");
const { startPg, freshDb } = require("../lib/pg");

const ENV = { GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "csecret-123", GOOGLE_REFRESH_TOKEN: "rtok-456", GMAIL_FROM: "exam@example.com" };
let pg = null, db = null, M = null;
let t = Date.parse("2026-12-18T05:00:00Z");
const clock = () => t;

/* http stub: script = {token: [responses…], send: [responses…]}; every call is logged */
function stub(script) {
  const calls = [];
  const http = async (url, o) => {
    calls.push({ url, o });
    const list = /oauth2/.test(url) ? script.token : script.send;
    const r = list.length > 1 ? list.shift() : list[0];
    return typeof r === "function" ? r() : r;
  };
  return { http, calls };
}
const okToken = { status: 200, text: JSON.stringify({ access_token: "atok-1", expires_in: 3600 }) };
const okSend = { status: 200, text: JSON.stringify({ id: "g1" }) };
const queue = (m) => db.pool.query("insert into exam.outbox (msg, next_at) values ($1::jsonb, to_timestamp($2/1000.0))", [JSON.stringify(m), t]);
const rows = async () => (await db.pool.query("select * from exam.outbox order by id")).rows;
const decode = raw => Buffer.from(raw.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

check("setup", async () => {
  pg = await startPg();
  if (!pg) throw new Error("no PostgreSQL");
  db = await freshDb(pg);
  await require("../../server/store-pg").ensureSchema(db.pool);
  M = require("../../server/mail");
});

check("two queued mails use one token call; raw MIME holds both subjects; Bearer header", async () => {
  await queue({ to: "a@example.com", subject: "One", body: "first" });
  await queue({ to: "b@example.com", subject: "Two", body: "second", htmlBody: "<p>second</p>", name: "TransCOM", replyTo: "r@example.com" });
  const s = stub({ token: [okToken], send: [okSend] });
  const m = M.startMailer({ pool: db.pool, env: ENV, http: s.http, clock, gapMs: 0, auto: false });
  await m.tick();
  const tok = s.calls.filter(c => /oauth2/.test(c.url));
  const sends = s.calls.filter(c => /gmail/.test(c.url));
  eq(tok.length, 1);
  assert(/grant_type=refresh_token/.test(tok[0].o.body), "refresh grant");
  eq(sends.length, 2);
  eq(sends[0].o.headers.Authorization, "Bearer atok-1");
  const raws = sends.map(c => decode(JSON.parse(c.o.body).raw));
  assert(/Subject: One/.test(raws[0]) && /To: a@example.com/.test(raws[0]), "first");
  assert(/Subject: Two/.test(raws[1]) && /multipart\/alternative/.test(raws[1]) && /Reply-To: r@example.com/.test(raws[1]), "second");
  assert(/From: "TransCOM" <exam@example.com>/.test(raws[1]), "from with name");
  const r = await rows();
  eq(r.map(x => x.state), ["sent", "sent"]);
  m.stop();
});

check("Thai subject and body round-trip", () => {
  const raw = M.buildRaw({ to: "a@example.com", subject: "รหัสยืนยันอีเมล 123456 · Verification code", body: "สวัสดี", htmlBody: "<b>สวัสดี</b>" }, "exam@example.com");
  const mime = decode(raw);
  const enc = /Subject: =\?UTF-8\?B\?([^?]+)\?=/.exec(mime);
  assert(enc, "encoded-word subject");
  eq(Buffer.from(enc[1], "base64").toString("utf8"), "รหัสยืนยันอีเมล 123456 · Verification code");
  const texts = [...mime.matchAll(/Content-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)]
    .map(x => Buffer.from(x[1].replace(/\s/g, ""), "base64").toString("utf8"));
  assert(texts.includes("สวัสดี") && texts.includes("<b>สวัสดี</b>"), "both parts decode");
});

check("a 401 renews the token once and sends", async () => {
  await db.pool.query("delete from exam.outbox");
  await queue({ to: "a@example.com", subject: "X", body: "x" });
  const s = stub({ token: [okToken, { status: 200, text: JSON.stringify({ access_token: "atok-2", expires_in: 3600 }) }],
    send: [{ status: 401, text: "{}" }, okSend] });
  const m = M.startMailer({ pool: db.pool, env: ENV, http: s.http, clock, gapMs: 0, auto: false });
  await m.tick();
  eq(s.calls.filter(c => /oauth2/.test(c.url)).length, 2);
  eq(s.calls.filter(c => /gmail/.test(c.url)).pop().o.headers.Authorization, "Bearer atok-2");
  eq((await rows())[0].state, "sent");
  m.stop();
});

check("invalid_grant leaves the mail queued for 5 min; the error holds no secret or token", async () => {
  await db.pool.query("delete from exam.outbox");
  await queue({ to: "a@example.com", subject: "X", body: "x" });
  const s = stub({ token: [{ status: 400, text: JSON.stringify({ error: "invalid_grant", error_description: "Token has been expired or revoked. rtok-456" }) }], send: [okSend] });
  const m = M.startMailer({ pool: db.pool, env: ENV, http: s.http, clock, gapMs: 0, auto: false });
  await m.tick();
  const r = (await rows())[0];
  eq(r.state, "new");
  eq(r.next_at.getTime() - t, 5 * 60000);
  assert(/invalid_grant/.test(r.error), "says invalid_grant");
  for (const secret of ["rtok-456", "csecret-123", "atok"]) assert(!r.error.includes(secret), "no " + secret);
  assert(/invalid_grant/.test(m.status().lastError), "status shows it");
  await m.tick(); // not due yet → no new token call
  eq(s.calls.length, 1);
  m.stop();
});

check("429/5xx retry after 1, 5, 15 min, then every 60 min; a 400 from Gmail fails the mail", async () => {
  await db.pool.query("delete from exam.outbox");
  await queue({ to: "a@example.com", subject: "X", body: "x" });
  const s = stub({ token: [okToken], send: [{ status: 503, text: "busy" }] });
  const m = M.startMailer({ pool: db.pool, env: ENV, http: s.http, clock, gapMs: 0, auto: false });
  const waits = [];
  for (let i = 0; i < 5; i++) {
    await m.tick();
    const r = (await rows())[0];
    waits.push((r.next_at.getTime() - t) / 60000);
    t = r.next_at.getTime();
  }
  eq(waits, [1, 5, 15, 60, 60]);
  await db.pool.query("delete from exam.outbox");
  await queue({ to: "bad", subject: "X", body: "x" });
  s.calls.length = 0;
  const s2 = stub({ token: [okToken], send: [{ status: 400, text: JSON.stringify({ error: { message: "Invalid To header" } }) }] });
  const m2 = M.startMailer({ pool: db.pool, env: ENV, http: s2.http, clock, gapMs: 0, auto: false });
  await m2.tick();
  eq((await rows())[0].state, "failed");
  m.stop(); m2.stop();
});

check("quotaLeft = 2000 − mails sent in the last 24 h", async () => {
  await db.pool.query("delete from exam.outbox");
  await db.pool.query("insert into exam.outbox (msg, state, sent_at) values ('{}', 'sent', now()), ('{}', 'sent', now() - interval '2 days'), ('{}', 'new', null)");
  eq(await M.quotaLeft(db.pool), 1999);
});

check("no Google settings: nothing is sent and nothing is called", async () => {
  await db.pool.query("delete from exam.outbox");
  await queue({ to: "a@example.com", subject: "X", body: "x" });
  const s = stub({ token: [okToken], send: [okSend] });
  const m = M.startMailer({ pool: db.pool, env: {}, http: s.http, clock, gapMs: 0, auto: false });
  await m.tick();
  eq(s.calls.length, 0);
  eq((await rows())[0].state, "new");
  m.stop();
});

check("stop", async () => { if (db) await db.drop(); });

run("exam-gmail");
