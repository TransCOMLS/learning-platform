# Recorded voice (Kokoro, pre-generated) — plan, not started

Owner 2026-12-09: plan to use the open-source **Kokoro** TTS to make the audio files **ahead of time**, instead of the
device voice (Web Speech API). Nothing is built yet; start only when the owner says so.

## Why
- Device voices differ per phone and some have no English voice (sound buttons are then hidden).
- Files made ahead give every learner the same clear voice, offline, with no server and no cost.

## Shape (to be confirmed by a short trial)
- A tool `tools/make-audio.js` (or Python, run on a developer machine only) reads every content file and writes one
  compressed file per spoken text (words, examples, phrases, dialogue lines, listening items), US and UK voices.
- Files under `audio/<accent>/<hash>.<ext>`, the hash taken from the text, plus `audio/index.json`; re-run after content
  changes (like the manual screenshots). A test checks that every spoken text has a file.
- `js/speech.js` plays the file when there is one, falls back to the device voice otherwise (exam papers and any text
  not in the content keep the device voice). Slow speed = `playbackRate`.
- Service worker: audio cached when first played (or per set/lesson), not all pre-cached, so the first visit stays small.

## Before building
1. Check the licence of the Kokoro code **and of each voice used** on their model pages; record source + licence in
   `audio/LICENSE.txt` (like the fonts). Nothing goes in unless it may be shared and used commercially.
2. Trial: 10–20 words and sentences, US + UK, compared with the device voice; measure real file size per item and for
   the whole site (estimate 10–30 MB, not measured).
3. Owner decides from the trial whether to do the whole site.

## Not chosen
- Running TTS in the browser (large model download, slow on phones, adds a dependency).
- A TTS server (the site has no server; Apps Script cannot run such models).
