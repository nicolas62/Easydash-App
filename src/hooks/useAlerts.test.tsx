// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/pushService', () => ({ broadcastAlert: vi.fn(async () => undefined) }));

import { useAlerts } from './useAlerts';
import { broadcastAlert } from '../services/pushService';
import type { AlertRule, JeedomCommand } from '../types';

const rule = (id: string, extra: Partial<AlertRule>): AlertRule => ({
    id,
    name: `Règle ${id}`,
    cmdId: '101',
    cmdName: 'Salon',
    cmdUnit: '°C',
    conditionType: 'above',
    threshold: 30,
    severity: 'warning',
    channel: 'notification',
    enabled: true,
    cooldownMs: 0,
    createdAt: 1,
    ...extra,
});

const cmd = (id: string, value: string | number) => ({ id, value } as JeedomCommand);

beforeEach(() => {
    localStorage.clear();
    vi.mocked(broadcastAlert).mockClear();
});

describe('useAlerts', () => {
    it('notifies the household devices when a notification rule fires', () => {
        const onNewAlerts = vi.fn();
        const rules = [rule('r1', { severity: 'critical' })];
        const { rerender } = renderHook(({ commands }) => useAlerts({ rules, commands, onNewAlerts }), {
            initialProps: { commands: [cmd('101', 25)] },
        });
        expect(broadcastAlert).not.toHaveBeenCalled();

        rerender({ commands: [cmd('101', 31)] });
        expect(broadcastAlert).toHaveBeenCalledTimes(1);
        expect(broadcastAlert).toHaveBeenCalledWith({ title: 'Règle r1', body: 'Salon : 31°C (seuil 30°C)', severity: 'critical' });
        expect(onNewAlerts).toHaveBeenCalledTimes(1);
        expect(JSON.parse(localStorage.getItem('jeedom_alert_history') || '[]')).toHaveLength(1);
    });

    it('does not push toast-only rules nor disabled rules', () => {
        const rules = [
            rule('toast', { channel: 'toast' }),
            rule('off', { enabled: false }),
        ];
        const { rerender } = renderHook(({ commands }) => useAlerts({ rules, commands }), {
            initialProps: { commands: [cmd('101', 25)] },
        });
        rerender({ commands: [cmd('101', 31)] });
        expect(broadcastAlert).not.toHaveBeenCalled();
    });

    it('does not evaluate again when only the callback changes (inline arrow in App)', () => {
        const rules = [rule('r1', {})];
        const commands = [cmd('101', 25)];
        const { rerender } = renderHook(({ cb, cmds }) => useAlerts({ rules, commands: cmds, onNewAlerts: cb }), {
            initialProps: { cb: vi.fn(), cmds: commands },
        });
        const latest = vi.fn();
        rerender({ cb: vi.fn(), cmds: commands });
        rerender({ cb: latest, cmds: [cmd('101', 31)] });
        expect(broadcastAlert).toHaveBeenCalledTimes(1);
        expect(latest).toHaveBeenCalledTimes(1); // the latest callback is the one called
    });

    it('only looks at the commands watched by a rule', () => {
        const rules = [rule('r1', {})];
        const many = Array.from({ length: 500 }, (_, i) => cmd(String(1000 + i), i));
        const { rerender } = renderHook(({ commands }) => useAlerts({ rules, commands }), {
            initialProps: { commands: [...many, cmd('101', 25)] },
        });
        rerender({ commands: [...many.map(c => cmd(c.id, Number(c.value) + 1000)), cmd('101', 25)] });
        expect(broadcastAlert).not.toHaveBeenCalled();
        expect(JSON.parse(localStorage.getItem('jeedom_alert_state') || '[]').map((s: any) => s.ruleId)).toEqual(['r1']);
    });
});
