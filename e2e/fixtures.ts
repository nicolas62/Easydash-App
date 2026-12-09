import { test as base, expect, Page } from '@playwright/test';
import { JEEDOM_PORT, ContextOptions } from './constants';

export { APP_PORT, JEEDOM_PORT } from './constants';

/** Control API of the fake Jeedom (e2e/fake-jeedom.mjs). */
export const fakeJeedom = {
    base: `http://127.0.0.1:${JEEDOM_PORT}`,
    async reset() { await fetch(`${this.base}/reset`, { method: 'POST' }); },
    async calls(): Promise<string[]> { return (await fetch(`${this.base}/calls`)).json(); },
};

export const test = base.extend<ContextOptions & { pageErrors: string[] }>({
    expectSecure: [true, { option: true }],
    jeedomUrl: [`http://localhost:${JEEDOM_PORT}`, { option: true }],
    // Every uncaught error of the page fails the test (white screens, crashes in effects…)
    pageErrors: [async ({ page }, use) => {
        const errors: string[] = [];
        page.on('pageerror', e => errors.push(e.message));
        await fakeJeedom.reset();
        await use(errors);
        expect(errors, 'erreurs JavaScript non interceptées').toEqual([]);
    }, { auto: true }],
});

export { expect };

export const settingsFor = (jeedomUrl: string, extra: Record<string, unknown> = {}) => ({
    jeedomUrl,
    apiKey: 'plain:e2e-api-key',
    refreshInterval: 30_000,
    useDemoMode: false,
    useProxy: false,
    useWebSocket: false,
    theme: 'dark',
    imgbbApiKey: '',
    ...extra,
});

export const DASHBOARDS = [
    { id: 'default', name: 'Accueil', icon: 'home' },
    { id: 'favorites', name: 'Favoris', icon: 'star' },
];

/**
 * Writes localStorage before the application starts (from a static page of the same origin,
 * so that the app cannot overwrite it while booting).
 */
export async function seedStorage(page: Page, entries: Record<string, unknown>) {
    await page.goto('/robots.txt');
    await page.evaluate((values) => {
        localStorage.clear();
        for (const [key, value] of Object.entries(values)) {
            localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
        }
    }, { analytics_consent: 'denied', ...entries });
}

export const storedSettings = (page: Page) =>
    page.evaluate(() => JSON.parse(localStorage.getItem('jeedom_settings') || '{}'));
