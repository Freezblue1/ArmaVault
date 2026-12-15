/* eslint-disable @typescript-eslint/require-await -- stubbed database copies answer at once */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos, manualClock } from '../../helpers/test-db';
import { FakeLibraryHost } from '../../helpers/fake-library-host';
import { isSyncedPath } from '../../../src/core/library/synced';
import { MIGRATIONS } from '../../../src/core/db/migrations';
import type { BackupManifest, Repositories } from '../../../src/core/repo';
import type { SqlDriver } from '../../../src/core/db/driver';

const MAX = Math.max(...MIGRATIONS.map((m) => m.version));
const manifest = (schema: number): BackupManifest => ({
  format: 1, app: '0.6.0', schema, createdAt: '2026-12-15T09:00:00.000Z', cards: 3, pictures: 2, sources: 1, mediaBytes: 10,
});

let repos: Repositories;
let db: SqlDriver;
let cleanup: () => void;
let host: FakeLibraryHost;

beforeEach(async () => {
  host = new FakeLibraryHost();
  ({ repos, db, cleanup } = await makeTestRepos({ clock: manualClock('2026-12-15T10:00:00.000Z'), host }));
  db.backup = async () => undefined; // the fake folders aren't on disk
});
afterEach(() => cleanup());

describe('restore', () => {
  it('describes a backup next to the current library', async () => {
    host.backups.set('C:/b.zip', manifest(MAX));
    await repos.cards.create({ typeKey: 'tank', name: 'A' });
    expect(await repos.libraryOps.inspectRestore('C:/b.zip')).toEqual({ ok: true, manifest: manifest(MAX), current: { cards: 1 } });
  });

  it('refuses a file that isn’t a backup', async () => {
    expect(await repos.libraryOps.inspectRestore('C:/holiday.zip')).toEqual({
      ok: false, reason: 'not_backup', message: 'This file isn’t an Armory Codex backup.',
    });
  });

  it('refuses a backup from a newer version before writing anything (Review Focus 3)', async () => {
    host.backups.set('C:/b.zip', manifest(MAX + 1));
    expect(await repos.libraryOps.inspectRestore('C:/b.zip')).toEqual({
      ok: false, reason: 'newer', message: `This backup was made by a newer version of Armory Codex (schema ${MAX + 1}). Update the app first.`,
    });
    await expect(repos.libraryOps.restore('C:/b.zip', () => undefined)).rejects.toThrow('newer version');
    expect(host.called('extractBackup')).toHaveLength(0);
    expect(host.called('switchLibrary')).toHaveLength(0);
  });

  it('restores an older backup (migrations run at the next start)', async () => {
    host.backups.set('C:/b.zip', manifest(MAX - 1));
    host.extractResult = { dir: 'C:/lib/library-restored-2026-12-15', missing: 0 };
    host.checkResult = { ok: true, schema: MAX - 1 };
    expect(await repos.libraryOps.restore('C:/b.zip', () => undefined)).toBe('switched');
    expect(host.called('extractBackup')[0]!.args).toEqual(['C:/b.zip', '2026-12-15']);
    expect(host.called('switchLibrary').map((c) => c.args[0])).toEqual(['C:/lib/library-restored-2026-12-15']);
  });

  it('stops on missing pictures until the owner accepts, without unpacking twice', async () => {
    host.backups.set('C:/b.zip', manifest(MAX));
    host.extractResult = { dir: 'C:/lib/r', missing: 3 };
    host.checkResult = { ok: true, schema: MAX };
    expect(await repos.libraryOps.restore('C:/b.zip', () => undefined)).toEqual({ missing: 3 });
    expect(host.called('switchLibrary')).toHaveLength(0);
    expect(await repos.libraryOps.restore('C:/b.zip', () => undefined, { acceptMissing: true })).toBe('switched');
    expect(host.called('extractBackup')).toHaveLength(1);
    expect(host.called('switchLibrary')[0]!.args).toEqual(['C:/lib/r']);
  });

  it('Cancel at the missing-pictures prompt removes the unpacked folder', async () => {
    host.backups.set('C:/b.zip', manifest(MAX));
    host.extractResult = { dir: 'C:/lib/r', missing: 3 };
    host.checkResult = { ok: true, schema: MAX };
    expect(await repos.libraryOps.restore('C:/b.zip', () => undefined)).toEqual({ missing: 3 });
    await repos.libraryOps.discardRestore('C:/b.zip');
    expect(host.called('discardRestore').map((c) => c.args[0])).toEqual(['C:/lib/r']);
    await repos.libraryOps.restore('C:/b.zip', () => undefined);
    expect(host.called('extractBackup')).toHaveLength(2);
  });

  it('refuses a damaged backup', async () => {
    host.backups.set('C:/b.zip', manifest(MAX));
    host.checkResult = { ok: false, schema: 0, error: 'database disk image is malformed' };
    await expect(repos.libraryOps.restore('C:/b.zip', () => undefined)).rejects.toThrow('This backup is damaged and can’t be restored.');
    expect(host.called('switchLibrary')).toHaveLength(0);
    expect(host.called('discardRestore').map((c) => c.args[0])).toEqual(['C:/lib/library-restored']);
  });
});

describe('moving the library', () => {
  const onedrive = 'C:\\Users\\Miche\\OneDrive\\Документы\\Armory Codex';

  it('copies, checks, then switches (Review Focus 5)', async () => {
    const copies: string[] = [];
    db.backup = async (dest: string) => void copies.push(dest);
    await repos.libraryOps.moveLibrary(onedrive, () => undefined);
    expect(copies).toEqual([`${onedrive}/armory.db.partial`]);
    expect(host.calls.map((c) => c.fn).filter((f) => ['copyLibrary', 'checkLibrary', 'switchLibrary'].includes(f)))
      .toEqual(['copyLibrary', 'checkLibrary', 'switchLibrary']);
    expect(host.called('switchLibrary')[0]!.args).toEqual([onedrive]);
  });

  it('stays put when the copy fails or doesn’t check out', async () => {
    host.fail.copyLibrary = new Error('Pick an empty folder for the library.');
    await expect(repos.libraryOps.moveLibrary('D:/x', () => undefined)).rejects.toThrow('Pick an empty folder for the library.');
    delete host.fail.copyLibrary;
    host.checkResult = { ok: false, schema: 0, error: 'disk I/O error' };
    await expect(repos.libraryOps.moveLibrary('D:/y', () => undefined)).rejects.toThrow('The copy in D:/y didn’t check out (disk I/O error). Your library stays where it is.');
    expect(host.called('switchLibrary')).toHaveLength(0);
  });

  it('Cancel on a move still waiting behind an automatic backup cancels only the move', async () => {
    host.cfg.backup = { folder: 'D:/Backups', every: 'day', keep: 4 };
    host.folders.set('D:/Backups', new Map());
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    host.during = () => gate;
    const auto = repos.backup.runAutoBackup(new Date(2026, 11, 15, 9));
    await new Promise((r) => setTimeout(r, 10));
    const move = repos.libraryOps.moveLibrary('D:/z', () => undefined);
    await new Promise((r) => setTimeout(r, 10));
    repos.libraryOps.cancel();
    expect(host.cancelled).toBe(false);
    release();
    expect(await auto).toBe('done');
    await expect(move).rejects.toThrow('Cancelled');
    expect(host.called('copyLibrary')).toHaveLength(0);
  });

  it('holds Delete forever while copying', async () => {
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    await repos.cards.softDelete(a.id);
    const order: string[] = [];
    let purge: Promise<void> | undefined;
    host.during = async () => {
      purge = repos.trash.purge([{ kind: 'card', id: a.id }]).then(() => void order.push('purge'));
      await new Promise((r) => setTimeout(r, 20));
      order.push('copy');
    };
    await repos.libraryOps.moveLibrary('D:/z', () => undefined);
    await purge;
    expect(order).toEqual(['copy', 'purge']);
  });

  it('knows synced folders', () => {
    expect(isSyncedPath(onedrive)).toBe(true);
    expect(isSyncedPath('C:\\Users\\Miche\\OneDrive - Contoso\\Lib')).toBe(true);
    expect(isSyncedPath('D:\\Dropbox\\x')).toBe(true);
    expect(isSyncedPath('G:/My Drive/Armory')).toBe(true);
    expect(isSyncedPath('C:\\Users\\Miche\\iCloudDrive\\x')).toBe(true);
    expect(isSyncedPath('D:\\Backups')).toBe(false);
    expect(isSyncedPath('D:\\Dropboxes of stuff')).toBe(false);
  });
});
