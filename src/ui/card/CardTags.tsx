import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateCards, useCollections, useTags } from '../queries';
import { useRepos } from '../repo-context';

/** Tag chips on the card page, with add (type an existing or new tag) and remove. */
export function CardTags(props: { cardId: string }) {
  const repos = useRepos();
  const client = useQueryClient();
  const all = useTags().data ?? [];
  const tags = useQuery({ queryKey: ['organize', 'cardTags', props.cardId], queryFn: () => repos.tags.forCard(props.cardId) }).data ?? [];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');

  const add = async () => {
    const clean = name.trim();
    setName('');
    setAdding(false);
    if (!clean) return;
    const tag = await repos.tags.create(clean);
    await repos.tags.addToCards(tag.id, [props.cardId]);
    await invalidateCards(client);
  };
  const remove = async (tagId: string) => {
    await repos.tags.removeFromCard(tagId, props.cardId);
    await invalidateCards(client);
  };

  return (
    <div className="card-tags" data-testid="card-tags">
      {tags.map((t) => (
        <span key={t.id} className="tag-chip" style={{ borderColor: t.color }}>
          <span className="tag-dot" style={{ background: t.color }} aria-hidden="true" />
          {t.name}
          <button type="button" aria-label={`Remove tag ${t.name}`} onClick={() => void remove(t.id)}>×</button>
        </span>
      ))}
      {adding ? (
        <>
          <input
            className="input tag-input"
            list="all-tags"
            autoFocus
            aria-label="Tag name"
            placeholder="Tag name"
            data-testid="add-tag-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => void add()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void add();
              if (e.key === 'Escape') {
                setName('');
                setAdding(false);
              }
            }}
          />
          <datalist id="all-tags">{all.map((t) => <option key={t.id} value={t.name} />)}</datalist>
        </>
      ) : (
        <button type="button" className="btn btn-quiet" data-testid="add-tag" onClick={() => setAdding(true)}>+ Tag</button>
      )}
    </div>
  );
}

/** Menu to put this card in (or take it out of) collections. */
export function AddToCollection(props: { cardId: string }) {
  const repos = useRepos();
  const client = useQueryClient();
  const collections = useCollections().data ?? [];
  const mine = useQuery({ queryKey: ['organize', 'cardCollections', props.cardId], queryFn: () => repos.collections.forCard(props.cardId) }).data ?? [];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const toggle = async (id: string, inIt: boolean) => {
    if (inIt) await repos.collections.removeCards(id, [props.cardId]);
    else await repos.collections.addCards(id, [props.cardId]);
    await invalidateCards(client);
  };

  return (
    <div className="popover-anchor" ref={ref}>
      <button type="button" className="btn btn-quiet" data-testid="add-to-collection" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Collections{mine.length ? ` (${mine.length})` : ''}
      </button>
      {open && (
        <div className="popover menu" role="menu" aria-label="Collections">
          {collections.length === 0 && <p className="hint">No collections yet. Create one in the sidebar.</p>}
          {collections.map((c) => {
            const inIt = mine.some((m) => m.id === c.id);
            return (
              <button key={c.id} type="button" role="menuitemcheckbox" aria-checked={inIt} className="menu-item"
                onClick={() => void toggle(c.id, inIt)}>
                {inIt ? '✓ ' : ''}{c.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
