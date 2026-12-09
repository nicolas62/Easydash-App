// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    encryptData,
    decryptData,
    needsReencryption,
    isWebCryptoAvailable,
    resetMasterKeyCache,
} from './cryptoService';

const hex = (buf: ArrayBuffer | Uint8Array) =>
    Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');

/** Simulates EasyDash opened over plain HTTP on the LAN: no crypto.subtle. */
const stubInsecureContext = () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
};

beforeEach(() => {
    // Fresh vault (IndexedDB) and fresh in-memory key for every test, like a new browser
    globalThis.indexedDB = new IDBFactory();
    resetMasterKeyCache();
    localStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('secure context (HTTPS / localhost)', () => {
    it('encrypts with AES-GCM and decrypts back', async () => {
        expect(isWebCryptoAvailable()).toBe(true);
        const cipher = await encryptData('cle-api-jeedom');
        expect(cipher).toMatch(/^[0-9a-f]{24}:[0-9a-f]+$/);
        expect(cipher).not.toContain('cle-api-jeedom');
        expect(await decryptData(cipher)).toBe('cle-api-jeedom');
    });

    it('keeps the master key across a page reload (non-extractable key stored in IndexedDB)', async () => {
        const cipher = await encryptData('secret');
        resetMasterKeyCache(); // reload: the key is read back from IndexedDB
        expect(await decryptData(cipher)).toBe('secret');
    });

    it('never creates two master keys on concurrent first encryptions (regression)', async () => {
        const [a, b] = await Promise.all([encryptData('alpha'), encryptData('beta')]);
        resetMasterKeyCache();
        expect(await decryptData(a)).toBe('alpha');
        expect(await decryptData(b)).toBe('beta');
    });

    it('returns an empty string when the vault was lost', async () => {
        const cipher = await encryptData('secret');
        globalThis.indexedDB = new IDBFactory();
        resetMasterKeyCache();
        expect(await decryptData(cipher)).toBe('');
    });

    it('migrates the legacy key stored in localStorage and purges it', async () => {
        const legacyKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
        localStorage.setItem('jeedom_secure_key', JSON.stringify(await crypto.subtle.exportKey('jwk', legacyKey)));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, legacyKey, new TextEncoder().encode('legacy-secret'));

        expect(await decryptData(`${hex(iv)}:${hex(data)}`)).toBe('legacy-secret');
        expect(localStorage.getItem('jeedom_secure_key')).toBeNull();
        resetMasterKeyCache();
        expect(await decryptData(`${hex(iv)}:${hex(data)}`)).toBe('legacy-secret'); // now from IndexedDB
    });

    it('returns legacy plain values (no separator) unchanged', async () => {
        expect(await decryptData('cleEnClairAncienne')).toBe('cleEnClairAncienne');
        expect(await decryptData('')).toBe('');
    });
});

describe('plain HTTP on the LAN (no Web Crypto)', () => {
    it('stores the value with the "plain:" marker and reads it back', async () => {
        stubInsecureContext();
        expect(isWebCryptoAvailable()).toBe(false);
        const stored = await encryptData('cle-api-jeedom');
        expect(stored).toBe('plain:cle-api-jeedom');
        expect(await decryptData(stored)).toBe('cle-api-jeedom');
        expect(needsReencryption(stored)).toBe(false); // nothing better available here
    });

    it('asks for re-encryption once Web Crypto is available', async () => {
        expect(needsReencryption('plain:cle')).toBe(true);
        expect(needsReencryption(await encryptData('cle'))).toBe(false);
        expect(needsReencryption(undefined)).toBe(false);
    });

    it('cannot read an encrypted value without Web Crypto (the key must be entered again)', async () => {
        const cipher = await encryptData('secret');
        stubInsecureContext();
        expect(await decryptData(cipher)).toBe('');
    });
});
