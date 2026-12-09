/**
 * EasyDash HTTP application (Express), without any side effect on import:
 * the entry point (src/server.ts) and the integration tests both build it with createApp().
 */
import express from 'express';
import path from 'node:path';
import https from 'node:https';
import fs from 'node:fs';
import webpush from 'web-push';
import { upstreamRequest, UpstreamError, redactUrl, createSafeLookup } from './netGuard.js';
import {
    PushStore,
    PushDevice,
    computeDeviceId,
    isValidScope,
    normalizeSeverity,
    validateSubscriptionShape,
    isAllowedPushEndpoint as defaultIsAllowedPushEndpoint,
} from './push.js';
import type { ServerConfig } from './config.js';

type Logger = Pick<Console, 'log' | 'info' | 'warn' | 'error'>;

export interface PushPayload {
    title: string;
    body: string;
    severity: string;
}

export interface AppDependencies {
    /** Sends one Web Push message. Defaults to web-push; replaced by a fake in tests. */
    sendPush?: (subscription: webpush.PushSubscription, payload: string, options: webpush.RequestOptions) => Promise<unknown>;
    /** Validates the endpoint of a new subscription. Defaults to "public HTTPS host" (DNS check). */
    isAllowedPushEndpoint?: (endpoint: string) => Promise<boolean>;
    logger?: Logger;
}

export interface EasyDashApp {
    app: express.Express;
    pushStore: PushStore;
    pushEnabled: boolean;
    purgeStaleLegacyDevices: () => void;
}

/** Builds the Content-Security-Policy header. */
export function contentSecurityPolicy(isProd: boolean): string {
    // - Production: no 'unsafe-inline' scripts (Vite dev needs it for the React refresh preamble)
    // - connect-src / img-src allow http: and ws: so that a local Jeedom (plain HTTP) keeps
    //   working when EasyDash itself is served over HTTP on the LAN
    const scriptSrc = [
        "script-src 'self'",
        ...(isProd ? [] : ["'unsafe-inline'"]),
        'https://www.googletagmanager.com',
        'https://www.google-analytics.com',
        'https://accounts.google.com/gsi/client',
    ].join(' ');
    return [
        "default-src 'self'",
        scriptSrc,
        "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
        "font-src 'self'",
        "img-src 'self' data: blob: https: http:",
        "connect-src 'self' https: http: wss: ws:",
        "frame-src https://accounts.google.com",
        "frame-ancestors 'none'",
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
    ].join('; ');
}

export function createApp(config: ServerConfig, deps: AppDependencies = {}): EasyDashApp {
    const log: Logger = deps.logger ?? console;
    const isAllowedPushEndpoint = deps.isAllowedPushEndpoint ?? defaultIsAllowedPushEndpoint;
    const push = config.push;

    // ── Rate limiter (in memory, per app instance) ─────────────────────────────
    const rateBuckets = new Map<string, { count: number; resetAt: number }>();
    const checkRateLimit = (key: string, maxPerWindow: number, windowMs: number): boolean => {
        const now = Date.now();
        if (rateBuckets.size > 5000) {
            for (const [k, v] of rateBuckets.entries()) {
                if (now > v.resetAt) rateBuckets.delete(k);
            }
        }
        const bucket = rateBuckets.get(key);
        if (!bucket || now > bucket.resetAt) {
            rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
            return true;
        }
        if (bucket.count >= maxPerWindow) return false;
        bucket.count++;
        return true;
    };

    /**
     * CSRF / origin guard. Browsers always send Origin on cross-site requests.
     * Accepted: no Origin (CLI tools — rate limited), `Sec-Fetch-Site: same-origin`
     * (reliable even behind a reverse proxy that rewrites Host), Origin matching Host or
     * X-Forwarded-Host, or an origin listed in ALLOWED_ORIGINS.
     */
    const isAllowedOrigin = (req: any): boolean => {
        const origin: string | undefined = req.headers['origin'];
        if (!origin) return true;
        if (req.headers['sec-fetch-site'] === 'same-origin') return true;
        let originHost: string;
        try {
            originHost = new URL(origin).host.toLowerCase();
        } catch {
            return false;
        }
        const hosts = [req.headers['host'], ...String(req.headers['x-forwarded-host'] || '').split(',')]
            .map(h => String(h || '').trim().toLowerCase())
            .filter(Boolean);
        if (hosts.includes(originHost)) return true;
        return config.extraAllowedOrigins.has(origin.replace(/\/+$/, ''));
    };

    const hasPushToken = (req: any): boolean => req.headers['authorization'] === `Bearer ${push.serverToken}`;

    const getScope = (req: any): string | null => {
        const scope = req.headers['x-push-scope'] ?? req.body?.scope;
        return isValidScope(scope) ? scope : null;
    };

    let upstreamInFlight = 0;

    const sendUpstreamError = (res: any, e: unknown, url: string, tag: string) => {
        if (e instanceof UpstreamError) {
            switch (e.code) {
                case 'blocked':
                    log.warn(`[${tag}] Requête bloquée vers une destination non autorisée : ${redactUrl(url)}`);
                    return res.status(403).json({ error: 'URL not allowed' });
                case 'timeout':
                    return res.status(504).json({ error: 'Upstream timeout' });
                case 'too_large':
                    return res.status(502).json({ error: 'Upstream response too large' });
                default:
                    return res.status(502).json({ error: e.message });
            }
        }
        log.error(`[${tag}] Erreur inattendue :`, e);
        return res.status(502).json({ error: 'Upstream error' });
    };

    const redirectError = (status: number, location: string | undefined, baseUrl: string): string => {
        let target = '';
        try {
            if (location) target = redactUrl(new URL(location, baseUrl).toString());
        } catch { /* ignore */ }
        return `Redirection ${status}${target ? ` vers ${target}` : ''} non suivie : indiquez directement l'URL finale dans les paramètres.`;
    };

    // ── Web Push ───────────────────────────────────────────────────────────────
    const pushEnabled = !!(push.vapidPublic && push.vapidPrivate);
    let sendPush = deps.sendPush;
    if (pushEnabled && !sendPush) {
        webpush.setVapidDetails(push.vapidSubject, push.vapidPublic, push.vapidPrivate);
        // Push services are always public: refuse private addresses at connection time too
        const pushAgent = new https.Agent({
            keepAlive: true,
            lookup: createSafeLookup(443, { blockPrivateNetworks: true, selfPort: -1 }) as any,
        });
        sendPush = (subscription, payload, options) => webpush.sendNotification(subscription, payload, { ...options, agent: pushAgent });
    }

    const pushStore = new PushStore(push.storeFile);
    pushStore.load();

    const sendToDevice = (device: PushDevice, payload: PushPayload) => {
        const critical = payload.severity === 'critical';
        return sendPush!(device.subscription, JSON.stringify(payload), {
            TTL: critical ? 24 * 3600 : 6 * 3600, // an alert delivered days later is useless
            urgency: critical ? 'high' : 'normal',
            timeout: 10_000,
        });
    };

    const broadcastPush = async (scope: string, payload: PushPayload): Promise<number> => {
        const devices = pushStore.byScope(scope);
        const dead: string[] = [];
        let sent = 0;
        await Promise.allSettled(devices.map(async device => {
            try {
                await sendToDevice(device, payload);
                sent++;
            } catch (err: any) {
                if (err?.statusCode === 404 || err?.statusCode === 410) dead.push(device.id); // expired
            }
        }));
        if (dead.length > 0) pushStore.deleteMany(dead);
        return sent;
    };

    // Subscriptions created before household scopes existed are kept for a grace period so
    // that their device can re-register (done automatically when the app is opened).
    const purgeStaleLegacyDevices = (): void => {
        const limit = Date.now() - push.legacyGraceMs;
        const stale = pushStore.byScopeless().filter(d => (d.lastSeenAt ?? d.createdAt) < limit).map(d => d.id);
        if (stale.length > 0) {
            pushStore.deleteMany(stale);
            log.log(`[push] ${stale.length} ancien(s) abonnement(s) sans foyer supprimé(s)`);
        }
    };

    // ── Express ────────────────────────────────────────────────────────────────
    const app = express();
    app.disable('x-powered-by');
    app.set('trust proxy', config.trustProxy);

    const csp = contentSecurityPolicy(config.isProd);
    app.use((_req, res, next) => {
        // Allow OAuth popups (Google Drive)
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
        // Prevent clickjacking
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
        res.setHeader('Content-Security-Policy', csp);
        next();
    });

    app.get('/health', (_req, res) => {
        res.status(200).send('OK');
    });

    app.use(express.json({ limit: '512kb' }));

    // Proxy HTTP → Jeedom (CORS bypass for external access, or LAN access from a
    // self-hosted instance). Only the Jeedom API endpoint can be proxied.
    app.post('/api/proxy', async (req: any, res: any) => {
        if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'Origin not allowed' });
        if (!checkRateLimit(`proxy:${req.ip}`, config.proxyRateLimitPerMin, 60_000)) {
            return res.status(429).json({ error: 'Too many requests' });
        }

        const { url, method = 'POST', body } = req.body || {};
        if (!url || typeof url !== 'string' || url.length > 8192) return res.status(400).json({ error: 'Missing url' });
        const verb = String(method).toUpperCase();
        if (verb !== 'GET' && verb !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

        let pathname = '';
        try { pathname = new URL(url).pathname; } catch { return res.status(400).json({ error: 'Invalid url' }); }
        if (!/\/jeeApi\.php$/i.test(pathname)) {
            return res.status(403).json({ error: 'Only the Jeedom API (jeeApi.php) can be proxied' });
        }

        if (upstreamInFlight >= config.proxyMaxConcurrent) return res.status(503).json({ error: 'Server busy' });
        upstreamInFlight++;
        try {
            const upstream = await upstreamRequest(url, {
                method: verb as 'GET' | 'POST',
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'EasyDash-Proxy',
                    ...(verb === 'POST' ? { 'Content-Type': 'application/json' } : {}),
                },
                body: verb === 'POST' && body !== undefined ? JSON.stringify(body) : undefined,
                timeoutMs: config.proxyTimeoutMs,
                maxBytes: config.proxyMaxResponseBytes,
                policy: config.proxyPolicy,
                allowInsecureTls: config.allowInsecureTls,
            });

            if (upstream.status >= 300 && upstream.status < 400) {
                return res.status(502).json({ error: redirectError(upstream.status, upstream.headers.location, url) });
            }
            const contentType = String(upstream.headers['content-type'] || '');
            res.status(upstream.status);
            // Never serve upstream content as HTML from our origin
            res.setHeader('Content-Type', contentType.includes('json') ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.send(upstream.body);
        } catch (e) {
            sendUpstreamError(res, e, url, 'proxy');
        } finally {
            upstreamInFlight--;
        }
    });

    // Camera proxy — fetches a snapshot server-side so the API key never appears in the
    // browser DOM or cache. Snapshots only: MJPEG streams are refused (they never end).
    app.post('/api/camera', async (req: any, res: any) => {
        if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'Origin not allowed' });
        if (!checkRateLimit(`proxy:${req.ip}`, config.proxyRateLimitPerMin, 60_000)) {
            return res.status(429).json({ error: 'Too many requests' });
        }
        const { url } = req.body || {};
        if (!url || typeof url !== 'string' || url.length > 8192) return res.status(400).json({ error: 'Missing url' });

        if (upstreamInFlight >= config.proxyMaxConcurrent) return res.status(503).json({ error: 'Server busy' });
        upstreamInFlight++;
        try {
            const upstream = await upstreamRequest(url, {
                method: 'GET',
                headers: { 'Accept': 'image/*', 'User-Agent': 'EasyDash-Proxy' },
                timeoutMs: config.cameraTimeoutMs,
                maxBytes: config.cameraMaxResponseBytes,
                policy: config.proxyPolicy,
                allowInsecureTls: config.allowInsecureTls,
                onHeaders: (_status, headers) => {
                    const ct = String(headers['content-type'] || '').toLowerCase();
                    if (ct.startsWith('multipart/')) {
                        throw new UpstreamError('Flux MJPEG non supporté par le proxy : utilisez une URL de capture (snapshot) ou désactivez le mode proxy pour ce flux.', 'rejected');
                    }
                },
            });

            if (upstream.status >= 300 && upstream.status < 400) {
                return res.status(502).json({ error: redirectError(upstream.status, upstream.headers.location, url) });
            }
            if (upstream.status >= 400) {
                return res.status(upstream.status).json({ error: `Camera HTTP ${upstream.status}` });
            }
            const contentType = String(upstream.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
            const isRasterImage = /^image\/(jpeg|jpg|pjpeg|png|gif|webp|bmp|avif|x-ms-bmp)$/.test(contentType);
            if (!isRasterImage && contentType !== '' && contentType !== 'application/octet-stream') {
                return res.status(502).json({ error: "La caméra n'a pas renvoyé une image" });
            }
            res.setHeader('Content-Type', isRasterImage ? contentType : 'application/octet-stream');
            res.setHeader('Cache-Control', 'no-store, no-cache');
            res.send(upstream.body);
        } catch (e) {
            sendUpstreamError(res, e, url, 'camera');
        } finally {
            upstreamInFlight--;
        }
    });

    // ── Push subscription endpoints ───────────────────────────────────────────
    // Every operation is restricted to the caller's household scope (X-Push-Scope header
    // or `scope` body field): a shared server never mixes devices of different users.

    // Public endpoint — returns VAPID public key and the server token
    app.get('/api/push/vapid-public-key', (_req: any, res: any) => {
        if (!pushEnabled) return res.status(503).json({ error: 'Push not configured' });
        res.json({ publicKey: push.vapidPublic, token: push.serverToken });
    });

    // Subscribe / refresh (idempotent upsert). Only NEW devices are rate-limited.
    app.post('/api/push/subscribe', async (req: any, res: any) => {
        if (!pushEnabled) return res.status(503).json({ error: 'Push not configured' });
        if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'Origin not allowed' });

        const scope = getScope(req);
        if (!scope) return res.status(400).json({ error: 'Missing or invalid scope' });
        const { subscription, deviceName } = req.body || {};
        const shapeError = validateSubscriptionShape(subscription);
        if (shapeError) return res.status(400).json({ error: shapeError });

        const id = computeDeviceId(subscription.endpoint);
        const existing = pushStore.get(id);
        const now = Date.now();

        if (!existing) {
            if (!checkRateLimit(`sub:${req.ip}`, 10, 3_600_000)) {
                return res.status(429).json({ error: 'Too many subscription requests' });
            }
            if (pushStore.size >= push.maxSubscriptions) {
                return res.status(429).json({ error: 'Subscription limit reached' });
            }
            if (!(await isAllowedPushEndpoint(subscription.endpoint))) {
                return res.status(400).json({ error: 'Push endpoint not allowed' });
            }
        }
        if ((!existing || existing.scope !== scope) && pushStore.countByScope(scope) >= push.maxDevicesPerScope) {
            return res.status(429).json({ error: 'Too many devices for this household' });
        }

        pushStore.upsert({
            id,
            subscription: {
                endpoint: subscription.endpoint,
                keys: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth },
            },
            deviceName: String(deviceName || 'Unknown device').slice(0, 120),
            createdAt: existing?.createdAt ?? now,
            lastSeenAt: now,
            scope,
        });
        if (!existing) log.log(`[push] Nouvel appareil abonné : ${id}`);
        res.json({ id });
    });

    // Unsubscribe — token + origin + scope
    app.delete('/api/push/subscribe/:id', (req: any, res: any) => {
        if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'Origin not allowed' });
        if (!hasPushToken(req)) return res.status(401).json({ error: 'Unauthorized' });
        const scope = getScope(req);
        if (!scope) return res.status(400).json({ error: 'Missing or invalid scope' });
        const device = pushStore.get(req.params.id);
        if (device && device.scope === scope) pushStore.delete(device.id);
        res.json({ ok: true }); // idempotent, does not reveal other households' devices
    });

    // Device list — token + scope
    app.get('/api/push/devices', (req: any, res: any) => {
        if (!hasPushToken(req)) return res.status(401).json({ error: 'Unauthorized' });
        const scope = getScope(req);
        if (!scope) return res.status(400).json({ error: 'Missing or invalid scope' });
        res.json(pushStore.byScope(scope).map(d => ({
            id: d.id,
            deviceName: d.deviceName,
            createdAt: d.createdAt,
            lastSeenAt: d.lastSeenAt,
        })));
    });

    // Broadcast to the household — token + origin + scope + per-household rate limit
    app.post('/api/push/broadcast', async (req: any, res: any) => {
        if (!pushEnabled) return res.status(503).json({ error: 'Push not configured' });
        if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'Origin not allowed' });
        if (!hasPushToken(req)) return res.status(401).json({ error: 'Unauthorized' });
        const scope = getScope(req);
        if (!scope) return res.status(400).json({ error: 'Missing or invalid scope' });

        const { title, body, severity } = req.body || {};
        if (!title || !body || typeof title !== 'string' || typeof body !== 'string') {
            return res.status(400).json({ error: 'Missing or invalid title/body' });
        }
        if (!checkRateLimit(`broadcast:${scope}`, push.broadcastsPerHour, 3_600_000)) {
            return res.status(429).json({ error: 'Broadcast rate limit exceeded' });
        }
        const sent = await broadcastPush(scope, {
            title: title.slice(0, 200),
            body: body.slice(0, 500),
            severity: normalizeSeverity(severity),
        });
        res.json({ ok: true, sent });
    });

    // Test notification — token + scope + rate limit
    app.post('/api/push/test/:id', async (req: any, res: any) => {
        if (!pushEnabled) return res.status(503).json({ error: 'Push not configured' });
        if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'Origin not allowed' });
        if (!hasPushToken(req)) return res.status(401).json({ error: 'Unauthorized' });
        const scope = getScope(req);
        if (!scope) return res.status(400).json({ error: 'Missing or invalid scope' });

        if (!checkRateLimit(`test:${req.ip}`, 10, 3_600_000)) {
            return res.status(429).json({ error: 'Too many test requests' });
        }

        const device = pushStore.get(req.params.id);
        if (!device || device.scope !== scope) return res.status(404).json({ error: 'Device not found' });
        try {
            await sendToDevice(device, { title: 'EasyDash Test', body: 'Les notifications push fonctionnent !', severity: 'info' });
            res.json({ ok: true });
        } catch (e: any) {
            if (e?.statusCode === 404 || e?.statusCode === 410) pushStore.delete(device.id);
            res.status(502).json({ error: 'Push service error' });
        }
    });

    // Unknown API routes → JSON 404 (never the SPA index.html)
    app.use('/api', (_req: any, res: any) => {
        res.status(404).json({ error: 'Not found' });
    });

    return { app, pushStore, pushEnabled, purgeStaleLegacyDevices };
}

/** Production front-end: hashed assets cached for a year, SPA fallback to index.html. */
export function attachStaticFrontend(app: express.Express, distPath: string, log: Logger = console): void {
    if (!fs.existsSync(distPath)) {
        log.error(`CRITICAL: 'dist' folder not found at ${distPath}. Did the build fail?`);
    } else {
        log.log(`Serving static files from ${distPath}`);
    }

    // Hashed assets never change. A missing chunk must be a real 404 (not index.html),
    // so that the client can detect a new deployment and reload.
    app.use('/assets', express.static(path.join(distPath, 'assets'), {
        immutable: true,
        maxAge: '1y',
        fallthrough: false,
    }));

    const NO_CACHE_FILES = new Set(['index.html', 'sw.js', 'manifest.webmanifest', 'version.json', 'registerSW.js']);
    app.use(express.static(distPath, {
        setHeaders: (res, filePath) => {
            if (NO_CACHE_FILES.has(path.basename(filePath))) res.setHeader('Cache-Control', 'no-cache');
        },
    }));

    // SPA routing
    app.use((_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distPath, 'index.html'));
    });
}
