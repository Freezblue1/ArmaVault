import { beforeAll, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { makeLibraryFixture } from '../../helpers/library-fixture';
import { ftsMatchExpr } from '../../../src/core/search/compile';
import type { Repositories } from '../../../src/core/repo';
import type { Condition, LibraryQuery } from '../../../src/core/search/query-types';

const byName: LibraryQuery['sort'] = { path: '$name', dir: 'asc' };
const tanksOnly: Condition = { kind: 'type', anyOf: ['tank'] };

describe('LibraryRepo.search', () => {
  let repos: Repositories;
  let ids: Record<string, string>;
  const names = async (conditions: Condition[], sort = byName) =>
    (await repos.library.search({ conditions, sort })).items.map((i) => i.name);

  beforeAll(async () => {
    ({ repos } = await makeTestRepos());
    ids = await makeLibraryFixture(repos);
  });

  it('shows vehicles by default and other types when asked', async () => {
    const all = await names([]);
    expect(all).toContain('Tiger II');
    expect(all).not.toContain('MG 34');
    expect(await names([{ kind: 'type', anyOf: ['gun'] }])).toContain('MG 34');
    expect(await names([{ kind: 'category', anyOf: ['reference'] }])).toContain('Battle of Kursk');
  });

  it('matches any of several values and ANDs conditions', async () => {
    const r = await names([tanksOnly, { kind: 'choice', paths: ['role'], anyOf: ['heavy', 'mbt'] }]);
    expect(r).toEqual(['Leopard 2', 'Tiger II']);
    const both = await names([tanksOnly, { kind: 'choice', paths: ['role'], anyOf: ['medium'] }, { kind: 'choice', paths: ['nations'], anyOf: ['su'] }]);
    expect(both).toEqual(['T-34 (1941)']);
  });

  it('filters numbers through linked guns and ignores secondary machine guns', async () => {
    const big = await names([tanksOnly, { kind: 'number', paths: ['main_guns.gun>caliber', 'guns.gun>caliber'], min: 0.08 }]);
    expect(big).toEqual(['Leopard 2', 'Tiger II']);
    const small = await names([tanksOnly, { kind: 'number', paths: ['main_guns.gun>caliber', 'guns.gun>caliber'], max: 0.02 }]);
    expect(small).toEqual([]);
  });

  it('filters by a specific gun', async () => {
    expect(await names([{ kind: 'ref', paths: ['main_guns.gun'], anyOf: [ids.kwk43!] }])).toEqual(['Leopard 2', 'Tiger II']);
  });

  it('matches row conditions within the same row only', async () => {
    const thick: Condition = {
      kind: 'row', rows: 'armor',
      where: [{ kind: 'choice', paths: ['zone'], anyOf: ['hull_upper_front'] }, { kind: 'number', paths: ['effective'], min: 0.1 }],
    };
    // Panther 80 mm @ 55° ≈ 139 mm effective; Panzer IV 80 mm @ 10° ≈ 81 mm; Turret Thick has 100 mm only on the turret.
    expect(await names([thick])).toEqual(['Panther Ausf. A', 'Tiger II']); // T-34: 45 mm @ 60° ≈ 90 mm
  });

  it('applies the in-service rule', async () => {
    const r = await names([tanksOnly, { kind: 'inService', from: 1942, to: 1944 }]);
    expect(r).toEqual(['Panther Ausf. A', 'Panzer IV Ausf. H', 'StuG III Ausf. G', 'T-34 (1941)', 'Tiger II', 'Turret Thick']);
    expect(r).not.toContain('Prototype X');
    expect(r).not.toContain('Undated Medium');
    expect(r).not.toContain('Fixture Medium 41');
    expect(await names([tanksOnly, { kind: 'inService', from: 1942, to: 1944, includePrototypes: true }])).toContain('Prototype X');
    expect(await names([tanksOnly, { kind: 'inService', from: 1990, to: 2000 }])).toEqual(['Leopard 2']);
  });

  it('includes sub-conflicts when filtering by a conflict', async () => {
    const eastern: Condition = { kind: 'row', rows: 'engagements', where: [{ kind: 'ref', paths: ['conflict'], anyOf: [ids.eastern!] }] };
    expect(await names([eastern])).toEqual(['Panzer IV Ausf. H']);
    const withOutcome: Condition = { kind: 'row', rows: 'engagements', where: [
      { kind: 'ref', paths: ['conflict'], anyOf: [ids.ww2!] }, { kind: 'choice', paths: ['outcome'], anyOf: ['victory'] },
    ] };
    expect(await names([withOutcome])).toEqual([]);
  });

  it('never returns deleted cards', async () => {
    const { repos: r2 } = await makeTestRepos();
    const c = await r2.cards.create({ typeKey: 'tank', name: 'Gone' });
    await r2.cards.softDelete(c.id);
    expect((await r2.library.search({ conditions: [], sort: byName })).items).toEqual([]);
  });

  it('sorts with empty values last in both directions', async () => {
    const asc = await names([tanksOnly, { kind: 'choice', paths: ['nations'], anyOf: ['de_1933'] }], { path: 'service_entry', dir: 'asc' });
    expect(asc.at(-1)).toBe('Undated Medium');
    expect(asc[0]).toBe('Fixture Medium 41');
    const desc = await names([tanksOnly, { kind: 'choice', paths: ['nations'], anyOf: ['de_1933'] }], { path: 'service_entry', dir: 'desc' });
    expect(desc.at(-1)).toBe('Undated Medium');
    expect(desc[0]).toBe('Tiger II');
  });

  it('sorts by a linked value using the largest', async () => {
    const r = await names([tanksOnly], { path: 'main_guns.gun>caliber', dir: 'desc' });
    expect(r.slice(0, 2)).toEqual(['Leopard 2', 'Tiger II']);
  });

  it('answers the Phase 2 done query', async () => {
    const q: LibraryQuery = {
      conditions: [
        tanksOnly,
        { kind: 'choice', paths: ['nations'], anyOf: ['de_1933', 'de'] },
        { kind: 'choice', paths: ['role'], anyOf: ['medium'] },
        { kind: 'inService', from: 1942, to: 1944 },
        { kind: 'number', paths: ['main_guns.gun>caliber', 'guns.gun>caliber'], min: 0.075 },
      ],
      sort: { path: 'service_entry', dir: 'asc' },
    };
    const r = await repos.library.search(q);
    // 'Turret Thick' entered service in "1943" (year only), which sorts before Apr 1943.
    expect(r.items.map((i) => i.name)).toEqual(['Turret Thick', 'Panzer IV Ausf. H', 'Panther Ausf. A']);
    expect(r.total).toBe(3);
  });

  it('returns requested values and the key armor figure', async () => {
    const r = await repos.library.search({ conditions: [{ kind: 'ref', paths: ['main_guns.gun'], anyOf: [ids.kwk42!] }], sort: byName }, undefined,
      ['main_guns.gun>caliber', 'service_entry', 'role']);
    const panther = r.items.find((i) => i.name === 'Panther Ausf. A')!;
    expect(panther.values['main_guns.gun>caliber']).toBeCloseTo(0.075);
    expect(panther.values.service_entry).toBe(19430801);
    expect(panther.values.role).toBe('medium');
    expect(panther.values.$keyArmor as number).toBeCloseTo(0.1395, 3);
  });

  it('pages results', async () => {
    const r = await repos.library.search({ conditions: [tanksOnly], sort: byName }, { limit: 3, offset: 3 });
    expect(r.items).toHaveLength(3);
    expect(r.total).toBe(10);
  });
});

describe('full text', () => {
  let repos: Repositories;
  beforeAll(async () => {
    ({ repos } = await makeTestRepos());
    await makeLibraryFixture(repos);
  });

  it('builds safe prefix terms', () => {
    expect(ftsMatchExpr('Kurs tig')).toBe('"Kurs"* "tig"*');
    expect(ftsMatchExpr('  ')).toBeNull();
    expect(ftsMatchExpr('*')).toBeNull();
  });

  it('never throws on odd input', async () => {
    for (const text of ['tiger "88', 'OR', 'NEAR(', '-', '*', '(', '🙂', '', 'a AND', '"', "'", 'T-34']) {
      await expect(repos.library.quickSearch(text), text).resolves.toBeInstanceOf(Array);
      await expect(repos.library.search({ conditions: [{ kind: 'text', query: text }], sort: byName }), text).resolves.toBeDefined();
    }
  });

  it('finds a tank by a battle it fought in, with the match highlighted', async () => {
    const r = await repos.library.quickSearch('kursk');
    const pz = r.find((x) => x.name === 'Panzer IV Ausf. H');
    expect(pz?.snippet).toContain('[Kursk]');
    expect(r.map((x) => x.name)).toContain('Battle of Kursk');
  });

  it('finds by name prefix and filters the library by text', async () => {
    expect((await repos.library.quickSearch('panth')).map((x) => x.name)).toEqual(['Panther Ausf. A']);
    const lib = await repos.library.search({ conditions: [{ kind: 'text', query: 'kursk' }], sort: byName });
    expect(lib.items.map((i) => i.name)).toEqual(['Panzer IV Ausf. H']);
  });
});

describe('indexedPaths', () => {
  it('lists filterable fields with labels, including linked values', async () => {
    const { repos } = await makeTestRepos();
    const paths = await repos.library.indexedPaths(['tank']);
    const caliber = paths.find((p) => p.path === 'main_guns.gun>caliber');
    expect(caliber).toMatchObject({ kind: 'number', label: 'Main guns › Gun › Caliber' });
    expect(paths.find((p) => p.path === 'role')).toMatchObject({ kind: 'choice', list: 'roles_tank' });
    expect(paths.find((p) => p.path === 'service_entry')?.kind).toBe('date');
    expect(paths.find((p) => p.path === 'nickname')).toBeUndefined();
  });
});
