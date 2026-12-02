import { NodeSqlDriver } from '../../src/platform/node/node-driver';
import { runMigrations } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { installBuiltins } from '../../src/core/builtin/install';
import { defaultClock, defaultIdGen } from '../../src/core/ids';
import type { SqlDriver } from '../../src/core/db/driver';

/** In-memory database with the schema and built-in types installed. */
export async function makeTestDb(): Promise<SqlDriver> {
  const db = NodeSqlDriver.open(':memory:');
  await runMigrations(db, MIGRATIONS);
  await installBuiltins(db, defaultIdGen, defaultClock);
  return db;
}
