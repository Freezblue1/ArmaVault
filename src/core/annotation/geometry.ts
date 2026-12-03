import type { AnnotationShape, LabelSize, Point } from './shapes';

/** Geometry for editing a drawing (Phase 5 design §7.2), in image pixels. */
export type Box = { x: number; y: number; w: number; h: number };

const LABEL_PX: Record<LabelSize, number> = { small: 14, medium: 20, large: 28 };

/** A rectangle from two corners, in any drag direction. */
export function boxFrom(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

const add = (p: Point, dx: number, dy: number): Point => ({ x: p.x + dx, y: p.y + dy });

/** The shape moved by (dx, dy). */
export function moveShape(s: AnnotationShape, dx: number, dy: number): AnnotationShape {
  switch (s.type) {
    case 'label':
    case 'number':
      return { ...s, x: s.x + dx, y: s.y + dy };
    case 'arrow':
      return { ...s, from: add(s.from, dx, dy), to: add(s.to, dx, dy) };
    case 'zone':
      return {
        ...s,
        rect: s.rect ? { ...s.rect, x: s.rect.x + dx, y: s.rect.y + dy } : null,
        points: s.points ? s.points.map((p) => add(p, dx, dy)) : null,
      };
  }
}

/** Roughly where a shape is drawn, for the selection frame; `k` is the label scale, `chars` the shown text length. */
export function shapeBounds(s: AnnotationShape, k: number, chars = 0): Box {
  switch (s.type) {
    case 'label': {
      const px = LABEL_PX[s.size] * k;
      return { x: s.x, y: s.y - px, w: Math.max(px, chars * px * 0.6), h: px * 1.25 };
    }
    case 'number': {
      const r = 12 * k;
      return { x: s.x - r, y: s.y - r, w: r * 2, h: r * 2 };
    }
    case 'arrow':
      return boxFrom(s.from, s.to);
    case 'zone': {
      if (s.rect) return s.rect;
      const pts = s.points ?? [];
      if (!pts.length) return { x: 0, y: 0, w: 0, h: 0 };
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    }
  }
}

/** The next marker number: one more than the highest on the drawing. */
export const nextNumber = (shapes: AnnotationShape[]) =>
  shapes.reduce((m, s) => (s.type === 'number' ? Math.max(m, s.n) : m), 0) + 1;

/** Outline points without the near-duplicates a double-click leaves behind. */
export function cleanOutline(points: Point[], tolerance = 3): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > tolerance) out.push(p);
  }
  return out;
}
