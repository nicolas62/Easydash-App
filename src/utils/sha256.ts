/**
 * Pure-JS SHA-256 / HMAC-SHA-256 / PBKDF2-HMAC-SHA-256.
 *
 * Only used as a fallback when Web Crypto (`crypto.subtle`) is unavailable,
 * i.e. when EasyDash is served over plain HTTP on the local network
 * (non-secure context). In secure contexts (HTTPS / localhost) the native
 * Web Crypto implementation is always preferred.
 */

const K = new Int32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const IV = new Int32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

/** Compresses one 16-word block `M` into state `H` (in place). `W` is a 64-word scratch buffer. */
function compress(H: Int32Array, M: Int32Array, W: Int32Array): void {
    for (let t = 0; t < 16; t++) W[t] = M[t];
    for (let t = 16; t < 64; t++) {
        const w15 = W[t - 15];
        const w2 = W[t - 2];
        const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
        const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
        W[t] = (W[t - 16] + s0 + W[t - 7] + s1) | 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let t = 0; t < 64; t++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[t] + W[t]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0;
        d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
    H[4] = (H[4] + e) | 0; H[5] = (H[5] + f) | 0; H[6] = (H[6] + g) | 0; H[7] = (H[7] + h) | 0;
}

/** Hashes `data` starting from `initialState` with `prefixBytes` already absorbed (used for HMAC). */
function hashFrom(initialState: Int32Array, prefixBytes: number, data: Uint8Array): Int32Array {
    const H = new Int32Array(initialState);
    const W = new Int32Array(64);
    const M = new Int32Array(16);
    const totalLen = prefixBytes + data.length;
    const paddedLen = (((data.length + 9 + 63) >> 6) << 6);
    const buf = new Uint8Array(paddedLen);
    buf.set(data);
    buf[data.length] = 0x80;
    const bitLen = totalLen * 8;
    // 64-bit big-endian length (high part supports messages > 512 MB, irrelevant here but correct)
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    buf[paddedLen - 8] = (hi >>> 24) & 0xff;
    buf[paddedLen - 7] = (hi >>> 16) & 0xff;
    buf[paddedLen - 6] = (hi >>> 8) & 0xff;
    buf[paddedLen - 5] = hi & 0xff;
    buf[paddedLen - 4] = (lo >>> 24) & 0xff;
    buf[paddedLen - 3] = (lo >>> 16) & 0xff;
    buf[paddedLen - 2] = (lo >>> 8) & 0xff;
    buf[paddedLen - 1] = lo & 0xff;
    for (let off = 0; off < paddedLen; off += 64) {
        for (let i = 0; i < 16; i++) {
            const j = off + i * 4;
            M[i] = (buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3];
        }
        compress(H, M, W);
    }
    return H;
}

function wordsToBytes(words: Int32Array, out?: Uint8Array): Uint8Array {
    const bytes = out ?? new Uint8Array(words.length * 4);
    for (let i = 0; i < words.length; i++) {
        bytes[i * 4] = (words[i] >>> 24) & 0xff;
        bytes[i * 4 + 1] = (words[i] >>> 16) & 0xff;
        bytes[i * 4 + 2] = (words[i] >>> 8) & 0xff;
        bytes[i * 4 + 3] = words[i] & 0xff;
    }
    return bytes;
}

/** SHA-256 digest of `data` (32 bytes). */
export function sha256(data: Uint8Array): Uint8Array {
    return wordsToBytes(hashFrom(IV, 0, data));
}

/** Precomputes the inner/outer HMAC states for `key` (each after one 64-byte block). */
function hmacStates(key: Uint8Array): { inner: Int32Array; outer: Int32Array } {
    let k = key;
    if (k.length > 64) k = sha256(k);
    const block = new Uint8Array(64);
    block.set(k);
    const W = new Int32Array(64);
    const M = new Int32Array(16);
    const inner = new Int32Array(IV);
    const outer = new Int32Array(IV);
    for (let i = 0; i < 16; i++) {
        const j = i * 4;
        const word = (block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3];
        M[i] = word ^ 0x36363636;
    }
    compress(inner, M, W);
    for (let i = 0; i < 16; i++) {
        const j = i * 4;
        const word = (block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3];
        M[i] = word ^ 0x5c5c5c5c;
    }
    compress(outer, M, W);
    return { inner, outer };
}

/** HMAC-SHA-256(key, data). */
export function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
    const { inner, outer } = hmacStates(key);
    const innerHash = wordsToBytes(hashFrom(inner, 64, data));
    return wordsToBytes(hashFrom(outer, 64, innerHash));
}

const yieldToEventLoop = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/**
 * PBKDF2-HMAC-SHA-256 (RFC 8018). Yields to the event loop every `yieldEvery`
 * iterations so the UI stays responsive (spinners keep animating).
 */
export async function pbkdf2Sha256(
    password: Uint8Array,
    salt: Uint8Array,
    iterations: number,
    dkLen = 32,
    yieldEvery = 4000,
): Promise<Uint8Array> {
    const { inner, outer } = hmacStates(password);
    const blocks = Math.ceil(dkLen / 32);
    const out = new Uint8Array(blocks * 32);
    const W = new Int32Array(64);
    const M = new Int32Array(16);
    const S = new Int32Array(8);

    for (let block = 1; block <= blocks; block++) {
        // U1 = HMAC(P, S || INT(block))
        const saltBlock = new Uint8Array(salt.length + 4);
        saltBlock.set(salt);
        saltBlock[salt.length] = (block >>> 24) & 0xff;
        saltBlock[salt.length + 1] = (block >>> 16) & 0xff;
        saltBlock[salt.length + 2] = (block >>> 8) & 0xff;
        saltBlock[salt.length + 3] = block & 0xff;
        const u1Inner = hashFrom(inner, 64, saltBlock);
        const U = hashFrom(outer, 64, wordsToBytes(u1Inner));
        const T = new Int32Array(U);

        // Fast path: each further iteration hashes a single 32-byte digest,
        // i.e. exactly one padded block for the inner and one for the outer hash.
        M[8] = 0x80000000 | 0;
        for (let i = 9; i < 15; i++) M[i] = 0;
        M[15] = (64 + 32) * 8;

        for (let iter = 1; iter < iterations; iter++) {
            for (let i = 0; i < 8; i++) M[i] = U[i];
            S.set(inner);
            compress(S, M, W);
            for (let i = 0; i < 8; i++) M[i] = S[i];
            U.set(outer);
            compress(U, M, W);
            for (let i = 0; i < 8; i++) T[i] ^= U[i];
            if (yieldEvery > 0 && iter % yieldEvery === 0) await yieldToEventLoop();
        }
        wordsToBytes(T, out.subarray((block - 1) * 32, block * 32));
    }
    return out.slice(0, dkLen);
}

export function bytesToHex(bytes: Uint8Array): string {
    let hex = '';
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
    return hex;
}
