import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos, manualClock } from '../../helpers/test-db';
import type { Repositories } from '../../../src/core/repo';
import type { SqlDriver } from '../../../src/core/db/driver';

describe('CardRepo', () => {
  let repos: Repositories;
  let db: SqlDriver;
  let clock: ReturnType<typeof manualClock>;
  beforeEach(async () => {
    clock = manualClock();
    ({ repos, db } = await makeTestRepos({ clock }));
  });

  it('names an unnamed card after its type', async () => {
    const card = await repos.cards.create({ typeKey: 'tank' });
    expect(card.name).toBe('Untitled Tank');
    expect(card.createdAt).toBe(card.updatedAt);
  });

  it('bumps only updatedAt on edit', async () => {
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    clock.advance(1000);
    const edited = await repos.cards.setField(card.id, 'nickname', { v: 'Tiger' });
    expect(edited.createdAt).toBe(card.createdAt);
    expect(edited.updatedAt).toBe('2026-01-01T00:00:01.000Z');
  });

  it('persists and removes field values', async () => {
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.setField(card.id, 'nickname', { v: ' Tiger ' });
    expect((await repos.cards.get(card.id))!.data.nickname).toEqual({ v: 'Tiger' });
    await repos.cards.setField(card.id, 'nickname', undefined);
    expect((await repos.cards.get(card.id))!.data).not.toHaveProperty('nickname');
  });

  it('rejects unknown and computed fields', async () => {
    const card = await repos.cards.create({ typeKey: 'tank' });
    await expect(repos.cards.setField(card.id, 'wingspan', { v: 1 })).rejects.toThrow(/unknown field/i);
    await expect(repos.cards.setField(card.id, 'power_to_weight', { v: 1 })).rejects.toThrow(/computed/i);
  });

  it('renames, falling back to the default name when blank', async () => {
    const card = await repos.cards.create({ typeKey: 'aircraft', name: 'Bf 109' });
    expect((await repos.cards.rename(card.id, 'Bf 109 G-6')).name).toBe('Bf 109 G-6');
    expect((await repos.cards.rename(card.id, '  ')).name).toBe('Untitled Aircraft');
  });

  it('searches names case- and accent-insensitively, in any script', async () => {
    await repos.cards.create({ typeKey: 'tank', name: 'ИС-2' });
    await repos.cards.create({ typeKey: 'tank', name: 'Škoda LT vz. 38' });
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    expect((await repos.cards.list({ nameQuery: 'ис' })).map((c) => c.name)).toEqual(['ИС-2']);
    expect((await repos.cards.list({ nameQuery: 'skoda' })).map((c) => c.name)).toEqual(['Škoda LT vz. 38']);
    expect(await repos.cards.list({ nameQuery: '100%' })).toEqual([]);
  });

  it('lists by category and type, ordered by name', async () => {
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.create({ typeKey: 'aircraft', name: 'Bf 109 G-6' });
    await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36' });
    expect((await repos.cards.list({ category: 'vehicle' })).map((c) => c.name)).toEqual(['Bf 109 G-6', 'Tiger I']);
    expect((await repos.cards.list({ typeKeys: ['gun'] })).map((c) => c.typeKey)).toEqual(['gun']);
  });

  it('maintains backlinks from references inside rows', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36' });
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.setField(tiger.id, 'main_guns', { v: [{ gun: { v: gun.id }, rounds: { v: 92 } }] });
    const back = await repos.cards.backlinks(gun.id);
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ cardId: tiger.id, cardName: 'Tiger I', cardTypeKey: 'tank', fieldLabel: 'Main guns › Gun' });
    await repos.cards.setField(tiger.id, 'main_guns', undefined);
    expect(await repos.cards.backlinks(gun.id)).toEqual([]);
  });

  it('shows deleted targets as deleted and restores them', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36' });
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.setField(tiger.id, 'main_guns', { v: [{ gun: { v: gun.id } }] });
    await repos.cards.softDelete(gun.id);
    expect(await repos.cards.get(gun.id)).toBeNull();
    expect((await repos.cards.get(gun.id, { includeDeleted: true }))!.deletedAt).not.toBeNull();
    expect((await repos.cards.outgoingRefs(tiger.id))[0]).toMatchObject({ targetName: '8.8 cm KwK 36', targetDeleted: true });
    expect(await repos.cards.list()).toHaveLength(1);
    await repos.cards.restore(gun.id);
    expect((await repos.cards.outgoingRefs(tiger.id))[0]!.targetDeleted).toBe(false);
  });

  it('hides backlinks from deleted referrers', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.setField(tiger.id, 'main_guns', { v: [{ gun: { v: gun.id } }] });
    await repos.cards.softDelete(tiger.id);
    expect(await repos.cards.backlinks(gun.id)).toEqual([]);
  });

  it('leaves the card untouched when a value is invalid', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.setField(tiger.id, 'main_guns', { v: [{ gun: { v: gun.id } }] });
    const before = await repos.cards.get(tiger.id);
    clock.advance(5000);
    await expect(repos.cards.setField(tiger.id, 'main_guns', { v: [{ rounds: { v: 'many' } }] })).rejects.toThrow();
    expect(await repos.cards.get(tiger.id)).toEqual(before);
    expect(await db.query('SELECT * FROM card_ref WHERE card_id = ?', [tiger.id])).toHaveLength(1);
  });

  it('creates a card with initial data and sample flag', async () => {
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { nickname: { v: 'Panther' } }, isSample: true });
    expect(card.data.nickname).toEqual({ v: 'Panther' });
    expect(card.isSample).toBe(true);
  });
});
