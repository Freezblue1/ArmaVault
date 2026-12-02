import { CALCULATORS } from '../calc/calculators';
import { isComputedConfig, type CardData, type CardType, type ColumnDef, type Row } from '../domain/types';

/** Values of the card's top-level computed fields, keyed by field key (null when not computable). */
export function computeCardValues(type: CardType, data: CardData): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const g of type.groups) {
    for (const f of g.fields) {
      if (f.kind === 'computed' && isComputedConfig(f.config)) {
        out[f.key] = CALCULATORS[f.config.calculator]({ data }, f.config.inputs);
      }
    }
  }
  return out;
}

/** Value of a computed column for one row. */
export function computeRowValue(col: ColumnDef, row: Row, data: CardData): number | null {
  if (col.kind !== 'computed' || !isComputedConfig(col.config)) return null;
  return CALCULATORS[col.config.calculator]({ data, row }, col.config.inputs);
}
