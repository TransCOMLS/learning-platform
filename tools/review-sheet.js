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
</style></head>
<body>
  <h1>รายการตรวจเนื้อหา: ${esc(set.title)} <span lang="en">(${esc(set.titleEn)})</span></h1>
  <p class="meta">รหัสชุด ${esc(set.id)} · ระดับ ${esc(set.level)} · ${esc(count)} · สถานะปัจจุบัน: ${set.review && set.review.status === "reviewed" ? "ตรวจแล้ว" : "ฉบับร่าง"}</p>
  <div class="howto">
    <p>โปรดตรวจ: (1) ภาษาอังกฤษถูกต้องและเป็นธรรมชาติ (2) คำแปลไทยถูกต้อง กระชับ (3) ประโยคตัวอย่างใช้ได้จริงในงาน
    (4) หมายเหตุ US/UK และข้อควรระวังถูกต้อง (5) ศัพท์เฉพาะตรงกับที่ใช้จริงในวงการ — ติ๊กผลตรวจทุกข้อ และเขียนข้อแก้ไขในช่องขวาสุด</p>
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
    if (set.type !== "vocab") continue; /* lesson sheets come with Phase 3 */
    const file = path.join(OUT, set.id + ".html");
    fs.writeFileSync(file, vocabSheet(set));
    made.push(path.relative(ROOT, file));
  }
  console.log(made.length ? "made:\n  " + made.join("\n  ") : "nothing made");
}
if (require.main === module) main();
module.exports = { vocabSheet };
