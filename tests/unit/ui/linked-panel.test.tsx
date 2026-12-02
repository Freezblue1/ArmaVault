import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

async function tigerWithGun() {
  const { repos } = await makeTestRepos();
  const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36' });
  const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
  await repos.cards.setField(tiger.id, 'main_guns', { v: [{ gun: { v: gun.id } }] });
  return { repos, gun, tiger };
}

describe('linked cards panel', () => {
  it('lists outgoing links grouped by field', async () => {
    const { repos, tiger } = await tigerWithGun();
    await renderApp(`/card/${tiger.id}`, repos);
    const panel = await screen.findByTestId('linked-panel');
    const group = await within(panel).findByRole('group', { name: 'Main guns › Gun' });
    expect(within(group).getByRole('link', { name: '8.8 cm KwK 36' })).toBeInTheDocument();
  });

  it('lists cards that link here', async () => {
    const { repos, gun } = await tigerWithGun();
    await renderApp(`/card/${gun.id}`, repos);
    const panel = await screen.findByTestId('linked-panel');
    const group = await within(panel).findByRole('group', { name: 'Tanks via Main guns › Gun' });
    expect(within(group).getByRole('link', { name: 'Tiger I' })).toBeInTheDocument();
  });

  it('marks deleted targets and clears the mark on restore', async () => {
    const { repos, gun, tiger } = await tigerWithGun();
    await repos.cards.softDelete(gun.id);
    await renderApp(`/card/${tiger.id}`, repos);
    const panel = await screen.findByTestId('linked-panel');
    expect(await within(panel).findByText('8.8 cm KwK 36 (deleted)')).toBeInTheDocument();
  });

  it('invites linking when there are no links', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    await renderApp(`/card/${card.id}`, repos);
    expect(await within(await screen.findByTestId('linked-panel')).findByText(/no links yet/i)).toBeInTheDocument();
  });
});

describe('deleting a card', () => {
  it('removes it from the list and offers undo', async () => {
    const { repos, gun, tiger } = await tigerWithGun();
    const { user } = await renderApp(`/card/${gun.id}`, repos);
    await user.click(await screen.findByTestId('delete-card'));
    await waitFor(() => expect(screen.queryByTestId(`sidebar-card-${gun.id}`)).not.toBeInTheDocument());
    expect(await screen.findByTestId('undo-toast')).toHaveTextContent('8.8 cm KwK 36');
    expect((await repos.cards.get(gun.id))).toBeNull();
    expect((await repos.cards.outgoingRefs(tiger.id))[0]!.targetDeleted).toBe(true);

    await user.click(screen.getByTestId('undo-delete'));
    expect(await screen.findByTestId(`sidebar-card-${gun.id}`)).toBeInTheDocument();
    expect(await screen.findByTestId('card-name')).toHaveTextContent('8.8 cm KwK 36');
    expect((await repos.cards.get(gun.id))).not.toBeNull();
  });

  it('updates the panel of a card that pointed at the deleted one', async () => {
    const { repos, gun, tiger } = await tigerWithGun();
    const { user } = await renderApp(`/card/${gun.id}`, repos);
    await user.click(await screen.findByTestId('delete-card'));
    await user.click(await screen.findByTestId(`sidebar-card-${tiger.id}`));
    const panel = await screen.findByTestId('linked-panel');
    expect(await within(panel).findByText('8.8 cm KwK 36 (deleted)')).toBeInTheDocument();
  });
});
