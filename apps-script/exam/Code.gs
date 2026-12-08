/**
 * TransCOM Learning Platform — exam system backend (Google Apps Script Web App).
 * One file: paste it into the Apps Script editor of the exam Sheet, run setup() once, deploy as a Web App
 * (execute as: me · who has access: anyone). See README.md in this folder (Thai).
 * Called by the site with POST, Content-Type text/plain, body {action, payload, token?}.
 * No personal data, keys or IDs live in this file: they are in the Sheet and in Script Properties.
 */

/* ===================================================================== core */

var TZ_ = 'Asia/Bangkok';

/** Sheet layout: one header row each. JSON columns hold JSON text; times are ms numbers. */
var SHEETS = {
  Courses: ['id', 'nameTh', 'nameEn', 'organiser', 'startDate', 'endDate', 'deleteAfter', 'state', 'createdBy', 'createdAt'],
  Exams: ['id', 'courseId', 'kind', 'titleTh', 'titleEn', 'introTh', 'introEn', 'minutes', 'closeAt', 'passRule', 'showScore', 'showAnswers',
    'shuffleQuestions', 'shuffleOptions', 'state', 'openedAt', 'copiedFrom', 'sharedCode', 'sharedOn', 'updatedAt'],
  Sections: ['id', 'examId', 'order', 'titleTh', 'titleEn', 'introTh', 'introEn'],
  Questions: ['id', 'examId', 'sectionId', 'order', 'type', 'textTh', 'textEn', 'media', 'options', 'key', 'points', 'guide', 'explainTh', 'explainEn'],
  Candidates: ['id', 'courseId', 'name', 'email', 'org', 'codeHash', 'codeLast4', 'sentAt', 'source', 'confirmed', 'createdAt'],
  Attempts: ['id', 'candidateId', 'examId', 'n', 'startedAt', 'dueAt', 'submittedAt', 'answers', 'order', 'auto', 'manual', 'total', 'max', 'result',
    'state', 'leaves', 'retake'],
  Grants: ['id', 'candidateId', 'examId', 'kind', 'minutes', 'by', 'at', 'reason', 'used'],
  Staff: ['email', 'role', 'courses', 'name', 'addedBy', 'addedAt'],
  Log: ['at', 'email', 'action', 'target', 'detail'],
  ErrorLog: ['at', 'ref', 'action', 'message', 'stack'],
  _sessions: ['tokenHash', 'email', 'expiresAt']
};
/** The column that identifies a row (for update/remove). */
var KEYS_ = { Staff: 'email', _sessions: 'tokenHash' };

/**
 * Every action: name → {staff: bool, roles?: [...], fn(payload, ctx)}.
 * staff actions need a signed-in staff token; ctx = {email, role, courses}.
 */
var ACTIONS = {};

function doGet() {
  return ContentService.createTextOutput('TransCOM exam API — this address is used by the website only.')
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e && e.postData && e.postData.contents); } catch (err) { req = null; }
  if (!req || typeof req !== 'object') return out_({ ok: false, error: 'bad_request' });
  var name = String(req.action || '');
  var a = Object.prototype.hasOwnProperty.call(ACTIONS, name) ? ACTIONS[name] : null;
  if (!a) return out_({ ok: false, error: 'unknown_action' });
  try {
    var ctx = null;
    if (a.staff) {
      ctx = staffCtx_(req.token);
      if (!ctx) fail_('signin');
      if (a.roles && a.roles.indexOf(ctx.role) < 0) fail_('forbidden');
    }
    var payload = req.payload && typeof req.payload === 'object' ? req.payload : {};
    var data = a.fn(payload, ctx, req);
    return out_({ ok: true, data: data === undefined ? null : data });
  } catch (err) {
    if (err && err.code) return out_({ ok: false, error: String(err.code) });
    return out_({ ok: false, error: 'server', ref: logError_(name, err) });
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Throw an error the client is told about by name. */
function fail_(code) {
  var e = new Error(code);
  e.code = code;
  throw e;
}

/** Unexpected error: a row in ErrorLog (action, message, stack — never the request) and a reference for the person. */
function logError_(action, err) {
  var ref = 'E-' + Utilities.formatDate(new Date(now_()), TZ_, 'yyMMdd') + '-' + randomCode_(4);
  try {
    table_('ErrorLog').insert({
      at: now_(), ref: ref, action: String(action).slice(0, 60),
      message: String(err && err.message || err).slice(0, 500),
      stack: String(err && err.stack || '').slice(0, 2000)
    });
  } catch (e2) { /* the error log must never hide the answer */ }
  return ref;
}

function now_() { return Date.now(); }

function id_(prefix) { return prefix + Utilities.getUuid().replace(/-/g, '').slice(0, 12); }

var ALPHABET_ = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function randomCode_(n) {
  var s = '', hex = '';
  while (hex.length < n * 2) hex += Utilities.getUuid().replace(/-/g, '');
  for (var i = 0; i < n; i++) s += ALPHABET_.charAt(parseInt(hex.substr(i * 2, 2), 16) % ALPHABET_.length);
  return s;
}

/** Formula escaping: text from people that starts with = + - @ is stored as text. */
function esc_(v) {
  if (typeof v !== 'string') return v;
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}

/** What goes into a cell: formula-escaped text; digit/date-like text kept as text (no lost leading zeros, no dates). */
function cell_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean' || typeof v === 'number') return v;
  if (typeof v === 'object') return JSON.stringify(v);
  var s = String(v);
  if (/^[=+\-@]/.test(s) || /^[\d\s.,:\/]+$/.test(s) && /\d/.test(s)) return "'" + s;
  return s;
}

function sheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(name);
  if (!sh) { setup(); sh = ss.getSheetByName(name); }
  return sh;
}

/** A sheet as a table of objects by header. */
function table_(name) {
  var sh = sheet_(name);
  var key = KEYS_[name] || 'id';
  function head() { return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]; }
  function all() {
    var n = sh.getLastRow();
    if (n < 2) return [];
    var h = head();
    return sh.getRange(2, 1, n - 1, h.length).getValues().map(function (r, i) {
      var o = {};
      h.forEach(function (k, j) { o[k] = r[j]; });
      Object.defineProperty(o, '_row', { value: i + 2, enumerable: false });
      return o;
    });
  }
  function rowOf(id) {
    var l = all();
    for (var i = 0; i < l.length; i++) if (String(l[i][key]) === String(id)) return l[i];
    return null;
  }
  return {
    rows: all,
    find: function (fn) {
      var l = all();
      for (var i = 0; i < l.length; i++) if (fn(l[i])) return l[i];
      return null;
    },
    get: rowOf,
    insert: function (obj) {
      sh.appendRow(head().map(function (k) { return cell_(obj[k]); }));
      return obj;
    },
    update: function (id, patch) {
      var r = rowOf(id);
      if (!r) return null;
      var h = head();
      Object.keys(patch).forEach(function (k) { r[k] = patch[k]; });
      sh.getRange(r._row, 1, 1, h.length).setValues([h.map(function (k) { return cell_(r[k]); })]);
      return r;
    },
    remove: function (id) {
      var r = rowOf(id);
      if (r) sh.deleteRow(r._row);
      return !!r;
    }
  };
}

/** Parse a JSON column; empty or broken → fallback. */
function json_(v, fallback) {
  if (v === '' || v === null || v === undefined) return fallback;
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return fallback; }
}

/** Staff action log (who did what, when). */
function log_(email, action, target, detail) {
  table_('Log').insert({ at: now_(), email: email, action: action, target: target || '', detail: detail ? JSON.stringify(detail).slice(0, 2000) : '' });
}

/** Creates every sheet with its header row; adds missing columns to older sheets. Safe to run again. */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var want = SHEETS[name];
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.appendRow(want);
      sh.setFrozenRows(1);
      if (name.charAt(0) === '_') sh.hideSheet();
      return;
    }
    var have = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
    var missing = want.filter(function (k) { return have.indexOf(k) < 0; });
    if (!missing.length) return;
    var start = have.length + 1;
    if (sh.getMaxColumns() < have.length + missing.length) sh.insertColumnsAfter(sh.getMaxColumns(), have.length + missing.length - sh.getMaxColumns());
    sh.getRange(1, start, 1, missing.length).setValues([missing]);
  });
}

/* ===================================================================== auth */

/** Signed-in staff for a session token, or null. (Sign-in actions: see below.) */
function staffCtx_(token) {
  if (!token || typeof token !== 'string') return null;
  var s = table_('_sessions').get(hash_(token));
  if (!s || Number(s.expiresAt) < now_()) return null;
  var st = table_('Staff').get(String(s.email).toLowerCase());
  if (!st) return null;
  return { email: String(st.email).toLowerCase(), role: st.role, courses: json_(st.courses, []) };
}

/** Salted SHA-256 (hex) for codes and tokens. */
function hash_(s) {
  var p = PropertiesService.getScriptProperties();
  var salt = p.getProperty('SALT');
  if (!salt) { salt = Utilities.getUuid(); p.setProperty('SALT', salt); }
  return hex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + s, Utilities.Charset.UTF_8));
}

function hex_(bytes) {
  return bytes.map(function (b) { var x = (b & 255).toString(16); return x.length < 2 ? '0' + x : x; }).join('');
}
