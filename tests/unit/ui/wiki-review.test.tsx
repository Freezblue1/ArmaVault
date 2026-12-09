import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

async function openNewTiger(repos?: Awaited<ReturnType<typeof makeTestRepos>>['repos']) {
  const app = await renderApp('/import/wiki?type=tank&q=Tiger%20II', repos);
  await app.user.click(await app.findByTestId('wiki-hit-Tiger II'));
  await app.findByRole('heading', { name: /Import from “Tiger II”/ });
  return app;
}

describe('Wikipedia import: review and apply', () => {
  it('applies the ticked values with the picked candidate and lands on the new card', async () => {
    const { user, repos } = await openNewTiger();
    expect(screen.getByTestId('review-name')).toHaveValue('Tiger II');
    // Tables count only when a row links a card: ticking "→ new Gun card" adds one.
    const applyCount = () => Number(/^Apply (\d+)$/.exec(screen.getByTestId('review-apply').textContent ?? '')![1]);
    const before = applyCount();
    expect(before).toBeGreaterThan(10);
    await user.click(screen.getByTestId('review-link-create-main_guns-0'));
    expect(applyCount()).toBe(before + 1);
    const pick = screen.getByTestId('review-pick-combat_weight');
    expect(within(pick).getAllByRole('option').map((o) => o.textContent)).toEqual([
      '68.5 t · early turret · spec box', '69.8 t · production turret · spec box', '68 t · Wikidata',
    ]);
    await user.selectOptions(pick, '0');
    await user.click(screen.getByTestId('review-apply'));
    expect(await screen.findByTestId('card-name')).toHaveTextContent('Tiger II');
    expect(within(screen.getByTestId('field-combat_weight')).getByRole('button', { name: 'Edit Combat weight' })).toHaveTextContent('68.5 t');
    expect(await screen.findByTestId('undo-toast')).toHaveTextContent(/^Imported \d+ values and 1 picture from Tiger II\./);
    expect(await repos.cards.list({ typeKeys: ['tank'] })).toHaveLength(1);
  });

  it('leaves an unticked value alone', async () => {
    const { user } = await openNewTiger();
    await user.click(screen.getByTestId('review-tick-nations'));
    await user.click(screen.getByTestId('review-apply'));
    await screen.findByTestId('card-name');
    expect(within(screen.getByTestId('field-nations')).getByRole('button', { name: /Edit Nations/ })).toHaveTextContent('Empty');
  });

  it('shows differing values unticked beside the card’s, and counts matches', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II', data: { number_built: { v: 489 }, crew: { v: 5 } } });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(await screen.findByTestId('card-import-wiki'));
    await user.click(await screen.findByTestId('wiki-hit-Tiger II'));
    const row = await screen.findByTestId('review-row-number_built');
    expect(within(row).getByTestId('review-tick-number_built')).not.toBeChecked();
    expect(row).toHaveTextContent('489');
    expect(row).toHaveTextContent('492');
    expect(screen.getByTestId('review-same')).toHaveTextContent(/^\d+ values? already match/);
    expect(screen.getByTestId('review-also')).toHaveTextContent(/Also in the article \(\d+\)/);
  });

  it('marks imported values until the owner edits them, keeping the citation', async () => {
    const { user } = await openNewTiger();
    await user.click(screen.getByTestId('review-apply'));
    const field = await screen.findByTestId('field-combat_weight');
    expect(within(field).getByTestId('imported-mark')).toHaveAttribute('title', expect.stringMatching(/^From Wikipedia, /));
    await user.click(within(field).getByRole('button', { name: 'Edit Combat weight' }));
    const box = within(field).getByRole('textbox');
    await user.clear(box);
    await user.type(box, '70{Enter}');
    await within(screen.getByTestId('field-combat_weight')).findByText('70 t');
    expect(within(screen.getByTestId('field-combat_weight')).queryByTestId('imported-mark')).toBeNull();
    expect(within(screen.getByTestId('field-combat_weight')).getByTestId('cite-marker')).toBeInTheDocument();
  });

  it('writes nothing on Cancel', async () => {
    const { user, repos } = await openNewTiger();
    await user.click(screen.getByTestId('review-cancel'));
    await screen.findByTestId('new-card-button');
    expect(await repos.cards.list({})).toHaveLength(0);
  });

  it('offers a retry for a picture that couldn’t be downloaded', async () => {
    const { user } = await openNewTiger();
    await user.click(screen.getByTestId('review-picture-0'));
    await user.click(screen.getByTestId('review-picture-1'));
    await user.click(screen.getByTestId('review-apply'));
    expect(await screen.findByTestId('undo-toast')).toHaveTextContent('1 picture couldn’t be downloaded');
    await user.click(screen.getByTestId('picture-retry'));
    expect(await screen.findByTestId('undo-toast')).toHaveTextContent('1 picture couldn’t be downloaded');
  });
});
