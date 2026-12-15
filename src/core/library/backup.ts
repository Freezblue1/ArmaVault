import type { SqlDriver } from '../db/driver';
import { joinPath } from '../fs';
import type { Clock } from '../ids';
import { mediaRelPath } from '../media/store';
import type { SettingsRepo } from '../repo/settings-repo';
import { APP_VERSION } from '../version';
import type { BackupEvery, BackupManifest, LibraryHost, Progress } from './host';
import type { ExclusiveLock } from './lock';

const MANUAL = 'Armory Codex backup';
const AUTO = 'Armory Codex auto-backup';
const AUTO_RE = /^Armory Codex auto-backup (\d{4}-\d{2}-\d{2})\.zip$/;

/** YYYY-MM-DD in local time. */
export function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "Armory Codex backup 2026-12-15.zip", or "… (2).zip" when that name is taken. */
export function backupName(kind: 'manual' | 'auto', day: string, existing: string[]): string {
  const base = `${kind === 'manual' ? MANUAL : AUTO} ${day}`;
  const taken = new Set(existing.map((n) => n.toLowerCase()));
  if (!taken.has(`${base}.zip`.toLowerCase())) return `${base}.zip`;
  for (let n = 2; ; n++) if (!taken.has(`${base} (${n}).zip`.toLowerCase())) return `${base} (${n}).zip`;
}

/** The date of an automatic backup file, or null for anything else. */
export function isAutoBackupName(name: string): string | null {
  return AUTO_RE.exec(name)?.[1] ?? null;
}

/** Leftovers of an interrupted backup ("….zip.partial", "….zip.db.partial"). */
const isLeftover = (name: string) => name.startsWith('Armory Codex') && name.endsWith('.partial');

const atMidnight = (day: string) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

/**
 * Whether an automatic backup is due, and which files to remove once it's written: the oldest
 * automatic backups beyond Keep (counting the new one) and the app's own leftovers. Nothing else.
 */
export function planAutoBackup(files: string[], now: Date, every: BackupEvery, keep: number): { due: boolean; remove: string[] } {
  const autos = files.map((name) => ({ name, day: isAutoBackupName(name) }))
    .filter((f): f is { name: string; day: string } => f.day !== null)
    .sort((a, b) => b.day.localeCompare(a.day));
  const today = atMidnight(localDay(now));
  const newest = autos[0];
  let due = true;
  if (newest) {
    const last = atMidnight(newest.day);
    if (every === 'month') {
      const next = new Date(last.getFullYear(), last.getMonth() + 1, last.getDate());
      due = today >= next;
    } else {
      const days = Math.round((today.getTime() - last.getTime()) / 86_400_000);
      due = days >= (every === 'day' ? 1 : 7);
    }
  }
  if (!due) return { due, remove: [] };
  return { due, remove: [...autos.slice(Math.max(0, keep - 1)).map((f) => f.name), ...files.filter(isLeftover)] };
}

type MediaRow = { sha256: string; ext: string; has_alpha: number; width: number; height: number };

/** Picture files to back up or copy: originals and their thumbnails, for every picture in a gallery or the Trash. */
export async function mediaFileList(db: SqlDriver): Promise<string[]> {
  const rows = await db.query<MediaRow>(
    'SELECT sha256, ext, has_alpha, width, height FROM media m WHERE EXISTS (SELECT 1 FROM card_media cm WHERE cm.media_id = m.id)',
  );
  const out = new Set<string>();
  for (const r of rows) {
    for (const size of ['original', 'view', 'thumb'] as const) {
      out.add(mediaRelPath(r.sha256, r.ext, size, r.has_alpha === 1, r.width, r.height));
    }
  }
  return [...out];
}

export async function makeManifest(db: SqlDriver, app: string, now: Date): Promise<BackupManifest> {
  const one = async (sql: string) => Number((await db.query<{ n: number }>(sql))[0]?.n ?? 0);
  return {
    format: 1,
    app,
    schema: await one('SELECT user_version AS n FROM pragma_user_version'),
    createdAt: now.toISOString(),
    cards: await one('SELECT COUNT(*) AS n FROM card WHERE deleted_at IS NULL'),
    pictures: await one(`SELECT COUNT(*) AS n FROM card_media cm JOIN card c ON c.id = cm.card_id
                          WHERE cm.deleted_at IS NULL AND c.deleted_at IS NULL`),
    sources: await one('SELECT COUNT(*) AS n FROM source WHERE deleted_at IS NULL'),
    mediaBytes: await one('SELECT COALESCE(SUM(bytes), 0) AS n FROM media m WHERE EXISTS (SELECT 1 FROM card_media cm WHERE cm.media_id = m.id)'),
  };
}

const CANCELLED = 'Cancelled';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Manual and automatic backups (Round D design §5). Both hold the maintenance lock while they run. */
export class BackupService {
  constructor(
    private readonly db: SqlDriver,
    private readonly host: LibraryHost | null,
    private readonly lock: ExclusiveLock,
    private readonly settings: SettingsRepo,
    private readonly clock: Clock,
  ) {}

  private manual: 'idle' | 'waiting' | 'running' = 'idle';
  private cancelWaiting = false;

  get available(): boolean {
    return this.host !== null;
  }

  private need(): LibraryHost {
    if (!this.host) throw new Error('Backups need the desktop app.');
    return this.host;
  }

  /** Copies the database first, then lists pictures: every picture in the copy has its file in the zip. */
  private async write(dest: string, onProgress: Progress): Promise<{ manifest: BackupManifest; missing: number }> {
    const host = this.need();
    const dbCopy = `${dest}.db.partial`;
    await this.db.backup(dbCopy);
    const manifest = await makeManifest(this.db, APP_VERSION, new Date(this.clock()));
    const files = await mediaFileList(this.db);
    const { missing } = await host.writeBackup(dest, dbCopy, manifest, files, onProgress);
    return { manifest, missing };
  }

  /** "Back up now…": null when the save dialog was cancelled. */
  async backupNow(onProgress: Progress): Promise<{ path: string; manifest: BackupManifest; missing: number } | null> {
    const host = this.need();
    const dest = await host.pickSave(backupName('manual', localDay(new Date(this.clock())), []), 'zip');
    if (!dest) return null;
    this.manual = 'waiting';
    this.cancelWaiting = false;
    try {
      return await this.lock.run(async () => {
        if (this.cancelWaiting) throw new Error(CANCELLED);
        this.manual = 'running';
        const r = await this.write(dest, onProgress);
        await this.settings.setLastBackup(this.clock());
        return { path: dest, ...r };
      });
    } finally {
      this.manual = 'idle';
    }
  }

  /**
   * Cancels "Back up now": while it waits for another job (an automatic backup, a move) it simply
   * won't start; once it's writing, its own job is stopped. Other jobs are never cancelled.
   */
  cancel(): void {
    if (this.manual === 'waiting') this.cancelWaiting = true;
    else if (this.manual === 'running') this.host?.cancel();
  }

  /** At start: writes an automatic backup when one is due. Failures are recorded, never thrown. */
  async runAutoBackup(now: Date): Promise<'skipped' | 'done' | 'failed'> {
    if (!this.host) return 'skipped';
    const host = this.host;
    const { backup } = await host.config();
    if (!backup.folder) return 'skipped';
    // A stand-in library (the moved one is missing) must not rotate the real backups away.
    if ((await host.info()).movedMissing) return 'skipped';
    const folder = backup.folder;
    const at = this.clock();
    let names: string[];
    try {
      names = (await host.listFolder(folder)).map((f) => f.name);
    } catch {
      await host.setBackupError({ at, message: `The folder ${folder} isn’t available.` });
      return 'failed';
    }
    const plan = planAutoBackup(names, now, backup.every, backup.keep);
    if (!plan.due) return 'skipped';
    try {
      await this.lock.run(() => this.write(joinPath(folder, backupName('auto', localDay(now), names)), () => undefined));
    } catch (e) {
      await host.setBackupError({ at, message: `Couldn’t write the automatic backup: ${message(e)}` });
      return 'failed';
    }
    for (const name of plan.remove) await host.removeInFolder(folder, name).catch(() => undefined);
    await this.settings.setLastBackup(this.clock());
    if (backup.lastError) await host.setBackupError(null);
    return 'done';
  }

  lastBackup(): Promise<string | null> {
    return this.settings.lastBackup();
  }
}
