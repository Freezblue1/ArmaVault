import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

describe('Settings → Choice lists', () => {
  it('lists the choice lists with who uses them', async () => {
    const { user } = await renderApp('/settings');
    await user.click(await screen.findByTestId('settings-lists-link'));
    expect(await screen.findByTestId('lists-row-manufacturers')).toHaveTextContent('Tank › Manufacturers');
    expect(screen.getByTestId('lists-row-roles_tank')).toHaveTextContent('Roles — Tank');
    expect(screen.getByTestId('lists-row-ammo_types')).toHaveTextContent('Built-in');
  });

  it('keeps what is typed next while the previous item is still being added', async () => {
    const { user, repos } = await renderApp('/settings/lists/suspension');
    // A slow disk: the add takes a moment, and the owner keeps typing meanwhile.
    const addItem = repos.choices.addItem.bind(repos.choices);
    vi.spyOn(repos.choices, 'addItem').mockImplementation(async (...args) => {
      await new Promise((r) => setTimeout(r, 200));
      return addItem(...args);
    });
    await user.click(await screen.findByTestId('add-item'));
    const box = screen.getByTestId('add-item-input');
    await user.type(box, 'Torsion bar{Enter}Chris');
    await screen.findByTestId('item-row-torsion_bar');
    await new Promise((r) => setTimeout(r, 50));
    expect(box).toHaveValue('Chris');
  });

  it('adds, renames, reorders and colours items', async () => {
    const { user, repos } = await renderApp('/settings/lists/suspension');
    await user.click(await screen.findByTestId('add-item'));
    await user.type(screen.getByTestId('add-item-input'), 'Torsion bar{Enter}');
    await screen.findByTestId('item-row-torsion_bar');
    expect(screen.getByTestId('add-item-input')).toHaveValue('');
    await user.type(screen.getByTestId('add-item-input'), 'Christie{Enter}');
    expect(await screen.findByTestId('item-row-christie')).toHaveTextContent('Not used');

    await user.click(screen.getByTestId('rename-item-torsion_bar'));
    const input = screen.getByTestId('rename-item-input');
    await user.clear(input);
    await user.type(input, 'Torsion bars{Enter}');
    await waitFor(() => expect(screen.getByTestId('item-row-torsion_bar')).toHaveTextContent('Torsion bars'));

    await user.click(screen.getByTestId('item-up-christie'));
    await waitFor(async () => expect((await repos.choices.items('suspension')).map((i) => i.key)).toEqual(['christie', 'torsion_bar']));
    await user.selectOptions(screen.getByTestId('item-color-christie'), '#3d5a73');
    await waitFor(async () => expect((await repos.choices.items('suspension'))[0]!.color).toBe('#3d5a73'));

    await user.click(screen.getByTestId('list-quick-add'));
    await waitFor(async () => expect(await repos.choices.allowsQuickAdd('suspension')).toBe(false));
  });

  it('merges an item with the count and keeps the label as an alias', async () => {
    const { repos } = await makeTestRepos();
    const henschel = await repos.choices.quickAdd('manufacturers', 'Henschel');
    const sohn = await repos.choices.quickAdd('manufacturers', 'Henschel & Sohn');
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { manufacturers: { v: [sohn.key] } } });
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { manufacturers: { v: [sohn.key] } } });
    await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { manufacturers: { v: [sohn.key, henschel.key] } } });
    await repos.smart.save('Henschel', { conditions: [{ kind: 'choice', paths: ['manufacturers'], anyOf: [sohn.key] }], sort: { path: '$name', dir: 'asc' } });
    const { user } = await renderApp('/settings/lists/manufacturers', repos);
    expect(await screen.findByTestId(`item-row-${sohn.key}`)).toHaveTextContent('3 cards');
    await user.click(screen.getByTestId(`merge-item-${sohn.key}`));
    const dialog = await screen.findByRole('alertdialog');
    await user.selectOptions(within(dialog).getByTestId('merge-target'), henschel.key);
    expect(await within(dialog).findByTestId('merge-impact')).toHaveTextContent(
      '3 cards will change from Henschel & Sohn to Henschel. This can’t be undone. 1 smart collection will be updated.',
    );
    await user.click(within(dialog).getByTestId('confirm-merge'));
    await waitFor(() => expect(screen.queryByTestId(`item-row-${sohn.key}`)).toBeNull());
    await waitFor(() => expect(screen.getByTestId(`item-row-${henschel.key}`)).toHaveTextContent('3 cards'));
    expect(screen.getByTestId(`item-aliases-${henschel.key}`)).toHaveTextContent('Henschel & Sohn');
    await user.click(screen.getByTestId(`remove-alias-${henschel.key}-0`));
    await waitFor(() => expect(screen.queryByTestId(`item-aliases-${henschel.key}`)).toBeNull());
  });

  it('deleting an unused item is a plain delete; an item in use offers merge first', async () => {
    const { repos } = await makeTestRepos();
    const used = await repos.choices.quickAdd('manufacturers', 'Krupp');
    const spare = await repos.choices.quickAdd('manufacturers', 'MAN');
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { manufacturers: { v: [used.key] } } });
    const { user } = await renderApp('/settings/lists/manufacturers', repos);

    await user.click(await screen.findByTestId(`delete-item-${spare.key}`));
    let dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByTestId('delete-impact')).toHaveTextContent('No card uses MAN.');
    expect(within(dialog).queryByTestId('delete-merge-instead')).toBeNull();
    await user.click(within(dialog).getByTestId('confirm-remove-item'));
    await waitFor(() => expect(screen.queryByTestId(`item-row-${spare.key}`)).toBeNull());

    await user.click(screen.getByTestId(`delete-item-${used.key}`));
    dialog = await screen.findByRole('alertdialog');
    expect(await within(dialog).findByTestId('delete-impact')).toHaveTextContent('Used by 1 card.');
    expect(within(dialog).getByTestId('delete-merge-instead')).toBeInTheDocument();
    expect(within(dialog).getByTestId('confirm-remove-item')).toHaveTextContent('Remove from 1 card');
    await user.click(within(dialog).getByTestId('confirm-remove-item'));
    await waitFor(() => expect(screen.queryByTestId(`item-row-${used.key}`)).toBeNull());
    expect((await repos.cards.get(card.id))!.data).not.toHaveProperty('manufacturers');
  });

  it('creates a list and deletes an unused owner list', async () => {
    const { user, repos } = await renderApp('/settings/lists');
    await user.click(await screen.findByTestId('new-list'));
    await user.type(screen.getByTestId('new-list-name'), 'Hull types{Enter}');
    expect(await screen.findByTestId('add-item')).toBeInTheDocument();
    await user.click(screen.getByTestId('delete-list'));
    await user.click(within(await screen.findByRole('alertdialog')).getByTestId('confirm-delete-list'));
    expect(await screen.findByTestId('lists-row-manufacturers')).toBeInTheDocument();
    expect(screen.queryByTestId('lists-row-hull_types')).toBeNull();
    expect((await repos.choices.lists()).some((l) => l.key === 'hull_types')).toBe(false);

    await user.click(screen.getByTestId('lists-row-ammo_types'));
    await screen.findByTestId('add-item');
    expect(screen.queryByTestId('delete-list')).toBeNull();
  });
});

describe('fresh counts', () => {
  it('shows up-to-date usage and card counts when coming back to an editor', async () => {
    const { repos } = await makeTestRepos();
    const krupp = await repos.choices.quickAdd('manufacturers', 'Krupp');
    const { user } = await renderApp('/settings/lists/manufacturers', repos);
    expect(await screen.findByTestId(`item-row-${krupp.key}`)).toHaveTextContent('Not used');
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { manufacturers: { v: [krupp.key] } } });
    await repos.choices.quickAdd('manufacturers', 'Henschel');
    await user.click(screen.getByRole('link', { name: 'Choice lists' }));
    await user.click(await screen.findByTestId('lists-row-manufacturers'));
    await waitFor(() => expect(screen.getByTestId(`item-row-${krupp.key}`)).toHaveTextContent('1 card'));
    expect(await screen.findByTestId('item-row-henschel')).toBeInTheDocument();

    await user.click(screen.getByTestId('nav-settings'));
    await user.click(await screen.findByTestId('settings-types-link'));
    await waitFor(() => expect(screen.getByTestId('types-row-tank')).toHaveTextContent('1 card'));
  });
});

describe('merge and saved filters', () => {
  it('an open smart collection follows a merge', async () => {
    const { repos } = await makeTestRepos();
    const henschel = await repos.choices.quickAdd('manufacturers', 'Henschel');
    const sohn = await repos.choices.quickAdd('manufacturers', 'Henschel & Sohn');
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { manufacturers: { v: [sohn.key] } } });
    const smart = await repos.smart.save('Henschel tanks', { conditions: [{ kind: 'choice', paths: ['manufacturers'], anyOf: [sohn.key] }], sort: { path: '$name', dir: 'asc' } });
    const { user } = await renderApp(`/smart/${smart.id}`, repos);
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('1 card'));
    await user.click(screen.getByTestId('nav-settings'));
    await user.click(await screen.findByTestId('settings-lists-link'));
    await user.click(await screen.findByTestId('lists-row-manufacturers'));
    await user.click(await screen.findByTestId(`merge-item-${sohn.key}`));
    const dialog = await screen.findByRole('alertdialog');
    await user.selectOptions(within(dialog).getByTestId('merge-target'), henschel.key);
    await within(dialog).findByTestId('merge-impact');
    await user.click(within(dialog).getByTestId('confirm-merge'));
    await waitFor(() => expect(screen.queryByTestId(`item-row-${sohn.key}`)).toBeNull());
    await user.click(screen.getByTestId(`nav-smart-${smart.id}`));
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('1 card'));
  });
});

describe('merge dialog waits for its count', () => {
  it('keeps Merge disabled until the number of changed cards is known', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.choices.quickAdd('manufacturers', 'Henschel');
    const b = await repos.choices.quickAdd('manufacturers', 'Henschel & Sohn');
    repos.choices.removalImpact = () => new Promise(() => {});
    const { user } = await renderApp('/settings/lists/manufacturers', repos);
    await user.click(await screen.findByTestId(`merge-item-${b.key}`));
    const dialog = await screen.findByRole('alertdialog');
    await user.selectOptions(within(dialog).getByTestId('merge-target'), a.key);
    expect(within(dialog).getByTestId('confirm-merge')).toBeDisabled();
  });
});
