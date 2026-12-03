import { fuzzyBounds } from '../domain/fuzzy-date';
import type { FuzzyDate } from '../domain/types';

/** Pixels per year the timeline can show: 4 up to 120, each step ×1.5 (Phase 4 design §6.1). */
export const ZOOM_STEPS: number[] = (() => {
  const out: number[] = [];
  for (let z = 4; z <= 120; z *= 1.5) out.push(Math.round(z * 10) / 10);
  return out;
})();

/** Years that get an axis tick: every 10, 5 or 1 years depending on zoom. */
export function ticksFor(pxPerYear: number, from: number, to: number): number[] {
  const step = pxPerYear < 12 ? 10 : pxPerYear < 40 ? 5 : 1;
  const out: number[] = [];
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) out.push(t);
  return out;
}

export function yearToX(year: number, from: number, pxPerYear: number): number {
  return (year - from) * pxPerYear;
}

const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Day of year (1-based) of a yyyymmdd number. */
function dayOfYear(ymd: number): number {
  const y = Math.floor(ymd / 10000);
  const m = Math.floor(ymd / 100) % 100;
  const d = ymd % 100;
  const months = [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return months.slice(0, m - 1).reduce((s, n) => s + n, 0) + d;
}

/**
 * A fuzzy date as a fractional year: 'start' is the beginning of its first possible day, 'end' the
 * end of its last (so year-only dates span the whole year).
 */
export function fuzzyToYearFraction(d: FuzzyDate, edge: 'start' | 'end'): number {
  const { start, end } = fuzzyBounds(d);
  const days = isLeap(d.y) ? 366 : 365;
  return edge === 'start' ? d.y + (dayOfYear(start) - 1) / days : d.y + dayOfYear(end) / days;
}
