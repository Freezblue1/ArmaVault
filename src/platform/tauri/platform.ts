import { invoke } from '@tauri-apps/api/core';
import type { Platform } from '../../core/bootstrap';
import { TauriSqlDriver } from './tauri-driver';
import { TauriFileSystem } from './tauri-fs';

/** Opens the library folder's database through the Rust bridge. */
export async function createTauriPlatform(): Promise<Platform> {
  const fs = new TauriFileSystem();
  const libraryDir = await invoke<string>('library_dir');
  const db = await TauriSqlDriver.open(fs.join(libraryDir, 'armory.db'));
  return { db, fs, libraryDir };
}
