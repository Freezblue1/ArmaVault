import type { SqlDriver, SqlValue } from '../db/driver';
import type { CardCategory, CardTypeSummary, FieldGroup } from '../domain/types';
import type { Clock, IdGen } from '../ids';
import { foldText, slug } from '../text';
import type { CardTypeRepo } from './card-type-repo';

/** The sections every vehicle-like type shares (Round B design §5). */
export const COMMON_SECTIONS = ['identity', 'origin', 'service', 'history', 'track_record', 'assessment'] as const;
const isCommon = (key: string) => (COMMON_SECTIONS as readonly string[]).includes(key);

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
    const key = uniqueKey(`${typeKey}_${g.key}`, await this.keys('field_group', tx));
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
      const groupKey = uniqueKey(`${typeKey}_${slug(clean) || 'section'}`, await this.keys('field_group', tx));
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
    await this.db.execute(
      'UPDATE card_type_group SET deleted_at = ?, updated_at = ? WHERE card_type_id = ? AND field_group_id = ? AND deleted_at IS NULL',
      [now, now, type.id, g.id],
    );
    this.cardTypes.invalidate();
  }

  async attachSection(typeKey: string, groupKey: string): Promise<void> {
    const type = await this.typeRow(typeKey);
    const g = await this.groupRow(groupKey);
    await this.db.transaction((tx) => this.attach(tx, type.id, g.id));
    this.cardTypes.invalidate();
  }

  /** Deletes an owner-made section with its fields; values stay on the cards (design §6.1). */
  async deleteSection(typeKey: string, groupKey: string): Promise<void> {
    await this.typeRow(typeKey);
    const g = await this.groupRow(groupKey);
    if (g.is_builtin === 1) throw new Error('Built-in sections can’t be deleted');
    const now = this.clock();
    await this.db.execute('UPDATE field_group SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, g.id]);
    this.cardTypes.invalidate();
  }

  async restoreSection(typeKey: string, groupKey: string): Promise<void> {
    await this.typeRow(typeKey);
    const g = await this.groupRow(groupKey);
    await this.db.execute('UPDATE field_group SET deleted_at = NULL, updated_at = ? WHERE id = ?', [this.clock(), g.id]);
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
}
