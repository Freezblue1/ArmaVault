import type { SqlDriver } from './db/driver';
import type { FileSystem } from './fs';

export type { FileSystem } from './fs';

const DAILY = /^armory-(\d{4}-\d{2}-\d{2})\.db$/;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Decides today's snapshot: create one if no snapshot exists for today's UTC date, and remove the
 * oldest daily snapshots beyond `keep` (counting the new one). Other files are ignored.
 */
export function planSnapshot(existing: string[], now: Date, keep = 7): { create: string | null; remove: string[] } {
  const today = `armory-${isoDay(now)}.db`;
  const daily = existing.filter((f) => DAILY.test(f)).sort();
  const create = daily.includes(today) ? null : today;
  const all = create ? [...daily, create].sort() : daily;
  const remove = all.slice(0, Math.max(0, all.length - keep)).filter((f) => f !== create);
  return { create, remove };
}

/** Copies the database into `snapshotsDir`. With `force`, always writes `armory-<date>-<force>.db`. */
export async function runSnapshot(
  db: SqlDriver,
  fs: FileSystem,
  snapshotsDir: string,
  now: Date,
  opts: { force?: string } = {},
): Promise<void> {
  await fs.mkdirp(snapshotsDir);
  if (opts.force) {
    await db.backup(fs.join(snapshotsDir, `armory-${isoDay(now)}-${opts.force}.db`));
    return;
  }
  const plan = planSnapshot(await fs.listDir(snapshotsDir), now);
  if (plan.create) await db.backup(fs.join(snapshotsDir, plan.create));
  for (const f of plan.remove) await fs.remove(fs.join(snapshotsDir, f));
}
