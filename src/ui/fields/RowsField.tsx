import type { FieldEditorProps } from './types';

/** Placeholder until the rows editor lands (Task 12). */
export function RowsField(p: FieldEditorProps) {
  const n = Array.isArray(p.value?.v) ? (p.value.v as unknown[]).length : 0;
  return <span className="field-display empty">{n ? `${n} entries` : 'Empty'}</span>;
}
