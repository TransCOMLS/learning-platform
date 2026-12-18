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
      /* owner 2026-12-11: answers already marked fold into their own list (one line each, open to view or change) so the
         ones still to mark stay together on top */
      var todo = r.items.filter(function (it) { return !it.manual; }), marked = r.items.filter(function (it) { return it.manual; });
      body.appendChild(h("ul", { id: "grade-todo", class: "grade-list" }, todo.length ? todo.map(function (it) { return item(q, it); })
        : [h("li", { class: "staff-empty", text: t("staff.grade.allDone") })]));
      if (marked.length) body.appendChild(h("section", { id: "grade-done", class: "grade-done" }, [
        h("h3", { class: "grade-done-title", text: t("staff.grade.doneHead", { n: marked.length }) }),
        h("p", { class: "hint", text: t("staff.grade.doneHint") }),
        h("ul", { class: "grade-list" }, marked.map(function (it) { return h("li", null, [item(q, it, true)]); }))]));
    }

    function item(q, it, folded) {
      var who = t("staff.grade.who", { n: it.n });
      if (it.attempt > 1) who += " · " + t("staff.grade.attemptN", { n: it.attempt });
      var ans = answerText(it.answer);
      var li = h(folded ? "details" : "li", { class: "grade-item card" + (folded ? " grade-item-done" : ""), "data-attempt": it.attemptId });
      if (folded) {
        li.appendChild(h("summary", { class: "grade-sum" }, [h("span", { class: "grade-who", text: who + (it.name ? " · " + it.name : "") }),
          h("span", { class: "grade-given", text: t("staff.grade.given", { points: it.manual.points, max: q.points }) })]));
      }
      var res = h("p", { class: "grade-result" });
      var box = S.slot();
      function showResult(x) { S.clear(res); res.textContent = t("staff.grade.total", { total: x.total, max: x.max, result: resultText(x.result) }); }
      if (!folded) li.appendChild(h("p", { class: "grade-who", text: who }));
      if (it.name && !folded) li.appendChild(h("p", { class: "staff-sub", text: it.name + (it.org ? " · " + it.org : "") }));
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
  /* a name in the page language, the other language as the fallback */
  function loc(o, base) {
    var th = String((o && o[base + "Th"]) || "").trim(), en = String((o && o[base + "En"]) || "").trim();
    return App.lang && App.lang() === "en" ? (en || th) : (th || en);
  }
  function dash(v) { return v === null || v === undefined || v === "" ? "—" : String(v); }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function isoDay(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function stamp(ms) { if (!ms) return ""; var d = new Date(Number(ms)); return isoDay(d) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  /* parts with their own pass mark (owner 2026-12-12), in paper order: [{id, name, rule}] */
  function ruledParts(r) {
    var secs = r.exam && r.exam.passRule && r.exam.passRule.sections;
    if (!secs || typeof secs !== "object") return [];
    return r.sections.filter(function (s) { return secs[s.id]; }).map(function (s, i) {
      return { id: s.id, name: loc(s, "title") || App.t("staff.secN", { n: i + 1 }), rule: secs[s.id] };
    });
  }
  function partRes(o) { return App.t("exam.res." + (o.ok === null || o.ok === undefined ? "pending" : o.ok ? "pass" : "fail")); }
  function partsLine(r, p) {
    return ruledParts(r).filter(function (x) { return p.sections && p.sections[x.id]; })
      .map(function (x) { return App.t("staff.rep.partLine", { part: x.name, result: partRes(p.sections[x.id]) }); }).join(" · ");
  }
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
    var parts = ruledParts(r), t = App.t;
    var head = ["ลำดับ", "ชื่อ–สกุล", "หน่วยงาน", "คะแนน", "คะแนนเต็ม", "ร้อยละ", "ผล", "เริ่มสอบ", "ส่งคำตอบ", "ออกจากหน้าสอบ (ครั้ง)", "จำนวนครั้งที่สอบ"];
    parts.forEach(function (x) { head.push(t("staff.rep.csvScore", { part: x.name }), t("staff.rep.csvFull", { part: x.name }), t("staff.rep.csvResult", { part: x.name })); });
    var rows = [head];
    r.people.forEach(function (p, i) {
      var row = [i + 1, p.name, p.org, p.total, p.max, p.percent, resultOf(p), stamp(p.startedAt), stamp(p.submittedAt), p.attempts ? p.leaves : "", p.attempts];
      parts.forEach(function (x) { var o = p.sections && p.sections[x.id]; row.push(o ? o.total : "", o ? o.full : "", o ? partRes(o) : ""); });
      rows.push(row);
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

  /* one person's numbers, from the report: % of each part, the group's mean of the same, pass lines, right share by type */
  function scoredPeople(r) { return r.people.filter(function (p) { return p.state === "submitted" && p.result !== "pending" && p.percent !== ""; }); }
  function partPct(r, p, secId) {
    var got = 0, max = 0;
    r.questions.forEach(function (q) { if (q.sectionId === secId) { max += Number(q.points) || 0; got += Number(p.per[q.id]) || 0; } });
    return max > 0 ? Math.round(got * 1000 / max) / 10 : null;
  }
  function passPct(rule, max, n) {
    if (!rule || !rule.type || rule.type === "none") return null;
    var v = Number(rule.value) || 0;
    var x = rule.type === "percent" ? v : rule.type === "score" ? (max > 0 ? v * 100 / max : null) : (n > 0 ? v * 100 / n : null);
    return x === null ? null : Math.min(100, Math.round(x * 10) / 10);
  }
  function personData(r, p) {
    var t = App.t, group = scoredPeople(r), mine = p.percent === "" ? null : Number(p.percent), C = window.Charts;
    var pcts = group.map(function (x) { return Number(x.percent); }), cohort = null;
    if (group.length >= 2 && mine !== null && p.result !== "pending")
      cohort = { n: group.length, meanPct: Math.round(pcts.reduce(function (a, b) { return a + b; }, 0) * 10 / pcts.length) / 10,
        medianPct: Math.round(C.median(pcts) * 10) / 10, percentile: C.percentile(pcts, mine) };
    var secRules = (r.exam.passRule && r.exam.passRule.sections) || {};
    var parts = r.sections.map(function (s, i) {
      var qs = r.questions.filter(function (q) { return q.sectionId === s.id; });
      var max = qs.reduce(function (a, q) { return a + (Number(q.points) || 0); }, 0);
      var gm = group.map(function (x) { return partPct(r, x, s.id); }).filter(function (v) { return v !== null; });
      return { name: loc(s, "title") || t("staff.secN", { n: i + 1 }), pct: partPct(r, p, s.id), max: max,
        meanPct: cohort && gm.length ? Math.round(gm.reduce(function (a, b) { return a + b; }, 0) * 10 / gm.length) / 10 : undefined,
        pass: passPct(secRules[s.id], max, qs.length) };
    }).filter(function (x) { return x.max > 0; });
    var types = {};
    r.questions.forEach(function (q) {
      var got = p.per[q.id];
      if (got === undefined || !(Number(q.points) > 0)) return;
      var x = types[q.type] || (types[q.type] = { type: q.type, right: 0, n: 0 });
      x.n++; if (Number(got) >= Number(q.points) - 1e-9) x.right++;
    });
    var mins = p.startedAt && p.submittedAt ? Math.max(0, Math.round((Number(p.submittedAt) - Number(p.startedAt)) / 60000)) : null;
    return { total: p.total, max: p.max, percent: mine, result: resultOf(p), resultKind: p.result, cohort: cohort,
      cohortNote: cohort ? "" : t("stats.noCohort"), parts: parts, passPct: passPct(r.exam.passRule, p.max, r.questions.length),
      types: Object.keys(types).map(function (k) { return types[k]; }), when: stamp(p.submittedAt), minutes: mins, leaves: p.leaves };
  }
  /* staff print (owner 2026-12-18): statistics for one person, no question list */
  function printPerson(r, p) {
    var h = UI.h;
    var sheet = h("div", { id: "print-sheet", class: "print-sheet" }, [
      h("h1", { text: loc(r.exam, "title") }),
      h("p", { class: "print-who", text: p.name + (p.org ? " · " + p.org : "") }),
      window.Charts.person(personData(r, p))
    ]);
    printSheet(sheet);
  }
  function printSheet(sheet) {
    var old = document.getElementById("print-sheet");
    if (old) old.remove();
    document.body.appendChild(sheet);
    document.body.classList.add("has-print-sheet");
    window.addEventListener("afterprint", function done() {
      window.removeEventListener("afterprint", done);
      sheet.remove(); document.body.classList.remove("has-print-sheet");
    });
    window.print();
  }

  /* Histogram of percents in 10 % bins: 0–9, 10–19 … 80–89, 90–100 (100 goes in the last). Blank values are left out. */
  function bins(list) {
    var out = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    list.forEach(function (v) {
      if (v === "" || v === null || v === undefined || !isFinite(Number(v))) return;
      out[Math.max(0, Math.min(9, Math.floor(Number(v) / 10)))]++;
    });
    return out;
  }

  /* Live tab (#staff/exam/<id>/live): who is taking the exam now, answered count, time left, leaves.
     Refreshes every 15 s while the page is visible; stops while hidden or once the tab is left. */
  var R = window.StaffResults = Object.assign({ liveMs: 15000 }, window.StaffResults || {}, { bins: bins, printSheet: printSheet, personData: personData, _liveCalls: 0 });

  /* roadmap item 10: tiles (to watch / taking / submitted / not started), search + filter chips, one card per person with a
     48 px ring of answered questions. "To watch" = taking the exam and left the exam page WATCH_LEAVES times or more.
     Uses only what `live` already returns (no Code.gs change). */
  var WATCH_LEAVES = 2, LOW_MS = 5 * 60000;
  function liveTab(box, full) {
    var Api = window.ExamApi, S = window.Staff.h, h = UI.h, t = App.t;
    var msg = S.slot(), counts = h("p", { id: "live-counts", class: "exam-meta" }), list = h("div", { id: "live-list", "aria-live": "polite" });
    var when = h("span", { id: "live-when" }), timer = null, busy = false, last = null, filter = "all";
    var again = S.btn(t("staff.live.refresh"), { id: "live-refresh" }, "btn-outline btn-sm");
    again.addEventListener("click", function () { load(); });
    var tiles = h("div", { class: "dash-stats live-stats" });
    var search = h("input", { id: "live-search", class: "exam-input", type: "search", autocomplete: "off", placeholder: t("staff.live.searchHint") });
    var searchLab = h("label", { for: "live-search", class: "sr-only", text: t("staff.live.search") });
    var filterBar = h("div", { id: "live-filter", class: "staff-filter", role: "group", "aria-label": t("staff.cand.filterLabel") });
    var noMatch = h("p", { id: "live-nomatch", class: "muted", hidden: true, text: t("staff.cand.nomatch") });
    box.appendChild(h("div", { class: "live-upd" }, [h("span", { class: "live-dot", "aria-hidden": "true" }), when, h("span", { class: "hint", text: t("staff.live.hint") }), again]));
    box.appendChild(msg); box.appendChild(tiles); box.appendChild(counts);
    box.appendChild(h("div", { class: "staff-cand-tools live-tools" }, [h("div", { class: "staff-field" }, [searchLab, search]), filterBar]));
    box.appendChild(list); box.appendChild(noMatch);
    list.appendChild(h("p", { class: "hint", text: t("exam.loading") }));
    search.addEventListener("input", applyFilter);

    function stop() { if (timer) { clearTimeout(timer); timer = null; } }
    function plan() { stop(); if (!document.hidden && box.isConnected) timer = setTimeout(load, R.liveMs); }
    function onVis() {
      if (!box.isConnected) { document.removeEventListener("visibilitychange", onVis); stop(); return; }
      if (document.hidden) stop(); else load();
    }
    document.addEventListener("visibilitychange", onVis);

    function load() {
      stop();
      if (!box.isConnected) { document.removeEventListener("visibilitychange", onVis); return; }
      if (busy) return;
      busy = true; R._liveCalls++;
      Api.call("live", { examId: full.exam.id }).then(function (r) { busy = false; S.clear(msg); draw(r); plan(); },
        function (e) { busy = false; S.fail(msg, e); plan(); });
    }
    function kind(p) {
      if (p.state === "in_progress") return (p.leaves || 0) >= WATCH_LEAVES ? "watch" : "doing";
      return p.state === "submitted" ? "done" : "none";
    }
    var FILTERS = {
      all: function () { return true; },
      watch: function (p) { return kind(p) === "watch"; },
      doing: function (p) { return p.state === "in_progress"; },
      none: function (p) { return kind(p) === "none"; },
      done: function (p) { return kind(p) === "done"; }
    };
    function drawFilters(people) {
      S.clear(filterBar);
      Object.keys(FILTERS).forEach(function (k) {
        var n = people.filter(FILTERS[k]).length;
        if (k === "watch" && !n && filter !== "watch") return;
        filterBar.appendChild(h("button", { type: "button", class: "staff-filter-chip", "data-filter": k, "aria-pressed": filter === k ? "true" : "false",
          text: t("staff.live.f." + k, { n: n }), onclick: function () { filter = k; drawFilters(people); applyFilter(); } }));
      });
    }
    function applyFilter() {
      if (!last) return;
      var q = search.value.trim().toLowerCase(), shown = 0;
      last.forEach(function (p) {
        var li = list.querySelector('[data-cand="' + p.candidateId + '"]');
        if (!li) return;
        var ok = FILTERS[filter](p) && (!q || [p.name, p.org].some(function (v) { return String(v || "").toLowerCase().indexOf(q) >= 0; }));
        li.hidden = !ok; if (ok) shown++;
      });
      noMatch.hidden = !last.length || shown > 0;
    }
    function tile(id, n, label, cls) {
      return h("div", { class: "dash-stat live-stat " + cls }, [h("span", { class: "dash-stat-n", id: "live-n-" + id, text: String(n) }), h("span", { class: "dash-stat-label", text: t(label) })]);
    }
    function stateText(k) { return t(k === "doing" || k === "watch" ? "staff.live.doing" : k === "done" ? "staff.live.done" : "staff.live.notStarted"); }
    function draw(r) {
      var c = r.counts, people = r.people.slice();
      var by = { watch: 0, doing: 0, none: 0, done: 0 };
      people.forEach(function (p) { by[kind(p)]++; });
      S.clear(tiles);
      [tile("watch", by.watch, "staff.live.watch", "is-watch"), tile("doing", c.inProgress, "staff.live.doing", "is-doing"),
        tile("done", c.submitted, "staff.live.done", "is-done"), tile("none", c.notStarted, "staff.live.notStarted", "is-none")].forEach(function (x) { tiles.appendChild(x); });
      counts.textContent = t("staff.live.counts", { doing: c.inProgress, done: c.submitted, none: c.notStarted, all: c.invited });
      when.textContent = t("staff.live.at", { time: new Date().toLocaleTimeString(App.locale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" }) });
      S.clear(list);
      last = people;
      drawFilters(people);
      if (!people.length) { list.appendChild(h("p", { class: "staff-empty", text: t("staff.live.none") })); noMatch.hidden = true; return; }
      var order = { watch: 0, doing: 1, none: 2, done: 3 };
      people.sort(function (a, b) { return order[kind(a)] - order[kind(b)] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
      list.appendChild(h("ul", { class: "live-list" }, people.map(function (p) {
        var k = kind(p), pct = p.total ? Math.round(p.answered * 100 / p.total) : 0;
        var bits = [t("staff.live.answered", { n: p.answered, total: p.total })];
        if (p.state === "in_progress" && p.remainingMs !== null) bits.push(t("staff.live.left", { min: Math.ceil(p.remainingMs / 60000) }));
        var flags = [];
        if (k === "done") flags.push(h("span", { class: "chip staff-chip-open", text: stateText(k) }));
        if (p.leaves) flags.push(h("span", { class: "chip " + (k === "watch" ? "live-chip-err" : "live-chip-warn"), text: t("staff.live.leaves", { n: p.leaves }) }));
        if (p.state === "in_progress" && p.remainingMs !== null && p.remainingMs <= LOW_MS && p.answered < p.total)
          flags.push(h("span", { class: "chip live-chip-warn", text: t("staff.live.low", { n: p.total - p.answered }) }));
        return h("li", { class: "live-row card is-" + k + " live-" + (p.state || "none"), "data-cand": p.candidateId }, [
          h("div", { class: "live-ring", style: "--p:" + pct, role: "img", "aria-label": t("staff.live.ring", { n: p.answered, total: p.total }) }, [h("b", { text: String(p.answered) })]),
          h("div", { class: "live-body" }, [
            h("div", { class: "live-top" }, [h("strong", { class: "live-name", title: p.name, text: p.name }),
              k === "done" ? null : h("span", { class: "chip" + (k === "none" ? " live-chip-mute" : ""), text: stateText(k) })]),
            p.org ? h("span", { class: "live-org", title: p.org, text: p.org }) : null,
            h("span", { class: "live-meta", text: bits.join(" · ") })
          ]),
          flags.length ? h("div", { class: "live-flags" }, flags) : null
        ]);
      })));
      applyFilter();
    }
    load();
  }

  function reportTab(box, full) {
    var Api = window.ExamApi, S = window.Staff.h, h = UI.h, t = App.t;
    var msg = S.slot(), body = h("div", { class: "report-body", "aria-busy": "true" }, [h("p", { class: "hint", text: t("exam.loading") })]);
    box.appendChild(msg); box.appendChild(body);
    App.busy.wrap(Api.call("report", { examId: full.exam.id }), { inline: function () { return true; } }).then(function (r) { body.removeAttribute("aria-busy"); draw(r); },
      function (e) { body.removeAttribute("aria-busy"); S.clear(body); S.fail(msg, e); });

    function histogram(r) {
      var scored = scoredPeople(r), st = r.stats;
      var b = bins(scored.map(function (p) { return p.percent; }));
      var marks = [];
      var pcts = scored.map(function (p) { return Number(p.percent); });
      if (pcts.length) {
        marks.push({ at: pcts.reduce(function (a, x) { return a + x; }, 0) / pcts.length, label: t("staff.rep.markMean", { n: Math.round(pcts.reduce(function (a, x) { return a + x; }, 0) * 10 / pcts.length) / 10 }), kind: "mean" });
        var md = window.Charts.median(pcts);
        marks.push({ at: md, label: t("staff.rep.markMedian", { n: Math.round(md * 10) / 10 }), kind: "median" });
      }
      var pp = passPct(r.exam.passRule, scored.length ? Number(scored[0].max) : 0, r.questions.length);
      if (pp !== null) marks.push({ at: pp, label: t("staff.rep.markPass", { n: pp }), kind: "pass" });
      var labels = b.map(function (n, i) { return i * 10 + "–" + (i === 9 ? 100 : i * 10 + 9); });
      return h("div", { id: "report-hist", class: "report-hist" }, [
        h("h3", { text: t("staff.rep.hist") }),
        window.Charts.histogram({ counts: b, labels: labels, marks: marks, label: t("staff.rep.hist"), unit: function (n) { return t("staff.rep.people_n", { n: n }); } }),
        h("details", { class: "chart-data" }, [h("summary", { text: t("staff.rep.showNumbers") }),
          h("ul", { class: "hist-list" }, b.map(function (n, i) {
            return h("li", { class: "hist-row" }, [
              h("span", { class: "hist-label", text: labels[i] }),
              h("span", { class: "hist-count", text: t("staff.rep.people_n", { n: n }) })
            ]);
          }))]),
        h("p", { class: "hint", text: t("staff.rep.histHint") + (r.counts.pending ? " " + t("staff.rep.histPending", { n: r.counts.pending }) : "") })
      ]);
    }
    function fold(id, title, n, kids) {
      return h("details", { id: id + "-fold", class: "report-fold" }, [h("summary", {}, [h("span", { class: "report-fold-title", text: title }),
        h("span", { class: "chip", text: String(n) })])].concat(kids));
    }
    function stat(label, value) { return h("div", { class: "report-stat" }, [h("span", { class: "report-num", text: dash(value) }), h("span", { class: "staff-sub", text: label })]); }
    function draw(r) {
      S.clear(body);
      var c = r.counts, st = r.stats;
      if (window.StaffCerts) window.StaffCerts.announce(body, r, full.exam.id, full.exam.courseId);
      body.appendChild(h("div", { id: "report-summary", class: "report-stats" }, [
        stat(t("staff.rep.invited"), c.invited), stat(t("staff.rep.started"), c.started), stat(t("staff.rep.submitted"), c.submitted),
        stat(t("staff.rep.pending", { n: c.pending }), c.pending),
        stat(t("staff.rep.mean"), st.mean), stat(t("staff.rep.median"), st.median), stat(t("staff.rep.maxmin"), st.max === null ? null : st.max + " / " + st.min),
        stat(t("staff.rep.passRate"), st.passRate === null ? null : st.passRate + "%")
      ]));
      if (c.pending) body.appendChild(h("p", { class: "hint", text: t("staff.rep.pendingNote") }));
      var scored = scoredPeople(r), np = scored.filter(function (p) { return p.result === "pass"; }).length, nf = scored.filter(function (p) { return p.result === "fail"; }).length;
      var charts = [histogram(r)];
      if (np + nf) charts.push(h("div", { id: "report-donut", class: "report-donut" }, [h("h3", { text: t("staff.rep.passRate") }),
        window.Charts.donut({ parts: [{ label: t("exam.res.pass"), value: np, kind: "pass" }, { label: t("exam.res.fail"), value: nf, kind: "fail" }]
          .concat(c.pending ? [{ label: t("staff.rep.waiting"), value: c.pending, kind: "wait" }] : []),
          center: st.passRate === null ? "—" : st.passRate + "%", sub: t("staff.rep.passRate"), label: t("staff.rep.passRate") })]));
      body.appendChild(h("div", { class: "report-charts" }, charts));
      var dlP = S.btn(t("staff.rep.csvPeople"), { id: "report-csv-people" }, "btn-outline");
      var dlI = S.btn(t("staff.rep.csvItems"), { id: "report-csv-items" }, "btn-outline");
      dlP.addEventListener("click", function () { download(fileName(r), peopleCsv(r)); });
      dlI.addEventListener("click", function () { download(fileName(r, "รายข้อ"), itemsCsv(r)); });
      body.appendChild(h("div", { class: "staff-row-end report-actions" }, [dlP, dlI]));

      body.appendChild(h("h3", { text: t("staff.rep.sections") }));
      var parts = ruledParts(r), ruleOf = {};
      parts.forEach(function (x) { ruleOf[x.id] = x.rule; });
      var secHead = [t("staff.rep.section"), t("staff.rep.mean"), t("staff.rep.full")];
      if (parts.length) secHead.push(t("staff.rep.rule"), t("staff.rep.passedN"));
      body.appendChild(h("div", { id: "report-sections" }, [S.table(secHead,
        r.sections.map(function (s) {
          var row = [loc(s, "title"), dash(s.mean), s.max];
          if (parts.length) {
            var ru = ruleOf[s.id];
            row.push(ru ? t("staff.rep.ruleText." + ru.type, { value: ru.value }) : "—",
              ru ? r.people.filter(function (p) { return p.sections && p.sections[s.id] && p.sections[s.id].ok === true; }).length : "—");
          }
          return row;
        }))]));

      var qOf = {};
      r.questions.forEach(function (q) { qOf[q.id] = q; });
      var items = r.items.slice().sort(function (a, b) {
        var x = a.correctRate === null ? 1e9 : a.correctRate, y = b.correctRate === null ? 1e9 : b.correctRate;
        return x - y || a.order - b.order;
      });
      if (r.sections.length > 1 && scored.length) body.appendChild(h("div", { id: "report-parts-chart" }, [window.Charts.compare({
        rows: r.sections.map(function (s, i) {
          var pts = scored.map(function (p) { return partPct(r, p, s.id); }).filter(function (v) { return v !== null; });
          var qs = r.questions.filter(function (q) { return q.sectionId === s.id; });
          var max = qs.reduce(function (a, q) { return a + (Number(q.points) || 0); }, 0);
          return { label: loc(s, "title") || t("staff.secN", { n: i + 1 }), value: pts.length ? Math.round(pts.reduce(function (a, b) { return a + b; }, 0) * 10 / pts.length) / 10 : 0,
            ref: null, pass: passPct(ruleOf[s.id], max, qs.length) };
        }), valueLabel: t("staff.rep.meanPct"), passLabel: t("stats.passLine"), label: t("staff.rep.sections") })]));
      var stripItems = r.items.filter(function (it) { return it.correctRate !== null; }).map(function (it) {
        return { n: it.order, rate: it.correctRate, text: t("staff.rep.q") + " " + it.order + ": " + it.correctRate + "% · " + (it.textTh || it.textEn || "") };
      });
      if (stripItems.length) body.appendChild(h("div", { id: "report-strip" }, [h("h3", { text: t("staff.rep.difficulty") }),
        window.Charts.strip({ items: stripItems, label: t("staff.rep.difficulty"), bands: [{ to: 50, label: t("staff.rep.hard"), kind: "hard" },
          { to: 80, label: t("staff.rep.medium"), kind: "medium" }, { to: 100, label: t("staff.rep.easy"), kind: "easy" }] })]));
      var itemTable = h("div", { id: "report-items", class: "report-items" }, [S.table(
        [t("staff.rep.q"), t("staff.rep.type"), t("staff.rep.text"), t("staff.rep.right"), t("staff.rep.topWrong")],
        items.map(function (it) {
          var w = it.topWrong;
          return [it.order, t("staff.type." + it.type), it.textTh || it.textEn,
            h("span", { class: "report-rate-cell" }, [h("span", { class: "report-rate", text: it.correctRate === null ? "—" : it.correctRate + "%" }),
              h("span", { class: "report-bar", "aria-hidden": "true" }, [h("span", { style: "width:" + (it.correctRate || 0) + "%" })])]),
            w ? t("staff.rep.wrongPick", { text: optText(qOf[it.qid], w.optId), n: w.count }) : (it.meanAnswer !== undefined ? t("staff.rep.meanAnswer", { n: it.meanAnswer }) : "—")];
        }))]);
      var hardOnly = h("input", { type: "checkbox", id: "report-items-hard" });
      hardOnly.addEventListener("change", function () {
        Array.prototype.forEach.call(itemTable.querySelectorAll("tbody tr"), function (tr, i) {
          var v = items[i].correctRate; tr.hidden = hardOnly.checked && !(v !== null && v < 50);
        });
      });
      body.appendChild(fold("report-items", t("staff.rep.items"), items.length, [h("p", { class: "hint", text: t("staff.rep.itemsHint") }),
        h("label", { class: "check-line" }, [hardOnly, h("span", { text: t("staff.rep.hardOnly") })]), itemTable]));

      var peopleTable = h("div", { id: "report-people", class: "report-people" }, [S.table(
        [t("staff.rep.no"), t("staff.rep.name"), t("staff.rep.org"), t("staff.rep.score"), t("staff.rep.result"), t("staff.rep.sent"), t("staff.rep.leaves"), ""],
        r.people.map(function (p, i) {
          var pr = null;
          if (p.state === "submitted") {
            pr = S.btn(t("staff.rep.print"), { "aria-label": t("staff.rep.printFor", { name: p.name }) }, "btn-outline btn-sm report-print");
            pr.addEventListener("click", function () { printPerson(r, p); });
          }
          return [i + 1, p.name, p.org, p.total === "" ? "—" : p.total + "/" + p.max + (p.percent === "" ? "" : " (" + p.percent + "%)"),
            parts.length && p.sections ? h("span", { class: "report-result" }, [h("span", { text: resultOf(p) }), h("span", { class: "hint report-parts", text: partsLine(r, p) })]) : resultOf(p),
            stamp(p.submittedAt) || "—", p.attempts ? p.leaves : "—", pr || ""];
        }))]);
      var find = h("input", { type: "search", id: "report-people-search", "aria-label": t("staff.rep.searchPeople"), placeholder: t("staff.rep.searchPeople") });
      find.addEventListener("input", function () {
        var q = find.value.trim().toLowerCase();
        Array.prototype.forEach.call(peopleTable.querySelectorAll("tbody tr"), function (tr, i) {
          var p = r.people[i]; tr.hidden = !!q && (String(p.name) + " " + String(p.org || "")).toLowerCase().indexOf(q) < 0;
        });
      });
      body.appendChild(fold("report-people", t("staff.rep.people"), r.people.length, [find, peopleTable]));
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
  (window.StaffTabs = window.StaffTabs || []).push({ id: "live", label: "staff.tab.live", render: liveTab });
  window.StaffTabs.push({ id: "grade", label: "staff.tab.grade", render: gradeTab });
  window.StaffTabs.push({ id: "report", label: "staff.tab.report", render: reportTab });
})();
