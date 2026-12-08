import { describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';
import type { LibraryQuery } from '../../../src/core/search/query-types';
import { NodeSqlDriver } from '../../../src/platform/node/node-driver';
import { runMigrations } from '../../../src/core/db/migrate';
import { MIGRATIONS } from '../../../src/core/db/migrations';
import { installBuiltins } from '../../../src/core/builtin/install';
import { BUILTIN_CHOICE_LISTS, BUILTIN_GROUPS } from '../../../src/core/builtin';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';

const count = { quantity: 'count', unit: { metric: 'count', imperial: 'count' } } as const;
const byName = { path: '$name', dir: 'asc' } as const;

async function shipWithHullNumber(repos: Repositories) {
  await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
  const hull = await repos.typeEdit.addSection('ship', 'Hull');
  const field = await repos.typeEdit.addField(hull.key, { label: 'Hull number', kind: 'number', config: count });
  const card = await repos.cards.create({ typeKey: 'ship', name: 'Bismarck', data: { [field.key]: { v: 5 } } });
  return { hull, field, card };
}

describe('deleted and restored fields stay in step with the index', () => {
  it('finds a restored value even after the card was saved while the field was deleted', async () => {
    const { repos } = await makeTestRepos();
    const { field, card } = await shipWithHullNumber(repos);
    const q: LibraryQuery = { conditions: [{ kind: 'number', paths: [field.key], min: 1 }], sort: byName };
    await repos.typeEdit.deleteField(field.id);
    await repos.cards.rename(card.id, 'Bismarck (1939)');
    await repos.typeEdit.restoreField(field.id);
    expect((await repos.library.search(q)).total).toBe(1);
  });

  it('a field deleted on one type no longer matches that type’s cards', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Helicopter', namePlural: 'Helicopters', icon: 'helicopter', category: 'vehicle', startFrom: 'aircraft' });
    await repos.cards.create({ typeKey: 'helicopter', name: 'Mi-24', data: { max_speed: { v: 93 } } });
    await repos.cards.create({ typeKey: 'aircraft', name: 'Fw 190', data: { max_speed: { v: 180 } } });
    const speed = (await repos.cardTypes.get('helicopter')).groups.flatMap((g) => g.fields).find((f) => f.key === 'max_speed')!;
    const q: LibraryQuery = { conditions: [{ kind: 'number', paths: ['max_speed'], min: 1 }], sort: byName };
    await repos.typeEdit.deleteField(speed.id);
    expect((await repos.library.search(q)).items.map((i) => i.name)).toEqual(['Fw 190']);
    await repos.typeEdit.restoreField(speed.id);
    expect((await repos.library.search(q)).items.map((i) => i.name)).toEqual(['Fw 190', 'Mi-24']);
  });

  it('a deleted field’s value is not offered to tiles or table columns', async () => {
    const { repos } = await makeTestRepos();
    const { field } = await shipWithHullNumber(repos);
    await repos.typeEdit.updateType('ship', { tileFields: [field.key] });
    await repos.typeEdit.deleteField(field.id);
    const res = await repos.library.search({ conditions: [], sort: byName }, undefined, [field.key]);
    expect(res.items.find((i) => i.name === 'Bismarck')!.values).not.toHaveProperty(field.key);
  });

  it('a deleted section and a removed shared section drop and restore their values the same way', async () => {
    const { repos } = await makeTestRepos();
    const { hull, field } = await shipWithHullNumber(repos);
    const q: LibraryQuery = { conditions: [{ kind: 'number', paths: [field.key], min: 1 }], sort: byName };
    await repos.typeEdit.deleteSection('ship', hull.key);
    expect((await repos.library.search({ ...q, conditions: [{ kind: 'type', anyOf: ['ship'] }] })).total).toBe(1);
    await repos.typeEdit.restoreSection('ship', hull.key);
    expect((await repos.library.search(q)).total).toBe(1);

    await repos.cards.create({ typeKey: 'ship', name: 'Tirpitz', data: { number_built: { v: 2 } } });
    const built: LibraryQuery = { conditions: [{ kind: 'number', paths: ['number_built'], min: 1 }, { kind: 'type', anyOf: ['ship'] }], sort: byName };
    expect((await repos.library.search(built)).total).toBe(1);
    const section = (await repos.cardTypes.get('ship')).groups.find((g) => g.fields.some((f) => f.key === 'number_built'))!;
    await repos.typeEdit.detachSection('ship', section.key);
    expect((await repos.library.search(built)).total).toBe(0);
    await repos.typeEdit.attachSection('ship', section.key);
    expect((await repos.library.search(built)).total).toBe(1);
  });

  it('deleting the samples keeps a sample choice item that a deleted field still holds', async () => {
    const { repos } = await makeTestRepos();
    await repos.maintenance.loadSamples();
    const item = (await repos.choices.items('manufacturers')).find((i) => i.label === 'Focke-Wulf')!;
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    const yard = await repos.typeEdit.addField(hull.key, { label: 'Yard', kind: 'choice', config: { list: 'manufacturers' } });
    await repos.cards.create({ typeKey: 'ship', name: 'Mine', data: { [yard.key]: { v: item.key } } });
    await repos.typeEdit.deleteField(yard.id);
    await repos.maintenance.deleteSamples();
    await repos.typeEdit.restoreField(yard.id);
    expect((await repos.choices.items('manufacturers')).map((i) => i.key)).toContain(item.key);
  });
});

describe('merging reaches deleted fields', () => {
  it('counts and rewrites a value held by a deleted field, so restoring it shows the kept item', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    const yard = await repos.typeEdit.addField(hull.key, { label: 'Yard', kind: 'choice', config: { list: 'manufacturers' } });
    const bv = await repos.choices.quickAdd('manufacturers', 'Blohm & Voss');
    const b = await repos.choices.quickAdd('manufacturers', 'Blohm');
    const card = await repos.cards.create({ typeKey: 'ship', name: 'Bismarck', data: { [yard.key]: { v: bv.key } } });
    await repos.typeEdit.deleteField(yard.id);

    expect((await repos.choices.usage('manufacturers'))[bv.key]).toBe(1);
    expect(await repos.choices.removalImpact(bv.id)).toEqual({ cards: 1, smartCollections: 0 });
    expect(await repos.choices.merge(bv.id, b.id)).toEqual({ cards: 1, smartCollections: 0 });
    await repos.typeEdit.restoreField(yard.id);
    expect((await repos.cards.get(card.id))!.data[yard.key]).toEqual({ v: b.key });
  });

  it('also reaches a deleted section’s fields', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const hull = await repos.typeEdit.addSection('ship', 'Hull');
    const yard = await repos.typeEdit.addField(hull.key, { label: 'Yard', kind: 'choice', config: { list: 'manufacturers', multi: true } });
    const x = await repos.choices.quickAdd('manufacturers', 'X');
    const card = await repos.cards.create({ typeKey: 'ship', name: 'Bismarck', data: { [yard.key]: { v: [x.key] } } });
    await repos.typeEdit.deleteSection('ship', hull.key);
    expect(await repos.choices.removeItem(x.id)).toEqual({ cards: 1, smartCollections: 0 });
    expect((await repos.cards.get(card.id))!.data).not.toHaveProperty(yard.key);
  });
});

describe('removed table columns', () => {
  async function shipWithGuns(repos: Repositories) {
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const arm = await repos.typeEdit.addSection('ship', 'Guns');
    const guns = await repos.typeEdit.addField(arm.key, {
      label: 'Guns', kind: 'rows',
      config: { columns: [{ key: '', label: 'Mount', kind: 'text', config: {} }, { key: '', label: 'Count', kind: 'number', config: count }] },
    });
    const cols = (guns.config as { columns: { key: string; label: string }[] }).columns;
    const card = await repos.cards.create({
      typeKey: 'ship', name: 'Bismarck',
      data: { [guns.key]: { v: [{ _id: 'r1', [cols[0]!.key]: { v: 'Turret A' }, [cols[1]!.key]: { v: 2 } }] } },
    });
    return { guns, cols, card };
  }
  const columnsOf = async (repos: Repositories, id: string) => {
    const f = (await repos.cardTypes.get('ship')).groups.flatMap((g) => g.fields).find((x) => x.id === id)!;
    return f.config as { columns: { key: string; label: string }[]; deletedColumns?: { key: string; label: string }[] };
  };

  it('keeps a removed column restorable and never hands its key to a new column', async () => {
    const { repos } = await makeTestRepos();
    const { guns, cols } = await shipWithGuns(repos);
    const q: LibraryQuery = { conditions: [{ kind: 'row', rows: guns.key, where: [{ kind: 'number', paths: [cols[1]!.key], min: 1 }] }], sort: byName };
    await repos.typeEdit.updateField(guns.id, { config: { columns: [cols[0]!] } as never });
    expect((await columnsOf(repos, guns.id)).deletedColumns?.map((c) => c.key)).toEqual([cols[1]!.key]);
    expect((await repos.library.search(q)).total).toBe(0);

    await repos.typeEdit.updateField(guns.id, { config: { columns: [cols[0]!, { key: '', label: 'Count', kind: 'number', config: count }] } as never });
    const after = await columnsOf(repos, guns.id);
    expect(after.columns[1]!.key).not.toBe(cols[1]!.key);

    await repos.typeEdit.updateField(guns.id, { config: { columns: [cols[0]!, after.deletedColumns![0]!] } as never });
    const restored = await columnsOf(repos, guns.id);
    expect(restored.columns.map((c) => c.key)).toEqual([cols[0]!.key, cols[1]!.key]);
    expect(restored.deletedColumns?.map((c) => c.key)).toEqual([after.columns[1]!.key]);
    expect((await repos.library.search(q)).total).toBe(1);
  });

  it('a merge reaches a removed choice column', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    const arm = await repos.typeEdit.addSection('ship', 'Guns');
    const guns = await repos.typeEdit.addField(arm.key, {
      label: 'Guns', kind: 'rows',
      config: { columns: [{ key: '', label: 'Mount', kind: 'text', config: {} }, { key: '', label: 'Maker', kind: 'choice', config: { list: 'manufacturers' } }] },
    });
    const cols = (guns.config as { columns: { key: string }[] }).columns;
    const kr = await repos.choices.quickAdd('manufacturers', 'Krupp AG');
    const k = await repos.choices.quickAdd('manufacturers', 'Krupp');
    const card = await repos.cards.create({ typeKey: 'ship', name: 'Bismarck', data: { [guns.key]: { v: [{ _id: 'r1', [cols[1]!.key]: { v: kr.key } }] } } });
    await repos.typeEdit.updateField(guns.id, { config: { columns: [cols[0]!] } as never });
    expect((await repos.choices.usage('manufacturers'))[kr.key]).toBe(1);
    expect(await repos.choices.merge(kr.id, k.id)).toEqual({ cards: 1, smartCollections: 0 });
    const rows = (await repos.cards.get(card.id))!.data[guns.key] as { v: Record<string, unknown>[] };
    expect(rows.v[0]![cols[1]!.key]).toEqual({ v: k.key });
  });
});

describe('owner keys never meet built-in keys', () => {
  it('owner sections get a c_ key, also when copied from another type', async () => {
    const { repos } = await makeTestRepos();
    await repos.typeEdit.createType({ name: 'Ship', namePlural: 'Ships', icon: 'ship', category: 'vehicle' });
    expect((await repos.typeEdit.addSection('ship', 'Armament')).key).toBe('c_ship_armament');
    await repos.typeEdit.createType({ name: 'Helicopter', namePlural: 'Helicopters', icon: 'helicopter', category: 'vehicle', startFrom: 'aircraft' });
    const keys = (await repos.cardTypes.get('helicopter')).groups.map((g) => g.key);
    expect(keys).toContain('c_helicopter_aircraft_performance');
    expect(keys).not.toContain('helicopter_aircraft_performance');
  });

  it('a later built-in never takes over an owner’s type, section or list of the same key', async () => {
    const db = NodeSqlDriver.open(':memory:');
    await runMigrations(db, MIGRATIONS);
    const now = '2026-01-01T00:00:00.000Z';
    await db.execute(`INSERT INTO card_type (id, key, name, name_plural, icon, category, is_builtin, sort_order, created_at, updated_at)
                      VALUES ('t1', 'tank', 'My tanks', 'My tanks', 'tank', 'vehicle', 0, 0, ?, ?)`, [now, now]);
    const group = BUILTIN_GROUPS[0]!.key;
    await db.execute(`INSERT INTO field_group (id, key, label, sort_order, is_builtin, created_at, updated_at)
                      VALUES ('g1', ?, 'Mine', 0, 0, ?, ?)`, [group, now, now]);
    const list = BUILTIN_CHOICE_LISTS[0]!.key;
    await db.execute(`INSERT INTO choice_list (id, key, name, allow_quick_add, is_builtin, created_at, updated_at)
                      VALUES ('l1', ?, 'Mine', 1, 0, ?, ?)`, [list, now, now]);
    await installBuiltins(db, defaultIdGen, defaultClock);
    expect(await db.query('SELECT name, is_builtin FROM card_type WHERE key = ?', ['tank'])).toEqual([{ name: 'My tanks', is_builtin: 0 }]);
    expect(await db.query('SELECT COUNT(*) AS n FROM card_type_group WHERE card_type_id = ?', ['t1'])).toEqual([{ n: 0 }]);
    expect(await db.query('SELECT COUNT(*) AS n FROM field_def WHERE field_group_id = ?', ['g1'])).toEqual([{ n: 0 }]);
    expect(await db.query('SELECT COUNT(*) AS n FROM choice_item WHERE choice_list_id = ?', ['l1'])).toEqual([{ n: 0 }]);
    expect((await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM card_type WHERE is_builtin = 1'))[0]!.n).toBeGreaterThan(0);
  });
});

describe('restoring a field', () => {
  it('refuses when another field now has its name', async () => {
    const { repos } = await makeTestRepos();
    const { hull, field } = await shipWithHullNumber(repos);
    await repos.typeEdit.deleteField(field.id);
    await repos.typeEdit.addField(hull.key, { label: 'Hull number', kind: 'text', config: {} });
    await expect(repos.typeEdit.restoreField(field.id)).rejects.toThrow('Another field on Ship is already called "Hull number"');
  });
});
