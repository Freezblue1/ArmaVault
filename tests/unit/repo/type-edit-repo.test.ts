import { describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { installBuiltins } from '../../../src/core/builtin/install';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';
import { COMMON_SECTIONS } from '../../../src/core/repo/type-edit-repo';
import type { Repositories } from '../../../src/core/repo';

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

const ship = (repos: Repositories, name = 'Ship') =>
  repos.typeEdit.createType({ name, namePlural: `${name}s`, icon: 'ship', category: 'vehicle' });

describe('types and sections', () => {
  it('creates a blank type with the common sections and a roles list', async () => {
    const { repos } = await makeTestRepos();
    const t = await ship(repos);
    expect(t.key).toBe('ship');
    expect((await repos.cardTypes.get('ship')).groups.map((g) => g.key)).toEqual([...COMMON_SECTIONS]);
    expect(await repos.choices.allowsQuickAdd('roles_ship')).toBe(true);
    expect((await repos.cardTypes.list()).find((x) => x.key === 'ship')).toMatchObject({ isBuiltin: false, name: 'Ship', category: 'vehicle' });
  });

  it('copies a type’s own sections and shares the common ones', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Helicopter', namePlural: 'Helicopters', icon: 'helicopter', category: 'vehicle', startFrom: 'aircraft' });
    const heli = await repos.cardTypes.get('helicopter');
    const air = await repos.cardTypes.get('aircraft');
    expect(heli.groups.slice(0, 6).map((g) => g.key)).toEqual([...COMMON_SECTIONS]);
    expect(heli.groups.slice(0, 6).map((g) => g.id)).toEqual(air.groups.slice(0, 6).map((g) => g.id));
    const own = air.groups.filter((g) => !(COMMON_SECTIONS as readonly string[]).includes(g.key));
    const copies = heli.groups.slice(6);
    expect(copies.map((g) => g.key)).toEqual(own.map((g) => `helicopter_${g.key}`));
    copies.forEach((c, i) => {
      expect(c.copiedFrom).toBe(own[i]!.key);
      expect(c.label).toBe(own[i]!.label);
      expect(c.isBuiltin).toBe(false);
      expect(c.fields.map((f) => [f.key, f.kind, f.config])).toEqual(own[i]!.fields.map((f) => [f.key, f.kind, f.config]));
      expect(c.fields.every((f) => !f.isBuiltin)).toBe(true);
    });
  });

  it('a copy of a copy points at the root section', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Helicopter', namePlural: 'Helicopters', icon: 'helicopter', category: 'vehicle', startFrom: 'aircraft' });
    await repos.typeEdit.createType({ name: 'Gunship', namePlural: 'Gunships', icon: 'helicopter', category: 'vehicle', startFrom: 'helicopter' });
    const perf = (await repos.cardTypes.get('gunship')).groups.find((g) => g.label === 'Performance')!;
    expect(perf.copiedFrom).toBe('aircraft_performance');
  });

  it('makes keys unique and refuses duplicate names', async () => {
    const { repos } = await makeTestRepos();
    await expect(ship(repos, 'Tank')).rejects.toThrow('A type called "Tank" already exists');
    await ship(repos);
    await repos.typeEdit.deleteType('ship');
    expect((await ship(repos)).key).toBe('ship_2');
  });

  it('refuses to delete built-in types and types with cards', async () => {
    const { repos } = await makeTestRepos();
    await expect(repos.typeEdit.deleteType('tank')).rejects.toThrow('Built-in types can’t be deleted');
    await ship(repos);
    const card = await repos.cards.create({ typeKey: 'ship', name: 'Yamato' });
    await expect(repos.typeEdit.deleteType('ship')).rejects.toThrow('Ship still has 1 card. Move or delete it first.');
    await repos.cards.create({ typeKey: 'ship', name: 'Musashi' });
    await expect(repos.typeEdit.deleteType('ship')).rejects.toThrow('Ship still has 2 cards. Move or delete them first.');
    await repos.cards.softDelete(card.id);
    expect(await repos.typeEdit.cardCount('ship')).toBe(2);
  });

  it('deletes an empty custom type with its own sections and roles list', async () => {
    const { repos } = await makeTestRepos();
    await ship(repos);
    await repos.typeEdit.addSection('ship', 'Armament');
    await repos.typeEdit.deleteType('ship');
    expect((await repos.cardTypes.list()).map((t) => t.key)).not.toContain('ship');
    await expect(repos.choices.allowsQuickAdd('roles_ship')).resolves.toBe(false);
    expect((await repos.cardTypes.get('tank')).groups.map((g) => g.key)).toContain('origin');
  });

  it('adds, renames, moves and deletes an owner section', async () => {
    const { repos } = await makeTestRepos();
    await ship(repos);
    const g = await repos.typeEdit.addSection('ship', 'Armament');
    expect(g.key).toBe('ship_armament');
    expect((await repos.cardTypes.get('ship')).groups.at(-1)!.key).toBe('ship_armament');
    await repos.typeEdit.moveSection('ship', 'ship_armament', 0);
    expect((await repos.cardTypes.get('ship')).groups[0]!.key).toBe('ship_armament');
    await repos.typeEdit.renameSection('origin', 'Provenance');
    expect((await repos.cardTypes.get('tank')).groups.find((x) => x.key === 'origin')!.label).toBe('Provenance');
    await repos.typeEdit.deleteSection('ship', 'ship_armament');
    expect((await repos.cardTypes.get('ship')).groups.map((x) => x.key)).not.toContain('ship_armament');
    expect(await repos.typeEdit.deletedSections('ship')).toEqual([{ key: 'ship_armament', label: 'Armament' }]);
    await repos.typeEdit.restoreSection('ship', 'ship_armament');
    expect((await repos.cardTypes.get('ship')).groups[0]!.key).toBe('ship_armament');
    await expect(repos.typeEdit.deleteSection('tank', 'origin')).rejects.toThrow('Built-in sections can’t be deleted');
  });

  it('detaches and re-attaches common sections on custom types only', async () => {
    const { repos } = await makeTestRepos();
    await ship(repos);
    await repos.typeEdit.detachSection('ship', 'track_record');
    expect((await repos.cardTypes.get('ship')).groups.map((g) => g.key)).not.toContain('track_record');
    await repos.typeEdit.attachSection('ship', 'track_record');
    expect((await repos.cardTypes.get('ship')).groups.map((g) => g.key)).toContain('track_record');
    await expect(repos.typeEdit.detachSection('tank', 'origin')).rejects.toThrow('Built-in types keep their built-in sections');
  });

  it('lists the types using a section', async () => {
    const { repos } = await makeTestRepos();
    const names = (await repos.typeEdit.typesUsingSection('origin')).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['Tank', 'Aircraft', 'Gun', 'Engine']));
    expect(names).not.toContain('Conflict');
  });
});
