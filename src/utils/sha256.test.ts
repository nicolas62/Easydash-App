import { describe, it, expect } from 'vitest';
import nodeCrypto from 'node:crypto';
import { sha256, hmacSha256, pbkdf2Sha256, bytesToHex } from './sha256';

const enc = (s: string) => new TextEncoder().encode(s);

describe('sha256 (pure JS fallback)', () => {
    it('matches the FIPS 180-2 test vectors', () => {
        expect(bytesToHex(sha256(enc('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
        expect(bytesToHex(sha256(enc('')))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
        expect(bytesToHex(sha256(enc('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'))))
            .toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
    });

    it('matches node:crypto for every padding boundary', () => {
        for (let len = 0; len < 200; len++) {
            const data = nodeCrypto.randomBytes(len);
            expect(bytesToHex(sha256(new Uint8Array(data)))).toBe(nodeCrypto.createHash('sha256').update(data).digest('hex'));
        }
    });
});

describe('hmacSha256', () => {
    it('matches RFC 4231 test case 2', () => {
        expect(bytesToHex(hmacSha256(enc('Jefe'), enc('what do ya want for nothing?'))))
            .toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
    });

    it('handles keys longer than one block', () => {
        const key = nodeCrypto.randomBytes(131);
        const data = nodeCrypto.randomBytes(77);
        expect(bytesToHex(hmacSha256(new Uint8Array(key), new Uint8Array(data))))
            .toBe(nodeCrypto.createHmac('sha256', key).update(data).digest('hex'));
    });
});

describe('pbkdf2Sha256', () => {
    it('matches the published PBKDF2-HMAC-SHA256 vectors', async () => {
        expect(bytesToHex(await pbkdf2Sha256(enc('password'), enc('salt'), 1, 32)))
            .toBe('120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b');
        expect(bytesToHex(await pbkdf2Sha256(enc('password'), enc('salt'), 2, 32)))
            .toBe('ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43');
        expect(bytesToHex(await pbkdf2Sha256(enc('password'), enc('salt'), 4096, 32)))
            .toBe('c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a');
    });

    it('matches node:crypto with a 16-byte salt and multi-block output', async () => {
        const salt = nodeCrypto.randomBytes(16);
        const expected = nodeCrypto.pbkdf2Sync('123456', salt, 2500, 48, 'sha256').toString('hex');
        expect(bytesToHex(await pbkdf2Sha256(enc('123456'), new Uint8Array(salt), 2500, 48, 1000))).toBe(expected);
    });
});
