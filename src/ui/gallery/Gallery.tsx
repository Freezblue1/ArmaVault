import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { annotationSvg } from '../../core/annotation/linked';
import type { AnnotationShape } from '../../core/annotation/shapes';
import type { CardImage } from '../../core/repo';
import { invalidateCards } from '../queries';
import { useRepos } from '../repo-context';
import { useServices } from '../services';
import { AnnotationEditor } from './AnnotationEditor';
import { useResolved } from './label-context';
import { useAnnotationShapes } from './useAnnotation';
import { ACCEPTED_TYPES, useImport } from './useImport';
import { Viewer } from './Viewer';

export const galleryKey = (cardId: string) => ['cards', 'media', cardId] as const;

export function useGallery(cardId: string) {
  const repos = useRepos();
  return useQuery({ queryKey: galleryKey(cardId), queryFn: () => repos.media.forCard(cardId) });
}

const isTyping = (t: EventTarget | null) =>
  t instanceof Element && Boolean(t.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));

/** Where a dragged thumbnail lands: before the first other thumbnail whose middle is right of the pointer. */
function dropTarget(order: CardImage[], dragged: string, x: number, els: Map<string, HTMLElement>): string | null {
  for (const img of order) {
    if (img.id === dragged) continue;
    const r = els.get(img.id)?.getBoundingClientRect();
    if (r && x < r.left + r.width / 2) return img.id;
  }
  return null;
}

const NO_SHAPES: AnnotationShape[] = [];

/** The drawing over an annotated thumbnail (an SVG overlay, not a re-rendered file). */
function ThumbAnnotation(props: { cardId: string; image: CardImage }) {
  const shapes = useAnnotationShapes(props.image.id).data ?? NO_SHAPES;
  const resolved = useResolved(props.cardId, shapes);
  if (!shapes.length) return null;
  return (
    <span className="thumb-annotation" data-testid="thumb-annotation" aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: annotationSvg(shapes, resolved, props.image.width, props.image.height) }} />
  );
}

/**
 * The card's picture strip: add (file picker, drop, paste), reorder by dragging, open the viewer
 * and annotate (Phase 5 design §7.2, §9).
 */
export function Gallery(props: { cardId: string; cardName: string }) {
  const repos = useRepos();
  const client = useQueryClient();
  const services = useServices();
  const images = useGallery(props.cardId).data ?? [];
  const { items, importFiles, importPaths, dismiss } = useImport(props.cardId);
  const [viewing, setViewing] = useState<number | null>(null);
  const [annotating, setAnnotating] = useState<CardImage | null>(null);
  const [dropping, setDropping] = useState(false);
  const [drag, setDrag] = useState<{ id: string; startX: number; dx: number; moved: boolean } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const els = useRef(new Map<string, HTMLElement>());
  const suppressClick = useRef(false);
  const live = useRef({ importFiles, importPaths });
  live.current = { importFiles, importPaths };

  // Ctrl+V anywhere on the card page (not while typing) adds pasted pictures.
  useEffect(() => {
    const onPaste = (e: Event) => {
      if (isTyping(e.target)) return;
      const data = (e as ClipboardEvent).clipboardData;
      const files = Array.from(data?.items ?? [])
        .filter((i) => i.kind === 'file' && i.type.startsWith('image/'))
        .map((i) => i.getAsFile())
        .filter((f): f is File => f !== null);
      if (!files.length) return;
      e.preventDefault();
      void live.current.importFiles(files);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  // Files dropped from Explorer arrive from the desktop shell as paths.
  useEffect(() => services.onFileDrop?.(
    (paths) => {
      setDropping(false);
      void live.current.importPaths(paths);
    },
    (over) => setDropping(over),
  ), [services]);

  const onPointerDown = (e: React.PointerEvent, img: CardImage) => {
    if (e.button !== 0) return;
    setDrag({ id: img.id, startX: e.clientX, dx: 0, moved: false });
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const moved = drag.moved || Math.abs(dx) > 5;
    // Capture only once a drag starts: a captured pointer sends the click to the <li>, not the button.
    if (moved && !drag.moved) (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setDrag({ ...drag, dx, moved });
  };
  const onPointerUp = async (e: React.PointerEvent) => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    if (!d.moved) return;
    suppressClick.current = true;
    const before = dropTarget(images, d.id, e.clientX, els.current);
    const at = images.findIndex((i) => i.id === d.id);
    const next = images[at + 1]?.id ?? null;
    if (before === next) return; // dropped where it already is
    client.setQueryData<CardImage[]>(galleryKey(props.cardId), (list) => {
      if (!list) return list;
      const moving = list.find((i) => i.id === d.id)!;
      const rest = list.filter((i) => i.id !== d.id);
      const pos = before === null ? rest.length : rest.findIndex((i) => i.id === before);
      return [...rest.slice(0, pos), moving, ...rest.slice(pos)];
    });
    await repos.media.move(d.id, before);
    await invalidateCards(client);
  };
  const moveBy = async (img: CardImage, delta: -1 | 1) => {
    const at = images.findIndex((i) => i.id === img.id);
    const target = at + delta;
    if (target < 0 || target >= images.length) return;
    const before = delta < 0 ? images[target]!.id : (images[target + 1]?.id ?? null);
    await repos.media.move(img.id, before);
    await invalidateCards(client);
  };

  return (
    <section className="gallery" data-testid="gallery" aria-label="Images"
      onDragEnter={(e) => {
        if (e.dataTransfer.types.includes('Files')) setDropping(true);
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}>
      <div className="gallery-head">
        <button type="button" className="btn" onClick={() => fileInput.current?.click()}>+ Add images</button>
        <input ref={fileInput} type="file" multiple accept={ACCEPTED_TYPES} hidden data-testid="gallery-add"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (files.length) void importFiles(files);
          }} />
        {images.length > 1 && <span className="hint">Drag to reorder; Alt + arrow keys move the focused image.</span>}
      </div>
      {images.length === 0 && <p className="gallery-empty">No images yet. Add, drop or paste photos and drawings.</p>}
      {images.length > 0 && (
        <ol className="gallery-strip">
          {images.map((img, i) => (
            <li key={img.id} data-testid={`gallery-thumb-${img.id}`} data-index={i} data-cover={String(img.isCover)} data-annotated={String(img.annotated)}
              ref={(el) => {
                if (el) els.current.set(img.id, el);
                else els.current.delete(img.id);
              }}
              className={`gallery-thumb${drag?.id === img.id && drag.moved ? ' dragging' : ''}`}
              style={drag?.id === img.id && drag.moved ? { transform: `translateX(${drag.dx}px)` } : undefined}
              onPointerDown={(e) => onPointerDown(e, img)} onPointerMove={onPointerMove} onPointerUp={(e) => void onPointerUp(e)}
              onPointerCancel={() => setDrag(null)}
              onClickCapture={(e) => {
                if (!suppressClick.current) return;
                suppressClick.current = false;
                e.stopPropagation();
              }}>
              <button type="button" className="gallery-open" aria-label={`Open ${img.caption || `image ${i + 1}`}`}
                onClick={() => setViewing(i)}
                onKeyDown={(e) => {
                  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                    e.preventDefault();
                    void moveBy(img, e.key === 'ArrowLeft' ? -1 : 1);
                  }
                }}>
                <img src={img.thumb} alt={img.caption} draggable={false} loading="lazy" />
                {img.annotated && <ThumbAnnotation cardId={props.cardId} image={img} />}
              </button>
              {img.isCover && <span className="gallery-badge cover" title="Cover image" aria-label="Cover image">★</span>}
              {img.annotated && <span className="gallery-badge annotated" title="Annotated" aria-label="Annotated">✎</span>}
            </li>
          ))}
        </ol>
      )}
      {items.length > 0 && (
        <ul className="import-status" data-testid="import-status" aria-live="polite">
          {items.map((it) => (
            <li key={it.key} className={it.state}>
              {it.state === 'importing' ? `${it.name}: importing…` : `${it.name}: ${it.reason ?? 'refused'}`}
              {it.state === 'refused' && (
                <button type="button" className="btn btn-quiet" aria-label={`Dismiss ${it.name}`} onClick={() => dismiss(it.key)}>×</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {dropping && (
        <div className="gallery-drop" data-testid="gallery-drop"
          onDragLeave={() => setDropping(false)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            setDropping(false);
            const files = Array.from(e.dataTransfer.files);
            if (files.length) void importFiles(files);
          }}>
          Drop images to add them to {props.cardName}
        </div>
      )}
      {viewing !== null && images[viewing] && !annotating && (
        <Viewer cardId={props.cardId} images={images} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)}
          onAnnotate={(img) => setAnnotating(img)} />
      )}
      {annotating && (
        <AnnotationEditor cardId={props.cardId} cardName={props.cardName} image={annotating}
          position={Math.max(0, images.findIndex((i) => i.id === annotating.id)) + 1} onClose={() => setAnnotating(null)} />
      )}
    </section>
  );
}
