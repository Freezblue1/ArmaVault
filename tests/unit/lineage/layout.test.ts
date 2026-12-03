import { describe, expect, it } from 'vitest';
import { layoutLineage, COLUMN_WIDTH, ROW_HEIGHT } from '../../../src/core/lineage/layout';
import type { LineageGraph } from '../../../src/core/repo/relation-repo';

const node = (id: string, dateKey: number | null, name = id) => ({ id, name, typeKey: 'tank', dateKey, years: '', inScope: true });

describe('layoutLineage', () => {
  it('puts children one row below their lowest parent', () => {
    const g: LineageGraph = {
      nodes: [node('a', 19370101), node('b', 19390101), node('c', 19400101), node('d', 19430101)],
      edges: [{ parent: 'a', child: 'b', typeKey: 'successor_of' }, { parent: 'b', child: 'c', typeKey: 'successor_of' },
        { parent: 'a', child: 'd', typeKey: 'variant_of' }, { parent: 'c', child: 'd', typeKey: 'derived_from' }],
    };
    const { nodes, dropped } = layoutLineage(g);
    const gen = Object.fromEntries(nodes.map((n) => [n.id, n.gen]));
    expect(gen).toEqual({ a: 0, b: 1, c: 2, d: 3 });
    expect(dropped).toEqual([]);
    expect(nodes.find((n) => n.id === 'd')!.y).toBe(3 * ROW_HEIGHT);
  });

  it('orders each row by date, undated last, then by name', () => {
    const g: LineageGraph = {
      nodes: [node('root', 19300101), node('late', 19450101), node('early', 19410101), node('zed', null, 'Zed'), node('abe', null, 'Abe')],
      edges: ['late', 'early', 'zed', 'abe'].map((c) => ({ parent: 'root', child: c, typeKey: 'variant_of' })),
    };
    const row = layoutLineage(g).nodes.filter((n) => n.gen === 1).sort((a, b) => a.order - b.order).map((n) => n.id);
    expect(row).toEqual(['early', 'late', 'abe', 'zed']);
  });

  it('centres each row on the widest row', () => {
    const g: LineageGraph = {
      nodes: [node('root', 1), node('x', 2), node('y', 3), node('z', 4)],
      edges: ['x', 'y', 'z'].map((c) => ({ parent: 'root', child: c, typeKey: 'variant_of' })),
    };
    const nodes = layoutLineage(g).nodes;
    const xs = nodes.filter((n) => n.gen === 1).map((n) => n.x).sort((a, b) => a - b);
    expect(xs).toEqual([0, COLUMN_WIDTH, 2 * COLUMN_WIDTH]);
    expect(nodes.find((n) => n.id === 'root')!.x).toBe(COLUMN_WIDTH);
  });

  it('breaks a loop by leaving one link out instead of hanging', () => {
    const g: LineageGraph = {
      nodes: [node('a', 19400101), node('b', 19410101), node('c', 19420101)],
      edges: [{ parent: 'a', child: 'b', typeKey: 'successor_of' }, { parent: 'b', child: 'c', typeKey: 'successor_of' },
        { parent: 'c', child: 'a', typeKey: 'successor_of' }],
    };
    const { nodes, dropped } = layoutLineage(g);
    expect(nodes).toHaveLength(3);
    expect(dropped).toEqual([{ parent: 'c', child: 'a' }]);
    expect(Object.fromEntries(nodes.map((n) => [n.id, n.gen]))).toEqual({ a: 0, b: 1, c: 2 });
  });

  it('handles an empty graph', () => {
    expect(layoutLineage({ nodes: [], edges: [] })).toEqual({ nodes: [], dropped: [] });
  });
});
