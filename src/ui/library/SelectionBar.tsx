import { useState } from 'react';
import { useNavigate } from 'react-router';
import { MAX_COMPARED } from '../../core/repo';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateCards, useCollections, useTags } from '../queries';
import { useRepos } from '../repo-context';

/** Actions for the cards ticked in the table: add to a collection, tag, remove from this collection. */
export function SelectionBar(props: { ids: string[]; clear: () => void; collectionId?: string }) {
  const repos = useRepos();
  const client = useQueryClient();
  const collections = useCollections().data ?? [];
  const tags = useTags().data ?? [];
  const [target, setTarget] = useState('');
  const [tagName, setTagName] = useState('');
  const n = props.ids.length;
  const navigate = useNavigate();
  const canCompare = n >= 2 && n <= MAX_COMPARED;

  const done = async () => {
    await invalidateCards(client);
    props.clear();
  };

  return (
    <div className="selection-bar" data-testid="selection-bar" role="toolbar" aria-label={`Actions for ${n} selected`}>
      <span className="selection-count">{n} selected</span>
      <button type="button" className="btn" data-testid="selection-compare" disabled={!canCompare}
        title={n > MAX_COMPARED ? 'Pick up to 4 cards to compare' : undefined}
        onClick={() => void navigate(`/compare?cards=${props.ids.join(',')}`)}>
        Compare
      </button>
      <label className="toolbar-field">
        Add to
        <select className="input" data-testid="selection-collection" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Choose a collection…</option>
          {collections.filter((c) => c.id !== props.collectionId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <button type="button" className="btn" data-testid="selection-add-collection" disabled={!target}
        onClick={() => void repos.collections.addCards(target, props.ids).then(done)}>
        Add
      </button>
      <input className="input tag-input" list="selection-tags" data-testid="selection-tag" aria-label="Tag to add" placeholder="Tag"
        value={tagName} onChange={(e) => setTagName(e.target.value)} />
      <datalist id="selection-tags">{tags.map((t) => <option key={t.id} value={t.name} />)}</datalist>
      <button type="button" className="btn" data-testid="selection-add-tag" disabled={!tagName.trim()}
        onClick={() => void (async () => {
          const tag = await repos.tags.create(tagName);
          await repos.tags.addToCards(tag.id, props.ids);
          setTagName('');
          await done();
        })()}>
        Tag
      </button>
      {props.collectionId && (
        <button type="button" className="btn btn-danger" data-testid="selection-remove-collection"
          onClick={() => void repos.collections.removeCards(props.collectionId!, props.ids).then(done)}>
          Remove from this collection
        </button>
      )}
      <button type="button" className="btn btn-quiet" onClick={props.clear}>Clear selection</button>
    </div>
  );
}
