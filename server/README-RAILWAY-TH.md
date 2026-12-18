# คู่มือย้ายระบบสอบขึ้น Railway (สำหรับเจ้าของ)

ระบบสอบ (`apps-script/exam/Code.gs`) ย้ายจาก Google Apps Script ไปทำงานบน Railway โดยไม่ต้องเขียนโค้ดใหม่
ข้อมูลย้ายจาก Google Sheet ไปไว้ใน PostgreSQL ส่วนอีเมลส่งผ่าน Gmail API
ผู้สอบและเจ้าหน้าที่ใช้หน้าเว็บเดิมทุกอย่าง สิ่งเดียวที่เปลี่ยนคือที่อยู่ของ API

- ที่อยู่ API ใหม่: `https://learn-api.prathaitranslation.com`
- ภูมิภาค: Singapore
- Google Sheet เดิมจะได้รับสำเนาอัตโนมัติทุกคืนเวลา 02:00 น. ไว้ดูอย่างเดียว การแก้ใน Sheet จะไม่มีผลกับระบบ
- ล้างข้อมูลที่ครบกำหนด (purgeDue) ทุกวันเวลา 03:00 น. ตามเวลาประเทศไทย

> ห้ามพิมพ์รหัสลับ (SALT, CODE_PEPPER, คีย์ หรือโทเคนใด ๆ) ลงในแชต ในไฟล์ หรือใน GitHub
> ให้ใส่ใน Railway → Variables เท่านั้น

---

## 1. สร้างบริการบน Railway

1. ใน Railway project เดียวกับ CALMS ให้กด **New → GitHub Repo** แล้วเลือก `TransCOMLS/learning-platform`
2. ตั้งชื่อบริการว่า `exam-api` แล้วตั้งค่าใน **Settings** ดังนี้
   - **Root Directory:** ปล่อยว่างไว้ ห้ามใส่ `server` เพราะเซิร์ฟเวอร์ต้องใช้ไฟล์ `apps-script/exam/Code.gs` ซึ่งอยู่นอกโฟลเดอร์ `server`
   - **Region:** Singapore
   - **Healthcheck Path:** `/health`
   - **Watch Paths:** `server/**` และ `apps-script/exam/Code.gs` (เพื่อไม่ให้ระบบ deploy ใหม่ทุกครั้งที่แก้บทเรียน)
   - **ห้าม deploy ระหว่างมีการสอบ** เมื่อเครื่องใหม่เริ่มทำงาน เครื่องเดิมจะหยุดรับการบันทึกทันที (ตอบว่า "ระบบขัดข้อง" จนกว่าจะสลับเสร็จ) ในช่วงที่มีการสอบให้ปิด **Automatic Deployments** ไว้ก่อน แล้วค่อยเปิดหลังสอบเสร็จ
3. ใน **Variables** ใส่ `RAILWAY_DOCKERFILE_PATH` = `server/Dockerfile`
   Railway จะ build จากไฟล์นี้ ส่วนไฟล์ `.dockerignore` ที่โฟลเดอร์บนสุดจะส่งเฉพาะ `server/` กับ Code.gs ไปให้ Railway
4. กด **New → Database → PostgreSQL** ในโปรเจกต์เดียวกัน จะได้ตัวแปร `DATABASE_URL`
   ตารางในฐานข้อมูลจะถูกสร้างเองเมื่อเซิร์ฟเวอร์เริ่มทำงาน

## 2. ตัวแปร (Railway → exam-api → Variables)

| ตัวแปร | ค่า / ได้มาจากไหน |
|---|---|
| `DATABASE_URL` | อ้างอิงจาก PostgreSQL: `${{Postgres.DATABASE_URL}}` |
| `PGSSL` | ใส่ `1` เฉพาะกรณีที่ฐานข้อมูลต้องใช้ TLS (ถ้าต่อผ่าน Railway private network ไม่ต้องใส่) |
| `OWNER_EMAIL` | อีเมลผู้ดูแลหลัก (เหมือนกับเจ้าของสคริปต์ Apps Script เดิม) |
| `ALLOWED_ORIGINS` | `https://learn.prathaitranslation.com` (ค่าเริ่มต้นเป็นค่านี้อยู่แล้ว) |
| `PUBLIC_URL` | `https://learn-api.prathaitranslation.com` |
| `FILE_URL_BASE` | `https://learn-api.prathaitranslation.com/files/` (ลิงก์รูปในข้อสอบ) |
| `EXAM_PROP_SALT` | **คัดลอกจาก Script Properties ของ Apps Script เดิม** (Project Settings → Script Properties → `SALT`) |
| `EXAM_PROP_CODE_PEPPER` | **คัดลอกจาก Script Properties เดิม** (`CODE_PEPPER`) ถ้าค่าไม่ตรง รหัสผ่านและโค้ดสอบเดิมทั้งหมดจะใช้ไม่ได้ ระบบจึงไม่ยอมเริ่มทำงานถ้ามีข้อมูลอยู่แล้วแต่ไม่ได้ใส่ค่านี้ |
| `EXAM_PROP_SSO_SECRET_LEARN` | ใส่เมื่อเปิดใช้การเข้าสู่ระบบด้วยบัญชีเว็บหลัก (ค่าเดียวกับ `SSO_SECRET_LEARN` ของเว็บหลัก) |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | จาก OAuth client ในข้อ 4 (ใช้ client ของ CALMS ได้) |
| `GOOGLE_REFRESH_TOKEN` | จากข้อ 4 ต้องเป็นโทเคนที่ขอสิทธิ์ครบ 3 อย่าง |
| `GMAIL_FROM` | อีเมลที่ใช้ส่ง ต้องเป็นบัญชีเดียวกับที่ใช้ออก refresh token |
| `EXPORT_SHEET_ID` | รหัส Google Sheet ที่จะรับสำเนาทุกคืน (Sheet "TransCOM – ระบบสอบ" เดิม หรือ Sheet ใหม่) |

`PORT` เป็นตัวแปรที่ Railway ตั้งให้เอง ไม่ต้องใส่

ถ้ายังไม่ได้ใส่ตัวแปร `GOOGLE_*` ระบบก็ยังทำงานได้ แต่อีเมลจะรอคิวอยู่ในตาราง `exam.outbox` และจะส่งออกทันทีเมื่อใส่ตัวแปรครบ

## 3. โดเมน `learn-api`

1. ไปที่ Railway → exam-api → **Settings → Networking → Custom Domain** แล้วใส่ `learn-api.prathaitranslation.com`
2. ไปที่ Cloudflare → DNS แล้วเพิ่ม **CNAME** ชื่อ `learn-api` ชี้ไปยังค่าที่ Railway แสดง
   ตั้งเป็น **DNS only** (เมฆสีเทา) เหมือนโดเมนอื่นของร้าน
3. รอจนช่อง Custom Domain ใน Railway ขึ้นเครื่องหมายถูก
   จากนั้นเปิด `https://learn-api.prathaitranslation.com/health` ต้องเห็น `{"ok":true,"db":true,…}`

## 4. Google OAuth (สำหรับส่งอีเมล อ่าน Drive และเขียนสำเนา Sheet)

ใช้ OAuth client ของ CALMS ได้ แต่ต้องออก refresh token ใหม่ที่ขอสิทธิ์ครบ 3 อย่าง:

- `https://www.googleapis.com/auth/gmail.send` สำหรับส่งอีเมลโค้ดและอีเมลเชิญ
- `https://www.googleapis.com/auth/spreadsheets` สำหรับอ่าน Sheet ตอนย้ายระบบ และเขียนสำเนาทุกคืน
- `https://www.googleapis.com/auth/drive.readonly` สำหรับดึงรูปในข้อสอบและแม่แบบใบประกาศตอนย้ายระบบ

ให้เข้าสู่ระบบด้วยบัญชีที่เป็นเจ้าของ Sheet ระบบสอบ และเป็นบัญชีเดียวกับ `GMAIL_FROM`
บัญชี Workspace ส่งอีเมลได้วันละประมาณ 2,000 ฉบับ

## 5. วันย้ายระบบ (เลือกเวลาที่ไม่มีการสอบ เช่น กลางคืน)

1. ตรวจว่าไม่มีการสอบที่เปิดอยู่หรือกำลังจะเปิด และแจ้งเจ้าหน้าที่ว่าระบบจะปิดปรับปรุงประมาณ 30 นาที
2. ใน **Apps Script เดิม** ให้เพิ่ม Script Property `MAINTENANCE` = `1`
   ระหว่างนี้ทุกคำสั่งที่แก้ข้อมูลจะได้รับคำตอบว่า "ปิดปรับปรุง" ส่วนการตรวจสอบใบประกาศยังใช้ได้ตามปกติ
   (Code.gs ฉบับที่มีบรรทัด MAINTENANCE ต้อง deploy ขึ้น Apps Script ไว้ก่อนวันย้าย)
3. ย้ายข้อมูลโดยรันคำสั่งนี้ในเชลล์ของบริการ exam-api (Railway → exam-api → ⋯ → SSH หรือ `railway ssh`):
   ```bash
   node tools/import-sheet.js --sheet <รหัส Sheet ระบบสอบ> --dry
   ```
   ```bash
   node tools/import-sheet.js --sheet <รหัส Sheet ระบบสอบ>
   ```
   - ครั้งแรก (`--dry`) เป็นการนับข้อมูลอย่างเดียว ยังไม่บันทึกอะไร
   - ครั้งที่สองบันทึกจริง ทั้ง Sheet และไฟล์ใน Drive (รูปในข้อสอบ แม่แบบใบประกาศ)
   - ถ้าฐานข้อมูลมีข้อมูลอยู่แล้ว คำสั่งจะไม่ทำงาน (กันการนำเข้าซ้ำ)
   - Script Properties ที่ไม่ใช่รหัสลับ (`ADMIN_EMAILS`, `CERT_FOLDER_ID`, `EXAM_IMAGES_FOLDER_ID`, `MAIN_API_URL`, `CODES_DAY`) ให้ใส่ไว้ในไฟล์ JSON แล้วส่งด้วย `--props props.json`
   - ส่วน SALT, CODE_PEPPER และรหัสลับอื่นต้องอยู่ใน Variables เท่านั้น (คำสั่งจะไม่รับค่าเหล่านี้จากไฟล์)
4. รีสตาร์ตบริการ exam-api หนึ่งครั้งเพื่อให้โหลดข้อมูลชุดใหม่ แล้วเทียบผลระหว่างระบบเก่ากับระบบใหม่:
   ```bash
   node tools/parity.js --old <ลิงก์ /exec ของ Apps Script> --new https://learn-api.prathaitranslation.com --course <รหัสหลักสูตร> --exam <รหัสชุดสอบ>
   ```
   - คำสั่งจะให้พิมพ์โทเคนเจ้าหน้าที่ (เข้าสู่ระบบที่หน้า `#login` ก่อน) โทเคนนี้ไม่ถูกบันทึกไว้ที่ใด
   - ผลต้องเป็น **0 differences** ถ้ามีความแตกต่างให้หยุดและแจ้ง Claude
5. เปิด PR ที่เปลี่ยน `js/config.js` → `examApi` เป็น `https://learn-api.prathaitranslation.com` และรัน `node tools/bump-version.js`
   จากนั้น merge PR (GitHub Pages จะอัปเดตภายในประมาณ 10 นาที)
6. ตรวจระบบใหม่ด้วยตนเอง:
   - เจ้าหน้าที่เข้าสู่ระบบได้และเห็นหลักสูตร
   - ผู้สอบทดลองกรอกโค้ดได้
   - อีเมลขอโค้ดส่งถึงจริง
   - ตรวจสอบใบประกาศได้
7. ใน Apps Script เดิม เปิด **Triggers** (รูปนาฬิกา) แล้วลบ trigger `purgeDue` ทิ้ง เพื่อไม่ให้ทำงานซ้ำกับเครื่องใหม่
8. เก็บ Apps Script เดิมไว้ **30 วัน** ระหว่างนี้ให้คง `MAINTENANCE=1` ไว้ เมื่อครบ 30 วันจึงปิดการ deploy ของ Apps Script

## 6. ย้อนกลับไปใช้ Apps Script (ถ้าจำเป็น)

1. คัดลอกข้อมูลปัจจุบันกลับไปยัง Sheet เดิมในรูปแบบเดิมทุกแท็บ (รวมแท็บที่ซ่อนอยู่):
   ```bash
   node tools/export-sheet.js --target <รหัส Sheet ระบบสอบเดิม> --all
   ```
2. ลบ `MAINTENANCE` ออกจาก Script Properties ของ Apps Script
   แล้วรัน `setup()` หนึ่งครั้ง เพื่อสร้าง trigger `purgeDue` กลับมา
3. เปลี่ยน `examApi` ใน `js/config.js` กลับเป็นลิงก์ `/exec` เดิม แล้วรัน `bump-version` และ merge

## 7. ดูแลประจำวัน

- **สถานะระบบ:** เปิดหน้า `/health` ค่า `ok:false` หมายความว่ามีปัญหา ให้ดูส่วนที่เป็น `false`
  - `db:false` ฐานข้อมูลมีปัญหา ให้ดู Logs ใน Railway
  - `mail.ok:false` และ `grantError:true` สิทธิ์ Google หมดอายุหรือถูกยกเลิก อีเมลจะยังไม่ถูกส่ง ให้ทำข้อ 4 ใหม่เพื่อขอ `GOOGLE_REFRESH_TOKEN` ใหม่ แล้วใส่ใน Variables
- **รหัสลับ:** `SALT` และ `CODE_PEPPER` อ่านจาก Variables เท่านั้น ระบบไม่เก็บรหัสลับไว้ในฐานข้อมูล ห้ามลบสองค่านี้ออกจาก Variables
- **อีเมล:** อีเมลที่ส่งไม่สำเร็จจะถูกส่งซ้ำให้อัตโนมัติ ถ้าส่งไม่ได้จริงจะถูกบันทึกในตาราง `exam.outbox` สถานะ `failed` เมื่อส่งแล้ว (หรือส่งไม่ได้) ระบบจะลบเนื้อหาอีเมล (รวมโค้ด) ออกทันที และลบรายการเก่ากว่า 30 วันทิ้ง
- **สำเนา Sheet ทุกคืน:** แถวแรกของทุกแท็บจะเขียนว่า "สำเนาอัตโนมัติ — แก้ที่นี่ไม่มีผล"
  ถ้าต้องแก้ข้อมูลให้แก้จากหน้าเจ้าหน้าที่บนเว็บเท่านั้น
  สำเนานี้ไม่มีรหัสผ่านและ session
