/* Stand-in for SpreadsheetApp over a MemoryStore. Every change is also written to the journal, so the server can save
   exactly what one request changed (server/store-pg.js). Rows are 1-based like Sheets; row 1 holds the headers.
   sheetsParse: true copies what Google Sheets does to typed text (tests of Sheets-only behaviour); false (the server)
   keeps the value as written and only drops the one leading ' that Code.gs cell_() adds. */
"use strict";

const MONTHS = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
function sheetsParse(x) {
  if (typeof x !== "string") return x;
  if (x[0] === "'") return x.slice(1);
  const s = x.trim();
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?%?$/i.test(s)) return Number(s.replace("%", "")) / (s.endsWith("%") ? 100 : 1);
  if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
  if (/^\d{1,4}[\/.-]\d{1,2}([\/.-]\d{1,4})?$/.test(s) || new RegExp("^(\\d{1,2}\\s*(" + MONTHS + ")[a-z]*|(" + MONTHS + ")[a-z]*\\s*\\d{1,2})(,?\\s*\\d{2,4})?$", "i").test(s)) return new Date(2026, 0, 1);
  return x;
}
const keepAsWritten = x => (typeof x === "string" && x[0] === "'" ? x.slice(1) : x);

/* A sheet as the store keeps it: {name, data: any[][], hidden, maxCols}. */
function newSheetData(name) { return { name, data: [], hidden: false, maxCols: 26 }; }

function createSpreadsheet({ store, journal, parse, hooks }) {
  const conv = parse ? sheetsParse : keepAsWritten;
  hooks = hooks || {};
  const rowOp = (sh, pos) => journal.push({ t: "row", sheet: sh.name, pos, row: sh.data[pos - 1].slice() });
  const wrapped = new Map();

  function wrap(sd) {
    if (wrapped.has(sd)) return wrapped.get(sd);
    const sh = {
      get name() { return sd.name; }, get data() { return sd.data; }, get hidden() { return sd.hidden; }, get maxCols() { return sd.maxCols; },
      getName: () => sd.name,
      getLastRow: () => sd.data.length,
      getLastColumn: () => sd.data.reduce((m, r) => Math.max(m, r.length), 0),
      getMaxRows: () => 1000, getMaxColumns: () => sd.maxCols,
      insertColumnsAfter(after, n) { sd.maxCols += n; journal.push({ t: "maxcols", sheet: sd.name, n: sd.maxCols }); },
      appendRow(r) {
        sd.maxCols = Math.max(sd.maxCols, r.length);
        sd.data.push(r.map(conv));
        rowOp(sd, sd.data.length);
      },
      deleteRow(n) { sd.data.splice(n - 1, 1); journal.push({ t: "del", sheet: sd.name, pos: n }); },
      hideSheet() { sd.hidden = true; journal.push({ t: "hide", sheet: sd.name }); },
      setFrozenRows() {}, setColumnWidth() {},
      clear() { sd.data = []; journal.push({ t: "clear", sheet: sd.name }); },
      getRange(r, c, nr = 1, nc = 1) {
        if (c + nc - 1 > sd.maxCols) throw new Error("The coordinates of the range are outside the dimensions of the sheet.");
        const api = {
          getValues() {
            if (hooks.read) hooks.read(sd.name);
            const out = [];
            for (let i = 0; i < nr; i++) {
              const row = sd.data[r - 1 + i] || [], o = [];
              for (let j = 0; j < nc; j++) o.push(row[c - 1 + j] === undefined ? "" : row[c - 1 + j]);
              out.push(o);
            }
            return out;
          },
          setValues(v) {
            if (hooks.write) hooks.write({ sheet: sd.name, r, c, nr, nc });
            for (let i = 0; i < nr; i++) {
              while (sd.data.length < r + i) sd.data.push([]);
              const row = sd.data[r - 1 + i];
              for (let j = 0; j < nc; j++) row[c - 1 + j] = conv(v[i][j]);
              for (let j = 0; j < row.length; j++) if (row[j] === undefined) row[j] = "";
            }
            for (let i = 0; i < nr; i++) rowOp(sd, r + i);
            return api;
          },
          setFontWeight() { return api; }, setNumberFormat() { return api; }
        };
        return api;
      }
    };
    wrapped.set(sd, sh);
    return sh;
  }

  return {
    getSheetByName: n => (store.sheets[n] ? wrap(store.sheets[n]) : null),
    insertSheet: n => { store.sheets[n] = newSheetData(n); journal.push({ t: "sheet", sheet: n }); return wrap(store.sheets[n]); },
    getSpreadsheetTimeZone: () => "Asia/Bangkok",
    getUrl: () => "https://docs.google.com/spreadsheets/d/SHEET",
    _wrap: wrap
  };
}

module.exports = { createSpreadsheet, sheetsParse, newSheetData };
