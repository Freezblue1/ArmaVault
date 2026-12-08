import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { TIMELINE_LIMIT, type TimelineGroupBy } from '../../core/repo';
import type { LibraryQuery } from '../../core/search/query-types';
import { ZOOM_STEPS } from '../../core/timeline/scale';
import { FilterBar } from '../library/filters/FilterBar';
import { visibleTypes } from '../library/LibraryView';
import { DEFAULT_QUERY, useLibraryQuery } from '../library/useLibraryQuery';
import { useRepos } from '../repo-context';
import { useCardTypes } from '../queries';
import { TimelineView, useViewport } from './TimelineView';

const GROUPS: { value: TimelineGroupBy; label: string }[] = [
  { value: 'nations', label: 'Nation' },
  { value: 'family', label: 'Family' },
  { value: 'role', label: 'Role' },
  { value: 'type', label: 'Type' },
];

/** The library filtered to conflicts of kind War: where the owner keeps the war list. */
const WARS_QUERY: LibraryQuery = {
  ...DEFAULT_QUERY,
  conditions: [{ kind: 'type', anyOf: ['conflict'] }, { kind: 'choice', paths: ['kind'], anyOf: ['war'] }],
};

/** Room kept after the last bar for its name (matches TimelineView). */
const TAIL = 220;

/** Largest zoom step at which the whole span fits the width. */
function fitIndex(years: number, width: number): number {
  let best = 0;
  ZOOM_STEPS.forEach((z, i) => {
    if (years * z + TAIL <= width) best = i;
  });
  return best;
}

/** Service lives as grouped bars with war bands (Phase 4 design §7). */
export function TimelinePage() {
  const repos = useRepos();
  const [query, setQuery] = useLibraryQuery();
  const cardTypes = useCardTypes();
  const [params, setParams] = useSearchParams();
  const groupBy = (GROUPS.find((g) => g.value === params.get('group'))?.value ?? 'nations');
  const [zoom, setZoom] = useState<number | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const wrap = useViewport(wrapRef);
  const thisYear = new Date().getFullYear();

  const data = useQuery({
    queryKey: ['cards', 'timeline', query, groupBy],
    queryFn: () => repos.timeline.bars(query, groupBy),
    placeholderData: (prev) => prev,
  }).data;
  const years = data ? data.span.to - data.span.from : 50;
  const index = zoom ?? fitIndex(years, wrap.width);
  const px = ZOOM_STEPS[index]!;

  // Ctrl+wheel zooms around the pointer: keep the year under it in place.
  const anchor = useRef<{ year: number; offset: number } | null>(null);
  const live = useRef({ index, px, from: data?.span.from ?? 0 });
  live.current = { index, px, from: data?.span.from ?? 0 };
  // The scroll area exists only while there are bars; re-attach whenever it (re)appears.
  const shown = data !== undefined && data.groups.length > 0;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const { index: i, px: p, from } = live.current;
      const next = Math.min(ZOOM_STEPS.length - 1, Math.max(0, i + (e.deltaY < 0 ? 1 : -1)));
      if (next === i) return;
      const offset = e.clientX - el.getBoundingClientRect().left;
      anchor.current = { year: from + (el.scrollLeft + offset) / p, offset };
      setZoom(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [shown]);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const a = anchor.current;
    if (!el || !a) return;
    anchor.current = null;
    el.scrollLeft = Math.max(0, (a.year - live.current.from) * px - a.offset);
  }, [px]);

  return (
    <div className="library timeline-page">
      <header className="library-head">
        <h1 className="library-title">Timeline</h1>
        <Link className="btn btn-quiet" data-testid="timeline-edit-wars" to={`/?q=${encodeURIComponent(JSON.stringify(WARS_QUERY))}`}>Edit wars</Link>
      </header>
      <div className="library-controls">
        <div className="graph-bar">
          <label className="toolbar-field">
            Group by
            <select className="input" data-testid="timeline-group" value={groupBy} onChange={(e) => setParams((p) => {
              const out = new URLSearchParams(p);
              out.set('group', e.target.value);
              return out;
            }, { replace: true })}>
              {GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </label>
          <span className="timeline-zoom" role="group" aria-label="Zoom">
            <button type="button" className="btn" data-testid="timeline-zoom-out" aria-label="Zoom out" disabled={index === 0}
              onClick={() => setZoom(Math.max(0, index - 1))}>−</button>
            <button type="button" className="btn" data-testid="timeline-zoom-in" aria-label="Zoom in" disabled={index === ZOOM_STEPS.length - 1}
              onClick={() => setZoom(Math.min(ZOOM_STEPS.length - 1, index + 1))}>+</button>
            <button type="button" className="btn btn-quiet" data-testid="timeline-fit" onClick={() => setZoom(null)}>Fit</button>
          </span>
          <span className="hint">Ctrl + wheel zooms; scroll sideways to pan.</span>
        </div>
        <FilterBar query={query} onChange={setQuery} types={visibleTypes(query.conditions, cardTypes.data ?? [])} />
      </div>
      {data && data.capped > 0 && (
        <p className="cap-notice" role="status">
          Showing the first {TIMELINE_LIMIT.toLocaleString('en-GB')} cards; {data.capped.toLocaleString('en-GB')} more match. Narrow the filters to see them.
        </p>
      )}
      {data && data.noDates > 0 && (
        <p className="hint timeline-nodates" role="status">
          {data.noDates === 1 ? '1 card has' : `${data.noDates} cards have`} no service or prototype date and {data.noDates === 1 ? 'isn’t' : 'aren’t'} drawn.
        </p>
      )}
      <div className="library-scroll timeline-wrap" ref={wrapRef}>
        {data && data.groups.length === 0 && <p className="empty-main">No dated cards match these filters.</p>}
        {data && data.groups.length > 0 && <TimelineView data={data} pxPerYear={px} thisYear={thisYear} scrollRef={scrollRef} />}
      </div>
    </div>
  );
}
