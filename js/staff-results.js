/* staff-results.js — results tabs of the staff page (loaded before staff.js; tabs are queued in window.StaffTabs).
   Grade tab (#staff/exam/<id>/grade): one question at a time, every submitted answer under a blind label
   "ผู้สอบ n" (names only when ticked), points + note per answer; short answers show the automatic score and can be
   overridden or put back. Report tab (#staff/exam/<id>/report): counts, stats, sections, items (lowest correct rate
   first), people, CSV made here in the browser (UTF-8 + BOM, CRLF, every cell quoted) and a printable result per person.
   Course page part (window.StaffCourseParts): pre/post comparison in percent, gain only for people who took both.
   Texts are Thai only (staff.*). */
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
        var auto = S.btn(t("staff.grade.useAuto"), null, "btn-outline grade-auto");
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

  /* ---------- report tab ---------- */
  var TF = { t: "ถูก", f: "ผิด" };
  function dash(v) { return v === null || v === undefined || v === "" ? "—" : String(v); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function isoDay(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function stamp(ms) { if (!ms) return ""; var d = new Date(Number(ms)); return isoDay(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function resultOf(p) {
    if (!p.attempts) return App.t("staff.rep.notStarted");
    if (p.state !== "submitted") return App.t("staff.rep.inProgress");
    return p.result === "pass" || p.result === "fail" || p.result === "pending" ? App.t("exam.res." + p.result) : "";
  }
  /* one CSV cell: always quoted, quotes doubled; text that a spreadsheet would run as a formula gets a leading ' */
  function cell(v) {
    var s = v === null || v === undefined ? "" : String(v);
    if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""').replace(/\r?\n/g, " ") + '"';
  }
  function csv(rows) { return rows.map(function (r) { return r.map(cell).join(","); }).join("\r\n") + "\r\n"; }
  function download(name, text) {
    var blob = new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name; a.hidden = true;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function fileName(r, extra) {
    var title = String(r.exam.titleTh || r.exam.titleEn || "exam").replace(/[\\\/:*?"<>|\u0000-\u001f]+/g, "-").trim();
    return title + (extra ? "-" + extra : "") + "-" + isoDay(new Date()) + ".csv";
  }
  function optText(q, id) {
    if (q.type === "truefalse") return TF[id] || String(id);
    var o = (q.options || []).filter(function (x) { return x.id === id; })[0];
    return o ? (o.th || o.en || id) : String(id);
  }
  function answerOf(q, a) {
    if (a === null || a === undefined || a === "" || (Array.isArray(a) && !a.length)) return "";
    if (q.type === "choice" || q.type === "truefalse") return optText(q, a);
    if (q.type === "multi") return (Array.isArray(a) ? a : [a]).map(function (id) { return optText(q, id); }).join(", ");
    return String(a);
  }

  function peopleCsv(r) {
    var rows = [["ลำดับ", "ชื่อ–สกุล", "หน่วยงาน", "คะแนน", "คะแนนเต็ม", "ร้อยละ", "ผล", "เริ่มสอบ", "ส่งคำตอบ", "ออกจากหน้าสอบ (ครั้ง)", "จำนวนครั้งที่สอบ"]];
    r.people.forEach(function (p, i) {
      rows.push([i + 1, p.name, p.org, p.total, p.max, p.percent, resultOf(p), stamp(p.startedAt), stamp(p.submittedAt), p.attempts ? p.leaves : "", p.attempts]);
    });
    return csv(rows);
  }
  function itemsCsv(r) {
    var qOf = {};
    r.questions.forEach(function (q) { qOf[q.id] = q; });
    var rows = [["ข้อ", "ประเภท", "โจทย์", "ตอบถูก (%)", "ตอบแล้ว (คน)", "ตัวเลือกผิดที่เลือกมากที่สุด", "จำนวนที่เลือก", "ค่าเฉลี่ยคำตอบ"]];
    r.items.forEach(function (it) {
      var w = it.topWrong;
      rows.push([it.order, App.t("staff.type." + it.type), it.textTh || it.textEn, it.correctRate, it.answered,
        w ? optText(qOf[it.qid], w.optId) : "", w ? w.count : "", it.meanAnswer === undefined ? "" : it.meanAnswer]);
    });
    return csv(rows);
  }

  function printPerson(r, p) {
    var h = UI.h, t = App.t;
    var old = document.getElementById("print-sheet");
    if (old) old.remove();
    var secTitle = {};
    r.sections.forEach(function (s) { secTitle[s.id] = s.titleTh || s.titleEn; });
    var last = null, kids = [];
    r.questions.forEach(function (q) {
      if (q.sectionId !== last) { last = q.sectionId; kids.push(h("h3", { text: secTitle[q.sectionId] || "" })); }
      var got = p.per[q.id];
      var ans = answerOf(q, p.answers[q.id]);
      kids.push(h("div", { class: "print-q" }, [
        h("p", { class: "print-qtext", text: t("staff.rep.printQ", { n: q.n, text: q.textTh || q.textEn, got: got === undefined ? t("staff.rep.waiting") : got, points: q.points }) }),
        h("p", { class: "print-ans", text: ans || t("staff.grade.noAnswer") })
      ]));
    });
    var sheet = h("div", { id: "print-sheet", class: "print-sheet" }, [
      h("h1", { text: r.exam.titleTh || r.exam.titleEn }),
      h("p", { class: "print-who", text: p.name + (p.org ? " · " + p.org : "") }),
      h("p", { text: t("staff.rep.printTotal", { total: p.total, max: p.max, percent: p.percent, result: resultOf(p) }) }),
      h("p", { text: t("staff.rep.printWhen", { when: stamp(p.submittedAt) }) })
    ].concat(kids));
    document.body.appendChild(sheet);
    document.body.classList.add("has-print-sheet");
    window.addEventListener("afterprint", function done() {
      window.removeEventListener("afterprint", done);
      sheet.remove(); document.body.classList.remove("has-print-sheet");
    });
    window.print();
  }

  function reportTab(box, full) {
    var Api = window.ExamApi, S = window.Staff.h, h = UI.h, t = App.t;
    var msg = S.slot(), body = h("div", { class: "report-body", "aria-busy": "true" }, [h("p", { class: "hint", text: t("exam.loading") })]);
    box.appendChild(msg); box.appendChild(body);
    Api.call("report", { examId: full.exam.id }).then(function (r) { body.removeAttribute("aria-busy"); draw(r); },
      function (e) { body.removeAttribute("aria-busy"); S.clear(body); S.fail(msg, e); });

    function stat(label, value) { return h("div", { class: "report-stat" }, [h("span", { class: "report-num", text: dash(value) }), h("span", { class: "staff-sub", text: label })]); }
    function draw(r) {
      S.clear(body);
      var c = r.counts, st = r.stats;
      body.appendChild(h("div", { id: "report-summary", class: "report-stats" }, [
        stat(t("staff.rep.invited"), c.invited), stat(t("staff.rep.started"), c.started), stat(t("staff.rep.submitted"), c.submitted),
        stat(t("staff.rep.pending", { n: c.pending }), c.pending),
        stat(t("staff.rep.mean"), st.mean), stat(t("staff.rep.median"), st.median), stat(t("staff.rep.maxmin"), st.max === null ? null : st.max + " / " + st.min),
        stat(t("staff.rep.passRate"), st.passRate === null ? null : st.passRate + "%")
      ]));
      if (c.pending) body.appendChild(h("p", { class: "hint", text: t("staff.rep.pendingNote") }));
      var dlP = S.btn(t("staff.rep.csvPeople"), { id: "report-csv-people" }, "btn-outline");
      var dlI = S.btn(t("staff.rep.csvItems"), { id: "report-csv-items" }, "btn-outline");
      dlP.addEventListener("click", function () { download(fileName(r), peopleCsv(r)); });
      dlI.addEventListener("click", function () { download(fileName(r, "รายข้อ"), itemsCsv(r)); });
      body.appendChild(h("div", { class: "staff-row-end report-actions" }, [dlP, dlI]));

      body.appendChild(h("h3", { text: t("staff.rep.sections") }));
      body.appendChild(h("div", { id: "report-sections" }, [S.table([t("staff.rep.section"), t("staff.rep.mean"), t("staff.rep.full")],
        r.sections.map(function (s) { return [s.titleTh || s.titleEn, dash(s.mean), s.max]; }))]));

      var qOf = {};
      r.questions.forEach(function (q) { qOf[q.id] = q; });
      var items = r.items.slice().sort(function (a, b) {
        var x = a.correctRate === null ? 1e9 : a.correctRate, y = b.correctRate === null ? 1e9 : b.correctRate;
        return x - y || a.order - b.order;
      });
      body.appendChild(h("h3", { text: t("staff.rep.items") }));
      body.appendChild(h("p", { class: "hint", text: t("staff.rep.itemsHint") }));
      body.appendChild(h("div", { id: "report-items", class: "report-items" }, [S.table(
        [t("staff.rep.q"), t("staff.rep.type"), t("staff.rep.text"), t("staff.rep.right"), t("staff.rep.topWrong")],
        items.map(function (it) {
          var w = it.topWrong;
          return [it.order, t("staff.type." + it.type), it.textTh || it.textEn,
            h("span", { class: "report-rate", text: it.correctRate === null ? "—" : it.correctRate + "%" }),
            w ? t("staff.rep.wrongPick", { text: optText(qOf[it.qid], w.optId), n: w.count }) : (it.meanAnswer !== undefined ? t("staff.rep.meanAnswer", { n: it.meanAnswer }) : "—")];
        }))]));

      body.appendChild(h("h3", { text: t("staff.rep.people") }));
      body.appendChild(h("div", { id: "report-people", class: "report-people" }, [S.table(
        [t("staff.rep.no"), t("staff.rep.name"), t("staff.rep.org"), t("staff.rep.score"), t("staff.rep.result"), t("staff.rep.sent"), t("staff.rep.leaves"), ""],
        r.people.map(function (p, i) {
          var pr = null;
          if (p.state === "submitted") {
            pr = S.btn(t("staff.rep.print"), { "aria-label": t("staff.rep.printFor", { name: p.name }) }, "btn-outline btn-sm report-print");
            pr.addEventListener("click", function () { printPerson(r, p); });
          }
          return [i + 1, p.name, p.org, p.total === "" ? "—" : p.total + "/" + p.max + (p.percent === "" ? "" : " (" + p.percent + "%)"),
            resultOf(p), stamp(p.submittedAt) || "—", p.attempts ? p.leaves : "—", pr || ""];
        }))]));
    }
  }


  /* Course page: pre/post comparison (shown once the course has a post-test). */
  function prePostPart(box, course) {
    if (!course.exams.some(function (e) { return e.kind === "post"; })) return;
    var Api = window.ExamApi, S = window.Staff.h, h = UI.h, t = App.t;
    var msg = S.slot(), body = h("div", { id: "prepost", "aria-busy": "true" }, [h("p", { class: "hint", text: t("exam.loading") })]);
    box.appendChild(h("h3", { text: t("staff.pp.title") }));
    box.appendChild(msg); box.appendChild(body);
    Api.call("courseReport", { courseId: course.id }).then(function (r) {
      body.removeAttribute("aria-busy"); S.clear(body);
      var pct = function (v) { return v === null ? "—" : v + "%"; };
      body.appendChild(h("p", { id: "prepost-summary", class: "exam-meta", text: !r.pre ? t("staff.pp.noPre")
        : r.both ? t("staff.pp.summary", { n: r.both, gain: (r.meanGainPct > 0 ? "+" : "") + r.meanGainPct }) : t("staff.pp.none") }));
      var cols = [t("staff.rep.name"), t("staff.rep.org")];
      if (r.pre) cols.push(t("staff.pp.pre"));
      cols.push(t("staff.pp.post"));
      if (r.pre) cols.push(t("staff.pp.gain"));
      cols.push(t("staff.pp.result"));
      body.appendChild(h("div", { class: "report-people" }, [S.table(cols, r.people.map(function (p) {
        var row = [p.name, p.org];
        if (r.pre) row.push(pct(p.prePct));
        row.push(pct(p.postPct));
        if (r.pre) row.push(p.gainPct === null ? "—" : (p.gainPct > 0 ? "+" : "") + p.gainPct);
        row.push(p.postResult === "pass" || p.postResult === "fail" ? t("exam.res." + p.postResult) : "—");
        return row;
      }))]));
      body.appendChild(h("p", { class: "hint", text: t("staff.pp.hint") }));
    }, function (e) { body.removeAttribute("aria-busy"); S.clear(body); S.fail(msg, e); });
  }

  (window.StaffCourseParts = window.StaffCourseParts || []).push(prePostPart);
  (window.StaffTabs = window.StaffTabs || []).push({ id: "grade", label: "staff.tab.grade", render: gradeTab });
  window.StaffTabs.push({ id: "report", label: "staff.tab.report", render: reportTab });
})();
