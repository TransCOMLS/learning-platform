/* Small Google API helpers for the one-time import (tools/import-sheet.js) and the nightly export (tools/export-sheet.js).
   OAuth: the same client + refresh token as the mailer (server/mail.js); the token needs the scopes
   gmail.send, spreadsheets and drive.readonly. Base URLs come from env so tests can point them at a stub. */
"use strict";

async function defaultHttp(url, o) {
  const r = await fetch(url, { method: o.method || "GET", headers: o.headers, body: o.body, signal: AbortSignal.timeout(120000) });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, text: buf.toString("utf8"), bytes: buf };
}

/* env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, (tests) GOOGLE_TOKEN_URL, GOOGLE_SHEETS_BASE, GOOGLE_DRIVE_BASE */
function createGoogle({ env, http }) {
  http = http || defaultHttp;
  const TOKEN = env.GOOGLE_TOKEN_URL || "https://oauth2.googleapis.com/token";
  const SHEETS = (env.GOOGLE_SHEETS_BASE || "https://sheets.googleapis.com") + "/v4/spreadsheets/";
  const DRIVE = (env.GOOGLE_DRIVE_BASE || "https://www.googleapis.com") + "/drive/v3/files";
  const secrets = [env.GOOGLE_CLIENT_SECRET, env.GOOGLE_REFRESH_TOKEN];
  let token = null, exp = 0;
  const scrub = s => { for (const x of secrets) if (x) s = s.split(x).join("…"); return s.slice(0, 300); };

  async function accessToken() {
    if (token && Date.now() < exp - 60000) return token;
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REFRESH_TOKEN) throw new Error("GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET / GOOGLE_REFRESH_TOKEN not set");
    const body = new URLSearchParams({ grant_type: "refresh_token", client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: env.GOOGLE_REFRESH_TOKEN }).toString();
    const r = await http(TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    if (r.status !== 200) throw new Error("Google token refused: HTTP " + r.status + " " + scrub(r.text));
    const j = JSON.parse(r.text);
    secrets.push(j.access_token);
    token = j.access_token; exp = Date.now() + (Number(j.expires_in) || 3600) * 1000;
    return token;
  }
  async function call(url, o) {
    o = o || {};
    const headers = Object.assign({ Authorization: "Bearer " + await accessToken() }, o.json !== undefined ? { "Content-Type": "application/json" } : {});
    const r = await http(url, { method: o.method || "GET", headers, body: o.json !== undefined ? JSON.stringify(o.json) : undefined });
    if (r.status < 200 || r.status >= 300) throw new Error("Google API " + (o.method || "GET") + " " + url.replace(/\?.*/, "") + ": HTTP " + r.status + " " + scrub(r.text));
    return o.raw ? r : (r.text ? JSON.parse(r.text) : {});
  }
  const q = s => "'" + String(s).replace(/'/g, "''") + "'";

  return {
    accessToken,
    /* → [{title, sheetId, hidden, rows, cols}] */
    async sheetsMeta(id) {
      const j = await call(SHEETS + encodeURIComponent(id) + "?fields=" + encodeURIComponent("sheets.properties(sheetId,title,hidden,gridProperties)"));
      return (j.sheets || []).map(s => ({ title: s.properties.title, sheetId: s.properties.sheetId, hidden: !!s.properties.hidden,
        rows: s.properties.gridProperties && s.properties.gridProperties.rowCount, cols: s.properties.gridProperties && s.properties.gridProperties.columnCount }));
    },
    /* titles → {title: values[][]} as Sheets typed them (numbers, booleans, text; dates as serial numbers) */
    async sheetsGet(id, titles) {
      const out = {};
      for (let i = 0; i < titles.length; i += 20) {
        const part = titles.slice(i, i + 20);
        const qs = part.map(t => "ranges=" + encodeURIComponent(q(t))).join("&") + "&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&majorDimension=ROWS";
        const j = await call(SHEETS + encodeURIComponent(id) + "/values:batchGet?" + qs);
        (j.valueRanges || []).forEach((vr, k) => { out[part[k]] = vr.values || []; });
      }
      return out;
    },
    /* → the new tab's sheetId; g = {rows, cols, hidden} */
    async sheetsAddTab(id, title, g) {
      g = g || {};
      const properties = { title, hidden: !!g.hidden, gridProperties: { rowCount: g.rows || 1000, columnCount: g.cols || 26 } };
      const j = await call(SHEETS + encodeURIComponent(id) + ":batchUpdate", { method: "POST", json: { requests: [{ addSheet: { properties } }] } });
      return j.replies[0].addSheet.properties.sheetId;
    },
    /* grows / hides an existing tab; g = {rows?, cols?, hidden?} */
    async sheetsSetTab(id, sheetId, g) {
      const properties = { sheetId }, fields = [];
      if (g.rows || g.cols) { properties.gridProperties = {}; }
      if (g.rows) { properties.gridProperties.rowCount = g.rows; fields.push("gridProperties.rowCount"); }
      if (g.cols) { properties.gridProperties.columnCount = g.cols; fields.push("gridProperties.columnCount"); }
      if (g.hidden !== undefined) { properties.hidden = !!g.hidden; fields.push("hidden"); }
      if (!fields.length) return;
      await call(SHEETS + encodeURIComponent(id) + ":batchUpdate", { method: "POST", json: { requests: [{ updateSheetProperties: { properties, fields: fields.join(",") } }] } });
    },
    async sheetsClear(id, title) {
      await call(SHEETS + encodeURIComponent(id) + "/values/" + encodeURIComponent(q(title)) + ":clear", { method: "POST", json: {} });
    },
    /* values as USER_ENTERED would mangle text, so RAW */
    async sheetsPut(id, title, values) {
      await call(SHEETS + encodeURIComponent(id) + "/values/" + encodeURIComponent(q(title) + "!A1") + "?valueInputOption=RAW", { method: "PUT", json: { values } });
    },
    /* → [{id, name, mimeType, size, shared}] (shared = anyone with the link) */
    async driveList(folderId) {
      const out = []; let page = "";
      do {
        const qs = "q=" + encodeURIComponent(q(folderId) + " in parents and trashed = false") +
          "&fields=" + encodeURIComponent("nextPageToken,files(id,name,mimeType,size,permissionIds)") + "&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true" + (page ? "&pageToken=" + encodeURIComponent(page) : "");
        const j = await call(DRIVE + "?" + qs);
        for (const f of j.files || []) out.push(fileOf(f));
        page = j.nextPageToken || "";
      } while (page);
      return out;
    },
    async driveFile(id) {
      return fileOf(await call(DRIVE + "/" + encodeURIComponent(id) + "?fields=" + encodeURIComponent("id,name,mimeType,size,permissionIds") + "&supportsAllDrives=true"));
    },
    async driveDownload(id) {
      return (await call(DRIVE + "/" + encodeURIComponent(id) + "?alt=media&supportsAllDrives=true", { raw: true })).bytes;
    }
  };
}
const fileOf = f => ({ id: f.id, name: f.name, mimeType: f.mimeType, size: Number(f.size) || 0, shared: (f.permissionIds || []).includes("anyoneWithLink") });

module.exports = { createGoogle };
