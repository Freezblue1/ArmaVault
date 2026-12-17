/**
 * Turns 1–4 cards into comparison sections and rows (Phase 6 Round A design §6).
 * All rules come from field configs (`better`, `compare`), so any card type compares.
 */
import {
  isComputedConfig, isNumberConfig, isRowsConfig, type Card, type CardData, type CardType, type ColumnDef, type FieldGroup,
  type Row, type RowsCompare,
} from '../domain/types';
import { computeCardValues, computeRowValue } from '../fields/compute';
import { choiceList, formatComputedValue, formatFieldValue, isFieldValue, type FormatContext } from '../fields/format-value';
import { formatQuantity } from '../units/format';
import { displayUnit } from '../units/prefs';
import { COMMON_SECTIONS } from '../builtin/common';

export type CompareCell = { text: string | null; detail?: string; best?: true; linkId?: string };
export type CompareRow = { key: string; label: string; cells: CompareCell[] };
export type CompareSection = { key: string; label: string; rows: CompareRow[] };
export type ComparisonModel = { sections: CompareSection[] };
export type CompareInput = {
  /** 1–4 cards, in column order. */
  cards: Card[];
  /** Card types by key, including the types of related cards. */
  types: Record<string, CardType>;
  /** Targets of followed references (e.g. main guns), by card id. */
  related: Record<string, Card>;
  ctx: FormatContext;
};

type Better = 'higher' | 'lower' | undefined;
/** One column's view of a field: the card (if any) and its type. */
type Col = { card: Card | undefined; type: CardType | undefined };
/** A cell before winners are marked: the number used for comparing, if any. */
type Draft = CompareCell & { num?: number };

const EMPTY: Draft = { text: null };
const SUMMARY_MAX = 3;

const betterOf = (col: ColumnDef): Better =>
  (isNumberConfig(col.config) || isComputedConfig(col.config)) ? col.config.better : undefined;

const rowsOf = (data: Record<string, unknown>, key: string): Row[] => {
  const fv = data[key];
  return isFieldValue(fv) && Array.isArray(fv.v) ? (fv.v as Row[]) : [];
};

const numOf = (x: unknown): number | undefined => {
  const v = isFieldValue(x) ? x.v : undefined;
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
};

/** Marks the best cells: needs at least two numbers; ties within 1e-9 (relative) all win. */
function finish(cells: Draft[], better: Better): CompareCell[] {
  const nums = cells.map((c) => c.num).filter((n): n is number => n !== undefined);
  const top = better && nums.length >= 2 ? (better === 'higher' ? Math.max(...nums) : Math.min(...nums)) : undefined;
  return cells.map(({ num, ...cell }) => {
    if (top !== undefined && num !== undefined && Math.abs(num - top) <= 1e-9 * Math.max(1, Math.abs(top))) return { ...cell, best: true };
    return cell;
  });
}

/** A cell for a plain (non-rows) field. */
function valueCell(type: CardType, f: ColumnDef, data: CardData, ctx: FormatContext): Draft {
  if (f.kind === 'computed') {
    const value = computeCardValues(type, data)[f.key];
    const text = formatComputedValue(f, value, ctx);
    return text === null ? EMPTY : { text, num: value ?? undefined };
  }
  const fv = data[f.key];
  const text = formatFieldValue(type, f, isFieldValue(fv) ? fv : undefined, ctx);
  if (text === null) return EMPTY;
  const cell: Draft = { text };
  if (f.kind === 'number') {
    const n = numOf(fv);
    if (n !== undefined) cell.num = n;
  }
  if (f.kind === 'reference' && isFieldValue(fv) && typeof fv.v === 'string') cell.linkId = fv.v;
  return cell;
}

/** A row cell's text: number, computed, choice, text or reference, formatted as on the card. */
function cellText(type: CardType, col: ColumnDef, row: Row, data: CardData, ctx: FormatContext): { text: string | null; num?: number } {
  if (col.kind === 'computed') {
    const value = computeRowValue(col, row, data);
    const text = formatComputedValue(col, value, ctx);
    return text === null ? { text } : { text, num: value ?? undefined };
  }
  const cell = row[col.key];
  const text = formatFieldValue(type, col, isFieldValue(cell) ? cell : undefined, ctx);
  const num = col.kind === 'number' ? numOf(cell) : undefined;
  return num === undefined ? { text } : { text, num };
}

/** "2 × MG 131, 1 × MG 151/20 +2 more": each row's first named cell, with its count. */
function summaryCell(type: CardType, f: ColumnDef, data: CardData, ctx: FormatContext): Draft {
  if (!isRowsConfig(f.config)) return EMPTY;
  const cols = f.config.columns;
  const named = cols.filter((c) => c.kind === 'reference' || c.kind === 'choice' || c.kind === 'text');
  const countCol = cols.find((c) => c.key === 'count' && c.kind === 'number');
  const parts: string[] = [];
  for (const row of rowsOf(data, f.key)) {
    const name = named.map((c) => cellText(type, c, row, data, ctx).text).find((t) => t);
    if (!name) continue;
    const count = countCol ? numOf(row[countCol.key]) : undefined;
    parts.push(count !== undefined ? `${count} × ${name}` : name);
  }
  if (!parts.length) return EMPTY;
  const shown = parts.slice(0, SUMMARY_MAX).join(', ');
  return { text: parts.length > SUMMARY_MAX ? `${shown} +${parts.length - SUMMARY_MAX} more` : shown };
}

/** One row per value of the match column, e.g. armor zones. */
function matchedRows(f: ColumnDef, rule: Extract<RowsCompare, { match: string }>, cols: Col[], ctx: FormatContext, prefix: string): CompareRow[] {
  if (!isRowsConfig(f.config)) return [];
  const columns = f.config.columns;
  const matchCol = columns.find((c) => c.key === rule.match);
  const valueCol = columns.find((c) => c.key === rule.value);
  if (!matchCol || !valueCol) return [];
  const details = (rule.detail ?? []).map((k) => columns.find((c) => c.key === k)).filter((c): c is ColumnDef => Boolean(c));
  const order: string[] = [];
  const labels = new Map<string, string>();
  const perCard = cols.map(({ card, type }) => {
    const found = new Map<string, Row>();
    if (!card || !type) return { found, type, card };
    for (const row of rowsOf(card.data, f.key)) {
      const key = (row[rule.match] as { v?: unknown } | undefined)?.v;
      if (typeof key !== 'string' || found.has(key)) continue;
      found.set(key, row);
      if (!labels.has(key)) {
        order.push(key);
        labels.set(key, ctx.choiceLabel(choiceList(type, matchCol), key));
      }
    }
    return { found, type, card };
  });
  return order.map((key) => ({
    key: `${prefix}${f.key}.${key}`,
    label: labels.get(key) ?? key,
    cells: finish(perCard.map(({ found, type, card }) => {
      const row = found.get(key);
      if (!row || !type || !card) return EMPTY;
      const { text, num } = cellText(type, valueCol, row, card.data, ctx);
      const detail = details.map((c) => cellText(type, c, row, card.data, ctx).text).filter((t): t is string => Boolean(t)).join(' · ');
      const cell: Draft = { text };
      if (num !== undefined) cell.num = num;
      if (detail) cell.detail = detail;
      return text === null && !detail ? EMPTY : cell;
    }), betterOf(valueCol)),
  }));
}

/** Best nested value per key, e.g. the strongest round at each distance and plate angle. */
function bestRows(f: ColumnDef, rule: Extract<RowsCompare, { best: unknown }>['best'], cols: Col[], ctx: FormatContext, prefix: string): CompareRow[] {
  if (!isRowsConfig(f.config)) return [];
  const nestedField = f.config.columns.find((c) => c.key === rule.rows);
  if (!nestedField || !isRowsConfig(nestedField.config)) return [];
  const nested = nestedField.config.columns;
  const [byKey, angleKey] = rule.by;
  const distCol = nested.find((c) => c.key === byKey);
  const valueCol = nested.find((c) => c.key === rule.value);
  const labelCol = f.config.columns.find((c) => c.key === rule.label);
  if (!distCol || !valueCol || !isNumberConfig(distCol.config)) return [];
  const better = betterOf(valueCol) ?? 'higher';
  const keys = new Map<string, { dist: number; angle: number | undefined }>();
  const perCard = cols.map(({ card, type }) => {
    const bestByKey = new Map<string, { value: number; row: Row; inner: Row }>();
    if (!card || !type) return { bestByKey, type, card };
    for (const row of rowsOf(card.data, f.key)) {
      for (const inner of rowsOf(row, rule.rows)) {
        const dist = numOf(inner[distCol.key]);
        const value = numOf(inner[valueCol.key]);
        if (dist === undefined || value === undefined) continue;
        const angle = angleKey ? numOf(inner[angleKey]) : undefined;
        const key = `${Math.round(dist * 100)}${angle !== undefined ? `/${Math.round(angle * 100)}` : ''}`;
        if (!keys.has(key)) keys.set(key, { dist, angle });
        const prev = bestByKey.get(key);
        if (!prev || (better === 'higher' ? value > prev.value : value < prev.value)) bestByKey.set(key, { value, row, inner });
      }
    }
    return { bestByKey, type, card };
  });
  const distUnit = displayUnit(distCol.config, ctx.units);
  return [...keys.entries()]
    .sort(([, a], [, b]) => a.dist - b.dist || (a.angle ?? -Infinity) - (b.angle ?? -Infinity))
    .map(([key, { dist, angle }]) => ({
      key: `${prefix}${f.key}@${key}`,
      label: `${valueCol.label} at ${formatQuantity(dist, distUnit)}${angle !== undefined ? `, ${Number(angle.toFixed(2))}°` : ''}`,
      cells: finish(perCard.map(({ bestByKey, type, card }) => {
        const hit = bestByKey.get(key);
        if (!hit || !type || !card) return EMPTY;
        const value = cellText(type, valueCol, hit.inner, card.data, ctx).text;
        const name = labelCol ? cellText(type, labelCol, hit.row, card.data, ctx).text : null;
        return { text: name ? `${value} · ${name}` : value, num: hit.value };
      }), better),
    }));
}

/** All rows one field contributes (none for rich text and followed references). */
function fieldRows(f: ColumnDef, cols: Col[], ctx: FormatContext, prefix: string): CompareRow[] {
  if (f.kind === 'rich_text') return [];
  if (f.kind === 'rows' && isRowsConfig(f.config)) {
    const rule = f.config.compare;
    if (rule && 'follow' in rule) return [];
    if (rule && 'match' in rule) return matchedRows(f, rule, cols, ctx, prefix);
    if (rule && 'best' in rule) return bestRows(f, rule.best, cols, ctx, prefix);
    return [{
      key: `${prefix}${f.key}`, label: f.label,
      cells: finish(cols.map(({ card, type }) => (card && type ? summaryCell(type, f, card.data, ctx) : EMPTY)), undefined),
    }];
  }
  return [{
    key: `${prefix}${f.key}`, label: f.label,
    cells: finish(cols.map(({ card, type }) => (card && type ? valueCell(type, f, card.data, ctx) : EMPTY)), betterOf(f)),
  }];
}

/** A section's identity: copies of a section line up with the section they were copied from. */
const rootOf = (g: FieldGroup): string => g.copiedFrom ?? g.key;

/**
 * Sections across the given types, in first-seen order, one per root (label of the first seen).
 * A field key appears once, in the first section that holds it: the same fact lines up in one row
 * even when two types keep it in different sections (Tank template design §9).
 */
function unionGroups(types: (CardType | undefined)[], skip: Set<string> = new Set()): FieldGroup[] {
  const seen = new Map<string, FieldGroup>();
  const home = new Map<string, FieldGroup>();
  for (const t of types) {
    for (const g of t?.groups ?? []) {
      const root = rootOf(g);
      if (skip.has(root)) continue;
      let known = seen.get(root);
      if (!known) seen.set(root, (known = { ...g, key: root, fields: [] }));
      for (const f of g.fields) {
        const at = home.get(f.key);
        if (!at) {
          known.fields.push(f);
          home.set(f.key, known);
          continue;
        }
        const i = at.fields.findIndex((x) => x.key === f.key);
        if (at.fields[i]!.hidden && !f.hidden) at.fields[i] = f;
      }
    }
  }
  return [...seen.values()];
}

/** Whether a type shows a field (not hidden), in any of its sections. */
const shows = (type: CardType | undefined, key: string): boolean =>
  !!type?.groups.some((g) => g.fields.some((x) => x.key === key && !x.hidden));

const colsFor = (cards: (Card | undefined)[], types: Record<string, CardType>): Col[] =>
  cards.map((card) => ({ card, type: card ? types[card.typeKey] : undefined }));

/** Columns for one field: a column whose type lacks (or hides) the field shows a dash. */
const colsForField = (f: ColumnDef, cols: Col[]): Col[] =>
  cols.map((c) => (c.card && shows(c.type, f.key) ? c : { card: undefined, type: undefined }));

export function buildComparison(input: CompareInput): ComparisonModel {
  const { cards, types, related, ctx } = input;
  const cardTypes = cards.map((c) => types[c.typeKey]);
  // A followed card (the main gun) shows only its own sections, never the shared ones.
  const parentGroups = new Set<string>([...COMMON_SECTIONS, ...cardTypes.flatMap((t) => t?.groups.map(rootOf) ?? [])]);
  const sections: CompareSection[] = [];

  for (const group of unionGroups(cardTypes)) {
    const cols = colsFor(cards, types);
    const fields = group.fields.filter((f) => !f.hidden);
    sections.push({ key: group.key, label: group.label, rows: fields.flatMap((f) => fieldRows(f, colsForField(f, cols), ctx, '')) });

    for (const f of fields) {
      if (f.kind !== 'rows' || !isRowsConfig(f.config) || !f.config.compare || !('follow' in f.config.compare)) continue;
      const refKey = f.config.compare.follow;
      const targets = colsForField(f, cols).map(({ card }) => {
        const id = card ? (rowsOf(card.data, f.key)[0]?.[refKey] as { v?: unknown } | undefined)?.v : undefined;
        return typeof id === 'string' ? related[id] : undefined;
      });
      const prefix = `${f.key}>`;
      const refCol = f.config.columns.find((c) => c.key === refKey);
      const rows: CompareRow[] = [{
        key: `${prefix}name`, label: refCol?.label ?? f.label,
        cells: targets.map((t) => (t ? { text: t.name, linkId: t.id } : { text: null })),
      }];
      for (const g of unionGroups(targets.map((t) => (t ? types[t.typeKey] : undefined)), parentGroups)) {
        const tCols = colsFor(targets, types);
        rows.push(...g.fields.filter((x) => !x.hidden).flatMap((x) => fieldRows(x, colsForField(x, tCols), ctx, prefix)));
      }
      sections.push({ key: `${group.key}.${f.key}`, label: f.label, rows });
    }
  }
  return { sections: sections.filter((s) => s.rows.length > 0) };
}

/** Applies the view options: hide rows empty everywhere; keep only rows whose values differ. */
export function filterRows(model: ComparisonModel, opts: { hideEmpty: boolean; differencesOnly: boolean }): ComparisonModel {
  const keep = (r: CompareRow) => {
    const texts = r.cells.map((c) => c.text).filter((t): t is string => t !== null);
    if (opts.hideEmpty && texts.length === 0) return false;
    if (opts.differencesOnly && texts.length === r.cells.length && texts.length >= 2 && texts.every((t) => t === texts[0])) return false;
    return true;
  };
  return {
    sections: model.sections
      .map((s) => ({ ...s, rows: s.rows.filter(keep) }))
      .filter((s) => s.rows.length > 0),
  };
}
