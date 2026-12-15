/** The desktop side of backups, restore and moving the library (Round D design §5, §7). Tests use a fake. */

export type BackupManifest = {
  format: 1;
  app: string;
  schema: number;
  createdAt: string;
  cards: number;
  pictures: number;
  sources: number;
  mediaBytes: number;
};

export type BackupEvery = 'day' | 'week' | 'month';
export type BackupProblem = { at: string; message: string };

export type LibraryConfig = {
  path?: string;
  previous: string[];
  backup: { folder?: string; every: BackupEvery; keep: number; lastError?: BackupProblem };
};

export type Progress = (done: number, total: number) => void;
export type PreviousFolder = { path: string; bytes: number; exists: boolean };
export type LibraryInfo = { path: string; bytes: number; movedMissing: boolean; synced: boolean };

export interface LibraryHost {
  /** Save / open / folder dialogs; null when cancelled. What they return may be written to. */
  pickSave(name: string, filter: 'png' | 'zip'): Promise<string | null>;
  pickOpen(filter: 'zip'): Promise<string | null>;
  pickFolder(): Promise<string | null>;
  config(): Promise<LibraryConfig>;
  setBackupFolder(path: string | null): Promise<LibraryConfig>;
  setBackup(every: BackupEvery, keep: number): Promise<LibraryConfig>;
  setBackupError(e: BackupProblem | null): Promise<void>;
  /** Files directly in a folder; rejects when the folder isn't there. */
  listFolder(path: string): Promise<{ name: string; bytes: number }[]>;
  removeInFolder(folder: string, name: string): Promise<void>;
  /**
   * Zips `dbCopy` (a finished copy of the database, removed afterwards), the manifest and the
   * pictures (paths relative to the media folder) into `dest`, via `dest.partial`.
   */
  writeBackup(dest: string, dbCopy: string, manifest: BackupManifest, mediaFiles: string[], onProgress: Progress): Promise<{ missing: number }>;
  /** The manifest of a backup file, or null when it isn't one. */
  inspectBackup(path: string): Promise<BackupManifest | null>;
  /** Unpacks a backup into a new folder beside the library; `missing` = pictures without a file. */
  extractBackup(path: string, day: string, onProgress: Progress): Promise<{ dir: string; missing: number }>;
  /** Removes a folder `extractBackup` made this session (never anything else). */
  discardRestore(dir: string): Promise<void>;
  /** Copies the library (database copy `dbCopy`, pictures) into an empty picked folder. */
  copyLibrary(dest: string, dbCopy: string, mediaFiles: string[], onProgress: Progress): Promise<void>;
  checkLibrary(dir: string): Promise<{ ok: boolean; schema: number; error?: string }>;
  /** Points the app at `dir` and restarts it. */
  switchLibrary(dir: string): Promise<void>;
  previous(): Promise<PreviousFolder[]>;
  deletePrevious(path: string): Promise<void>;
  info(): Promise<LibraryInfo>;
  showInFolder(path: string): Promise<void>;
  /** Stops the running backup, extract or copy. */
  cancel(): void;
}
