/**
 * @file sw.js
 * @description Service Worker for PharmaCare PWA offline caching and reliable field performance.
 */

// Keep in sync with js/version.js (window.PHARMA_VERSION)
const CACHE_VERSION = 'v2.3.50';
const CACHE_NAME = `pharmacare-${CACHE_VERSION}`;
const ASSETS_TO_CACHE = [
  './',
  './activities.html',
  './calendar.html',
  './chat.html',
  './css/activities.css',
  './css/bootstrap.min.css',
  './css/calendar.css',
  './css/chat.css',
  './css/dashboard.css',
  './css/fontawesome.min.css',
  './css/leaves.css',
  './css/login.css',
  './css/style.css',
  './css/visits.css',
  './images/pharma-icon-192.png',
  './index.html',
  './js/activities-core.js',
  './js/activities-decisions.js',
  './js/activities-init.js',
  './js/activities-tab-budget.js',
  './js/activities-tab-daily.js',
  './js/activities-tab-expenses.js',
  './js/activities-tab-services.js',
  './js/app.js',
  './js/auth-service.js',
  './js/bootstrap.bundle.min.js',
  './js/cache-bust.js',
  './js/calendar.js',
  './js/chat-page.js',
  './js/chat-service.js',
  './js/claims-api.js',
  './js/core-default-data.js',
  './js/core-engines.js',
  './js/core-helpers.js',
  './js/core-nav.js',
  './js/core-persistence.js',
  './js/core-shell.js',
  './js/core-time.js',
  './js/dashboard-core.js',
  './js/dashboard-roles.js',
  './js/dashboard.js',
  './js/entity-api.js',
  './js/export-service.js',
  './js/firebase-config.js',
  './js/firebase-sync.js',
  './js/gps-service.js',
  './js/interactive-charts.js',
  './js/lazy-libs.js',
  './js/leaves-core.js',
  './js/leaves-hr.js',
  './js/leaves-inline.js',
  './js/leaves.js',
  './js/login-theme.js',
  './js/login.js',
  './js/reschedule.js',
  './js/sales-api.js',
  './js/store.js',
  './js/theme-init.js',
  './js/topbar-init.js',
  './js/version.js',
  './js/visits-bulk-planner.js',
  './js/visits-core.js',
  './js/visits-data.js',
  './js/visits-export.js',
  './js/visits.js',
  './js/workflow-engine.js',
  './leaves.html',
  './login.html',
  './manifest.json',
  './visits.html',
  './webfonts/fa-regular-400.woff2',
  './webfonts/fa-solid-900.woff2',
  // Marco, 2026-12-30: core field pages only. Heavy pages (Reports,
  // Distributors, Users, Areas, Products, Plans Review, Quizzes,
  // Announcements, Profile) and their assets are runtime-cached by the
  // fetch handler on first online visit, so updates stay light.
];

// The app cannot start without these. If one of them cannot be cached the install
// fails, because a cache that answers with half an app is worse than no cache.
const ESSENTIAL_ASSETS = [
  './',
  './index.html',
  './login.html',
  './visits.html',
  './js/app.js',
  './js/core-time.js',
  './js/core-default-data.js',
  './js/core-persistence.js',
  './js/core-helpers.js',
  './js/core-engines.js',
  './js/core-nav.js',
  './js/core-shell.js',
  './js/store.js',
  './js/auth-service.js',
  './js/firebase-sync.js',
  './js/version.js',
  './js/bootstrap.bundle.min.js',
  './js/theme-init.js',
  './js/topbar-init.js',
  './js/dashboard-core.js',
  './js/visits-core.js',
  './css/style.css'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // One missing optional asset used to abort the whole install, so a single 404 out
      // of ninety-five left the app with no offline support at all. The shell still
      // fails closed; anything else is best-effort and reported.
      const results = await Promise.allSettled(
        ASSETS_TO_CACHE.map((url) =>
          // Precache JS/CSS under their versioned URL, the exact key pages
          // request, so the fetch handler can match precisely (a ?v= from a
          // newer release must never be answered by an older cached copy).
          cache.add(/\.(js|css)$/.test(url) ? `${url}?v=${CACHE_VERSION}` : url).catch((err) => {
            console.warn(`PharmaCare SW: Pre-cache failed for ${url}:`, err);
            throw err;
          })
        )
      );
      const failedAssets = [];
      const failedEssential = [];
      results.forEach((result, index) => {
        if (result.status !== 'rejected') return;
        const url = ASSETS_TO_CACHE[index];
        failedAssets.push(url);
        if (ESSENTIAL_ASSETS.indexOf(url) >= 0) failedEssential.push(url);
      });
      if (failedEssential.length > 0) {
        throw new Error(`PharmaCare SW: the app shell could not be cached (${failedEssential.join(', ')}); install aborted.`);
      }
      if (failedAssets.length > 0) {
        console.warn(`PharmaCare SW: ${failedAssets.length} optional asset(s) could not be cached, continuing: ${failedAssets.join(', ')}`);
      }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key.startsWith('pharmacare-') && key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const reqUrl = event.request.url || '';
  let parsedUrl;
  try {
    parsedUrl = new URL(reqUrl);
  } catch (e) {
    return;
  }

  // Never intercept or cache cross-origin traffic (Backend API, Supabase, Firebase, CDNs) or /api/ routes
  if (parsedUrl.origin !== self.location.origin || parsedUrl.pathname.startsWith('/api/')) {
    return;
  }

  const isHtml = event.request.mode === 'navigate' ||
    (event.request.headers.get('accept') || '').includes('text/html') ||
    parsedUrl.pathname === '/' || parsedUrl.pathname.endsWith('.html');

  const putInCache = (response) => {
    const cacheControl = response && response.headers ? (response.headers.get('cache-control') || '') : '';
    if (response && response.status === 200 && response.type === 'basic' && !/no-store/i.test(cacheControl)) {
      const clone = response.clone();
      return caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
    }
    return Promise.resolve();
  };

  if (isHtml) {
    // HTML stays Network-First: a fresh page is how a new release (and its new
    // ?v= asset URLs) is discovered. Cache is only the offline fallback.
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          putInCache(networkResponse);
          return networkResponse;
        })
        .catch(() => caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          // Only the app shell falls back to index.html: answering every offline page
          // with the dashboard shell hid the fact that the page itself was not cached.
          if (parsedUrl.pathname === '/' || parsedUrl.pathname.endsWith('/index.html')) {
            return caches.match('./index.html', { ignoreSearch: true });
          }
          return new Response('This page is not available offline.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          });
        }))
    );
    return;
  }

  // Static assets (JS/CSS/images/fonts, versioned with ?v= on release):
  // Stale-While-Revalidate. A cached copy answers immediately instead of a
  // network round-trip per asset; the network refresh happens in the
  // background and lands in cache for the next load. A new release changes
  // the ?v= URLs in the fresh HTML, so it never waits on this cache.
  const networkFetch = fetch(event.request)
    .then((networkResponse) => putInCache(networkResponse).then(() => networkResponse));
  event.waitUntil(networkFetch.catch(() => {}));
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) return cachedResponse;
      return networkFetch.catch(() => new Response('', { status: 504 }));
    })
  );
});
