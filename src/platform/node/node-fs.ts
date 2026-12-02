import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { FileSystem } from '../../core/fs';

export class NodeFileSystem implements FileSystem {
  async listDir(path: string): Promise<string[]> {
    try {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.filter((e) => e.isFile()).map((e) => e.name).sort();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
  }
  async remove(path: string): Promise<void> {
    await rm(path);
  }
  async mkdirp(path: string): Promise<void> {
    await mkdir(path, { recursive: true });
  }
  join(...parts: string[]): string {
    return join(...parts);
  }
}
