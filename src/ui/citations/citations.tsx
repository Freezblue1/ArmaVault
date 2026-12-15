import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { citeKey, type CitePath } from '../../core/citations/cites';
import type { Citation, FieldValue } from '../../core/domain/types';
import type { SourceInput, SourceKind } from '../../core/repo';
import { pendingSaves } from '../pending-saves';
import { qk } from '../queries';
import { useRepos } from '../repo-context';
import { citationText, invalidateSources, useSource } from './source-queries';
import { SourcePicker, type PickedSource } from './SourcePicker';

export { citationText, invalidateSources, SOURCE_KIND_LABELS, sourceKeys, useSource } from './source-queries';

/** First marker number of each citable spot on the card being shown (reading order). */
export const CiteNumbers = createContext<Map<string, number>>(new Map());
export const useCiteStart = (key: string) => useContext(CiteNumbers).get(key) ?? 1;

function Marker(props: { c: Citation; n: number }) {
  const source = useSource(props.c.sourceId).data;
  return (
    <sup className="cite-marker-wrap">
      <Link to={`/sources/${props.c.sourceId}`} className="cite-marker" data-testid="cite-marker" title={citationText(source, props.c)}>
        {props.n}
      </Link>
    </sup>
  );
}

/** Superscript numbers after a value, one per citation; each opens its source. */
export function Markers(props: { cites: Citation[] | undefined; start: number }) {
  if (!props.cites?.length) return null;
  return (
    <span className="cite-markers">
      {props.cites.map((c, i) => <Marker key={`${i}-${c.sourceId}`} c={c} n={props.start + i} />)}
    </span>
  );
}

/** One citation as shown in the popover's list. */
function CitationLine(props: { c: Citation }) {
  const source = useSource(props.c.sourceId).data;
  return <span className="cite-line-text">{citationText(source, props.c)}</span>;
}

const needsPage = (kind: SourceKind | undefined) => kind === 'book' || kind === 'document';

/**
 * Lists a value's citations (edit, remove) and adds one: pick or create a source, then page or
 * timestamp, and a note. `single` is for text, which carries one citation per marked passage.
 */
export function CitePopover(props: {
  title: string;
  cites: Citation[];
  single?: boolean;
  onSave: (cites: Citation[]) => Promise<void>;
  /** Saves with a source still to be created, in one step, so a failed save leaves no source behind. */
  onSaveNew?: (draft: SourceInput, cites: (sourceId: string) => Citation[]) => Promise<void>;
  onClose: () => void;
}) {
  const repos = useRepos();
  const ref = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<number | null>(props.single && props.cites.length ? 0 : null);
  const start = editing === null ? undefined : props.cites[editing];
  const [picked, setPicked] = useState<PickedSource | null>(start ? { existing: start.sourceId } : null);
  const [page, setPage] = useState(start?.page ?? '');
  const [timestamp, setTimestamp] = useState(start?.timestamp ?? '');
  const [note, setNote] = useState(start?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const pickedSource = useSource(picked && 'existing' in picked ? picked.existing : null).data;
  const kind = picked && 'draft' in picked ? picked.draft.kind : pickedSource?.kind;
  const anchor = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ position: 'fixed', top: 0, left: 0, visibility: 'hidden' });

  // Shown in a layer over the page, under its opener: a table's scroll box must not clip it.
  useLayoutEffect(() => {
    const at = anchor.current?.parentElement;
    if (!at) return;
    const update = () => {
      const r = at.getBoundingClientRect();
      const w = ref.current?.offsetWidth ?? 352;
      const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
      const below = window.innerHeight - r.bottom;
      const h = ref.current?.offsetHeight ?? 0;
      const top = below < h + 12 && r.top > below ? Math.max(8, r.top - h - 4) : r.bottom + 4;
      setPlace({ position: 'fixed', top, left, right: 'auto' });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, []);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) props.onClose();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [props]);

  const loadForEdit = (i: number) => {
    const c = props.cites[i]!;
    setEditing(i);
    setPicked({ existing: c.sourceId });
    setPage(c.page ?? '');
    setTimestamp(c.timestamp ?? '');
    setNote(c.note ?? '');
  };

  const save = async () => {
    if (!picked) return;
    const build = (sourceId: string): Citation[] => {
      const c: Citation = { sourceId };
      if (needsPage(kind) && page.trim()) c.page = page.trim();
      if (kind === 'video' && timestamp.trim()) c.timestamp = timestamp.trim();
      if (note.trim()) c.note = note.trim();
      return props.single ? [c] : editing === null ? [...props.cites, c] : props.cites.map((x, i) => (i === editing ? c : x));
    };
    try {
      if ('draft' in picked && props.onSaveNew) await props.onSaveNew(picked.draft, build);
      else await props.onSave(build('draft' in picked ? (await repos.sources.create(picked.draft)).id : picked.existing));
      props.onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (<>
    <span ref={anchor} hidden />
    {createPortal(<div ref={ref} className="popover cite-popover" data-testid="cite-popover" role="dialog" aria-label={`Cite ${props.title}`}
      style={place}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          props.onClose();
        }
      }}>
      <h3 className="filter-title">Cite {props.title}</h3>
      {props.cites.length > 0 && (
        <ol className="cite-list">
          {props.cites.map((c, i) => (
            <li key={`${i}-${c.sourceId}`} className={editing === i ? 'editing' : undefined}>
              <CitationLine c={c} />
              <button type="button" className="btn btn-quiet" data-testid={`cite-edit-${i}`} onClick={() => loadForEdit(i)}>Edit</button>
              <button type="button" className="btn btn-quiet btn-danger" data-testid={`cite-remove-${i}`}
                onClick={() => void props.onSave(props.cites.filter((_, j) => j !== i)).then(props.onClose, (err: unknown) => setError(String(err)))}>
                Remove
              </button>
            </li>
          ))}
        </ol>
      )}
      <SourcePicker value={picked} onChange={setPicked} />
      {picked && (
        <div className="cite-details">
          {needsPage(kind) && (
            <label className="toolbar-field">Page
              <input className="input" data-testid="cite-page" value={page} onChange={(e) => setPage(e.target.value)} placeholder="e.g. 12 or 12–14" />
            </label>
          )}
          {kind === 'video' && (
            <label className="toolbar-field">Time
              <input className="input" data-testid="cite-timestamp" value={timestamp} onChange={(e) => setTimestamp(e.target.value)} placeholder="e.g. 12:34" />
            </label>
          )}
          <label className="toolbar-field">Note
            <input className="input" data-testid="cite-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={props.onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" data-testid="cite-save" disabled={!picked || ('draft' in picked && !picked.draft.title.trim())}
          onClick={() => void save()}>
          {editing === null || props.single ? 'Cite' : 'Save'}
        </button>
      </div>
    </div>, document.body)}
  </>);
}

/** Replaces the citations at one spot on a card and refreshes what shows them. */
export function useSetCitations(cardId: string) {
  const repos = useRepos();
  const client = useQueryClient();
  return {
    save: async (at: CitePath, cites: Citation[]) => {
      const card = await pendingSaves.track(repos.cards.setCitations(cardId, at, cites));
      client.setQueryData(qk.card(cardId), card);
      await invalidateSources(client);
    },
    saveNew: async (at: CitePath, draft: SourceInput, cites: (sourceId: string) => Citation[]) => {
      const card = await pendingSaves.track(repos.sources.createAndCite(cardId, at, draft, cites));
      client.setQueryData(qk.card(cardId), card);
      await invalidateSources(client);
    },
  };
}

/** "W": this value is what Wikipedia or Wikidata said; it disappears when the owner edits it (Round C §9.1). */
export function ImportedMark(props: { imported: NonNullable<FieldValue['imported']> }) {
  const when = new Date(props.imported.at);
  const date = Number.isNaN(when.getTime()) ? props.imported.at : when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <span className="imported-mark" data-testid="imported-mark" title={`From ${props.imported.from === 'wikidata' ? 'Wikidata' : 'Wikipedia'}, ${date}`}>W</span>
  );
}

/** Markers plus a "Cite" button for a field or a table cell. */
export function FieldCites(props: {
  cardId: string; at: CitePath; cites: Citation[] | undefined; label: string; idBase: string; imported?: FieldValue['imported'];
}) {
  const [open, setOpen] = useState(false);
  const start = useCiteStart(citeKey(props.at));
  const setCitations = useSetCitations(props.cardId);
  return (
    <span className="field-cites popover-anchor">
      {props.imported && <ImportedMark imported={props.imported} />}
      <Markers cites={props.cites} start={start} />
      <button type="button" className="btn btn-quiet cite-button" data-testid={`cite-${props.idBase}`} aria-label={`Cite ${props.label}`}
        aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Cite
      </button>
      {open && (
        <CitePopover title={props.label} cites={props.cites ?? []} onClose={() => setOpen(false)}
          onSave={(cites) => setCitations.save(props.at, cites)} onSaveNew={(draft, cites) => setCitations.saveNew(props.at, draft, cites)} />
      )}
    </span>
  );
}
