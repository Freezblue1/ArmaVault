import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { DEFAULT_QUERY, encodeQuery } from '../../../src/ui/library/useLibraryQuery';
import type { Repositories } from '../../../src/core/repo';

afterEach(() => vi.restoreAllMocks());

const armor = (...rows: [string, number, number][]) =>
  ({ v: rows.map(([zone, t, a], i) => ({ _id: `r${i}`, zone: { v: zone }, thickness: { v: t }, angle: { v: a } })) });

async function tanks(repos: Repositories) {
  const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { armor: armor(['hull_upper_front', 0.1, 9]), crew: { v: 5 } } });
  const t34 = await repos.cards.create({ typeKey: 'tank', name: 'T-34', data: { armor: armor(['hull_upper_front', 0.045, 60]), crew: { v: 5 } } });
  return { tiger, t34 };
}

const columns = () => screen.getAllByTestId(/^compare-col-/).map((c) => c.getAttribute('data-testid')!.replace('compare-col-', ''));

describe('comparison page', () => {
  it('compares cards selected in the library', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const { user } = await renderApp(`/?q=${encodeQuery({ ...DEFAULT_QUERY, view: 'table' })}`, repos);
    await user.click(await screen.findByTestId(`select-${tiger.id}`));
    await user.click(screen.getByTestId(`select-${t34.id}`));
    await user.click(screen.getByTestId('selection-compare'));
    await screen.findByTestId('compare-page');
    await waitFor(() => expect(columns()).toEqual([tiger.id, t34.id]));
    const cell = await screen.findByTestId('compare-cell-armor.hull_upper_front-0');
    expect(cell).toHaveAttribute('data-best', 'true');
    expect(within(cell).getByLabelText('Best')).toBeInTheDocument();
    expect(screen.getByTestId('compare-cell-armor.hull_upper_front-1')).not.toHaveAttribute('data-best');
  });

  it('disables Compare outside 2 to 4 selected cards', async () => {
    const { repos } = await makeTestRepos();
    const ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D', 'E']) ids.push((await repos.cards.create({ typeKey: 'tank', name: n })).id);
    const { user } = await renderApp(`/?q=${encodeQuery({ ...DEFAULT_QUERY, view: 'table' })}`, repos);
    await user.click(await screen.findByTestId(`select-${ids[0]}`));
    expect(screen.getByTestId('selection-compare')).toBeDisabled();
    await user.click(screen.getByTestId(`select-${ids[1]}`));
    expect(screen.getByTestId('selection-compare')).toBeEnabled();
    for (const id of ids.slice(2)) await user.click(screen.getByTestId(`select-${id}`));
    expect(screen.getByTestId('selection-compare')).toBeDisabled();
    expect(screen.getByTestId('selection-compare')).toHaveAttribute('title', 'Pick up to 4 cards to compare');
  });

  it('starts from a card and adds and removes columns', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const others = [];
    for (const n of ['Panther', 'KV-1', 'Sherman']) others.push(await repos.cards.create({ typeKey: 'tank', name: n }));
    const { user } = await renderApp(`/card/${tiger.id}`, repos);
    await user.click(await screen.findByTestId('card-compare'));
    expect(await screen.findByTestId('compare-empty-hint')).toHaveTextContent('Add a card to compare.');
    const add = () => within(screen.getByTestId('compare-add')).getByRole('combobox');
    await waitFor(() => expect(add()).toHaveFocus());

    await user.type(add(), 'T-3');
    await user.click(await screen.findByRole('option', { name: /T-34/ }));
    await waitFor(() => expect(columns()).toEqual([tiger.id, t34.id]));
    expect(screen.queryByTestId('compare-empty-hint')).toBeNull();

    await user.click(screen.getByTestId(`compare-remove-${t34.id}`));
    await waitFor(() => expect(columns()).toEqual([tiger.id]));

    for (const o of others) {
      await user.type(add(), o.name);
      await user.click(await screen.findByRole('option', { name: new RegExp(o.name) }));
    }
    await waitFor(() => expect(columns()).toHaveLength(4));
    expect(screen.queryByTestId('compare-add')).toBeNull();
  });

  it('hides empty rows by default and can show differences only', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const { user } = await renderApp(`/compare?cards=${tiger.id},${t34.id}`, repos);
    await screen.findByTestId('compare-row-armor.hull_upper_front');
    expect(screen.queryByTestId('compare-row-speed_road')).toBeNull();
    expect(screen.getByTestId('compare-row-crew')).toBeInTheDocument();

    await user.click(screen.getByTestId('compare-hide-empty'));
    expect(await screen.findByTestId('compare-row-speed_road')).toBeInTheDocument();

    await user.click(screen.getByTestId('compare-differences'));
    await waitFor(() => expect(screen.queryByTestId('compare-row-crew')).toBeNull());
    expect(screen.getByTestId('compare-row-armor.hull_upper_front')).toBeInTheDocument();
  });

  it('ignores unknown, duplicate and extra ids in the address', async () => {
    const { repos } = await makeTestRepos();
    const ids: string[] = [];
    for (const n of ['A', 'B', 'C', 'D', 'E']) ids.push((await repos.cards.create({ typeKey: 'tank', name: n })).id);
    const [a, b, c, d, e] = ids;
    await renderApp(`/compare?cards=${a},${a},nope,${b},${c},${d},${e}`, repos);
    await screen.findByTestId('compare-page');
    await waitFor(() => expect(columns()).toEqual([a, b, c]));
  });

  it('keeps working when localStorage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const { user } = await renderApp(`/compare?cards=${tiger.id},${t34.id}`, repos);
    await screen.findByTestId('compare-row-armor.hull_upper_front');
    expect(screen.getByTestId('compare-hide-empty')).toBeChecked();
    await user.click(screen.getByTestId('compare-differences'));
    expect(screen.getByTestId('compare-differences')).toBeChecked();
  });
});
