import { useDeferredValue, useState } from 'react';
import { NavLink } from 'react-router';
import type { CardSummary, CardTypeSummary } from '../../core/domain/types';
import { TypeIcon } from '../icons';
import { useCardTypes, useCards } from '../queries';
import { NewCardDialog } from './NewCardDialog';

function CardLinks(props: { cards: CardSummary[]; types: CardTypeSummary[] }) {
  return (
    <ul className="card-links">
      {props.cards.map((c) => {
        const type = props.types.find((t) => t.key === c.typeKey);
        return (
          <li key={c.id}>
            <NavLink to={`/card/${c.id}`} data-testid={`sidebar-card-${c.id}`} className="card-link" title={type?.name}>
              <TypeIcon icon={type?.icon ?? ''} />
              <span>{c.name}</span>
            </NavLink>
          </li>
        );
      })}
    </ul>
  );
}

export function Sidebar() {
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const [creating, setCreating] = useState(false);
  const types = useCardTypes().data ?? [];
  const vehicles = useCards({ nameQuery: deferred, category: 'vehicle' }).data ?? [];
  const reference = useCards({ nameQuery: deferred, category: 'reference' }).data ?? [];
  const empty = vehicles.length === 0 && reference.length === 0;

  return (
    <nav className="sidebar" aria-label="Cards">
      <div className="sidebar-head">
        <span className="wordmark">Armory Codex</span>
        <button type="button" className="btn btn-primary" data-testid="new-card-button" onClick={() => setCreating(true)}>
          New card
        </button>
      </div>
      <input
        type="search"
        className="input sidebar-search"
        placeholder="Find a card by name"
        aria-label="Find a card by name"
        data-testid="sidebar-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="sidebar-scroll">
        {vehicles.length > 0 && (
          <section aria-label="Vehicles">
            <h2 className="sidebar-heading">Vehicles</h2>
            <CardLinks cards={vehicles} types={types} />
          </section>
        )}
        {reference.length > 0 && (
          <section aria-label="Reference">
            <h2 className="sidebar-heading">Reference</h2>
            <CardLinks cards={reference} types={types} />
          </section>
        )}
        {empty && <p className="sidebar-empty">{deferred ? `No card matches “${deferred}”.` : 'No cards yet.'}</p>}
      </div>
      {creating && <NewCardDialog onClose={() => setCreating(false)} />}
    </nav>
  );
}
