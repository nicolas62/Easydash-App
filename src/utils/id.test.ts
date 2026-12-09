import { describe, it, expect, afterEach, vi } from 'vitest';
import { generateId } from './id';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => vi.unstubAllGlobals());

describe('generateId', () => {
    it('returns a v4 UUID with crypto.randomUUID', () => {
        expect(generateId()).toMatch(UUID_V4);
    });

    it('works without crypto.randomUUID (HTTP on the LAN)', () => {
        const real = globalThis.crypto;
        vi.stubGlobal('crypto', { getRandomValues: real.getRandomValues.bind(real) });
        const ids = new Set(Array.from({ length: 200 }, () => generateId()));
        expect(ids.size).toBe(200);
        ids.forEach(id => expect(id).toMatch(UUID_V4));
    });
});
