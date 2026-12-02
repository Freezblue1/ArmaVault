import { NodeSqlDriver } from '../../src/platform/node/node-driver';
import { runMigrations } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { installBuiltins } from '../../src/core/builtin/install';
import { defaultClock, defaultIdGen, type Clock } from '../../src/core/ids';
import { createRepositories, type Repositories } from '../../src/core/repo';
import type { SqlDriver } from '../../src/core/db/driver';

/** In-memory database with the schema and built-in types installed. */
export async function makeTestDb(): Promise<SqlDriver> {
  const db = NodeSqlDriver.open(':memory:');
  await runMigrations(db, MIGRATIONS);
  await installBuiltins(db, defaultIdGen, defaultClock);
  return db;
}

/** A clock that starts at a fixed instant and advances only when told to. */
export function manualClock(start = '2026-01-01T00:00:00.000Z'): Clock & { advance(ms: number): void } {
  let t = Date.parse(start);
  const clock = (() => new Date(t).toISOString()) as Clock & { advance(ms: number): void };
  clock.advance = (ms: number) => {
    t += ms;
  };
  return clock;
}

export async function makeTestRepos(opts: { clock?: Clock } = {}): Promise<{ db: SqlDriver; repos: Repositories }> {
  const db = await makeTestDb();
  return { db, repos: createRepositories(db, opts.clock ? { clock: opts.clock } : {}) };
}
