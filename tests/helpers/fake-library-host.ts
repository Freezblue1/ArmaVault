/* eslint-disable @typescript-eslint/require-await -- the fake host answers at once */
import type { BackupManifest, BackupProblem, LibraryConfig, LibraryHost, LibraryInfo, PreviousFolder, Progress } from '../../src/core/library/host';

/** In-memory LibraryHost: folders are maps of file names; every call is recorded. */
export class FakeLibraryHost implements LibraryHost {
  calls: { fn: string; args: unknown[] }[] = [];
  folders = new Map<string, Map<string, number>>();
  cfg: LibraryConfig = { previous: [], backup: { every: 'week', keep: 4 } };
  picks: { save?: string | null; open?: string | null; folder?: string | null } = {};
  backups = new Map<string, BackupManifest | null>();
  written: { dest: string; dbCopy: string; manifest: BackupManifest; mediaFiles: string[] }[] = [];
  extractResult: { dir: string; missing: number } = { dir: 'C:/lib/library-restored', missing: 0 };
  checkResult: { ok: boolean; schema: number; error?: string } = { ok: true, schema: 0 };
  infoResult: LibraryInfo = { path: 'C:/lib/library', bytes: 1000, movedMissing: false, synced: false };
  previousResult: PreviousFolder[] = [];
  cancelled = false;
  /** Runs inside writeBackup / copyLibrary, before they resolve (to simulate work happening meanwhile). */
  during?: () => Promise<void>;
  fail: Partial<Record<keyof LibraryHost, Error>> = {};

  private rec(fn: keyof LibraryHost, ...args: unknown[]) {
    this.calls.push({ fn, args });
    const e = this.fail[fn];
    if (e) throw e;
  }
  called(fn: keyof LibraryHost) {
    return this.calls.filter((c) => c.fn === fn);
  }

  async pickSave(name: string, filter: 'png' | 'zip') { this.rec('pickSave', name, filter); return this.picks.save === undefined ? `C:/out/${name}` : this.picks.save; }
  async pickOpen(filter: 'zip') { this.rec('pickOpen', filter); return this.picks.open ?? null; }
  async pickFolder() { this.rec('pickFolder'); return this.picks.folder ?? null; }
  async config() { this.rec('config'); return structuredClone(this.cfg); }
  async setBackupFolder(path: string | null) {
    this.rec('setBackupFolder', path);
    if (path) this.cfg.backup.folder = path; else delete this.cfg.backup.folder;
    delete this.cfg.backup.lastError;
    return structuredClone(this.cfg);
  }
  async setBackup(every: LibraryConfig['backup']['every'], keep: number) {
    this.rec('setBackup', every, keep);
    this.cfg.backup.every = every;
    this.cfg.backup.keep = keep;
    return structuredClone(this.cfg);
  }
  async setBackupError(e: BackupProblem | null) {
    this.rec('setBackupError', e);
    if (e) this.cfg.backup.lastError = e; else delete this.cfg.backup.lastError;
  }
  async listFolder(path: string) {
    this.rec('listFolder', path);
    const f = this.folders.get(path);
    if (!f) throw new Error(`ENOENT: ${path}`);
    return [...f].map(([name, bytes]) => ({ name, bytes }));
  }
  async removeInFolder(folder: string, name: string) { this.rec('removeInFolder', folder, name); this.folders.get(folder)?.delete(name); }
  async writeBackup(dest: string, dbCopy: string, manifest: BackupManifest, mediaFiles: string[], onProgress: Progress) {
    this.rec('writeBackup', dest, dbCopy, manifest, mediaFiles);
    await this.during?.();
    mediaFiles.forEach((_, i) => onProgress(i + 1, mediaFiles.length));
    this.written.push({ dest, dbCopy, manifest, mediaFiles });
    const slash = dest.lastIndexOf('/');
    this.folders.get(dest.slice(0, slash))?.set(dest.slice(slash + 1), 1);
    return { missing: 0 };
  }
  async inspectBackup(path: string) { this.rec('inspectBackup', path); return this.backups.get(path) ?? null; }
  async extractBackup(path: string, day: string, onProgress: Progress) { this.rec('extractBackup', path, day); onProgress(1, 1); return this.extractResult; }
  async copyLibrary(dest: string, dbCopy: string, mediaFiles: string[], onProgress: Progress) {
    this.rec('copyLibrary', dest, dbCopy, mediaFiles);
    await this.during?.();
    onProgress(1, 1);
  }
  async discardRestore(dir: string) { this.rec('discardRestore', dir); }
  async checkLibrary(dir: string) { this.rec('checkLibrary', dir); return this.checkResult; }
  async switchLibrary(dir: string) { this.rec('switchLibrary', dir); }
  async previous() { this.rec('previous'); return this.previousResult; }
  async deletePrevious(path: string) { this.rec('deletePrevious', path); this.previousResult = this.previousResult.filter((p) => p.path !== path); }
  async info() { this.rec('info'); return this.infoResult; }
  async showInFolder(path: string) { this.rec('showInFolder', path); }
  cancel() { this.calls.push({ fn: 'cancel', args: [] }); this.cancelled = true; }
}
