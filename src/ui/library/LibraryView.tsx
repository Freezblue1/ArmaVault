import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import type { Condition, LibraryQuery } from '../../core/search/query-types';
import { useIndexedPaths, useLibrarySearch } from '../queries';
import { GridView } from './GridView';
import { LibraryToolbar } from './LibraryToolbar';
import { FilterBar } from './filters/FilterBar';
import { OpenSearchButton } from '../search/QuickSearch';
import { SelectionBar } from './SelectionBar';
import { DEFAULT_COLUMNS, TableView } from './TableView';
import { DEFAULT_QUERY, useLibraryQuery } from './useLibraryQuery';

/** Values every grid tile needs (see GridView). */
export const TILE_PATHS = [
  'role', 'nations', 'service_entry', 'retirement', 'main_guns.gun>caliber', 'guns.gun>caliber', 'combat_weight',
  'max_speed', 'ceiling', 'caliber', 'power', 'thrust_dry', 'start', 'end',
];

function useScrollMemory(ready: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const key = `armory.scroll.${location.pathname}${location.search}`;
  useEffect(() => {
    if (!ready || !ref.current) return;
    const saved = Number(sessionStorage.getItem(key) ?? 0);
    if (saved) ref.current.scrollTop = saved;
  }, [ready, key]);
  const onScroll = () => {
    if (ref.current) sessionStorage.setItem(key, String(ref.current.scrollTop));
  };
  return { ref, onScroll };
}

/** Card types whose fields the column picker and filters offer. */
export function visibleTypes(conditions: Condition[]): string[] {
  const t = conditions.find((c): c is Extract<Condition, { kind: 'type' }> => c.kind === 'type');
  return t && t.anyOf.length ? t.anyOf : ['tank', 'aircraft'];
}

/**
 * The library: toolbar, filters and results. `base` conditions (a collection, a tag) always
 * apply and are not shown as removable filters.
 */
export function LibraryView(props: {
  title: string;
  base?: Condition[];
  initial?: LibraryQuery;
  emptyText?: ReactNode;
  /** Header actions; receives the current query (e.g. to save or update a smart collection). */
  actions?: (query: LibraryQuery) => ReactNode;
  /** Set on a collection page: the selection bar offers "Remove from this collection". */
  collectionId?: string;
}) {
  const [query, setQuery] = useLibraryQuery(props.initial ?? DEFAULT_QUERY);
  const base = props.base;
  const view = query.view ?? 'grid';
  const columns = query.columns ?? DEFAULT_COLUMNS;
  const effective = useMemo(() => ({ ...query, conditions: [...(base ?? []), ...query.conditions] }), [query, base]);
  const valuePaths = useMemo(() => [...new Set([...TILE_PATHS, ...(view === 'table' ? columns : [])])], [view, columns]);
  const search = useLibrarySearch(effective, valuePaths);
  const paths = useIndexedPaths(visibleTypes(effective.conditions)).data ?? [];
  const { ref, onScroll } = useScrollMemory(!search.isPending);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const items = search.data?.items ?? [];

  const toggle = (id: string) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });
  const toggleAll = (ids: string[]) => setSelected((s) => (ids.every((id) => s.has(id)) ? new Set() : new Set([...s, ...ids])));

  return (
    <div className="library">
      <header className="library-head">
        <h1 className="library-title">{props.title}</h1>
        <OpenSearchButton />
        {props.actions?.(query)}
        <span className="result-count" data-testid="result-count">
          {search.data ? `${search.data.total} ${search.data.total === 1 ? 'card' : 'cards'}` : ''}
        </span>
      </header>
      <div className="library-controls">
        <LibraryToolbar query={query} onChange={setQuery} paths={paths} columns={columns} selectedCount={selected.size} />
        <FilterBar query={query} onChange={setQuery} types={visibleTypes(effective.conditions)} />
        {selected.size > 0 && (
          <SelectionBar ids={[...selected]} clear={() => setSelected(new Set())} {...(props.collectionId ? { collectionId: props.collectionId } : {})} />
        )}
      </div>
      <div className="library-scroll" ref={ref} onScroll={onScroll}>
        {search.data && items.length === 0 ? (
          <p className="empty-main">{props.emptyText ?? 'No cards match these filters.'}</p>
        ) : view === 'table' ? (
          <TableView items={items} columns={columns} paths={paths} sort={query.sort} onSort={(s) => setQuery({ ...query, sort: s })}
            selected={selected} onToggle={toggle} onToggleAll={toggleAll} />
        ) : (
          <GridView items={items} />
        )}
      </div>
    </div>
  );
}
