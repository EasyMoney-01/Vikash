/*
 * DARK SHADOW — Service Worker
 * ============================================================
 * PWA HEAD TAGS — Add the following to the <head> of EVERY page:
 *
 * <link rel="manifest" href="/manifest.json">
 * <meta name="theme-color" content="#FF0000">
 * <meta name="apple-mobile-web-app-capable" content="yes">
 * <meta name="apple-mobile-web-app-status-bar-style" content="black">
 * <meta name="apple-mobile-web-app-title" content="DARK SHADOW">
 * <link rel="apple-touch-icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' fill='%23000'/%3E%3Cellipse cx='50' cy='42' rx='30' ry='28' fill='%23FF0000'/%3E%3Cellipse cx='38' cy='40' rx='8' ry='9' fill='%23000'/%3E%3Cellipse cx='62' cy='40' rx='8' ry='9' fill='%23000'/%3E%3Crect x='32' y='65' width='36' height='16' rx='3' fill='%23FF0000'/%3E%3Crect x='38' y='65' width='5' height='16' fill='%23000'/%3E%3Crect x='48' y='65' width='5' height='16' fill='%23000'/%3E%3Crect x='58' y='65' width='5' height='16' fill='%23000'/%3E%3Cellipse cx='50' cy='55' rx='4' ry='5' fill='%23000'/%3E%3C/svg%3E">
 *
 * ============================================================
 * SERVICE WORKER REGISTRATION — Add to each page's <script> tag:
 *
 * if ('serviceWorker' in navigator) {
 *   window.addEventListener('load', () => {
 *     navigator.serviceWorker.register('/sw.js')
 *       .then(reg => {
 *         reg.addEventListener('updatefound', () => {
 *           const newWorker = reg.installing;
 *           newWorker.addEventListener('statechange', () => {
 *             if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
 *               showUpdateBanner();
 *             }
 *           });
 *         });
 *       })
 *       .catch(err => console.error('[SW] Registration failed:', err));
 *   });
 *
 *   navigator.serviceWorker.addEventListener('message', event => {
 *     if (event.data && event.data.type === 'UPDATE_AVAILABLE') {
 *       showUpdateBanner();
 *     }
 *   });
 * }
 *
 * function showUpdateBanner() {
 *   const banner = document.createElement('div');
 *   banner.id = 'update-banner';
 *   banner.style.cssText = 'position:fixed;top:0;left:0;right:0;background:#FF0000;color:#000;text-align:center;padding:10px;font-family:monospace;font-weight:bold;z-index:99999;cursor:pointer;';
 *   banner.textContent = '> NEW VERSION AVAILABLE — CLICK TO UPDATE';
 *   banner.onclick = () => window.location.reload();
 *   document.body.prepend(banner);
 * }
 * ============================================================
 */

'use strict';

const CACHE_NAME = 'dark-shadow-v1';
const CACHE_URLS = [
  '/',
  '/index.html',
  '/home.html',
  '/chat.html',
  '/call.html',
  '/profile.html',
  '/feed.html',
  '/offline.html',
  '/404.html',
  '/admin.html'
  // Firebase SDKs are NOT cached (always fetch fresh)
];

// URLs that must always go to the network (never cached)
const NETWORK_ONLY_PATTERNS = [
  'firebaseio.com',
  'googleapis.com',
  'gstatic.com',
  'firebaseapp.com',
  'firebase.google.com'
];

// ─── INSTALL ─────────────────────────────────────────────────
self.addEventListener('install', event => {
  console.log('[SW] Installing Dark Shadow Service Worker...');
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => {
        console.log('[SW] Caching app shell...');
        return cache.addAll(CACHE_URLS);
      })
      .then(() => {
        console.log('[SW] Install complete.');
        return self.skipWaiting();
      })
      .catch(err => console.error('[SW] Install failed:', err))
  );
});

// ─── ACTIVATE ────────────────────────────────────────────────
self.addEventListener('activate', event => {
  console.log('[SW] Activating Dark Shadow Service Worker...');
  event.waitUntil(
    caches.keys()
      .then(cacheNames => {
        return Promise.all(
          cacheNames
            .filter(name => name !== CACHE_NAME)
            .map(name => {
              console.log('[SW] Deleting old cache:', name);
              return caches.delete(name);
            })
        );
      })
      .then(() => {
        console.log('[SW] Activation complete. Claiming clients...');
        // Notify all clients that an update is available
        return self.clients.matchAll({ includeUncontrolled: true });
      })
      .then(clients => {
        clients.forEach(client => {
          client.postMessage({ type: 'UPDATE_AVAILABLE' });
        });
        return self.clients.claim();
      })
      .catch(err => console.error('[SW] Activation failed:', err))
  );
});

// ─── HELPERS ─────────────────────────────────────────────────
function isNetworkOnly(url) {
  return NETWORK_ONLY_PATTERNS.some(pattern => url.includes(pattern));
}

function isNavigationRequest(request) {
  return request.mode === 'navigate';
}

// Strategy: Network first → cache fallback → offline.html
function networkFirstWithOfflineFallback(request) {
  return fetch(request)
    .then(networkResponse => {
      // Clone and update cache on successful network fetch
      const cloned = networkResponse.clone();
      caches.open(CACHE_NAME).then(cache => cache.put(request, cloned));
      return networkResponse;
    })
    .catch(() => {
      return caches.match(request)
        .then(cachedResponse => {
          if (cachedResponse) return cachedResponse;
          return caches.match('/offline.html');
        });
    });
}

// Strategy: Cache first → network fallback
function cacheFirstWithNetworkFallback(request) {
  return caches.match(request)
    .then(cachedResponse => {
      if (cachedResponse) return cachedResponse;
      return fetch(request)
        .then(networkResponse => {
          const cloned = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, cloned));
          return networkResponse;
        });
    });
}

// Strategy: Network only (no caching)
function networkOnly(request) {
  return fetch(request);
}

// ─── FETCH ───────────────────────────────────────────────────
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = request.url;

  // Firebase / Google APIs — always network only
  if (isNetworkOnly(url)) {
    event.respondWith(networkOnly(request));
    return;
  }

  // Navigation requests — network first, fallback to cache, fallback to offline
  if (isNavigationRequest(request)) {
    event.respondWith(networkFirstWithOfflineFallback(request));
    return;
  }

  // All other requests — cache first, fallback to network
  event.respondWith(cacheFirstWithNetworkFallback(request));
});

// ─── BACKGROUND SYNC ─────────────────────────────────────────
self.addEventListener('sync', event => {
  if (event.tag === 'sync-messages') {
    console.log('[SW] Background sync triggered: sync-messages');
    event.waitUntil(syncPendingMessages());
  }
});

async function syncPendingMessages() {
  try {
    console.log('[SW] Background sync: attempting to send pending messages...');
    // Stub: open IndexedDB and retry pending messages
    // In a full implementation, read from IndexedDB 'pending-messages' store
    // and call the Firebase send function for each pending entry.
    const db = await openIndexedDB('dark-shadow-db', 1);
    if (!db) {
      console.log('[SW] Background sync: IndexedDB not available.');
      return;
    }
    console.log('[SW] Background sync: pending messages processed (stub).');
  } catch (err) {
    console.error('[SW] Background sync failed:', err);
  }
}

function openIndexedDB(name, version) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      console.warn('[SW] IndexedDB open error:', request.error);
      resolve(null);
    };
    request.onupgradeneeded = event => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('pending-messages')) {
        db.createObjectStore('pending-messages', { keyPath: 'id', autoIncrement: true });
      }
    };
  });
}

// ─── PUSH NOTIFICATIONS (STUB) ───────────────────────────────
self.addEventListener('push', event => {
  // Push notifications are not required per spec — log and ignore
  console.log('[SW] Push event received (not implemented):', event);
});
