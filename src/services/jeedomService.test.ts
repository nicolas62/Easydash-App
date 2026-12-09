import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '../types';

// jeedomService keeps a module-level state (batch support detection): each test gets a fresh copy
const load = async () => {
    vi.resetModules();
    return import('./jeedomService');
};

const LOCAL: AppSettings = {
    jeedomUrl: 'http://192.168.1.10',
    apiKey: 'cle-de-test-0123456789',
    refreshInterval: 30_000,
    useDemoMode: false,
    useProxy: false,
    theme: 'dark',
};
const EXTERNAL_PROXY: AppSettings = { ...LOCAL, jeedomUrl: 'https://jeedom.example.com/jeedom', useProxy: true };

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const rpcResult = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200, headers: JSON_HEADERS });
const rpcError = (message: string) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message } }), { status: 200, headers: JSON_HEADERS });
const text = (body: string, status = 200) => new Response(body, { status });
const abortError = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });
const networkError = () => new TypeError('Failed to fetch');

let fetchMock: ReturnType<typeof vi.fn>;
const rpcBody = (call: number) => JSON.parse(String(fetchMock.mock.calls[call][1].body));
const urlOf = (call: number) => String(fetchMock.mock.calls[call][0]);

beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('executeJeedomCommand (no double execution)', () => {
    it('executes once through JSON-RPC, local http and external https alike', async () => {
        const { executeJeedomCommand } = await load();
        fetchMock.mockImplementation(async () => rpcResult(''));
        await executeJeedomCommand(LOCAL, '42');
        expect(urlOf(0)).toBe('http://192.168.1.10/core/api/jeeApi.php');
        expect(rpcBody(0)).toMatchObject({ method: 'cmd::execCmd', params: { id: '42', apikey: LOCAL.apiKey } });

        await executeJeedomCommand({ ...LOCAL, jeedomUrl: 'https://jeedom.example.com/' }, '42');
        expect(urlOf(1)).toBe('https://jeedom.example.com/core/api/jeeApi.php');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('does not retry after a timeout: the command may already have run', async () => {
        const { executeJeedomCommand } = await load();
        fetchMock.mockRejectedValueOnce(abortError());
        await expect(executeJeedomCommand(LOCAL, '42')).rejects.toThrow(/TIMEOUT/);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not retry after a network failure or an HTTP 5xx', async () => {
        const { executeJeedomCommand } = await load();
        fetchMock.mockRejectedValueOnce(networkError());
        await expect(executeJeedomCommand(LOCAL, '42')).rejects.toThrow(/ECHEC_RESEAU/);
        fetchMock.mockResolvedValueOnce(text('boom', 500));
        await expect(executeJeedomCommand(LOCAL, '42')).rejects.toThrow(/HTTP 500/);
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('falls back to the HTTP API when JSON-RPC is refused by Jeedom', async () => {
        const { executeJeedomCommand } = await load();
        fetchMock
            .mockResolvedValueOnce(rpcError('JSON-RPC désactivé'))
            .mockResolvedValueOnce(text(''));
        await executeJeedomCommand(LOCAL, '42', { value: 55 });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        const params = new URL(urlOf(1)).searchParams;
        expect(params.get('type')).toBe('cmd');
        expect(params.get('id')).toBe('42');
        expect(params.get('slider')).toBe('55');
    });

    it('falls back to the HTTP API after an HTTP 4xx answer', async () => {
        const { executeJeedomCommand } = await load();
        fetchMock.mockResolvedValueOnce(text('not found', 404)).mockResolvedValueOnce(text(''));
        await executeJeedomCommand(LOCAL, '42');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('goes through the EasyDash proxy and shows its error message', async () => {
        const { executeJeedomCommand } = await load();
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Certificat TLS refusé (DEPTH_ZERO_SELF_SIGNED_CERT)' }), { status: 502, headers: JSON_HEADERS }));
        await expect(executeJeedomCommand(EXTERNAL_PROXY, '42')).rejects.toThrow(/Certificat TLS refusé/);
        expect(urlOf(0)).toBe('/api/proxy');
        expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toMatchObject({
            url: 'https://jeedom.example.com/jeedom/core/api/jeeApi.php',
            method: 'POST',
            body: { method: 'cmd::execCmd' },
        });
        expect(fetchMock).toHaveBeenCalledTimes(1); // 502 from the proxy: no second try
    });

    it('does nothing in demo mode or without a command id', async () => {
        const { executeJeedomCommand } = await load();
        await executeJeedomCommand({ ...LOCAL, useDemoMode: true }, '42');
        await executeJeedomCommand(LOCAL, '  ');
        expect(fetchMock).not.toHaveBeenCalled();
    });
});

describe('scenarios', () => {
    it('starts a scenario once, with its tags', async () => {
        const { executeScenario } = await load();
        fetchMock.mockResolvedValueOnce(rpcResult('ok'));
        await executeScenario(LOCAL, '7', [{ name: 'piece', value: 'salon' }]);
        expect(rpcBody(0)).toMatchObject({ method: 'scenario::changeState', params: { id: '7', state: 'run', tags: 'piece=salon' } });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('never starts a scenario twice after a timeout', async () => {
        const { executeScenario } = await load();
        fetchMock.mockRejectedValueOnce(abortError());
        await expect(executeScenario(LOCAL, '7')).rejects.toThrow(/peut-être été exécutée/);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('falls back to the HTTP API when JSON-RPC is refused, and reports both errors', async () => {
        const { stopScenario } = await load();
        fetchMock.mockResolvedValueOnce(rpcError('Méthode inconnue')).mockResolvedValueOnce(text('ok'));
        await stopScenario(LOCAL, '7');
        expect(new URL(urlOf(1)).searchParams.get('action')).toBe('stop');

        fetchMock
            .mockResolvedValueOnce(rpcError('Méthode inconnue'))
            .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Scénario introuvable' }), { status: 200 }));
        await expect(stopScenario(LOCAL, '7')).rejects.toThrow(/RPC: .*Méthode inconnue.*HTTP: .*Scénario introuvable/);
    });
});

describe('fetchSpecificCommandValues', () => {
    it('reads several commands in a single batched JSON-RPC request', async () => {
        const { fetchSpecificCommandValues } = await load();
        fetchMock.mockResolvedValueOnce(rpcResult({ '101': { value: 21.5, collectDate: '2026-12-03 10:00:00' }, '102': { value: 'on' } }));
        const values = await fetchSpecificCommandValues(LOCAL, ['101', '102']);
        expect(values).toEqual([{ id: '101', value: 21.5 }, { id: '102', value: 'on' }]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(rpcBody(0).params.id).toEqual(['101', '102']);
    });

    it('reads the commands missing from the batch one by one', async () => {
        const { fetchSpecificCommandValues } = await load();
        fetchMock
            .mockResolvedValueOnce(rpcResult({ '101': { value: 1 } }))
            .mockResolvedValueOnce(rpcResult(2));
        expect(await fetchSpecificCommandValues(LOCAL, ['101', '102'])).toEqual([{ id: '101', value: 1 }, { id: '102', value: 2 }]);
        expect(rpcBody(1).params.id).toBe('102');
    });

    it('detects a Jeedom without batch support and stops trying', async () => {
        const { fetchSpecificCommandValues } = await load();
        fetchMock
            .mockResolvedValueOnce(rpcError('Commande introuvable'))
            .mockResolvedValueOnce(rpcResult(1))
            .mockResolvedValueOnce(rpcResult(2));
        expect(await fetchSpecificCommandValues(LOCAL, ['101', '102'])).toHaveLength(2);

        fetchMock.mockResolvedValueOnce(rpcResult(3)).mockResolvedValueOnce(rpcResult(4));
        expect(await fetchSpecificCommandValues(LOCAL, ['101', '102'])).toEqual([{ id: '101', value: 3 }, { id: '102', value: 4 }]);
        expect(Array.isArray(rpcBody(3).params.id)).toBe(false); // no batch attempt any more
        expect(fetchMock).toHaveBeenCalledTimes(5);
    });

    it('does not hammer an unreachable Jeedom one command at a time', async () => {
        const { fetchSpecificCommandValues } = await load();
        fetchMock.mockRejectedValue(networkError());
        expect(await fetchSpecificCommandValues(LOCAL, ['101', '102', '103'])).toEqual([]);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('never takes a Jeedom error for a value (HTTP API fallback)', async () => {
        const { fetchSpecificCommandValues } = await load();
        fetchMock
            .mockResolvedValueOnce(rpcError('JSON-RPC désactivé'))
            .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Commande introuvable' }), { status: 200 }));
        expect(await fetchSpecificCommandValues(LOCAL, ['101'])).toEqual([]);

        fetchMock
            .mockResolvedValueOnce(rpcError('JSON-RPC désactivé'))
            .mockResolvedValueOnce(text("Vous n'êtes pas autorisé à effectuer cette action"));
        expect(await fetchSpecificCommandValues(LOCAL, ['101'])).toEqual([]);

        fetchMock
            .mockResolvedValueOnce(rpcError('JSON-RPC désactivé'))
            .mockResolvedValueOnce(text('Arrêté'));
        expect(await fetchSpecificCommandValues(LOCAL, ['101'])).toEqual([{ id: '101', value: 'Arrêté' }]);
    });
});

describe('error messages', () => {
    it('explains the mixed-content case (EasyDash in HTTPS, Jeedom in HTTP)', async () => {
        vi.stubGlobal('window', { location: { protocol: 'https:' } });
        const { executeJeedomCommand } = await load();
        fetchMock.mockRejectedValueOnce(networkError());
        await expect(executeJeedomCommand(LOCAL, '42')).rejects.toThrow(/contenu mixte/);
    });

    it('suggests ALLOW_INSECURE_TLS when the proxy cannot reach Jeedom', async () => {
        const { executeJeedomCommand } = await load();
        fetchMock.mockRejectedValueOnce(networkError());
        await expect(executeJeedomCommand(EXTERNAL_PROXY, '42')).rejects.toThrow(/ALLOW_INSECURE_TLS/);
    });

    it('reports a gateway timeout of the proxy as a timeout', async () => {
        const { executeJeedomCommand } = await load();
        fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Upstream timeout' }), { status: 504, headers: JSON_HEADERS }));
        await expect(executeJeedomCommand(EXTERNAL_PROXY, '42')).rejects.toThrow(/TIMEOUT/);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
