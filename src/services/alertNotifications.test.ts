// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchNotification, checkRules } from './alertService';
import type { AlertRule } from '../types';

const rule = (channel: AlertRule['channel'], extra: Partial<AlertRule> = {}): AlertRule => ({
    id: 'r1',
    name: 'Température salon',
    cmdId: '101',
    cmdName: 'Salon',
    cmdUnit: '°C',
    conditionType: 'above',
    threshold: 30,
    severity: 'critical',
    channel,
    enabled: true,
    cooldownMs: 0,
    createdAt: 1,
    ...extra,
});

/** Chrome on Android: the Notification constructor exists but throws. */
function stubAndroidNotification(permission: NotificationPermission = 'granted') {
    const ctor = vi.fn(function () { throw new TypeError("Failed to construct 'Notification': Illegal constructor."); });
    Object.assign(ctor, { permission, requestPermission: vi.fn(async () => permission) });
    vi.stubGlobal('Notification', ctor);
    return ctor;
}

function stubServiceWorker(showNotification: ReturnType<typeof vi.fn> | null) {
    Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: { getRegistration: vi.fn(async () => (showNotification ? { showNotification } : undefined)) },
    });
}

beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete (navigator as any).serviceWorker;
});

describe('alert notifications never break the dashboard', () => {
    it('shows the in-app toast', () => {
        const listener = vi.fn();
        window.addEventListener('easydash:alert', listener);
        dispatchNotification(rule('toast'), 31);
        window.removeEventListener('easydash:alert', listener);
        expect(listener).toHaveBeenCalledTimes(1);
        expect(listener.mock.calls[0][0].detail).toEqual({ title: 'Température salon', body: 'Salon : 31°C (seuil 30°C)', severity: 'critical' });
    });

    it('does nothing when the Notification API does not exist (Safari iOS outside a PWA, HTTP)', () => {
        expect('Notification' in window).toBe(false);
        expect(() => dispatchNotification(rule('notification'), 31)).not.toThrow();
    });

    it('survives the Android "Illegal constructor" error when no service worker is available', async () => {
        const ctor = stubAndroidNotification();
        expect(() => dispatchNotification(rule('notification'), 31)).not.toThrow();
        await vi.waitFor(() => expect(ctor).toHaveBeenCalled());
        await vi.waitFor(() => expect(console.warn).toHaveBeenCalled());
    });

    it('goes through the service worker registration when there is one (Android, installed PWA)', async () => {
        const ctor = stubAndroidNotification();
        const showNotification = vi.fn(async () => undefined);
        stubServiceWorker(showNotification);
        dispatchNotification(rule('both'), 31);
        await vi.waitFor(() => expect(showNotification).toHaveBeenCalledTimes(1));
        expect(showNotification).toHaveBeenCalledWith('Température salon', expect.objectContaining({
            body: 'Salon : 31°C (seuil 30°C)', tag: 'r1', icon: '/pwa-192.png', badge: '/badge-96.png',
        }));
        expect(ctor).not.toHaveBeenCalled();
    });

    it('does not show anything without permission', async () => {
        stubAndroidNotification('denied');
        const showNotification = vi.fn(async () => undefined);
        stubServiceWorker(showNotification);
        dispatchNotification(rule('notification'), 31);
        await new Promise(r => setTimeout(r, 20));
        expect(showNotification).not.toHaveBeenCalled();
    });

    it('still records the alert when the notification fails (no crash loop)', () => {
        stubAndroidNotification();
        const { triggered, historyEntries, newStates } = checkRules([rule('notification')], '101', 31, new Map());
        expect(triggered).toHaveLength(1);
        expect(historyEntries).toHaveLength(1);
        expect(newStates.get('r1')).toMatchObject({ lastValue: 31 });
    });
});
