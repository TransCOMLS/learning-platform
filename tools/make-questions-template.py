"""Builds templates/questions-template.xlsx (staff: questions to import into the exam editor) from the example rows in
apps-script/exam/questions-template.csv. Run: python3 tools/make-questions-template.py   (needs openpyxl).
Bilingual (owner 2026-12-09): each heading is "code · Thai / English" (the importer, js/exam-import.js, reads columns by
position and knows the header by its first cell starting with "section"); header comments and the second sheet give Thai
then English help."""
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

LABEL = {
    "section": ("ส่วน", "Part"), "type": ("ประเภท", "Type"),
    "question_th": ("โจทย์ภาษาไทย", "Question in Thai"), "question_en": ("โจทย์ภาษาอังกฤษ", "Question in English"),
    "answer": ("คำตอบ", "Answer"), "points": ("คะแนน", "Points"), "guide": ("แนวการตรวจ", "Marking guide"),
    "image_url": ("ลิงก์รูปภาพ", "Picture link"), "video_url": ("ลิงก์วิดีโอ", "Video link"),
}
HELP = {
    "section": ("ชื่อส่วนของข้อสอบ (ข้อที่ชื่อส่วนเหมือนกันอยู่ส่วนเดียวกัน; ถ้ายังไม่มีส่วนนี้ ระบบสร้างให้)",
                "Part name (rows with the same part go together; a new part is created if needed)"),
    "type": ("ประเภทข้อ: choice (ตัวเลือกเดียว) · truefalse (ถูก/ผิด) · multi (ตอบได้หลายข้อ) · number (ตัวเลข) · short (คำตอบสั้น) · written (ข้อเขียน ตรวจเอง)",
             "Question type: choice (single choice) · truefalse · multi (multiple answers) · number · short (short answer) · written (marked by hand)"),
    "question_th": ("โจทย์ภาษาไทย (ใส่ไทยหรืออังกฤษอย่างน้อยหนึ่งภาษา)", "Question in Thai (fill in Thai, English or both)"),
    "question_en": ("โจทย์ภาษาอังกฤษ", "Question in English"),
    "answer": ("choice: A · multi: A,C · truefalse: true หรือ false · number: 7.5 หรือ 7.5±0.5 · short: คำตอบที่ยอมรับคั่นด้วย | · written: เว้นว่าง",
               "choice: A · multi: A,C · truefalse: true or false · number: 7.5 or 7.5±0.5 · short: accepted answers separated by | · written: leave blank"),
    "points": ("คะแนนของข้อ (ว่าง = 1)", "Points for the question (blank = 1)"),
    "guide": ("แนวการตรวจ (ข้อเขียน) — ผู้สอบไม่เห็น", "Marking guide (written questions) — examinees never see it"),
    "image_url": ("ลิงก์รูปภาพ (ไม่บังคับ)", "Picture link (optional)"),
    "video_url": ("ลิงก์วิดีโอ YouTube หรือ Google Drive (ไม่บังคับ)", "YouTube or Google Drive video link (optional)"),
}

def label(key):
    if key in LABEL:
        th, en = LABEL[key]
    else:
        th = "ตัวเลือก " + key[0] + (" ไทย" if key.endswith("_th") else " อังกฤษ")
        en = "Option " + key[0] + (" Thai" if key.endswith("_th") else " English")
    return key + " · " + th + " / " + en

def help_text(key):
    if key in HELP:
        th, en = HELP[key]
    else:
        lang_th, lang_en = ("ภาษาไทย", "in Thai") if key.endswith("_th") else ("ภาษาอังกฤษ", "in English")
        th = "ตัวเลือก " + key[0] + " " + lang_th + " (choice / multi; อย่างน้อย 2 ตัวเลือก)"
        en = "Option " + key[0] + " " + lang_en + " (choice / multi; at least 2 options)"
    return th + "\n\n" + en

def main():
    wb = Workbook()
    ws = wb.active
    ws.title = "ข้อสอบ Questions"
    ws.append([label(k) for k in HEAD])
    for i, c in enumerate(ws[1]):
        c.font = Font(name=FONT, bold=True, size=16, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=NAVY)
        c.alignment = Alignment(vertical="center")
        c.comment = Comment(help_text(HEAD[i]), "TransCOM", width=340, height=170)
    ws.row_dimensions[1].height = 30
    for i, key in enumerate(HEAD):
        col = ws.cell(1, i + 1).column_letter
        ws.column_dimensions[col].width = 44 if key.startswith("question") else 30 if key in ("section", "guide", "image_url", "video_url") else 28
    ws.freeze_panes = "C2"
    for r in EXAMPLES:
        ws.append(r)
    for row in ws.iter_rows(min_row=2, max_row=501, max_col=len(HEAD)):
        for c in row:
            c.font = Font(name=FONT, size=16, italic=c.row <= len(EXAMPLES) + 1, color="566072" if c.row <= len(EXAMPLES) + 1 else "1D2433")
            c.number_format = "@"
    dv = DataValidation(type="list", formula1='"choice,truefalse,multi,number,short,written"', allow_blank=True,
                        showErrorMessage=True, errorTitle="ประเภทข้อไม่ถูกต้อง / Wrong type",
                        error="เลือก / Choose: choice, truefalse, multi, number, short, written")
    ws.add_data_validation(dv)
    dv.add("B2:B501")

    hw = wb.create_sheet("วิธีกรอก How to")
    lines = [
        ("วิธีกรอกแบบฟอร์มข้อสอบ", True),
        ("1. กรอกในแผ่นงาน \"ข้อสอบ Questions\" หนึ่งข้อต่อหนึ่งแถว อย่าแก้หรือลบแถวหัวตาราง (ระบบอ่านชื่อคอลัมน์ภาษาอังกฤษที่อยู่หน้าเครื่องหมาย ·)", False),
        ("2. แถวตัวอย่างสีเทา (ข้อมูลสมมุติ) ให้ลบทิ้งก่อนใช้งาน", False),
        ("3. ชี้ที่หัวคอลัมน์เพื่อดูคำอธิบาย คอลัมน์ type เลือกจากรายการได้", False),
        ("4. ตัวเลือก A–F: ใส่ภาษาไทย (_th) และ/หรือภาษาอังกฤษ (_en) ใช้กับ choice และ multi อย่างน้อย 2 ตัวเลือก", False),
        ("5. answer: choice = A · multi = A,C · truefalse = true หรือ false · number = 7.5 หรือ 7.5±0.5 · short = คำตอบที่ยอมรับคั่นด้วย | · written = เว้นว่าง", False),
        ("6. บันทึกเป็น .xlsx แล้วไปที่หน้าข้อสอบ แท็บ \"ข้อสอบ\" > \"นำเข้าข้อสอบจาก Excel\" > \"เลือกไฟล์\"", False),
        ("7. ระบบแสดงผลการตรวจก่อน แถวที่มีปัญหาจะบอกเลขแถวและเหตุผล แก้ในไฟล์แล้วเลือกไฟล์ใหม่ จากนั้นกด \"เพิ่ม\" และ \"บันทึกข้อสอบ\"", False),
        ("   หรือจะคัดลอกตั้งแต่แถวหัวตารางจาก Excel / Google Sheets แล้ววางในช่องก็ได้", False),
        ("", False),
        ("How to fill in the question form", True),
        ("1. Use the \"ข้อสอบ Questions\" sheet, one question per row. Do not change or delete the heading row (the system reads the English column code before the · sign).", False),
        ("2. Delete the grey example rows (made-up data) before you start.", False),
        ("3. Point at a column heading for help. The type column has a drop-down list.", False),
        ("4. Options A–F: fill in Thai (_th) and/or English (_en); used by choice and multi, at least 2 options.", False),
        ("5. answer: choice = A · multi = A,C · truefalse = true or false · number = 7.5 or 7.5±0.5 · short = accepted answers separated by | · written = leave blank", False),
        ("6. Save as .xlsx, then open the exam, \"Exam\" tab > \"Import questions from Excel\" > \"Choose a question file\".", False),
        ("7. The system checks the rows first; a row with a problem is reported by its row number and reason. Fix the file and choose it again, then press \"Add\" and \"Save exam\".", False),
        ("   You can also copy from the heading row in Excel / Google Sheets and paste it into the box.", False),
    ]
    for text, bold in lines:
        hw.append([text])
        hw.cell(hw.max_row, 1).font = Font(name=FONT, size=16, bold=bold, color=NAVY if bold else "1D2433")
    hw.column_dimensions["A"].width = 120
    wb.save(os.path.join(ROOT, "templates", "questions-template.xlsx"))

main()
print("ok")
