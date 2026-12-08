import { describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { installBuiltins } from '../../../src/core/builtin/install';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';

describe('type storage', () => {
  it('reads copied_from and tile_fields', async () => {
    const { db, repos } = await makeTestRepos();
    await db.execute("UPDATE field_group SET copied_from = 'aircraft_performance' WHERE key = 'tank_mobility'");
    await db.execute(`UPDATE card_type SET tile_fields = '["crew"]' WHERE key = 'tank'`);
    repos.cardTypes.invalidate();
    const tank = await repos.cardTypes.get('tank');
    const mobility = tank.groups.find((g) => g.key === 'tank_mobility')!;
    expect(mobility.copiedFrom).toBe('aircraft_performance');
    expect(mobility.isBuiltin).toBe(true);
    expect(tank.groups.find((g) => g.key === 'origin')!.copiedFrom).toBeNull();
    expect(tank.tileFields).toEqual(['crew']);
    expect((await repos.cardTypes.get('aircraft')).tileFields).toBeNull();
    expect((await repos.cardTypes.list()).find((t) => t.key === 'tank')!.tileFields).toEqual(['crew']);
  });

  it('installer keeps owner edits', async () => {
    const { db, repos } = await makeTestRepos();
    await db.execute("UPDATE card_type SET name = 'Panzer' WHERE key = 'tank'");
    await db.execute("UPDATE field_def SET hidden = 1 WHERE key = 'crew'");
    await db.execute(
      `UPDATE choice_item SET deleted_at = '2026-01-01T00:00:00.000Z'
        WHERE key = 'he' AND choice_list_id = (SELECT id FROM choice_list WHERE key = 'ammo_types')`,
    );
    await db.execute(
      "INSERT INTO field_group (id, key, label, sort_order, is_builtin, created_at, updated_at) VALUES ('g-x', 'x_notes', 'Notes', 99, 0, 'now', 'now')",
    );
    await db.execute(
      `INSERT INTO card_type_group (id, card_type_id, field_group_id, sort_order, created_at, updated_at)
       VALUES ('ctg-x', (SELECT id FROM card_type WHERE key = 'tank'), 'g-x', 99, 'now', 'now')`,
    );
    await installBuiltins(db, defaultIdGen, defaultClock);
    repos.cardTypes.invalidate();
    const tank = await repos.cardTypes.get('tank');
    expect(tank.name).toBe('Panzer');
    expect(tank.groups.flatMap((g) => g.fields).find((f) => f.key === 'crew')!.hidden).toBe(true);
    expect((await repos.choices.items('ammo_types')).map((i) => i.key)).not.toContain('he');
    expect(tank.groups.map((g) => g.key)).toContain('x_notes');
  });
});
