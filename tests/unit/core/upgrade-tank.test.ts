import { describe, expect, it } from 'vitest';
import { NodeSqlDriver } from '../../../src/platform/node/node-driver';
import { runMigrations } from '../../../src/core/db/migrate';
import { MIGRATIONS } from '../../../src/core/db/migrations';
import { installBuiltins } from '../../../src/core/builtin/install';
import { LEGACY_DEFS } from '../../../src/core/builtin/legacy/tank-v1';
import { TANK_SECTION_KEYS } from '../../../src/core/builtin/types/tank';
import { TANK_SECTIONS_SETTING, upgradeTankSections } from '../../../src/core/builtin/upgrade-tank';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';
import { createRepositories, type Repositories } from '../../../src/core/repo';
import type { SqlDriver } from '../../../src/core/db/driver';
import type { FieldDef } from '../../../src/core/domain/types';

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

/** A library as 0.6.0 left it: the old Tank with the shared sections. */
async function oldLibrary(): Promise<{ db: SqlDriver; repos: Repositories }> {
  const db = NodeSqlDriver.open(':memory:');
  await runMigrations(db, MIGRATIONS);
  await installBuiltins(db, defaultIdGen, defaultClock, LEGACY_DEFS);
  return { db, repos: createRepositories(db) };
}

/** What a start of the new version does: install this version's built-ins, then upgrade. */
async function start(db: SqlDriver) {
  await installBuiltins(db, defaultIdGen, defaultClock);
  const result = await upgradeTankSections(db, defaultIdGen, defaultClock);
  return { result, repos: createRepositories(db) };
}

const fieldOf = async (repos: Repositories, typeKey: string, key: string): Promise<FieldDef & { section: string }> => {
  const type = await repos.cardTypes.get(typeKey);
  for (const g of type.groups) {
    const f = g.fields.find((x) => x.key === key);
    if (f) return { ...f, section: g.key };
  }
  throw new Error(`${key} not on ${typeKey}`);
};
const sectionKeys = async (repos: Repositories, typeKey: string) => (await repos.cardTypes.get(typeKey)).groups.map((g) => g.key);
const rawData = async (db: SqlDriver, id: string) => (await db.query<{ data: string }>('SELECT data FROM card WHERE id = ?', [id]))[0]!.data;

describe('upgrading Tank to the twelve sections', () => {
  it('shows a tank’s values in the new sections', async () => {
    const { db, repos } = await oldLibrary();
    const card = await repos.cards.create({
      typeKey: 'tank', name: 'Tiger I',
      data: {
        crew: { v: 5 }, combat_weight: { v: 57000 }, history: { v: doc('Henschel won.') },
        armor: { v: [{ _id: 'r1', zone: { v: 'turret_front' }, thickness: { v: 0.1 } }] }, personal_notes: { v: doc('Iconic.') },
      },
    });
    const before = await rawData(db, card.id);

    const { result, repos: after } = await start(db);
    expect(result).toBe('upgraded');
    expect(await sectionKeys(after, 'tank')).toEqual([...TANK_SECTION_KEYS]);
    expect((await fieldOf(after, 'tank', 'crew')).section).toBe('tank_s02_specs');
    expect((await fieldOf(after, 'tank', 'combat_weight')).section).toBe('tank_s02_specs');
    expect((await fieldOf(after, 'tank', 'history')).section).toBe('tank_s01_identity');
    expect((await fieldOf(after, 'tank', 'armor')).section).toBe('tank_s04_armor');
    expect((await fieldOf(after, 'tank', 'personal_notes')).section).toBe('tank_s11_assessment');
    expect(await rawData(db, card.id)).toBe(before);
  });

  it('carries the owner’s renamed labels and hidden fields', async () => {
    const { db, repos } = await oldLibrary();
    await repos.typeEdit.updateField((await fieldOf(repos, 'tank', 'crew')).id, { label: 'Crew size' });
    await repos.typeEdit.updateField((await fieldOf(repos, 'tank', 'nbc')).id, { hidden: true });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'T-72', data: { nbc: { v: 'overpressure' } } });

    const { repos: after } = await start(db);
    expect((await fieldOf(after, 'tank', 'crew')).label).toBe('Crew size');
    expect((await fieldOf(after, 'tank', 'nbc')).hidden).toBe(true);
    expect((await after.cards.get(card.id))!.data.nbc).toEqual({ v: 'overpressure' });
    expect((await fieldOf(after, 'tank', 'nickname')).label).toBe('Nicknames');
  });

  it('moves and copies the owner’s own fields', async () => {
    const { db, repos } = await oldLibrary();
    const fuel = await repos.typeEdit.addField('tank_mobility', { label: 'Fuel type', kind: 'text', config: {} });
    const code = await repos.typeEdit.addField('origin', { label: 'Factory code', kind: 'text', config: {} });

    const { repos: after } = await start(db);
    expect((await fieldOf(after, 'tank', fuel.key)).section).toBe('tank_s03_mobility');
    expect((await fieldOf(after, 'tank', code.key)).section).toBe('tank_s01_identity');
    expect((await fieldOf(after, 'aircraft', code.key)).section).toBe('origin');
  });

  it('lets the owner restore, on Tank, a field they deleted from a shared section', async () => {
    const { db, repos } = await oldLibrary();
    const code = await repos.typeEdit.addField('origin', { label: 'Factory code', kind: 'text', config: {} });
    await repos.typeEdit.deleteField(code.id);
    const { repos: after } = await start(db);
    const [gone] = await after.typeEdit.deletedFields('tank_s01_identity');
    expect(gone).toMatchObject({ key: code.key, label: 'Factory code' });
    await after.typeEdit.restoreField(gone!.id);
    expect((await fieldOf(after, 'tank', code.key)).section).toBe('tank_s01_identity');
  });

  it('keeps each section’s notes box last', async () => {
    const { db, repos } = await oldLibrary();
    await repos.typeEdit.addField('tank_mobility', { label: 'Fuel type', kind: 'text', config: {} });
    await repos.typeEdit.addField('history', { label: 'Archive refs', kind: 'text', config: {} });
    const { repos: after } = await start(db);
    const last = async (key: string) => (await after.cardTypes.get('tank')).groups.find((g) => g.key === key)!.fields.at(-1)!.label;
    expect(await last('tank_s03_mobility')).toBe('Mobility notes');
    expect(await last('tank_s01_identity')).toBe('Identity and history notes');
  });

  it('keeps the owner’s own sections after the twelve', async () => {
    const { db, repos } = await oldLibrary();
    const paint = await repos.typeEdit.addSection('tank', 'Paint schemes');
    const { repos: after } = await start(db);
    expect(await sectionKeys(after, 'tank')).toEqual([...TANK_SECTION_KEYS, paint.key]);
  });

  it('survives a renamed label that clashes with a new one', async () => {
    const { db, repos } = await oldLibrary();
    await repos.typeEdit.updateField((await fieldOf(repos, 'tank', 'crew')).id, { label: 'Crew positions' });
    const { result, repos: after } = await start(db);
    expect(result).toBe('upgraded');
    expect((await fieldOf(after, 'tank', 'crew')).label).toBe('Crew positions');
    expect((await fieldOf(after, 'tank', 'crew_positions')).label).toBe('Crew positions');
  });

  it('runs once', async () => {
    const { db } = await oldLibrary();
    await start(db);
    const { result, repos } = await start(db);
    expect(result).toBe('already');
    const paint = await repos.typeEdit.addSection('tank', 'Paint schemes');
    await start(db);
    expect(await sectionKeys(createRepositories(db), 'tank')).toEqual([...TANK_SECTION_KEYS, paint.key]);
  });

  it('a fresh library only gets the marker', async () => {
    const db = NodeSqlDriver.open(':memory:');
    await runMigrations(db, MIGRATIONS);
    await installBuiltins(db, defaultIdGen, defaultClock);
    const links = async () => db.query('SELECT * FROM card_type_group ORDER BY id');
    const before = await links();
    expect(await upgradeTankSections(db, defaultIdGen, defaultClock)).toBe('fresh');
    expect(await links()).toEqual(before);
    expect(await db.query('SELECT value FROM setting WHERE key = ?', [TANK_SECTIONS_SETTING])).toEqual([{ value: '"1"' }]);
  });

  it('leaves Tank’s Deleted sections empty and Aircraft’s shared sections in place', async () => {
    const { db } = await oldLibrary();
    const { repos } = await start(db);
    expect(await repos.typeEdit.deletedSections('tank')).toEqual([]);
    expect((await sectionKeys(repos, 'aircraft')).slice(0, 6)).toEqual(['identity', 'origin', 'service', 'history', 'track_record', 'assessment']);
  });
});
