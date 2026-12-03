import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { RelationView } from '../../core/repo';
import { TypeIcon } from '../icons';
import { useCardTypes } from '../queries';
import { useRepos } from '../repo-context';
import { CardPicker } from '../library/filters/pickers';
import { LinkedPanel } from './LinkedPanel';
import { useToast } from './UndoToast';

export const relationKeys = {
  forCard: (id: string) => ['cards', 'relations', id] as const,
  shared: (id: string) => ['cards', 'shared', id] as const,
  types: ['organize', 'relationTypes'] as const,
};

function useRelationTypes() {
  const repos = useRepos();
  return useQuery({ queryKey: relationKeys.types, queryFn: () => repos.relations.types() });
}

function AddRelation(props: { cardId: string; cardName: string; onDone: () => void }) {
  const repos = useRepos();
  const client = useQueryClient();
  const types = useRelationTypes().data ?? [];
  const cardTypes = useCardTypes().data ?? [];
  const [typeKey, setTypeKey] = useState('');
  const [target, setTarget] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Each one-way type is offered in both wordings; choosing the reverse ("Predecessor of",
  // "Has variant") stores the link from the other card, so it is never saved backwards.
  const options = types.flatMap((t) => [
    { value: `${t.key}:out`, label: t.label },
    ...(t.symmetric || !t.inverseLabel ? [] : [{ value: `${t.key}:in`, label: t.inverseLabel }]),
  ]);

  const save = async () => {
    try {
      setError(null);
      const [key, side] = typeKey.split(':');
      const other = target[0]!;
      await repos.relations.add(side === 'in'
        ? { typeKey: key!, fromId: other, toId: props.cardId, note }
        : { typeKey: key!, fromId: props.cardId, toId: other, note });
      await client.invalidateQueries({ queryKey: ['cards'] });
      props.onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="add-relation" role="group" aria-label="Add relation">
      <label className="field-label" htmlFor={`relation-type-${props.cardId}`}>{props.cardName} is…</label>
      <select id={`relation-type-${props.cardId}`} className="input" data-testid="relation-type" value={typeKey} onChange={(e) => setTypeKey(e.target.value)}>
        <option value="">Choose how they relate…</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <CardPicker typeKeys={cardTypes.map((t) => t.key)} selected={target} onChange={(ids) => setTarget(ids.filter((id) => id !== props.cardId).slice(-1))} />
      <input className="input" data-testid="relation-note" aria-label="Note (optional)" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={props.onDone}>Cancel</button>
        <button type="button" className="btn btn-primary" data-testid="relation-save" disabled={!typeKey || target.length === 0} onClick={() => void save()}>
          Add relation
        </button>
      </div>
    </div>
  );
}

function groupByLabel(views: RelationView[]): [string, RelationView[]][] {
  const map = new Map<string, RelationView[]>();
  for (const v of views) map.set(v.label, [...(map.get(v.label) ?? []), v]);
  return [...map.entries()];
}

/** Relations, shared parts and links of a card (Phase 3 design §7). */
export function RelatedPanel(props: { cardId: string; cardName: string }) {
  const repos = useRepos();
  const client = useQueryClient();
  const toast = useToast();
  const cardTypes = useCardTypes().data ?? [];
  const relations = useQuery({ queryKey: relationKeys.forCard(props.cardId), queryFn: () => repos.relations.forCard(props.cardId) }).data ?? [];
  const shared = useQuery({ queryKey: relationKeys.shared(props.cardId), queryFn: () => repos.relations.sharedParts(props.cardId) }).data ?? [];
  const [adding, setAdding] = useState(false);
  const iconOf = (typeKey: string) => cardTypes.find((t) => t.key === typeKey)?.icon ?? '';

  const remove = async (v: RelationView) => {
    await repos.relations.remove(v.id);
    await client.invalidateQueries({ queryKey: ['cards'] });
    toast.show({
      message: `Removed “${v.label} ${v.otherName}”.`,
      actionLabel: 'Undo',
      onAction: async () => {
        await repos.relations.restore(v.id);
        await client.invalidateQueries({ queryKey: ['cards'] });
      },
    });
  };

  return (
    <aside className="related-panel" data-testid="related-panel" aria-label="Related cards">
      <h2>Related</h2>
      {relations.some((r) => r.category === 'lineage') && (
        <Link className="btn btn-quiet" data-testid="show-lineage" to={`/lineage?card=${props.cardId}`}>Show lineage</Link>
      )}
      {adding ? (
        <AddRelation cardId={props.cardId} cardName={props.cardName} onDone={() => setAdding(false)} />
      ) : (
        <button type="button" className="btn btn-quiet" data-testid="add-relation" onClick={() => setAdding(true)}>+ Add relation</button>
      )}
      {relations.length === 0 && !adding && <p className="linked-empty">No relations yet. Link predecessors, variants, rivals or partners.</p>}
      {groupByLabel(relations).map(([label, views]) => (
        <div key={label} role="group" aria-label={label} className="related-group">
          <h3>{label}</h3>
          <ul>
            {views.map((v) => (
              <li key={v.id} title={v.note ?? undefined}>
                <Link to={`/card/${v.otherId}`} className="ref-link"><TypeIcon icon={iconOf(v.otherTypeKey)} />{v.otherName}</Link>
                <button type="button" className="btn btn-quiet" data-testid={`remove-relation-${v.id}`} aria-label={`Remove relation ${label} ${v.otherName}`}
                  onClick={() => void remove(v)}>×</button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {shared.length > 0 && <h3 className="related-heading">Shared parts</h3>}
      {shared.map((s) => (
        <div key={s.partId} role="group" aria-label={`Shares ${s.partName} with`} className="related-group">
          <h3>Shares <Link to={`/card/${s.partId}`}>{s.partName}</Link> with</h3>
          <ul>
            {s.cards.map((c) => <li key={c.id}><Link to={`/card/${c.id}`} className="ref-link">{c.name}</Link></li>)}
          </ul>
        </div>
      ))}
      <LinkedPanel cardId={props.cardId} />
    </aside>
  );
}
