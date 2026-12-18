# Lesson page one part at a time (ย้อนกลับ / ถัดไป)

Owner 2026-12-17: a lesson shown as one long page tires learners ("ดูลายตา") and they may stop. Show one part at a time.

## Intent
Learners see one part (intro, phrases, grammar, pron, dialogue, practice, task, AI) at a time and move with
"‹ ย้อนกลับ" / "ถัดไป ›". Shorter screens, a clear sense of progress, the same content.

## Decided (owner approved 2026-12-17)
- One part shown; the others are `hidden`. Above it a step header: "ส่วนที่ 3 จาก 8 · <part name>" + a progress bar.
- Below it: "‹ ย้อนกลับ" (outline, hidden on part 1) and "ถัดไป ›" (primary). Last part: "จบบทเรียน" (primary → lesson list)
  and the existing "บทถัดไป" link.
- Not locked: any part can be opened at any time, practice need not be finished first.
- PC ≥1024: the existing contents list (`#lesson-toc`) opens a part; ✓ on parts already reached, every part once done.
  Phone/tablet: a "ทุกส่วน ▾" button in the step header opens the list of parts.
- The last part opened is remembered per lesson on the device; a finished lesson opens at part 1.
- Content and server unchanged.

## Approaches
1. **Hide all but one part in the existing page (chosen)** — every renderer, practice state, dialogue player and test hook
   stays; only the layout code changes.
2. A route per part (`#lessons/<id>/<n>`) — addresses could be shared, but the route param would change meaning and every
   page change re-renders the lesson, losing practice progress unless it is moved out. More risk, no learner gain.
3. A horizontal swipe carousel — fun on phones, but awkward with long parts, keyboard and screen readers.

## Builder's calls
- Store key `lessonPart` {lessonId: {at, max}} (new key, no schema change); `at` clamped to the parts shown (kids hide AI).
- Goals + word sets show with part 1 only below 1440px (they stay in the right column at ≥1440).
- Changing part: stop dialogue playback, scroll to the step header (part 1: to the top), focus the step header.
