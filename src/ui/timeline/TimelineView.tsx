import { useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Link } from 'react-router';
import { formatFuzzy } from '../../core/domain/fuzzy-date';
import type { TimelineBar, TimelineData } from '../../core/repo';
import { fuzzyToYearFraction, ticksFor, yearToX } from '../../core/timeline/scale';

export const ROW_H = 28;
export const HEADER_H = 32;
export const AXIS_H = 28;
/** Extra pixels above and below the view that are drawn too, so scrolling stays smooth. */
const MARGIN = 400;
/** Room after the latest bar for its name. */
const TAIL = 220;
/** Narrowest open-ended bar, so its fade never swallows it. */
const OPEN_MIN = 60;
/** Open bars at least this wide carry their name inside; shorter ones name it after the bar. */
const LABEL_INSIDE_MIN = 140;
/** Used before the scroll area has been measured (and in tests). */
const FALLBACK_VIEW = { width: 1000, height: 800 };

type Row = { kind: 'header'; key: string; label: string; count: number; top: number } | { kind: 'bar'; bar: TimelineBar; top: number };

function layoutRows(data: TimelineData): { rows: Row[]; height: number } {
  const rows: Row[] = [];
  let top = 0;
  for (const g of data.groups) {
    rows.push({ kind: 'header', key: g.key, label: g.label, count: g.bars.length, top });
    top += HEADER_H;
    for (const bar of g.bars) {
      rows.push({ kind: 'bar', bar, top });
      top += ROW_H;
    }
  }
  return { rows, height: top };
}

/** First row whose bottom is below `y` (rows are sorted by top). */
function firstRowAfter(rows: Row[], y: number): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const r = rows[mid]!;
    if (r.top + (r.kind === 'header' ? HEADER_H : ROW_H) <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Size and scroll position of the scroll area, kept current. */
export function useViewport(ref: RefObject<HTMLDivElement | null>) {
  const [view, setView] = useState({ top: 0, ...FALLBACK_VIEW });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setView({
      top: el.scrollTop,
      width: el.clientWidth || FALLBACK_VIEW.width,
      height: el.clientHeight || FALLBACK_VIEW.height,
    });
    read();
    el.addEventListener('scroll', read, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    ro?.observe(el);
    return () => {
      el.removeEventListener('scroll', read);
      ro?.disconnect();
    };
  }, [ref]);
  return view;
}

const dateText = (bar: TimelineBar) => {
  const from = formatFuzzy(bar.start);
  const to = bar.end ? formatFuzzy(bar.end) : bar.openEnd ? 'today' : '';
  return `${bar.name}: ${bar.prototypeOnly ? 'prototype ' : ''}${from}${to ? ` – ${to}` : ''}`;
};

/**
 * Grouped service-life bars over an axis, with war bands behind them (Phase 4 design §6.1). Only
 * the rows in view (plus a margin) are drawn.
 */
export function TimelineView(props: {
  data: TimelineData;
  pxPerYear: number;
  thisYear: number;
  scrollRef?: RefObject<HTMLDivElement | null>;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const ref = props.scrollRef ?? ownRef;
  const view = useViewport(ref);
  const { data, pxPerYear: px, thisYear } = props;
  const from = data.span.from;
  const { rows, height } = useMemo(() => layoutRows(data), [data]);
  const width = Math.max(view.width, (data.span.to - from) * px + TAIL);
  const x = (year: number) => yearToX(year, from, px);
  const today = thisYear + 1;

  const start = firstRowAfter(rows, Math.max(0, view.top - AXIS_H - MARGIN));
  const shown: Row[] = [];
  for (let i = start; i < rows.length && rows[i]!.top < view.top - AXIS_H + view.height + MARGIN; i++) shown.push(rows[i]!);

  const ticks = ticksFor(px, from, data.span.to);
  const bands = [...data.bands].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'other' ? -1 : 1));

  return (
    <div className="timeline-scroll" ref={ref} data-testid="timeline-scroll">
      <div className="timeline-content" style={{ width }}>
        <div className="timeline-axis" style={{ height: AXIS_H }} aria-hidden="true">
          {ticks.map((t) => <span key={t} className="timeline-tick" style={{ left: x(t) }}>{t}</span>)}
        </div>
        <div className="timeline-body" style={{ height: Math.max(height, 1) }}>
          {bands.map((b) => {
            const left = x(fuzzyToYearFraction(b.start, 'start'));
            const right = x(b.end ? fuzzyToYearFraction(b.end, 'end') : today);
            return (
              <div key={b.conflictId} className={`timeline-band ${b.kind}`} data-testid={`timeline-band-${b.conflictId}`}
                style={{ left, width: Math.max(2, right - left) }}
                title={`${b.name}: ${formatFuzzy(b.start)} – ${b.end ? formatFuzzy(b.end) : 'today'}`}>
                <span className="timeline-band-label">{b.name}</span>
              </div>
            );
          })}
          {ticks.map((t) => <span key={`l${t}`} className="timeline-gridline" style={{ left: x(t) }} aria-hidden="true" />)}
          {shown.map((r) => {
            if (r.kind === 'header') {
              return (
                <div key={`h-${r.key}`} className="timeline-group" data-testid={`timeline-group-${r.key}`} style={{ top: r.top, height: HEADER_H }}>
                  <span className="timeline-group-label">{r.label}</span> <span className="nav-count">{r.count}</span>
                </div>
              );
            }
            const b = r.bar;
            const s = fuzzyToYearFraction(b.start, 'start');
            // Open bars run to today; one whose service entry is still ahead is drawn a year wide.
            let e = b.end ? fuzzyToYearFraction(b.end, 'end') : b.openEnd && today > s ? today : s + 1;
            if (b.prototypeOnly) e = Math.max(e, s + 1);
            const left = x(s);
            const w = Math.max(b.openEnd ? OPEN_MIN : 3, x(e) - left);
            const inside = b.openEnd && w >= LABEL_INSIDE_MIN;
            const style: CSSProperties = { top: r.top + 4, left, width: w };
            const cls = ['timeline-bar', b.openEnd && 'open-end', b.startApprox && 'approx-start', b.endApprox && 'approx-end',
              b.prototypeOnly && 'prototype', inside && 'label-inside'].filter(Boolean).join(' ');
            return (
              <Link key={`${b.cardId}-${b.groupKey}`} to={`/card/${b.cardId}`} className={cls} style={style}
                data-testid={`timeline-bar-${b.cardId}-${b.groupKey}`} title={dateText(b)}>
                <span className="timeline-bar-fill" aria-hidden="true" />
                <span className="timeline-bar-label">{b.name}</span>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
