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
