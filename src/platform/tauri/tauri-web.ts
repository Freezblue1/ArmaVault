import { invoke } from '@tauri-apps/api/core';
import { webErrorFrom, type WebFetcher } from '../../core/web/fetcher';

/** Reads through the Rust `web_get` command (four Wikimedia hosts only). */
export class TauriWebFetcher implements WebFetcher {
  async getBytes(url: string): Promise<Uint8Array> {
    try {
      return new Uint8Array(await invoke<ArrayBuffer>('web_get', { url }));
    } catch (e) {
      throw webErrorFrom(typeof e === 'string' ? e : e instanceof Error ? e.message : String(e));
    }
  }

  async getText(url: string): Promise<string> {
    return new TextDecoder().decode(await this.getBytes(url));
  }

  async getJson<T>(url: string): Promise<T> {
    return JSON.parse(await this.getText(url)) as T;
  }
}
