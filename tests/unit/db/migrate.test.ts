import { beforeEach, describe, expect, it } from 'vitest';
import { NodeSqlDriver } from '../../../src/platform/node/node-driver';
import { runMigrations, type Migration } from '../../../src/core/db/migrate';
import type { SqlDriver } from '../../../src/core/db/driver';

const m = (version: number, sql: string): Migration => ({
  version,
  name: `m${version}`,
  up: (db) => db.exec(sql),
});

async function userVersion(db: SqlDriver): Promise<number> {
  const [row] = await db.query<{ user_version: number }>('PRAGMA user_version');
  return row!.user_version;
}

describe('runMigrations', () => {
  let db: NodeSqlDriver;
  beforeEach(() => {
    db = NodeSqlDriver.open(':memory:');
  });

  it('applies migrations in version order and records the version', async () => {
    const result = await runMigrations(db, [m(2, 'ALTER TABLE a ADD COLUMN b TEXT'), m(1, 'CREATE TABLE a (x)')]);
    expect(result).toEqual({ from: 0, to: 2 });
    expect(await userVersion(db)).toBe(2);
    expect(await db.query('SELECT x, b FROM a')).toEqual([]);
  });

  it('is a no-op when already up to date', async () => {
    const ms = [m(1, 'CREATE TABLE a (x)')];
    await runMigrations(db, ms);
    expect(await runMigrations(db, ms)).toEqual({ from: 1, to: 1 });
  });

  it('rolls back a failing migration and keeps the previous version', async () => {
    await runMigrations(db, [m(1, 'CREATE TABLE a (x)')]);
    await expect(
      runMigrations(db, [m(1, 'CREATE TABLE a (x)'), m(2, 'CREATE TABLE b (y); INSERT INTO nowhere VALUES (1)')]),
    ).rejects.toThrow();
    expect(await userVersion(db)).toBe(1);
    expect(await db.query("SELECT name FROM sqlite_master WHERE name = 'b'")).toEqual([]);
  });

  it('calls beforeMigrate with the starting version only when migrations are pending', async () => {
    const calls: number[] = [];
    const before = (from: number) => {
      calls.push(from);
      return Promise.resolve();
    };
    await runMigrations(db, [m(1, 'CREATE TABLE a (x)')], before);
    await runMigrations(db, [m(1, 'CREATE TABLE a (x)')], before);
    await runMigrations(db, [m(1, 'CREATE TABLE a (x)'), m(2, 'CREATE TABLE b (y)')], before);
    expect(calls).toEqual([0, 1]);
  });
});
