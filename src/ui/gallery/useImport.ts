import { useCallback, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { pendingSaves } from '../pending-saves';
import { invalidateCards } from '../queries';
import { useRepos } from '../repo-context';
import { MAX_MEDIA_BYTES, MEDIA_ERRORS } from '../../core/media/store';

/** One file being imported, or refused (kept on screen with the reason until dismissed). */
export type ImportItem = { key: number; name: string; state: 'importing' | 'refused'; reason?: string };

export const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp,image/gif';
const baseName = (path: string) => path.split(/[\\/]/).pop() ?? path;

/** Imports pictures into a card's gallery in parallel, reporting progress and refusals per file. */
export function useImport(cardId: string) {
  const repos = useRepos();
  const client = useQueryClient();
  const [items, setItems] = useState<ImportItem[]>([]);
  const seq = useRef(0);

  const run = useCallback(async (name: string, job: () => Promise<unknown>) => {
    const key = ++seq.current;
    setItems((list) => [...list, { key, name, state: 'importing' }]);
    try {
      await pendingSaves.track(job());
      setItems((list) => list.filter((i) => i.key !== key));
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      setItems((list) => list.map((i) => (i.key === key ? { ...i, state: 'refused', reason } : i)));
    }
    await invalidateCards(client);
  }, [client]);

  const importFiles = useCallback((files: File[]) => Promise.all(files.map((f) => run(f.name || 'Pasted image', async () => {
    if (f.size > MAX_MEDIA_BYTES) throw new Error(MEDIA_ERRORS.size); // before reading it all
    const bytes = new Uint8Array(await f.arrayBuffer());
    return repos.media.add(cardId, { bytes, nameHint: f.name });
  }))), [repos, cardId, run]);

  const importPaths = useCallback((paths: string[]) => Promise.all(paths.map((p) => run(baseName(p), () => repos.media.add(cardId, { path: p })))), [repos, cardId, run]);

  const dismiss = useCallback((key: number) => setItems((list) => list.filter((i) => i.key !== key)), []);

  return { items, importFiles, importPaths, dismiss };
}
