import { test, expect } from './fixtures';

test('runs in the expected browser context', async ({ page, expectSecure }) => {
    await page.goto('/');
    const context = await page.evaluate(() => ({
        secure: window.isSecureContext,
        webCrypto: !!window.crypto.subtle,
        randomUUID: typeof window.crypto.randomUUID === 'function',
        serviceWorker: 'serviceWorker' in navigator,
    }));
    // Over plain HTTP on the LAN, none of these APIs exist: the app must work without them
    expect(context).toEqual({
        secure: expectSecure,
        webCrypto: expectSecure,
        randomUUID: expectSecure,
        serviceWorker: expectSecure,
    });
});

test('the demo works without any Jeedom', async ({ page }) => {
    await page.goto('/?demo=true');
    await expect(page.getByTitle('Mode Édition')).toBeVisible();
});
