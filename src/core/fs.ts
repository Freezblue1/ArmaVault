/** File operations the core needs (snapshots, media folders). Implemented per platform. */
export interface FileSystem {
  /** Names of files (not folders) in `path`; empty when the folder does not exist. */
  listDir(path: string): Promise<string[]>;
  remove(path: string): Promise<void>;
  mkdirp(path: string): Promise<void>;
  join(...parts: string[]): string;
}

/** Joins path parts with "/" (accepted by Windows APIs too), trimming duplicate separators. */
export function joinPath(...parts: string[]): string {
  return parts
    .filter((p) => p.length > 0)
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, '') : p.replace(/^[\\/]+|[\\/]+$/g, '')))
    .join('/');
}
