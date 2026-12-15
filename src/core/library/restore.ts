import type { SqlDriver } from '../db/driver';
import { MIGRATIONS } from '../db/migrations';
import { joinPath } from '../fs';
import type { Clock } from '../ids';
import { localDay, mediaFileList } from './backup';
import type { BackupManifest, LibraryHost, Progress } from './host';
import type { ExclusiveLock } from './lock';

export type RestoreCheck =
  | { ok: true; manifest: BackupManifest; current: { cards: number } }
  | { ok: false; reason: 'not_backup' | 'newer' | 'damaged'; message: string };

const NOT_BACKUP = 'This file isn’t an Armory Codex backup.';
const DAMAGED = 'This backup is damaged and can’t be restored.';
const newer = (schema: number) => `This backup was made by a newer version of Armory Codex (schema ${schema}). Update the app first.`;
const LATEST = Math.max(...MIGRATIONS.map((m) => m.version));

/**
 * Restoring a backup and moving the library (Round D design §5.4, §7). Both build a new folder,
 * check it, then switch to it and restart; the current library is never changed or removed.
 */
export class LibraryOps {
  /** Folders already unpacked this session, so "Restore anyway" doesn't unpack twice. */
  private extracted = new Map<string, { dir: string; missing: number }>();

  constructor(
    private readonly db: SqlDriver,
    readonly host: LibraryHost | null,
    private readonly lock: ExclusiveLock,
    private readonly clock: Clock,
  ) {}

  private moving: 'idle' | 'waiting' | 'running' = 'idle';
  private cancelWaiting = false;

  /**
   * Cancels a restore or move. A move still waiting for another job (an automatic backup) just
   * won't start, so that other job is never the one cancelled.
   */
  cancel(): void {
    if (this.moving === 'waiting') this.cancelWaiting = true;
    else this.host?.cancel();
  }

  private need(): LibraryHost {
    if (!this.host) throw new Error('This needs the desktop app.');
    return this.host;
  }

  async inspectRestore(path: string): Promise<RestoreCheck> {
    const m = await this.need().inspectBackup(path);
    if (!m) return { ok: false, reason: 'not_backup', message: NOT_BACKUP };
    if (m.schema > LATEST) return { ok: false, reason: 'newer', message: newer(m.schema) };
    const [row] = await this.db.query<{ n: number }>('SELECT COUNT(*) AS n FROM card WHERE deleted_at IS NULL');
    return { ok: true, manifest: m, current: { cards: row?.n ?? 0 } };
  }

  /**
   * Unpacks the backup beside the library, checks it and switches to it. Returns `{ missing }`
   * instead when pictures are missing and the owner hasn't accepted that yet.
   */
  async restore(path: string, onProgress: Progress, opts: { acceptMissing?: boolean } = {}): Promise<{ missing: number } | 'switched'> {
    const host = this.need();
    const check = await this.inspectRestore(path);
    if (!check.ok) throw new Error(check.message);
    let unpacked = this.extracted.get(path);
    if (!unpacked) {
      unpacked = await host.extractBackup(path, localDay(new Date(this.clock())), onProgress);
      this.extracted.set(path, unpacked);
    }
    const lib = await host.checkLibrary(unpacked.dir);
    if (!lib.ok || lib.schema > LATEST) {
      await this.discardRestore(path);
      throw new Error(lib.ok ? newer(lib.schema) : DAMAGED);
    }
    if (unpacked.missing > 0 && !opts.acceptMissing) return { missing: unpacked.missing };
    await host.switchLibrary(unpacked.dir);
    return 'switched';
  }

  /** Removes the folder a backup was unpacked into, when the owner doesn't go ahead with it. */
  async discardRestore(path: string): Promise<void> {
    const unpacked = this.extracted.get(path);
    if (!unpacked) return;
    this.extracted.delete(path);
    await this.need().discardRestore(unpacked.dir);
  }

  /** Copies the library into an empty folder, checks the copy, then switches to it. */
  async moveLibrary(dest: string, onProgress: Progress): Promise<void> {
    const host = this.need();
    this.moving = 'waiting';
    this.cancelWaiting = false;
    try {
      await this.lock.run(async () => {
        if (this.cancelWaiting) throw new Error('Cancelled');
        this.moving = 'running';
        const dbCopy = joinPath(dest, 'armory.db.partial');
        await this.db.backup(dbCopy);
        await host.copyLibrary(dest, dbCopy, await mediaFileList(this.db), onProgress);
      });
    } finally {
      this.moving = 'idle';
    }
    const lib = await host.checkLibrary(dest);
    if (!lib.ok) throw new Error(`The copy in ${dest} didn’t check out (${lib.error ?? 'unknown problem'}). Your library stays where it is.`);
    await host.switchLibrary(dest);
  }
}
