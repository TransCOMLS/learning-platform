# Certificate layout editor — implementation plan

**Spec:** `docs/superpowers/specs/2026-12-17-cert-layout-design.md` · executed inline.

1. **Code.gs** — Courses column `certLayout`; `cleanCertLayout_(o)`; actions `certLayout`, `certTemplateFile`; `courseObj_.certLayout`;
   `certData.layout`. Tests first in `tests/unit/exam-certs.js`: manager saves / proctor forbidden / bad values dropped or refused
   (`bad_layout` when not an object), null clears, certData carries it, certTemplateFile returns the bytes.
2. **certificate.js** — `Certificate.defaults(W)`, `Certificate.load`, `pdf(d)` draws from `d.layout` (merged with defaults): colour,
   align, QR colour/size; "Scan to verify" stays under the QR. Test (e2e/certificate): a layout moves and recolours the name.
3. **js/cert-layout.js** (+ pdf.js vendor files, licence) — `CertLayout.open(box, course)`; ids `#cl-stage`, `#cl-box-<item>`,
   `#cl-item-<item>`, `#cl-size`, `#cl-size-n`, `#cl-align-<a>`, `#cl-color-<i>`, `#cl-color`, `#cl-x`, `#cl-y`, `#cl-undo`, `#cl-long`,
   `#cl-preview`, `#cl-save`, `#cl-reset`, `#cl-close`. staff-certs.js button `#cert-layout-btn`. Strings in both files, CSS tokens,
   sw.js VERSIONED (not the vendor files). e2e/staff-certs: open, drag the name, keyboard nudge, save sends the layout, reset.
4. CLAUDE.md, apps-script/exam/README.md (1.12), bump version, full suite, commit, push.
