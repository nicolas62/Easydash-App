import { describe, it, expect, afterEach, vi } from 'vitest';
import nodeCrypto from 'node:crypto';
import { hashPin, verifyPin, hasWebCrypto } from './crypto';

/** Simulates EasyDash served over plain HTTP on the LAN: no crypto.subtle. */
const stubInsecureContext = () => {
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('PIN hashing', () => {
    it('uses PBKDF2 v2 (600k) when Web Crypto is available', async () => {
        expect(hasWebCrypto()).toBe(true);
        const hash = await hashPin('482915');
        expect(hash.startsWith('pbkdf2v2:')).toBe(true);
        expect(await verifyPin('482915', hash)).toBe(true);
        expect(await verifyPin('482916', hash)).toBe(false);
    });

    it('still works without Web Crypto (HTTP on the LAN) with a v1 hash', async () => {
        stubInsecureContext();
        expect(hasWebCrypto()).toBe(false);
        const hash = await hashPin('135790');
        expect(hash.startsWith('pbkdf2v1:')).toBe(true);
        expect(await verifyPin('135790', hash)).toBe(true);
        expect(await verifyPin('000000', hash)).toBe(false);

        // The JS hash is verified identically by the native implementation (HTTPS device)
        vi.unstubAllGlobals();
        expect(await verifyPin('135790', hash)).toBe(true);
    });

    it('verifies a native v2 hash with the JS implementation', async () => {
        const hash = await hashPin('246810');
        stubInsecureContext();
        expect(await verifyPin('246810', hash)).toBe(true);
    }, 60_000);

    it('supports legacy unsalted SHA-256 hashes in both contexts', async () => {
        const legacy = nodeCrypto.createHash('sha256').update('1234').digest('hex');
        expect(await verifyPin('1234', legacy)).toBe(true);
        stubInsecureContext();
        expect(await verifyPin('1234', legacy)).toBe(true);
        expect(await verifyPin('4321', legacy)).toBe(false);
    });

    it('rejects malformed hashes and empty input', async () => {
        expect(await verifyPin('1234', 'pbkdf2v2:nope')).toBe(false);
        expect(await verifyPin('', 'pbkdf2v2:00:00')).toBe(false);
        expect(await verifyPin('1234', '')).toBe(false);
    });
});
