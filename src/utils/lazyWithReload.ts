import { lazy, ComponentType } from 'react';

const RELOAD_FLAG = 'easydash_chunk_reload';

/**
 * React.lazy() that survives a new deployment: if a code chunk of the previous version no
 * longer exists on the server, the page is reloaded once (instead of a white screen).
 */
export function lazyWithReload<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
    return lazy(async () => {
        try {
            const mod = await factory();
            try { sessionStorage.removeItem(RELOAD_FLAG); } catch { /* ignore */ }
            return mod;
        } catch (err) {
            let alreadyReloaded = false;
            try {
                alreadyReloaded = sessionStorage.getItem(RELOAD_FLAG) === '1';
                sessionStorage.setItem(RELOAD_FLAG, '1');
            } catch { /* ignore */ }
            if (!alreadyReloaded) {
                window.location.reload();
                return new Promise<never>(() => { /* page is reloading */ });
            }
            throw err;
        }
    });
}
