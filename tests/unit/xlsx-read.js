"use strict";
/* js/xlsx-read.js: the first sheet of an .xlsx (no library), CSV text, and the people columns staff upload. */
const fs = require("fs"), path = require("path");
const { check, assert, eq, run } = require("../lib/harness");
const X = require("../../js/xlsx-read.js");

const bytes = f => new Uint8Array(fs.readFileSync(path.resolve(__dirname, "..", "..", f)));

check("reads the first sheet of an Excel file (shared strings, & <, numbers; empty cells at the end and blank rows dropped)", async () => {
  eq(await X.rows(bytes("tests/fixtures/people.xlsx")), [
    ["อีเมล", "ชื่อ-นามสกุล", "หน่วยงาน"],
    ["Ann@Example.com ", "Ann & <Co>", "สโมสร ก"],
    ["b@example.com", "บี สมมุติ"],
    ["c@example.com", "12345", "x"]
  ]);
});

check("reads inline strings, rich text, formulas' values, stored entries and the sheet named in workbook.xml", async () => {
  eq(await X.rows(bytes("tests/fixtures/inline.xlsx")), [
    ["Name", "Email"],
    ["Dee Rich", "d@example.com", "gap"],
    ["TRUE", "ก&ข@example.com"]
  ]);
});

check("the template: the first sheet holds only the header row, and it reads back as people columns", async () => {
  const rows = await X.rows(bytes("templates/people-template.xlsx"));
  eq(rows, [["ลำดับ / No.", "คำนำหน้า / Prefix", "ชื่อ / First name", "นามสกุล / Last name", "อีเมล / E-mail", "หน่วยงาน / Organisation (ไม่บังคับ)"]]);
  eq(X.people(rows.concat([["1", "นาย", "สมมุติ", "ทดสอบ", "a@example.com", "สโมสรสมมุติ"]])),
    [{ name: "นายสมมุติ ทดสอบ", email: "a@example.com", org: "สโมสรสมมุติ" }]);
});

check("people: a participant form (No. · Prefix · First Name · Last Name · E-mail · Phone) → prefix + first + last; No. and phone ignored", async () => {
  eq(X.people(await X.rows(bytes("tests/fixtures/participants.xlsx"))), [
    { name: "Ms. Jane Sample", email: "jane@example.com", org: "" },
    { name: "Mr. Tom Example", email: "tom@example.com", org: "" },
    { name: "นางสาวสมใจ สมมุติ", email: "somjai@example.com", org: "" },
    { name: "Ken Noprefix", email: "ken@example.com", org: "" }
  ]);
});

check("people: Thai split-name headings, a full-name column wins over split ones, and an organisation column still counts", () => {
  eq(X.people([["คำนำหน้า", "ชื่อ", "นามสกุล", "อีเมล", "สังกัด"], ["ดร.", "สมชาย", "ตัวอย่าง", "s@example.com", "ชมรม"]]),
    [{ name: "ดร.สมชาย ตัวอย่าง", email: "s@example.com", org: "ชมรม" }]);
  eq(X.people([["Title", "Given name", "Surname", "Email"], ["Dr", "Ann", "Lee", "a@example.com"]]),
    [{ name: "Dr Ann Lee", email: "a@example.com", org: "" }]);
  eq(X.people([["ลำดับ", "ชื่อ-นามสกุล", "อีเมล", "เบอร์โทร"], ["1", "ก ข", "a@example.com", "0800000000"]]),
    [{ name: "ก ข", email: "a@example.com", org: "" }]);
});

check("a file that is not a workbook is refused with code bad_file", async () => {
  for (const b of [new Uint8Array([1, 2, 3]), new TextEncoder().encode("name,email\n"), bytes("img/crest-160.png")]) {
    let code = null;
    try { await X.rows(b); } catch (e) { code = e.code; }
    eq(code, "bad_file");
  }
});

check("csv: commas, quotes, doubled quotes, new lines in quotes, a BOM and CRLF", () => {
  eq(X.csv('﻿name,email\r\n"Doe, Jane","j@example.com"\r\n"Say ""hi""",x@example.com\n"two\nlines",y\n\n'), [
    ["name", "email"], ["Doe, Jane", "j@example.com"], ['Say "hi"', "x@example.com"], ["two\nlines", "y"]
  ]);
});

check("people: finds the columns by their headings in any order and drops the heading row", () => {
  eq(X.people([["อีเมล", "ชื่อ-นามสกุล", "หน่วยงาน"], ["a@example.com", "ก ข", "สโมสร"], ["b@example.com", "ค", ""]]), [
    { name: "ก ข", email: "a@example.com", org: "สโมสร" }, { name: "ค", email: "b@example.com", org: "" }
  ]);
  eq(X.people([["Organisation", "E-mail", "Full name"], ["Org", "a@example.com", "Ann"]]), [{ name: "Ann", email: "a@example.com", org: "Org" }]);
  eq(X.people([["ชื่อ", "e-mail address"], ["Ann", "a@example.com"]]), [{ name: "Ann", email: "a@example.com", org: "" }]);
});

check("people: no heading row → name, email, organisation in that order; new lines in a cell become spaces", () => {
  eq(X.people([["Ann", "a@example.com", "Org\nTwo"], ["Ben", "b@example.com"]]), [
    { name: "Ann", email: "a@example.com", org: "Org Two" }, { name: "Ben", email: "b@example.com", org: "" }
  ]);
});

check("people: an email in the first column without headings is still found", () => {
  eq(X.people([["a@example.com", "Ann"], ["b@example.com", "Ben", "Org"]]), [
    { name: "Ann", email: "a@example.com", org: "" }, { name: "Ben", email: "b@example.com", org: "Org" }
  ]);
});

check("rows keep their sheet row numbers (blank rows skipped, numbers kept); csv lines too", async () => {
  eq((await X.rows(bytes("tests/fixtures/inline.xlsx"))).map(r => r.row), [1, 3, 4]);
  eq((await X.rows(bytes("tests/fixtures/people.xlsx"))).map(r => r.row), [1, 2, 3, 5]);
  eq(X.csv("a,b\n\n\"x\ny\",z\nq\n").map(r => r.row), [1, 3, 4]);  // a line break inside quotes stays in one row
});

check("tsv: rows → text as Excel copies it (tabs, quoted cells), blank lines where the sheet had gaps", () => {
  const rows = [["section", "type"], ["s", 'say "hi"', "a\tb", "two\nlines"]];
  rows[0].row = 1; rows[1].row = 3;
  eq(X.tsv(rows), 'section\ttype\n\ns\t"say ""hi"""\t"a\tb"\t"two\nlines"');
  eq(X.tsv([["a"], ["b"]]), "a\nb");
});

check("the question template (.xlsx) reads back into the same questions as the CSV template", async () => {
  const I = require("../../js/exam-import.js");
  const rows = await X.rows(bytes("templates/questions-template.xlsx"));
  /* bilingual headings (owner 2026-12-09): the column code first, then Thai / English */
  eq(rows[0].slice(0, 2), ["section · ส่วน / Part", "type · ประเภท / Type"]);
  assert(rows[0].every(h => /^[a-zA-Z_]+ · .+ \/ .+$/.test(h)), "every heading: code · Thai / English");
  const fromX = I.parse(X.tsv(rows));
  const fromCsv = I.parse(X.tsv(X.csv(fs.readFileSync(path.resolve(__dirname, "../../apps-script/exam/questions-template.csv"), "utf8"))));
  eq(fromX.errors, []);
  eq(fromX.items.length, 6);
  eq(fromX, fromCsv);
});

check("a bilingual header row (\"section · ส่วน / Part\") is still recognised as the header", () => {
  const I = require("../../js/exam-import.js");
  const r = I.parse("section · ส่วน / Part\ttype · ประเภท / Type\tquestion_th\tquestion_en\nส่วน ก\ttruefalse\tข้อความ" + "\t".repeat(13) + "\ttrue");
  eq(r.errors, []);
  eq(r.items.length, 1);
  eq(r.items[0].row, 2);
});

check("an Excel cell typed as TRUE / a number still imports (true/false answer, points)", () => {
  const I = require("../../js/exam-import.js");
  const r = I.parse(X.tsv([["ส่วน ก", "truefalse", "ข้อความ", "", "", "", "", "", "", "", "", "", "", "", "", "", "TRUE", "2"]]));
  eq(r.errors, []);
  eq([r.items[0].q.key, r.items[0].q.points], ["t", 2]);
});

run("unit/xlsx-read");
