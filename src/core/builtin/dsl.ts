import { UNITS } from '../units/units';
import type {
  CalculatorKey, CardCategory, ChoiceConfig, ColumnDef, NumberConfig, ReferenceConfig, UnitSystem,
} from '../domain/types';

export type BuiltinChoiceList = {
  key: string;
  name: string;
  allowQuickAdd: boolean;
  items: { key: string; label: string; color?: string }[];
};
export type BuiltinGroup = { key: string; label: string; fields: ColumnDef[] };
export type BuiltinType = {
  key: string;
  name: string;
  namePlural: string;
  icon: string;
  category: CardCategory;
  /** Group keys, in display order. */
  groups: string[];
};

/** Metric display unit → imperial counterpart (§7.3). */
const IMPERIAL: Record<string, string> = {
  mm: 'in', m: 'ft', km: 'mi', kg: 'lb', t: 'short_ton', hp_metric: 'hp_mech', kW: 'hp_mech',
  kN: 'lbf', km_h: 'mph', kg_cm2: 'psi', m_s: 'ft_min', m2: 'ft2', L: 'gal_us', deg: 'deg',
  hp_t: 'hp_short_ton', kg_m2: 'lb_ft2', rpm: 'rpm', count: 'count',
};

function units(metric: string): Record<UnitSystem, string> {
  const imperial = IMPERIAL[metric];
  if (!UNITS[metric] || !imperial) throw new Error(`No unit mapping for ${metric}`);
  return { metric, imperial };
}

type Opts = { help?: string };

export const text = (key: string, label: string, o: Opts & { placeholder?: string } = {}): ColumnDef => ({
  key, label, kind: 'text', config: o.placeholder ? { placeholder: o.placeholder } : {}, ...(o.help ? { help: o.help } : {}),
});

export const multiText = (key: string, label: string, o: Opts = {}): ColumnDef => ({
  key, label, kind: 'text', config: { multi: true }, ...(o.help ? { help: o.help } : {}),
});

export const rich = (key: string, label: string, o: Opts = {}): ColumnDef => ({
  key, label, kind: 'rich_text', config: {}, ...(o.help ? { help: o.help } : {}),
});

export const num = (
  key: string, label: string, unit: string, o: Opts & { precision?: number; min?: number } = {},
): ColumnDef => {
  const config: NumberConfig = { quantity: UNITS[unit]!.quantity, unit: units(unit), min: o.min ?? 0 };
  if (o.precision !== undefined) config.precision = o.precision;
  return { key, label, kind: 'number', config, ...(o.help ? { help: o.help } : {}) };
};

export const range = (key: string, label: string, unit: string, o: Opts = {}): ColumnDef => ({
  key, label, kind: 'range', config: { quantity: UNITS[unit]!.quantity, unit: units(unit), min: 0 },
  ...(o.help ? { help: o.help } : {}),
});

export const date = (key: string, label: string, o: Opts = {}): ColumnDef => ({
  key, label, kind: 'date', config: {}, ...(o.help ? { help: o.help } : {}),
});

export const choice = (key: string, label: string, list: string, o: Opts & { multi?: boolean } = {}): ColumnDef => {
  const config: ChoiceConfig = { list };
  if (o.multi) config.multi = true;
  return { key, label, kind: 'choice', config, ...(o.help ? { help: o.help } : {}) };
};

export const multiChoice = (key: string, label: string, list: string, o: Opts = {}): ColumnDef =>
  choice(key, label, list, { ...o, multi: true });

export const roleChoice = (key: string, label: string): ColumnDef => ({
  key, label, kind: 'choice', config: { listByType: 'roles' },
});

export const ref = (key: string, label: string, targetTypes: string[], o: Opts & { multi?: boolean } = {}): ColumnDef => {
  const config: ReferenceConfig = { targetTypes, quickCreate: true };
  if (o.multi) config.multi = true;
  return { key, label, kind: 'reference', config, ...(o.help ? { help: o.help } : {}) };
};

export const rows = (key: string, label: string, columns: ColumnDef[], o: Opts = {}): ColumnDef => ({
  key, label, kind: 'rows', config: { columns }, ...(o.help ? { help: o.help } : {}),
});

export const computed = (
  key: string, label: string, calculator: CalculatorKey, inputs: Record<string, string>, unit: string,
  precision: number, o: Opts = {},
): ColumnDef => ({
  key, label, kind: 'computed',
  config: { calculator, inputs, quantity: UNITS[unit]!.quantity, unit: units(unit), precision },
  ...(o.help ? { help: o.help } : {}),
});

/** Turns ["Light", "Main battle tank"] into items with snake_case keys. */
export function items(labels: (string | [key: string, label: string])[]): BuiltinChoiceList['items'] {
  return labels.map((l) => (Array.isArray(l) ? { key: l[0], label: l[1] } : { key: slug(l), label: l }));
}

export function slug(label: string): string {
  return label
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}
