import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRepos } from '../../repo-context';
import { invalidateTypes } from '../../queries';

/** Settings → Choice lists: every list, its size, and the fields that use it (spec §8.1). */
export function ListsPage() {
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const lists = useQuery({ queryKey: ['choices', 'lists'], queryFn: () => repos.choices.lists(), refetchOnMount: 'always' });
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const key = await repos.choices.createList(name);
      await invalidateTypes(client);
      void navigate(`/settings/lists/${key}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="settings">
      <p className="crumbs"><Link to="/settings">Settings</Link> › Choice lists</p>
      <h1 className="library-title">Choice lists</h1>
      <p className="hint">The values choice fields pick from. Rename, reorder, colour and merge items; changes show on every card at once.</p>
      <ul className="admin-list">
        {(lists.data ?? []).map((l) => (
          <li key={l.key}>
            <Link to={`/settings/lists/${l.key}`} className="admin-row" data-testid={`lists-row-${l.key}`}>
              <span className="admin-name">{l.name}</span>
              <span className="hint">{l.itemCount === 1 ? '1 item' : `${l.itemCount} items`}</span>
              <span className="hint used-by">{l.usedBy.length ? l.usedBy.join(', ') : 'Not used by any field'}</span>
              {l.isBuiltin && <span className="badge">Built-in</span>}
            </Link>
          </li>
        ))}
      </ul>
      {creating ? (
        <form className="inline-form" onSubmit={(e) => void create(e)}>
          <input className="input" data-testid="new-list-name" aria-label="New list name" autoFocus placeholder="List name"
            value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={!name.trim()}>Create list</button>
          <button type="button" className="btn" onClick={() => setCreating(false)}>Cancel</button>
        </form>
      ) : (
        <button type="button" className="btn btn-primary" data-testid="new-list" onClick={() => setCreating(true)}>New list</button>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  );
}
