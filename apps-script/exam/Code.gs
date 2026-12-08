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

var SESSION_MS_ = 12 * 3600 * 1000;
var MAIL_NAME_ = 'TransCOM Learning Platform';

function normEmail_(e) { return String(e || '').trim().toLowerCase(); }
function isEmail_(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200; }

/** Admins who need no Staff row: the script owner and Script Property ADMIN_EMAILS (comma list). */
function bootAdmins_() {
  var l = [];
  try { l.push(normEmail_(Session.getEffectiveUser().getEmail())); } catch (e) { /* no owner email */ }
  String(PropertiesService.getScriptProperties().getProperty('ADMIN_EMAILS') || '').split(',').forEach(function (x) {
    x = normEmail_(x);
    if (x) l.push(x);
  });
  return l.filter(function (x) { return x; });
}

/** {email, role, courses, name} for a staff email, or null. */
function staffOf_(email) {
  email = normEmail_(email);
  if (!email) return null;
  var st = table_('Staff').get(email);
  if (bootAdmins_().indexOf(email) > -1) return { email: email, role: 'admin', courses: [], name: st ? String(st.name || '') : '' };
  if (!st || (st.role !== 'admin' && st.role !== 'proctor')) return null;
  return { email: email, role: st.role, courses: json_(st.courses, []), name: String(st.name || '') };
}

/** Signed-in staff for a session token, or null. */
function staffCtx_(token) {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  var s = table_('_sessions').get(hash_(token));
  if (!s || Number(s.expiresAt) < now_()) return null;
  return staffOf_(s.email);
}

/** Admin passes; a proctor only for a course they look after. */
function need_(ctx, courseId) {
  if (!ctx) fail_('signin');
  if (ctx.role === 'admin') return;
  if ((ctx.courses || []).indexOf(String(courseId)) < 0) fail_('forbidden');
}

function cacheJson_(key) { var v = CacheService.getScriptCache().get(key); return v ? json_(v, null) : null; }
function cachePut_(key, obj, sec) { CacheService.getScriptCache().put(key, JSON.stringify(obj), sec); }

ACTIONS.requestCode = { staff: false, fn: function (p) {
  var email = normEmail_(p.email);
  if (!isEmail_(email)) fail_('bad_email');
  var rk = 'codeRate:' + hash_(email);
  var times = (cacheJson_(rk) || []).filter(function (t) { return t > now_() - 3600000; });
  if (times.length && times[times.length - 1] > now_() - 60000) fail_('wait');
  if (times.length >= 5) fail_('too_many');
  times.push(now_());
  cachePut_(rk, times, 3600);
  if (!staffOf_(email)) return { sent: true };
  var code = String(100000 + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000);
  cachePut_('code:' + hash_(email), { h: hash_('code|' + code), tries: 0, exp: now_() + 600000 }, 600);
  MailApp.sendEmail({
    to: email, name: MAIL_NAME_,
    subject: 'รหัสเข้าสู่ระบบ ' + code + ' · Sign-in code ' + code,
    body: 'รหัสเข้าสู่ระบบหน้าผู้ดูแลการสอบของคุณคือ ' + code + '\nใช้ได้ภายใน 10 นาที หากคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร\n\n' +
      'Your sign-in code for the exam staff page is ' + code + '.\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.\n\n' +
      'TransCOM Learning Platform'
  });
  return { sent: true };
} };

ACTIONS.verifyCode = { staff: false, fn: function (p) {
  var email = normEmail_(p.email);
  var key = 'code:' + hash_(email);
  var c = cacheJson_(key);
  if (!c || c.exp < now_()) fail_('code_expired');
  if (c.tries >= 5) fail_('code_locked');
  if (hash_('code|' + String(p.code || '').replace(/\D/g, '')) !== c.h) {
    c.tries++;
    cachePut_(key, c, Math.max(1, Math.ceil((c.exp - now_()) / 1000)));
    fail_(c.tries >= 5 ? 'code_locked' : 'code_wrong');
  }
  CacheService.getScriptCache().remove(key);
  var me = staffOf_(email);
  if (!me) fail_('signin');
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var sessions = table_('_sessions');
  sessions.rows().forEach(function (r) { if (Number(r.expiresAt) < now_()) sessions.remove(r.tokenHash); });
  sessions.insert({ tokenHash: hash_(token), email: email, expiresAt: now_() + SESSION_MS_ });
  return { token: token, me: me };
} };

ACTIONS.logout = { staff: true, fn: function (p, ctx, req) {
  table_('_sessions').remove(hash_(req.token));
  return {};
} };

ACTIONS.me = { staff: true, fn: function (p, ctx) { return ctx; } };

ACTIONS.staffList = { staff: true, roles: ['admin'], fn: function () {
  var boot = bootAdmins_();
  var l = table_('Staff').rows().filter(function (r) { return r.role === 'admin' || r.role === 'proctor'; }).map(function (r) {
    var e = normEmail_(r.email);
    return { email: e, role: boot.indexOf(e) > -1 ? 'admin' : r.role, courses: json_(r.courses, []), name: String(r.name || ''), fixed: boot.indexOf(e) > -1 };
  });
  boot.forEach(function (e) {
    if (!l.some(function (x) { return x.email === e; })) l.unshift({ email: e, role: 'admin', courses: [], name: '', fixed: true });
  });
  return l;
} };

ACTIONS.saveStaff = { staff: true, roles: ['admin'], fn: function (p, ctx) {
  var email = normEmail_(p.email);
  if (!isEmail_(email)) fail_('bad_email');
  var role = String(p.role || '');
  if (['admin', 'proctor', 'none'].indexOf(role) < 0) fail_('bad_role');
  var t = table_('Staff');
  if (role === 'none') {
    t.remove(email);
    dropSessions_(email);
  } else {
    var courses = (Array.isArray(p.courses) ? p.courses : []).map(String).filter(function (x) { return /^[A-Za-z0-9_-]{1,40}$/.test(x); });
    var row = { email: email, role: role, courses: courses, name: String(p.name || '').slice(0, 100) };
    if (t.get(email)) t.update(email, row);
    else t.insert(Object.assign(row, { addedBy: ctx.email, addedAt: now_() }));
  }
  log_(ctx.email, 'saveStaff', email, { role: role, courses: p.courses });
  return {};
} };

/** Ends every session of one email. */
function dropSessions_(email) {
  var s = table_('_sessions');
  s.rows().forEach(function (r) { if (normEmail_(r.email) === email) s.remove(r.tokenHash); });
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
