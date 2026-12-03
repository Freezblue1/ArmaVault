import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';

async function withSamples() {
  const { repos } = await makeTestRepos();
  await repos.maintenance.loadSamples();
  const t34 = (await repos.cards.list({ nameQuery: 'T-34 (1941)' }))[0]!;
  const t3485 = (await repos.cards.list({ nameQuery: 'T-34-85' }))[0]!;
  return { repos, t34, t3485 };
}

describe('lineage page', () => {
  it('shows a card’s lineage in generation rows', async () => {
    const { repos, t34, t3485 } = await withSamples();
    await renderApp(`/lineage?card=${t34.id}`, repos);
    expect(await screen.findByTestId(`lineage-node-${t34.id}`)).toHaveAttribute('data-gen', '0');
    expect(screen.getByTestId(`lineage-node-${t3485.id}`)).toHaveAttribute('data-gen', '1');
    expect(screen.getByText(/variant/i, { selector: '.legend *' })).toBeInTheDocument();
  });

  it('shows a family chosen from the list', async () => {
    const { repos, t34, t3485 } = await withSamples();
    const { user } = await renderApp('/lineage', repos);
    const fam = (await repos.choices.items('families')).find((i) => i.label === 'T-34')!;
    await user.selectOptions(await screen.findByTestId('lineage-family'), fam.key);
    expect(await screen.findByTestId(`lineage-node-${t3485.id}`)).toHaveAttribute('data-gen', '1');
    expect(screen.getByTestId(`lineage-node-${t34.id}`)).toHaveAttribute('data-gen', '0');
  });

  it('opens a card from its box', async () => {
    const { repos, t34, t3485 } = await withSamples();
    const { user } = await renderApp(`/lineage?card=${t34.id}`, repos);
    await user.click(within(await screen.findByTestId(`lineage-node-${t3485.id}`)).getByText('T-34-85', { selector: 'a' }));
    expect(await screen.findByTestId('card-name')).toHaveTextContent('T-34-85');
  });

  it('says when a loop was entered and shows the tree anyway', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Alpha' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'Bravo' });
    await repos.relations.add({ typeKey: 'successor_of', fromId: b.id, toId: a.id });
    await repos.relations.add({ typeKey: 'successor_of', fromId: a.id, toId: b.id });
    await renderApp(`/lineage?card=${a.id}`, repos);
    expect(await screen.findByText(/makes a loop/i)).toBeInTheDocument();
    expect(screen.getByTestId(`lineage-node-${a.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`lineage-node-${b.id}`)).toBeInTheDocument();
  });

  it('explains how to get a tree when there are no lineage links', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Alone' });
    await renderApp(`/lineage?card=${a.id}`, repos);
    expect(await screen.findByText(/add lineage links/i)).toBeInTheDocument();
  });

  it('is reachable from the sidebar', async () => {
    const { user } = await renderApp('/');
    await user.click(await screen.findByTestId('nav-lineage'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Lineage' })).toBeInTheDocument());
  });
});
