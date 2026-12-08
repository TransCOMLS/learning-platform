/* exam.js — examinee page #exam (filled in by the exam tasks). */
(function () {
  "use strict";
  var App = window.App, UI = window.UI;
  function notice(root, key) {
    root.textContent = "";
    root.appendChild(UI.h("p", { class: "notice", text: App.t(key) }));
  }
  App.onRoute("exam", function () {
    var root = document.getElementById("exam-root");
    if (!window.ExamApi.ready()) return notice(root, "exam.notSetup");
    notice(root, "exam.notSetup");
  });
})();
