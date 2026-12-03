import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';

/** Card box size on the graph canvas, and the space kept between boxes. */
export const NODE_W = 200;
export const NODE_H = 70;
export const MIN_GAP = 30;

type Pos = { id: string; x: number; y: number };
type Edge = { source: string; target: string };
type SimNode = SimulationNodeDatum & { id: string };

/** Small seeded generator so the same graph always arranges the same way. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const overlaps = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.abs(a.x - b.x) < NODE_W + MIN_GAP && Math.abs(a.y - b.y) < NODE_H + MIN_GAP;

/** Moves `p` down until it is clear of every placed box. */
function clear(p: Pos, placed: Pos[]): Pos {
  const out = { ...p };
  for (let guard = 0; guard < 10_000; guard++) {
    const hit = placed.find((q) => overlaps(out, q));
    if (!hit) return out;
    out.y = hit.y + NODE_H + MIN_GAP;
  }
  return out;
}

/**
 * Force layout of the unpinned cards (pinned cards stay put and still pull on their neighbours).
 * Deterministic for the same input; no two unpinned boxes overlap afterwards.
 */
export function arrange(
  nodes: { id: string; x: number; y: number; pinned: boolean }[],
  edges: Edge[],
  opts: { iterations?: number } = {},
): Pos[] {
  if (!nodes.length) return [];
  const known = new Set(nodes.map((n) => n.id));
  const links = edges.filter((e) => known.has(e.source) && known.has(e.target) && e.source !== e.target).map((e) => ({ ...e }));
  const cx = nodes.reduce((s, n) => s + n.x, 0) / nodes.length;
  const cy = nodes.reduce((s, n) => s + n.y, 0) / nodes.length;

  // Start the free cards from rings in connection order, so linked cards begin side by side
  // instead of tangled where they were dropped; the forces then tidy from there.
  const pinned = nodes.filter((n) => n.pinned);
  const adj = new Map<string, string[]>();
  for (const e of links) {
    adj.set(e.source, [...(adj.get(e.source) ?? []), e.target]);
    adj.set(e.target, [...(adj.get(e.target) ?? []), e.source]);
  }
  const isFree = new Set(nodes.filter((n) => !n.pinned).map((n) => n.id));
  const order: string[] = [];
  const seen = new Set<string>();
  for (const n of nodes) {
    if (!isFree.has(n.id) || seen.has(n.id)) continue;
    const queue = [n.id];
    seen.add(n.id);
    while (queue.length) {
      const id = queue.shift()!;
      order.push(id);
      for (const m of adj.get(id) ?? []) {
        if (isFree.has(m) && !seen.has(m)) {
          seen.add(m);
          queue.push(m);
        }
      }
    }
  }
  const dx = pinned.length ? 0 : Math.round(cx);
  const dy = pinned.length ? 0 : Math.round(cy);
  const start = new Map(placeNear(order, pinned, links).map((p) => [p.id, { x: p.x + dx, y: p.y + dy }]));
  const sim: SimNode[] = nodes.map((n) => (n.pinned ? { id: n.id, x: n.x, y: n.y, fx: n.x, fy: n.y } : { id: n.id, ...start.get(n.id)! }));
  forceSimulation(sim)
    .randomSource(seeded(nodes.length * 7919 + links.length))
    .force('link', forceLink<SimNode, { source: string; target: string }>(links).id((d) => d.id).distance(NODE_W + MIN_GAP).strength(1))
    .force('charge', forceManyBody().strength(-400))
    .force('collide', forceCollide(NODE_W / 2 + MIN_GAP))
    .force('x', forceX(cx).strength(0.01))
    .force('y', forceY(cy).strength(0.01))
    .stop()
    .tick(opts.iterations ?? 300);

  const placed: Pos[] = nodes.filter((n) => n.pinned).map((n) => ({ id: n.id, x: n.x, y: n.y }));
  const free = new Map<string, Pos>();
  for (const s of sim) {
    if (s.fx !== undefined && s.fx !== null) continue;
    const p = clear({ id: s.id, x: Math.round(s.x ?? 0), y: Math.round(s.y ?? 0) }, placed);
    placed.push(p);
    free.set(p.id, p);
  }
  return nodes.map((n) => (n.pinned ? { id: n.id, x: n.x, y: n.y } : free.get(n.id)!));
}

/** Slots on rings around a centre: 8 on the first ring, 16 on the second, and so on. */
function* ringSlots(cx: number, cy: number): Generator<{ x: number; y: number }> {
  const step = NODE_W + 2 * MIN_GAP;
  for (let ring = 1; ring < 200; ring++) {
    const count = 8 * ring;
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / count;
      yield { x: Math.round(cx + Math.cos(angle) * step * ring), y: Math.round(cy + Math.sin(angle) * step * ring * 0.6) };
    }
  }
}

/**
 * Positions for newly added cards: each goes on a ring around the centre of its already placed
 * neighbours (or around the middle of the canvas), in the first slot clear of every other box.
 */
export function placeNear(newIds: string[], existing: Pos[], edges: Edge[]): Pos[] {
  const placed: Pos[] = existing.map((p) => ({ ...p }));
  const at = new Map(placed.map((p) => [p.id, p]));
  const out: Pos[] = [];
  for (const id of newIds) {
    const near = edges
      .flatMap((e) => (e.source === id ? [e.target] : e.target === id ? [e.source] : []))
      .map((n) => at.get(n))
      .filter((p): p is Pos => p !== undefined);
    const around = near.length ? near : placed;
    const cx = around.length ? around.reduce((s, p) => s + p.x, 0) / around.length : 0;
    const cy = around.length ? around.reduce((s, p) => s + p.y, 0) / around.length : 0;
    let spot = { x: Math.round(cx), y: Math.round(cy) };
    if (placed.some((q) => overlaps(spot, q))) {
      for (const slot of ringSlots(cx, cy)) {
        if (!placed.some((q) => overlaps(slot, q))) {
          spot = slot;
          break;
        }
      }
    }
    const p = { id, ...spot };
    placed.push(p);
    at.set(id, p);
    out.push(p);
  }
  return out;
}
