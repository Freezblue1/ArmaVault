import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderApp } from './render';

describe('app shell', () => {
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

  it('shows the new card in the library', async () => {
    const { user } = await renderApp('/');
    await user.click(await screen.findByTestId('new-card-button'));
    await user.type(screen.getByTestId('new-card-name'), 'Tiger I');
    await user.click(screen.getByTestId('new-card-submit'));
    await screen.findByTestId('card-name');
    await user.click(screen.getByTestId('nav-library'));
    expect(await screen.findByText('Tiger I')).toBeInTheDocument();
  });
});
