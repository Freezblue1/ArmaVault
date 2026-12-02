import { installBuiltins } from './builtin/install';
import type { SqlDriver } from './db/driver';
import { runMigrations, type Migration } from './db/migrate';
import { MIGRATIONS } from './db/migrations';
import type { FileSystem } from './fs';
import { defaultClock, defaultIdGen } from './ids';
import { createRepositories, type Repositories } from './repo';
import { runSnapshot } from './snapshot';

export type Platform = { db: SqlDriver; fs: FileSystem; libraryDir: string };

/**
 * Prepares the library folder, snapshots before any upgrade of an existing database, applies
 * migrations, installs built-in types and takes the daily snapshot.
 */
export async function bootstrap(
  platform: Platform,
  opts: { now?: Date; migrations?: Migration[] } = {},
): Promise<Repositories> {
  const { db, fs, libraryDir } = platform;
  const now = opts.now ?? new Date();
  const migrations = opts.migrations ?? MIGRATIONS;
  const snapshotsDir = fs.join(libraryDir, 'snapshots');
  await fs.mkdirp(fs.join(libraryDir, 'media'));
  await fs.mkdirp(snapshotsDir);

  const target = Math.max(0, ...migrations.map((m) => m.version));
  await runMigrations(db, migrations, async (from) => {
    if (from > 0) await runSnapshot(db, fs, snapshotsDir, now, { force: `pre-migration-v${target}` });
  });
  await installBuiltins(db, defaultIdGen, defaultClock);
  await runSnapshot(db, fs, snapshotsDir, now);
  return createRepositories(db);
}
