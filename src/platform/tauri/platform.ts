import { invoke } from '@tauri-apps/api/core';
import type { Platform } from '../../core/bootstrap';
import { TauriSqlDriver } from './tauri-driver';
import { TauriFileSystem } from './tauri-fs';
import { TauriMediaStore } from './tauri-media';
import { TauriWebFetcher } from './tauri-web';
import { TauriLibraryHost } from './tauri-library-host';

/** Opens the library folder's database through the Rust bridge. */
export async function createTauriPlatform(): Promise<Platform> {
  const fs = new TauriFileSystem();
  const libraryDir = await invoke<string>('library_dir');
  const db = await TauriSqlDriver.open(fs.join(libraryDir, 'armory.db'));
  return { db, fs, libraryDir, media: new TauriMediaStore(), web: new TauriWebFetcher(), host: new TauriLibraryHost() };
}
