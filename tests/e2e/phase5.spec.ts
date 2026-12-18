import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { launchApp, type AppHandle } from './app';
import { ui } from './ui';
import { pngBytes, svgBytes } from '../helpers/images';

let app: AppHandle | undefined;
const dirs: string[] = [];
test.afterEach(async () => {
  await app?.close();
  app = undefined;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function tempDir() {
  const d = mkdtempSync(join(tmpdir(), 'armory-e2e-files-'));
  dirs.push(d);
  return d;
}

/** A real photo-like JPEG, encoded by the WebView itself (the importer decodes it fully). */
async function makeJpeg(page: Page, path: string) {
  const bytes = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 1800;
    c.height = 1200;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 1800, 1200);
    grad.addColorStop(0, '#6b7a5a');
    grad.addColorStop(1, '#2e3328');
    g.fillStyle = grad;
    g.fillRect(0, 0, 1800, 1200);
    g.fillStyle = '#c3cac2';
    g.fillRect(300, 500, 1200, 300);
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));
    return [...new Uint8Array(await blob.arrayBuffer())];
  });
  writeFileSync(path, Uint8Array.from(bytes));
}

/** Ctrl+V with an image on the clipboard, as the browser delivers it. */
async function pasteImage(page: Page, bytes: Uint8Array, name: string) {
  await page.evaluate(({ data, name }) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(data)], name, { type: 'image/png' }));
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, { data: [...bytes], name });
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  const box = (await page.getByTestId('annot-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * from.x, box.y + box.height * from.y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to.x, box.y + box.height * to.y, { steps: 8 });
  await page.mouse.up();
}

const thumbs = (page: Page) => page.locator('[data-testid^="gallery-thumb-"]');

async function openAnnotation(page: Page, index: number) {
  await thumbs(page).nth(index).getByRole('button').click();
  await page.getByTestId('viewer-annotate').click();
  await expect(page.getByTestId('annot-editor')).toBeVisible();
}

async function closeAnnotation(page: Page) {
  await page.getByTestId('annot-done').click();
  await page.getByTestId('viewer').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByTestId('viewer')).toHaveCount(0);
}

test('images, a linked annotation, a PNG export and citations survive a restart', async () => {
  test.setTimeout(300_000);
  const files = tempDir();
  const exportPath = join(files, 'export.png');
  app = await launchApp({ exportPath });
  let page = app.page;
  const u = ui(page);

  await u.newCard('Tank', 'tank', 'Test Tiger');
  const cardId = /#\/card\/([^/?]+)/.exec(page.url())![1]!;
  await u.addRow('armor');
  await u.choose(u.cell('armor', 0, 'zone'), ['Hull upper front']);
  await u.type(u.cell('armor', 0, 'thickness'), '100');

  // A JPEG through the file input, then a PNG pasted from the clipboard.
  const jpeg = join(files, 'side view.jpg');
  await makeJpeg(page, jpeg);
  await page.getByTestId('gallery-add').setInputFiles(jpeg);
  await expect(thumbs(page)).toHaveCount(1);
  await pasteImage(page, pngBytes(640, 480, { seed: 9 }), 'drawing.png');
  await expect(thumbs(page)).toHaveCount(2);
  await expect(thumbs(page).first()).toHaveAttribute('data-cover', 'true');
  await expect(page.getByTestId('card-cover')).toBeVisible();

  await page.getByTestId('nav-library').click();
  await page.getByTestId('view-grid').click();
  await expect(page.getByTestId(`tile-cover-${cardId}`)).toBeVisible();
  await page.getByTestId(`grid-card-${cardId}`).click();
  await expect(page.getByTestId('card-name')).toHaveText('Test Tiger');

  // Annotate the photo: a zone labelled with the armor thickness.
  await openAnnotation(page, 0);
  await page.getByTestId('annot-tool-zone').click();
  await drag(page, { x: 0.2, y: 0.4 }, { x: 0.6, y: 0.65 });
  await page.getByTestId('annot-text-mode').selectOption('linked');
  await page.getByTestId('annot-link').selectOption({ label: 'Armor zones › Hull upper front › Thickness' });
  await page.getByTestId('annot-prefix').fill('UFP ');
  const canvas = page.getByTestId('annot-canvas');
  await expect(canvas.locator('text', { hasText: 'UFP 100 mm' })).toBeVisible();
  await closeAnnotation(page);
  await expect(thumbs(page).first()).toHaveAttribute('data-annotated', 'true');

  await u.type(u.cell('armor', 0, 'thickness'), '110');
  await openAnnotation(page, 0);
  await expect(canvas.locator('text', { hasText: 'UFP 110 mm' })).toBeVisible();

  // Export PNG (the save dialog is replaced by the test path).
  await page.getByTestId('annot-export').click();
  await expect(page.getByTestId('annot-editor').getByRole('status')).toContainText('Saved to', { timeout: 30_000 });
  await expect.poll(() => existsSync(exportPath), { timeout: 30_000 }).toBe(true);
  const png = readFileSync(exportPath);
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  expect(png.readUInt32BE(16)).toBe(1800); // IHDR width: the original's full size
  await closeAnnotation(page);

  // Cite the armor cell and a History sentence to a new book.
  await page.getByTestId('cite-armor-0-thickness').click();
  let pop = page.getByTestId('cite-popover');
  await pop.getByTestId('source-new').click();
  await pop.getByTestId('source-new-title').fill('Tiger I Heavy Tank 1942–45');
  await pop.getByTestId('source-new-author').fill('Thomas Jentz');
  await pop.getByTestId('cite-page').fill('12');
  await pop.getByTestId('cite-save').click();
  await expect(pop).toHaveCount(0);
  await expect(u.cell('armor', 0, 'thickness').getByTestId('cite-marker')).toHaveText('1');

  await u.expand('tank_s01_identity'); // empty on this card, so it starts collapsed
  const history = page.getByTestId('field-history');
  await history.getByRole('textbox').click();
  await page.keyboard.type('Ordered in 1941 as a breakthrough tank.');
  await page.keyboard.press('Control+a');
  await history.getByTestId('rich-cite').click();
  pop = page.getByTestId('cite-popover');
  await pop.locator('[data-testid^="source-option-"]').first().click();
  await pop.getByTestId('cite-page').fill('41');
  await pop.getByTestId('cite-save').click();
  // Markers number in reading order: History comes before the armor table on a tank card.
  await expect(history.getByTestId('cite-marker')).toHaveText('1');
  await expect(u.cell('armor', 0, 'thickness').getByTestId('cite-marker')).toHaveText('2');
  await page.getByTestId('gallery').click({ position: { x: 4, y: 4 } }); // blur saves the text

  // The last drawing, then close at once: it must be saved.
  await openAnnotation(page, 0);
  await page.getByTestId('annot-tool-arrow').click();
  await drag(page, { x: 0.8, y: 0.2 }, { x: 0.62, y: 0.42 });
  await expect(canvas.locator('[data-type="arrow"]')).toHaveCount(1);
  app = await app.restart();
  page = app.page;
  const u2 = ui(page);

  await u2.open('Test Tiger');
  await expect(thumbs(page)).toHaveCount(2);
  await expect(thumbs(page).first()).toHaveAttribute('data-cover', 'true');
  await expect(thumbs(page).first()).toHaveAttribute('data-annotated', 'true');
  await expect(u2.cell('armor', 0, 'thickness').getByTestId('cite-marker')).toHaveText('2');
  await expect(page.getByTestId('field-history').getByTestId('cite-marker')).toHaveText('1');
  await openAnnotation(page, 0);
  const canvas2 = page.getByTestId('annot-canvas');
  await expect(canvas2.locator('[data-type="zone"]')).toHaveCount(1);
  await expect(canvas2.locator('[data-type="arrow"]')).toHaveCount(1);
  await expect(canvas2.locator('text', { hasText: 'UFP 110 mm' })).toBeVisible();
  await closeAnnotation(page);

  await page.getByTestId('nav-sources').click();
  const row = page.locator('[data-testid^="source-row-"]', { hasText: 'Tiger I Heavy Tank' });
  await expect(row).toContainText('2');
  await row.getByRole('link').click();
  await expect(page.getByTestId('source-cited-by')).toContainText('Test Tiger');
  await expect(page.getByTestId('source-cited-by')).toContainText('in Identity and history notes');
});

test('an SVG is refused with a reason and nothing is added', async () => {
  test.setTimeout(180_000);
  const files = tempDir();
  app = await launchApp();
  const page = app.page;
  await ui(page).newCard('Tank', 'tank', 'Refusal Test');
  const svg = join(files, 'logo.svg');
  writeFileSync(svg, svgBytes);
  await page.getByTestId('gallery-add').setInputFiles(svg);
  await expect(page.getByTestId('import-status')).toContainText('logo.svg: Not a supported image (JPEG, PNG, WebP or GIF)');
  await expect(thumbs(page)).toHaveCount(0);
  await expect(page.getByTestId('gallery')).toContainText('No images yet.');
});
