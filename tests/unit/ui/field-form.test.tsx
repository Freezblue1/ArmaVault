import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';
import { defaultPrecision } from '../../../src/core/units/prefs';

async function shipEditor() {
  const { repos } = await makeTestRepos();
  await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
  const hull = await repos.typeEdit.addSection('ship', 'Hull');
  const app = await renderApp('/settings/types/ship', repos);
  await app.user.click(await screen.findByTestId(`section-${hull.key}`));
  await app.user.click(await screen.findByTestId('add-field'));
  const form = await screen.findByTestId('field-form');
  return { ...app, hull, form };
}
const fieldOf = async (repos: Repositories, key: string) =>
  (await repos.cardTypes.get('ship')).groups.flatMap((g) => g.fields).find((f) => f.key === key);

describe('field form', () => {
  it('adds a number field that measures length with preset units', async () => {
    const { user, repos } = await shipEditor();
    await user.type(screen.getByTestId('field-label'), 'Beam');
    await user.selectOptions(screen.getByTestId('field-kind'), 'number');
    await user.selectOptions(screen.getByTestId('field-quantity'), 'length');
    expect(screen.getByTestId('field-unit-metric')).toHaveValue('m');
    expect(screen.getByTestId('field-unit-imperial')).toHaveValue('ft');
    await user.selectOptions(screen.getByTestId('field-unit-metric'), 'mm');
    await user.selectOptions(screen.getByTestId('field-better'), 'higher');
    await user.click(screen.getByTestId('field-save'));
    await waitFor(async () => expect((await fieldOf(repos, 'c_beam'))?.config).toEqual({
      quantity: 'length', unit: { metric: 'mm', imperial: 'ft' }, better: 'higher', precision: defaultPrecision('length'),
    }));

    const card = await repos.cards.create({ typeKey: 'ship', name: 'Bismarck' });
    await user.click(screen.getByTestId('nav-library'));
    await user.click(await screen.findByTestId(`grid-card-${card.id}`));
    const field = await screen.findByTestId('field-c_beam');
    await user.click(within(field).getByRole('button', { name: /^(edit|change)\b/i }));
    await user.type(within(field).getByRole('textbox'), '12{Enter}');
    await waitFor(async () => expect((await repos.cards.get(card.id))!.data.c_beam).toEqual({ v: 0.012 }));
  });

  it('adds a choice field with a new list', async () => {
    const { user, repos } = await shipEditor();
    await user.type(screen.getByTestId('field-label'), 'Hull type');
    await user.selectOptions(screen.getByTestId('field-kind'), 'choice');
    await user.selectOptions(screen.getByTestId('field-list'), '__new');
    await user.click(screen.getByTestId('field-save'));
    await waitFor(async () => expect((await fieldOf(repos, 'c_hull_type'))?.config).toEqual({ list: 'hull_type' }));
    expect(await repos.choices.allowsQuickAdd('hull_type')).toBe(true);
  });

  it('adds a link field to chosen types', async () => {
    const { user, repos } = await shipEditor();
    await user.type(screen.getByTestId('field-label'), 'Main guns');
    await user.selectOptions(screen.getByTestId('field-kind'), 'reference');
    await user.click(screen.getByTestId('field-targets-gun'));
    await user.click(screen.getByTestId('field-multi'));
    await user.click(screen.getByTestId('field-quick-create'));
    await user.click(screen.getByTestId('field-save'));
    await waitFor(async () => expect((await fieldOf(repos, 'c_main_guns'))?.config).toEqual({ targetTypes: ['gun'], multi: true, quickCreate: true }));
  });

  it('adds a table with columns', async () => {
    const { user, repos } = await shipEditor();
    await user.type(screen.getByTestId('field-label'), 'Refits');
    await user.selectOptions(screen.getByTestId('field-kind'), 'rows');
    const cols = screen.getByTestId('field-columns');
    await user.click(within(cols).getByTestId('add-column'));
    await user.type(within(cols).getByTestId('column-0-label'), 'Yard');
    await user.click(within(cols).getByTestId('add-column'));
    await user.type(within(cols).getByTestId('column-1-label'), 'Cost');
    await user.selectOptions(within(cols).getByTestId('column-1-kind'), 'number');
    expect(within(within(cols).getByTestId('column-1-kind')).queryByRole('option', { name: 'Table' })).toBeNull();
    await user.click(screen.getByTestId('field-save'));
    await waitFor(async () => {
      const f = await fieldOf(repos, 'c_refits');
      expect(f?.kind).toBe('rows');
      expect((f!.config as { columns: { key: string; kind: string }[] }).columns.map((c) => [c.key, c.kind])).toEqual([['c_yard', 'text'], ['c_cost', 'number']]);
    });
  });

  it('lists a removed column under Deleted columns and restores it', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    await repos.typeEdit.addField(hull.key, {
      label: 'Refits', kind: 'rows',
      config: { columns: [{ key: '', label: 'Yard', kind: 'text', config: {} }, { key: '', label: 'Cost', kind: 'text', config: {} }] },
    });
    const keys = async () => ((await fieldOf(repos, 'c_refits'))!.config as { columns: { key: string }[] }).columns.map((c) => c.key);
    const { user } = await renderApp('/settings/types/ship', repos);
    await user.click(await screen.findByTestId(`section-${hull.key}`));
    await user.click(await screen.findByTestId('edit-field-c_refits'));
    await user.click(within(screen.getByTestId('field-columns')).getByTestId('remove-column-1'));
    await user.click(screen.getByTestId('field-save'));
    await waitFor(async () => expect(await keys()).toEqual(['c_yard']));

    await user.click(await screen.findByTestId('edit-field-c_refits'));
    const deleted = await screen.findByTestId('deleted-columns');
    expect(deleted).toHaveTextContent('Cost');
    await user.click(within(deleted).getByTestId('restore-column-c_cost'));
    expect(screen.queryByTestId('deleted-columns')).toBeNull();
    await user.click(screen.getByTestId('field-save'));
    await waitFor(async () => expect(await keys()).toEqual(['c_yard', 'c_cost']));
  });

  it('edits a built-in field’s label only', async () => {
    const { repos } = await makeTestRepos();
    const group = (await repos.cardTypes.get('tank')).groups.find((g) => g.fields.some((f) => f.key === 'crew'))!;
    const { user } = await renderApp('/settings/types/tank', repos);
    await user.click(await screen.findByTestId(`section-${group.key}`));
    await user.click(await screen.findByTestId('edit-field-crew'));
    const form = await screen.findByTestId('field-form');
    expect(within(form).queryByTestId('field-kind')).toBeNull();
    expect(within(form).queryByTestId('field-quantity')).toBeNull();
    expect(within(form).queryByTestId('field-precision')).toBeNull();
    expect(within(form).queryByTestId('field-help')).toBeNull();
    expect(form).toHaveTextContent('Number');
    const label = within(form).getByTestId('field-label');
    await user.clear(label);
    await user.type(label, 'Crew members');
    await user.click(within(form).getByTestId('field-save'));
    await waitFor(async () => {
      const crew = (await repos.cardTypes.get('tank')).groups.flatMap((g) => g.fields).find((f) => f.key === 'crew')!;
      expect(crew.label).toBe('Crew members');
    });
  });

  it('shows the refusal for a clashing label', async () => {
    const { user } = await shipEditor();
    await user.type(screen.getByTestId('field-label'), 'Nickname');
    await user.click(screen.getByTestId('field-save'));
    expect(await screen.findByTestId('field-error')).toHaveTextContent('Another field on Ship is already called "Nickname"');
  });

  it('picks tile figures', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    await repos.typeEdit.addField(hull.key, { label: 'Displacement', kind: 'number', config: { quantity: 'mass', unit: { metric: 't', imperial: 'short_ton' } } });
    const { user } = await renderApp('/settings/types/ship', repos);
    const first = await screen.findByTestId('tile-figure-0');
    await within(first).findByRole('option', { name: 'Displacement' });
    await user.selectOptions(first, 'c_displacement');
    await waitFor(async () => expect((await repos.cardTypes.list()).find((t) => t.key === 'ship')!.tileFields).toEqual(['c_displacement']));
    await user.selectOptions(screen.getByTestId('tile-figure-0'), '');
    await waitFor(async () => expect((await repos.cardTypes.list()).find((t) => t.key === 'ship')!.tileFields).toEqual([]));
  });

  it('previews the card layout', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    await repos.typeEdit.addField(hull.key, { label: 'Beam', kind: 'number', config: { quantity: 'length', unit: { metric: 'm', imperial: 'ft' } } });
    const draft = await repos.typeEdit.addField(hull.key, { label: 'Draught', kind: 'number', config: { quantity: 'length', unit: { metric: 'm', imperial: 'ft' } } });
    await repos.typeEdit.updateField(draft.id, { hidden: true });
    const { user } = await renderApp('/settings/types/ship', repos);
    await user.click(await screen.findByTestId('type-tab-preview'));
    const preview = await screen.findByTestId('type-preview');
    expect(within(preview).getByRole('heading', { name: 'Hull' })).toBeInTheDocument();
    expect(preview).toHaveTextContent('Beam');
    expect(preview).not.toHaveTextContent('Draught');
    const headings = within(preview).getAllByRole('heading').map((h) => h.textContent);
    expect(headings.indexOf('Hull')).toBe(headings.length - 1);
    await user.click(screen.getByTestId('type-tab-fields'));
    expect(screen.queryByTestId('type-preview')).toBeNull();
  });

  it('opens the editor from a card', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    const link = await screen.findByTestId('card-edit-type');
    expect(link).toHaveTextContent('Edit Tank fields…');
    await user.click(link);
    expect(await screen.findByTestId('type-name')).toHaveValue('Tank');
  });
});
