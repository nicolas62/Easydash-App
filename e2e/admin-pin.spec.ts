import { test, expect, seedStorage, settingsFor, storedSettings, DASHBOARDS } from './fixtures';

test('protects the settings with an admin PIN', async ({ page, expectSecure, jeedomUrl }) => {
    await seedStorage(page, { jeedom_settings: settingsFor(jeedomUrl), jeedom_dashboards: DASHBOARDS, jeedom_widgets: [] });
    await page.goto('/');

    // Set the PIN (PBKDF2: native in a secure context, pure JS over plain HTTP)
    await page.getByTitle('Paramètres').click();
    await page.getByRole('button', { name: 'Sécurité' }).click();
    const pinFields = page.locator('input[placeholder="••••••"]');
    await pinFields.nth(0).fill('482915');
    await pinFields.nth(1).fill('482915');
    await page.getByRole('button', { name: 'Définir le PIN' }).click();
    await expect.poll(async () => (await storedSettings(page)).dashboardPinHash ?? '', { timeout: 15_000 })
        .toMatch(expectSecure ? /^pbkdf2v2:/ : /^pbkdf2v1:/);

    // After a reload the settings are locked
    await page.reload();
    await page.getByTitle('Paramètres').click();
    await expect(page.getByText('Accès protégé')).toBeVisible();

    const pin = page.locator('input[placeholder="••••••"]');
    await pin.fill('000000');
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page.getByText(/Code incorrect/)).toBeVisible();

    await pin.fill('482915');
    await page.getByRole('button', { name: 'Valider' }).click();
    await expect(page.locator('input[name="jeedomUrl"]')).toBeVisible({ timeout: 15_000 });
});
