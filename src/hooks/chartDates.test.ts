import { describe, it, expect } from 'vitest';
import { formatJeedomDateTime, parseJeedomDateTime, aggregateChartData, formatLocalDay } from './useChartData';

describe('chart dates (Jeedom works in local time)', () => {
    it('formats the request window in local time, not UTC', () => {
        const d = new Date(2026, 6, 14, 23, 5, 9); // 14 July, 23:05:09 local
        expect(formatJeedomDateTime(d)).toBe('2026-07-14 23:05:09');
    });

    it('parses Jeedom datetimes as local time (Safari-safe)', () => {
        const t = parseJeedomDateTime('2026-07-14 23:05:09');
        expect(t).toBe(new Date(2026, 6, 14, 23, 5, 9).getTime());
        expect(Number.isNaN(parseJeedomDateTime(''))).toBe(true);
    });

    it('groups daily aggregations by local day', () => {
        const lateEvening = new Date(2026, 0, 10, 23, 30).getTime();
        const nextMorning = new Date(2026, 0, 11, 0, 30).getTime();
        const result = aggregateChartData([
            { time: lateEvening, value: 10 },
            { time: nextMorning, value: 20 },
        ], 'daily_sum');
        expect(result.map(r => formatLocalDay(new Date(r.time)))).toEqual(['2026-01-10', '2026-01-11']);
        expect(result.map(r => r.value)).toEqual([10, 20]);
    });
});
