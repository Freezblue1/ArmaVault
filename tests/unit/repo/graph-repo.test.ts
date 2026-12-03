import { describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { DEFAULT_GRAPH_SHOW, type GraphShow } from '../../../src/core/repo/graph-repo';
import type { Repositories } from '../../../src/core/repo';

const show = (patch: Partial<GraphShow> = {}): GraphShow => ({ ...DEFAULT_GRAPH_SHOW, ...patch });

async function sampleIds(repos: Repositories): Promise<Record<string, string>> {
  await repos.maintenance.loadSamples();
  const cards = await repos.cards.list();
  return Object.fromEntries(cards.map((c) => [c.name, c.id]));
}

describe('graph layouts', () => {
  it('creates a layout with nodes and returns them with names and years', async () => {
    const { repos } = await makeTestRepos();
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { service_entry: { v: { y: 1942 } }, retirement: { v: { y: 1945 } } } });
    const panther = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { service_entry: { v: { y: 1943 } } } });
    const id = await repos.graph.create('  Eastern Front ', {
      show: show({ links: true }),
      nodes: [{ cardId: tiger.id, x: 10, y: 20, pinned: true }, { cardId: panther.id, x: 300, y: 40, pinned: false }],
    });
    const g = await repos.graph.get(id);
    expect(g).toMatchObject({ id, name: 'Eastern Front', show: show({ links: true }) });
    expect(g!.nodes).toEqual(expect.arrayContaining([
      { cardId: tiger.id, name: 'Tiger I', typeKey: 'tank', years: '1942–1945', x: 10, y: 20, pinned: true, cover: null },
      { cardId: panther.id, name: 'Panther', typeKey: 'tank', years: '1943–', x: 300, y: 40, pinned: false, cover: null },
    ]));
    expect(g!.nodes).toHaveLength(2);
  });

  it('starts empty with the default visible kinds', async () => {
    const { repos } = await makeTestRepos();
    const id = await repos.graph.create('Empty');
    expect(await repos.graph.get(id)).toEqual({ id, name: 'Empty', show: DEFAULT_GRAPH_SHOW, nodes: [] });
    expect(DEFAULT_GRAPH_SHOW).toEqual({ categories: ['lineage', 'rival', 'shared', 'together', 'custom'], sharedParts: false, links: false });
    await expect(repos.graph.create('   ')).rejects.toThrow(/name/i);
  });

  it('saveNodes replaces the set of nodes', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'B' });
    const c = await repos.cards.create({ typeKey: 'tank', name: 'C' });
    const id = await repos.graph.create('L', { show: DEFAULT_GRAPH_SHOW, nodes: [{ cardId: a.id, x: 0, y: 0, pinned: false }, { cardId: b.id, x: 1, y: 1, pinned: false }] });
    await repos.graph.saveNodes(id, [{ cardId: b.id, x: 5, y: 6, pinned: true }, { cardId: c.id, x: 7, y: 8, pinned: false }]);
    const nodes = (await repos.graph.get(id))!.nodes.map((n) => [n.name, n.x, n.y, n.pinned]);
    expect(nodes.sort()).toEqual([['B', 5, 6, true], ['C', 7, 8, false]]);
    // Removed cards can come back.
    await repos.graph.saveNodes(id, [{ cardId: a.id, x: 9, y: 9, pinned: false }]);
    expect((await repos.graph.get(id))!.nodes.map((n) => n.name)).toEqual(['A']);
  });

  it('renames, lists with live node counts, removes and saves show settings', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'B' });
    const one = await repos.graph.create('Zulu', { show: DEFAULT_GRAPH_SHOW, nodes: [{ cardId: a.id, x: 0, y: 0, pinned: false }, { cardId: b.id, x: 0, y: 0, pinned: false }] });
    const two = await repos.graph.create('Alpha');
    await repos.cards.softDelete(b.id);
    expect(await repos.graph.list()).toEqual([{ id: two, name: 'Alpha', nodeCount: 0 }, { id: one, name: 'Zulu', nodeCount: 1 }]);
    await repos.graph.rename(two, 'Bravo');
    await expect(repos.graph.rename(two, ' ')).rejects.toThrow(/name/i);
    await repos.graph.setShow(one, show({ categories: ['lineage'], sharedParts: true }));
    expect((await repos.graph.get(one))!.show).toEqual(show({ categories: ['lineage'], sharedParts: true }));
    await repos.graph.remove(one);
    expect(await repos.graph.list()).toEqual([{ id: two, name: 'Bravo', nodeCount: 0 }]);
    expect(await repos.graph.get(one)).toBeNull();
    expect((await repos.cards.list()).map((c) => c.name)).toEqual(['A']);
  });

  it('hides the node of a deleted card and brings it back in the same place after restore', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'B' });
    const id = await repos.graph.create('L', { show: DEFAULT_GRAPH_SHOW, nodes: [{ cardId: a.id, x: 0, y: 0, pinned: false }, { cardId: b.id, x: 123, y: 456, pinned: true }] });
    await repos.cards.softDelete(b.id);
    expect((await repos.graph.get(id))!.nodes.map((n) => n.name)).toEqual(['A']);
    // Saving the canvas while the card is deleted must not forget where it was.
    await repos.graph.saveNodes(id, [{ cardId: a.id, x: 50, y: 50, pinned: false }]);
    await repos.cards.restore(b.id);
    expect((await repos.graph.get(id))!.nodes.find((n) => n.cardId === b.id)).toMatchObject({ x: 123, y: 456, pinned: true });
  });

  it('deleting samples removes layout nodes on sample cards and keeps the rest', async () => {
    const { repos } = await makeTestRepos();
    const mine = await repos.cards.create({ typeKey: 'tank', name: 'My Tiger' });
    const ids = await sampleIds(repos);
    const id = await repos.graph.create('Mixed', { show: DEFAULT_GRAPH_SHOW, nodes: [
      { cardId: mine.id, x: 1, y: 2, pinned: false }, { cardId: ids['Panther Ausf. A']!, x: 3, y: 4, pinned: false },
    ] });
    await repos.maintenance.deleteSamples();
    expect((await repos.graph.get(id))!.nodes.map((n) => n.name)).toEqual(['My Tiger']);
  });
});

describe('graph edges', () => {
  it('returns relation edges only for visible categories, with stable ids', async () => {
    const { repos } = await makeTestRepos();
    const ids = await sampleIds(repos);
    const canvas = [ids['T-34 (1941)']!, ids['T-34-85']!, ids['Panzer IV Ausf. H']!];
    const all = await repos.graph.graphEdges(canvas, show());
    expect(all.map((e) => [e.kind, e.category, e.typeKey]).sort()).toEqual([
      ['relation', 'lineage', 'variant_of'], ['relation', 'rival', 'faced_in_combat'],
    ]);
    const variant = all.find((e) => e.typeKey === 'variant_of')!;
    expect(variant).toMatchObject({ source: ids['T-34-85'], target: ids['T-34 (1941)'], label: 'Variant of' });
    expect((await repos.graph.graphEdges(canvas, show())).map((e) => e.id).sort()).toEqual(all.map((e) => e.id).sort());
    const noRivals = await repos.graph.graphEdges(canvas, show({ categories: ['lineage'] }));
    expect(noRivals.map((e) => e.typeKey)).toEqual(['variant_of']);
  });

  it('adds shared-part edges only when asked, even if the part is not on the canvas', async () => {
    const { repos } = await makeTestRepos();
    const kwk = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const t1 = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { main_guns: { v: [{ _id: 'm', gun: { v: kwk.id } }] } } });
    const t2 = await repos.cards.create({ typeKey: 'tank', name: 'Flakpanzer', data: { secondary_weapons: { v: [{ _id: 's', gun: { v: kwk.id } }] } } });
    expect(await repos.graph.graphEdges([t1.id, t2.id], show())).toEqual([]);
    const edges = await repos.graph.graphEdges([t1.id, t2.id], show({ sharedParts: true }));
    expect(edges).toHaveLength(1);
    expect(edges[0]).toMatchObject({ kind: 'shared', label: 'Shares KwK 36' });
    expect([edges[0]!.source, edges[0]!.target].sort()).toEqual([t1.id, t2.id].sort());
  });

  it('adds link edges (tank → gun) only when asked', async () => {
    const { repos } = await makeTestRepos();
    const kwk = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const t1 = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { main_guns: { v: [{ _id: 'm', gun: { v: kwk.id } }] } } });
    expect(await repos.graph.graphEdges([t1.id, kwk.id], show())).toEqual([]);
    const edges = await repos.graph.graphEdges([t1.id, kwk.id], show({ links: true }));
    expect(edges).toEqual([expect.objectContaining({ kind: 'link', source: t1.id, target: kwk.id })]);
    expect(await repos.graph.graphEdges([], show({ links: true }))).toEqual([]);
  });
});

describe('graph neighbours', () => {
  it('adds directly related cards, then the next ring, using only visible kinds', async () => {
    const { repos } = await makeTestRepos();
    const ids = await sampleIds(repos);
    const t34 = ids['T-34 (1941)']!;
    const one = await repos.graph.neighbours([t34], 1, show());
    expect(one.leftOut).toBe(0);
    expect(one.ids.sort()).toEqual([ids['T-34-85']!, ids['Panzer IV Ausf. H']!].sort());
    const two = await repos.graph.neighbours([t34], 2, show());
    expect(two.ids).toEqual(expect.arrayContaining([ids['Panther Ausf. A']!]));
    expect(two.ids).not.toContain(t34);
    const lineageOnly = await repos.graph.neighbours([t34], 2, show({ categories: ['lineage'] }));
    expect(lineageOnly.ids).toEqual([ids['T-34-85']!]);
  });

  it('stops at the limit and says how many were left out', async () => {
    const { repos } = await makeTestRepos();
    const ids = await sampleIds(repos);
    const r = await repos.graph.neighbours([ids['T-34 (1941)']!], 1, show(), 1);
    expect(r.ids).toHaveLength(1);
    expect(r.leftOut).toBe(1);
  });

  it('follows links and shared parts when those layers are on', async () => {
    const { repos } = await makeTestRepos();
    const kwk = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const t1 = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { main_guns: { v: [{ _id: 'm', gun: { v: kwk.id } }] } } });
    const t2 = await repos.cards.create({ typeKey: 'tank', name: 'Flakpanzer', data: { secondary_weapons: { v: [{ _id: 's', gun: { v: kwk.id } }] } } });
    expect((await repos.graph.neighbours([t1.id], 1, show())).ids).toEqual([]);
    expect((await repos.graph.neighbours([t1.id], 1, show({ sharedParts: true }))).ids).toEqual([t2.id]);
    expect((await repos.graph.neighbours([t1.id], 1, show({ links: true }))).ids).toEqual([kwk.id]);
    expect((await repos.graph.neighbours([kwk.id], 1, show({ links: true }))).ids.sort()).toEqual([t1.id, t2.id].sort());
  });
});

describe('graph card details', () => {
  it('describes live cards for the canvas and skips deleted ones', async () => {
    const { repos } = await makeTestRepos();
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A', data: { service_entry: { v: { y: 1940 } }, retirement: { v: { y: 1940 } } } });
    const b = await repos.cards.create({ typeKey: 'aircraft', name: 'B' });
    const c = await repos.cards.create({ typeKey: 'tank', name: 'C' });
    await repos.cards.softDelete(c.id);
    expect(await repos.graph.describe([b.id, a.id, c.id])).toEqual([
      { cardId: a.id, name: 'A', typeKey: 'tank', years: '1940', cover: null },
      { cardId: b.id, name: 'B', typeKey: 'aircraft', years: '', cover: null },
    ]);
    expect(await repos.graph.describe([])).toEqual([]);
  });
});

describe('graph review fixes', () => {
  it('saves a canvas that still lists cards deleted for good (samples removed)', async () => {
    const { repos } = await makeTestRepos();
    const ids = await sampleIds(repos);
    const mine = await repos.cards.create({ typeKey: 'tank', name: 'My Tiger' });
    const stale = ids['Panther Ausf. A']!;
    await repos.maintenance.deleteSamples();
    const id = await repos.graph.create('After cleanup', { show: DEFAULT_GRAPH_SHOW, nodes: [
      { cardId: stale, x: 0, y: 0, pinned: false }, { cardId: mine.id, x: 10, y: 10, pinned: false },
    ] });
    expect((await repos.graph.get(id))!.nodes.map((n) => n.name)).toEqual(['My Tiger']);
    await repos.graph.saveNodes(id, [{ cardId: stale, x: 1, y: 1, pinned: false }, { cardId: mine.id, x: 2, y: 2, pinned: true }]);
    expect((await repos.graph.get(id))!.nodes).toEqual([expect.objectContaining({ name: 'My Tiger', x: 2, y: 2 })]);
  });
});
