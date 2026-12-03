import { useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useCardTypes, useChoices } from '../queries';
import { useRepos } from '../repo-context';
import { CardPicker } from '../library/filters/pickers';
import { LineageCanvas } from './LineageCanvas';

/** Lineage tree for a family or a card (Phase 3 design §7). Scope lives in the URL. */
export function LineagePage() {
  const repos = useRepos();
  const [params, setParams] = useSearchParams();
  const family = params.get('family');
  const card = params.get('card');
  const families = useChoices('families').data ?? [];
  const cardTypes = useCardTypes().data ?? [];
  const scope = card ? { cardId: card } : family ? { familyKey: family } : null;
  const graph = useQuery({
    queryKey: ['cards', 'lineage', scope],
    queryFn: () => repos.relations.lineage(scope!),
    enabled: scope !== null,
  });

  return (
    <div className="library">
      <header className="library-head">
        <h1 className="library-title">Lineage</h1>
      </header>
      <div className="library-controls lineage-controls">
        <label className="toolbar-field">
          Family
          <select className="input" data-testid="lineage-family" value={family ?? ''}
            onChange={(e) => setParams(e.target.value ? { family: e.target.value } : {})}>
            <option value="">Choose a family…</option>
            {families.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        </label>
        <span className="hint">or start from a card:</span>
        <div className="lineage-card-picker">
          <CardPicker typeKeys={cardTypes.map((t) => t.key)} selected={card ? [card] : []}
            onChange={(ids) => setParams(ids.length ? { card: ids[ids.length - 1]! } : {})} />
        </div>
      </div>
      <div className="library-scroll">
        {!scope && <p className="empty-main">Choose a family or a card to see its lineage.</p>}
        {scope && graph.data && graph.data.edges.length === 0 && (
          <p className="empty-main">
            No lineage here yet. Add lineage links (successor, variant, derived from, prototype) from a card’s Related panel to see its tree here.
          </p>
        )}
        {scope && graph.data && graph.data.edges.length > 0 && <LineageCanvas graph={graph.data} />}
      </div>
    </div>
  );
}
