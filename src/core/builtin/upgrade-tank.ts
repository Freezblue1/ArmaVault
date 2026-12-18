import type { SqlDriver } from '../db/driver';
import type { Clock, IdGen } from '../ids';
import { LEGACY_DEFS, LEGACY_TANK } from './legacy/tank-v1';
import { TANK_GROUPS, TANK_SECTION_KEYS } from './types/tank';

/** Setting that records the upgrade has run, so it never runs twice. */
export const TANK_SECTIONS_SETTING = 'upgrade.tank_sections';

/** Where an owner's own fields go from each section the old Tank showed (Tank template design §9). */
const DESTINATION: Record<string, string> = {
  tank_offense: 'tank_s05_firepower',
  tank_defense: 'tank_s04_armor',
  tank_mobility: 'tank_s03_mobility',
  tank_crew_dims: 'tank_s02_specs',
  identity: 'tank_s01_identity',
  origin: 'tank_s01_identity',
  service: 'tank_s01_identity',
  history: 'tank_s01_identity',
  track_record: 'tank_s07_combat',
  assessment: 'tank_s11_assessment',
};
/** Old sections only Tank used: their owner fields move, and the sections are retired. */
const TANK_ONLY = ['tank_offense', 'tank_defense', 'tank_mobility', 'tank_crew_dims'];

type LinkRow = { id: string; group_id: string; key: string; is_builtin: number; sort_order: number };
type FieldRow = {
  id: string; key: string; label: string; kind: string; config: string; help: string | null;
  is_builtin: number; hidden: number; deleted_at: string | null;
};

/** The label 0.6.0 gave a built-in field, to tell an owner's rename from the default. */
function legacyLabel(sectionKey: string, fieldKey: string): string | undefined {
  return LEGACY_DEFS.groups.find((g) => g.key === sectionKey)?.fields.find((f) => f.key === fieldKey)?.label;
}

/** True when the library still shows the old Tank and the upgrade hasn't run: bootstrap snapshots first. */
export async function tankNeedsUpgrade(db: SqlDriver): Promise<boolean> {
  const [done] = await db.query<{ value: string }>('SELECT value FROM setting WHERE key = ?', [TANK_SECTIONS_SETTING]);
  if (done) return false;
  const [old] = await db.query<{ n: number }>(
    `SELECT COUNT(*) AS n FROM card_type t
       JOIN card_type_group ctg ON ctg.card_type_id = t.id AND ctg.deleted_at IS NULL
       JOIN field_group g ON g.id = ctg.field_group_id AND g.is_builtin = 1
      WHERE t.key = 'tank' AND t.is_builtin = 1 AND g.key IN (${LEGACY_TANK.groups.map(() => '?').join(', ')})`,
    [...LEGACY_TANK.groups],
  );
  return (old?.n ?? 0) > 0;
}

/**
 * Moves an existing library's Tank from the shared sections onto its twelve own sections, once.
 * Runs after `installBuiltins` (which has created the twelve and linked them). Values stay put:
 * they're stored by field key, and every moved field keeps its key. One transaction; the marker
 * is written inside it. 'fresh': nothing to move (a new library), only the marker is written.
 */
export async function upgradeTankSections(db: SqlDriver, ids: IdGen, clock: Clock): Promise<'upgraded' | 'already' | 'fresh'> {
  return db.transaction(async (tx) => {
    const [done] = await tx.query<{ value: string }>('SELECT value FROM setting WHERE key = ?', [TANK_SECTIONS_SETTING]);
    if (done) return 'already';
    const now = clock();
    const mark = () => tx.execute(
      `INSERT INTO setting (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [TANK_SECTIONS_SETTING, JSON.stringify('1'), now],
    );

    const [tank] = await tx.query<{ id: string }>("SELECT id FROM card_type WHERE key = 'tank' AND is_builtin = 1");
    const links = tank ? await tx.query<LinkRow>(
      `SELECT ctg.id, g.id AS group_id, g.key, g.is_builtin, ctg.sort_order
         FROM card_type_group ctg JOIN field_group g ON g.id = ctg.field_group_id
        WHERE ctg.card_type_id = ? AND ctg.deleted_at IS NULL ORDER BY ctg.sort_order`,
      [tank.id],
    ) : [];
    const legacy = links.filter((l) => l.is_builtin === 1 && LEGACY_TANK.groups.includes(l.key));
    if (!tank || legacy.length === 0) {
      await mark();
      return 'fresh';
    }

    const sectionId = new Map(
      (await tx.query<{ id: string; key: string }>(
        `SELECT id, key FROM field_group WHERE key IN (${TANK_SECTION_KEYS.map(() => '?').join(', ')})`, [...TANK_SECTION_KEYS],
      )).map((r) => [r.key, r.id]),
    );
    const newFields = new Map(
      (await tx.query<{ id: string; key: string }>(
        `SELECT id, key FROM field_def WHERE is_builtin = 1 AND field_group_id IN (${TANK_SECTION_KEYS.map(() => '?').join(', ')})`,
        TANK_SECTION_KEYS.map((k) => sectionId.get(k) ?? ''),
      )).map((r) => [r.key, r.id]),
    );
    const nextOrder = async (groupId: string) => (await tx.query<{ n: number }>(
      'SELECT COALESCE(MAX(sort_order) + 1, 0) AS n FROM field_def WHERE field_group_id = ?', [groupId],
    ))[0]!.n;

    for (const link of legacy) {
      const tankOnly = TANK_ONLY.includes(link.key);
      const dest = sectionId.get(DESTINATION[link.key]!);
      const fields = await tx.query<FieldRow>(
        'SELECT id, key, label, kind, config, help, is_builtin, hidden, deleted_at FROM field_def WHERE field_group_id = ? ORDER BY sort_order',
        [link.group_id],
      );
      for (const f of fields) {
        if (f.is_builtin === 1) {
          const target = newFields.get(f.key);
          if (!target || f.deleted_at) continue;
          if (f.label !== legacyLabel(link.key, f.key)) {
            await tx.execute('UPDATE field_def SET label = ?, updated_at = ? WHERE id = ?', [f.label, now, target]);
          }
          if (f.hidden === 1) await tx.execute('UPDATE field_def SET hidden = 1, updated_at = ? WHERE id = ?', [now, target]);
        } else if (dest && tankOnly) {
          await tx.execute('UPDATE field_def SET field_group_id = ?, sort_order = ?, updated_at = ? WHERE id = ?',
            [dest, await nextOrder(dest), now, f.id]);
        } else if (dest) {
          // Copied deleted too (still deleted), so the owner can restore it on Tank.
          await tx.execute(
            `INSERT INTO field_def (id, field_group_id, key, label, kind, config, help, sort_order, is_builtin, hidden, created_at, updated_at, deleted_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
             ON CONFLICT (field_group_id, key) DO NOTHING`,
            [ids(), dest, f.key, f.label, f.kind, f.config, f.help, await nextOrder(dest), f.hidden, now, now, f.deleted_at],
          );
        }
      }
      await tx.execute('UPDATE card_type_group SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, link.id]);
    }

    // Each section ends with its notes box, after any owner fields that just moved in.
    for (const g of TANK_GROUPS) {
      const notes = g.fields.at(-1)!.key;
      const groupId = sectionId.get(g.key);
      if (groupId) {
        await tx.execute('UPDATE field_def SET sort_order = ?, updated_at = ? WHERE field_group_id = ? AND key = ?',
          [await nextOrder(groupId), now, groupId, notes]);
      }
    }

    // The twelve first, in order; whatever else Tank shows (the owner's sections) after them.
    const rest = links.filter((l) => !legacy.includes(l) && !(TANK_SECTION_KEYS as readonly string[]).includes(l.key));
    const order = [...TANK_SECTION_KEYS.map((k) => links.find((l) => l.key === k)), ...rest];
    for (const [i, l] of order.entries()) {
      if (l) await tx.execute('UPDATE card_type_group SET sort_order = ?, updated_at = ? WHERE id = ?', [i, now, l.id]);
    }

    // Retire the old tank-only sections, unless something else still shows one.
    for (const key of TANK_ONLY) {
      await tx.execute(
        `UPDATE field_group SET deleted_at = ?, updated_at = ?
          WHERE key = ? AND is_builtin = 1 AND deleted_at IS NULL
            AND NOT EXISTS (SELECT 1 FROM card_type_group ctg WHERE ctg.field_group_id = field_group.id AND ctg.deleted_at IS NULL)`,
        [now, now, key],
      );
    }
    await mark();
    return 'upgraded';
  });
}
