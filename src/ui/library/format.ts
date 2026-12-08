import { formatQuantity } from '../../core/units/format';
import type { IndexedPath } from '../../core/repo';
import type { LibraryItem } from '../../core/search/query-types';
import { displayUnit, type UnitPrefs } from '../../core/units/prefs';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "1943", "Aug 1942" or "6 Aug 1942" from index bounds (yyyymmdd), choosing the precision they cover. */
export function formatDateBounds(start: number, end: number | null): string {
  const y = Math.floor(start / 10000);
  const m = Math.floor((start % 10000) / 100);
  const d = start % 100;
  const endM = end !== null ? Math.floor((end % 10000) / 100) : m;
  if (m === 1 && d === 1 && end !== null && end % 10000 === 1231) return String(y);
  if (d === 1 && end !== null && endM === m && Math.floor(end / 10000) === y && end % 100 >= 28) return `${MONTHS[m - 1]} ${y}`;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export const yearOf = (v: unknown): number | null => (typeof v === 'number' ? Math.floor(v / 10000) : null);

/** Service years "1942–1945", "1979–" or "". */
export function serviceYears(item: LibraryItem, startPath = 'service_entry', endPath = 'retirement'): string {
  const a = yearOf(item.values[startPath]);
  const b = yearOf(item.values[endPath]);
  if (a === null) return '';
  return b === null ? `${a}–` : a === b ? String(a) : `${a}–${b}`;
}

export type LabelMaps = Record<string, Record<string, string>>;

/** Formats a library value for display using the path's kind, unit and choice labels. */
export function formatValue(meta: IndexedPath | undefined, item: LibraryItem, path: string, labels: LabelMaps, units: UnitPrefs, typeKey: string): string {
  const v = item.values[path];
  if (v === null || v === undefined) return '';
  if (!meta) return String(v);
  switch (meta.kind) {
    case 'number':
      return typeof v === 'number' && meta.unit ? formatQuantity(v, displayUnit({ quantity: meta.quantity ?? 'count', unit: meta.unit }, units)) : String(v);
    case 'date':
      return typeof v === 'number' ? formatDateBounds(v, (item.values[`${path}#end`] as number | null) ?? null) : '';
    case 'choice': {
      const list = meta.list?.startsWith('roles_') ? `roles_${typeKey}` : meta.list;
      return (list && labels[list]?.[String(v)]) ?? String(v);
    }
    default:
      return String(v);
  }
}
