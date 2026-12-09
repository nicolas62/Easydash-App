/**
 * Defensive localStorage helpers.
 *
 * - A corrupted entry must never crash the app at startup (white screen).
 * - A full quota (large Jeedom installations) must never crash a React effect.
 */

export function readJSON<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        if (raw === null) return fallback;
        const parsed = JSON.parse(raw);
        return (parsed ?? fallback) as T;
    } catch (e) {
        console.warn(`[storage] Entrée "${key}" illisible, valeur par défaut utilisée.`, e);
        return fallback;
    }
}

/** Returns false when the value could not be persisted (quota exceeded, private mode…). */
export function writeJSON(key: string, value: unknown): boolean {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (e) {
        console.warn(`[storage] Impossible d'enregistrer "${key}" (quota dépassé ?).`, e);
        return false;
    }
}

export function removeKey(key: string): void {
    try {
        localStorage.removeItem(key);
    } catch { /* ignore */ }
}

/**
 * All localStorage keys owned by EasyDash (used by "Réinitialiser la configuration").
 * The analytics consent is deliberately kept: it is a user choice, not configuration.
 */
export const APP_STORAGE_PREFIXES = ['jeedom_', 'easydash_', 'dashboard_pin_lockout', 'kiosk_mode'];

export function clearAppStorage(): void {
    try {
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && APP_STORAGE_PREFIXES.some(p => k.startsWith(p))) keys.push(k);
        }
        keys.forEach(k => localStorage.removeItem(k));
    } catch { /* ignore */ }
    try {
        const sKeys: string[] = [];
        for (let i = 0; i < sessionStorage.length; i++) {
            const k = sessionStorage.key(i);
            if (k && APP_STORAGE_PREFIXES.some(p => k.startsWith(p))) sKeys.push(k);
        }
        sKeys.forEach(k => sessionStorage.removeItem(k));
    } catch { /* ignore */ }
}
