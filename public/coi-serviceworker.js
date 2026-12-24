/* Self-contained Cross-Origin Isolation Service Worker for static hosts (e.g. GitHub Pages).
 * Injects COOP/COEP/CORP headers on same-origin responses so Emscripten pthread WASM
 * (SharedArrayBuffer) runs in cross-origin isolated mode without server header control.
 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.status === 0) {
          return response;
        }

        const headers = new Headers(response.headers);
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        headers.set('Cross-Origin-Resource-Policy', 'same-origin');

        const body =
          response.status === 204 || response.status === 205 || response.status === 304
            ? null
            : response.body;

        return new Response(body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      })
      .catch((error) => {
        console.error('[turn20/coi-sw] Fetch failed:', error);
        throw error;
      }),
  );
});
