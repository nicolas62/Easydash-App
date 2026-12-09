import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { AddressInfo } from 'node:net';
import { classifyIp, isIpAllowed, validateTargetUrl, upstreamRequest, redactUrl, normalizeIp } from './netGuard';

const SELF_HOSTED = { blockPrivateNetworks: false, selfPort: 3000 };
const PUBLIC_INSTANCE = { blockPrivateNetworks: true, selfPort: 3000 };

describe('classifyIp', () => {
    it.each([
        ['169.254.169.254', 'blocked'],
        ['::ffff:169.254.169.254', 'blocked'],
        ['::ffff:a9fe:a9fe', 'blocked'],
        ['64:ff9b::a9fe:a9fe', 'blocked'],
        ['fd00:ec2::254', 'blocked'],
        ['100.100.100.200', 'blocked'],
        ['fe80::1', 'blocked'],
        ['0.0.0.0', 'blocked'],
        ['::', 'blocked'],
        ['127.0.0.1', 'loopback'],
        ['::1', 'loopback'],
        ['::ffff:7f00:1', 'loopback'],
        ['192.168.1.10', 'private'],
        ['10.0.0.5', 'private'],
        ['172.20.0.2', 'private'],
        ['fd12:3456::1', 'private'],
        ['100.64.0.1', 'private'],
        ['8.8.8.8', 'public'],
        ['2a00:1450:4007:80f::200e', 'public'],
    ])('%s → %s', (ip, expected) => {
        expect(classifyIp(ip)).toBe(expected);
    });

    it('normalizes bracketed and zoned IPv6', () => {
        expect(normalizeIp('[::1]')).toEqual({ ip: '::1', family: 'ipv6' });
        expect(normalizeIp('fe80::1%eth0')?.ip).toBe('fe80::1');
    });
});

describe('policy', () => {
    it('self-hosted: a local Jeedom over plain HTTP stays reachable', () => {
        expect(isIpAllowed('192.168.1.10', 80, SELF_HOSTED)).toBe(true);
        expect(isIpAllowed('127.0.0.1', 8080, SELF_HOSTED)).toBe(true);
        expect(isIpAllowed('127.0.0.1', 3000, SELF_HOSTED)).toBe(false); // EasyDash itself
        expect(validateTargetUrl('http://192.168.1.10/core/api/jeeApi.php', SELF_HOSTED)).toHaveProperty('ok', true);
        expect(validateTargetUrl('http://jeedom.local/core/api/jeeApi.php', SELF_HOSTED)).toHaveProperty('ok', true);
    });

    it('public instance: external HTTPS Jeedom allowed, private networks refused', () => {
        expect(isIpAllowed('8.8.8.8', 443, PUBLIC_INSTANCE)).toBe(true);
        expect(isIpAllowed('192.168.1.10', 80, PUBLIC_INSTANCE)).toBe(false);
        expect(isIpAllowed('172.18.0.3', 80, PUBLIC_INSTANCE)).toBe(false);
        expect(validateTargetUrl('https://jeedom.example.com/core/api/jeeApi.php', PUBLIC_INSTANCE)).toHaveProperty('ok', true);
        expect(validateTargetUrl('http://jeedom.local/core/api/jeeApi.php', PUBLIC_INSTANCE)).toHaveProperty('ok', false);
    });

    it('metadata endpoints are refused in every mode and notation', () => {
        for (const url of [
            'http://169.254.169.254/latest/meta-data/',
            'http://2852039166/latest/meta-data/',
            'http://[::ffff:169.254.169.254]/',
            'http://[fd00:ec2::254]/latest/',
        ]) {
            expect(validateTargetUrl(url, SELF_HOSTED), url).toHaveProperty('ok', false);
        }
        expect(validateTargetUrl('file:///etc/passwd', SELF_HOSTED)).toHaveProperty('ok', false);
    });
});

describe('upstreamRequest', () => {
    let server: http.Server;
    let base = '';

    beforeAll(async () => {
        server = http.createServer((req, res) => {
            if (req.url === '/big') {
                res.writeHead(200, { 'content-type': 'application/json' });
                const chunk = Buffer.alloc(256 * 1024, 120);
                let n = 0;
                const t = setInterval(() => { if (n++ > 40) { clearInterval(t); res.end(); } else res.write(chunk); }, 1);
                return;
            }
            if (req.url === '/never-ends') { res.writeHead(200); res.write('x'); return; }
            if (req.url === '/mjpeg') { res.writeHead(200, { 'content-type': 'multipart/x-mixed-replace; boundary=b' }); res.write('--b'); return; }
            if (req.url === '/redirect') { res.writeHead(302, { location: 'https://example.org/' }); res.end(); return; }
            let body = '';
            req.on('data', c => { body += c; });
            req.on('end', () => {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.end(JSON.stringify({ method: req.method, body }));
            });
        });
        await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()));
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    });

    afterAll(() => {
        server.closeAllConnections?.();
        server.close();
    });

    const opts = (extra: Partial<Parameters<typeof upstreamRequest>[1]> = {}) => ({
        method: 'GET' as const, timeoutMs: 2000, maxBytes: 1024 * 1024, policy: SELF_HOSTED, ...extra,
    });

    it('forwards GET and POST bodies', async () => {
        const res = await upstreamRequest(`${base}/rpc`, opts({ method: 'POST', body: '{"a":1}', headers: { 'Content-Type': 'application/json' } }));
        expect(res.status).toBe(200);
        expect(JSON.parse(res.body.toString())).toEqual({ method: 'POST', body: '{"a":1}' });
    });

    it('refuses loopback on a public instance', async () => {
        await expect(upstreamRequest(`${base}/rpc`, opts({ policy: PUBLIC_INSTANCE }))).rejects.toMatchObject({ code: 'blocked' });
    });

    it('caps the response size', async () => {
        await expect(upstreamRequest(`${base}/big`, opts({ maxBytes: 1024 * 1024 }))).rejects.toMatchObject({ code: 'too_large' });
    });

    it('enforces a deadline on the whole body (never-ending streams)', async () => {
        await expect(upstreamRequest(`${base}/never-ends`, opts({ timeoutMs: 300 }))).rejects.toMatchObject({ code: 'timeout' });
    });

    it('lets the caller reject a response from its headers (MJPEG)', async () => {
        await expect(upstreamRequest(`${base}/mjpeg`, opts({
            onHeaders: (_s, h) => { if (String(h['content-type']).startsWith('multipart/')) throw new Error('mjpeg'); },
        }))).rejects.toMatchObject({ code: 'rejected' });
    });

    it('does not follow redirects', async () => {
        const res = await upstreamRequest(`${base}/redirect`, opts());
        expect(res.status).toBe(302);
    });
});

describe('redactUrl', () => {
    it('hides API keys and credentials', () => {
        const out = redactUrl('https://user:pass@jeedom.example.com/core/api/jeeApi.php?apikey=SECRET&type=cmd&id=1');
        expect(out).not.toContain('SECRET');
        expect(out).not.toContain('pass');
        expect(out).toContain('type=cmd');
    });
});
