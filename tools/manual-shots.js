/* Screenshots for the exam-system manual (docs/manual/). Runs the real pages against the mocked backend
   (tests/lib) with made-up people, adds numbered red markers, and saves PNGs to docs/manual/img/.
   Usage: node tools/manual-shots.js [--en] [scene …]   (no names = every scene; --en = English site, made-up English names,
   saved to docs/manual/img-en/ for exam-manual-en.html). Then: node tools/make-manual.js [--en] */
"use strict";
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const server = require("../tests/lib/server");
const { attach } = require("../tests/lib/exam-backend");
const { examData } = require("../tests/lib/exam-sample");

const EN = process.argv.includes("--en");
const OUT = path.join(__dirname, "../docs/manual/" + (EN ? "img-en" : "img"));
/* the made-up data shown in the pictures, per language (course names stay Thai + English, as real courses are) */
const L = EN ? {
  admin: "System admin", manager: "Mana Prasan", proctor: "Preecha Khumsob", coord: "Prasan Nuayngan",
  pool: "Competition pool (sample picture)", clip: "▶ Video clip", written: "Look at difficulty, execution and synchronisation, then add up the points by the rules",
  reg: ["Somsak Wongwai", "Swimming Club D"], diving: "หลักสูตรผู้ตัดสินกระโดดน้ำ",
  orgs: ["Swimming Club A", "Swimming Club B", "Swimming Club C"],
  people: ["Somchai Jaidee", "Somying Tangjai", "Wilai Raknam", "Prasert Mankong", "Arunee Saengthong", "Thanapon Srisuk"]
} : {
  admin: "ผู้ดูแลระบบ", manager: "คุณมานะ ผู้ประสานงาน", proctor: "คุณปรีชา คุมสอบ", coord: "คุณประสาน หน่วยงาน",
  pool: "สระแข่งขัน (ภาพตัวอย่าง)", clip: "▶ คลิปวิดีโอ", written: "ดูความยาก การแสดง และความพร้อมเพรียง แล้วรวมคะแนนตามกติกา",
  reg: ["สมศักดิ์ ว่องไว", "สโมสรว่ายน้ำ ง"], diving: "หลักสูตรผู้ตัดสินกระโดดน้ำ",
  orgs: ["สโมสรว่ายน้ำ ก", "สโมสรว่ายน้ำ ข", "สโมสรว่ายน้ำ ค"],
  people: ["สมชาย ใจดี", "สมหญิง ตั้งใจ", "วิไล รักน้ำ", "ประเสริฐ มั่นคง", "อรุณี แสงทอง", "ธนพล ศรีสุข"]
};
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const OWNER = "owner@example.com";
const PORT = 8767;
let srv, browser;

/* ---------- a page with its own backend ---------- */
async function open(o = {}) {
  const phone = o.phone;
  const ctx = await browser.newContext({ viewport: { width: phone ? 390 : 1280, height: o.height || (phone ? 780 : 860) },
    deviceScaleFactor: 2, colorScheme: "light", locale: EN ? "en-GB" : "th-TH", timezoneId: "Asia/Bangkok", serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.route(new RegExp("^https?://(?!localhost:" + PORT + ")"), r => r.abort());
  await ctx.route(/^https:\/\/lh3\.googleusercontent\.com\//, r => r.fulfill({ status: 200, contentType: "image/svg+xml", body: POOL_SVG }));
  await ctx.route(/^https:\/\/www\.youtube-nocookie\.com\//, r => r.fulfill({ status: 200, contentType: "text/html; charset=utf-8",
    body: "<!doctype html><meta charset=utf-8><title>clip</title><body style='margin:0;background:#111;color:#fff;display:grid;place-items:center;font:20px sans-serif'>" + L.clip + "</body>" }));
  const s = await attach(ctx);
  s.g.ctx.setup();
  const admin = s.signIn(OWNER);
  s.call("saveStaff", { email: OWNER, name: L.admin, role: "admin" }, admin);
  const t = { ctx, s, admin, phone };
  if (o.seed) o.seed(t);
  if (o.as) {
    const token = o.as === OWNER ? admin : s.signIn(o.as);
    await ctx.addInitScript(tok => { try { localStorage.setItem("tl.staffToken", JSON.stringify(tok)); } catch (e) { /* */ } }, token);
  }
  await ctx.addInitScript(en => { try { localStorage.setItem("tl.lastBackup", String(Date.now())); if (en) localStorage.setItem("tl.lang", JSON.stringify("en")); } catch (e) { /* */ } }, EN);
  await ctx.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    const st = document.createElement("style");
    st.textContent = "#toast{display:none!important} .bottom-nav{display:none!important} body{padding-bottom:0!important} html.man-clip .site-header,html.man-clip .exam-bar.is-sticky,html.man-clip .staff-savebar,.dash-side{position:static!important}";
    document.head.appendChild(st);
  }));
  t.page = await ctx.newPage();
  t.page.on("pageerror", e => console.error("  page error:", e.message));
  return t;
}
const POOL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="300" viewBox="0 0 640 300"><rect width="640" height="300" fill="#bfe3f5"/>
<rect x="20" y="60" width="600" height="220" fill="#2b8cc4"/>${[0, 1, 2, 3, 4].map(i => `<line x1="20" y1="${104 + i * 44}" x2="620" y2="${104 + i * 44}" stroke="#fff" stroke-dasharray="10 8" stroke-width="3"/>`).join("")}
<text x="320" y="40" text-anchor="middle" font-family="sans-serif" font-size="26" fill="#01417b">${L.pool}</text></svg>`;

function course(t, o = {}) {
  return t.s.call("saveCourse", { course: { nameTh: o.nameTh || "หลักสูตรผู้ตัดสินว่ายน้ำลีลา", nameEn: o.nameEn || "Artistic Swimming Judges",
    organiser: o.organiser || "สมาคมกีฬาทางน้ำสมมุติ", startDate: "2026-12-11", endDate: "2026-12-15" } }, t.admin).data;
}
function exam(t, courseId, o = {}) {
  const r = t.s.call("saveExam", examData(courseId, o), t.admin);
  if (!r.ok) throw new Error("saveExam " + r.error);
  if (o.open) t.s.call("setExamState", { id: r.data.exam.id, state: "open" }, t.admin);
  return r.data;
}
const PEOPLE = ["somchai", "somying", "wilai", "prasert", "arunee", "thanapon"].map((m, i) => [L.people[i], m + "@example.com", L.orgs[[0, 1, 0, 2, 1, 2][i]]]);
function people(t, c, n, send) {
  t.s.call("addCandidates", { courseId: c.id, rows: PEOPLE.slice(0, n).map(p => ({ name: p[0], email: p[1], org: p[2] })) }, t.admin);
  const list = t.s.call("candidates", { courseId: c.id }, t.admin).data;
  if (send) t.s.call("sendCodes", { courseId: c.id, ids: list.slice(0, send).map(p => p.id) }, t.admin);
  return list;
}
function codeFor(t, email) {
  const m = t.s.g.mails.filter(x => x.to === email).pop();
  return /([2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4})/.exec(m.body)[1];
}
/* a finished attempt with a given number of right answers among q1–q3 */
function sat(t, e, email, right) {
  const code = codeFor(t, email);
  const q = e.questions.map(x => x.id);
  const a = t.s.call("start", { code, examId: e.exam.id }).data.attempt;
  const ans = { [q[0]]: right > 0 ? "a" : "b", [q[1]]: right > 1 ? "t" : "f", [q[2]]: right > 2 ? ["a", "c"] : ["b"], [q[3]]: "10",
    [q[4]]: right > 1 ? "Barracuda" : "Barracooda", [q[5]]: L.written };
  t.s.call("save", { code, attemptId: a.id, answers: ans });
  t.s.call("submit", { code, attemptId: a.id });
  return a.id;
}

/* ---------- markers and shots ---------- */
async function mark(page, items) {
  await page.evaluate(items => {
    document.querySelectorAll(".man-mark").forEach(x => x.remove());
    items.forEach(it => {
      const el = typeof it.sel === "string" ? document.querySelector(it.sel) : null;
      if (!el) throw new Error("mark: no " + it.sel);
      const dlg = el.closest("dialog[open]");
      const host = dlg || document.body;
      const d = dlg ? dlg.getBoundingClientRect() : null;
      if (dlg) dlg.style.overflow = "visible";
      const r = el.getBoundingClientRect(), x = dlg ? r.left - d.left - dlg.clientLeft : r.left + scrollX, y = dlg ? r.top - d.top - dlg.clientTop : r.top + scrollY;
      const box = document.createElement("div");
      box.className = "man-mark";
      Object.assign(box.style, { position: "absolute", left: (x - 4) + "px", top: (y - 4) + "px", width: (r.width + 8) + "px", height: (r.height + 8) + "px",
        border: "3px solid #d62828", borderRadius: "10px", zIndex: 99998, pointerEvents: "none" });
      const b = document.createElement("div");
      b.className = "man-mark";
      b.textContent = it.n;
      const maxX = (dlg ? d.width : document.documentElement.clientWidth) - 32;
      const left = Math.min(maxX, Math.max(2, it.side === "right" ? x + r.width + 8 : (it.side === "top" || it.side === "bottom") ? x + r.width / 2 - 15 : x - 42));
      Object.assign(b.style, { position: "absolute", left: left + "px", top: (it.side === "top" ? y - 40 : it.side === "bottom" ? y + r.height + 10 : y + Math.min(r.height, 60) / 2 - 15) + "px", width: "30px", height: "30px", borderRadius: "50%",
        background: "#d62828", color: "#fff", font: "700 17px/30px Sarabun, sans-serif", textAlign: "center", zIndex: 99999, boxShadow: "0 0 0 3px #fff" });
      host.appendChild(box); host.appendChild(b);
    });
  }, items);
}
async function settle(page) {
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(250);
}
/* whole viewport (phone) */
async function shotView(page, name, marks) {
  await settle(page);
  await page.evaluate(sel => {
    const el = sel && document.querySelector(sel);
    if (el && !el.closest("dialog")) el.scrollIntoView({ block: "center" }); else if (!el) window.scrollTo(0, 0);
  }, marks && marks[0] && marks[0].sel);
  await page.waitForTimeout(100);
  if (marks) await mark(page, marks);
  await page.screenshot({ path: path.join(OUT, name + ".png") });
  console.log("  " + name);
}
/* a region from one element's top to another's bottom (or just one element), with padding for the markers */
async function shotEl(page, name, sel, o = {}) {
  await page.evaluate(() => document.documentElement.classList.add("man-clip"));
  await settle(page);
  const el = page.locator(sel).first();
  await el.scrollIntoViewIfNeeded();
  if (o.marks) await mark(page, o.marks);
  const pad = o.pad == null ? 52 : o.pad;
  const r = await page.evaluate(([sel, to]) => {
    const a = document.querySelector(sel).getBoundingClientRect();
    const b = to ? document.querySelector(to).getBoundingClientRect() : a;
    return { x: a.left + scrollX, y: a.top + scrollY, w: Math.max(a.right, b.right) - a.left, bottom: Math.max(a.bottom, b.bottom) + scrollY };
  }, [sel, o.to || null]);
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad);
  const clip = { x, y, width: Math.min(width - x, r.w + pad * 2), height: Math.min(o.maxH || 5000, r.bottom - y + pad) };
  await page.screenshot({ path: path.join(OUT, name + ".png"), clip, fullPage: true });
  console.log("  " + name);
}
const viewIs = (page, v) => page.waitForFunction(v => window.Staff && window.Staff._state().view === v, v);
const examView = (page, v) => page.waitForFunction(v => window.Exam && window.Exam._state().view === v, v);

/* ---------- scenes ---------- */
const SCENES = {
  /* examinee, phone */
  async login() {
    const t = await open({ phone: true });
    await t.page.goto(srv.url + "#login");
    await t.page.waitForSelector("#login-email");
    await shotView(t.page, "e-login", [{ sel: "#login-email", n: 1 }, { sel: "#login-password", n: 2 }, { sel: "#login-go", n: 3 }, { sel: "#login-new", n: 4 }]);
    await t.ctx.close();
  },
  async examinee() {
    let c, e;
    const t = await open({ phone: true, seed: t => { c = course(t); e = exam(t, c.id, { open: true, minutes: 30 }); people(t, c, 1, 1); } });
    const code = codeFor(t, "somchai@example.com");
    const p = t.page;
    await p.goto(srv.url + "#exam");
    await p.waitForSelector("#exam-code");
    await p.fill("#exam-code", code);
    await shotView(p, "e-code", [{ sel: "#exam-code", n: 1 }, { sel: "#exam-enter", n: 2 }]);
    await p.click("#exam-enter");
    await examView(p, "account");
    await p.fill("#acct-pw", "my secret 2569");
    await p.fill("#acct-pw2", "my secret 2569");
    await shotView(p, "e-account", [{ sel: "#acct-pw", n: 1 }, { sel: "#acct-pw2", n: 2 }, { sel: "#acct-save", n: 3 }]);
    await p.click("#acct-save");
    await examView(p, "list");
    await shotView(p, "e-list", [{ sel: ".exam-card [data-start]", n: 1 }]);
    await p.click(".exam-card [data-start]");
    await examView(p, "notice");
    await shotView(p, "e-notice", [{ sel: "#exam-begin", n: 1 }]);
    await p.click("#exam-begin");
    await examView(p, "take");
    const q = e.questions.map(x => x.id);
    await p.check(`input[name="q-${q[0]}"][value="a"]`);
    await p.waitForFunction(() => window.Exam._state().saving === "saved", null, { timeout: 8000 });
    await p.evaluate(() => window.scrollTo(0, 0));
    await shotView(p, "e-take", [{ sel: "#exam-timer", n: 1, side: "right" }, { sel: "#exam-sheet-btn", n: 2 }, { sel: ".exam-q", n: 3 }]);
    await p.check(`input[name="q-${q[1]}"][value="t"]`);
    await p.check(`input[name="q-${q[2]}"][value="a"]`);
    await p.check(`input[name="q-${q[2]}"][value="c"]`);
    await shotView(p, "e-next", [{ sel: "#exam-next", n: 1 }]);
    await p.click("#exam-next");
    await p.fill(`#q-${q[3]}`, "10");
    await p.fill(`#q-${q[4]}`, "Barracuda");
    await p.waitForFunction(() => window.Exam._state().saving === "saved", null, { timeout: 8000 });
    await p.click("#exam-submit");
    await p.waitForSelector("#confirm-dialog[open]");
    await shotView(p, "e-confirm", [{ sel: "#confirm-ok", n: 1 }]);
    await p.click("#confirm-ok");
    await examView(p, "result");
    await p.waitForFunction(() => !document.querySelector("#busy-dialog").open, null, { timeout: 6000 });
    await p.evaluate(() => window.scrollTo(0, 0));
    await shotView(p, "e-result");
    await t.ctx.close();
  },
  async register() {
    let c, reg;
    const t = await open({ phone: true, seed: t => { c = course(t); exam(t, c.id, {});
      reg = t.s.call("regSettings", { courseId: c.id, on: true }, t.admin).data.reg.code; } });
    const p = t.page;
    await p.goto(srv.url + "?reg=" + reg + "#exam");
    await examView(p, "reg");
    await p.fill("#reg-name", L.reg[0]);
    await p.fill("#reg-email", "somsak@example.com");
    await p.fill("#reg-org", L.reg[1]);
    await shotView(p, "e-reg", [{ sel: "#reg-name", n: 1 }, { sel: "#reg-email", n: 2 }, { sel: "#reg-org", n: 3 }]);
    await t.ctx.close();
  },

  /* staff, PC */
  async courses() {
    const t = await open({ as: "manager@example.com", seed: t => {
      const c = course(t);
      t.s.call("saveStaff", { email: "manager@example.com", name: L.manager, role: "manager", courses: [c.id] }, t.admin);
    } });
    const p = t.page;
    await p.goto(srv.url + "#staff");
    await p.waitForSelector("#staff-new-course");
    await shotEl(p, "s-courses", "#staff-root", { marks: [{ sel: ".dash-side", n: 1, side: "right" }, { sel: "#staff-new-course", n: 2 }], maxH: 700 });
    await p.click("#staff-new-course");
    await p.fill("#course-nameTh", L.diving);
    await p.fill("#course-nameEn", "Diving Judges");
    await p.fill("#course-organiser", "สมาคมกีฬาทางน้ำสมมุติ");
    await p.fill("#course-start", "2027-01-18");
    await p.fill("#course-end", "2027-01-22");
    await p.fill("#course-managers", "coordinator@example.com");
    await p.fill("#course-proctors", "proctor1@example.com\nproctor2@example.com");
    await shotEl(p, "s-new-course", ".staff-new", { marks: [{ sel: "#course-nameTh", n: 1 }, { sel: "#course-start", n: 2 }, { sel: "#course-managers", n: 3 },
      { sel: "#course-proctors", n: 4 }, { sel: "#course-save", n: 5 }] });
    await t.ctx.close();
  },
  async course() {
    let c;
    const t = await open({ as: "manager@example.com", height: 1400, seed: t => {
      c = course(t); exam(t, c.id, { open: true }); exam(t, c.id, { kind: "post" });
      t.s.call("saveStaff", { email: "manager@example.com", name: L.manager, role: "manager", courses: [c.id] }, t.admin);
      t.s.call("saveCourseMember", { courseId: c.id, email: "proctor1@example.com", name: L.proctor, role: "proctor" }, t.admin);
    } });
    const p = t.page;
    await p.goto(srv.url + "#staff/course/" + c.id);
    await p.waitForSelector("#course-team .staff-person");
    await shotEl(p, "s-course-top", "#staff-root", { to: "#course-edit-btn", marks: [{ sel: "#course-edit-btn", n: 1 }], maxH: 900 });
    await shotEl(p, "s-course-exams", ".card:has(#exam-new-save)", { marks: [{ sel: "#exam-new-kind", n: 1 }, { sel: "#exam-new-save", n: 2 }] });
    await p.click("#course-edit-btn");
    await shotEl(p, "s-course-edit", "#course-edit", { marks: [{ sel: "#ce-nameTh", n: 1 }, { sel: "#ce-start", n: 2 }, { sel: "#ce-save", n: 3 }] });
    await p.click("#course-edit-btn");
    await shotEl(p, "s-team", "#course-team", { marks: [{ sel: "#course-team [data-act=invite]", n: 1 }, { sel: "#course-team [data-act=remove]", n: 2 },
      { sel: "#team-email", n: 3 }, { sel: "#team-role", n: 4 }, { sel: "#team-save", n: 5 }] });
    await shotEl(p, "s-cancel", ".staff-cancel", { pad: 80, marks: [{ sel: "#course-cancel", n: 1 }] });
    await shotEl(p, "s-reg", "#reg-card", { marks: [{ sel: "#reg-on", n: 1 }] });
    await t.ctx.close();
  },
  async editor() {
    let c, e;
    const t = await open({ as: OWNER, height: 1000, seed: t => { c = course(t); e = exam(t, c.id, {}); } });
    const p = t.page;
    await p.goto(srv.url + "#staff/exam/" + e.exam.id);
    await p.waitForSelector(".staff-q");
    await shotEl(p, "s-editor", ".staff-exam-head", { to: ".staff-q", maxH: 1700,
      marks: [{ sel: ".staff-tabs", n: 1 }, { sel: "#import-open", n: 2 }, { sel: ".staff-q", n: 3 }] });
    await shotEl(p, "s-editor-save", "#ed-save", { to: "#ed-preview", pad: 64, marks: [{ sel: "#ed-preview", n: 1, side: "top" }, { sel: "#ed-save", n: 2, side: "top" }] });
    await p.click("#import-open");
    await p.waitForSelector("#import-box:not([hidden]), #import-paste");
    await shotEl(p, "s-import", "#import-box", { marks: [{ sel: "#import-file", n: 1 }, { sel: "#import-template", n: 2 }, { sel: "#import-check", n: 3 }] });
    await t.ctx.close();
  },
  async settings() {
    let c, e;
    const t = await open({ as: OWNER, height: 1200, seed: t => { c = course(t); e = exam(t, c.id, {}); } });
    const p = t.page;
    await p.goto(srv.url + "#staff/exam/" + e.exam.id + "/settings");
    await p.waitForSelector("#set-state");
    await shotEl(p, "s-settings", ".staff-tab-body", { maxH: 1900, marks: [{ sel: "#set-minutes", n: 1 }, { sel: "#set-save", n: 2 }, { sel: "#set-state", n: 3 }] });
    await t.ctx.close();
  },
  async candidates() {
    let c, e;
    const t = await open({ as: OWNER, height: 1200, seed: t => {
      c = course(t); e = exam(t, c.id, { open: true });
      const list = people(t, c, 6, 3);
      /* one person has made an account, one got the code on screen: the status column shows every state */
      t.s.call("setupAccount", { code: codeFor(t, list[0].email), name: list[0].name, org: "", password: "a long pass phrase 1" });
      t.s.call("showCode", { id: list[3].id }, t.admin);
    } });
    const p = t.page;
    await p.goto(srv.url + "#staff/exam/" + e.exam.id + "/people");
    await p.waitForSelector("#cand-list");
    await shotEl(p, "s-people-add", "#cand-file", { to: "#cand-check", marks: [{ sel: "#cand-file", n: 1 }, { sel: "#cand-template", n: 2 },
      { sel: "#cand-paste", n: 3 }, { sel: "#cand-check", n: 4 }] });
    await p.addStyleTag({ content: "#cand-summary{margin-bottom:30px}" }); /* room for markers 2–3 above the buttons */
    await shotEl(p, "s-people-list", "#cand-summary", { to: "#cand-list", maxH: 1200, marks: [{ sel: "#cand-all", n: 1 }, { sel: "#cand-pick-new", n: 2, side: "bottom" },
      { sel: "#cand-send", n: 3, side: "top" }] });
    await t.ctx.close();
  },
  async live() {
    let c, e;
    const t = await open({ as: OWNER, seed: t => {
      c = course(t); e = exam(t, c.id, { open: true }); people(t, c, 5, 5);
      sat(t, e, "somchai@example.com", 3);
      ["somying@example.com", "wilai@example.com"].forEach((m, i) => {
        const code = codeFor(t, m);
        const a = t.s.call("start", { code, examId: e.exam.id }).data.attempt;
        t.s.call("save", { code, attemptId: a.id, answers: { [e.questions[0].id]: "a", [e.questions[1].id]: "t" }, leaves: i });
      });
    } });
    const p = t.page;
    await p.goto(srv.url + "#staff/exam/" + e.exam.id + "/live");
    await p.waitForSelector(".live-row");
    await shotEl(p, "s-live", ".staff-tab-body", { marks: [{ sel: "#live-counts", n: 1 }, { sel: ".live-row", n: 2 }] });
    await t.ctx.close();
  },
  async grade() {
    let c, e;
    const t = await open({ as: OWNER, seed: t => { c = course(t); e = exam(t, c.id, { open: true }); people(t, c, 3, 3);
      ["somchai@example.com", "somying@example.com", "wilai@example.com"].forEach((m, i) => sat(t, e, m, 3 - i)); } });
    const p = t.page;
    await p.goto(srv.url + "#staff/exam/" + e.exam.id + "/grade");
    await p.waitForSelector(".grade-item");
    await shotEl(p, "s-grade", ".staff-tab-body", { maxH: 1300, marks: [{ sel: "#grade-q", n: 1 }, { sel: ".grade-item", n: 2 }] });
    await t.ctx.close();
  },
  async report() {
    let c, e;
    const t = await open({ as: OWNER, height: 1100, seed: t => { c = course(t); e = exam(t, c.id, { open: true }); people(t, c, 6, 6);
      PEOPLE.forEach((x, i) => sat(t, e, x[1], [3, 2, 3, 1, 2, 0][i]));
      t.s.call("grade", { attemptId: t.s.g.ctx.table_("Attempts").rows()[0].id, questionId: e.questions[5].id, points: 4 }, t.admin);
    } });
    const p = t.page;
    await p.goto(srv.url + "#staff/exam/" + e.exam.id + "/report");
    await p.waitForSelector("#report-summary");
    await shotEl(p, "s-report", ".staff-tab-body", { to: "#report-csv-people", maxH: 1500, marks: [{ sel: "#report-summary", n: 1 }, { sel: "#report-hist", n: 2 }, { sel: "#report-csv-people", n: 3 }] });
    await p.click("#report-people-fold > summary");
    await shotEl(p, "s-report-people", "#report-people", { maxH: 900 });
    await t.ctx.close();
  },
  async admin() {
    const t = await open({ as: OWNER, height: 1200, seed: t => { const c = course(t);
      t.s.call("saveStaff", { email: "manager@example.com", name: L.manager, role: "manager", courses: [c.id] }, t.admin);
      t.s.call("saveStaff", { email: "proctor1@example.com", name: L.proctor, role: "proctor", courses: [c.id] }, t.admin); } });
    const p = t.page;
    await p.goto(srv.url + "#staff/staff");
    await p.waitForSelector("#st-role");
    await p.fill("#st-email", "coordinator@example.com");
    await p.fill("#st-name", L.coord);
    await p.selectOption("#st-role", "manager");
    await shotEl(p, "s-admin", "#staff-root", { maxH: 1800, marks: [{ sel: "#st-email", n: 1 }, { sel: "#st-role", n: 2 }, { sel: "#st-save", n: 3 }] });
    await t.ctx.close();
  }
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  srv = await server.start(PORT);
  browser = await chromium.launch({ env: Object.assign({}, process.env, { LANG: "C.UTF-8" }) });
  const want = process.argv.slice(2).filter(a => a !== "--en");
  let bad = 0;
  for (const [name, fn] of Object.entries(SCENES)) {
    if (want.length && want.indexOf(name) < 0) continue;
    console.log(name);
    try { await fn(); } catch (e) { bad++; console.error("FAIL " + name + ": " + e.message.split("\n")[0]); }
  }
  await browser.close(); await srv.close();
  process.exit(bad ? 1 : 0);
})();
