import { isValidFuzzy } from '../domain/fuzzy-date';
import type { IdGen } from '../ids';
import {
  isNumberConfig, isRowsConfig, type CardType, type ChoiceConfig, type ColumnDef, type FieldDef,
  type FieldValue, type FuzzyDate, type ReferenceConfig, type Row, type TextConfig,
} from '../domain/types';

export class FieldValueError extends Error {
  constructor(public readonly fieldKey: string, message: string) {
    super(`${fieldKey}: ${message}`);
    this.name = 'FieldValueError';
  }
}

export function findField(type: CardType, key: string): FieldDef | undefined {
  for (const g of type.groups) {
    const f = g.fields.find((x) => x.key === key);
    if (f) return f;
  }
  return undefined;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isFiniteNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function keep(value: FieldValue, v: unknown): FieldValue {
  return { ...value, v };
}

function normalizeStringOrList(def: ColumnDef, value: FieldValue, multi: boolean, trim: boolean): FieldValue | undefined {
  const fail = () => {
    throw new FieldValueError(def.key, multi ? 'expected a list of strings' : 'expected a string');
  };
  if (multi) {
    if (!Array.isArray(value.v)) return fail();
    const list: string[] = [];
    for (const s of value.v) {
      if (typeof s !== 'string') return fail();
      const t = trim ? s.trim() : s;
      if (t && !list.includes(t)) list.push(t);
    }
    return list.length ? keep(value, list) : undefined;
  }
  if (typeof value.v !== 'string') return fail();
  const t = trim ? value.v.trim() : value.v;
  return t ? keep(value, t) : undefined;
}

function hasContent(node: unknown): boolean {
  if (!isObject(node)) return false;
  if (node.type === 'text') return typeof node.text === 'string' && node.text.trim().length > 0;
  if (node.type !== 'doc' && node.type !== 'paragraph') return true; // tables, mentions, rules…
  return Array.isArray(node.content) && node.content.some(hasContent);
}

function normalizeRows(def: ColumnDef, value: FieldValue, ids: IdGen): FieldValue | undefined {
  if (!isRowsConfig(def.config)) throw new FieldValueError(def.key, 'rows field without columns');
  if (!Array.isArray(value.v)) throw new FieldValueError(def.key, 'expected a list of rows');
  const columns = def.config.columns;
  const out: Row[] = [];
  for (const raw of value.v) {
    if (!isObject(raw)) throw new FieldValueError(def.key, 'each row must be an object');
    const row: Row = { _id: typeof raw._id === 'string' && raw._id ? raw._id : ids() };
    let cells = 0;
    for (const [k, cell] of Object.entries(raw)) {
      if (k === '_id') continue;
      const col = columns.find((c) => c.key === k);
      if (!isObject(cell) || !('v' in cell)) continue;
      // Unknown columns (e.g. from a removed custom column) are preserved as-is.
      const normalized = col ? normalizeValue(col, cell as FieldValue, ids) : (cell as FieldValue);
      if (normalized !== undefined) {
        row[k] = normalized;
        cells++;
      }
    }
    if (cells > 0) out.push(row);
  }
  return out.length ? keep(value, out) : undefined;
}

/**
 * Cleans a value for storage: trims text, drops empties (returns undefined, or `{ v: null, cites }`
 * when the value is cited), assigns row ids,
 * and throws FieldValueError for values of the wrong shape. Computed fields are never stored.
 */
export function normalizeValue(def: ColumnDef, value: FieldValue | undefined, ids: IdGen): FieldValue | undefined {
  if (value === undefined || def.kind === 'computed') return undefined;
  const cites = Array.isArray(value.cites) ? value.cites.filter((c) => isObject(c) && typeof c.sourceId === 'string' && c.sourceId) : [];
  const core = value.v === undefined || value.v === null ? undefined : normalizeCore(def, value, ids);
  // An empty value keeps its citations (they record where the absence was checked).
  if (core === undefined) return cites.length ? { v: null, cites } : undefined;
  const out: FieldValue = { ...core };
  delete out.cites;
  return cites.length ? { ...out, cites } : out;
}

function normalizeCore(def: ColumnDef, value: FieldValue, ids: IdGen): FieldValue | undefined {
  const cfg = def.config;
  switch (def.kind) {
    case 'computed':
      return undefined;
    case 'text':
      return normalizeStringOrList(def, value, Boolean((cfg as TextConfig).multi), true);
    case 'choice':
      return normalizeStringOrList(def, value, Boolean((cfg as ChoiceConfig).multi), true);
    case 'reference':
      return normalizeStringOrList(def, value, Boolean((cfg as ReferenceConfig).multi), true);
    case 'rich_text':
      if (!isObject(value.v) || value.v.type !== 'doc') throw new FieldValueError(def.key, 'expected a rich text document');
      return hasContent(value.v) ? value : undefined;
    case 'number': {
      if (!isFiniteNumber(value.v)) throw new FieldValueError(def.key, 'expected a number');
      const min = isNumberConfig(cfg) ? cfg.min : undefined;
      if (min !== undefined && value.v < min) throw new FieldValueError(def.key, `must be at least ${min}`);
      return value;
    }
    case 'range': {
      if (!isObject(value.v)) throw new FieldValueError(def.key, 'expected {min, max}');
      const { min, max } = value.v;
      if ((min !== undefined && !isFiniteNumber(min)) || (max !== undefined && !isFiniteNumber(max)))
        throw new FieldValueError(def.key, 'range bounds must be numbers');
      if (min === undefined && max === undefined) return undefined;
      if (min !== undefined && max !== undefined && min > max) throw new FieldValueError(def.key, 'min is greater than max');
      return keep(value, { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) });
    }
    case 'date':
      if (!isObject(value.v) || !isValidFuzzy(value.v as FuzzyDate)) throw new FieldValueError(def.key, 'invalid date');
      return value;
    case 'rows':
      return normalizeRows(def, value, ids);
  }
}
