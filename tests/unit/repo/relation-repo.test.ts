import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { installBuiltins } from '../../../src/core/builtin/install';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';
import type { SqlDriver } from '../../../src/core/db/driver';
import type { Repositories } from '../../../src/core/repo';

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
