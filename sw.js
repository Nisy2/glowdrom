// Legt das ganze Spiel auf dem Handy ab, damit es ohne Internet startet. Neue Version = neuer Name = neuer Download
const NAME = 'neonarena-9e8d05421c', FILES = ["./", "game.js", "manifest.webmanifest", "symbol-180.png", "symbol-192.png", "symbol-512.png"];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
// Laeuft noch eine alte Version, wird sie nach dem Aktualisieren einmal neu geladen
self.addEventListener('activate', e => e.waitUntil((async () => {
  const old = (await caches.keys()).filter(n => n.startsWith(NAME.split('-')[0] + '-') && n !== NAME);
  await Promise.all(old.map(n => caches.delete(n))); await self.clients.claim();
  if (old.length) for (const w of await self.clients.matchAll({ type: 'window' })) w.navigate(w.url).catch(() => {});
})()));
// Immer zuerst das Neueste aus dem Internet. Ohne Netz oder nach 3 Sekunden Warten kommt die gespeicherte Version
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const page = e.request.mode === 'navigate';
  const saved = () => caches.open(NAME).then(c => c.match(page ? './' : e.request, { ignoreSearch: true }));
  const fresh = fetch(page ? e.request.url : e.request, { cache: 'no-cache' }).then(r => { if (!r.ok) throw r.status; return r; });
  fresh.catch(() => {});
  const wait = new Promise((_, no) => setTimeout(no, 3000, 'langsam'));
  e.respondWith(Promise.race([fresh, wait]).catch(() => saved().then(r => r || fresh)));
});
