/* Settings that are not on-screen text. Text goes in js/strings.js. */
window.APP_CONFIG = {
  mainSiteUrl: "https://www.prathaitranslation.com/",
  contactUrl: "https://www.prathaitranslation.com/#contact",
  /* TransCOM's public business contacts (same as the main site's js/config.js); showLine false hides LINE */
  contact: {
    email: "contact@prathaitranslation.com",
    phoneDisplay: "080-629-7450",
    phoneTel: "+66806297450",
    showLine: true,
    lineId: "@transcomls",
    lineUrl: "https://line.me/R/ti/p/@transcomls",
    hours: "ทุกวัน 09:00–17:00 น."
  },
  /* tracks the learner can pick (max 2; none = all). core = basics, tagged on content but not offered.
     Add a track to trackChoices once it has content (docs/syllabus.md lists the later ones). */
  trackChoices: ["aquatics", "office", "daily"],
  maxTracks: 2,
  tracks: ["core", "aquatics", "office", "daily", "shop", "food", "hotel", "sales", "online", "factory", "health"],
  levels: ["S", "A1", "A2", "B1", "B2"],
  newPerDay: 10,
  newPerDayChoices: [5, 10, 15, 20],
  quizLength: 10,
  backupMaxBytes: 5 * 1024 * 1024
};
