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
  await expect(page.getByText(/Added 20 sample vehicles/)).toBeVisible({ timeout: 30_000 }); // one bulk load; slow on a busy machine
  await page.getByTestId('nav-library').click();
  await expect(page.getByTestId('result-count')).toHaveText('20 cards');
}

const tableNames = (page: Page) => page.getByTestId('library-table').locator('.cell-name');

test('done query: German medium tanks in service 1942–1944 with guns ≥ 75 mm, by service entry', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  const page = app.page;
  const u = ui(page);
  await loadSamples(page);

  let ed = await u.addFilter('type');
  await ed.getByRole('checkbox', { name: 'Tank' }).check();
  await ed.getByTestId('filter-apply').click();
  ed = await u.addFilter('nation');
  await ed.getByRole('checkbox', { name: 'Germany (1933–45)' }).check();
  await ed.getByTestId('filter-apply').click();
  ed = await u.addFilter('role');
  await ed.getByRole('checkbox', { name: 'Medium' }).check();
  await ed.getByTestId('filter-apply').click();
  ed = await u.addFilter('inService');
  await ed.getByTestId('in-service-from').fill('1942');
  await ed.getByTestId('in-service-to').fill('1944');
  await ed.getByTestId('filter-apply').click();
  ed = await u.addFilter('caliber');
  await ed.getByTestId('range-min').fill('75');
  await ed.getByTestId('filter-apply').click();

  await page.getByTestId('view-table').click();
  await page.getByTestId('sort-service_entry').click();
  await expect(tableNames(page)).toHaveText(['Panzer IV Ausf. H', 'Panther Ausf. A']);

  // Open a card and come back: same filters, view and rows.
  await tableNames(page).filter({ hasText: 'Panther Ausf. A' }).getByRole('link').click();
  await expect(page.getByTestId('card-name')).toHaveText('Panther Ausf. A');
  await page.getByTestId('back-to-library').click();
  await expect(page.getByTestId(/^filter-chip-/)).toHaveCount(5);
  await expect(tableNames(page)).toHaveText(['Panzer IV Ausf. H', 'Panther Ausf. A']);
});

test('Ctrl+K finds vehicles by the battles they fought in', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  const page = app.page;
  await loadSamples(page);
  await page.keyboard.press('Control+k');
  await page.getByTestId('quick-search-input').fill('kursk');
  const results = page.locator('.quick-result');
  await expect(results.locator('mark', { hasText: 'Kursk' }).first()).toBeVisible();
  await page.getByTestId('quick-search-input').press('Enter');
  await expect(page.getByTestId('card-name')).toBeVisible();
});

test('a new tank linked to a sample gun is found by the gun’s name', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  const page = app.page;
  const u = ui(page);
  await loadSamples(page);
  await u.newCard('Tank', 'tank', 'My Test Tank');
  await u.addRow('main_guns');
  await u.link(u.cell('main_guns', 0, 'gun'), '8.8 cm KwK 43 L/71', 'Gun');
  await page.keyboard.press('Control+k');
  await page.getByTestId('quick-search-input').fill('KwK 43');
  await expect(page.locator('.quick-name', { hasText: 'My Test Tank' })).toBeVisible();
});
