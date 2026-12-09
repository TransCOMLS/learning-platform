# Wider Starter (S) and A1 content — plan for next week

Owner 2026-12-09: next week (after the weekly usage quota resets) start making **more Starter and A1 lessons and words,
covering a wider range of everyday topics**, because the owner's younger relatives (children / teenagers) will learn too.
Nothing is built yet.

## Questions for the owner before writing (answers change the content)
1. Ages of the younger learners (primary school, lower or upper secondary)? Content and tone differ a lot by age.
2. Do they start from zero (letters, sounds) or have they had English at school?
3. Topics they like (games, sport, music, animals, cartoons …)? (Only general topics — no brands or characters.)
4. Should the AI-prompt part of each lesson be hidden for children? (It sends learners to outside AI tools.)

## What exists now (S + A1)
- Lessons S: s-01 … s-07 · A1: a1-01 … a1-04, a1-06 … a1-10 (a1-05 still to write).
- Vocab S: everyday-things, everyday-actions · A1: 12 sets (mostly work, travel, shopping, health, aquatics).
- Gap: almost nothing on family, home, food, body, feelings, free time, school, nature — the topics every beginner
  (adult or child) meets first.

## Proposed content (to confirm with the answers above)
Starter — explained fully in Thai, sound on every word:
- s-08 Family and people around me · s-09 Body and feelings · s-10 Food and drink basics · s-11 Home and rooms ·
  s-12 Classroom English (Can you say that again? How do you spell …? — useful in any class) ·
  s-13 Animals and nature (if the learners are children)
- Vocab sets (20–30 words each): family-people, body-feelings, food-drink, home-rooms, classroom, animals-nature

A1:
- a1-11 Family and friends · a1-12 Free time and hobbies · a1-13 My home and neighbourhood ·
  a1-14 Weather and seasons · a1-15 Clothes and getting dressed · a1-05 Events and times (aquatics, already planned)
- Vocab sets: hobbies-free-time, home-neighbourhood, clothes, (weather reuses small-talk)

Possibly a new interest choice "school and family" in Settings (config `tracks` / `trackChoices`) so the next-lesson card
can favour these lessons for young learners; adults keep their work tracks.

## How each batch is made (same as the 2026-12-07 / 12-08 batches)
- About 4 lessons + ~120 words per session, so a batch fits in one working session.
- Follow CLAUDE.md "Content format" and "Content rules": written new, natural English, Thai explanations, every answer
  explained, fictional names; `tests/unit/content.js` passes; AI review (`docs/review-prompt.md`) with every finding
  fixed → `checked`; update `content/index.json`, `docs/syllabus.md`, the CLAUDE.md status line; release with
  `node tools/bump-version.js`; full `node tests/run.js`.
- Suggested order: batch 1 = s-08, s-09, s-10, s-11 + their 4 sets; batch 2 = s-12, a1-11, a1-12, a1-13 + sets;
  batch 3 = a1-14, a1-15, a1-05 (+ s-13 if wanted).

## Privacy note
The learning part keeps no personal data (progress stays in the browser), so children can use it as it is. The exam
system (sign-in, names, emails) is not meant for them; nothing changes there.
