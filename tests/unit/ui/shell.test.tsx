import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

describe('app shell', () => {
  it('lists cards in the sidebar', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await renderApp('/', repos);
    expect(await screen.findByTestId(`sidebar-card-${tiger.id}`)).toHaveTextContent('Tiger I');
  });

  it('filters the sidebar by name', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const { user } = await renderApp('/', repos);
    await screen.findByTestId(`sidebar-card-${tiger.id}`);
    await user.type(screen.getByTestId('sidebar-search'), 'tig');
    expect(await screen.findByTestId(`sidebar-card-${tiger.id}`)).toBeInTheDocument();
    await user.clear(screen.getByTestId('sidebar-search'));
    await user.type(screen.getByTestId('sidebar-search'), 'spit');
    await waitFor(() => expect(screen.queryByTestId(`sidebar-card-${tiger.id}`)).not.toBeInTheDocument());
  });

  it('puts reference cards under a Reference heading', async () => {
    const { repos } = await makeTestRepos();
    const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36' });
    await renderApp('/', repos);
    const reference = await screen.findByRole('region', { name: 'Reference' });
    expect(within(reference).getByTestId(`sidebar-card-${gun.id}`)).toBeInTheDocument();
  });

  it('creates a card from the new card dialog and opens it', async () => {
    const { user, repos } = await renderApp('/');
    await user.click(await screen.findByTestId('new-card-button'));
    await user.click(await screen.findByTestId('new-card-type-aircraft'));
    await user.type(screen.getByTestId('new-card-name'), 'Bf 109 G-6');
    await user.click(screen.getByTestId('new-card-submit'));
    expect(await screen.findByTestId('card-name')).toHaveTextContent('Bf 109 G-6');
    const cards = await repos.cards.list();
    expect(cards.map((c) => [c.name, c.typeKey])).toEqual([['Bf 109 G-6', 'aircraft']]);
  });

  it('shows an invitation when nothing is selected', async () => {
    await renderApp('/');
    expect(await screen.findByText(/create your first card|pick a card/i)).toBeInTheDocument();
  });
});
