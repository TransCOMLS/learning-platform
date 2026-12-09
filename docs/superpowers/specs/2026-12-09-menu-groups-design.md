# Menu in groups (drop-down) — short design

Owner 2026-12-09: "แถบเมนูด้านบน ให้ทำเป็น Drop-Down แบ่งหมวดหมู่". First of two releases (the second is user accounts for
staff and examinees); this one ships before the 11 Dec pre-test because it does not touch the exam flow.

## Intent
Six flat links in the PC header plus a ☰ menu had grown into one long row. Group them like the main site so people find
the exam pages and help pages without hunting.

## Groups (approved by the owner)
- หน้าแรก (link)
- เรียน ▾ — บทเรียน · คำศัพท์ · แบบทดสอบวัดระดับ · ความก้าวหน้า
- การสอบ ▾ — เข้าสอบ · สำหรับผู้คุมสอบ (the "sign in" page joins this group in release 2)
- ช่วยเหลือ ▾ — ตั้งค่า · เกี่ยวกับ · นโยบายความเป็นส่วนตัว · เว็บไซต์หลัก TransCOM (new tab)

## Approaches
1. **Click-to-open disclosure buttons (chosen)** — same pattern as the main site and the existing ☰ menu: works on touch
   PCs, keyboard and screen readers (`aria-expanded`), no hover timing.
2. Hover menus — fail on touch screens and are fiddly with a mouse; rejected.
3. Mega-menu panel — too heavy for 11 links; rejected.

## Behaviour
- PC (≥ 1024 px): the four entries above in `.top-nav`; the ☰ button is hidden (everything it held is in ช่วยเหลือ).
  One drop-down open at a time; Escape closes it and returns focus to its button; a click outside or on a link closes it.
  A group button is marked (gold underline, like the links) when the current page is inside it.
- Phone/tablet (< 1024 px): bottom tab bar unchanged; the ☰ menu lists its links under the same three group headings
  (เรียน: แบบทดสอบวัดระดับ · การสอบ: เข้าสอบ, สำหรับผู้คุมสอบ · ช่วยเหลือ: ตั้งค่า, เกี่ยวกับ, นโยบาย, เว็บไซต์หลัก).
- Both languages (strings `nav.group.*` in strings.js and strings-en.js); both themes; taps ≥ 44 px.

## Left to the builder
Chevron icon, exact spacing, drop-down width.
