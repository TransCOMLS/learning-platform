/* Moving servers: MAINTENANCE stops every action but the public certificate check; FILE_URL_BASE points image links at the new server. */
"use strict";
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

check("MAINTENANCE=1 answers 'maintenance' to every action except verifyCert", () => {
  const s = world();
  s.g.props.MAINTENANCE = "1";
  eq(s.call("enter", { code: "ABCD-EFGH" }).error, "maintenance");
  eq(s.call("courses", {}, s.admin).error, "maintenance");
  eq(s.call("requestCode", { email: "a@example.com" }).error, "maintenance");
  const v = s.call("verifyCert", { code: "AAAA-BBBB-CCCC" });
  assert(v.error !== "maintenance", JSON.stringify(v));
  delete s.g.props.MAINTENANCE;
  assert(s.call("courses", {}, s.admin).ok);
});

check("uploadImage links to FILE_URL_BASE + id when it is set", () => {
  const s = world();
  s.g.props.FILE_URL_BASE = "https://learn-api.prathaitranslation.com/files/";
  const r = s.call("uploadImage", { name: "pose.png", type: "image/png", base64: Buffer.from("png-bytes").toString("base64") }, s.admin);
  assert(r.ok, JSON.stringify(r));
  const f = s.g.drive.files[s.g.drive.files.length - 1];
  eq(r.data.url, "https://learn-api.prathaitranslation.com/files/" + f.id);
});

check("strings: the maintenance message exists for examinees and staff in both languages", () => {
  const vm = require("vm"), fs = require("fs"), ctx = { window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("js/strings.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync("js/strings-en.js", "utf8"), ctx);
  const STR = ctx.window.STR, EN = ctx.window.STR_EN;
  assert(STR["exam.err.maintenance"] && STR["exam.err.maintenance.en"]);
  assert(STR["staff.err.maintenance"] && EN["staff.err.maintenance"]);
});

run("exam-maintenance");
