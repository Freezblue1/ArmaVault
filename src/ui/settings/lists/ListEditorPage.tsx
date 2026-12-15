import { useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { ChoiceItem } from '../../../core/domain/types';
import { TAG_COLORS } from '../../../core/repo';
import { DEFAULT_QUERY, encodeQuery } from '../../library/useLibraryQuery';
import { useRepos } from '../../repo-context';
import { useEdit } from '../types/useEdit';
import { MergeDialog } from './MergeDialog';

const cardsText = (n: number) => (n === 1 ? '1 card' : `${n.toLocaleString('en-US')} cards`);

/** Settings → Choice lists › <List>: items with usage counts, merge and delete (spec §8). */
export function ListEditorPage() {
  const { key = '' } = useParams();
  const repos = useRepos();
  const navigate = useNavigate();
  const { run, error } = useEdit();
  const lists = useQuery({ queryKey: ['choices', 'lists'], queryFn: () => repos.choices.lists(), refetchOnMount: 'always' });
  const items = useQuery({ queryKey: ['choices', 'editor', key], queryFn: () => repos.choices.items(key), refetchOnMount: 'always' });
  const usage = useQuery({ queryKey: ['choices', 'usage', key], queryFn: () => repos.choices.usage(key), refetchOnMount: 'always' });
  const paths = useQuery({ queryKey: ['choices', 'paths', key], queryFn: () => repos.choices.filterPaths(key) });
  const list = lists.data?.find((l) => l.key === key);
  const all = items.data ?? [];

  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [renaming, setRenaming] = useState<ChoiceItem | null>(null);
  const [renameLabel, setRenameLabel] = useState('');
  const [merging, setMerging] = useState<ChoiceItem | null>(null);
  const [deleting, setDeleting] = useState<ChoiceItem | null>(null);
  const [deletingList, setDeletingList] = useState(false);

  const move = (item: ChoiceItem, by: number) => {
    const at = all.findIndex((i) => i.id === item.id);
    const to = at + by;
    if (to >= 0 && to < all.length) void run(() => repos.choices.moveItem(item.id, to));
  };
  const onKey = (item: ChoiceItem) => (e: KeyboardEvent) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      move(item, e.key === 'ArrowUp' ? -1 : 1);
    }
  };
  const libraryLink = (itemKey: string) => `/?q=${encodeQuery({
    ...DEFAULT_QUERY,
    conditions: [{ kind: 'category', anyOf: ['vehicle', 'reference'] }, { kind: 'choice', paths: paths.data ?? [], anyOf: [itemKey] }],
  })}`;

  if (lists.data && !list) {
    return <div className="settings"><p className="empty-main">This list doesn’t exist (it may have been deleted). <Link to="/settings/lists">All lists</Link></p></div>;
  }
  return (
    <div className="settings list-editor">
      <p className="crumbs"><Link to="/settings">Settings</Link> › <Link to="/settings/lists">Choice lists</Link>{list && <> › {list.name}</>}</p>
      <div className="type-title-row">
        <h1 className="library-title">{list?.name ?? ''}</h1>
        {list && !list.isBuiltin && (
          <button type="button" className="btn btn-quiet btn-danger" data-testid="delete-list" onClick={() => setDeletingList(true)}>Delete list</button>
        )}
      </div>
      {list && <p className="hint">{list.usedBy.length ? `Used by ${list.usedBy.join(', ')}` : 'No field uses this list yet.'}</p>}
      <label className="check-row">
        <input type="checkbox" data-testid="list-quick-add" checked={list?.allowQuickAdd ?? false}
          onChange={(e) => void run(() => repos.choices.setQuickAdd(key, e.target.checked))} />
        Allow new items while typing on a card
      </label>

      <ul className="item-list">
        {all.map((item, i) => {
          const n = usage.data?.[item.key] ?? 0;
          return (
            <li key={item.id} className="item-row" data-testid={`item-row-${item.key}`} tabIndex={0} onKeyDown={onKey(item)}>
              <span className="swatch" style={item.color ? { background: item.color } : undefined} aria-hidden="true" />
              <span className="item-label">
                {item.label}
                {item.aliases.length > 0 && (
                  <span className="aliases" data-testid={`item-aliases-${item.key}`}>
                    {' '}also: {item.aliases.map((a, j) => (
                      <span key={a} className="alias">
                        {a}
                        <button type="button" className="btn btn-quiet btn-icon" data-testid={`remove-alias-${item.key}-${j}`} aria-label={`Forget the name ${a}`}
                          onClick={() => void run(() => repos.choices.removeAlias(item.id, a))}>✕</button>
                      </span>
                    ))}
                  </span>
                )}
              </span>
              <span className="item-usage">
                {n === 0 ? <span className="hint">Not used</span>
                  : paths.data?.length ? <Link to={libraryLink(item.key)}>{cardsText(n)}</Link>
                    : <span>{cardsText(n)}</span>}
              </span>
              <span className="row-actions">
                <button type="button" className="btn btn-quiet btn-icon" data-testid={`item-up-${item.key}`} aria-label={`Move ${item.label} up`} disabled={i === 0} onClick={() => move(item, -1)}>↑</button>
                <button type="button" className="btn btn-quiet btn-icon" data-testid={`item-down-${item.key}`} aria-label={`Move ${item.label} down`} disabled={i === all.length - 1} onClick={() => move(item, 1)}>↓</button>
                <select className="input color-select" data-testid={`item-color-${item.key}`} aria-label={`Colour of ${item.label}`} value={item.color ?? ''}
                  onChange={(e) => void run(() => repos.choices.setColor(item.id, e.target.value || null))}>
                  <option value="">No colour</option>
                  {TAG_COLORS.map((c, ci) => <option key={c} value={c}>Colour {ci + 1}</option>)}
                </select>
                <button type="button" className="btn btn-quiet btn-icon" data-testid={`rename-item-${item.key}`} aria-label={`Rename ${item.label}`}
                  onClick={() => { setRenaming(item); setRenameLabel(item.label); }}>✎</button>
                <button type="button" className="btn btn-quiet" data-testid={`merge-item-${item.key}`} disabled={all.length < 2} onClick={() => setMerging(item)}>Merge…</button>
                <button type="button" className="btn btn-quiet btn-icon btn-danger" data-testid={`delete-item-${item.key}`} aria-label={`Delete ${item.label}`}
                  onClick={() => setDeleting(item)}>🗑</button>
              </span>
            </li>
          );
        })}
      </ul>
      {items.data && all.length === 0 && <p className="hint">No items yet.</p>}
      {adding ? (
        <form className="inline-form" onSubmit={(e) => {
          e.preventDefault();
          const label = newLabel;
          // Cleared now, so typing the next item while this one saves isn't wiped; a failed add gives it back.
          setNewLabel('');
          void run(() => repos.choices.addItem(key, label)).then((ok) => { if (!ok) setNewLabel((cur) => cur || label); });
        }}>
          <input className="input" data-testid="add-item-input" aria-label="New item" autoFocus placeholder="New item" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={!newLabel.trim()}>Add</button>
          <button type="button" className="btn" onClick={() => setAdding(false)}>Done</button>
        </form>
      ) : (
        <button type="button" className="btn btn-quiet" data-testid="add-item" onClick={() => setAdding(true)}>+ Add item</button>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}

      {renaming && (
        <div className="overlay">
          <form className="dialog" role="dialog" aria-label="Rename item" onSubmit={(e) => {
            e.preventDefault();
            const item = renaming;
            void run(() => repos.choices.renameItem(item.id, renameLabel)).then((ok) => { if (ok) setRenaming(null); });
          }}>
            <h2 className="dialog-title">Rename “{renaming.label}”</h2>
            <input className="input" data-testid="rename-item-input" aria-label="Item name" autoFocus value={renameLabel} onChange={(e) => setRenameLabel(e.target.value)} />
            {error && <p className="field-error" role="alert">{error}</p>}
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setRenaming(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={!renameLabel.trim()}>Rename</button>
            </div>
          </form>
        </div>
      )}
      {merging && (
        <MergeDialog item={merging} items={all} onCancel={() => setMerging(null)}
          onMerge={(into) => {
            const from = merging;
            setMerging(null);
            void run(() => repos.choices.merge(from.id, into.id));
          }} />
      )}
      {deleting && (
        <DeleteItemDialog item={deleting} onCancel={() => setDeleting(null)}
          onMergeInstead={() => { setMerging(deleting); setDeleting(null); }}
          onRemove={() => {
            const item = deleting;
            setDeleting(null);
            void run(() => repos.choices.removeItem(item.id));
          }} />
      )}
      {deletingList && list && (
        <div className="overlay">
          <div className="dialog" role="alertdialog" aria-label="Delete list">
            <h2 className="dialog-title">Delete “{list.name}”?</h2>
            <p>The list and its {list.itemCount === 1 ? 'item are' : `${list.itemCount} items are`} removed.</p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setDeletingList(false)}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="confirm-delete-list"
                onClick={() => {
                  setDeletingList(false);
                  void run(() => repos.choices.deleteList(key)).then((ok) => { if (ok) void navigate('/settings/lists'); });
                }}>
                Delete list
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Deleting an item: a plain delete when unused; when cards use it, merge is offered first (spec §8.2). */
function DeleteItemDialog(props: { item: ChoiceItem; onCancel: () => void; onMergeInstead: () => void; onRemove: () => void }) {
  const repos = useRepos();
  const impact = useQuery({ queryKey: ['choices', 'impact', props.item.id], queryFn: () => repos.choices.removalImpact(props.item.id) });
  const n = impact.data?.cards ?? 0;
  const smart = impact.data?.smartCollections ?? 0;
  return (
    <div className="overlay">
      <div className="dialog" role="alertdialog" aria-label={`Delete ${props.item.label}`}>
        <h2 className="dialog-title">Delete “{props.item.label}”?</h2>
        {impact.data && (
          <p data-testid="delete-impact">
            {n === 0 ? `No card uses ${props.item.label}.` : `Used by ${cardsText(n)}. Merging it into another item keeps those cards’ values; removing clears it from them.`}
            {smart > 0 && ` ${smart === 1 ? '1 smart collection names' : `${smart} smart collections name`} it and will no longer filter on it.`}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={props.onCancel}>Cancel</button>
          {n > 0 && <button type="button" className="btn btn-primary" data-testid="delete-merge-instead" onClick={props.onMergeInstead}>Merge into…</button>}
          <button type="button" className={n > 0 ? 'btn btn-danger' : 'btn btn-primary'} data-testid="confirm-remove-item" disabled={!impact.data} onClick={props.onRemove}>
            {n > 0 ? `Remove from ${cardsText(n)}` : 'Delete item'}
          </button>
        </div>
      </div>
    </div>
  );
}
