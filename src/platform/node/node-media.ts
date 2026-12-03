import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { MAX_MEDIA_BYTES, MEDIA_ERRORS, mediaRelPath, type MediaInfo, type MediaSize, type MediaStore } from '../../core/media/store';
import { readImageHeader } from './image-header';

/**
 * Media folder on the local disk for tests and tools: stores originals by hash and reports sizes
 * from the file header. It writes no real thumbnails (the app's Rust importer does).
 */
export class NodeMediaStore implements MediaStore {
  constructor(private readonly dir: string) {}

  importFile(path: string): Promise<MediaInfo> {
    return Promise.resolve().then(() => {
      if (statSync(path).size > MAX_MEDIA_BYTES) throw new Error(MEDIA_ERRORS.size);
      return this.store(new Uint8Array(readFileSync(path)));
    });
  }

  importBytes(bytes: Uint8Array): Promise<MediaInfo> {
    return Promise.resolve().then(() => this.store(bytes));
  }

  private store(bytes: Uint8Array): MediaInfo {
    if (bytes.length > MAX_MEDIA_BYTES) throw new Error(MEDIA_ERRORS.size);
    const h = readImageHeader(bytes);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const file = join(this.dir, mediaRelPath(sha256, h.ext, 'original', false, 0, 0));
    if (!existsSync(file)) {
      mkdirSync(join(this.dir, sha256.slice(0, 2)), { recursive: true });
      writeFileSync(`${file}.part`, bytes);
      renameSync(`${file}.part`, file);
    }
    return { sha256, ext: h.ext, mime: h.mime, width: h.width, height: h.height, bytes: bytes.length, hasAlpha: h.hasAlpha };
  }

  url(sha256: string, ext: string, size: MediaSize, hasAlpha: boolean, width: number, height: number): string {
    return pathToFileURL(join(this.dir, mediaRelPath(sha256, ext, size, hasAlpha, width, height))).href;
  }

  listFiles(): Promise<{ sha256: string; ext: string }[]> {
    return Promise.resolve().then(() => this.list());
  }

  private list(): { sha256: string; ext: string }[] {
    if (!existsSync(this.dir)) return [];
    const out: { sha256: string; ext: string }[] = [];
    for (const d of readdirSync(this.dir, { withFileTypes: true })) {
      if (!d.isDirectory() || !/^[0-9a-f]{2}$/.test(d.name)) continue;
      for (const f of readdirSync(join(this.dir, d.name))) {
        const m = /^([0-9a-f]{64})\.(jpg|png|webp|gif)$/.exec(f);
        if (m && m[1]!.startsWith(d.name)) out.push({ sha256: m[1]!, ext: m[2]! });
      }
    }
    return out.sort((a, b) => (a.sha256 < b.sha256 ? -1 : 1));
  }

  removeFile(sha256: string, ext: string): Promise<void> {
    return Promise.resolve().then(() => {
      if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Not a media file');
      rmSync(join(this.dir, mediaRelPath(sha256, ext, 'original', false, 0, 0)), { force: true });
      for (const px of [320, 1600]) for (const e of ['jpg', 'png']) rmSync(join(this.dir, 'thumbs', `${sha256}_${px}.${e}`), { force: true });
    });
  }
}
