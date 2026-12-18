/* Railway start: node index.js (service root = server/). Reads the environment, opens PostgreSQL, makes the schema, starts the API.
   Variables (Railway → Variables; secrets only there): DATABASE_URL, PORT, OWNER_EMAIL, FILE_URL_BASE, ALLOWED_ORIGINS, PUBLIC_URL,
   EXAM_PROP_CODE_PEPPER / EXAM_PROP_SALT / EXAM_PROP_SSO_SECRET_LEARN …, PGSSL=1 when the database URL needs TLS. */
"use strict";
const { Pool } = require("pg");
const { createApp } = require("./app");

async function main() {
  const env = process.env;
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 5, ssl: env.PGSSL === "1" ? { rejectUnauthorized: false } : undefined });
  pool.on("error", e => console.error("pg pool:", e.message));
  const app = await createApp({ pool, env, onBroken: () => { console.error("memory and database out of step: restarting"); process.exit(1); } });
  app.server.listen(Number(env.PORT) || 8080, () => console.log("exam API listening on", app.server.address().port));
  const stop = async () => { await app.stop(); await pool.end(); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  return app;
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { main };
