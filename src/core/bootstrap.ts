import { installBuiltins } from './builtin/install';
import { tankNeedsUpgrade, upgradeTankSections } from './builtin/upgrade-tank';
import type { SqlDriver } from './db/driver';
import { runMigrations, type Migration } from './db/migrate';
import { MIGRATIONS } from './db/migrations';
import type { FileSystem } from './fs';
import type { MediaStore } from './media/store';
import { defaultClock, defaultIdGen } from './ids';
import { createRepositories, type Repositories } from './repo';
import { runSnapshot } from './snapshot';
import { INDEX_VERSION, INDEX_VERSION_SETTING, rebuildAll } from './search/index-store';
import type { WebFetcher } from './web/fetcher';
import type { LibraryHost } from './library/host';

export type Platform = { db: SqlDriver; fs: FileSystem; libraryDir: string; media?: MediaStore; web?: WebFetcher; host?: LibraryHost };

/**
 * Prepares the library folder, snapshots before any upgrade of an existing database, applies
 * migrations, installs built-in types (moving an old Tank onto its own sections once) and takes the
 * daily snapshot.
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
  if (await tankNeedsUpgrade(db)) await runSnapshot(db, fs, snapshotsDir, now, { force: 'pre-tank-sections' });
  await installBuiltins(db, defaultIdGen, defaultClock);
  const tankMoved = (await upgradeTankSections(db, defaultIdGen, defaultClock)) === 'upgraded';
  const repos = createRepositories(db, { ...(platform.media ? { media: platform.media } : {}), ...(platform.web ? { web: platform.web } : {}), ...(platform.host ? { host: platform.host } : {}) });
  const [v] = await db.query<{ value: string }>('SELECT value FROM setting WHERE key = ?', [INDEX_VERSION_SETTING]);
  if (tankMoved || v?.value !== String(INDEX_VERSION)) {
    await rebuildAll(db, repos.cardTypes);
    await db.execute(
      `INSERT INTO setting (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      [INDEX_VERSION_SETTING, String(INDEX_VERSION), defaultClock()],
    );
  }
  await runSnapshot(db, fs, snapshotsDir, now);
  // Unused image files go in the background; a failure only means they wait for the next start.
  void repos.media.cleanup().catch(() => undefined);
  // An automatic backup, when one is due, runs in the background; failures are recorded for Settings.
  void repos.backup.runAutoBackup(now).catch(() => undefined);
  return repos;
}
