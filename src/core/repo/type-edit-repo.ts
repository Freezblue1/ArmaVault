import type { SqlDriver, SqlValue } from '../db/driver';
import type {
  CardCategory, CardTypeSummary, ChoiceConfig, ColumnDef, FieldConfig, FieldDef, FieldGroup, FieldKind, NumberConfig,
  ReferenceConfig, RowsConfig, TextConfig,
} from '../domain/types';
import { defaultPrecision, defaultUnits } from '../units/prefs';
import type { Clock, IdGen } from '../ids';
import { foldText, slug } from '../text';
import type { CardTypeRepo } from './card-type-repo';
import { reindexReferrers, writeCardIndex } from '../search/index-store';

/** The sections every vehicle-like type shares (Round B design §5). */
import { COMMON_SECTIONS } from '../builtin/common';

export { COMMON_SECTIONS };
const isCommon = (key: string) => (COMMON_SECTIONS as readonly string[]).includes(key);

export type NewField = { label: string; kind: Exclude<FieldKind, 'computed'>; config: FieldConfig; help?: string };
export type FieldPatch = {
  label?: string; help?: string; hidden?: boolean;
  config?: Partial<NumberConfig & TextConfig & ChoiceConfig & ReferenceConfig & RowsConfig>;
};

type FieldRow = {
  id: string; field_group_id: string; key: string; label: string; kind: string; config: string; help: string | null;
  sort_order: number; is_builtin: number; hidden: number;
};
const toFieldDef = (r: FieldRow): FieldDef => ({
  id: r.id, key: r.key, label: r.label, kind: r.kind as FieldKind, config: JSON.parse(r.config) as FieldConfig,
  sortOrder: r.sort_order, isBuiltin: r.is_builtin === 1, hidden: r.hidden === 1, ...(r.help ? { help: r.help } : {}),
});
const cleanLabel = (s: string) => s.trim().replace(/\s+/g, ' ');

type GroupRow = { id: string; key: string; label: string; is_builtin: number; copied_from: string | null };

/** Makes `base` unique against every existing value (live or deleted) by adding _2, _3… */
export function uniqueKey(base: string, taken: Set<string>): string {
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
  return key;
}

/**
 * Edits card types and their sections (Round B design §6). Every change clears the card-type
 * cache so the next read sees it.
 */
export class TypeEditRepo {
  constructor(
    private readonly db: SqlDriver,
    private readonly ids: IdGen,
    private readonly clock: Clock,
    private readonly cardTypes: CardTypeRepo,
  ) {}

  private async typeRow(key: string, db: SqlDriver = this.db) {
    const [row] = await db.query<{ id: string; name: string; is_builtin: number }>(
      'SELECT id, name, is_builtin FROM card_type WHERE key = ? AND deleted_at IS NULL', [key],
    );
    if (!row) throw new Error(`Unknown card type: ${key}`);
    return row;
  }

  private async groupRow(key: string, db: SqlDriver = this.db): Promise<GroupRow> {
    const [row] = await db.query<GroupRow>('SELECT id, key, label, is_builtin, copied_from FROM field_group WHERE key = ?', [key]);
    if (!row) throw new Error(`Unknown section: ${key}`);
    return row;
  }

  private async keys(table: string, db: SqlDriver = this.db): Promise<Set<string>> {
    return new Set((await db.query<{ key: string }>(`SELECT key FROM ${table}`)).map((r) => r.key));
  }

  private async attach(db: SqlDriver, typeId: string, groupId: string): Promise<void> {
    const now = this.clock();
    const [{ next } = { next: 0 }] = await db.query<{ next: number }>(
      'SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM card_type_group WHERE card_type_id = ? AND deleted_at IS NULL', [typeId],
    );
    const [existing] = await db.query<{ id: string }>(
      'SELECT id FROM card_type_group WHERE card_type_id = ? AND field_group_id = ?', [typeId, groupId],
    );
    if (existing) {
      await db.execute('UPDATE card_type_group SET deleted_at = NULL, sort_order = ?, updated_at = ? WHERE id = ?', [next, now, existing.id]);
    } else {
      await db.execute(
        'INSERT INTO card_type_group (id, card_type_id, field_group_id, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
        [this.ids(), typeId, groupId, next, now, now],
      );
    }
  }

  async createType(input: {
    name: string; namePlural: string; icon: string; category: CardCategory; startFrom?: string;
  }): Promise<CardTypeSummary> {
    const name = input.name.trim().replace(/\s+/g, ' ');
    const plural = input.namePlural.trim().replace(/\s+/g, ' ') || `${name}s`;
    if (!name) throw new Error('A type needs a name');
    const key = await this.db.transaction(async (tx) => {
      const live = await tx.query<{ name: string }>('SELECT name FROM card_type WHERE deleted_at IS NULL');
      if (live.some((t) => foldText(t.name) === foldText(name))) throw new Error(`A type called "${name}" already exists`);
      const typeKey = uniqueKey(slug(name) || 'type', await this.keys('card_type', tx));
      const now = this.clock();
      const typeId = this.ids();
      const [{ next } = { next: 0 }] = await tx.query<{ next: number }>('SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM card_type');
      await tx.execute(
        `INSERT INTO card_type (id, key, name, name_plural, icon, category, is_builtin, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [typeId, typeKey, name, plural, input.icon, input.category, next, now, now],
      );

      const source = input.startFrom ? await this.cardTypes.get(input.startFrom, tx) : null;
      const common = source ? source.groups.filter((g) => isCommon(g.key)).map((g) => g.key) : [...COMMON_SECTIONS];
      for (const gk of COMMON_SECTIONS.filter((k) => common.includes(k))) await this.attach(tx, typeId, (await this.groupRow(gk, tx)).id);
      for (const g of source?.groups.filter((x) => !isCommon(x.key)) ?? []) await this.copyGroup(tx, typeId, typeKey, g);

      const listKey = uniqueKey(`roles_${typeKey}`, await this.keys('choice_list', tx));
      await tx.execute(
        `INSERT INTO choice_list (id, key, name, allow_quick_add, is_builtin, created_at, updated_at)
         VALUES (?, ?, ?, 1, 0, ?, ?)`,
        [this.ids(), listKey, `Roles — ${name}`, now, now],
      );
      return typeKey;
    });
    this.cardTypes.invalidate();
    return (await this.cardTypes.list()).find((t) => t.key === key)!;
  }

  /** Copies a section and its live fields into a new section owned by `typeKey`. */
  private async copyGroup(tx: SqlDriver, typeId: string, typeKey: string, g: FieldGroup): Promise<void> {
    const now = this.clock();
    const groupId = this.ids();
    const key = uniqueKey(`c_${typeKey}_${g.key}`, await this.keys('field_group', tx));
    await tx.execute(
      `INSERT INTO field_group (id, key, label, sort_order, is_builtin, copied_from, created_at, updated_at)
       VALUES (?, ?, ?, 0, 0, ?, ?, ?)`,
      [groupId, key, g.label, g.copiedFrom ?? g.key, now, now],
    );
    for (const f of g.fields) {
      await tx.execute(
        `INSERT INTO field_def (id, field_group_id, key, label, kind, config, help, sort_order, is_builtin, hidden, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        [this.ids(), groupId, f.key, f.label, f.kind, JSON.stringify(f.config), f.help ?? null, f.sortOrder, f.hidden ? 1 : 0, now, now],
      );
    }
    await this.attach(tx, typeId, groupId);
  }

  async updateType(key: string, patch: {
    name?: string; namePlural?: string; icon?: string; category?: CardCategory; tileFields?: string[] | null;
  }): Promise<void> {
    const row = await this.typeRow(key);
    const sets: string[] = [];
    const args: SqlValue[] = [];
    if (patch.name !== undefined) {
      const name = patch.name.trim().replace(/\s+/g, ' ');
      if (!name) throw new Error('A type needs a name');
      const others = await this.db.query<{ name: string }>('SELECT name FROM card_type WHERE deleted_at IS NULL AND id <> ?', [row.id]);
      if (others.some((t) => foldText(t.name) === foldText(name))) throw new Error(`A type called "${name}" already exists`);
      sets.push('name = ?');
      args.push(name);
    }
    if (patch.namePlural !== undefined) {
      const plural = patch.namePlural.trim();
      if (!plural) throw new Error('A type needs a plural name');
      sets.push('name_plural = ?');
      args.push(plural);
    }
    if (patch.icon !== undefined) { sets.push('icon = ?'); args.push(patch.icon); }
    if (patch.category !== undefined) { sets.push('category = ?'); args.push(patch.category); }
    if (patch.tileFields !== undefined) {
      sets.push('tile_fields = ?');
      args.push(patch.tileFields === null ? null : JSON.stringify(patch.tileFields.slice(0, 3)));
    }
    if (!sets.length) return;
    await this.db.execute(`UPDATE card_type SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, [...args, this.clock(), row.id]);
    this.cardTypes.invalidate();
  }

  /** Cards of this type, including deleted ones not yet purged. */
  async cardCount(typeKey: string): Promise<number> {
    const row = await this.typeRow(typeKey);
    const [{ n } = { n: 0 }] = await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM card WHERE card_type_id = ?', [row.id]);
    return n;
  }

  async deleteType(key: string): Promise<void> {
    const row = await this.typeRow(key);
    if (row.is_builtin === 1) throw new Error('Built-in types can’t be deleted');
    const n = await this.cardCount(key);
    if (n > 0) {
      throw new Error(n === 1
        ? `${row.name} still has 1 card. Move or delete it first.`
        : `${row.name} still has ${n.toLocaleString('en-US')} cards. Move or delete them first.`);
    }
    await this.db.transaction(async (tx) => {
      const now = this.clock();
      const own = await tx.query<{ id: string }>(
        `SELECT g.id FROM card_type_group ctg JOIN field_group g ON g.id = ctg.field_group_id
          WHERE ctg.card_type_id = ? AND g.is_builtin = 0
            AND NOT EXISTS (SELECT 1 FROM card_type_group o JOIN card_type t ON t.id = o.card_type_id AND t.deleted_at IS NULL
                             WHERE o.field_group_id = g.id AND o.card_type_id <> ? AND o.deleted_at IS NULL)`,
        [row.id, row.id],
      );
      for (const g of own) await tx.execute('UPDATE field_group SET deleted_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL', [now, now, g.id]);
      await tx.execute('UPDATE card_type_group SET deleted_at = ?, updated_at = ? WHERE card_type_id = ? AND deleted_at IS NULL', [now, now, row.id]);
      await tx.execute(`UPDATE choice_list SET deleted_at = ?, updated_at = ? WHERE key = ? AND is_builtin = 0`, [now, now, `roles_${key}`]);
      await tx.execute('UPDATE card_type SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, row.id]);
    });
    this.cardTypes.invalidate();
  }

  async addSection(typeKey: string, label: string): Promise<FieldGroup> {
    const clean = label.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A section needs a name');
    const type = await this.typeRow(typeKey);
    const key = await this.db.transaction(async (tx) => {
      // c_ keeps owner sections clear of built-in `<type>_<name>` group keys.
      const groupKey = uniqueKey(`c_${typeKey}_${slug(clean) || 'section'}`, await this.keys('field_group', tx));
      const now = this.clock();
      const id = this.ids();
      await tx.execute(
        'INSERT INTO field_group (id, key, label, sort_order, is_builtin, created_at, updated_at) VALUES (?, ?, ?, 0, 0, ?, ?)',
        [id, groupKey, clean, now, now],
      );
      await this.attach(tx, type.id, id);
      return groupKey;
    });
    this.cardTypes.invalidate();
    return (await this.cardTypes.get(typeKey)).groups.find((g) => g.key === key)!;
  }

  async renameSection(groupKey: string, label: string): Promise<void> {
    const clean = label.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A section needs a name');
    const g = await this.groupRow(groupKey);
    await this.db.execute('UPDATE field_group SET label = ?, updated_at = ? WHERE id = ?', [clean, this.clock(), g.id]);
    this.cardTypes.invalidate();
  }

  async moveSection(typeKey: string, groupKey: string, toIndex: number): Promise<void> {
    const type = await this.typeRow(typeKey);
    const g = await this.groupRow(groupKey);
    await this.db.transaction(async (tx) => {
      const links = await tx.query<{ id: string; field_group_id: string }>(
        'SELECT id, field_group_id FROM card_type_group WHERE card_type_id = ? AND deleted_at IS NULL ORDER BY sort_order', [type.id],
      );
      const from = links.findIndex((l) => l.field_group_id === g.id);
      if (from < 0) throw new Error(`${g.label} is not on this type`);
      const [moved] = links.splice(from, 1);
      links.splice(Math.max(0, Math.min(toIndex, links.length)), 0, moved!);
      const now = this.clock();
      for (const [i, l] of links.entries()) await tx.execute('UPDATE card_type_group SET sort_order = ?, updated_at = ? WHERE id = ?', [i, now, l.id]);
    });
    this.cardTypes.invalidate();
  }

  async detachSection(typeKey: string, groupKey: string): Promise<void> {
    const type = await this.typeRow(typeKey);
    if (type.is_builtin === 1) throw new Error('Built-in types keep their built-in sections');
    if (!isCommon(groupKey)) throw new Error('Delete this section instead');
    const g = await this.groupRow(groupKey);
    const now = this.clock();
    await this.db.transaction(async (tx) => {
      await tx.execute(
        'UPDATE card_type_group SET deleted_at = ?, updated_at = ? WHERE card_type_id = ? AND field_group_id = ? AND deleted_at IS NULL',
        [now, now, type.id, g.id],
      );
      await this.reindexHolders(tx, [type.id], await this.groupFieldKeys(tx, g.id));
    });
    this.cardTypes.invalidate();
  }

  /**
   * The shared sections this type may show: those none of whose fields the type already has in
   * another section. Tank (and a type started from it) has its own sections for these facts, so
   * none; a second home for the same field key would give one value two editors.
   */
  async sharedSectionsFor(typeKey: string): Promise<string[]> {
    const type = await this.typeRow(typeKey);
    const rows = await this.db.query<{ section: string; key: string }>(
      `SELECT g.key AS section, f.key FROM card_type_group ctg
         JOIN field_group g ON g.id = ctg.field_group_id
         JOIN field_def f ON f.field_group_id = g.id AND f.deleted_at IS NULL
        WHERE ctg.card_type_id = ? AND ctg.deleted_at IS NULL AND g.deleted_at IS NULL`,
      [type.id],
    );
    const shared = await this.db.query<{ section: string; key: string }>(
      `SELECT g.key AS section, f.key FROM field_group g JOIN field_def f ON f.field_group_id = g.id AND f.deleted_at IS NULL
        WHERE g.key IN (${COMMON_SECTIONS.map(() => '?').join(', ')})`, [...COMMON_SECTIONS],
    );
    return COMMON_SECTIONS.filter((c) => {
      const elsewhere = new Set(rows.filter((r) => r.section !== c).map((r) => r.key));
      return !shared.some((f) => f.section === c && elsewhere.has(f.key));
    });
  }

  async attachSection(typeKey: string, groupKey: string): Promise<void> {
    const type = await this.typeRow(typeKey);
    if (isCommon(groupKey) && !(await this.sharedSectionsFor(typeKey)).includes(groupKey)) {
      throw new Error(`${type.name} has its own sections for these.`);
    }
    const g = await this.groupRow(groupKey);
    await this.db.transaction(async (tx) => {
      await this.attach(tx, type.id, g.id);
      await this.reindexHolders(tx, [type.id], await this.groupFieldKeys(tx, g.id));
    });
    this.cardTypes.invalidate();
  }

  /** Deletes an owner-made section with its fields; values stay on the cards (design §6.1). */
  async deleteSection(typeKey: string, groupKey: string): Promise<void> {
    await this.typeRow(typeKey);
    const g = await this.groupRow(groupKey);
    if (g.is_builtin === 1) throw new Error('Built-in sections can’t be deleted');
    const now = this.clock();
    await this.db.transaction(async (tx) => {
      const typeIds = await this.typeIdsOfGroup(tx, g.id);
      await tx.execute('UPDATE field_group SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, g.id]);
      await this.reindexHolders(tx, typeIds, await this.groupFieldKeys(tx, g.id));
    });
    this.cardTypes.invalidate();
  }

  async restoreSection(typeKey: string, groupKey: string): Promise<void> {
    await this.typeRow(typeKey);
    const g = await this.groupRow(groupKey);
    await this.db.transaction(async (tx) => {
      await tx.execute('UPDATE field_group SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), g.id]);
      await this.reindexHolders(tx, await this.typeIdsOfGroup(tx, g.id), await this.groupFieldKeys(tx, g.id));
    });
    this.cardTypes.invalidate();
  }

  async deletedSections(typeKey: string): Promise<{ key: string; label: string }[]> {
    const type = await this.typeRow(typeKey);
    return this.db.query<{ key: string; label: string }>(
      `SELECT g.key, g.label FROM card_type_group ctg JOIN field_group g ON g.id = ctg.field_group_id
        WHERE ctg.card_type_id = ? AND ctg.deleted_at IS NULL AND g.deleted_at IS NOT NULL ORDER BY g.label`,
      [type.id],
    );
  }

  async typesUsingSection(groupKey: string): Promise<CardTypeSummary[]> {
    const g = await this.groupRow(groupKey);
    const keys = new Set((await this.db.query<{ key: string }>(
      `SELECT t.key FROM card_type_group ctg JOIN card_type t ON t.id = ctg.card_type_id AND t.deleted_at IS NULL
        WHERE ctg.field_group_id = ? AND ctg.deleted_at IS NULL`,
      [g.id],
    )).map((r) => r.key));
    return (await this.cardTypes.list()).filter((t) => keys.has(t.key));
  }

  /**
   * Re-indexes the cards (trashed ones too) of these types that hold a value under any of `keys`, so
   * filters, sort, tiles and usage counts follow a field or section being deleted, restored, removed
   * or added back. Values themselves are never touched. Call after the change, inside `tx`.
   */
  private async reindexHolders(tx: SqlDriver, typeIds: string[], keys: string[]): Promise<void> {
    this.cardTypes.invalidate();
    if (!typeIds.length || !keys.length) return;
    const cards = await tx.query<{ id: string }>(
      `SELECT id FROM card WHERE card_type_id IN (${typeIds.map(() => '?').join(', ')})
          AND (${keys.map(() => 'json_type(data, ?) IS NOT NULL').join(' OR ')})`,
      [...typeIds, ...keys.map((k) => `$."${k}"`)],
    );
    for (const c of cards) {
      await writeCardIndex(tx, this.cardTypes, c.id);
      await reindexReferrers(tx, this.cardTypes, c.id);
    }
  }

  /** Ids of the live types that show a section. */
  private async typeIdsOfGroup(tx: SqlDriver, groupId: string): Promise<string[]> {
    return (await this.typesOfGroup(groupId, tx)).map((t) => t.id);
  }

  /** Every field key of a section (deleted fields included). */
  private async groupFieldKeys(tx: SqlDriver, groupId: string): Promise<string[]> {
    return (await tx.query<{ key: string }>('SELECT key FROM field_def WHERE field_group_id = ?', [groupId])).map((r) => r.key);
  }

  /** The six sections every type can share, with their labels. */
  async commonSections(): Promise<{ key: string; label: string }[]> {
    const rows = await this.db.query<{ key: string; label: string }>(
      `SELECT key, label FROM field_group WHERE key IN (${COMMON_SECTIONS.map(() => '?').join(', ')})`, [...COMMON_SECTIONS],
    );
    return COMMON_SECTIONS.map((k) => rows.find((r) => r.key === k)).filter((r): r is { key: string; label: string } => Boolean(r));
  }

  /** Live cards of these types holding a value in any live field of the section. */
  async sectionUsage(groupKey: string, typeKeys: string[]): Promise<number> {
    const g = await this.groupRow(groupKey);
    const keys = (await this.db.query<{ key: string }>('SELECT key FROM field_def WHERE field_group_id = ? AND deleted_at IS NULL', [g.id])).map((r) => r.key);
    if (!keys.length || !typeKeys.length) return 0;
    const [{ n } = { n: 0 }] = await this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM card c JOIN card_type t ON t.id = c.card_type_id
        WHERE c.deleted_at IS NULL AND t.key IN (${typeKeys.map(() => '?').join(', ')})
          AND (${keys.map(() => 'json_type(c.data, ?) IS NOT NULL').join(' OR ')})`,
      [...typeKeys, ...keys.map((k) => `$."${k}"`)],
    );
    return n;
  }

  // ---------- fields (design §7) ----------

  private async fieldRow(id: string, db: SqlDriver = this.db): Promise<FieldRow> {
    const [row] = await db.query<FieldRow>('SELECT * FROM field_def WHERE id = ?', [id]);
    if (!row) throw new Error('Unknown field');
    return row;
  }

  /** Live types that show this section, in type order. */
  private async typesOfGroup(groupId: string, db: SqlDriver = this.db): Promise<{ id: string; key: string; name: string }[]> {
    return db.query(
      `SELECT t.id, t.key, t.name FROM card_type_group ctg JOIN card_type t ON t.id = ctg.card_type_id AND t.deleted_at IS NULL
        WHERE ctg.field_group_id = ? AND ctg.deleted_at IS NULL ORDER BY t.sort_order, t.name`,
      [groupId],
    );
  }

  /** Refuses a label another live field of any type showing this section already has. */
  private async checkLabel(groupId: string, label: string, exceptId?: string): Promise<void> {
    for (const t of await this.typesOfGroup(groupId)) {
      const type = await this.cardTypes.get(t.key);
      const clash = type.groups.flatMap((g) => g.fields).find((f) => f.id !== exceptId && foldText(f.label) === foldText(label));
      if (clash) throw new Error(`Another field on ${t.name} is already called "${clash.label}"`);
    }
  }

  /** Every field key (live or deleted) of every type showing this section, plus the section's own. */
  private async takenFieldKeys(groupId: string, db: SqlDriver = this.db): Promise<Set<string>> {
    const rows = await db.query<{ key: string }>(
      `SELECT f.key FROM field_def f
        WHERE f.field_group_id = ?
           OR f.field_group_id IN (SELECT o.field_group_id FROM card_type_group o
                                    WHERE o.card_type_id IN (SELECT c.card_type_id FROM card_type_group c WHERE c.field_group_id = ?))`,
      [groupId, groupId],
    );
    return new Set(rows.map((r) => r.key));
  }

  /** Validates and completes a new field's settings (and a table's columns). */
  private async normalize(kind: FieldKind, config: FieldConfig, inTable: boolean): Promise<FieldConfig> {
    switch (kind) {
      case 'computed':
        throw new Error('Computed fields come only from copied sections');
      case 'number':
      case 'range': {
        const c = config as Partial<NumberConfig>;
        if (!c.quantity) throw new Error('Choose what the number measures');
        const out: NumberConfig = {
          quantity: c.quantity, unit: c.unit ?? defaultUnits(c.quantity), precision: c.precision ?? defaultPrecision(c.quantity),
        };
        if (c.better) out.better = c.better;
        if (c.min !== undefined) out.min = c.min;
        return out;
      }
      case 'choice': {
        const c = config as ChoiceConfig;
        if (!c.list) throw new Error('Choose a choice list');
        const [list] = await this.db.query<{ key: string }>('SELECT key FROM choice_list WHERE key = ? AND deleted_at IS NULL', [c.list]);
        if (!list) throw new Error(`Unknown choice list: ${c.list}`);
        return { list: c.list, ...(c.multi ? { multi: true } : {}) };
      }
      case 'reference': {
        const c = config as Partial<ReferenceConfig>;
        if (!c.targetTypes?.length) throw new Error('Pick at least one card type to link to');
        return { targetTypes: c.targetTypes, ...(c.multi ? { multi: true } : {}), ...(c.quickCreate ? { quickCreate: true } : {}) };
      }
      case 'rows': {
        if (inTable) throw new Error('A table can’t contain another table');
        const c = config as Partial<RowsConfig>;
        return { columns: (await this.normalizeColumns(c.columns ?? [], [], [])).columns };
      }
      case 'text':
        return (config as TextConfig).multi ? { multi: true } : {};
      default:
        return {};
    }
  }

  /**
   * Keeps existing column keys; new columns (empty key) get c_ + slug, unique within the table, never
   * reusing a removed column's key. Columns left out move to `deletedColumns`; sending a removed
   * column back restores it.
   */
  private async normalizeColumns(columns: ColumnDef[], existing: ColumnDef[], deleted: ColumnDef[]): Promise<{ columns: ColumnDef[]; deletedColumns: ColumnDef[] }> {
    const known = [...existing, ...deleted];
    const taken = new Set(known.map((c) => c.key));
    const out: ColumnDef[] = [];
    for (const col of columns) {
      const label = cleanLabel(col.label);
      if (!label) throw new Error('Every column needs a name');
      if (col.kind === 'rows') throw new Error('A table can’t contain another table');
      const prior = col.key ? known.find((e) => e.key === col.key) : undefined;
      const key = prior ? prior.key : uniqueKey(`c_${slug(label) || 'column'}`, taken);
      taken.add(key);
      const config = prior && prior.kind === col.kind ? { ...prior.config, ...col.config } : await this.normalize(col.kind, col.config, true);
      out.push({ key, label, kind: prior ? prior.kind : col.kind, config, ...(col.help ? { help: col.help } : {}) });
    }
    const kept = new Set(out.map((c) => c.key));
    return { columns: out, deletedColumns: known.filter((c) => !kept.has(c.key)) };
  }

  async addField(groupKey: string, field: NewField): Promise<FieldDef> {
    const g = await this.groupRow(groupKey);
    const label = cleanLabel(field.label);
    if (!label) throw new Error('A field needs a name');
    await this.checkLabel(g.id, label);
    const config = await this.normalize(field.kind, field.config, false);
    const id = await this.db.transaction(async (tx) => {
      const key = uniqueKey(`c_${slug(label) || 'field'}`, await this.takenFieldKeys(g.id, tx));
      const [{ next } = { next: 0 }] = await tx.query<{ next: number }>(
        'SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM field_def WHERE field_group_id = ?', [g.id],
      );
      const fid = this.ids();
      const now = this.clock();
      await tx.execute(
        `INSERT INTO field_def (id, field_group_id, key, label, kind, config, help, sort_order, is_builtin, hidden, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
        [fid, g.id, key, label, field.kind, JSON.stringify(config), field.help?.trim() || null, next, now, now],
      );
      return fid;
    });
    this.cardTypes.invalidate();
    return toFieldDef(await this.fieldRow(id));
  }

  async updateField(fieldId: string, patch: FieldPatch): Promise<void> {
    const row = await this.fieldRow(fieldId);
    const sets: string[] = [];
    const args: SqlValue[] = [];
    let reindex = false;
    if (row.is_builtin === 1 && (patch.help !== undefined || patch.config !== undefined)) throw new Error('Built-in fields keep their settings');
    if (patch.label !== undefined) {
      const label = cleanLabel(patch.label);
      if (!label) throw new Error('A field needs a name');
      await this.checkLabel(row.field_group_id, label, row.id);
      sets.push('label = ?');
      args.push(label);
    }
    if (patch.help !== undefined) { sets.push('help = ?'); args.push(patch.help.trim() || null); }
    if (patch.hidden !== undefined) { sets.push('hidden = ?'); args.push(patch.hidden ? 1 : 0); }
    if (patch.config !== undefined) {
      const current = JSON.parse(row.config) as Record<string, unknown>;
      const next: Record<string, unknown> = { ...current };
      const p = patch.config as Record<string, unknown>;
      if ('quantity' in p && p.quantity !== current.quantity) throw new Error('What a field measures can’t change');
      // Single and multi values are stored differently; switching would break or drop stored values.
      if ('multi' in p && Boolean(p.multi) !== Boolean(current.multi)) throw new Error('Whether a field holds several values can’t change');
      for (const k of ['precision', 'unit', 'targetTypes', 'quickCreate', 'better', 'min'] as const) {
        if (!(k in p)) continue;
        if (p[k] === undefined || p[k] === null || p[k] === false) delete next[k];
        else next[k] = p[k];
      }
      if (row.kind === 'reference' && !(next.targetTypes as string[] | undefined)?.length) throw new Error('Pick at least one card type to link to');
      if (row.kind === 'rows' && p.columns) {
        const before = ((current.columns as ColumnDef[]) ?? []).map((c) => c.key).join(' ');
        const cols = await this.normalizeColumns(p.columns as ColumnDef[], (current.columns as ColumnDef[]) ?? [], (current.deletedColumns as ColumnDef[]) ?? []);
        next.columns = cols.columns;
        if (cols.deletedColumns.length) next.deletedColumns = cols.deletedColumns;
        else delete next.deletedColumns;
        reindex = before !== cols.columns.map((c) => c.key).join(' ');
      }
      sets.push('config = ?');
      args.push(JSON.stringify(next));
    }
    if (!sets.length) return;
    await this.db.transaction(async (tx) => {
      await tx.execute(`UPDATE field_def SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, [...args, this.clock(), row.id]);
      // The index holds live columns only; removing or restoring one re-indexes the cards holding the table.
      if (reindex) await this.reindexHolders(tx, await this.typeIdsOfGroup(tx, row.field_group_id), [row.key]);
    });
    this.cardTypes.invalidate();
  }

  async moveField(fieldId: string, toIndex: number): Promise<void> {
    const row = await this.fieldRow(fieldId);
    await this.db.transaction(async (tx) => {
      const fields = await tx.query<{ id: string }>(
        'SELECT id FROM field_def WHERE field_group_id = ? AND deleted_at IS NULL ORDER BY sort_order', [row.field_group_id],
      );
      const from = fields.findIndex((f) => f.id === fieldId);
      const [moved] = fields.splice(from, 1);
      fields.splice(Math.max(0, Math.min(toIndex, fields.length)), 0, moved!);
      const now = this.clock();
      for (const [i, f] of fields.entries()) await tx.execute('UPDATE field_def SET sort_order = ?, updated_at = ? WHERE id = ?', [i, now, f.id]);
    });
    this.cardTypes.invalidate();
  }

  async deleteField(fieldId: string): Promise<void> {
    const row = await this.fieldRow(fieldId);
    if (row.is_builtin === 1) throw new Error('Built-in fields can’t be deleted; hide them instead');
    const now = this.clock();
    await this.db.transaction(async (tx) => {
      await tx.execute('UPDATE field_def SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, row.id]);
      await this.reindexHolders(tx, await this.typeIdsOfGroup(tx, row.field_group_id), [row.key]);
    });
    this.cardTypes.invalidate();
  }

  async restoreField(fieldId: string): Promise<void> {
    const row = await this.fieldRow(fieldId);
    await this.checkLabel(row.field_group_id, row.label, row.id);
    await this.db.transaction(async (tx) => {
      await tx.execute('UPDATE field_def SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), row.id]);
      await this.reindexHolders(tx, await this.typeIdsOfGroup(tx, row.field_group_id), [row.key]);
    });
    this.cardTypes.invalidate();
  }

  async deletedFields(groupKey: string): Promise<FieldDef[]> {
    const g = await this.groupRow(groupKey);
    return (await this.db.query<FieldRow>(
      'SELECT * FROM field_def WHERE field_group_id = ? AND deleted_at IS NOT NULL ORDER BY sort_order', [g.id],
    )).map(toFieldDef);
  }

  /** Live cards of these types holding a value for `fieldKey`. */
  async fieldUsage(fieldKey: string, typeKeys: string[]): Promise<number> {
    if (!typeKeys.length) return 0;
    const [{ n } = { n: 0 }] = await this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM card c JOIN card_type t ON t.id = c.card_type_id
        WHERE c.deleted_at IS NULL AND t.key IN (${typeKeys.map(() => '?').join(', ')}) AND json_type(c.data, ?) IS NOT NULL`,
      [...typeKeys, `$."${fieldKey}"`],
    );
    return n;
  }
}
