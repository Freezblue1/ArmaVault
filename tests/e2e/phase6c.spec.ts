import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import { launchApp, type AppHandle } from './app';

let app: AppHandle | undefined;
test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

test('a new Tiger II card from Wikipedia, with a picture, then a re-import that finds everything already there', async () => {
  test.setTimeout(240_000);
  // Saved responses only: the app refuses any URL not in the fixtures (no network).
  app = await launchApp({ webFixtures: resolve('tests/fixtures/wiki') });
  const page = app.page;

  // 1. New card → Tank → From Wikipedia… → search → pick.
  await page.getByTestId('new-card-button').click();
  await page.getByTestId('new-card-type-tank').check();
  await page.getByTestId('new-card-name').fill('Tiger II');
  await page.getByTestId('new-card-wiki').click();
  await expect(page.getByTestId('wiki-search-input')).toHaveValue('Tiger II');
  await page.getByTestId('wiki-hit-Tiger II').click();

  // 2. Defaults, with the spec-box picture ticked.
  await expect(page.getByRole('heading', { name: 'Import from “Tiger II”' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('review-picture-0')).toBeChecked();
  await page.getByTestId('review-apply').click();

  // 3. The card, its values, the cover and the "W" marks.
  await expect(page.getByTestId('card-name')).toHaveText('Tiger II', { timeout: 30_000 });
  await expect(page.getByTestId('field-combat_weight')).toContainText('69.8 t');
  await expect(page.getByTestId('field-speed_road')).toContainText('41.5 km/h');
  await expect(page.getByTestId('card-cover')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('field-combat_weight').getByTestId('imported-mark')).toBeVisible();
  await expect(page.getByTestId('undo-toast')).toContainText('and 1 picture from Tiger II.');

  // 4. Importing again goes straight to the article and finds nothing new.
  await page.getByTestId('card-import-wiki').click();
  await expect(page.getByTestId('review-same')).toContainText('already match', { timeout: 30_000 });
  await expect(page.getByTestId('review-apply')).toHaveText('Apply 0');
  await expect(page.getByTestId('review-apply')).toBeDisabled();
  await page.getByTestId('review-cancel').click();
  await expect(page.getByTestId('card-name')).toHaveText('Tiger II');

  // 5. The article is a source.
  await page.getByTestId('nav-sources').click();
  await expect(page.getByText('Tiger II — Wikipedia')).toBeVisible();
});
