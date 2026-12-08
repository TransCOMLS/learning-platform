/* Reads the first sheet of an Excel .xlsx file without a library: the zip is opened here and its parts are inflated
   with the browser's DecompressionStream("deflate-raw"); the sheet XML is read with regular expressions (no DOM, so the
   same file runs in Node tests). Also: CSV text, and people(table) = the name / email / organisation columns staff
   upload on the exam people tab. Pure; window.XlsxRead in the browser, module.exports in Node. */
(function (root) {
  "use strict";

  function bad() { var e = new Error("bad_file"); e.code = "bad_file"; return e; }
  function u16(b, i) { return b[i] | (b[i + 1] << 8); }
  function u32(b, i) { return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 16777216; }

  /* zip central directory → { name: {method, size, offset} } */
  function entries(b) {
    var end = -1;
    for (var i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (u32(b, i) === 0x06054b50) { end = i; break; }
    }
    if (end < 0) throw bad();
    var n = u16(b, end + 10), p = u32(b, end + 16), out = {}, dec = new TextDecoder();
    for (var k = 0; k < n; k++) {
      if (p + 46 > b.length || u32(b, p) !== 0x02014b50) throw bad();
      var nameLen = u16(b, p + 28), extra = u16(b, p + 30), comment = u16(b, p + 32);
      var name = dec.decode(b.subarray(p + 46, p + 46 + nameLen));
      out[name] = { method: u16(b, p + 10), size: u32(b, p + 20), offset: u32(b, p + 42) };
      p += 46 + nameLen + extra + comment;
    }
    return out;
  }

  function inflate(data) {
    if (typeof DecompressionStream === "undefined") return Promise.reject(bad());
    var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }

  function part(b, list, name) {
    var e = list[name];
    if (!e) return Promise.resolve(null);
    var o = e.offset;
    if (u32(b, o) !== 0x04034b50) return Promise.reject(bad());
    var start = o + 30 + u16(b, o + 26) + u16(b, o + 28), data = b.subarray(start, start + e.size);
    var go = e.method === 0 ? Promise.resolve(data) : e.method === 8 ? inflate(data) : Promise.reject(bad());
    return go.then(function (u) { return new TextDecoder().decode(u); }, function () { throw bad(); });
  }

  function unxml(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (m, e) {
      var l = e.toLowerCase();
      if (l === "amp") return "&"; if (l === "lt") return "<"; if (l === "gt") return ">";
      if (l === "quot") return '"'; if (l === "apos") return "'";
      var n = l.charAt(1) === "x" ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
      try { return String.fromCodePoint(n); } catch (x) { return ""; }
    });
  }
  /* the text of an <si> or <is>: every <t>, without phonetic runs */
  function textOf(xml) {
    var s = "", m, re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    xml = xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "");
    while ((m = re.exec(xml))) s += unxml(m[1]);
    return s;
  }
  function colIndex(ref) {
    var m = /^([A-Z]+)/.exec(ref || ""), n = 0;
    if (!m) return -1;
    for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64);
    return n - 1;
  }
  function attr(tag, name) {
    var m = new RegExp("\\s" + name + '="([^"]*)"').exec(tag);
    return m ? m[1] : "";
  }

  function sheetRows(xml, shared) {
    var rows = [], rm, rowRe = /<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g;
    while ((rm = rowRe.exec(xml))) {
      var cells = [], cm, cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, inner = rm[1] || "";
      while ((cm = cellRe.exec(inner))) {
        var tag = cm[1], body = cm[2] || "", type = attr(tag, "t"), at = colIndex(attr(tag, "r"));
        if (at < 0) at = cells.length;
        var v = /<v>([\s\S]*?)<\/v>/.exec(body), val;
        if (type === "inlineStr") val = textOf(body);
        else if (type === "s") val = v ? (shared[Number(v[1])] || "") : "";
        else if (type === "b") val = v ? (v[1] === "1" ? "TRUE" : "FALSE") : "";
        else val = v ? unxml(v[1]) : "";
        while (cells.length < at) cells.push("");
        cells[at] = val;
      }
      while (cells.length && cells[cells.length - 1] === "") cells.pop();
      cells.row = Number(attr(rm[0].slice(0, rm[0].indexOf(">") + 1), "r")) || (rows.length ? rows[rows.length - 1].row + 1 : 1);
      if (cells.some(function (c) { return String(c).trim() !== ""; })) rows.push(cells);
    }
    return rows;
  }

  /** bytes (Uint8Array of an .xlsx) → Promise of the first sheet's rows (arrays of text, each with .row = its number
   *  in the sheet); blank rows are left out. */
  function rows(bytes) {
    var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), list;
    try { list = entries(b); } catch (e) { return Promise.reject(bad()); }
    if (!list["xl/workbook.xml"]) return Promise.reject(bad());
    return Promise.all([part(b, list, "xl/workbook.xml"), part(b, list, "xl/_rels/workbook.xml.rels"), part(b, list, "xl/sharedStrings.xml")])
      .then(function (r) {
        var first = /<sheet\b[^>]*>/.exec(r[0] || ""), target = "";
        var rid = first ? (/\sr:id="([^"]*)"/.exec(first[0]) || [])[1] : "";
        if (rid && r[1]) {
          var rel = new RegExp('<Relationship\\b[^>]*\\sId="' + rid.replace(/[^\w]/g, "") + '"[^>]*>').exec(r[1]);
          if (rel) target = attr(rel[0], "Target");
        }
        var path = target ? (target.charAt(0) === "/" ? target.slice(1) : "xl/" + target.replace(/^\.\//, "")) : "xl/worksheets/sheet1.xml";
        if (!list[path]) path = "xl/worksheets/sheet1.xml";
        var shared = [], m, re = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
        while (r[2] && (m = re.exec(r[2]))) shared.push(textOf(m[1]));
        return part(b, list, path).then(function (xml) {
          if (xml == null) throw bad();
          return sheetRows(xml, shared);
        });
      });
  }

  /** CSV text → rows (quotes, "" inside quotes, new lines in quotes, a BOM, CRLF; .row = record number, as a
   *  spreadsheet counts it); blank lines are left out. */
  function csv(text) {
    var s = String(text || "").replace(/^﻿/, ""), out = [], row = [], cell = "", q = false, n = 1;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (q) {
        if (ch === '"') { if (s.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s.charAt(i + 1) === "\n") i++;
        row.push(cell); cell = "";
        row.row = n++;
        if (row.some(function (c) { return c.trim() !== ""; })) out.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    row.row = n;
    if (row.some(function (c) { return c.trim() !== ""; })) out.push(row);
    return out;
  }

  /** rows → tab-separated text as Excel puts it on the clipboard (a cell with a tab, line break or " is quoted, "" inside);
   *  rows with .row numbers get blank lines for the sheet's gaps, so row numbers in messages match the sheet. */
  function tsv(rows) {
    var out = [];
    (rows || []).forEach(function (r) {
      while (r.row && out.length < r.row - 1) out.push("");
      out.push(r.map(function (c) {
        c = String(c == null ? "" : c);
        return /[\t\r\n"]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
      }).join("\t"));
    });
    return out.join("\n");
  }

  var HEAD = {
    email: /อีเมล|e-?mail/i,
    full: /ชื่อ\s*[-–\/]?\s*(และ\s*)?(นาม)?สกุล|full\s*name/i,
    last: /สกุล|last\s*name|surname|family\s*name/i,
    first: /^ชื่อ(ต้น|จริง)?(\s|\/|$)|first\s*name|given\s*name|forename/i,
    prefix: /คำนำหน้า|prefix|salutation|^title\.?$/i,
    name: /ชื่อ|name/i,
    org: /หน่วยงาน|องค์กร|สังกัด|สโมสร|บริษัท|org|company|club|agency|affiliation/i
  };
  var THAI = /[\u0E00-\u0E7F]/;
  function clean(c) { return String(c == null ? "" : c).replace(/\s+/g, " ").trim(); }
  /** "นาย" + "สมชาย" → "นายสมชาย" (Thai titles join the name); "Mr." + "Tom" → "Mr. Tom". */
  function withPrefix(p, n) { return !p ? n : !n ? p : p + (THAI.test(p.slice(-1)) || /\.$/.test(p) && THAI.test(n.charAt(0)) ? "" : " ") + n; }

  /** table (rows of cells) → [{name, email, org}]: columns found by their headings (Thai or English, any order; a name may
   *  come as one column or as prefix + first + last; No. / phone columns are ignored), or, with no heading row, the column
   *  holding emails plus the others in order (name, then organisation). */
  function people(table) {
    var t = (table || []).map(function (r) { return (r || []).map(clean); }).filter(function (r) { return r.some(Boolean); });
    if (!t.length) return [];
    var head = t[0], col = { name: -1, email: -1, org: -1, first: -1, last: -1, prefix: -1 };
    var isHead = !head.some(function (c) { return c.indexOf("@") > -1; }) && head.some(function (c) { return HEAD.email.test(c); });
    if (isHead) {
      var taken = function (i) { return Object.keys(col).some(function (k) { return col[k] === i; }); };
      var find = function (key, re) { head.forEach(function (c, i) { if (col[key] < 0 && !taken(i) && re.test(c)) col[key] = i; }); };
      find("email", HEAD.email);
      find("name", HEAD.full);
      if (col.name < 0) { find("last", HEAD.last); find("first", HEAD.first); }
      find("prefix", HEAD.prefix);
      find("org", HEAD.org);
      if (col.name < 0 && col.first < 0) find("name", HEAD.name);
      if (col.first < 0 && col.last >= 0) { col.name = col.name < 0 ? col.last : col.name; col.last = -1; }
      t = t.slice(1);
    } else {
      var width = Math.max.apply(null, t.map(function (r) { return r.length; })), best = 1, most = -1;
      for (var i = 0; i < width; i++) {
        var n = t.filter(function (r) { return (r[i] || "").indexOf("@") > -1; }).length;
        if (n > most) { most = n; best = i; }
      }
      col.email = most > 0 ? best : 1;
    }
    var rest = [];
    for (var j = 0; j < Math.max.apply(null, t.map(function (r) { return r.length; }).concat([3])); j++) {
      if (j !== col.email && j !== col.name && j !== col.org) rest.push(j);
    }
    if (col.name < 0 && col.first < 0) col.name = rest.shift();
    if (col.org < 0 && !isHead) col.org = rest.shift();
    var cell = function (r, i) { return i >= 0 ? r[i] || "" : ""; };
    return t.map(function (r) {
      var name = col.first >= 0 ? [cell(r, col.first), cell(r, col.last)].filter(Boolean).join(" ") : cell(r, col.name);
      return { name: withPrefix(cell(r, col.prefix), name), email: cell(r, col.email), org: cell(r, col.org) };
    });
  }

  var XlsxRead = { rows: rows, csv: csv, tsv: tsv, people: people };
  if (typeof module !== "undefined" && module.exports) module.exports = XlsxRead;
  else root.XlsxRead = XlsxRead;
})(typeof window !== "undefined" ? window : this);
