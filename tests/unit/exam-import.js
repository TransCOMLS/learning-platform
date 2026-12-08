"use strict";
/* Question import from an Excel paste (js/exam-import.js): every type, row errors with row numbers, quoted cells. */
const fs = require("fs");
const path = require("path");
const { check, eq, run } = require("../lib/harness");
const X = require("../../js/exam-import.js");

/* The template as Excel puts it on the clipboard: tab-separated, header row first. */
const templateTsv = () => {
  const csv = fs.readFileSync(path.join(__dirname, "../../apps-script/exam/questions-template.csv"), "utf8").replace(/^﻿/, "");
  const cells = l => { // plain CSV line → cells (quotes, doubled quotes)
    const out = []; let cur = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
    }
    out.push(cur); return out;
  };
  return csv.trim().split(/\r?\n/).map(l => cells(l).join("\t")).join("\n");
};
const HEAD = X.COLUMNS.join("\t");
const line = o => X.COLUMNS.map(c => o[c] || "").join("\t");

check("template has the 21 columns in the agreed order", () => {
  eq(X.COLUMNS.length, 21);
  eq(X.COLUMNS.slice(0, 6), ["section", "type", "question_th", "question_en", "A_th", "A_en"]);
  eq(X.COLUMNS.slice(-5), ["answer", "points", "guide", "image_url", "video_url"]);
  eq(templateTsv().split("\n")[0], HEAD);
  eq(templateTsv().split("\n").map(l => l.split("\t").length), [21, 21, 21, 21, 21, 21, 21]);
});

check("every type parses", () => {
  const r = X.parse(templateTsv());
  eq(r.errors, []);
  eq(r.items.map(i => i.q.type), ["choice", "truefalse", "multi", "number", "short", "written"]);
  eq(r.items.map(i => i.row), [2, 3, 4, 5, 6, 7], "row numbers count the header");
  const [ch, tf, mu, nu, sh, wr] = r.items.map(i => i.q);
  eq(ch.options, [{ id: "a", th: "3 คน", en: "3" }, { id: "b", th: "5 คน", en: "5" }, { id: "c", th: "7 คน", en: "7" }]);
  eq([ch.key, ch.points], ["b", 2]);
  eq([tf.key, tf.options], ["t", undefined]);
  eq(mu.key, ["a", "b"]);
  eq(nu.key, { value: 3, tol: 0.1 });
  eq(sh.key, ["Barracuda", "บาราคูดา"]);
  eq([wr.key, wr.points, wr.guide], [null, 5, "ต้องมี 3 ประเด็น"]);
  eq(r.items.map(i => i.section), ["ส่วนที่ 1 กติกา", "ส่วนที่ 1 กติกา", "ส่วนที่ 1 กติกา", "ส่วนที่ 2 ท่า", "ส่วนที่ 2 ท่า", "ส่วนที่ 2 ท่า"]);
});

check("answer forms: lower-case letters, A, C with spaces, ผิด, 7,5 +- 0,5, points blank = 1, media", () => {
  const r = X.parse([
    line({ type: "multi", question_th: "ก", A_th: "1", B_th: "2", C_th: "3", answer: "a, C" }),
    line({ type: "TrueFalse", question_th: "ข", answer: "ผิด" }),
    line({ type: "number", question_en: "c", answer: "7,5 +- 0,5", image_url: "https://example.com/a.png", video_url: "https://youtu.be/abcdefghijk" }),
    line({ type: "number", question_en: "d", answer: "12" })
  ].join("\r\n"));
  eq(r.errors, []);
  eq(r.items.map(i => i.row), [1, 2, 3, 4], "no header → first line is row 1");
  eq(r.items[0].q.key, ["a", "c"]);
  eq(r.items[1].q.key, "f");
  eq([r.items[2].q.key, r.items[2].q.points], [{ value: 7.5, tol: 0.5 }, 1]);
  eq(r.items[2].q.media, { image: "https://example.com/a.png", video: "https://youtu.be/abcdefghijk" });
  eq(r.items[3].q.key, { value: 12, tol: 0 });
});

check("row errors listed with row numbers", () => {
  const r = X.parse([HEAD,
    line({ type: "choice", question_th: "ดี", A_th: "1", B_th: "2", answer: "A" }),     // 2 ok
    line({ type: "essay", question_th: "x" }),                                          // 3 type
    line({ type: "choice", A_th: "1", B_th: "2", answer: "A" }),                        // 4 text
    line({ type: "choice", question_th: "x", A_th: "1", answer: "A" }),                 // 5 options
    line({ type: "choice", question_th: "x", A_th: "1", B_th: "2", answer: "D" }),      // 6 answer
    "",                                                                                 // 7 blank: skipped
    line({ type: "number", question_th: "x", answer: "ประมาณ 3" }),                     // 8 answer
    line({ type: "short", question_th: "x", answer: "" }),                              // 9 answer
    line({ type: "written", question_th: "x", answer: "ตัวอย่าง" }),                     // 10 written_answer
    line({ type: "truefalse", question_th: "x", answer: "yes" }),                       // 11 answer
    line({ type: "choice", question_th: "x", A_th: "1", B_th: "2", answer: "A", points: "0" }), // 12 points
    "choice\tแค่สองช่อง"                                                                 // 13 columns
  ].join("\n"));
  eq(r.items.map(i => i.row), [2]);
  eq(r.errors, [{ row: 3, why: "type" }, { row: 4, why: "text" }, { row: 5, why: "options" }, { row: 6, why: "answer" },
    { row: 8, why: "answer" }, { row: 9, why: "answer" }, { row: 10, why: "written_answer" }, { row: 11, why: "answer" },
    { row: 12, why: "points" }, { row: 13, why: "columns" }]);
});

check("quoted cells from Excel keep tabs, line breaks and quotes; the next row is still counted right", () => {
  const r = X.parse([HEAD,
    line({ type: "written", question_th: '"บรรทัดแรก\nบรรทัดที่ ""สอง"""', guide: '"a\tb"' }),
    line({ type: "short", question_th: "x", answer: "ok" })].join("\n"));
  eq(r.errors, []);
  eq(r.items[0].q.textTh, 'บรรทัดแรก\nบรรทัดที่ "สอง"');
  eq(r.items[0].q.guide, "a\tb");
  eq(r.items.map(i => i.row), [2, 3]);
});

run("exam-import").then(f => process.exit(f ? 1 : 0));
