// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { renderHook, act, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/pushService', () => ({ unsubscribeCurrentDevice: vi.fn(async () => {}) }));

// Lets a test hold a save right after its key has been encrypted (real encryption, delayed result)
const encryptionGate = vi.hoisted(() => ({
    hold: null as null | { reached: () => void; release: Promise<void> },
}));
vi.mock('../services/cryptoService', async (importOriginal) => {
    const actual = await importOriginal<typeof import('../services/cryptoService')>();
    return {
        ...actual,
        encryptData: async (value: string) => {
            const encrypted = await actual.encryptData(value);
            const hold = encryptionGate.hold;
            if (hold) {
                hold.reached();
                await hold.release;
            }
            return encrypted;
        },
    };
});

import { useSettings } from './useSettings';
import {
    encryptData,
    decryptData,
    getSecretApiKey,
    setSecretApiKey,
    clearSecretApiKey,
    clearSecretImgbbKey,
    resetMasterKeyCache,
} from '../services/cryptoService';
import { unsubscribeCurrentDevice } from '../services/pushService';
import type { AppSettings } from '../types';

const BASE: AppSettings = {
    jeedomUrl: 'http://192.168.1.10',
    apiKey: '',
    refreshInterval: 30_000,
    useDemoMode: false,
    useProxy: false,
    theme: 'dark',
};

const stored = () => JSON.parse(localStorage.getItem('jeedom_settings') || '{}');
const isCipher = (v: unknown) => typeof v === 'string' && /^[0-9a-f]{24}:[0-9a-f]+$/.test(v);

const stubInsecureContext = () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
};

const renderLoaded = async () => {
    const hook = renderHook(() => useSettings());
    await waitFor(() => expect(hook.result.current.isSettingsLoaded).toBe(true));
    return hook;
};

beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    resetMasterKeyCache();
    localStorage.clear();
    sessionStorage.clear();
    clearSecretApiKey();
    clearSecretImgbbKey();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    encryptionGate.hold = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('API key storage', () => {
    it('loads an encrypted key into the in-memory vault, never into React state', async () => {
        localStorage.setItem('jeedom_settings', JSON.stringify({ ...BASE, apiKey: await encryptData('K1') }));
        const { result } = await renderLoaded();
        expect(result.current.settings.apiKey).toBe('');
        expect(result.current.settings.jeedomUrl).toBe('http://192.168.1.10');
        expect(getSecretApiKey()).toBe('K1');
    });

    it('HTTPS: stores a new key encrypted and purges it from React state', async () => {
        const { result } = await renderLoaded();
        act(() => result.current.setSettings(s => ({ ...s, jeedomUrl: 'https://jeedom.example.com', apiKey: 'NEWKEY' })));
        await waitFor(() => expect(isCipher(stored().apiKey)).toBe(true));
        await waitFor(() => expect(result.current.settings.apiKey).toBe(''));
        expect(getSecretApiKey()).toBe('NEWKEY');
        expect(await decryptData(stored().apiKey)).toBe('NEWKEY');
    });

    it('HTTP on the LAN: stores the key with the "plain:" marker and finds it again after a reload', async () => {
        stubInsecureContext();
        const first = await renderLoaded();
        act(() => first.result.current.setSettings(s => ({ ...s, jeedomUrl: 'http://192.168.1.10', apiKey: 'LANKEY' })));
        await waitFor(() => expect(stored().apiKey).toBe('plain:LANKEY'));
        first.unmount();

        clearSecretApiKey();
        await renderLoaded();
        expect(getSecretApiKey()).toBe('LANKEY');
        expect(stored().jeedomUrl).toBe('http://192.168.1.10');
    });

    it('re-encrypts a "plain:" key as soon as Web Crypto is available', async () => {
        localStorage.setItem('jeedom_settings', JSON.stringify({ ...BASE, apiKey: 'plain:OLDKEY' }));
        await renderLoaded();
        await waitFor(() => expect(isCipher(stored().apiKey)).toBe(true));
        expect(await decryptData(stored().apiKey)).toBe('OLDKEY');
    });

    it('keeps the rest of the configuration when the vault is unavailable', async () => {
        const { result } = await renderLoaded();
        globalThis.indexedDB = { open: () => { throw new Error('IndexedDB indisponible'); } } as unknown as IDBFactory;
        resetMasterKeyCache();
        act(() => result.current.setSettings(s => ({ ...s, jeedomUrl: 'https://jeedom.example.com', apiKey: 'K2' })));
        await waitFor(() => expect(stored().jeedomUrl).toBe('https://jeedom.example.com'));
        expect(stored().apiKey).toBe('');
        expect(getSecretApiKey()).toBe('K2'); // still usable during this session
    });
});

describe('configuration import', () => {
    const setup = async (extra: Partial<AppSettings> = {}) => {
        localStorage.setItem('jeedom_settings', JSON.stringify({ ...BASE, ...extra, apiKey: await encryptData('K1') }));
        return renderLoaded();
    };
    const file = (settings: Partial<AppSettings>) => ({ settings: { ...BASE, ...settings } as AppSettings });

    it('never sends the current key to another Jeedom found in a file without key', async () => {
        const { result } = await setup();
        let outcome: ReturnType<typeof result.current.handleImportConfig> | undefined;
        act(() => { outcome = result.current.handleImportConfig(file({ jeedomUrl: 'https://autre-jeedom.example' })); });
        expect(outcome).toEqual({ applied: true, apiKeyCleared: true });
        expect(getSecretApiKey()).toBe('');
        await waitFor(() => expect(stored().apiKey).toBe(''));
    });

    it('keeps the key when the user confirms it is the same Jeedom (local and external URLs)', async () => {
        const { result } = await setup();
        let outcome: any;
        act(() => { outcome = result.current.handleImportConfig(file({ jeedomUrl: 'https://jeedom.example.com' }), { keepApiKey: true }); });
        expect(outcome.apiKeyCleared).toBe(false);
        expect(getSecretApiKey()).toBe('K1');
    });

    it('keeps the key for the same URL written differently', async () => {
        const { result } = await setup();
        let outcome: any;
        act(() => { outcome = result.current.handleImportConfig(file({ jeedomUrl: 'HTTP://192.168.1.10/' })); });
        expect(outcome.apiKeyCleared).toBe(false);
        expect(getSecretApiKey()).toBe('K1');
    });

    it('uses the key contained in the file', async () => {
        const { result } = await setup();
        act(() => { result.current.handleImportConfig(file({ jeedomUrl: 'https://autre-jeedom.example', apiKey: 'FILEKEY' })); });
        expect(getSecretApiKey()).toBe('FILEKEY');
        await waitFor(() => expect(result.current.settings.jeedomUrl).toBe('https://autre-jeedom.example'));
    });

    it('does not remove the admin PIN when the file has none', async () => {
        const { result } = await setup({ dashboardPinHash: 'pbkdf2v2:00:11' });
        act(() => { result.current.handleImportConfig(file({ theme: 'light' })); });
        await waitFor(() => expect(result.current.settings.theme).toBe('light'));
        expect(result.current.settings.dashboardPinHash).toBe('pbkdf2v2:00:11');
    });

    it('ignores invalid settings', async () => {
        const { result } = await setup();
        let outcome: any;
        act(() => { outcome = result.current.handleImportConfig({ settings: { jeedomUrl: 5 } as unknown as AppSettings }); });
        expect(outcome).toEqual({ applied: false, apiKeyCleared: false });
        expect(getSecretApiKey()).toBe('K1');
    });
});

describe('reset', () => {
    it('removes every EasyDash key and the push subscription, but keeps the cookie choice', async () => {
        setSecretApiKey('K1');
        const { result } = await renderLoaded();
        const appKeys = ['jeedom_settings', 'jeedom_widgets', 'jeedom_eqLogics', 'jeedom_alert_rules', 'jeedom_alert_history',
            'easydash_alarm_lockout_w1', 'easydash_push_device_id', 'dashboard_pin_lockout', 'kiosk_mode'];
        appKeys.forEach(k => localStorage.setItem(k, '1'));
        localStorage.setItem('analytics_consent', 'denied');
        localStorage.setItem('other_site_key', 'x');
        sessionStorage.setItem('easydash_push_token', 'tok');

        await act(async () => { await result.current.performResetConfig(); });

        expect(unsubscribeCurrentDevice).toHaveBeenCalledTimes(1);
        appKeys.forEach(k => expect(localStorage.getItem(k), k).toBeNull());
        expect(localStorage.getItem('analytics_consent')).toBe('denied');
        expect(localStorage.getItem('other_site_key')).toBe('x');
        expect(sessionStorage.getItem('easydash_push_token')).toBeNull();
        expect(getSecretApiKey()).toBe('');
    });

    it('a save still encrypting its key cannot bring the configuration back after the reset', async () => {
        const { result } = await renderLoaded();
        let reached!: () => void;
        let release!: () => void;
        const saveIsWaiting = new Promise<void>(r => { reached = r; });
        encryptionGate.hold = { reached, release: new Promise<void>(r => { release = r; }) };

        act(() => result.current.setSettings(s => ({ ...s, jeedomUrl: 'https://jeedom.example.com', apiKey: 'K9' })));
        await saveIsWaiting; // the key is encrypted, the save has not written anything yet

        await act(async () => { await result.current.performResetConfig(); });
        encryptionGate.hold = null;
        release();
        await new Promise(r => setTimeout(r, 0)); // let the pending save run to its end

        expect(localStorage.getItem('jeedom_settings')).toBeNull();
        expect(getSecretApiKey()).toBe('');
    });
});
