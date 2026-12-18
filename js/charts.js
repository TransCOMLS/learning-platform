/* TransCOM charts (owner 2026-12-18): small SVG charts for exam reports and printed results.
   The look follows Apache ECharts' clean defaults (light split lines, rounded bars, dashed mark lines with a label, a legend,
   hover highlight) but this is our own code: no library, colours from the site tokens (both themes; print uses fixed ones).
   Every chart is an <svg role="img"> with an aria-label summary; each bar / dot also carries a <title> for the hover tip.
   window.Charts = { histogram, donut, compare, strip } — each returns an element. */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  function s(tag, attrs, kids) {
    var el = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (k) { if (k) el.appendChild(typeof k === "string" ? document.createTextNode(k) : k); });
    return el;
  }
  function tip(text) { return s("title", {}, [String(text)]); }
  var gid = 0;
  function svg(w, hgt, label, cls) {
    return s("svg", { viewBox: "0 0 " + w + " " + hgt, class: "chart " + (cls || ""), role: "img", "aria-label": label, preserveAspectRatio: "xMidYMid meet" });
  }
  /* a gradient (token colours via .chart-g1 / .chart-g2 stops) for bars and the gauge; returns "url(#id)" */
  function grad(el, vertical) {
    var id = "cg" + (++gid);
    el.appendChild(s("defs", {}, [s("linearGradient", { id: id, x1: 0, y1: vertical ? 1 : 0, x2: vertical ? 0 : 1, y2: 0 }, [
      s("stop", { offset: "0", class: "chart-g1" }), s("stop", { offset: "1", class: "chart-g2" })])]));
    return "fill:url(#" + id + ")";
  }
  function nice(max) { /* a round top for the y axis and its step: 1, 2, 5 × 10ⁿ */
    if (!(max > 0)) return { top: 1, step: 1 };
    var raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    var step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
    step = Math.max(1, step);
    return { top: Math.ceil(max / step) * step, step: step };
  }
  function legend(items) {
    return items.length ? h("ul", { class: "chart-legend" }, items.map(function (it) {
      return h("li", {}, [h("span", { class: "chart-key " + it.cls, "aria-hidden": "true" }), h("span", { text: it.label })]);
    })) : null;
  }
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") el.textContent = attrs[k]; else if (attrs[k] !== null && attrs[k] !== undefined) el.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (k) { if (k) el.appendChild(k); });
    return el;
  }
  function wrap(cls, svgEl, extra) { return h("figure", { class: "chart-box " + (cls || "") }, [svgEl].concat(extra || [])); }

  /* histogram({counts, labels, marks:[{at 0–100, label, kind: mean|median|pass|me}], label, unit(n)→text})
     Bars over 0–100; mark lines sit at their percent on the same axis. */
  function histogram(o) {
    var W = 640, H = 284, L = 40, R = 12, T = 60, B = 34, n = o.counts.length;
    var pw = W - L - R, ph = H - T - B, bw = pw / n, ax = nice(Math.max.apply(null, o.counts));
    var el = svg(W, H, o.label, "chart-hist"), fillH = grad(el, true);
    for (var v = 0; v <= ax.top; v += ax.step) {
      var y = T + ph - v * ph / ax.top;
      el.appendChild(s("line", { x1: L, x2: W - R, y1: y, y2: y, class: "chart-split" }));
      el.appendChild(s("text", { x: L - 6, y: y + 4, class: "chart-axis", "text-anchor": "end" }, [String(v)]));
    }
    o.counts.forEach(function (c, i) {
      var bh = c * ph / ax.top, x = L + i * bw + bw * 0.14, y = T + ph - bh;
      var g = s("g", { class: "chart-item" }, [tip(o.labels[i] + ": " + (o.unit ? o.unit(c) : c))]);
      g.appendChild(s("rect", { x: x, y: T, width: bw * 0.72, height: ph, class: "chart-hit" }));
      if (c > 0) g.appendChild(s("rect", { x: x, y: y, width: bw * 0.72, height: Math.max(bh, 1), rx: 6, class: "chart-bar", style: fillH }));
      if (c > 0) g.appendChild(s("text", { x: x + bw * 0.36, y: y - 7, class: "chart-val", "text-anchor": "middle" }, [String(c)]));
      g.appendChild(s("text", { x: L + i * bw + bw / 2, y: H - B + 18, class: "chart-axis", "text-anchor": "middle" }, [o.labels[i]]));
      el.appendChild(g);
    });
    el.appendChild(s("line", { x1: L, x2: W - R, y1: T + ph, y2: T + ph, class: "chart-base" }));
    var used = [];
    (o.marks || []).forEach(function (m) {
      if (m.at === null || m.at === undefined || !isFinite(m.at)) return;
      var x = L + Math.max(0, Math.min(100, m.at)) * pw / 100;
      var row = 0; /* labels that would overlap move up a row */
      while (row < 2 && used.some(function (u) { return u.row === row && Math.abs(u.x - x) < 96; })) row++;
      used.push({ x: x, row: row });
      var ly = T - 8 - row * 17;
      el.appendChild(s("g", { class: "chart-mark is-" + m.kind }, [tip(m.label),
        s("line", { x1: x, x2: x, y1: T - 2 - row * 17, y2: T + ph, class: "chart-markline" }),
        s("text", { x: Math.min(W - R - 2, Math.max(L + 2, x)), y: Math.max(10, ly), "text-anchor": x > W - 90 ? "end" : x < L + 60 ? "start" : "middle", class: "chart-marktext" }, [m.label])]));
    });
    return wrap("chart-hist-box", el, [legend((o.marks || []).filter(function (m) { return m.at !== null && m.at !== undefined; })
      .map(function (m) { return { cls: "is-" + m.kind, label: m.label }; }))]);
  }

  /* donut({parts:[{label, value, kind: pass|fail|wait|none}], center, sub, label}) */
  function donut(o) {
    var W = 220, C = 110, R = 84, r = 54, total = o.parts.reduce(function (a, p) { return a + p.value; }, 0);
    var el = svg(W, W, o.label, "chart-donut"), a0 = -Math.PI / 2;
    if (!total) el.appendChild(s("circle", { cx: C, cy: C, r: (R + r) / 2, class: "chart-ring-empty", "stroke-width": R - r }));
    o.parts.forEach(function (p) {
      if (!p.value) return;
      var a1 = a0 + p.value / total * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0;
      var pt = function (rad, a) { return (C + rad * Math.cos(a)).toFixed(2) + " " + (C + rad * Math.sin(a)).toFixed(2); };
      var d = p.value === total
        ? "M " + pt(R, 0) + " A " + R + " " + R + " 0 1 1 " + pt(R, Math.PI) + " A " + R + " " + R + " 0 1 1 " + pt(R, 0) + " M " + pt(r, 0) + " A " + r + " " + r + " 0 1 0 " + pt(r, Math.PI) + " A " + r + " " + r + " 0 1 0 " + pt(r, 0) + " Z"
        : "M " + pt(R, a0) + " A " + R + " " + R + " 0 " + big + " 1 " + pt(R, a1) + " L " + pt(r, a1) + " A " + r + " " + r + " 0 " + big + " 0 " + pt(r, a0) + " Z";
      el.appendChild(s("path", { d: d, class: "chart-slice is-" + p.kind, "fill-rule": "evenodd", "stroke-linejoin": "round" }, [tip(p.label + ": " + p.value)]));
      a0 = a1;
    });
    el.appendChild(s("text", { x: C, y: C + 4, class: "chart-center", "text-anchor": "middle" }, [String(o.center)]));
    if (o.sub) el.appendChild(s("text", { x: C, y: C + 26, class: "chart-axis", "text-anchor": "middle" }, [o.sub]));
    return wrap("chart-donut-box", el, [legend(o.parts.map(function (p) { return { cls: "is-" + p.kind, label: p.label + " " + p.value }; }))]);
  }

  /* compare({rows:[{label, value 0–100, ref 0–100|null, pass 0–100|null}], valueLabel, refLabel, passLabel, label})
     One horizontal bar per row (this person / this part), a marker for the group average and a dashed pass line. */
  function compare(o) {
    var W = 640, L = 150, R = 56, rowH = 38, T = 8, n = o.rows.length, H = T + n * rowH + 22, pw = W - L - R;
    var el = svg(W, H, o.label, "chart-compare"), fillC = grad(el, false), bh = 16, rr = bh / 2;
    [0, 25, 50, 75, 100].forEach(function (v) {
      var x = L + v * pw / 100;
      el.appendChild(s("line", { x1: x, x2: x, y1: T, y2: T + n * rowH, class: "chart-split" }));
      el.appendChild(s("text", { x: x, y: H - 6, class: "chart-axis", "text-anchor": "middle" }, [v + "%"]));
    });
    o.rows.forEach(function (row, i) {
      var y = T + i * rowH, v = Math.max(0, Math.min(100, Number(row.value) || 0));
      var name = row.label.length > 22 ? row.label.slice(0, 21) + "…" : row.label;
      var g = s("g", { class: "chart-item" }, [tip(row.label + ": " + row.value + "%" + (row.ref !== null && row.ref !== undefined ? " · " + o.refLabel + " " + row.ref + "%" : ""))]);
      g.appendChild(s("text", { x: L - 8, y: y + rowH / 2 + 4, class: "chart-label", "text-anchor": "end" }, [name]));
      var by = y + (rowH - bh) / 2;
      g.appendChild(s("rect", { x: L, y: by, width: pw, height: bh, rx: rr, class: "chart-track" }));
      if (v > 0) g.appendChild(s("rect", { x: L, y: by, width: Math.max(v * pw / 100, bh), height: bh, rx: rr, class: "chart-bar" + (row.ok === false ? " is-low" : ""),
        style: row.ok === false ? null : fillC }));
      g.appendChild(s("text", { x: L + pw + 6, y: y + rowH / 2 + 4, class: "chart-val" }, [row.value + "%"]));
      if (row.pass !== null && row.pass !== undefined) {
        var px = L + row.pass * pw / 100;
        g.appendChild(s("line", { x1: px, x2: px, y1: y + 3, y2: y + rowH - 3, class: "chart-markline is-pass" }));
      }
      if (row.ref !== null && row.ref !== undefined) {
        var rx = L + Math.max(0, Math.min(100, row.ref)) * pw / 100;
        g.appendChild(s("path", { d: "M " + rx + " " + (y + 6) + " l -6 -7 h 12 z", class: "chart-ref" }));
        g.appendChild(s("line", { x1: rx, x2: rx, y1: y + 4, y2: y + rowH - 4, class: "chart-refline" }));
      }
      el.appendChild(g);
    });
    var keys = [{ cls: "is-value", label: o.valueLabel }];
    if (o.rows.some(function (r) { return r.ref !== null && r.ref !== undefined; })) keys.push({ cls: "is-ref", label: o.refLabel });
    if (o.rows.some(function (r) { return r.pass !== null && r.pass !== undefined; })) keys.push({ cls: "is-pass", label: o.passLabel });
    return wrap("chart-compare-box", el, [legend(keys)]);
  }

  /* strip({items:[{n, rate 0–100, text}], bands:[{to, label, kind}], label}): one dot per question on a 0–100 % line,
     stacked where they meet, coloured by band (hard / medium / easy). */
  function strip(o) {
    var W = 640, L = 16, R = 16, pw = W - L - R, d = 12, cols = {}, rowsMax = 1;
    var placed = o.items.filter(function (it) { return it.rate !== null && it.rate !== undefined; }).map(function (it) {
      var c = Math.round(it.rate * pw / 100 / d), k = cols[c] = (cols[c] || 0) + 1;
      rowsMax = Math.max(rowsMax, k);
      return { it: it, x: L + c * d, k: k };
    });
    var T = 10, H = T + rowsMax * d + 50, base = T + rowsMax * d + 4;
    var el = svg(W, H, o.label, "chart-strip");
    var from = 0;
    o.bands.forEach(function (b) {
      el.appendChild(s("rect", { x: L + from * pw / 100, y: T - 4, width: (b.to - from) * pw / 100, height: rowsMax * d + 8, class: "chart-band is-" + b.kind }));
      el.appendChild(s("text", { x: L + (from + b.to) / 2 * pw / 100, y: H - 8, class: "chart-axis", "text-anchor": "middle" }, [b.label]));
      from = b.to;
    });
    [0, 50, 100].forEach(function (v) {
      el.appendChild(s("text", { x: L + v * pw / 100, y: base + 16, class: "chart-axis", "text-anchor": v ? v === 100 ? "end" : "middle" : "start" }, [v + "%"]));
    });
    el.appendChild(s("line", { x1: L, x2: W - R, y1: base, y2: base, class: "chart-base" }));
    placed.forEach(function (p) {
      var kind = (o.bands.filter(function (b) { return p.it.rate <= b.to; })[0] || o.bands[o.bands.length - 1]).kind;
      el.appendChild(s("circle", { cx: p.x, cy: base - p.k * d + d / 2 - 2, r: d / 2 - 1, class: "chart-dot is-" + kind }, [tip(p.it.text)]));
    });
    return wrap("chart-strip-box", el, [legend(o.bands.map(function (b) { return { cls: "is-" + b.kind, label: b.label + " " + placed.filter(function (p) {
      return (o.bands.filter(function (x) { return p.it.rate <= x.to; })[0] || o.bands[o.bands.length - 1]) === b; }).length }; }))]);
  }

  /* gauge({percent, pass, label, sub}): a ring filled to the score, a tick at the pass mark, the percent in the middle */
  function gauge(o) {
    var W = 180, C = 90, R = 72, sw = 16, v = Math.max(0, Math.min(100, Number(o.percent) || 0));
    var el = svg(W, W, o.label, "chart-gauge"), fill = grad(el, true).replace("fill:", "stroke:");
    var len = 2 * Math.PI * R;
    el.appendChild(s("circle", { cx: C, cy: C, r: R, class: "chart-gauge-track", "stroke-width": sw, fill: "none" }));
    if (v > 0) el.appendChild(s("circle", { cx: C, cy: C, r: R, fill: "none", "stroke-width": sw, "stroke-linecap": "round", class: "chart-gauge-bar" + (o.kind ? " is-" + o.kind : ""),
      style: o.kind === "fail" ? null : fill, "stroke-dasharray": (len * v / 100).toFixed(2) + " " + len.toFixed(2), transform: "rotate(-90 " + C + " " + C + ")" }));
    if (o.pass !== null && o.pass !== undefined) {
      var a = -Math.PI / 2 + o.pass / 100 * Math.PI * 2;
      el.appendChild(s("line", { x1: C + (R - sw / 2 - 3) * Math.cos(a), y1: C + (R - sw / 2 - 3) * Math.sin(a), x2: C + (R + sw / 2 + 3) * Math.cos(a), y2: C + (R + sw / 2 + 3) * Math.sin(a),
        class: "chart-gauge-pass" }, [tip(o.passLabel || "")]));
    }
    el.appendChild(s("text", { x: C, y: C + 8, class: "chart-gauge-num", "text-anchor": "middle" }, [(o.percent === null || o.percent === undefined ? "—" : o.percent) + "%"]));
    if (o.sub) el.appendChild(s("text", { x: C, y: C + 32, class: "chart-axis", "text-anchor": "middle" }, [o.sub]));
    return el;
  }

  /* person({title, who, when, total, max, percent, result, resultKind, cohort:{n, meanPct, medianPct, percentile}|null,
     parts:[{name, pct, meanPct, pass}], types:[{type, right, n}], minutes, leaves}) — one person's statistics, for the
     printed result (staff and examinee). Strings come from App.t (stats.*). */
  function person(o) {
    var t = window.App.t, kids = [];
    function tile(label, value, cls) {
      return h("div", { class: "pstat" + (cls ? " " + cls : "") }, [h("span", { class: "pstat-num", text: value }), h("span", { class: "pstat-label", text: label })]);
    }
    var tiles = [tile(t("stats.score"), o.total + " / " + o.max), tile(t("stats.percent"), o.percent === null || o.percent === undefined ? "—" : o.percent + "%")];
    if (o.result) tiles.push(tile(t("stats.result"), o.result, o.resultKind ? "is-" + o.resultKind : ""));
    if (o.cohort) tiles.push(tile(t("stats.percentile"), t("stats.percentileVal", { n: o.cohort.percentile })));
    kids.push(h("div", { class: "pstats-hero" }, [
      h("div", { class: "pstats-gauge" }, [gauge({ percent: o.percent, pass: o.passPct === undefined ? null : o.passPct, kind: o.resultKind,
        label: t("stats.percent") + " " + o.percent + "%", passLabel: t("stats.passLine"), sub: o.total + " / " + o.max })]),
      h("div", { class: "pstats" }, tiles)]));
    if (o.cohort) {
      var diff = Math.round((o.percent - o.cohort.meanPct) * 10) / 10;
      kids.push(h("p", { class: "pstat-line", text: t("stats.cohortLine", { n: o.cohort.n, mean: o.cohort.meanPct, median: o.cohort.medianPct,
        diff: (diff > 0 ? "+" : "") + diff }) }));
    } else if (o.cohortNote) kids.push(h("p", { class: "pstat-line hint", text: o.cohortNote }));
    var rows = [{ label: t("stats.overall"), value: o.percent || 0, ref: o.cohort ? o.cohort.meanPct : null, pass: o.passPct === undefined ? null : o.passPct }]
      .concat((o.parts || []).length > 1 || (o.parts || []).some(function (p) { return p.pass !== null && p.pass !== undefined; }) ? o.parts.map(function (p) {
        return { label: p.name, value: p.pct || 0, ref: p.meanPct === undefined ? null : p.meanPct, pass: p.pass === undefined ? null : p.pass,
          ok: p.pass !== null && p.pass !== undefined ? (p.pct || 0) >= p.pass : null };
      }) : []);
    kids.push(h("h3", { text: t("stats.byPart") }));
    kids.push(compare({ rows: rows, valueLabel: t("stats.mine"), refLabel: t("stats.groupMean"), passLabel: t("stats.passLine"), label: t("stats.byPart") }));
    if ((o.types || []).length) {
      kids.push(h("h3", { text: t("stats.byType") }));
      kids.push(compare({ rows: o.types.map(function (x) {
        return { label: t("stats.type." + x.type) + " (" + x.right + "/" + x.n + ")", value: x.n ? Math.round(x.right * 1000 / x.n) / 10 : 0, ref: null, pass: null };
      }), valueLabel: t("stats.rightShare"), label: t("stats.byType") }));
    }
    var facts = [];
    if (o.when) facts.push(t("stats.when", { when: o.when }));
    if (o.minutes !== null && o.minutes !== undefined) facts.push(t("stats.minutes", { n: o.minutes }));
    if (o.leaves !== null && o.leaves !== undefined) facts.push(t("stats.leaves", { n: o.leaves }));
    if (facts.length) kids.push(h("p", { class: "pstat-line", text: facts.join(" · ") }));
    return h("div", { class: "pstats-box" }, kids);
  }
  /* sheetHead({title, who}): the navy band at the top of a printed result (kind of sheet, title, person, print date) */
  function sheetHead(o) {
    var t = window.App.t, now = new Date().toLocaleDateString(window.App.locale ? window.App.locale() : "th-TH", { day: "numeric", month: "long", year: "numeric" });
    return h("header", { class: "print-head" }, [
      h("p", { class: "print-kind", text: t("stats.sheetKind") + " · " + t("stats.printed", { when: now }) }),
      typeof o.title === "string" ? h("h1", { text: o.title }) : o.title,
      o.who ? h("p", { class: "print-who", text: o.who }) : null]);
  }
  /* pct helpers shared by the staff report and the examinee page */
  function median(list) {
    var a = list.slice().sort(function (x, y) { return x - y; }), m = a.length >> 1;
    return a.length ? (a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2) : null;
  }
  function percentile(list, mine) {
    var below = list.filter(function (v) { return v < mine - 1e-9; }).length, same = list.filter(function (v) { return Math.abs(v - mine) <= 1e-9; }).length;
    return Math.round((below + Math.max(0, same - 1) / 2) * 100 / Math.max(1, list.length - 1));
  }

  window.Charts = { histogram: histogram, donut: donut, gauge: gauge, sheetHead: sheetHead, compare: compare, strip: strip, person: person, median: median, percentile: percentile, _nice: nice };
})();
