import { describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { installBuiltins } from '../../../src/core/builtin/install';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';
import { COMMON_SECTIONS } from '../../../src/core/repo/type-edit-repo';
import type { Repositories } from '../../../src/core/repo';
import { defaultPrecision, defaultUnits } from '../../../src/core/units/prefs';

describe('type storage', () => {
  it('reads copied_from and tile_fields', async () => {
    const { db, repos } = await makeTestRepos();
    await db.execute("UPDATE field_group SET copied_from = 'aircraft_performance' WHERE key = 'tank_s03_mobility'");
    await db.execute(`UPDATE card_type SET tile_fields = '["crew"]' WHERE key = 'tank'`);
    repos.cardTypes.invalidate();
    const tank = await repos.cardTypes.get('tank');
    const mobility = tank.groups.find((g) => g.key === 'tank_s03_mobility')!;
    expect(mobility.copiedFrom).toBe('aircraft_performance');
    expect(mobility.isBuiltin).toBe(true);
    expect(tank.groups.find((g) => g.key === 'tank_s01_identity')!.copiedFrom).toBeNull();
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
    expect(copies.map((g) => g.key)).toEqual(own.map((g) => `c_helicopter_${g.key}`));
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
    expect((await repos.cardTypes.get('aircraft')).groups.map((g) => g.key)).toContain('origin');
  });

  it('adds, renames, moves and deletes an owner section', async () => {
    const { repos } = await makeTestRepos();
    await ship(repos);
    const g = await repos.typeEdit.addSection('ship', 'Armament');
    expect(g.key).toBe('c_ship_armament');
    expect((await repos.cardTypes.get('ship')).groups.at(-1)!.key).toBe('c_ship_armament');
    await repos.typeEdit.moveSection('ship', 'c_ship_armament', 0);
    expect((await repos.cardTypes.get('ship')).groups[0]!.key).toBe('c_ship_armament');
    await repos.typeEdit.renameSection('origin', 'Provenance');
    expect((await repos.cardTypes.get('aircraft')).groups.find((x) => x.key === 'origin')!.label).toBe('Provenance');
    await repos.typeEdit.deleteSection('ship', 'c_ship_armament');
    expect((await repos.cardTypes.get('ship')).groups.map((x) => x.key)).not.toContain('c_ship_armament');
    expect(await repos.typeEdit.deletedSections('ship')).toEqual([{ key: 'c_ship_armament', label: 'Armament' }]);
    await repos.typeEdit.restoreSection('ship', 'c_ship_armament');
    expect((await repos.cardTypes.get('ship')).groups[0]!.key).toBe('c_ship_armament');
    await expect(repos.typeEdit.deleteSection('tank', 'tank_s01_identity')).rejects.toThrow('Built-in sections can’t be deleted');
  });

  it('detaches and re-attaches common sections on custom types only', async () => {
    const { repos } = await makeTestRepos();
    await ship(repos);
    await repos.typeEdit.detachSection('ship', 'track_record');
    expect((await repos.cardTypes.get('ship')).groups.map((g) => g.key)).not.toContain('track_record');
    await repos.typeEdit.attachSection('ship', 'track_record');
    expect((await repos.cardTypes.get('ship')).groups.map((g) => g.key)).toContain('track_record');
    await expect(repos.typeEdit.detachSection('aircraft', 'origin')).rejects.toThrow('Built-in types keep their built-in sections');
  });

  it('offers Tank none of the shared sections back', async () => {
    const { repos } = await makeTestRepos();
    await ship(repos);
    const six = ['identity', 'origin', 'service', 'history', 'track_record', 'assessment'];
    expect(await repos.typeEdit.sharedSectionsFor('tank')).toEqual([]);
    expect(await repos.typeEdit.sharedSectionsFor('aircraft')).toEqual(six);
    expect(await repos.typeEdit.sharedSectionsFor('ship')).toEqual(six);
    await expect(repos.typeEdit.attachSection('tank', 'origin')).rejects.toThrow('Tank has its own sections for these.');
    expect((await repos.cardTypes.get('tank')).groups.map((g) => g.key)).not.toContain('origin');
  });

  it('offers a type started from Tank none of the shared sections', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Tank destroyer', namePlural: 'Tank destroyers', icon: 'tank', category: 'vehicle', startFrom: 'tank' });
    expect(await repos.typeEdit.sharedSectionsFor('tank_destroyer')).toEqual([]);
    await expect(repos.typeEdit.attachSection('tank_destroyer', 'origin')).rejects.toThrow('Tank destroyer has its own sections for these.');
  });

  it('still offers Gun, Engine and Conflict the shared sections they don’t show', async () => {
    const { repos } = await makeTestRepos();
    expect(await repos.typeEdit.sharedSectionsFor('gun')).toContain('track_record');
    expect(await repos.typeEdit.sharedSectionsFor('engine')).toContain('track_record');
    expect(await repos.typeEdit.sharedSectionsFor('conflict')).toEqual(['identity', 'origin', 'service', 'history', 'track_record', 'assessment']);
    await repos.typeEdit.attachSection('gun', 'track_record');
    expect((await repos.cardTypes.get('gun')).groups.map((g) => g.key)).toContain('track_record');
  });

  it('lists the types using a section', async () => {
    const { repos } = await makeTestRepos();
    const names = (await repos.typeEdit.typesUsingSection('origin')).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['Aircraft', 'Gun', 'Engine']));
    expect(names).not.toContain('Conflict');
    expect(names).not.toContain('Tank');
  });
});

const length = { quantity: 'length' as const, unit: { metric: 'mm', imperial: 'in' } };

async function shipWithArmament(repos: Repositories) {
  await ship(repos);
  await repos.typeEdit.addSection('ship', 'Armament');
}
const fieldOf = async (repos: Repositories, typeKey: string, key: string) =>
  (await repos.cardTypes.get(typeKey)).groups.flatMap((g) => g.fields).find((f) => f.key === key);

describe('fields', () => {
  it('adds a number field with a c_ key, default units and order', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    const f = await repos.typeEdit.addField('c_ship_armament', { label: 'Main battery calibre', kind: 'number', config: length });
    expect(f).toMatchObject({ key: 'c_main_battery_calibre', isBuiltin: false, label: 'Main battery calibre' });
    expect(f.config).toMatchObject({ quantity: 'length', unit: { metric: 'mm', imperial: 'in' }, precision: defaultPrecision('length') });
    const g = (await repos.cardTypes.get('ship')).groups.find((x) => x.key === 'c_ship_armament')!;
    expect(g.fields.at(-1)!.key).toBe('c_main_battery_calibre');
    await expect(repos.typeEdit.addField('c_ship_armament', { label: 'main battery CALIBRE', kind: 'number', config: length }))
      .rejects.toThrow('Another field on Ship is already called "Main battery calibre"');
    expect(defaultUnits('speed')).toEqual({ metric: 'km_h', imperial: 'mph' });
  });

  it('refuses a label already used on another type of the section', async () => {
    const { repos } = await makeTestRepos();
    await expect(repos.typeEdit.addField('origin', { label: 'crew', kind: 'number', config: { quantity: 'count', unit: { metric: 'count', imperial: 'count' } } }))
      .rejects.toThrow('Another field on Aircraft is already called "Crew"');
  });

  it('keeps keys unique against deleted fields', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    const a = await repos.typeEdit.addField('c_ship_armament', { label: 'Rotor diameter', kind: 'number', config: length });
    await repos.typeEdit.deleteField(a.id);
    const b = await repos.typeEdit.addField('c_ship_armament', { label: 'Rotor diameter', kind: 'number', config: length });
    expect(b.key).toBe('c_rotor_diameter_2');
  });

  it('updates labels and settings but not kind or measures', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    const f = await repos.typeEdit.addField('c_ship_armament', { label: 'Calibre', kind: 'number', config: length });
    await repos.typeEdit.updateField(f.id, { label: 'Gun calibre', help: 'Largest gun', config: { precision: 0, better: 'higher' } });
    expect(await fieldOf(repos, 'ship', f.key)).toMatchObject({ label: 'Gun calibre', help: 'Largest gun', config: { precision: 0, better: 'higher', quantity: 'length' } });
    await expect(repos.typeEdit.updateField(f.id, { config: { quantity: 'mass' } })).rejects.toThrow('What a field measures can’t change');
    const crew = (await fieldOf(repos, 'tank', 'crew'))!;
    await repos.typeEdit.updateField(crew.id, { label: 'Crew size', hidden: true });
    expect(await fieldOf(repos, 'tank', 'crew')).toMatchObject({ label: 'Crew size', hidden: true });
    await expect(repos.typeEdit.updateField(crew.id, { help: 'x' })).rejects.toThrow('Built-in fields keep their settings');
    await expect(repos.typeEdit.updateField(crew.id, { config: { precision: 1 } })).rejects.toThrow('Built-in fields keep their settings');
  });

  it('refuses tables inside owner tables and keys their columns', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    await expect(repos.typeEdit.addField('c_ship_armament', {
      label: 'Turrets', kind: 'rows', config: { columns: [{ key: '', label: 'Guns', kind: 'rows', config: { columns: [] } }] },
    })).rejects.toThrow('A table can’t contain another table');
    const t = await repos.typeEdit.addField('c_ship_armament', {
      label: 'Turrets', kind: 'rows',
      config: { columns: [{ key: '', label: 'Name', kind: 'text', config: {} }, { key: '', label: 'Name', kind: 'number', config: length }] },
    });
    expect((t.config as { columns: { key: string }[] }).columns.map((c) => c.key)).toEqual(['c_name', 'c_name_2']);
  });

  it('deletes and restores a field keeping its values', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    await repos.typeEdit.addField('c_ship_armament', { label: 'Displacement', kind: 'number', config: { quantity: 'mass', unit: { metric: 't', imperial: 'short_ton' } } });
    const f = await repos.typeEdit.addField('c_ship_armament', { label: 'Main battery calibre', kind: 'number', config: length });
    const card = await repos.cards.create({ typeKey: 'ship', name: 'Yamato', data: { c_main_battery_calibre: { v: 0.46 } } });
    expect(await repos.typeEdit.fieldUsage('c_main_battery_calibre', ['ship'])).toBe(1);
    await repos.typeEdit.deleteField(f.id);
    expect(await fieldOf(repos, 'ship', f.key)).toBeUndefined();
    expect((await repos.typeEdit.deletedFields('c_ship_armament')).map((x) => x.key)).toEqual(['c_main_battery_calibre']);
    expect((await repos.cards.get(card.id))!.data.c_main_battery_calibre).toEqual({ v: 0.46 });
    await repos.typeEdit.restoreField(f.id);
    const g = (await repos.cardTypes.get('ship')).groups.find((x) => x.key === 'c_ship_armament')!;
    expect(g.fields.map((x) => x.key)).toEqual(['c_displacement', 'c_main_battery_calibre']);
  });

  it('refuses to delete built-in fields', async () => {
    const { repos } = await makeTestRepos();
    const crew = (await fieldOf(repos, 'tank', 'crew'))!;
    await expect(repos.typeEdit.deleteField(crew.id)).rejects.toThrow('Built-in fields can’t be deleted; hide them instead');
  });

  it('moves fields within a section', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    await repos.typeEdit.addField('c_ship_armament', { label: 'A', kind: 'text', config: {} });
    const b = await repos.typeEdit.addField('c_ship_armament', { label: 'B', kind: 'text', config: {} });
    await repos.typeEdit.moveField(b.id, 0);
    const g = (await repos.cardTypes.get('ship')).groups.find((x) => x.key === 'c_ship_armament')!;
    expect(g.fields.map((x) => x.label)).toEqual(['B', 'A']);
  });

  it('checks choice lists and link targets', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    await expect(repos.typeEdit.addField('c_ship_armament', { label: 'Hull', kind: 'choice', config: { list: 'nope' } })).rejects.toThrow('Unknown choice list: nope');
    await expect(repos.typeEdit.addField('c_ship_armament', { label: 'Guns', kind: 'reference', config: { targetTypes: [] } })).rejects.toThrow('Pick at least one card type to link to');
    const ref = await repos.typeEdit.addField('c_ship_armament', { label: 'Guns', kind: 'reference', config: { targetTypes: ['gun'], multi: true } });
    expect(ref.config).toEqual({ targetTypes: ['gun'], multi: true });
  });
});

describe('editor helpers', () => {
  it('counts live cards holding any value in a section', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    const a = await repos.typeEdit.addField('c_ship_armament', { label: 'Guns fitted', kind: 'number', config: length });
    const b = await repos.typeEdit.addField('c_ship_armament', { label: 'Torpedo tubes', kind: 'text', config: {} });
    await repos.cards.create({ typeKey: 'ship', name: 'A', data: { [a.key]: { v: 1 }, [b.key]: { v: 'x' } } });
    await repos.cards.create({ typeKey: 'ship', name: 'B', data: { [b.key]: { v: 'y' } } });
    const gone = await repos.cards.create({ typeKey: 'ship', name: 'C', data: { [a.key]: { v: 2 } } });
    await repos.cards.softDelete(gone.id);
    await repos.cards.create({ typeKey: 'ship', name: 'D' });
    expect(await repos.typeEdit.sectionUsage('c_ship_armament', ['ship'])).toBe(2);
  });

  it('names the common sections', async () => {
    const { repos } = await makeTestRepos();
    const common = await repos.typeEdit.commonSections();
    expect(common.map((c) => c.key)).toEqual([...COMMON_SECTIONS]);
    expect(common.find((c) => c.key === 'origin')!.label).toBe('Origin');
  });
});

describe('review fixes', () => {
  it('refuses to change whether an existing field holds several values', async () => {
    const { repos } = await makeTestRepos();
    await shipWithArmament(repos);
    const f = await repos.typeEdit.addField('c_ship_armament', { label: 'Yard', kind: 'choice', config: { list: 'manufacturers' } });
    await expect(repos.typeEdit.updateField(f.id, { config: { multi: true } })).rejects.toThrow('Whether a field holds several values can’t change');
    const m = await repos.typeEdit.addField('c_ship_armament', { label: 'Yards', kind: 'choice', config: { list: 'manufacturers', multi: true } });
    await expect(repos.typeEdit.updateField(m.id, { config: { multi: false } })).rejects.toThrow('Whether a field holds several values can’t change');
    await repos.typeEdit.updateField(m.id, { config: { multi: true } });
  });
});
