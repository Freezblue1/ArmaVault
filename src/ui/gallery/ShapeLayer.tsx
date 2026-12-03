import { forwardRef, type PointerEvent as ReactPointerEvent, type ReactNode, type SVGProps } from 'react';
import { shapeBounds } from '../../core/annotation/geometry';
import { labelScale, shapeSvg, type ResolvedLabel } from '../../core/annotation/linked';
import type { AnnotationShape } from '../../core/annotation/shapes';

export type Handle = 'nw' | 'ne' | 'sw' | 'se' | 'from' | 'to';

/** Where a selected shape can be grabbed to reshape it. */
export function handlesOf(s: AnnotationShape): { handle: Handle; x: number; y: number }[] {
  if (s.type === 'arrow') return [{ handle: 'from', ...s.from }, { handle: 'to', ...s.to }];
  if (s.type === 'zone' && s.rect) {
    const { x, y, w, h } = s.rect;
    return [{ handle: 'nw', x, y }, { handle: 'ne', x: x + w, y }, { handle: 'sw', x, y: y + h }, { handle: 'se', x: x + w, y: y + h }];
  }
  return [];
}

const shownChars = (s: AnnotationShape, resolved: Map<string, ResolvedLabel>) =>
  s.type === 'label' ? (s.text.kind === 'free' ? s.text.text : (resolved.get(s.id)?.text ?? '—')).length : 0;

/**
 * The drawing as SVG over the image, in original-image pixels (viewBox = original size). Shapes use the
 * same markup as the exported PNG (`shapeSvg`); each gets an invisible hit area for selecting.
 */
export const ShapeLayer = forwardRef<SVGSVGElement, {
  shapes: AnnotationShape[];
  resolved: Map<string, ResolvedLabel>;
  width: number;
  height: number;
  selectedId: string | null;
  /** Screen pixels per image pixel, so handles keep their on-screen size. */
  screenScale: number;
  onShapeDown: (e: ReactPointerEvent, id: string) => void;
  onHandleDown: (e: ReactPointerEvent, id: string, handle: Handle) => void;
  children?: ReactNode;
} & Omit<SVGProps<SVGSVGElement>, 'children' | 'ref'>>(function ShapeLayer(props, ref) {
  const { shapes, resolved, width, height, selectedId, screenScale, onShapeDown, onHandleDown, children, ...svg } = props;
  const k = labelScale(width, height);
  const hs = 10 / screenScale;
  const selected = shapes.find((s) => s.id === selectedId);
  return (
    <svg ref={ref} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" {...svg}>
      {shapes.map((s) => {
        const b = shapeBounds(s, k, shownChars(s, resolved));
        return (
          <g key={s.id} data-testid={`annot-shape-${s.id}`} data-type={s.type} onPointerDown={(e) => onShapeDown(e, s.id)}>
            <g dangerouslySetInnerHTML={{ __html: shapeSvg(s, resolved, k) }} />
            {s.type === 'arrow'
              ? <line className="annot-hit" x1={s.from.x} y1={s.from.y} x2={s.to.x} y2={s.to.y} strokeWidth={Math.max(16 / screenScale, s.width * 3)} />
              : <rect className="annot-hit" x={b.x} y={b.y} width={Math.max(b.w, 1)} height={Math.max(b.h, 1)} />}
          </g>
        );
      })}
      {selected && (() => {
        const b = shapeBounds(selected, k, shownChars(selected, resolved));
        const pad = 4 / screenScale;
        return (
          <g className="annot-selection">
            <rect x={b.x - pad} y={b.y - pad} width={b.w + pad * 2} height={b.h + pad * 2} vectorEffect="non-scaling-stroke" />
            {handlesOf(selected).map((h) => (
              <rect key={h.handle} className={`annot-handle handle-${h.handle}`} data-handle={h.handle}
                x={h.x - hs / 2} y={h.y - hs / 2} width={hs} height={hs} vectorEffect="non-scaling-stroke"
                onPointerDown={(e) => onHandleDown(e, selected.id, h.handle)} />
            ))}
          </g>
        );
      })()}
      {children}
    </svg>
  );
});
