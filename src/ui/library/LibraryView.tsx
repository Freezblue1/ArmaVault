import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import type { Condition, LibraryQuery } from '../../core/search/query-types';
import { useLibrarySearch } from '../queries';
import { GridView } from './GridView';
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

/**
 * The library: a toolbar, filters and results. `base` conditions (a collection, a tag) always
 * apply and are not shown as removable filters.
 */
export function LibraryView(props: {
  title: string;
  base?: Condition[];
  initial?: LibraryQuery;
  emptyText?: ReactNode;
  actions?: ReactNode;
}) {
  const [query, setQuery] = useLibraryQuery(props.initial ?? DEFAULT_QUERY);
  const base = props.base;
  const effective = useMemo(() => ({ ...query, conditions: [...(base ?? []), ...query.conditions] }), [query, base]);
  const search = useLibrarySearch(effective, TILE_PATHS);
  const { ref, onScroll } = useScrollMemory(!search.isPending);
  void setQuery;
  const items = search.data?.items ?? [];

  return (
    <div className="library">
      <header className="library-head">
        <h1 className="library-title">{props.title}</h1>
        {props.actions}
        <span className="result-count" data-testid="result-count">
          {search.data ? `${search.data.total} ${search.data.total === 1 ? 'card' : 'cards'}` : ''}
        </span>
      </header>
      <div className="library-scroll" ref={ref} onScroll={onScroll}>
        {search.data && items.length === 0 ? (
          <p className="empty-main">{props.emptyText ?? 'No cards match these filters.'}</p>
        ) : (
          <GridView items={items} />
        )}
      </div>
    </div>
  );
}
