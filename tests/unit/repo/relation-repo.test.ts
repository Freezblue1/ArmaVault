import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { installBuiltins } from '../../../src/core/builtin/install';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';
import type { SqlDriver } from '../../../src/core/db/driver';
import type { Repositories } from '../../../src/core/repo';

describe('shared parts and lineage scope', () => {
  it('lists other live vehicles that share a gun or engine', async () => {
    const { repos } = await makeTestRepos();
    const kwk = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36' });
    const mg = await repos.cards.create({ typeKey: 'gun', name: 'MG 34' });
    const hl = await repos.cards.create({ typeKey: 'engine', name: 'HL230' });
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: {
      main_guns: { v: [{ _id: 'm', gun: { v: kwk.id } }] }, secondary_weapons: { v: [{ _id: 's', gun: { v: mg.id } }] },
      engines: { v: [{ _id: 'e', engine: { v: hl.id } }] },
    } });
    const flak = await repos.cards.create({ typeKey: 'tank', name: 'Flakpanzer', data: { secondary_weapons: { v: [{ _id: 's', gun: { v: kwk.id } }] } } });
    const gone = await repos.cards.create({ typeKey: 'tank', name: 'Gone', data: { main_guns: { v: [{ _id: 'm', gun: { v: kwk.id } }] } } });
    await repos.cards.softDelete(gone.id);
    const panther = await repos.cards.create({ typeKey: 'tank', name: 'Panther', data: { engines: { v: [{ _id: 'e', engine: { v: hl.id } }] } } });
    const parts = await repos.relations.sharedParts(tiger.id);
    expect(parts).toEqual([
      { part: 'gun', partId: kwk.id, partName: 'KwK 36', cards: [{ id: flak.id, name: 'Flakpanzer' }] },
      { part: 'engine', partId: hl.id, partName: 'HL230', cards: [{ id: panther.id, name: 'Panther' }] },
    ]);
  });

  it('returns a card’s whole lineage with parents resolved per type', async () => {
    const { repos } = await makeTestRepos();
    const mk = async (name: string, y: number) => (await repos.cards.create({ typeKey: 'tank', name, data: { service_entry: { v: { y } } } })).id;
    const a = await mk('Pz IV A', 1937);
    const d = await mk('Pz IV D', 1939);
    const h = await mk('Pz IV H', 1943);
    const stug = await mk('StuG IV', 1943);
    const proto = await mk('VK 20.01', 1935);
    const other = await mk('Unrelated', 1950);
    await repos.relations.add({ typeKey: 'successor_of', fromId: d, toId: a });
    await repos.relations.add({ typeKey: 'successor_of', fromId: h, toId: d });
    await repos.relations.add({ typeKey: 'derived_from', fromId: stug, toId: h });
    await repos.relations.add({ typeKey: 'prototype_of', fromId: proto, toId: a });
    await repos.relations.add({ typeKey: 'faced_in_combat', fromId: other, toId: h });
    const g = await repos.relations.lineage({ cardId: stug });
    expect(g.nodes.map((n) => n.name).sort()).toEqual(['Pz IV A', 'Pz IV D', 'Pz IV H', 'StuG IV', 'VK 20.01']);
    expect(g.edges).toEqual(expect.arrayContaining([
      { parent: a, child: d, typeKey: 'successor_of' },
      { parent: h, child: stug, typeKey: 'derived_from' },
      { parent: proto, child: a, typeKey: 'prototype_of' },
    ]));
    expect(g.edges).toHaveLength(4);
    expect(g.nodes.find((n) => n.id === h)).toMatchObject({ dateKey: 19430101, years: '1943–', inScope: true });
  });

  it('shows a family plus cards one link outside it, faded', async () => {
    const { repos } = await makeTestRepos();
    const fam = (await repos.choices.quickAdd('families', 'Panzer IV')).key;
    const mk = async (name: string, family?: string) =>
      (await repos.cards.create({ typeKey: 'tank', name, data: family ? { family: { v: family } } : {} })).id;
    const d = await mk('Pz IV D', fam);
    const h = await mk('Pz IV H', fam);
    const panther = await mk('Panther');
    const panther2 = await mk('Panther II');
    await repos.relations.add({ typeKey: 'successor_of', fromId: h, toId: d });
    await repos.relations.add({ typeKey: 'successor_of', fromId: panther, toId: h });
    await repos.relations.add({ typeKey: 'successor_of', fromId: panther2, toId: panther });
    const g = await repos.relations.lineage({ familyKey: fam });
    expect(g.nodes.map((n) => [n.name, n.inScope]).sort()).toEqual([['Panther', false], ['Pz IV D', true], ['Pz IV H', true]]);
    expect(g.edges).toHaveLength(2);
  });
});

describe('relation types', () => {
  it('installs the built-in types once', async () => {
    const { repos, db } = await makeTestRepos();
    const types = await repos.relations.types();
    const succ = types.find((t) => t.key === 'successor_of')!;
    expect(succ).toMatchObject({ label: 'Successor of', inverseLabel: 'Predecessor of', symmetric: false, category: 'lineage', lineage: 'from_is_child', isBuiltin: true });
    expect(types.find((t) => t.key === 'prototype_of')!.lineage).toBe('from_is_parent');
    expect(types.find((t) => t.key === 'faced_in_combat')).toMatchObject({ symmetric: true, category: 'rival', lineage: null });
    expect(types.map((t) => t.key)).toEqual(expect.arrayContaining([
      'successor_of', 'variant_of', 'derived_from', 'prototype_of', 'faced_in_combat', 'designed_to_counter',
      'shares_chassis_with', 'escorted', 'combined_arms_with',
    ]));
    const before = types.length;
    await installBuiltins(db, defaultIdGen, defaultClock);
    expect(await repos.relations.types()).toHaveLength(before);
  });
});

describe('RelationRepo', () => {
  let repos: Repositories;
  let db: SqlDriver;
  let pz4: string;
  let panther: string;
  beforeEach(async () => {
    ({ repos, db } = await makeTestRepos());
    pz4 = (await repos.cards.create({ typeKey: 'tank', name: 'Panzer IV' })).id;
    panther = (await repos.cards.create({ typeKey: 'tank', name: 'Panther' })).id;
  });

  it('shows a relation from both sides with the right wording', async () => {
    await repos.relations.add({ typeKey: 'successor_of', fromId: panther, toId: pz4, note: 'Planned replacement' });
    expect(await repos.relations.forCard(panther)).toEqual([
      expect.objectContaining({ typeKey: 'successor_of', label: 'Successor of', otherId: pz4, otherName: 'Panzer IV', direction: 'out', note: 'Planned replacement', category: 'lineage' }),
    ]);
    expect(await repos.relations.forCard(pz4)).toEqual([
      expect.objectContaining({ label: 'Predecessor of', otherId: panther, otherName: 'Panther', direction: 'in' }),
    ]);
  });

  it('uses one label for symmetric types and refuses the mirrored duplicate', async () => {
    await repos.relations.add({ typeKey: 'faced_in_combat', fromId: pz4, toId: panther });
    expect((await repos.relations.forCard(pz4))[0]!.label).toBe('Faced in combat');
    expect((await repos.relations.forCard(panther))[0]!.label).toBe('Faced in combat');
    await expect(repos.relations.add({ typeKey: 'faced_in_combat', fromId: panther, toId: pz4 })).rejects.toThrow('These cards are already linked this way');
  });

  it('refuses the same directed link twice and links to itself', async () => {
    await repos.relations.add({ typeKey: 'successor_of', fromId: panther, toId: pz4 });
    await expect(repos.relations.add({ typeKey: 'successor_of', fromId: panther, toId: pz4 })).rejects.toThrow('These cards are already linked this way');
    await expect(repos.relations.add({ typeKey: 'variant_of', fromId: pz4, toId: pz4 })).rejects.toThrow('A card cannot be related to itself');
  });

  it('revives a removed relation when it is added again, and restores it', async () => {
    const id = await repos.relations.add({ typeKey: 'successor_of', fromId: panther, toId: pz4 });
    await repos.relations.remove(id);
    expect(await repos.relations.forCard(pz4)).toEqual([]);
    expect(await repos.relations.add({ typeKey: 'successor_of', fromId: panther, toId: pz4 })).toBe(id);
    await repos.relations.remove(id);
    await repos.relations.restore(id);
    expect(await repos.relations.forCard(pz4)).toHaveLength(1);
  });

  it('hides relations while either card is deleted', async () => {
    await repos.relations.add({ typeKey: 'successor_of', fromId: panther, toId: pz4 });
    await repos.cards.softDelete(panther);
    expect(await repos.relations.forCard(pz4)).toEqual([]);
    await repos.cards.restore(panther);
    expect(await repos.relations.forCard(pz4)).toHaveLength(1);
  });

  it('supports custom types and deletes them with their relations', async () => {
    const t = await repos.relations.createType({ label: 'Licence-built as', inverseLabel: 'Licence-built from', symmetric: false });
    expect(t).toMatchObject({ category: 'custom', lineage: null, isBuiltin: false });
    await repos.relations.add({ typeKey: t.key, fromId: pz4, toId: panther });
    expect((await repos.relations.forCard(panther))[0]!.label).toBe('Licence-built from');
    expect(await repos.relations.deleteType(t.id)).toEqual({ relations: 1 });
    expect(await repos.relations.forCard(panther)).toEqual([]);
    expect((await repos.relations.types()).some((x) => x.id === t.id)).toBe(false);
  });

  it('requires an inverse label unless the type reads the same both ways', async () => {
    await expect(repos.relations.createType({ label: 'Rebuilt as', symmetric: false })).rejects.toThrow(/reverse/i);
    const sym = await repos.relations.createType({ label: 'Trialled with', symmetric: true, category: 'together' });
    expect(sym).toMatchObject({ symmetric: true, inverseLabel: null, category: 'together' });
  });

  it('refuses to delete built-in types', async () => {
    const succ = (await repos.relations.types()).find((t) => t.key === 'successor_of')!;
    await expect(repos.relations.deleteType(succ.id)).rejects.toThrow('Built-in relation types cannot be deleted');
    expect(await db.query('SELECT id FROM relation_type WHERE id = ? AND deleted_at IS NULL', [succ.id])).toHaveLength(1);
  });
});
