/* Mail through the Gmail API. Code.gs's MailApp.sendEmail lands in exam.outbox inside the request's own save (server/store-pg.js);
   this loop sends what is due, one mail every gapMs (Code.gs MAIL_GAP_MS_), as the account in GMAIL_FROM.
   Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN (OAuth client + refresh token with the gmail.send scope), GMAIL_FROM.
   Failures: 401 → new token once · 429 / 5xx / network → again after 1, 5, 15 min, then every 60 min · other 4xx → failed
   · token refused (invalid_grant: revoked or expired) → every due mail waits 5 min, status().grantError, quota() 0, logged once.
   Sent and failed rows lose their text (msg = {}) and are deleted after 30 days. Errors never hold a secret. */
"use strict";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send";
const DAY_LIMIT = 2000; // Google Workspace: 2,000 messages a day per user
const RETRY_MIN = [1, 5, 15];
const GRANT_WAIT_MIN = 5;
const KEEP_DAYS = 30; // sent / failed rows (already without text) are deleted after this

const b64 = s => Buffer.from(s, "utf8").toString("base64");
const b64url = s => b64(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const header = s => /^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + b64(s) + "?=";
const clean = s => String(s == null ? "" : s).replace(/[\r\n]+/g, " ").trim(); // no header injection
const wrap = s => b64(s).replace(/.{1,76}/g, "$&\r\n").trim();

/* MailApp message {to, subject, body, htmlBody?, name?, replyTo?} → base64url MIME for messages.send */
function buildRaw(m, from) {
  const name = clean(m.name);
  const lines = [
    "From: " + (name ? '"' + header(name.replace(/"/g, "")) + '" <' + clean(from) + ">" : clean(from)),
    "To: " + clean(m.to),
    "Subject: " + header(clean(m.subject)),
    "MIME-Version: 1.0"
  ];
  if (m.replyTo) lines.push("Reply-To: " + clean(m.replyTo));
  const part = (type, text) => "Content-Type: " + type + "; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" + wrap(String(text || ""));
  let mime;
  if (m.htmlBody) {
    const bd = "b_" + Math.random().toString(36).slice(2) + Date.now().toString(36);
    mime = lines.join("\r\n") + '\r\nContent-Type: multipart/alternative; boundary="' + bd + '"\r\n\r\n' +
      "--" + bd + "\r\n" + part("text/plain", m.body) + "\r\n--" + bd + "\r\n" + part("text/html", m.htmlBody) + "\r\n--" + bd + "--\r\n";
  } else {
    mime = lines.join("\r\n") + "\r\n" + part("text/plain", m.body) + "\r\n";
  }
  return b64url(mime);
}

async function quotaLeft(pool) {
  const r = await pool.query("select count(*)::int n from exam.outbox where state = 'sent' and sent_at > now() - interval '24 hours'");
  return Math.max(0, DAY_LIMIT - r.rows[0].n);
}

async function defaultHttp(url, o) {
  const r = await fetch(url, { method: o.method, headers: o.headers, body: o.body, signal: AbortSignal.timeout(30000) });
  return { status: r.status, text: await r.text() };
}

/* Short, secret-free text from a Google error answer. */
function reason(status, text, secrets) {
  let s = "HTTP " + status;
  try {
    const j = JSON.parse(text);
    const e = j.error && typeof j.error === "object" ? j.error.message || j.error.status : j.error;
    if (e) s += " " + String(e);
  } catch (e) { /* not JSON */ }
  for (const x of secrets) if (x) s = s.split(x).join("…");
  return s.slice(0, 200);
}

/* o: {pool, env, http?, clock?, gapMs = 1500, pollMs = 5000, auto = true, log?} */
function startMailer(o) {
  const env = o.env || {};
  const http = o.http || defaultHttp;
  const clock = o.clock || Date.now;
  const gapMs = o.gapMs == null ? 1500 : o.gapMs;
  const log = o.log || console;
  const secrets = [env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REFRESH_TOKEN];
  const ready = !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REFRESH_TOKEN && env.GMAIL_FROM);
  let token = null, tokenExp = 0, stopped = false, timer = null, running = null, kicked = false;
  const state = { lastError: "", lastSentAt: 0, quota: DAY_LIMIT, configured: ready, grantError: false };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function getToken(force) {
    if (!force && token && clock() < tokenExp - 60000) return token;
    const body = new URLSearchParams({ grant_type: "refresh_token", client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN }).toString();
    const r = await http(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    if (r.status !== 200) {
      const err = new Error(reason(r.status, r.text, secrets));
      err.grant = r.status === 400 || r.status === 401;
      throw err;
    }
    const j = JSON.parse(r.text);
    secrets.push(j.access_token);
    token = j.access_token; tokenExp = clock() + (Number(j.expires_in) || 3600) * 1000;
    return token;
  }

  const at = ms => new Date(ms);
  async function later(row, minutes, error) {
    await o.pool.query("update exam.outbox set tries = tries + 1, next_at = $2, error = $3 where id = $1", [row.id, at(clock() + minutes * 60000), error]);
  }

  async function sendOne(row) {
    let tok;
    try { tok = await getToken(false); } catch (e) {
      if (e.grant) {
        state.lastError = e.message + " (mail waits; renew GOOGLE_REFRESH_TOKEN)";
        if (!state.grantError) log.error("mail: Google refused the refresh token — " + state.lastError); // once, not every 5 minutes
        state.grantError = true;
        await o.pool.query("update exam.outbox set next_at = $1, error = $2 where state = 'new' and next_at <= $3",
          [at(clock() + GRANT_WAIT_MIN * 60000), e.message, at(clock())]);
        return "grant";
      }
      throw e;
    }
    const body = JSON.stringify({ raw: buildRaw(row.msg, env.GMAIL_FROM) });
    const send = t => http(SEND_URL, { method: "POST", headers: { Authorization: "Bearer " + t, "Content-Type": "application/json" }, body });
    let r = await send(tok);
    if (r.status === 401) { tok = await getToken(true); r = await send(tok); }
    if (r.status >= 200 && r.status < 300) {
      // the text (codes, names) is not kept once Gmail has it; the row stays for the day's count
      await o.pool.query("update exam.outbox set state = 'sent', sent_at = $2, tries = tries + 1, error = null, msg = '{}'::jsonb where id = $1", [row.id, at(clock())]);
      state.lastSentAt = clock(); state.lastError = ""; state.grantError = false;
      return "sent";
    }
    const why = reason(r.status, r.text, secrets);
    if (r.status === 429 || r.status >= 500) { await later(row, RETRY_MIN[row.tries] || 60, why); state.lastError = why; return "later"; }
    await o.pool.query("update exam.outbox set state = 'failed', tries = tries + 1, error = $2, msg = '{}'::jsonb where id = $1", [row.id, why]);
    log.error("mail failed for good:", why);
    return "failed";
  }

  /* One pass: sends every mail that is due now. */
  async function pass() {
    if (!ready) return;
    await o.pool.query("delete from exam.outbox where state in ('sent', 'failed') and created_at < $1", [at(clock() - KEEP_DAYS * 86400000)]);
    const due = (await o.pool.query("select id, msg, tries from exam.outbox where state = 'new' and next_at <= $1 order by id limit 50", [at(clock())])).rows;
    let first = true;
    for (const row of due) {
      if (stopped) return;
      if (!first && gapMs) await sleep(gapMs);
      first = false;
      let res;
      try { res = await sendOne(row); } catch (e) {
        const why = reason(0, "", secrets) + " " + String(e && e.message || e).split("\n")[0];
        let msg = why; for (const x of secrets) if (x) msg = msg.split(x).join("…");
        state.lastError = msg.slice(0, 200);
        await later(row, RETRY_MIN[row.tries] || 60, state.lastError); // network trouble counts as a retryable failure
        continue;
      }
      if (res === "grant") return;
    }
    state.quota = await quotaLeft(o.pool);
  }

  const tick = () => {
    if (running) { kicked = true; return running; }
    running = pass().catch(e => { log.error("mailer:", e && e.message); }).finally(() => {
      running = null;
      if (kicked && !stopped) { kicked = false; tick(); }
    });
    return running;
  };
  if (o.auto !== false) {
    const loop = () => { if (stopped) return; tick().then(() => { if (!stopped) timer = setTimeout(loop, o.pollMs || 5000); }); };
    loop();
  }
  return {
    tick, kick: () => { tick(); },
    stop() { stopped = true; if (timer) clearTimeout(timer); },
    status: () => Object.assign({}, state),
    quota: () => (state.grantError ? 0 : state.quota) // Code.gs shows admins the quota: 0 = mail is not leaving
  };
}

module.exports = { startMailer, quotaLeft, buildRaw, DAY_LIMIT };
