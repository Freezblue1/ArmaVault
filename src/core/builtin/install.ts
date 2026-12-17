import type { SqlDriver } from '../db/driver';
import type { Clock, IdGen } from '../ids';
import { foldText } from '../text';
import { CURRENT_DEFS, type BuiltinDefs } from './index';
import { BUILTIN_RELATION_TYPES } from './relation-types';

/** The row holding this key, and whether it is built-in (an owner-made row is never adopted). */
async function rowByKey(db: SqlDriver, table: string, key: string): Promise<{ id: string; owned: boolean } | undefined> {
  const [row] = await db.query<{ id: string; is_builtin: number }>(`SELECT id, is_builtin FROM ${table} WHERE key = ?`, [key]);
  return row && { id: row.id, owned: row.is_builtin !== 1 };
}

/**
 * Installs or upgrades built-in choice lists, field groups, fields and card types, matching by
 * key. Missing records are inserted. Existing built-in fields get their kind and config from code
 * (code owns their structure) but keep the user's label, hidden flag and order. User-added
 * records are never touched: a built-in whose key an owner's record already holds is skipped.
 * `defs` defaults to this version's definitions (tests pass older ones to build an old library).
 */
export async function installBuiltins(db: SqlDriver, ids: IdGen, clock: Clock, defs: BuiltinDefs = CURRENT_DEFS): Promise<void> {
  await db.transaction(async (tx) => {
    const now = clock();

    for (const list of defs.lists) {
      const found = await rowByKey(tx, 'choice_list', list.key);
      if (found?.owned) continue;
      let listId = found?.id;
      if (!listId) {
        listId = ids();
        await tx.execute(
          `INSERT INTO choice_list (id, key, name, allow_quick_add, is_builtin, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`,
          [listId, list.key, list.name, list.allowQuickAdd ? 1 : 0, now, now],
        );
      }
      for (const [i, item] of list.items.entries()) {
        await tx.execute(
          `INSERT INTO choice_item (id, choice_list_id, key, label, label_fold, sort_order, color, is_builtin, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT (choice_list_id, key) DO NOTHING`,
          [ids(), listId, item.key, item.label, foldText(item.label), i, item.color ?? null, now, now],
        );
      }
    }

    for (const [gi, group] of defs.groups.entries()) {
      const found = await rowByKey(tx, 'field_group', group.key);
      if (found?.owned) continue;
      let groupId = found?.id;
      if (!groupId) {
        groupId = ids();
        await tx.execute(
          `INSERT INTO field_group (id, key, label, sort_order, is_builtin, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`,
          [groupId, group.key, group.label, gi, now, now],
        );
      }
      for (const [fi, field] of group.fields.entries()) {
        await tx.execute(
          `INSERT INTO field_def (id, field_group_id, key, label, kind, config, help, sort_order, is_builtin, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT (field_group_id, key) DO UPDATE SET
             kind = excluded.kind, config = excluded.config, help = excluded.help, updated_at = excluded.updated_at
           WHERE field_def.is_builtin = 1 AND (field_def.kind <> excluded.kind OR field_def.config <> excluded.config
             OR IFNULL(field_def.help, '') <> IFNULL(excluded.help, ''))`,
          [ids(), groupId, field.key, field.label, field.kind, JSON.stringify(field.config), field.help ?? null, fi, now, now],
        );
      }
    }

    for (const [ri, rt] of BUILTIN_RELATION_TYPES.entries()) {
      await tx.execute(
        `INSERT INTO relation_type (id, key, label, inverse_label, symmetric, category, lineage, is_builtin, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
         ON CONFLICT (key) DO NOTHING`,
        [ids(), rt.key, rt.label, rt.inverseLabel, rt.inverseLabel === null ? 1 : 0, rt.category, rt.lineage, ri, now, now],
      );
    }

    for (const [ti, type] of defs.types.entries()) {
      const found = await rowByKey(tx, 'card_type', type.key);
      if (found?.owned) continue;
      let typeId = found?.id;
      if (!typeId) {
        typeId = ids();
        await tx.execute(
          `INSERT INTO card_type (id, key, name, name_plural, icon, category, is_builtin, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
          [typeId, type.key, type.name, type.namePlural, type.icon, type.category, ti, now, now],
        );
      }
      for (const [i, groupKey] of type.groups.entries()) {
        const group = await rowByKey(tx, 'field_group', groupKey);
        if (group?.owned) continue;
        const groupId = group?.id;
        if (!groupId) throw new Error(`Built-in type ${type.key} references unknown group ${groupKey}`);
        await tx.execute(
          `INSERT INTO card_type_group (id, card_type_id, field_group_id, sort_order, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (card_type_id, field_group_id) DO NOTHING`,
          [ids(), typeId, groupId, i, now, now],
        );
      }
    }
  });
}
