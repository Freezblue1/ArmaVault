import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { DEFAULT_QUERY, decodeQuery, encodeQuery } from '../../../src/ui/library/useLibraryQuery';
import type { LibraryQuery } from '../../../src/core/search/query-types';

describe('library query in the URL', () => {
  it('round-trips, including unicode text', () => {
    const q: LibraryQuery = { conditions: [{ kind: 'text', query: 'ИС-2 “88”' }, { kind: 'inService', from: 1942, to: 1944 }], sort: { path: 'service_entry', dir: 'desc' }, view: 'table' };
    expect(decodeQuery(encodeQuery(q))).toEqual(q);
  });

  it('falls back to the default for missing or broken values', () => {
    expect(decodeQuery(null)).toEqual(DEFAULT_QUERY);
    expect(decodeQuery('%7Bnot json')).toEqual(DEFAULT_QUERY);
    expect(decodeQuery(encodeURIComponent('{"conditions":"x"}'))).toEqual(DEFAULT_QUERY);
  });
});

describe('navigation', () => {
  it('shows vehicles in the library home', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36' });
    await renderApp('/', repos);
    expect(await screen.findByTestId(`grid-card-${tiger.id}`)).toHaveTextContent('Tiger I');
    expect(screen.queryByTestId(`grid-card-${gun.id}`)).not.toBeInTheDocument();
  });

  it('invites creating or loading cards when the library is empty', async () => {
    await renderApp('/');
    expect(await screen.findByText(/no cards yet/i)).toBeInTheDocument();
  });

  it('lists collections, smart collections and tags in the sidebar', async () => {
    const { repos } = await makeTestRepos();
    const c = await repos.collections.create('Kursk vehicles');
    const s = await repos.smart.save('Cold War MBTs', { conditions: [], sort: { path: '$name', dir: 'asc' } });
    const t = await repos.tags.create('Favorites');
    await renderApp('/', repos);
    expect(await screen.findByTestId(`nav-collection-${c.id}`)).toHaveTextContent('Kursk vehicles');
    expect(screen.getByTestId(`nav-smart-${s.id}`)).toHaveTextContent('Cold War MBTs');
    expect(screen.getByTestId(`nav-tag-${t.id}`)).toHaveTextContent('Favorites');
    expect(screen.getByTestId('nav-settings')).toBeInTheDocument();
  });

  it('creates a collection from the sidebar', async () => {
    const { user, repos } = await renderApp('/');
    await user.click(await screen.findByTestId('new-collection'));
    await user.type(screen.getByTestId('new-collection-name'), 'To research{Enter}');
    await waitFor(async () => expect((await repos.collections.list()).map((c) => c.name)).toEqual(['To research']));
  });

  it('returns to the same filtered library after opening a card', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const q: LibraryQuery = { ...DEFAULT_QUERY, conditions: [{ kind: 'text', query: 'tiger' }] };
    const { user } = await renderApp(`/?q=${encodeQuery(q)}`, repos);
    await user.click(await screen.findByTestId(`grid-card-${tiger.id}`));
    expect(await screen.findByTestId('card-name')).toHaveTextContent('Tiger I');
    await user.click(screen.getByTestId('back-to-library'));
    expect(await screen.findByTestId(`grid-card-${tiger.id}`)).toBeInTheDocument();
    expect(screen.queryByText('Panther')).not.toBeInTheDocument();
  });

  it('opens a collection view showing its cards of any type', async () => {
    const { repos } = await makeTestRepos();
    const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36' });
    const c = await repos.collections.create('Guns');
    await repos.collections.addCards(c.id, [gun.id]);
    await renderApp(`/collection/${c.id}`, repos);
    expect(await screen.findByTestId(`grid-card-${gun.id}`)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Guns' })).toBeInTheDocument();
  });
});
