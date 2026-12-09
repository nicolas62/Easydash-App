/**
 * Server configuration, read once from the environment.
 * Kept separate from the Express app so that tests can build an app with any config.
 */
import crypto from 'node:crypto';
import path from 'node:path';
import type { TargetPolicy } from './netGuard.js';

export interface PushConfig {
    vapidPublic: string;
    vapidPrivate: string;
    vapidSubject: string;
    /** Token returned by /api/push/vapid-public-key and required by write operations. */
    serverToken: string;
    /** True when the token was generated at startup (no PUSH_SECRET). */
    ephemeralToken: boolean;
    storeFile: string;
    maxSubscriptions: number;
    maxDevicesPerScope: number;
    broadcastsPerHour: number;
    /** Subscriptions created before household scopes existed are purged after this delay. */
    legacyGraceMs: number;
}

export interface ServerConfig {
    port: number;
    isProd: boolean;
    /** Accept self-signed certificates for the Jeedom / camera proxy only. */
    allowInsecureTls: boolean;
    proxyPolicy: TargetPolicy;
    proxyRateLimitPerMin: number;
    proxyMaxResponseBytes: number;
    cameraMaxResponseBytes: number;
    proxyMaxConcurrent: number;
    /** Longer than the longest client timeout (30 s for reboot/update/backup). */
    proxyTimeoutMs: number;
    cameraTimeoutMs: number;
    /** Origins allowed in addition to the request host (reverse proxy rewriting Host…). */
    extraAllowedOrigins: Set<string>;
    trustProxy: boolean | number | string;
    push: PushConfig;
}

export const envBool = (value: string | undefined, fallback = false): boolean =>
    value === undefined || value === '' ? fallback : /^(1|true|yes|on)$/i.test(value);

export const envInt = (value: string | undefined, fallback: number): number => {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : fallback;
};

export function parseTrustProxy(raw: string | undefined): boolean | number | string {
    const value = (raw ?? '').trim();
    if (!value) return 'loopback, linklocal, uniquelocal';
    if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true';
    if (/^\d+$/.test(value)) return Number(value);
    return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, cwd: string = process.cwd()): ServerConfig {
    const port = Number(env.PORT) || 3000;
    return {
        port,
        isProd: (env.NODE_ENV || 'development') === 'production',
        allowInsecureTls: envBool(env.ALLOW_INSECURE_TLS),
        // Private networks stay reachable by default so that a self-hosted EasyDash can talk to
        // a local Jeedom over plain HTTP. Public instances set PROXY_BLOCK_PRIVATE_NETWORKS=true.
        proxyPolicy: { blockPrivateNetworks: envBool(env.PROXY_BLOCK_PRIVATE_NETWORKS), selfPort: port },
        proxyRateLimitPerMin: envInt(env.PROXY_RATE_LIMIT_PER_MIN, 1200),
        proxyMaxResponseBytes: envInt(env.PROXY_MAX_RESPONSE_MB, 20) * 1024 * 1024,
        cameraMaxResponseBytes: envInt(env.CAMERA_MAX_RESPONSE_MB, 10) * 1024 * 1024,
        proxyMaxConcurrent: envInt(env.PROXY_MAX_CONCURRENT, 64),
        proxyTimeoutMs: 35_000,
        cameraTimeoutMs: 10_000,
        // PUSH_ALLOWED_ORIGIN is kept for backward compatibility
        extraAllowedOrigins: new Set(
            [...(env.ALLOWED_ORIGINS || '').split(','), env.PUSH_ALLOWED_ORIGIN || '']
                .map(o => o.trim().replace(/\/+$/, ''))
                .filter(Boolean),
        ),
        trustProxy: parseTrustProxy(env.TRUST_PROXY),
        push: {
            vapidPublic: env.VAPID_PUBLIC_KEY || '',
            vapidPrivate: env.VAPID_PRIVATE_KEY || '',
            vapidSubject: env.VAPID_SUBJECT || 'mailto:admin@easydash.local',
            serverToken: env.PUSH_SECRET || crypto.randomBytes(32).toString('hex'),
            ephemeralToken: !env.PUSH_SECRET,
            storeFile: path.join(cwd, 'data', 'subscriptions.json'),
            maxSubscriptions: envInt(env.PUSH_MAX_SUBSCRIPTIONS, 500),
            maxDevicesPerScope: envInt(env.PUSH_MAX_DEVICES_PER_SCOPE, 20),
            broadcastsPerHour: envInt(env.PUSH_BROADCASTS_PER_HOUR, 60),
            legacyGraceMs: 60 * 24 * 3600 * 1000,
        },
    };
}
