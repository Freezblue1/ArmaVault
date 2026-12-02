import { CALCULATORS } from '../../core/calc/calculators';
import type { CardData, ColumnDef, ComputedConfig, Row, UnitSystem } from '../../core/domain/types';
import { formatQuantity } from '../../core/units/format';

export function computedValue(def: ColumnDef, data: CardData, row?: Row): number | null {
  const cfg = def.config as ComputedConfig;
  return CALCULATORS[cfg.calculator](row ? { data, row } : { data }, cfg.inputs);
}

export function ComputedField(p: { def: ColumnDef; data: CardData; row?: Row; unitSystem: UnitSystem }) {
  const cfg = p.def.config as ComputedConfig;
  const value = computedValue(p.def, p.data, p.row);
  return (
    <span className="computed" title={p.def.help ? `Calculated: ${p.def.help}` : 'Calculated'}>
      {value === null ? '—' : formatQuantity(value, cfg.unit[p.unitSystem], cfg.precision)}
    </span>
  );
}
