import { test, expect, seedStorage, settingsFor, fakeJeedom, DASHBOARDS } from './fixtures';

const infoWidget = (id: string, infoId: string, name: string) => ({
    id, dashboardId: 'default', name, type: 'info', infoId, icon: 'thermometer', color: '', size: 'small', isFavorite: true,
});

test('shows the values of the local Jeedom, read in a single batch', async ({ page, jeedomUrl }) => {
    await seedStorage(page, {
        jeedom_settings: settingsFor(jeedomUrl),
        jeedom_dashboards: DASHBOARDS,
        jeedom_widgets: [infoWidget('w1', '101', 'Salon'), infoWidget('w2', '102', 'Lumière')],
    });
    await page.goto('/');
    await expect(page.getByText('22.3°C')).toBeVisible();

    const calls = await fakeJeedom.calls();
    expect(calls.filter(c => c === 'cmd::execCmd[batch]')).toHaveLength(1); // one request for every widget
    expect(calls.filter(c => c === 'jeeObject::full')).toHaveLength(1);
    expect(calls.some(c => c.startsWith('cmd::execCmd#'))).toBe(false);
});

test('creates a dashboard and opens the widget editor', async ({ page, jeedomUrl }) => {
    await seedStorage(page, { jeedom_settings: settingsFor(jeedomUrl), jeedom_dashboards: DASHBOARDS, jeedom_widgets: [] });
    await page.goto('/');
    await page.getByTitle('Mode Édition').click();
    await page.getByTitle('Ajouter un widget').click();

    await expect(page.getByRole('heading', { name: 'Nouveau Widget' })).toBeVisible();
    const dashboards = await page.evaluate(() => JSON.parse(localStorage.getItem('jeedom_dashboards') || '[]'));
    const created = dashboards.find((d: { name: string }) => d.name === 'Mon Espace');
    expect(created?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('executes an action exactly once', async ({ page, jeedomUrl }) => {
    await seedStorage(page, {
        jeedom_settings: settingsFor(jeedomUrl),
        jeedom_dashboards: DASHBOARDS,
        jeedom_widgets: [{ id: 'a1', dashboardId: 'default', name: 'Lumière salon', type: 'action', commandId: '103', icon: 'lightbulb', color: '', size: 'small', isFavorite: true }],
    });
    await page.goto('/');
    await page.getByTitle("Exécuter l'action").click();
    await expect.poll(async () => (await fakeJeedom.calls()).filter(c => c === 'cmd::execCmd#103').length).toBe(1);
    await page.waitForTimeout(500);
    expect((await fakeJeedom.calls()).filter(c => c === 'cmd::execCmd#103')).toHaveLength(1);
});

test('reordering a widget does not reload the Jeedom structure', async ({ page, jeedomUrl }) => {
    await seedStorage(page, {
        jeedom_settings: settingsFor(jeedomUrl),
        jeedom_dashboards: DASHBOARDS,
        jeedom_widgets: [infoWidget('w1', '101', 'Salon'), infoWidget('w2', '102', 'Lumière')],
    });
    await page.goto('/');
    await expect(page.getByText('22.3°C')).toBeVisible();

    // Drag the second widget onto the first one (edit mode, dnd-kit)
    await page.getByTitle('Mode Édition').click();
    const cards = page.getByTitle('Déplacer ou redimensionner');
    const from = (await cards.nth(1).boundingBox())!;
    const to = (await cards.nth(0).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 - 20, from.y + from.height / 2, { steps: 5 });
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
    await page.mouse.up();

    const order = () => page.evaluate(() => JSON.parse(localStorage.getItem('jeedom_widgets') || '[]').map((w: { id: string }) => w.id));
    await expect.poll(order).toEqual(['w2', 'w1']);
    await page.waitForTimeout(500);
    expect((await fakeJeedom.calls()).filter(c => c === 'jeeObject::full')).toHaveLength(1);
});
