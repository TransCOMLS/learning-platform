# Certificate text layout editor — design (owner 2026-12-17)

## Why
When the certificate template's design changes, the text positions (name, exam line, QR, number/dates footer) were fixed in
`js/certificate.js`. The owner wants admins and course managers to place them themselves, by drag and drop, with size and colour.
Mockup approved: https://claude.ai/artifact/RD9FhGkqRGLvdEU5enU45G

## Goals
- Course page → certificates card → "จัดตำแหน่งข้อความ" (only when a template is uploaded; admins + the course's managers).
- The real template's first page is shown (pdf.js, loaded only here) with 4 boxes: name, exam line, QR, footer.
- Drag (mouse / touch), arrow keys 1 pt (Shift 10 pt), snap to the page centre line; panel: size, align (text), colour (6 swatches +
  any colour), X/Y numbers; undo; reset to default; "try a long name"; preview PDF (real template + sample data); save.
- Saved per course; every download (new or already issued) uses it. A course never saved keeps today's exact layout.

## Non-goals
Adding new text items, fonts, rotation, per-exam layouts, proctor view (proctors see nothing new — simpler than the mockup's
"view only" note).

## Approaches
1. **pdf.js renders the template** (chosen): exact background, Apache-2.0, ~1.4 MB loaded only on this screen.
2. Browser's built-in PDF viewer under an overlay: alignment unreliable, phones don't show it inline.
3. Owner uploads an extra PNG of the template: extra step, can drift from the PDF.

## Data
Courses column `certLayout` = JSON `{name, exam, foot: {x, y, size, color, align}, qr: {x, y, size, color}}`; points from the
bottom-left; text `y` = baseline, `x` = anchor by `align`; qr `x, y` = centre. Missing key/item → default. Defaults (from the old
fixed layout, W = page width): name {W/2, 290, 60, #23569d, center}, exam {W/2, 235.5, 14.5, same}, foot {W/2, 28, 8, #5a78a5},
qr {W−62, 74, 64, #23569d}. Max widths stay 700 / 700 / 560 (text shrinks to fit).
Server checks: numbers finite, 0–2000; text size 4–120, qr 20–200; colour `#rrggbb`; align left|center|right; unknown keys dropped.

## Server (Code.gs, needs redeploy + `setup()` for the column)
- `certLayout {courseId, layout | null}` — needManage_; null clears; returns `{course}`; Log `certLayout`.
- `certTemplateFile {courseId}` — needManage_; `{base64}` (no_template if none).
- `courseObj_` gives `certLayout` (object or null); `certData` gives `layout`.
