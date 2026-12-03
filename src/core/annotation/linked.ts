import { formatFuzzy, isValidFuzzy } from '../domain/fuzzy-date';
import {
  isComputedConfig, isNumberConfig, isRowsConfig, type CardData, type CardType, type ChoiceConfig, type ColumnDef,
  type FieldValue, type FuzzyDate, type Row, type UnitSystem,
} from '../domain/types';
import { computeCardValues, computeRowValue } from '../fields/compute';
import { formatQuantity } from '../units/format';
import { unitLabel } from '../units/units';
import type { AnnotationColor, AnnotationShape, LabelSize, LabelText } from './shapes';

/** A value a label can show: a field (`path`), or a table cell (`path` + `rowKey` like `armor:r1`). */
export type LinkTarget = { path: string; rowKey?: string; label: string };
export type ResolvedLabel = { text: string; broken: boolean };
export type LabelContext = {
  unitSystem: UnitSystem;
  choiceLabel(list: string, key: string): string;
  cardName(id: string): string;
};

export const BROKEN_TOOLTIP = 'This value no longer exists on the card';
const GONE: ResolvedLabel = { text: '—', broken: true };
const VALUE_KINDS = new Set(['number', 'range', 'text', 'choice', 'reference', 'date', 'computed']);

const isFieldValue = (x: unknown): x is FieldValue => typeof x === 'object' && x !== null && 'v' in x;
const choiceList = (type: CardType, col: ColumnDef) => {
  const cfg = col.config as ChoiceConfig;
  return cfg.listByType === 'roles' ? `roles_${type.key}` : (cfg.list ?? '');
};

/** A value formatted as the card view shows it, or null when there is none. */
function formatValue(type: CardType, col: ColumnDef, fv: FieldValue | undefined, ctx: LabelContext): string | null {
  if (!fv || fv.v === null || fv.v === undefined) return null;
  const v = fv.v;
  const list = (x: unknown): string[] => (Array.isArray(x) ? x : [x]).filter((s): s is string => typeof s === 'string');
  switch (col.kind) {
    case 'number': {
      if (typeof v !== 'number' || !isNumberConfig(col.config)) return null;
      return `${fv.approx ? '~' : ''}${formatQuantity(v, col.config.unit[ctx.unitSystem], col.config.precision)}`;
    }
    case 'range': {
      if (!isNumberConfig(col.config) || typeof v !== 'object') return null;
      const r = v as { min?: number; max?: number };
      if (r.min === undefined && r.max === undefined) return null;
      const unit = col.config.unit[ctx.unitSystem];
      const cfg = col.config;
      const fmt = (x: number | undefined) => (x === undefined ? '…' : formatQuantity(x, unit, cfg.precision).replace(` ${unitLabel(unit)}`, ''));
      return `${fmt(r.min)} – ${fmt(r.max)} ${unitLabel(unit)}`.trim();
    }
    case 'text':
      return list(v).join(', ') || null;
    case 'choice':
      return list(v).map((k) => ctx.choiceLabel(choiceList(type, col), k)).join(', ') || null;
    case 'reference':
      return list(v).map((id) => ctx.cardName(id)).join(', ') || null;
    case 'date':
      return typeof v === 'object' && isValidFuzzy(v as FuzzyDate) ? formatFuzzy(v as FuzzyDate) : null;
    default:
      return null;
  }
}

function formatComputed(col: ColumnDef, value: number | null | undefined, ctx: LabelContext): string | null {
  if (value === null || value === undefined || !isComputedConfig(col.config)) return null;
  return formatQuantity(value, col.config.unit[ctx.unitSystem], col.config.precision);
}

/** A row's name: its first choice or text cell with a value, else "Row N". */
function rowName(type: CardType, cols: ColumnDef[], row: Row, index: number, ctx: LabelContext): string {
  for (const c of cols) {
    if (c.kind !== 'choice' && c.kind !== 'text') continue;
    const cell = row[c.key];
    const text = isFieldValue(cell) ? formatValue(type, c, cell, ctx) : null;
    if (text) return text;
  }
  return `Row ${index + 1}`;
}

/** Everything a linked label can point at: scalar and computed fields, and every cell of every table row. */
export function linkTargets(type: CardType, data: CardData, ctx: LabelContext): LinkTarget[] {
  const out: LinkTarget[] = [];
  const walk = (cols: ColumnDef[], values: Record<string, unknown>, path: string, label: string, rowKey: string | undefined) => {
    for (const col of cols) {
      const p = path ? `${path}.${col.key}` : col.key;
      const l = label ? `${label} › ${col.label}` : col.label;
      if (col.kind === 'rows' && isRowsConfig(col.config)) {
        const fv = values[col.key];
        const rows = isFieldValue(fv) && Array.isArray(fv.v) ? (fv.v as Row[]) : [];
        const sub = col.config.columns;
        rows.forEach((r, i) => {
          const seg = `${col.key}:${r._id}`;
          walk(sub, r, p, `${l} › ${rowName(type, sub, r, i, ctx)}`, rowKey ? `${rowKey}/${seg}` : seg);
        });
      } else if (VALUE_KINDS.has(col.kind)) {
        out.push(rowKey ? { path: p, rowKey, label: l } : { path: p, label: l });
      }
    }
  };
  walk(type.groups.flatMap((g) => g.fields), data, '', '', undefined);
  return out;
}

/**
 * The text a label shows now, read from the card as it is (never cached). A field, row or value
 * that no longer exists gives "—", marked broken.
 */
export function resolveLabel(type: CardType, data: CardData, text: LabelText, ctx: LabelContext): ResolvedLabel {
  if (text.kind === 'free') return { text: text.text, broken: false };
  const segs = text.path.split('.');
  const rowSegs = text.rowKey ? text.rowKey.split('/') : [];
  let cols: ColumnDef[] = type.groups.flatMap((g) => g.fields);
  let values: Record<string, unknown> = data;
  let row: Row | undefined;
  for (let i = 0; i < segs.length; i++) {
    const col = cols.find((c) => c.key === segs[i]);
    if (!col) return GONE;
    const last = i === segs.length - 1;
    if (!last) {
      if (col.kind !== 'rows' || !isRowsConfig(col.config)) return GONE;
      const [key, id] = (rowSegs.shift() ?? '').split(':');
      const fv = values[col.key];
      const found = key === col.key && isFieldValue(fv) && Array.isArray(fv.v) ? (fv.v as Row[]).find((r) => r._id === id) : undefined;
      if (!found) return GONE;
      row = found;
      values = found;
      cols = col.config.columns;
      continue;
    }
    if (rowSegs.length) return GONE;
    let shown: string | null;
    if (col.kind === 'computed') {
      shown = formatComputed(col, row ? computeRowValue(col, row, data) : computeCardValues(type, data)[col.key], ctx);
    } else {
      const fv = values[col.key];
      shown = formatValue(type, col, isFieldValue(fv) ? fv : undefined, ctx);
    }
    return shown === null ? GONE : { text: `${text.prefix ?? ''}${shown}`, broken: false };
  }
  return GONE;
}

// ---- Static SVG (export and thumbnail overlay) ---------------------------------------------------

/** The app palette (styles.css) as literal colours, for drawings that leave the app. */
export const ANNOTATION_COLORS: Record<AnnotationColor, string> = {
  gunmetal: '#1d2321', alert: '#9c2f22', olive: '#4a5a26', signal: '#e6b40c', white: '#ffffff',
};
const LABEL_PX: Record<LabelSize, number> = { small: 14, medium: 20, large: 28 };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const n = (x: number) => String(Math.round(x * 100) / 100);

/** Text sizes grow with the image so labels stay readable on large photos. */
export const labelScale = (w: number, h: number) => Math.max(1, Math.max(w, h) / 1000);

function textEl(x: number, y: number, content: ResolvedLabel, color: AnnotationColor, px: number): string {
  const fill = content.broken ? ANNOTATION_COLORS.alert : ANNOTATION_COLORS[color];
  const halo = color === 'white' || color === 'signal' ? ANNOTATION_COLORS.gunmetal : ANNOTATION_COLORS.white;
  const title = content.broken ? `<title>${BROKEN_TOOLTIP}</title>` : '';
  return `<text${content.broken ? ' class="broken"' : ''} x=""${n(x)}" y="${n(y)}" fill="${fill}" font-size="${n(px)}" font-family="Segoe UI, sans-serif" font-weight="600" `
    + `stroke="${halo}" stroke-width="${n(px / 6)}" paint-order="stroke" stroke-linejoin="round">${esc(content.text)}${title}</text>`;
}

/** One shape as SVG markup in image pixels; `k` is `labelScale` of the image. */
export function shapeSvg(s: AnnotationShape, resolved: Map<string, ResolvedLabel>, k: number): string {
  const label = (t: LabelText): ResolvedLabel => (t.kind === 'free' ? { text: t.text, broken: false } : (resolved.get(s.id) ?? GONE));
  const c = ANNOTATION_COLORS[s.color];
  switch (s.type) {
    case 'label':
      return textEl(s.x, s.y, label(s.text), s.color, LABEL_PX[s.size] * k);
    case 'arrow': {
      const ang = Math.atan2(s.to.y - s.from.y, s.to.x - s.from.x);
      const head = Math.max(10, s.width * 4);
      const p = (a: number) => `${n(s.to.x - head * Math.cos(ang + a))},${n(s.to.y - head * Math.sin(ang + a))}`;
      return `<line x1="${n(s.from.x)}" y1="${n(s.from.y)}" x2="${n(s.to.x)}" y2="${n(s.to.y)}" stroke="${c}" stroke-width="${s.width}" stroke-linecap="round"/>`
        + `<polygon points="${n(s.to.x)},${n(s.to.y)} ${p(0.45)} ${p(-0.45)}" fill="${c}"/>`;
    }
    case 'zone': {
      const style = `fill="${c}" fill-opacity="0.15" stroke="${c}" stroke-width="2"`;
      let shape = '';
      let at = { x: 0, y: 0 };
      if (s.rect) {
        shape = `<rect x="${n(s.rect.x)}" y="${n(s.rect.y)}" width="${n(s.rect.w)}" height="${n(s.rect.h)}" ${style}/>`;
        at = { x: s.rect.x + 4 * k, y: s.rect.y - 6 * k };
      } else if (s.points?.length) {
        shape = `<polygon points="${s.points.map((p) => `${n(p.x)},${n(p.y)}`).join(' ')}" ${style}/>`;
        at = { x: Math.min(...s.points.map((p) => p.x)), y: Math.min(...s.points.map((p) => p.y)) - 6 * k };
      }
      return shape + (s.label ? textEl(at.x, Math.max(LABEL_PX.medium * k, at.y), label(s.label), s.color, LABEL_PX.medium * k) : '');
    }
    case 'number': {
      const r = 12 * k;
      const ink = s.color === 'white' || s.color === 'signal' ? ANNOTATION_COLORS.gunmetal : ANNOTATION_COLORS.white;
      return `<circle cx="${n(s.x)}" cy="${n(s.y)}" r="${n(r)}" fill="${c}" stroke="${ink}" stroke-width="${n(k * 1.5)}"/>`
        + `<text x="${n(s.x)}" y="${n(s.y)}" fill="${ink}" font-size="${n(r * 1.2)}" font-family="Segoe UI, sans-serif" font-weight="700" `
        + `text-anchor="middle" dominant-baseline="central">${s.n}</text>`;
    }
  }
}

/** The drawing as a standalone SVG in image pixels; linked labels use `resolved` (by shape id). */
export function annotationSvg(shapes: AnnotationShape[], resolved: Map<string, ResolvedLabel>, w: number, h: number): string {
  const k = labelScale(w, h);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${shapes.map((s) => shapeSvg(s, resolved, k)).join('')}</svg>`;
}

/** Every linked label of a drawing resolved against the card as it is now. */
export function resolveShapes(type: CardType, data: CardData, shapes: AnnotationShape[], ctx: LabelContext): Map<string, ResolvedLabel> {
  const out = new Map<string, ResolvedLabel>();
  for (const s of shapes) {
    const t = s.type === 'label' ? s.text : s.type === 'zone' ? s.label : undefined;
    if (t?.kind === 'linked') out.set(s.id, resolveLabel(type, data, t, ctx));
  }
  return out;
}

/** The choice lists and referenced cards a label context needs to name this card's values. */
export function labelNeeds(type: CardType, data: CardData): { lists: string[]; refs: string[] } {
  const lists = new Set<string>();
  const refs = new Set<string>();
  const walk = (cols: ColumnDef[], values: Record<string, unknown>) => {
    for (const col of cols) {
      const fv = values[col.key];
      if (col.kind === 'choice') lists.add(choiceList(type, col));
      else if (col.kind === 'reference' && isFieldValue(fv)) {
        for (const id of Array.isArray(fv.v) ? fv.v : [fv.v]) if (typeof id === 'string') refs.add(id);
      } else if (col.kind === 'rows' && isRowsConfig(col.config) && isFieldValue(fv) && Array.isArray(fv.v)) {
        for (const r of fv.v as Row[]) walk(col.config.columns, r);
      }
    }
  };
  walk(type.groups.flatMap((g) => g.fields), data);
  return { lists: [...lists].sort(), refs: [...refs].sort() };
}
