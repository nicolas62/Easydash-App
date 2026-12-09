/**
 * Routing rules of the service worker (src/sw.ts), kept free of any Workbox / worker API so
 * that they can be unit-tested.
 */

export interface RouteRequest {
    method: string;
    destination: string;
}

/** POST requests and Jeedom API calls: always network, never cached. */
export const isNetworkOnly = (request: RouteRequest, url: URL): boolean =>
    request.method === 'POST' ||
    url.pathname.startsWith('/core/api') ||
    url.pathname.includes('jeeApi');

/**
 * Static assets of EasyDash itself (stale-while-revalidate, bounded cache).
 * Cross-origin requests (Jeedom, cameras, MJPEG streams, Google…) are never cached: they may
 * carry the API key in their URL, never end (MJPEG) or bloat the storage quota.
 */
export const isCacheableStaticAsset = (request: RouteRequest, url: URL, appOrigin: string): boolean =>
    url.origin === appOrigin &&
    !url.pathname.startsWith('/api/') &&
    ['script', 'style', 'image', 'font'].includes(request.destination);

/** Navigations that must never be answered with the cached index.html. */
export const NAVIGATION_DENYLIST = [/^\/core\/api/, /^\/core\/jeeApi\.php/, /^\/api\//];
