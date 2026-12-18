/* Throwaway PostgreSQL for tests. startPg() → {url, Pool, stop()} or null when no PostgreSQL is found.
   Uses DATABASE_URL_TEST when set; else initdb + pg_ctl from /usr/lib/postgresql/16/bin in a temp dir on a free port
   (as the postgres user when running as root). freshDb(pg) → {pool, url, drop()} = a new empty database. */
"use strict";
const fs = require("fs"), os = require("os"), path = require("path"), net = require("net"), crypto = require("crypto");
const { spawnSync } = require("child_process");

const BIN = "/usr/lib/postgresql/16/bin";
let pgMod = null;
function pgLib() {
  if (pgMod) return pgMod;
  try { pgMod = require(require.resolve("pg", { paths: [path.join(__dirname, "../../server")] })); } catch (e) { pgMod = null; }
  return pgMod;
}

function freePort() {
  return new Promise((res, rej) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); s.on("error", rej); });
}

async function startPg() {
  const lib = pgLib();
  if (!lib) return null;
  if (process.env.DATABASE_URL_TEST) return { url: process.env.DATABASE_URL_TEST, Pool: lib.Pool, stop: async () => {} };
  if (!fs.existsSync(path.join(BIN, "initdb"))) return null;
  const root = process.getuid && process.getuid() === 0;
  const run = (cmd, args) => {
    const r = root ? spawnSync("runuser", ["-u", "postgres", "--", path.join(BIN, cmd), ...args], { encoding: "utf8" })
      : spawnSync(path.join(BIN, cmd), args, { encoding: "utf8" });
    if (r.status !== 0) throw new Error(cmd + " failed: " + (r.stderr || r.stdout));
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "exam-pg-"));
  if (root) spawnSync("chown", ["-R", "postgres", dir]);
  const data = path.join(dir, "data"), port = await freePort();
  run("initdb", ["-D", data, "-A", "trust", "-U", "postgres", "-E", "UTF8", "--no-locale"]);
  run("pg_ctl", ["-D", data, "-l", path.join(dir, "log"), "-w", "-o", `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1 -c fsync=off`, "start"]);
  return {
    url: `postgresql://postgres@127.0.0.1:${port}/postgres`, Pool: lib.Pool,
    async stop() { try { run("pg_ctl", ["-D", data, "-m", "immediate", "stop"]); } catch (e) { /* already gone */ } fs.rmSync(dir, { recursive: true, force: true }); }
  };
}

async function freshDb(pg) {
  const name = "t_" + crypto.randomBytes(6).toString("hex");
  const admin = new pg.Pool({ connectionString: pg.url, max: 1 });
  await admin.query("create database " + name);
  const url = pg.url.replace(/\/[^/?]*(\?|$)/, "/" + name + "$1");
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  pool.on("error", () => {}); admin.on("error", () => {}); // dropping the database ends idle connections
  return {
    pool, url,
    async drop() { await pool.end(); await admin.query("drop database if exists " + name + " with (force)"); await admin.end(); }
  };
}

module.exports = { startPg, freshDb, pgLib };
