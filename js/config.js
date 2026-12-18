/* Settings that are not on-screen text. Text goes in js/strings.js. */
window.APP_CONFIG = {
  mainSiteUrl: "https://www.prathaitranslation.com/",
  /* Sign in with the TransCOM account of the main site (shared accounts, owner 2026-12-18). false = button hidden;
     turn on only after the exam Code.gs has MAIN_API_URL + SSO_SECRET_LEARN and the main site lists this return URL. */
  mainLogin: false,
  mainLoginReturn: "https://learn.prathaitranslation.com/#login/sso",
  contactUrl: "https://www.prathaitranslation.com/#contact",
  /* TransCOM's public business contacts (same as the main site's js/config.js); showLine false hides LINE */
  contact: {
    email: "contact@prathaitranslation.com",
    phoneDisplay: "080-629-7450",
    phoneTel: "+66806297450",
    showLine: true,
    lineId: "@transcomls",
    lineUrl: "https://line.me/R/ti/p/@transcomls",
    hours: "ทุกวัน 09:00–17:00 น.",
    hoursEn: "Every day, 9:00–17:00"
  },
  /* tracks the learner can pick (max 2; none = all). core = basics, tagged on content but not offered.
     Add a track to trackChoices once it has content (docs/syllabus.md lists the later ones). */
  trackChoices: ["aquatics", "office", "daily", "kids"],
  maxTracks: 2,
  tracks: ["core", "aquatics", "office", "daily", "shop", "food", "hotel", "sales", "online", "factory", "health", "kids"],
  /* owner 2026-12-17: children (primary school) pick "kids" — lessons then hide the AI part, and lessons tagged only with these
     work tracks are not suggested first; content tagged only "kids" is not suggested first to anyone else */
  workTracks: ["office", "aquatics", "shop", "sales", "online", "factory", "hotel", "food", "health"],
  /* aquatics content (owner 2026-12-08): sport-specific sets/lessons carry `sports` (ids below), words in a shared set may
     carry `sport`; no tag = for every aquatic sport. Order = World Aquatics glossary parts. */
  sports: ["swimming", "openwater", "diving", "highdiving", "waterpolo", "artistic", "masters"],
  levels: ["S", "A1", "A2", "B1", "B2"],
  newPerDay: 10,
  newPerDayChoices: [5, 10, 15, 20],
  quizLength: 10,
  backupMaxBytes: 5 * 1024 * 1024,
  /* exam system (apps-script/exam): the Web App address ending in /exec; "" = exams not set up yet */
  examApi: "https://script.google.com/macros/s/AKfycbyTQTVMOjcJXsjUzBEHTqDfZFUTz_MVepyJACUJVk-Zw6t9Pxfg_myUvS5b8DH3awrF/exec"
};
