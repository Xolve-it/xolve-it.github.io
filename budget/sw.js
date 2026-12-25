/* Xolve Budget Planner: offline support for the installed app.
   Pages: network first, falling back to the saved copy when offline.
   Styles, scripts, fonts and icons: saved copy first, refreshed in the background.
   The budget itself lives in localStorage and is never touched here.
   Bump VERSION whenever budget/index.html changes its ?v= numbers. */
const VERSION = "xolve-budget-49";
const PRECACHE = [
  "/budget/",
  "/budget/manifest.webmanifest",
  "/css/style.css",
  "/css/nav.css?v=5",
  "/js/nav.js?v=2",
  "/js/motion.js?v=2",
  "/js/xfield.js?v=5",
  "/css/xmas.css?v=3",
  "/js/xmas.js?v=4",
  "/css/budget.css?v=30",
  "/js/xcalc.js?v=1",
  "/js/xcards.js?v=3",
  "/js/budget.js?v=39",
  "/js/pricing.js?v=8",
  "/js/xai.js?v=2",
  "/css/xai.css?v=1",
  "/assets/brand/xolve-wordmark-reversed.svg",
  "/favicon.svg?v=4",
  "/android-chrome-192x192.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("xolve-budget-") && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// The saved copy of a file turned out to be old: let open pages know, so they can offer the newer one.
const tag = (r) => (r.headers.get("etag") || "").replace(/^W\//, "");
const changed = (a, b) => !!tag(a) && !!tag(b) && tag(a) !== tag(b);
const tell = () => self.clients.matchAll().then((all) => all.forEach((c) => c.postMessage("xolve-fresh")));

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const fonts = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (url.origin !== location.origin && !fonts) return;   // API calls etc. go straight to the network
  if (url.pathname === "/cdn-cgi/trace") return;

  if (req.mode === "navigate") {
    e.respondWith(fetch(req)
      .then((res) => { const copy = res.clone(); if (/^\/budget\/(index\.html)?$/.test(url.pathname) && res.ok) caches.open(VERSION).then((c) => c.put("/budget/", copy)); return res; })
      .catch(() => caches.match("/budget/")));
    return;
  }

  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(req);
    const fresh = fetch(req).then((res) => { if (res.ok || res.type === "opaque") { cache.put(req, res.clone()); if (hit && changed(hit, res)) tell(); } return res; }).catch(() => hit);
    return hit || fresh;
  }));
});
