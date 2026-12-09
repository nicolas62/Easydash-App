import { useState, useCallback, useRef } from 'react';
import { GOOGLE_CLIENT_ID, SCOPES } from '../config/google';

export interface GoogleUser {
    name: string;
    email: string;
    picture: string;
}

const GIS_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const CONFIG_FILE_NAME = 'easydash_config.json';

let gisLoading: Promise<void> | null = null;

/**
 * Loads Google Identity Services on demand only (never at app start-up):
 * visitors who do not use the Drive backup never contact Google.
 */
function loadGis(): Promise<void> {
    if ((window as any).google?.accounts?.oauth2) return Promise.resolve();
    if (gisLoading) return gisLoading;
    gisLoading = new Promise<void>((resolve, reject) => {
        const existing = document.querySelector(`script[src="${GIS_URL}"]`) as HTMLScriptElement | null;
        const script = existing ?? document.createElement('script');
        script.addEventListener('load', () => resolve(), { once: true });
        script.addEventListener('error', () => {
            gisLoading = null;
            reject(new Error('Impossible de charger Google Identity Services'));
        }, { once: true });
        if (!existing) {
            script.src = GIS_URL;
            script.async = true;
            document.head.appendChild(script);
        }
    });
    return gisLoading;
}

export const useGoogleDrive = () => {
    const [isReady, setIsReady] = useState(false);
    const [isAuthenticated, setIsAuthenticated] = useState(false);
    const [user, setUser] = useState<GoogleUser | null>(null);
    const [authError, setAuthError] = useState<string | null>(null);
    const accessTokenRef = useRef<string | null>(null);
    const tokenClientRef = useRef<any>(null);

    const driveFetch = useCallback(async (url: string, init: RequestInit = {}) => {
        const token = accessTokenRef.current;
        if (!token) throw new Error('Not authenticated');
        const res = await fetch(url, {
            ...init,
            headers: { ...(init.headers as Record<string, string> ?? {}), Authorization: `Bearer ${token}` },
        });
        if (res.status === 401) {
            accessTokenRef.current = null;
            setIsAuthenticated(false);
            throw new Error('Session Google expirée, reconnectez-vous.');
        }
        if (!res.ok) throw new Error(`Google Drive HTTP ${res.status}`);
        return res;
    }, []);

    const fetchUserInfo = useCallback(async () => {
        try {
            // about.get works with the drive.file scope (no extra OAuth scope required)
            const res = await driveFetch('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)');
            const data = await res.json();
            setUser({
                name: data.user?.displayName || '',
                email: data.user?.emailAddress || '',
                picture: data.user?.photoLink || '',
            });
        } catch (error) {
            console.warn('Informations du compte Google indisponibles :', error);
        }
    }, [driveFetch]);

    /** Loads GIS and prepares the token client (call it when the backup tab is shown). */
    const prepare = useCallback(async () => {
        if (tokenClientRef.current) return;
        if (!GOOGLE_CLIENT_ID) {
            setAuthError('Sauvegarde Google Drive non configurée (VITE_GOOGLE_CLIENT_ID manquant).');
            return;
        }
        try {
            await loadGis();
            tokenClientRef.current = (window as any).google.accounts.oauth2.initTokenClient({
                client_id: GOOGLE_CLIENT_ID,
                scope: SCOPES,
                callback: (response: any) => {
                    if (response?.error) {
                        setAuthError(`Connexion Google refusée (${response.error}).`);
                        return;
                    }
                    accessTokenRef.current = response.access_token;
                    setAuthError(null);
                    setIsAuthenticated(true);
                    void fetchUserInfo();
                },
                error_callback: (err: any) => {
                    setAuthError(err?.type === 'popup_closed' ? null : 'La fenêtre de connexion Google a été bloquée ou fermée.');
                },
            });
            setIsReady(true);
        } catch (error: any) {
            setAuthError(error?.message || 'Google Identity Services indisponible.');
        }
    }, [fetchUserInfo]);

    const login = useCallback(async () => {
        setAuthError(null);
        if (!tokenClientRef.current) {
            // Normally prepared when the tab opens; Safari may block a popup opened after an await
            await prepare();
        }
        tokenClientRef.current?.requestAccessToken({ prompt: 'consent' });
    }, [prepare]);

    const logout = useCallback(() => {
        const token = accessTokenRef.current;
        if (token) {
            try { (window as any).google?.accounts?.oauth2?.revoke(token, () => undefined); } catch { /* ignore */ }
        }
        accessTokenRef.current = null;
        setIsAuthenticated(false);
        setUser(null);
    }, []);

    const findConfigFile = useCallback(async (): Promise<{ id: string } | null> => {
        const q = encodeURIComponent(`name = '${CONFIG_FILE_NAME}' and trashed = false`);
        const res = await driveFetch(`${DRIVE_FILES}?q=${q}&fields=files(id,name)&spaces=drive`);
        const data = await res.json();
        return data.files && data.files.length > 0 ? data.files[0] : null;
    }, [driveFetch]);

    const saveConfigToDrive = useCallback(async (configData: unknown) => {
        if (!accessTokenRef.current) throw new Error('Not authenticated');
        const existingFile = await findConfigFile();
        const boundary = `easydash_${Date.now().toString(36)}`;
        const metadata = { name: CONFIG_FILE_NAME, mimeType: 'application/json' };
        const body =
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
            `--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(configData, null, 2)}\r\n` +
            `--${boundary}--`;
        const url = existingFile
            ? `${DRIVE_UPLOAD}/${encodeURIComponent(existingFile.id)}?uploadType=multipart`
            : `${DRIVE_UPLOAD}?uploadType=multipart`;
        await driveFetch(url, {
            method: existingFile ? 'PATCH' : 'POST',
            headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
            body,
        });
        return true;
    }, [driveFetch, findConfigFile]);

    const loadConfigFromDrive = useCallback(async () => {
        if (!accessTokenRef.current) throw new Error('Not authenticated');
        const file = await findConfigFile();
        if (!file) throw new Error('Config file not found on Drive');
        const res = await driveFetch(`${DRIVE_FILES}/${encodeURIComponent(file.id)}?alt=media`);
        return res.json();
    }, [driveFetch, findConfigFile]);

    return {
        prepare,
        login,
        logout,
        isAuthenticated,
        user,
        authError,
        saveConfigToDrive,
        loadConfigFromDrive,
        isGapiLoaded: isReady,
    };
};
