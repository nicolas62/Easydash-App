import { describe, it, expect, afterEach, vi } from 'vitest';
import { evaluateCondition, isWithinTimeWindow } from './alertService';
import { AlertRule } from '../types';

afterEach(() => vi.useRealTimers());

describe('evaluateCondition', () => {
    it('fires "above" only on the rising edge', () => {
        expect(evaluateCondition('above', 31, 30, 29)).toBe(true);
        expect(evaluateCondition('above', 32, 30, 31)).toBe(false); // already above
        expect(evaluateCondition('above', 31, 30, undefined)).toBe(true); // first value
        expect(evaluateCondition('above', 'abc', 30, 29)).toBe(false);
    });

    it('applies the hysteresis margin', () => {
        expect(evaluateCondition('above', 31, 30, 29, 2)).toBe(false); // needs > 32
        expect(evaluateCondition('above', 33, 30, 29, 2)).toBe(true);
        expect(evaluateCondition('below', 9, 10, 12, 2)).toBe(false); // needs < 8
        expect(evaluateCondition('below', 7, 10, 12, 2)).toBe(true);
    });

    it('handles equals and change', () => {
        expect(evaluateCondition('equals', 'on', 'on', 'off')).toBe(true);
        expect(evaluateCondition('equals', 'on', 'on', 'on')).toBe(false);
        expect(evaluateCondition('change', 1, 0, 0)).toBe(true);
        expect(evaluateCondition('change', 1, 0, undefined)).toBe(false);
    });
});

describe('isWithinTimeWindow', () => {
    const rule = (from?: string, to?: string) => ({ enabledFrom: from, enabledTo: to } as AlertRule);

    it('is always active without a window', () => {
        expect(isWithinTimeWindow(rule())).toBe(true);
    });

    it('supports overnight windows (22:00 → 06:00)', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 0, 10, 23, 30));
        expect(isWithinTimeWindow(rule('22:00', '06:00'))).toBe(true);
        vi.setSystemTime(new Date(2026, 0, 10, 12, 0));
        expect(isWithinTimeWindow(rule('22:00', '06:00'))).toBe(false);
        expect(isWithinTimeWindow(rule('08:00', '18:00'))).toBe(true);
    });
});
