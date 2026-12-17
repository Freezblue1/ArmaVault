import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

async function library() {
  const { repos } = await makeTestRepos();
  const jentz = await repos.sources.create({ kind: 'book', title: 'Panzer Tracts 5-4', author: 'Thomas Jentz', year: 2003 });
  const video = await repos.sources.create({ kind: 'video', title: 'Tank Chats: Panther', author: 'The Tank Museum' });
  const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { combat_weight: { v: 44800 } } });
  await repos.cards.setCitations(card.id, { field: 'combat_weight' }, [{ sourceId: jentz.id, page: '12' }]);
  await repos.cards.setField(card.id, 'history', { v: { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'MAN won.', marks: [{ type: 'citation', attrs: { sourceId: jentz.id } }] },
  ] }] } });
  return { repos, jentz, video, card };
}

describe('sources pages', () => {
  it('lists sources with kind and usage, and searches by title or author', async () => {
    const { repos, jentz, video } = await library();
    const { user } = await renderApp('/', repos);
    await user.click(await screen.findByTestId('nav-sources'));
    expect(await screen.findByTestId(`source-row-${jentz.id}`)).toHaveTextContent(/Panzer Tracts 5-4.*Thomas Jentz.*Book.*2/);
    expect(screen.getByTestId(`source-row-${video.id}`)).toHaveTextContent(/Video.*0/);
    await user.type(screen.getByTestId('source-search'), 'tank museum');
    await waitFor(() => expect(screen.queryByTestId(`source-row-${jentz.id}`)).toBeNull());
    expect(screen.getByTestId(`source-row-${video.id}`)).toBeInTheDocument();
  });

  it('shows where a source is cited and edits its details', async () => {
    const { repos, jentz, card } = await library();
    const { user } = await renderApp(`/sources/${jentz.id}`, repos);
    const cited = await screen.findByTestId('source-cited-by');
    await waitFor(() => expect(cited).toHaveTextContent(/Panther.*Combat weight/));
    expect(cited).toHaveTextContent('in Identity and history notes');
    expect(within(cited).getAllByRole('link')[0]).toHaveAttribute('href', `/card/${card.id}`);

    const publisher = screen.getByLabelText('Publisher');
    await user.type(publisher, 'Darlington');
    await user.tab();
    await waitFor(async () => expect((await repos.sources.get(jentz.id))!.publisher).toBe('Darlington'));
  });

  it('warns how often a source is cited before deleting; citations then show "Deleted source"', async () => {
    const { repos, jentz, card } = await library();
    const { user } = await renderApp(`/sources/${jentz.id}`, repos);
    await user.click(await screen.findByTestId('source-delete'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Cited 2 times; those citations will show “Deleted source”');
    await user.click(screen.getByTestId('confirm-delete-source'));
    await waitFor(async () => expect((await repos.sources.get(jentz.id))!.deleted).toBe(true));
    expect(await screen.findByTestId('undo-toast')).toBeInTheDocument();

    const app = await renderApp(`/card/${card.id}`, repos);
    const marker = await within(await app.findByTestId('field-combat_weight')).findByTestId('cite-marker');
    await waitFor(() => expect(marker).toHaveAttribute('title', 'Deleted source, p. 12'));
  });

  it('Ctrl+K finds a source and opens its page', async () => {
    const { repos, jentz } = await library();
    const { user } = await renderApp('/', repos);
    await screen.findByTestId('nav-sources');
    await user.keyboard('{Control>}k{/Control}');
    await user.type(await screen.findByTestId('quick-search-input'), 'Panzer Tracts');
    await user.click(await screen.findByTestId(`quick-result-${jentz.id}`));
    expect(await screen.findByRole('heading', { name: 'Panzer Tracts 5-4' })).toBeInTheDocument();
  });
});
