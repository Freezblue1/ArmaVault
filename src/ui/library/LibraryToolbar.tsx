import { useEffect, useRef, useState } from 'react';
import type { IndexedPath } from '../../core/repo';
import type { LibraryQuery } from '../../core/search/query-types';

const SORTS: [string, string][] = [
  ['$name', 'Name'], ['service_entry', 'Service entry'], ['retirement', 'Retirement'], ['number_built', 'Number built'],
  ['rating', 'My rating'], ['$created', 'Date added'], ['$updated', 'Date edited'],
];

export function ColumnPicker(props: { paths: IndexedPath[]; columns: string[]; onChange: (cols: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="popover-anchor" ref={ref}>
      <button type="button" className="btn btn-quiet" data-testid="column-picker" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Columns
      </button>
      {open && (
        <div className="popover column-list" role="group" aria-label="Columns">
          {props.paths.filter((p) => p.kind !== 'ref').map((p) => (
            <label key={p.path} className="check-row">
              <input
                type="checkbox"
                aria-label={p.label}
                checked={props.columns.includes(p.path)}
                onChange={(e) => props.onChange(e.target.checked ? [...props.columns, p.path] : props.columns.filter((c) => c !== p.path))}
              />
              {p.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function LibraryToolbar(props: {
  query: LibraryQuery;
  onChange: (q: LibraryQuery) => void;
  paths: IndexedPath[];
  columns: string[];
  selectedCount: number;
}) {
  const { query, onChange } = props;
  const view = query.view ?? 'grid';
  const sortOptions = [...SORTS, ...props.columns.filter((c) => !SORTS.some(([k]) => k === c))
    .map((c): [string, string] => [c, props.paths.find((p) => p.path === c)?.label ?? c])];
  if (!sortOptions.some(([k]) => k === query.sort.path)) {
    sortOptions.push([query.sort.path, props.paths.find((p) => p.path === query.sort.path)?.label ?? query.sort.path]);
  }
  return (
    <div className="library-toolbar">
      <div className="segmented" role="group" aria-label="View">
        <button type="button" className="btn btn-quiet" data-testid="view-grid" aria-pressed={view === 'grid'} onClick={() => onChange({ ...query, view: 'grid' })}>Grid</button>
        <button type="button" className="btn btn-quiet" data-testid="view-table" aria-pressed={view === 'table'} onClick={() => onChange({ ...query, view: 'table' })}>Table</button>
      </div>
      <label className="toolbar-field">
        Sort by
        <select className="input" data-testid="sort-select" value={query.sort.path}
          onChange={(e) => onChange({ ...query, sort: { path: e.target.value, dir: query.sort.dir } })}>
          {sortOptions.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      <button type="button" className="btn btn-quiet" data-testid="sort-dir"
        aria-label={query.sort.dir === 'asc' ? 'Sorted ascending; switch to descending' : 'Sorted descending; switch to ascending'}
        onClick={() => onChange({ ...query, sort: { ...query.sort, dir: query.sort.dir === 'asc' ? 'desc' : 'asc' } })}>
        {query.sort.dir === 'asc' ? '▲ Ascending' : '▼ Descending'}
      </button>
      {view === 'table' && <ColumnPicker paths={props.paths} columns={props.columns} onChange={(cols) => onChange({ ...query, columns: cols })} />}
      {props.selectedCount > 0 && <span className="selection-count" data-testid="selection-count">{props.selectedCount} selected</span>}
    </div>
  );
}
