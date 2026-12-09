import { pbkdf2Sha256, sha256, bytesToHex } from './sha256';

const PBKDF2_V1_PREFIX = 'pbkdf2v1:';
const PBKDF2_V2_PREFIX = 'pbkdf2v2:';
const PBKDF2_V1_ITERATIONS = 100_000;
const PBKDF2_V2_ITERATIONS = 600_000; // OWASP recommendation for PBKDF2-HMAC-SHA256

/**
 * Web Crypto is only exposed in secure contexts (HTTPS or localhost).
 * When EasyDash is served over plain HTTP on the LAN, `crypto.subtle` is undefined
 * and we fall back to a pure-JS PBKDF2 implementation.
 */
export function hasWebCrypto(): boolean {
    return typeof globalThis !== 'undefined' && !!globalThis.crypto?.subtle;
}

function hexToBytes(hex: string): Uint8Array {
    const bytes = new Uint8Array(Math.floor(hex.length / 2));
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return bytes;
}

/**
 * Constant-time comparison between two hex strings to mitigate timing attacks.
 */
function constantTimeCompare(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let result = 0;
    for (let i = 0; i < a.length; i++) {
        result |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return result === 0;
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<string> {
    const pinBytes = new TextEncoder().encode(pin);
    if (hasWebCrypto()) {
        const keyMaterial = await crypto.subtle.importKey('raw', pinBytes, 'PBKDF2', false, ['deriveBits']);
        const derived = await crypto.subtle.deriveBits(
            { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: salt as BufferSource },
            keyMaterial,
            256,
        );
        return bytesToHex(new Uint8Array(derived));
    }
    return bytesToHex(await pbkdf2Sha256(pinBytes, salt, iterations, 32));
}

/**
 * Hashes a PIN with PBKDF2-SHA-256 and a random 16-byte salt.
 * - Secure context: 600,000 iterations  → "pbkdf2v2:<salt_hex>:<hash_hex>"
 * - HTTP on the LAN (no Web Crypto): 100,000 iterations computed in JS
 *   → "pbkdf2v1:<salt_hex>:<hash_hex>" so that verification stays fast on tablets.
 * The plain-text PIN is never stored.
 */
export async function hashPin(pin: string): Promise<string> {
    const salt = new Uint8Array(16);
    crypto.getRandomValues(salt);
    if (hasWebCrypto()) {
        return `${PBKDF2_V2_PREFIX}${bytesToHex(salt)}:${await derive(pin, salt, PBKDF2_V2_ITERATIONS)}`;
    }
    return `${PBKDF2_V1_PREFIX}${bytesToHex(salt)}:${await derive(pin, salt, PBKDF2_V1_ITERATIONS)}`;
}

/**
 * Verifies a PIN against a stored hash.
 * Supports PBKDF2 v2 (600k), PBKDF2 v1 (100k) and legacy plain SHA-256.
 */
export async function verifyPin(pin: string, storedHash: string): Promise<boolean> {
    if (!storedHash || !pin) return false;

    for (const [prefix, iterations] of [
        [PBKDF2_V2_PREFIX, PBKDF2_V2_ITERATIONS],
        [PBKDF2_V1_PREFIX, PBKDF2_V1_ITERATIONS],
    ] as const) {
        if (storedHash.startsWith(prefix)) {
            const parts = storedHash.slice(prefix.length).split(':');
            if (parts.length !== 2) return false;
            const derived = await derive(pin, hexToBytes(parts[0]), iterations);
            return constantTimeCompare(derived, parts[1]);
        }
    }

    // Legacy: plain SHA-256 (no salt) — backward compatibility with legacy widgets
    const pinBytes = new TextEncoder().encode(pin);
    const digest = hasWebCrypto()
        ? new Uint8Array(await crypto.subtle.digest('SHA-256', pinBytes))
        : sha256(pinBytes);
    return constantTimeCompare(bytesToHex(digest), storedHash);
}
