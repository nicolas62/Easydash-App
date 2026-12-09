// @vitest-environment jsdom
import { renderHook, act, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/jeedomService', () => ({
    fetchJeedomFullData: vi.fn(),
    fetchSpecificCommandValues: vi.fn(),
    fetchJeedomScenarios: vi.fn(),
}));
vi.mock('../services/jeedomWs', () => ({ jeedomWs: { isConnected: vi.fn(() => false) } }));

import { useJeedomData } from './useJeedomData';
import { fetchJeedomFullData, fetchSpecificCommandValues, fetchJeedomScenarios } from '../services/jeedomService';
import { jeedomWs } from '../services/jeedomWs';
import type { AppSettings, JeedomEqLogic, WidgetConfig } from '../types';

const LOCAL: AppSettings = {
    jeedomUrl: 'http://192.168.1.10',
    apiKey: 'cle-de-test',
    refreshInterval: 30_000,
    useDemoMode: false,
    useProxy: false,
    theme: 'dark',
};

const widget = (id: string, infoId: string): WidgetConfig => ({
    id, dashboardId: 'default', name: id, type: 'info', infoId, icon: 'activity', color: '', size: 'small',
});

const structure = (values: Record<string, unknown>): JeedomEqLogic[] => [{
    id: '10', name: 'Salon', eqType_name: 'virtual', isEnable: '1', isVisible: '1', object_id: '1',
    cmds: Object.entries(values).map(([id, value]) => ({ id, name: `cmd ${id}`, type: 'info', subType: 'numeric', value } as any)),
}];

const fullData = vi.mocked(fetchJeedomFullData);
const values = vi.mocked(fetchSpecificCommandValues);
const scenarios = vi.mocked(fetchJeedomScenarios);
const setNotification = vi.fn();
const tick = () => new Promise(r => setTimeout(r, 30));
const valueOf = (result: any, id: string) => result.current.commands.find((c: any) => String(c.id) === id)?.value;

const renderData = (settings: AppSettings, widgets: WidgetConfig[]) =>
    renderHook(({ s, w }) => useJeedomData(s, true, w, setNotification), { initialProps: { s: settings, w: widgets } });

beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(jeedomWs.isConnected).mockReturnValue(false);
    scenarios.mockResolvedValue([]);
    fullData.mockResolvedValue(structure({ '101': null, '102': 5 }));
    values.mockImplementation(async (_s, ids) => ids.map(id => ({ id, value: `live-${id}` })));
});

describe('useJeedomData', () => {
    it('loads the structure, the scenarios and the widget values once', async () => {
        const { result } = renderData(LOCAL, [widget('w1', '101'), widget('w2', '102')]);
        await waitFor(() => expect(values).toHaveBeenCalledTimes(1));
        expect(fullData).toHaveBeenCalledTimes(1);
        expect(scenarios).toHaveBeenCalledTimes(1);
        expect(values.mock.calls[0][1]).toEqual(['101', '102']);
        await waitFor(() => expect(valueOf(result, '101')).toBe('live-101'));
    });

    it('does not reload anything when widgets are reordered or the theme changes', async () => {
        const widgets = [widget('w1', '101'), widget('w2', '102')];
        const { rerender } = renderData(LOCAL, widgets);
        await waitFor(() => expect(values).toHaveBeenCalledTimes(1));

        rerender({ s: { ...LOCAL, theme: 'light' }, w: [widgets[1], widgets[0]] });
        rerender({ s: { ...LOCAL, refreshInterval: 60_000 }, w: [widgets[1], widgets[0]] });
        await tick();
        expect(fullData).toHaveBeenCalledTimes(1);
        expect(scenarios).toHaveBeenCalledTimes(1);
        expect(values).toHaveBeenCalledTimes(1);
    });

    it('reads only the commands of a newly added widget', async () => {
        const widgets = [widget('w1', '101'), widget('w2', '102')];
        const { result, rerender } = renderData(LOCAL, widgets);
        await waitFor(() => expect(values).toHaveBeenCalledTimes(1));

        rerender({ s: LOCAL, w: [...widgets, widget('w3', '103')] });
        await waitFor(() => expect(values).toHaveBeenCalledTimes(2));
        expect(values.mock.calls[1][1]).toEqual(['103']);
        expect(fullData).toHaveBeenCalledTimes(1);
        expect(result.current.commands).toBeDefined();
    });

    it('keeps live values when a structure reload has no value for a command', async () => {
        const { result } = renderData(LOCAL, [widget('w1', '101')]);
        await waitFor(() => expect(valueOf(result, '101')).toBe('live-101'));

        fullData.mockResolvedValue(structure({ '101': null, '102': 7 }));
        await act(async () => { await result.current.loadAvailableData(); });
        expect(valueOf(result, '101')).toBe('live-101'); // not overwritten by null
        expect(valueOf(result, '102')).toBe(7);           // fresh value from Jeedom
    });

    it('applies real-time updates (WebSocket / polling)', async () => {
        const { result } = renderData(LOCAL, [widget('w1', '101')]);
        await waitFor(() => expect(valueOf(result, '101')).toBe('live-101'));
        act(() => result.current.updateCommandValues([{ id: '101', value: 23.4 }]));
        expect(valueOf(result, '101')).toBe(23.4);
    });

    it('reloads everything when switching between the local and the external Jeedom URL', async () => {
        const { rerender } = renderData(LOCAL, [widget('w1', '101')]);
        await waitFor(() => expect(values).toHaveBeenCalledTimes(1));

        rerender({ s: { ...LOCAL, jeedomUrl: 'https://jeedom.example.com' }, w: [widget('w1', '101')] });
        await waitFor(() => expect(fullData).toHaveBeenCalledTimes(2));
        expect(scenarios).toHaveBeenCalledTimes(2);
        expect(fullData.mock.calls[1][0].jeedomUrl).toBe('https://jeedom.example.com');
    });

    it('does not reload when the same URL is written differently', async () => {
        const { rerender } = renderData(LOCAL, [widget('w1', '101')]);
        await waitFor(() => expect(values).toHaveBeenCalledTimes(1));
        rerender({ s: { ...LOCAL, jeedomUrl: 'HTTP://192.168.1.10/' }, w: [widget('w1', '101')] });
        await tick();
        expect(fullData).toHaveBeenCalledTimes(1);
    });

    it('lets the WebSocket deliver the values when it is connected', async () => {
        vi.mocked(jeedomWs.isConnected).mockReturnValue(true);
        renderData(LOCAL, [widget('w1', '101')]);
        await waitFor(() => expect(fullData).toHaveBeenCalledTimes(1));
        await tick();
        expect(values).not.toHaveBeenCalled();
    });

    it('stays usable when the browser storage is full', async () => {
        const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError'); });
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { result } = renderData(LOCAL, [widget('w1', '101')]);
        await waitFor(() => expect(valueOf(result, '101')).toBe('live-101'));
        expect(setItem).toHaveBeenCalled();
        setItem.mockRestore();
    });

    it('survives a corrupted cache at startup', async () => {
        localStorage.setItem('jeedom_eqLogics', '{corrupted');
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { result } = renderData(LOCAL, [widget('w1', '101')]);
        await waitFor(() => expect(valueOf(result, '101')).toBe('live-101'));
    });
});
