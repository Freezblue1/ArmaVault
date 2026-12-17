import { UNITS, imperialOf } from '../units/units';
import { slug } from '../text';
import type {
  CalculatorKey, CardCategory, ChoiceConfig, ColumnDef, NumberConfig, Quantity, ReferenceConfig, RowsCompare, UnitSystem,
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

function units(metric: string, imperial?: string): Record<UnitSystem, string> {
  if (!UNITS[metric]) throw new Error(`Unknown unit ${metric}`);
  if (imperial && !UNITS[imperial]) throw new Error(`Unknown unit ${imperial}`);
  return { metric, imperial: imperial ?? imperialOf(metric) };
}

type Opts = { help?: string };
type Better = { better?: 'higher' | 'lower' };

export const text = (key: string, label: string, o: Opts & { placeholder?: string } = {}): ColumnDef => ({
  key, label, kind: 'text', config: o.placeholder ? { placeholder: o.placeholder } : {}, ...(o.help ? { help: o.help } : {}),
});

export const multiText = (key: string, label: string, o: Opts = {}): ColumnDef => ({
  key, label, kind: 'text', config: { multi: true }, ...(o.help ? { help: o.help } : {}),
});

export const rich = (key: string, label: string, o: Opts & { placeholder?: string } = {}): ColumnDef => ({
  key, label, kind: 'rich_text', config: o.placeholder ? { placeholder: o.placeholder } : {}, ...(o.help ? { help: o.help } : {}),
});

type UnitOpts = { quantity?: Quantity; imperial?: string };

export const num = (
  key: string, label: string, unit: string, o: Opts & UnitOpts & Better & { precision?: number; min?: number } = {},
): ColumnDef => {
  const config: NumberConfig = { quantity: o.quantity ?? UNITS[unit]!.quantity, unit: units(unit, o.imperial), min: o.min ?? 0 };
  if (o.precision !== undefined) config.precision = o.precision;
  if (o.better) config.better = o.better;
  return { key, label, kind: 'number', config, ...(o.help ? { help: o.help } : {}) };
};

export const range = (key: string, label: string, unit: string, o: Opts & UnitOpts = {}): ColumnDef => ({
  key, label, kind: 'range', config: { quantity: o.quantity ?? UNITS[unit]!.quantity, unit: units(unit, o.imperial), min: 0 },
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

export const rows = (key: string, label: string, columns: ColumnDef[], o: Opts & { compare?: RowsCompare } = {}): ColumnDef => ({
  key, label, kind: 'rows', config: { columns, ...(o.compare ? { compare: o.compare } : {}) }, ...(o.help ? { help: o.help } : {}),
});

export const computed = (
  key: string, label: string, calculator: CalculatorKey, inputs: Record<string, string>, unit: string,
  precision: number, o: Opts & Better = {},
): ColumnDef => ({
  key, label, kind: 'computed',
  config: { calculator, inputs, quantity: UNITS[unit]!.quantity, unit: units(unit), precision, ...(o.better ? { better: o.better } : {}) },
  ...(o.help ? { help: o.help } : {}),
});

/** Turns ["Light", "Main battle tank"] into items with snake_case keys. */
export function items(labels: (string | [key: string, label: string])[]): BuiltinChoiceList['items'] {
  return labels.map((l) => (Array.isArray(l) ? { key: l[0], label: l[1] } : { key: slug(l), label: l }));
}

