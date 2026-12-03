import { describe, expect, it } from 'vitest';
import { arrange, placeNear, NODE_H, NODE_W, MIN_GAP } from '../../../src/core/graph/arrange';

type P = { id: string; x: number; y: number };
const dist = (ps: P[], a: string, b: string) => {
  const p = ps.find((n) => n.id === a)!;
  const q = ps.find((n) => n.id === b)!;
  return Math.hypot(p.x - q.x, p.y - q.y);
};
function expectNoOverlap(ps: P[]) {
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i]!;
      const b = ps[j]!;
      const apart = Math.abs(a.x - b.x) >= NODE_W || Math.abs(a.y - b.y) >= NODE_H;
      expect(apart, `${a.id} overlaps ${b.id}`).toBe(true);
    }
  }
}

const grid = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, x: (i % 5) * 40, y: Math.floor(i / 5) * 30, pinned: false }));

describe('arrange', () => {
  it('has the agreed sizes', () => {
    expect([NODE_W, NODE_H, MIN_GAP]).toEqual([200, 70, 30]);
  });

  it('never moves pinned cards', () => {
    const nodes = [{ id: 'a', x: 17, y: -42, pinned: true }, { id: 'b', x: 0, y: 0, pinned: false }, { id: 'c', x: 5, y: 5, pinned: false }];
    const out = arrange(nodes, [{ source: 'a', target: 'b' }]);
    expect(out.find((n) => n.id === 'a')).toEqual({ id: 'a', x: 17, y: -42 });
    expect(out).toHaveLength(3);
  });

  it('gives the same result for the same input', () => {
    const nodes = grid(12);
    const edges = [{ source: 'n0', target: 'n1' }, { source: 'n2', target: 'n3' }, { source: 'n1', target: 'n7' }];
    expect(arrange(nodes, edges)).toEqual(arrange(nodes, edges));
  });

  it('pulls connected cards closer than unconnected ones', () => {
    const nodes = [{ id: 'a', x: 0, y: 0, pinned: false }, { id: 'b', x: 900, y: 0, pinned: false },
      { id: 'c', x: 0, y: 900, pinned: false }, { id: 'd', x: 900, y: 900, pinned: false }];
    // a–d and b–c are linked across the diagonals.
    const out = arrange(nodes, [{ source: 'a', target: 'd' }, { source: 'b', target: 'c' }]);
    expect(dist(out, 'a', 'd')).toBeLessThan(dist(out, 'a', 'b'));
    expect(dist(out, 'a', 'd')).toBeLessThan(dist(out, 'a', 'c'));
    expect(dist(out, 'b', 'c')).toBeLessThan(dist(out, 'b', 'd'));
  });

  it('leaves no two cards overlapping', () => {
    const nodes = grid(25);
    const edges = nodes.slice(1).map((n, i) => ({ source: `n${i}`, target: n.id }));
    expectNoOverlap(arrange(nodes, edges));
  });

  it('ignores lines to cards that are not given and handles empty input', () => {
    expect(arrange([], [])).toEqual([]);
    expect(arrange([{ id: 'a', x: 1, y: 2, pinned: false }], [{ source: 'a', target: 'zzz' }])).toHaveLength(1);
  });
});

describe('placeNear', () => {
  it('puts a new card near its only neighbour', () => {
    const existing = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 2000, y: 0 }];
    const [p] = placeNear(['n'], existing, [{ source: 'n', target: 'b' }]);
    expect(p!.id).toBe('n');
    expect(Math.hypot(p!.x - 2000, p!.y)).toBeLessThanOrEqual(400);
    expectNoOverlap([...existing, p!]);
  });

  it('places unconnected cards around the middle of the canvas without overlaps', () => {
    const existing = [{ id: 'a', x: -500, y: 0 }, { id: 'b', x: 500, y: 0 }, { id: 'c', x: 0, y: 0 }];
    const out = placeNear(['x', 'y', 'z', 'w'], existing, []);
    expect(out.map((p) => p.id)).toEqual(['x', 'y', 'z', 'w']);
    for (const p of out) expect(Math.hypot(p.x, p.y)).toBeLessThan(1200);
    expectNoOverlap([...existing, ...out]);
  });

  it('places many cards on an empty canvas without overlaps and the same way twice', () => {
    const ids = Array.from({ length: 60 }, (_, i) => `c${i}`);
    const out = placeNear(ids, [], []);
    expect(out).toHaveLength(60);
    expectNoOverlap(out);
    expect(placeNear(ids, [], [])).toEqual(out);
    expect(placeNear([], [{ id: 'a', x: 0, y: 0 }], [])).toEqual([]);
  });
});
