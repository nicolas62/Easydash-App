import { describe, it, expect } from 'vitest';
import { jeedomBaseUrl, normalizeJeedomUrl, resolveCameraUrl } from './jeedomUrl';

describe('jeedomBaseUrl / normalizeJeedomUrl', () => {
    it('accepts local http and external https URLs', () => {
        expect(jeedomBaseUrl('192.168.1.10')).toBe('http://192.168.1.10');
        expect(jeedomBaseUrl('http://192.168.1.10/')).toBe('http://192.168.1.10');
        expect(jeedomBaseUrl('https://Jeedom.Example.com/jeedom/')).toBe('https://jeedom.example.com/jeedom');
        expect(jeedomBaseUrl('https://jeedom.example.com/core/api/jeeApi.php')).toBe('https://jeedom.example.com');
        expect(jeedomBaseUrl('http://192.168.1.10:8080/index.php')).toBe('http://192.168.1.10:8080');
    });

    it('compares URLs regardless of case and trailing slash', () => {
        expect(normalizeJeedomUrl('HTTP://192.168.1.10/')).toBe(normalizeJeedomUrl('http://192.168.1.10'));
        expect(normalizeJeedomUrl('http://192.168.1.10')).not.toBe(normalizeJeedomUrl('https://jeedom.example.com'));
    });
});

describe('resolveCameraUrl', () => {
    const KEY = 'secretKey123';

    it('adds the API key for a camera served by the configured Jeedom (local http)', () => {
        const url = resolveCameraUrl('http://192.168.1.10/plugins/camera/core/php/snapshot.php?id=1', 'http://192.168.1.10', KEY)!;
        expect(new URL(url).searchParams.get('apikey')).toBe(KEY);
    });

    it('resolves relative URLs against the device Jeedom URL (local http or external https)', () => {
        const rel = '/plugins/camera/core/php/snapshot.php?id=4';
        expect(resolveCameraUrl(rel, 'http://192.168.1.10', KEY))
            .toBe(`http://192.168.1.10/plugins/camera/core/php/snapshot.php?id=4&apikey=${KEY}`);
        expect(resolveCameraUrl(rel, 'https://jeedom.example.com/jeedom', KEY))
            .toBe(`https://jeedom.example.com/jeedom/plugins/camera/core/php/snapshot.php?id=4&apikey=${KEY}`);
    });

    it('adds the key for the external Jeedom URL even when the device uses the local one', () => {
        const url = resolveCameraUrl('https://jeedom.example.com/plugins/camera/core/php/snapshot.php?id=1', 'http://192.168.1.10', KEY)!;
        expect(new URL(url).searchParams.get('apikey')).toBe(KEY);
    });

    it('never sends the Jeedom key to a third-party camera', () => {
        expect(resolveCameraUrl('http://192.168.1.20/cgi-bin/snapshot.cgi', 'http://192.168.1.10', KEY))
            .toBe('http://192.168.1.20/cgi-bin/snapshot.cgi');
        expect(resolveCameraUrl('https://cam.cloud-vendor.example/live.jpg?token=abc', 'https://jeedom.example.com', KEY))
            .toBe('https://cam.cloud-vendor.example/live.jpg?token=abc');
    });

    it('keeps an explicit apikey and rejects invalid URLs', () => {
        expect(resolveCameraUrl('http://192.168.1.10/plugins/camera/x.php?apikey=other', 'http://192.168.1.10', KEY))
            .toBe('http://192.168.1.10/plugins/camera/x.php?apikey=other');
        expect(resolveCameraUrl('javascript:alert(1)', 'http://192.168.1.10', KEY)).toBeNull();
        expect(resolveCameraUrl('/plugins/camera/x.php', '', KEY)).toBeNull();
        expect(resolveCameraUrl('', 'http://192.168.1.10', KEY)).toBeNull();
    });
});
