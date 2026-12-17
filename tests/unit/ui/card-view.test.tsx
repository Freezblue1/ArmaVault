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
      'section-tank_s01_identity', 'section-tank_s02_specs', 'section-tank_s03_mobility', 'section-tank_s04_armor',
      'section-tank_s05_firepower', 'section-tank_s06_crew', 'section-tank_s07_combat', 'section-tank_s08_variants',
      'section-tank_s09_operators', 'section-tank_s10_upgrades', 'section-tank_s11_assessment', 'section-tank_s12_legacy',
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
    expect(await screen.findByTestId('card-name')).toHaveTextContent('Tiger I');
  });

  it('remembers collapsed sections per type', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const first = await renderApp(`/card/${a.id}`, repos);
    const head = within(await screen.findByTestId('section-tank_s03_mobility')).getByRole('button', { name: /^mobility/i });
    await first.user.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    first.unmount();
    await renderApp(`/card/${a.id}`, repos);
    const again = within(await screen.findByTestId('section-tank_s03_mobility')).getByRole('button', { name: /^mobility/i });
    expect(again).toHaveAttribute('aria-expanded', 'false');
  });

  it('starts empty sections collapsed once something is filled', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { crew: { v: 5 } } });
    await renderApp(`/card/${card.id}`, repos);
    const head = async (key: string, name: RegExp) => within(await screen.findByTestId(`section-${key}`)).getByRole('button', { name });
    expect(await head('tank_s02_specs', /^basic specs/i)).toHaveAttribute('aria-expanded', 'true');
    expect(await head('tank_s03_mobility', /^mobility/i)).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows every section open on a new card', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'New tank' });
    await renderApp(`/card/${card.id}`, repos);
    await screen.findByTestId('section-tank_s12_legacy');
    const heads = screen.getAllByTestId(/^section-/).map((s) => within(s).getAllByRole('button')[0]!);
    expect(heads.every((h) => h.getAttribute('aria-expanded') === 'true')).toBe(true);
  });

  it('keeps a section the owner opened open', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { crew: { v: 5 } } });
    const first = await renderApp(`/card/${card.id}`, repos);
    const head = within(await screen.findByTestId('section-tank_s03_mobility')).getByRole('button', { name: /^mobility/i });
    await first.user.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'true');
    first.unmount();
    await renderApp(`/card/${card.id}`, repos);
    expect(within(await screen.findByTestId('section-tank_s03_mobility')).getByRole('button', { name: /^mobility/i }))
      .toHaveAttribute('aria-expanded', 'true');
  });

  it('hides empty fields in reading mode', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { nickname: { v: 'Tiger' } } });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await screen.findByTestId('field-alt_names');
    await user.click(screen.getByTestId('toggle-hide-empty'));
    expect(screen.queryByTestId('field-alt_names')).not.toBeInTheDocument();
    expect(screen.getByTestId('field-nickname')).toBeInTheDocument();
    expect(screen.queryByTestId('section-tank_s03_mobility')).not.toBeInTheDocument();
  });

  it('says so when the card does not exist', async () => {
    await renderApp('/card/nope');
    expect(await screen.findByText(/no longer exists/i)).toBeInTheDocument();
  });
});
