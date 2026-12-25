/**
 * @file sw.js
 * @description Service Worker for PharmaCare PWA offline caching and reliable field performance.
 */

// Keep in sync with js/version.js (window.PHARMA_VERSION)
const CACHE_VERSION = 'v2.0.4';
const CACHE_NAME = `pharmacare-${CACHE_VERSION}`;
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './login.html',
  './visits.html',
  './reports.html',
  './calendar.html',
  './plans-review.html',
  './products.html',
  './leaves.html',
  './activities.html',
  './announcements.html',
  './quizzes.html',
  './users.html',
  './profile.html',
  './areas.html',
  './distributors.html',
  './chat.html',
  './css/bootstrap.min.css',
  './css/fontawesome.min.css',
  './webfonts/fa-solid-900.woff2',
  './webfonts/fa-regular-400.woff2',
  './webfonts/fa-brands-400.woff2',
  './js/bootstrap.bundle.min.js',
  './css/style.css',
  './css/dashboard.css',
  './css/reports.css',
  './css/visits.css',
  './css/plans-review.css',
  './css/users.css',
  './css/areas.css',
  './css/calendar.css',
  './css/activities.css',
  './css/announcements.css',
  './css/leaves.css',
  './css/profile.css',
  './css/quizzes.css',
  './css/login.css',
  './css/products.css',
  './css/chat.css',
  './js/firebase-config.js',
  './js/firebase-sync.js',
  './js/sales-api.js',
  './js/claims-api.js',
  './js/entity-api.js',
  './js/workflow-engine.js',
  './js/version.js',
  './js/cache-bust.js',
  './js/auth-service.js',
  './js/chat-service.js',
  './js/chat-page.js',
  './js/gps-service.js',
  './js/visits-bulk-planner.js',
  './js/export-service.js',
  './js/app.js',
  './js/store.js',
  './js/login.js',
  './js/dashboard.js',
  './js/visits.js',
  './js/reschedule.js',
  './js/excel-templates-data.js',
  './js/chart.umd.min.js',
  './js/interactive-charts.js',
  './js/shared-report.js',
  './js/sales-report.js',
  './js/sops-report.js',
  './js/achievements-report.js',
  './js/timeline-report.js',
  './js/coverage-report.js',
  './js/doctors-report.js',
  './js/hospitals-report.js',
  './js/pharmacies-report.js',
  './js/missing-days-report.js',
  './js/gps-tracing-report.js',
  './js/accounts-costing-report.js',
  './js/distributors.js',
  './js/calendar.js',
  './js/plans-review.js',
  './js/products.js',
  './js/leaves.js',
  './js/quizzes.js',
  './js/users.js',
  './js/areas.js',
  './js/egypt-bricks-data.js',
  './js/activities-core.js',
  './js/activities-tab-daily.js',
  './js/activities-tab-expenses.js',
  './js/activities-tab-services.js',
  './js/activities-tab-budget.js',
  './js/activities-decisions.js',
  './js/activities-init.js',
  './js/announcements.js',
  './js/profile.js',
  './manifest.json',
  // Essential External CDN Libraries for complete offline UI/functionality
  './js/xlsx.full.min.js'
];

// The app cannot start without these. If one of them cannot be cached the install
// fails, because a cache that answers with half an app is worse than no cache.
const ESSENTIAL_ASSETS = [
  './',
  './index.html',
  './login.html',
  './visits.html',
  './js/app.js',
  './js/store.js',
  './js/auth-service.js',
  './js/firebase-sync.js',
  './js/version.js',
  './js/bootstrap.bundle.min.js',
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
          cache.add(url).catch((err) => {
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
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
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

  // Network-First Strategy for same-origin static assets:
  // Always fetch latest version from server first when online.
  // Fall back to cache only when offline or network fails.
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        const cacheControl = networkResponse && networkResponse.headers ? (networkResponse.headers.get('cache-control') || '') : '';
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic' && !/no-store/i.test(cacheControl)) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      })
      .catch(() => {
        // Network failed (offline) -> serve from cache
        return caches.match(event.request, { ignoreSearch: true }).then((cachedResponse) => {
          if (cachedResponse) return cachedResponse;
          // Only the app shell falls back to index.html: answering every offline page
          // with the dashboard shell hid the fact that the page itself was not cached.
          if (event.request.headers.get('accept')?.includes('text/html')) {
            if (parsedUrl.pathname === '/' || parsedUrl.pathname.endsWith('/index.html')) {
              return caches.match('./index.html', { ignoreSearch: true });
            }
            return new Response('This page is not available offline.', {
              status: 503,
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
          }
        });
      })
  );
});
