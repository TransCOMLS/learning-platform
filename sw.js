/* sw.js — offline use + updates that never leave a learner on an old version.
   - Pages (HTML) and content JSON: network first (fresh whenever online), cached copy when offline.
   - CSS/JS/fonts/images: cache first. CSS/JS URLs carry ?v=VERSION, so a new release = new URLs.
   - A new sw.js (VERSION changed) installs at once, deletes old caches, and the page shows "reload".
   VERSION must equal ?v= in index.html and VERSION in js/app.js (tools/bump-version.js changes all three). */
"use strict";
var VERSION = "20261218e";
var CACHE = "tl-" + VERSION;
var VERSIONED = ["css/style.css", "js/config.js", "js/strings.js", "js/strings-en.js", "js/store.js", "js/stats.js", "js/srs.js", "js/speech.js",
  "js/content.js", "js/check.js", "js/levels.js", "js/app.js", "js/ui.js", "js/vocab.js", "js/lesson.js", "js/placement.js",
  "js/progress.js", "js/home.js", "js/exam-api.js", "js/login.js", "js/exam.js", "js/exam-import.js", "js/xlsx-read.js", "js/staff-results.js", "js/staff-certs.js", "js/staff.js",
  "js/verify.js", "js/certificate.js", "js/qr.js", "js/cert-layout.js", "js/charts.js"];
var STATIC = [
  "./", "index.html", "manifest.webmanifest", "content/index.json",
  "img/crest-160.png", "img/crest-480.png", "img/favicon-32.png", "img/icon-192.png", "img/icon-512.png",
  "img/icon-maskable-512.png", "img/apple-touch-icon.png",
  "css/fonts/th-sarabun-new-400.woff2", "css/fonts/th-sarabun-new-700.woff2",
  "css/fonts/ekkamai-vibe-400.woff2", "css/fonts/ekkamai-vibe-700.woff2", "css/fonts/ekkamai-vibe-900.woff2",
  "css/fonts/sarabun-400-thai.woff2", "css/fonts/sarabun-400-latin.woff2", "css/fonts/sarabun-400-latin-ext.woff2",
  "css/fonts/sarabun-600-thai.woff2", "css/fonts/sarabun-600-latin.woff2", "css/fonts/sarabun-600-latin-ext.woff2",
  "css/fonts/sarabun-700-thai.woff2", "css/fonts/sarabun-700-latin.woff2", "css/fonts/sarabun-700-latin-ext.woff2"
];
var PRECACHE = STATIC.concat(VERSIONED.map(function (p) { return p + "?v=" + VERSION; }));
var NET_TIMEOUT = 4000;

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(PRECACHE.map(function (u) { return new Request(u, { cache: "reload" }); }))
        .then(function () { return precacheContent(cache); });
    }).then(function () { return self.skipWaiting(); })
  );
});

/* every content file listed in content/index.json, so lessons and words work offline too */
function precacheContent(cache) {
  return fetch("content/index.json", { cache: "no-store" })
    .then(function (r) { return r.ok ? r.json() : { files: [] }; })
    .then(function (idx) {
      var files = (idx.files || []).map(function (f) { return "content/" + f.path; });
      return Promise.all(files.map(function (u) {
        return fetch(u, { cache: "no-store" }).then(function (r) { if (r.ok) return cache.put(u, r); }).catch(function () {});
      }));
    })
    .catch(function () { /* content can still be cached on first view */ });
}

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (names) {
      return Promise.all(names.filter(function (n) { return n.indexOf("tl-") === 0 && n !== CACHE; })
        .map(function (n) { return caches.delete(n); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var path = url.pathname;
  var isPage = req.mode === "navigate" || /\/$|\.html$/.test(path);
  var isData = /\.json$|\.webmanifest$/.test(path);
  if (isPage) event.respondWith(networkFirst(req, "index.html"));
  else if (isData) event.respondWith(networkFirst(req, null));
  else event.respondWith(cacheFirst(req));
});

function networkFirst(req, fallbackUrl) {
  return caches.open(CACHE).then(function (cache) {
    var key = fallbackUrl ? fallbackUrl : req;            /* pages: one copy of index.html, any ?query */
    var net = fetch(req, { cache: "no-cache" }).then(function (res) {
      if (res && res.ok && res.type === "basic") cache.put(key, res.clone());
      return res;
    });
    var timer = new Promise(function (resolve) { setTimeout(resolve, NET_TIMEOUT); });
    return Promise.race([net.catch(function () { return null; }), timer]).then(function (res) {
      if (res) return res;
      return cache.match(key, { ignoreSearch: !!fallbackUrl }).then(function (hit) {
        return hit || net; /* nothing cached: keep waiting for the network (or its error) */
      });
    });
  });
}

function cacheFirst(req) {
  return caches.open(CACHE).then(function (cache) {
    return cache.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === "basic") cache.put(req, res.clone());
        return res;
      });
    });
  });
}
