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

check("the template: the first sheet holds only the header row", async () => {
  eq(await X.rows(bytes("templates/people-template.xlsx")), [["ชื่อ-นามสกุล", "อีเมล", "หน่วยงาน (ไม่บังคับ)"]]);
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

run("unit/xlsx-read");
