import type { SqlDriver } from '../db/driver';
import type { CardCategory, CardType, CardTypeSummary, FieldConfig, FieldDef, FieldGroup, FieldKind } from '../domain/types';

type TypeRow = {
  id: string; key: string; name: string; name_plural: string; icon: string; category: string;
  is_builtin: number; sort_order: number; tile_fields: string | null;
};
type FieldRow = {
  group_id: string; group_key: string; group_label: string; group_order: number;
  group_copied_from: string | null; group_builtin: number;
  id: string | null; key: string | null; label: string | null; kind: string | null; config: string | null;
  help: string | null; sort_order: number | null; is_builtin: number | null; hidden: number | null;
};

const toSummary = (r: TypeRow): CardTypeSummary => ({
  id: r.id, key: r.key, name: r.name, namePlural: r.name_plural, icon: r.icon,
  category: r.category as CardCategory, isBuiltin: r.is_builtin === 1, sortOrder: r.sort_order,
  tileFields: parseTileFields(r.tile_fields),
});

function parseTileFields(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 3) : null;
  } catch {
    return null;
  }
}

export class CardTypeRepo {
  private cache = new Map<string, CardType>();

  constructor(private readonly db: SqlDriver) {}

  async list(): Promise<CardTypeSummary[]> {
    const rows = await this.db.query<TypeRow>(
      'SELECT * FROM card_type WHERE deleted_at IS NULL ORDER BY sort_order, name',
    );
    return rows.map(toSummary);
  }

  /** Loads a type with its groups and fields. Cached until invalidate(). */
  async get(key: string, db: SqlDriver = this.db): Promise<CardType> {
    const cached = this.cache.get(key);
    if (cached) return cached;
    const [row] = await db.query<TypeRow>('SELECT * FROM card_type WHERE key = ? AND deleted_at IS NULL', [key]);
    if (!row) throw new Error(`Unknown card type: ${key}`);
    const fieldRows = await db.query<FieldRow>(
      `SELECT g.id AS group_id, g.key AS group_key, g.label AS group_label, ctg.sort_order AS group_order,
              g.copied_from AS group_copied_from, g.is_builtin AS group_builtin,
              f.id, f.key, f.label, f.kind, f.config, f.help, f.sort_order, f.is_builtin, f.hidden
         FROM card_type_group ctg
         JOIN field_group g ON g.id = ctg.field_group_id AND g.deleted_at IS NULL
         LEFT JOIN field_def f ON f.field_group_id = g.id AND f.deleted_at IS NULL
        WHERE ctg.card_type_id = ? AND ctg.deleted_at IS NULL
        ORDER BY ctg.sort_order, f.sort_order`,
      [row.id],
    );
    const groups: FieldGroup[] = [];
    for (const r of fieldRows) {
      let g = groups.find((x) => x.id === r.group_id);
      if (!g) {
        g = {
          id: r.group_id, key: r.group_key, label: r.group_label, sortOrder: r.group_order, fields: [],
          copiedFrom: r.group_copied_from, isBuiltin: r.group_builtin === 1,
        };
        groups.push(g);
      }
      if (r.id === null || r.key === null) continue;
      const field: FieldDef = {
        id: r.id, key: r.key, label: r.label ?? r.key, kind: r.kind as FieldKind,
        config: JSON.parse(r.config ?? '{}') as FieldConfig, sortOrder: r.sort_order ?? 0,
        isBuiltin: r.is_builtin === 1, hidden: r.hidden === 1,
      };
      if (r.help) field.help = r.help;
      g.fields.push(field);
    }
    const type: CardType = { ...toSummary(row), groups };
    this.cache.set(key, type);
    return type;
  }

  invalidate(): void {
    this.cache.clear();
  }
}
