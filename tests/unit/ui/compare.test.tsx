import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { DEFAULT_QUERY, encodeQuery } from '../../../src/ui/library/useLibraryQuery';
import type { Repositories } from '../../../src/core/repo';
import { loadSamples } from '../../../src/core/sample/sample-loader';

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

describe('saved comparisons', () => {
  it('saves a comparison, lists it in the sidebar and reopens it', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const { user } = await renderApp(`/compare?cards=${tiger.id},${t34.id}`, repos);
    await screen.findByTestId('compare-row-armor.hull_upper_front');
    await user.click(screen.getByTestId('compare-save'));
    await user.type(screen.getByTestId('compare-save-name'), 'Tiger vs T-34{Enter}');
    await waitFor(async () => expect(await repos.comparisons.list()).toHaveLength(1));
    const [saved] = await repos.comparisons.list();
    expect(saved).toMatchObject({ name: 'Tiger vs T-34', cardIds: [tiger.id, t34.id] });
    const nav = await screen.findByTestId(`nav-comparison-${saved!.id}`);
    expect(nav).toHaveTextContent('Tiger vs T-34');
    expect(await screen.findByTestId('compare-page')).toHaveAttribute('data-saved', 'true');
    expect(screen.queryByTestId('compare-save')).toBeNull();

    await user.click(screen.getByTestId('nav-library'));
    await user.click(await screen.findByTestId(`nav-comparison-${saved!.id}`));
    await waitFor(() => expect(columns()).toEqual([tiger.id, t34.id]));
  });

  it('saves column changes on a saved comparison right away', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const c = await repos.comparisons.create('Pair', [tiger.id, t34.id]);
    const { user } = await renderApp(`/compare/${c.id}`, repos);
    await waitFor(() => expect(columns()).toEqual([tiger.id, t34.id]));
    await user.click(screen.getByTestId(`compare-remove-${t34.id}`));
    await waitFor(async () => expect((await repos.comparisons.get(c.id))!.cardIds).toEqual([tiger.id]));
    await waitFor(() => expect(columns()).toEqual([tiger.id]));
  });

  it('renames and deletes a saved comparison', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const c = await repos.comparisons.create('Pair', [tiger.id, t34.id]);
    const { user } = await renderApp(`/compare/${c.id}`, repos);
    await user.click(await screen.findByTestId('rename-view'));
    const input = screen.getByTestId('rename-view-input');
    await user.clear(input);
    await user.type(input, 'Heavy vs medium{Enter}');
    await waitFor(() => expect(screen.getByTestId(`nav-comparison-${c.id}`)).toHaveTextContent('Heavy vs medium'));
    await user.click(screen.getByTestId('delete-view'));
    await user.click(screen.getByTestId('confirm-delete-view'));
    await waitFor(() => expect(screen.queryByTestId(`nav-comparison-${c.id}`)).toBeNull());
    expect(await screen.findByTestId('result-count')).toBeInTheDocument();
    expect(await repos.comparisons.get(c.id)).toBeNull();
  });

  it('shows a deleted card greyed and skips a purged one', async () => {
    const { repos, db } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    await loadSamples(repos, db);
    const sample = (await repos.cards.list({ typeKeys: ['tank'] })).find((x) => x.name === 'Panther Ausf. A')!;
    const c = await repos.comparisons.create('Three', [tiger.id, t34.id, sample.id]);
    await repos.cards.softDelete(t34.id);
    await repos.maintenance.deleteSamples();
    await renderApp(`/compare/${c.id}`, repos);
    await waitFor(() => expect(columns()).toEqual([tiger.id, t34.id]));
    const col = screen.getByTestId(`compare-col-${t34.id}`);
    expect(col).toHaveAttribute('data-deleted', 'true');
    expect(col).toHaveTextContent('T-34 (deleted)');
  });
});

/** Records every element matching `selector` that React adds to or removes from the page. */
function watchNodes(selector: string) {
  const added: Element[] = [];
  const removed: Element[] = [];
  const pick = (nodes: NodeList, into: Element[]) => nodes.forEach((n) => {
    if (n instanceof Element) into.push(...(n.matches(selector) ? [n] : []), ...n.querySelectorAll(selector));
  });
  const obs = new MutationObserver((records) => records.forEach((r) => { pick(r.addedNodes, added); pick(r.removedNodes, removed); }));
  obs.observe(document.body, { childList: true, subtree: true });
  return { added, removed, stop: () => obs.disconnect() };
}

describe('comparison page after review', () => {
  it('shows a card edit when you come back to the comparison', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const { user } = await renderApp(`/compare?cards=${tiger.id},${t34.id}`, repos);
    expect(await screen.findByTestId('compare-cell-crew-0')).toHaveTextContent('5');
    await user.click(within(screen.getByTestId(`compare-col-${tiger.id}`)).getByRole('link', { name: 'Tiger I' }));
    const field = await screen.findByTestId('field-crew');
    await user.click(within(field).getByRole('button', { name: /^(edit|change)\b/i }));
    const input = within(field).getByRole('textbox');
    await user.clear(input);
    await user.type(input, '6{Enter}');
    await waitFor(async () => expect((await repos.cards.get(tiger.id))!.data.crew).toEqual({ v: 6 }));
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.getByTestId('compare-cell-crew-0')).toHaveTextContent('6'));
  });

  it('keeps the table on screen while a column is removed', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const kv = await repos.cards.create({ typeKey: 'tank', name: 'KV-1', data: { crew: { v: 5 } } });
    const { user } = await renderApp(`/compare?cards=${tiger.id},${t34.id},${kv.id}`, repos);
    await screen.findByTestId('compare-row-crew');
    const watch = watchNodes('table.compare-table');
    await user.click(screen.getByTestId(`compare-remove-${kv.id}`));
    await waitFor(() => expect(columns()).toEqual([tiger.id, t34.id]));
    watch.stop();
    expect(watch.removed).toHaveLength(0);
  });

  it('never flashes the empty hint while saving or the deleted notice while deleting', async () => {
    const { repos } = await makeTestRepos();
    const { tiger, t34 } = await tanks(repos);
    const { user } = await renderApp(`/compare?cards=${tiger.id},${t34.id}`, repos);
    await screen.findByTestId('compare-row-crew');
    const watch = watchNodes('[data-testid="compare-empty-hint"], [data-testid="compare-deleted"]');
    await user.click(screen.getByTestId('compare-save'));
    await user.type(screen.getByTestId('compare-save-name'), 'Pair{Enter}');
    await waitFor(() => expect(screen.getByTestId('compare-page')).toHaveAttribute('data-saved', 'true'));
    await waitFor(() => expect(columns()).toEqual([tiger.id, t34.id]));
    await user.click(screen.getByTestId('delete-view'));
    await user.click(screen.getByTestId('confirm-delete-view'));
    expect(await screen.findByTestId('result-count')).toBeInTheDocument();
    watch.stop();
    expect(watch.added.map((e) => e.getAttribute('data-testid'))).toEqual([]);
  });

  it('disables × on the only card of a saved comparison', async () => {
    const { repos } = await makeTestRepos();
    const { tiger } = await tanks(repos);
    const c = await repos.comparisons.create('Solo', [tiger.id]);
    await renderApp(`/compare/${c.id}`, repos);
    const remove = await screen.findByTestId(`compare-remove-${tiger.id}`);
    expect(remove).toBeDisabled();
    expect(remove).toHaveAttribute('title', 'A saved comparison keeps at least one card; delete it instead');
  });
});
