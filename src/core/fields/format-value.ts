import { formatFuzzy, isValidFuzzy } from '../domain/fuzzy-date';
import {
  isComputedConfig, isNumberConfig, type CardType, type ChoiceConfig, type ColumnDef, type FieldValue, type FuzzyDate,
} from '../domain/types';
import { formatQuantity } from '../units/format';
import { displayUnit, type UnitPrefs } from '../units/prefs';
import { unitLabel } from '../units/units';

/** What formatting needs besides the value: unit preferences and how to name choices and cards. */
export type FormatContext = {
  units: UnitPrefs;
  choiceLabel(list: string, key: string): string;
  cardName(id: string): string;
};

export const isFieldValue = (x: unknown): x is FieldValue => typeof x === 'object' && x !== null && 'v' in x;
export const choiceList = (type: CardType, col: ColumnDef) => {
  const cfg = col.config as ChoiceConfig;
  return cfg.listByType === 'roles' ? `roles_${type.key}` : (cfg.list ?? '');
};

/** A value formatted as the card view shows it, or null when there is none. */
export function formatFieldValue(type: CardType, col: ColumnDef, fv: FieldValue | undefined, ctx: FormatContext): string | null {
  if (!fv || fv.v === null || fv.v === undefined) return null;
  const v = fv.v;
  const list = (x: unknown): string[] => (Array.isArray(x) ? x : [x]).filter((s): s is string => typeof s === 'string');
  switch (col.kind) {
    case 'number': {
      if (typeof v !== 'number' || !isNumberConfig(col.config)) return null;
      return `${fv.approx ? '~' : ''}${formatQuantity(v, displayUnit(col.config, ctx.units), col.config.precision)}`;
    }
    case 'range': {
      if (!isNumberConfig(col.config) || typeof v !== 'object') return null;
      const r = v as { min?: number; max?: number };
      if (r.min === undefined && r.max === undefined) return null;
      const unit = displayUnit(col.config, ctx.units);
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

/** A calculated value formatted as the card view shows it, or null. */
export function formatComputedValue(col: ColumnDef, value: number | null | undefined, ctx: FormatContext): string | null {
  if (value === null || value === undefined || !isComputedConfig(col.config)) return null;
  return formatQuantity(value, displayUnit(col.config, ctx.units), col.config.precision);
}

