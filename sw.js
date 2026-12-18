/* Taverna: service worker per usare l'app anche senza rete.
   - L'app (index.html, icone, manifest) e i caratteri vengono serviti dalla cache e aggiornati
     in sottofondo: alla prossima apertura vedi la versione nuova.
   - Le chiamate al foglio del gruppo (script.google.com) passano sempre dalla rete.
   - 1.10: i file fuori dalla cartella dell'app (i suoni in ../suoni/, anche se sono sullo stesso indirizzo)
     passano dalla rete e dalla cache normale del browser: qui elenco.json resterebbe vecchio, e le richieste
     a pezzi dei file audio (Range) non si possono mettere nella cache del service worker.
   Quando pubblichi una versione nuova dell'app puoi cambiare CACHE (es. 'taverna-v2')
   per forzare l'aggiornamento su tutti i telefoni. */
const CACHE = 'taverna-v20'; // Taverna 1.11.2
const BASE = ['./', './index.html', './manifest.webmanifest', './icona-192.png', './icona-512.png', './icona-maschera-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(chiavi => Promise.all(chiavi.filter(k => /^taverna-v\d+$/.test(k) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname.endsWith('script.google.com') || url.hostname.endsWith('googleusercontent.com')) return;
  const percorso = new URL('audio-salvato/',self.registration.scope).pathname;
  if (url.origin === self.location.origin && url.pathname === percorso) {
    e.respondWith(copiaAudio(req,percorso)); return;
  }
  if (/\/(elenco\.json|[^/]+\.(ogg|wav|mp3))$/i.test(url.pathname) || req.destination === 'audio') return;
  const carattere = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!carattere && url.origin !== self.location.origin) return;
  if (!carattere && !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const inCache = await c.match(req, { ignoreSearch: url.origin === self.location.origin });
    const rete = fetch(req).then(r => {
      if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone());
      return r;
    }).catch(() => inCache || Response.error());
    return inCache || rete;
  }));
});

// Solo richieste virtuali della nostra PWA. La cache contiene sempre file
// interi. Per il lettore ritaglio il singolo intervallo di byte richiesto.
async function copiaAudio(req,percorso) {
  const cache = await caches.open('taverna-audio-1:' + percorso);
  const risposta = await cache.match(req.url);
  if (!risposta) return new Response(null,{status:404});
  const range = req.headers.get('Range');
  if (!range) return risposta;
  const parti = /^bytes=(\d*)-(\d*)$/.exec(range);
  const blob = await risposta.blob(), n = blob.size;
  const da = parti && (parti[1] ? Number(parti[1]) : Math.max(0,n - Number(parti[2])));
  const a = parti && parti[1] && parti[2] ? Math.min(n-1,Number(parti[2])) : n-1;
  if (!parti || da > a || da >= n) return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+n}});
  return new Response(blob.slice(da,a+1),{status:206,headers:{
    'Accept-Ranges':'bytes','Content-Type':'audio/ogg','Content-Length':String(a-da+1),
    'Content-Range':'bytes '+da+'-'+a+'/'+n
  }});
}
