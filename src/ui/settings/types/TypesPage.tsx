import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useRepos } from '../../repo-context';
import { TypeIcon } from '../../icons';
import { NewTypeDialog } from './NewTypeDialog';

/** Settings → Card types: every live type with its card count (spec §6.1). */
export function TypesPage() {
  const repos = useRepos();
  const [creating, setCreating] = useState(false);
  const types = useQuery({
    queryKey: ['types', 'admin'],
    queryFn: async () => Promise.all((await repos.cardTypes.list()).map(async (t) => ({ ...t, cards: await repos.typeEdit.cardCount(t.key) }))),
    // Cards change elsewhere without touching type queries: count afresh on every visit.
    refetchOnMount: 'always',
  });
  return (
    <div className="settings">
      <p className="crumbs"><Link to="/settings">Settings</Link> › Card types</p>
      <h1 className="library-title">Card types</h1>
      <p className="hint">Each type has its own sections and fields. Built-in types can be renamed and gain fields of their own.</p>
      <ul className="admin-list">
        {(types.data ?? []).map((t) => (
          <li key={t.key}>
            <Link to={`/settings/types/${t.key}`} className="admin-row" data-testid={`types-row-${t.key}`}>
              <TypeIcon icon={t.icon} />
              <span className="admin-name">{t.name}</span>
              <span className="hint">{t.category === 'vehicle' ? 'Vehicle' : 'Reference'}</span>
              <span className="hint">{t.cards === 1 ? '1 card' : `${t.cards.toLocaleString('en-US')} cards`}</span>
              {t.isBuiltin && <span className="badge">Built-in</span>}
            </Link>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-primary" data-testid="new-type" onClick={() => setCreating(true)}>New type</button>
      {creating && <NewTypeDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
