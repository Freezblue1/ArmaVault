import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { COMMON_SECTIONS } from '../../../src/core/repo';
import type { ImportPlan } from '../../../src/core/wiki/importer';

async function citedTiger() {
  const { repos } = await makeTestRepos();
  const p = (await repos.wiki.read({ typeKey: 'tank' }, 'Tiger II')) as ImportPlan;
  const { cardId } = await repos.wiki.apply(p, { rows: p.rows.map((r) => ({ fieldKey: r.fieldKey, tick: true, pick: r.pick })), pictures: [] });
  return { repos, cardId };
}

describe('Wikipedia import: finding the article', () => {
  it('opens the search from a card, prefilled with its name', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II' });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(await screen.findByTestId('card-import-wiki'));
    expect(await screen.findByTestId('wiki-search-input')).toHaveValue('Tiger II');
    expect(await screen.findByTestId('wiki-hit-Tiger II')).toHaveTextContent('Tiger II');
  });

  it('goes straight to the review when the card already cites an article', async () => {
    const { repos, cardId } = await citedTiger();
    const { user } = await renderApp(`/card/${cardId}`, repos);
    await user.click(await screen.findByTestId('card-import-wiki'));
    expect(await screen.findByRole('heading', { name: /Import from “Tiger II”/ })).toBeInTheDocument();
  });

  it('goes back to the search from the review for a different article', async () => {
    const { repos, cardId } = await citedTiger();
    const { user } = await renderApp(`/card/${cardId}`, repos);
    await user.click(await screen.findByTestId('card-import-wiki'));
    await user.click(await screen.findByTestId('review-other-article'));
    expect(await screen.findByTestId('wiki-search-input')).toHaveValue('Tiger II');
    expect(await screen.findByTestId('wiki-hit-Tiger II')).toBeInTheDocument();
  });

  it('starts a new card from Wikipedia, following a redirect', async () => {
    const { user } = await renderApp('/');
    await user.click(await screen.findByTestId('new-card-button'));
    await user.click(await screen.findByTestId('new-card-type-tank'));
    await user.type(screen.getByTestId('new-card-name'), 'King Tiger');
    await user.click(screen.getByTestId('new-card-wiki'));
    expect(await screen.findByTestId('wiki-search-input')).toHaveValue('King Tiger');
    await user.click(await screen.findByTestId('wiki-hit-Tiger II'));
    expect(await screen.findByRole('heading', { name: /Import from “Tiger II”/ })).toBeInTheDocument();
  });

  it('warns when the article is already in the library', async () => {
    const { repos, cardId } = await citedTiger();
    const { user } = await renderApp('/import/wiki?type=tank&q=Tiger%20II', repos);
    await user.click(await screen.findByTestId('wiki-hit-Tiger II'));
    expect(await screen.findByText('Tiger II is already in your library.')).toBeInTheDocument();
    await user.click(screen.getByTestId('wiki-existing-open'));
    expect(await screen.findByTestId('card-name')).toHaveTextContent('Tiger II');
    expect(screen.getByRole('article')).toHaveAttribute('aria-label', (await repos.cards.get(cardId))!.name);
  });

  it('says when Wikipedia can’t be reached, and retries', async () => {
    const { user } = await renderApp('/import/wiki?type=tank&q=Panther');
    expect(await screen.findByTestId('wiki-error')).toHaveTextContent('Couldn’t reach Wikipedia. Check your connection and try again.');
    await user.click(screen.getByTestId('wiki-retry'));
    expect(await screen.findByTestId('wiki-error')).toBeInTheDocument();
  });

  it('lists the articles on a disambiguation page', async () => {
    const { user } = await renderApp('/import/wiki?type=tank');
    await user.type(await screen.findByTestId('wiki-link-input'), 'https://en.wikipedia.org/wiki/Tiger_(disambiguation){Enter}');
    expect(await screen.findByText('This is a list of articles; pick one of them')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^wiki-disambig-/).length).toBeGreaterThan(3);
  });

  it('says when an article has nothing to import, or doesn’t exist', async () => {
    const { user } = await renderApp('/import/wiki?type=tank');
    await user.type(await screen.findByTestId('wiki-link-input'), 'https://en.wikipedia.org/wiki/Zimmerit{Enter}');
    expect(await screen.findByTestId('wiki-error')).toHaveTextContent('Nothing to import from this article.');
    const input = screen.getByTestId('wiki-link-input');
    await user.clear(input);
    await user.type(input, 'https://en.wikipedia.org/wiki/No_such_article_xyz{Enter}');
    expect(await screen.findByTestId('wiki-error')).toHaveTextContent('No article called “No such article xyz”.');
  });

  it('offers the import only on types with a field it can fill', async () => {
    const { repos } = await makeTestRepos();
    const t = await repos.typeEdit.createType({ name: 'Note', namePlural: 'Notes', icon: 'document', category: 'reference' });
    for (const g of COMMON_SECTIONS) await repos.typeEdit.detachSection(t.key, g);
    const group = await repos.typeEdit.addSection(t.key, 'Notes');
    await repos.typeEdit.addField(group.key, { label: 'Notes', kind: 'text', config: {} });
    const card = await repos.cards.create({ typeKey: t.key, name: 'A note' });
    await renderApp(`/card/${card.id}`, repos);
    await screen.findByTestId('card-edit-type');
    expect(screen.queryByTestId('card-import-wiki')).toBeNull();
    const header = screen.getByTestId('card-edit-type').parentElement!;
    expect(within(header).queryByText(/Wikipedia/)).toBeNull();
  });
});
