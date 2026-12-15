import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchApp, type AppHandle } from './app';
import { ui } from './ui';

let app: AppHandle | undefined;
const dirs: string[] = [];
test.afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A photo-like JPEG encoded by the WebView itself. */
async function makeJpeg(page: Page, path: string) {
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 600;
    const g = c.getContext('2d')!;
    g.fillStyle = '#4a5a26';
    g.fillRect(0, 0, 900, 600);
    g.fillStyle = '#c3cac2';
    g.fillRect(150, 250, 600, 150);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  writeFileSync(path, Uint8Array.from(bytes));
}

const today = () => new Date().toLocaleDateString('sv-SE'); // YYYY-MM-DD, local

async function settings(page: Page) {
  await page.getByTestId('nav-settings').click();
  await expect(page.getByTestId('library-path')).not.toHaveText('…');
}

async function cardCount(page: Page) {
  await page.getByTestId('nav-library').click();
  const count = page.getByTestId('result-count');
  await expect(count).toHaveText(/\d+ cards?/, { timeout: 30_000 }); // filled in once the list has loaded
  return (await count.textContent()) ?? '';
}

test('backs up, uses the Trash, restores, backs up automatically and moves the library', async () => {
  test.setTimeout(600_000);
  const root = mkdtempSync(join(tmpdir(), 'armory-e2e-6d-'));
  dirs.push(root);
  const zip = join(root, 'out', 'Armory Codex backup.zip');
  const auto = join(root, 'auto');
  const moved = join(root, 'moved library');
  mkdirSync(join(root, 'out'));
  const libraryDir = join(root, 'library');
  const appData = join(root, 'appdata');
  app = await launchApp({ libraryDir, appData, pickSave: zip, pickOpen: zip, pickFolder: auto });
  let page = app.page;

  // 1. Samples, and a picture on one card.
  await page.getByTestId('nav-settings').click();
  await page.getByTestId('load-samples').click();
  await expect(page.getByText(/Added 20 sample vehicles/)).toBeVisible({ timeout: 60_000 });
  const jpeg = join(root, 'tiger.jpg');
  await makeJpeg(page, jpeg);
  await ui(page).newCard('Tank', 'tank', 'My Tiger');
  const cardUrl = page.url();
  const cardId = cardUrl.split('/card/')[1]!;
  await page.getByTestId('gallery-add').setInputFiles(jpeg);
  await expect(page.locator('[data-testid^="gallery-thumb-"]')).toHaveCount(1, { timeout: 30_000 });

  // 2. Back up now.
  await settings(page);
  await page.getByTestId('backup-now').click();
  await expect(page.getByTestId('backup-done')).toContainText('and 1 picture', { timeout: 60_000 });
  expect(existsSync(zip)).toBe(true);
  await expect(page.getByTestId('backup-last')).not.toContainText('never');

  // 3. Delete → Trash → Restore; delete again → Delete forever.
  await ui(page).open('My Tiger');
  await page.getByTestId('delete-card').click();
  await expect(page).not.toHaveURL(/\/card\//); // the delete is done once it leaves the card
  await page.getByTestId('nav-trash').click();
  const row = page.getByTestId(`trash-row-card-${cardId}`);
  await row.getByRole('button', { name: 'Restore' }).click();
  await expect(row).toHaveCount(0);
  await ui(page).open('My Tiger');
  await page.getByTestId('delete-card').click();
  await expect(page).not.toHaveURL(/\/card\//); // the delete is done once it leaves the card
  await page.getByTestId('nav-trash').click();
  await row.getByRole('button', { name: 'Delete forever' }).click();
  await page.getByTestId('trash-confirm').click();
  await expect(row).toHaveCount(0);
  await expect(page.getByText('The Trash is empty.')).toBeVisible();

  // 4. Restore the backup: the app restarts into the restored library.
  await settings(page);
  await page.getByTestId('restore-backup').click();
  await expect(page.getByTestId('restore-summary')).toContainText('1 picture');
  await page.getByTestId('restore-confirm').click();
  app = await app.reconnect();
  page = app.page;
  await page.goto(cardUrl);
  await expect(page.getByTestId('card-name')).toHaveText('My Tiger');
  const thumb = page.locator('[data-testid^="gallery-thumb-"] img').first();
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth), { timeout: 30_000 }).toBeGreaterThan(0);

  // 5. Automatic backups: on, then at the next start a backup lands in the folder.
  await settings(page);
  await page.getByTestId('auto-backup-toggle').click(); // on once the folder is picked
  await expect(page.getByTestId('auto-backup-toggle')).toBeChecked();
  await expect(page.getByTestId('auto-backup-folder')).toHaveText(auto);
  const before = await cardCount(page);
  await app.close();
  app = await launchApp({ libraryDir, appData, pickFolder: moved });
  page = app.page;
  const autoZip = join(auto, `Armory Codex auto-backup ${today()}.zip`);
  await expect.poll(() => existsSync(autoZip), { timeout: 60_000 }).toBe(true);

  // 6. Move the library: same cards, new place, the old folder listed.
  await settings(page);
  const oldPath = (await page.getByTestId('library-path').textContent())!;
  await page.getByTestId('library-move').click();
  app = await app.reconnect();
  page = app.page;
  expect(await cardCount(page)).toBe(before);
  await settings(page);
  await expect(page.getByTestId('library-path')).toHaveText(moved);
  // Old folders are listed oldest first: the original library, then the restored one just moved from.
  await expect(page.locator('[data-testid^="previous-folder-"]', { hasText: oldPath })).toHaveCount(1);
});
