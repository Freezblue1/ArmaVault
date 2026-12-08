import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import type { CardTypeSummary } from '../../core/domain/types';
import { tilePaths } from '../../core/library/tiles';
import type { Condition, LibraryQuery } from '../../core/search/query-types';
import { useCardTypes, useIndexedPaths, useLibrarySearch } from '../queries';
import { GridView } from './GridView';
import { LibraryToolbar } from './LibraryToolbar';
import { FilterBar } from './filters/FilterBar';
import { OpenSearchButton } from '../search/QuickSearch';
import { SelectionBar } from './SelectionBar';
import { DEFAULT_COLUMNS, TableView } from './TableView';
import { DEFAULT_QUERY, useLibraryQuery } from './useLibraryQuery';

/** Values every grid tile needs besides its type's tile figures (see GridView). */
export const TILE_PATHS = ['role', 'nations', 'service_entry', 'retirement', 'start', 'end'];

/** Index paths the grid needs: the common ones plus every live type's tile figures. */
export function tileValuePaths(types: CardTypeSummary[]): string[] {
  return [...new Set([...TILE_PATHS, ...types.flatMap(tilePaths).filter((p) => !p.startsWith('$'))])];
}

/** Remembers the scroll position per library view; a view never seen before starts at the top. */
function useScrollMemory(ready: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const viewKey = `${location.pathname}${location.search}`;
  const key = `armory.scroll.${viewKey}`;
  useEffect(() => {
    if (!ready || !ref.current) return;
    ref.current.scrollTop = Number(sessionStorage.getItem(key) ?? 0) || 0;
  }, [ready, key]);
  const onScroll = () => {
    if (ref.current) sessionStorage.setItem(key, String(ref.current.scrollTop));
  };
  return { ref, onScroll, viewKey };
}

export const LIBRARY_LIMIT = 2000;

/** Note shown when a search matches more cards than the library lists at once. */
export function capNotice(total: number, shown: number): string | null {
  if (total <= shown) return null;
  const n = (x: number) => x.toLocaleString('en-US');
  return `Showing the first ${n(shown)} of ${n(total)} cards. Add filters to narrow the list.`;
}

/** Card types whose fields the column picker and filters offer: the type filter, else every vehicle type. */
export function visibleTypes(conditions: Condition[], types: CardTypeSummary[]): string[] {
  const t = conditions.find((c): c is Extract<Condition, { kind: 'type' }> => c.kind === 'type');
  return t && t.anyOf.length ? t.anyOf : types.filter((x) => x.category === 'vehicle').map((x) => x.key);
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
  const cardTypes = useCardTypes().data;
  const valuePaths = useMemo(
    () => [...new Set([...tileValuePaths(cardTypes ?? []), ...(view === 'table' ? columns : [])])], [cardTypes, view, columns],
  );
  const search = useLibrarySearch(effective, valuePaths, LIBRARY_LIMIT);
  const shownTypes = visibleTypes(effective.conditions, cardTypes ?? []);
  const paths = useIndexedPaths(shownTypes).data ?? [];
  const { ref, onScroll, viewKey } = useScrollMemory(!search.isPending);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const items = search.data?.items ?? [];
  const notice = search.data ? capNotice(search.data.total, items.length) : null;

  // Ticked cards may no longer be visible once the filters change, so start the selection over.
  const conditionsKey = JSON.stringify(effective.conditions);
  useEffect(() => {
    setSelected(new Set());
  }, [conditionsKey]);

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
        <FilterBar query={query} onChange={setQuery} types={shownTypes} />
        {selected.size > 0 && (
          <SelectionBar ids={[...selected]} clear={() => setSelected(new Set())} {...(props.collectionId ? { collectionId: props.collectionId } : {})} />
        )}
      </div>
      <div className="library-scroll" ref={ref} onScroll={onScroll}>
        {notice && <p className="cap-notice" role="status">{notice}</p>}
        {search.data && items.length === 0 ? (
          <p className="empty-main">{props.emptyText ?? 'No cards match these filters.'}</p>
        ) : view === 'table' ? (
          <TableView items={items} columns={columns} paths={paths} sort={query.sort} onSort={(s) => setQuery({ ...query, sort: s })}
            selected={selected} onToggle={toggle} onToggleAll={toggleAll} viewKey={viewKey} />
        ) : (
          <GridView items={items} viewKey={viewKey} />
        )}
      </div>
    </div>
  );
}
