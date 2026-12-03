import { expect, test, type Page } from '@playwright/test';
import { launchApp, type AppHandle } from './app';
import { ui } from './ui';

let app: AppHandle | undefined;
test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function loadSamples(page: Page) {
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('load-samples').click();
  await expect(page.getByText(/Added 20 sample vehicles/)).toBeVisible();
}

const NAMES = ['Panzer IV Ausf. H', 'Panther Ausf. A', 'T-34 (1941)', 'T-34-85'];

test('a layout built from a collection and a focus comes back after a restart', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  const page = app.page;
  const u = ui(page);
  await loadSamples(page);

  await page.getByTestId('new-collection').click();
  await page.getByTestId('new-collection-name').fill('Panzers');
  await page.getByTestId('new-collection-name').press('Enter');
  for (const name of ['Panzer IV Ausf. H', 'Panther Ausf. A']) {
    await u.open(name);
    await page.getByTestId('add-to-collection').click();
    await page.getByRole('menuitemcheckbox', { name: 'Panzers' }).click();
    await expect(page.getByTestId('add-to-collection')).toHaveText('Collections (1)');
  }

  await page.getByTestId('nav-graph').click();
  await page.getByTestId('graph-add-from').selectOption({ label: 'Panzers' });
  const nodes = page.locator('[data-testid^="graph-node-"]');
  await expect(nodes).toHaveCount(2);

  await page.getByTestId('graph-focus').click();
  await page.getByTestId('graph-focus-levels').selectOption('1');
  const focus = page.getByTestId('graph-focus-panel');
  await focus.getByTestId('card-search').fill('T-34 (1941)');
  await focus.getByRole('checkbox', { name: 'T-34 (1941)' }).click();
  await expect(nodes).toHaveCount(4);
  for (const name of NAMES) await expect(nodes.filter({ hasText: name })).toHaveCount(1);
  // T-34 faced the Panzer IV, the T-34-85 is its variant, the Panther succeeded the Panzer IV.
  await expect(page.locator('.react-flow__edge')).toHaveCount(3);

  await page.getByTestId('graph-save-as').click();
  await page.getByTestId('graph-layout-name').fill('Eastern Front');
  await page.getByTestId('graph-layout-name').press('Enter');
  await expect(page.getByTestId('graph-layout').locator('option:checked')).toHaveText('Eastern Front');

  app = await app.restart();
  const page2 = app.page;
  await page2.getByTestId('nav-graph').click();
  await page2.getByTestId('graph-layout').selectOption({ label: 'Eastern Front' });
  const nodes2 = page2.locator('[data-testid^="graph-node-"]');
  await expect(nodes2).toHaveCount(4);
  for (const name of NAMES) await expect(nodes2.filter({ hasText: name })).toHaveCount(1);
  await expect(page2.locator('.react-flow__edge')).toHaveCount(3);
});

test('the timeline groups the samples by nation with war bands, zooms and opens a card', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  const page = app.page;
  await loadSamples(page);
  await page.getByTestId('nav-timeline').click();

  await expect(page.getByTestId('timeline-group-de_1933')).toContainText('Germany (1933–45)');
  await expect(page.getByTestId('timeline-group-su')).toContainText('Soviet Union');
  await expect(page.locator('.timeline-band.war', { hasText: 'World War II' })).toBeVisible();
  await expect(page.locator('.timeline-band.war', { hasText: 'Korean War' })).toHaveCount(1);

  const panther = page.locator('.timeline-bar', { hasText: 'Panther Ausf. A' });
  const before = (await panther.boundingBox())!.width;
  await page.getByTestId('timeline-zoom-in').click();
  await expect.poll(async () => (await panther.boundingBox())!.width).toBeGreaterThan(before);

  await panther.click();
  await expect(page.getByTestId('card-name')).toHaveText('Panther Ausf. A');
});
