import type { Card, ColumnDef, FieldValue, Row, UnitSystem } from '../../core/domain/types';

export type FieldEditorProps = {
  def: ColumnDef;
  value: FieldValue | undefined;
  /** Saves the new value; rejects with a message when the value cannot be stored. */
  onChange: (v: FieldValue | undefined) => Promise<void>;
  typeKey: string;
  card: Card;
  row?: Row;
  unitSystem: UnitSystem;
  /** Base for test ids and element ids: the field key, or a row cell path. */
  idBase: string;
  /** Compact rendering inside table cells. */
  compact?: boolean;
};

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message.replace(/^[a-z_]+: /, '') : String(err));
