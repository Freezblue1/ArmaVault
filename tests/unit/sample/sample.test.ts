import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { countSamples, deleteSamples, loadSamples } from '../../../src/core/sample/sample-loader';
import { SAMPLE_CARDS } from '../../../src/core/sample/sample-data';
import type { SqlDriver } from '../../../src/core/db/driver';
import type { Repositories } from '../../../src/core/repo';
import type { LibraryQuery } from '../../../src/core/search/query-types';

describe('sample data', () => {
  let db: SqlDriver;
  let repos: Repositories;
  beforeEach(async () => {
    ({ db, repos } = await makeTestRepos());
  });

  it('loads every sample card once, flagged as sample', async () => {
    const first = await loadSamples(repos, db);
    expect(first.created).toBe(SAMPLE_CARDS.length);
    const vehicles = await repos.library.search({ conditions: [], sort: { path: '$name', dir: 'asc' } });
    expect(vehicles.total).toBe(20);
    expect(vehicles.items.every((i) => i.isSample)).toBe(true);
    expect((await loadSamples(repos, db)).created).toBe(0);
    expect(await countSamples(db)).toBe(SAMPLE_CARDS.length);
  });

  it('links vehicles to their guns, engines and battles', async () => {
    await loadSamples(repos, db);
    const pz = (await repos.cards.list({ nameQuery: 'Panzer IV Ausf. H' }))[0]!;
    const out = await repos.cards.outgoingRefs(pz.id);
    expect(out.map((r) => r.targetName).sort()).toEqual(['7.5 cm KwK 40 L/48', 'Battle of Kursk', 'Maybach HL120 TRM']);
  });

  it('answers the Phase 2 done query', async () => {
    await loadSamples(repos, db);
    const q: LibraryQuery = {
      conditions: [
        { kind: 'type', anyOf: ['tank'] },
        { kind: 'choice', paths: ['nations'], anyOf: ['de_1933'] },
        { kind: 'choice', paths: ['role'], anyOf: ['medium'] },
        { kind: 'inService', from: 1942, to: 1944 },
        { kind: 'number', paths: ['main_guns.gun>caliber', 'guns.gun>caliber'], min: 0.075 },
      ],
      sort: { path: 'service_entry', dir: 'asc' },
    };
    expect((await repos.library.search(q)).items.map((i) => i.name)).toEqual(['Panzer IV Ausf. H', 'Panther Ausf. A']);
  });

  it('loads well-known relations between samples', async () => {
    await loadSamples(repos, db);
    const pz = (await repos.cards.list({ nameQuery: 'Panzer IV Ausf. H' }))[0]!;
    const views = await repos.relations.forCard(pz.id);
    expect(views.map((v) => `${v.label}: ${v.otherName}`).sort()).toEqual(['Faced in combat: T-34 (1941)', 'Predecessor of: Panther Ausf. A']);
    const fam = (await repos.choices.items('families')).find((i) => i.label === 'T-34')!;
    const g = await repos.relations.lineage({ familyKey: fam.key });
    expect(g.nodes.map((n) => n.name).sort()).toEqual(['T-34 (1941)', 'T-34-85']);
    expect(g.edges).toHaveLength(1);
  });

  it('removes sample relations and keeps the owner’s own', async () => {
    const a = await repos.cards.create({ typeKey: 'tank', name: 'Mine A' });
    const b = await repos.cards.create({ typeKey: 'tank', name: 'Mine B' });
    await repos.relations.add({ typeKey: 'successor_of', fromId: b.id, toId: a.id });
    await loadSamples(repos, db);
    const sampleGun = (await repos.cards.list({ nameQuery: 'Tiger II' }))[0]!;
    await repos.relations.add({ typeKey: 'faced_in_combat', fromId: a.id, toId: sampleGun.id });
    await deleteSamples(db, repos.cardTypes);
    expect(await db.query('SELECT id FROM relation')).toHaveLength(1);
    expect((await repos.relations.forCard(a.id)).map((v) => v.otherName)).toEqual(['Mine B']);
  });

  it('removes all samples without touching the owner’s cards', async () => {
    const mine = await repos.cards.create({ typeKey: 'tank', name: 'My Tiger', data: { nickname: { v: 'Tiger' } } });
    await loadSamples(repos, db);
    // My card uses a manufacturer the samples created, and links to a sample gun.
    const sampleGun = (await repos.cards.list({ nameQuery: 'KwK 43' }))[0]!;
    await repos.cards.setField(mine.id, 'manufacturers', { v: ['henschel'] });
    await repos.cards.setField(mine.id, 'main_guns', { v: [{ gun: { v: sampleGun.id } }] });

    const r = await deleteSamples(db, repos.cardTypes);
    expect(r.deleted).toBe(SAMPLE_CARDS.length);
    expect(await countSamples(db)).toBe(0);
    expect((await repos.cards.list()).map((c) => c.name)).toEqual(['My Tiger']);
    const left = await db.query<{ n: number }>(
      `SELECT (SELECT COUNT(*) FROM card_index WHERE card_id <> ?) + (SELECT COUNT(*) FROM card_fts WHERE card_id <> ?) AS n`, [mine.id, mine.id],
    );
    expect(left[0]!.n).toBe(0);

    // Shared choice survives; unused sample choices are gone.
    const makers = (await repos.choices.items('manufacturers')).map((i) => i.label);
    expect(makers).toEqual(['Henschel']);
    // My card still opens; its gun link points at a card that no longer exists.
    const after = (await repos.cards.get(mine.id))!;
    expect(after.data.nickname).toEqual({ v: 'Tiger' });
    expect(await repos.cards.outgoingRefs(mine.id)).toEqual([]);
    const idx = await db.query('SELECT * FROM card_index WHERE card_id = ? AND path = ?', [mine.id, 'main_guns.gun>caliber']);
    expect(idx).toEqual([]);
  });
});

describe('Delete sample data and backups', () => {
  it('waits while a backup holds the maintenance lock', async () => {
    const { db, repos } = await makeTestRepos();
    await loadSamples(repos, db);
    let release!: () => void;
    const held = repos.maintenanceLock.run(() => new Promise<void>((r) => (release = r)));
    let done = false;
    const p = repos.maintenance.deleteSamples().then(() => (done = true));
    await new Promise((r) => setTimeout(r, 30));
    expect(done).toBe(false);
    expect(await countSamples(db)).toBeGreaterThan(0);
    release();
    await held;
    await p;
    expect(await countSamples(db)).toBe(0);
  });
});
