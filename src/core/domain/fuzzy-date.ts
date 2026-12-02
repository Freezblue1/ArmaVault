import type { FuzzyDate } from './types';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] ?? 0;
}

export function isValidFuzzy(d: FuzzyDate): boolean {
  if (!Number.isInteger(d.y)) return false;
  if (d.m === undefined) return d.d === undefined;
  if (!Number.isInteger(d.m) || d.m < 1 || d.m > 12) return false;
  if (d.d === undefined) return true;
  return Number.isInteger(d.d) && d.d >= 1 && d.d <= daysInMonth(d.y, d.m);
}

export function fuzzySortKey(d: FuzzyDate): number {
  return d.y * 10000 + (d.m ?? 0) * 100 + (d.d ?? 0);
}

/** The first and last day the date could mean, as yyyymmdd numbers. */
export function fuzzyBounds(d: FuzzyDate): { start: number; end: number } {
  const startM = d.m ?? 1;
  const endM = d.m ?? 12;
  const start = d.y * 10000 + startM * 100 + (d.d ?? 1);
  const end = d.y * 10000 + endM * 100 + (d.d ?? daysInMonth(d.y, endM));
  return { start, end };
}

export function compareFuzzy(a: FuzzyDate, b: FuzzyDate): number {
  return fuzzySortKey(a) - fuzzySortKey(b);
}

export function formatFuzzy(d: FuzzyDate): string {
  const prefix = d.approx ? 'c. ' : '';
  if (d.m === undefined) return `${prefix}${d.y}`;
  const month = MONTHS[d.m - 1] ?? '?';
  if (d.d === undefined) return `${prefix}${month} ${d.y}`;
  return `${prefix}${d.d} ${month} ${d.y}`;
}

/** Accepts "1942", "1942-08", "1942-08-06", optionally prefixed by "~", "c.", "c" or "ca.". */
export function parseFuzzy(input: string): FuzzyDate | null {
  const match = /^\s*(~|c\.?|ca\.?)?\s*(-?\d{1,4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?\s*$/i.exec(input);
  if (!match) return null;
  const [, approx, y, m, d] = match;
  const date: FuzzyDate = { y: Number(y) };
  if (m !== undefined) date.m = Number(m);
  if (d !== undefined) date.d = Number(d);
  if (approx) date.approx = true;
  return isValidFuzzy(date) ? date : null;
}
