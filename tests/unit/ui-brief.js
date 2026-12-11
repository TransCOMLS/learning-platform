/* tools/ui-brief.js: the brief for a second AI reviewing the look carries the rules, both themes' tokens and the hooks. */
"use strict";
const { check, assert, run } = require("../lib/harness");
const { uiBrief, SCREENS } = require("../../tools/ui-brief.js");

check("ui brief: rules, dark tokens, screens and the ids the tests rely on", () => {
  const b = uiBrief();
  ["What to deliver", "js/strings-en.js", ":root[data-theme=\"dark\"]", "--accent: #01417b", "4.5:1", "44 px", "Ekkamai Vibe"].forEach(s => assert(b.includes(s), "brief has " + s));
  SCREENS.forEach(s => assert(b.includes("`" + s.name + "`"), "screen " + s.name));
  ["home-today", "more-btn", "review-feedback"].forEach(id => assert(b.includes("`" + id + "`"), "hook " + id));
  assert(!/contact@|@prathaitranslation/.test(b), "no contact addresses");
});

run("ui-brief").then(f => process.exit(f ? 1 : 0));
