import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

describe('Settings → Card types', () => {
  it('lists types and creates one from Aircraft', async () => {
    const { user, repos } = await renderApp('/settings');
    await user.click(await screen.findByTestId('settings-types-link'));
    for (const k of ['tank', 'aircraft', 'gun', 'engine', 'conflict']) {
      expect(await screen.findByTestId(`types-row-${k}`)).toHaveTextContent('Built-in');
    }
    await user.click(screen.getByTestId('new-type'));
    await user.type(screen.getByTestId('new-type-name'), 'Helicopter');
    expect(screen.getByTestId('new-type-plural')).toHaveValue('Helicopters');
    await user.click(screen.getByTestId('new-type-icon-helicopter'));
    await user.selectOptions(screen.getByTestId('new-type-start'), 'aircraft');
    await user.click(screen.getByTestId('new-type-submit'));
    expect(await screen.findByTestId('type-name')).toHaveValue('Helicopter');
    const heli = await repos.cardTypes.get('helicopter');
    expect(heli.groups).toHaveLength((await repos.cardTypes.get('aircraft')).groups.length);
    expect(heli.icon).toBe('helicopter');
  });

  it('edits the type header', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const { user } = await renderApp('/settings/types/ship', repos);
    const name = await screen.findByTestId('type-name');
    await user.clear(name);
    await user.type(name, 'Warship');
    await user.tab();
    const plural = screen.getByTestId('type-plural');
    await user.clear(plural);
    await user.type(plural, 'Warships');
    await user.tab();
    await user.selectOptions(screen.getByTestId('type-icon'), 'box');
    await user.click(screen.getByTestId('type-category-reference'));
    await waitFor(async () => {
      const t = (await repos.cardTypes.list()).find((x) => x.key === 'ship')!;
      expect(t).toMatchObject({ name: 'Warship', namePlural: 'Warships', icon: 'box', category: 'reference' });
    });
    await user.click(screen.getByTestId('new-card-button'));
    expect((await screen.findByTestId('new-card-type-ship')).closest('label')).toHaveTextContent('Warship');
  });

  it('deletes an empty custom type and refuses one with cards', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    await repos.cards.create({ typeKey: 'ship', name: 'Bismarck' });
    const { user } = await renderApp('/settings/types/ship', repos);
    await user.click(await screen.findByTestId('delete-type'));
    await user.click(within(await screen.findByRole('alertdialog')).getByTestId('confirm-delete-type'));
    expect(await screen.findByTestId('type-delete-error')).toHaveTextContent('Ship still has 1 card. Move or delete it first.');

    await repos.typeEdit.createType({ name: 'Barge', namePlural: 'Barges', icon: 'ship', category: 'vehicle' });
    await user.click(screen.getByTestId('settings-types-crumb'));
    await user.click(await screen.findByTestId('types-row-barge'));
    await user.click(await screen.findByTestId('delete-type'));
    await user.click(within(await screen.findByRole('alertdialog')).getByTestId('confirm-delete-type'));
    await waitFor(() => expect(screen.queryByTestId('types-row-barge')).toBeNull());
    expect(await screen.findByTestId('types-row-ship')).toBeInTheDocument();

    await user.click(screen.getByTestId('types-row-tank'));
    expect(await screen.findByTestId('type-name')).toHaveValue('Tank');
    expect(screen.queryByTestId('delete-type')).toBeNull();
  });
});

describe('type editor — sections and fields', () => {
  async function heli() {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Helicopter', namePlural: 'Helicopters', icon: 'helicopter', category: 'vehicle', startFrom: 'aircraft' });
    return repos;
  }
  const sectionKeys = () => screen.getAllByTestId(/^section-[a-z_0-9]+$/).map((b) => b.dataset.testid!.slice('section-'.length));

  it('shows shared sections and who else uses them', async () => {
    const repos = await heli();
    const { user } = await renderApp('/settings/types/helicopter', repos);
    const origin = await screen.findByTestId('section-origin');
    await waitFor(() => expect(origin).toHaveTextContent('shared'));
    await user.click(origin);
    expect(await screen.findByTestId('section-shared-note')).toHaveTextContent('Origin — also on Aircraft, Gun, Engine');
  });

  it('adds, renames, reorders, deletes and restores a section', async () => {
    const repos = await heli();
    const { user } = await renderApp('/settings/types/helicopter', repos);
    await user.click(await screen.findByTestId('add-section'));
    await user.type(screen.getByTestId('add-section-input'), 'Rotor{Enter}');
    const rotor = await screen.findByTestId('section-c_helicopter_rotor');
    expect(rotor).not.toHaveTextContent('shared');
    expect(sectionKeys().at(-1)).toBe('c_helicopter_rotor');

    await user.click(screen.getByTestId('rename-section-c_helicopter_rotor'));
    const input = screen.getByTestId('rename-section-input');
    await user.clear(input);
    await user.type(input, 'Rotor system{Enter}');
    await waitFor(() => expect(screen.getByTestId('section-c_helicopter_rotor')).toHaveTextContent('Rotor system'));

    await user.click(screen.getByTestId('section-up-c_helicopter_rotor'));
    await waitFor(() => expect(sectionKeys().at(-2)).toBe('c_helicopter_rotor'));
    screen.getByTestId('section-c_helicopter_rotor').focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    await waitFor(() => expect(sectionKeys().at(-1)).toBe('c_helicopter_rotor'));

    await user.click(screen.getByTestId('delete-section-c_helicopter_rotor'));
    await user.click(within(await screen.findByRole('alertdialog')).getByTestId('confirm-delete-section'));
    await waitFor(() => expect(screen.queryByTestId('section-c_helicopter_rotor')).toBeNull());
    await user.click(within(await screen.findByTestId('deleted-sections')).getByTestId('restore-section-c_helicopter_rotor'));
    expect(await screen.findByTestId('section-c_helicopter_rotor')).toHaveTextContent('Rotor system');
  });

  it('detaches and re-attaches a common section on a custom type', async () => {
    const repos = await heli();
    const { user } = await renderApp('/settings/types/helicopter', repos);
    await user.click(await screen.findByTestId('detach-section-track_record'));
    await waitFor(() => expect(screen.queryByTestId('section-track_record')).toBeNull());
    await user.selectOptions(screen.getByTestId('attach-section'), 'track_record');
    expect(await screen.findByTestId('section-track_record')).toBeInTheDocument();
    expect((await repos.cardTypes.get('helicopter')).groups.some((g) => g.key === 'track_record')).toBe(true);
  });

  it('offers Tank no shared sections to add back', async () => {
    await renderApp('/settings/types/tank');
    await screen.findByTestId('section-tank_s01_identity');
    await new Promise((r) => setTimeout(r, 150)); // let the shared-section list load
    expect(screen.queryByTestId('attach-section')).toBeNull();
  });

  it('offers a custom type the shared section it detached', async () => {
    const repos = await heli();
    await repos.typeEdit.detachSection('helicopter', 'origin');
    await renderApp('/settings/types/helicopter', repos);
    const select = await screen.findByTestId('attach-section');
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Add a shared section back…', 'Origin']);
  });

  it('offers no detach or delete for the built-in sections of a built-in type', async () => {
    const { user } = await renderApp('/settings/types/aircraft');
    await user.click(await screen.findByTestId('section-origin'));
    expect(screen.queryByTestId(/^detach-section-/)).toBeNull();
    expect(screen.queryByTestId(/^delete-section-/)).toBeNull();
  });

  it('hides, reorders, deletes and restores fields with the value count', async () => {
    const repos = await heli();
    const perf = (await repos.cardTypes.get('helicopter')).groups.find((g) => g.copiedFrom === 'aircraft_performance')!;
    const field = await repos.typeEdit.addField(perf.key, { label: 'Hover ceiling', kind: 'number', config: { quantity: 'length', unit: { metric: 'm', imperial: 'ft' }, precision: 0 } });
    await repos.cards.create({ typeKey: 'helicopter', name: 'Mi-24', data: { c_hover_ceiling: { v: 1750 } } });
    const { user } = await renderApp('/settings/types/helicopter', repos);
    await user.click(await screen.findByTestId(`section-${perf.key}`));
    const row = await screen.findByTestId('field-row-c_hover_ceiling');
    expect(row).toHaveTextContent('Number · length');

    await user.click(screen.getByTestId('toggle-field-hidden-c_hover_ceiling'));
    await waitFor(async () => expect((await repos.cardTypes.get('helicopter')).groups.flatMap((g) => g.fields).find((f) => f.key === 'c_hover_ceiling')!.hidden).toBe(true));
    await user.click(screen.getByTestId('field-up-c_hover_ceiling'));
    await waitFor(async () => {
      const fields = (await repos.cardTypes.get('helicopter')).groups.find((g) => g.key === perf.key)!.fields.map((f) => f.key);
      expect(fields.at(-2)).toBe('c_hover_ceiling');
    });

    await user.click(screen.getByTestId('delete-field-c_hover_ceiling'));
    const dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByTestId('delete-field-impact')).toHaveTextContent(
      '1 card has a Hover ceiling. The values are kept and come back if you restore the field.',
    );
    await user.click(within(dialog).getByTestId('confirm-delete-field'));
    await waitFor(() => expect(screen.queryByTestId('field-row-c_hover_ceiling')).toBeNull());
    await user.click(within(await screen.findByTestId('deleted-fields')).getByTestId('restore-field-c_hover_ceiling'));
    expect(await screen.findByTestId('field-row-c_hover_ceiling')).toBeInTheDocument();
    expect(field.key).toBe('c_hover_ceiling');
  });

  it('keeps built-in fields from being deleted', async () => {
    const { user } = await renderApp('/settings/types/tank');
    const crewGroup = (await (await makeTestRepos()).repos.cardTypes.get('tank')).groups.find((g) => g.fields.some((f) => f.key === 'crew'))!;
    await user.click(await screen.findByTestId(`section-${crewGroup.key}`));
    expect(await screen.findByTestId('toggle-field-hidden-crew')).toBeInTheDocument();
    expect(screen.queryByTestId('delete-field-crew')).toBeNull();
  });
});
