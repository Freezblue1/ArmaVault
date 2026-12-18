import { expect, test } from '@playwright/test';
import { launchApp, type AppHandle } from './app';
import { ui } from './ui';

let app: AppHandle | undefined;
test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

const PERF = 'c_helicopter_aircraft_performance';

test('a Helicopter type from Aircraft, a custom field, tiles, comparison and a merge survive a restart', async () => {
  test.setTimeout(300_000);
  app = await launchApp();
  let page = app.page;
  const u = ui(page);

  // 1. Samples, for the Fw 190 to compare with.
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('load-samples').click();
  await expect(page.getByText(/Added 20 sample vehicles/)).toBeVisible({ timeout: 30_000 });

  // 2. A Helicopter type started from Aircraft.
  await page.getByTestId('settings-types-link').click();
  await page.getByTestId('new-type').click();
  await page.getByTestId('new-type-name').fill('Helicopter');
  await expect(page.getByTestId('new-type-plural')).toHaveValue('Helicopters');
  await page.getByTestId('new-type-icon-helicopter').click();
  await page.getByTestId('new-type-category-vehicle').check();
  await page.getByTestId('new-type-start').selectOption('aircraft');
  await page.getByTestId('new-type-submit').click();
  await expect(page.getByTestId('type-name')).toHaveValue('Helicopter');

  // 3. Rotor diameter in the copied Performance section; tile figures.
  await page.getByTestId(`section-${PERF}`).click();
  await page.getByTestId('add-field').click();
  await page.getByTestId('field-label').fill('Rotor diameter');
  await page.getByTestId('field-kind').selectOption('number');
  await page.getByTestId('field-quantity').selectOption('length');
  await expect(page.getByTestId('field-unit-metric')).toHaveValue('m');
  await expect(page.getByTestId('field-unit-imperial')).toHaveValue('ft');
  await page.getByTestId('field-precision').fill('1');
  await page.getByTestId('field-save').click();
  await expect(page.getByTestId('field-row-c_rotor_diameter')).toBeVisible();
  await expect(page.getByTestId('tile-figure-0').locator('option[value="c_rotor_diameter"]')).toHaveCount(1);
  await page.getByTestId('tile-figure-0').selectOption('c_rotor_diameter');
  await expect(page.getByTestId('tile-figure-0')).toHaveValue('c_rotor_diameter');
  await page.getByTestId('tile-figure-1').selectOption('max_speed');
  await expect(page.getByTestId('tile-figure-1')).toHaveValue('max_speed');

  // 4. A Mi-24 card.
  await u.newCard('Helicopter', 'helicopter', 'Mi-24');
  await u.type(u.field('c_rotor_diameter'), '17.3');
  await u.type(u.field('max_speed'), '335');
  await expect(u.field('c_rotor_diameter')).toContainText('17.3 m');

  // 5. The library shows it by default, with its tile figures.
  await page.getByTestId('nav-library').click();
  const tile = page.locator('.tile', { hasText: 'Mi-24' });
  await expect(tile).toContainText('Rotor diameter');
  await expect(tile).toContainText('17.3 m');
  await expect(tile).toContainText('335 km/h');

  // 6. Compared with the Fw 190 A-8: one Max speed row, the Fw 190 wins.
  await page.getByTestId('view-table').click();
  await page.getByRole('checkbox', { name: 'Select Mi-24' }).check();
  await page.getByRole('checkbox', { name: 'Select Fw 190 A-8' }).check();
  await page.getByTestId('selection-compare').click();
  await expect(page.locator('[data-testid="compare-row-max_speed"]')).toHaveCount(1);
  const heads = page.locator('[data-testid^="compare-col-"]');
  await expect(heads).toHaveCount(2);
  const fwCol = (await heads.nth(0).innerText()).includes('Fw 190') ? 0 : 1;
  await expect(page.getByTestId(`compare-cell-max_speed-${fwCol}`)).toHaveAttribute('data-best', 'true');
  await expect(page.getByTestId(`compare-cell-max_speed-${1 - fwCol}`)).toContainText('335 km/h');
  await expect(page.getByTestId(`compare-cell-max_speed-${1 - fwCol}`)).not.toHaveAttribute('data-best', 'true');

  // 7. A manufacturer added in the list editor, used on the card, then merged.
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('settings-lists-link').click();
  await page.getByTestId('lists-row-manufacturers').click();
  await page.getByTestId('add-item').click();
  await page.getByTestId('add-item-input').fill('Mil Moscow');
  await page.getByTestId('add-item-input').press('Enter');
  await expect(page.getByTestId('item-row-mil_moscow')).toBeVisible();
  await page.getByTestId('add-item-input').fill('Mil');
  await page.getByTestId('add-item-input').press('Enter');
  await expect(page.getByTestId('item-row-mil')).toBeVisible();

  await u.open('Mi-24');
  await u.expand('origin'); // empty on this card, so it starts collapsed
  await u.choose(u.field('manufacturers'), ['Mil Moscow'], { multi: true });
  await expect(u.field('manufacturers')).toContainText('Mil Moscow');

  await page.getByTestId('nav-settings').click();
  await page.getByTestId('settings-lists-link').click();
  await page.getByTestId('lists-row-manufacturers').click();
  await expect(page.getByTestId('item-row-mil_moscow')).toContainText('1 card');
  await page.getByTestId('merge-item-mil_moscow').click();
  await page.getByTestId('merge-target').selectOption('mil');
  await expect(page.getByTestId('merge-impact')).toContainText('1 card will change from Mil Moscow to Mil.');
  await page.getByTestId('confirm-merge').click();
  await expect(page.getByTestId('item-row-mil_moscow')).toHaveCount(0);
  await expect(page.getByTestId('item-row-mil')).toContainText('1 card');

  // 8. After a restart.
  app = await app.restart();
  page = app.page;
  const v = ui(page);
  await v.open('Mi-24');
  await expect(v.field('manufacturers')).toContainText('Mil');
  await expect(v.field('manufacturers')).not.toContainText('Moscow');
  await expect(v.field('c_rotor_diameter')).toContainText('17.3 m');
  await page.getByTestId('card-edit-type').click();
  await page.getByTestId(`section-${PERF}`).click();
  await expect(page.getByTestId('field-row-c_rotor_diameter')).toBeVisible();
});
