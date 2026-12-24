// Caches the app so it opens instantly and works offline. Network first, so updates arrive.
const CACHE = "fixture-sim-v5-qi";
const SHELL = ["./", "index.html", "style.css", "manifest.webmanifest", "js/app.js", "js/rng.js", "js/sim.js", "js/table.js", "js/fixtures.js", "js/bracket.js", "js/tournament.js", "js/storage.js", "js/dom.js", "js/builder.js", "js/tools.js", "js/formats.js", "js/nations.js", "js/rankings.js", "js/customgroups.js", "js/export.js", "js/quickimport.js", "js/quickimportview.js", "js/matchsim.js", "js/matchsimview.js", "icons/icon-192.png", "icons/icon-512.png"];
self.addEventListener("install", e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
