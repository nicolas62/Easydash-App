import { test, expect, seedStorage, storedSettings } from './fixtures';

test('configures a local Jeedom and keeps the configuration after a reload', async ({ page, expectSecure, jeedomUrl }) => {
    await seedStorage(page, {});
    await page.goto('/');
    await page.getByRole('button', { name: "Configurer l'application" }).click();

    // The HTTP warning is only shown when the browser forbids encryption
    await expect(page.getByText('Accès en HTTP')).toHaveCount(expectSecure ? 0 : 1);

    await page.locator('input[name="jeedomUrl"]').fill(jeedomUrl);
    await page.locator('input[name="apiKey"]').fill('e2e-api-key');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByTitle('Mode Édition')).toBeVisible();

    // HTTPS: AES-GCM ciphertext. HTTP on the LAN: stored with the "plain:" marker
    await expect.poll(async () => (await storedSettings(page)).apiKey)
        .toMatch(expectSecure ? /^[0-9a-f]{24}:[0-9a-f]+$/ : /^plain:e2e-api-key$/);
    expect((await storedSettings(page)).jeedomUrl).toBe(jeedomUrl);

    await page.reload();
    await expect(page.getByTitle('Mode Édition')).toBeVisible();
    await expect(page.getByText('Une erreur inattendue')).toHaveCount(0);
});

test('re-encrypts a key saved over HTTP as soon as the app runs in a secure context', async ({ page, expectSecure, jeedomUrl }) => {
    test.skip(!expectSecure, 'requires Web Crypto');
    await seedStorage(page, { jeedom_settings: { jeedomUrl, apiKey: 'plain:old-key', refreshInterval: 30_000, useDemoMode: false, useProxy: false, useWebSocket: false, theme: 'dark' } });
    await page.goto('/');
    await expect(page.getByTitle('Mode Édition')).toBeVisible();
    await expect.poll(async () => (await storedSettings(page)).apiKey).toMatch(/^[0-9a-f]{24}:[0-9a-f]+$/);
});
