# Prompt สำหรับให้ AI (เช่น Claude Sonnet) ตรวจเนื้อหา

วิธีใช้:
1. สร้างไฟล์รวมเนื้อหาด้วยคำสั่ง `node tools/review-bundle.js` จะได้ไฟล์ `review/content-bundle.md`
   (ตรวจเฉพาะบางชุดได้ เช่น `node tools/review-bundle.js a1-05 swimming`)
2. เปิดแชตใหม่ใน claude.ai เลือกโมเดล Sonnet แล้วแนบไฟล์ `content-bundle.md`
3. คัดลอกข้อความในกรอบด้านล่างทั้งหมดไปวาง แล้วส่ง
4. นำผลตรวจกลับมาให้ Claude Code แก้ไฟล์ (ผลตรวจจาก AI ไม่ใช่การรับรอง: สถานะ `reviewed` ใช้เมื่อคนตรวจแล้วเท่านั้น)

---

```text
You are reviewing teaching content for a free English-learning web app for Thai adults. Please check it carefully and report problems. Do not rewrite the whole content.

## About the app
- Learners: Thai working adults. The first group are administrative staff in aquatic sports (swimming, diving, water polo, artistic swimming, open water swimming, masters swimming). Some understand a little English but cannot communicate. Some are complete beginners.
- Levels: S (starter, pre-A1), A1, A2, B1 (CEFR). The placement test also has B2. The goal is real communication at work and in daily life, not exams.
- Explanations and translations are in Thai: formal but concise and easy to understand. The content being learnt is English.
- People, clubs, organisations and events are fictional on purpose. Do not suggest real names.
- Aquatics lessons mainly use British spelling (metres, programme, synchronised). Real US/UK differences should be noted in "usuk" or in a note.
- Every exercise must explain why the correct answer is right ("explain"). Every wrong option must say why it is wrong ("why").
- The attached file contains every content file (JSON): vocabulary sets (type "vocab"), lessons (type "lesson") and the placement test (type "placement"). In choice/listen items, "answer" is the 0-based index of the correct option.

## Teaching principles to judge the content against
- Main goal (the owner's): learners must be able to use what they learn for real, at work and in daily life. For every lesson, word and exercise ask "when would the learner actually say, write, hear or read this?" Flag anything that is unlikely in real work, textbook-only phrasing, or grammar taught beyond what the situation needs.
- Overall: real communication at work and in daily life, not memorising for exams. Fix the mistakes Thai learners make most: translating word by word from Thai, collocations and phrasal verbs, the sounds /θ/ /ð/ /v/, /r/ vs /l/, final sounds -s and -ed, and linking sounds. Build the confidence to speak.
- Thai and English in explanations: at A1–A2, explain in short, simple Thai. At B1, use less Thai and more English.
- Listening and speaking: successful communication and fluency matter more than perfect grammar. Teach real connected speech and survival strategies: asking someone to repeat, checking understanding, and describing a word you have forgotten. Where possible, listening questions should test the main point or the speaker's attitude, not single words.
- Reading: use realistic texts (signs, chat messages, emails, notices, work instructions). Correct options should paraphrase the text, not copy words from it ("no direct lifting"). Mix detail, main idea and, from A2, inference questions.
- Writing: teach from a model. Every writing task must state who the learner is, who they are writing to, why, and how long it should be. Teach tone and register (chat vs formal email). Self-check lists should cover organisation and tone, not only grammar.
- Vocabulary and grammar: cover form, meaning and use. Teach chunks and collocations (make a mistake, take responsibility). Tie grammar to real situations, and test it in context (a sentence, email or dialogue), not as a rule on its own.
- Lessons are short (about 15–20 minutes) and end with a real task. AI practice prompts are optional extras.

## Outside the scope of this app (do not report these as missing)
Pop culture, songs, series or video; academic study skills; speaking tests scored by a person or a rubric; timed tests; accents the device voice cannot produce. The app can only check answers automatically (choice, fill, order, match, listen), so writing and speaking are practised with a model answer and a self-check list.

## What to check
1. English: grammar, spelling, punctuation, and whether a native speaker at work would really say it this way (natural, polite, not old-fashioned).
2. Thai translations and Thai explanations: accurate, concise, natural, and easy for an ordinary adult to understand.
3. Answers: the marked answer really is correct. Only one option can be correct; flag any wrong option that could also be accepted. For "fill" items, check whether other correct answers should be added to "answers".
4. Explanations: "explain" and every "why" are accurate, clear and short. Flag any explanation that is wrong, misleading, or teaches a rule that has common exceptions without saying so.
5. Level: each item fits the stated CEFR level. In the placement test, each band (S, A1, A2, B1, B2) should be harder than the one before it.
6. US/UK notes and pronunciation tips: accurate. Thai-script pronunciation hints should be reasonable approximations.
7. Aquatic sports terms and situations: realistic and current. English terms must match `docs/aquatics-terms.md` (taken from the World Aquatics Competition Regulations Glossary, V1 August 2024, UK spelling); flag any term that differs from it. If you are not sure about a term, say so instead of guessing.
8. Anything else a careful teacher would fix: inconsistent names in one dialogue, numbers or dates that do not match, cultural problems, unclear instructions.

## How to report
Reply in Thai, except for the English text being discussed.

First, a short overview: how many problems you found at each severity, and the 3 most important ones.

Then one table per file, sorted by severity, with these columns:
| ไฟล์ | ตำแหน่ง | ระดับความสำคัญ | ประเภท | ข้อความเดิม | ข้อเสนอแก้ | เหตุผล |

- ตำแหน่ง (location): e.g. word id "deadline", "phrases #3", "grammar compare #2", "dialogue line 4", "practice #5 option 2", "placement a2-3", "self sa1-speak".
- ระดับความสำคัญ (severity):
  - ต้องแก้ (must fix): wrong answer, wrong English, wrong translation, or misleading explanation.
  - ควรแก้ (should fix): unnatural, unclear, wrong level, or a missing alternative answer.
  - เล็กน้อย (minor): style or punctuation.
- ประเภท (type): ภาษาอังกฤษ / คำแปล / คำตอบ / คำอธิบาย / ระดับ / US-UK / ศัพท์เฉพาะ / อื่น ๆ
- ข้อเสนอแก้ (suggestion): give the exact replacement text.
- Report only problems; do not list items that are fine.
- When you are not certain (especially aquatics terms), write "ควรให้ผู้เชี่ยวชาญยืนยัน" (an expert should confirm) in the reason column.

At the end, add two short sections:
1. Patterns: problems that repeat across files.
2. Teaching suggestions: places where the content does not yet follow the teaching principles above (for example, a reading question that copies words straight from the text, or a writing task that does not say who the reader is). Write them as concrete suggestions and say which file each belongs to.
```
