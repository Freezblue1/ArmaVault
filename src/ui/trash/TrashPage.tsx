import { useEffect, useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { TrashGroup, TrashImpact, TrashItem, TrashKind, TrashRef } from '../../core/repo';
import { useRepos } from '../repo-context';

export const trashKeys = { all: ['trash'] as const, count: ['trash', 'count'] as const };

/** Sidebar count; follows every invalidation elsewhere, since any delete or restore changes it. */
export function useTrashCount() {
  const repos = useRepos();
  const client = useQueryClient();
  useEffect(() => {
    let queued = false;
    return client.getQueryCache().subscribe((e) => {
      if (e.type !== 'updated' || e.action.type !== 'invalidate' || (e.query.queryKey as readonly unknown[])[0] === 'trash' || queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        void client.invalidateQueries({ queryKey: trashKeys.all });
      });
    });
  }, [client]);
  return useQuery({ queryKey: trashKeys.count, queryFn: () => repos.trash.count() });
}

const NOUNS: Record<TrashKind, [string, string]> = {
  card: ['card', 'cards'], picture: ['picture', 'pictures'], source: ['source', 'sources'],
  collection: ['collection', 'collections'], smart: ['smart collection', 'smart collections'], tag: ['tag', 'tags'],
  comparison: ['comparison', 'comparisons'], layout: ['graph layout', 'graph layouts'], relation: ['relation', 'relations'],
  relationType: ['relation type', 'relation types'], choiceList: ['choice list', 'choice lists'],
};
const KIND_LABEL: Record<TrashKind, string> = {
  card: 'Card', picture: 'Picture', source: 'Source', collection: 'Collection', smart: 'Smart collection', tag: 'Tag',
  comparison: 'Comparison', layout: 'Graph layout', relation: 'Relation', relationType: 'Relation type', choiceList: 'Choice list',
};
const GROUPS: [TrashGroup, string][] = [['all', 'All'], ['cards', 'Cards'], ['pictures', 'Pictures'], ['sources', 'Sources'], ['other', 'Other']];

const count = (n: number, [one, many]: [string, string]) => `${n} ${n === 1 ? one : many}`;
const joinAnd = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/** "Delete 2 cards and 1 picture forever? This can’t be undone." plus what points at them. */
export function purgeText(items: TrashRef[], impact: TrashImpact): string[] {
  const parts: string[] = [];
  if (impact.cards) parts.push(count(impact.cards, NOUNS.card));
  if (impact.pictures) parts.push(count(impact.pictures, NOUNS.picture));
  for (const kind of Object.keys(NOUNS) as TrashKind[]) {
    if (kind === 'card' || kind === 'picture') continue;
    const n = items.filter((i) => i.kind === kind).length;
    if (n) parts.push(count(n, NOUNS[kind]));
  }
  const lines = [`Delete ${joinAnd(parts)} forever? This can’t be undone.`];
  if (impact.linkedFrom) {
    lines.push(`Linked from ${count(impact.linkedFrom, ['other card', 'other cards'])}; those links will show as “Deleted card”.`);
  }
  if (impact.citations) {
    lines.push(`Cited on ${count(impact.citations, ['value', 'values'])}; those citations will show as “Deleted source”.`);
  }
  if (impact.smart) {
    const tags = items.some((i) => i.kind === 'tag');
    const colls = items.some((i) => i.kind === 'collection');
    const label = tags && colls ? '“Deleted tag” or “Deleted collection”' : tags ? '“Deleted tag”' : '“Deleted collection”';
    lines.push(`Used by ${count(impact.smart, NOUNS.smart)}; those conditions will show as ${label} and match nothing.`);
  }
  return lines;
}

export function deletedAgo(iso: string, now = new Date()): string {
  const ms = now.getTime() - Date.parse(iso);
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'Deleted just now';
  if (min < 60) return `Deleted ${min} minute${min === 1 ? '' : 's'} ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Deleted ${h} hour${h === 1 ? '' : 's'} ago`;
  if (h < 48) return 'Deleted yesterday';
  return `Deleted on ${new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

type Confirm = { kind: 'purge'; items: TrashRef[]; lines: string[] } | { kind: 'empty'; lines: string[] };

const refreshAll = (client: QueryClient) => client.invalidateQueries();

export function TrashPage() {
  const repos = useRepos();
  const client = useQueryClient();
  const [group, setGroup] = useState<TrashGroup>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const all = useQuery({ queryKey: [...trashKeys.all, 'list'], queryFn: () => repos.trash.list() });
  const items = useQuery({ queryKey: [...trashKeys.all, 'list', group, q], queryFn: () => repos.trash.list({ group, q }) }).data;
  const total = all.data?.length ?? 0;
  const key = (i: TrashRef) => `${i.kind}:${i.id}`;
  const picked = (items ?? []).filter((i) => selected.has(key(i)));

  const act = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
      setSelected(new Set());
      setConfirm(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      await refreshAll(client);
    }
  };
  const restore = (refs: TrashRef[]) => act(() => repos.trash.restore(refs));
  const askPurge = async (refs: TrashRef[]) => {
    const impact = await repos.trash.impact(refs);
    setConfirm({ kind: 'purge', items: refs, lines: purgeText(refs, impact) });
  };
  const askEmpty = () => setConfirm({
    kind: 'empty',
    lines: [`Empty the Trash? ${count(total, ['item', 'items'])} will be deleted forever. This can’t be undone.`],
  });
  const confirmed = () => {
    const c = confirm;
    if (!c) return;
    void act(() => (c.kind === 'empty' ? repos.trash.empty() : repos.trash.purge(c.items)));
  };
  const refs = (list: TrashItem[]): TrashRef[] => list.map(({ kind, id }) => ({ kind, id }));

  return (
    <div className="library trash-page" data-testid="trash-page">
      <header className="library-header">
        <h1 className="library-title">Trash</h1>
        <div className="card-tools">
          <button type="button" className="btn btn-quiet btn-danger" data-testid="trash-empty" disabled={total === 0} onClick={askEmpty}>
            Empty Trash
          </button>
        </div>
      </header>
      <div className="trash-toolbar">
        <div className="segmented" role="group" aria-label="Show">
          {GROUPS.map(([g, label]) => (
            <button key={g} type="button" className="btn btn-quiet" aria-pressed={group === g}
              data-testid={`trash-filter-${g}`} onClick={() => setGroup(g)}>{label}</button>
          ))}
        </div>
        <input className="input" type="search" placeholder="Search the Trash" aria-label="Search the Trash"
          data-testid="trash-search" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn" data-testid="trash-restore" disabled={!picked.length}
          onClick={() => void restore(refs(picked))}>Restore</button>
        <button type="button" className="btn btn-danger" data-testid="trash-delete" disabled={!picked.length}
          onClick={() => void askPurge(refs(picked))}>Delete forever</button>
      </div>
      {confirm && (
        <div role="dialog" aria-label={confirm.kind === 'empty' ? 'Empty Trash' : 'Delete forever'} className="graph-confirm">
          {confirm.lines.map((l) => <p key={l}>{l}</p>)}
          <div className="dialog-actions">
            <button type="button" className="btn" data-testid="trash-cancel" onClick={() => setConfirm(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" data-testid="trash-confirm" onClick={confirmed}>
              {confirm.kind === 'empty' ? 'Empty Trash' : 'Delete forever'}
            </button>
          </div>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="library-scroll">
        {total === 0 && all.data && <p className="empty-main">The Trash is empty.</p>}
        {total > 0 && items?.length === 0 && <p className="empty-main">Nothing in the Trash matches.</p>}
        <ul className="trash-list">
          {(items ?? []).map((i) => (
            <li key={key(i)} className="trash-row" data-testid={`trash-row-${i.kind}-${i.id}`}>
              <input type="checkbox" data-testid={`trash-select-${i.id}`} aria-label={`Select ${i.label}`}
                checked={selected.has(key(i))}
                onChange={(e) => setSelected((s) => {
                  const next = new Set(s);
                  if (e.target.checked) next.add(key(i)); else next.delete(key(i));
                  return next;
                })} />
              {i.mediaUrl ? <img className="trash-thumb" src={i.mediaUrl} alt="" /> : <span className="trash-thumb" aria-hidden="true" />}
              <span className="trash-main">
                <span className="trash-label">{i.label}</span>
                <span className="trash-meta">{KIND_LABEL[i.kind]}{i.detail ? ` · ${i.detail}` : ''} · {deletedAgo(i.deletedAt)}</span>
              </span>
              <button type="button" className="btn btn-quiet" onClick={() => void restore([{ kind: i.kind, id: i.id }])}>Restore</button>
              <button type="button" className="btn btn-quiet btn-danger" onClick={() => void askPurge([{ kind: i.kind, id: i.id }])}>
                Delete forever
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
