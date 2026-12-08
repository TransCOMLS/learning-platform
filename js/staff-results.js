/* staff-results.js — results tabs of the staff page (loaded before staff.js; tabs are queued in window.StaffTabs).
   Grade tab (#staff/exam/<id>/grade): one question at a time, every submitted answer under a blind label
   "ผู้สอบ n" (names only when ticked), points + note per answer; short answers show the automatic score and can be
   overridden or put back. Texts are Thai only (staff.*). */
(function () {
  "use strict";
  var App = window.App, UI = window.UI;

  function gradeTab(box, full) {
    var Api = window.ExamApi, S = window.Staff.h, h = UI.h, t = App.t;
    var st = { qid: "", names: false };
    var head = h("div", { class: "grade-head" });
    var body = h("div", { class: "grade-body" });
    var msg = S.slot();
    box.appendChild(head); box.appendChild(msg); box.appendChild(body);

    function resultText(r) { return r === "pass" || r === "fail" || r === "pending" ? t("exam.res." + r) : ""; }
    function qText(q) { return q.textTh || q.textEn || ""; }
    function answerText(a) {
      if (a === null || a === undefined || String(a).trim() === "") return "";
      return Array.isArray(a) ? a.join(", ") : String(a);
    }

    function load() {
      S.clear(msg);
      body.setAttribute("aria-busy", "true");
      Api.call("gradeList", { examId: full.exam.id, qid: st.qid, showNames: st.names }).then(function (r) {
        body.removeAttribute("aria-busy");
        draw(r);
      }, function (e) { body.removeAttribute("aria-busy"); S.fail(msg, e); });
    }

    function draw(r) {
      S.clear(head); S.clear(body);
      if (!r.questions.length) { body.appendChild(h("p", { class: "staff-empty", text: t("staff.grade.none") })); return; }
      st.qid = r.qid;
      var q = r.questions.filter(function (x) { return x.id === r.qid; })[0];
      var sel = h("select", { id: "grade-q", class: "exam-input" }, r.questions.map(function (x) {
        return h("option", { value: x.id, selected: x.id === r.qid, text: t("staff.grade.option", { n: x.n, type: t("staff.type." + x.type), done: x.done, count: x.count }) });
      }));
      sel.addEventListener("change", function () { st.qid = sel.value; load(); });
      var names = h("label", { class: "choice staff-check" }, [h("input", { type: "checkbox", id: "grade-names", checked: st.names }), h("span", { text: t("staff.grade.names") })]);
      names.querySelector("input").addEventListener("change", function (ev) { st.names = ev.target.checked; load(); });
      head.appendChild(S.field(t("staff.grade.question"), sel));
      head.appendChild(names);

      var card = h("div", { id: "grade-question", class: "grade-question card" }, [
        h("p", { class: "grade-qtext", text: t("staff.grade.qhead", { n: q.n, points: q.points }) + " " + qText(q) }),
        q.guide ? h("p", { class: "hint", text: t("staff.grade.guide", { text: q.guide }) }) : null,
        q.keyShort ? h("p", { class: "hint", text: t("staff.grade.key", { text: q.keyShort }) }) : null
      ]);
      body.appendChild(card);
      body.appendChild(h("p", { id: "grade-progress", class: "grade-progress", text: t("staff.grade.progress", { done: q.done, count: q.count }) }));
      if (!r.items.length) { body.appendChild(h("p", { class: "staff-empty", text: t("staff.grade.noAnswers") })); return; }
      body.appendChild(h("ul", { class: "grade-list" }, r.items.map(function (it) { return item(q, it); })));
    }

    function item(q, it) {
      var who = t("staff.grade.who", { n: it.n });
      if (it.attempt > 1) who += " · " + t("staff.grade.attemptN", { n: it.attempt });
      var ans = answerText(it.answer);
      var li = h("li", { class: "grade-item card", "data-attempt": it.attemptId });
      var res = h("p", { class: "grade-result" });
      var box = S.slot();
      function showResult(x) { S.clear(res); res.textContent = t("staff.grade.total", { total: x.total, max: x.max, result: resultText(x.result) }); }
      li.appendChild(h("p", { class: "grade-who", text: who }));
      if (it.name) li.appendChild(h("p", { class: "staff-sub", text: it.name + (it.org ? " · " + it.org : "") }));
      li.appendChild(h("p", { class: "grade-answer" + (ans ? "" : " hint"), text: ans || t("staff.grade.noAnswer") }));
      if (q.type === "short") li.appendChild(h("p", { class: "hint", text: t("staff.grade.auto", { n: it.auto }) }));
      if (q.type === "written" && !ans) return li;
      var pts = h("input", { type: "number", class: "exam-input grade-points", min: "0", max: String(q.points), step: "0.5", inputmode: "decimal" });
      if (it.manual) pts.value = String(it.manual.points);
      var note = h("input", { type: "text", class: "exam-input grade-note", maxlength: "500" });
      if (it.manual) note.value = it.manual.note || "";
      var save = S.btn(t("staff.grade.save"), null, "btn-primary grade-save");
      var row = h("div", { class: "grade-row" }, [
        S.field(t("staff.grade.points", { max: q.points }), pts),
        S.field(t("staff.grade.note"), note)
      ]);
      var acts = h("div", { class: "staff-row-end" }, [save]);
      if (q.type === "short" && it.manual) {
        var auto = S.btn(t("staff.grade.useAuto"), null, "btn-ghost grade-auto");
        auto.addEventListener("click", function () { send(null, auto); });
        acts.appendChild(auto);
      }
      function send(points, b) {
        S.clear(box); S.busy(b, true);
        Api.call("grade", { attemptId: it.attemptId, qid: q.id, points: points, note: note.value }).then(function (x) {
          S.busy(b, false); showResult(x); load();
        }, function (e) { S.busy(b, false); S.fail(box, e); });
      }
      save.addEventListener("click", function () {
        var v = pts.value.trim();
        if (v === "") { S.fail(box, { code: "bad_points" }); return; }
        send(Number(v), save);
      });
      li.appendChild(row); li.appendChild(acts); li.appendChild(box);
      if (it.total !== null && it.total !== undefined && it.result) showResult(it);
      li.appendChild(res);
      return li;
    }

    load();
  }

  (window.StaffTabs = window.StaffTabs || []).push({ id: "grade", label: "staff.tab.grade", render: gradeTab });
})();
