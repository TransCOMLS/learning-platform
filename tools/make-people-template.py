"""Builds templates/people-template.xlsx (staff: list of examinees to invite) and the xlsx test fixtures.
Run: python3 tools/make-people-template.py   (needs openpyxl; the site itself reads xlsx with js/xlsx-read.js)."""
import zipfile, os
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAVY, GOLD = "01417B", "C9A040"
HEAD = ["ลำดับ / No.", "คำนำหน้า / Prefix", "ชื่อ / First name", "นามสกุล / Last name", "อีเมล / E-mail", "หน่วยงาน / Organisation (ไม่บังคับ)"]

def template():
    wb = Workbook()
    ws = wb.active
    ws.title = "รายชื่อ"
    ws.append(HEAD)
    for c in ws[1]:
        c.font = Font(name="TH Sarabun New", bold=True, size=16, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=NAVY)
        c.alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 28
    for col, w in zip("ABCDEF", (12, 20, 24, 24, 36, 36)):
        ws.column_dimensions[col].width = w
    ws.freeze_panes = "A2"
    dv = DataValidation(type="custom", formula1='ISNUMBER(SEARCH("@",E2))', allow_blank=True,
                        showErrorMessage=True, errorTitle="อีเมลไม่ถูกต้อง", error="อีเมลต้องมีเครื่องหมาย @ เช่น name@example.com")
    ws.add_data_validation(dv)
    dv.add("E2:E1000")
    for row in ws.iter_rows(min_row=2, max_row=501, max_col=6):
        for c in row:
            c.font = Font(name="TH Sarabun New", size=16)
            c.number_format = "@"

    hw = wb.create_sheet("วิธีกรอก")
    lines = [
        ("วิธีกรอกรายชื่อผู้เข้าสอบ", True),
        ("1. กรอกในแผ่นงาน \"รายชื่อ\" หนึ่งคนต่อหนึ่งแถว เริ่มที่แถวที่ 2 (อย่าลบแถวหัวตาราง)", False),
        ("2. ชื่อ นามสกุล และอีเมล ต้องกรอกทุกคน ส่วนลำดับ คำนำหน้า และหน่วยงานกรอกหรือไม่ก็ได้", False),
        ("   ระบบรวมคำนำหน้า + ชื่อ + นามสกุลเป็นชื่อเดียว (เช่น นายสมมุติ ทดสอบ); ใช้แบบฟอร์มของตัวเองก็ได้ ถ้ามีหัวคอลัมน์ชื่อและอีเมล", False),
        ("   คอลัมน์อื่น เช่น เบอร์โทร ระบบจะไม่อ่านและไม่เก็บ", False),
        ("3. อีเมลหนึ่งใช้ได้กับคนเดียวในหลักสูตร ถ้าซ้ำ ระบบจะข้ามแถวที่ซ้ำ", False),
        ("4. ไม่เกิน 500 คนต่อไฟล์", False),
        ("5. บันทึกเป็น .xlsx (หรือ .csv แบบ UTF-8) แล้วไปที่หน้าผู้ดูแลการสอบ > ชุดสอบ > แท็บผู้เข้าสอบ > \"เลือกไฟล์ Excel\"", False),
        ("6. ระบบจะแสดงรายชื่อให้ตรวจก่อน แถวที่มีปัญหาจะบอกเหตุผล จากนั้นกด \"เพิ่ม\" (เลือกส่งโค้ดทางอีเมลทันทีได้)", False),
        ("", False),
        ("ตัวอย่าง (ชื่อสมมุติ — อย่าคัดลอกไปใช้)", True),
    ]
    for text, bold in lines:
        hw.append([text])
        hw.cell(hw.max_row, 1).font = Font(name="TH Sarabun New", size=16, bold=bold, color=NAVY if bold else "1D2433")
    hw.append(HEAD)
    for c in hw[hw.max_row]:
        c.font = Font(name="TH Sarabun New", bold=True, size=16, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=NAVY)
    for r in ([1, "นางสาว", "สมหญิง", "ตัวอย่าง", "somying@example.com", "ชมรมว่ายน้ำสมมุติ"], [2, "Mr.", "John", "Example", "john@example.com", ""]):
        hw.append(r)
        for c in hw[hw.max_row]:
            c.font = Font(name="TH Sarabun New", size=16, color="566072")
    for col, w in zip("ABCDEF", (40, 18, 18, 18, 30, 26)):
        hw.column_dimensions[col].width = w
    wb.save(os.path.join(ROOT, "templates", "people-template.xlsx"))

def fixture_openpyxl():
    """Shared strings, columns in another order, a number cell, an empty middle cell, & and < in text, a blank row."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Sheet A"
    ws.append(["อีเมล", "ชื่อ-นามสกุล", "หน่วยงาน"])
    ws.append(["Ann@Example.com ", "Ann & <Co>", "สโมสร ก"])
    ws.append(["b@example.com", "บี สมมุติ", None])
    ws.append([None, None, None])
    ws.append(["c@example.com", 12345, "x"])
    wb.create_sheet("Other").append(["not", "this", "sheet"])
    wb.save(os.path.join(ROOT, "tests", "fixtures", "people.xlsx"))

def fixture_participants():
    """The layout of a real participant form (No. · Prefix · First Name · Last Name · E-mail · Phone Number), made-up people."""
    wb = Workbook()
    ws = wb.active
    ws.title = "Participants (EN)"
    ws.append(["No.", "Prefix", "First Name", "Last Name", "E-mail", "Phone Number"])
    ws.append([1, "Ms.", "Jane", "Sample", "jane@example.com", "080-000-0001"])
    ws.append([2, "Mr.", "Tom", "Example", "tom@example.com", "080-000-0002"])
    ws.append([3, "นางสาว", "สมใจ", "สมมุติ", "somjai@example.com", "080-000-0003"])
    ws.append([4, None, "Ken", "Noprefix", "ken@example.com", None])
    wb.save(os.path.join(ROOT, "tests", "fixtures", "participants.xlsx"))

def fixture_inline():
    """A hand-made workbook: inline strings, a stored (uncompressed) entry, the sheet listed second in the zip, gaps in columns."""
    files = {
        "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
        "xl/worksheets/data.xml": ('<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
            '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Email</t></is></c></row>'
            '<row r="3"><c r="A3" t="inlineStr"><is><r><t>Dee</t></r><r><t xml:space="preserve"> Rich</t></r></is></c>'
            '<c r="C3" t="inlineStr"><is><t>gap</t></is></c><c r="B3" t="str"><f>LOWER("D@EXAMPLE.COM")</f><v>d@example.com</v></c></row>'
            '<row r="4"><c r="A4" t="b"><v>1</v></c><c r="B4" t="inlineStr"><is><t>&#x0E01;&amp;&#3586;@example.com</t></is></c></row>'
            '</sheetData></worksheet>'),
        "xl/workbook.xml": ('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="People" sheetId="1" r:id="rId7"/></sheets></workbook>'),
        "xl/_rels/workbook.xml.rels": ('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/data.xml"/></Relationships>'),
    }
    with zipfile.ZipFile(os.path.join(ROOT, "tests", "fixtures", "inline.xlsx"), "w") as z:
        for name, text in files.items():
            z.writestr(name, text, compress_type=zipfile.ZIP_STORED if name.endswith("workbook.xml") else zipfile.ZIP_DEFLATED)

template()
fixture_openpyxl()
fixture_inline()
fixture_participants()
print("ok")
