import { expect, test } from '@playwright/test';
import { launchApp, type AppHandle } from './app';
import { ui } from './ui';

let app: AppHandle | undefined;
test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

test('linking two cards shows the reverse on the other card after a restart', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  const page = app.page;
  const u = ui(page);
  await u.newCard('Tank', 'tank', 'Alpha Tank');
  await u.newCard('Tank', 'tank', 'Bravo Tank');
  const panel = page.getByTestId('related-panel');
  await panel.getByTestId('add-relation').click();
  await panel.getByTestId('relation-type').selectOption('successor_of:out');
  await panel.getByTestId('card-search').fill('Alpha');
  await panel.getByRole('checkbox', { name: 'Alpha Tank' }).check();
  await panel.getByTestId('relation-save').click();
  await expect(panel.getByRole('group', { name: 'Successor of' }).getByRole('link', { name: 'Alpha Tank' })).toBeVisible();

  app = await app.restart();
  const u2 = ui(app.page);
  await u2.open('Alpha Tank');
  await expect(app.page.getByTestId('related-panel').getByRole('group', { name: 'Predecessor of' }).getByRole('link', { name: 'Bravo Tank' })).toBeVisible();
});

test('the T-34 family lineage shows two generations and opens a card', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  const page = app.page;
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('load-samples').click();
  await expect(page.getByText(/Added 20 sample vehicles/)).toBeVisible({ timeout: 30_000 }); // one bulk load; slow on a busy machine
  await page.getByTestId('nav-lineage').click();
  await page.getByTestId('lineage-family').selectOption({ label: 'T-34' });
  const boxes = page.locator('.lineage-node');
  await expect(boxes).toHaveCount(2);
  await expect(page.locator('.lineage-node[data-gen="1"]')).toContainText('T-34-85');
  await expect(page.locator('.lineage-node[data-gen="0"]')).toContainText('T-34 (1941)');
  await page.locator('.lineage-node[data-gen="1"]').getByRole('link', { name: 'T-34-85' }).click();
  await expect(page.getByTestId('card-name')).toHaveText('T-34-85');
});
