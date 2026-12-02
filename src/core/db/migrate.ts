import type { SqlDriver } from './driver';

export interface Migration {
  version: number;
  name: string;
  up(db: SqlDriver): Promise<void>;
}

async function currentVersion(db: SqlDriver): Promise<number> {
  const [row] = await db.query<{ user_version: number }>('PRAGMA user_version');
  return row?.user_version ?? 0;
}

/**
 * Applies pending migrations in version order, each in its own transaction, recording
 * progress in PRAGMA user_version. `beforeMigrate` runs once, before the first pending one.
 */
export async function runMigrations(
  db: SqlDriver,
  migrations: Migration[],
  beforeMigrate?: (from: number) => Promise<void>,
): Promise<{ from: number; to: number }> {
  const from = await currentVersion(db);
  const pending = [...migrations].sort((a, b) => a.version - b.version).filter((m) => m.version > from);
  if (pending.length === 0) return { from, to: from };
  if (beforeMigrate) await beforeMigrate(from);
  let to = from;
  for (const m of pending) {
    await db.transaction(async (tx) => {
      await m.up(tx);
      await tx.exec(`PRAGMA user_version = ${Math.trunc(m.version)}`);
    });
    to = m.version;
  }
  return { from, to };
}
