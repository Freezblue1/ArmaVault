import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { DEFAULT_QUERY, decodeQuery, encodeQuery } from '../../../src/ui/library/useLibraryQuery';
import { capNotice } from '../../../src/ui/library/LibraryView';
import type { LibraryQuery } from '../../../src/core/search/query-types';

const table: LibraryQuery = { ...DEFAULT_QUERY, view: 'table' };

describe('Phase 2 review fixes (UI)', () => {
  it('rejects queries with malformed conditions from the URL', () => {
    expect(decodeQuery(encodeURIComponent(JSON.stringify({ conditions: [null, { kind: 'type', anyOf: ['tank'] }], sort: { path: '$name', dir: 'asc' } })))).toEqual(DEFAULT_QUERY);
    expect(decodeQuery(encodeURIComponent(JSON.stringify({ conditions: [{ kind: 'bogus' }], sort: { path: '$name', dir: 'asc' } })))).toEqual(DEFAULT_QUERY);
  });

  it('closes an open filter editor when the filters change underneath it', async () => {
    const { repos } = await makeTestRepos();
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { role: { v: 'heavy' } } });
    const q: LibraryQuery = { ...DEFAULT_QUERY, conditions: [{ kind: 'type', anyOf: ['tank'] }, { kind: 'choice', paths: ['role'], anyOf: ['heavy'] }] };
    const { user } = await renderApp(`/?q=${encodeQuery(q)}`, repos);
    await user.click(within(await screen.findByTestId('filter-chip-1')).getAllByRole('button')[0]!);
    expect(await screen.findByTestId('filter-editor')).toBeInTheDocument();
    await user.click(screen.getByTestId('clear-filters'));
    await waitFor(() => expect(screen.queryByTestId('filter-editor')).not.toBeInTheDocument());
    expect(await screen.findByText('Tiger I')).toBeInTheDocument();
  });

  it('clears the selection when the filters change', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.create({ typeKey: 'aircraft', name: 'Bf 109' });
    const { user } = await renderApp(`/?q=${encodeQuery(table)}`, repos);
    await user.click(await screen.findByTestId(`select-${tiger.id}`));
    expect(screen.getByTestId('selection-bar')).toBeInTheDocument();
    await user.click(screen.getByTestId('add-filter'));
    await user.click(await screen.findByTestId('add-filter-type'));
    await user.click(within(screen.getByTestId('filter-editor')).getByRole('checkbox', { name: 'Aircraft' }));
    await user.click(screen.getByTestId('filter-apply'));
    await waitFor(() => expect(screen.queryByTestId('selection-bar')).not.toBeInTheDocument());
  });

  it('keeps the number of shown rows when coming back from a card', async () => {
    const { repos } = await makeTestRepos();
    for (let i = 0; i < 260; i++) await repos.cards.create({ typeKey: 'tank', name: `Tank ${String(i).padStart(3, '0')}` });
    const { user } = await renderApp(`/?q=${encodeQuery(table)}`, repos);
    await user.click(await screen.findByRole('button', { name: /show more/i }));
    await waitFor(() => expect(screen.getAllByTestId(/^row-/)).toHaveLength(260));
    await user.click(screen.getByRole('link', { name: 'Tank 250' }));
    await user.click(await screen.findByTestId('back-to-library'));
    await waitFor(() => expect(screen.getAllByTestId(/^row-/)).toHaveLength(260));
  });

  it('returns to the top when the filters change', async () => {
    const { repos } = await makeTestRepos();
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user } = await renderApp(`/?q=${encodeQuery(table)}`, repos);
    await screen.findByText('Tiger I');
    const scroller = document.querySelector('.library-scroll')!;
    scroller.scrollTop = 500;
    await user.click(screen.getByTestId('sort-service_entry'));
    await waitFor(() => expect(scroller.scrollTop).toBe(0));
  });

  it('shows choices added after a filter list was first opened', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('add-filter'));
    await user.click(await screen.findByTestId('add-filter-family'));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByTestId(`grid-card-${tiger.id}`));
    const field = await screen.findByTestId('field-family');
    await user.click(within(field).getByRole('button', { name: /^edit\b/i }));
    await user.type(within(field).getByRole('combobox'), 'Tiger family');
    await user.click(await screen.findByRole('option', { name: /add “Tiger family”/i }));
    await user.click(screen.getByTestId('back-to-library'));
    await user.click(await screen.findByTestId('add-filter'));
    await user.click(await screen.findByTestId('add-filter-family'));
    expect(await within(screen.getByTestId('filter-editor')).findByRole('checkbox', { name: 'Tiger family' })).toBeInTheDocument();
  });

  it('does not offer link columns that would show internal ids', async () => {
    const { repos } = await makeTestRepos();
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user } = await renderApp(`/?q=${encodeQuery(table)}`, repos);
    await user.click(await screen.findByTestId('column-picker'));
    expect(await screen.findByRole('checkbox', { name: 'Combat weight' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Main guns › Gun' })).not.toBeInTheDocument();
  });

  it('says when results are capped', () => {
    expect(capNotice(5000, 2000)).toBe('Showing the first 2,000 of 5,000 cards. Add filters to narrow the list.');
    expect(capNotice(20, 20)).toBeNull();
  });
});
