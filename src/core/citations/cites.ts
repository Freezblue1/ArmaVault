import { isRowsConfig, type CardData, type CardType, type Citation, type ColumnDef, type FieldValue, type Row } from '../domain/types';

export type CitationEntry = { path: string; rowKey: string | null; sourceId: string; location: 'field' | 'text' };

/** Where a citation sits: a field, or a cell (`rowPath` = "<rowId>" or nested "<rowId>/penetration:<rowId>"). */
export type CitePath = { field: string; rowPath?: string; column?: string };

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isFieldValue = (x: unknown): x is FieldValue => isObject(x) && 'v' in x;
const hasCites = (fv: FieldValue | undefined): fv is FieldValue & { cites: Citation[] } => Boolean(fv?.cites?.length);

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  }
  if (!isObject(a) || !isObject(b)) return false;
  const ka = Object.keys(a).filter((k) => a[k] !== undefined);
  const kb = Object.keys(b).filter((k) => b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => deepEqual(a[k], b[k]));
}

function mergeRows(prev: unknown, next: unknown[]): unknown[] {
  const before = new Map<string, Row>();
  if (Array.isArray(prev)) for (const r of prev) if (isObject(r) && typeof r._id === 'string') before.set(r._id, r as Row);
  return next.map((raw) => {
    if (!isObject(raw) || typeof raw._id !== 'string') return raw;
    const old = before.get(raw._id);
    if (!old) return raw;
    const out: Record<string, unknown> = { ...raw };
    for (const [k, cell] of Object.entries(raw)) {
      if (k === '_id' || !isFieldValue(cell)) continue;
      const prevCell = old[k];
      out[k] = mergeKeepingCites(isFieldValue(prevCell) ? prevCell : undefined, cell);
    }
    // A cell the new row leaves out was cleared: its citations stay.
    for (const [k, cell] of Object.entries(old)) {
      if (k === '_id' || k in raw || !isFieldValue(cell) || !hasCites(cell)) continue;
      out[k] = { v: null, cites: cell.cites };
    }
    return out;
  });
}

/**
 * Merges a newly saved value into the stored one so citations survive edits (Phase 5 design §8):
 * `cites` absent on `next` keeps the stored ones; present (even `[]`) replaces them. Table rows are
 * matched by id, so a deleted row takes its cells' citations with it.
 */
export function mergeKeepingCites(prev: FieldValue | undefined, next: FieldValue | undefined): FieldValue | undefined {
  if (next === undefined) return hasCites(prev) ? { v: null, cites: prev.cites } : undefined;
  let out: FieldValue = next;
  if (Array.isArray(next.v) && Array.isArray(prev?.v) && next.v.some((r) => isObject(r) && typeof r._id === 'string')) {
    out = { ...out, v: mergeRows(prev.v, next.v) };
  }
  if (!('cites' in next) && hasCites(prev)) out = { ...out, cites: prev.cites };
  // The import marker says "this is what Wikipedia said": it survives only an unchanged value (Round C §9.1).
  if (prev !== undefined) {
    const { imported: _drop, ...rest } = out;
    out = deepEqual(prev.v, next.v) && (next.imported ?? prev.imported) ? { ...rest, imported: (next.imported ?? prev.imported)! } : rest;
  }
  return out;
}

const citationOf = (node: Record<string, unknown>): Citation | null => {
  if (!Array.isArray(node.marks)) return null;
  for (const m of node.marks) {
    if (isObject(m) && m.type === 'citation' && isObject(m.attrs) && typeof m.attrs.sourceId === 'string' && m.attrs.sourceId) {
      const a = m.attrs;
      const c: Citation = { sourceId: a.sourceId as string };
      if (typeof a.page === 'string' && a.page) c.page = a.page;
      if (typeof a.timestamp === 'string' && a.timestamp) c.timestamp = a.timestamp;
      if (typeof a.note === 'string' && a.note) c.note = a.note;
      return c;
    }
  }
  return null;
};

/** Same source and details: adjacent text carrying equal citations is one citation. */
export const sameCitation = (a: Citation | null, b: Citation | null) =>
  a !== null && b !== null && a.sourceId === b.sourceId && a.page === b.page && a.timestamp === b.timestamp && a.note === b.note;

/**
 * Citation marks in a rich-text document, in reading order. Neighbouring text nodes with the same
 * citation (e.g. part bold) count once.
 */
export function textCitationRuns(doc: unknown): Citation[] {
  const out: Citation[] = [];
  const walk = (node: unknown) => {
    if (!isObject(node) || !Array.isArray(node.content)) return;
    let prev: Citation | null = null;
    for (const child of node.content) {
      if (isObject(child) && child.type === 'text') {
        const c = citationOf(child);
        if (c && !sameCitation(prev, c)) out.push(c);
        prev = c;
      } else {
        prev = null;
        walk(child);
      }
    }
  };
  walk(doc);
  return out;
}

/** Key of a citable spot, used to number markers: a field, a cell, or a rich-text field's marks. */
export function citeKey(at: CitePath): string {
  return at.rowPath ? `c:${at.field}|${at.rowPath}|${at.column ?? ''}` : `f:${at.field}`;
}
export const textCiteKey = (field: string) => `t:${field}`;

/**
 * Marker numbers for a card, in reading order (groups, fields, then table rows and their cells,
 * sub-tables under their row, then text citations): the first number used at each spot.
 */
export function citationNumbers(type: CardType, data: CardData): Map<string, number> {
  const out = new Map<string, number>();
  let next = 1;
  const take = (key: string, count: number) => {
    if (count > 0 && !out.has(key)) out.set(key, next);
    next += count;
  };
  const rows = (field: string, cols: ColumnDef[], fv: unknown, prefix: string) => {
    if (!isFieldValue(fv) || !Array.isArray(fv.v)) return;
    for (const r of fv.v) {
      if (!isObject(r) || typeof r._id !== 'string') continue;
      const rowPath = `${prefix}${r._id}`;
      for (const col of cols) {
        const cell = r[col.key];
        if (col.kind !== 'rows' && isFieldValue(cell)) take(citeKey({ field, rowPath, column: col.key }), cell.cites?.length ?? 0);
      }
      for (const col of cols) {
        if (col.kind === 'rows' && isRowsConfig(col.config)) rows(field, col.config.columns, r[col.key], `${rowPath}/${col.key}:`);
      }
    }
  };
  for (const g of type.groups) {
    for (const f of g.fields) {
      if (f.hidden) continue;
      const fv = data[f.key];
      if (isFieldValue(fv)) {
        take(citeKey({ field: f.key }), fv.cites?.length ?? 0);
        if (f.kind === 'rows' && isRowsConfig(f.config)) rows(f.key, f.config.columns, fv, '');
      }
      if (f.kind === 'rich_text') {
        // Always set, so the first citation added to the text is numbered in place.
        out.set(textCiteKey(f.key), next);
        next += isFieldValue(fv) ? textCitationRuns(fv.v).length : 0;
      }
    }
  }
  return out;
}

/** Every citation in a card's data: field and cell `cites`, and citation marks in rich text. */
export function collectCitations(type: CardType, data: CardData): CitationEntry[] {
  const out: CitationEntry[] = [];
  const walk = (cols: ColumnDef[], values: Record<string, unknown>, prefix: string, rowKey: string | null) => {
    for (const col of cols) {
      const fv = values[col.key];
      if (!isFieldValue(fv)) continue;
      const path = prefix ? `${prefix}.${col.key}` : col.key;
      for (const c of fv.cites ?? []) if (typeof c?.sourceId === 'string') out.push({ path, rowKey, sourceId: c.sourceId, location: 'field' });
      if (col.kind === 'rich_text') {
        for (const c of textCitationRuns(fv.v)) out.push({ path, rowKey, sourceId: c.sourceId, location: 'text' });
      } else if (col.kind === 'rows' && isRowsConfig(col.config) && Array.isArray(fv.v)) {
        for (const r of fv.v) {
          if (!isObject(r) || typeof r._id !== 'string') continue;
          const seg = `${col.key}:${r._id}`;
          walk(col.config.columns, r, path, rowKey ? `${rowKey}/${seg}` : seg);
        }
      }
    }
  };
  walk(type.groups.flatMap((g) => g.fields), data, '', null);
  return out;
}
