import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { bootstrap, type Platform } from '../../../src/core/bootstrap';
import { MIGRATIONS } from '../../../src/core/db/migrations';
import { NodeSqlDriver } from '../../../src/platform/node/node-driver';
import { NodeFileSystem } from '../../../src/platform/node/node-fs';
import { makeTempDir } from '../../helpers/tmp';
import { runMigrations } from '../../../src/core/db/migrate';
import { installBuiltins } from '../../../src/core/builtin/install';
import { LEGACY_DEFS } from '../../../src/core/builtin/legacy/tank-v1';
import { TANK_SECTION_KEYS } from '../../../src/core/builtin/types/tank';
import { defaultClock, defaultIdGen } from '../../../src/core/ids';
import { INDEX_VERSION, INDEX_VERSION_SETTING } from '../../../src/core/search/index-store';
import { createRepositories } from '../../../src/core/repo';

describe('bootstrap', () => {
  let tmp: ReturnType<typeof makeTempDir>;
  const open = (): Platform => ({
    db: NodeSqlDriver.open(join(tmp.dir, 'armory.db')),
    fs: new NodeFileSystem(),
    libraryDir: tmp.dir,
  });
  const now = new Date('2026-12-02T10:00:00Z');

  beforeEach(() => {
    tmp = makeTempDir();
  });
  afterEach(() => tmp.cleanup());

  it('prepares the library and returns working repositories', async () => {
    const p = open();
    const repos = await bootstrap(p, { now });
    const card = await repos.cards.create({ typeKey: 'tank', name: 'Tiger I' });
    expect(card.name).toBe('Tiger I');
    expect(existsSync(join(tmp.dir, 'media'))).toBe(true);
    expect(readdirSync(join(tmp.dir, 'snapshots'))).toEqual(['armory-2026-12-02.db']);
    await p.db.close();
  });

  it('takes no second snapshot on the same day and keeps data across reopen', async () => {
    const p1 = open();
    const repos1 = await bootstrap(p1, { now });
    await repos1.cards.create({ typeKey: 'aircraft', name: 'Bf 109 G-6' });
    await p1.db.close();

    const p2 = open();
    const repos2 = await bootstrap(p2, { now });
    expect((await repos2.cards.list()).map((c) => c.name)).toEqual(['Bf 109 G-6']);
    expect(readdirSync(join(tmp.dir, 'snapshots'))).toEqual(['armory-2026-12-02.db']);
    await p2.db.close();
  });

  it('snapshots before upgrading an existing database', async () => {
    const p1 = open();
    await bootstrap(p1, { now });
    await p1.db.close();

    const p2 = open();
    const next = MIGRATIONS.length + 1;
    const extra = { version: next, name: 'test', up: (db: Platform['db']) => db.exec('CREATE TABLE extra (x)') };
    await bootstrap(p2, { now, migrations: [...MIGRATIONS, extra] });
    expect(readdirSync(join(tmp.dir, 'snapshots')).sort()).toEqual([
      `armory-2026-12-02-pre-migration-v${next}.db`,
      'armory-2026-12-02.db',
    ]);
    await p2.db.close();
  });

  it('moves an old library’s Tank onto the twelve sections at start', async () => {
    const p1 = open();
    await runMigrations(p1.db, MIGRATIONS);
    await installBuiltins(p1.db, defaultIdGen, defaultClock, LEGACY_DEFS);
    await p1.db.close();
    const p2 = open();
    const repos = await bootstrap(p2, { now });
    expect((await repos.cardTypes.get('tank')).groups.map((g) => g.key)).toEqual([...TANK_SECTION_KEYS]);
    await p2.db.close();
  });

  it('snapshots an old library just before moving its Tank', async () => {
    const p1 = open();
    await runMigrations(p1.db, MIGRATIONS);
    await installBuiltins(p1.db, defaultIdGen, defaultClock, LEGACY_DEFS);
    await p1.db.close();
    const p2 = open();
    await bootstrap(p2, { now });
    expect(readdirSync(join(tmp.dir, 'snapshots')).sort()).toEqual([
      'armory-2026-12-02-pre-tank-sections.db',
      'armory-2026-12-02.db',
    ]);
    await p2.db.close();
    const p3 = open();
    await bootstrap(p3, { now });
    expect(readdirSync(join(tmp.dir, 'snapshots'))).toHaveLength(2);
    await p3.db.close();
  });

  it('re-indexes an old library’s cards when it moves its Tank', async () => {
    const p1 = open();
    await runMigrations(p1.db, MIGRATIONS);
    await installBuiltins(p1.db, defaultIdGen, defaultClock, LEGACY_DEFS);
    await createRepositories(p1.db).cards.create({ typeKey: 'tank', name: 'Tiger I', data: { crew: { v: 5 } } });
    // A stale index whose version is already current: only the upgrade itself can refresh it.
    await p1.db.exec('DELETE FROM card_index; DELETE FROM card_fts;');
    await p1.db.execute('INSERT INTO setting (key, value, updated_at) VALUES (?, ?, ?)', [INDEX_VERSION_SETTING, String(INDEX_VERSION), defaultClock()]);
    await p1.db.close();
    const p2 = open();
    await bootstrap(p2, { now });
    expect(await p2.db.query('SELECT name FROM card_fts')).toEqual([{ name: 'Tiger I' }]);
    await p2.db.close();
  });
});
