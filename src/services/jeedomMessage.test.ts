import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppSettings } from '../types';
import { executeJeedomMessage } from './jeedomService';

const SETTINGS: AppSettings = {
    jeedomUrl: 'http://192.168.1.10',
    apiKey: 'cle-de-test-0123456789',
    refreshInterval: 10,
    useDemoMode: false,
    useProxy: false,
    theme: 'dark',
};

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const rpcResult = (result: unknown) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200, headers: JSON_HEADERS });
const rpcError = (message: string, code = -32000) => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code, message } }), { status: 200, headers: JSON_HEADERS });
const plainText = (body: string) => new Response(body, { status: 200 });

let fetchMock: ReturnType<typeof vi.fn>;

const rpcBody = (call: number) => JSON.parse(String(fetchMock.mock.calls[call][1].body));
const httpParams = (call: number) => new URL(String(fetchMock.mock.calls[call][0])).searchParams;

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

describe('executeJeedomMessage', () => {
    it('sends the title and the message separately with cmd::execCmd', async () => {
        fetchMock.mockResolvedValueOnce(rpcResult({ value: '', collectDate: '' }));
        await executeJeedomMessage(SETTINGS, '6376', 'À table ! Il est 19 h 30', 'urgent, volume=40');

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(fetchMock.mock.calls[0][0]).toBe('http://192.168.1.10/core/api/jeeApi.php');
        const body = rpcBody(0);
        expect(body.method).toBe('cmd::execCmd');
        expect(body.params.id).toBe('6376');
        // Not copied into slider/color, nor the text into the title: « 30 » must not become a volume
        expect(body.params.options).toEqual({ title: 'urgent, volume=40', message: 'À table ! Il est 19 h 30' });
    });

    it('sends an empty title by default', async () => {
        fetchMock.mockResolvedValueOnce(rpcResult({ value: '', collectDate: '' }));
        await executeJeedomMessage(SETTINGS, '6376', 'Bonjour');
        expect(rpcBody(0).params.options).toEqual({ title: '', message: 'Bonjour' });
    });

    it('throws the error of the command without retrying through the HTTP API', async () => {
        fetchMock.mockResolvedValueOnce(rpcError('Aucune enceinte cible pour l\'équipement [Maison][Louis]'));
        await expect(executeJeedomMessage(SETTINGS, '6376', 'Bonjour')).rejects.toThrow(/Aucune enceinte cible/);
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('falls back to the HTTP API when JSON-RPC is refused', async () => {
        fetchMock
            .mockResolvedValueOnce(rpcError('Vous n\'êtes pas autorisé à effectuer cette action', -32001))
            .mockResolvedValueOnce(plainText(''));
        await executeJeedomMessage(SETTINGS, '6376', 'Bonjour', 'urgent');

        expect(fetchMock).toHaveBeenCalledTimes(2);
        const params = httpParams(1);
        expect(params.get('type')).toBe('cmd');
        expect(params.get('id')).toBe('6376');
        expect(params.get('title')).toBe('urgent');
        expect(params.get('message')).toBe('Bonjour');
        expect(params.has('slider')).toBe(false);
        expect(params.has('color')).toBe(false);
    });

    it('falls back to the HTTP API after an HTTP 4xx answer to JSON-RPC', async () => {
        fetchMock
            .mockResolvedValueOnce(new Response('Forbidden', { status: 403, statusText: 'Forbidden' }))
            .mockResolvedValueOnce(plainText(''));
        await executeJeedomMessage(SETTINGS, '6376', 'Bonjour');
        expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('throws the plain-text error returned by the HTTP API instead of taking it for a success', async () => {
        fetchMock
            .mockResolvedValueOnce(rpcError('Aucune méthode correspondante : cmd::execCmd', -32500))
            .mockResolvedValueOnce(plainText('Equipement désactivé - impossible d\'exécuter la commande : [Maison][Louis][Dire]'));
        await expect(executeJeedomMessage(SETTINGS, '6376', 'Bonjour')).rejects.toThrow(/Equipement désactivé/);
    });

    it('does not retry after a network failure: the message may already have been spoken', async () => {
        fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
        await expect(executeJeedomMessage(SETTINGS, '6376', 'Bonjour')).rejects.toMatchObject({ kind: 'network' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('does not retry after a gateway timeout', async () => {
        fetchMock.mockResolvedValueOnce(new Response('', { status: 504 }));
        await expect(executeJeedomMessage(SETTINGS, '6376', 'Bonjour')).rejects.toMatchObject({ kind: 'timeout' });
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('sends nothing in demo mode', async () => {
        await executeJeedomMessage({ ...SETTINGS, useDemoMode: true }, '6376', 'Bonjour');
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('refuses a missing command without sending anything', async () => {
        await expect(executeJeedomMessage(SETTINGS, '  ', 'Bonjour')).rejects.toThrow(/destinataire/);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
