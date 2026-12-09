// @vitest-environment jsdom
import { renderHook, act } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAlertRules } from './useAlertRules';
import type { AlertRule } from '../types';

const rule = (id: string, extra: Partial<AlertRule> = {}): AlertRule => ({
    id,
    name: `Règle ${id}`,
    cmdId: '101',
    conditionType: 'above',
    threshold: 30,
    severity: 'warning',
    channel: 'toast',
    enabled: true,
    cooldownMs: 0,
    createdAt: 1,
    ...extra,
});

/** Simulates "storage cleared/changed in another tab": the shared store reloads from storage. */
const storageChangedElsewhere = (key: string | null = 'jeedom_alert_rules') =>
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key })); });

beforeEach(() => {
    localStorage.clear();
    storageChangedElsewhere(null);
});

describe('alert rules store', () => {
    it('shares the rules between the dashboard (evaluation) and the settings tab (edition)', () => {
        const app = renderHook(() => useAlertRules());
        const settingsTab = renderHook(() => useAlertRules());

        act(() => settingsTab.result.current.addRule(rule('r1')));
        expect(app.result.current.rules.map(r => r.id)).toEqual(['r1']);

        act(() => settingsTab.result.current.toggleRule('r1'));
        expect(app.result.current.rules[0].enabled).toBe(false); // a disabled rule stops firing at once

        act(() => settingsTab.result.current.updateRule(rule('r1', { name: 'Température salon', enabled: true })));
        expect(app.result.current.rules[0]).toMatchObject({ name: 'Température salon', enabled: true });

        act(() => settingsTab.result.current.deleteRule('r1'));
        expect(app.result.current.rules).toEqual([]);
    });

    it('persists every change', () => {
        const { result } = renderHook(() => useAlertRules());
        act(() => result.current.addRule(rule('r1')));
        act(() => result.current.addRule(rule('r2')));
        expect(JSON.parse(localStorage.getItem('jeedom_alert_rules') || '[]').map((r: AlertRule) => r.id)).toEqual(['r1', 'r2']);
    });

    it('follows the changes made in another browser tab', () => {
        const { result } = renderHook(() => useAlertRules());
        localStorage.setItem('jeedom_alert_rules', JSON.stringify([rule('r1'), rule('r2')]));
        storageChangedElsewhere();
        expect(result.current.rules).toHaveLength(2);

        localStorage.setItem('unrelated', 'x');
        storageChangedElsewhere('unrelated');
        expect(result.current.rules).toHaveLength(2);
    });

    it('survives corrupted storage', () => {
        localStorage.setItem('jeedom_alert_rules', '{not json');
        storageChangedElsewhere();
        const { result } = renderHook(() => useAlertRules());
        expect(result.current.rules).toEqual([]);
    });
});
