import { useEffect, useState } from 'react';
import { WebError } from '../../core/web/fetcher';
import { useRepos } from '../repo-context';

/** Copy for a failed read (Round C design §6). */
export function wikiErrorText(e: unknown): string {
  if (e instanceof WebError) return 'Couldn’t reach Wikipedia. Check your connection and try again.';
  return e instanceof Error ? e.message : String(e);
}

/** "Imported 11 values and 1 picture from Tiger II." */
export function importedText(values: number, pictures: number, article: string): string {
  const v = `${values} ${values === 1 ? 'value' : 'values'}`;
  const p = pictures ? ` and ${pictures} ${pictures === 1 ? 'picture' : 'pictures'}` : '';
  return `Imported ${v}${p} from ${article}.`;
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * A picture from upload.wikimedia.org shown through the app's own fetcher (never a remote <img>
 * URL: `web_get` is the only network path), one request at a time. Null until loaded or on failure.
 */
export function useWikiThumb(url: string | null): string | null {
  const repos = useRepos();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!url || typeof URL.createObjectURL !== 'function') return;
    let live = true;
    let made: string | null = null;
    const job = queue.then(() => (live ? repos.wiki.client.download(url) : null)).then((bytes) => {
      if (!bytes || !live) return;
      made = URL.createObjectURL(new Blob([bytes as BlobPart]));
      setSrc(made);
    }, () => undefined);
    queue = job;
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url, repos]);
  return src;
}
