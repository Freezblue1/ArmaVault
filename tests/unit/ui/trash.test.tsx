import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { pngBytes } from '../../helpers/images';

describe('Trash', () => {
  it('counts deleted cards in the sidebar and restores them', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II' });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await waitFor(() => expect(screen.getByTestId('nav-trash')).toHaveTextContent(/^Trash$/));
    await user.click(await screen.findByTestId('delete-card'));
    await waitFor(() => expect(screen.getByTestId('nav-trash')).toHaveTextContent('Trash 1'));

    await user.click(screen.getByTestId('nav-trash'));
    const row = await screen.findByTestId(`trash-row-card-${card.id}`);
    expect(row).toHaveTextContent('Tiger II');
    expect(row).toHaveTextContent('Deleted just now');
    await user.click(within(row).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(screen.queryByTestId(`trash-row-card-${card.id}`)).toBeNull());
    await waitFor(() => expect(screen.getByTestId('nav-trash')).toHaveTextContent(/^Trash$/));
    expect(await repos.cards.get(card.id)).not.toBeNull();
  });

  it('shows a card deleted again after it was restored', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II' });
    await repos.media.add(card.id, { bytes: pngBytes(20, 20), nameHint: 'p.png' });
    const { user } = await renderApp(`/card/${card.id}`, repos);
    await user.click(await screen.findByTestId('delete-card'));
    await screen.findByText('Deleted “Tiger II”.');
    await user.click(screen.getByTestId('nav-trash'));
    await user.click(within(await screen.findByTestId(`trash-row-card-${card.id}`)).getByRole('button', { name: 'Restore' }));
    await waitFor(() => expect(screen.queryByTestId(`trash-row-card-${card.id}`)).toBeNull());

    await user.keyboard('{Control>}k{/Control}');
    await user.type(await screen.findByTestId('quick-search-input'), 'Tiger II');
    await user.click(await screen.findByText('Tiger II', { selector: '.quick-name' }));
    await user.click(await screen.findByTestId('delete-card'));
    await waitFor(() => expect(screen.getByTestId('nav-trash')).toHaveTextContent('Trash 1'));
    await user.click(screen.getByTestId('nav-trash'));
    const row = await screen.findByTestId(`trash-row-card-${card.id}`);
    await user.click(within(row).getByRole('button', { name: 'Delete forever' }));
    await user.click(await screen.findByTestId('trash-confirm'));
    expect(await screen.findByText('The Trash is empty.')).toBeInTheDocument();
  });

  it('deletes a selection forever after naming what goes', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'B' });
    const keep = await repos.cards.create({ typeKey: 'tank', name: 'Keep' });
    const pic = await repos.media.add(keep.id, { bytes: pngBytes(20, 20), nameHint: 'p.png' });
    await repos.cards.softDelete(a.id);
    await repos.cards.softDelete(b.id);
    await repos.media.remove(pic.id);
    const { user } = await renderApp('/trash', repos);
    await user.click(await screen.findByTestId(`trash-select-${a.id}`));
    await user.click(screen.getByTestId(`trash-select-${b.id}`));
    await user.click(screen.getByTestId(`trash-select-${pic.id}`));
    await user.click(screen.getByTestId('trash-delete'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Delete 2 cards and 1 picture forever? This can’t be undone.');
    await user.click(screen.getByTestId('trash-confirm'));
    await waitFor(() => expect(screen.queryByTestId(`trash-row-card-${a.id}`)).toBeNull());
    expect(screen.queryByTestId(`trash-row-picture-${pic.id}`)).toBeNull();
    expect(await repos.trash.count()).toBe(0);
  });

  it('warns that citations will read “Deleted source”, and they do', async () => {
    const { repos } = await makeTestRepos();
    const s = await repos.sources.create({ kind: 'book', title: 'Panzer Tracts' });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { combat_weight: { v: 44.8 }, speed_road: { v: 46 }, range_road: { v: 200 } } });
    for (const f of ['combat_weight', 'speed_road', 'range_road']) await repos.cards.setCitations(card.id, { field: f }, [{ sourceId: s.id, page: '12' }]);
    await repos.sources.remove(s.id);
    const { user } = await renderApp('/trash', repos);
    const row = await screen.findByTestId(`trash-row-source-${s.id}`);
    await user.click(within(row).getByRole('button', { name: 'Delete forever' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Delete 1 source forever? This can’t be undone.');
    expect(dialog).toHaveTextContent('Cited on 3 values; those citations will show as “Deleted source”.');
    await user.click(screen.getByTestId('trash-confirm'));
    await waitFor(async () => expect(await repos.sources.get(s.id)).toBeNull());

    const app = await renderApp(`/card/${card.id}`, repos);
    const marker = await within(await app.findByTestId('field-combat_weight')).findByTestId('cite-marker');
    await waitFor(() => expect(marker).toHaveAttribute('title', 'Deleted source, p. 12'));
  });

  it('shows “Deleted card” where a card linked to one deleted forever', async () => {
    const { repos } = await makeTestRepos();
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.setField(tiger.id, 'main_guns', { v: [{ gun: { v: gun.id } }] });
    await repos.cards.softDelete(gun.id);
    await repos.trash.purge([{ kind: 'card', id: gun.id }]);
    await renderApp(`/card/${tiger.id}`, repos);
    expect(await screen.findByText('Deleted card')).toBeInTheDocument();
  });

  it('empties the Trash after saying how many items go', async () => {
    const { repos } = await makeTestRepos();
    for (const name of ['A', 'B', 'C']) await repos.cards.softDelete((await repos.cards.create({ typeKey: 'tank', name })).id);
    await repos.tags.remove((await repos.tags.create('Old')).id);
    const { user } = await renderApp('/trash', repos);
    await user.click(await screen.findByTestId('trash-empty'));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Empty the Trash? 4 items will be deleted forever. This can’t be undone.');
    await user.click(screen.getByTestId('trash-confirm'));
    expect(await screen.findByText('The Trash is empty.')).toBeInTheDocument();
  });

  it('narrows the list by kind and by text', async () => {
    const { repos } = await makeTestRepos();
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger II' });
    const other = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const pic = await repos.media.add(card.id, { bytes: pngBytes(20, 20), nameHint: 'p.png' });
    await repos.media.remove(pic.id);
    await repos.cards.softDelete(other.id);
    const { user } = await renderApp('/trash', repos);
    await screen.findByTestId(`trash-row-card-${other.id}`);
    await user.click(screen.getByTestId('trash-filter-pictures'));
    await waitFor(() => expect(screen.queryByTestId(`trash-row-card-${other.id}`)).toBeNull());
    expect(screen.getByTestId(`trash-row-picture-${pic.id}`)).toHaveTextContent('Tiger II');
    await user.click(screen.getByTestId('trash-filter-all'));
    await user.type(screen.getByTestId('trash-search'), 'panth');
    await waitFor(() => expect(screen.queryByTestId(`trash-row-picture-${pic.id}`)).toBeNull());
    expect(screen.getByTestId(`trash-row-card-${other.id}`)).toBeInTheDocument();
  });
});
