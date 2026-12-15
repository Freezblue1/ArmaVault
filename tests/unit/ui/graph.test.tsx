import { beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderApp } from './render';
import { makeTestRepos } from '../../helpers/test-db';
import { pendingSaves } from '../../../src/ui/pending-saves';
import { applyNodeChanges, mergeFlowNodes, settledMoves } from '../../../src/ui/graph/GraphCanvas';
import type { Repositories } from '../../../src/core/repo';

beforeEach(() => sessionStorage.clear());

async function withSamples() {
  const { repos } = await makeTestRepos();
  await repos.maintenance.loadSamples();
  const id = async (name: string) => (await repos.cards.list({ nameQuery: name }))[0]!.id;
  return { repos, t34: await id('T-34 (1941)'), t3485: await id('T-34-85'), pz4: await id('Panzer IV Ausf. H'), panther: await id('Panther Ausf. A') };
}

const nodeIds = () => screen.queryAllByTestId(/^graph-node-/).map((n) => n.getAttribute('data-testid')!.replace('graph-node-', '')).sort();

async function focusOn(user: Awaited<ReturnType<typeof renderApp>>['user'], name: string, levels = '1') {
  await user.click(await screen.findByTestId('graph-focus'));
  await user.selectOptions(screen.getByTestId('graph-focus-levels'), levels);
  const panel = screen.getByTestId('graph-focus-panel');
  await user.type(within(panel).getByTestId('card-search'), name);
  await user.click(await within(panel).findByRole('checkbox', { name }));
}

describe('graph page', () => {
  it('starts empty and explains how to add cards', async () => {
    await renderApp('/graph');
    expect(await screen.findByText(/add cards by search/i)).toBeInTheDocument();
  });

  it('adds cards by search', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    const panther = await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const { user } = await renderApp('/graph', repos);
    await user.click(await screen.findByTestId('graph-add-search'));
    const panel = screen.getByTestId('graph-add-panel');
    await user.type(within(panel).getByTestId('card-search'), 'Tiger');
    await user.click(await within(panel).findByRole('checkbox', { name: 'Tiger I' }));
    await user.clear(within(panel).getByTestId('card-search'));
    await user.type(within(panel).getByTestId('card-search'), 'Panther');
    await user.click(await within(panel).findByRole('checkbox', { name: 'Panther' }));
    await waitFor(() => expect(nodeIds()).toEqual([tiger.id, panther.id].sort()));
    expect(within(screen.getByTestId(`graph-node-${tiger.id}`)).getByText('Tiger I', { selector: 'a' })).toBeInTheDocument();
  });

  it('adds the cards of a collection', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'B' });
    await repos.cards.create({ typeKey: 'tank', name: 'Not in it' });
    const col = await repos.collections.create('Picks');
    await repos.collections.addCards(col.id, [a.id, b.id]);
    const { user } = await renderApp('/graph', repos);
    await user.selectOptions(await screen.findByTestId('graph-add-from'), `collection:${col.id}`);
    await waitFor(() => expect(nodeIds()).toEqual([a.id, b.id].sort()));
  });

  it('focuses a card with its directly related cards, and toggles hide lines', async () => {
    const { repos, t34, t3485, pz4 } = await withSamples();
    const { user } = await renderApp('/graph', repos);
    await focusOn(user, 'T-34 (1941)');
    await waitFor(() => expect(nodeIds()).toEqual([t34, t3485, pz4].sort()));
    await waitFor(() => expect(screen.getByTestId('graph-legend-rival')).toHaveTextContent('1'));
    expect(screen.getByTestId('graph-legend-lineage')).toHaveTextContent('1');
    await user.click(screen.getByTestId('graph-show-rival'));
    await waitFor(() => expect(screen.queryByTestId('graph-legend-rival')).not.toBeInTheDocument());
    expect(screen.getByTestId('graph-legend-lineage')).toHaveTextContent('1');
  });

  it('expands a card’s neighbours and removes a card from the canvas only', async () => {
    const { repos, t34, t3485, pz4, panther } = await withSamples();
    const { user } = await renderApp('/graph', repos);
    await focusOn(user, 'T-34 (1941)');
    await waitFor(() => expect(nodeIds()).toHaveLength(3));
    await user.click(screen.getByTestId(`graph-expand-${pz4}`));
    await waitFor(() => expect(nodeIds()).toEqual([t34, t3485, pz4, panther].sort()));
    await user.click(screen.getByTestId(`graph-remove-${t3485}`));
    await waitFor(() => expect(nodeIds()).toEqual([t34, pz4, panther].sort()));
    expect(await repos.cards.get(t3485)).toBeTruthy();
  });

  it('never puts the same card on the canvas twice, even when “show neighbours” is double-clicked', async () => {
    const { repos, t34, t3485, pz4, panther } = await withSamples();
    const { user } = await renderApp('/graph', repos);
    await focusOn(user, 'T-34 (1941)');
    await waitFor(() => expect(nodeIds()).toHaveLength(3));
    const plus = screen.getByTestId(`graph-expand-${pz4}`);
    fireEvent.click(plus);
    fireEvent.click(plus);
    fireEvent.doubleClick(plus);
    expect(screen.getByTestId('graph-page')).toHaveAttribute('aria-busy', 'true');
    // Idle only once every one of the overlapping expansions has finished.
    await waitFor(() => expect(screen.getByTestId('graph-page')).toHaveAttribute('aria-busy', 'false'));
    await waitFor(() => expect(nodeIds()).toContain(panther));
    expect(nodeIds()).toEqual([t34, t3485, pz4, panther].sort());
    const stored = JSON.parse(sessionStorage.getItem('armory.graph.scratch')!) as { nodes: { cardId: string }[] };
    expect(stored.nodes.map((n) => n.cardId).sort()).toEqual([t34, t3485, pz4, panther].sort());
  });

  it('stays busy until every overlapping job has finished', async () => {
    const { repos, pz4 } = await withSamples();
    const { user } = await renderApp('/graph', repos);
    await focusOn(user, 'T-34 (1941)');
    await waitFor(() => expect(nodeIds()).toHaveLength(3));
    const page = screen.getByTestId('graph-page');
    await waitFor(() => expect(page).toHaveAttribute('aria-busy', 'false'));
    const real = repos.graph.neighbours.bind(repos.graph);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let calls = 0;
    repos.graph.neighbours = async (...args) => {
      if (++calls === 2) await gate; // the second expansion is slow
      return real(...args);
    };
    const plus = screen.getByTestId(`graph-expand-${pz4}`);
    fireEvent.click(plus);
    fireEvent.click(plus);
    await waitFor(() => expect(calls).toBe(2));
    await new Promise((r) => setTimeout(r, 100)); // the first expansion is done by now
    expect(page).toHaveAttribute('aria-busy', 'true');
    release();
    await waitFor(() => expect(page).toHaveAttribute('aria-busy', 'false'));
  });

  it('keeps the scratch canvas for the session', async () => {
    const { repos, t34 } = await withSamples();
    const { user } = await renderApp('/graph', repos);
    await focusOn(user, 'T-34 (1941)');
    await waitFor(() => expect(nodeIds()).toHaveLength(3));
    cleanup();
    await renderApp('/graph', repos);
    await waitFor(() => expect(nodeIds()).toHaveLength(3));
    expect(nodeIds()).toContain(t34);
  });

  it('saves the canvas as a named layout and reopens it', async () => {
    const { repos, t34, t3485, pz4 } = await withSamples();
    const { user } = await renderApp('/graph', repos);
    await focusOn(user, 'T-34 (1941)');
    await waitFor(() => expect(nodeIds()).toHaveLength(3));
    await user.click(screen.getByTestId('graph-show-rival'));
    await user.click(screen.getByTestId('graph-save-as'));
    await user.type(screen.getByTestId('graph-layout-name'), 'Eastern Front{Enter}');
    await waitFor(() => expect(within(screen.getByTestId('graph-layout')).getByRole('option', { name: 'Eastern Front' })).toBeInTheDocument());
    const [layout] = await repos.graph.list();
    expect(layout).toMatchObject({ name: 'Eastern Front', nodeCount: 3 });
    await waitFor(() => expect(screen.getByTestId('graph-layout')).toHaveValue(layout!.id));
    await waitFor(() => expect(nodeIds()).toHaveLength(3));
    cleanup();
    await renderApp(`/graph/${layout!.id}`, repos);
    await waitFor(() => expect(nodeIds()).toEqual([t34, t3485, pz4].sort()));
    expect(screen.getByTestId('graph-show-rival')).not.toBeChecked();
  });

  it('saves changes to a layout before closing', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'B' });
    const id = await repos.graph.create('Mine', { show: (await import('../../../src/core/repo')).DEFAULT_GRAPH_SHOW, nodes: [
      { cardId: a.id, x: 0, y: 0, pinned: false }, { cardId: b.id, x: 400, y: 0, pinned: false },
    ] });
    const { user } = await renderApp(`/graph/${id}`, repos);
    await user.click(await screen.findByTestId(`graph-remove-${b.id}`));
    await act(() => pendingSaves.flush());
    expect((await repos.graph.get(id))!.nodes.map((n) => n.name)).toEqual(['A']);
  });

  it('renames and deletes a layout without touching cards', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const id = await repos.graph.create('Old', { show: (await import('../../../src/core/repo')).DEFAULT_GRAPH_SHOW, nodes: [{ cardId: a.id, x: 0, y: 0, pinned: false }] });
    const { user } = await renderApp(`/graph/${id}`, repos);
    await user.click(await screen.findByTestId('graph-rename'));
    const input = screen.getByTestId('graph-layout-name');
    await user.clear(input);
    await user.type(input, 'New{Enter}');
    await waitFor(async () => expect((await repos.graph.list())[0]!.name).toBe('New'));
    await user.click(screen.getByTestId('graph-delete'));
    await user.click(within(screen.getByRole('alertdialog')).getByTestId('graph-delete-confirm'));
    await waitFor(async () => expect(await repos.graph.list()).toEqual([]));
    expect(await repos.cards.get(a.id)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('graph-layout')).toHaveValue(''));
  });

  it('adds the cards of the library filter last used', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.create({ typeKey: 'tank', name: 'Panther' });
    const q = { conditions: [{ kind: 'text', query: 'Tiger' }], sort: { path: '$name', dir: 'asc' }, view: 'grid' };
    const { user } = await renderApp(`/?q=${encodeURIComponent(JSON.stringify(q))}`, repos);
    await waitFor(() => expect(screen.getByTestId('result-count')).toHaveTextContent('1 card'));
    await user.click(screen.getByTestId('nav-graph'));
    await user.selectOptions(await screen.findByTestId('graph-add-from'), 'library');
    await waitFor(() => expect(nodeIds()).toEqual([tiger.id]));
  });

  it('adds at most 300 cards from one drop and says how many were left out', async () => {
    const { repos, db } = await makeTestRepos();
    await bulkTanks(repos, db, 400);
    const col = await repos.collections.create('Big');
    await repos.collections.addCards(col.id, (await repos.cards.list()).map((c) => c.id));
    const { user } = await renderApp('/graph', repos);
    await user.selectOptions(await screen.findByTestId('graph-add-from'), `collection:${col.id}`);
    await waitFor(() => expect(screen.getByTestId('graph-notice')).toHaveTextContent(/100 .*left out/i), { timeout: 10_000 });
    expect(nodeIds()).toHaveLength(300);
  }, 30_000);

  it('is reachable from the sidebar', async () => {
    const { user } = await renderApp('/');
    await user.click(await screen.findByTestId('nav-graph'));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Graph' })).toBeInTheDocument());
  });
});

describe('dragging on the canvas', () => {
  it('moves and pins a dragged card', () => {
    const nodes = [{ cardId: 'a', x: 0, y: 0, pinned: false }, { cardId: 'b', x: 5, y: 5, pinned: false }];
    const moving = applyNodeChanges(nodes, [{ type: 'position', id: 'a', position: { x: 50, y: 60 }, dragging: true }]);
    expect(moving[0]).toEqual({ cardId: 'a', x: 50, y: 60, pinned: true });
    expect(moving[1]).toBe(nodes[1]);
    expect(applyNodeChanges(nodes, [{ type: 'select', id: 'a', selected: true }])).toBe(nodes);
  });
});

describe('canvas performance', () => {
  const noop = () => undefined;
  const briefs = new Map([['a', { cardId: 'a', name: 'A', typeKey: 'tank', years: '', cover: null }], ['b', { cardId: 'b', name: 'B', typeKey: 'tank', years: '1940–', cover: null }]]);

  it('commits a drag to the canvas only once it ends', () => {
    const flow = [{ id: 'a', position: { x: 70, y: 80 }, data: {} }, { id: 'b', position: { x: 1, y: 2 }, data: {} }];
    expect(settledMoves([{ type: 'position', id: 'a', position: { x: 50, y: 60 }, dragging: true }], flow)).toEqual([]);
    expect(settledMoves([{ type: 'position', id: 'a', dragging: false }], flow))
      .toEqual([{ type: 'position', id: 'a', position: { x: 70, y: 80 } }]);
    // Keyboard moves carry no dragging flag and count at once.
    expect(settledMoves([{ type: 'position', id: 'b', position: { x: 9, y: 9 } }], flow))
      .toEqual([{ type: 'position', id: 'b', position: { x: 9, y: 9 } }]);
  });

  it('reuses unchanged boxes so React Flow does not redraw all of them', () => {
    const placements = [{ cardId: 'a', x: 0, y: 0, pinned: false }, { cardId: 'b', x: 5, y: 5, pinned: false }];
    const first = mergeFlowNodes([], placements, briefs, () => '', noop, noop);
    const moved = mergeFlowNodes(first, [placements[0]!, { cardId: 'b', x: 6, y: 5, pinned: true }], briefs, () => '', noop, noop);
    expect(moved[0]).toBe(first[0]);
    expect(moved[1]).not.toBe(first[1]);
    expect(moved[1]).toMatchObject({ position: { x: 6, y: 5 }, data: { pinned: true } });
    expect(mergeFlowNodes(first, placements, new Map([['a', briefs.get('a')!]]), () => '', noop, noop).map((n) => n.id)).toEqual(['a']);
  });
});

/** Creates `n` tanks quickly (straight inserts plus the index the library needs). */
async function bulkTanks(repos: Repositories, _db: unknown, n: number) {
  for (let i = 0; i < n; i++) await repos.cards.create({ typeKey: 'tank', name: `Tank ${String(i).padStart(3, '0')}` });
}
