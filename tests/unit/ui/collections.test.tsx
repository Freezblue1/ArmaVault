import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { DEFAULT_QUERY, encodeQuery } from '../../../src/ui/library/useLibraryQuery';
import type { LibraryQuery } from '../../../src/core/search/query-types';

describe('tags and collections on the card page', () => {
  it('tags a card and finds it under the tag', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user } = await renderApp(`/card/${tiger.id}`, repos);
    const tags = await screen.findByTestId('card-tags');
    await user.click(within(tags).getByTestId('add-tag'));
    await user.type(within(tags).getByTestId('add-tag-input'), 'Favorites{Enter}');
    expect(await within(tags).findByText('Favorites')).toBeInTheDocument();
    const tag = (await repos.tags.list())[0]!;
    await user.click(await screen.findByTestId(`nav-tag-${tag.id}`));
    expect(await screen.findByTestId(`grid-card-${tiger.id}`)).toBeInTheDocument();
  });

  it('removes a tag from a card', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const t = await repos.tags.create('Favorites');
    await repos.tags.addToCards(t.id, [tiger.id]);
    const { user } = await renderApp(`/card/${tiger.id}`, repos);
    await user.click(await screen.findByRole('button', { name: 'Remove tag Favorites' }));
    await waitFor(async () => expect(await repos.tags.forCard(tiger.id)).toEqual([]));
  });

  it('adds a card to a collection from its page', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const c = await repos.collections.create('Kursk vehicles');
    const { user } = await renderApp(`/card/${tiger.id}`, repos);
    await user.click(await screen.findByTestId('add-to-collection'));
    await user.click(await screen.findByRole('menuitemcheckbox', { name: 'Kursk vehicles' }));
    await waitFor(async () => expect((await repos.collections.forCard(tiger.id)).map((x) => x.id)).toEqual([c.id]));
  });
});

describe('library selection', () => {
  it('adds selected cards to a collection', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const c = await repos.collections.create('Kursk');
    const { user } = await renderApp(`/?q=${encodeQuery({ ...DEFAULT_QUERY, view: 'table' })}`, repos);
    await user.click(await screen.findByTestId(`select-${a.id}`));
    await user.click(screen.getByTestId(`select-${b.id}`));
    const bar = screen.getByTestId('selection-bar');
    await user.selectOptions(within(bar).getByTestId('selection-collection'), c.id);
    await user.click(within(bar).getByTestId('selection-add-collection'));
    await waitFor(async () => expect((await repos.collections.list())[0]!.count).toBe(2));
    expect(await screen.findByTestId(`nav-collection-${c.id}`)).toHaveTextContent('2');
  });

  it('tags selected cards', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user } = await renderApp(`/?q=${encodeQuery({ ...DEFAULT_QUERY, view: 'table' })}`, repos);
    await user.click(await screen.findByTestId(`select-${a.id}`));
    const bar = screen.getByTestId('selection-bar');
    await user.type(within(bar).getByTestId('selection-tag'), 'Research');
    await user.click(within(bar).getByTestId('selection-add-tag'));
    await waitFor(async () => expect((await repos.tags.forCard(a.id)).map((t) => t.name)).toEqual(['Research']));
  });

  it('removes selected cards from the collection being viewed', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const c = await repos.collections.create('Kursk');
    await repos.collections.addCards(c.id, [a.id]);
    const { user } = await renderApp(`/collection/${c.id}?q=${encodeQuery({ ...DEFAULT_QUERY, view: 'table' })}`, repos);
    await user.click(await screen.findByTestId(`select-${a.id}`));
    await user.click(within(screen.getByTestId('selection-bar')).getByTestId('selection-remove-collection'));
    await waitFor(async () => expect((await repos.collections.list())[0]!.count).toBe(0));
  });
});

describe('smart collections', () => {
  const tanks: LibraryQuery = { ...DEFAULT_QUERY, conditions: [{ kind: 'type', anyOf: ['tank'] }], view: 'table' };

  it('saves the current library as a smart collection and reopens it', async () => {
    const { repos } = await makeTestRepos();
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.create({ typeKey: 'aircraft', name: 'Bf 109 G-6' });
    const { user } = await renderApp(`/?q=${encodeQuery(tanks)}`, repos);
    await user.click(await screen.findByTestId('save-smart'));
    await user.type(screen.getByTestId('smart-name'), 'All tanks{Enter}');
    await waitFor(async () => expect((await repos.smart.list()).map((s) => s.name)).toEqual(['All tanks']));
    const s = (await repos.smart.list())[0]!;
    expect(s.query).toEqual(tanks);
    await user.click(screen.getByTestId('nav-library'));
    await user.click(await screen.findByTestId(`nav-smart-${s.id}`));
    expect(await screen.findByRole('heading', { name: 'All tanks' })).toBeInTheDocument();
    expect(await screen.findByTestId('library-table')).toBeInTheDocument();
    expect(screen.getByTestId('filter-chip-0')).toHaveTextContent('Type: Tank');
    expect(screen.queryByText('Bf 109 G-6')).not.toBeInTheDocument();
  });

  it('updates a smart collection after changing its filters', async () => {
    const { repos } = await makeTestRepos();
    const s = await repos.smart.save('All tanks', tanks);
    const { user } = await renderApp(`/smart/${s.id}`, repos);
    await user.click(await screen.findByTestId('remove-filter-0'));
    await user.click(await screen.findByTestId('update-smart'));
    await waitFor(async () => expect((await repos.smart.get(s.id))!.query.conditions).toEqual([]));
  });

  it('renames and deletes a smart collection', async () => {
    const { repos } = await makeTestRepos();
    const s = await repos.smart.save('All tanks', tanks);
    const { user } = await renderApp(`/smart/${s.id}`, repos);
    await user.click(await screen.findByTestId('rename-view'));
    const input = screen.getByTestId('rename-view-input');
    await user.clear(input);
    await user.type(input, 'Tanks{Enter}');
    await waitFor(async () => expect((await repos.smart.get(s.id))!.name).toBe('Tanks'));
    await user.click(screen.getByTestId('delete-view'));
    await user.click(await screen.findByTestId('confirm-delete-view'));
    await waitFor(async () => expect(await repos.smart.list()).toEqual([]));
    expect(await screen.findByRole('heading', { name: 'Library' })).toBeInTheDocument();
  });
});
