/* In-memory stand-in for the Apps Script services apps-script/exam/Code.gs uses
   (adapted from the main site's tests/lib/mock.js). load() runs Code.gs in a vm context.
   g.now(ms) fixes the clock (Code.gs now_() and the cache follow it); g.mails records MailApp mails. */
"use strict";
const fs = require("fs"), vm = require("vm"), crypto = require("crypto"), path = require("path");
const CODE = path.resolve(__dirname, "../../apps-script/exam/Code.gs");

const signed = buf => Array.from(buf).map(b => (b > 127 ? b - 256 : b));
const bytesOf = v => (typeof v === "string" ? Buffer.from(v, "utf8") : Buffer.from(v.map(x => x & 255)));

/* What Sheets does with a typed string: a leading ' keeps it as text (and is dropped); otherwise number-like text
   (also 2E45), TRUE/FALSE and date-like text ("12/3", "3 Mar", "Mar 3") become a number, a boolean or a Date. */
const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
function sheetsParse(x) {
  if (typeof x !== "string") return x;
  if (x[0] === "'") return x.slice(1);
  const s = x.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?%?$/i.test(s)) return Number(s.replace("%", "")) / (s.endsWith("%") ? 100 : 1);
  if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
  if (/^\d{1,4}[\/.-]\d{1,2}([\/.-]\d{1,4})?$/.test(s) || new RegExp("^(\\d{1,2}\\s*(" + MONTHS + ")[a-z]*|(" + MONTHS + ")[a-z]*\\s*\\d{1,2})(,?\\s*\\d{2,4})?$", "i").test(s)) return new Date(2026, 0, 1);
  return x;
}

function load(opts) {
  const triggers = [];
  const writes = []; // every setValues: {sheet, r, c, nr, nc}
  const reads = []; // every getValues: {sheet} (each read makes Apps Script send the writes queued so far — slow)
  const lock = { held: false, taken: 0, nested: 0 }; // script lock: taken = acquisitions, nested = waitLock while already held
  opts = opts || {};
  const owner = opts.owner || "owner@example.com";
  let clock = null;
  const nowMs = () => (clock === null ? Date.now() : clock);
  const sheets = {}, cache = new Map(), props = Object.assign({}, opts.props || {}), mails = [];

  function Sheet(name) { this.name = name; this.data = []; this.hidden = false; this.maxCols = 26; }
  Sheet.prototype = {
    getName() { return this.name; },
    getLastRow() { return this.data.length; },
    getLastColumn() { return this.data.reduce((m, r) => Math.max(m, r.length), 0); },
    getMaxRows() { return 1000; }, getMaxColumns() { return this.maxCols; },
    insertColumnsAfter(after, n) { this.maxCols += n; },
    appendRow(r) { this.maxCols = Math.max(this.maxCols, r.length); this.data.push(r.map(sheetsParse)); },
    deleteRow(n) { this.data.splice(n - 1, 1); },
    hideSheet() { this.hidden = true; }, setFrozenRows() {}, setColumnWidth() {}, clear() { this.data = []; },
    getRange(r, c, nr = 1, nc = 1) {
      const sh = this;
      if (c + nc - 1 > sh.maxCols) throw new Error("The coordinates of the range are outside the dimensions of the sheet.");
      const api = {
        getValues() {
          reads.push({ sheet: sh.name });
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = sh.data[r - 1 + i] || [], o = [];
            for (let j = 0; j < nc; j++) o.push(row[c - 1 + j] === undefined ? "" : row[c - 1 + j]);
            out.push(o);
          }
          return out;
        },
        setValues(v) {
          writes.push({ sheet: sh.name, r, c, nr, nc });
          for (let i = 0; i < nr; i++) {
            while (sh.data.length < r + i) sh.data.push([]);
            for (let j = 0; j < nc; j++) {
              let x = v[i][j];
              x = sheetsParse(x);
              sh.data[r - 1 + i][c - 1 + j] = x;
            }
          }
          return api;
        },
        setFontWeight() { return api; }, setNumberFormat() { return api; }
      };
      return api;
    }
  };
  const ss = {
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = new Sheet(n)),
    getSpreadsheetTimeZone: () => "Asia/Bangkok",
    getUrl: () => "https://docs.google.com/spreadsheets/d/SHEET"
  };

  const drive = { folders: {}, files: [], seq: 0, blockSharing: false };
  function iter(l) { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; }
  function Folder(name, parent) { this.id = "F" + ++drive.seq; this.name = name; this.parent = parent; this.trashed = false; drive.folders[this.id] = this; }
  Folder.prototype = {
    getId() { return this.id; }, getName() { return this.name; },
    getUrl() { return "https://drive.google.com/drive/folders/" + this.id; },
    createFolder(n) { return new Folder(n, this.id); },
    createFile(blob) { const f = new File(blob, this.id); drive.files.push(f); return f; },
    setTrashed(v) { this.trashed = v; },
    setSharing(a) { if (drive.blockSharing) throw new Error("policy"); this.sharing = a; },
    getFiles() { return iter(drive.files.filter(f => f.folder === this.id && !f.trashed)); }
  };
  function File(blob, folder) {
    this.id = "X" + String(++drive.seq).padStart(14, "0"); this.folder = folder; this.name = blob.name; this.type = blob.type;
    this.bytes = blob.bytes; this.size = (blob.bytes || []).length; this.trashed = false;
  }
  File.prototype = {
    getId() { return this.id; }, getName() { return this.name; }, getSize() { return this.size; }, getMimeType() { return this.type; },
    setTrashed(v) { this.trashed = v; }, isTrashed() { return this.trashed; },
    getBlob() { const f = this; return { getBytes: () => f.bytes, getContentType: () => f.type, getName: () => f.name }; },
    setSharing(a) { if (drive.blockSharing) throw new Error("policy"); this.sharing = a; }
  };

  const pad = n => String(n).padStart(2, "0");
  function formatDate(d, tz, f) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz || "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
    return f.replace(/yyyy|yy|MM|dd|HH|mm|ss/g, t => ({ yyyy: p.year, yy: p.year.slice(2), MM: p.month, dd: p.day, HH: pad(Number(p.hour)), mm: p.minute, ss: p.second })[t]);
  }

  const ctx = {
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    CacheService: { getScriptCache: () => ({
      get: k => { const e = cache.get(k); return e && e.exp > nowMs() ? e.v : null; },
      put: (k, v, s) => { cache.set(k, { v: String(v), exp: nowMs() + (s || 600) * 1000 }); },
      remove: k => { cache.delete(k); }
    }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); },
      deleteProperty: k => { delete props[k]; }
    }) },
    LockService: { getScriptLock: () => ({
      waitLock() { if (lock.held) lock.nested++; lock.held = true; lock.taken++; },
      tryLock() { this.waitLock(); return true; },
      hasLock: () => lock.held,
      releaseLock() { lock.held = false; }
    }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: "sha256" }, Charset: { UTF_8: "utf8" },
      computeDigest: (alg, s) => signed(crypto.createHash("sha256").update(bytesOf(s)).digest()),
      computeHmacSha256Signature: (value, key) => signed(crypto.createHmac("sha256", bytesOf(key)).update(bytesOf(value)).digest()),
      base64Encode: b => bytesOf(b).toString("base64"),
      base64Decode: s => { if (!/^[A-Za-z0-9+/=\s]*$/.test(s)) throw new Error("bad base64"); return signed(Buffer.from(s, "base64")); },
      newBlob: (bytes, type, name) => ({ bytes, type, name, getBytes: () => bytes, getName() { return this.name; }, setName(n) { this.name = n; return this; } }),
      formatDate,
      sleep: () => {}
    },
    UrlFetchApp: { fetch: (url, o) => { if (!g.fetch) throw new Error("no network in tests"); const r = g.fetch(url, o); return { getContentText: () => typeof r === "string" ? r : JSON.stringify(r), getResponseCode: () => 200 }; } },
    MailApp: { sendEmail: m => { mails.push(m); }, getRemainingDailyQuota: () => 1500 - mails.length },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: "anyone" }, Permission: { VIEW: "view" },
      createFolder: n => new Folder(n, "root"),
      getFolderById: id => { if (!drive.folders[id]) throw new Error("no folder"); return drive.folders[id]; },
      getFileById: id => { const f = drive.files.find(x => x.id === id); if (!f) throw new Error("no file"); return f; }
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => owner }), getScriptTimeZone: () => "Asia/Bangkok" },
    ScriptApp: {
      getService: () => ({ getUrl: () => "https://script.google.com/macros/s/TEST/exec" }),
      getProjectTriggers: () => triggers.map(t => ({ getHandlerFunction: () => t.fn })),
      newTrigger: fn => { const t = { fn }; const b = { timeBased: () => b, everyDays: n => { t.days = n; return b; },
        atHour: h => { t.hour = h; return b; }, inTimezone: z => { t.tz = z; return b; }, create: () => { triggers.push(t); return t; } }; return b; }
    },
    ContentService: {
      createTextOutput: s => ({ s, setMimeType() { return this; }, getContent() { return s; } }),
      MimeType: { JSON: "json", TEXT: "text" }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(CODE, "utf8"), ctx, { filename: "Code.gs" });
  ctx.now_ = () => nowMs();

  const g = {
    ctx, sheets, mails, props, cache, drive, triggers, writes, reads, lock,
    now(ms) { clock = ms; },
    tick(ms) { clock = nowMs() + ms; },
    sheet: n => sheets[n] || null,
    lastCode() { const m = mails[mails.length - 1]; const x = m && /(\d{6})/.exec(m.subject + " " + (m.body || "")); return x && x[1]; }
  };
  const call = (action, payload, token) =>
    JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify({ action, payload, token }) } }).getContent());
  /* Signs an email in (it must be staff or an admin) and moves the clock past the 60 s code pause. */
  function signIn(email) {
    const r = call("requestCode", { email });
    if (!r.ok) throw new Error("requestCode: " + r.error);
    const v = call("verifyCode", { email, code: g.lastCode() });
    if (!v.ok) throw new Error("verifyCode: " + v.error);
    g.tick(61000);
    return v.data.token;
  }
  return { g, call, signIn };
}
module.exports = { load };
