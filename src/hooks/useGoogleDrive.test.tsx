// @vitest-environment jsdom
import { renderHook, act, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../config/google', () => ({
    GOOGLE_CLIENT_ID: 'client-id.apps.googleusercontent.com',
    SCOPES: 'https://www.googleapis.com/auth/drive.file',
}));

import { useGoogleDrive } from './useGoogleDrive';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock: ReturnType<typeof vi.fn>;
let tokenClientConfig: any;
let requestAccessToken: ReturnType<typeof vi.fn>;

/** Google Identity Services, as exposed by https://accounts.google.com/gsi/client */
const installGis = () => {
    requestAccessToken = vi.fn(() => tokenClientConfig.callback({ access_token: 'ya29.token' }));
    (window as any).google = {
        accounts: {
            oauth2: {
                initTokenClient: vi.fn((config: any) => { tokenClientConfig = config; return { requestAccessToken }; }),
                revoke: vi.fn(),
            },
        },
    };
};

/** Drive REST API: routes by method + URL. */
const driveApi = (files: Array<{ id: string; name: string }>, content: unknown = {}) => {
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
        const method = init.method || 'GET';
        if (url.includes('/drive/v3/about')) return json({ user: { displayName: 'Nicolas', emailAddress: 'n@example.com', photoLink: 'https://lh3.example/p.png' } });
        if (method === 'GET' && url.includes('/drive/v3/files?')) return json({ files });
        if (method === 'GET' && url.includes('alt=media')) return json(content);
        if (url.includes('/upload/drive/v3/files')) return json({ id: 'file-1' });
        return json({ error: 'unexpected' }, 500);
    });
};

const loggedIn = async () => {
    const hook = renderHook(() => useGoogleDrive());
    await act(async () => { await hook.result.current.prepare(); });
    await act(async () => { await hook.result.current.login(); });
    await waitFor(() => expect(hook.result.current.isAuthenticated).toBe(true));
    return hook;
};

beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    delete (window as any).google;
    document.head.querySelectorAll('script').forEach(s => s.remove());
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('Google Drive backup', () => {
    it('contacts Google only on demand, never at start-up', () => {
        renderHook(() => useGoogleDrive());
        expect(document.querySelector('script[src*="accounts.google.com"]')).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('loads Google Identity Services when the backup tab is opened', async () => {
        const { result } = renderHook(() => useGoogleDrive());
        let prepared: Promise<void>;
        act(() => { prepared = result.current.prepare(); });
        const script = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
        expect(script).not.toBeNull();
        installGis();
        script!.dispatchEvent(new Event('load'));
        await act(async () => { await prepared; });
        expect((window as any).google.accounts.oauth2.initTokenClient).toHaveBeenCalledWith(expect.objectContaining({
            client_id: 'client-id.apps.googleusercontent.com',
            scope: 'https://www.googleapis.com/auth/drive.file',
        }));
    });

    it('signs in and reads the account with the drive.file scope only', async () => {
        installGis();
        driveApi([]);
        const { result } = await loggedIn();
        await waitFor(() => expect(result.current.user).toEqual({ name: 'Nicolas', email: 'n@example.com', picture: 'https://lh3.example/p.png' }));
        expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer ya29.token');
    });

    it('creates the backup file the first time, then updates it', async () => {
        installGis();
        driveApi([]);
        const { result } = await loggedIn();
        await act(async () => { await result.current.saveConfigToDrive({ version: 1, widgets: [] }); });
        const create = fetchMock.mock.calls.find(([url]) => String(url).includes('/upload/'))!;
        expect(create[0]).toBe('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart');
        expect(create[1].method).toBe('POST');
        expect(create[1].headers['Content-Type']).toMatch(/^multipart\/related; boundary=/);
        expect(create[1].body).toContain('"name":"easydash_config.json"');
        expect(create[1].body).toContain('"version": 1');

        driveApi([{ id: 'abc', name: 'easydash_config.json' }]);
        await act(async () => { await result.current.saveConfigToDrive({ version: 1 }); });
        const update = fetchMock.mock.calls.find(([url]) => String(url).includes('/upload/drive/v3/files/abc'))!;
        expect(update[1].method).toBe('PATCH');
    });

    it('restores the backup', async () => {
        installGis();
        driveApi([{ id: 'abc', name: 'easydash_config.json' }], { version: 1, dashboards: [{ id: 'd1' }] });
        const { result } = await loggedIn();
        let data: any;
        await act(async () => { data = await result.current.loadConfigFromDrive(); });
        expect(data).toEqual({ version: 1, dashboards: [{ id: 'd1' }] });
    });

    it('asks to sign in again when the session expired', async () => {
        installGis();
        driveApi([]);
        const { result } = await loggedIn();
        fetchMock.mockResolvedValue(json({ error: 'expired' }, 401));
        await act(async () => {
            await expect(result.current.saveConfigToDrive({})).rejects.toThrow(/expirée/);
        });
        expect(result.current.isAuthenticated).toBe(false);
    });

    it('reports a refused sign-in', async () => {
        installGis();
        requestAccessToken.mockImplementation(() => tokenClientConfig.callback({ error: 'access_denied' }));
        const { result } = renderHook(() => useGoogleDrive());
        await act(async () => { await result.current.prepare(); });
        await act(async () => { await result.current.login(); });
        expect(result.current.isAuthenticated).toBe(false);
        expect(result.current.authError).toMatch(/access_denied/);
    });
});
