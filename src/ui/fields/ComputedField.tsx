import { CALCULATORS } from '../../core/calc/calculators';
import type { CardData, ColumnDef, ComputedConfig, Row } from '../../core/domain/types';
import { displayUnit, type UnitPrefs } from '../../core/units/prefs';
import { formatQuantity } from '../../core/units/format';

export function computedValue(def: ColumnDef, data: CardData, row?: Row): number | null {
  const cfg = def.config as ComputedConfig;
  return CALCULATORS[cfg.calculator](row ? { data, row } : { data }, cfg.inputs);
}

export function ComputedField(p: { def: ColumnDef; data: CardData; row?: Row; units: UnitPrefs }) {
  const cfg = p.def.config as ComputedConfig;
  const value = computedValue(p.def, p.data, p.row);
  return (
    <span className="computed" title={p.def.help ? `Calculated: ${p.def.help}` : 'Calculated'}>
      {value === null ? '—' : formatQuantity(value, displayUnit(cfg, p.units), cfg.precision)}
    </span>
  );
}
