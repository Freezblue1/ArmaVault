import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { mediaRelPath, type MediaInfo, type MediaSize, type MediaStore } from '../../core/media/store';

/** Rust rejects with a plain message string; keep it as the Error's message. */
const asError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/** Images through the Rust importer (`media.rs`), served by the `media://` protocol. */
export class TauriMediaStore implements MediaStore {
  importFile(path: string): Promise<MediaInfo> {
    return invoke<MediaInfo>('media_import_path', { path }).catch((e: unknown) => Promise.reject(asError(e)));
  }

  importBytes(bytes: Uint8Array): Promise<MediaInfo> {
    // A Uint8Array payload goes as the raw request body, not as a JSON array of numbers.
    return invoke<MediaInfo>('media_import_bytes', bytes).catch((e: unknown) => Promise.reject(asError(e)));
  }

  url(sha256: string, ext: string, size: MediaSize, hasAlpha: boolean, width: number, height: number): string {
    return convertFileSrc(mediaRelPath(sha256, ext, size, hasAlpha, width, height), 'media');
  }

  async listFiles(): Promise<{ sha256: string; ext: string }[]> {
    const names = await invoke<string[]>('media_list');
    return names.map((n) => {
      const [sha256 = '', ext = ''] = n.split('.');
      return { sha256, ext };
    });
  }

  removeFile(sha256: string, ext: string): Promise<void> {
    return invoke('media_remove', { sha256, ext });
  }
}
