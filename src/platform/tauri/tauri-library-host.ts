import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type {
  BackupEvery, BackupManifest, BackupProblem, LibraryConfig, LibraryHost, LibraryInfo, PreviousFolder, Progress,
} from '../../core/library/host';

type JobProgress = { job: string; done: number; total: number };

/** LibraryHost over the Rust commands in `library.rs` and `backup.rs`. */
export class TauriLibraryHost implements LibraryHost {
  private running: string | null = null;

  /** Runs one long job with its own id, passing its progress events to `onProgress`. */
  private async job<T>(onProgress: Progress, run: (job: string) => Promise<T>): Promise<T> {
    const job = crypto.randomUUID();
    const stop = await listen<JobProgress>('job-progress', (e) => {
      if (e.payload.job === job) onProgress(e.payload.done, e.payload.total);
    });
    this.running = job;
    try {
      return await run(job);
    } finally {
      this.running = null;
      stop();
    }
  }

  pickSave(name: string, filter: 'png' | 'zip') { return invoke<string | null>('pick_save', { defaultName: name, filter }); }
  pickOpen(filter: 'zip') { return invoke<string | null>('pick_open', { filter }); }
  pickFolder() { return invoke<string | null>('pick_folder'); }
  config() { return invoke<LibraryConfig>('config_read'); }
  setBackupFolder(path: string | null) { return invoke<LibraryConfig>('config_set_backup_folder', { path }); }
  setBackup(every: BackupEvery, keep: number) { return invoke<LibraryConfig>('config_set_backup', { every, keep }); }
  setBackupError(error: BackupProblem | null) { return invoke<void>('config_set_backup_error', { error }); }
  listFolder(path: string) { return invoke<{ name: string; bytes: number }[]>('folder_list', { path }); }
  removeInFolder(folder: string, name: string) { return invoke<void>('folder_remove', { folder, name }); }

  writeBackup(dest: string, dbCopy: string, manifest: BackupManifest, mediaFiles: string[], onProgress: Progress) {
    return this.job(onProgress, (job) =>
      invoke<{ missing: number }>('backup_write', { dest, dbCopy, manifestJson: JSON.stringify(manifest), mediaFiles, job }));
  }

  inspectBackup(path: string) { return invoke<BackupManifest | null>('backup_inspect', { path }); }

  extractBackup(path: string, day: string, onProgress: Progress) {
    return this.job(onProgress, (job) => invoke<{ dir: string; missing: number }>('backup_extract', { path, day, job }));
  }

  discardRestore(dir: string) { return invoke<void>('restore_discard', { dir }); }

  copyLibrary(dest: string, dbCopy: string, mediaFiles: string[], onProgress: Progress) {
    return this.job(onProgress, (job) => invoke<void>('library_copy', { dest, dbCopy, mediaFiles, job }));
  }

  checkLibrary(dir: string) { return invoke<{ ok: boolean; schema: number; error?: string }>('library_check', { dir }); }
  switchLibrary(dir: string) { return invoke<void>('library_switch', { path: dir }); }
  previous() { return invoke<PreviousFolder[]>('library_previous'); }
  deletePrevious(path: string) { return invoke<void>('library_delete_previous', { path }); }
  info() { return invoke<LibraryInfo>('library_info'); }
  showInFolder(path: string) { return invoke<void>('show_in_folder', { path }); }

  cancel() {
    if (this.running) void invoke('job_cancel', { job: this.running });
  }
}
