// Service using Web Crypto API to encrypt/decrypt sensitive data
// Algorithm: AES-GCM 256-bit with non-extractable key in IndexedDB (W3C Web Crypto)
//
// Web Crypto only exists in secure contexts (HTTPS / localhost). When EasyDash is
// served over plain HTTP on the local network, secrets are stored with the
// PLAIN_PREFIX marker instead (the UI warns the user) and are transparently
// re-encrypted as soon as the app runs in a secure context.

const LEGACY_STORAGE_NAME = 'jeedom_secure_key';
const PLAIN_PREFIX = 'plain:';

export const isWebCryptoAvailable = (): boolean =>
    typeof window !== 'undefined' && !!window.crypto?.subtle;

/** True when a stored value was saved without encryption and Web Crypto is now available. */
export const needsReencryption = (stored: unknown): boolean =>
    typeof stored === 'string' && stored.startsWith(PLAIN_PREFIX) && isWebCryptoAvailable();
const DB_NAME = 'easydash_vault';
const DB_VERSION = 1;
const STORE_NAME = 'crypto_store';
const MASTER_KEY_ID = 'master_gcm_key';

// In-memory isolated Vault for runtime secrets (never exposed on window/global or React state)
let _inMemoryApiKey: string = '';
let _inMemoryImgbbKey: string = '';

export const setSecretApiKey = (key: string): void => {
    _inMemoryApiKey = (key || '').trim();
};

export const getSecretApiKey = (): string => {
    return _inMemoryApiKey;
};

export const hasSecretApiKey = (): boolean => {
    return _inMemoryApiKey.length > 0;
};

export const clearSecretApiKey = (): void => {
    _inMemoryApiKey = '';
};

export const setSecretImgbbKey = (key: string): void => {
    _inMemoryImgbbKey = (key || '').trim();
};

export const getSecretImgbbKey = (): string => {
    return _inMemoryImgbbKey;
};

export const hasSecretImgbbKey = (): boolean => {
    return _inMemoryImgbbKey.length > 0;
};

export const clearSecretImgbbKey = (): void => {
    _inMemoryImgbbKey = '';
};

// Helper: Convert ArrayBuffer to Hex String
const bufferToHex = (buffer: ArrayBuffer | Uint8Array): string => {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    return Array.from(bytes)
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
};

// Helper: Convert Hex String to ArrayBuffer
const hexToBuffer = (hex: string): Uint8Array => {
    const bytes = new Uint8Array(Math.ceil(hex.length / 2));
    for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
};

// IndexedDB Helper to safely store non-extractable CryptoKey objects
const openVaultDB = (): Promise<IDBDatabase> => {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error("IndexedDB non disponible"));
            return;
        }
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
};

const getStoredKeyFromIDB = async (): Promise<CryptoKey | null> => {
    let db: IDBDatabase | null = null;
    try {
        db = await openVaultDB();
        return await new Promise((resolve, reject) => {
            const tx = db!.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.get(MASTER_KEY_ID);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => reject(req.error);
        });
    } catch {
        return null;
    } finally {
        db?.close();
    }
};

const saveKeyToIDB = async (key: CryptoKey): Promise<void> => {
    const db = await openVaultDB();
    try {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            const req = store.put(key, MASTER_KEY_ID);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    } finally {
        db.close();
    }
};

// In-memory cached CryptoKey reference. The promise is memoized so that two
// concurrent encryptions on first run cannot generate two different master keys.
let _masterKeyPromise: Promise<CryptoKey> | null = null;

export const resetMasterKeyCache = (): void => {
    _masterKeyPromise = null;
};

const getMasterKey = (): Promise<CryptoKey> => {
    if (!_masterKeyPromise) {
        _masterKeyPromise = loadOrCreateMasterKey().catch(err => {
            _masterKeyPromise = null;
            throw err;
        });
    }
    return _masterKeyPromise;
};

/**
 * Get or create the Master CryptoKey.
 * Security: Key has `extractable: false` and is stored natively in IndexedDB.
 * Even through DevTools / console, `crypto.subtle.exportKey` will throw an error
 * because the browser engine forbids extracting raw key material.
 */
const loadOrCreateMasterKey = async (): Promise<CryptoKey> => {
    // 1. Check if key is already in IndexedDB
    const existingKey = await getStoredKeyFromIDB();
    if (existingKey) {
        return existingKey;
    }

    // 2. Check legacy migration from localStorage (auto-migrate & purge)
    const legacyRawKey = localStorage.getItem(LEGACY_STORAGE_NAME);
    if (legacyRawKey) {
        try {
            const importedKey = await window.crypto.subtle.importKey(
                "jwk",
                JSON.parse(legacyRawKey),
                { name: "AES-GCM" },
                false, // Non-extractable upon migration!
                ["encrypt", "decrypt"]
            );
            await saveKeyToIDB(importedKey);
            localStorage.removeItem(LEGACY_STORAGE_NAME); // Purge from localStorage permanently!
            return importedKey;
        } catch (e) {
            console.warn("Échec migration clé legacy, génération d'une nouvelle clé:", e);
            localStorage.removeItem(LEGACY_STORAGE_NAME);
        }
    }

    // 3. Generate a brand new AES-GCM 256-bit key with extractable: false
    const newKey = await window.crypto.subtle.generateKey(
        {
            name: "AES-GCM",
            length: 256
        },
        false, // NON-EXTRACTABLE: Cannot be read/dumped via console or JS!
        ["encrypt", "decrypt"]
    );

    await saveKeyToIDB(newKey);
    return newKey;
};

export const encryptData = async (text: string): Promise<string> => {
    if (!text) return text;
    if (!isWebCryptoAvailable()) {
        // Non-secure context (HTTP on the LAN): no Web Crypto → stored unencrypted.
        return `${PLAIN_PREFIX}${text}`;
    }
    try {
        const key = await getMasterKey();
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const encoded = new TextEncoder().encode(text);

        const encrypted = await window.crypto.subtle.encrypt(
            {
                name: "AES-GCM",
                iv: iv
            },
            key,
            encoded
        );

        // Format: IV_IN_HEX:CIPHER_IN_HEX
        return `${bufferToHex(iv)}:${bufferToHex(encrypted)}`;
    } catch (e) {
        console.error("Chiffrement échoué :", e);
        throw new Error("Le chiffrement a échoué — la clé API n'a pas été sauvegardée.");
    }
};

export const decryptData = async (cipherText: string): Promise<string> => {
    if (!cipherText) return cipherText;
    if (cipherText.startsWith(PLAIN_PREFIX)) return cipherText.slice(PLAIN_PREFIX.length);
    if (!cipherText.includes(':')) return cipherText; // legacy plaintext value

    if (!isWebCryptoAvailable()) {
        console.warn("Valeur chiffrée mais Web Crypto indisponible (accès HTTP) : la clé doit être ressaisie.");
        return '';
    }

    try {
        const [ivHex, dataHex] = cipherText.split(':');
        if (!ivHex || !dataHex) return cipherText;

        const key = await getMasterKey();
        const iv = hexToBuffer(ivHex);
        const data = hexToBuffer(dataHex);

        const decrypted = await window.crypto.subtle.decrypt(
            {
                name: "AES-GCM",
                iv: iv
            },
            key,
            data
        );

        return new TextDecoder().decode(decrypted);
    } catch (e) {
        console.error("Déchiffrement échoué :", e);
        return ""; // Return empty if decryption fails (invalid key or data)
    }
};
