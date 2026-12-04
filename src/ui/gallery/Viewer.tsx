import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { formatFuzzy, parseFuzzy } from '../../core/domain/fuzzy-date';
import type { CardImage, ImagePatch } from '../../core/repo';
import { useToast } from '../card/UndoToast';
import { SourcePicker, type PickedSource } from '../citations/SourcePicker';
import { invalidateSources, useSource } from '../citations/source-queries';
import { pendingSaves } from '../pending-saves';
import { invalidateCards } from '../queries';
import { useRepos } from '../repo-context';
import { ExternalLink } from '../ExternalLink';

/**
 * A text detail of the image, saved when it loses focus, when the viewer closes or moves to another
 * image (unmount) and when pending saves are flushed (closing the app).
 */
function Detail(props: {
  label: string; testId: string; initial: string; onSave: (text: string) => Promise<void>; placeholder?: string;
}) {
  const [text, setText] = useState(props.initial);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef<{ text: string; saved: string | null; onSave: (text: string) => Promise<void> }>(
    { text: props.initial, saved: props.initial, onSave: props.onSave });
  latest.current.text = text;
  latest.current.onSave = props.onSave;
  useEffect(() => {
    setText(props.initial);
    latest.current.saved = props.initial;
  }, [props.initial]);

  const commit = useCallback((report: boolean) => {
    const l = latest.current;
    if (l.text === l.saved) return;
    const t = l.text;
    l.saved = t;
    void pendingSaves.track(l.onSave(t)).then(
      () => report && setError(null),
      (err: unknown) => {
        l.saved = null; // not saved: try again on the next commit
        if (report) setError(err instanceof Error ? err.message : String(err));
      },
    );
  }, []);
  useEffect(() => pendingSaves.onFlush(() => commit(true)), [commit]);
  useEffect(() => () => commit(false), [commit]);

  return (
    <label className="viewer-field">
      <span className="field-row-label">{props.label}</span>
      <input className="input" data-testid={props.testId} value={text} placeholder={props.placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => commit(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }} />
      {error && <span className="field-error" role="alert">{error}</span>}
    </label>
  );
}

/** The image's source: the shared source picker, or the current source with Change. */
function ImageSource(props: { image: CardImage; onSave: (patch: ImagePatch) => Promise<void> }) {
  const repos = useRepos();
  const client = useQueryClient();
  const current = useSource(props.image.sourceId).data;
  const [changing, setChanging] = useState(false);
  const [draft, setDraft] = useState<PickedSource | null>(null);
  const pick = async (v: PickedSource | null) => {
    if (!v || 'draft' in v) {
      setDraft(v);
      return;
    }
    await props.onSave({ sourceId: v.existing });
    setChanging(false);
    setDraft(null);
  };
  const createDraft = async () => {
    if (!draft || !('draft' in draft)) return;
    const s = await repos.sources.create(draft.draft);
    await invalidateSources(client);
    await pick({ existing: s.id });
  };
  const showPicker = !props.image.sourceId || changing;
  return (
    <div className="viewer-field" data-testid="viewer-source">
      <span className="field-row-label">Source</span>
      {!showPicker && (
        <div className="source-picked">
          <span>{current === undefined ? '…' : current === null || current.deleted ? '(deleted source)' : `${current.title}${current.author ? ` — ${current.author}` : ''}`}</span>
          <span>
            <button type="button" className="btn btn-quiet" onClick={() => setChanging(true)}>Change</button>
            <button type="button" className="btn btn-quiet" onClick={() => void props.onSave({ sourceId: null })}>Clear</button>
          </span>
        </div>
      )}
      {showPicker && (
        <>
          <SourcePicker value={draft} onChange={(v) => void pick(v)} />
          {draft && 'draft' in draft && (
            <button type="button" className="btn" disabled={!draft.draft.title.trim()} onClick={() => void createDraft()}>Add source</button>
          )}
          {changing && <button type="button" className="btn btn-quiet" onClick={() => setChanging(false)}>Cancel</button>}
        </>
      )}
    </div>
  );
}

/**
 * Large view of one gallery image with its details (caption, credit, date, licence, source) and
 * Annotate, Set as cover, Remove (undo), previous/next (Phase 5 design §9).
 */
export function Viewer(props: {
  cardId: string;
  images: CardImage[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onAnnotate: (image: CardImage) => void;
}) {
  const repos = useRepos();
  const client = useQueryClient();
  const toast = useToast();
  const image = props.images[props.index];
  const { onClose, onIndex, index, images } = props;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable="true"]');
      if (e.key === 'Escape') onClose();
      else if (!typing && e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      else if (!typing && e.key === 'ArrowRight' && index < images.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onIndex, index, images.length]);

  if (!image) return null;
  const save = async (patch: ImagePatch) => {
    await pendingSaves.track(repos.media.update(image.id, patch));
    await invalidateCards(client);
    await invalidateSources(client);
  };
  const setCover = async () => {
    await repos.media.setCover(props.cardId, image.id);
    await invalidateCards(client);
  };
  const remove = async () => {
    const { wasCover } = await repos.media.remove(image.id);
    if (props.images.length <= 1) props.onClose();
    else props.onIndex(Math.min(props.index, props.images.length - 2));
    await invalidateCards(client);
    await invalidateSources(client);
    toast.show({
      message: `Removed ${image.caption ? `“${image.caption}”` : 'the image'}.`,
      actionLabel: 'Undo',
      onAction: async () => {
        await repos.media.restore(image.id);
        if (wasCover) await repos.media.setCover(props.cardId, image.id);
        await invalidateCards(client);
        await invalidateSources(client);
      },
    });
  };

  return (
    <div className="overlay viewer-overlay" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="viewer" data-testid="viewer" role="dialog" aria-label={image.caption || `Image ${props.index + 1}`}>
        <div className="viewer-stage">
          <img src={image.view} alt={image.caption} />
        </div>
        <aside className="viewer-side" key={image.id}>
          <div className="viewer-nav">
            <button type="button" className="btn" data-testid="viewer-prev" aria-label="Previous image" disabled={props.index === 0}
              onClick={() => props.onIndex(props.index - 1)}>‹</button>
            <span>{props.index + 1} of {props.images.length}</span>
            <button type="button" className="btn" data-testid="viewer-next" aria-label="Next image" disabled={props.index >= props.images.length - 1}
              onClick={() => props.onIndex(props.index + 1)}>›</button>
            <button type="button" className="btn btn-quiet" aria-label="Close" onClick={props.onClose}>Close</button>
          </div>
          <Detail label="Caption" testId="viewer-caption" initial={image.caption} onSave={(t) => save({ caption: t })} />
          <Detail label="Credit" testId="viewer-credit" initial={image.credit} onSave={(t) => save({ credit: t })} />
          <Detail label="Date" testId="viewer-date" initial={image.date ? formatFuzzy(image.date) : ''} placeholder="e.g. 1944, 1944-06 or c. 1944"
            onSave={(t) => {
              if (!t.trim()) return save({ date: null });
              const d = parseFuzzy(t);
              return d ? save({ date: d }) : Promise.reject(new Error('Enter a date like 1944, 1944-06 or c. 1944'));
            }} />
          <Detail label="Licence" testId="viewer-license" initial={image.license} onSave={(t) => save({ license: t })} />
          <Detail label="Licence link" testId="viewer-license-url" initial={image.licenseUrl} onSave={(t) => save({ licenseUrl: t })} />
          <ImageSource image={image} onSave={save} />
          <div className="viewer-actions">
            <button type="button" className="btn" data-testid="viewer-annotate" onClick={() => props.onAnnotate(image)}>Annotate</button>
            <button type="button" className="btn" data-testid="viewer-cover" disabled={image.isCover} onClick={() => void setCover()}>
              {image.isCover ? 'Cover image' : 'Set as cover'}
            </button>
            <ExternalLink className="btn btn-quiet" href={image.original} kind="media">Open original</ExternalLink>
            <button type="button" className="btn btn-quiet btn-danger" data-testid="viewer-remove" onClick={() => void remove()}>Remove</button>
          </div>
        </aside>
      </div>
    </div>
  );
}
