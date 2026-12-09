// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import nodeCrypto from 'node:crypto';
import { computePushScope, broadcastAlert, fetchDevices, registerSubscription, getStoredDeviceId } from './pushService';
import { setSecretApiKey, clearSecretApiKey } from './cryptoService';

const expectedScope = (key: string) =>
    nodeCrypto.createHash('sha256').update(`easydash-push-scope:v1:${key}`).digest('hex');

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    sessionStorage.clear();
    localStorage.clear();
    clearSecretApiKey();
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('household scope', () => {
    it('is the same on every device using the same Jeedom API key, over HTTPS or HTTP', async () => {
        expect(await computePushScope('cle-jeedom')).toBe(expectedScope('cle-jeedom'));

        const real = globalThis.crypto;
        vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) }); // HTTP on the LAN
        expect(await computePushScope('cle-jeedom')).toBe(expectedScope('cle-jeedom'));
    });

    it('differs between households and is null without an API key', async () => {
        expect(await computePushScope('foyer-a')).not.toBe(await computePushScope('foyer-b'));
        expect(await computePushScope('')).toBeNull();
        expect(await computePushScope()).toBeNull();
    });
});

describe('server calls', () => {
    it('does not broadcast anything without an API key (demo mode)', async () => {
        await broadcastAlert({ title: 'T', body: 'B' });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('broadcasts with the token and the scope, and retries once with a new token after a server restart', async () => {
        setSecretApiKey('cle-jeedom');
        fetchMock
            .mockResolvedValueOnce(json({ publicKey: 'pk', token: 'old-token' }))
            .mockResolvedValueOnce(json({ error: 'Unauthorized' }, 401))
            .mockResolvedValueOnce(json({ publicKey: 'pk', token: 'new-token' }))
            .mockResolvedValueOnce(json({ ok: true, sent: 2 }));

        await broadcastAlert({ title: 'Alerte', body: 'Salon : 31 °C', severity: 'critical' });

        expect(fetchMock).toHaveBeenCalledTimes(4);
        const [, firstTry] = fetchMock.mock.calls[1];
        const [url, retry] = fetchMock.mock.calls[3];
        expect(url).toBe('/api/push/broadcast');
        expect(firstTry.headers.Authorization).toBe('Bearer old-token');
        expect(retry.headers.Authorization).toBe('Bearer new-token');
        expect(retry.headers['X-Push-Scope']).toBe(expectedScope('cle-jeedom'));
        expect(JSON.parse(retry.body)).toEqual({ title: 'Alerte', body: 'Salon : 31 °C', severity: 'critical', scope: expectedScope('cle-jeedom') });
    });

    it('lists the devices of the household only', async () => {
        setSecretApiKey('cle-jeedom');
        sessionStorage.setItem('easydash_push_token', 'tok');
        fetchMock.mockResolvedValueOnce(json([{ id: 'd1', deviceName: 'Téléphone', createdAt: 1 }]));
        expect(await fetchDevices()).toEqual([{ id: 'd1', deviceName: 'Téléphone', createdAt: 1 }]);
        expect(fetchMock.mock.calls[0][1].headers['X-Push-Scope']).toBe(expectedScope('cle-jeedom'));
    });

    it('stores the device id returned when registering a subscription', async () => {
        sessionStorage.setItem('easydash_push_token', 'tok');
        fetchMock.mockResolvedValueOnce(json({ id: 'device-123' }));
        const subscription = { toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'k', auth: 'a' } }) } as unknown as PushSubscription;
        expect(await registerSubscription(subscription, expectedScope('k'))).toBe('device-123');
        expect(getStoredDeviceId()).toBe('device-123');
        expect(JSON.parse(fetchMock.mock.calls[0][1].body).scope).toBe(expectedScope('k'));
    });

    it('reports a refused registration', async () => {
        sessionStorage.setItem('easydash_push_token', 'tok');
        fetchMock.mockResolvedValueOnce(json({ error: 'Too many devices for this household' }, 429));
        const subscription = { toJSON: () => ({}) } as unknown as PushSubscription;
        await expect(registerSubscription(subscription, expectedScope('k'))).rejects.toThrow(/429/);
        expect(getStoredDeviceId()).toBeNull();
    });
});
