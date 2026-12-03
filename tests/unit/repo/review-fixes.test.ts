import { describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { writeCardIndex } from '../../../src/core/search/index-store';
import type { SqlDriver } from '../../../src/core/db/driver';

describe('Phase 2 review fixes (core)', () => {
  it('re-indexes a restored card so it picks up changes made to linked cards while it was deleted', async () => {
    const { repos, db } = await makeTestRepos();
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36', data: { caliber: { v: 0.088 } } });
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { main_guns: { v: [{ _id: 'm', gun: { v: gun.id } }] } } });
    await repos.cards.softDelete(tiger.id);
    await repos.cards.setField(gun.id, 'caliber', { v: 0.075 });
    await repos.cards.rename(gun.id, 'KwK 42');
    await repos.cards.restore(tiger.id);
    expect(await db.query('SELECT num FROM card_index WHERE card_id = ? AND path = ?', [tiger.id, 'main_guns.gun>caliber'])).toEqual([{ num: 0.075 }]);
    const [fts] = await db.query<{ body: string }>('SELECT body FROM card_fts WHERE card_id = ?', [tiger.id]);
    expect(fts!.body).toContain('KwK 42');
    const big = await repos.library.search({ conditions: [{ kind: 'number', paths: ['main_guns.gun>caliber'], min: 0.08 }], sort: { path: '$name', dir: 'asc' } });
    expect(big.items).toEqual([]);
  });

  it('writes a card’s index rows in a few statements, not one per value', async () => {
    const { repos, db } = await makeTestRepos();
    const rows = Array.from({ length: 40 }, (_, i) => ({ _id: `a${i}`, zone: { v: 'hull_side' }, thickness: { v: 0.01 * (i + 1) }, angle: { v: 5 } }));
    const tank = await repos.cards.create({ typeKey: 'tank', name: 'Many plates', data: { armor: { v: rows } } });
    let executes = 0;
    const counting: SqlDriver = {
      ...db,
      query: (s, p) => db.query(s, p),
      execute: (s, p) => {
        executes++;
        return db.execute(s, p);
      },
      exec: (s) => db.exec(s),
      transaction: (fn) => db.transaction(fn),
      backup: (d) => db.backup(d),
      close: () => db.close(),
    };
    await db.transaction(async (tx) => {
      const wrapped: SqlDriver = { ...counting, query: (s, p) => tx.query(s, p), execute: (s, p) => { executes++; return tx.execute(s, p); }, exec: (s) => tx.exec(s), transaction: (fn) => fn(wrapped) };
      await writeCardIndex(wrapped, repos.cardTypes, tank.id);
    });
    const count = (await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM card_index WHERE card_id = ?', [tank.id]))[0]!.n;
    expect(count).toBeGreaterThan(100);
    expect(executes).toBeLessThanOrEqual(8);
  });

  it('stores sample values exactly as typed filter values would be, so boundaries match', async () => {
    const { repos } = await makeTestRepos();
    await repos.maintenance.loadSamples();
    // M26 Pershing: 102 mm upper front plate; filter "physical ≥ 102 mm" must include it.
    const r = await repos.library.search({
      conditions: [{ kind: 'row', rows: 'armor', where: [
        { kind: 'choice', paths: ['zone'], anyOf: ['hull_upper_front'] }, { kind: 'number', paths: ['thickness'], min: 102 * 0.001, max: 102 * 0.001 },
      ] }],
      sort: { path: '$name', dir: 'asc' },
    });
    expect(r.items.map((i) => i.name)).toEqual(['M26 Pershing']);
    // P-51D: 703 km/h; filter "≥ 703 km/h" must include it.
    const fast = await repos.library.search({ conditions: [{ kind: 'number', paths: ['max_speed'], min: 703 * (1 / 3.6) }], sort: { path: '$name', dir: 'asc' } });
    expect(fast.items.map((i) => i.name)).toContain('P-51D Mustang');
  });
});
