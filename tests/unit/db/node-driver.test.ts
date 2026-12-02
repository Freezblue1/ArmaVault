import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { NodeSqlDriver } from '../../../src/platform/node/node-driver';
import { makeTempDir } from '../../helpers/tmp';

describe('NodeSqlDriver', () => {
  let db: NodeSqlDriver;
  beforeEach(async () => {
    db = NodeSqlDriver.open(':memory:');
    await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');
  });
  afterEach(async () => {
    await db.close();
  });

  it('binds ? params in query', async () => {
    await db.execute('INSERT INTO t (name) VALUES (?), (?)', ['Tiger', 'Panther']);
    const rows = await db.query<{ name: string }>('SELECT name FROM t WHERE name = ?', ['Panther']);
    expect(rows).toEqual([{ name: 'Panther' }]);
  });

  it('reports changes and last insert rowid from execute', async () => {
    const r = await db.execute('INSERT INTO t (name) VALUES (?)', ['Tiger']);
    expect(r).toEqual({ changes: 1, lastInsertRowid: 1 });
  });

  it('commits a transaction that resolves', async () => {
    await db.transaction(async (tx) => {
      await tx.execute('INSERT INTO t (name) VALUES (?)', ['Tiger']);
    });
    expect(await db.query('SELECT * FROM t')).toHaveLength(1);
  });

  it('rolls back a transaction that throws and rethrows the error', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.execute('INSERT INTO t (name) VALUES (?)', ['Tiger']);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await db.query('SELECT * FROM t')).toHaveLength(0);
  });

  it('runs concurrent transactions one after the other', async () => {
    const order: string[] = [];
    const a = db.transaction(async (tx) => {
      order.push('a-start');
      await tx.execute('INSERT INTO t (name) VALUES (?)', ['A']);
      await new Promise((r) => setTimeout(r, 20));
      order.push('a-end');
    });
    const b = db.transaction(async (tx) => {
      order.push('b-start');
      const rows = await tx.query('SELECT * FROM t');
      order.push(`b-sees-${rows.length}`);
    });
    await Promise.all([a, b]);
    expect(order).toEqual(['a-start', 'a-end', 'b-start', 'b-sees-1']);
  });

  it('joins a nested transaction to the outer one', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.transaction(async (inner) => {
          await inner.execute('INSERT INTO t (name) VALUES (?)', ['inner']);
        });
        throw new Error('outer fails');
      }),
    ).rejects.toThrow('outer fails');
    expect(await db.query('SELECT * FROM t')).toHaveLength(0);
  });

  it('makes root operations wait while a transaction is open', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const tx = db.transaction(async (t) => {
      await t.execute('INSERT INTO t (name) VALUES (?)', ['in-tx']);
      await gate;
    });
    const outside = db.query('SELECT * FROM t');
    release();
    await tx;
    expect(await outside).toHaveLength(1);
  });

  it('supports FTS5 full-text search', async () => {
    await db.exec("CREATE VIRTUAL TABLE f USING fts5(body); INSERT INTO f VALUES ('heavy tank tiger')");
    const rows = await db.query("SELECT body FROM f WHERE f MATCH 'tig*'");
    expect(rows).toHaveLength(1);
  });

  describe('with a file database', () => {
    let tmp: ReturnType<typeof makeTempDir>;
    beforeEach(() => {
      tmp = makeTempDir();
    });
    afterEach(() => tmp.cleanup());

    it('backs up to a file that can be opened', async () => {
      const file = NodeSqlDriver.open(join(tmp.dir, 'a.db'));
      await file.exec("CREATE TABLE x (v TEXT); INSERT INTO x VALUES ('kept')");
      const dest = join(tmp.dir, 'backup.db');
      await file.backup(dest);
      await file.close();
      const copy = NodeSqlDriver.open(dest);
      expect(await copy.query('SELECT v FROM x')).toEqual([{ v: 'kept' }]);
      await copy.close();
    });
  });
});
