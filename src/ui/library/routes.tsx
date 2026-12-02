import { useMemo } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { Condition } from '../../core/search/query-types';
import { useCollections, useTags } from '../queries';
import { useRepos } from '../repo-context';
import { LibraryView } from './LibraryView';

export function LibraryHome() {
  return (
    <LibraryView
      title="Library"
      emptyText={<>No cards yet. Create one with <strong>New card</strong>, or load the sample vehicles in Settings.</>}
    />
  );
}

export function CollectionPage() {
  const { id = '' } = useParams();
  const collection = (useCollections().data ?? []).find((c) => c.id === id);
  const base = useMemo<Condition[]>(() => [{ kind: 'collection', anyOf: [id] }], [id]);
  return <LibraryView key={id} title={collection?.name ?? 'Collection'} base={base} emptyText="This collection is empty. Add cards from their page or by selecting them in the library." />;
}

export function TagPage() {
  const { id = '' } = useParams();
  const tag = (useTags().data ?? []).find((t) => t.id === id);
  const base = useMemo<Condition[]>(() => [{ kind: 'tag', anyOf: [id] }], [id]);
  return <LibraryView key={id} title={tag?.name ?? 'Tag'} base={base} emptyText="No cards have this tag yet." />;
}

export function SmartPage() {
  const { id = '' } = useParams();
  const repos = useRepos();
  const smart = useQuery({ queryKey: ['organize', 'smart', id], queryFn: () => repos.smart.get(id) });
  if (smart.isPending) return null;
  if (!smart.data) return <p className="empty-main">This smart collection no longer exists.</p>;
  return <LibraryView key={id} title={smart.data.name} initial={smart.data.query} />;
}
