import type { Card, ColumnDef, FieldValue, Row } from '../../core/domain/types';
import type { UnitPrefs } from '../../core/units/prefs';

export type FieldEditorProps = {
  def: ColumnDef;
  value: FieldValue | undefined;
  /** Saves the new value; rejects with a message when the value cannot be stored. */
  onChange: (v: FieldValue | undefined) => Promise<void>;
  typeKey: string;
  card: Card;
  row?: Row;
  units: UnitPrefs;
  /** Base for test ids and element ids: the field key, or a row cell path. */
  idBase: string;
  /** Compact rendering inside table cells. */
  compact?: boolean;
  /** For nested tables: the top-level field and the row path leading to this table (`"<rowId>/<col>:"`). */
  citeBase?: { field: string; rowPrefix: string };
};

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message.replace(/^[a-z_]+: /, '') : String(err));
