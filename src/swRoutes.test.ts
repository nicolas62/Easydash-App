import { describe, expect, it } from 'vitest';
import { isNetworkOnly, isCacheableStaticAsset, NAVIGATION_DENYLIST } from './swRoutes';

const APP = 'https://easydash.example.com';
const req = (destination: string, method = 'GET') => ({ destination, method });

describe('service worker cache rules', () => {
    it('caches the static assets of EasyDash itself', () => {
        expect(isCacheableStaticAsset(req('script'), new URL(`${APP}/assets/index-abc.js`), APP)).toBe(true);
        expect(isCacheableStaticAsset(req('style'), new URL(`${APP}/assets/index.css`), APP)).toBe(true);
        expect(isCacheableStaticAsset(req('image'), new URL(`${APP}/pwa-192.png`), APP)).toBe(true);
    });

    it('never caches a camera, a Jeedom image or any cross-origin resource', () => {
        // URLs that may carry the API key, MJPEG streams that never end, snapshots with ?t=
        expect(isCacheableStaticAsset(req('image'), new URL('http://192.168.1.10/plugins/camera/core/php/snapshot.php?id=1&apikey=K&t=1'), APP)).toBe(false);
        expect(isCacheableStaticAsset(req('image'), new URL('http://192.168.1.20/video.mjpg'), APP)).toBe(false);
        expect(isCacheableStaticAsset(req('image'), new URL('https://jeedom.example.com/core/img/x.png'), APP)).toBe(false);
        expect(isCacheableStaticAsset(req('script'), new URL('https://www.googletagmanager.com/gtag/js'), APP)).toBe(false);
    });

    it('never caches the API, documents or fetch calls', () => {
        expect(isCacheableStaticAsset(req('image'), new URL(`${APP}/api/camera`), APP)).toBe(false);
        expect(isCacheableStaticAsset(req(''), new URL(`${APP}/version.json`), APP)).toBe(false);
        expect(isCacheableStaticAsset(req('document'), new URL(`${APP}/`), APP)).toBe(false);
    });

    it('sends POST requests and Jeedom API calls to the network', () => {
        expect(isNetworkOnly(req('', 'POST'), new URL(`${APP}/api/proxy`))).toBe(true);
        expect(isNetworkOnly(req(''), new URL('http://192.168.1.10/core/api/jeeApi.php?type=cmd'))).toBe(true);
        expect(isNetworkOnly(req('script'), new URL(`${APP}/assets/index.js`))).toBe(false);
    });

    it('does not answer API navigations with the cached index.html', () => {
        const denied = (p: string) => NAVIGATION_DENYLIST.some(re => re.test(p));
        expect(denied('/api/push/devices')).toBe(true);
        expect(denied('/core/api/jeeApi.php')).toBe(true);
        expect(denied('/privacy')).toBe(false);
        expect(denied('/')).toBe(false);
    });
});
