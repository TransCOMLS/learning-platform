/* Makes printable review sheets (A4 HTML) for content reviewers.
   Usage: node tools/review-sheet.js            → every set in content/index.json
          node tools/review-sheet.js pool-venue → one set
   Output: review/<id>.html (git-ignored). Open in a browser and print, or send the file to the reviewer. */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "review");
const POS = { noun: "คำนาม", verb: "คำกริยา", adjective: "คำคุณศัพท์", adverb: "คำกริยาวิเศษณ์", phrase: "วลี" };

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

function vocabSheet(set) {
  const rows = set.words.map((w, i) => `
    <tr>
      <td class="n">${i + 1}</td>
      <td lang="en"><b>${esc(w.en)}</b><br><span class="pos">${esc(POS[w.pos] || w.pos)}</span></td>
      <td>${esc(w.th)}</td>
      <td><span lang="en">${esc(w.ex)}</span><br><span class="th">${esc(w.exTh)}</span></td>
      <td class="note">${w.usuk ? "<b>US/UK:</b> " + esc(w.usuk) + "<br>" : ""}${w.tip ? "<b>ข้อควรระวัง:</b> " + esc(w.tip) : ""}</td>
      <td class="box">☐ ถูกต้อง<br>☐ ต้องแก้</td>
      <td class="fix"></td>
    </tr>`).join("");
  return page(set, `
    <table>
      <thead><tr><th>#</th><th>คำศัพท์</th><th>คำแปล</th><th>ประโยคตัวอย่าง / คำแปล</th><th>หมายเหตุ</th><th>ผลตรวจ</th><th>ข้อแก้ไข</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`, set.words.length + " คำ");
}

/* one row per piece of text the learner sees; reviewers tick and correct each row */
function lessonSheet(L) {
  const rows = [];
  const add = (part, en, th) => rows.push({ part, en: en || "", th: th || "" });
  add("ชื่อบท", L.titleEn, L.title);
  L.goals.forEach(g => add("เป้าหมาย", "", g));
  if (L.vocab) add("ชุดคำศัพท์ที่ใช้ในบท", L.vocab.join("\n"), "");
  for (const s of L.sections) {
    if (s.kind === "intro") add("เกริ่นนำ", "", s.text);
    if (s.kind === "phrases") s.items.forEach(i => add("ประโยคสำเร็จรูป", i.en, i.th + (i.note ? " — " + i.note : "")));
    if (s.kind === "grammar") {
      add("ไวยากรณ์: " + s.title, "", s.text);
      s.compare.forEach(c => add("เทียบไทย ✗ / อังกฤษ ✓", "✗ " + c.wrong + "\n✓ " + c.right, c.why));
    }
    if (s.kind === "pron") { add("ออกเสียง: " + s.title, "", s.text); s.items.forEach(i => add("ฟังแล้วพูดตาม", i.en, "")); }
    if (s.kind === "dialogue") { s.lines.forEach(l => add("บทสนทนา" + (l.who ? " (" + l.who + ")" : ""), l.en, l.th));
      if (s.note) add("หมายเหตุใต้บทสนทนา", s.note.en || "", s.note.text); }
    if (s.kind === "practice") s.items.forEach((it, n) => {
      let en = "";
      if (it.options) en = it.options.map((o, k) => (k === it.answer ? "✓ " : "✗ ") + o.text + (o.why ? "  [ทำไมผิด: " + o.why + "]" : "")).join("\n");
      if (it.type === "listen") en = "เสียง: " + it.say + "\n" + en;
      if (it.type === "fill") en = it.sentence + "\nคำตอบที่รับ: " + it.answers.join(" / ");
      if (it.type === "order") en = it.answer;
      if (it.type === "match") en = it.pairs.map(p => p[0] + " = " + p[1]).join("\n");
      add(`แบบฝึกหัด ${n + 1} (${it.type})`, en, it.q + "\nคำอธิบาย: " + it.explain);
    });
    if (s.kind === "task") add("ภารกิจ", s.model.join("\n"), s.prompt + "\nเช็กลิสต์: " + s.checklist.join(" · "));
    if (s.kind === "ai") add("Prompt ฝึกกับ AI", s.prompt, "");
  }
  const body = rows.map((r, i) => `
    <tr>
      <td class="n">${i + 1}</td>
      <td>${esc(r.part)}</td>
      <td lang="en" class="pre">${esc(r.en)}</td>
      <td class="pre">${esc(r.th)}</td>
      <td class="box">☐ ถูกต้อง<br>☐ ต้องแก้</td>
      <td class="fix"></td>
    </tr>`).join("");
  return page(L, `
    <table>
      <thead><tr><th>#</th><th>ส่วน</th><th>ภาษาอังกฤษ / คำตอบ</th><th>ภาษาไทย / คำอธิบาย</th><th>ผลตรวจ</th><th>ข้อแก้ไข</th></tr></thead>
      <tbody>${body}</tbody>
    </table>`, rows.length + " รายการ · ประมาณ " + L.minutes + " นาที");
}

function placementSheet(P) {
  const rows = P.items.map((it, i) => `
    <tr>
      <td class="n">${i + 1}</td>
      <td>${esc(it.band === "S" ? "ปูพื้น" : it.band)} · ${esc(it.skill)}</td>
      <td class="pre">${esc(it.q)}${it.text ? "\n" + esc(it.text) : ""}${it.say ? "\nเสียง: " + esc(it.say) : ""}</td>
      <td lang="en" class="pre">${it.options.map((o, k) => (k === it.answer ? "✓ " : "✗ ") + esc(o.text) + (o.why ? "  [ทำไมผิด: " + esc(o.why) + "]" : "")).join("\n")}</td>
      <td class="pre">${esc(it.explain)}</td>
      <td class="box">☐ ถูกต้อง<br>☐ ต้องแก้</td>
      <td class="fix"></td>
    </tr>`).join("");
  const self = P.self.map((s, i) => `<tr><td class="n">S${i + 1}</td><td>${esc(s.level)} · ${esc(s.skill)}</td><td colspan="3">${esc(s.text)}</td><td class="box">☐ ถูกต้อง<br>☐ ต้องแก้</td><td class="fix"></td></tr>`).join("");
  return page(P, `
    <table>
      <thead><tr><th>#</th><th>ระดับ · ทักษะ</th><th>คำถาม</th><th>ตัวเลือก (✓ = คำตอบ)</th><th>คำอธิบาย</th><th>ผลตรวจ</th><th>ข้อแก้ไข</th></tr></thead>
      <tbody>${rows}${self}</tbody>
    </table>`, P.items.length + " ข้อ + ประเมินตนเอง " + P.self.length + " ข้อ (แต่ละระดับต้องตอบถูกราว 2 ใน 3 จึงไปต่อ)");
}

function page(set, body, count) {
  return `<!DOCTYPE html>
<html lang="th"><head><meta charset="utf-8"><title>รายการตรวจ — ${esc(set.title)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: "TH Sarabun New", "Sarabun", sans-serif; font-size: 15pt; line-height: 1.25; color: #000; margin: 0; }
  h1 { font-size: 20pt; margin: 0 0 2mm; }
  .meta { margin: 0 0 4mm; }
  .howto { border: 1px solid #999; padding: 2mm 4mm; margin-bottom: 4mm; font-size: 14pt; }
  .howto p { margin: 0; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #666; padding: 1.5mm 2mm; vertical-align: top; text-align: left; }
  th { background: #eee; }
  tr { page-break-inside: avoid; }
  .n { width: 7mm; text-align: center; }
  .pos, .th { color: #333; font-size: 13pt; }
  .note { font-size: 13pt; width: 55mm; }
  .box { width: 22mm; white-space: nowrap; }
  .fix { width: 50mm; }
  .sign { margin-top: 6mm; display: flex; gap: 20mm; }
  .pre { white-space: pre-line; }
</style></head>
<body>
  <h1>รายการตรวจเนื้อหา: ${esc(set.title)} <span lang="en">(${esc(set.titleEn)})</span></h1>
  <p class="meta">รหัส ${esc(set.id)} · ระดับ ${esc(set.level === "S" ? "ปูพื้น" : set.level)} · ${esc(count)} · สถานะปัจจุบัน: ${({ reviewed: "ตรวจแล้ว", checked: "เปิดใช้แล้ว (ตรวจด้วยระบบและพจนานุกรม รอคนตรวจ)" })[set.review && set.review.status] || "ฉบับร่าง"}</p>
  <div class="howto">
    <p>โปรดตรวจ: (1) ภาษาอังกฤษถูกต้องและเป็นธรรมชาติ (2) คำแปลไทยถูกต้อง กระชับ (3) ประโยคตัวอย่างใช้ได้จริงในงาน
    (4) หมายเหตุ US/UK ข้อควรระวัง และคำอธิบายเฉลย (ทำไมถูก/ทำไมผิด) ถูกต้องและเข้าใจง่าย (5) ศัพท์เฉพาะตรงกับที่ใช้จริงในวงการ
    — ติ๊กผลตรวจทุกข้อ และเขียนข้อแก้ไขในช่องขวาสุด</p>
  </div>
  ${body}
  <div class="sign"><p>ผู้ตรวจ ...........................................</p><p>วันที่ ............................</p></div>
</body></html>
`;
}

function main() {
  const only = process.argv[2];
  const idx = JSON.parse(fs.readFileSync(path.join(ROOT, "content/index.json"), "utf8"));
  fs.mkdirSync(OUT, { recursive: true });
  const made = [];
  for (const f of idx.files) {
    if (only && f.id !== only) continue;
    const set = JSON.parse(fs.readFileSync(path.join(ROOT, "content", f.path), "utf8"));
    const html = set.type === "vocab" ? vocabSheet(set) : set.type === "lesson" ? lessonSheet(set) : set.type === "placement" ? placementSheet(set) : null;
    if (!html) continue;
    const file = path.join(OUT, set.id + ".html");
    fs.writeFileSync(file, html);
    made.push(path.relative(ROOT, file));
  }
  console.log(made.length ? "made:\n  " + made.join("\n  ") : "nothing made");
}
if (require.main === module) main();
module.exports = { vocabSheet, lessonSheet, placementSheet };
