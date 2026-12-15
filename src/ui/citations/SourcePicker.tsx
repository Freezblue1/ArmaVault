import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SOURCE_KINDS, type SourceInput, type SourceKind } from '../../core/repo';
import { useRepos } from '../repo-context';
import { SOURCE_KIND_LABELS, sourceKeys, useSource } from './source-queries';

/** An existing source by id, or a new one still to be created (on save). */
export type PickedSource = { existing: string } | { draft: SourceInput };

const EMPTY_DRAFT: SourceInput = { kind: 'book', title: '', author: '', year: null, url: '' };

/** Search sources by title or author, or describe a new one inline. */
export function SourcePicker(props: { value: PickedSource | null; onChange: (v: PickedSource | null) => void }) {
  const repos = useRepos();
  const [q, setQ] = useState('');
  const value = props.value;
  const picked = useSource(value && 'existing' in value ? value.existing : null).data;
  const results = useQuery({
    queryKey: [...sourceKeys.all, 'list', q],
    queryFn: () => repos.sources.list(q),
    enabled: !value,
  }).data ?? [];

  if (value && 'existing' in value) {
    return (
      <div className="source-picked">
        <span><strong>{picked === null ? 'Deleted source' : picked?.title ?? '…'}</strong>{picked?.author ? ` — ${picked.author}` : ''}{picked?.deleted ? ' (in the Trash)' : ''}</span>
        <button type="button" className="btn btn-quiet" data-testid="source-change" onClick={() => props.onChange(null)}>Change</button>
      </div>
    );
  }

  if (value && 'draft' in value) {
    const d = value.draft;
    const set = (patch: Partial<SourceInput>) => props.onChange({ draft: { ...d, ...patch } });
    return (
      <div className="source-new-form">
        <label className="toolbar-field">Kind
          <select className="input" data-testid="source-new-kind" value={d.kind} onChange={(e) => set({ kind: e.target.value as SourceKind })}>
            {SOURCE_KINDS.map((k) => <option key={k} value={k}>{SOURCE_KIND_LABELS[k]}</option>)}
          </select>
        </label>
        <label className="toolbar-field">Title
          <input className="input" data-testid="source-new-title" autoFocus value={d.title} onChange={(e) => set({ title: e.target.value })} />
        </label>
        <label className="toolbar-field">Author
          <input className="input" data-testid="source-new-author" value={d.author ?? ''} onChange={(e) => set({ author: e.target.value })} />
        </label>
        <label className="toolbar-field">Year
          <input className="input" data-testid="source-new-year" inputMode="numeric" value={d.year ?? ''}
            onChange={(e) => set({ year: /^\d{1,4}$/.test(e.target.value) ? Number(e.target.value) : null })} />
        </label>
        <label className="toolbar-field">Web address
          <input className="input" data-testid="source-new-url" value={d.url ?? ''} onChange={(e) => set({ url: e.target.value })} />
        </label>
        <button type="button" className="btn btn-quiet" onClick={() => props.onChange(null)}>Back to search</button>
      </div>
    );
  }

  return (
    <div className="source-picker">
      <input className="input" data-testid="source-search" placeholder="Search sources by title or author" aria-label="Search sources"
        value={q} onChange={(e) => setQ(e.target.value)} />
      <ul className="source-options">
        {results.slice(0, 8).map((s) => (
          <li key={s.id}>
            <button type="button" className="btn btn-quiet source-option" data-testid={`source-option-${s.id}`}
              onClick={() => props.onChange({ existing: s.id })}>
              <strong>{s.title}</strong>{s.author ? ` — ${s.author}` : ''} <span className="unit">{SOURCE_KIND_LABELS[s.kind]}</span>
            </button>
          </li>
        ))}
        {q && results.length === 0 && <li className="hint">No source matches “{q}”.</li>}
      </ul>
      <button type="button" className="btn" data-testid="source-new" onClick={() => props.onChange({ draft: { ...EMPTY_DRAFT, title: q } })}>
        New source
      </button>
    </div>
  );
}
