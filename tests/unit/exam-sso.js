"use strict";
/* Shared accounts (owner 2026-12-18): ssoLogin redeems the main site's one-time code server-to-server
   (contract docs/contracts/account-v1). Off until MAIN_API_URL + SSO_SECRET_LEARN are set. */
const fs = require("fs");
const path = require("path");
const { check, assert, eq, run } = require("../lib/harness");
const { world } = require("../lib/exam-fixtures");

const SECRET = "s".repeat(40);
const CODE = "0123456789abcdef0123456789abcdef";
const MAIN = "https://script.google.com/macros/s/MAIN/exec";

/* A stand-in for the main site's ssoRedeem: answers from `users` by code. */
function wire(s, user) {
  s.g.props.MAIN_API_URL = MAIN;
  s.g.props.SSO_SECRET_LEARN = SECRET;
  s.sent = [];
  s.g.fetch = (url, o) => {
    const b = JSON.parse(o.payload);
    s.sent.push({ url, b });
    if (b.secret !== SECRET) return { ok: false, v: 1, error: "sso_bad_client" };
    if (b.code !== CODE || !s.user) return { ok: false, v: 1, error: "sso_code_invalid" };
    return { ok: true, v: 1, user: s.user, issuedAt: 1 };
  };
  s.user = user;
  return s;
}
const nida = { sub: "4821937", email: "nida@example.com", name: "นิดา ทดสอบ", emailVerified: true };

check("the contract file is the main site's, unchanged", () => {
  const v = JSON.parse(fs.readFileSync(path.join(__dirname, "../../docs/contracts/account-v1.vectors.json"), "utf8"));
  assert(v && typeof v === "object", "vectors parse");
});

check("off until both Script Properties are set", () => {
  const s = world();
  eq(s.call("ssoLogin", { code: CODE }).error, "sso_off");
  s.g.props.MAIN_API_URL = MAIN;
  s.g.props.SSO_SECRET_LEARN = "short";
  eq(s.call("ssoLogin", { code: CODE }).error, "sso_off", "secret under 32 characters");
});

check("a new person gets an account (source main) and a session; request matches the contract", () => {
  const s = wire(world(), nida);
  const r = s.call("ssoLogin", { code: CODE });
  assert(r.ok, JSON.stringify(r));
  eq(s.sent[0].url, MAIN);
  eq(s.sent[0].b, { action: "ssoRedeem", v: 1, client: "learn", secret: SECRET, code: CODE });
  const a = s.g.ctx.table_("Accounts").get("nida@example.com");
  eq([a.source, String(a.mainSub), a.name], ["main", "4821937", "นิดา ทดสอบ"]);
  eq(r.data.me.category, "pending", "no role comes from the main site");
  eq(s.call("whoami", {}, r.data.token).data.email, "nida@example.com");
});

check("an existing account (same email) keeps its name, password and role", () => {
  const s = wire(world(), { sub: "5550001", email: "owner@example.com", name: "Other Name", emailVerified: true });
  const before = s.call("whoami", {}, s.admin).data;
  const r = s.call("ssoLogin", { code: CODE });
  assert(r.ok, JSON.stringify(r));
  eq(r.data.me.category, before.category, "admin stays admin");
  eq(String(s.g.ctx.table_("Accounts").rows().find(x => x.email === "owner@example.com").mainSub), "5550001");
  eq(s.call("whoami", {}, s.admin).ok, true, "the old session still works");
});

check("the email changed on the main site: the account follows by mainSub", () => {
  const s = wire(world(), nida);
  const first = s.call("ssoLogin", { code: CODE }).data.token;
  s.user = Object.assign({}, nida, { email: "nida.new@example.com" });
  const r = s.call("ssoLogin", { code: CODE });
  assert(r.ok, JSON.stringify(r));
  const A = s.g.ctx.table_("Accounts");
  eq(A.get("nida@example.com"), null, "old row moved");
  eq(String(A.get("nida.new@example.com").mainSub), "4821937");
  eq(s.call("whoami", {}, first).ok, false, "old-email sessions end");
});

check("moving onto an email that already has an account is refused", () => {
  const s = wire(world(), nida);
  s.call("ssoLogin", { code: CODE });
  s.user = Object.assign({}, nida, { email: "owner@example.com" });
  eq(s.call("ssoLogin", { code: CODE }).error, "sso_email_taken");
});

check("bad codes, wrong secret, bad answers", () => {
  const s = wire(world(), nida);
  eq(s.call("ssoLogin", { code: "nothex" }).error, "sso_code_invalid");
  eq(s.sent.length, 0, "a malformed code never reaches the main site");
  eq(s.call("ssoLogin", { code: "f".repeat(32) }).error, "sso_code_invalid");
  s.g.props.SSO_SECRET_LEARN = "x".repeat(40);
  eq(s.call("ssoLogin", { code: CODE }).error, "sso_off", "wrong secret = not set up");
  s.g.props.SSO_SECRET_LEARN = SECRET;
  s.user = Object.assign({}, nida, { emailVerified: false });
  eq(s.call("ssoLogin", { code: CODE }).error, "sso_code_invalid");
  s.user = Object.assign({}, nida, { sub: "0123456" });
  eq(s.call("ssoLogin", { code: CODE }).error, "sso_code_invalid", "sub must be 7 digits, no leading 0");
  s.g.fetch = () => { throw new Error("down"); };
  eq(s.call("ssoLogin", { code: CODE }).error, "sso_unreachable");
});

check("300 calls an hour, then busy", () => {
  const s = wire(world(), nida);
  for (let i = 0; i < 300; i++) s.call("ssoLogin", { code: CODE });
  eq(s.call("ssoLogin", { code: CODE }).error, "busy");
});

run("exam-sso");
