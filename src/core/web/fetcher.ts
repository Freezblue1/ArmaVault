/**
 * Reads from the web for the Wikipedia import (Round C design §11.2). The Tauri implementation goes
 * through the Rust `web_get` command, which only talks to Wikipedia, Wikidata and Commons; tests use
 * saved fixtures. Core never fetches on its own.
 */
export interface WebFetcher {
  getJson<T>(url: string): Promise<T>;
  getText(url: string): Promise<string>;
  getBytes(url: string): Promise<Uint8Array>;
}

export type WebErrorKind = 'offline' | 'not_found' | 'refused' | 'too_large' | 'http';

export class WebError extends Error {
  constructor(readonly kind: WebErrorKind, message: string) {
    super(message);
    this.name = 'WebError';
  }
}

const offline = (): Promise<never> => Promise.reject(new WebError('offline', 'No network access in this build'));

/** A fetcher that is always offline (the default when the platform gives none). */
export const NO_WEB: WebFetcher = { getJson: offline, getText: offline, getBytes: offline };

/** Maps a `web_get` error string (`offline: …`, `http 503: …`) to a WebError. */
export function webErrorFrom(message: string): WebError {
  const m = /^(offline|not_found|refused|too_large|http)\b/.exec(message);
  return new WebError((m?.[1] as WebErrorKind | undefined) ?? 'offline', message);
}
