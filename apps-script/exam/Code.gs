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
  Courses: ['id', 'nameTh', 'nameEn', 'organiser', 'startDate', 'endDate', 'deleteAfter', 'state', 'createdBy', 'createdAt',
    'regCode', 'regOn', 'regUntil', 'certYears', 'certTemplate', 'certLayout'],
  Exams: ['id', 'courseId', 'kind', 'titleTh', 'titleEn', 'introTh', 'introEn', 'minutes', 'closeAt', 'passRule', 'showScore', 'showAnswers',
    'shuffleQuestions', 'shuffleOptions', 'state', 'openedAt', 'copiedFrom', 'sharedCode', 'sharedOn', 'updatedAt', 'certMode', 'officialAt'],
  Sections: ['id', 'examId', 'order', 'titleTh', 'titleEn', 'introTh', 'introEn'],
  Questions: ['id', 'examId', 'sectionId', 'order', 'type', 'textTh', 'textEn', 'media', 'options', 'key', 'points', 'guide', 'explainTh', 'explainEn'],
  Candidates: ['id', 'courseId', 'name', 'email', 'org', 'codeHash', 'codeLast4', 'sentAt', 'source', 'confirmed', 'createdAt'],
  Attempts: ['id', 'candidateId', 'examId', 'n', 'startedAt', 'dueAt', 'submittedAt', 'answers', 'order', 'auto', 'manual', 'total', 'max', 'result',
    'state', 'leaves', 'retake'],
  Grants: ['id', 'candidateId', 'examId', 'kind', 'minutes', 'by', 'at', 'reason', 'used'],
  Staff: ['email', 'role', 'courses', 'name', 'addedBy', 'addedAt', 'invitedAt', 'manages'],
  Log: ['at', 'email', 'action', 'target', 'detail'],
  ErrorLog: ['at', 'ref', 'action', 'message', 'stack'],
  _sessions: ['tokenHash', 'email', 'expiresAt'],
  _passwords: ['email', 'hash', 'setAt'],
  Accounts: ['email', 'name', 'org', 'createdAt', 'source', 'approvedAt', 'mainSub'],
  // Certificates of Achievement (owner 2026-12-17): a copy of what the certificate shows, never cleared by the course purge
  Certificates: ['code', 'courseId', 'examId', 'candidateId', 'email', 'name', 'courseTh', 'courseEn', 'organiser', 'startDate', 'endDate',
    'examTh', 'examEn', 'parts', 'issuedAt', 'expiresAt', 'state', 'revokedAt', 'reason', 'nameRemoved']
};
/** The column that identifies a row (for update/remove). */
var KEYS_ = { Staff: 'email', _sessions: 'tokenHash', _passwords: 'email', Accounts: 'email', Certificates: 'code' };

/**
 * Every action: name → {staff: bool, user?: bool, roles?: [...], fn(payload, ctx, req)}.
 * staff actions need a signed-in staff token; ctx = {email, role, courses}. user actions need any live session; ctx = {email}.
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
  /* Moving servers: Script Property MAINTENANCE=1 stops every change; the public certificate check keeps working */
  if (name !== 'verifyCert' && PropertiesService.getScriptProperties().getProperty('MAINTENANCE') === '1') return out_({ ok: false, error: 'maintenance' });
  try {
    var ctx = null;
    if (a.staff) {
      ctx = staffCtx_(req.token);
      if (!ctx) fail_('signin');
      if (a.roles && a.roles.indexOf(ctx.role) < 0) fail_('forbidden');
    } else if (a.user) {
      ctx = userCtx_(req.token);
      if (!ctx) fail_('signin');
    }
    var payload = req.payload && typeof req.payload === 'object' ? req.payload : {};
    var data = a.fn(payload, ctx, req);
    return out_({ ok: true, data: data === undefined ? null : data });
  } catch (err) {
    if (err && err.code) return out_(err.detail ? { ok: false, error: String(err.code), detail: err.detail } : { ok: false, error: String(err.code) });
    return out_({ ok: false, error: 'server', ref: logError_(name, err) });
  }
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** Throw an error the client is told about by name (detail: a small object the page may show, e.g. which question). */
function fail_(code, detail) {
  var e = new Error(code);
  e.code = code;
  if (detail) e.detail = detail;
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

/** What goes into a cell: text that Sheets could read as a formula, a number (also "2E45"), TRUE/FALSE or a date
 *  ("12/3", "Mar 5") gets a leading ' so it stays exactly as typed. Any text with a digit counts: simpler than
 *  copying Sheets' rules, and the ' is never shown or read back. */
function cell_(v) {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean' || typeof v === 'number') return v;
  var s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@]/.test(s) || /\d/.test(s) || /^\s*(true|false)\s*$/i.test(s)) return "'" + s;
  return s;
}

/** The script lock, taken once per execution: a nested call (e.g. settle_ inside start) reuses it. */
var LOCK_DEPTH_ = 0;
function lock_(ms) {
  var l = null;
  if (!LOCK_DEPTH_) { l = LockService.getScriptLock(); l.waitLock(ms || 30000); }
  LOCK_DEPTH_++;
  return { releaseLock: function () { if (--LOCK_DEPTH_ === 0 && l) l.releaseLock(); } };
}
function locked_(fn) {
  var l = lock_();
  try { return fn(); } finally { l.releaseLock(); }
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
    /** Writes only the patched cells (runs of neighbouring columns together), so a write never puts back
     *  another column read earlier. `id` may be a row object read under the same lock (saves a re-read). */
    update: function (id, patch) {
      var r = id && typeof id === 'object' && id._row ? id : rowOf(id);
      if (!r) return null;
      var h = head(), cols = [];
      Object.keys(patch).forEach(function (k) {
        r[k] = patch[k];
        var j = h.indexOf(k);
        if (j > -1) cols.push(j);
      });
      cols.sort(function (a, b) { return a - b; });
      for (var i = 0; i < cols.length;) {
        var j0 = i;
        while (i + 1 < cols.length && cols[i + 1] === cols[i] + 1) i++;
        sh.getRange(r._row, cols[j0] + 1, 1, i - j0 + 1).setValues([cols.slice(j0, i + 1).map(function (j) { return cell_(r[h[j]]); })]);
        i++;
      }
      return r;
    },
    remove: function (id) {
      var r = rowOf(id);
      if (r) sh.deleteRow(r._row);
      return !!r;
    },
    /** Many upserts and removals with one read (owner 2026-12-13: 100 questions timed out — each get/insert re-read the
     *  sheet, and every read makes Apps Script send the writes queued so far). Existing rows are rewritten whole (merged),
     *  new ones appended in one write, removed ones deleted bottom-up. Call it under the script lock. */
    saveMany: function (objs, removeIds) {
      var h = head(), l = all(), at = {}, fresh = [];
      l.forEach(function (r) { at[String(r[key])] = r; });
      (objs || []).forEach(function (o) {
        var r = at[String(o[key])];
        if (r) {
          var m = Object.assign({}, r, o);
          sh.getRange(r._row, 1, 1, h.length).setValues([h.map(function (k) { return cell_(m[k]); })]);
        } else fresh.push(h.map(function (k) { return cell_(o[k]); }));
      });
      if (fresh.length) sh.getRange(l.length + 2, 1, fresh.length, h.length).setValues(fresh);
      (removeIds || []).map(function (id) { return at[String(id)]; }).filter(Boolean)
        .sort(function (a, b) { return b._row - a._row; }).forEach(function (r) { sh.deleteRow(r._row); });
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
  imagesFolder_();
  pepper_();
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'purgeDue'; });
  if (!has) ScriptApp.newTrigger('purgeDue').timeBased().everyDays(1).atHour(3).inTimezone(TZ_).create();
}

/* ================================================================ retention */

/** Daily (trigger made by setup): for every course past its delete-after day, blank each person's name, email, org and
 *  code, the short and written answers in their attempts, grader notes, grant reasons (also in the Log); scores, results and choice/number answers stay for the
 *  statistics. The course becomes archived. Safe to run again: a run with nothing left to clear changes nothing. */
function purgeDue() { return locked_(purgeDueLocked_); }
function purgeDueLocked_() {
  var today = Utilities.formatDate(new Date(now_()), TZ_, 'yyyy-MM-dd');
  var C = table_('Candidates'), A = table_('Attempts');
  table_('Courses').rows().forEach(function (course) {
    var until = day_(course.deleteAfter);
    if (!until || today <= until) return;
    var people = 0, answers = 0, reasons = 0;
    var cands = C.rows().filter(function (c) { return c.courseId === course.id; });
    var ids = {};
    cands.forEach(function (c) {
      ids[c.id] = true;
      if (str_(c.name) || str_(c.email) || str_(c.org) || str_(c.codeHash)) {
        C.update(c.id, { name: '', email: '', org: '', codeHash: '', codeLast4: '' });
        people++;
      }
    });
    var qsOf = {};
    A.rows().filter(function (a) { return ids[a.candidateId]; }).forEach(function (a) {
      var qs = qsOf[a.examId] || (qsOf[a.examId] = examQuestions_(a.examId)), types = {};
      qs.forEach(function (q) { types[q.id] = q.type; });
      var ans = json_(a.answers, {}) || {}, manual = json_(a.manual, {}) || {}, sc = scoreAttempt_(qs, a), changed = false;
      Object.keys(manual).forEach(function (k) { if (manual[k] && manual[k].note) { manual[k].note = ''; changed = true; } });
      Object.keys(ans).forEach(function (k) {
        var ty = types[k];
        if ((ty === 'short' || ty === 'written' || !ty) && !blank_(ans[k])) {
          ans[k] = ''; changed = true;
          // the points stay: a blank answer would score 0, so the score it had is kept as a fixed mark
          if (sc.per[k] !== undefined && !(manual[k] && typeof manual[k].points === 'number')) manual[k] = { points: sc.per[k], note: '', by: 'purge', at: now_() };
        }
      });
      if (changed) { A.update(a.id, { answers: JSON.stringify(ans), manual: JSON.stringify(manual) }); answers++; }
    });
    var G = table_('Grants');
    G.rows().forEach(function (g) { if (ids[g.candidateId] && str_(g.reason)) { G.update(g, { reason: '' }); reasons++; } });
    var L = table_('Log');
    L.rows().forEach(function (l) {
      if (l.action !== 'grant' || !ids[l.target]) return;
      var d = json_(l.detail, null);
      if (d && d.reason) { delete d.reason; L.update(l, { detail: JSON.stringify(d) }); reasons++; }
    });
    var wasActive = course.state !== 'archived';
    if (wasActive) table_('Courses').update(course.id, { state: 'archived' });
    if (str_(course.regCode) || bool_(course.regOn)) table_('Courses').update(course.id, { regCode: '', regOn: false });
    if (people || answers || reasons || wasActive) log_('system', 'purge', course.id, { people: people, attempts: answers, reasons: reasons });
  });
  purgeCerts_(today);
  purgeAccounts_();
  purgeSessions_();
}

/** Certificates of purged courses (past deleteAfter): once none can be downloaded any more (expired or cancelled), the course's
 *  template goes to the bin and each certificate forgets its holder's email. The name, course and dates stay for the check page
 *  (owner 2026-12-17: an expired certificate still shows the name). A certificate with no end date keeps both. */
function purgeCerts_(today) {
  var Cs = table_('Courses'), C = table_('Certificates'), live = {};
  liveCerts_().forEach(function (r) { live[r.courseId] = true; });
  var gone = {};
  Cs.rows().forEach(function (course) {
    var until = day_(course.deleteAfter);
    if (!until || today <= until || live[course.id]) return;
    gone[course.id] = true;
    if (str_(course.certTemplate)) { trashFile_(str_(course.certTemplate)); Cs.update(course.id, { certTemplate: '' }); log_('system', 'certTemplateGone', course.id, {}); }
  });
  C.rows().forEach(function (r) { if (gone[r.courseId] && str_(r.email)) C.update(r.code, { email: '' }); });
}

/** Daily: expired sessions go in one write (they used to be cleared on every sign-in, which read and rewrote the sheet). */
function purgeSessions_() {
  var S = table_('_sessions'), t = now_();
  var old = S.rows().filter(function (r) { return !(Number(r.expiresAt) > t); }).map(function (r) { return r.tokenHash; });
  if (old.length) S.saveMany([], old);
}

/* ===================================================================== auth */

var SESSION_MS_ = 12 * 3600 * 1000;
var MAIL_NAME_ = 'TransCOM Learning Platform';
var MAIL_GAP_MS_ = 1500;

/* ---------- Branded email layout (same look as the main site's emails: www.prathaitranslation.com Code.gs mailLayout_) ----------
   Table-based HTML with inline styles (Gmail, Outlook, Apple Mail, phones). The plain-text `body` stays as the fallback.
   CONTACT_ = TransCOM's public business contacts — keep in step with js/config.js `contact` (tests/unit/exam-mail.js checks). */
var CONTACT_ = {
  email: 'contact@prathaitranslation.com', phoneDisplay: '080-629-7450', phoneTel: '+66806297450',
  lineId: '@transcomls', lineUrl: 'https://line.me/R/ti/p/@transcomls', hours: 'ทุกวัน 09:00–17:00 น.',
  mainSite: 'https://www.prathaitranslation.com/'
};
var MAIL_FONT_ = 'Sarabun,Tahoma,Arial,sans-serif';

function h_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function mailP_(html, small) {
  return '<p style="margin:0 0 12px' + (small ? ';font-size:13px;color:#566072' : '') + '">' + html + '</p>';
}
function mailH2_(text) {
  return '<h2 style="margin:26px 0 10px;padding-top:18px;border-top:1px solid #d9dee7;font-size:18px;line-height:1.35;color:#01417b;font-family:' +
    MAIL_FONT_ + '">' + h_(text) + '</h2>';
}
/** The code on its own, large, in a gold-edged box (easy to read and to copy). */
function mailCode_(code, label) {
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 16px"><tr>' +
    '<td style="background:#fbf6e9;border:2px solid #c9a040;border-radius:12px;padding:12px 24px;font-family:' + MAIL_FONT_ + '">' +
    '<div style="font-size:13px;color:#7a5710;font-weight:700">' + h_(label) + '</div>' +
    '<div style="font-size:30px;line-height:1.2;font-weight:700;letter-spacing:3px;color:#01417b;font-family:Consolas,Menlo,monospace">' + h_(code) + '</div>' +
    '</td></tr></table>';
}
function mailButton_(label, url) {
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 16px"><tr>' +
    '<td style="background:#01417b;border-radius:999px"><a href="' + h_(url) + '" style="display:inline-block;padding:13px 30px;' +
    'color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;font-family:' + MAIL_FONT_ + '">' + h_(label) + ' →</a></td></tr></table>';
}
function mailRows_(rows) {
  var h = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 16px;border:1px solid #d9dee7;border-radius:12px;border-collapse:separate;overflow:hidden">';
  rows.forEach(function (r, i) {
    var bg = i % 2 ? '#ffffff' : '#f6f8fb';
    h += '<tr><td style="background:' + bg + ';padding:9px 14px;width:38%;color:#566072;font-size:14px;vertical-align:top;font-family:' + MAIL_FONT_ + '">' + h_(r[0]) +
      '</td><td style="background:' + bg + ';padding:9px 14px;font-weight:600;font-size:14px;vertical-align:top;word-break:break-word;font-family:' + MAIL_FONT_ + '">' +
      h_(r[1]) + '</td></tr>';
  });
  return h + '</table>';
}

/** o = { preheader, title, blocks: [html] } → a whole HTML page. */
var MONTHS_TH_ = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
var MONTHS_EN_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'yyyy-MM-dd' (one day or a from–to pair) → '11 ธ.ค. 2569' / '11–15 Dec 2026' ('' when not a date). */
function mailDate_(from, to, th) {
  var a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(from || ''), b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(to || '');
  if (!a) return '';
  var M = th ? MONTHS_TH_ : MONTHS_EN_, y = function (m) { return Number(m[1]) + (th ? 543 : 0); };
  var one = function (m, withYear, withMonth) {
    return Number(m[3]) + (withMonth ? ' ' + M[Number(m[2]) - 1] : '') + (withYear ? ' ' + y(m) : '');
  };
  if (!b || b[0] === a[0]) return one(a, true, true);
  if (a[1] === b[1] && a[2] === b[2]) return one(a, false, false) + '–' + one(b, true, true);
  if (a[1] === b[1]) return one(a, false, true) + ' – ' + one(b, true, true);
  return one(a, true, true) + ' – ' + one(b, true, true);
}

/* Deliverability (owner 2026-12-11: Gmail bounced the invites as likely spam): no hidden preheader text and no links in the
   header or footer — contacts are plain text; a mail carries only the links it needs. `o.preheader` is ignored. */
function mailLayout_(o) {
  var F = MAIL_FONT_, c = CONTACT_, strong = 'color:#ffffff;font-weight:600';
  var h = '';
  h += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eef3f9;padding:24px 12px">' +
    '<tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;border-collapse:separate">';
  // header: navy band with the crest and the platform's name, gold line under it (as the site's hero)
  h += '<tr><td style="background:#01417b;border-radius:16px 16px 0 0;border-bottom:4px solid #c9a040;padding:18px 24px">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td style="padding-right:14px;line-height:0"><img src="' + h_(SITE_) + 'img/crest-160.png" width="56" height="56" alt="" ' +
    'style="display:block;width:56px;height:56px;border:0;background:#ffffff;border-radius:50%"></td>' +
    '<td style="font-family:' + F + ';color:#ffffff"><div style="font-size:22px;font-weight:700;line-height:1.1">TransCOM</div>' +
    '<div style="font-size:15px;color:#e8d29a;line-height:1.3">Learning Platform</div></td></tr></table></td></tr>';
  // card
  h += '<tr><td style="background:#ffffff;padding:28px 28px 8px;font-family:' + F + ';font-size:15px;line-height:1.65;color:#1d2433">';
  h += '<h1 style="margin:0 0 14px;font-size:22px;line-height:1.35;color:#01417b;font-family:' + F + '">' + h_(o.title) + '</h1>';
  (o.blocks || []).forEach(function (b) { h += b; });
  h += '<p style="margin:22px 0 20px;color:#566072">ขอบคุณ · Thank you<br>TransCOM Learning Platform</p></td></tr>';
  // footer (contacts as on the main site's emails)
  h += '<tr><td style="background:#0f1b2e;border-radius:0 0 16px 16px;padding:20px 28px;font-family:' + F + ';font-size:13px;line-height:1.8;color:#b8c4d6">' +
    '<span style="color:#ffffff;font-weight:700;font-size:15px">TransCOM Learning Platform</span> · ภาษาอังกฤษเพื่อการทำงาน<br>' +
    '☎ <span style="' + strong + '">' + h_(c.phoneDisplay) + '</span> &nbsp;·&nbsp; ' +
    'LINE <span style="' + strong + '">' + h_(c.lineId) + '</span> &nbsp;·&nbsp; ' +
    '<span style="' + strong + '">' + h_(c.email) + '</span><br>' +
    '<span style="' + strong + '">' + h_(SITE_.replace(/^https:\/\/|\/$/g, '')) + '</span> &nbsp;·&nbsp; ' +
    '<span style="' + strong + '">' + h_(c.mainSite.replace(/^https:\/\/|\/$/g, '')) + '</span> &nbsp;·&nbsp; ' + h_(c.hours) + '<br>' +
    '<span style="color:#7f8ba0;font-size:12px">อีเมลฉบับนี้ส่งจากระบบอัตโนมัติ หากมีคำถาม ติดต่อ TransCOM ตามช่องทางด้านบน · ' +
    'This email was sent automatically. Contact TransCOM above if you have any questions.</span></td></tr>';
  h += '</table></td></tr></table>';
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    '<body style="margin:0;padding:0;background:#eef3f9">' + h + '</body></html>';
}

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

var STAFF_ROLES_ = ['admin', 'manager', 'proctor'];
/** {email, role, courses, manages, name} for a staff email, or null. courses = every course they may open (proctor of or
 *  manager of); manages = the courses they control (team, cancel). A manager may also create courses (owner 2026-12-09). */
function staffOf_(email) {
  email = normEmail_(email);
  if (!email) return null;
  var k = 'role:' + hash_(email), c = cacheJson_(k);
  if (c) return c.none ? null : c;
  var o = staffRow_(email);
  cachePut_(k, o || { none: true }, ROLE_CACHE_SEC_);
  return o;
}
/** Forget a remembered role: call after every change to that person's Staff row. */
function forgetRole_(email) { CacheService.getScriptCache().remove('role:' + hash_(normEmail_(email))); }
function staffRow_(email) {
  var st = table_('Staff').get(email);
  if (bootAdmins_().indexOf(email) > -1) return { email: email, role: 'admin', courses: [], manages: [], name: st ? String(st.name || '') : '' };
  if (!st || STAFF_ROLES_.indexOf(st.role) < 0) return null;
  var manages = st.role === 'manager' ? json_(st.manages, []) : [];
  var courses = json_(st.courses, []);
  manages.forEach(function (id) { if (courses.indexOf(id) < 0) courses.push(id); });
  return { email: email, role: st.role, courses: courses, manages: manages, name: String(st.name || '') };
}

/* Speed (owner 2026-12-10, part 2): a checked session is remembered for 10 min and a staff role for 5 min (CacheService),
   so most calls read neither _sessions nor Staff. Whatever ends a session (endSession_) or changes a Staff row (forgetRole_)
   forgets it at once; a role typed straight into the sheet takes up to 5 min. */
var SESS_CACHE_SEC_ = 600, ROLE_CACHE_SEC_ = 300;
/** {email, exp} of a live session, or null. */
function sessionOf_(token) {
  if (!token || typeof token !== 'string' || token.length > 200) return null;
  var h = hash_(token), k = 'sess:' + h, c = cacheJson_(k);
  if (!c) {
    var s = table_('_sessions').get(h);
    if (!s) return null;
    c = { email: normEmail_(s.email), exp: Number(s.expiresAt) || 0 };
    if (c.exp > now_()) cachePut_(k, c, Math.max(1, Math.min(SESS_CACHE_SEC_, Math.ceil((c.exp - now_()) / 1000))));
  }
  return c.exp < now_() ? null : c;
}
/** Removes one session row and forgets it. */
function endSession_(S, tokenHash) {
  S.remove(tokenHash);
  CacheService.getScriptCache().remove('sess:' + tokenHash);
}
/** Signed-in staff for a session token, or null. */
function staffCtx_(token) {
  var s = sessionOf_(token);
  return s ? staffOf_(s.email) : null;
}

/** Admin passes; a manager only for a course they manage. */
function needManage_(ctx, courseId) {
  if (!ctx) fail_('signin');
  if (ctx.role === 'admin') return;
  if ((ctx.manages || []).indexOf(String(courseId)) < 0) fail_('forbidden');
}
/** Admin passes; a proctor or manager only for a course they look after. */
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
  if (!known_(email) && !underCap_()) return { sent: true }; // same answer: nobody learns whether an email is known
  var code = String(100000 + parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000);
  cachePut_('code:' + hash_(email), { h: hash_('code|' + code), tries: 0, exp: now_() + 600000 }, 600);
  MailApp.sendEmail({
    to: email, name: MAIL_NAME_,
    subject: 'รหัสยืนยันอีเมล ' + code + ' · Verification code ' + code,
    body: 'รหัสยืนยันอีเมลสำหรับเข้าสู่ระบบสอบของคุณคือ ' + code + '\nใช้ได้ภายใน 10 นาที หากคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร\n\n' +
      'Your code to sign in to the exam system is ' + code + '.\nIt works for 10 minutes. If you did not ask for it, you can ignore this email.\n\n' +
      'TransCOM Learning Platform',
    htmlBody: mailLayout_({
      preheader: 'รหัสยืนยัน ' + code + ' ใช้ได้ภายใน 10 นาที · Verification code, valid for 10 minutes',
      title: 'รหัสยืนยันอีเมล ระบบสอบ',
      blocks: [
        mailCode_(code, 'รหัสยืนยัน · Verification code'),
        mailP_('ใช้ได้ภายใน 10 นาที หากคุณไม่ได้ขอรหัสนี้ ไม่ต้องทำอะไร'),
        mailP_('Your code to sign in to the exam system, or to set a new password. It works for 10 minutes. If you did not ask for it, you can ignore this email.', true)
      ]
    })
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
  var token = newSession_(email);
  cachePut_('fresh:' + hash_(token), 1, FRESH_SEC_); // may set a new password without the old one (forgot password)
  return { token: token, me: meOf_(email) };
} };

/* ---------- passwords (owner 2026-12-08: save the mail quota) ----------
   A person signs in once with an emailed code and sets a password; after that email + password, with no mail.
   Forgot password = sign in with a code again (that session is "fresh" for 15 min) and set a new one.
   Stored in the hidden sheet _passwords as v1$rounds$salt$hex: iterated HMAC-SHA256 keyed with CODE_PEPPER. */
var FRESH_SEC_ = 15 * 60;
var PW_ROUNDS_ = 1000;
var PW_MISSES_ = 5;

function newSession_(email) {
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var sessions = table_('_sessions'); // expired rows are cleared by the daily purge (purgeSessions_)
  sessions.insert({ tokenHash: hash_(token), email: email, expiresAt: now_() + SESSION_MS_ });
  return token;
}
function hasPw_(email) { var r = table_('_passwords').get(normEmail_(email)); return !!(r && String(r.hash || '')); }
function withPw_(me) { return Object.assign({}, me, { hasPassword: hasPw_(me.email) }); }
function pwHash_(pw, salt, rounds) {
  var pep = pepper_(), h = String(pw);
  for (var i = 0; i < rounds; i++) h = hex_(Utilities.computeHmacSha256Signature(salt + '|' + h, pep, Utilities.Charset.UTF_8));
  return h;
}
function pwMake_(pw) {
  var salt = Utilities.getUuid().replace(/-/g, '');
  return 'v1$' + PW_ROUNDS_ + '$' + salt + '$' + pwHash_(pw, salt, PW_ROUNDS_);
}
function pwCheck_(email, pw) {
  var r = table_('_passwords').get(normEmail_(email));
  var parts = String(r && r.hash || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'v1') return false;
  var want = parts[3], got = pwHash_(String(pw), parts[2], Number(parts[1]) || PW_ROUNDS_), diff = want.length ^ got.length;
  for (var i = 0; i < want.length && i < got.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}
function pwMissKey_(email) { return 'pwMiss:' + hash_(normEmail_(email)); }
function pwMisses_(email) { return (cacheJson_(pwMissKey_(email)) || []).filter(function (t) { return t > now_() - FRESH_SEC_ * 1000; }); }
function pwMiss_(email) {
  var l = pwMisses_(email);
  l.push(now_());
  cachePut_(pwMissKey_(email), l, FRESH_SEC_);
  return l.length;
}

ACTIONS.login = { staff: false, fn: function (p) {
  var email = normEmail_(p.email), pw = String(p.password || '');
  if (!isEmail_(email) || !pw || pw.length > 200) fail_('login_invalid');
  if (pwMisses_(email).length >= PW_MISSES_) fail_('password_locked');
  if (!pwCheck_(email, pw)) fail_(pwMiss_(email) >= PW_MISSES_ ? 'password_locked' : 'login_invalid');
  CacheService.getScriptCache().remove(pwMissKey_(email));
  return { token: newSession_(email), me: meOf_(email) };
} };

ACTIONS.setPassword = { staff: true, fn: function (p, ctx, req) {
  var pw = String(p.password || '');
  if (pw.length < 8 || pw.length > 200 || !pw.trim()) fail_('weak_password');
  if (hasPw_(ctx.email) && !CacheService.getScriptCache().get('fresh:' + hash_(req.token))) {
    if (pwMisses_(ctx.email).length >= PW_MISSES_) fail_('password_locked');
    if (!pwCheck_(ctx.email, String(p.current || ''))) { pwMiss_(ctx.email); fail_('current_wrong'); }
  }
  var t = table_('_passwords'), row = { email: ctx.email, hash: pwMake_(pw), setAt: now_() };
  if (t.get(ctx.email)) t.update(ctx.email, row); else t.insert(row);
  var mine = hash_(req.token), s = table_('_sessions');
  s.rows().forEach(function (r) { if (normEmail_(r.email) === ctx.email && r.tokenHash !== mine) endSession_(s, r.tokenHash); });
  log_(ctx.email, 'setPassword', ctx.email);
  return { hasPassword: true };
} };

ACTIONS.logout = { staff: true, fn: function (p, ctx, req) {
  endSession_(table_('_sessions'), hash_(req.token));
  return {};
} };

ACTIONS.me = { staff: true, fn: function (p, ctx) {
  var out = withPw_(ctx), prof = meOf_(ctx.email);
  out.name = prof.name; out.org = prof.org; // what the person set in "my details" wins over the label an admin gave
  out.examinee = liveCands_(ctx.email).length > 0;
  if (ctx.role === 'admin') { try { out.mailQuota = MailApp.getRemainingDailyQuota(); } catch (e) { out.mailQuota = null; } }
  if (ctx.role === 'admin') out.pending = pendingAccounts_().length; // the dashboard menu shows "waiting for approval (n)"
  return out;
} };

ACTIONS.staffList = { staff: true, roles: ['admin'], fn: function () {
  var boot = bootAdmins_();
  var l = table_('Staff').rows().filter(function (r) { return STAFF_ROLES_.indexOf(r.role) > -1; }).map(function (r) {
    var e = normEmail_(r.email);
    return { email: e, role: boot.indexOf(e) > -1 ? 'admin' : r.role, courses: json_(r.courses, []), manages: r.role === 'manager' ? json_(r.manages, []) : [],
      name: String(r.name || ''), fixed: boot.indexOf(e) > -1, hasPassword: hasPw_(e), invitedAt: Number(r.invitedAt) || 0 };
  });
  boot.forEach(function (e) {
    if (!l.some(function (x) { return x.email === e; })) l.unshift({ email: e, role: 'admin', courses: [], manages: [], name: '', fixed: true, hasPassword: hasPw_(e) });
  });
  return l;
} };

ACTIONS.saveStaff = { staff: true, roles: ['admin'], fn: function (p, ctx) {
  var email = normEmail_(p.email);
  if (!isEmail_(email)) fail_('bad_email');
  var role = String(p.role || '');
  if (['admin', 'manager', 'proctor', 'none'].indexOf(role) < 0) fail_('bad_role');
  var t = table_('Staff');
  if (role === 'none') {
    t.remove(email);
    dropSessions_(email);
    // an examinee or a self sign-up keeps their account (back to examinee / pending); a staff-only person loses the password
    var keeps = liveCands_(email).length || table_('Accounts').get(email);
    if (!keeps && table_('_passwords').get(email)) table_('_passwords').remove(email);
  } else {
    var courses = (Array.isArray(p.courses) ? p.courses : []).map(String).filter(function (x) { return /^[A-Za-z0-9_-]{1,40}$/.test(x); });
    // the admin's form ticks one list: the courses a manager manages, or the courses a proctor looks after
    var row = { email: email, role: role, courses: role === 'manager' ? [] : courses, manages: role === 'manager' ? courses : [], name: String(p.name || '').slice(0, 100) };
    if (t.get(email)) t.update(email, row);
    else t.insert(Object.assign(row, { addedBy: ctx.email, addedAt: now_() }));
  }
  forgetRole_(email);
  if (role !== 'none' && table_('Accounts').get(email)) table_('Accounts').update(email, { approvedAt: now_() }); // a sign-up approved
  var out = { invited: false };
  if (p.invite && role !== 'none') { // owner 2026-12-09: the system emails the invite; a failed mail never undoes the save
    try {
      var r = t.get(email);
      MailApp.sendEmail(staffInviteMail_({ email: email, name: str_(r && r.name) }, role, role === 'admin' ? null : staffOf_(email).courses, hasPw_(email)));
      t.update(email, { invitedAt: now_() });
      out.invited = true;
    } catch (e) { out.mailFailed = true; }
  }
  log_(ctx.email, 'saveStaff', email, { role: role, courses: p.courses, invited: out.invited });
  return out;
} };

/** Invite to a proctor / admin: role, their courses (name, organiser, dates; null = every course) and how to sign in. No code. */
function staffInviteMail_(person, role, courseIds, hasPw) {
  var link = SITE_ + '#login', admin = role === 'admin', mgr = role === 'manager';
  var roleTh = admin ? 'ผู้ดูแลระบบ' : mgr ? 'หน่วยงานควบคุมหลักสูตร' : 'ผู้คุมสอบ', roleEn = admin ? 'Administrator' : mgr ? 'Course manager' : 'Proctor';
  var courses = courseIds ? table_('Courses').rows().filter(function (c) { return courseIds.indexOf(String(c.id)) > -1; }) : [];
  var lineTh = function (c) {
    var d = mailDate_(day_(c.startDate), day_(c.endDate), true);
    return (str_(c.nameTh) || str_(c.nameEn)) + (str_(c.organiser) ? ' (ผู้จัดอบรม: ' + str_(c.organiser) + ')' : '') + (d ? ' ' + d : '');
  };
  var lineEn = function (c) {
    var d = mailDate_(day_(c.startDate), day_(c.endDate), false);
    return (str_(c.nameEn) || str_(c.nameTh)) + (str_(c.organiser) ? ' (organiser: ' + str_(c.organiser) + ')' : '') + (d ? ', ' + d : '');
  };
  var allTh = 'ทุกหลักสูตร', allEn = 'every course';
  var listTh = admin ? [allTh] : courses.length ? courses.map(lineTh) : ['ยังไม่ได้กำหนดหลักสูตร'];
  var listEn = admin ? [allEn] : courses.length ? courses.map(lineEn) : ['no course yet'];
  var rowsTh = [['บทบาท', roleTh]], rowsEn = [['Role', roleEn]];
  if (mgr) {
    rowsTh.push(['สิทธิ์', 'สร้างหลักสูตรใหม่ แก้ไขหรือยกเลิกหลักสูตรของหน่วยงาน และเพิ่มหรือลดผู้คุมสอบได้เอง']);
    rowsEn.push(['Rights', 'Create courses, edit or cancel your courses, and add or remove their proctors yourself']);
  }
  listTh.forEach(function (x, i) { rowsTh.push([i ? '' : 'หลักสูตร', x]); });
  listEn.forEach(function (x, i) { rowsEn.push([i ? '' : (listEn.length > 1 ? 'Courses' : 'Course'), x]); });
  var stepsTh = hasPw ? 'เข้าสู่ระบบด้วยอีเมลนี้และรหัสผ่านเดิมของคุณ'
    : 'ครั้งแรก: กด “รับรหัสทางอีเมล” ใส่อีเมลนี้ กรอกรหัส 6 หลักที่ได้รับทางอีเมล แล้วตั้งรหัสผ่าน ครั้งต่อไปใช้อีเมลกับรหัสผ่าน';
  var stepsEn = hasPw ? 'Sign in with this email and your existing password.'
    : 'First time: choose “Get a code by email”, enter this email, type the 6-digit code we email you, then set a password. ' +
      'After that, sign in with your email and password.';
  var dear = person.name || person.email;
  var plain = function (rows) { return rows.map(function (r) { return (r[0] ? r[0] + ': ' : '    ') + r[1]; }).join('\n'); };
  return {
    to: person.email, name: MAIL_NAME_,
    subject: 'คำเชิญเป็น' + roleTh + ' ระบบสอบ TransCOM · You are invited as ' + roleEn.toLowerCase(),
    body: 'เรียน ' + dear + '\n\n' +
      'คุณได้รับเชิญเป็น' + roleTh + 'ในระบบสอบ TransCOM Learning Platform\n' + plain(rowsTh) + '\n\n' +
      'เข้าสู่ระบบที่ ' + link + '\n' + stepsTh + '\n\n' +
      '———\n\n' +
      'Dear ' + dear + ',\n\n' +
      'You are invited as ' + roleEn.toLowerCase() + ' in the TransCOM Learning Platform exam system.\n' + plain(rowsEn) + '\n\n' +
      'Sign in at ' + link + '\n' + stepsEn + '\n\n' +
      'TransCOM Learning Platform',
    htmlBody: mailLayout_({
      preheader: 'คำเชิญเป็น' + roleTh + ' ระบบสอบ · You are invited as ' + roleEn.toLowerCase(),
      title: 'คำเชิญเป็น' + roleTh,
      blocks: [
        mailP_('เรียน ' + h_(dear)),
        mailP_('คุณได้รับเชิญเป็น' + roleTh + 'ในระบบสอบ TransCOM Learning Platform'),
        mailRows_(rowsTh),
        mailButton_('เข้าสู่ระบบ · Sign in', link),
        mailP_(h_(stepsTh)),
        mailP_('หรือเปิด <a href="' + h_(link) + '" style="color:#01417b">' + h_(link) + '</a>', true),
        mailH2_('In English'),
        mailP_('Dear ' + h_(dear) + ','),
        mailP_('You are invited as ' + h_(roleEn.toLowerCase()) + ' in the TransCOM Learning Platform exam system.'),
        mailRows_(rowsEn),
        mailP_(h_(stepsEn))
      ]
    })
  };
}

/** Ends every session of one email. */
function dropSessions_(email) {
  var s = table_('_sessions');
  s.rows().forEach(function (r) { if (normEmail_(r.email) === email) endSession_(s, r.tokenHash); });
}

/* ---------- one sign-in for staff and examinees (owner 2026-12-09) ----------
   Anyone may sign up with an emailed code; the category is worked out at sign-in, never stored twice:
   admin / proctor (Staff sheet, script owner, ADMIN_EMAILS) · examinee (their email is a candidate in a live course) ·
   pending (signed up themselves, none of the above: sees no course, exam or candidate data until an admin decides).
   Accounts holds what sign-up and the first-visit step collect; passwords and sessions stay in _passwords / _sessions. */
var CODES_DAY_CAP_ = 30;
var PENDING_DAYS_ = 90;

/** The email of a live session, or null. */
function sessionEmail_(token) {
  var s = sessionOf_(token);
  return s ? s.email : null;
}
function userCtx_(token) { var e = sessionEmail_(token); return e ? { email: e } : null; }

/** Candidate rows of an email in courses that are not archived. */
function liveCands_(email) {
  email = normEmail_(email);
  if (!email) return [];
  var courses = {};
  table_('Courses').rows().forEach(function (c) { courses[c.id] = c; });
  return table_('Candidates').rows().filter(function (r) {
    var c = courses[r.courseId];
    return normEmail_(r.email) === email && c && c.state !== 'archived';
  });
}
/** Staff, a candidate in a live course, or an account: their codes never count toward the daily cap. */
function known_(email) { return !!(staffOf_(email) || table_('Accounts').get(email) || liveCands_(email).length); }
/** One more code to an unknown email today? (30 a day overall; counted in Script Property CODES_DAY = "yyyy-MM-dd:n") */
function underCap_() {
  return locked_(function () {
    var p = PropertiesService.getScriptProperties(), day = Utilities.formatDate(new Date(now_()), TZ_, 'yyyy-MM-dd');
    var v = String(p.getProperty('CODES_DAY') || '').split(':'), n = v[0] === day ? Number(v[1]) || 0 : 0;
    if (n >= CODES_DAY_CAP_) return false;
    p.setProperty('CODES_DAY', day + ':' + (n + 1));
    return true;
  });
}

/** Who someone is, for the page: {email, name, org, category, examinee, hasPassword, role?, courses?}. */
function meOf_(email) {
  email = normEmail_(email);
  var st = staffOf_(email), acc = table_('Accounts').get(email), cands = liveCands_(email);
  var out = { email: email, name: str_(acc && acc.name) || (st && st.name) || str_(cands[0] && cands[0].name),
    org: str_(acc && acc.org) || str_(cands[0] && cands[0].org),
    category: st ? st.role : cands.length ? 'examinee' : 'pending', examinee: cands.length > 0, hasPassword: hasPw_(email) };
  if (st) { out.role = st.role; out.courses = st.courses; out.manages = st.manages; }
  return out;
}

ACTIONS.whoami = { user: true, fn: function (p, ctx) { return meOf_(ctx.email); } };

/** Name, organisation and password, in one go: after self sign-up / a forgotten password (a session from an emailed
 *  code), or on the first visit with an invite code ({code}; only while that email has no password: a code never resets one). */
ACTIONS.setupAccount = { fn: function (p, ctx, req) {
  var email, source, token = null;
  if (p.code) {
    var cand = byCode_(p.code);
    email = normEmail_(cand.email);
    if (!isEmail_(email)) fail_('no_email');
    if (hasPw_(email)) fail_('has_account');
    source = 'code';
  } else {
    email = sessionEmail_(req.token);
    if (!email) fail_('signin');
    if (hasPw_(email) && !CacheService.getScriptCache().get('fresh:' + hash_(req.token))) fail_('has_account');
    token = req.token;
    source = 'self';
  }
  var name = str_(p.name, 100).trim().replace(/\s+/g, ' '), org = str_(p.org, 150).trim().replace(/\s+/g, ' ');
  var pw = String(p.password || '');
  if (!name) fail_('bad_name');
  if (pw.length < 8 || pw.length > 200 || !pw.trim()) fail_('weak_password');
  return locked_(function () {
    var A = table_('Accounts'), had = A.get(email);
    if (had) A.update(email, { name: name, org: org });
    else A.insert({ email: email, name: name, org: org, createdAt: now_(), source: source, approvedAt: '' });
    var P = table_('_passwords'), row = { email: email, hash: pwMake_(pw), setAt: now_() };
    if (P.get(email)) P.update(email, row); else P.insert(row);
    var keep = token ? hash_(token) : '', S = table_('_sessions');
    S.rows().forEach(function (r) { if (normEmail_(r.email) === email && r.tokenHash !== keep) endSession_(S, r.tokenHash); });
    if (!token) token = newSession_(email);
    log_(email, 'setupAccount', email, { source: had ? 'update' : source });
    return { token: token, me: meOf_(email) };
  });
} };

/** "My details": anyone signed in changes their own name and organisation (Accounts; the Staff label too, so the team
 *  lists show the same name). Password and email are not changed here. */
/* ---------- sign in with the TransCOM account (shared accounts, owner 2026-12-18; contract docs/contracts/account-v1) ----------
   The main site gives the browser a one-time code (?code=&state=); this server redeems it server-to-server with the secret
   (Script Property SSO_SECRET_LEARN) at MAIN_API_URL and gets {sub, email, name}. The person is matched by Accounts.mainSub
   first, then by email. Roles never come from the main site. Off until both properties are set (sso_off). */
var SSO_CLIENT_ = 'learn';
var SSO_MAX_HOUR_ = 300;
ACTIONS.ssoLogin = { staff: false, fn: function (p) {
  var props = PropertiesService.getScriptProperties();
  var url = String(props.getProperty('MAIN_API_URL') || ''), secret = String(props.getProperty('SSO_SECRET_LEARN') || '');
  if (!/^https:\/\//.test(url) || secret.length < 32) fail_('sso_off');
  var code = String(p.code || '');
  if (!/^[0-9a-f]{32}$/.test(code)) fail_('sso_code_invalid');
  var hk = 'ssoN:' + Math.floor(now_() / 3600000), n = Number(CacheService.getScriptCache().get(hk) || 0);
  if (n >= SSO_MAX_HOUR_) fail_('busy');
  CacheService.getScriptCache().put(hk, String(n + 1), 3600);
  var res;
  try {
    var r = UrlFetchApp.fetch(url, { method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      payload: JSON.stringify({ action: 'ssoRedeem', v: 1, client: SSO_CLIENT_, secret: secret, code: code }) });
    res = json_(r.getContentText(), null);
  } catch (e) { fail_('sso_unreachable'); }
  if (!res || !res.ok) fail_(res && res.error === 'busy' ? 'busy' : res && res.error === 'sso_bad_client' ? 'sso_off' : 'sso_code_invalid');
  var u = res.v === 1 && res.user;
  var sub = String(u && u.sub || ''), email = normEmail_(u && u.email), name = str_(u && u.name).slice(0, 120);
  if (!/^[1-9][0-9]{6}$/.test(sub) || !isEmail_(email) || !(u.emailVerified === true)) fail_('sso_code_invalid');
  var moved = locked_(function () {
    var A = table_('Accounts'), bySub = null, from = '';
    A.rows().forEach(function (r) { if (String(r.mainSub || '') === sub) bySub = r; });
    if (bySub && normEmail_(bySub.email) !== email) {
      from = normEmail_(bySub.email);
      if (A.get(email) || staffOf_(email) || table_('_passwords').get(email)) fail_('sso_email_taken');
      A.update(bySub, { email: email });
      var P = table_('_passwords'), pr = P.get(from);
      if (pr) P.update(pr, { email: email });
      var St = table_('Staff'), sr = St.get(from);
      if (sr) { St.update(sr, { email: email }); forgetRole_(from); forgetRole_(email); }
      var S = table_('_sessions');
      S.rows().forEach(function (r) { if (normEmail_(r.email) === from) endSession_(S, r.tokenHash); });
    }
    var row = A.get(email);
    if (!row) A.insert({ email: email, name: name, org: '', createdAt: now_(), source: 'main', approvedAt: '', mainSub: sub });
    else if (String(row.mainSub || '') !== sub) A.update(row, { mainSub: sub });
    return from;
  });
  log_(email, 'ssoLogin', sub, moved ? 'email ' + moved + ' → ' + email : '');
  return { token: newSession_(email), me: meOf_(email) };
} };

ACTIONS.updateProfile = { user: true, fn: function (p, ctx) {
  var email = normEmail_(ctx.email);
  var name = str_(p.name, 100).trim().replace(/\s+/g, ' '), org = str_(p.org, 150).trim().replace(/\s+/g, ' ');
  if (!name) fail_('bad_name');
  return locked_(function () {
    var A = table_('Accounts');
    if (A.get(email)) A.update(email, { name: name, org: org });
    else A.insert({ email: email, name: name, org: org, createdAt: now_(), source: 'profile', approvedAt: '' });
    var St = table_('Staff');
    if (St.get(email)) { St.update(email, { name: name }); forgetRole_(email); }
    log_(email, 'updateProfile', email, {});
    return meOf_(email);
  });
} };

/** Sign-ups waiting for an admin: accounts that are neither staff nor in a live course. */
ACTIONS.accounts = { staff: true, roles: ['admin'], fn: function () { return pendingAccounts_(); } };
function pendingAccounts_() {
  return table_('Accounts').rows().filter(function (r) {
    var e = normEmail_(r.email);
    return e && !staffOf_(e) && !liveCands_(e).length;
  }).map(function (r) {
    return { email: normEmail_(r.email), name: str_(r.name), org: str_(r.org), createdAt: num_(r.createdAt), source: str_(r.source) };
  }).sort(function (a, b) { return (a.createdAt || 0) - (b.createdAt || 0); });
}

ACTIONS.removeAccount = { staff: true, roles: ['admin'], fn: function (p, ctx) {
  var email = normEmail_(p.email);
  if (staffOf_(email)) fail_('is_staff');
  return locked_(function () {
    dropAccount_(email);
    log_(ctx.email, 'removeAccount', email);
    return {};
  });
} };
function dropAccount_(email) {
  if (table_('Accounts').get(email)) table_('Accounts').remove(email);
  if (table_('_passwords').get(email)) table_('_passwords').remove(email);
  dropSessions_(email);
}

/** Daily, from purgeDue: accounts of people who are no longer staff and in no live course go, with their password
 *  and sessions — unless the account is a sign-up still waiting for an admin (under 90 days old). */
function purgeAccounts_() {
  var limit = now_() - PENDING_DAYS_ * 86400000, n = 0, keep = {};
  // someone who can still download a certificate keeps their account (owner 2026-12-17: until it expires)
  liveCerts_().forEach(function (r) { keep[normEmail_(r.email)] = true; });
  table_('Accounts').rows().forEach(function (r) {
    var e = normEmail_(r.email);
    if (!e || staffOf_(e) || liveCands_(e).length || keep[e]) return;
    var waiting = str_(r.source) !== 'code' && !str_(r.approvedAt) && Number(r.createdAt) >= limit;
    if (waiting) return;
    dropAccount_(e);
    n++;
  });
  if (n) log_('system', 'purgeAccounts', '', { accounts: n });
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

/* ==================================================================== score */

var TYPES_ = ['choice', 'truefalse', 'multi', 'number', 'short', 'written'];
var AUTO_ = ['choice', 'truefalse', 'multi', 'number', 'short'];

/** Short answers: lower case, trimmed, single spaces, no final . ! ? 。 */
function normShort_(s) {
  return String(s === undefined || s === null ? '' : s).normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ').replace(/[.!?。]+$/, '').trim();
}

function blank_(a) {
  return a === undefined || a === null || a === '' || (Array.isArray(a) && !a.length);
}

/** {points, max}: points null = waits for a person (only a written answer that is not blank). */
function scoreQuestion_(q, a) {
  var max = Number(q.points) || 0, key = q.key, ok = false;
  if (q.type === 'written') return { points: blank_(a) ? 0 : null, max: max };
  if (blank_(a)) return { points: 0, max: max };
  if (q.type === 'choice' || q.type === 'truefalse') ok = String(a) === String(key);
  else if (q.type === 'multi') {
    if (Array.isArray(a) && Array.isArray(key)) {
      var x = a.map(String).sort(), y = key.map(String).sort();
      ok = x.length === y.length && x.every(function (v, i) { return v === y[i]; });
    }
  } else if (q.type === 'number') {
    var n = typeof a === 'number' ? a : Number(String(a).replace(',', '.'));
    ok = isFinite(n) && key && Math.abs(n - Number(key.value)) <= (Number(key.tol) || 0) + 1e-9;
  } else if (q.type === 'short') {
    var want = (key || []).map(normShort_);
    ok = want.indexOf(normShort_(a)) > -1;
  }
  return { points: ok ? max : 0, max: max };
}

/** {auto, per, total, max, pendingCount}; manual[qid].points overrides auto for that question. */
function scoreAttempt_(questions, attempt) {
  var answers = json_(attempt.answers, {}) || {}, manual = json_(attempt.manual, {}) || {};
  var auto = {}, per = {}, total = 0, max = 0, pending = 0;
  questions.forEach(function (q) {
    var sc = scoreQuestion_(q, answers[q.id]);
    auto[q.id] = sc.points;
    max += sc.max;
    var m = manual[q.id];
    var p = m && typeof m.points === 'number' ? m.points : sc.points;
    if (p === null) pending++;
    else { per[q.id] = p; total += p; }
  });
  return { auto: auto, per: per, total: Math.round(total * 100) / 100, max: max, pendingCount: pending };
}

var RULE_TYPES_ = ['score', 'count', 'percent'];

/** One rule {type, value} against a total, a maximum and a count of full-mark questions. */
function ruleOk_(rule, total, max, full) {
  var v = Number(rule.value) || 0;
  if (rule.type === 'score') return total >= v - 1e-9;
  if (rule.type === 'percent') return max > 0 && total * 100 / max >= v - 1e-9;
  if (rule.type === 'count') return full >= v;
  return true;
}
function fullMarks_(sc, questions) {
  return questions.filter(function (q) { return sc.per[q.id] !== undefined && sc.per[q.id] >= Number(q.points); }).length;
}
/** The per-section rules of a pass rule, or null when it has none (owner 2026-12-12, option ข.). */
function secRules_(rule) {
  var s = rule && rule.sections;
  return s && typeof s === 'object' && !Array.isArray(s) && Object.keys(s).length ? s : null;
}
/** {sectionId: {total, max, full, n, ok}} for each section that has a rule; ok null while an answer there waits for marking. */
function sectionResults_(rule, sc, questions) {
  var secs = secRules_(rule);
  if (!secs) return null;
  var out = {};
  Object.keys(secs).forEach(function (sid) {
    var sq = (questions || []).filter(function (q) { return q.sectionId === sid; });
    var total = 0, max = 0, waiting = false;
    sq.forEach(function (q) {
      max += Number(q.points) || 0;
      if (sc.per[q.id] === undefined) waiting = true; // scoreAttempt_ leaves out only answers waiting for marking
      else total += sc.per[q.id];
    });
    total = Math.round(total * 100) / 100;
    var full = fullMarks_(sc, sq);
    out[sid] = { total: total, max: max, full: full, n: sq.length, ok: waiting ? null : ruleOk_(secs[sid], total, max, full) };
  });
  return out;
}

/** pass | fail | pending | none. Overall rule (if any) and every section rule must pass. */
function passOf_(rule, sc, questions) {
  var all = !!rule && RULE_TYPES_.indexOf(rule.type) > -1, secs = secRules_(rule);
  if (!all && !secs) return 'none';
  if (sc.pendingCount > 0) return 'pending';
  var ok = !all || ruleOk_(rule, sc.total, sc.max, fullMarks_(sc, questions || []));
  if (ok && secs) {
    var res = sectionResults_(rule, sc, questions);
    ok = Object.keys(res).every(function (k) { return res[k].ok; });
  }
  return ok ? 'pass' : 'fail';
}

/* =================================================================== author */

function bool_(v) { return v === true || v === 'TRUE' || v === 'true'; }
function num_(v) { return v === '' || v === null || v === undefined ? '' : Number(v); }
function str_(v, max) { return String(v === undefined || v === null ? '' : v).slice(0, max || 3000); }
function okId_(v) { return typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v); }

function courseObj_(r) {
  return { id: r.id, nameTh: str_(r.nameTh), nameEn: str_(r.nameEn), organiser: str_(r.organiser), startDate: day_(r.startDate),
    endDate: day_(r.endDate), deleteAfter: day_(r.deleteAfter), state: r.state || 'active', createdBy: r.createdBy, createdAt: num_(r.createdAt),
    reg: { on: bool_(r.regOn), until: num_(r.regUntil), code: str_(r.regCode) ? prettyCode_(str_(r.regCode)) : '' },
    certYears: num_(r.certYears), hasTemplate: !!str_(r.certTemplate), certLayout: cleanCertLayout_(json_(r.certLayout, null)) };
}
/** yyyy-MM-dd from text or a Date the sheet made. */
function day_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ_, 'yyyy-MM-dd');
  return str_(v, 10);
}
function examObj_(r) {
  return { id: r.id, courseId: r.courseId, kind: r.kind, titleTh: str_(r.titleTh), titleEn: str_(r.titleEn), introTh: str_(r.introTh),
    introEn: str_(r.introEn), minutes: Number(r.minutes) || 0, closeAt: num_(r.closeAt), passRule: json_(r.passRule, { type: 'none' }),
    showScore: bool_(r.showScore), showAnswers: bool_(r.showAnswers), shuffleQuestions: bool_(r.shuffleQuestions),
    shuffleOptions: bool_(r.shuffleOptions), state: r.state || 'draft', openedAt: num_(r.openedAt), copiedFrom: str_(r.copiedFrom),
    sharedOn: bool_(r.sharedOn), hasShared: !!r.sharedCode, updatedAt: num_(r.updatedAt),
    certMode: CERT_MODES_.indexOf(str_(r.certMode)) > -1 ? str_(r.certMode) : 'none', officialAt: num_(r.officialAt) };
}
function sectionObj_(r) {
  return { id: r.id, examId: r.examId, order: Number(r.order) || 0, titleTh: str_(r.titleTh), titleEn: str_(r.titleEn), introTh: str_(r.introTh), introEn: str_(r.introEn) };
}
function questionObj_(r) {
  return { id: r.id, examId: r.examId, sectionId: r.sectionId, order: Number(r.order) || 0, type: r.type, textTh: str_(r.textTh), textEn: str_(r.textEn),
    media: json_(r.media, {}) || {}, options: json_(r.options, []) || [], key: json_(r.key, null), points: Number(r.points) || 0,
    guide: str_(r.guide), explainTh: str_(r.explainTh), explainEn: str_(r.explainEn) };
}
/** A question as it goes into the sheet: the key always as JSON text (a bare "a" would not read back). */
function qRow_(q) { return Object.assign({}, q, { key: JSON.stringify(q.key === undefined ? null : q.key) }); }
function byOrder_(a, b) { return a.order - b.order; }

function examRow_(id) {
  var r = table_('Exams').get(id);
  if (!r) fail_('not_found');
  return r;
}
/** Exam + sections + questions (with keys) in order. */
function examFull_(id) {
  var e = examObj_(examRow_(id));
  return {
    exam: e,
    sections: table_('Sections').rows().filter(function (r) { return r.examId === id; }).map(sectionObj_).sort(byOrder_),
    questions: examQuestions_(id)
  };
}
function examQuestions_(id) {
  var secs = {};
  table_('Sections').rows().forEach(function (r) { if (r.examId === id) secs[r.id] = Number(r.order) || 0; });
  return table_('Questions').rows().filter(function (r) { return r.examId === id; }).map(questionObj_)
    .sort(function (a, b) { return (secs[a.sectionId] || 0) - (secs[b.sectionId] || 0) || a.order - b.order; });
}

/** A YouTube link or id → the 11-character id; '' stays ''; anything else → bad_video. */
function youtubeId_(v) {
  v = String(v || '').trim();
  if (!v) return '';
  if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
  var m = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/|youtube-nocookie\.com\/embed\/)([A-Za-z0-9_-]{11})(?:[?&#\/].*)?$/.exec(v);
  if (!m) fail_('bad_video');
  return m[1];
}
function imageUrl_(v) {
  v = String(v || '').trim();
  if (!v) return '';
  if (!/^https:\/\/[^\s"'<>]+$/.test(v) || v.length > 500) fail_('bad_image');
  return v;
}
function media_(m) {
  m = m && typeof m === 'object' ? m : {};
  var out = {}, img = imageUrl_(m.image), vid = youtubeId_(m.video);
  if (img) out.image = img;
  if (vid) out.video = vid;
  return out;
}

/** Checks a key for a question's type and options; returns the clean key or throws bad_question. */
function cleanKey_(type, key, options, n) {
  var ids = (options || []).map(function (o) { return o.id; });
  var bad = function (why) { fail_('bad_question', { n: n, why: why }); };
  if (type === 'written') return null;
  if (type === 'choice' || type === 'truefalse') {
    if (ids.indexOf(String(key)) < 0) bad('key');
    return String(key);
  }
  if (type === 'multi') {
    if (!Array.isArray(key) || !key.length) bad('key');
    var k = key.map(String).filter(function (x, i, a) { return a.indexOf(x) === i; });
    if (k.some(function (x) { return ids.indexOf(x) < 0; })) bad('key');
    return k;
  }
  if (type === 'number') {
    var v = key && typeof key === 'object' ? Number(key.value) : Number(key);
    var tol = key && typeof key === 'object' && key.tol !== undefined && key.tol !== '' ? Number(key.tol) : 0;
    if (!isFinite(v) || !isFinite(tol) || tol < 0) bad('key');
    return { value: v, tol: tol };
  }
  if (type === 'short') {
    var list = (Array.isArray(key) ? key : [key]).map(function (x) { return str_(x, 200).trim(); }).filter(function (x) { return x; });
    if (!list.length || list.length > 30) bad('key');
    return list;
  }
  bad('type');
}

var TF_OPTIONS_ = [{ id: 't', th: 'ถูก', en: 'True' }, { id: 'f', th: 'ผิด', en: 'False' }];

/** A clean question from what the page sent (n = its number, for error messages). */
function cleanQuestion_(q, n) {
  var bad = function (why) { fail_('bad_question', { n: n, why: why }); };
  if (!q || typeof q !== 'object') bad('shape');
  var type = String(q.type || '');
  if (TYPES_.indexOf(type) < 0) bad('type');
  var textTh = str_(q.textTh).trim(), textEn = str_(q.textEn).trim();
  var media = media_(q.media);
  if (!textTh && !textEn && !media.image && !media.video) bad('text');
  var options = [];
  if (type === 'truefalse') options = TF_OPTIONS_;
  else if (type === 'choice' || type === 'multi') {
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 6) bad('options');
    var seen = {};
    options = q.options.map(function (o) {
      var id = String(o && o.id || '');
      if (!/^[a-z0-9]{1,8}$/.test(id) || seen[id]) bad('options');
      seen[id] = 1;
      var opt = { id: id, th: str_(o.th, 500).trim(), en: str_(o.en, 500).trim() };
      var img = imageUrl_(o.image);
      if (img) opt.image = img;
      if (!opt.th && !opt.en && !opt.image) bad('options');
      return opt;
    });
  }
  var points = Number(q.points);
  if (!isFinite(points) || points <= 0 || points > 1000) bad('points');
  return { type: type, textTh: textTh, textEn: textEn, media: media, options: options, key: cleanKey_(type, q.key, options, n),
    points: points, guide: str_(q.guide).trim(), explainTh: str_(q.explainTh).trim(), explainEn: str_(q.explainEn).trim() };
}

function cleanSettings_(p, e) {
  var out = {};
  if (p.minutes !== undefined) {
    var m = Number(p.minutes);
    if (!isFinite(m) || m < 1 || m > 600) fail_('bad_minutes');
    out.minutes = Math.round(m);
  }
  if (p.closeAt !== undefined) {
    if (p.closeAt === '' || p.closeAt === null) out.closeAt = '';
    else { var c = Number(p.closeAt); if (!isFinite(c) || c <= 0) fail_('bad_close'); out.closeAt = c; }
  }
  if (p.passRule !== undefined) {
    var r = p.passRule || { type: 'none' }, t = String(r.type || 'none');
    if (['none', 'score', 'count', 'percent'].indexOf(t) < 0) fail_('bad_rule');
    var v = Number(r.value);
    if (t !== 'none' && (!isFinite(v) || v < 0 || (t === 'percent' && v > 100))) fail_('bad_rule');
    out.passRule = t === 'none' ? { type: 'none' } : { type: t, value: v };
    if (r.sections !== undefined && r.sections !== null) {
      if (typeof r.sections !== 'object' || Array.isArray(r.sections) || Object.keys(r.sections).length > 50) fail_('bad_rule');
      var secs = {};
      Object.keys(r.sections).forEach(function (k) {
        var x = r.sections[k] || {}, st = String(x.type || ''), sv = Number(x.value);
        if (RULE_TYPES_.indexOf(st) < 0 || !isFinite(sv) || sv < 0 || (st === 'percent' && sv > 100)) fail_('bad_rule');
        secs[String(k)] = { type: st, value: sv };
      });
      if (Object.keys(secs).length) out.passRule.sections = secs; // section ids are checked (or mapped) by the caller
    }
  }
  ['showScore', 'showAnswers', 'shuffleQuestions', 'shuffleOptions'].forEach(function (k) { if (p[k] !== undefined) out[k] = !!p[k]; });
  if (p.certMode !== undefined) {
    if (CERT_MODES_.indexOf(String(p.certMode)) < 0) fail_('bad_cert_mode');
    out.certMode = String(p.certMode);
  }
  return out;
}

function courseOfExam_(examId) { return examRow_(examId).courseId; }

/** Recomputes every submitted attempt of an exam (after a key, points or pass-rule change). */
function rescoreExam_(examId) {
  return locked_(function () { // a grade or a late submit must not interleave with the rescore
    var e = examObj_(examRow_(examId)), qs = examQuestions_(examId), t = table_('Attempts'), n = 0;
    t.rows().forEach(function (a) {
      if (a.examId !== examId || a.state !== 'submitted') return;
      var sc = scoreAttempt_(qs, a);
      t.update(a, { auto: sc.auto, total: sc.total, max: sc.max, result: passOf_(e.passRule, sc, qs) });
      n++;
    });
    return n;
  });
}

ACTIONS.courses = { staff: true, fn: function (p, ctx) {
  var exams = table_('Exams').rows(), atts = table_('Attempts').rows(), qs = table_('Questions').rows(), cands = table_('Candidates').rows();
  return table_('Courses').rows().filter(function (c) { return ctx.role === 'admin' || ctx.courses.indexOf(String(c.id)) > -1; }).map(function (c) {
    var o = courseObj_(c);
    o.candidates = cands.filter(function (r) { return r.courseId === c.id; }).length; // dashboard overview
    o.exams = exams.filter(function (e) { return e.courseId === c.id; }).map(function (e) {
      return { id: e.id, kind: e.kind, titleTh: str_(e.titleTh), titleEn: str_(e.titleEn), state: e.state || 'draft', minutes: Number(e.minutes) || 0,
        counts: { questions: qs.filter(function (q) { return q.examId === e.id; }).length,
          started: atts.filter(function (a) { return a.examId === e.id; }).length,
          submitted: atts.filter(function (a) { return a.examId === e.id && a.state === 'submitted'; }).length } };
    });
    return o;
  });
} };

ACTIONS.saveCourse = { staff: true, fn: function (p, ctx) {
  var c = p.course || {};
  var t = table_('Courses');
  var isNew = !c.id;
  if (isNew) { if (ctx.role !== 'admin' && ctx.role !== 'manager') fail_('forbidden'); }
  else { if (!t.get(c.id)) fail_('not_found'); need_(ctx, c.id); }
  var before = isNew ? null : t.get(c.id);
  var re = /^\d{4}-\d{2}-\d{2}$/;
  var row = { nameTh: str_(c.nameTh, 200).trim(), nameEn: str_(c.nameEn, 200).trim(), organiser: str_(c.organiser, 200).trim(),
    startDate: str_(c.startDate, 10), endDate: str_(c.endDate, 10) };
  if (!row.nameTh && !row.nameEn) fail_('bad_name');
  if (!re.test(row.startDate) || !re.test(row.endDate) || row.endDate < row.startDate) fail_('bad_date');
  if (c.deleteAfter) {
    if (!re.test(c.deleteAfter) || c.deleteAfter < row.endDate) fail_('bad_date');
    // a date already past would delete everything that night: refused unless it is the date already saved
    var old = isNew ? '' : day_(t.get(c.id).deleteAfter);
    if (c.deleteAfter !== old && c.deleteAfter < Utilities.formatDate(new Date(now_()), TZ_, 'yyyy-MM-dd')) fail_('bad_delete');
    row.deleteAfter = c.deleteAfter;
  }
  else row.deleteAfter = (Number(row.endDate.slice(0, 4)) + 1) + row.endDate.slice(4);
  if (c.certYears !== undefined) { // how long a certificate stays valid: 0 = no end date; set by the course's managers
    var y = c.certYears === '' ? '' : Number(c.certYears);
    if (y !== '' && (!isFinite(y) || y < 0 || y > 10 || Math.round(y) !== y || typeof c.certYears === 'boolean')) fail_('bad_cert_years');
    if (before && String(y) !== String(num_(before.certYears))) needManage_(ctx, c.id);
    row.certYears = y;
  }
  if (c.state !== undefined && !(before && c.state === (before.state || 'active'))) {
    if (['active', 'archived'].indexOf(c.state) < 0) fail_('bad_state');
    if (!isNew) needManage_(ctx, c.id); // cancelling / reopening: managers and admins
    // reopening after the delete-after day: the data is gone (or goes tonight), so no
    if (!isNew && c.state === 'active' && day_(before.deleteAfter) < Utilities.formatDate(new Date(now_()), TZ_, 'yyyy-MM-dd')) fail_('bad_state');
    row.state = c.state;
  }
  var id;
  if (isNew) {
    id = id_('C'); t.insert(Object.assign(row, { id: id, state: row.state || 'active', createdBy: ctx.email, createdAt: now_() }));
    if (ctx.role === 'manager') { // the organisation that made it manages it
      var S = table_('Staff'), me = S.get(ctx.email), m = json_(me && me.manages, []);
      m.push(id); S.update(ctx.email, { manages: m });
      forgetRole_(ctx.email);
    }
  }
  else { id = c.id; t.update(id, row); }
  log_(ctx.email, 'saveCourse', id, { name: row.nameTh || row.nameEn });
  return courseObj_(t.get(id));
} };

/* ---------- course team (owner 2026-12-09): a course's managers (the organisation) and proctors, run by its managers ---------- */
ACTIONS.courseTeam = { staff: true, fn: function (p, ctx) {
  var id = String(p.courseId || '');
  if (!table_('Courses').get(id)) fail_('not_found');
  needManage_(ctx, id);
  var boot = bootAdmins_();
  return table_('Staff').rows().filter(function (r) {
    var e = normEmail_(r.email);
    if (boot.indexOf(e) > -1 || r.role === 'admin' || STAFF_ROLES_.indexOf(r.role) < 0) return false;
    return json_(r.courses, []).indexOf(id) > -1 || (r.role === 'manager' && json_(r.manages, []).indexOf(id) > -1);
  }).map(function (r) {
    var e = normEmail_(r.email), mg = r.role === 'manager' && json_(r.manages, []).indexOf(id) > -1;
    return { email: e, name: str_(r.name), role: mg ? 'manager' : 'proctor', hasPassword: hasPw_(e), invitedAt: Number(r.invitedAt) || 0 };
  }).sort(function (a, b) { return (a.role === b.role ? 0 : a.role === 'manager' ? -1 : 1) || (a.email < b.email ? -1 : 1); });
} };

/** Add, move or remove one person on one course: {courseId, email, name?, role: manager|proctor|none, invite?}.
 *  Only this course changes; the person's other courses stay. Admins are not touched here. */
ACTIONS.saveCourseMember = { staff: true, fn: function (p, ctx) {
  var id = String(p.courseId || '');
  if (!table_('Courses').get(id)) fail_('not_found');
  needManage_(ctx, id);
  var email = normEmail_(p.email), role = String(p.role || '');
  if (!isEmail_(email)) fail_('bad_email');
  if (['manager', 'proctor', 'none'].indexOf(role) < 0) fail_('bad_role');
  if (email === ctx.email) fail_('self');
  return locked_(function () {
    var t = table_('Staff'), r = t.get(email);
    if (bootAdmins_().indexOf(email) > -1 || (r && r.role === 'admin')) fail_('is_admin');
    var known = r && STAFF_ROLES_.indexOf(r.role) > -1;
    var courses = known ? json_(r.courses, []).filter(function (x) { return x !== id; }) : [];
    var manages = known && r.role === 'manager' ? json_(r.manages, []).filter(function (x) { return x !== id; }) : [];
    if (role === 'proctor') courses.push(id);
    if (role === 'manager') manages.push(id);
    var stored = role === 'manager' || (known && r.role === 'manager') ? 'manager' : 'proctor';
    var name = str_(p.name, 100).trim();
    if (role === 'none' && !courses.length && !manages.length && stored === 'proctor') {
      if (r) {
        t.remove(email);
        dropSessions_(email);
        var keeps = liveCands_(email).length || table_('Accounts').get(email);
        if (!keeps && table_('_passwords').get(email)) table_('_passwords').remove(email);
      }
    } else if (role !== 'none' || r) {
      var row = { email: email, role: stored, courses: courses, manages: manages };
      if (name) row.name = name;
      if (r) t.update(email, row);
      else t.insert(Object.assign(row, { name: name, addedBy: ctx.email, addedAt: now_() }));
    }
    forgetRole_(email);
    if (role !== 'none' && table_('Accounts').get(email)) table_('Accounts').update(email, { approvedAt: now_() });
    var out = { invited: false };
    if (p.invite && role !== 'none') {
      try {
        var st = staffOf_(email);
        MailApp.sendEmail(staffInviteMail_({ email: email, name: str_(t.get(email).name) }, role, st.courses, hasPw_(email)));
        t.update(email, { invitedAt: now_() });
        out.invited = true;
      } catch (e) { out.mailFailed = true; }
    }
    log_(ctx.email, 'saveCourseMember', email, { courseId: id, role: role, invited: out.invited });
    return out;
  });
} };

ACTIONS.exam = { staff: true, fn: function (p, ctx) {
  need_(ctx, courseOfExam_(p.id));
  return examFull_(p.id);
} };

ACTIONS.saveExam = { staff: true, fn: function (p, ctx) {
  var ex = p.exam || {};
  var E = table_('Exams'), S = table_('Sections'), Q = table_('Questions');
  var isNew = !ex.id, examId, old;
  if (isNew) {
    if (!okId_(ex.courseId) || !table_('Courses').get(ex.courseId)) fail_('not_found');
    need_(ctx, ex.courseId);
  } else {
    old = examRow_(ex.id);
    need_(ctx, old.courseId);
    if ((old.state || 'draft') !== 'draft') fail_('not_draft');
  }
  var kind = String(ex.kind || 'other');
  if (['pre', 'post', 'other'].indexOf(kind) < 0) fail_('bad_kind');
  var row = Object.assign({ kind: kind, titleTh: str_(ex.titleTh, 200).trim(), titleEn: str_(ex.titleEn, 200).trim(),
    introTh: str_(ex.introTh).trim(), introEn: str_(ex.introEn).trim(), updatedAt: now_() },
    cleanSettings_({ minutes: ex.minutes === undefined ? 30 : ex.minutes, closeAt: ex.closeAt === undefined ? '' : ex.closeAt,
      passRule: ex.passRule, showScore: !!ex.showScore, showAnswers: !!ex.showAnswers, shuffleQuestions: !!ex.shuffleQuestions, shuffleOptions: !!ex.shuffleOptions }));
  if (!row.titleTh && !row.titleEn) fail_('bad_name');
  var secsIn = Array.isArray(p.sections) ? p.sections : [], qsIn = Array.isArray(p.questions) ? p.questions : [];
  if (secsIn.length > 50 || qsIn.length > 300) fail_('too_many');
  if (!secsIn.length) secsIn = [{ id: 'main', order: 1, titleTh: '', titleEn: '' }];
  // check everything before writing anything
  var clean = qsIn.map(function (q, i) { return cleanQuestion_(q, i + 1); });
  examId = isNew ? id_('E') : ex.id;
  var oldSecs = isNew ? [] : S.rows().filter(function (r) { return r.examId === examId; });
  var oldQs = isNew ? [] : Q.rows().filter(function (r) { return r.examId === examId; });
  var secMap = {};
  var secRows = secsIn.map(function (s, i) {
    var keep = !isNew && okId_(s.id) && oldSecs.some(function (r) { return r.id === s.id; });
    var id = keep ? s.id : id_('S');
    if (s.id !== undefined) secMap[String(s.id)] = id;
    return { id: id, examId: examId, order: i + 1, titleTh: str_(s.titleTh, 200).trim(), titleEn: str_(s.titleEn, 200).trim(),
      introTh: str_(s.introTh).trim(), introEn: str_(s.introEn).trim() };
  });
  if (secRules_(row.passRule)) { // the page keys section rules by its own section ids: move them onto the stored ones
    var mapped = {};
    Object.keys(row.passRule.sections).forEach(function (k) {
      if (secMap[k]) mapped[secMap[k]] = row.passRule.sections[k];
      else if (!oldSecs.some(function (r) { return r.id === k; })) fail_('bad_rule'); // a removed part just loses its rule
    });
    if (Object.keys(mapped).length) row.passRule.sections = mapped; else delete row.passRule.sections;
  }
  var orderIn = {};
  var qRows = clean.map(function (c, i) {
    var q = qsIn[i];
    var keep = !isNew && okId_(q.id) && oldQs.some(function (r) { return r.id === q.id; });
    var sec = secMap[String(q.sectionId)] || secRows[0].id;
    orderIn[sec] = (orderIn[sec] || 0) + 1;
    return Object.assign({ id: keep ? q.id : id_('Q'), examId: examId, sectionId: sec, order: orderIn[sec] }, c);
  });
  var lock = lock_(20000);
  try {
    if (isNew) E.insert(Object.assign(row, { id: examId, courseId: ex.courseId, state: 'draft', openedAt: '', copiedFrom: '', sharedCode: '', sharedOn: false }));
    else E.update(examId, row);
    var keepS = secRows.map(function (r) { return r.id; }), keepQ = qRows.map(function (r) { return r.id; });
    S.saveMany(secRows, oldSecs.filter(function (r) { return keepS.indexOf(r.id) < 0; }).map(function (r) { return r.id; }));
    Q.saveMany(qRows.map(qRow_), oldQs.filter(function (r) { return keepQ.indexOf(r.id) < 0; }).map(function (r) { return r.id; }));
  } finally { lock.releaseLock(); }
  log_(ctx.email, 'saveExam', examId, { questions: qRows.length });
  return examFull_(examId);
} };

ACTIONS.saveKeys = { staff: true, fn: function (p, ctx) {
  var e = examRow_(p.examId);
  need_(ctx, e.courseId);
  var Q = table_('Questions');
  var list = Array.isArray(p.questions) ? p.questions : [];
  var changes = list.map(function (x, i) {
    var r = Q.get(x.id);
    if (!r || r.examId !== p.examId) fail_('not_found');
    var q = questionObj_(r);
    var points = x.points === undefined ? q.points : Number(x.points);
    if (!isFinite(points) || points <= 0 || points > 1000) fail_('bad_question', { n: i + 1, why: 'points' });
    return { id: q.id, key: x.key === undefined ? q.key : cleanKey_(q.type, x.key, q.options, i + 1), points: points, before: { key: q.key, points: q.points } };
  });
  changes.forEach(function (c) { Q.update(c.id, { key: JSON.stringify(c.key), points: c.points }); });
  var n = rescoreExam_(p.examId);
  log_(ctx.email, 'saveKeys', p.examId, { changes: changes.map(function (c) { return { id: c.id, before: c.before, key: c.key, points: c.points }; }), rescored: n });
  return { rescored: n, exam: examFull_(p.examId) };
} };

ACTIONS.copyExam = { staff: true, fn: function (p, ctx) {
  var src = examFull_(p.id);
  need_(ctx, src.exam.courseId);
  var kind = ['pre', 'post', 'other'].indexOf(p.kind) > -1 ? p.kind : src.exam.kind;
  var e = src.exam, newId = id_('E'), secMap = {};
  src.sections.forEach(function (s) { secMap[s.id] = id_('S'); });
  var rule = Object.assign({}, e.passRule);
  if (secRules_(rule)) {
    rule.sections = {};
    Object.keys(e.passRule.sections).forEach(function (k) { if (secMap[k]) rule.sections[secMap[k]] = e.passRule.sections[k]; });
  }
  table_('Exams').insert({ id: newId, courseId: e.courseId, kind: kind, titleTh: e.titleTh, titleEn: e.titleEn, introTh: e.introTh, introEn: e.introEn,
    minutes: e.minutes, closeAt: '', passRule: rule, showScore: e.showScore, showAnswers: false, shuffleQuestions: e.shuffleQuestions,
    shuffleOptions: e.shuffleOptions, state: 'draft', openedAt: '', copiedFrom: e.id, sharedCode: '', sharedOn: false, updatedAt: now_() });
  var S = table_('Sections'), Q = table_('Questions');
  locked_(function () { // saveMany appends after the rows it read: no other write may slip in between
    S.saveMany(src.sections.map(function (s) { return Object.assign({}, s, { id: secMap[s.id], examId: newId }); }));
    Q.saveMany(src.questions.map(function (q) {
      return qRow_(Object.assign({}, q, { id: id_('Q'), examId: newId, sectionId: secMap[q.sectionId] || q.sectionId }));
    }));
  });
  log_(ctx.email, 'copyExam', newId, { from: e.id, kind: kind });
  return examFull_(newId);
} };

ACTIONS.setExamState = { staff: true, fn: function (p, ctx) {
  var r = examRow_(p.id);
  need_(ctx, r.courseId);
  var from = r.state || 'draft', to = String(p.state || '');
  var ok = (from === 'draft' && to === 'open') || (from === 'open' && to === 'closed') || (from === 'closed' && to === 'open');
  if (!ok) fail_('bad_state');
  var patch = { state: to, updatedAt: now_() };
  if (to === 'open') {
    if (!examQuestions_(p.id).length) fail_('no_questions');
    if (!r.openedAt) patch.openedAt = now_();
  }
  table_('Exams').update(p.id, patch);
  log_(ctx.email, 'setExamState', p.id, { from: from, to: to });
  return examObj_(examRow_(p.id));
} };

/** After the close time moves later (or is cleared): running attempts that the old close time cut short get their
 *  full time back (start + minutes + extra time granted for that attempt), up to the new close time. Never shortens. */
function extendToClose_(e) {
  locked_(function () {
    var A = table_('Attempts'), G = table_('Grants').rows(), all = A.rows();
    all.forEach(function (a) {
      if (a.examId !== e.id || a.state !== 'in_progress') return;
      var prev = all.filter(function (b) { return b.candidateId === a.candidateId && b.examId === e.id && Number(b.n) === Number(a.n) - 1; })[0];
      var since = prev ? Number(prev.startedAt) : 0, extra = 0;
      G.forEach(function (g) {
        if (g.candidateId === a.candidateId && g.examId === e.id && g.kind === 'extra_time' && bool_(g.used) && Number(g.at) > since) extra += Number(g.minutes) || 0;
      });
      var full = Number(a.startedAt) + (e.minutes ? e.minutes * 60000 : 24 * 3600000) + extra * 60000;
      if (e.closeAt) full = Math.min(full, Number(e.closeAt));
      if (full > Number(a.dueAt)) A.update(a, { dueAt: full });
    });
  });
}

/** A course's post-test that is not closed yet: the pre-test's answers stay hidden until then (spec). */
function postOpen_(courseId) {
  return table_('Exams').rows().some(function (e) { return e.courseId === courseId && e.kind === 'post' && (e.state || 'draft') !== 'closed'; });
}

ACTIONS.examSettings = { staff: true, fn: function (p, ctx) {
  var r = examRow_(p.id);
  need_(ctx, r.courseId);
  var patch = cleanSettings_(p, r);
  if (patch.passRule && secRules_(patch.passRule)) {
    var have = table_('Sections').rows().filter(function (s) { return s.examId === r.id; }).map(function (s) { return s.id; });
    if (Object.keys(patch.passRule.sections).some(function (k) { return have.indexOf(k) < 0; })) fail_('bad_rule');
  }
  if (patch.showAnswers && r.kind === 'pre' && postOpen_(r.courseId)) fail_('answers_locked');
  var mode = patch.certMode !== undefined ? patch.certMode : examObj_(r).certMode;
  if (mode === 'parts' && !partsReady_(r.id, patch.passRule || json_(r.passRule, { type: 'none' }))) fail_('bad_cert_mode');
  var sharedCode;
  if (p.sharedOn !== undefined) {
    patch.sharedOn = !!p.sharedOn;
    // Turning it on (or asking for a new one) makes a fresh code; only its hash is kept, so it is shown this once.
    if (patch.sharedOn && (!bool_(r.sharedOn) || p.newShared)) {
      var c = newCode_();
      sharedCode = prettyCode_(c);
      patch.sharedCode = codeHash_(c);
    }
  }
  patch.updatedAt = now_();
  table_('Exams').update(p.id, patch);
  if (patch.closeAt !== undefined && String(patch.closeAt) !== String(r.closeAt)) extendToClose_(examObj_(table_('Exams').get(p.id)));
  var n = rescoreExam_(p.id);
  var logged = Object.assign({}, patch);
  if (logged.sharedCode) logged.sharedCode = 'new';
  log_(ctx.email, 'examSettings', p.id, logged);
  var out = { exam: examObj_(examRow_(p.id)), rescored: n };
  if (sharedCode) out.sharedCode = sharedCode;
  return out;
} };

/* ---------- certificate settings (owner 2026-12-17) ---------- */
var CERT_MODES_ = ['none', 'whole', 'parts'];
var CERT_TEMPLATE_MAX_ = 10 * 1024 * 1024;
/** "Pass by part" needs an exam of 2+ parts, each with its own pass mark. */
function partsReady_(examId, rule) {
  var secs = secRules_(rule) || {};
  var ids = table_('Sections').rows().filter(function (x) { return x.examId === examId; }).map(function (x) { return x.id; });
  return ids.length >= 2 && ids.every(function (id) { return !!secs[id]; });
}
/** Private Drive folder for the courses' certificate templates (they carry real signatures: never shared). */
function certFolder_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('CERT_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* made again below */ } }
  var f = DriveApp.createFolder('TransCOM – ระบบสอบ (แม่แบบใบประกาศ)');
  p.setProperty('CERT_FOLDER_ID', f.getId());
  return f;
}
function trashFile_(id) { if (id) { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* already gone */ } } }

/** Upload (base64 PDF) or {remove:true} a course's certificate template: admins and the course's managers. */
ACTIONS.certTemplate = { staff: true, fn: function (p, ctx) {
  var C = table_('Courses'), c = C.get(String(p.courseId || ''));
  if (!c) fail_('not_found');
  needManage_(ctx, c.id);
  var old = str_(c.certTemplate), id = '';
  if (!p.remove) {
    var b64 = String(p.base64 || '');
    if (b64.length > Math.ceil(CERT_TEMPLATE_MAX_ / 3) * 4 + 8) fail_('too_big');
    var bytes;
    try { bytes = Utilities.base64Decode(b64); } catch (e) { fail_('bad_type'); }
    if (bytes.length > CERT_TEMPLATE_MAX_) fail_('too_big');
    var head = String.fromCharCode.apply(null, bytes.slice(0, 5).map(function (b) { return b & 255; }));
    if (head !== '%PDF-') fail_('bad_type');
    id = certFolder_().createFile(Utilities.newBlob(bytes, 'application/pdf', 'template-' + c.id + '.pdf')).getId();
  }
  // every certificate of the course is drawn on its current template: removing it while one can still be downloaded is refused
  if (p.remove && liveCerts_(c.id).length) fail_('template_in_use');
  C.update(c.id, { certTemplate: id });
  if (old && old !== id) trashFile_(old);
  log_(ctx.email, 'certTemplate', c.id, { removed: !!p.remove });
  return { course: courseObj_(C.get(c.id)) };
} };

/** A course's certificate text layout (owner 2026-12-17, layout editor): {name, exam, foot: {x, y, size, color, align}, qr: {x, y,
 *  size, color}} in PDF points from the bottom-left. A broken or unknown item is dropped (the page then uses its default); null = none. */
var CERT_LAYOUT_TEXT_ = ['name', 'exam', 'foot'];
function cleanCertLayout_(o) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
  var out = {}, n = 0;
  function num(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? Math.round(v * 10) / 10 : null; }
  function color(v) { return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null; }
  CERT_LAYOUT_TEXT_.concat(['qr']).forEach(function (k) {
    var it = o[k];
    if (!it || typeof it !== 'object') return;
    var qr = k === 'qr', x = num(it.x, 0, 2000), y = num(it.y, 0, 2000), size = qr ? num(it.size, 20, 200) : num(it.size, 4, 120),
      c = color(it.color), a = qr ? 'center' : String(it.align || '');
    if (x === null || y === null || size === null || !c || ['left', 'center', 'right'].indexOf(a) < 0) return;
    out[k] = qr ? { x: x, y: y, size: size, color: c } : { x: x, y: y, size: size, color: c, align: a };
    n++;
  });
  return n ? out : null;
}
/** Save ({layout}) or clear ({layout: null}) a course's certificate layout: admins and the course's managers. */
ACTIONS.certLayout = { staff: true, fn: function (p, ctx) {
  var C = table_('Courses'), c = C.get(String(p.courseId || ''));
  if (!c) fail_('not_found');
  needManage_(ctx, c.id);
  if (p.layout !== null && (!p.layout || typeof p.layout !== 'object' || Array.isArray(p.layout))) fail_('bad_layout');
  var l = cleanCertLayout_(p.layout);
  C.update(c.id, { certLayout: l ? JSON.stringify(l) : '' });
  log_(ctx.email, 'certLayout', c.id, { cleared: !l });
  return { course: courseObj_(C.get(c.id)) };
} };
/** The course's template PDF (base64) for the layout editor: admins and the course's managers. */
ACTIONS.certTemplateFile = { staff: true, fn: function (p, ctx) {
  var c = table_('Courses').get(String(p.courseId || ''));
  if (!c) fail_('not_found');
  needManage_(ctx, c.id);
  var id = str_(c.certTemplate), bytes;
  if (!id) fail_('no_template');
  try { bytes = DriveApp.getFileById(id).getBlob().getBytes(); } catch (e) { fail_('no_template'); }
  return { base64: Utilities.base64Encode(bytes) };
} };

/* ---------- official results + certificates (owner 2026-12-17, spec §9) ----------
   "Announce official results" (admins + the course's managers) issues one certificate per person + exam to everyone who passed
   (certMode whole) or passed at least one part (parts: the passed parts are listed), mails each examinee a plain-text notice the
   first time, and sets Exams.officialAt. Run again after a change, it brings the sheet in step: new passes issued, lost ones
   revoked (reason "regrade"), a changed set of parts replaced by a new number. Certificates rows are never cleared by the purge. */
var CERT_CODE_LEN_ = 12;
function newCertCode_() {
  var C = table_('Certificates');
  for (var i = 0; i < 20; i++) { var c = randomCode_(CERT_CODE_LEN_); if (!C.get(c)) return c; }
  fail_('server_busy');
}
function prettyCert_(c) { c = str_(c); return c.slice(0, 4) + '-' + c.slice(4, 8) + '-' + c.slice(8); }
/** A typed or scanned certificate number → its 12 characters, or '' (dashes, spaces and case do not matter). */
function certCodeOf_(v) {
  var c = String(v || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  return c.length === CERT_CODE_LEN_ && c.split('').every(function (x) { return ALPHABET_.indexOf(x) > -1; }) ? c : '';
}
function addYears_(ms, y) { var d = new Date(ms); d.setFullYear(d.getFullYear() + y); return d.getTime(); }
/** Valid certificates of a course that are not past their end date. */
function liveCerts_(courseId) {
  var t = now_();
  return table_('Certificates').rows().filter(function (r) {
    return (!courseId || r.courseId === courseId) && r.state === 'valid' && !(Number(r.expiresAt) && Number(r.expiresAt) < t);
  });
}

/** What the Certificates sheet should hold for an exam, against what it holds. */
function certPlan_(examId) {
  var full = examFull_(examId), e = full.exam, qs = full.questions;
  var out = { exam: e, course: table_('Courses').get(e.courseId), people: [], pass: 0, fail: 0, none: 0, waiting: 0, issue: [], revoke: [], replace: [] };
  var cands = {}, latest = {}, have = {};
  table_('Candidates').rows().forEach(function (c) { if (c.courseId === e.courseId) cands[c.id] = c; });
  table_('Attempts').rows().forEach(function (a) {
    if (a.examId === e.id && (!latest[a.candidateId] || Number(a.n) > Number(latest[a.candidateId].n))) latest[a.candidateId] = a;
  });
  table_('Certificates').rows().forEach(function (r) { if (r.examId === e.id && r.state === 'valid') have[r.candidateId] = r; });
  Object.keys(latest).forEach(function (cid) {
    var c = cands[cid];
    if (!c) return;
    var a = settle_(latest[cid]);
    if (a.state !== 'submitted') return;
    var sc = scoreAttempt_(qs, a);
    if (sc.pendingCount > 0) { out.waiting++; return; }
    var result = passOf_(e.passRule, sc, qs), parts = null, want = false;
    out[result === 'pass' ? 'pass' : result === 'fail' ? 'fail' : 'none']++;
    if (e.certMode === 'whole') want = result === 'pass';
    if (e.certMode === 'parts') {
      var res = sectionResults_(e.passRule, sc, qs) || {};
      parts = full.sections.filter(function (x) { return res[x.id] && res[x.id].ok; }).map(function (x) { return { th: x.titleTh, en: x.titleEn }; });
      want = parts.length > 0;
    }
    var one = { cand: c, result: result, parts: parts, want: want }, h = have[cid];
    out.people.push(one);
    if (want && !h) out.issue.push(one);
    else if (want && e.certMode === 'parts' && str_(h.parts) !== JSON.stringify(parts)) out.replace.push(Object.assign({ old: h }, one));
    else if (!want && h) out.revoke.push(Object.assign({ old: h }, one));
  });
  return out;
}
function certChanges_(plan) { return plan.issue.length + plan.revoke.length + plan.replace.length; }
function issueCert_(plan, one, t) {
  var c = plan.course, e = plan.exam, y = Number(c.certYears) || 0;
  table_('Certificates').insert({ code: newCertCode_(), courseId: c.id, examId: e.id, candidateId: one.cand.id, email: normEmail_(one.cand.email),
    name: str_(one.cand.name), courseTh: str_(c.nameTh), courseEn: str_(c.nameEn), organiser: str_(c.organiser), startDate: day_(c.startDate),
    endDate: day_(c.endDate), examTh: e.titleTh, examEn: e.titleEn, parts: one.parts ? JSON.stringify(one.parts) : '', issuedAt: t,
    expiresAt: y > 0 ? addYears_(t, y) : '', state: 'valid', revokedAt: '', reason: '', nameRemoved: false });
}
function revokeRow_(code, t, reason) { table_('Certificates').update(code, { state: 'revoked', revokedAt: t, reason: str_(reason, 200) }); }

/** Plain text only (owner 2026-12-17): no link, no attachment; the examinee signs in as usual to download. */
function resultMail_(plan, one) {
  var c = plan.course, e = plan.exam, cert = one.want;
  var exTh = e.titleTh || e.titleEn, exEn = e.titleEn || e.titleTh, coTh = str_(c.nameTh) || str_(c.nameEn), coEn = str_(c.nameEn) || str_(c.nameTh);
  var resTh = one.result === 'pass' ? 'ผ่าน' : one.result === 'fail' ? 'ไม่ผ่าน' : '';
  var resEn = one.result === 'pass' ? 'passed' : one.result === 'fail' ? 'did not pass' : '';
  if (e.certMode === 'parts' && cert && one.result !== 'pass') { resTh = 'ผ่านบางส่วน'; resEn = 'passed some parts'; }
  var th = 'เรียน ' + str_(one.cand.name) + '\n\nผลสอบอย่างเป็นทางการของ "' + exTh + '" ในหลักสูตร "' + coTh + '" ออกแล้ว\n' +
    (resTh ? 'ผลของคุณ: ' + resTh + '\n' : '') +
    (cert ? '\nคุณได้รับใบประกาศนียบัตร (Certificate of Achievement) เข้าสู่ระบบสอบตามปกติด้วยอีเมลนี้ แล้วกดดาวน์โหลดใบประกาศ\n'
      : '\nเข้าสู่ระบบสอบตามปกติด้วยอีเมลนี้เพื่อดูผลสอบ\n');
  var en = 'Dear ' + str_(one.cand.name) + ',\n\nThe official results of "' + exEn + '" in "' + coEn + '" are out.\n' +
    (resEn ? 'Your result: ' + resEn + '\n' : '') +
    (cert ? '\nYou have a Certificate of Achievement. Sign in to the exam system as usual with this email and download it.\n'
      : '\nSign in to the exam system as usual with this email to see your result.\n');
  return { to: normEmail_(one.cand.email), name: MAIL_NAME_, subject: 'ผลสอบอย่างเป็นทางการ · Official exam result',
    body: th + '\n' + en + '\nTransCOM Learning Platform' };
}

ACTIONS.announce = { staff: true, fn: function (p, ctx) {
  var r = examRow_(String(p.examId || ''));
  needManage_(ctx, r.courseId);
  var plan = certPlan_(r.id), e = plan.exam, official = !!e.officialAt;
  if (!p.go) {
    return { official: official, officialAt: e.officialAt, certMode: e.certMode, pass: plan.pass, fail: plan.fail, none: plan.none,
      waiting: plan.waiting, issue: plan.issue.length, revoke: plan.revoke.length, replace: plan.replace.length,
      hasTemplate: !!str_(plan.course.certTemplate) };
  }
  if (plan.waiting) fail_('not_graded');
  if ((plan.issue.length || plan.replace.length) && !str_(plan.course.certTemplate)) fail_('no_template');
  var t = now_();
  locked_(function () {
    plan.revoke.forEach(function (x) { revokeRow_(x.old.code, t, 'regrade'); });
    plan.replace.forEach(function (x) { revokeRow_(x.old.code, t, 'regrade'); issueCert_(plan, x, t); });
    plan.issue.forEach(function (x) { issueCert_(plan, x, t); });
    if (!official) table_('Exams').update(e.id, { officialAt: t });
  });
  // the first time everyone hears the result; later only people with a new certificate
  var to = official ? plan.issue.concat(plan.replace) : plan.people, mailed = 0, failed = 0;
  to.forEach(function (one) {
    if (!isEmail_(normEmail_(one.cand.email))) return;
    try {
      if (mailed) Utilities.sleep(MAIL_GAP_MS_);
      MailApp.sendEmail(resultMail_(plan, one));
      mailed++;
    } catch (err) { failed++; }
  });
  var out = { issued: plan.issue.length + plan.replace.length, revoked: plan.revoke.length + plan.replace.length, mailed: mailed, mailFailed: failed };
  log_(ctx.email, official ? 'certSync' : 'announce', e.id, out);
  return out;
} };

function certRowOf_(code) {
  var r = table_('Certificates').get(certCodeOf_(code) || '-');
  if (!r) fail_('not_found');
  return r;
}
function certStaffObj_(r) {
  return { code: prettyCert_(r.code), examId: r.examId, candidateId: r.candidateId, name: bool_(r.nameRemoved) ? '' : str_(r.name), email: str_(r.email),
    examTh: str_(r.examTh), examEn: str_(r.examEn), parts: json_(r.parts, null), issuedAt: num_(r.issuedAt), expiresAt: num_(r.expiresAt),
    state: str_(r.state), revokedAt: num_(r.revokedAt), reason: str_(r.reason), nameRemoved: bool_(r.nameRemoved) };
}
ACTIONS.certList = { staff: true, fn: function (p, ctx) {
  var id = String(p.courseId || '');
  if (!table_('Courses').get(id)) fail_('not_found');
  need_(ctx, id);
  return table_('Certificates').rows().filter(function (r) { return r.courseId === id; })
    .sort(function (a, b) { return Number(a.issuedAt) - Number(b.issuedAt); }).map(certStaffObj_);
} };
ACTIONS.revokeCert = { staff: true, fn: function (p, ctx) {
  var r = certRowOf_(p.code);
  needManage_(ctx, r.courseId);
  if (r.state !== 'revoked') revokeRow_(r.code, now_(), str_(p.reason, 200).trim() || 'staff');
  log_(ctx.email, 'revokeCert', r.code, {});
  return certStaffObj_(table_('Certificates').get(r.code));
} };
/** At the holder's request (privacy page): the check page then shows only the state, course and dates. */
ACTIONS.removeCertName = { staff: true, roles: ['admin'], fn: function (p, ctx) {
  var r = certRowOf_(p.code);
  table_('Certificates').update(r.code, { name: '', nameRemoved: true });
  log_(ctx.email, 'removeCertName', r.code, {});
  return certStaffObj_(table_('Certificates').get(r.code));
} };

/** Public certificate check (owner 2026-12-17, option ก.: the association can check too). No email, organisation or score.
 *  300 unknown numbers an hour (everyone together) pause the check until the next hour. */
var VERIFY_MISSES_ = 300;
ACTIONS.verifyCert = { fn: function (p) {
  var cache = CacheService.getScriptCache(), k = 'vmiss:' + Math.floor(now_() / 3600000), miss = Number(cache.get(k)) || 0;
  if (miss >= VERIFY_MISSES_) fail_('busy');
  var code = certCodeOf_(p.code), r = code ? table_('Certificates').get(code) : null;
  if (!r) { cache.put(k, String(miss + 1), 3700); fail_('not_found'); }
  return certPublic_(r);
} };
/** What a certificate shows (printed on it, the check page, the holder's list). The state is "expired" past its end date. */
function certPublic_(r) {
  var exp = num_(r.expiresAt), state = str_(r.state);
  if (state === 'valid' && exp && exp < now_()) state = 'expired';
  var removed = bool_(r.nameRemoved);
  return { code: prettyCert_(r.code), state: state, name: removed ? '' : str_(r.name), nameRemoved: removed,
    courseTh: str_(r.courseTh), courseEn: str_(r.courseEn), organiser: str_(r.organiser), startDate: day_(r.startDate), endDate: day_(r.endDate),
    examTh: str_(r.examTh), examEn: str_(r.examEn), parts: json_(r.parts, null), issuedAt: num_(r.issuedAt), expiresAt: exp,
    revokedAt: state === 'revoked' ? num_(r.revokedAt) : '' };
}
/** The signed-in person's certificates (all states); `download` = valid and not past its end date. */
ACTIONS.myCerts = { user: true, fn: function (p, ctx) {
  var email = normEmail_(ctx.email);
  return table_('Certificates').rows().filter(function (r) { return normEmail_(r.email) === email; })
    .sort(function (a, b) { return Number(b.issuedAt) - Number(a.issuedAt); })
    .map(function (r) { var o = certPublic_(r); o.download = o.state === 'valid'; return o; });
} };
/** One certificate to draw on the page (owner 2026-12-17: download while valid, until it expires): its fields + the course's
 *  template PDF as base64. Only the holder (session email); someone else's number answers not_found. */
ACTIONS.certData = { user: true, fn: function (p, ctx) {
  var code = certCodeOf_(p.code), r = code ? table_('Certificates').get(code) : null;
  if (!r || normEmail_(r.email) !== normEmail_(ctx.email)) fail_('not_found');
  var o = certPublic_(r);
  if (o.state === 'revoked') fail_('revoked');
  if (o.state === 'expired') fail_('expired');
  var c = table_('Courses').get(r.courseId), id = c ? str_(c.certTemplate) : '';
  if (!id) fail_('no_template');
  var bytes;
  try { bytes = DriveApp.getFileById(id).getBlob().getBytes(); } catch (e) { fail_('no_template'); }
  o.name = str_(r.name);
  o.template = Utilities.base64Encode(bytes);
  o.layout = cleanCertLayout_(json_(c.certLayout, null));
  return o;
} };

var IMAGE_TYPES_ = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
var IMAGE_MAX_ = 5 * 1024 * 1024;

/** Public link of an uploaded file: Script Property FILE_URL_BASE + id on the Railway server, Google's image link on Apps Script. */
function fileUrl_(id) {
  var base = PropertiesService.getScriptProperties().getProperty('FILE_URL_BASE');
  return (base || 'https://lh3.googleusercontent.com/d/') + id;
}

function imagesFolder_() {
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('EXAM_IMAGES_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { /* made again below */ } }
  var f = DriveApp.createFolder('TransCOM – ระบบสอบ (รูปประกอบข้อสอบ)');
  p.setProperty('EXAM_IMAGES_FOLDER_ID', f.getId());
  return f;
}

ACTIONS.uploadImage = { staff: true, fn: function (p, ctx) {
  var type = String(p.type || '');
  if (!IMAGE_TYPES_[type]) fail_('bad_type');
  var b64 = String(p.base64 || '');
  if (b64.length > Math.ceil(IMAGE_MAX_ / 3) * 4 + 8) fail_('too_big');
  var bytes;
  try { bytes = Utilities.base64Decode(b64); } catch (e) { fail_('bad_type'); }
  if (!bytes.length) fail_('bad_type');
  if (bytes.length > IMAGE_MAX_) fail_('too_big');
  var name = str_(p.name, 80).replace(/[^\w.\-ก-๙ ]/g, '_') || ('image.' + IMAGE_TYPES_[type]);
  var file = imagesFolder_().createFile(Utilities.newBlob(bytes, type, name));
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }
  catch (e) { file.setTrashed(true); fail_('sharing_blocked'); }
  log_(ctx.email, 'uploadImage', file.getId(), { name: name });
  return { url: fileUrl_(file.getId()) };
} };

/* =================================================================== people */

var SITE_ = 'https://learn.prathaitranslation.com/';

function pepper_() {
  var p = PropertiesService.getScriptProperties(), v = p.getProperty('CODE_PEPPER');
  if (!v) { v = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('CODE_PEPPER', v); }
  return v;
}

/** Invite code as typed or pasted → 8 alphabet characters (upper case; a pasted link gives its ?code=). */
function normCode_(s) {
  s = String(s || '').toUpperCase();
  var m = /(?:CODE|REG)=([^&#\s]*)/.exec(s);
  if (m) s = m[1];
  s = s.split('').filter(function (ch) { return ALPHABET_.indexOf(ch) > -1; }).join('');
  return s.length > 8 ? s.slice(-8) : s;
}

function codeHash_(code) {
  return hex_(Utilities.computeHmacSha256Signature(normCode_(code), pepper_(), Utilities.Charset.UTF_8));
}

/** The candidate a code belongs to, or null. */
function findByCode_(code) {
  var n = normCode_(code);
  if (n.length !== 8) return null;
  var h = codeHash_(n);
  return table_('Candidates').find(function (r) { return r.codeHash === h; });
}

function candidateObj_(r) {
  return { id: r.id, courseId: r.courseId, name: str_(r.name), email: str_(r.email), org: str_(r.org), codeLast4: str_(r.codeLast4),
    sentAt: num_(r.sentAt), source: r.source || 'list', confirmed: r.confirmed === '' ? true : bool_(r.confirmed), createdAt: num_(r.createdAt) };
}

function courseRow_(id) {
  var c = table_('Courses').get(id);
  if (!c) fail_('not_found');
  return c;
}
function candidateRow_(id) {
  var c = table_('Candidates').get(id);
  if (!c) fail_('not_found');
  return c;
}

ACTIONS.candidates = { staff: true, fn: function (p, ctx) {
  courseRow_(p.courseId);
  need_(ctx, p.courseId);
  var exams = table_('Exams').rows().filter(function (e) { return e.courseId === p.courseId; }).map(function (e) { return e.id; });
  var atts = table_('Attempts').rows().filter(function (a) { return exams.indexOf(a.examId) > -1; });
  var grants = table_('Grants').rows();
  var pw = {}; // who has made an account (set a password): the code reached them (owner 2026-12-11: no needless resends)
  table_('_passwords').rows().forEach(function (x) { if (str_(x.hash)) pw[normEmail_(x.email)] = 1; });
  return table_('Candidates').rows().filter(function (r) { return r.courseId === p.courseId; }).map(function (r) {
    var o = candidateObj_(r);
    o.account = !!pw[normEmail_(r.email)];
    o.exams = {};
    exams.forEach(function (eid) {
      var mine = atts.filter(function (a) { return a.examId === eid && a.candidateId === r.id; }).sort(function (a, b) { return Number(a.n) - Number(b.n); });
      if (!mine.length) return;
      var last = mine[mine.length - 1];
      o.exams[eid] = { state: last.state, total: num_(last.total), max: num_(last.max), result: str_(last.result), leaves: Number(last.leaves) || 0,
        attempts: mine.length, attemptId: last.id, startedAt: num_(last.startedAt), dueAt: num_(last.dueAt), submittedAt: num_(last.submittedAt) };
    });
    o.grants = grants.filter(function (g) { return g.candidateId === r.id; }).map(function (g) {
      return { examId: g.examId, kind: g.kind, minutes: num_(g.minutes), by: g.by, at: num_(g.at), reason: str_(g.reason), used: bool_(g.used) };
    });
    return o;
  });
} };

ACTIONS.addCandidates = { staff: true, fn: function (p, ctx) {
  courseRow_(p.courseId);
  need_(ctx, p.courseId);
  var rows = Array.isArray(p.rows) ? p.rows : [];
  if (rows.length > 500) fail_('too_many');
  var t = table_('Candidates');
  var have = {};
  t.rows().forEach(function (r) { if (r.courseId === p.courseId) have[normEmail_(r.email)] = 1; });
  var added = 0, skipped = [], ids = [];
  rows.forEach(function (x, i) {
    x = x || {};
    var email = normEmail_(x.email), name = str_(x.name, 100).trim().replace(/\s+/g, ' ');
    if (!name) return skipped.push({ row: i + 1, reason: 'bad_name' });
    if (!isEmail_(email)) return skipped.push({ row: i + 1, reason: 'bad_email' });
    if (have[email]) return skipped.push({ row: i + 1, reason: 'duplicate' });
    have[email] = 1;
    var id = id_('P');
    t.insert({ id: id, courseId: p.courseId, name: name, email: email, org: str_(x.org, 150).trim(), codeHash: '', codeLast4: '', sentAt: '',
      source: 'list', confirmed: true, createdAt: now_() });
    ids.push(id);
    added++;
  });
  log_(ctx.email, 'addCandidates', p.courseId, { added: added, skipped: skipped.length });
  return { added: added, skipped: skipped, ids: ids };
} };

/** A fresh code no one else has. */
function newCode_() {
  for (var i = 0; i < 20; i++) {
    var c = randomCode_(8);
    if (!findByCode_(c) && !findShared_(c, true) && !findReg_(c)) return c;
  }
  fail_('server_busy');
}
function prettyCode_(c) { return c.slice(0, 4) + '-' + c.slice(4); }

function inviteMail_(course, person, code) {
  var link = SITE_ + '#exam'; // never the code in a link: Gmail took that for phishing (owner 2026-12-11)
  var th = str_(course.nameTh) || str_(course.nameEn), en = str_(course.nameEn) || str_(course.nameTh);
  var end = day_(course.deleteAfter), privacy = SITE_ + '#privacy';
  var from = day_(course.startDate), to = day_(course.endDate);
  var rowsTh = [['หลักสูตร', th]], rowsEn = [['Course', en]];
  if (str_(course.organiser)) { rowsTh.push(['ผู้จัดอบรม', str_(course.organiser)]); rowsEn.push(['Organiser', str_(course.organiser)]); }
  if (mailDate_(from, to, true)) { rowsTh.push(['วันที่อบรม', mailDate_(from, to, true)]); rowsEn.push(['Dates', mailDate_(from, to, false)]); }
  return {
    to: person.email, name: MAIL_NAME_,
    subject: 'โค้ดเข้าสอบของคุณ · Your exam code', // no course name: Gmail rejected every mail once that subject was flagged (owner 2026-12-11)
    body: 'เรียน ' + person.name + '\n\n' +
      'โค้ดเข้าสอบของคุณสำหรับหลักสูตร “' + th + '” คือ  ' + code + '\n' +
      'เปิด ' + link + ' แล้วกรอกโค้ดนี้เพื่อเข้าสอบ\n' +
      'ใช้โค้ดนี้ได้ทุกชุดสอบในหลักสูตร (ก่อนและหลังอบรม) โปรดเก็บไว้และอย่าให้ผู้อื่น\n\n' +
      'TransCOM เป็นผู้ควบคุมข้อมูลส่วนบุคคลของการสอบนี้ เก็บชื่อ อีเมล หน่วยงาน คำตอบ และคะแนน เพื่อจัดสอบและแจ้งผลแก่ผู้จัดอบรม ' +
      'และเก็บไว้ถึง ' + end + ' (1 ปีหลังจบหลักสูตร) อ่านนโยบายความเป็นส่วนตัว: ' + privacy + '\n\n' +
      '———\n\n' +
      'Dear ' + person.name + ',\n\n' +
      'Your exam code for the course “' + en + '” is  ' + code + '\n' +
      'Open ' + link + ' and enter this code to sit the exam.\n' +
      'The code works for every exam in this course (before and after the training). Please keep it to yourself.\n\n' +
      'TransCOM is the data controller for this exam. We keep your name, email, organisation, answers and scores to run the exam and report ' +
      'results to the course organiser, until ' + end + ' (one year after the course). Privacy policy: ' + privacy + '\n\n' +
      'TransCOM Learning Platform',
    htmlBody: mailLayout_({
      preheader: 'โค้ดเข้าสอบ ' + code + ' สำหรับหลักสูตร ' + th + ' · Your exam code for ' + en,
      title: 'โค้ดเข้าสอบของคุณ',
      blocks: [
        mailP_('เรียน ' + h_(person.name)),
        mailP_('ผู้จัดอบรมเชิญคุณเข้าสอบในหลักสูตรด้านล่าง ใช้โค้ดนี้ได้ทุกชุดสอบในหลักสูตร (ก่อนและหลังอบรม) โปรดเก็บไว้และอย่าให้ผู้อื่น'),
        mailRows_(rowsTh),
        mailCode_(code, 'โค้ดเข้าสอบ · Exam code'),
        mailButton_('เข้าสอบ · Start the exam', link),
        mailP_('กดปุ่มแล้วกรอกโค้ดด้านบน หรือพิมพ์ ' + h_(SITE_.replace(/^https:\/\//, '')) + ' ในเบราว์เซอร์ · Press the button and enter the code above.', true),
        mailP_('TransCOM เป็นผู้ควบคุมข้อมูลส่วนบุคคลของการสอบนี้ เก็บชื่อ อีเมล หน่วยงาน คำตอบ และคะแนน เพื่อจัดสอบและแจ้งผลแก่ผู้จัดอบรม ' +
          'และเก็บไว้ถึง ' + h_(mailDate_(end, '', true) || end) + ' (1 ปีหลังจบหลักสูตร) อ่าน<a href="' + h_(privacy) + '" style="color:#01417b">นโยบายความเป็นส่วนตัว</a>', true),
        mailH2_('In English'),
        mailP_('Dear ' + h_(person.name) + ','),
        mailP_('You are invited to sit the exams of the course below. The code above works for every exam in this course ' +
          '(before and after the training). Please keep it to yourself.'),
        mailRows_(rowsEn),
        mailP_('TransCOM is the data controller for this exam. We keep your name, email, organisation, answers and scores to run the exam and ' +
          'report results to the course organiser, until ' + h_(mailDate_(end, '', false) || end) + ' (one year after the course). ' +
          '<a href="' + h_(privacy) + '" style="color:#01417b">Privacy policy</a>', true)
      ]
    })
  };
}

ACTIONS.sendCodes = { staff: true, fn: function (p, ctx) {
  var course = courseRow_(p.courseId);
  need_(ctx, p.courseId);
  var t = table_('Candidates');
  var ids = Array.isArray(p.ids) ? p.ids.map(String) : null;
  var list = t.rows().filter(function (r) { return r.courseId === p.courseId && (!ids || ids.indexOf(r.id) > -1); });
  var sent = 0, failed = 0, skipped = 0, inExam = 0, busy = {}, t0 = now_();
  // a new code would stop the old one at once: never for someone in the middle of an exam
  table_('Attempts').rows().forEach(function (a) { if (a.state === 'in_progress' && t0 <= Number(a.dueAt) + GRACE_MS_) busy[a.candidateId] = true; });
  var mailed = 0;
  list.forEach(function (r) {
    // anyone who already has a code (emailed, or a walk-in's shown on screen) keeps it unless staff ask to resend
    if (!p.resend && (r.sentAt || str_(r.codeHash))) { skipped++; return; }
    if (busy[r.id]) { inExam++; return; }
    var code = newCode_();
    if (mailed++) Utilities.sleep(MAIL_GAP_MS_); // a gap between mails: a burst of identical mails looks like spam
    try { MailApp.sendEmail(inviteMail_(course, candidateObj_(r), prettyCode_(code))); } // outside the lock: mail is slow
    catch (e) { failed++; return; }
    locked_(function () { t.update(r.id, { codeHash: codeHash_(code), codeLast4: code.slice(-4), sentAt: now_() }); });
    sent++;
  });
  log_(ctx.email, 'sendCodes', p.courseId, { sent: sent, failed: failed, inExam: inExam, resend: !!p.resend });
  return { sent: sent, failed: failed, skipped: skipped, inExam: inExam };
} };

/** A new code shown once on the staff screen, for when the invite mail never arrives (owner 2026-12-11).
    The old code stops at once; only the hash + last 4 are stored; the code itself is not logged. */
ACTIONS.showCode = { staff: true, fn: function (p, ctx) {
  var r = candidateRow_(p.id);
  need_(ctx, r.courseId);
  if (inExam_(r.id)) fail_('in_exam'); // a new code would stop the one they are using
  var code = newCode_();
  locked_(function () { table_('Candidates').update(r.id, { codeHash: codeHash_(code), codeLast4: code.slice(-4) }); }); // sentAt = mailed: unchanged
  log_(ctx.email, 'showCode', r.id, { course: r.courseId });
  return { code: prettyCode_(code) };
} };

/** Staff fix an examinee's typo (owner 2026-12-18): name, email, organisation. Same people as showCode.
    Email, no password yet: the old code stops at once (hash and sentAt cleared → "no code yet"), `newCode` true.
    Email with a password: the account moves (Accounts, _passwords, Staff, every course row, certificates) and the old email's sessions end.
    Refused: the new email already in this course or already has an account (use merge), `in_exam` for an email change mid-exam.
    certName: also put the new name on this person's live certificates (same code; verify shows the new name). */
ACTIONS.editCandidate = { staff: true, fn: function (p, ctx) {
  var r = candidateRow_(p.id);
  need_(ctx, r.courseId);
  var name = str_(p.name, 120).trim().replace(/\s+/g, ' '), org = str_(p.org, 150).trim().replace(/\s+/g, ' ');
  var email = normEmail_(p.email), from = normEmail_(r.email);
  if (!name) fail_('bad_name');
  if (!isEmail_(email)) fail_('bad_email');
  var res = locked_(function () {
    var C = table_('Candidates'), out = { emailChanged: false, moved: false, newCode: false, certs: 0 };
    if (email !== from) {
      if (inExam_(r.id)) fail_('in_exam');
      if (C.find(function (x) { return x.courseId === r.courseId && x.id !== r.id && normEmail_(x.email) === email; })) fail_('email_in_course');
      if (table_('Accounts').get(email) || table_('_passwords').get(email) || staffOf_(email)) fail_('email_taken');
      out.emailChanged = true;
      if (hasPw_(from)) {
        out.moved = true;
        var A = table_('Accounts'), ar = A.get(from);
        if (ar) A.update(ar, { email: email });
        var P = table_('_passwords'), pr = P.get(from);
        if (pr) P.update(pr, { email: email });
        var St = table_('Staff'), sr = St.get(from);
        if (sr) { St.update(sr, { email: email }); forgetRole_(from); forgetRole_(email); }
        var S = table_('_sessions');
        S.rows().forEach(function (x) { if (normEmail_(x.email) === from) endSession_(S, x.tokenHash); });
        C.rows().forEach(function (x) { if (x.id !== r.id && normEmail_(x.email) === from) C.update(x.id, { email: email }); });
        var K = table_('Certificates');
        K.rows().forEach(function (x) { if (normEmail_(x.email) === from) K.update(x, { email: email }); });
      } else {
        C.update(r.id, { codeHash: '', codeLast4: '', sentAt: '' }); // the mailed code stops; "no code yet" until staff send or show one
        out.newCode = true;
        var K2 = table_('Certificates');
        K2.rows().forEach(function (x) { if (x.candidateId === r.id) K2.update(x, { email: email }); });
      }
    }
    C.update(r.id, { name: name, email: email, org: org });
    if (p.certName && name !== str_(r.name)) {
      var K3 = table_('Certificates');
      K3.rows().forEach(function (x) { if (x.candidateId === r.id && x.state === 'valid' && !bool_(x.nameRemoved)) { K3.update(x, { name: name }); out.certs++; } });
    }
    return out;
  });
  log_(ctx.email, 'editCandidate', r.id, { course: r.courseId, name: name !== str_(r.name), org: org !== str_(r.org),
    email: res.emailChanged ? from + ' → ' + email : '', moved: res.moved, certs: res.certs });
  var o = candidateObj_(candidateRow_(r.id));
  o.account = hasPw_(email);
  res.candidate = o;
  return res;
} };

ACTIONS.removeCandidate = { staff: true, fn: function (p, ctx) {
  var r = candidateRow_(p.id);
  need_(ctx, r.courseId);
  locked_(function () {
    if (table_('Attempts').find(function (a) { return a.candidateId === r.id; })) fail_('has_attempts');
    table_('Candidates').remove(r.id);
  });
  log_(ctx.email, 'removeCandidate', r.id, { course: r.courseId });
  return {};
} };

/** A self-registered person is confirmed as is, or merged into someone already on the list (attempts and grants move). */
ACTIONS.confirmCandidate = { staff: true, fn: function (p, ctx) {
  var r = candidateRow_(p.id);
  need_(ctx, r.courseId);
  var C = table_('Candidates');
  if (!p.mergeInto) {
    C.update(r.id, { confirmed: true });
    log_(ctx.email, 'confirmCandidate', r.id, {});
    return {};
  }
  var into = C.get(String(p.mergeInto));
  if (!into || into.id === r.id || into.courseId !== r.courseId) fail_('bad_merge');
  var lock = lock_(30000);
  try {
    var A = table_('Attempts'), mine = A.rows().filter(function (a) { return a.candidateId === r.id; }).map(settle_);
    if (mine.some(function (a) { return a.state === 'in_progress'; })) fail_('in_progress');
    var theirs = A.rows().filter(function (a) { return a.candidateId === into.id; });
    if (mine.some(function (a) { return theirs.some(function (b) { return b.examId === a.examId; }); })) fail_('conflict');
    mine.forEach(function (a) { A.update(a.id, { candidateId: into.id }); });
    var G = table_('Grants');
    G.rows().forEach(function (g) { if (g.candidateId === r.id) G.update(g.id, { candidateId: into.id }); });
    C.remove(r.id);
  } finally { lock.releaseLock(); }
  log_(ctx.email, 'mergeCandidate', r.id, { into: into.id, attempts: mine.length });
  return { moved: mine.length };
} };

ACTIONS.grant = { staff: true, fn: function (p, ctx) {
  var c = candidateRow_(p.candidateId), e = examRow_(p.examId);
  if (c.courseId !== e.courseId) fail_('not_found');
  need_(ctx, e.courseId);
  var kind = String(p.kind || '');
  if (['retake', 'extra_time'].indexOf(kind) < 0) fail_('bad_kind');
  var minutes = '';
  if (kind === 'extra_time') {
    minutes = Number(p.minutes);
    if (!isFinite(minutes) || minutes < 1 || minutes > 600) fail_('bad_minutes');
    minutes = Math.round(minutes);
  }
  var g = { id: id_('G'), candidateId: c.id, examId: e.id, kind: kind, minutes: minutes, by: ctx.email, at: now_(), reason: str_(p.reason, 300).trim(), used: false };
  locked_(function () { // an autosave or start must not interleave with the extra time
    if (kind === 'extra_time') {
      var A = table_('Attempts');
      var open = A.find(function (a) { return a.candidateId === c.id && a.examId === e.id && a.state === 'in_progress'; });
      if (open) { A.update(open, { dueAt: Number(open.dueAt) + minutes * 60000 }); g.used = true; }
    }
    table_('Grants').insert(g);
  });
  log_(ctx.email, 'grant', c.id, { exam: e.id, kind: kind, minutes: minutes, reason: g.reason });
  return { id: g.id, used: g.used };
} };

/* ================================================================== grade */

var GRADABLE_ = ['written', 'short'];

/** Submitted attempts of an exam, each with a stable blind number (candidate order in the course). */
function gradeAttempts_(examId, courseId) {
  var cands = table_('Candidates').rows().filter(function (c) { return c.courseId === courseId; });
  var num = {};
  cands.forEach(function (c, i) { num[c.id] = { n: i + 1, c: c }; });
  return table_('Attempts').rows().filter(function (a) { return a.examId === examId && a.state === 'submitted' && num[a.candidateId]; })
    .map(function (a) { return { a: a, n: num[a.candidateId].n, c: num[a.candidateId].c }; })
    .sort(function (x, y) { return x.n - y.n || Number(x.a.n) - Number(y.a.n); });
}

function manualOf_(a, qid) {
  var m = (json_(a.manual, {}) || {})[qid];
  return m && typeof m.points === 'number' ? { points: m.points, note: str_(m.note), by: str_(m.by), at: num_(m.at) } : null;
}

/** Questions to grade (written; short for overrides) with progress, and every submitted answer to one of them. */
ACTIONS.gradeList = { staff: true, fn: function (p, ctx) {
  var e = examRow_(String(p.examId || ''));
  need_(ctx, e.courseId);
  var all = examQuestions_(e.id), nOf = {};
  all.forEach(function (q, i) { nOf[q.id] = i + 1; });
  var qs = all.filter(function (q) { return GRADABLE_.indexOf(q.type) > -1; });
  var list = gradeAttempts_(e.id, e.courseId);
  var questions = qs.map(function (q) {
    var count = 0, doneN = 0;
    list.forEach(function (x) {
      var ans = (json_(x.a.answers, {}) || {})[q.id];
      if (q.type === 'written') {
        if (blank_(ans)) return;
        count++;
        if (manualOf_(x.a, q.id)) doneN++;
      } else {
        count++;
        if (manualOf_(x.a, q.id)) doneN++;
      }
    });
    return { id: q.id, n: nOf[q.id], type: q.type, textTh: q.textTh, textEn: q.textEn, points: Number(q.points) || 0, guide: str_(q.guide),
      keyShort: q.type === 'short' ? (q.key || []).join(' / ') : '', count: count, done: doneN };
  });
  var qid = String(p.qid || '');
  var q = qs.filter(function (x) { return x.id === qid; })[0] || qs.filter(function (x) { return x.type === 'written'; })[0] || qs[0];
  var items = [];
  if (q) {
    items = list.map(function (x) {
      var ans = (json_(x.a.answers, {}) || {})[q.id];
      var it = { attemptId: x.a.id, n: x.n, attempt: Number(x.a.n) || 1, label: 'ผู้สอบ ' + x.n, answer: ans === undefined ? null : ans,
        auto: scoreQuestion_(q, ans).points, manual: manualOf_(x.a, q.id), total: num_(x.a.total), max: num_(x.a.max), result: str_(x.a.result) };
      if (bool_(p.showNames)) { it.name = str_(x.c.name); it.org = str_(x.c.org); }
      return it;
    });
  }
  return { qid: q ? q.id : null, questions: questions, items: items };
} };

/** Sets (or, with points null, clears) a person's points for one written/short answer; rescores that attempt. */
ACTIONS.grade = { staff: true, fn: function (p, ctx) {
  var A = table_('Attempts'), a = A.get(String(p.attemptId || ''));
  if (!a) fail_('not_found');
  var e = examObj_(examRow_(a.examId));
  need_(ctx, examRow_(a.examId).courseId);
  if (a.state !== 'submitted') fail_('not_submitted');
  var qs = examQuestions_(e.id), q = qs.filter(function (x) { return x.id === String(p.qid || ''); })[0];
  if (!q || GRADABLE_.indexOf(q.type) < 0) fail_('bad_question');
  var max = Number(q.points) || 0, pts = p.points;
  if (pts !== null) {
    pts = typeof pts === 'number' ? pts : (typeof pts === 'string' && pts.trim() !== '' ? Number(pts) : NaN);
    if (!isFinite(pts) || pts < 0 || pts > max + 1e-9) fail_('bad_points');
    pts = Math.round(pts * 100) / 100;
  }
  var lock = lock_(30000);
  try {
    a = A.get(a.id);
    var manual = json_(a.manual, {}) || {}, before = manual[q.id] ? manual[q.id].points : null;
    if (pts === null) delete manual[q.id];
    else manual[q.id] = { points: pts, note: str_(p.note, 500).trim(), by: ctx.email, at: now_() };
    a.manual = JSON.stringify(manual);
    var sc = scoreAttempt_(qs, a), result = passOf_(e.passRule, sc, qs);
    A.update(a.id, { manual: a.manual, total: sc.total, max: sc.max, result: result });
    log_(ctx.email, 'grade', a.id, { q: q.id, before: before, points: pts });
    return { total: sc.total, max: sc.max, result: result, pending: sc.pendingCount };
  } finally { lock.releaseLock(); }
} };

/* ================================================================= report */

function round1_(x) { return Math.round(x * 10) / 10; }
function median_(xs) {
  var a = xs.slice().sort(function (x, y) { return x - y; }), m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/** Results of one exam: everyone on the course with their latest attempt, stats over scored attempts (pending left out). */
ACTIONS.report = { staff: true, fn: function (p, ctx) {
  var full = examFull_(String(p.examId || '')), e = full.exam;
  need_(ctx, e.courseId);
  var qs = full.questions;
  var cands = table_('Candidates').rows().filter(function (c) { return c.courseId === e.courseId; });
  var all = table_('Attempts').rows().filter(function (a) { return a.examId === e.id; });
  var started = 0, submitted = 0, pending = 0, scored = [];
  var people = cands.map(function (c) {
    var mine = all.filter(function (a) { return a.candidateId === c.id; }).sort(function (a, b) { return Number(a.n) - Number(b.n); });
    var o = { candidateId: c.id, name: str_(c.name), org: str_(c.org), total: '', max: '', percent: '', result: '', state: '',
      startedAt: '', submittedAt: '', leaves: 0, attempts: mine.length, answers: {}, per: {} };
    if (!mine.length) return o;
    started++;
    var a = settle_(mine[mine.length - 1]);
    o.state = a.state; o.startedAt = num_(a.startedAt); o.leaves = Number(a.leaves) || 0;
    if (a.state !== 'submitted') return o;
    submitted++;
    var sc = scoreAttempt_(qs, a), result = str_(a.result) || passOf_(e.passRule, sc, qs);
    o.submittedAt = num_(a.submittedAt); o.total = sc.total; o.max = sc.max; o.result = result;
    o.percent = sc.max > 0 ? round1_(sc.total * 100 / sc.max) : '';
    o.answers = json_(a.answers, {}) || {}; o.per = sc.per;
    var parts = sectionResults_(e.passRule, sc, qs);
    if (parts) o.sections = parts;
    if (sc.pendingCount > 0) pending++;
    else scored.push(o);
    return o;
  });
  var done = people.filter(function (o) { return o.state === 'submitted'; });
  var totals = scored.map(function (o) { return o.total; });
  var judged = scored.filter(function (o) { return o.result === 'pass' || o.result === 'fail'; });
  var stats = totals.length ? {
    mean: Math.round(totals.reduce(function (x, y) { return x + y; }, 0) / totals.length * 100) / 100,
    median: median_(totals), max: Math.max.apply(null, totals), min: Math.min.apply(null, totals),
    passRate: judged.length ? round1_(judged.filter(function (o) { return o.result === 'pass'; }).length * 100 / judged.length) : null
  } : { mean: null, median: null, max: null, min: null, passRate: null };
  var sections = full.sections.map(function (s) {
    var sq = qs.filter(function (q) { return q.sectionId === s.id; });
    var max = sq.reduce(function (x, q) { return x + (Number(q.points) || 0); }, 0);
    var sum = scored.reduce(function (x, o) { return x + sq.reduce(function (y, q) { return y + (o.per[q.id] || 0); }, 0); }, 0);
    return { id: s.id, titleTh: s.titleTh, titleEn: s.titleEn, mean: scored.length ? Math.round(sum / scored.length * 100) / 100 : null, max: max };
  });
  var items = qs.map(function (q, i) {
    var have = done.filter(function (o) { return o.per[q.id] !== undefined; });
    var right = have.filter(function (o) { return Number(q.points) > 0 && o.per[q.id] >= Number(q.points) - 1e-9; }).length;
    var it = { qid: q.id, order: i + 1, sectionId: q.sectionId, type: q.type, textTh: q.textTh, textEn: q.textEn, points: q.points,
      answered: have.length, correctRate: have.length ? round1_(right * 100 / have.length) : null };
    if (q.type === 'choice' || q.type === 'truefalse') {
      var wrong = {};
      have.forEach(function (o) {
        var a = o.answers[q.id];
        if (!blank_(a) && String(a) !== String(q.key)) wrong[a] = (wrong[a] || 0) + 1;
      });
      var top = Object.keys(wrong).sort(function (x, y) { return wrong[y] - wrong[x] || (x < y ? -1 : 1); })[0];
      if (top !== undefined) it.topWrong = { optId: top, count: wrong[top] };
    }
    if (q.type === 'number') {
      var ns = have.map(function (o) { return Number(String(o.answers[q.id]).replace(',', '.')); }).filter(function (n) { return isFinite(n); });
      if (ns.length) it.meanAnswer = Math.round(ns.reduce(function (x, y) { return x + y; }, 0) / ns.length * 100) / 100;
    }
    return it;
  });
  return {
    exam: { id: e.id, kind: e.kind, titleTh: e.titleTh, titleEn: e.titleEn, passRule: e.passRule, certMode: e.certMode, officialAt: e.officialAt },
    // after the official announcement: how many certificates the results would now add, revoke or replace (the page offers a re-sync)
    certSync: e.officialAt ? certChanges_(certPlan_(e.id)) : 0,
    counts: { invited: cands.length, started: started, submitted: submitted, pending: pending },
    stats: stats, sections: sections, items: items, people: people,
    questions: qs.map(function (q, i) {
      return { id: q.id, n: i + 1, sectionId: q.sectionId, type: q.type, textTh: q.textTh, textEn: q.textEn, points: q.points, options: q.options, key: q.key };
    })
  };
} };

/** Percent of one candidate's latest attempt on an exam; null when none, not submitted or still waiting for marking. */
function pctOf_(full, mine) {
  if (!mine.length) return null;
  var a = settle_(mine.sort(function (x, y) { return Number(x.n) - Number(y.n); })[mine.length - 1]);
  if (a.state !== 'submitted') return null;
  var sc = scoreAttempt_(full.questions, a);
  if (sc.pendingCount > 0 || !(sc.max > 0)) return null;
  return { pct: round1_(sc.total * 100 / sc.max), result: str_(a.result) || passOf_(full.exam.passRule, sc, full.questions) };
}

/** Pre/post comparison for a course: percent on each (max scores may differ), gain only for people with both. */
/** Live view of one exam: everyone on the course with the state of their latest attempt (overdue ones are settled first). */
ACTIONS.live = { staff: true, fn: function (p, ctx) {
  var e = examRow_(String(p.examId || ''));
  need_(ctx, e.courseId);
  var qs = examQuestions_(e.id), t = now_();
  var all = table_('Attempts').rows().filter(function (a) { return a.examId === e.id; });
  var counts = { invited: 0, inProgress: 0, submitted: 0, notStarted: 0 };
  var people = table_('Candidates').rows().filter(function (c) { return c.courseId === e.courseId; }).map(function (c) {
    counts.invited++;
    var mine = all.filter(function (a) { return a.candidateId === c.id; }).sort(function (a, b) { return Number(a.n) - Number(b.n); });
    var o = { candidateId: c.id, name: str_(c.name), org: str_(c.org), state: '', answered: 0, total: qs.length, remainingMs: null, leaves: 0 };
    if (!mine.length) { counts.notStarted++; return o; }
    var a = settle_(mine[mine.length - 1]), ans = json_(a.answers, {}) || {};
    o.state = a.state; o.leaves = Number(a.leaves) || 0;
    o.answered = qs.filter(function (q) { var v = ans[q.id]; return !blank_(v) && String(v).trim() !== ''; }).length;
    if (a.state === 'in_progress') { counts.inProgress++; o.remainingMs = Math.max(0, Number(a.dueAt) - t); }
    else counts.submitted++;
    return o;
  });
  return { total: qs.length, counts: counts, people: people, serverNow: t };
} };

ACTIONS.courseReport = { staff: true, fn: function (p, ctx) {
  var courseId = String(p.courseId || '');
  if (!okId_(courseId) || !table_('Courses').get(courseId)) fail_('not_found');
  need_(ctx, courseId);
  var exams = table_('Exams').rows().filter(function (e) { return e.courseId === courseId; });
  var pick = function (kind) { var e = exams.filter(function (x) { return x.kind === kind; })[0]; return e ? examFull_(e.id) : null; };
  var pre = pick('pre'), post = pick('post');
  var atts = table_('Attempts').rows();
  var gains = [];
  var people = table_('Candidates').rows().filter(function (c) { return c.courseId === courseId; }).map(function (c) {
    var of = function (full) { return full ? pctOf_(full, atts.filter(function (a) { return a.examId === full.exam.id && a.candidateId === c.id; })) : null; };
    var a = of(pre), b = of(post);
    var o = { candidateId: c.id, name: str_(c.name), org: str_(c.org), prePct: a ? a.pct : null, postPct: b ? b.pct : null,
      gainPct: a && b ? round1_(b.pct - a.pct) : null, postResult: b ? b.result : '' };
    if (o.gainPct !== null) gains.push(o.gainPct);
    return o;
  });
  var info = function (full) { return full ? { examId: full.exam.id, titleTh: full.exam.titleTh, titleEn: full.exam.titleEn } : null; };
  return { pre: info(pre), post: info(post), people: people, both: gains.length,
    meanGainPct: gains.length ? round1_(gains.reduce(function (x, y) { return x + y; }, 0) / gains.length) : null };
} };

/* =================================================================== take */

var GRACE_MS_ = 30000;
var CAP_ = { written: 3000, short: 200 };

/** The exam whose shared code this is (any: even when off or closed), or null. */
function findShared_(code, any) {
  var n = normCode_(code);
  if (n.length !== 8) return null;
  var h = codeHash_(n), t = now_();
  return table_('Exams').find(function (e) {
    return e.sharedCode === h && (any || (bool_(e.sharedOn) && e.state === 'open' && !(e.closeAt && t >= Number(e.closeAt))));
  });
}

/** The candidate for a code, or fail_ bad_code / busy (wrong codes only, once ≥ 300 wrong codes this hour overall). */
function byCode_(code, finder) {
  var c = CacheService.getScriptCache(), k = 'bad:' + Math.floor(now_() / 3600000);
  var who = (finder || findByCode_)(code);
  if (who) return who; // a valid code always works, even while wrong guesses are paused
  if (!finder && findShared_(code)) fail_('shared'); // an open exam's shared code: the page asks for name and email
  if (!finder && findReg_(code)) fail_('reg'); // a course's registration code: the page opens the registration form
  var bad = Number(c.get(k)) || 0;
  if (bad >= 300) fail_('busy');
  {
    c.put(k, String(bad + 1), 3700);
    Utilities.sleep(300);
    fail_('bad_code');
  }
  return who;
}

function attemptsOf_(candidateId, examId) {
  return table_('Attempts').rows().filter(function (a) { return a.candidateId === candidateId && a.examId === examId; })
    .sort(function (a, b) { return Number(a.n) - Number(b.n); });
}
function unusedGrants_(candidateId, examId, kind) {
  return table_('Grants').rows().filter(function (g) { return g.candidateId === candidateId && g.examId === examId && g.kind === kind && !bool_(g.used); });
}

/** Scores an attempt and marks it submitted (caller holds the lock). */
function finish_(a) {
  var e = examObj_(examRow_(a.examId)), qs = examQuestions_(a.examId);
  var sc = scoreAttempt_(qs, a), result = passOf_(e.passRule, sc, qs);
  var at = now_();
  table_('Attempts').update(a.id, { state: 'submitted', submittedAt: Math.min(at, Number(a.dueAt) + GRACE_MS_), auto: sc.auto, total: sc.total, max: sc.max, result: result });
  return table_('Attempts').get(a.id);
}
/** An open attempt past its deadline + grace is submitted now. Returns the (fresh) row. */
function settle_(a) {
  var late = function (x) { return x && x.state === 'in_progress' && now_() > Number(x.dueAt) + GRACE_MS_; };
  if (!late(a)) return a;
  return locked_(function () { // re-read under the lock: a save may have just finished
    var fresh = table_('Attempts').get(a.id);
    return late(fresh) ? finish_(fresh) : fresh;
  });
}

function examPublic_(e, cand) {
  var atts = attemptsOf_(cand.id, e.id).map(settle_), last = atts[atts.length - 1] || null;
  var t = now_(), closed = e.state !== 'open' || (e.closeAt && t >= Number(e.closeAt));
  // someone mid-attempt can always resume (a proctor may close the exam by hand while they work)
  var canStart = !!last && last.state === 'in_progress' || !closed && (!last || unusedGrants_(cand.id, e.id, 'retake').length > 0);
  var o = { id: e.id, kind: e.kind, titleTh: e.titleTh, titleEn: e.titleEn, introTh: e.introTh, introEn: e.introEn, minutes: e.minutes,
    closeAt: e.closeAt, state: closed ? 'closed' : 'open', canStart: canStart,
    attempt: last ? { id: last.id, state: last.state, dueAt: num_(last.dueAt), submittedAt: num_(last.submittedAt) } : null };
  if (last && last.state === 'submitted' && e.showScore) o.result = scoreView_(e, last);
  return o;
}
function scoreView_(e, a) {
  var qs = examQuestions_(e.id), sc = scoreAttempt_(qs, a);
  var out = { shown: true, total: sc.total, max: sc.max, result: str_(a.result), pending: sc.pendingCount };
  var res = sectionResults_(e.passRule, sc, qs);
  if (res) out.sections = table_('Sections').rows().filter(function (s) { return s.examId === e.id && res[s.id]; }).map(sectionObj_).sort(byOrder_)
    .map(function (s) { return Object.assign({ id: s.id, titleTh: s.titleTh, titleEn: s.titleEn, rule: e.passRule.sections[s.id] }, res[s.id]); });
  return out;
}

/** One course of a candidate, for the lobby: {candidateId, course, exams}. */
function lobby_(cand) {
  var course = table_('Courses').get(cand.courseId) || {};
  var exams = table_('Exams').rows().filter(function (e) { return e.courseId === cand.courseId; })
    .map(examObj_).sort(function (a, b) { return a.kind === b.kind ? 0 : a.kind === 'pre' ? -1 : 1; });
  return { candidateId: cand.id, course: { nameTh: str_(course.nameTh), nameEn: str_(course.nameEn) },
    exams: exams.map(function (e) {
      // not opened yet: the waiting page shows its title only ("waiting for the exam to open")
      if (e.state !== 'open' && e.state !== 'closed') return { id: e.id, kind: e.kind, titleTh: e.titleTh, titleEn: e.titleEn, state: 'waiting', canStart: false };
      return examPublic_(e, cand);
    }) };
}

/** With a code: that person's course (course/exams kept for pages from before 2026-12-09) and whether the first-visit
 *  password step is still due. Signed in (no code): every live course of the session's email. */
ACTIONS.enter = { fn: function (p, ctx, req) {
  if (!p.code && req.token) {
    var email = sessionEmail_(req.token);
    if (!email) fail_('signin');
    var me = meOf_(email);
    return { candidate: { name: me.name, org: me.org }, courses: liveCands_(email).map(lobby_), needsAccount: !me.hasPassword, serverNow: now_() };
  }
  var cand = byCode_(p.code), one = lobby_(cand), mail = normEmail_(cand.email);
  return { candidate: { name: str_(cand.name), org: str_(cand.org) }, candidateId: cand.id, course: one.course, exams: one.exams, courses: [one],
    needsAccount: isEmail_(mail) && !hasPw_(mail), serverNow: now_() };
} };

/** The examinee dashboard (owner 2026-12-17, plan §9ก): everything in one request — the lobby of every live course (with the course
 *  dates and whether each exam's results are official), the person's certificates (any course, even purged ones) and whether they
 *  are staff too (a link back to the staff dashboard). */
ACTIONS.myDash = { user: true, fn: function (p, ctx) {
  var email = normEmail_(ctx.email), me = meOf_(email), exams = {};
  table_('Exams').rows().forEach(function (e) { exams[e.id] = examObj_(e); });
  var courses = liveCands_(email).map(function (cand) {
    var one = lobby_(cand), c = table_('Courses').get(cand.courseId) || {};
    one.course.startDate = day_(c.startDate); one.course.endDate = day_(c.endDate);
    one.exams.forEach(function (x) { var e = exams[x.id] || {}; x.official = !!e.officialAt; x.certMode = e.certMode || 'none'; });
    return one;
  });
  return { candidate: { name: me.name, org: me.org, email: email }, courses: courses, certs: ACTIONS.myCerts.fn(p, ctx), staff: !!staffOf_(email),
    needsAccount: !me.hasPassword, serverNow: now_() };
} };

/** The candidate for an examinee call: by {code} as always, or by {candidateId} with a session of that candidate's email. */
function candOf_(p, req) {
  if (p.code || !p.candidateId) return byCode_(p.code);
  var email = sessionEmail_(req && req.token);
  if (!email) fail_('signin');
  var c = table_('Candidates').get(String(p.candidateId));
  if (!c || normEmail_(c.email) !== email) fail_('not_found');
  return c;
}

/** Plan ก.: someone with an exam's shared code signs themselves up and gets a personal code for the course. */
ACTIONS.enterShared = { fn: function (p) {
  var e = byCode_(p.code, function (c) { return findShared_(c); }), t = now_();
  var name = str_(p.name, 100).trim().replace(/\s+/g, ' '), email = normEmail_(p.email);
  if (!name) fail_('bad_name');
  if (!isEmail_(email)) fail_('bad_email');
  var cache = CacheService.getScriptCache(), rk = 'reg:' + Math.floor(t / 3600000), regs = Number(cache.get(rk)) || 0;
  if (regs >= 300) fail_('busy');
  var lock = lock_(30000);
  try {
    // The shared code is for examinees only (owner 2026-12-13): the row is confirmed at once.
    // An email already in the course (owner 2026-12-08, option ก): "already registered" — the person types their own
    // code or asks for a new one by email (resendCode). No second row.
    var C = table_('Candidates');
    if (inCourse_(e.courseId, email)) return { exists: true };
    var code = newCode_();
    C.insert({ id: id_('P'), courseId: e.courseId, name: name, email: email, org: str_(p.org, 150).trim(), codeHash: codeHash_(code),
      codeLast4: code.slice(-4), sentAt: '', source: 'shared', confirmed: true, createdAt: t });
    cache.put(rk, String(regs + 1), 3700);
  } finally { lock.releaseLock(); }
  return { code: prettyCode_(code), examId: e.id };
} };

/* ------------------------------------------------- registration ahead of the day (owner 2026-12-08) */

/** The course whose registration code this is (stored as text: the link is meant to be posted), or null. */
function findReg_(code) {
  var n = normCode_(code);
  if (n.length !== 8) return null;
  return table_('Courses').find(function (r) { return str_(r.regCode) === n; });
}
function regOpen_(course) {
  var until = Number(course.regUntil) || 0;
  return bool_(course.regOn) && course.state !== 'archived' && !(until && now_() >= until);
}
/** The person in a course with this email (an invited one first), or null. */
function inCourse_(courseId, email) {
  var mine = table_('Candidates').rows().filter(function (r) { return r.courseId === courseId && normEmail_(r.email) === email; });
  return mine.filter(function (r) { return r.confirmed === '' || bool_(r.confirmed); })[0] || mine[0] || null;
}
function inExam_(candidateId) {
  var t = now_();
  return table_('Attempts').rows().some(function (a) { return a.candidateId === candidateId && a.state === 'in_progress' && t <= Number(a.dueAt) + GRACE_MS_; });
}

ACTIONS.regSettings = { staff: true, fn: function (p, ctx) {
  var c = courseRow_(p.courseId);
  need_(ctx, p.courseId);
  var row = {};
  if (p.on !== undefined) row.regOn = !!p.on;
  if (Object.prototype.hasOwnProperty.call(p, 'until')) {
    if (p.until === null || p.until === '') row.regUntil = '';
    else if (typeof p.until === 'number' && isFinite(p.until)) row.regUntil = Math.round(p.until);
    else fail_('bad_date');
  }
  locked_(function () {
    var on = row.regOn !== undefined ? row.regOn : bool_(c.regOn);
    if (p.renew || (on && !str_(c.regCode))) row.regCode = newCode_();
    table_('Courses').update(c.id, row);
  });
  log_(ctx.email, 'regSettings', c.id, { on: row.regOn, until: row.regUntil, renew: !!p.renew });
  return { reg: courseObj_(table_('Courses').get(c.id)).reg };
} };

ACTIONS.regInfo = { fn: function (p) {
  var c = byCode_(p.reg, findReg_);
  return { course: { nameTh: str_(c.nameTh), nameEn: str_(c.nameEn), startDate: day_(c.startDate), endDate: day_(c.endDate) }, open: regOpen_(c) };
} };

ACTIONS.register = { fn: function (p) {
  var course = byCode_(p.reg, findReg_), t = now_();
  if (!regOpen_(course)) fail_('reg_closed');
  var name = str_(p.name, 100).trim().replace(/\s+/g, ' '), email = normEmail_(p.email);
  if (!name) fail_('bad_name');
  if (!isEmail_(email)) fail_('bad_email');
  var cache = CacheService.getScriptCache(), rk = 'reg:' + Math.floor(t / 3600000), regs = Number(cache.get(rk)) || 0;
  if (regs >= 300) fail_('busy');
  var person = null, code;
  var lock = lock_(30000);
  try {
    // re-checked under the lock: two tabs registering one email make one row
    if (inCourse_(course.id, email)) return { exists: true };
    code = newCode_();
    person = { id: id_('P'), courseId: course.id, name: name, email: email, org: str_(p.org, 150).trim(), codeHash: codeHash_(code),
      codeLast4: code.slice(-4), sentAt: '', source: 'reg', confirmed: false, createdAt: t };
    table_('Candidates').insert(person);
    cache.put(rk, String(regs + 1), 3700);
  } finally { lock.releaseLock(); }
  // the code is on screen as well, so a mail that fails does not stop the registration
  try { MailApp.sendEmail(inviteMail_(course, person, prettyCode_(code))); table_('Candidates').update(person.id, { sentAt: now_() }); }
  catch (err) { /* shown on screen */ }
  return { code: prettyCode_(code), exists: false };
} };

/** "Send me a new code": only by email, the old code stops. Same answer whether or not the email is listed. */
ACTIONS.resendCode = { fn: function (p) {
  var courseId;
  if (p.reg) courseId = byCode_(p.reg, findReg_).id;
  else courseId = byCode_(p.shared, function (c) { return findShared_(c); }).courseId;
  var course = courseRow_(courseId);
  if (course.state === 'archived') fail_('reg_closed');
  var email = normEmail_(p.email);
  if (!isEmail_(email)) fail_('bad_email');
  var cache = CacheService.getScriptCache(), hr = Math.floor(now_() / 3600000);
  var ak = 'rs:' + hr, ek = 'rse:' + hr + ':' + email;
  var all = Number(cache.get(ak)) || 0, mine = Number(cache.get(ek)) || 0;
  if (all >= 60 || mine >= 3) fail_('busy');
  cache.put(ak, String(all + 1), 3700);
  cache.put(ek, String(mine + 1), 3700);
  var r = inCourse_(courseId, email);
  if (!r) return { sent: true };
  if (inExam_(r.id)) fail_('in_exam'); // a new code would stop the one they are using
  var code = newCode_();
  try { MailApp.sendEmail(inviteMail_(course, candidateObj_(r), prettyCode_(code))); }
  catch (err) { fail_('mail_failed'); }
  locked_(function () { table_('Candidates').update(r.id, { codeHash: codeHash_(code), codeLast4: code.slice(-4), sentAt: now_() }); });
  return { sent: true };
} };

function shuffled_(list) {
  var a = list.slice();
  for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), x = a[i]; a[i] = a[j]; a[j] = x; }
  return a;
}

/** The paper for an attempt: sections and questions in the stored order, without keys, guides or explanations. */
function paper_(examId, order) {
  var full = examFull_(examId), pos = {};
  (order.questions || []).forEach(function (id, i) { pos[id] = i; });
  return { sections: full.sections.map(function (s) {
    var qs = full.questions.filter(function (q) { return q.sectionId === s.id; })
      .sort(function (a, b) { return (pos[a.id] === undefined ? 1e9 : pos[a.id]) - (pos[b.id] === undefined ? 1e9 : pos[b.id]); });
    return { titleTh: s.titleTh, titleEn: s.titleEn, introTh: s.introTh, introEn: s.introEn, questions: qs.map(function (q) {
      var opts = q.options || [], want = (order.options || {})[q.id];
      if (want) opts = want.map(function (id) { return opts.filter(function (o) { return o.id === id; })[0]; }).filter(Boolean);
      return { id: q.id, type: q.type, textTh: q.textTh, textEn: q.textEn, media: q.media, points: q.points,
        options: opts.map(function (o) { return { id: o.id, th: str_(o.th), en: str_(o.en), image: str_(o.image) }; }) };
    }) };
  }) };
}

function newOrder_(e) {
  var full = examFull_(e.id), qids = [], opts = {};
  full.sections.forEach(function (s) {
    var ids = full.questions.filter(function (q) { return q.sectionId === s.id; }).map(function (q) { return q.id; });
    qids = qids.concat(e.shuffleQuestions ? shuffled_(ids) : ids);
  });
  if (e.shuffleOptions) full.questions.forEach(function (q) {
    if ((q.type === 'choice' || q.type === 'multi') && q.options.length) opts[q.id] = shuffled_(q.options.map(function (o) { return o.id; }));
  });
  return { questions: qids, options: opts };
}

ACTIONS.start = { fn: function (p, ctx, req) {
  var cand = candOf_(p, req), row = table_('Exams').get(String(p.examId || ''));
  if (!row || row.courseId !== cand.courseId || row.state === 'draft') fail_('not_open');
  var e = examObj_(row), t = now_();
  var lock = lock_(30000);
  try {
    var atts = attemptsOf_(cand.id, e.id).map(settle_), last = atts[atts.length - 1];
    if (last && last.state === 'in_progress') return started_(last, e);
    if (e.state !== 'open' || (e.closeAt && t >= Number(e.closeAt))) fail_('closed');
    var retake = false, G = table_('Grants');
    if (last) {
      var rg = unusedGrants_(cand.id, e.id, 'retake')[0];
      if (!rg) fail_('done');
      G.update(rg.id, { used: true });
      retake = true;
    }
    var extra = 0;
    unusedGrants_(cand.id, e.id, 'extra_time').forEach(function (g) { extra += Number(g.minutes) || 0; G.update(g.id, { used: true }); });
    var due = t + (e.minutes || 0) * 60000 + extra * 60000;
    if (!e.minutes) due = e.closeAt ? Number(e.closeAt) : t + 24 * 3600000;
    if (e.closeAt) due = Math.min(due, Number(e.closeAt));
    var a = { id: id_('A'), candidateId: cand.id, examId: e.id, n: atts.length + 1, startedAt: t, dueAt: due, submittedAt: '', answers: '{}',
      order: JSON.stringify(newOrder_(e)), auto: '{}', manual: '{}', total: '', max: '', result: '', state: 'in_progress', leaves: 0, retake: retake };
    table_('Attempts').insert(a);
    return started_(table_('Attempts').get(a.id), e);
  } finally { lock.releaseLock(); }
} };
function started_(a, e) {
  return { attempt: { id: a.id, dueAt: Number(a.dueAt), answers: json_(a.answers, {}) || {} }, paper: paper_(e.id, json_(a.order, {}) || {}), serverNow: now_() };
}

/** The candidate's own attempt, or not_found. */
function myAttempt_(cand, id) {
  var a = table_('Attempts').get(String(id || ''));
  if (!a || a.candidateId !== cand.id) fail_('not_found');
  return a;
}

/** One answer cleaned for its question type, or fail_ too_long. */
function cleanAnswer_(q, v) {
  if (v === null || v === undefined) return null;
  if (q.type === 'multi') return (Array.isArray(v) ? v : [v]).map(function (x) { return String(x).slice(0, 40); }).slice(0, 20);
  if (q.type === 'number') return typeof v === 'number' ? v : String(v).slice(0, 40);
  var s = String(v);
  var cap = CAP_[q.type] || 40;
  if (s.length > cap) fail_('too_long', { qid: q.id, max: cap });
  return s;
}

ACTIONS.save = { fn: function (p, ctx, req) {
  var cand = candOf_(p, req);
  var lock = lock_(30000);
  try {
    var a = myAttempt_(cand, p.attemptId);
    if (a.state !== 'in_progress') fail_('done');
    if (now_() > Number(a.dueAt) + GRACE_MS_) { finish_(a); return { submitted: true, serverNow: now_() }; }
    var qs = {}, answers = json_(a.answers, {}) || {};
    examQuestions_(a.examId).forEach(function (q) { qs[q.id] = q; });
    var given = p.answers && typeof p.answers === 'object' ? p.answers : {};
    Object.keys(given).forEach(function (qid) {
      if (!qs[qid]) return;
      var v = cleanAnswer_(qs[qid], given[qid]);
      if (v === null) delete answers[qid]; else answers[qid] = v;
    });
    var text = JSON.stringify(answers);
    if (text.length > 45000) fail_('too_long');
    var leaves = Math.max(Number(a.leaves) || 0, Math.min(Number(p.leaves) || 0, 10000));
    table_('Attempts').update(a, { answers: text, leaves: leaves }); // a was read under this lock
    return { savedAt: now_(), serverNow: now_() };
  } finally { lock.releaseLock(); }
} };

ACTIONS.submit = { fn: function (p, ctx, req) {
  var cand = candOf_(p, req);
  var lock = lock_(30000);
  try {
    var a = myAttempt_(cand, p.attemptId);
    if (a.state !== 'in_progress') fail_('done');
    return { result: str_(finish_(a).result) };
  } finally { lock.releaseLock(); }
} };

/** A person's own statistics for the printable result (owner 2026-12-18): percent per part, right answers per question type, and
 *  where they stand in the group (mean, median, percentile over everyone's latest fully marked paper). The group numbers are left
 *  out below COHORT_MIN_ people, so a small group never gives away someone else's score. */
var COHORT_MIN_ = 5;
function personStats_(e, qs, a) {
  var sc = scoreAttempt_(qs, a), pct = function (x, m) { return m > 0 ? round1_(x * 100 / m) : null; };
  var types = {};
  qs.forEach(function (q) {
    var got = sc.per[q.id];
    if (got === undefined || !(Number(q.points) > 0)) return;
    var t = types[q.type] || (types[q.type] = { type: q.type, right: 0, n: 0 });
    t.n++; if (got >= Number(q.points) - 1e-9) t.right++;
  });
  var secs = table_('Sections').rows().filter(function (s) { return s.examId === e.id; }).map(sectionObj_).sort(byOrder_);
  var secOf = function (score, s) {
    var sq = qs.filter(function (q) { return q.sectionId === s.id; });
    var max = sq.reduce(function (x, q) { return x + (Number(q.points) || 0); }, 0);
    return { total: sq.reduce(function (x, q) { return x + (score.per[q.id] || 0); }, 0), max: max };
  };
  // everyone's latest submitted paper with nothing waiting to be marked
  var latest = {};
  table_('Attempts').rows().forEach(function (x) {
    if (x.examId === e.id && (!latest[x.candidateId] || Number(x.n) > Number(latest[x.candidateId].n))) latest[x.candidateId] = x;
  });
  var group = [];
  Object.keys(latest).forEach(function (cid) {
    var x = settle_(latest[cid]);
    if (x.state !== 'submitted') return;
    var s2 = x.id === a.id ? sc : scoreAttempt_(qs, x);
    if (s2.pendingCount > 0 || !(s2.max > 0)) return;
    group.push(s2);
  });
  var cohort = null, mine = pct(sc.total, sc.max);
  if (group.length >= COHORT_MIN_ && sc.pendingCount === 0) {
    var ps = group.map(function (g) { return g.total * 100 / g.max; });
    var below = ps.filter(function (v) { return v < mine - 1e-9; }).length, same = ps.filter(function (v) { return Math.abs(v - mine) <= 1e-9; }).length;
    cohort = { n: group.length, meanPct: round1_(ps.reduce(function (x, y) { return x + y; }, 0) / ps.length), medianPct: round1_(median_(ps)),
      percentile: Math.round((below + (same - 1) / 2) * 100 / Math.max(1, group.length - 1)) };
  }
  return { percent: mine, cohort: cohort,
    types: Object.keys(types).map(function (k) { return types[k]; }),
    sections: secs.map(function (s) {
      var m = secOf(sc, s), o = { id: s.id, titleTh: s.titleTh, titleEn: s.titleEn, total: m.total, max: m.max, pct: pct(m.total, m.max) };
      if (cohort) o.meanPct = round1_(group.reduce(function (x, g) { var t = secOf(g, s); return x + (t.max > 0 ? t.total * 100 / t.max : 0); }, 0) / group.length);
      return o;
    }).filter(function (s) { return s.max > 0; }) };
}

ACTIONS.result = { fn: function (p, ctx, req) {
  var cand = candOf_(p, req), row = table_('Exams').get(String(p.examId || ''));
  if (!row || row.courseId !== cand.courseId) fail_('not_found');
  var e = examObj_(row);
  var done = attemptsOf_(cand.id, e.id).map(settle_).filter(function (a) { return a.state === 'submitted'; });
  var a = done[done.length - 1];
  // checked here too: the setting may have been on before a post-test was made or reopened
  var answers = e.showAnswers && !(e.kind === 'pre' && postOpen_(e.courseId));
  if (!a || !(e.showScore || answers)) return { shown: false };
  var out = scoreView_(e, a);
  if (!e.showScore) out = { shown: true }; // answers only: the score stays hidden
  else out.stats = personStats_(e, examQuestions_(e.id), a);
  if (answers) {
    var qs = examQuestions_(e.id), answers = json_(a.answers, {}) || {}, sc = scoreAttempt_(qs, a);
    out.review = qs.map(function (q, i) {
      var got = sc.per[q.id];
      return { qid: q.id, n: i + 1, type: q.type, textTh: q.textTh, textEn: q.textEn,
        options: (q.options || []).map(function (o) { return { id: o.id, th: str_(o.th), en: str_(o.en) }; }),
        answer: answers[q.id] === undefined ? null : answers[q.id], key: q.key,
        correct: got === undefined ? null : got >= q.points, explainTh: q.explainTh, explainEn: q.explainEn };
    });
  }
  return out;
} };
