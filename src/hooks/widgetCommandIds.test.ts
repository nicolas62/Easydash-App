import { describe, it, expect } from 'vitest';
import type { WidgetConfig } from '../types';
import { getWidgetCommandIds } from './useJeedomData';

describe('getWidgetCommandIds', () => {
    it('never polls the command of a message widget: reading a value runs cmd::execCmd, which would make it speak', () => {
        const widget: WidgetConfig = {
            id: 'w1',
            dashboardId: 'd1',
            name: 'Annonce',
            type: 'message',
            icon: 'sound',
            color: 'bg-jeedom-500',
            size: 'medium',
            commandId: '6376', // left over from another widget type, for instance
            messageTargets: [{ cmdId: '6376', label: 'Louis', eqType: 'annoncecast' }],
        };
        expect(getWidgetCommandIds(widget)).toEqual([]);
    });
});
