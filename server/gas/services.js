/* Stand-ins for the Google services apps-script/exam/Code.gs calls, other than SpreadsheetApp (sheets.js).
   Shared by the tests (tests/lib/gas.js) and the server, so the tests check the code that runs in production. */
"use strict";
const crypto = require("crypto");

const signed = buf => Array.from(buf).map(b => (b > 127 ? b - 256 : b));
const bytesOf = v => (typeof v === "string" ? Buffer.from(v, "utf8") : Buffer.from(v.map(x => x & 255)));
const pad = n => String(n).padStart(2, "0");

function formatDate(d, tz, f) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz || "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
  return f.replace(/yyyy|yy|MM|dd|HH|mm|ss/g, t => ({ yyyy: p.year, yy: p.year.slice(2), MM: p.month, dd: p.day, HH: pad(Number(p.hour)), mm: p.minute, ss: p.second })[t]);
}

/* Secrets live only in Railway Variables (EXAM_PROP_<NAME>): one Code.gs makes for itself stays in memory, never in the database. */
const isSecretProp = k => k === "SALT" || k === "CODE_PEPPER" || /^SSO_SECRET_/.test(k);

function iter(l) { let i = 0; return { hasNext: () => i < l.length, next: () => l[i++] }; }

/* store.drive = {folders: {id: {id, name, parent, trashed}}, files: [{id, folder, name, type, bytes, size, trashed, sharing}], seq, blockSharing} */
function createDrive(store, journal) {
  const drive = store.drive;
  const noteFolder = f => journal.push({ t: "folder", folder: { id: f.id, name: f.name, parent: f.parent, trashed: f.trashed } });
  const noteFile = (f, withBytes) => journal.push({ t: "file", file: f, bytes: !!withBytes });
  const folderApi = f => ({
    getId: () => f.id, getName: () => f.name,
    getUrl: () => "https://drive.google.com/drive/folders/" + f.id,
    createFolder: n => newFolder(n, f.id),
    createFile: blob => newFile(blob, f.id),
    setTrashed(v) { f.trashed = !!v; noteFolder(f); },
    setSharing(a) { if (drive.blockSharing) throw new Error("policy"); f.sharing = a; noteFolder(f); },
    getFiles: () => iter(drive.files.filter(x => x.folder === f.id && !x.trashed).map(fileApi))
  });
  const fileApi = f => {
    /* tests read file.trashed / .name / .bytes straight off drive.files, so the record itself carries the methods */
    if (!f.getId) {
      Object.defineProperties(f, {
        getId: { value: () => f.id }, getName: { value: () => f.name }, getSize: { value: () => f.size }, getMimeType: { value: () => f.type },
        setTrashed: { value: v => { f.trashed = !!v; noteFile(f, false); } }, isTrashed: { value: () => f.trashed },
        getBlob: { value: () => ({ getBytes: () => f.bytes, getContentType: () => f.type, getName: () => f.name }) },
        setSharing: { value: a => { if (drive.blockSharing) throw new Error("policy"); f.sharing = a; noteFile(f, false); } }
      });
    }
    return f;
  };
  function newFolder(name, parent) {
    const f = { id: "F" + ++drive.seq, name, parent, trashed: false };
    drive.folders[f.id] = f; noteFolder(f);
    return folderApi(f);
  }
  function newFile(blob, folder) {
    // random, so a /files/<id> link cannot be found by counting from another one
    const f = { id: "X" + crypto.randomBytes(16).toString("base64url").slice(0, 22), folder, name: blob.name, type: blob.type,
      bytes: blob.bytes, size: (blob.bytes || []).length, trashed: false };
    drive.files.push(f); noteFile(f, true);
    return fileApi(f);
  }
  drive.files.forEach(fileApi);
  return {
    Access: { ANYONE_WITH_LINK: "anyone" }, Permission: { VIEW: "view" },
    createFolder: n => newFolder(n, "root"),
    getFolderById: id => { const f = drive.folders[id]; if (!f) throw new Error("no folder"); return folderApi(f); },
    getFileById: id => { const f = drive.files.find(x => x.id === id); if (!f) throw new Error("no file"); return fileApi(f); }
  };
}

/* opts: {store, journal, clock, owner, mail(m), quota(), fetchSync(url, o), lock, cache (Map), secretProps} */
function createServices(o) {
  const { store, journal, clock, cache } = o;
  const props = store.props;
  const secret = o.secretProps || {};
  const triggers = o.triggers || [];
  return {
    CacheService: { getScriptCache: () => ({
      get: k => { const e = cache.get(k); return e && e.exp > clock() ? e.v : null; },
      put: (k, v, s) => { cache.set(k, { v: String(v), exp: clock() + (s || 600) * 1000 }); },
      remove: k => { cache.delete(k); }
    }) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in secret ? secret[k] : k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); if (!isSecretProp(k)) journal.push({ t: "prop", k, v: String(v) }); },
      deleteProperty: k => { delete props[k]; if (!isSecretProp(k)) journal.push({ t: "prop", k, v: null }); }
    }) },
    LockService: { getScriptLock: () => o.lock },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: "sha256" }, Charset: { UTF_8: "utf8" },
      computeDigest: (alg, s) => signed(crypto.createHash("sha256").update(bytesOf(s)).digest()),
      computeHmacSha256Signature: (value, key) => signed(crypto.createHmac("sha256", bytesOf(key)).update(bytesOf(value)).digest()),
      base64Encode: b => bytesOf(b).toString("base64"),
      base64Decode: s => { if (!/^[A-Za-z0-9+/=\s]*$/.test(s)) throw new Error("bad base64"); return signed(Buffer.from(s, "base64")); },
      newBlob: (bytes, type, name) => ({ bytes, type, name, getBytes: () => bytes, getName() { return this.name; }, setName(n) { this.name = n; return this; } }),
      formatDate,
      sleep: () => {} // mail is paced by the sender (server/mail.js), not by blocking a request
    },
    UrlFetchApp: { fetch: (url, opt) => {
      const r = o.fetchSync(url, opt || {});
      return { getContentText: () => r.text, getResponseCode: () => r.code };
    } },
    MailApp: { sendEmail: m => { o.mail(m); journal.push({ t: "mail", m }); }, getRemainingDailyQuota: () => o.quota() },
    DriveApp: createDrive(store, journal),
    Session: { getEffectiveUser: () => ({ getEmail: () => o.owner }), getScriptTimeZone: () => "Asia/Bangkok" },
    ScriptApp: {
      getService: () => ({ getUrl: () => o.serviceUrl || "https://script.google.com/macros/s/TEST/exec" }),
      getProjectTriggers: () => triggers.map(t => ({ getHandlerFunction: () => t.fn })),
      newTrigger: fn => { const t = { fn }; const b = { timeBased: () => b, everyDays: n => { t.days = n; return b; },
        atHour: h => { t.hour = h; return b; }, inTimezone: z => { t.tz = z; return b; }, create: () => { triggers.push(t); return t; } }; return b; }
    },
    ContentService: {
      createTextOutput: s => ({ s, setMimeType() { return this; }, getContent() { return s; } }),
      MimeType: { JSON: "json", TEXT: "text" }
    }
  };
}

module.exports = { isSecretProp, createServices, formatDate, signed, bytesOf };
