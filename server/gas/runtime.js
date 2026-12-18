/* Runs apps-script/exam/Code.gs in a vm context with the stand-ins of sheets.js and services.js.
   The data lives in a MemoryStore; every change is also pushed onto the journal (see sheets.js / services.js for the
   op shapes), which the server saves to PostgreSQL after each request (server/store-pg.js). */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const { createSpreadsheet } = require("./sheets");
const { createServices } = require("./services");

const CODE_PATH = path.resolve(__dirname, "../../apps-script/exam/Code.gs");

function emptyStore() {
  return { sheets: {}, props: {}, drive: { folders: {}, files: [], seq: 0, blockSharing: false } };
}

function createJournal() {
  const ops = [];
  return {
    ops,
    push: op => ops.push(op),
    take() { return ops.splice(0, ops.length); },
    touched() { return new Set(ops.filter(o => o.sheet).map(o => o.sheet)); }
  };
}

/* A script lock for one process where requests already run one at a time: it never waits. hooks.take() counts. */
function simpleLock(hooks) {
  const st = { held: false };
  return {
    waitLock() { if (hooks && hooks.take) hooks.take(st.held); st.held = true; },
    tryLock() { this.waitLock(); return true; },
    hasLock: () => st.held,
    releaseLock() { st.held = false; },
    get held() { return st.held; }
  };
}

/* opts: {store?, code?, clock?, owner, parse (sheetsParse), mail(m), quota(), fetchSync(url, o), secretProps, hooks: {read, write, take},
   serviceUrl, lock?, triggers?} */
function createRuntime(opts) {
  opts = opts || {};
  const store = opts.store || emptyStore();
  const journal = createJournal();
  const clock = opts.clock || (() => Date.now());
  const cache = new Map();
  const hooks = opts.hooks || {};
  const lock = opts.lock || simpleLock(hooks);
  const ss = createSpreadsheet({ store, journal, parse: !!opts.parse, hooks });
  const services = createServices({
    store, journal, clock, cache, lock, owner: opts.owner || "owner@example.com",
    mail: opts.mail || (() => {}), quota: opts.quota || (() => 1500),
    fetchSync: opts.fetchSync || (() => { throw new Error("no network"); }),
    secretProps: opts.secretProps, triggers: opts.triggers, serviceUrl: opts.serviceUrl
  });
  // Date from this realm, so Dates read from PostgreSQL or the Sheet import pass Code.gs's `instanceof Date` checks
  const ctx = Object.assign({ console, Date, SpreadsheetApp: { getActiveSpreadsheet: () => ss } }, services);
  vm.createContext(ctx);
  vm.runInContext(opts.code || fs.readFileSync(CODE_PATH, "utf8"), ctx, { filename: "Code.gs" });
  ctx.now_ = () => clock();

  return {
    ctx, store, journal, cache, lock, ss,
    doPost: body => ctx.doPost({ postData: { contents: body } }).getContent(),
    doGet: () => ctx.doGet().getContent(),
    run: fnName => ctx[fnName]()
  };
}

module.exports = { createRuntime, emptyStore, createJournal, simpleLock, CODE_PATH };
