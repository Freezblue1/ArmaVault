import { isRowsConfig, type CardData, type CardType, type ColumnDef, type FieldValue, type Row } from '../domain/types';

export type RefEntry = { fieldPath: string; targetId: string };

function collect(cols: ColumnDef[], values: Record<string, FieldValue | string | undefined>, prefix: string, out: RefEntry[]): void {
  for (const col of cols) {
    const fv = values[col.key];
    if (fv === undefined || typeof fv === 'string') continue;
    const path = prefix ? `${prefix}.${col.key}` : col.key;
    if (col.kind === 'reference') {
      const ids = Array.isArray(fv.v) ? fv.v : [fv.v];
      for (const id of ids) if (typeof id === 'string' && id) out.push({ fieldPath: path, targetId: id });
    } else if (col.kind === 'rows' && isRowsConfig(col.config) && Array.isArray(fv.v)) {
      for (const row of fv.v as Row[]) collect(col.config.columns, row, path, out);
    }
  }
}

/** Every reference held by the card, including inside (nested) rows, deduplicated per path. */
export function extractRefs(type: CardType, data: CardData): RefEntry[] {
  const out: RefEntry[] = [];
  collect(type.groups.flatMap((g) => g.fields), data, '', out);
  const seen = new Set<string>();
  return out.filter((r) => {
    const k = `${r.fieldPath}\u0000${r.targetId}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
