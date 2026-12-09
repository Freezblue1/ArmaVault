import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WebError, type WebFetcher } from '../../core/web/fetcher';

/** Answers from saved files: `<dir>/index.json` maps each URL to a file (same format as the app's fixture mode). */
export class FixtureWebFetcher implements WebFetcher {
  private index: Promise<Record<string, string>> | null = null;

  constructor(private readonly dir: string) {}

  async getBytes(url: string): Promise<Uint8Array> {
    this.index ??= readFile(join(this.dir, 'index.json'), 'utf8').then((s) => JSON.parse(s) as Record<string, string>).catch(() => ({}));
    const file = (await this.index)[url];
    if (!file) throw new WebError('offline', `not in fixtures: ${url}`);
    return new Uint8Array(await readFile(join(this.dir, file)));
  }

  async getText(url: string): Promise<string> {
    return new TextDecoder().decode(await this.getBytes(url));
  }

  async getJson<T>(url: string): Promise<T> {
    return JSON.parse(await this.getText(url)) as T;
  }
}
