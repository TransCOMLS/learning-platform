"""Builds templates/questions-template.xlsx (staff: questions to import into the exam editor) from the example rows in
apps-script/exam/questions-template.csv. Run: python3 tools/make-questions-template.py   (needs openpyxl).
The first sheet's header row keeps the English column codes the importer (js/exam-import.js) reads; Thai help sits in
the header comments and on the second sheet."""
import csv, os
from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAVY, FONT = "01417B", "TH Sarabun New"

with open(os.path.join(ROOT, "apps-script", "exam", "questions-template.csv"), encoding="utf-8-sig") as f:
    rows = list(csv.reader(f))
HEAD, EXAMPLES = rows[0], rows[1:]

HELP = {
    "section": "ชื่อส่วนของข้อสอบ (ข้อที่ชื่อส่วนเหมือนกันอยู่ส่วนเดียวกัน; ถ้ายังไม่มีส่วนนี้ ระบบสร้างให้)",
    "type": "ประเภทข้อ: choice (ตัวเลือกเดียว) · truefalse (ถูก/ผิด) · multi (ตอบได้หลายข้อ) · number (ตัวเลข) · short (คำตอบสั้น) · written (ข้อเขียน ตรวจเอง)",
    "question_th": "โจทย์ภาษาไทย (ใส่ไทยหรืออังกฤษอย่างน้อยหนึ่งภาษา)",
    "question_en": "โจทย์ภาษาอังกฤษ",
    "answer": "choice: A · multi: A,C · truefalse: true หรือ false · number: 7.5 หรือ 7.5±0.5 · short: คำตอบที่ยอมรับคั่นด้วย | · written: เว้นว่าง",
    "points": "คะแนนของข้อ (ว่าง = 1)",
    "guide": "แนวการตรวจ (ข้อเขียน) — ผู้สอบไม่เห็น",
    "image_url": "ลิงก์รูปภาพ (ไม่บังคับ)",
    "video_url": "ลิงก์วิดีโอ YouTube หรือ Google Drive (ไม่บังคับ)",
}

def main():
    wb = Workbook()
    ws = wb.active
    ws.title = "ข้อสอบ"
    ws.append(HEAD)
    for i, c in enumerate(ws[1]):
        c.font = Font(name=FONT, bold=True, size=16, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=NAVY)
        c.alignment = Alignment(vertical="center")
        key = HEAD[i]
        text = HELP.get(key) or ("ตัวเลือก " + key[0] + (" ภาษาไทย" if key.endswith("_th") else " ภาษาอังกฤษ") + " (choice / multi; อย่างน้อย 2 ตัวเลือก)")
        c.comment = Comment(text, "TransCOM", width=320, height=110)
    ws.row_dimensions[1].height = 28
    for i, key in enumerate(HEAD):
        col = ws.cell(1, i + 1).column_letter
        ws.column_dimensions[col].width = 34 if key.startswith("question") else 18 if key in ("section", "guide") else 14
    ws.freeze_panes = "C2"
    for r in EXAMPLES:
        ws.append(r)
    for row in ws.iter_rows(min_row=2, max_row=501, max_col=len(HEAD)):
        for c in row:
            c.font = Font(name=FONT, size=16, italic=c.row <= len(EXAMPLES) + 1, color="566072" if c.row <= len(EXAMPLES) + 1 else "1D2433")
            c.number_format = "@"
    dv = DataValidation(type="list", formula1='"choice,truefalse,multi,number,short,written"', allow_blank=True,
                        showErrorMessage=True, errorTitle="ประเภทข้อไม่ถูกต้อง",
                        error="เลือก choice, truefalse, multi, number, short หรือ written")
    ws.add_data_validation(dv)
    dv.add("B2:B501")

    hw = wb.create_sheet("วิธีกรอก")
    lines = [
        ("วิธีกรอกแบบฟอร์มข้อสอบ", True),
        ("1. กรอกในแผ่นงาน \"ข้อสอบ\" หนึ่งข้อต่อหนึ่งแถว อย่าแก้หรือลบแถวหัวตาราง (ชื่อคอลัมน์ภาษาอังกฤษที่ระบบอ่าน)", False),
        ("2. แถวตัวอย่างสีเทา (ข้อมูลสมมุติ) ให้ลบทิ้งก่อนใช้งาน", False),
        ("3. ชี้ที่หัวคอลัมน์เพื่อดูคำอธิบาย คอลัมน์ type เลือกจากรายการได้", False),
        ("4. ตัวเลือก A–F: ใส่ภาษาไทย (_th) และ/หรือภาษาอังกฤษ (_en) ใช้กับ choice และ multi อย่างน้อย 2 ตัวเลือก", False),
        ("5. answer: choice = A · multi = A,C · truefalse = true หรือ false · number = 7.5 หรือ 7.5±0.5 · short = คำตอบที่ยอมรับคั่นด้วย | · written = เว้นว่าง", False),
        ("6. บันทึกเป็น .xlsx แล้วไปที่หน้าผู้ดูแลการสอบ > ชุดสอบ > แก้ไขข้อสอบ > \"นำเข้าข้อสอบจาก Excel\" > \"เลือกไฟล์\"", False),
        ("7. ระบบแสดงข้อสอบให้ตรวจก่อน แถวที่มีปัญหาจะบอกเลขแถวและเหตุผล แก้ในไฟล์แล้วเลือกไฟล์ใหม่ จากนั้นกด \"เพิ่ม\" และ \"บันทึก\"", False),
        ("   หรือจะคัดลอกตั้งแต่แถวหัวตารางจาก Excel / Google Sheets แล้ววางในช่องก็ได้", False),
    ]
    for text, bold in lines:
        hw.append([text])
        hw.cell(hw.max_row, 1).font = Font(name=FONT, size=16, bold=bold, color=NAVY if bold else "1D2433")
    hw.column_dimensions["A"].width = 120
    wb.save(os.path.join(ROOT, "templates", "questions-template.xlsx"))

main()
print("ok")
