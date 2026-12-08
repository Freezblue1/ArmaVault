import { expect, test, type Page } from '@playwright/test';
import { launchApp, type AppHandle } from './app';

let app: AppHandle | undefined;
test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

const ARMOR = 'armor.hull_upper_front';
const PEN = 'main_guns>ammunition@50000';
const cell = (page: Page, row: string, i: number) => page.getByTestId(`compare-cell-${row}-${i}`);

/** Column index of each compared card, by name. */
async function columnsByName(page: Page): Promise<Record<string, number>> {
  const heads = page.locator('[data-testid^="compare-col-"]');
  await expect(heads).toHaveCount(2);
  const out: Record<string, number> = {};
  for (let i = 0; i < 2; i++) {
    const text = await heads.nth(i).innerText();
    out[text.includes('Tiger II') ? 'tiger' : 't34'] = i;
  }
  return out;
}

async function expectWinners(page: Page) {
  const col = await columnsByName(page);
  await expect(cell(page, ARMOR, col.tiger!)).toHaveAttribute('data-best', 'true');
  await expect(cell(page, ARMOR, col.t34!)).not.toHaveAttribute('data-best', 'true');
  await expect(cell(page, PEN, col.tiger!)).toHaveAttribute('data-best', 'true');
  return col;
}

test('compare Tiger II and T-34, imperial, saved, dark theme, survive a restart', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  let page = app.page;

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('load-samples').click();
  await expect(page.getByText(/Added 20 sample vehicles/)).toBeVisible({ timeout: 30_000 });

  await page.getByTestId('nav-library').click();
  await page.getByTestId('view-table').click();
  await page.getByRole('checkbox', { name: 'Select Tiger II' }).check();
  await page.getByRole('checkbox', { name: 'Select T-34 (1941)' }).check();
  await page.getByTestId('selection-compare').click();

  const col = await expectWinners(page);
  await expect(cell(page, PEN, col.tiger!)).toHaveText(/185 mm · APCBC/);
  await expect(cell(page, PEN, col.t34!)).toHaveText(/69 mm · APBC/);

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('units-system-imperial').click();
  await expect(page.getByTestId('units-system-imperial')).toBeChecked();
  await page.goBack();
  await expect(cell(page, ARMOR, col.tiger!)).toContainText(' in');
  await expect(page.getByTestId(`compare-row-${PEN}`).locator('th')).toContainText('yd');

  await page.getByTestId('compare-save').click();
  await page.getByTestId('compare-save-name').fill('Tiger vs T-34');
  await page.getByTestId('compare-save-name').press('Enter');
  await expect(page.getByTestId('compare-page')).toHaveAttribute('data-saved', 'true');
  await expect(page.getByRole('link', { name: 'Tiger vs T-34' })).toBeVisible();

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('theme-dark').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  app = await app.restart();
  page = app.page;
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('link', { name: 'Tiger vs T-34' }).click();
  const after = await expectWinners(page);
  await expect(cell(page, ARMOR, after.tiger!)).toContainText(' in');
});
