import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { Citation } from '../../core/domain/types';
import type { Source, SourceKind } from '../../core/repo';
import { useRepos } from '../repo-context';

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = { book: 'Book', website: 'Website', video: 'Video', document: 'Document' };
export const sourceKeys = { all: ['sources'] as const, one: (id: string) => ['sources', 'one', id] as const };

/** Refreshes source lists, usage counts and cited-by after citations change. */
export const invalidateSources = (client: QueryClient) => client.invalidateQueries({ queryKey: sourceKeys.all });

export function useSource(id: string | null | undefined) {
  const repos = useRepos();
  return useQuery({ queryKey: sourceKeys.one(id ?? ''), queryFn: () => repos.sources.get(id!), enabled: Boolean(id) });
}

/** "Author, Title, p. 12 — note"; a deleted source reads "(deleted source)". */
export function citationText(source: Source | null | undefined, c: Citation): string {
  const who = source === undefined ? '…' : source === null || source.deleted ? '(deleted source)' : [source.author, source.title].filter(Boolean).join(', ');
  return `${who}${c.page ? `, p. ${c.page}` : ''}${c.timestamp ? `, at ${c.timestamp}` : ''}${c.note ? ` — ${c.note}` : ''}`;
}

