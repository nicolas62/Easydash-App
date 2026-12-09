/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute, createHandlerBoundToURL } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { isNetworkOnly, isCacheableStaticAsset, NAVIGATION_DENYLIST } from './swRoutes';

declare const self: ServiceWorkerGlobalScope;

// ── Precache ──────────────────────────────────────────────────────────────────
// VitePWA injects the manifest list here at build time.
precacheAndRoute((self as any).__WB_MANIFEST || []);
cleanupOutdatedCaches();

// Activate immediately — take control of all clients. The page reloads itself only when
// the user is not editing (see index.tsx / App.tsx).
self.addEventListener('install', () => (self as any).skipWaiting());
self.addEventListener('activate', (event: ExtendableEvent) => {
    event.waitUntil((self as any).clients.claim());
});

// ── Runtime caching ───────────────────────────────────────────────────────────

// POST requests and Jeedom API calls → always network
registerRoute(
    ({ request, url }: { request: Request; url: URL }) => isNetworkOnly(request, url),
    new NetworkOnly()
);

// Static assets of EasyDash itself → stale-while-revalidate, bounded (rules: swRoutes.ts)
registerRoute(
    ({ request, url }: { request: Request; url: URL }) => isCacheableStaticAsset(request, url, self.location.origin),
    new StaleWhileRevalidate({
        cacheName: 'easydash-static',
        plugins: [
            new CacheableResponsePlugin({ statuses: [200] }),
            new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 30 * 24 * 3600, purgeOnQuotaError: true }),
        ],
    })
);

// SPA navigation fallback → serve /index.html from cache
const navigationHandler = createHandlerBoundToURL('/index.html');
const navigationRoute = new NavigationRoute(navigationHandler, {
    denylist: NAVIGATION_DENYLIST,
});
registerRoute(navigationRoute);

// ── Web Push ──────────────────────────────────────────────────────────────────

self.addEventListener('push', (event: PushEvent) => {
    if (!event.data) return;

    let data: { title: string; body: string; severity?: string; icon?: string };
    try {
        data = event.data.json();
    } catch {
        data = { title: 'EasyDash', body: event.data.text() };
    }

    const options: NotificationOptions = {
        body: data.body,
        icon: data.icon || '/pwa-192.png',
        badge: '/badge-96.png',
        tag: `easydash-${Date.now()}`,
        data: { severity: data.severity },
        requireInteraction: data.severity === 'critical',
    };

    event.waitUntil(
        self.registration.showNotification(data.title || 'EasyDash', options)
    );
});

// ── Notification click ────────────────────────────────────────────────────────

self.addEventListener('notificationclick', (event: any) => {
    event.notification.close();
    event.waitUntil(
        (self as any).clients
            .matchAll({ type: 'window', includeUncontrolled: true })
            .then((clients: WindowClient[]) => {
                const existing = clients.find(c =>
                    c.url.startsWith(self.location.origin)
                );
                if (existing) return existing.focus();
                return (self as any).clients.openWindow('/');
            })
    );
});
