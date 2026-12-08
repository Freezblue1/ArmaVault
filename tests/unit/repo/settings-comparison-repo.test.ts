import { beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos } from '../../helpers/test-db';
import { NodeSqlDriver } from '../../../src/platform/node/node-driver';
import { runMigrations } from '../../../src/core/db/migrate';
import { MIGRATIONS } from '../../../src/core/db/migrations';
import type { Repositories } from '../../../src/core/repo';
import type { SqlDriver } from '../../../src/core/db/driver';

describe('SettingsRepo', () => {
  let repos: Repositories;
  let db: SqlDriver;
  beforeEach(async () => {
    ({ repos, db } = await makeTestRepos());
  });

  it('stores unit preferences and theme, with defaults and sanitizing', async () => {
    expect(await repos.settings.unitPrefs()).toEqual({ system: 'metric', overrides: {} });
    expect(await repos.settings.theme()).toBe('system');
    await repos.settings.setUnitPrefs({ system: 'imperial', overrides: { speed: 'kn' } });
    await repos.settings.setTheme('dark');
    expect(await repos.settings.unitPrefs()).toEqual({ system: 'imperial', overrides: { speed: 'kn' } });
    expect(await repos.settings.theme()).toBe('dark');
    await repos.settings.setTheme('light');
    expect(await repos.settings.theme()).toBe('light');
  });

  it('falls back to defaults for unknown stored values', async () => {
    await db.execute(`INSERT INTO setting (key, value, updated_at) VALUES ('theme', '"purple"', 't')`);
    await db.execute(`INSERT INTO setting (key, value, updated_at) VALUES ('units', '{"system":"cubits"}', 't')`);
    expect(await repos.settings.theme()).toBe('system');
    expect(await repos.settings.unitPrefs()).toEqual({ system: 'metric', overrides: {} });
  });

  it('falls back to defaults for a stored value that is not JSON', async () => {
    await db.execute(`INSERT INTO setting (key, value, updated_at) VALUES ('theme', 'not json', 't')`);
    expect(await repos.settings.theme()).toBe('system');
  });
});

describe('ComparisonRepo', () => {
  let repos: Repositories;
  let a: string, b: string, d: string, e: string, f: string;
  beforeEach(async () => {
    ({ repos } = await makeTestRepos());
    const ids = await Promise.all(['A', 'B', 'D', 'E', 'F'].map(async (n) => (await repos.cards.create({ typeKey: 'tank', name: n })).id));
    [a, b, d, e, f] = ids as [string, string, string, string, string];
  });

  it('creates, renames, reorders cards, soft-deletes and restores comparisons', async () => {
    const c = await repos.comparisons.create('  Tiger   vs T-34 ', [a, b, a]);
    expect(c).toMatchObject({ name: 'Tiger vs T-34', cardIds: [a, b] });
    await repos.comparisons.setCards(c.id, [b, a, d]);
    expect((await repos.comparisons.get(c.id))!.cardIds).toEqual([b, a, d]);
    await repos.comparisons.rename(c.id, 'Heavy vs medium');
    await repos.comparisons.remove(c.id);
    expect(await repos.comparisons.list()).toEqual([]);
    expect(await repos.comparisons.get(c.id)).toBeNull();
    await repos.comparisons.restore(c.id);
    expect((await repos.comparisons.list()).map((x) => x.name)).toEqual(['Heavy vs medium']);
  });

  it('lists live comparisons by name', async () => {
    await repos.comparisons.create('Zulu', [a]);
    await repos.comparisons.create('alpha', [b]);
    expect((await repos.comparisons.list()).map((x) => x.name)).toEqual(['alpha', 'Zulu']);
  });

  it('refuses empty names and card lists outside 1 to 4', async () => {
    await expect(repos.comparisons.create(' ', [a])).rejects.toThrow('A comparison needs a name');
    await expect(repos.comparisons.create('X', [])).rejects.toThrow('A comparison holds 1 to 4 cards');
    await expect(repos.comparisons.create('X', [a, b, d, e, f])).rejects.toThrow('A comparison holds 1 to 4 cards');
    const c = await repos.comparisons.create('X', [a]);
    await expect(repos.comparisons.setCards(c.id, [])).rejects.toThrow('A comparison holds 1 to 4 cards');
    await expect(repos.comparisons.rename(c.id, '  ')).rejects.toThrow('A comparison needs a name');
  });
});

describe('migration 006', () => {
  it('upgrades a version 5 library with the comparison table', async () => {
    const db = NodeSqlDriver.open(':memory:');
    await runMigrations(db, MIGRATIONS.filter((m) => m.version <= 5));
    await runMigrations(db, MIGRATIONS);
    const [{ user_version }] = await db.query<{ user_version: number }>('PRAGMA user_version') as [{ user_version: number }];
    expect(user_version).toBe(MIGRATIONS[MIGRATIONS.length - 1]!.version);
    const tables = (await db.query<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`)).map((t) => t.name);
    expect(tables).toEqual(expect.arrayContaining(['comparison', 'setting']));
    await db.execute(`INSERT INTO comparison (id, name, card_ids, created_at, updated_at) VALUES ('c', 'n', '[]', 't', 't')`);
  });
});
