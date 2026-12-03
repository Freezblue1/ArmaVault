import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { RelationType } from '../../core/repo';
import { useRepos } from '../repo-context';

/** Settings section: built-in and custom relation types; add and delete custom ones. */
export function RelationTypes() {
  const repos = useRepos();
  const client = useQueryClient();
  const types = useQuery({ queryKey: ['organize', 'relationTypes'], queryFn: () => repos.relations.types() }).data ?? [];
  const [label, setLabel] = useState('');
  const [inverse, setInverse] = useState('');
  const [symmetric, setSymmetric] = useState(false);
  const [category, setCategory] = useState<'custom' | 'rival' | 'shared' | 'together'>('custom');
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ type: RelationType; count: number } | null>(null);

  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ['organize'] }), client.invalidateQueries({ queryKey: ['cards'] })]);
  const save = async () => {
    try {
      setError(null);
      await repos.relations.createType({ label, ...(symmetric ? {} : { inverseLabel: inverse }), symmetric, category });
      setLabel('');
      setInverse('');
      setSymmetric(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const askDelete = async (t: RelationType) => {
    const count = await repos.relations.countForType(t.id);
    setDeleting({ type: t, count });
  };

  return (
    <section className="settings-section" aria-labelledby="relation-types-title">
      <h2 id="relation-types-title">Relation types</h2>
      <p>How cards can be linked. Add your own; built-in types can’t be removed. Your types appear in the Related panel but not in the lineage tree.</p>
      <ul className="type-list">
        {types.map((t) => (
          <li key={t.key} data-testid={`relation-type-row-${t.key}`}>
            <span className="type-name">{t.label}</span>
            <span className="hint">{t.symmetric ? 'same both ways' : `reverse: ${t.inverseLabel}`}</span>
            {t.isBuiltin ? <span className="badge">Built-in</span> : (
              <button type="button" className="btn btn-quiet btn-danger" data-testid={`delete-relation-type-${t.key}`} onClick={() => void askDelete(t)}>Delete</button>
            )}
          </li>
        ))}
      </ul>
      <div className="new-type">
        <input className="input" data-testid="new-relation-label" aria-label="Relation name" placeholder="e.g. Licence-built as" value={label} onChange={(e) => setLabel(e.target.value)} />
        <input className="input" data-testid="new-relation-inverse" aria-label="Reverse wording" placeholder="Reverse, e.g. Licence-built from"
          value={inverse} disabled={symmetric} onChange={(e) => setInverse(e.target.value)} />
        <label className="check-row">
          <input type="checkbox" data-testid="new-relation-symmetric" checked={symmetric} onChange={(e) => setSymmetric(e.target.checked)} />
          Reads the same both ways
        </label>
        <select className="input" data-testid="new-relation-category" aria-label="Kind" value={category}
          onChange={(e) => setCategory(e.target.value as typeof category)}>
          <option value="custom">Other</option>
          <option value="rival">Rivals</option>
          <option value="shared">Shared parts</option>
          <option value="together">Used together</option>
        </select>
        <button type="button" className="btn btn-primary" data-testid="new-relation-save"
          disabled={!label.trim() || (!symmetric && !inverse.trim())} onClick={() => void save()}>
          Add relation type
        </button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {deleting && (
        <div className="overlay">
          <div className="dialog" role="alertdialog" aria-label="Delete relation type">
            <h2 className="dialog-title">Delete “{deleting.type.label}”?</h2>
            <p>
              {deleting.count === 0
                ? 'No cards use it.'
                : `${deleting.count} ${deleting.count === 1 ? 'relation uses' : 'relations use'} it and will be removed from both cards.`}
            </p>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setDeleting(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" data-testid="confirm-delete-relation-type"
                onClick={() => void repos.relations.deleteType(deleting.type.id).then(async () => { setDeleting(null); await refresh(); })}>
                Delete relation type
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
