import { useEffect, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Condition, LibraryQuery } from '../../core/search/query-types';
import { invalidateCards, invalidateOrganize, useCollections, useTags } from '../queries';
import { useRepos } from '../repo-context';
import { LibraryView } from './LibraryView';
import { SaveSmart, ViewActions } from './ViewActions';
import { encodeQuery, LIBRARY_QUERY_KEY } from './useLibraryQuery';

/** Remembers the library's current filter for this session. */
function RememberQuery(props: { query: LibraryQuery }) {
  useEffect(() => sessionStorage.setItem(LIBRARY_QUERY_KEY, encodeQuery(props.query)), [props.query]);
  return null;
}

function useSaveSmart() {
  const repos = useRepos();
  const client = useQueryClient();
  return async (name: string, query: LibraryQuery) => {
    await repos.smart.save(name, query);
    await invalidateOrganize(client);
  };
}

export function LibraryHome() {
  const save = useSaveSmart();
  return (
    <LibraryView
      title="Library"
      actions={(q) => <><RememberQuery query={q} /><SaveSmart onSave={(name) => save(name, q)} /></>}
      emptyText={<>No cards yet. Create one with <strong>New card</strong>, or load the sample vehicles in Settings.</>}
    />
  );
}

export function CollectionPage() {
  const { id = '' } = useParams();
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const save = useSaveSmart();
  const collection = (useCollections().data ?? []).find((c) => c.id === id);
  const base = useMemo<Condition[]>(() => [{ kind: 'collection', anyOf: [id] }], [id]);
  const name = collection?.name ?? 'Collection';
  return (
    <LibraryView
      key={id}
      title={name}
      base={base}
      collectionId={id}
      actions={(q) => (
        <>
          <SaveSmart onSave={(n) => save(n, { ...q, conditions: [...base, ...q.conditions] })} />
          <ViewActions name={name} what="collection"
            onRename={async (n) => { await repos.collections.rename(id, n); await invalidateOrganize(client); }}
            onDelete={async () => { await repos.collections.remove(id); await invalidateCards(client); void navigate('/'); }} />
        </>
      )}
      emptyText="This collection is empty. Add cards from their page or by selecting them in the table."
    />
  );
}

export function TagPage() {
  const { id = '' } = useParams();
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const tag = (useTags().data ?? []).find((t) => t.id === id);
  const base = useMemo<Condition[]>(() => [{ kind: 'tag', anyOf: [id] }], [id]);
  const name = tag?.name ?? 'Tag';
  return (
    <LibraryView
      key={id}
      title={name}
      base={base}
      actions={() => (
        <ViewActions name={name} what="tag"
          onRename={async (n) => { await repos.tags.rename(id, n); await invalidateOrganize(client); }}
          onDelete={async () => { await repos.tags.remove(id); await invalidateCards(client); void navigate('/'); }} />
      )}
      emptyText="No cards have this tag yet."
    />
  );
}

export function SmartPage() {
  const { id = '' } = useParams();
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const smart = useQuery({ queryKey: ['organize', 'smart', id], queryFn: () => repos.smart.get(id) });
  if (smart.isPending) return null;
  if (!smart.data) return <p className="empty-main">This smart collection no longer exists.</p>;
  const saved = smart.data;
  return (
    <LibraryView
      key={id}
      title={saved.name}
      initial={saved.query}
      actions={(q) => (
        <>
          <button type="button" className="btn btn-quiet" data-testid="update-smart" disabled={JSON.stringify(q) === JSON.stringify(saved.query)}
            onClick={() => void repos.smart.update(id, { query: q }).then(() => invalidateOrganize(client))}>
            Update smart collection
          </button>
          <ViewActions name={saved.name} what="smart collection"
            onRename={async (n) => { await repos.smart.update(id, { name: n }); await invalidateOrganize(client); }}
            onDelete={async () => { await repos.smart.remove(id); await invalidateOrganize(client); void navigate('/'); }} />
        </>
      )}
    />
  );
}
