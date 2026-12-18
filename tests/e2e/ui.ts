import { expect, type Locator, type Page } from '@playwright/test';

/** Helpers that fill fields the way a person would: click, type, pick. */
export function ui(page: Page) {
  const field = (key: string) => page.getByTestId(`field-${key}`);
  const cell = (rows: string, i: number, col: string) => page.getByTestId(`cell-${rows}-${i}-${col}`);

  const openEditor = async (scope: Locator) => {
    await scope.getByRole('button', { name: /^(Edit|Change)\b/ }).first().click();
    return scope.locator('input').first();
  };

  /** Text, number and date fields. */
  const type = async (scope: Locator, text: string) => {
    const input = await openEditor(scope);
    await input.fill(text);
    await input.press('Enter');
    await expect(scope.locator('input')).toHaveCount(0);
  };

  /** Single or multi choice; `add` quick-adds a new item. Multi choice stays open, so it is closed with Escape. */
  const choose = async (scope: Locator, values: string[], opts: { add?: boolean; multi?: boolean } = {}) => {
    const input = await openEditor(scope);
    for (const v of values) {
      await input.fill('');
      await input.pressSequentially(v);
      const option = opts.add
        ? page.getByRole('option', { name: new RegExp(`^(${escape(v)}|Add “${escape(v)}”)$`) }).first()
        : page.getByRole('option', { name: v, exact: true });
      await option.click();
    }
    if (opts.multi) await input.press('Escape');
    await expect(scope.locator('input')).toHaveCount(0);
  };

  /** Reference fields: picks an existing card or creates one. */
  const link = async (scope: Locator, name: string, typeName: string) => {
    const input = await openEditor(scope);
    await input.pressSequentially(name);
    await page.getByRole('option', { name: new RegExp(`^(${escape(name)}|Create ${typeName} card “${escape(name)}”)$`) }).first().click();
    await expect(scope.getByRole('link', { name })).toBeVisible();
  };

  /** Multi-text fields: each value added with Enter. */
  const list = async (scope: Locator, values: string[]) => {
    const input = await openEditor(scope);
    for (const v of values) {
      await input.fill(v);
      await input.press('Enter');
    }
    await input.press('Escape');
  };

  const addRow = (key: string) => page.getByTestId(`add-row-${key}`).click();

  const newCard = async (typeName: string, typeKey: string, name: string) => {
    await page.getByTestId('new-card-button').click();
    await page.getByTestId(`new-card-type-${typeKey}`).check({ force: true });
    await page.getByTestId('new-card-name').fill(name);
    await page.getByTestId('new-card-submit').click();
    await expect(page.getByTestId('card-name')).toHaveText(name);
    void typeName;
  };

  /** Opens any card (vehicles, guns, conflicts) through the Ctrl+K quick search. */
  const open = async (name: string) => {
    await page.keyboard.press('Control+k');
    const input = page.getByTestId('quick-search-input');
    await input.fill(name);
    await page.locator('.quick-result', { has: page.locator('.quick-name', { hasText: new RegExp(`^${escape(name)}$`) }) }).first().click();
    await expect(page.getByTestId('card-name')).toHaveText(name);
  };

  /** Adds a filter from the filter bar and returns its editor. */
  const addFilter = async (id: string) => {
    await page.getByTestId('add-filter').click();
    await page.getByTestId(`add-filter-${id}`).click();
    return page.getByTestId('filter-editor');
  };

  /** Opens a section that starts collapsed (an empty section on a card with something filled in). */
  const expand = async (sectionKey: string) => {
    const head = page.getByTestId(`section-${sectionKey}`).getByRole('button').first();
    if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
    await expect(head).toHaveAttribute('aria-expanded', 'true');
  };

  return { field, cell, type, choose, link, list, addRow, newCard, open, addFilter, expand };
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
