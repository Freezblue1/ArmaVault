import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { boxFrom, cleanOutline, moveShape, nextNumber } from '../../core/annotation/geometry';
import { annotationSvg, BROKEN_TOOLTIP, linkTargets, resolveShapes, type LinkTarget, type ResolvedLabel } from '../../core/annotation/linked';
import type { AnnotationColor, AnnotationShape, LabelSize, LabelText, Point, StrokeWidth } from '../../core/annotation/shapes';
import type { CardImage } from '../../core/repo';
import { useServices } from '../services';
import { exportFileName, exportScale, renderAnnotatedPng } from './exportPng';
import { useLabelSource } from './label-context';
import { ShapeLayer, type Handle } from './ShapeLayer';
import { useAnnotation, useAnnotationShapes } from './useAnnotation';

type Tool = 'select' | 'zone' | 'outline' | 'arrow' | 'number' | 'label';
const TOOLS: { tool: Tool; label: string; hint: string }[] = [
  { tool: 'select', label: 'Select', hint: 'Select, move and resize; Del deletes' },
  { tool: 'zone', label: 'Zone', hint: 'Drag a rectangle' },
  { tool: 'outline', label: 'Outline', hint: 'Click points; double-click to close' },
  { tool: 'arrow', label: 'Arrow', hint: 'Drag from tail to tip' },
  { tool: 'number', label: 'Number', hint: 'Click to place the next number' },
  { tool: 'label', label: 'Label', hint: 'Click to place a label' },
];
const COLORS: { color: AnnotationColor; label: string }[] = [
  { color: 'gunmetal', label: 'Gunmetal' }, { color: 'alert', label: 'Red' }, { color: 'olive', label: 'Olive' },
  { color: 'signal', label: 'Yellow' }, { color: 'white', label: 'White' },
];
const WIDTHS: StrokeWidth[] = [2, 4, 6];
const SIZES: LabelSize[] = ['small', 'medium', 'large'];
const MIN_DRAG = 3;

type Gesture =
  | { kind: 'zone'; start: Point; now: Point }
  | { kind: 'arrow'; start: Point; now: Point }
  | { kind: 'move'; id: string; start: Point; base: AnnotationShape; moved: boolean }
  | { kind: 'handle'; id: string; handle: Handle; base: AnnotationShape; now: Point }
  | { kind: 'pan'; start: Point; base: View };
type View = { s: number; tx: number; ty: number };

const newId = () => crypto.randomUUID();
const targetValue = (t: { path: string; rowKey?: string }) => `${t.rowKey ?? ''}|${t.path}`;

function reshape(s: AnnotationShape, handle: Handle, p: Point): AnnotationShape {
  if (s.type === 'arrow') return handle === 'from' ? { ...s, from: p } : { ...s, to: p };
  if (s.type === 'zone' && s.rect) {
    const r = s.rect;
    const anchor = { x: handle.endsWith('w') ? r.x + r.w : r.x, y: handle.startsWith('n') ? r.y + r.h : r.y };
    return { ...s, rect: boxFrom(anchor, p) };
  }
  return s;
}

/** Full-window editor for one gallery image's drawing (Phase 5 design §7.2). */
export function AnnotationEditor(props: { cardId: string; cardName: string; image: CardImage; position: number; onClose: () => void }) {
  const loaded = useAnnotationShapes(props.image.id);
  if (!loaded.data) {
    return (
      <div className="overlay annot-overlay">
        <div className="annot-editor" data-testid="annot-editor" role="dialog" aria-label="Annotate image">
          <p className="annot-loading">{loaded.isError ? 'The drawing could not be loaded.' : 'Loading the drawing…'}</p>
          <button type="button" className="btn" data-testid="annot-done" onClick={props.onClose}>Done</button>
        </div>
      </div>
    );
  }
  return <EditorBody {...props} initial={loaded.data} />;
}

function EditorBody(props: { cardId: string; cardName: string; image: CardImage; position: number; onClose: () => void; initial: AnnotationShape[] }) {
  const { image, onClose } = props;
  const { width: W, height: H } = image;
  const services = useServices();
  const label = useLabelSource(props.cardId);
  const { shapes, commit, undo, redo, canUndo, canRedo, saveFailed, retry } = useAnnotation(image.id, props.initial);
  const [tool, setTool] = useState<Tool>('select');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [color, setColor] = useState<AnnotationColor>('alert');
  const [width, setWidth] = useState<StrokeWidth>(4);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  const [outline, setOutline] = useState<Point[] | null>(null);
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  const [space, setSpace] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const targets: LinkTarget[] = useMemo(() => (label ? linkTargets(label.type, label.card.data, label.ctx) : []), [label]);

  // What is on screen: the drawing with the gesture in progress applied.
  const shown = useMemo(() => {
    if (gesture?.kind === 'move' && gesture.moved) {
      const p = gesture.base;
      return shapes.map((s) => (s.id === gesture.id ? p : s));
    }
    if (gesture?.kind === 'handle') return shapes.map((s) => (s.id === gesture.id ? reshape(gesture.base, gesture.handle, gesture.now) : s));
    return shapes;
  }, [shapes, gesture]);
  const resolved = useMemo<Map<string, ResolvedLabel>>(
    () => (label ? resolveShapes(label.type, label.card.data, shown, label.ctx) : new Map<string, ResolvedLabel>()), [label, shown]);
  const selected = shapes.find((s) => s.id === selectedId) ?? null;

  const ctm = () => (svgRef.current && typeof svgRef.current.getScreenCTM === 'function' ? svgRef.current.getScreenCTM() : null);
  const toImage = (e: { clientX: number; clientY: number }): Point => {
    const m = ctm();
    const p = m ? new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()) : { x: e.clientX, y: e.clientY };
    return { x: Math.min(W, Math.max(0, p.x)), y: Math.min(H, Math.max(0, p.y)) };
  };
  const screenScale = ctm()?.a ?? 1;

  const update = useCallback((id: string, fn: (s: AnnotationShape) => AnnotationShape, mergeKey: string | null = null) => {
    commit(shapes.map((s) => (s.id === id ? fn(s) : s)), mergeKey);
  }, [shapes, commit]);
  const add = (s: AnnotationShape) => {
    commit([...shapes, s]);
    setSelectedId(s.id);
  };
  const removeSelected = useCallback(() => {
    if (!selectedId) return;
    commit(shapes.filter((s) => s.id !== selectedId));
    setSelectedId(null);
  }, [selectedId, shapes, commit]);
  const finishOutline = (points: Point[]) => {
    const pts = cleanOutline(points);
    setOutline(null);
    if (pts.length >= 3) add({ id: newId(), type: 'zone', rect: null, points: pts, color });
  };

  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof Element && Boolean(t.closest('input, textarea, select, [contenteditable="true"]'));
    const onDown = (e: KeyboardEvent) => {
      if (typing(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        removeSelected();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (outline) setOutline(null);
        else onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        setSpace(true);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === ' ') setSpace(false);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [undo, redo, removeSelected, outline, onClose]);

  // Wheel zooms around the pointer (non-passive, so the page does not scroll).
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      setView((v) => {
        const s = Math.min(8, Math.max(0.25, v.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
        return { s, tx: px - ((px - v.tx) * s) / v.s, ty: py - ((py - v.ty) * s) / v.s };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const capture = (e: ReactPointerEvent) => svgRef.current?.setPointerCapture?.(e.pointerId);

  const onCanvasDown = (e: ReactPointerEvent) => {
    if (space || e.button === 1) {
      e.preventDefault();
      setGesture({ kind: 'pan', start: { x: e.clientX, y: e.clientY }, base: view });
      capture(e);
      return;
    }
    if (e.button !== 0) return;
    const p = toImage(e);
    switch (tool) {
      case 'select':
        setSelectedId(null);
        return;
      case 'zone':
      case 'arrow':
        setGesture(tool === 'zone' ? { kind: 'zone', start: p, now: p } : { kind: 'arrow', start: p, now: p });
        capture(e);
        return;
      case 'number':
        add({ id: newId(), type: 'number', x: p.x, y: p.y, n: nextNumber(shapes), color });
        return;
      case 'label':
        add({ id: newId(), type: 'label', x: p.x, y: p.y, text: { kind: 'free', text: 'Label' }, color, size: 'medium' });
        return;
      case 'outline':
        setOutline((pts) => [...(pts ?? []), p]);
        return;
    }
  };
  const onShapeDown = (e: ReactPointerEvent, id: string) => {
    if (tool !== 'select' || space || e.button !== 0) return;
    e.stopPropagation();
    const base = shapes.find((s) => s.id === id);
    if (!base) return;
    setSelectedId(id);
    setGesture({ kind: 'move', id, start: toImage(e), base, moved: false });
    capture(e);
  };
  const onHandleDown = (e: ReactPointerEvent, id: string, handle: Handle) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const base = shapes.find((s) => s.id === id);
    if (!base) return;
    setGesture({ kind: 'handle', id, handle, base, now: toImage(e) });
    capture(e);
  };
  const onMove = (e: ReactPointerEvent) => {
    if (!gesture) return;
    if (gesture.kind === 'pan') {
      setView({ ...gesture.base, tx: gesture.base.tx + e.clientX - gesture.start.x, ty: gesture.base.ty + e.clientY - gesture.start.y });
      return;
    }
    const p = toImage(e);
    if (gesture.kind === 'zone' || gesture.kind === 'arrow') setGesture({ ...gesture, now: p });
    else if (gesture.kind === 'handle') setGesture({ ...gesture, now: p });
    else if (gesture.kind === 'move') {
      const original = shapes.find((s) => s.id === gesture.id) ?? gesture.base;
      const dx = p.x - gesture.start.x;
      const dy = p.y - gesture.start.y;
      const moved = gesture.moved || Math.hypot(dx, dy) * screenScale > MIN_DRAG;
      setGesture({ ...gesture, moved, base: moved ? moveShape(original, dx, dy) : gesture.base });
    }
  };
  const onUp = (e: ReactPointerEvent) => {
    const g = gesture;
    setGesture(null);
    if (!g || g.kind === 'pan') return;
    const p = toImage(e);
    if (g.kind === 'zone') {
      const rect = boxFrom(g.start, p);
      if (rect.w * screenScale >= MIN_DRAG && rect.h * screenScale >= MIN_DRAG) add({ id: newId(), type: 'zone', rect, points: null, color });
    } else if (g.kind === 'arrow') {
      if (Math.hypot(p.x - g.start.x, p.y - g.start.y) * screenScale >= MIN_DRAG) add({ id: newId(), type: 'arrow', from: g.start, to: p, color, width });
    } else if (g.kind === 'move') {
      if (g.moved) update(g.id, () => g.base);
    } else if (g.kind === 'handle') {
      update(g.id, (s) => reshape(s, g.handle, p));
    }
  };

  const pickColor = (c: AnnotationColor) => {
    setColor(c);
    if (selected) update(selected.id, (s) => ({ ...s, color: c }));
  };
  const pickWidth = (w: StrokeWidth) => {
    setWidth(w);
    if (selected?.type === 'arrow') update(selected.id, (s) => (s.type === 'arrow' ? { ...s, width: w } : s));
  };

  const textOf = (s: AnnotationShape): LabelText | undefined => (s.type === 'label' ? s.text : s.type === 'zone' ? s.label : undefined);
  const setText = (t: LabelText | undefined, mergeKey: string | null = null) => {
    if (!selected) return;
    update(selected.id, (s) => {
      if (s.type === 'label') return t ? { ...s, text: t } : s;
      if (s.type === 'zone') {
        if (t) return { ...s, label: t };
        const { label: _gone, ...rest } = s;
        return rest;
      }
      return s;
    }, mergeKey);
  };
  const setMode = (mode: string) => {
    if (!selected) return;
    const cur = textOf(selected);
    if (mode === 'none') setText(undefined);
    else if (mode === 'free') setText({ kind: 'free', text: cur?.kind === 'free' ? cur.text : (resolved.get(selected.id)?.text ?? 'Label') });
    else {
      const first = targets[0];
      const prefix = cur?.kind === 'linked' ? cur.prefix : undefined;
      setText({ kind: 'linked', path: first?.path ?? '', ...(first?.rowKey ? { rowKey: first.rowKey } : {}), ...(prefix ? { prefix } : {}) });
    }
  };

  const doExport = async () => {
    setExporting(true);
    setStatus(null);
    try {
      const svg = annotationSvg(shapes, resolved, W, H);
      const bytes = await renderAnnotatedPng(image.original, svg, W, H);
      const path = await services.saveFile(bytes, exportFileName(props.cardName, image.caption, props.position));
      if (path) setStatus(`Saved to ${path}`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const scale = exportScale(W, H);
  const text = selected ? textOf(selected) : undefined;
  const linkedValue = text?.kind === 'linked' ? targetValue(text) : '';
  const linkKnown = targets.some((t) => targetValue(t) === linkedValue);
  const draft = gesture && (gesture.kind === 'zone' || gesture.kind === 'arrow') ? gesture : null;
  const draftBox = draft?.kind === 'zone' ? boxFrom(draft.start, draft.now) : null;

  return (
    <div className="overlay annot-overlay">
      <div className="annot-editor" data-testid="annot-editor" role="dialog" aria-label="Annotate image">
        <div className="annot-toolbar" role="toolbar" aria-label="Drawing tools">
          {TOOLS.map((t) => (
            <button key={t.tool} type="button" className="btn" data-testid={`annot-tool-${t.tool}`} aria-pressed={tool === t.tool} title={t.hint}
              onClick={() => {
                setTool(t.tool);
                if (outline) finishOutline(outline);
              }}>{t.label}</button>
          ))}
          <span className="annot-sep" />
          <button type="button" className="btn" data-testid="annot-undo" disabled={!canUndo} onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
          <button type="button" className="btn" data-testid="annot-redo" disabled={!canRedo} onClick={redo} title="Redo (Ctrl+Y)">Redo</button>
          <button type="button" className="btn btn-quiet" onClick={() => setView({ s: 1, tx: 0, ty: 0 })} title="Wheel zooms; hold Space and drag to pan">Fit</button>
          <span className="annot-spacer" />
          <button type="button" className="btn" data-testid="annot-export" disabled={exporting} onClick={() => void doExport()}>
            {exporting ? 'Exporting…' : 'Export PNG'}
          </button>
          <button type="button" className="btn btn-primary" data-testid="annot-done" onClick={onClose}>Done</button>
        </div>
        {saveFailed && (
          <p className="field-error annot-save-error" role="alert" data-testid="annot-save-error">
            Couldn’t save the drawing.{' '}
            <button type="button" className="btn btn-quiet" onClick={retry}>Try again</button>
          </p>
        )}
        <div className="annot-body">
          <div className={`annot-stage tool-${tool}${space ? ' panning' : ''}`} ref={stageRef}>
            <div className="annot-world" style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})` }}>
              <img src={image.view} alt={image.caption} draggable={false} />
              <ShapeLayer ref={svgRef} data-testid="annot-canvas" className="annot-canvas" shapes={shown} resolved={resolved}
                width={W} height={H} selectedId={selectedId} screenScale={screenScale}
                onShapeDown={onShapeDown} onHandleDown={onHandleDown}
                onPointerDown={onCanvasDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setGesture(null)}
                onDoubleClick={() => outline && finishOutline(outline)}>
                {draftBox && <rect className="annot-draft" x={draftBox.x} y={draftBox.y} width={draftBox.w} height={draftBox.h} vectorEffect="non-scaling-stroke" />}
                {draft?.kind === 'arrow' && <line className="annot-draft" x1={draft.start.x} y1={draft.start.y} x2={draft.now.x} y2={draft.now.y} vectorEffect="non-scaling-stroke" />}
                {outline && <polyline className="annot-draft" points={outline.map((p) => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke" />}
              </ShapeLayer>
            </div>
          </div>
          <aside className="annot-panel" aria-label="Shape settings">
            <p className="hint">{TOOLS.find((t) => t.tool === tool)?.hint}</p>
            <div className="annot-row" role="group" aria-label="Colour">
              {COLORS.map((c) => (
                <button key={c.color} type="button" className={`annot-swatch swatch-${c.color}`} data-testid={`annot-color-${c.color}`}
                  aria-label={c.label} aria-pressed={(selected?.color ?? color) === c.color} onClick={() => pickColor(c.color)} />
              ))}
            </div>
            {(tool === 'arrow' || selected?.type === 'arrow') && (
              <div className="annot-row" role="group" aria-label="Line width">
                {WIDTHS.map((w) => (
                  <button key={w} type="button" className="btn" data-testid={`annot-width-${w}`}
                    aria-pressed={(selected?.type === 'arrow' ? selected.width : width) === w} onClick={() => pickWidth(w)}>{w} px</button>
                ))}
              </div>
            )}
            {selected?.type === 'label' && (
              <div className="annot-row" role="group" aria-label="Text size">
                {SIZES.map((sz) => (
                  <button key={sz} type="button" className="btn" data-testid={`annot-size-${sz}`} aria-pressed={selected.size === sz}
                    onClick={() => update(selected.id, (s) => (s.type === 'label' ? { ...s, size: sz } : s))}>{sz}</button>
                ))}
              </div>
            )}
            {selected && (selected.type === 'label' || selected.type === 'zone') && (
              <>
                <label className="viewer-field">
                  <span className="field-row-label">Shows</span>
                  <select className="input" data-testid="annot-text-mode" value={text?.kind ?? 'none'} onChange={(e) => setMode(e.target.value)}>
                    {selected.type === 'zone' && <option value="none">No label</option>}
                    <option value="free">Free text</option>
                    <option value="linked">Card value</option>
                  </select>
                </label>
                {text?.kind === 'free' && (
                  <label className="viewer-field">
                    <span className="field-row-label">Text</span>
                    <input className="input" data-testid="annot-text" value={text.text}
                      onChange={(e) => setText({ kind: 'free', text: e.target.value }, `text:${selected.id}`)} />
                  </label>
                )}
                {text?.kind === 'linked' && (
                  <>
                    <label className="viewer-field">
                      <span className="field-row-label">Value</span>
                      <select className="input" data-testid="annot-link" value={linkedValue}
                        onChange={(e) => {
                          const t = targets.find((x) => targetValue(x) === e.target.value);
                          if (t) setText({ kind: 'linked', path: t.path, ...(t.rowKey ? { rowKey: t.rowKey } : {}), ...(text.prefix ? { prefix: text.prefix } : {}) });
                        }}>
                        {!linkKnown && <option value={linkedValue}>(value no longer on the card)</option>}
                        {targets.map((t) => <option key={targetValue(t)} value={targetValue(t)}>{t.label}</option>)}
                      </select>
                    </label>
                    <label className="viewer-field">
                      <span className="field-row-label">Prefix</span>
                      <input className="input" data-testid="annot-prefix" value={text.prefix ?? ''} placeholder="e.g. UFP "
                        onChange={(e) => {
                          const { prefix: _old, ...rest } = text;
                          setText(e.target.value ? { ...rest, prefix: e.target.value } : rest, `prefix:${selected.id}`);
                        }} />
                    </label>
                    {resolved.get(selected.id)?.broken && <p className="field-error" role="alert">{BROKEN_TOOLTIP}</p>}
                  </>
                )}
              </>
            )}
            {selected && <button type="button" className="btn btn-quiet btn-danger" data-testid="annot-delete" onClick={removeSelected}>Delete shape</button>}
            {scale < 1 && (
              <p className="hint" data-testid="annot-scaled-note">
                This image is larger than a PNG export can hold; it will be exported at {Math.round(W * scale)} × {Math.round(H * scale)} px.
              </p>
            )}
            {status && <p className="hint" role="status">{status}</p>}
          </aside>
        </div>
      </div>
    </div>
  );
}
