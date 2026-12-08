import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ChoiceItem } from '../../../core/domain/types';
import { useRepos } from '../../repo-context';

const cardsText = (n: number) => (n === 1 ? '1 card' : `${n.toLocaleString('en-US')} cards`);

/** "Merge <item> into…": pick the item to keep; the count of cards and saved filters that change (spec §8.2). */
export function MergeDialog(props: { item: ChoiceItem; items: ChoiceItem[]; onCancel: () => void; onMerge: (into: ChoiceItem) => void }) {
  const repos = useRepos();
  const [target, setTarget] = useState('');
  const impact = useQuery({ queryKey: ['choices', 'impact', props.item.id], queryFn: () => repos.choices.removalImpact(props.item.id) });
  const into = props.items.find((i) => i.key === target);
  return (
    <div className="overlay">
      <div className="dialog" role="alertdialog" aria-label={`Merge ${props.item.label}`}>
        <h2 className="dialog-title">Merge “{props.item.label}” into…</h2>
        <select className="input" data-testid="merge-target" aria-label="Item to keep" value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Pick the item to keep…</option>
          {props.items.filter((i) => i.id !== props.item.id).map((i) => <option key={i.id} value={i.key}>{i.label}</option>)}
        </select>
        {into && impact.data && (
          <p data-testid="merge-impact">
            {impact.data.cards === 0
              ? `No card uses ${props.item.label}.`
              : `${cardsText(impact.data.cards)} will change from ${props.item.label} to ${into.label}.`}
            {' '}This can’t be undone.
            {impact.data.smartCollections > 0 && ` ${impact.data.smartCollections === 1 ? '1 smart collection' : `${impact.data.smartCollections} smart collections`} will be updated.`}
          </p>
        )}
        {into && <p className="hint">“{props.item.label}” is kept as another name for {into.label}, so typing it on a card picks {into.label}.</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={props.onCancel}>Cancel</button>
          <button type="button" className="btn btn-primary" data-testid="confirm-merge" disabled={!into || !impact.data} onClick={() => into && props.onMerge(into)}>Merge</button>
        </div>
      </div>
    </div>
  );
}
