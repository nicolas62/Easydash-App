/**
 * Integration tests of the HTTP server: the real Express app (createApp) listening on a
 * random port, talking to a fake Jeedom on 127.0.0.1.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AddressInfo } from 'node:net';
import { createApp, attachStaticFrontend, AppDependencies } from './app';
import { loadConfig, ServerConfig } from './config';
import { computeDeviceId } from './push';

// ─── Helpers ────────────────────────────────────────────────────────────────

const silent = { log: () => {}, info: () => {}, warn: () => {}, error: () => {} };

interface HttpResult {
    status: number;
    headers: http.IncomingHttpHeaders;
    text: string;
    body: Buffer;
    json: () => any;
}

/** Raw HTTP client: full control over Host, Origin, Sec-Fetch-Site, X-Forwarded-For… */
function request(port: number, urlPath: string, opts: { method?: string; headers?: Record<string, string>; json?: unknown } = {}): Promise<HttpResult> {
    return new Promise((resolve, reject) => {
        const payload = opts.json !== undefined ? JSON.stringify(opts.json) : undefined;
        const req = http.request({
            host: '127.0.0.1',
            port,
            path: urlPath,
            method: opts.method ?? (payload ? 'POST' : 'GET'),
            agent: false,
            headers: {
                ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(payload)) } : {}),
                ...opts.headers,
            },
        }, res => {
            const chunks: Buffer[] = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const body = Buffer.concat(chunks);
                const text = body.toString('utf-8');
                resolve({ status: res.statusCode || 0, headers: res.headers, text, body, json: () => JSON.parse(text) });
            });
        });
        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

const listen = (server: http.Server): Promise<number> =>
    new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));

// ─── Fake Jeedom (local, plain HTTP) ────────────────────────────────────────

let jeedom: http.Server;
let jeedomPort = 0;
let jeedomBase = '';

beforeAll(async () => {
    jeedom = http.createServer((req, res) => {
        const url = new URL(req.url || '/', 'http://x');
        let body = '';
        req.on('data', c => { body += c; });
        req.on('end', () => {
            if (url.pathname === '/redirect/core/api/jeeApi.php') {
                res.writeHead(301, { location: 'https://jeedom.example.com/core/api/jeeApi.php?apikey=SECRET' });
                return res.end();
            }
            if (url.pathname === '/big/core/api/jeeApi.php') {
                res.writeHead(200, { 'content-type': 'application/json' });
                return res.end(Buffer.alloc(2 * 1024 * 1024, 120));
            }
            if (url.pathname === '/never-ends/core/api/jeeApi.php') {
                res.writeHead(200, { 'content-type': 'application/json' });
                res.write('{');
                return; // never ends
            }
            if (url.pathname === '/slow/core/api/jeeApi.php') {
                setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"result":"slow"}'); }, 400);
                return;
            }
            if (url.pathname.endsWith('/core/api/jeeApi.php')) {
                if (req.method === 'POST') {
                    const rpc = JSON.parse(body || '{}');
                    res.writeHead(200, { 'content-type': 'application/json' });
                    return res.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: { method: rpc.method, hasKey: !!rpc.params?.apikey } }));
                }
                // The HTTP API answers raw text; a hostile upstream could answer HTML
                res.writeHead(200, { 'content-type': 'text/html' });
                return res.end('<script>alert(1)</script>21.5');
            }
            if (url.pathname === '/snapshot.jpg') {
                res.writeHead(200, { 'content-type': 'image/jpeg' });
                return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
            }
            if (url.pathname === '/mjpeg') {
                res.writeHead(200, { 'content-type': 'multipart/x-mixed-replace; boundary=frame' });
                res.flushHeaders();
                // An MJPEG stream never ends: it only stops when the client goes away
                const timer = setInterval(() => res.write('--frame\r\n'), 20);
                res.on('close', () => clearInterval(timer));
                return;
            }
            if (url.pathname === '/login.html') {
                res.writeHead(200, { 'content-type': 'text/html' });
                return res.end('<html>login</html>');
            }
            res.writeHead(404);
            res.end();
        });
    });
    jeedomPort = await listen(jeedom);
    jeedomBase = `http://127.0.0.1:${jeedomPort}`;
});

afterAll(() => {
    jeedom.closeAllConnections();
    jeedom.close();
});

// ─── App fixture ────────────────────────────────────────────────────────────

const tmpDirs: string[] = [];
const servers: http.Server[] = [];

function makeDist(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'easydash-dist-'));
    tmpDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'assets'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>EasyDash</title><div id="root"></div>');
    fs.writeFileSync(path.join(dir, 'assets', 'app-3f9a1c.js'), 'console.log("app")');
    fs.writeFileSync(path.join(dir, 'sw.js'), '// sw');
    return dir;
}

interface Started {
    port: number;
    config: ServerConfig;
    sent: Array<{ endpoint: string; payload: any; options: any }>;
    pushStore: ReturnType<typeof createApp>['pushStore'];
    purgeStaleLegacyDevices: () => void;
}

async function startApp(
    env: Record<string, string> = {},
    tweak: (c: ServerConfig) => void = () => {},
    deps: Partial<AppDependencies> = {},
    options: { staticFrontend?: boolean } = {},
): Promise<Started> {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'easydash-cwd-'));
    tmpDirs.push(cwd);
    const config = loadConfig({ NODE_ENV: 'production', PORT: '3000', ...env }, cwd);
    tweak(config);
    const sent: Started['sent'] = [];
    const failing = new Map<string, number>();
    const app = createApp(config, {
        logger: silent,
        isAllowedPushEndpoint: async (endpoint) => endpoint.startsWith('https://push.example/'),
        sendPush: async (subscription, payload, opts) => {
            const status = failing.get(subscription.endpoint);
            if (status) throw Object.assign(new Error('push failed'), { statusCode: status });
            sent.push({ endpoint: subscription.endpoint, payload: JSON.parse(payload), options: opts });
            return {};
        },
        ...deps,
    });
    if (options.staticFrontend !== false) attachStaticFrontend(app.app, makeDist(), silent);
    const server = http.createServer(app.app);
    servers.push(server);
    const port = await listen(server);
    (sent as any).failing = failing;
    return { port, config, sent, pushStore: app.pushStore, purgeStaleLegacyDevices: app.purgeStaleLegacyDevices };
}

afterEach(() => {
    for (const s of servers.splice(0)) {
        s.closeAllConnections();
        s.close();
    }
});

afterAll(() => {
    for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const proxy = (port: number, json: unknown, headers: Record<string, string> = {}) =>
    request(port, '/api/proxy', { json, headers });

// ─── Static front-end & headers ─────────────────────────────────────────────

describe('front-end and security headers', () => {
    it('serves the health check', async () => {
        const { port } = await startApp();
        const res = await request(port, '/health');
        expect(res.status).toBe(200);
        expect(res.text).toBe('OK');
    });

    it('serves index.html without cache and with a strict production CSP', async () => {
        const { port } = await startApp();
        const res = await request(port, '/');
        expect(res.status).toBe(200);
        expect(res.text).toContain('EasyDash');
        expect(res.headers['cache-control']).toBe('no-cache');
        expect(res.headers['x-frame-options']).toBe('DENY');
        expect(res.headers['x-powered-by']).toBeUndefined();
        const csp = String(res.headers['content-security-policy']);
        const scriptSrc = csp.split(';').find(d => d.trim().startsWith('script-src')) || '';
        expect(scriptSrc).not.toContain("'unsafe-inline'");
        expect(csp).toContain("frame-ancestors 'none'");
        // Local Jeedom over plain HTTP stays reachable from a page served over HTTP
        expect(csp).toContain('connect-src \'self\' https: http: wss: ws:');
    });

    it("keeps 'unsafe-inline' scripts in development (Vite React refresh)", async () => {
        const { port } = await startApp({ NODE_ENV: 'development' }, undefined, undefined, { staticFrontend: false });
        const res = await request(port, '/health');
        const scriptSrc = String(res.headers['content-security-policy']).split(';').find(d => d.trim().startsWith('script-src'));
        expect(scriptSrc).toContain("'unsafe-inline'");
    });

    it('caches hashed assets for a year', async () => {
        const { port } = await startApp();
        const res = await request(port, '/assets/app-3f9a1c.js');
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toContain('max-age=31536000');
        expect(res.headers['cache-control']).toContain('immutable');
    });

    it('answers 404 for a missing chunk instead of index.html (new deployment detection)', async () => {
        const { port } = await startApp();
        const res = await request(port, '/assets/old-chunk.js');
        expect(res.status).toBe(404);
        expect(res.text).not.toContain('EasyDash');
    });

    it('falls back to index.html for client routes, and to a JSON 404 for unknown API routes', async () => {
        const { port } = await startApp();
        expect((await request(port, '/privacy')).text).toContain('EasyDash');
        const api = await request(port, '/api/does-not-exist');
        expect(api.status).toBe(404);
        expect(api.json()).toEqual({ error: 'Not found' });
    });
});

// ─── Jeedom proxy ───────────────────────────────────────────────────────────

describe('/api/proxy', () => {
    it('relays JSON-RPC to a local Jeedom over plain HTTP (self-hosted default)', async () => {
        const { port } = await startApp();
        const res = await proxy(port, { url: `${jeedomBase}/core/api/jeeApi.php`, method: 'POST', body: { jsonrpc: '2.0', method: 'ping', params: { apikey: 'K' }, id: 1 } });
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toContain('application/json');
        expect(res.json().result).toEqual({ method: 'ping', hasKey: true });
    });

    it('never serves upstream content as HTML', async () => {
        const { port } = await startApp();
        const res = await proxy(port, { url: `${jeedomBase}/core/api/jeeApi.php?apikey=K&type=cmd&id=1`, method: 'GET' });
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('text/plain; charset=utf-8');
        expect(res.headers['cache-control']).toBe('no-store');
    });

    it('only relays the Jeedom API, with GET or POST', async () => {
        const { port } = await startApp();
        expect((await proxy(port, { url: `${jeedomBase}/login.html`, method: 'GET' })).status).toBe(403);
        expect((await proxy(port, { url: `${jeedomBase}/core/api/jeeApi.php`, method: 'DELETE' })).status).toBe(405);
        expect((await proxy(port, {})).status).toBe(400);
        expect((await proxy(port, { url: 'not a url' })).status).toBe(400);
    });

    it('refuses cloud metadata endpoints and its own port', async () => {
        const { port } = await startApp();
        expect((await proxy(port, { url: 'http://[::ffff:169.254.169.254]/core/api/jeeApi.php', method: 'GET' })).status).toBe(403);
        expect((await proxy(port, { url: 'http://169.254.169.254/core/api/jeeApi.php', method: 'GET' })).status).toBe(403);
        const selfLoop = await startApp({ PORT: String(jeedomPort) });
        expect((await proxy(selfLoop.port, { url: `${jeedomBase}/core/api/jeeApi.php`, method: 'GET' })).status).toBe(403);
    });

    it('public instance: refuses private networks', async () => {
        const { port } = await startApp({ PROXY_BLOCK_PRIVATE_NETWORKS: 'true' });
        const res = await proxy(port, { url: `${jeedomBase}/core/api/jeeApi.php`, method: 'POST', body: {} });
        expect(res.status).toBe(403);
        expect(res.json().error).toBe('URL not allowed');
    });

    it('applies the origin rules (CSRF), including behind a reverse proxy', async () => {
        const { port } = await startApp({ ALLOWED_ORIGINS: 'https://dash.example.com' });
        const target = { url: `${jeedomBase}/core/api/jeeApi.php`, method: 'POST', body: {} };
        expect((await proxy(port, target, { Origin: 'https://evil.example' })).status).toBe(403);
        expect((await proxy(port, target, { Origin: `http://127.0.0.1:${port}` })).status).toBe(200);
        expect((await proxy(port, target, { Origin: 'https://external.example', 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200);
        expect((await proxy(port, target, { Origin: 'https://easydash.example.org', 'X-Forwarded-Host': 'easydash.example.org' })).status).toBe(200);
        expect((await proxy(port, target, { Origin: 'https://dash.example.com' })).status).toBe(200);
        expect((await proxy(port, target)).status).toBe(200); // no Origin: CLI tools
    });

    it('does not follow redirects and explains them without leaking the API key', async () => {
        const { port } = await startApp();
        const res = await proxy(port, { url: `${jeedomBase}/redirect/core/api/jeeApi.php`, method: 'GET' });
        expect(res.status).toBe(502);
        expect(res.json().error).toContain('https://jeedom.example.com/core/api/jeeApi.php');
        expect(res.text).not.toContain('SECRET');
    });

    it('caps the response size and the total duration', async () => {
        const { port } = await startApp({ PROXY_MAX_RESPONSE_MB: '1' }, c => { c.proxyTimeoutMs = 300; });
        const big = await proxy(port, { url: `${jeedomBase}/big/core/api/jeeApi.php`, method: 'GET' });
        expect(big.status).toBe(502);
        expect(big.json().error).toMatch(/too large/);
        const t0 = Date.now();
        const endless = await proxy(port, { url: `${jeedomBase}/never-ends/core/api/jeeApi.php`, method: 'GET' });
        expect(endless.status).toBe(504);
        expect(Date.now() - t0).toBeLessThan(3000);
    });

    it('rate-limits per client IP (behind a trusted reverse proxy)', async () => {
        const { port } = await startApp({ PROXY_RATE_LIMIT_PER_MIN: '3' });
        const target = { url: `${jeedomBase}/core/api/jeeApi.php`, method: 'POST', body: {} };
        const asClient = (ip: string) => proxy(port, target, { 'X-Forwarded-For': ip });
        for (let i = 0; i < 3; i++) expect((await asClient('203.0.113.7')).status).toBe(200);
        expect((await asClient('203.0.113.7')).status).toBe(429);
        expect((await asClient('203.0.113.8')).status).toBe(200); // another household is not affected
    });

    it('limits concurrent upstream requests', async () => {
        const { port } = await startApp({ PROXY_MAX_CONCURRENT: '1' });
        const slow = { url: `${jeedomBase}/slow/core/api/jeeApi.php`, method: 'GET' };
        const [a, b] = await Promise.all([proxy(port, slow), new Promise<HttpResult>(r => setTimeout(() => r(proxy(port, slow)), 50))]);
        expect([a.status, b.status].sort()).toEqual([200, 503]);
    });
});

// ─── Camera proxy ───────────────────────────────────────────────────────────

describe('/api/camera', () => {
    const camera = (port: number, url: string) => request(port, '/api/camera', { json: { url } });

    it('returns a snapshot image', async () => {
        const { port } = await startApp();
        const res = await camera(port, `${jeedomBase}/snapshot.jpg`);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('image/jpeg');
        expect(res.headers['cache-control']).toContain('no-store');
        expect(res.body.length).toBe(4);
    });

    it('refuses an MJPEG stream immediately instead of buffering it forever', async () => {
        const { port } = await startApp();
        const t0 = Date.now();
        const res = await camera(port, `${jeedomBase}/mjpeg`);
        expect(res.status).toBe(502);
        expect(res.json().error).toMatch(/MJPEG/);
        expect(Date.now() - t0).toBeLessThan(2000);
    });

    it('refuses anything that is not an image and forwards upstream errors', async () => {
        const { port } = await startApp();
        expect((await camera(port, `${jeedomBase}/login.html`)).status).toBe(502);
        expect((await camera(port, `${jeedomBase}/missing.jpg`)).status).toBe(404);
        expect((await camera(port, 'http://169.254.169.254/latest/meta-data/')).status).toBe(403);
    });
});

// ─── Web Push ───────────────────────────────────────────────────────────────

const VAPID = { VAPID_PUBLIC_KEY: 'test-public-key', VAPID_PRIVATE_KEY: 'test-private-key', PUSH_SECRET: 'test-token' };
const AUTH = { Authorization: 'Bearer test-token' };
const SCOPE_A = 'a'.repeat(64);
const SCOPE_B = 'b'.repeat(64);
const subscription = (endpoint: string) => ({ endpoint, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQ', auth: 'tBHItJI5svbpez7KI4CCXg' } });
const subscribe = (port: number, endpoint: string, scope: string | undefined, headers: Record<string, string> = {}) =>
    request(port, '/api/push/subscribe', { json: { subscription: subscription(endpoint), deviceName: 'device', scope }, headers });
const devices = async (port: number, scope: string) =>
    (await request(port, '/api/push/devices', { headers: { ...AUTH, 'X-Push-Scope': scope } })).json();

describe('web push', () => {
    it('is disabled without VAPID keys', async () => {
        const { port } = await startApp();
        expect((await request(port, '/api/push/vapid-public-key')).status).toBe(503);
        expect((await subscribe(port, 'https://push.example/1', SCOPE_A)).status).toBe(503);
    });

    it('returns the public key and the server token', async () => {
        const { port } = await startApp(VAPID);
        expect((await request(port, '/api/push/vapid-public-key')).json()).toEqual({ publicKey: 'test-public-key', token: 'test-token' });
    });

    it('validates subscriptions', async () => {
        const { port } = await startApp(VAPID);
        expect((await subscribe(port, 'https://push.example/1', undefined)).status).toBe(400);
        expect((await subscribe(port, 'https://push.example/1', 'not-a-scope')).status).toBe(400);
        expect((await subscribe(port, 'http://push.example/1', SCOPE_A)).status).toBe(400);
        expect((await subscribe(port, 'https://other.example/1', SCOPE_A)).json().error).toBe('Push endpoint not allowed');
        const bad = await request(port, '/api/push/subscribe', { json: { subscription: { endpoint: 'https://push.example/x' }, scope: SCOPE_A } });
        expect(bad.status).toBe(400);
    });

    it('refuses private and loopback push endpoints with the default validator', async () => {
        const { port } = await startApp(VAPID, undefined, { isAllowedPushEndpoint: undefined });
        expect((await subscribe(port, 'https://192.168.1.1/push', SCOPE_A)).status).toBe(400);
        expect((await subscribe(port, 'https://127.0.0.1/push', SCOPE_A)).status).toBe(400);
    });

    it('gives distinct ids to two devices of the same push service and upserts existing ones', async () => {
        const { port } = await startApp(VAPID);
        const phone = (await subscribe(port, 'https://push.example/fcm/send/phone', SCOPE_A)).json().id;
        const tablet = (await subscribe(port, 'https://push.example/fcm/send/tablet', SCOPE_A)).json().id;
        expect(phone).not.toBe(tablet);
        expect(phone).toBe(computeDeviceId('https://push.example/fcm/send/phone'));
        // Re-registering the same device is an upsert, never rate-limited (sync at every app start)
        for (let i = 0; i < 15; i++) expect((await subscribe(port, 'https://push.example/fcm/send/phone', SCOPE_A)).json().id).toBe(phone);
        expect(await devices(port, SCOPE_A)).toHaveLength(2);
    });

    it('rate-limits new devices per IP and caps the devices of a household', async () => {
        const { port } = await startApp({ ...VAPID, PUSH_MAX_DEVICES_PER_SCOPE: '2' });
        expect((await subscribe(port, 'https://push.example/1', SCOPE_A)).status).toBe(200);
        expect((await subscribe(port, 'https://push.example/2', SCOPE_A)).status).toBe(200);
        expect((await subscribe(port, 'https://push.example/3', SCOPE_A)).json().error).toMatch(/household/);

        const other = await startApp(VAPID);
        for (let i = 0; i < 10; i++) expect((await subscribe(other.port, `https://push.example/n${i}`, SCOPE_B)).status).toBe(200);
        expect((await subscribe(other.port, 'https://push.example/n10', SCOPE_B)).status).toBe(429);
    });

    it('isolates households: list, delete and test', async () => {
        const { port } = await startApp(VAPID);
        const idA = (await subscribe(port, 'https://push.example/a', SCOPE_A)).json().id;
        await subscribe(port, 'https://push.example/b', SCOPE_B);

        expect((await request(port, '/api/push/devices', { headers: { 'X-Push-Scope': SCOPE_A } })).status).toBe(401);
        expect((await devices(port, SCOPE_A)).map((d: any) => d.id)).toEqual([idA]);

        // Household B cannot delete or test household A's device
        await request(port, `/api/push/subscribe/${idA}`, { method: 'DELETE', headers: { ...AUTH, 'X-Push-Scope': SCOPE_B } });
        expect(await devices(port, SCOPE_A)).toHaveLength(1);
        expect((await request(port, `/api/push/test/${idA}`, { method: 'POST', headers: { ...AUTH, 'X-Push-Scope': SCOPE_B } })).status).toBe(404);

        expect((await request(port, `/api/push/test/${idA}`, { method: 'POST', headers: { ...AUTH, 'X-Push-Scope': SCOPE_A } })).status).toBe(200);
        await request(port, `/api/push/subscribe/${idA}`, { method: 'DELETE', headers: { ...AUTH, 'X-Push-Scope': SCOPE_A } });
        expect(await devices(port, SCOPE_A)).toHaveLength(0);
    });

    it('broadcasts only to the household, drops expired devices and limits the rate', async () => {
        const started = await startApp({ ...VAPID, PUSH_BROADCASTS_PER_HOUR: '2' });
        const { port, sent } = started;
        await subscribe(port, 'https://push.example/a1', SCOPE_A);
        await subscribe(port, 'https://push.example/a2-expired', SCOPE_A);
        await subscribe(port, 'https://push.example/b1', SCOPE_B);
        (sent as any).failing.set('https://push.example/a2-expired', 410);

        const broadcast = (scope: string, headers: Record<string, string> = AUTH) =>
            request(port, '/api/push/broadcast', { json: { title: 'Alerte', body: 'Salon : 31 °C', severity: 'critical', scope }, headers });

        expect((await broadcast(SCOPE_A, {})).status).toBe(401);
        const res = await broadcast(SCOPE_A);
        expect(res.json()).toEqual({ ok: true, sent: 1 });
        expect(sent.map(s => s.endpoint)).toEqual(['https://push.example/a1']);
        expect(sent[0].payload).toEqual({ title: 'Alerte', body: 'Salon : 31 °C', severity: 'critical' });
        expect(sent[0].options.urgency).toBe('high');
        expect((await devices(port, SCOPE_A)).map((d: any) => d.deviceName)).toHaveLength(1); // expired one removed

        expect((await broadcast(SCOPE_A)).status).toBe(200);
        expect((await broadcast(SCOPE_A)).status).toBe(429);
        expect((await broadcast(SCOPE_B)).status).toBe(200); // per-household limit
    });

    it('normalizes an unknown severity', async () => {
        const { port, sent } = await startApp(VAPID);
        await subscribe(port, 'https://push.example/a1', SCOPE_A);
        await request(port, '/api/push/broadcast', { json: { title: 'T', body: 'B', severity: { evil: true }, scope: SCOPE_A }, headers: AUTH });
        expect(sent[0].payload.severity).toBe('info');
    });

    it('migrates legacy subscriptions and purges them after the grace period', async () => {
        const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'easydash-legacy-'));
        tmpDirs.push(cwd);
        const storeFile = path.join(cwd, 'subscriptions.json');
        const legacy = ['https://fcm.googleapis.com/fcm/send/one', 'https://fcm.googleapis.com/fcm/send/two'].map(endpoint => ({
            id: Buffer.from(endpoint).toString('base64').slice(0, 32), // old, colliding formula
            subscription: subscription(endpoint),
            deviceName: 'legacy',
            createdAt: 1,
        }));
        fs.writeFileSync(storeFile, JSON.stringify(legacy));

        const started = await startApp(VAPID, c => { c.push.storeFile = storeFile; });
        expect(started.pushStore.size).toBe(2);
        expect(new Set(started.pushStore.byScopeless().map(d => d.id)).size).toBe(2);

        started.purgeStaleLegacyDevices();
        expect(started.pushStore.size).toBe(2); // still within the grace period

        started.config.push.legacyGraceMs = 0;
        started.pushStore.byScopeless().forEach(d => { d.lastSeenAt = Date.now() - 1000; });
        started.purgeStaleLegacyDevices();
        expect(started.pushStore.size).toBe(0);
    });
});
