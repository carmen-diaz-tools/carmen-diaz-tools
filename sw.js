// Service worker: permite abrir la app sin conexión.
// Estrategia "red primero": con internet siempre se carga la última versión;
// sin internet se usa la copia guardada.
// Si añades archivos nuevos, inclúyelos en ASSETS. Con cada publicación, sube
// VERSION aquí y APP_VERSION en app/js/config.js (se ve al pie del inicio).
//
// GitHub Pages deja guardar cada archivo 10 minutos (max-age=600). Para que una
// publicación llegue al momento, se pregunta siempre al servidor ("no-cache"):
// si no ha cambiado contesta 304 y no se descarga nada.

const VERSION = 'v8';
const CACHE = `cd-tools-${VERSION}`;

const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'app/css/base.css',
  'app/js/main.js',
  'app/js/config.js',
  'app/js/pin.js',
  'app/js/storage.js',
  'app/js/tools.js',
  'app/js/ui.js',
  'app/js/supabase.js',
  'app/js/conexion.js',
  'tools/sku/sku.js',
  'tools/sku/sku.css',
  'tools/sku/diccionarios.js',
  'tools/sku/selector.js',
  'tools/dashboards/dashboards.js',
  'tools/dashboards/charts.js',
  'tools/dashboards/dashboards.css',
  'tools/inventario/inventario.js',
  'tools/inventario/calculo.js',
  'tools/inventario/inventario.css',
  'tools/sku/generador-sku.js',
  'tools/etiquetas/etiquetas.js',
  'tools/etiquetas/etiquetas.css',
  'tools/etiquetas/code128.js',
  'tools/etiquetas/label-render.js',
  'tools/etiquetas/logo.js',
  'data/tipos.json',
  'data/marcas.json',
  'assets/logo/logo-color.png',
  'assets/icons/favicon.ico',
  'assets/icons/favicon-16.png',
  'assets/icons/favicon-32.png',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
  'assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  const fresh = ASSETS.map((url) => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(fresh)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;

  event.respondWith(
    fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })),
  );
});
