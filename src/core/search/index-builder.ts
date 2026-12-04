import { CALCULATORS } from '../calc/calculators';
import { fuzzyBounds } from '../domain/fuzzy-date';
import {
  isComputedConfig, isRowsConfig, type Card, type CardType, type ColumnDef, type FieldValue, type FuzzyDate, type Row,
} from '../domain/types';

export type IndexRow = {
  path: string;
  rowKey: string | null;
  num: number | null;
  key: string | null;
  dStart: number | null;
  dEnd: number | null;
};
export type FtsRow = { name: string; designations: string; body: string };
export type TargetInfo = { type: CardType; card: Card };

/** Fields whose text goes to the "designations" column rather than the body. */
const DESIGNATION_FIELDS = new Set(['alt_names', 'nickname']);

const row = (path: string, rowKey: string | null, v: Partial<IndexRow>): IndexRow => ({
  path, rowKey, num: null, key: null, dStart: null, dEnd: null, ...v,
});

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Plain text of a TipTap document; mentions show the linked card's current name. */
export function richTextToPlain(doc: unknown, nameOf: (id: string) => string | undefined): string {
  const blocks: string[] = [];
  const inline = (node: unknown): string => {
    if (!isObject(node)) return '';
    if (node.type === 'text') return typeof node.text === 'string' ? node.text : '';
    if (node.type === 'mention') {
      const attrs = isObject(node.attrs) ? node.attrs : {};
      const id = typeof attrs.id === 'string' ? attrs.id : '';
      return nameOf(id) ?? (typeof attrs.label === 'string' ? attrs.label : '');
    }
    return Array.isArray(node.content) ? node.content.map(inline).join('') : '';
  };
  const block = (node: unknown) => {
    if (!isObject(node) || !Array.isArray(node.content)) return;
    const hasBlocks = node.content.some((c) => isObject(c) && c.type !== 'text' && c.type !== 'mention' && c.type !== 'hardBreak');
    if (hasBlocks) node.content.forEach(block);
    else blocks.push(inline(node));
  };
  block(doc);
  return blocks.filter(Boolean).join('\n');
}

/**
 * Flattens a card into searchable values (see Phase 2 design §5.1) and full-text content (§5.2).
 * Values of linked cards' top-level number, choice and date fields are copied under
 * "<reference path>><field key>", one hop deep.
 */
export function buildIndexRows(
  type: CardType,
  card: Card,
  resolve: (id: string) => TargetInfo | undefined,
): { index: IndexRow[]; fts: FtsRow } {
  const index: IndexRow[] = [];
  const designations: string[] = [];
  const body: string[] = [];
  const nameOf = (id: string) => resolve(id)?.card.name;

  const scalar = (col: ColumnDef, fv: FieldValue, path: string, rowKey: string | null) => {
    switch (col.kind) {
      case 'number':
        if (typeof fv.v === 'number') index.push(row(path, rowKey, { num: fv.v }));
        break;
      case 'range': {
        const r = isObject(fv.v) ? fv.v : {};
        for (const b of [r.min, r.max]) if (typeof b === 'number') index.push(row(path, rowKey, { num: b }));
        break;
      }
      case 'date': {
        if (!isObject(fv.v)) break; // a cleared date kept for its citations
        const { start, end } = fuzzyBounds(fv.v as FuzzyDate);
        index.push(row(path, rowKey, { dStart: start, dEnd: end }));
        break;
      }
      case 'choice':
        for (const k of Array.isArray(fv.v) ? fv.v : [fv.v]) if (typeof k === 'string') index.push(row(path, rowKey, { key: k }));
        break;
      default:
        break;
    }
  };

  const walk = (cols: ColumnDef[], values: Record<string, FieldValue | string | undefined>, prefix: string, rowKey: string | null, current?: Row) => {
    for (const col of cols) {
      const path = prefix ? `${prefix}.${col.key}` : col.key;
      if (col.kind === 'computed' && isComputedConfig(col.config)) {
        const v = CALCULATORS[col.config.calculator](current ? { data: card.data, row: current } : { data: card.data }, col.config.inputs);
        if (v !== null) index.push(row(path, rowKey, { num: v }));
        continue;
      }
      const fv = values[col.key];
      if (fv === undefined || typeof fv === 'string') continue;
      switch (col.kind) {
        case 'text': {
          const parts = (Array.isArray(fv.v) ? fv.v : [fv.v]).filter((s): s is string => typeof s === 'string');
          (DESIGNATION_FIELDS.has(path) ? designations : body).push(...parts);
          break;
        }
        case 'rich_text':
          body.push(richTextToPlain(fv.v, nameOf));
          break;
        case 'reference':
          for (const id of Array.isArray(fv.v) ? fv.v : [fv.v]) {
            if (typeof id !== 'string') continue;
            index.push(row(path, rowKey, { key: id }));
            const target = resolve(id);
            if (!target) continue;
            body.push(target.card.name);
            for (const tf of target.type.groups.flatMap((g) => g.fields)) {
              const tPath = `${path}>${tf.key}`;
              if (tf.kind === 'computed' && isComputedConfig(tf.config)) {
                const v = CALCULATORS[tf.config.calculator]({ data: target.card.data }, tf.config.inputs);
                if (v !== null) index.push(row(tPath, rowKey, { num: v }));
              } else if (tf.kind === 'number' || tf.kind === 'choice' || tf.kind === 'date' || tf.kind === 'range') {
                const tv = target.card.data[tf.key];
                if (tv) scalar(tf, tv, tPath, rowKey);
              }
            }
          }
          break;
        case 'rows':
          if (isRowsConfig(col.config) && Array.isArray(fv.v)) {
            for (const r of fv.v as Row[]) walk(col.config.columns, r, path, `${path}:${r._id}`, r);
          }
          break;
        default:
          scalar(col, fv, path, rowKey);
      }
    }
  };

  walk(type.groups.flatMap((g) => g.fields), card.data, '', null);
  return { index, fts: { name: card.name, designations: designations.join('\n'), body: body.filter(Boolean).join('\n') } };
}
