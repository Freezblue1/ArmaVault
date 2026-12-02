import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

describe('card view', () => {
  it('shows the card’s sections in type order', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await renderApp(`/card/${card.id}`, repos);
    await screen.findByTestId('card-name');
    const keys = screen.getAllByTestId(/^section-/).map((el) => el.dataset.testid);
    expect(keys).toEqual([
      'section-identity', 'section-origin', 'section-service', 'section-history', 'section-track_record',
      'section-assessment', 'section-tank_offense', 'section-tank_defense', 'section-tank_mobility', 'section-tank_crew_dims',
    ]);
  });

  it('renames the card in place', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger' });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(await screen.findByTestId('card-name'));
    const input = screen.getByTestId('card-name-input');
    await user.clear(input);
    await user.type(input, 'Tiger I{Enter}');
    await waitFor(async () => expect((await repos.cards.get(card.id))!.name).toBe('Tiger I'));
    expect(await screen.findByTestId(`sidebar-card-${card.id}`)).toHaveTextContent('Tiger I');
  });

  it('remembers collapsed sections per type', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const first = await renderApp(`/card/${a.id}`, repos);
    const head = within(await screen.findByTestId('section-history')).getByRole('button', { name: /history/i });
    await first.user.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    first.unmount();
    await renderApp(`/card/${a.id}`, repos);
    const again = within(await screen.findByTestId('section-history')).getByRole('button', { name: /history/i });
    expect(again).toHaveAttribute('aria-expanded', 'false');
  });

  it('hides empty fields in reading mode', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { nickname: { v: 'Tiger' } } });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await screen.findByTestId('field-crew');
    await user.click(screen.getByTestId('toggle-hide-empty'));
    expect(screen.queryByTestId('field-crew')).not.toBeInTheDocument();
    expect(screen.getByTestId('field-nickname')).toBeInTheDocument();
    expect(screen.queryByTestId('section-tank_mobility')).not.toBeInTheDocument();
  });

  it('says so when the card does not exist', async () => {
    await renderApp('/card/nope');
    expect(await screen.findByText(/no longer exists/i)).toBeInTheDocument();
  });
});
