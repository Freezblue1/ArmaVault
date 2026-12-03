import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import type { LibraryQuery } from '../../core/search/query-types';

/** Session key holding the library page's current filter (used by the graph's "Add from"). */
export const LIBRARY_QUERY_KEY = 'armory.library.query';

export const DEFAULT_QUERY: LibraryQuery = { conditions: [], sort: { path: '$name', dir: 'asc' }, view: 'grid' };

export function encodeQuery(q: LibraryQuery): string {
  return encodeURIComponent(JSON.stringify(q));
}

const strings = (x: unknown) => Array.isArray(x) && x.every((s) => typeof s === 'string');

/** Shape check for one condition, so a hand-edited or stale link can never crash the library. */
function isCondition(x: unknown): boolean {
  if (!x || typeof x !== 'object') return false;
  const c = x as Record<string, unknown>;
  switch (c.kind) {
    case 'category': case 'type': case 'tag': case 'collection':
      return strings(c.anyOf);
    case 'choice': case 'ref':
      return strings(c.paths) && strings(c.anyOf);
    case 'number': case 'date':
      return strings(c.paths);
    case 'inService':
      return typeof c.from === 'number' && typeof c.to === 'number';
    case 'row':
      return typeof c.rows === 'string' && Array.isArray(c.where) && c.where.every(isCondition);
    case 'text':
      return typeof c.query === 'string';
    default:
      return false;
  }
}

const isQuery = (x: unknown): x is LibraryQuery => {
  if (!x || typeof x !== 'object') return false;
  const q = x as Record<string, unknown>;
  const sort = q.sort as Record<string, unknown> | undefined;
  return Array.isArray(q.conditions) && q.conditions.every(isCondition)
    && !!sort && typeof sort.path === 'string' && (sort.dir === 'asc' || sort.dir === 'desc');
};

/** Reads a query from the URL value; anything missing or malformed gives the default query. */
export function decodeQuery(s: string | null): LibraryQuery {
  if (!s) return DEFAULT_QUERY;
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(s));
    return isQuery(parsed) ? parsed : DEFAULT_QUERY;
  } catch {
    return DEFAULT_QUERY;
  }
}

/**
 * The library's query lives in the URL (`?q=`), so Back from a card restores it. `base` is the
 * starting query when the URL has none (e.g. a smart collection's saved query).
 */
export function useLibraryQuery(base: LibraryQuery = DEFAULT_QUERY): [LibraryQuery, (next: LibraryQuery) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get('q');
  const query = useMemo(() => (raw ? decodeQuery(encodeURIComponent(raw)) : base), [raw, base]);
  const setQuery = useCallback(
    (next: LibraryQuery) => {
      setParams((p) => {
        const out = new URLSearchParams(p);
        out.set('q', JSON.stringify(next));
        return out;
      }, { replace: true });
    },
    [setParams],
  );
  return [query, setQuery];
}
