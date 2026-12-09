// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readJSON, writeJSON, clearAppStorage } from './storage';

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('storage helpers', () => {
    it('returns the fallback for a missing or corrupted entry instead of crashing', () => {
        expect(readJSON('absent', [])).toEqual([]);
        localStorage.setItem('jeedom_widgets', '{not json');
        expect(readJSON('jeedom_widgets', [])).toEqual([]);
        localStorage.setItem('jeedom_widgets', 'null');
        expect(readJSON('jeedom_widgets', ['x'])).toEqual(['x']);
    });

    it('reports a full storage instead of throwing', () => {
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
        expect(writeJSON('jeedom_eqLogics', { big: true })).toBe(false);
    });

    it('writes JSON', () => {
        expect(writeJSON('jeedom_widgets', [{ id: 'w1' }])).toBe(true);
        expect(readJSON('jeedom_widgets', [])).toEqual([{ id: 'w1' }]);
    });

    it('clears only EasyDash data and keeps the cookie choice', () => {
        ['jeedom_settings', 'easydash_push_device_id', 'kiosk_mode', 'dashboard_pin_lockout'].forEach(k => localStorage.setItem(k, '1'));
        localStorage.setItem('analytics_consent', 'granted');
        localStorage.setItem('another_app', 'keep');
        sessionStorage.setItem('easydash_push_token', 't');
        sessionStorage.setItem('another_session', 'keep');

        clearAppStorage();

        expect(Object.keys(localStorage).sort()).toEqual(['analytics_consent', 'another_app']);
        expect(Object.keys(sessionStorage)).toEqual(['another_session']);
    });
});
