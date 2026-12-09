/**
 * Web Push client helpers.
 *
 * Subscriptions are grouped on the server by "scope" (one scope = one household).
 * The scope is derived from the Jeedom API key, so every device configured with the
 * same Jeedom — whether it reaches it through the local HTTP URL or the external
 * HTTPS URL — automatically lands in the same group, while other users of a shared
 * (public) EasyDash server can never see, notify or delete these devices.
 */
import { getSecretApiKey } from './cryptoService';
import { sha256, bytesToHex } from '../utils/sha256';

const PUSH_TOKEN_KEY = 'easydash_push_token';
const DEVICE_ID_KEY = 'easydash_push_device_id';
const SCOPE_PREFIX = 'easydash-push-scope:v1:';

export interface PushDeviceInfo {
    id: string;
    deviceName: string;
    createdAt: number;
    lastSeenAt?: number;
}

export interface PushAlertPayload {
    title: string;
    body: string;
    severity?: 'info' | 'warning' | 'critical';
}

export function isPushSupported(): boolean {
    return typeof window !== 'undefined'
        && 'serviceWorker' in navigator
        && 'PushManager' in window
        && 'Notification' in window;
}

function readSession(key: string): string | null {
    try { return sessionStorage.getItem(key); } catch { return null; }
}

function writeSession(key: string, value: string | null): void {
    try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, value);
    } catch { /* ignore */ }
}

export function getStoredDeviceId(): string | null {
    try { return localStorage.getItem(DEVICE_ID_KEY); } catch { return null; }
}

export function setStoredDeviceId(id: string | null): void {
    try {
        if (id) localStorage.setItem(DEVICE_ID_KEY, id);
        else localStorage.removeItem(DEVICE_ID_KEY);
    } catch { /* ignore */ }
}

/** VAPID public key + server token, or null when push is not configured on the server. */
export async function fetchPushConfig(): Promise<{ publicKey: string; token: string } | null> {
    try {
        const res = await fetch('/api/push/vapid-public-key');
        if (!res.ok) return null;
        const data = await res.json();
        if (data?.token) writeSession(PUSH_TOKEN_KEY, data.token);
        return data?.publicKey ? { publicKey: data.publicKey, token: data.token } : null;
    } catch {
        return null;
    }
}

/** Returns the cached server token, or fetches a fresh one. */
export async function getPushToken(): Promise<string | null> {
    const cached = readSession(PUSH_TOKEN_KEY);
    if (cached) return cached;
    const config = await fetchPushConfig();
    return config?.token ?? null;
}

/** Household scope: SHA-256 of the Jeedom API key (never sent to the server in clear). */
export async function computePushScope(apiKey: string = getSecretApiKey()): Promise<string | null> {
    const key = (apiKey || '').trim();
    if (!key) return null;
    const data = new TextEncoder().encode(SCOPE_PREFIX + key);
    if (globalThis.crypto?.subtle) {
        const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
        return bytesToHex(new Uint8Array(digest));
    }
    // Plain HTTP on the LAN: no Web Crypto, use the JS implementation
    return bytesToHex(sha256(data));
}

/** fetch() with token + scope headers; retries once with a fresh token after a server restart. */
async function pushFetch(url: string, scope: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const token = await getPushToken();
    const res = await fetch(url, {
        ...init,
        headers: {
            ...(init.headers as Record<string, string> ?? {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'X-Push-Scope': scope,
        },
    });
    if (res.status === 401 && retry) {
        writeSession(PUSH_TOKEN_KEY, null);
        return pushFetch(url, scope, init, false);
    }
    return res;
}

/** Registers (or refreshes) a browser subscription on the server. Returns the device id. */
export async function registerSubscription(subscription: PushSubscription, scope: string): Promise<string> {
    const res = await pushFetch('/api/push/subscribe', scope, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            subscription: subscription.toJSON(),
            deviceName: navigator.userAgent.slice(0, 120),
            scope,
        }),
    });
    if (!res.ok) throw new Error(`Enregistrement push refusé (HTTP ${res.status})`);
    const { id } = await res.json();
    setStoredDeviceId(id);
    return id;
}

/**
 * Re-registers the existing browser subscription (idempotent upsert, not rate-limited).
 * Migrates devices subscribed with older versions and heals a reset server store.
 */
export async function syncSubscription(): Promise<void> {
    if (!isPushSupported() || Notification.permission !== 'granted') return;
    try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg) return;
        const sub = await reg.pushManager.getSubscription();
        if (!sub) {
            setStoredDeviceId(null);
            return;
        }
        const scope = await computePushScope();
        if (!scope) return;
        await registerSubscription(sub, scope);
    } catch (e) {
        console.warn('[push] synchronisation impossible :', e);
    }
}

/** Removes this device's subscription from the browser and from the server. */
export async function unsubscribeCurrentDevice(): Promise<void> {
    const id = getStoredDeviceId();
    const scope = await computePushScope();
    if (id && scope) {
        await pushFetch(`/api/push/subscribe/${encodeURIComponent(id)}`, scope, { method: 'DELETE' }).catch(() => undefined);
    }
    if (isPushSupported()) {
        try {
            const reg = await navigator.serviceWorker.getRegistration();
            const sub = await reg?.pushManager.getSubscription();
            if (sub) await sub.unsubscribe();
        } catch { /* ignore */ }
    }
    setStoredDeviceId(null);
}

/** Sends an alert to every device of the household (works from any device, even over HTTP). */
export async function broadcastAlert(payload: PushAlertPayload): Promise<void> {
    const scope = await computePushScope();
    if (!scope) return;
    try {
        await pushFetch('/api/push/broadcast', scope, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...payload, scope }),
        });
    } catch { /* fire-and-forget */ }
}

export async function sendTestNotification(deviceId: string): Promise<boolean> {
    const scope = await computePushScope();
    if (!scope) return false;
    try {
        const res = await pushFetch(`/api/push/test/${encodeURIComponent(deviceId)}`, scope, { method: 'POST' });
        return res.ok;
    } catch {
        return false;
    }
}

export async function fetchDevices(): Promise<PushDeviceInfo[]> {
    const scope = await computePushScope();
    if (!scope) return [];
    try {
        const res = await pushFetch('/api/push/devices', scope);
        return res.ok ? res.json() : [];
    } catch {
        return [];
    }
}
