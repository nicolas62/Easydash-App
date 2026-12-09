// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { jeedomWs } from './jeedomWs';
import type { AppSettings } from '../types';

class MockWebSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    static instances: MockWebSocket[] = [];

    readyState = MockWebSocket.CONNECTING;
    sent: unknown[] = [];
    onopen: (() => void) | null = null;
    onclose: ((e: { code: number; reason: string }) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    onmessage: ((e: { data: string }) => void) | null = null;

    constructor(public url: string) {
        MockWebSocket.instances.push(this);
    }
    send(data: string) { this.sent.push(JSON.parse(data)); }
    close() { this.readyState = MockWebSocket.CLOSED; }

    // Test helpers
    acceptConnection() { this.readyState = MockWebSocket.OPEN; this.onopen?.(); }
    drop() { this.readyState = MockWebSocket.CLOSED; this.onclose?.({ code: 1006, reason: '' }); }
    receive(payload: unknown) { this.onmessage?.({ data: JSON.stringify(payload) }); }
}

const LOCAL: AppSettings = {
    jeedomUrl: 'http://192.168.1.10',
    apiKey: 'cle-ws',
    refreshInterval: 30_000,
    useDemoMode: false,
    useProxy: false,
    theme: 'dark',
};

const last = () => MockWebSocket.instances[MockWebSocket.instances.length - 1];
const setVisibility = (state: DocumentVisibilityState) =>
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });

beforeAll(() => {
    vi.stubGlobal('WebSocket', MockWebSocket);
});

beforeEach(() => {
    MockWebSocket.instances = [];
    localStorage.clear();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    jeedomWs.disconnect();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('Jeedom WebSocket', () => {
    it('connects to the local Jeedom and authenticates with the API key', () => {
        const statuses: string[] = [];
        const unsubscribe = jeedomWs.onStatusChange(s => statuses.push(s));
        jeedomWs.connect(LOCAL);
        expect(last().url).toBe('ws://192.168.1.10:8011');
        last().acceptConnection();
        expect(jeedomWs.isConnected()).toBe(true);
        expect(last().sent).toEqual([{ apikey: 'cle-ws' }]);
        expect(statuses).toEqual(['CLOSED', 'CONNECTING', 'OPEN']);
        unsubscribe();
    });

    it('uses secure WebSockets for an external HTTPS Jeedom', () => {
        jeedomWs.connect({ ...LOCAL, jeedomUrl: 'https://jeedom.example.com' });
        expect(last().url).toBe('wss://jeedom.example.com:8012');
    });

    it('falls back to the /ws/ path when the direct port does not answer', () => {
        vi.useFakeTimers();
        jeedomWs.connect(LOCAL);
        last().drop(); // never opened
        vi.advanceTimersByTime(1000);
        expect(last().url).toBe('ws://192.168.1.10/ws/');
    });

    it('reconnects immediately when the network comes back, instead of waiting for the backoff', () => {
        jeedomWs.connect(LOCAL);
        last().acceptConnection();
        last().drop(); // connection lost: a reconnection is scheduled in 5 s
        const before = MockWebSocket.instances.length;
        window.dispatchEvent(new Event('online'));
        expect(MockWebSocket.instances.length).toBe(before + 1);
        expect(last().url).toBe('ws://192.168.1.10:8011');
    });

    it('detects a zombie connection when the tab becomes visible again', () => {
        jeedomWs.connect(LOCAL);
        const first = last();
        first.acceptConnection();
        (jeedomWs as any).lastMessageTime = Date.now() - 5 * 60_000; // device was in standby
        setVisibility('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        expect(first.readyState).toBe(MockWebSocket.CLOSED);
        expect(last()).not.toBe(first);
    });

    it('keeps a healthy connection when the tab becomes visible again', () => {
        jeedomWs.connect(LOCAL);
        last().acceptConnection();
        const count = MockWebSocket.instances.length;
        setVisibility('visible');
        document.dispatchEvent(new Event('visibilitychange'));
        expect(MockWebSocket.instances.length).toBe(count);
    });

    it('stays disconnected after an intentional disconnect', () => {
        jeedomWs.connect(LOCAL);
        last().acceptConnection();
        jeedomWs.disconnect();
        const count = MockWebSocket.instances.length;
        window.dispatchEvent(new Event('online'));
        expect(MockWebSocket.instances.length).toBe(count);
        expect(jeedomWs.isConnected()).toBe(false);
    });

    it('does not reconnect when settings did not change', () => {
        jeedomWs.connect(LOCAL);
        last().acceptConnection();
        jeedomWs.connect({ ...LOCAL, theme: 'light' });
        expect(MockWebSocket.instances).toHaveLength(1);
        jeedomWs.connect({ ...LOCAL, apiKey: 'autre-cle' });
        expect(MockWebSocket.instances).toHaveLength(2);
    });

    it('forwards command events and ignores pongs', () => {
        const onUpdate = vi.fn();
        const perCommand = vi.fn();
        jeedomWs.onUpdate(onUpdate);
        jeedomWs.subscribe('101', perCommand);
        jeedomWs.connect(LOCAL);
        last().acceptConnection();
        last().receive({ type: 'pong' });
        last().receive({ id: 101, value: 21.5 });
        expect(onUpdate).toHaveBeenCalledTimes(1);
        expect(onUpdate).toHaveBeenCalledWith([{ id: '101', value: 21.5 }]);
        expect(perCommand).toHaveBeenCalledWith(21.5);
        jeedomWs.unsubscribe('101', perCommand);
    });
});
