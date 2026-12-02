import { invoke } from '@tauri-apps/api/core';
import { joinPath, type FileSystem } from '../../core/fs';

export class TauriFileSystem implements FileSystem {
  listDir(path: string): Promise<string[]> {
    return invoke<string[]>('fs_list_dir', { path });
  }
  remove(path: string): Promise<void> {
    return invoke('fs_remove', { path });
  }
  mkdirp(path: string): Promise<void> {
    return invoke('fs_mkdirp', { path });
  }
  join(...parts: string[]): string {
    return joinPath(...parts);
  }
}
