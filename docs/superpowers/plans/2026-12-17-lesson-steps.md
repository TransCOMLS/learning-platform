# Lesson steps Implementation Plan

> **For agentic workers:** executed inline (native) in the session.

**Goal:** lesson page shows one part at a time with back / next. **Spec:** `docs/superpowers/specs/2026-12-17-lesson-steps-design.md`

## Global Constraints
Strings in strings.js + strings-en.js; taps ≥ 44 px; one primary button per section; 320 px, no sideways scroll; both themes;
`node tools/bump-version.js`; reduced motion respected.

## Review Focus
- Kids interest hides the AI part: a saved `at` past the end must clamp.
- Practice state survives switching parts (run object untouched).
- Dialogue "play all" stops when leaving the dialogue part.
- Summary "words" link must reach the word card even when it is hidden with later parts.
- Restore / reset (`datachange`) with a lesson open.

### Task 1: stepper in js/lesson.js + css + strings
- Test (e2e/lessons "one part at a time"): only one `.lesson-part` visible; `#lesson-step` text "ส่วนที่ 1 จาก N"; `#part-prev` hidden on
  part 1; `#part-next` → part 2 visible, text "ส่วนที่ 2"; last part shows `#part-finish` "จบบทเรียน"; reload → opens at the saved part;
  phone `#lesson-step-btn` opens `#step-list`, a pick opens that part; PC toc link opens the part, `is-seen` = parts before the furthest.
- Code: `lessonView` builds `#lesson-step`, `.lesson-nav` (`#part-prev`, `#part-next`, `#part-finish`), `#step-list`; `go(i)`; replaces
  scroll tracking; existing tests open practice through a helper `toPart(page, "practice")`.
### Task 2: docs, version, full suite, screenshots, commit.
