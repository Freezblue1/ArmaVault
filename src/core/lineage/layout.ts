import type { LineageGraph } from '../repo/relation-repo';

export const COLUMN_WIDTH = 220;
export const ROW_HEIGHT = 150;

export type PlacedNode = { id: string; gen: number; order: number; x: number; y: number };

/**
 * Generation-row layout (Phase 3 design §6.1): a card sits one row below its lowest parent; each
 * row is ordered by date (undated last, then name) and centred on the widest row. A loop entered
 * by mistake is broken by leaving out the link that closes it, found by a depth-first walk that
 * starts from the earliest cards; left-out links are returned.
 */
export function layoutLineage(g: LineageGraph): { nodes: PlacedNode[]; dropped: { parent: string; child: string }[] } {
  const byDate = [...g.nodes].sort((a, b) =>
    (a.dateKey ?? Infinity) - (b.dateKey ?? Infinity) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const rank = new Map(byDate.map((n, i) => [n.id, i]));
  const ids = new Set(g.nodes.map((n) => n.id));
  const children = new Map<string, string[]>();
  for (const e of g.edges) {
    if (!ids.has(e.parent) || !ids.has(e.child)) continue;
    children.set(e.parent, [...(children.get(e.parent) ?? []), e.child]);
  }
  for (const list of children.values()) list.sort((a, b) => rank.get(a)! - rank.get(b)!);

  // Depth-first walk; an edge to a node still on the stack closes a loop and is left out.
  const state = new Map<string, 'open' | 'done'>();
  const dropped: { parent: string; child: string }[] = [];
  const kept: { parent: string; child: string }[] = [];
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const c of children.get(id) ?? []) {
      if (state.get(c) === 'open') dropped.push({ parent: id, child: c });
      else {
        kept.push({ parent: id, child: c });
        if (!state.has(c)) visit(c);
      }
    }
    state.set(id, 'done');
  };
  for (const n of byDate) if (!state.has(n.id)) visit(n.id);

  // Longest-path generations over the remaining (acyclic) links.
  const parents = new Map<string, string[]>();
  for (const e of kept) parents.set(e.child, [...(parents.get(e.child) ?? []), e.parent]);
  const gen = new Map<string, number>();
  const genOf = (id: string): number => {
    const known = gen.get(id);
    if (known !== undefined) return known;
    const ps = parents.get(id) ?? [];
    const value = ps.length ? 1 + Math.max(...ps.map(genOf)) : 0;
    gen.set(id, value);
    return value;
  };
  byDate.forEach((n) => genOf(n.id));

  const rows = new Map<number, string[]>();
  for (const n of byDate) rows.set(gen.get(n.id)!, [...(rows.get(gen.get(n.id)!) ?? []), n.id]);
  const widest = Math.max(0, ...[...rows.values()].map((r) => r.length));
  const nodes: PlacedNode[] = [];
  for (const [g2, row] of rows) {
    const offset = ((widest - row.length) * COLUMN_WIDTH) / 2;
    row.forEach((id, order) => nodes.push({ id, gen: g2, order, x: offset + order * COLUMN_WIDTH, y: g2 * ROW_HEIGHT }));
  }
  return { nodes, dropped };
}
