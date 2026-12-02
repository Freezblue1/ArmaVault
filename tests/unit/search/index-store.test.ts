import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { makeTestRepos } from '../../helpers/test-db';
import { makeTempDir } from '../../helpers/tmp';
import { INDEX_VERSION, rebuildAll } from '../../../src/core/search/index-store';
import { bootstrap } from '../../../src/core/bootstrap';
import { NodeSqlDriver } from '../../../src/platform/node/node-driver';
import { NodeFileSystem } from '../../../src/platform/node/node-fs';
import type { SqlDriver } from '../../../src/core/db/driver';
import type { Repositories } from '../../../src/core/repo';

async function indexOf(db: SqlDriver, cardId: string, path: string) {
  return db.query<{ num: number | null; key: string | null }>(
    'SELECT num, key FROM card_index WHERE card_id = ? AND path = ? ORDER BY num, key', [cardId, path],
  );
}
async function ftsBody(db: SqlDriver, cardId: string) {
  const [row] = await db.query<{ body: string; name: string }>('SELECT name, body FROM card_fts WHERE card_id = ?', [cardId]);
  return row;
}

describe('index maintenance', () => {
  let db: SqlDriver;
  let repos: Repositories;
  beforeEach(async () => {
    ({ db, repos } = await makeTestRepos());
  });

  it('indexes a card when a field is saved', async () => {
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.setField(tiger.id, 'combat_weight', { v: 57000 });
    expect(await indexOf(db, tiger.id, 'combat_weight')).toEqual([{ num: 57000, key: null }]);
    await repos.cards.setField(tiger.id, 'combat_weight', undefined);
    expect(await indexOf(db, tiger.id, 'combat_weight')).toEqual([]);
  });

  it('writes full text on create and rename', async () => {
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger', data: { nickname: { v: 'Tiger' } } });
    expect((await ftsBody(db, tiger.id))!.name).toBe('Tiger');
    await repos.cards.rename(tiger.id, 'Tiger I');
    expect((await ftsBody(db, tiger.id))!.name).toBe('Tiger I');
  });

  it('updates tanks when the gun they mount changes', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: '8.8 cm KwK 36', data: { caliber: { v: 0.088 } } });
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await repos.cards.setField(tiger.id, 'main_guns', { v: [{ gun: { v: gun.id } }] });
    expect(await indexOf(db, tiger.id, 'main_guns.gun>caliber')).toEqual([{ num: 0.088, key: null }]);
    await repos.cards.setField(gun.id, 'caliber', { v: 0.075 });
    expect(await indexOf(db, tiger.id, 'main_guns.gun>caliber')).toEqual([{ num: 0.075, key: null }]);
    await repos.cards.rename(gun.id, '7.5 cm KwK 42');
    expect((await ftsBody(db, tiger.id))!.body).toContain('7.5 cm KwK 42');
  });

  it('rebuilds to the same result', async () => {
    const gun = await repos.cards.create({ typeKey: 'gun', name: 'KwK 36', data: { caliber: { v: 0.088 } } });
    await repos.cards.create({ typeKey: 'tank', name: 'Tiger I', data: { main_guns: { v: [{ _id: 'r', gun: { v: gun.id } }] } } });
    const count = async () => (await db.query<{ n: number }>('SELECT (SELECT COUNT(*) FROM card_index) + (SELECT COUNT(*) FROM card_fts) AS n'))[0]!.n;
    const before = await count();
    expect(await rebuildAll(db, repos.cardTypes)).toEqual({ cards: 2 });
    expect(await count()).toBe(before);
    await rebuildAll(db, repos.cardTypes);
    expect(await count()).toBe(before);
  });
});

describe('bootstrap', () => {
  let tmp: ReturnType<typeof makeTempDir>;
  beforeEach(() => {
    tmp = makeTempDir();
  });
  afterEach(() => tmp.cleanup());

  it('rebuilds the index once when its version is behind', async () => {
    const open = () => ({ db: NodeSqlDriver.open(join(tmp.dir, 'armory.db')), fs: new NodeFileSystem(), libraryDir: tmp.dir });
    const p1 = open();
    const repos = await bootstrap(p1);
    const tiger = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    await p1.db.execute('DELETE FROM card_fts');
    await p1.db.execute("UPDATE setting SET value = '0' WHERE key = 'search_index_version'");
    await p1.db.close();

    const p2 = open();
    await bootstrap(p2);
    expect(await p2.db.query('SELECT card_id FROM card_fts')).toEqual([{ card_id: tiger.id }]);
    const [v] = await p2.db.query<{ value: string }>("SELECT value FROM setting WHERE key = 'search_index_version'");
    expect(v!.value).toBe(String(INDEX_VERSION));
    await p2.db.close();
  });
});
