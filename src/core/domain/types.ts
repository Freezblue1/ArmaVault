export type FieldKind =
  | 'text'
  | 'rich_text'
  | 'number'
  | 'range'
  | 'date'
  | 'choice'
  | 'reference'
  | 'rows'
  | 'computed';

export type Quantity =
  | 'length'
  | 'mass'
  | 'power'
  | 'force'
  | 'speed'
  | 'climb_rate'
  | 'velocity'
  | 'pressure'
  | 'area'
  | 'volume'
  | 'angle'
  | 'power_to_weight'
  | 'wing_loading'
  | 'rate_of_fire'
  | 'torque'
  | 'fuel_consumption'
  | 'percent'
  | 'time'
  | 'count';

export type UnitSystem = 'metric' | 'imperial';

export type TextConfig = { multi?: boolean; placeholder?: string };
/** `placeholder`: guide text shown in grey while the box is empty; never saved. */
export type RichTextConfig = { placeholder?: string };
export type NumberConfig = {
  quantity: Quantity;
  unit: Record<UnitSystem, string>;
  precision?: number;
  min?: number;
  /** Which way wins in a comparison; absent means no winner. */
  better?: 'higher' | 'lower';
};
export type ChoiceConfig = { list?: string; listByType?: 'roles'; multi?: boolean };
export type ReferenceConfig = { targetTypes: string[]; multi?: boolean; quickCreate?: boolean };
/** How a rows field is compared across cards (Phase 6 Round A design §6.1). */
export type RowsCompare =
  | { match: string; value: string; detail?: string[] }
  | { follow: string }
  | { best: { rows: string; by: string[]; value: string; label: string } };
/** `deletedColumns`: removed columns, kept so their keys stay reserved and they can be restored. */
export type RowsConfig = { columns: ColumnDef[]; deletedColumns?: ColumnDef[]; compare?: RowsCompare };
export type CalculatorKey = 'effectiveArmor' | 'powerToWeight' | 'wingLoading' | 'thrustToWeight';
export type ComputedConfig = {
  calculator: CalculatorKey;
  inputs: Record<string, string>;
  quantity: Quantity;
  unit: Record<UnitSystem, string>;
  precision?: number;
  better?: 'higher' | 'lower';
};
export type FieldConfig =
  | TextConfig
  | RichTextConfig
  | NumberConfig
  | ChoiceConfig
  | ReferenceConfig
  | RowsConfig
  | ComputedConfig
  | Record<string, never>;

/** A field definition as it appears inside a rows field's column list or a group. */
export type ColumnDef = {
  key: string;
  label: string;
  kind: FieldKind;
  config: FieldConfig;
  help?: string;
};

export type FieldDef = ColumnDef & { id: string; sortOrder: number; isBuiltin: boolean; hidden: boolean };

export type FieldGroup = {
  id: string; key: string; label: string; sortOrder: number; fields: FieldDef[];
  /** The root section this one was copied from (Round B §9.1); null for originals. */
  copiedFrom: string | null;
  isBuiltin: boolean;
};

export type CardCategory = 'vehicle' | 'reference';

export type CardTypeSummary = {
  id: string;
  key: string;
  name: string;
  namePlural: string;
  icon: string;
  category: CardCategory;
  isBuiltin: boolean;
  sortOrder: number;
  /** Up to three field paths shown on library tiles; null = the built-in default or none. */
  tileFields: string[] | null;
};

export type CardType = CardTypeSummary & { groups: FieldGroup[] };

/** A date known to year, month or day precision, optionally approximate. */
export type FuzzyDate = { y: number; m?: number; d?: number; approx?: true };

export type Citation = { sourceId: string; page?: string; timestamp?: string; note?: string };

/** Every stored value is wrapped so metadata can attach to any field or row cell. */
export type FieldValue<T = unknown> = {
  v: T;
  approx?: true;
  cites?: Citation[];
  imported?: { from: 'wikidata' | 'wikipedia'; ref: string; at: string };
};

export type Row = { _id: string } & { [col: string]: FieldValue | string };

export type CardData = Record<string, FieldValue>;

export type Card = {
  id: string;
  typeId: string;
  typeKey: string;
  name: string;
  data: CardData;
  coverMediaId: string | null;
  /** Thumbnail of the cover image; filled by CardRepo.get. */
  cover?: CardCover | null;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

/** A card's cover picture, as an image URL. */
export type CardCover = { thumb: string };
/** Looks up cover thumbnails for cards (cards without one are left out). */
export type CoverLookup = (cardIds: string[]) => Promise<Map<string, CardCover>>;

export type CardSummary = Pick<Card, 'id' | 'typeKey' | 'name' | 'updatedAt' | 'deletedAt'>;

export type ChoiceItem = {
  id: string;
  listKey: string;
  key: string;
  label: string;
  sortOrder: number;
  color: string | null;
  /** Labels of items merged into this one; quick-add matches them too. */
  aliases: string[];
};

/** Narrowing helpers for field configs. */
export const isNumberConfig = (c: FieldConfig): c is NumberConfig => 'quantity' in c && !('calculator' in c);
export const isComputedConfig = (c: FieldConfig): c is ComputedConfig => 'calculator' in c;
export const isRowsConfig = (c: FieldConfig): c is RowsConfig => 'columns' in c;
/** Live and removed columns: every column whose values may sit in stored rows. */
export const storedColumns = (c: RowsConfig): ColumnDef[] => [...c.columns, ...(c.deletedColumns ?? [])];
export const isReferenceConfig = (c: FieldConfig): c is ReferenceConfig => 'targetTypes' in c;
