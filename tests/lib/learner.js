/* A learner two weeks in, for browser tests and tools/ui-brief.js: run in the page with addInitScript. */
"use strict";
function fakeSpeech() {
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  Object.defineProperty(window, "speechSynthesis", { value: {
    getVoices: () => [{ lang: "en-US", name: "Test", localService: true }], cancel() {}, addEventListener() {}, speak() {} } });
}
function seed() {
  if (localStorage.getItem("tl.seeded")) return;
  const key = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const days = [];
  for (let i = 13; i >= 0; i--) if (i !== 5 && i !== 9) { const d = new Date(); d.setDate(d.getDate() - i); days.push(key(d)); }
  const now = Date.now(), day = 86400000;
  const srs = {};
  ["meeting", "deadline", "form", "schedule", "email", "attachment"].forEach((w, i) =>
    srs["work-basics." + w] = { reps: 5, interval: i < 3 ? 37 : 7, ease: 2.3, lapses: 0, due: now + (i < 3 ? 30 : -1) * day, last: now - day });
  ["pool", "lane", "lane-rope"].forEach(w => srs["pool-venue." + w] = { reps: 1, interval: 1, ease: 2.3, lapses: 0, due: now - 1000, last: now - day });
  const set = (k, v) => localStorage.setItem("tl." + k, JSON.stringify(v));
  set("days", days); set("srs", srs); set("srsNew", { day: key(new Date()), count: 3 });
  set("lessons", { "s-03": { done: true, score: 6, n: 7, best: 7, day: days[2] }, "a1-01": { done: true, score: 5, n: 7, best: 5, day: days[6] } });
  set("quiz", { "work-basics": { last: 8, best: 9, n: 10, day: days[8] } });
  set("placement", { level: "A1", start: "A2", gap: false, beyond: false, correct: 14, answered: 18, strong: ["reading"], weak: ["listening"], day: days[0], at: now - 13 * day });
  set("placementLog", [{ level: "S", day: days[0] }, { level: "A1", day: days[7] }]);
  set("tracks", ["aquatics"]); set("lastBackup", now - 3 * day);
  localStorage.setItem("tl.seeded", "1");
}

module.exports = { fakeSpeech, seed };
