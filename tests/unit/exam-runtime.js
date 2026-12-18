/* server/gas runtime: the journal the server saves after each request, and how values are kept. */
"use strict";
const { check, assert, eq, run } = require("../lib/harness");
const { createRuntime } = require("../../server/gas/runtime");

function rt(parse) {
  const r = createRuntime({ parse, clock: () => 1765170000000 });
  const ss = r.ctx.SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.insertSheet("T");
  r.journal.take();
  return { r, sh };
}

check("setValues on row 5 gives one row op with pos 5 and the whole row", () => {
  const { r, sh } = rt(false);
  sh.getRange(5, 2, 1, 2).setValues([["a", 7]]);
  const ops = r.journal.take();
  eq(ops.map(o => [o.t, o.sheet, o.pos]), [["row", "T", 5]]);
  eq(ops[0].row, ["", "a", 7]);
});

check("deleteRow(3) gives a del op", () => {
  const { r, sh } = rt(false);
  for (let i = 0; i < 4; i++) sh.appendRow([i]);
  r.journal.take();
  sh.deleteRow(3);
  eq(r.journal.take(), [{ t: "del", sheet: "T", pos: 3 }]);
  eq(sh.data.map(x => x[0]), [0, 1, 3]);
});

check("server mode keeps '0812' as text and strips one leading quote", () => {
  const { sh } = rt(false);
  sh.appendRow(["0812", "'0812", "''x", "TRUE"]);
  eq(sh.data[0], ["0812", "0812", "'x", "TRUE"]);
});

check("test mode copies Sheets: '0812' becomes 812", () => {
  const { sh } = rt(true);
  sh.appendRow(["0812", "'0812"]);
  eq(sh.data[0], [812, "0812"]);
});

check("MailApp.sendEmail gives a mail op and does not throw; props and files are journaled", () => {
  const sent = [];
  const { r } = rt(false);
  r.ctx.MailApp.sendEmail({ to: "a@example.com", subject: "s", body: "b" });
  r.ctx.PropertiesService.getScriptProperties().setProperty("K", 5);
  const f = r.ctx.DriveApp.createFolder("x").createFile(r.ctx.Utilities.newBlob([1, 2], "image/png", "a.png"));
  f.setTrashed(true);
  const ts = r.journal.take().map(o => o.t);
  eq(ts, ["mail", "prop", "folder", "file", "file"]);
  eq(r.store.props.K, "5");
  assert(!sent.length);
});

check("secret properties come from secretProps and never from the store", () => {
  const r = createRuntime({ secretProps: { CODE_PEPPER: "p".repeat(40) } });
  const P = r.ctx.PropertiesService.getScriptProperties();
  eq(P.getProperty("CODE_PEPPER"), "p".repeat(40));
  eq(r.store.props.CODE_PEPPER, undefined);
});

run("exam-runtime");
