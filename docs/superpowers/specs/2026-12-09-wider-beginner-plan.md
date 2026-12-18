# Wider Starter (S) and A1 content — plan for next week

Owner 2026-12-09: next week (after the weekly usage quota resets) start making **more Starter and A1 lessons and words,
covering a wider range of everyday topics**, because the owner's younger relatives (children / teenagers) will learn too.
Status 2026-12-17: all batches done — batch 0 (kids setting), batch 1 (s-08…s-11 + family, animals, food-drink, body-feelings), batch 2 (s-12…s-14 + classroom, toys-games, home-rooms), batch 3 (a1-11…a1-13 + hobbies, school-subjects), batch 4 (a1-14, a1-15, a1-05 + clothes-weather, sports-play); all `checked`.

## Owner's answers (2026-12-10)
1. The younger learners are **primary-school children**.
2. They may have **some basics from school** — no need for letter-sound lessons from zero; s-01 (letters) and s-02 (numbers)
   are enough as a start, with short, simple Thai explanations.
3. They like **the usual things young children like** (animals, games, toys, food, sport, colours, cartoons-style fun — general
   topics only, no brands or characters).
4. **Hide the "ask AI" part for children** (owner: "probably").

## What exists now (S + A1)
- Lessons S: s-01 … s-07 · A1: a1-01 … a1-04, a1-06 … a1-10 (a1-05 still to write).
- Vocab S: everyday-things, everyday-actions · A1: 12 sets (mostly work, travel, shopping, health, aquatics).
- Gap: almost nothing on family, home, food, body, feelings, free time, school, nature — the topics every beginner
  (adult or child) meets first.

## Proposed content (updated with the answers)
Two kinds of lessons:
- **Shared** (fit adults and children; written with family / home / school examples as well as work): family, food and drink,
  body and feelings, home and rooms, weather and clothes, free time.
- **Children's** (track `kids`): animals, toys and games, classroom English, my school day, sports day.

Starter (explained in short, simple Thai; sound on every word; ≥ 5 practice items, mostly match / choice):
- s-08 My family (shared) · s-09 Animals (kids) · s-10 Food and drinks I like (shared) · s-11 My body and how I feel (shared) ·
  s-12 Classroom English (kids — also useful for adults in a class) · s-13 Toys, games and playing (kids) · s-14 My home and my room (shared)
- Vocab sets (20–30 words): family, animals, food-drink, body-feelings, classroom, toys-games, home-rooms

A1:
- a1-11 My friends and me — likes and dislikes (shared) · a1-12 Free time and hobbies — can / can't (shared) ·
  a1-13 My school day (kids) · a1-14 Weather and clothes (shared) · a1-15 Sports day and swimming lessons (kids) ·
  a1-05 Events and times (aquatics, adults, already planned)
- Vocab sets: hobbies, school-subjects, clothes-weather, sports-play

## Small system change for children (one task, before the content)
- New interest choice **"สำหรับเด็ก (ประถม) / For children"** = track `kids` in `config.tracks` + `trackChoices` (Settings picker).
- With `kids` chosen: every lesson's AI part is hidden (lesson.js skips `kind:"ai"`); the next-lesson card favours `kids` +
  shared lessons; work-only lessons stay in the list but are not suggested first.
- Children's lessons carry no AI part at all, so nothing depends on the setting being on.
- Strings in both strings.js / strings-en.js; tests: unit (track list) + e2e (AI part hidden with kids on, shown without).
- Content for children: short sentences, no work scenarios, fictional children's names, nothing scary, no money/payment
  tasks beyond pocket-money shopping.

## How each batch is made (same as the 2026-12-07 / 12-08 batches)
- About 4 lessons + ~120 words per session, so a batch fits in one working session.
- Follow CLAUDE.md "Content format" and "Content rules": written new, natural English, Thai explanations, every answer
  explained, fictional names; `tests/unit/content.js` passes; AI review (`docs/review-prompt.md`) with every finding
  fixed → `checked`; update `content/index.json`, `docs/syllabus.md`, the CLAUDE.md status line; release with
  `node tools/bump-version.js`; full `node tests/run.js`.
- Order: batch 0 = the kids setting above; batch 1 = s-08, s-09, s-10, s-11 + 4 sets; batch 2 = s-12, s-13, s-14 + 3 sets;
  batch 3 = a1-11, a1-12, a1-13 + 2 sets; batch 4 = a1-14, a1-15, a1-05 + 2 sets.

## Privacy note
The learning part keeps no personal data (progress stays in the browser), so children can use it as it is. The exam
system (sign-in, names, emails) is not meant for them; nothing changes there.
