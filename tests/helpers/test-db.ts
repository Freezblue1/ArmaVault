import type { LibraryHost } from '../../src/core/library/host';
import { NodeSqlDriver } from '../../src/platform/node/node-driver';
import { runMigrations } from '../../src/core/db/migrate';
import { MIGRATIONS } from '../../src/core/db/migrations';
import { installBuiltins } from '../../src/core/builtin/install';
import { defaultClock, defaultIdGen, type Clock } from '../../src/core/ids';
import { createRepositories, type Repositories } from '../../src/core/repo';
import type { SqlDriver } from '../../src/core/db/driver';
import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeMediaStore } from '../../src/platform/node/node-media';
import { FixtureWebFetcher } from '../../src/platform/node/fixture-web';
import type { WebFetcher } from '../../src/core/web/fetcher';

/** Saved Wikipedia/Wikidata/Commons responses (Round C); unknown URLs behave as offline. */
export const WIKI_FIXTURES = join(process.cwd(), 'tests', 'fixtures', 'wiki');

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

/**
 * Test database plus repositories. Images go to a temp media folder, created only when an image
 * is first added; `cleanup` removes it.
 */
export async function makeTestRepos(opts: { clock?: Clock; web?: WebFetcher; host?: LibraryHost } = {}): Promise<{
  db: SqlDriver; repos: Repositories; mediaDir: string; cleanup: () => void;
}> {
  const db = await makeTestDb();
  const mediaDir = join(tmpdir(), `armory-media-${randomUUID()}`);
  const media = new NodeMediaStore(mediaDir);
  return {
    db, mediaDir,
    repos: createRepositories(db, { media, web: opts.web ?? new FixtureWebFetcher(WIKI_FIXTURES), ...(opts.clock ? { clock: opts.clock } : {}), ...(opts.host ? { host: opts.host } : {}) }),
    cleanup: () => rmSync(mediaDir, { recursive: true, force: true }),
  };
}
