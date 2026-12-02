import { expect, test } from '@playwright/test';
import { launchApp, type AppHandle } from './app';
import { ui } from './ui';

let app: AppHandle | undefined;
test.afterEach(async () => {
  await app?.close();
  app = undefined;
});

test('creates a card and reopens it after restart', async () => {
  app = await launchApp();
  const u = ui(app.page);
  await u.newCard('Tank', 'tank', 'Tiger I');
  await u.type(u.field('nickname'), 'Tiger');

  app = await app.restart();
  const u2 = ui(app.page);
  await u2.open('Tiger I');
  await expect(u2.field('nickname')).toContainText('Tiger');
});

test('last edit survives an immediate restart', async () => {
  app = await launchApp();
  const u = ui(app.page);
  await u.newCard('Tank', 'tank', 'Panther');
  await u.field('nickname').getByRole('button', { name: /^Edit\b/ }).click();
  await u.field('nickname').locator('input').pressSequentially('Panther');
  // No blur, no Enter: close the app right away.
  app = await app.restart();
  const u2 = ui(app.page);
  await u2.open('Panther');
  await expect(u2.field('nickname')).toContainText('Panther');
});
