import type { SqlDriver } from '../db/driver';
import type { ChoiceConfig, ChoiceItem, ColumnDef } from '../domain/types';
import type { Clock, IdGen } from '../ids';
import { foldText, slug } from '../text';

type ItemRow = { id: string; list_key: string; key: string; label: string; sort_order: number; color: string | null };

const toItem = (r: ItemRow): ChoiceItem => ({
  id: r.id, listKey: r.list_key, key: r.key, label: r.label, sortOrder: r.sort_order, color: r.color,
});

export class ChoiceRepo {
  constructor(private readonly db: SqlDriver, private readonly ids: IdGen, private readonly clock: Clock) {}

  async items(listKey: string): Promise<ChoiceItem[]> {
    const rows = await this.db.query<ItemRow>(
      `SELECT i.id, l.key AS list_key, i.key, i.label, i.sort_order, i.color
         FROM choice_item i JOIN choice_list l ON l.id = i.choice_list_id
        WHERE l.key = ? AND i.deleted_at IS NULL
        ORDER BY i.sort_order, i.label`,
      [listKey],
    );
    return rows.map(toItem);
  }

  async allowsQuickAdd(listKey: string): Promise<boolean> {
    const [row] = await this.db.query<{ allow_quick_add: number }>(
      'SELECT allow_quick_add FROM choice_list WHERE key = ? AND deleted_at IS NULL', [listKey],
    );
    return row?.allow_quick_add === 1;
  }

  /** The choice list a field draws from; role fields use the card type's own list. */
  listKeyFor(def: ColumnDef, typeKey: string): string {
    const cfg = def.config as ChoiceConfig;
    if (cfg.listByType === 'roles') return `roles_${typeKey}`;
    if (!cfg.list) throw new Error(`Choice field ${def.key} has no list`);
    return cfg.list;
  }

  /** Adds an item by label, or returns the existing item whose label matches ignoring case/accents. */
  async quickAdd(listKey: string, label: string): Promise<ChoiceItem> {
    const clean = label.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A choice needs a label');
    return this.db.transaction(async (tx) => {
      const [list] = await tx.query<{ id: string; allow_quick_add: number }>(
        'SELECT id, allow_quick_add FROM choice_list WHERE key = ? AND deleted_at IS NULL', [listKey],
      );
      if (!list) throw new Error(`Unknown choice list: ${listKey}`);
      const fold = foldText(clean);
      const [existing] = await tx.query<ItemRow>(
        `SELECT id, ? AS list_key, key, label, sort_order, color FROM choice_item
          WHERE choice_list_id = ? AND label_fold = ? AND deleted_at IS NULL`,
        [listKey, list.id, fold],
      );
      if (existing) return toItem(existing);
      if (list.allow_quick_add !== 1) throw new Error(`The list "${listKey}" does not allow new choices`);

      const base = slug(clean) || 'item';
      const taken = new Set(
        (await tx.query<{ key: string }>('SELECT key FROM choice_item WHERE choice_list_id = ?', [list.id])).map((r) => r.key),
      );
      let key = base;
      for (let n = 2; taken.has(key); n++) key = `${base}_${n}`;
      const [{ next } = { next: 0 }] = await tx.query<{ next: number }>(
        'SELECT COALESCE(MAX(sort_order) + 1, 0) AS next FROM choice_item WHERE choice_list_id = ?', [list.id],
      );
      const id = this.ids();
      const now = this.clock();
      await tx.execute(
        `INSERT INTO choice_item (id, choice_list_id, key, label, label_fold, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, list.id, key, clean, fold, next, now, now],
      );
      return { id, listKey, key, label: clean, sortOrder: next, color: null };
    });
  }
}
