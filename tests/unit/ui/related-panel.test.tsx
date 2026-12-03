import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

async function twoTanks() {
  const { repos } = await makeTestRepos();
  const pz4 = await repos.cards.create({ typeKey: 'tank', name: 'Panzer IV' });
  const panther = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
  return { repos, pz4, panther };
}

type User = Awaited<ReturnType<typeof renderApp>>['user'];

async function addRelation(user: User, typeKey: string, otherName: string, note = '') {
  const panel = await screen.findByTestId('related-panel');
  await user.click(within(panel).getByTestId('add-relation'));
  await user.selectOptions(within(panel).getByTestId('relation-type'), typeKey);
  await user.type(within(panel).getByTestId('card-search'), otherName);
  await user.click(await within(panel).findByRole('checkbox', { name: otherName }));
  if (note) await user.type(within(panel).getByTestId('relation-note'), note);
  await user.click(within(panel).getByTestId('relation-save'));
}

describe('related panel', () => {
  it('adds a relation and shows the reverse on the other card', async () => {
    const { repos, pz4, panther } = await twoTanks();
    const { user } = await renderApp(`/card/${panther.id}`, repos);
    await addRelation(user, 'successor_of:out', 'Panzer IV', 'Planned replacement');
    const group = await screen.findByRole('group', { name: 'Successor of' });
    expect(within(group).getByRole('link', { name: 'Panzer IV' })).toHaveAttribute('href', `/card/${pz4.id}`);
    await user.click(within(group).getByRole('link', { name: 'Panzer IV' }));
    const reverse = await screen.findByRole('group', { name: 'Predecessor of' });
    expect(within(reverse).getByRole('link', { name: 'Panther' })).toBeInTheDocument();
  });

  it('words the type choices from this card and explains a duplicate', async () => {
    const { repos, pz4, panther } = await twoTanks();
    await repos.relations.add({ typeKey: 'successor_of', fromId: panther.id, toId: pz4.id });
    const { user } = await renderApp(`/card/${panther.id}`, repos);
    const panel = await screen.findByTestId('related-panel');
    await user.click(within(panel).getByTestId('add-relation'));
    expect(within(panel).getByRole('option', { name: 'Successor of' })).toBeInTheDocument();
    expect(within(panel).getByRole('option', { name: 'Predecessor of' })).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    await addRelation(user, 'successor_of:out', 'Panzer IV');
    expect(await within(panel).findByRole('alert')).toHaveTextContent('These cards are already linked this way');
  });

  it('enters the reverse wording from this card and stores it the right way round', async () => {
    const { repos } = await makeTestRepos();
    const t34 = await repos.cards.create({ typeKey: 'tank', name: 'T-34' });
    const t3485 = await repos.cards.create({ typeKey: 'tank', name: 'T-34-85' });
    const { user } = await renderApp(`/card/${t34.id}`, repos);
    await addRelation(user, 'variant_of:in', 'T-34-85');
    const group = await screen.findByRole('group', { name: 'Has variant' });
    expect(within(group).getByRole('link', { name: 'T-34-85' })).toBeInTheDocument();
    expect((await repos.relations.forCard(t3485.id))[0]).toMatchObject({ label: 'Variant of', direction: 'out', otherName: 'T-34' });
  });

  it('treats the reverse wording of an existing link as a duplicate', async () => {
    const { repos, pz4, panther } = await twoTanks();
    await repos.relations.add({ typeKey: 'successor_of', fromId: panther.id, toId: pz4.id });
    const { user } = await renderApp(`/card/${pz4.id}`, repos);
    await addRelation(user, 'successor_of:in', 'Panther');
    expect(await within(screen.getByTestId('related-panel')).findByRole('alert')).toHaveTextContent('These cards are already linked this way');
    expect(await repos.relations.forCard(pz4.id)).toHaveLength(1);
  });

  it('removes a relation with undo', async () => {
    const { repos, pz4, panther } = await twoTanks();
    const id = await repos.relations.add({ typeKey: 'faced_in_combat', fromId: panther.id, toId: pz4.id });
    const { user } = await renderApp(`/card/${pz4.id}`, repos);
    await user.click(await screen.findByTestId(`remove-relation-${id}`));
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Faced in combat' })).not.toBeInTheDocument());
    expect(await repos.relations.forCard(pz4.id)).toEqual([]);
    await user.click(await screen.findByTestId('undo-delete'));
    expect(await screen.findByRole('group', { name: 'Faced in combat' })).toBeInTheDocument();
  });

  it('lists vehicles that share the main gun', async () => {
    const { repos } = await makeTestRepos();
    const gun = await repos.cards.create({ typeKey: 'gun', name: '7.5 cm KwK 40' });
    const pz = await repos.cards.create({ typeKey: 'tank', name: 'Panzer IV H', data: { main_guns: { v: [{ _id: 'm', gun: { v: gun.id } }] } } });
    await repos.cards.create({ typeKey: 'tank', name: 'StuG III G', data: { main_guns: { v: [{ _id: 'm', gun: { v: gun.id } }] } } });
    await renderApp(`/card/${pz.id}`, repos);
    const group = await screen.findByRole('group', { name: 'Shares 7.5 cm KwK 40 with' });
    expect(within(group).getByRole('link', { name: 'StuG III G' })).toBeInTheDocument();
  });

  it('offers Show lineage only when the card has lineage links', async () => {
    const { repos, pz4, panther } = await twoTanks();
    const first = await renderApp(`/card/${pz4.id}`, repos);
    await screen.findByTestId('related-panel');
    expect(screen.queryByTestId('show-lineage')).not.toBeInTheDocument();
    first.unmount();
    await repos.relations.add({ typeKey: 'successor_of', fromId: panther.id, toId: pz4.id });
    await renderApp(`/card/${pz4.id}`, repos);
    expect(await screen.findByTestId('show-lineage')).toHaveAttribute('href', `/lineage?card=${pz4.id}`);
  });
});
