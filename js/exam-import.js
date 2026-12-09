/* exam-import.js — questions pasted from Excel / Google Sheets (tab-separated, header row optional) → the saveExam
   question shape. Pure: window.ExamImport in the browser, module.exports in Node (tests).
   Columns (apps-script/exam/questions-template.csv): section, type, question_th, question_en, A_th, A_en … F_th, F_en,
   answer, points, guide, image_url, video_url. answer: A (choice), A,C (multi), true/false (truefalse),
   7.5±0.5 (number), a|b|c (short), blank (written). Rows count like the sheet: the header is row 1 when present.
   parse(text) → { items: [{ row, section, q }], errors: [{ row, why }] }; why ∈ columns, type, text, options, answer,
   written_answer, points. */
(function (root) {
  "use strict";
  var LETTERS = ["A", "B", "C", "D", "E", "F"];
  var COLUMNS = ["section", "type", "question_th", "question_en"];
  LETTERS.forEach(function (l) { COLUMNS.push(l + "_th", l + "_en"); });
  COLUMNS = COLUMNS.concat(["answer", "points", "guide", "image_url", "video_url"]);
  var TYPES = { choice: "choice", truefalse: "truefalse", "true/false": "truefalse", tf: "truefalse", multi: "multi",
    number: "number", short: "short", written: "written" };

  /* Splits clipboard text into rows of cells; a cell that starts with " may hold tabs, line breaks and "" (Excel quoting). */
  function records(text) {
    var rows = [], row = [], cell = "", i = 0, s = String(text || "").replace(/^﻿/, "");
    var quoted = false, start = true;
    for (; i < s.length; i++) {
      var ch = s[i];
      if (quoted) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
        continue;
      }
      if (start && ch === '"') { quoted = true; start = false; continue; }
      start = false;
      if (ch === "\t") { row.push(cell); cell = ""; start = true; }
      else if (ch === "\r" || ch === "\n") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = ""; start = true;
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  function num(v) { v = String(v).trim().replace(",", "."); return v !== "" && isFinite(Number(v)) ? Number(v) : NaN; }

  function parse(text) {
    var recs = records(text), items = [], errors = [];
    var header = recs.length && /^section(\s|·|$)/.test(String(recs[0][0] || "").trim().toLowerCase()); /* "section" or "section · ส่วน / Part" */
    recs.forEach(function (cells, idx) {
      var row = idx + 1;
      if (header && idx === 0) return;
      if (!cells.some(function (c) { return String(c).trim(); })) return;
      var bad = function (why) { errors.push({ row: row, why: why }); };
      if (cells.length < 4 || cells.length > COLUMNS.length) return bad("columns");
      var c = {};
      COLUMNS.forEach(function (k, i) { c[k] = i < cells.length ? String(cells[i]) : ""; });
      ["section", "type", "answer", "points", "image_url", "video_url"].forEach(function (k) { c[k] = c[k].trim(); });
      var type = TYPES[c.type.toLowerCase()];
      if (!type) return bad("type");
      var q = { type: type, textTh: c.question_th.trim(), textEn: c.question_en.trim(), media: {}, points: 1, key: null,
        guide: c.guide.trim(), explainTh: "", explainEn: "" };
      if (c.image_url) q.media.image = c.image_url;
      if (c.video_url) q.media.video = c.video_url;
      if (!q.textTh && !q.textEn && !q.media.image && !q.media.video) return bad("text");
      if (c.points !== "") {
        q.points = num(c.points);
        if (!(q.points > 0 && q.points <= 1000)) return bad("points");
      }
      var a = c.answer;
      if (type === "choice" || type === "multi") {
        q.options = [];
        LETTERS.forEach(function (l) {
          var th = c[l + "_th"].trim(), en = c[l + "_en"].trim();
          if (th || en) q.options.push({ id: l.toLowerCase(), th: th, en: en });
        });
        if (q.options.length < 2) return bad("options");
        var ids = q.options.map(function (o) { return o.id; });
        var picks = a.toLowerCase().split(/[\s,;]+/).filter(Boolean);
        if (!picks.length || picks.some(function (p) { return ids.indexOf(p) < 0; })) return bad("answer");
        if (type === "choice") { if (picks.length !== 1) return bad("answer"); q.key = picks[0]; }
        else q.key = picks.filter(function (p, i) { return picks.indexOf(p) === i; });
      } else if (type === "truefalse") {
        var v = a.toLowerCase();
        if (["true", "t", "ถูก"].indexOf(v) > -1) q.key = "t";
        else if (["false", "f", "ผิด"].indexOf(v) > -1) q.key = "f";
        else return bad("answer");
      } else if (type === "number") {
        var m = /^(.+?)(?:\s*(?:±|\+\/-|\+-)\s*(.+))?$/.exec(a);
        var val = m ? num(m[1]) : NaN, tol = m && m[2] !== undefined ? num(m[2]) : 0;
        if (!isFinite(val) || !isFinite(tol) || tol < 0) return bad("answer");
        q.key = { value: val, tol: tol };
      } else if (type === "short") {
        q.key = a.split("|").map(function (x) { return x.trim(); }).filter(Boolean);
        if (!q.key.length) return bad("answer");
      } else if (a) return bad("written_answer");
      items.push({ row: row, section: c.section, q: q });
    });
    return { items: items, errors: errors };
  }

  var api = { COLUMNS: COLUMNS, parse: parse, records: records };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.ExamImport = api;
})(this);
