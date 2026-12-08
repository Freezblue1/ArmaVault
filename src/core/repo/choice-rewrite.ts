import type { CardData, CardType, ColumnDef, FieldValue, Row } from '../domain/types';
import { isRowsConfig, storedColumns } from '../domain/types';
import type { Condition, LibraryQuery } from '../search/query-types';

/** New value for one stored choice value, or undefined when it ends up empty. */
function rewriteValue(fv: FieldValue, from: string, to: string | null): { value: FieldValue | undefined; changed: boolean } {
  if (Array.isArray(fv.v)) {
    const keys = fv.v as unknown[];
    if (!keys.includes(from)) return { value: fv, changed: false };
    const next = [...new Set(keys.flatMap((k) => (k === from ? (to === null ? [] : [to]) : [k])))];
    return { value: next.length ? { ...fv, v: next } : undefined, changed: true };
  }
  if (fv.v !== from) return { value: fv, changed: false };
  return { value: to === null ? undefined : { ...fv, v: to }, changed: true };
}

/** Rewrites choice values of `listKey` from one item key to another (null clears) in a set of fields or columns. */
function rewriteIn(
  cols: ColumnDef[], values: Record<string, FieldValue | string | undefined>, listKey: string, from: string, to: string | null,
  listOf: (def: ColumnDef) => string,
): { values: Record<string, FieldValue | string | undefined>; changed: boolean } {
  let out = values;
  let changed = false;
  const set = (key: string, v: FieldValue | undefined) => {
    if (out === values) out = { ...values };
    if (v === undefined) delete out[key];
    else out[key] = v;
    changed = true;
  };
  for (const col of cols) {
    const fv = values[col.key];
    if (fv === undefined || typeof fv === 'string') continue;
    if (col.kind === 'choice' && listOf(col) === listKey) {
      const r = rewriteValue(fv, from, to);
      if (r.changed) set(col.key, r.value);
    } else if (col.kind === 'rows' && isRowsConfig(col.config) && Array.isArray(fv.v)) {
      const columns = storedColumns(col.config);
      let rowsChanged = false;
      const rows = (fv.v as Row[]).map((row) => {
        const r = rewriteIn(columns, row, listKey, from, to, listOf);
        if (!r.changed) return row;
        rowsChanged = true;
        return r.values as Row;
      });
      if (rowsChanged) set(col.key, { ...fv, v: rows });
    }
  }
  return { values: out, changed };
}

/**
 * Rewrites every value of choice list `listKey` that holds item `from`, at the top level and in table
 * rows at any depth. `to = null` clears the item; multi values drop duplicates. Returns a new object.
 */
export function rewriteChoiceValues(
  type: CardType, data: CardData, listKey: string, from: string, to: string | null, listOf: (def: ColumnDef) => string,
): { data: CardData; changed: boolean } {
  const fields = type.groups.flatMap((g) => g.fields);
  const r = rewriteIn(fields, data, listKey, from, to, listOf);
  return { data: r.values as CardData, changed: r.changed };
}

function rewriteConditions(conds: Condition[], paths: Set<string>, from: string, to: string | null): { conds: Condition[]; changed: boolean } {
  let changed = false;
  const out: Condition[] = [];
  for (const c of conds) {
    if (c.kind === 'choice' && c.anyOf.includes(from) && c.paths.some((p) => paths.has(p))) {
      changed = true;
      const anyOf = [...new Set(c.anyOf.flatMap((k) => (k === from ? (to === null ? [] : [to]) : [k])))];
      if (anyOf.length) out.push({ ...c, anyOf });
    } else if (c.kind === 'row') {
      const r = rewriteConditions(c.where, paths, from, to);
      if (r.changed) changed = true;
      out.push(r.changed ? { ...c, where: r.conds } : c);
    } else {
      out.push(c);
    }
  }
  return { conds: out, changed };
}

/**
 * Rewrites saved-filter conditions on any of `listPaths` from item `from` to `to` (null removes it).
 * A choice condition left with no items is dropped; row conditions are searched recursively.
 */
export function rewriteQueryChoice(
  query: LibraryQuery, listPaths: Set<string>, from: string, to: string | null,
): { query: LibraryQuery; changed: boolean } {
  const r = rewriteConditions(query.conditions, listPaths, from, to);
  return { query: r.changed ? { ...query, conditions: r.conds } : query, changed: r.changed };
}
