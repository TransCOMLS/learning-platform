/* Railway start: node index.js (service root = server/). Reads the environment, opens PostgreSQL, makes the schema, starts the API.
   Variables (Railway → Variables; secrets only there): DATABASE_URL, PORT, OWNER_EMAIL, FILE_URL_BASE, ALLOWED_ORIGINS, PUBLIC_URL,
   EXAM_PROP_CODE_PEPPER / EXAM_PROP_SALT / EXAM_PROP_SSO_SECRET_LEARN …, PGSSL=1 when the database URL needs TLS,
   GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN / GMAIL_FROM (server/mail.js), EXPORT_SHEET_ID (nightly copy). */
"use strict";
const { Pool } = require("pg");
const { createApp } = require("./app");
const { startMailer } = require("./mail");
const { fetchSync } = require("./gas/fetch-sync");
const { startSchedule } = require("./schedule");
const { nightly } = require("./tools/export-sheet");

async function main() {
  const env = process.env;
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 5, ssl: env.PGSSL === "1" ? { rejectUnauthorized: false } : undefined });
  pool.on("error", e => console.error("pg pool:", e.message));
  await require("./store-pg").ensureSchema(pool);
  const mailer = startMailer({ pool, env });
  if (!mailer.status().configured) console.error("mail: GOOGLE_* / GMAIL_FROM not set — mail stays in exam.outbox");
  const app = await createApp({ pool, env, fetchSync, quota: () => mailer.quota(), onSaved: () => mailer.kick(), mailStatus: () => mailer.status(),
    onBroken: () => { console.error("memory and database out of step: restarting"); process.exit(1); } });
  const jobs = {
    purgeDue: () => app.timed(rt => rt.ctx.purgeDue()),
    export: () => app.timed(() => "go").then(r => (r === "skipped" ? r : nightly({ job: app.job, env }))) // 02:00 read-only copy (tools/export-sheet.js)
  };
  const schedule = startSchedule({ pool, run: name => jobs[name]() });
  app.server.listen(Number(env.PORT) || 8080, () => console.log("exam API listening on", app.server.address().port));
  const stop = async () => { schedule.stop(); mailer.stop(); await app.stop(); await pool.end(); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  return { app, mailer };
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { main };
