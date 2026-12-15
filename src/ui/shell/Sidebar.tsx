import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateOrganize, useCollections, useSmartCollections, useTags, useComparisons } from '../queries';
import { useRepos } from '../repo-context';
import { NewCardDialog } from './NewCardDialog';
import { useTrashCount } from '../trash/TrashPage';

function NewCollection() {
  const repos = useRepos();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  if (!open) {
    return (
      <button type="button" className="btn btn-quiet nav-add" data-testid="new-collection" onClick={() => setOpen(true)}>
        New collection
      </button>
    );
  }
  const create = async () => {
    const clean = name.trim();
    setOpen(false);
    setName('');
    if (!clean) return;
    const c = await repos.collections.create(clean);
    await invalidateOrganize(client);
    void navigate(`/collection/${c.id}`);
  };
  return (
    <input
      className="input nav-input"
      autoFocus
      aria-label="New collection name"
      placeholder="Collection name"
      data-testid="new-collection-name"
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => void create()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') void create();
        if (e.key === 'Escape') {
          setName('');
          setOpen(false);
        }
      }}
    />
  );
}

export function Sidebar() {
  const [creating, setCreating] = useState(false);
  const collections = useCollections().data ?? [];
  const smart = useSmartCollections().data ?? [];
  const tags = useTags().data ?? [];
  const comparisons = useComparisons().data ?? [];
  const trash = useTrashCount().data ?? 0;

  return (
    <nav className="sidebar" aria-label="Library navigation">
      <div className="sidebar-head">
        <span className="wordmark">Armory Codex</span>
        <button type="button" className="btn btn-primary" data-testid="new-card-button" onClick={() => setCreating(true)}>
          New card
        </button>
      </div>
      <div className="sidebar-scroll">
        <NavLink to="/" end className="nav-link" data-testid="nav-library">Library</NavLink>
        <NavLink to="/lineage" className="nav-link" data-testid="nav-lineage">Lineage</NavLink>
        <NavLink to="/graph" className="nav-link" data-testid="nav-graph">Graph</NavLink>
        <NavLink to="/timeline" className="nav-link" data-testid="nav-timeline">Timeline</NavLink>
        <NavLink to="/sources" className="nav-link" data-testid="nav-sources">Sources</NavLink>

        <section aria-label="Collections">
          <h2 className="sidebar-heading">Collections</h2>
          <ul className="card-links">
            {collections.map((c) => (
              <li key={c.id}>
                <NavLink to={`/collection/${c.id}`} className="nav-link" data-testid={`nav-collection-${c.id}`}>
                  <span>{c.name}</span><span className="nav-count">{c.count}</span>
                </NavLink>
              </li>
            ))}
          </ul>
          <NewCollection />
        </section>

        <section aria-label="Smart collections">
          <h2 className="sidebar-heading">Smart collections</h2>
          {smart.length === 0 && <p className="sidebar-empty">Save a filtered library to keep it here.</p>}
          <ul className="card-links">
            {smart.map((s) => (
              <li key={s.id}>
                <NavLink to={`/smart/${s.id}`} className="nav-link" data-testid={`nav-smart-${s.id}`}>{s.name}</NavLink>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Comparisons">
          <h2 className="sidebar-heading">Comparisons</h2>
          {comparisons.length === 0 && <p className="sidebar-empty">Save a comparison to keep it here.</p>}
          <ul className="card-links">
            {comparisons.map((c) => (
              <li key={c.id}>
                <NavLink to={`/compare/${c.id}`} className="nav-link" data-testid={`nav-comparison-${c.id}`}>{c.name}</NavLink>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Tags">
          <h2 className="sidebar-heading">Tags</h2>
          {tags.length === 0 && <p className="sidebar-empty">Tag cards from their page.</p>}
          <ul className="card-links">
            {tags.map((t) => (
              <li key={t.id}>
                <NavLink to={`/tag/${t.id}`} className="nav-link" data-testid={`nav-tag-${t.id}`}>
                  <span className="tag-dot" style={{ background: t.color }} aria-hidden="true" />
                  <span>{t.name}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <div className="nav-settings">
        <NavLink to="/settings" className="nav-link" data-testid="nav-settings">Settings</NavLink>
        <NavLink to="/trash" className="nav-link" data-testid="nav-trash">
          <span>Trash</span>{trash > 0 && <>{' '}<span className="nav-count">{trash}</span></>}
        </NavLink>
      </div>
      {creating && <NewCardDialog onClose={() => setCreating(false)} />}
    </nav>
  );
}
