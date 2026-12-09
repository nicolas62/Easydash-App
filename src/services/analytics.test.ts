// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-ga4', () => ({ default: { initialize: vi.fn(), event: vi.fn(), send: vi.fn() } }));

import ReactGA from 'react-ga4';
import {
    MEASUREMENT_ID,
    getAnalyticsConsent,
    setAnalyticsConsent,
    resetAnalyticsConsent,
    logEvent,
    CONSENT_RESET_EVENT,
} from './analytics';

const MONTH = 30 * 24 * 3600 * 1000;

beforeEach(() => {
    localStorage.clear();
    vi.mocked(ReactGA.event).mockClear();
});

afterEach(() => {
    vi.useRealTimers();
});

describe('analytics consent (CNIL)', () => {
    it('asks when no choice was made', () => {
        expect(getAnalyticsConsent()).toBeNull();
    });

    it('remembers the choice for 13 months, then asks again', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 0, 1));
        setAnalyticsConsent('denied');
        vi.setSystemTime(new Date(Date.now() + 12 * MONTH));
        expect(getAnalyticsConsent()).toBe('denied');
        vi.setSystemTime(new Date(Date.now() + 2 * MONTH));
        expect(getAnalyticsConsent()).toBeNull();
    });

    it('starts counting the 13 months for a choice made before the date was stored', () => {
        localStorage.setItem('analytics_consent', 'granted');
        expect(getAnalyticsConsent()).toBe('granted');
        expect(Number(localStorage.getItem('analytics_consent_date'))).toBeGreaterThan(0);
    });

    it('only sends events with consent, and initializes Google Analytics once', () => {
        logEvent('ui', 'click');
        expect(ReactGA.event).not.toHaveBeenCalled();
        setAnalyticsConsent('granted');
        setAnalyticsConsent('granted');
        logEvent('ui', 'click');
        expect(ReactGA.event).toHaveBeenCalledTimes(1);
        expect(ReactGA.initialize).toHaveBeenCalledTimes(1);
    });

    it('can be withdrawn at any time: tracking stops, cookies are removed, the banner comes back', () => {
        setAnalyticsConsent('granted');
        document.cookie = '_ga=GA1.1.123; path=/';
        document.cookie = '_ga_YJZZ70VHG0=GS1.1.456; path=/';
        const bannerShown = vi.fn();
        window.addEventListener(CONSENT_RESET_EVENT, bannerShown);

        resetAnalyticsConsent();

        window.removeEventListener(CONSENT_RESET_EVENT, bannerShown);
        expect(getAnalyticsConsent()).toBeNull();
        expect((window as any)[`ga-disable-${MEASUREMENT_ID}`]).toBe(true);
        expect(document.cookie).not.toContain('_ga');
        expect(bannerShown).toHaveBeenCalledTimes(1);
        logEvent('ui', 'click');
        expect(ReactGA.event).not.toHaveBeenCalled();
    });
});
