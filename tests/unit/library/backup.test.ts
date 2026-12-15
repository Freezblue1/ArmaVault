/* eslint-disable @typescript-eslint/require-await -- the fake host answers at once */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeTestRepos, manualClock } from '../../helpers/test-db';
import { jpegBytes, pngBytes } from '../../helpers/images';
import { FakeLibraryHost } from '../../helpers/fake-library-host';
import { backupName, isAutoBackupName, makeManifest, mediaFileList, planAutoBackup } from '../../../src/core/library/backup';
import type { Repositories } from '../../../src/core/repo';
import type { SqlDriver } from '../../../src/core/db/driver';

describe('backup names', () => {
  it('names backups', () => {
    expect(backupName('manual', '2026-12-15', [])).toBe('Armory Codex backup 2026-12-15.zip');
    expect(backupName('manual', '2026-12-15', ['Armory Codex backup 2026-12-15.zip'])).toBe('Armory Codex backup 2026-12-15 (2).zip');
    expect(backupName('manual', '2026-12-15', ['Armory Codex backup 2026-12-15.zip', 'Armory Codex backup 2026-12-15 (2).zip']))
      .toBe('Armory Codex backup 2026-12-15 (3).zip');
    expect(backupName('auto', '2026-12-15', [])).toBe('Armory Codex auto-backup 2026-12-15.zip');
    expect(isAutoBackupName('Armory Codex auto-backup 2026-12-15.zip')).toBe('2026-12-15');
    expect(isAutoBackupName('Armory Codex auto-backup notes.txt')).toBeNull();
    expect(isAutoBackupName('Armory Codex backup 2026-12-15.zip')).toBeNull();
    expect(isAutoBackupName('Armory Codex auto-backup 2026-12-15.zip.partial')).toBeNull();
  });
});

describe('planAutoBackup (Review Focus 2)', () => {
  const autos = ['2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03', '2026-12-10'].map((d) => `Armory Codex auto-backup ${d}.zip`);
  const others = [
    'Armory Codex backup 2026-12-01.zip', 'Armory Codex backup 2026-12-01 (2).zip', 'Armory Codex auto-backup notes.txt',
    'holiday.zip', 'Armory Codex auto-backup 2026-11-01.zip.partial',
  ];
  const files = [...autos, ...others];

  it('is not due within the period', () => {
    expect(planAutoBackup(files, new Date(2026, 11, 13, 9), 'week', 4)).toEqual({ due: false, remove: [] });
  });

  it('when due, removes only the oldest auto-backups beyond Keep and the app’s leftovers', () => {
    const plan = planAutoBackup(files, new Date(2026, 11, 21, 9), 'week', 4);
    expect(plan.due).toBe(true);
    expect(plan.remove.sort()).toEqual([
      'Armory Codex auto-backup 2026-11-01.zip.partial', 'Armory Codex auto-backup 2026-11-12.zip', 'Armory Codex auto-backup 2026-11-19.zip',
    ]);
  });

  it('is due daily, monthly, and with nothing there yet', () => {
    expect(planAutoBackup(files, new Date(2026, 11, 11, 0, 5), 'day', 4).due).toBe(true);
    expect(planAutoBackup(files, new Date(2026, 11, 10, 23), 'day', 4).due).toBe(false);
    expect(planAutoBackup(files, new Date(2027, 0, 9), 'month', 4).due).toBe(false);
    expect(planAutoBackup(files, new Date(2027, 0, 10), 'month', 4).due).toBe(true);
    expect(planAutoBackup(['holiday.zip'], new Date(2026, 11, 15), 'week', 2)).toEqual({ due: true, remove: [] });
  });
});

describe('backup contents', () => {
  let repos: Repositories;
  let db: SqlDriver;
  let cleanup: () => void;
  beforeEach(async () => ({ repos, db, cleanup } = await makeTestRepos()));
  afterEach(() => cleanup());

  it('writes the manifest counts', async () => {
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    await repos.cards.create({ typeKey: 'tank', name: 'B' });
    await repos.cards.create({ typeKey: 'tank', name: 'C' });
    await repos.cards.softDelete((await repos.cards.create({ typeKey: 'tank', name: 'D' })).id);
    await repos.media.add(a.id, { bytes: pngBytes(20, 20, { seed: 1 }) });
    await repos.media.add(a.id, { bytes: pngBytes(20, 20, { seed: 2 }) });
    await repos.sources.create({ kind: 'book', title: 'X' });
    const v = (await db.query<{ v: number }>('SELECT user_version AS v FROM pragma_user_version'))[0]!.v;
    const m = await makeManifest(db, '0.6.0', new Date('2026-12-15T10:00:00.000Z'));
    expect(m).toMatchObject({ format: 1, app: '0.6.0', schema: v, createdAt: '2026-12-15T10:00:00.000Z', cards: 3, pictures: 2, sources: 1 });
    expect(m.mediaBytes).toBeGreaterThan(0);
  });

  it('lists picture files with their thumbnails, including pictures in the Trash', async () => {
    const card = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const big = await repos.media.add(card.id, { bytes: jpegBytes(4000, 3000) });
    const small = await repos.media.add(card.id, { bytes: pngBytes(200, 100) });
    await repos.media.remove(small.id);
    const [b] = await db.query<{ sha256: string }>('SELECT sha256 FROM media m JOIN card_media cm ON cm.media_id = m.id WHERE cm.id = ?', [big.id]);
    const [s] = await db.query<{ sha256: string }>('SELECT sha256 FROM media m JOIN card_media cm ON cm.media_id = m.id WHERE cm.id = ?', [small.id]);
    const files = await mediaFileList(db);
    expect(files.sort()).toEqual([
      `${b!.sha256.slice(0, 2)}/${b!.sha256}.jpg`, `${s!.sha256.slice(0, 2)}/${s!.sha256}.png`,
      `thumbs/${b!.sha256}_1600.jpg`, `thumbs/${b!.sha256}_320.jpg`,
    ].sort());
  });
});

describe('BackupService', () => {
  let repos: Repositories;
  let db: SqlDriver;
  let cleanup: () => void;
  let host: FakeLibraryHost;
  const clock = manualClock('2026-12-15T10:00:00.000Z');
  const copies: string[] = [];
  beforeEach(async () => {
    host = new FakeLibraryHost();
    ({ repos, db, cleanup } = await makeTestRepos({ clock, host }));
  });
  afterEach(() => {
    cleanup();
    for (const c of copies.splice(0)) rmSync(c, { force: true, recursive: true });
  });
  const outDir = () => {
    const d = join(tmpdir(), `armory-out-${randomUUID()}`).replaceAll('\\', '/');
    mkdirSync(d, { recursive: true });
    copies.push(d);
    return d;
  };

  it('backs up to the picked file and remembers when', async () => {
    host.picks.save = `${outDir()}/Armory Codex backup.zip`;
    copies.push(`${host.picks.save}.db.partial`);
    await repos.cards.create({ typeKey: 'tank', name: 'A' });
    const res = await repos.backup.backupNow(() => undefined);
    expect(host.called('pickSave')[0]!.args).toEqual(['Armory Codex backup 2026-12-15.zip', 'zip']);
    expect(res).toMatchObject({ path: host.picks.save, manifest: { cards: 1 } });
    expect(host.written[0]!.dbCopy).toBe(`${host.picks.save}.db.partial`);
    expect(await repos.backup.lastBackup()).toBe('2026-12-15T10:00:00.000Z');
  });

  it('does nothing when the save dialog is cancelled', async () => {
    host.picks.save = null;
    expect(await repos.backup.backupNow(() => undefined)).toBeNull();
    expect(host.called('writeBackup')).toHaveLength(0);
    expect(await repos.backup.lastBackup()).toBeNull();
  });

  it('takes the database copy before listing pictures, so every picture in the copy is in the zip (Review Focus 1)', async () => {
    const dir = outDir();
    host.picks.save = `${dir}/b.zip`;
    const card = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    await repos.media.add(card.id, { bytes: pngBytes(20, 20, { seed: 1 }) });
    const realBackup = db.backup.bind(db);
    db.backup = async (dest: string) => {
      await realBackup(dest);
      await repos.media.add(card.id, { bytes: pngBytes(20, 20, { seed: 2 }) }); // imported right after the copy
    };
    await repos.backup.backupNow(() => undefined);
    const { dbCopy, mediaFiles } = host.written[0]!;
    expect(existsSync(dbCopy)).toBe(true);
    const copy = new DatabaseSync(dbCopy, { readOnly: true });
    const rows = copy.prepare('SELECT m.sha256, m.ext FROM media m JOIN card_media cm ON cm.media_id = m.id').all() as { sha256: string; ext: string }[];
    copy.close();
    copies.push(dbCopy);
    expect(rows).toHaveLength(1);
    for (const r of rows) expect(mediaFiles).toContain(`${r.sha256.slice(0, 2)}/${r.sha256}.${r.ext}`);
    expect(mediaFiles.filter((f) => !f.startsWith('thumbs/'))).toHaveLength(2);
  });

  it('holds Delete forever until the backup ends', async () => {
    host.picks.save = `${outDir()}/b.zip`;
    const a = await repos.cards.create({ typeKey: 'tank', name: 'A' });
    await repos.cards.softDelete(a.id);
    const order: string[] = [];
    let purge: Promise<void> | undefined;
    host.during = async () => {
      purge = repos.trash.purge([{ kind: 'card', id: a.id }]).then(() => void order.push('purge'));
      await new Promise((r) => setTimeout(r, 20));
      order.push('backup');
    };
    await repos.backup.backupNow(() => undefined);
    await purge;
    expect(order).toEqual(['backup', 'purge']);
  });

  it('runs an automatic backup when due, rotates, and clears an old error', async () => {
    const folder = 'D:/Backups/Armory Codex';
    host.cfg.backup = { folder, every: 'week', keep: 2, lastError: { at: 'x', message: 'old' } };
    host.folders.set(folder, new Map([
      ['Armory Codex auto-backup 2026-11-20.zip', 1], ['Armory Codex auto-backup 2026-11-27.zip', 1], ['notes.txt', 1],
    ]));
    host.during = async () => undefined;
    const realBackup = db.backup.bind(db);
    db.backup = async () => undefined; // the fake folder isn't on disk
    expect(await repos.backup.runAutoBackup(new Date(2026, 11, 15, 9))).toBe('done');
    db.backup = realBackup;
    expect(host.written[0]!.dest).toBe(`${folder}/Armory Codex auto-backup 2026-12-15.zip`);
    expect(host.called('removeInFolder').map((c) => c.args[1])).toEqual(['Armory Codex auto-backup 2026-11-20.zip']);
    expect([...host.folders.get(folder)!.keys()].sort()).toEqual(['Armory Codex auto-backup 2026-11-27.zip', 'Armory Codex auto-backup 2026-12-15.zip', 'notes.txt']);
    expect(host.cfg.backup.lastError).toBeUndefined();
    expect(await repos.backup.lastBackup()).not.toBeNull();
  });

  it('skips automatic backups while the moved library is missing, so real backups aren’t rotated away', async () => {
    const folder = 'D:/Backups';
    host.cfg.backup = { folder, every: 'day', keep: 2 };
    host.folders.set(folder, new Map([['Armory Codex auto-backup 2026-11-20.zip', 1], ['Armory Codex auto-backup 2026-11-27.zip', 1]]));
    host.infoResult = { ...host.infoResult, movedMissing: true };
    expect(await repos.backup.runAutoBackup(new Date(2026, 11, 15, 9))).toBe('skipped');
    expect(host.called('writeBackup')).toHaveLength(0);
    expect(host.called('removeInFolder')).toHaveLength(0);
  });

  it('Cancel on a backup still waiting behind the automatic one cancels only that backup', async () => {
    const folder = 'D:/Backups';
    host.cfg.backup = { folder, every: 'day', keep: 4 };
    host.folders.set(folder, new Map());
    host.folders.set('C:/out', new Map());
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    host.during = () => gate;
    const realBackup = db.backup.bind(db);
    db.backup = async () => undefined;
    const auto = repos.backup.runAutoBackup(new Date(2026, 11, 15, 9));
    await new Promise((r) => setTimeout(r, 10));
    const manual = repos.backup.backupNow(() => undefined);
    await new Promise((r) => setTimeout(r, 10));
    repos.backup.cancel();
    expect(host.cancelled).toBe(false);
    release();
    expect(await auto).toBe('done');
    await expect(manual).rejects.toThrow('Cancelled');
    expect(host.called('writeBackup')).toHaveLength(1);
    db.backup = realBackup;
  });

  it('records a missing folder', async () => {
    host.cfg.backup = { folder: 'D:\\Backups', every: 'week', keep: 4 };
    expect(await repos.backup.runAutoBackup(new Date(2026, 11, 15, 9))).toBe('failed');
    expect(host.cfg.backup.lastError).toEqual({ at: '2026-12-15T10:00:00.000Z', message: 'The folder D:\\Backups isn’t available.' });
    expect(host.called('writeBackup')).toHaveLength(0);
  });

  it('records a failed write', async () => {
    const folder = 'D:/B';
    host.cfg.backup = { folder, every: 'week', keep: 4 };
    host.folders.set(folder, new Map());
    host.fail.writeBackup = new Error('There is not enough space on the disk.');
    db.backup = async () => undefined;
    expect(await repos.backup.runAutoBackup(new Date(2026, 11, 15, 9))).toBe('failed');
    expect(host.cfg.backup.lastError?.message).toBe('Couldn’t write the automatic backup: There is not enough space on the disk.');
  });

  it('does nothing without a folder, or when not due', async () => {
    expect(await repos.backup.runAutoBackup(new Date(2026, 11, 15, 9))).toBe('skipped');
    host.cfg.backup = { folder: 'D:/B', every: 'week', keep: 4 };
    host.folders.set('D:/B', new Map([['Armory Codex auto-backup 2026-12-14.zip', 1]]));
    expect(await repos.backup.runAutoBackup(new Date(2026, 11, 15, 9))).toBe('skipped');
    expect(host.called('writeBackup')).toHaveLength(0);
  });
});
